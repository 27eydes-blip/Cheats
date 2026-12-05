"""Who touched a canary: process capture, rolling snapshot, and the ignore list."""

from __future__ import annotations

import os
import stat
import sys
import threading
import time
from dataclasses import asdict, dataclass
from typing import Any

import psutil

from sentinel.logutil import swallowed

# Methods, best first:
#   fanotify-permission  pid from the kernel, process paused while captured (exact)
#   fanotify             pid from the kernel, details read right after (exact pid)
#   open-files           a process had the canary open when we looked (exact)
#   snapshot             pid known, process gone, details from the rolling snapshot
#   snapshot-cmdline     no pid; a recent process's command line names the canary (likely)
#   none                 not identified


@dataclass
class ProcInfo:
    pid: int | None = None
    name: str | None = None
    exe: str | None = None
    cmdline: str | None = None
    username: str | None = None
    ppid: int | None = None
    method: str = "none"

    def as_dict(self) -> dict[str, Any]:
        return asdict(self)


def capture_pid(pid: int, method: str) -> ProcInfo:
    """Read a live process's details (one /proc pass). Raises psutil.Error if it is gone."""
    p = psutil.Process(pid)
    with p.oneshot():
        info = ProcInfo(pid=pid, name=p.name(), ppid=p.ppid(), method=method)
        for attr, fn in (("exe", p.exe), ("username", p.username)):
            try:
                setattr(info, attr, fn() or None)
            except (psutil.AccessDenied, psutil.ZombieProcess, OSError):
                pass
        try:
            info.cmdline = " ".join(p.cmdline())[:500] or None
        except (psutil.AccessDenied, psutil.ZombieProcess, OSError):
            pass
    return info


def find_open(path: str, exclude: set[int]) -> ProcInfo | None:
    """A process that currently has ``path`` open (read-only /proc scan)."""
    for proc in psutil.process_iter(["pid"]):
        pid = proc.info["pid"]
        if pid in exclude:
            continue
        try:
            if any(f.path == path for f in proc.open_files()):
                return capture_pid(pid, "open-files")
        except (psutil.Error, OSError):
            continue
    return None


class ProcessSnapshot:
    """Rolling map of recently seen processes, so a pid (or a command line that
    names a canary) can still be resolved after the process has exited."""

    def __init__(self, interval: float = 1.0, keep_seconds: float = 120.0) -> None:
        self.interval = interval
        self.keep_seconds = keep_seconds
        self._procs: dict[int, tuple[float, ProcInfo]] = {}
        self._lock = threading.Lock()
        self._stop = threading.Event()
        self._thread: threading.Thread | None = None

    def refresh(self) -> None:
        now = time.monotonic()
        seen: dict[int, ProcInfo] = {}
        for p in psutil.process_iter(["pid", "name", "exe", "cmdline", "username", "ppid"]):
            i = p.info
            seen[i["pid"]] = ProcInfo(
                pid=i["pid"], name=i["name"], exe=i.get("exe") or None,
                cmdline=" ".join(i.get("cmdline") or [])[:500] or None,
                username=i.get("username"), ppid=i.get("ppid"), method="snapshot",
            )
        with self._lock:
            for pid, info in seen.items():
                self._procs[pid] = (now, info)
            for pid in [p for p, (t, _) in self._procs.items() if now - t > self.keep_seconds]:
                del self._procs[pid]

    def get(self, pid: int) -> ProcInfo | None:
        with self._lock:
            hit = self._procs.get(pid)
        return ProcInfo(**{**hit[1].as_dict(), "method": "snapshot"}) if hit else None

    def by_cmdline(self, needles: list[str], exclude: set[int], within: float = 10.0) -> ProcInfo | None:
        now = time.monotonic()
        with self._lock:
            items = sorted(self._procs.items(), key=lambda kv: -kv[1][0])
        live = [(pid, info) for pid, (seen_at, info) in items
                if pid not in exclude and now - seen_at <= within and info.cmdline]
        # Needles go from most to least specific (full path, then bare file name): a process naming the
        # canary's full path beats one that only mentions a file of the same name somewhere else.
        for n in needles:
            for _pid, info in live:
                if n and n in info.cmdline:
                    return ProcInfo(**{**info.as_dict(), "method": "snapshot-cmdline"})
        return None

    def start(self) -> None:
        self._thread = threading.Thread(target=self._loop, name="canary-snapshot", daemon=True)
        self._thread.start()

    def stop(self) -> None:
        self._stop.set()
        if self._thread is not None:
            self._thread.join(timeout=5)

    def _loop(self) -> None:
        while True:
            try:
                self.refresh()
            except Exception:
                swallowed("process snapshot refresh")
            if self._stop.wait(self.interval):
                return


def trusted_executable(exe: str | None) -> bool:
    """Is ``exe`` a system binary an attacker cannot have planted without admin rights?

    POSIX: owned by root, its directory owned by root, neither group/world writable.
    Windows: under the Windows or Program Files directories.
    """
    if not exe:
        return False
    if sys.platform.startswith("win"):
        roots = [os.environ.get(k, "") for k in ("SystemRoot", "ProgramFiles", "ProgramFiles(x86)")]
        e = os.path.normcase(exe)
        return any(r and e.startswith(os.path.normcase(r) + os.sep) for r in roots)
    try:
        for p in (exe, os.path.dirname(exe)):
            st = os.stat(p)
            if st.st_uid != 0 or st.st_mode & (stat.S_IWGRP | stat.S_IWOTH):
                return False
    except OSError:
        return False
    return True


class IgnoreList:
    """Known benign accessors (backup tools, search indexers).

    Entries with a path separator match the executable path exactly. Bare names
    match the process name, but only if its executable is a trusted system binary
    (see ``trusted_executable``), so naming a malicious binary "updatedb" in a
    home directory does not hide it.
    """

    def __init__(self, entries: list[str]) -> None:
        self.paths = {os.path.normcase(e) for e in entries if "/" in e or "\\" in e}
        self.names = {e.lower() for e in entries if "/" not in e and "\\" not in e}

    def check(self, info: ProcInfo | None) -> tuple[bool, str | None]:
        """Return (suppress, note)."""
        if info is None or info.pid is None:
            return False, None
        if info.exe and os.path.normcase(info.exe) in self.paths:
            return True, f"ignored process (exe {info.exe})"
        if info.name and info.name.lower() in self.names:
            if trusted_executable(info.exe):
                return True, f"ignored process ({info.name})"
            return False, f"name '{info.name}' is on the ignore list but {info.exe or 'its executable'} is not a trusted system binary"
        return False, None
