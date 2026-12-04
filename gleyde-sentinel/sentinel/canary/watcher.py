"""Silent canary watcher.

Watches bait files with watchdog and records every access to SQLite and a
local JSONL log. It never prints, pops up, notifies or touches the bait files,
so nothing on the monitored machine reveals that the trap fired.

Detection:
* Linux (inotify): open, read-and-close, modify, delete, move and metadata events.
* Other platforms: modify/delete/move from watchdog plus an access-time poller.
* Copies: a new file appearing in a watched directory that contains a bait
  token is logged as ``copy_detected``. Copies made to other directories show
  up as ``opened`` + ``read_closed`` on the bait itself.

Attribution (pid, process, user) is best effort: the process list is checked
for anyone holding the bait open at the moment of the event. A process that
has already closed the file, or one owned by another user while Sentinel runs
unprivileged, is recorded as unknown.
"""

from __future__ import annotations

import json
import os
import sys
import threading
import time
from dataclasses import asdict, dataclass
from pathlib import Path
from typing import Any

import psutil
from watchdog.events import FileSystemEvent, FileSystemEventHandler
from watchdog.observers import Observer

from sentinel.canary import health
from sentinel.config import Config
from sentinel.db import Database, utcnow

EVENT_LABELS = {
    "opened": "opened",
    "closed_no_write": "read_closed",
    "closed": "write_closed",
    "modified": "modified",
    "deleted": "deleted",
    "moved": "moved",
    "attrib": "metadata_changed",
}
TOKEN_SCAN_BYTES = 4 * 1024 * 1024


@dataclass
class Attribution:
    pid: int | None = None
    process: str | None = None
    cmdline: str | None = None
    username: str | None = None


def attribute(path: str, exclude_pids: set[int] | None = None) -> Attribution:
    """Find a process that currently has ``path`` open (best effort, read-only /proc scan)."""
    exclude = exclude_pids or set()
    for proc in psutil.process_iter(["pid", "name", "username", "cmdline"]):
        if proc.info["pid"] in exclude:
            continue
        try:
            if any(f.path == path for f in proc.open_files()):
                return Attribution(
                    pid=proc.info["pid"],
                    process=proc.info["name"],
                    cmdline=" ".join(proc.info["cmdline"] or [])[:500] or None,
                    username=proc.info["username"],
                )
        except (psutil.AccessDenied, psutil.NoSuchProcess, psutil.ZombieProcess, OSError):
            continue
    return Attribution()


class CanaryWatcher:
    def __init__(self, cfg: Config, db: Database, attribute_processes: bool = True) -> None:
        self.cfg = cfg
        self.db = db
        self.attribute_processes = attribute_processes
        self._own_pid = os.getpid()
        self._by_path: dict[str, dict[str, Any]] = {}
        self._tokens: dict[bytes, dict[str, Any]] = {}
        self._last: dict[tuple[str, str], float] = {}
        self._atimes: dict[str, float] = {}
        self._lock = threading.Lock()
        self._stop = threading.Event()
        self._observer: Any = None
        self._poller: threading.Thread | None = None
        self._heart: threading.Thread | None = None
        self._started_at = utcnow()
        self.mode = "inotify" if sys.platform.startswith("linux") else "poll"
        self.reload()

    # ---- lifecycle -----------------------------------------------------
    def reload(self) -> None:
        canaries = self.db.active_canaries()
        self._by_path = {c["path"]: c for c in canaries}
        self._tokens = {c["token"].encode(): c for c in canaries}
        for p in self._by_path:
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

    def start(self) -> None:
        self._start_observer()
        if not sys.platform.startswith("linux"):
            self._poller = threading.Thread(target=self._poll_atime, name="canary-atime", daemon=True)
            self._poller.start()
        health.beat(self.db, self.canary_count, self.mode, self._started_at)
        self._heart = threading.Thread(target=self._heartbeat_loop, name="canary-heartbeat", daemon=True)
        self._heart.start()

    def stop(self) -> None:
        self._stop.set()
        self._stop_observer()
        for t in (self._poller, self._heart):
            if t is not None:
                t.join(timeout=5)
        try:
            health.mark_stopped(self.db)
        except Exception:
            pass

    def _heartbeat_loop(self) -> None:
        while not self._stop.wait(self.cfg.canary.heartbeat_interval):
            try:
                self.refresh_canaries()
                health.beat(self.db, self.canary_count, self.mode, self._started_at)
            except Exception:  # keep beating silently; a missing beat surfaces as WATCHER DOWN
                pass

    def refresh_canaries(self) -> bool:
        """Pick up canaries deployed or retired since start. Returns True if the set changed."""
        current = {c["path"] for c in self.db.active_canaries()}
        if current == set(self._by_path):
            return False
        self.reload()
        if self._observer is not None:
            self._stop_observer()
            self._start_observer()
        return True

    def run_forever(self) -> None:
        self.start()
        try:
            while not self._stop.is_set():
                time.sleep(0.5)
        except KeyboardInterrupt:
            pass
        finally:
            self.stop()

    # ---- event handling ------------------------------------------------
    def handle(self, event: FileSystemEvent) -> None:
        if event.is_directory:
            return
        src = os.fsdecode(event.src_path)
        dest = os.fsdecode(getattr(event, "dest_path", "") or "")
        canary = self._by_path.get(src) or (self._by_path.get(dest) if dest else None)
        if canary is not None:
            label = EVENT_LABELS.get(event.event_type)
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

    def record(self, canary: dict[str, Any], path: str, event_type: str,
               details: dict[str, Any] | None = None) -> bool:
        """Log one event silently. Returns False if debounced."""
        now = time.monotonic()
        key = (path, event_type)
        with self._lock:
            if now - self._last.get(key, -1e9) < self.cfg.canary.debounce_seconds:
                return False
            self._last[key] = now
        who = attribute(path, {self._own_pid}) if self.attribute_processes else Attribution()
        if self.attribute_processes and who.pid is None:
            # The accessor already closed the file; record who was logged in as context.
            try:
                sessions = sorted({u.name for u in psutil.users()})
            except Exception:
                sessions = []
            details = {**(details or {}), "attribution": "process exited before lookup",
                       "logged_in_users": sessions}
        when = utcnow()
        self.db.execute(
            "INSERT INTO canary_events(canary_id, token, path, event_type, occurred_at, pid, process,"
            " cmdline, username, details) VALUES (?,?,?,?,?,?,?,?,?,?)",
            (canary["id"], canary["token"], path, event_type, when, who.pid, who.process,
             who.cmdline, who.username, json.dumps(details) if details else None),
        )
        self._append_log({"time": when, "event": event_type, "path": path, "token": canary["token"],
                          **asdict(who), "details": details})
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


class _Handler(FileSystemEventHandler):
    def __init__(self, watcher: CanaryWatcher) -> None:
        self.watcher = watcher

    def on_any_event(self, event: FileSystemEvent) -> None:
        try:
            self.watcher.handle(event)
        except Exception:  # never crash or make noise on the monitored machine
            pass
