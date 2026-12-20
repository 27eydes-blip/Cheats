"""Data retention (Phase 3C item 3): purge old history on a schedule.

What is purged, older than the configured number of days:
- scans and their per-file results;
- acknowledged and info alerts and their delivery records (an alert that is still open is kept);
- canary events;
- scheduled-run history;
- uptime heartbeats;
- website check history;
- report files (monthly reports, intel lookup reports).

What is never purged:
- quarantine records whose file is still in the vault (they are needed to restore it);
- the audit log. Every purge is itself an audit entry with the counts and cut-off dates, so the chain
  stays intact and shows exactly what was removed and when.
"""

from __future__ import annotations

import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from sentinel import audit
from sentinel.config import Config
from sentinel.db import Database

LAST_RUN = "retention_last_run"
INTERVAL = 86400.0


def _iso(epoch: float) -> str:
    return datetime.fromtimestamp(epoch, timezone.utc).isoformat(timespec="seconds")


def purge(cfg: Config, db: Database, now: float | None = None, dry_run: bool = False,
          actor: str = "system") -> dict[str, int]:
    r = cfg.retention
    now = time.time() if now is None else now
    counts: dict[str, int] = {}
    cutoffs: dict[str, str] = {}

    def cut(days: int) -> float | None:
        return None if days <= 0 else now - days * 86400

    def run(name: str, count_sql: str, delete_sqls: list[str], params: tuple[Any, ...]) -> None:
        n = db.query_one(count_sql, params)["n"]
        counts[name] = n
        if n and not dry_run:
            for sql in delete_sqls:
                db.execute(sql, params)

    c = cut(r.scan_history_days)
    if c is not None:
        iso = _iso(c)
        cutoffs["scans"] = iso
        # a scan whose results a quarantine record points at is kept (FK and the audit trail)
        keep = "id NOT IN (SELECT scan_id FROM quarantine WHERE scan_id IS NOT NULL)"
        run("scans", f"SELECT COUNT(*) n FROM scans WHERE started_at < ? AND finished_at IS NOT NULL AND {keep}",  # nosec B608 - constant fragment
            [f"DELETE FROM scan_results WHERE scan_id IN (SELECT id FROM scans WHERE started_at < ? AND"  # nosec B608 - constant fragment
             f" finished_at IS NOT NULL AND {keep})",
             f"DELETE FROM scans WHERE started_at < ? AND finished_at IS NOT NULL AND {keep}"], (iso,))  # nosec B608 - constant fragment
        # In a kept scan, only the results for the quarantined files are kept: the clean-file rows of a scan
        # that once caught something would otherwise pile up for ever (found by the soak test).
        extra = ("FROM scan_results WHERE scan_id IN (SELECT id FROM scans WHERE started_at < ? AND finished_at IS NOT"
                 " NULL AND id IN (SELECT scan_id FROM quarantine WHERE scan_id IS NOT NULL)) AND NOT EXISTS"
                 " (SELECT 1 FROM quarantine q WHERE q.scan_id = scan_results.scan_id AND q.sha256 = scan_results.sha256)")
        run("scan_results", f"SELECT COUNT(*) n {extra}", [f"DELETE {extra}"], (iso,))  # nosec B608 - constant fragment
    c = cut(r.alerts_days)
    if c is not None:
        cutoffs["alerts"] = _iso(c)
        old = "last_epoch < ? AND (acked_at IS NOT NULL OR severity='info')"
        run("alerts", f"SELECT COUNT(*) n FROM alerts WHERE {old}",  # nosec B608 - constant fragment
            [f"DELETE FROM alert_deliveries WHERE alert_id IN (SELECT id FROM alerts WHERE {old})",  # nosec B608 - constant fragment
             f"DELETE FROM alerts WHERE {old}"], (c,))  # nosec B608 - constant fragment
        run("alert_deliveries", "SELECT COUNT(*) n FROM alert_deliveries WHERE alert_id IS NULL AND epoch < ? AND"
            " status NOT IN ('queued', 'sending', 'in_flight')",
            ["DELETE FROM alert_deliveries WHERE alert_id IS NULL AND epoch < ? AND"
             " status NOT IN ('queued', 'sending', 'in_flight')"], (c,))
        # Real test sends: the newest successful one per channel is kept whatever its age (the doctor's proof).
        keep_test = "id NOT IN (SELECT MAX(id) FROM alert_test_sends WHERE ok=1 GROUP BY channel)"
        run("alert_test_sends", f"SELECT COUNT(*) n FROM alert_test_sends WHERE epoch < ? AND {keep_test}",  # nosec B608 - constant fragment
            [f"DELETE FROM alert_test_sends WHERE epoch < ? AND {keep_test}"], (c,))  # nosec B608 - constant fragment
    for name, days, table, col, kind in (
            ("canary_events", r.canary_events_days, "canary_events", "occurred_at", "iso"),
            ("schedule_runs", r.schedule_runs_days, "schedule_runs", "started_at", "iso"),
            ("uptime", r.uptime_days, "uptime", "end_epoch", "epoch"),
            ("web_checks", r.web_checks_days, "web_checks", "epoch", "epoch")):
        c = cut(days)
        if c is None:
            continue
        cutoffs[name] = _iso(c)
        p = (_iso(c),) if kind == "iso" else (c,)
        extra = " AND finished_at IS NOT NULL" if table == "schedule_runs" else ""
        if table == "schedule_runs":
            extra += " AND id NOT IN (SELECT last_run_id FROM schedules WHERE last_run_id IS NOT NULL)"
        run(name, f"SELECT COUNT(*) n FROM {table} WHERE {col} < ?{extra}",  # nosec B608 - table/column are literals above
            [f"DELETE FROM {table} WHERE {col} < ?{extra}"], p)  # nosec B608 - table/column are literals above
    c = cut(r.reports_days)
    if c is not None:
        cutoffs["reports"] = _iso(c)
        files = [p for p in Path(cfg.reports_dir).rglob("*") if p.is_file() and p.stat().st_mtime < c] \
            if Path(cfg.reports_dir).is_dir() else []
        counts["report_files"] = len(files)
        run("intel_reports", "SELECT COUNT(*) n FROM intel_reports WHERE created_at < ?",
            ["DELETE FROM intel_reports WHERE created_at < ?"], (_iso(c),))
        if not dry_run:
            for p in files:
                p.unlink(missing_ok=True)
    total = sum(counts.values())
    if not dry_run:
        db.set_setting(LAST_RUN, str(now))
        audit.record(db, "purge", actor, counts=counts, older_than=cutoffs, total=total)
        if total:
            try:
                db.execute("PRAGMA wal_checkpoint(TRUNCATE)")
            except Exception:  # noqa: BLE001  # nosec B110 - space is reclaimed later anyway
                pass
    return counts


def maybe_purge(cfg: Config, db: Database, now: float | None = None) -> dict[str, int] | None:
    """The scheduler's daily hook."""
    if not cfg.retention.enabled:
        return None
    now = time.time() if now is None else now
    last = db.get_setting(LAST_RUN)
    if last is not None and now - float(last) < INTERVAL and float(last) <= now:
        return None
    return purge(cfg, db, now)
