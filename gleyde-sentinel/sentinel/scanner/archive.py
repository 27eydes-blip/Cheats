"""Bounded, in-memory inspection of zip, tar and gzip files, and Office macro indicators.

Nothing is extracted to disk and nothing is executed: members are decompressed
into memory, in chunks, under hard limits, and handed to the same content
checks as ordinary files (EICAR, name tricks, type mismatch, YARA).

Zip-bomb protection: nesting depth, number of entries, bytes per member, total
decompressed bytes across all levels, and the compression ratio (declared and
actual) are all capped. Hitting a limit stops that part of the inspection and
leaves a 0-point note in the report; it never raises.
"""

from __future__ import annotations

import io
import tarfile
import time
import zipfile
import zlib
from dataclasses import dataclass, field
from pathlib import PurePosixPath
from typing import Any, Callable, Iterator

from sentinel.scanner.checks import CONTENT, Finding, gate_score
from sentinel.scanner.filetype import OFFICE, FileType, sniff

SCORE_MACROS = 15            # a macro project: a signal, never enough on its own
SCORE_MACROS_HIDDEN = 25     # macros inside a format that cannot run them (.docx etc.)
MACRO_FREE_EXT = {".docx", ".xlsx", ".pptx", ".dotx", ".xltx"}
# Stream names of a VBA project, as they appear in the OLE directory (UTF-16LE).
_VBA_OLE_MARKERS = ("_VBA_PROJECT".encode("utf-16-le"), "PROJECTwm".encode("utf-16-le"))
_CHUNK = 1 << 16


# Phase 3C: nesting is followed to max_depth (default 5). Depth is cheap to follow because every other limit
# is shared by all levels together: one entry count, one decompressed-byte budget and one deadline for the whole
# archive, plus the per-member size and ratio checks. Even a configured depth is capped at MAX_DEPTH. An archive
# nested deeper than the limit is itself a signal (SCORE_TOO_DEEP): it is a cheap way to hide a payload from
# scanners, and ordinary software almost never ships like that.
MAX_DEPTH = 8
SCORE_TOO_DEEP = 20


@dataclass
class Limits:
    max_depth: int = 5
    max_total: int = 128 * 1024 * 1024
    max_entries: int = 1000
    max_ratio: int = 100
    max_member: int = 16 * 1024 * 1024
    deadline: float = float("inf")  # time.monotonic() value
    threshold: int = 70  # quarantine threshold: members are gated one by one, like files


@dataclass
class Inspection:
    """What the inspector saw: members read, notes, and whether it finished."""
    members: int = 0
    bytes_out: int = 0
    notes: list[str] = field(default_factory=list)
    timed_out: bool = False
    ooxml: bool = False
    macros: list[str] = field(default_factory=list)
    too_deep: list[str] = field(default_factory=list)

    def note(self, msg: str) -> None:
        if msg not in self.notes and len(self.notes) < 20:
            self.notes.append(msg)


class _Stop(Exception):
    pass


def _bounded_read(fh: Any, limit: int) -> tuple[bytes, bool]:
    """Read at most ``limit`` bytes; (data, truncated)."""
    parts, total = [], 0
    while total <= limit:
        b = fh.read(min(_CHUNK, limit + 1 - total))
        if not b:
            return b"".join(parts), False
        parts.append(b)
        total += len(b)
    data = b"".join(parts)
    return data[:limit], True


class Inspector:
    def __init__(self, limits: Limits) -> None:
        self.lim = limits
        self.state = Inspection()

    # ---- budget --------------------------------------------------------------------
    def _budget(self) -> int:
        return max(0, self.lim.max_total - self.state.bytes_out)

    def _check_time(self) -> None:
        if time.monotonic() > self.lim.deadline:
            self.state.timed_out = True
            self.state.note("inspection time limit reached; remaining members not inspected")
            raise _Stop

    def _entry(self) -> None:
        self.state.members += 1
        if self.state.members > self.lim.max_entries:
            self.state.note(f"more than {self.lim.max_entries} archive entries; the rest were not inspected")
            raise _Stop

    def _take(self, n: int, where: str) -> None:
        self.state.bytes_out += n
        if self.state.bytes_out >= self.lim.max_total:
            self.state.note(f"{self.lim.max_total} decompressed bytes reached at {where}; inspection stopped "
                            "(possible decompression bomb)")
            raise _Stop

    # ---- containers ---------------------------------------------------------------------
    def members(self, data: Any, ft: FileType, label: str, depth: int = 1) -> Iterator[tuple[str, bytes]]:
        """Yield (display name, bytes) for every member, recursing into nested containers."""
        try:
            if ft.container == "zip":
                yield from self._zip(data, label, depth)
            elif ft.container == "tar":
                yield from self._tar(data, label, depth)
            elif ft.container == "gzip":
                yield from self._gzip(data, label, depth)
        except _Stop:
            raise
        except (zipfile.BadZipFile, tarfile.TarError, zlib.error, EOFError, OSError, ValueError,
                NotImplementedError, RuntimeError, KeyError, IndexError) as exc:
            self.state.note(f"{label}: could not be fully read ({type(exc).__name__})")

    def _nested(self, name: str, blob: bytes, depth: int) -> Iterator[tuple[str, bytes]]:
        yield name, blob
        ft = sniff(blob[:4096], name)
        if ft.container in ("zip", "tar", "gzip"):
            if depth >= min(self.lim.max_depth, MAX_DEPTH):
                if len(self.state.too_deep) < 5:
                    self.state.too_deep.append(name)
                return
            yield from self.members(blob, ft, name, depth + 1)

    def _zip(self, data: Any, label: str, depth: int) -> Iterator[tuple[str, bytes]]:
        with zipfile.ZipFile(io.BytesIO(data)) as zf:
            names = set()
            for info in zf.infolist():
                self._check_time()
                self._entry()
                names.add(info.filename)
                if info.is_dir():
                    continue
                name = f"{label}!/{info.filename}"
                if PurePosixPath(info.filename).name.lower() == "vbaproject.bin":
                    self.state.macros.append(name)
                if info.flag_bits & 0x1:
                    self.state.note(f"{name}: encrypted member not inspected")
                    continue
                if info.compress_size and info.file_size / info.compress_size > self.lim.max_ratio:
                    self.state.note(f"{name}: compression ratio {info.file_size // info.compress_size}:1 above "
                                    f"{self.lim.max_ratio}:1; not decompressed (possible zip bomb)")
                    continue
                limit = min(self.lim.max_member, self._budget())
                with zf.open(info) as fh:
                    blob, truncated = _bounded_read(fh, limit)
                if info.compress_size and len(blob) / info.compress_size > self.lim.max_ratio:
                    self.state.note(f"{name}: actual compression ratio above {self.lim.max_ratio}:1 "
                                    "(header lied); inspected only the first part")
                if truncated:
                    self.state.note(f"{name}: larger than {limit} bytes; only the first part inspected")
                self._take(len(blob), name)
                yield from self._nested(name, blob, depth)
            if "[Content_Types].xml" in names and depth == 1:
                self.state.ooxml = True

    def _tar(self, data: Any, label: str, depth: int) -> Iterator[tuple[str, bytes]]:
        with tarfile.open(fileobj=io.BytesIO(data), mode="r:") as tf:
            for m in tf:
                self._check_time()
                self._entry()
                if not m.isreg():
                    continue  # links, devices, directories: never followed or created
                name = f"{label}!/{m.name}"
                fh = tf.extractfile(m)  # a file object over the in-memory tar; nothing touches the disk
                if fh is None:
                    continue
                limit = min(self.lim.max_member, self._budget())
                blob, truncated = _bounded_read(fh, limit)
                if truncated:
                    self.state.note(f"{name}: larger than {limit} bytes; only the first part inspected")
                self._take(len(blob), name)
                yield from self._nested(name, blob, depth)

    def _gzip(self, data: Any, label: str, depth: int) -> Iterator[tuple[str, bytes]]:
        d = zlib.decompressobj(16 + zlib.MAX_WBITS)
        limit = min(self.lim.max_member, self._budget())
        out, total, src, pos = [], 0, memoryview(data), 0
        while pos < len(src) and total < limit:
            self._check_time()
            chunk = bytes(src[pos:pos + _CHUNK])
            pos += len(chunk)
            piece = d.decompress(chunk, limit - total)
            while piece:
                out.append(piece)
                total += len(piece)
                if total >= limit:
                    break
                piece = d.decompress(d.unconsumed_tail, limit - total) if d.unconsumed_tail else b""
            if d.eof:
                break
        blob = b"".join(out)
        if pos and total / max(pos, 1) > self.lim.max_ratio and not d.eof:
            self.state.note(f"{label}: compression ratio above {self.lim.max_ratio}:1; stopped (possible bomb)")
        elif total >= limit and not d.eof:
            self.state.note(f"{label}: decompressed data larger than {limit} bytes; only the first part inspected")
        self._entry()
        self._take(len(blob), label)
        inner = label[:-3] if label.lower().endswith(".gz") else (label[:-4] + ".tar" if label.lower().endswith(".tgz")
                                                                  else label + "!/data")
        ft = sniff(blob[:4096], inner)
        if ft.container == "tar":
            yield from self._tar(blob, inner, depth)
        else:
            yield from self._nested(inner, blob, depth)


def ole_macro_markers(data: Any) -> bool:
    """True if an OLE2 file contains a VBA project (directory names are UTF-16)."""
    buf = bytes(data[:32 * 1024 * 1024]) if not isinstance(data, bytes) else data
    return any(m in buf for m in _VBA_OLE_MARKERS)


def inspect(data: Any, ft: FileType, name: str, limits: Limits,
            analyze: Callable[[str, bytes], list[Finding]]) -> tuple[list[Finding], Inspection, FileType]:
    """Inspect a container. ``analyze(member name, bytes)`` returns the member's findings.

    Returns (findings, inspection state, refined file type). Member findings are
    re-labelled ``archive:<check>`` with the member path.

    Each member is scored like a file of its own (same checks, tiers and second-signal gate),
    and the archive carries the findings of its STRONGEST member. Signals from different members
    are not added together: one member with a suspicious name and another with a suspicious
    string are two weak files, not one strong one. Other flagged members are listed at 0 points.
    """
    insp = Inspector(limits)
    per_member: list[tuple[str, list[Finding]]] = []
    if ft.container == "ole":
        if ole_macro_markers(data):
            insp.state.macros.append(name)
    elif ft.container in ("zip", "tar", "gzip"):
        try:
            for member, blob in insp.members(data, ft, name):
                fs = analyze(member, blob)
                if fs:
                    per_member.append((member, fs))
        except _Stop:
            pass
    st = insp.state
    out: list[Finding] = []
    if per_member:
        def strength(item: tuple[str, list[Finding]]) -> tuple[int, int]:
            return gate_score(item[1], limits.threshold)[0], sum(f.points for f in item[1])

        ranked = sorted(per_member, key=strength, reverse=True)
        best_member, best = ranked[0]
        for f in best:
            out.append(Finding(f"archive:{f.check}", f.points, f"in {best_member}: {f.reason}", f.category,
                               info={**(f.info or {}), "member": best_member}))
        others = [m for m, fs in ranked[1:] if any(f.points > 0 for f in fs)]
        if others:
            out.append(Finding("archive_other_members", 0,
                               f"{len(others)} other flagged member(s), not added to the score: "
                               + ", ".join(others[:5]) + (" ..." if len(others) > 5 else ""), "info"))
    if st.ooxml and ft.container == "zip":
        ft = FileType(OFFICE, "Office Open XML document (zip)", "zip")
    if st.macros:
        ext = PurePosixPath(name).suffix.lower()
        hidden = ext in MACRO_FREE_EXT
        out.append(Finding("office_macros", SCORE_MACROS_HIDDEN if hidden else SCORE_MACROS,
                           ("VBA macro project inside a macro-free " + ext + " document" if hidden
                            else "Office document contains a VBA macro project") + " (signal only)",
                           CONTENT, info={"where": st.macros[:5]}))
    if st.too_deep:
        out.append(Finding("archive_too_deep", SCORE_TOO_DEEP,
                           f"archive nested deeper than {min(limits.max_depth, MAX_DEPTH)} levels; the innermost "
                           f"level was not inspected: {', '.join(st.too_deep)}", CONTENT,
                           info={"where": st.too_deep}))
    for n in st.notes:
        out.append(Finding("archive_note", 0, n, "info"))
    if st.timed_out:
        out.append(Finding("archive_timeout", 0, "archive inspection hit its time limit", "info"))
    return out, st, ft
