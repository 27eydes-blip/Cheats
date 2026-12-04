"""Safe, bounded access to file bytes for content scanning.

Files are opened read-only without following symlinks or blocking on FIFOs, and
re-checked with ``fstat`` after opening. Large files are memory-mapped
(read-only) instead of being read into Python memory, so a 500 MB file costs
address space, not RAM. Nothing here executes or interprets file contents.
"""

from __future__ import annotations

import contextlib
import mmap
import os
import stat
from typing import Iterator

OPEN_FLAGS = (
    os.O_RDONLY
    | getattr(os, "O_NONBLOCK", 0)
    | getattr(os, "O_NOFOLLOW", 0)
    | getattr(os, "O_CLOEXEC", 0)
    | getattr(os, "O_BINARY", 0)
    | getattr(os, "O_NOCTTY", 0)
)


def open_regular(path: str | os.PathLike[str]) -> tuple[int, os.stat_result]:
    """Open ``path`` read-only. Raises OSError unless it is a regular file at open time."""
    fd = os.open(path, OPEN_FLAGS)
    try:
        st = os.fstat(fd)
        if not stat.S_ISREG(st.st_mode):
            raise OSError(f"not a regular file at open time: {path}")
    except BaseException:
        os.close(fd)
        raise
    return fd, st


@contextlib.contextmanager
def mapped(path: str | os.PathLike[str], max_bytes: int) -> Iterator[memoryview | bytes]:
    """Yield the first ``max_bytes`` of a regular file as a read-only buffer.

    Uses mmap where possible (no copy into Python memory) and falls back to a
    bounded read for files that cannot be mapped (empty files, some network or
    special filesystems).
    """
    fd, st = open_regular(path)
    mm: mmap.mmap | None = None
    try:
        size = min(st.st_size, max_bytes)
        if size <= 0:
            yield b""
            return
        try:
            mm = mmap.mmap(fd, 0, access=mmap.ACCESS_READ)
        except (OSError, ValueError):
            mm = None
        if mm is not None:
            view = memoryview(mm)[:size] if size < len(mm) else memoryview(mm)
            try:
                yield view
            finally:
                view.release()
        else:
            chunks, left = [], size
            while left > 0:
                b = os.read(fd, min(left, 1 << 20))
                if not b:
                    break
                chunks.append(b)
                left -= len(b)
            yield b"".join(chunks)
    finally:
        if mm is not None:
            try:
                mm.close()
            except BufferError:  # a view still refers to it; it is closed when collected
                pass
        os.close(fd)


def externals_for(path: str, filetype: str = "") -> dict[str, str]:
    """Values for the external variables community rules use (names only, never content)."""
    name = os.path.basename(path)
    ext = os.path.splitext(name)[1].lower()
    return {"filename": name, "filepath": os.path.dirname(path), "extension": ext,
            "filetype": filetype, "owner": ""}
