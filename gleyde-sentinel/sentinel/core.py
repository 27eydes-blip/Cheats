"""High-level operations shared by the CLI and the dashboard."""

from __future__ import annotations

from dataclasses import dataclass, field
from pathlib import Path
from typing import Callable

from sentinel.config import Config
from sentinel.db import Database
from sentinel.quarantine import QuarantineError, QuarantineVault
from sentinel.quarantine import placeholder
from sentinel import keystore
from sentinel.scanner import FileResult, Scanner
from sentinel.scanner.checks import Allowlist
from sentinel.scanner.yara_rules import BUNDLED_RULES_DIR, YaraEngine


@dataclass
class ScanSummary:
    scan_id: int
    target: str
    results: list[FileResult] = field(default_factory=list)
    quarantined: list[tuple[FileResult, int]] = field(default_factory=list)  # (result, quarantine id)
    quarantine_errors: list[tuple[FileResult, str]] = field(default_factory=list)
    notices: list[str] = field(default_factory=list)

    @property
    def flagged(self) -> list[FileResult]:
        return [r for r in self.results if r.score > 0]

    @property
    def errors(self) -> list[FileResult]:
        return [r for r in self.results if r.error]

    @property
    def skipped(self) -> list[FileResult]:
        return [r for r in self.results if r.skipped]


def protected_paths(db: Database) -> set[str]:
    """Paths the scanner must not open: canary baits (reading them would raise false alarms)."""
    return {c["path"] for c in db.active_canaries()}


def mark_placeholders(results: list[FileResult], db: Database, key: bytes | None) -> None:
    """Neutralise results that are Sentinel placeholders so they are never re-quarantined.

    Identification is by content (marker + zero padding), not by mode bits or
    timestamps, so it behaves the same on Windows and POSIX.
    """
    for r in results:
        if r.error or r.skipped:
            continue
        info = placeholder.identify(r.head, r.size, r.sha256, key)
        if info is None:
            continue
        row = db.query_one(
            "SELECT id FROM quarantine WHERE sha256=? AND status='quarantined' ORDER BY id DESC LIMIT 1",
            (info.original_sha256,),
        )
        ref = f"quarantine #{row['id']}" if row else "no active quarantine record"
        tag = "tag verified" if info.verified else "tag NOT verified with current key"
        r.findings = []
        r.note = f"Sentinel placeholder for {info.original_sha256[:16]}... ({ref}; {tag})"


def build_yara(cfg: Config) -> YaraEngine | None:
    if not cfg.scanner.yara_enabled:
        return None
    dirs = ([BUNDLED_RULES_DIR] if cfg.scanner.yara_bundled_rules else []) + [cfg.rules_dir]
    active = cfg.rulesets_dir / "active"
    from sentinel.ruleset.tiers import TierPolicy

    return YaraEngine(dirs, timeout=cfg.scanner.yara_timeout,
                      community_dir=active if cfg.rules.use_active_ruleset else None,
                      policy=TierPolicy.from_config(cfg.rules))


def _placeholder_key(cfg: Config) -> bytes | None:
    try:
        return placeholder.derive_key(keystore.get_key(cfg, create=False).key)
    except Exception:
        return None  # placeholders are still recognised structurally, just not verified


def run_scan(cfg: Config, db: Database, target: str | Path, quarantine: bool | None = None,
             on_result: Callable[[FileResult], None] | None = None) -> ScanSummary:
    target_path = Path(target).resolve()
    if not target_path.exists():
        raise FileNotFoundError(f"scan target not found: {target_path}")
    do_quarantine = cfg.quarantine.auto_quarantine if quarantine is None else quarantine

    yara_engine = build_yara(cfg)
    scanner = Scanner(cfg.scanner, allowlist=Allowlist.load(cfg.allowlist_path),
                      threshold=cfg.quarantine.threshold, yara=yara_engine if yara_engine and yara_engine.active else None)
    scanner.check_target(target_path)  # refuse /proc etc. before recording a scan
    scan_id = db.start_scan(str(target_path))
    summary = ScanSummary(scan_id, str(target_path))
    if yara_engine is not None:
        summary.notices.append(yara_engine.status())
        summary.notices += [f"YARA rule file skipped: {p}: {e}" for p, e in yara_engine.errors]
    summary.results = scanner.scan(
        target_path,
        skip_paths=protected_paths(db),
        skip_dirs=[cfg.data_dir, cfg.rules_dir, BUNDLED_RULES_DIR],
        on_result=on_result,
    )
    mark_placeholders(summary.results, db, _placeholder_key(cfg))
    for r in summary.results:
        note = r.note or r.skipped or (f"error: {r.error}" if r.error else None)
        db.add_scan_result(scan_id, r.path, r.sha256, r.size, r.score, r.reasons, note=note,
                           matches=r.yara_matches)

    if do_quarantine:
        candidates = [r for r in summary.results
                      if not (r.error or r.skipped or r.score < cfg.quarantine.threshold)]
        vault: QuarantineVault | None = None
        if candidates:
            try:
                vault = QuarantineVault(cfg, db)
                if vault.key_warning:
                    summary.notices.append(f"WARNING: {vault.key_warning}")
            except QuarantineError as exc:
                summary.notices.append(f"quarantine unavailable: {exc}")
                summary.quarantine_errors += [(r, str(exc)) for r in candidates]
        for r in candidates if vault is not None else []:
            try:
                item = vault.quarantine(r.path, r.score, r.reasons, scan_id=scan_id)
                summary.quarantined.append((r, item.id))
            except QuarantineError as exc:
                summary.quarantine_errors.append((r, str(exc)))

    db.finish_scan(scan_id, len(summary.results), len(summary.flagged), len(summary.quarantined),
                   len(summary.errors), len(summary.skipped))
    return summary
