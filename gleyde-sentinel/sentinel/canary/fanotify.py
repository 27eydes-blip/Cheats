"""Linux fanotify source: canary access events that carry the accessor's pid.

Needs CAP_SYS_ADMIN (root). Two modes:

* ``permission`` (default): the canary open is reported as FAN_OPEN_PERM. The
  kernel pauses the opening process until we answer, so even a 1 ms ``cat`` is
  still alive while we read its name, user and command line. We always answer
  ALLOW right after that (microseconds to a millisecond): access is never
  denied and the opener sees nothing unusual. Caveat: if the watcher process is
  frozen (SIGSTOP, debugger), opens of canary files block until it resumes or
  exits; the kernel releases them when the fanotify descriptor closes.
* ``notify``: plain FAN_OPEN. Never blocks anyone; short-lived processes may
  have exited before they can be identified (the pid is still recorded).

Marks are per inode: a canary that is deleted and recreated must be re-marked
(``update`` does this on every heartbeat refresh).
"""

from __future__ import annotations

from sentinel.logutil import swallowed

import ctypes
import ctypes.util
import os
import select
import struct
import sys
import threading
from typing import Callable

FAN_CLOEXEC = 0x01
FAN_NONBLOCK = 0x02
FAN_CLASS_NOTIF = 0x00
FAN_CLASS_CONTENT = 0x04
FAN_MARK_ADD = 0x01
FAN_MARK_REMOVE = 0x02
FAN_MARK_FLUSH = 0x80
FAN_MODIFY = 0x02
FAN_CLOSE_WRITE = 0x08
FAN_CLOSE_NOWRITE = 0x10
FAN_OPEN = 0x20
FAN_Q_OVERFLOW = 0x4000
FAN_OPEN_PERM = 0x10000
FAN_ALLOW = 0x01
FAN_NOFD = -1
AT_FDCWD = -100
METADATA = struct.Struct("=IBBHQii")
RESPONSE = struct.Struct("=iI")
METADATA_VERSION = 3

LABELS = (
    (FAN_OPEN_PERM, "opened"),
    (FAN_OPEN, "opened"),
    (FAN_CLOSE_NOWRITE, "read_closed"),
    (FAN_CLOSE_WRITE, "write_closed"),
    (FAN_MODIFY, "modified"),
)

# callback(path, label, pid, captured_info_or_None)
Callback = Callable[[str, str, int, object], None]
# called while a permission event is pending: must be fast, must not open canaries
Capture = Callable[[int], object]


class FanotifyUnavailable(Exception):
    pass


def _libc():
    if not sys.platform.startswith("linux"):
        raise FanotifyUnavailable("fanotify is Linux-only")
    lib = ctypes.CDLL(ctypes.util.find_library("c") or None, use_errno=True)
    if not hasattr(lib, "fanotify_init"):
        raise FanotifyUnavailable("libc has no fanotify")
    lib.fanotify_init.argtypes = [ctypes.c_uint, ctypes.c_uint]
    lib.fanotify_mark.argtypes = [ctypes.c_int, ctypes.c_uint, ctypes.c_uint64, ctypes.c_int, ctypes.c_char_p]
    return lib


class FanotifySource:
    def __init__(self, callback: Callback, capture: Capture, permission: bool = True) -> None:
        self._lib = _libc()
        self.callback = callback
        self.capture = capture
        self.permission = permission
        cls = FAN_CLASS_CONTENT if permission else FAN_CLASS_NOTIF
        flags = os.O_RDONLY | getattr(os, "O_LARGEFILE", 0) | getattr(os, "O_CLOEXEC", 0)
        fd = self._lib.fanotify_init(cls | FAN_CLOEXEC | FAN_NONBLOCK, flags)
        if fd < 0:
            err = ctypes.get_errno()
            raise FanotifyUnavailable(f"fanotify_init failed: {os.strerror(err)} (needs root/CAP_SYS_ADMIN)")
        self.fd = fd
        self.mask = (FAN_OPEN_PERM if permission else FAN_OPEN) | FAN_CLOSE_NOWRITE | FAN_CLOSE_WRITE | FAN_MODIFY
        self._paths: set[str] = set()
        self._stop = threading.Event()
        self._thread: threading.Thread | None = None
        self._own_pid = os.getpid()

    @property
    def mode(self) -> str:
        return "fanotify-permission" if self.permission else "fanotify"

    def _mark(self, path: str, add: bool) -> bool:
        flag = FAN_MARK_ADD if add else FAN_MARK_REMOVE
        return self._lib.fanotify_mark(self.fd, flag, self.mask, AT_FDCWD, os.fsencode(path)) == 0

    def update(self, paths: set[str]) -> list[str]:
        """Mark exactly ``paths`` (re-marking all, so recreated files are covered). Returns failures."""
        self._lib.fanotify_mark(self.fd, FAN_MARK_FLUSH, 0, AT_FDCWD, None)
        failed = [p for p in sorted(paths) if not self._mark(p, True)]
        self._paths = set(paths) - set(failed)
        return failed

    def start(self) -> None:
        self._thread = threading.Thread(target=self._loop, name="canary-fanotify", daemon=True)
        self._thread.start()

    def stop(self) -> None:
        self._stop.set()
        if self._thread is not None:
            self._thread.join(timeout=5)
        try:
            os.close(self.fd)  # releases any process still waiting on a permission event
        except OSError:
            pass

    def _loop(self) -> None:
        while not self._stop.is_set():
            try:
                ready, _, _ = select.select([self.fd], [], [], 0.5)
            except (OSError, ValueError):
                return
            if not ready:
                continue
            try:
                buf = os.read(self.fd, 64 * 1024)
            except BlockingIOError:
                continue
            except OSError:
                return
            self._handle_buffer(buf)

    def _handle_buffer(self, buf: bytes) -> None:
        off = 0
        while off + METADATA.size <= len(buf):
            event_len, version, _, _, mask, efd, pid = METADATA.unpack_from(buf, off)
            if event_len < METADATA.size or version != METADATA_VERSION:
                return
            off += event_len
            if efd == FAN_NOFD or mask & FAN_Q_OVERFLOW:
                continue
            info = None
            try:
                path = os.readlink(f"/proc/self/fd/{efd}")
                if mask & FAN_OPEN_PERM and pid != self._own_pid:
                    try:
                        info = self.capture(pid)  # the opener is paused right now
                    except Exception:
                        info = None
            except OSError:
                path = ""
            finally:
                if mask & FAN_OPEN_PERM:
                    try:
                        os.write(self.fd, RESPONSE.pack(efd, FAN_ALLOW))  # never deny
                    except OSError:
                        pass
                os.close(efd)
            if not path or pid == self._own_pid:
                continue
            for bit, label in LABELS:
                if mask & bit:
                    try:
                        self.callback(path, label, pid, info)
                    except Exception:
                        swallowed("fanotify event handler")
