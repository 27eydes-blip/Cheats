"""Real-time scanning: ``sentinel watch-files <paths>``.

Event sources: watchdog (inotify on Linux, FSEvents on macOS, ReadDirectoryChangesW
on Windows), plus fanotify close-after-write events on Linux when running as root
(``[realtime] fanotify = "auto"``). Both only feed paths into one queue; the scan
itself is the same engine, allowlist, cache and quarantine rules as ``sentinel scan``.

Flow: event -> pending (debounced: one entry per path) -> settled (no event for
``settle_delay`` seconds and size/mtime unchanged since the last look) -> batch
scan -> record -> quarantine.

Backpressure: at most ``max_pending`` files wait. Beyond that, events are dropped
and the watched root they belong to is marked for one rescan once the queue has
drained (cheap: unchanged files are cache hits). A directory created or moved in
is walked once, since its files produce no events of their own.

Loop safety: the data directory (DB, vault, cache, logs, rules) is never watched
into, canary baits are never opened, and after a quarantine the placeholder's
exact stat (inode, size, mtime, ctime) is remembered: the events caused by
writing it are recognised and skipped. A file the user restored from quarantine
(same SHA-256 as a record marked "restored") is reported but not quarantined again.

Crash safety: every stage catches and counts its own errors; a dead observer is
restarted from the heartbeat thread; a missed heartbeat shows FILE WATCHER DOWN.
"""

from __future__ import annotations

import os
import stat
import sys
import threading
import time
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Callable, Iterable

from sentinel.canary import health
from sentinel.config import Config
from sentinel.core import ScanSummary, build_scanner, protected_paths, record_results
from sentinel.db import Database, utcnow
from sentinel.scanner.cache import stat_key
from sentinel.scanner.engine import FileResult, Scanner, _is_under, _norm
from sentinel.scanner.yara_rules import BUNDLED_RULES_DIR
from sentinel.logutil import swallowed

MAX_DIR_WALK = 20000  # files taken from one created/moved-in directory or one overflow rescan


@dataclass
class _Pending:
    last_event: float
    last_stat: tuple[int, int] | None = None  # (size, mtime_ns) at the previous settle check


@dataclass
class WatchStats:
    events: int = 0
    ignored: int = 0
    dropped: int = 0
    scanned: int = 0
    flagged: int = 0
    quarantined: int = 0
    suppressed: int = 0
    errors: int = 0
    rescans: int = 0
    last_error: str = ""
    notices: list[str] = field(default_factory=list)

    def note(self, msg: str) -> None:
        self.notices.append(msg)
        del self.notices[:-50]


class FileWatcher:
    def __init__(self, cfg: Config, db: Database, paths: Iterable[str | Path], scanner: Scanner | None = None,
                 quarantine: bool | None = None, fanotify: str | None = None,
                 clock: Callable[[], float] = time.monotonic, log: Callable[[str], None] = lambda m: None,
                 warn: Callable[[str], None] | None = None) -> None:
        self.cfg = cfg
        self.db = db
        self.rc = cfg.realtime
        self.roots = [Path(os.path.realpath(p)) for p in paths]
        if not self.roots:
            raise ValueError("no paths to watch: give them on the command line or in [realtime] paths")
        for r in self.roots:
            if not r.is_dir():
                raise ValueError(f"not a directory: {r}")
        self.scanner = scanner or build_scanner(cfg)
        for r in self.roots:
            self.scanner.check_target(r)  # refuses /proc etc.
        self.do_quarantine = (cfg.quarantine.auto_quarantine and self.rc.quarantine) if quarantine is None \
            else quarantine
        self.fanotify_mode = (fanotify or self.rc.fanotify).lower()
        self.clock = clock
        self.log = log
        # Warnings that must be seen even without --verbose (one line each, once).
        self.warn = warn if warn is not None else (lambda m: print(m, file=sys.stderr, flush=True))
        self._blocked_warned = False
        self.stats = WatchStats()
        self.ignore_roots = sorted({_norm(p) for p in (
            cfg.data_dir, cfg.quarantine_dir, cfg.rules_dir, cfg.rulesets_dir, BUNDLED_RULES_DIR,
            *self.rc.ignore_paths)}, key=len, reverse=True)
        self.protected: set[str] = set()
        self.refresh_protected()
        self._pending: dict[str, _Pending] = {}
        self._dirs: set[str] = set()       # created / moved-in directories to walk once
        self._overflow: set[str] = set()   # roots to rescan after events were dropped
        self._suppress: dict[str, tuple[int, int, int, int, int]] = {}
        self._lock = threading.Lock()
        self._wake = threading.Event()
        self._stop = threading.Event()
        self._threads: list[threading.Thread] = []
        self._observer: Any = None
        self._fan: Any = None
        self.fanotify_error: str | None = None
        self._started_at = utcnow()
        self.summary = ScanSummary(0, "")

    # ---- filtering ---------------------------------------------------------------
    def refresh_protected(self) -> None:
        self.protected = {_norm(p) for p in protected_paths(self.db)}

    def ignored(self, path: str) -> bool:
        p = _norm(path)
        if p in self.protected or _is_under(p, self.ignore_roots):
            return True
        return _is_under(p, [_norm(r) for r in self.roots]) is None

    def _root_of(self, path: str) -> str | None:
        return _is_under(_norm(path), sorted((_norm(r) for r in self.roots), key=len, reverse=True))

    # ---- event intake (any thread) ------------------------------------------------------
    def notify(self, path: str, is_dir: bool = False) -> None:
        """A file (or directory) was created, written, closed after writing, or moved in."""
        self.stats.events += 1
        if self.ignored(path):
            self.stats.ignored += 1
            return
        with self._lock:
            if is_dir:
                self._dirs.add(path)
            elif path in self._pending:
                self._pending[path].last_event = self.clock()
            elif len(self._pending) >= self.rc.max_pending:
                self.stats.dropped += 1
                root = self._root_of(path)
                if root:
                    self._overflow.add(root)
            else:
                self._pending[path] = _Pending(self.clock())
        self._wake.set()

    # ---- settling -----------------------------------------------------------------------
    def settled(self, now: float | None = None) -> list[str]:
        """Pop the files that are ready to scan."""
        now = self.clock() if now is None else now
        ready: list[str] = []
        with self._lock:
            for path, p in list(self._pending.items()):
                if now - p.last_event < self.rc.settle_delay:
                    continue
                try:
                    st = os.lstat(path)
                except OSError:
                    del self._pending[path]  # gone (deleted or moved away)
                    continue
                cur = (st.st_size, st.st_mtime_ns)
                if p.last_stat is not None and p.last_stat != cur:
                    p.last_stat, p.last_event = cur, now  # still being written: wait another round
                    continue
                if p.last_stat is None and self.rc.settle_delay > 0:
                    p.last_stat, p.last_event = cur, now  # first look: confirm on the next round
                    continue
                del self._pending[path]
                ready.append(path)
            dirs, self._dirs = self._dirs, set()
            overflow = set()
            if not self._pending:
                overflow, self._overflow = self._overflow, set()
        for d in sorted(dirs | overflow):
            ready += self._walk(d, rescan=d in overflow)
        return ready

    def _walk(self, directory: str, rescan: bool) -> list[str]:
        out: list[str] = []
        if rescan:
            self.stats.rescans += 1
            self.stats.note(f"events were dropped (more than {self.rc.max_pending} pending); rescanned {directory}")
        try:
            for p in self.scanner.iter_files(Path(directory), skip_dirs=[Path(r) for r in self.ignore_roots]):
                if len(out) >= MAX_DIR_WALK:
                    self.stats.note(f"{directory}: more than {MAX_DIR_WALK} files; the rest wait for their own events")
                    break
                if not self.ignored(str(p)):
                    out.append(str(p))
        except (OSError, ValueError) as exc:
            self.stats.errors += 1
            self.stats.last_error = f"walk {directory}: {exc}"
        return out

    # ---- scanning -----------------------------------------------------------------------
    def _suppressed(self, path: str) -> bool:
        key = self._suppress.get(path)
        if key is None:
            return False
        try:
            st = os.lstat(path)
        except OSError:
            self._suppress.pop(path, None)
            return True
        if stat_key(st) == key:
            return True  # the placeholder we wrote, unchanged
        self._suppress.pop(path, None)  # rewritten since: scan it
        return False

    def _restored_reason(self, r: FileResult) -> str | None:
        row = self.db.query_one("SELECT id FROM quarantine WHERE sha256=? AND status='restored' ORDER BY id DESC",
                                (r.sha256,))
        if row:
            return f"same content as quarantine record #{row['id']}, which was restored by the user"
        return None

    def _ensure_scan_record(self) -> None:
        if not self.summary.scan_id:
            label = "real-time: " + ", ".join(str(r) for r in self.roots)
            self.summary = ScanSummary(self.db.start_scan(label), label)

    def process(self, paths: list[str]) -> list[FileResult]:
        """Scan settled paths (deduplicated, filtered) and act on the results."""
        todo, seen = [], set()
        for p in paths:
            if p in seen or self.ignored(p):
                continue
            seen.add(p)
            if self._suppressed(p):
                self.stats.suppressed += 1
                continue
            try:
                if not stat.S_ISREG(os.lstat(p).st_mode):
                    continue
            except OSError:
                continue
            todo.append(Path(p))
        if not todo:
            return []
        results = self.scanner.scan_paths(todo)
        self._ensure_scan_record()
        batch = ScanSummary(self.summary.scan_id, self.summary.target, results=results)
        record_results(self.cfg, self.db, self.scanner, batch, self.do_quarantine,
                       may_quarantine=self._restored_reason,
                       store=lambda r: self.rc.record_clean or r.score > 0 or bool(r.error) or bool(r.note),
                       by="file-watcher")
        if batch.quarantine_blocked and not self._blocked_warned:
            self._blocked_warned = True
            n = len(batch.quarantine_errors)
            self.warn(f"WARNING: quarantine refused for {n} file(s), flagged only: {batch.quarantine_blocked.splitlines()[0]}")
        elif batch.quarantined:
            self._blocked_warned = False  # fixed (key set): warn again if it breaks later
        for r, _ in batch.quarantined:
            try:
                self._suppress[r.path] = stat_key(os.lstat(r.path))
            except OSError:
                pass  # no placeholder (disabled): nothing will be rescanned
        for msg in batch.notices:
            self.stats.note(msg)
            self.log(msg)
        for r, err in batch.quarantine_errors:
            self.log(f"quarantine failed: {r.path}: {err}")
        s = self.summary
        s.results += [r for r in results if r.score > 0 or r.error]  # keep memory bounded
        s.quarantined += batch.quarantined
        s.quarantine_errors += batch.quarantine_errors
        self.stats.scanned += len(results)
        self.stats.flagged += sum(1 for r in results if r.score > 0)
        self.stats.quarantined += len(batch.quarantined)
        self.stats.errors += sum(1 for r in results if r.error) + len(batch.quarantine_errors)
        self.db.finish_scan(s.scan_id, self.stats.scanned, self.stats.flagged, self.stats.quarantined,
                            self.stats.errors)
        for r in results:
            if r.score > 0:
                self.log(f"{r.score:>3} {r.path}")
        return results

    def drain(self, now: float | None = None) -> list[FileResult]:
        """Process everything that has settled (used by the loop and by tests)."""
        out: list[FileResult] = []
        ready = self.settled(now)
        for i in range(0, len(ready), max(1, self.rc.batch_size)):
            out += self.process(ready[i:i + self.rc.batch_size])
        return out

    # ---- threads ----------------------------------------------------------------------------
    def _scan_loop(self) -> None:
        tick = max(0.05, min(0.5, self.rc.settle_delay / 4 or 0.05))
        while not self._stop.is_set():
            self._wake.wait(tick)
            self._wake.clear()
            try:
                self.drain()
            except Exception as exc:  # never die: count it, keep watching
                self.stats.errors += 1
                self.stats.last_error = f"{type(exc).__name__}: {exc}"
                self.log(f"error: {self.stats.last_error}")

    def _heartbeat_loop(self) -> None:
        while not self._stop.wait(self.rc.heartbeat_interval):
            try:
                self.refresh_protected()
                if self._observer is not None and not self._observer.is_alive():
                    self.stats.note("watchdog observer died; restarting it")
                    self._start_observer()
                self._beat()
            except Exception:  # a missed beat shows up as FILE WATCHER DOWN
                swallowed("file watcher heartbeat")
            from sentinel.alerts.engine import check_in_background

            check_in_background(self.cfg, self.db)  # alerts even when the scheduler is not installed

    def _beat(self) -> None:
        health.beat(self.db, len(self.roots), self.mode, self._started_at, name=health.FILE_WATCHER)

    @property
    def mode(self) -> str:
        parts = ["watchdog"]
        if self._fan is not None:
            parts.append("fanotify")
        return "+".join(parts)

    def _start_observer(self) -> None:
        from watchdog.events import FileSystemEventHandler
        from watchdog.observers import Observer

        watcher = self

        class Handler(FileSystemEventHandler):
            def on_any_event(self, event: Any) -> None:
                kind = event.event_type
                if kind in ("deleted", "opened", "closed_no_write"):
                    return
                path = getattr(event, "dest_path", "") if kind == "moved" else event.src_path
                if not path:
                    return
                if isinstance(path, bytes):
                    path = os.fsdecode(path)
                if event.is_directory:
                    if kind in ("created", "moved"):
                        watcher.notify(path, is_dir=True)
                    return
                watcher.notify(path)

        obs = Observer()
        for r in self.roots:
            obs.schedule(Handler(), str(r), recursive=True)
        obs.daemon = True
        obs.start()
        self._observer = obs

    def _start_fanotify(self) -> None:
        if self.fanotify_mode == "off" or not sys.platform.startswith("linux"):
            return
        try:
            self._fan = MountWriteSource(self.notify, [str(r) for r in self.roots])
            self._fan.start()
        except Exception as exc:  # not root, old kernel, seccomp: watchdog alone still works
            self.fanotify_error = str(exc)
            self._fan = None
            if self.fanotify_mode == "on":
                raise

    def check_quarantine_key(self) -> str | None:
        """At start-up: say once, loudly, if flagged files cannot be quarantined."""
        if not self.do_quarantine:
            return None
        from sentinel import keystore

        why = keystore.quarantine_blocker(self.cfg, self.db)
        if why:
            keystore.record_blocked(self.db, why, "file-watcher")
            self.warn(f"WARNING: file watcher cannot quarantine (files will only be flagged): {why}")
        else:
            keystore.clear_blocked(self.db)
        return why

    def start(self) -> None:
        self.check_quarantine_key()
        self._start_fanotify()
        self._start_observer()
        self._beat()
        health.mark_started(self.db, health.FILE_WATCHER)
        for target, name in ((self._scan_loop, "files-scan"), (self._heartbeat_loop, "files-heartbeat")):
            t = threading.Thread(target=target, name=name, daemon=True)
            t.start()
            self._threads.append(t)

    def stop(self) -> None:
        self._stop.set()
        self._wake.set()
        if self._observer is not None:
            try:
                self._observer.stop()
                self._observer.join(5)
            except Exception:  # nosec B110 - observer shutdown
                pass
        if self._fan is not None:
            self._fan.stop()
        for t in self._threads:
            t.join(10)
        if self.scanner.cache is not None:
            self.scanner.cache.flush()
        try:
            health.mark_stopped(self.db, name=health.FILE_WATCHER)
        except Exception:  # nosec B110 - best-effort 'stopped' mark at shutdown
            pass

    def run_forever(self) -> None:
        import signal

        def _term(*_: Any) -> None:
            raise KeyboardInterrupt

        try:
            signal.signal(signal.SIGTERM, _term)
        except (ValueError, OSError):
            pass
        self.start()
        try:
            while not self._stop.wait(1.0):
                pass
        except KeyboardInterrupt:
            pass
        finally:
            self.stop()


class MountWriteSource:
    """fanotify FAN_CLOSE_WRITE on the mounts of the watched roots (Linux, root only).

    Catches writes that inotify can miss (e.g. through another mount of the same
    filesystem, or in a different mount namespace). Events from Sentinel's own
    process are ignored. Each event fd is only used to read its path, then closed.
    """

    FAN_MARK_MOUNT = 0x10

    def __init__(self, notify: Callable[[str], None], roots: list[str]) -> None:
        from sentinel.canary import fanotify as F

        self.F = F
        self._lib = F._libc()
        fd = self._lib.fanotify_init(F.FAN_CLASS_NOTIF | F.FAN_CLOEXEC | F.FAN_NONBLOCK,
                                     os.O_RDONLY | getattr(os, "O_LARGEFILE", 0) | getattr(os, "O_CLOEXEC", 0))
        if fd < 0:
            raise OSError(ctypes_errno(), "fanotify_init failed (needs root)")
        self.fd = fd
        self.notify = notify
        self._own = os.getpid()
        self._stop = threading.Event()
        self._thread: threading.Thread | None = None
        for r in roots:
            if self._lib.fanotify_mark(fd, F.FAN_MARK_ADD | self.FAN_MARK_MOUNT, F.FAN_CLOSE_WRITE, F.AT_FDCWD,
                                       os.fsencode(r)) != 0:
                err = ctypes_errno()
                os.close(fd)
                raise OSError(err, f"fanotify_mark failed for {r}")

    def start(self) -> None:
        self._thread = threading.Thread(target=self._loop, name="files-fanotify", daemon=True)
        self._thread.start()

    def stop(self) -> None:
        self._stop.set()
        if self._thread is not None:
            self._thread.join(3)
        try:
            os.close(self.fd)
        except OSError:
            pass

    def _loop(self) -> None:
        import select

        F = self.F
        while not self._stop.is_set():
            r, _, _ = select.select([self.fd], [], [], 0.5)
            if not r:
                continue
            try:
                buf = os.read(self.fd, 64 * 1024)
            except BlockingIOError:
                continue
            except OSError:
                return
            off = 0
            while off + F.METADATA.size <= len(buf):
                event_len, vers, _, _, mask, efd, pid = F.METADATA.unpack_from(buf, off)
                if event_len < F.METADATA.size:
                    break
                off += event_len
                if efd < 0:
                    continue
                try:
                    if pid != self._own:
                        path = os.readlink(f"/proc/self/fd/{efd}")
                        if not path.endswith(" (deleted)"):
                            self.notify(path)
                except OSError:
                    pass
                finally:
                    os.close(efd)


def ctypes_errno() -> int:
    import ctypes

    return ctypes.get_errno()
