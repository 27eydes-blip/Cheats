"""Silent canary watcher.

Records every access to a bait file in SQLite and a local JSONL log. It never
prints, pops up, notifies, or opens the bait files, so nothing on the monitored
machine reveals that the trap fired.

Event sources, best first:
* fanotify (Linux, root): opens/reads/writes with the accessor's pid; in
  ``permission`` mode the opener is paused while it is identified (see
  ``fanotify.py``), so even ``cat``/``cp`` are attributed.
* inotify via watchdog (Linux): open, read, modify, delete, move, metadata.
  Also used next to fanotify for delete/move/metadata and copy detection.
* access-time polling (macOS/Windows): watchdog has no open/read events there.
* Copies: a new file in a watched directory containing a bait token is logged
  as ``copy_detected``.

Without a pid from fanotify, attribution falls back to: a process holding the
file open right now, then the rolling process snapshot (a process whose command
line names the canary). Events from processes on the ignore list are stored
with ``suppressed=1``: kept for audit, not counted as alerts.
"""

from __future__ import annotations

import json
import os
import sys
import threading
import time
from pathlib import Path
from typing import Any

import psutil
from watchdog.events import FileSystemEvent, FileSystemEventHandler
from watchdog.observers import Observer

from sentinel.canary import health
from sentinel.canary.attribution import (
    IgnoreList, ProcInfo, ProcessSnapshot, capture_pid, find_open,
)
from sentinel.config import Config
from sentinel.db import Database, utcnow
from sentinel.logutil import swallowed

EVENT_LABELS = {
    "opened": "opened",
    "closed_no_write": "read_closed",
    "closed": "write_closed",
    "modified": "modified",
    "deleted": "deleted",
    "moved": "moved",
    "attrib": "metadata_changed",
}
# Covered by fanotify (with a pid) when it is active; inotify copies are dropped.
FANOTIFY_COVERED = {"opened", "closed_no_write", "closed", "modified"}
TOKEN_SCAN_BYTES = 4 * 1024 * 1024


def attribute(path: str, exclude_pids: set[int] | None = None) -> ProcInfo:
    """Who has ``path`` open right now (best effort)."""
    return find_open(path, exclude_pids or set()) or ProcInfo()


class CanaryWatcher:
    def __init__(self, cfg: Config, db: Database, attribute_processes: bool = True,
                 fanotify_mode: str | None = None) -> None:
        self.cfg = cfg
        self.db = db
        self.attribute_processes = attribute_processes
        self.fanotify_mode = (fanotify_mode or cfg.canary.fanotify).lower()
        self.ignore = IgnoreList(cfg.canary.ignore_processes)
        self._own_pid = os.getpid()
        self._by_path: dict[str, dict[str, Any]] = {}
        self._tokens: dict[bytes, dict[str, Any]] = {}
        self._last: dict[tuple[str, str, int | None], float] = {}
        self._atimes: dict[str, float] = {}
        self._stamps: dict[str, tuple[int, ...]] = {}
        self._lock = threading.Lock()
        self._stop = threading.Event()
        self._observer: Any = None
        self._poller: threading.Thread | None = None
        self._heart: threading.Thread | None = None
        self._fan: Any = None
        self.fanotify_error: str | None = None
        self._snapshot: ProcessSnapshot | None = None
        self._started_at = utcnow()
        # Automatic response (off unless [response] enabled). Created here so tests can swap it.
        self.responder: Any = None
        if cfg.response.enabled:
            from sentinel.response import ResponseEngine

            self.responder = ResponseEngine(cfg, db)
        self.reload()

    @property
    def mode(self) -> str:
        if self._fan is not None:
            return self._fan.mode
        return "inotify" if sys.platform.startswith("linux") else "poll"

    # ---- lifecycle -----------------------------------------------------
    def reload(self) -> None:
        canaries = self.db.active_canaries()
        self._by_path = {c["path"]: c for c in canaries}
        self._tokens = {c["token"].encode(): c for c in canaries}
        for p in self._by_path:
            self._stamps[p] = _stamp(p)
            try:
                self._atimes[p] = os.stat(p).st_atime
            except OSError:
                pass

    @property
    def canary_count(self) -> int:
        return len(self._by_path)

    def _start_observer(self) -> None:
        self._observer = Observer()
        handler = _Handler(self)
        for d in sorted({str(Path(p).parent) for p in self._by_path}):
            if os.path.isdir(d):
                self._observer.schedule(handler, d, recursive=False)
        self._observer.start()

    def _stop_observer(self) -> None:
        if self._observer is not None:
            self._observer.stop()
            self._observer.join(timeout=5)
            self._observer = None

    def _start_fanotify(self) -> None:
        if self.fanotify_mode not in ("permission", "notify") or not sys.platform.startswith("linux"):
            return
        from sentinel.canary.fanotify import FanotifySource, FanotifyUnavailable
        try:
            self._fan = FanotifySource(self._on_fanotify, self._capture,
                                       permission=self.fanotify_mode == "permission")
        except FanotifyUnavailable as exc:
            self.fanotify_error = str(exc)
            self._fan = None
            return
        self._fan.update(set(self._by_path))
        self._fan.start()

    def start(self) -> None:
        if self._heart is not None:
            return  # already running
        self._start_fanotify()
        if (self.attribute_processes and self.cfg.canary.snapshot_interval > 0
                and self.mode != "fanotify-permission"):
            self._snapshot = ProcessSnapshot(self.cfg.canary.snapshot_interval)
            self._snapshot.start()
        self._start_observer()
        if not sys.platform.startswith("linux"):
            self._poller = threading.Thread(target=self._poll_atime, name="canary-atime", daemon=True)
            self._poller.start()
        health.beat(self.db, self.canary_count, self.mode, self._started_at)
        health.mark_started(self.db, health.HEARTBEAT_NAME)
        self._heart = threading.Thread(target=self._heartbeat_loop, name="canary-heartbeat", daemon=True)
        self._heart.start()

    def stop(self) -> None:
        self._stop.set()
        self._stop_observer()
        if self._fan is not None:
            self._fan.stop()
        if self._snapshot is not None:
            self._snapshot.stop()
        for t in (self._poller, self._heart):
            if t is not None:
                t.join(timeout=5)
        try:
            health.mark_stopped(self.db)
        except Exception:  # nosec B110 - best-effort 'stopped' mark at shutdown
            pass

    def _heartbeat_loop(self) -> None:
        while not self._stop.wait(self.cfg.canary.heartbeat_interval):
            try:
                self.refresh_canaries()
                health.beat(self.db, self.canary_count, self.mode, self._started_at)
            except Exception:  # keep beating silently; a missing beat surfaces as WATCHER DOWN
                swallowed("canary heartbeat")
            from sentinel.alerts.engine import check_in_background

            check_in_background(self.cfg, self.db)  # alerts even when the scheduler is not installed

    def refresh_canaries(self) -> bool:
        """Pick up canaries deployed or retired since start, and re-mark recreated
        files for fanotify. Returns True if the set of canaries changed."""
        current = {c["path"] for c in self.db.active_canaries()}
        changed = current != set(self._by_path)
        if changed:
            self.reload()
            if self._observer is not None:
                self._stop_observer()
                self._start_observer()
        if self._fan is not None:
            self._fan.update(set(self._by_path))
        return changed

    def run_forever(self) -> None:
        import signal

        def _term(*_: Any) -> None:  # service stop: shut down cleanly (writes the clean-stop marker)
            raise KeyboardInterrupt

        try:
            signal.signal(signal.SIGTERM, _term)
        except (ValueError, OSError):
            pass
        self.start()
        try:
            while not self._stop.is_set():
                time.sleep(0.5)
        except KeyboardInterrupt:
            pass
        finally:
            self.stop()

    # ---- fanotify ------------------------------------------------------
    def _capture(self, pid: int) -> ProcInfo | None:
        try:
            return capture_pid(pid, self.mode)
        except (psutil.Error, OSError):
            return None

    def _on_fanotify(self, path: str, label: str, pid: int, info: object) -> None:
        canary = self._by_path.get(path)
        if canary is None:
            return
        who = info if isinstance(info, ProcInfo) else None
        if who is None:
            who = self._capture(pid)
            if who is not None:
                who.method = "fanotify"
        if who is None and self._snapshot is not None:
            who = self._snapshot.get(pid)
        if who is None:
            who = ProcInfo(pid=pid, method="fanotify (process exited)")
        self.record(canary, path, label, who=who)

    # ---- watchdog ------------------------------------------------------
    def handle(self, event: FileSystemEvent) -> None:
        if event.is_directory:
            return
        src = os.fsdecode(event.src_path)
        dest = os.fsdecode(getattr(event, "dest_path", "") or "")
        canary = self._by_path.get(src) or (self._by_path.get(dest) if dest else None)
        if canary is not None:
            if self._fan is not None and event.event_type in FANOTIFY_COVERED:
                return  # fanotify reports these with the accessor's pid
            label = EVENT_LABELS.get(event.event_type)
            if label and event.event_type in ("modified", "attrib") and not sys.platform.startswith("linux"):
                # macOS FSEvents (and Windows) can replay the writes that created a canary
                # just before the watcher started. Only a real change to the file counts.
                path = canary["path"]
                now_stamp = _stamp(path)
                if now_stamp is not None and now_stamp == self._stamps.get(path):
                    return
                self._stamps[path] = now_stamp
            if label:
                details = {"dest_path": dest} if dest else None
                self.record(canary, canary["path"], label, details)
            return
        # Not a bait file: could be a copy of one, dropped next to it.
        if event.event_type in ("created", "closed", "moved"):
            candidate = dest or src
            hit = self._token_in_file(candidate)
            if hit is not None:
                self.record(hit, candidate, "copy_detected", {"copy_path": candidate})

    def _token_in_file(self, path: str) -> dict[str, Any] | None:
        if path in self._by_path:
            return None  # never open a canary
        try:
            if not os.path.isfile(path) or os.path.islink(path):
                return None
            with open(path, "rb") as fh:
                data = fh.read(TOKEN_SCAN_BYTES)
        except OSError:
            return None
        for token, canary in self._tokens.items():
            if token in data:
                return canary
        return None

    # ---- recording -----------------------------------------------------
    def _attribute_without_pid(self, canary: dict[str, Any], path: str) -> ProcInfo:
        if not self.attribute_processes:
            return ProcInfo()
        who = find_open(path, {self._own_pid})
        if who is None and self._snapshot is not None:
            try:
                self._snapshot.refresh()
            except Exception:
                swallowed("process snapshot refresh")
            needles = [canary["path"], Path(canary["path"]).name]
            who = self._snapshot.by_cmdline(needles, {self._own_pid})
        return who or ProcInfo()

    def record(self, canary: dict[str, Any], path: str, event_type: str,
               details: dict[str, Any] | None = None, who: ProcInfo | None = None) -> bool:
        """Log one event silently. Returns False if debounced."""
        now = time.monotonic()
        key = (path, event_type, who.pid if who else None)
        with self._lock:
            if now - self._last.get(key, -1e9) < self.cfg.canary.debounce_seconds:
                return False
            self._last[key] = now
        if who is None:
            who = self._attribute_without_pid(canary, path)
        details = dict(details or {})
        if self.attribute_processes and who.pid is None:
            # Nobody identified; record who was logged in as context.
            try:
                details["logged_in_users"] = sorted({u.name for u in psutil.users()})
            except Exception:
                details["logged_in_users"] = []
        suppressed, note = self.ignore.check(who)
        if who.cmdline:
            # Kept for attribution, but never with credentials in it (ours from the environment,
            # or any password=/token=/Authorization/user:pass@ shape): stored and logged redacted.
            from sentinel.alerts.redact import redact

            who = ProcInfo(**{**who.as_dict(), "cmdline": redact(who.cmdline)})
        if note:
            details["ignore_list"] = note
        when = utcnow()
        cur = self.db.execute(
            "INSERT INTO canary_events(canary_id, token, path, event_type, occurred_at, pid, process,"
            " cmdline, username, details, exe, attribution, suppressed) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)",
            (canary["id"], canary["token"], path, event_type, when, who.pid, who.name, who.cmdline,
             who.username, json.dumps(details) if details else None, who.exe, who.method, int(suppressed)),
        )
        self._append_log({"time": when, "event": event_type, "path": path, "token": canary["token"],
                          **who.as_dict(), "suppressed": suppressed, "details": details or None})
        if not suppressed:  # critical: alert now, not at the next heartbeat (never blocks this thread)
            from sentinel.alerts.engine import check_in_background

            check_in_background(self.cfg, self.db, force=True)
        if self.responder is not None:  # never blocks: the engine watches in its own thread
            try:
                self.responder.on_event({"id": cur.lastrowid, "canary_id": canary["id"], "path": path,
                                         "event_type": event_type, "occurred_at": when, "pid": who.pid,
                                         "process": who.name, "exe": who.exe, "username": who.username,
                                         "attribution": who.method, "suppressed": int(suppressed)})
            except Exception:
                swallowed("response engine")
        return True

    def _append_log(self, entry: dict[str, Any]) -> None:
        log = self.cfg.canary_log_path
        log.parent.mkdir(parents=True, exist_ok=True)
        fd = os.open(log, os.O_WRONLY | os.O_CREAT | os.O_APPEND, 0o600)
        with os.fdopen(fd, "a", encoding="utf-8") as fh:
            fh.write(json.dumps(entry) + "\n")

    # ---- fallback poller (non-Linux) ---------------------------------
    def _poll_atime(self) -> None:
        while not self._stop.wait(self.cfg.canary.poll_interval):
            for path, canary in list(self._by_path.items()):
                try:
                    at = os.stat(path).st_atime
                except OSError:
                    continue
                if at > self._atimes.get(path, at):
                    self.record(canary, path, "accessed")
                self._atimes[path] = at


def _stamp(path: str) -> tuple[int, ...] | None:
    """What a write or metadata change alters: mtime, ctime, size, inode, mode."""
    try:
        st = os.stat(path)
    except OSError:
        return None
    return (st.st_mtime_ns, st.st_ctime_ns, st.st_size, st.st_ino, st.st_mode)


class _Handler(FileSystemEventHandler):
    def __init__(self, watcher: CanaryWatcher) -> None:
        self.watcher = watcher

    def on_any_event(self, event: FileSystemEvent) -> None:
        try:
            self.watcher.handle(event)
        except Exception:  # never crash or make noise on the monitored machine
            swallowed("canary event handler")
