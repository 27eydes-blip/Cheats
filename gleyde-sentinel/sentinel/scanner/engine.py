"""Directory walker that hashes and risk-scores files.

Safety:
* Files are opened read-only with ``O_NOFOLLOW | O_NONBLOCK`` and re-checked with
  ``fstat`` after opening, so a symlink or FIFO swapped in after the walk is
  never followed or blocked on. Nothing is ever executed or imported.
* Virtual filesystems (/proc, /sys, /dev and kernel pseudo-fs mounts) are never
  entered, and every file read has a deadline: a read that blocks or crawls is
  abandoned and reported as an error, so scanning ``/`` cannot hang.
* Files above ``max_file_size`` are not read at all.
"""

from __future__ import annotations

import hashlib
import os
import queue
import stat
import sys
import threading
import time
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Callable, Iterable, Iterator

from sentinel.config import ScannerConfig
from sentinel.scanner import checks
from sentinel.scanner.checks import Finding
from sentinel.scanner.fileio import externals_for

CHUNK = 1024 * 1024
HEAD_BYTES = 64
_OPEN_FLAGS = (
    os.O_RDONLY
    | getattr(os, "O_NONBLOCK", 0)
    | getattr(os, "O_NOFOLLOW", 0)
    | getattr(os, "O_CLOEXEC", 0)
    | getattr(os, "O_BINARY", 0)
    | getattr(os, "O_NOCTTY", 0)
)


class ReadTimeout(OSError):
    pass


@dataclass
class FileResult:
    path: str
    sha256: str
    size: int
    findings: list[Finding] = field(default_factory=list)
    error: str | None = None
    skipped: str | None = None
    note: str | None = None
    head: bytes = field(default=b"", repr=False)
    # Quarantine threshold used by the second-signal gate (101 = no gate).
    threshold: int = field(default=101, repr=False)

    @property
    def score(self) -> int:
        return checks.gate_score(self.findings, self.threshold)[0]

    @property
    def yara_matches(self) -> list[dict[str, Any]]:
        """Matched rules with tier, source and the one-line reason, for reports."""
        return [{**{k: v for k, v in (f.info or {}).items()
                    if k in ("rule", "tier", "source", "family", "id", "author", "note")},
                 "points": f.points, "reason": f.reason}
                for f in self.findings if f.check.startswith("yara:") and f.info]

    @property
    def reasons(self) -> list[str]:
        out = [f"[+{f.points}] {f.reason}" for f in sorted(self.findings, key=lambda f: -f.points)]
        cap = checks.gate_score(self.findings, self.threshold)[1]
        if cap:
            out.append(f"[cap] {cap}")
        return out


# ---- reading -------------------------------------------------------------
def read_file(path: str | Path, sample_bytes: int, deadline: float | None = None) -> tuple[str, bytes]:
    """Stream a regular file once: full SHA-256 plus its first ``sample_bytes`` bytes.

    Raises OSError if the path is not (or stops being) a regular file, and
    ReadTimeout if ``deadline`` (time.monotonic()) passes between chunks.
    """
    fd = os.open(path, _OPEN_FLAGS)
    try:
        if not stat.S_ISREG(os.fstat(fd).st_mode):
            raise OSError(f"not a regular file at open time: {path}")
        h = hashlib.sha256()
        sample = bytearray()
        while True:
            chunk = os.read(fd, CHUNK)
            if not chunk:
                break
            h.update(chunk)
            if len(sample) < sample_bytes:
                sample += chunk[: sample_bytes - len(sample)]
            if deadline is not None and time.monotonic() > deadline:
                raise ReadTimeout(f"read exceeded its time limit: {path}")
        return h.hexdigest(), bytes(sample)
    finally:
        os.close(fd)


def sha256_file(path: str | Path) -> str:
    return read_file(path, 0)[0]


class _ReadWorker:
    """Runs reads on a daemon thread so a read stuck inside the kernel can be abandoned.

    If a job misses its deadline the worker thread is left behind (it is a daemon,
    so it cannot keep the process alive) and a fresh thread takes over.
    """

    def __init__(self) -> None:
        self._start()

    def _start(self) -> None:
        self._jobs: queue.Queue[Any] = queue.Queue()
        threading.Thread(target=self._loop, args=(self._jobs,), name="sentinel-read", daemon=True).start()

    @staticmethod
    def _loop(jobs: queue.Queue[Any]) -> None:
        while True:
            fn, box, done = jobs.get()
            try:
                box["result"] = fn()
            except BaseException as exc:  # handed back to the caller
                box["error"] = exc
            done.set()

    def run(self, fn: Callable[[], Any], timeout: float) -> Any:
        box: dict[str, Any] = {}
        done = threading.Event()
        self._jobs.put((fn, box, done))
        if not done.wait(timeout):
            self._start()
            raise ReadTimeout(f"read blocked for more than {timeout:g}s")
        if "error" in box:
            raise box["error"]
        return box["result"]


# ---- virtual filesystems -------------------------------------------------
def _unescape_mount(path: str) -> str:
    # /proc/mounts escapes space, tab, newline and backslash as octal (\040 ...).
    out, i = [], 0
    while i < len(path):
        if path[i] == "\\" and i + 3 < len(path) and path[i + 1:i + 4].isdigit():
            out.append(chr(int(path[i + 1:i + 4], 8)))
            i += 4
        else:
            out.append(path[i])
            i += 1
    return "".join(out)


def read_mount_table(mounts_file: str = "/proc/mounts") -> dict[str, str]:
    """Mount point -> filesystem type (Linux). Empty on other platforms."""
    table: dict[str, str] = {}
    try:
        with open(mounts_file, "r", encoding="utf-8", errors="replace") as fh:
            for line in fh:
                parts = line.split()
                if len(parts) >= 3:
                    table[_unescape_mount(parts[1])] = parts[2]
    except OSError:
        pass
    return table


def _norm(p: str | Path) -> str:
    return os.path.normcase(os.path.abspath(p))


def _is_under(path: str, roots: Iterable[str]) -> str | None:
    for root in roots:
        if path == root or path.startswith(root.rstrip(os.sep) + os.sep):
            return root
    return None


class Scanner:
    def __init__(self, config: ScannerConfig, blocklist: set[str] | None = None,
                 mount_table: dict[str, str] | None = None, allowlist: checks.Allowlist | None = None,
                 threshold: int = 101, yara: Any = None) -> None:
        self.config = config
        self.blocklist = blocklist if blocklist is not None else checks.load_blocklist(config.blocklist_path)
        self.allowlist = allowlist or checks.Allowlist()
        self.threshold = threshold
        self.yara = yara  # YaraEngine or None
        if mount_table is None:
            mount_table = read_mount_table() if sys.platform.startswith("linux") else {}
        skip_types = set(config.skip_fs_types)
        self.skip_roots: list[str] = sorted(
            {_norm(p) for p in config.skip_paths}
            | {_norm(mp) for mp, fstype in mount_table.items() if fstype in skip_types and mp != "/"},
            key=len, reverse=True,
        )
        self._worker = _ReadWorker()

    # ---- walking -------------------------------------------------------
    def check_target(self, target: Path) -> None:
        hit = _is_under(_norm(target), self.skip_roots)
        if hit:
            raise ValueError(
                f"{target} is inside {hit}, which is skipped (virtual filesystem or scanner.skip_paths)"
            )

    def iter_files(self, target: Path, skip_dirs: Iterable[Path] = ()) -> Iterator[Path]:
        self.check_target(Path(os.path.abspath(target)))
        # Canonical root (the walk below never follows links), so paths match the
        # resolved paths stored for canaries and quarantine records.
        target = Path(os.path.realpath(target))
        self.check_target(target)
        if target.is_file():
            yield target
            return
        skip = set(self.skip_roots) | {_norm(p) for p in skip_dirs}
        excluded = set(self.config.exclude_dirs)
        for root, dirs, files in os.walk(target, followlinks=False):
            rootp = Path(root)
            dirs[:] = sorted(
                d for d in dirs
                if d not in excluded and _norm(rootp / d) not in skip
                and not self.allowlist.match_dir(rootp / d)
            )
            for name in sorted(files):
                yield rootp / name

    # ---- per-file ------------------------------------------------------
    def scan_file(self, path: Path) -> FileResult | None:
        """Score one file. Returns None for non-regular files (symlinks, FIFOs, devices)."""
        try:
            st = os.lstat(path)
        except OSError as exc:
            return FileResult(str(path), "", 0, error=f"stat failed: {exc}")
        if not stat.S_ISREG(st.st_mode):
            return None
        cfg = self.config
        trusted = self.allowlist.match_path(path)
        if trusted:
            return FileResult(str(path), "", st.st_size, skipped=f"allowlisted ({trusted}); not read")
        if st.st_size > cfg.max_file_size:
            return FileResult(str(path), "", st.st_size,
                              skipped=f"larger than max_file_size ({st.st_size} > {cfg.max_file_size} bytes); not read")
        deadline = time.monotonic() + cfg.read_timeout
        try:
            sha, sample = self._worker.run(
                lambda: read_file(path, cfg.sample_bytes, deadline), cfg.read_timeout + 1.0
            )
        except ReadTimeout as exc:
            return FileResult(str(path), "", st.st_size, error=f"read timed out: {exc}")
        except OSError as exc:
            return FileResult(str(path), "", st.st_size, error=f"read failed: {exc}")

        result = FileResult(str(path), sha, st.st_size, head=sample[:HEAD_BYTES], threshold=self.threshold)
        blocked = checks.check_blocklist(sha, self.blocklist)
        if sha in self.allowlist.hashes and blocked is None:
            result.note = "allowlisted hash"
            return result
        found: list[Finding | None] = [blocked]
        found.append(checks.check_eicar(sample))
        found.append(checks.check_entropy(sample, st.st_size, cfg.entropy_threshold, cfg.entropy_min_size))
        found.extend(checks.check_extensions(path, sample))
        found.append(checks.check_recent_executable(path, sample, st.st_mode, st.st_mtime, cfg.recent_exec_days))
        found.append(checks.check_odd_location(path, sample, st.st_mode, cfg.odd_locations))
        if self.yara is not None:
            found.extend(self.yara.match(sample, externals_for(str(path))))
        result.findings = [f for f in found if f is not None]
        if blocked and sha in self.allowlist.hashes:
            result.note = "hash is on both the allowlist and the blocklist; blocklist wins"
        return result

    def scan(self, target: str | Path, skip_paths: Iterable[str] = (), skip_dirs: Iterable[Path] = (),
             on_result: Callable[[FileResult], None] | None = None) -> list[FileResult]:
        """Scan a file or directory tree. ``skip_paths`` are never opened (canaries)."""
        skip = {_norm(p) for p in skip_paths}
        results: list[FileResult] = []
        for path in self.iter_files(Path(target), skip_dirs):
            if _norm(path) in skip:
                continue
            res = self.scan_file(path)
            if res is None:
                continue
            results.append(res)
            if on_result:
                on_result(res)
        return results
