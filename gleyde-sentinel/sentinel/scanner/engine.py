"""Directory walker that hashes and risk-scores files.

Safety: files are only ever opened with ``open(path, "rb")``. Symlinks are not
followed and only regular files are read (never FIFOs, sockets or devices).
"""

from __future__ import annotations

import hashlib
import os
import stat
from dataclasses import dataclass, field
from pathlib import Path
from typing import Callable, Iterable, Iterator

from sentinel.config import ScannerConfig
from sentinel.scanner import checks
from sentinel.scanner.checks import Finding

CHUNK = 1024 * 1024


@dataclass
class FileResult:
    path: str
    sha256: str
    size: int
    findings: list[Finding] = field(default_factory=list)
    error: str | None = None

    @property
    def score(self) -> int:
        return min(100, sum(f.points for f in self.findings))

    @property
    def reasons(self) -> list[str]:
        return [f"[+{f.points}] {f.reason}" for f in sorted(self.findings, key=lambda f: -f.points)]


def hash_and_sample(path: Path, sample_bytes: int) -> tuple[str, bytes]:
    """Stream the file once: full SHA-256 plus the first ``sample_bytes`` bytes."""
    h = hashlib.sha256()
    sample = bytearray()
    with open(path, "rb") as fh:
        while True:
            chunk = fh.read(CHUNK)
            if not chunk:
                break
            h.update(chunk)
            if len(sample) < sample_bytes:
                sample += chunk[: sample_bytes - len(sample)]
    return h.hexdigest(), bytes(sample)


def sha256_file(path: str | Path) -> str:
    return hash_and_sample(Path(path), 0)[0]


class Scanner:
    def __init__(self, config: ScannerConfig, blocklist: set[str] | None = None) -> None:
        self.config = config
        self.blocklist = blocklist if blocklist is not None else checks.load_blocklist(config.blocklist_path)

    # ---- walking -------------------------------------------------------
    def iter_files(self, target: Path, skip_dirs: Iterable[Path] = ()) -> Iterator[Path]:
        target = target.resolve()
        skip_resolved = {Path(p).resolve() for p in skip_dirs}
        if target.is_file():
            yield target
            return
        excluded = set(self.config.exclude_dirs)
        for root, dirs, files in os.walk(target, followlinks=False):
            rootp = Path(root)
            dirs[:] = sorted(
                d for d in dirs
                if d not in excluded and (rootp / d).resolve() not in skip_resolved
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
        content_checks = st.st_size <= cfg.max_file_size
        try:
            sha, sample = hash_and_sample(path, cfg.sample_bytes if content_checks else 0)
        except OSError as exc:
            return FileResult(str(path), "", st.st_size, error=f"read failed: {exc}")

        result = FileResult(str(path), sha, st.st_size)
        found: list[Finding | None] = [checks.check_blocklist(sha, self.blocklist)]
        if content_checks:
            found.append(checks.check_eicar(sample))
            found.append(checks.check_entropy(sample, st.st_size, cfg.entropy_threshold, cfg.entropy_min_size))
        found.extend(checks.check_extensions(path, sample))
        found.append(checks.check_recent_executable(path, sample, st.st_mode, st.st_mtime, cfg.recent_exec_days))
        result.findings = [f for f in found if f is not None]
        return result

    def scan(self, target: str | Path, skip_paths: Iterable[str] = (), skip_dirs: Iterable[Path] = (),
             on_result: Callable[[FileResult], None] | None = None) -> list[FileResult]:
        """Scan a file or directory tree. ``skip_paths`` are never opened (canaries, placeholders)."""
        skip = {str(Path(p).resolve()) for p in skip_paths}
        results: list[FileResult] = []
        for path in self.iter_files(Path(target), skip_dirs):
            if str(path.resolve()) in skip:
                continue
            res = self.scan_file(path)
            if res is None:
                continue
            results.append(res)
            if on_result:
                on_result(res)
        return results
