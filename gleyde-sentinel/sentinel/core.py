"""High-level operations shared by the CLI and the dashboard."""

from __future__ import annotations

import os
import stat
from dataclasses import dataclass, field
from pathlib import Path
from typing import Callable

from sentinel.config import Config
from sentinel.db import Database
from sentinel.quarantine import QuarantineError, QuarantineVault
from sentinel.quarantine.vault import EXEC_BITS
from sentinel.scanner import FileResult, Scanner


@dataclass
class ScanSummary:
    scan_id: int
    target: str
    results: list[FileResult] = field(default_factory=list)
    quarantined: list[tuple[FileResult, int]] = field(default_factory=list)  # (result, quarantine id)
    quarantine_errors: list[tuple[FileResult, str]] = field(default_factory=list)

    @property
    def flagged(self) -> list[FileResult]:
        return [r for r in self.results if r.score > 0]

    @property
    def errors(self) -> list[FileResult]:
        return [r for r in self.results if r.error]

    @property
    def skipped(self) -> list[FileResult]:
        return [r for r in self.results if r.skipped]


def _untouched_placeholders(db: Database) -> set[str]:
    """Placeholders whose size, mtime and (non-exec) mode are as Sentinel left them.

    Checked with lstat only. A placeholder that was replaced or modified is scanned
    like any other file, so swapping malware in at that path is still caught.
    """
    keep: set[str] = set()
    for row in db.query(
        "SELECT original_path, size, original_mtime FROM quarantine"
        " WHERE status='quarantined' AND placeholder_sha256 IS NOT NULL"
    ):
        try:
            st = os.lstat(row["original_path"])
        except OSError:
            continue
        if (stat.S_ISREG(st.st_mode) and st.st_size == row["size"]
                and abs(st.st_mtime - row["original_mtime"]) < 1e-3
                and not st.st_mode & EXEC_BITS):
            keep.add(row["original_path"])
    return keep


def protected_paths(db: Database) -> set[str]:
    """Paths the scanner must not open: canary baits (reading them would raise false
    alarms) and untouched quarantine placeholders (re-quarantining them is pointless)."""
    return {c["path"] for c in db.active_canaries()} | _untouched_placeholders(db)


def run_scan(cfg: Config, db: Database, target: str | Path, quarantine: bool | None = None,
             on_result: Callable[[FileResult], None] | None = None) -> ScanSummary:
    target_path = Path(target).resolve()
    if not target_path.exists():
        raise FileNotFoundError(f"scan target not found: {target_path}")
    do_quarantine = cfg.quarantine.auto_quarantine if quarantine is None else quarantine

    scanner = Scanner(cfg.scanner)
    scanner.check_target(target_path)  # refuse /proc etc. before recording a scan
    scan_id = db.start_scan(str(target_path))
    summary = ScanSummary(scan_id, str(target_path))
    summary.results = scanner.scan(
        target_path,
        skip_paths=protected_paths(db),
        skip_dirs=[cfg.data_dir],
        on_result=on_result,
    )
    for r in summary.results:
        note = r.note or r.skipped or (f"error: {r.error}" if r.error else None)
        db.add_scan_result(scan_id, r.path, r.sha256, r.size, r.score, r.reasons, note=note)

    if do_quarantine:
        vault = QuarantineVault(cfg, db)
        for r in summary.results:
            if r.error or r.skipped or r.score < cfg.quarantine.threshold:
                continue
            try:
                item = vault.quarantine(r.path, r.score, r.reasons, scan_id=scan_id)
                summary.quarantined.append((r, item.id))
            except QuarantineError as exc:
                summary.quarantine_errors.append((r, str(exc)))

    db.finish_scan(scan_id, len(summary.results), len(summary.flagged), len(summary.quarantined),
                   len(summary.errors), len(summary.skipped))
    return summary
