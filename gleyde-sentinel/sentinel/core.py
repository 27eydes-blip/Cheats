"""High-level operations shared by the CLI and the dashboard."""

from __future__ import annotations

from dataclasses import dataclass, field
from pathlib import Path
from typing import Callable

from sentinel import chaos
from sentinel.config import Config
from sentinel.db import Database, utcnow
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
    cache_hits: int = 0
    cache_misses: int = 0
    # Set when quarantine was refused because no usable vault key is configured.
    quarantine_blocked: str | None = None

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
    from sentinel.ruleset.clean_system import shipped_disabled
    from sentinel.ruleset.starter_gate import STARTER_SOURCE, load_disabled
    from sentinel.ruleset.tiers import TierPolicy

    shipped = shipped_disabled() if cfg.rules.clean_system_list else {}
    starter = {d["rule"] for d in load_disabled(cfg).values()}
    starter |= {d.get("rule", rid.split(":", 1)[-1]) for rid, d in shipped.items() if rid.startswith(STARTER_SOURCE + ":")}
    return YaraEngine(dirs, timeout=cfg.scanner.yara_timeout,
                      community_dir=active if cfg.rules.use_active_ruleset else None,
                      policy=TierPolicy.from_config(cfg.rules), max_matches=cfg.scanner.yara_max_matches,
                      starter_disabled=starter,
                      platform_disabled={rid for rid in shipped if not rid.startswith(STARTER_SOURCE + ":")})


def build_scanner(cfg: Config, use_cache: bool | None = None, workers: int | None = None) -> Scanner:
    """The scanner exactly as `sentinel scan` builds it (rules, allowlist, cache, workers)."""
    from sentinel.scanner.cache import ScanCache

    yara_engine = build_yara(cfg)
    want_cache = cfg.scanner.cache if use_cache is None else use_cache
    cache = None
    if want_cache:
        cfg.data_dir.mkdir(parents=True, exist_ok=True)
        cache = ScanCache(cfg.data_dir / "scan_cache.db")
    sc = Scanner(cfg.scanner, allowlist=Allowlist.load(cfg.allowlist_path), threshold=cfg.quarantine.threshold,
                 yara=yara_engine if yara_engine and yara_engine.active else None, cache=cache,
                 workers=cfg.scanner.workers if workers is None else workers)
    sc.yara_status = yara_engine  # for notices (may be inactive)
    return sc


def _placeholder_key(cfg: Config) -> bytes | None:
    try:
        return placeholder.derive_key(keystore.get_key(cfg, create=False).key)
    except Exception:
        return None  # placeholders are still recognised structurally, just not verified


def _with_crash_point(on_result: Callable[[FileResult], None] | None) -> Callable[[FileResult], None]:
    def cb(r: FileResult) -> None:
        chaos.point("scan.mid")
        if on_result is not None:
            on_result(r)
    return cb


def _recover_vault(cfg: Config, db: Database) -> None:
    """Finish or roll back a quarantine that a crash cut short (needs the vault key; skipped without it)."""
    try:
        QuarantineVault(cfg, db).recover()
    except QuarantineError:
        pass  # no key: quarantine is blocked anyway, and that has its own alert


def run_scan(cfg: Config, db: Database, target: str | Path, quarantine: bool | None = None,
             on_result: Callable[[FileResult], None] | None = None, use_cache: bool | None = None,
             scanner: Scanner | None = None) -> ScanSummary:
    target_path = Path(target).resolve()
    if not target_path.exists():
        raise FileNotFoundError(f"scan target not found: {target_path}")
    do_quarantine = cfg.quarantine.auto_quarantine if quarantine is None else quarantine

    own_scanner = scanner is None
    scanner = scanner or build_scanner(cfg, use_cache=use_cache)
    yara_engine = getattr(scanner, "yara_status", scanner.yara)
    scanner.check_target(target_path)  # refuse /proc etc. before recording a scan
    db.recover_interrupted_scans()
    if do_quarantine:
        _recover_vault(cfg, db)
    scan_id = db.start_scan(str(target_path))
    summary = ScanSummary(scan_id, str(target_path))
    if yara_engine is not None:
        summary.notices.append(yara_engine.status())
        summary.notices += [f"YARA rule file skipped: {p}: {e}" for p, e in yara_engine.errors]
    try:
        summary.results = scanner.scan(
            target_path,
            skip_paths=protected_paths(db),
            skip_dirs=[cfg.data_dir, cfg.rules_dir, BUNDLED_RULES_DIR],
            on_result=_with_crash_point(on_result),
        )
        if scanner.cache is not None:
            summary.cache_hits, summary.cache_misses = scanner.cache.hits, scanner.cache.misses
            summary.notices.append(f"cache: {scanner.cache.hits} unchanged file(s) not re-read, "
                                   f"{scanner.cache.misses} scanned")
            if own_scanner:
                scanner.cache.close()
        record_results(cfg, db, scanner, summary, do_quarantine)
    except BaseException:
        # e.g. the disk filled up: close the scan as interrupted (if the database still takes a write)
        # so a long-running service does not leave it "running" forever, then report the error.
        try:
            db.execute("UPDATE scans SET finished_at=?, interrupted=1 WHERE id=? AND finished_at IS NULL",
                       (utcnow(), scan_id))
        except Exception:  # noqa: BLE001  # nosec B110 - the original error is the one to report
            pass
        raise
    db.finish_scan(scan_id, len(summary.results), len(summary.flagged), len(summary.quarantined),
                   len(summary.errors), len(summary.skipped))
    return summary


def record_results(cfg: Config, db: Database, scanner: Scanner, summary: ScanSummary, do_quarantine: bool,
                   may_quarantine: Callable[[FileResult], str | None] | None = None,
                   store: Callable[[FileResult], bool] | None = None, by: str = "scan") -> None:
    """Shared by `scan` and the real-time watcher: placeholder marking, storing results,
    quarantine. ``may_quarantine(result)`` returns a reason to hold a result back from
    quarantine (it is still flagged); ``store(result)`` decides which results are stored."""
    if scanner.pool_error:
        summary.notices.append(scanner.pool_error)
        scanner.pool_error = None
    if scanner.pool_abandoned:
        summary.notices.append(f"{scanner.pool_abandoned} file(s) abandoned after a worker hung or crashed")
        scanner.pool_abandoned = 0
    mark_placeholders(summary.results, db, _placeholder_key(cfg))
    for r in summary.results:
        if store is not None and not store(r):
            continue
        note = r.note or r.skipped or (f"error: {r.error}" if r.error else None)
        db.add_scan_result(summary.scan_id, r.path, r.sha256, r.size, r.score, r.reasons, note=note,
                           matches=r.yara_matches)
    if not do_quarantine:
        return
    candidates = [r for r in summary.results if not (r.error or r.skipped or r.score < cfg.quarantine.threshold)]
    if may_quarantine is not None:
        held = [(r, may_quarantine(r)) for r in candidates]
        summary.notices += [f"not quarantined: {r.path}: {why}" for r, why in held if why]
        candidates = [r for r, why in held if not why]
    vault: QuarantineVault | None = None
    if candidates:
        try:
            vault = QuarantineVault(cfg, db)
            keystore.clear_blocked(db)
            if vault.key_warning:
                summary.notices.append(f"WARNING: {vault.key_warning}")
        except QuarantineError as exc:
            summary.notices.append(f"quarantine unavailable: {exc}")
            summary.quarantine_errors += [(r, str(exc)) for r in candidates]
            summary.quarantine_blocked = str(exc)
            keystore.record_blocked(db, str(exc), by, refused=len(candidates))
    for r in candidates if vault is not None else []:
        try:
            item = vault.quarantine(r.path, r.score, r.reasons, scan_id=summary.scan_id, expected_sha256=r.sha256)
            summary.quarantined.append((r, item.id))
        except QuarantineError as exc:
            summary.quarantine_errors.append((r, str(exc)))
