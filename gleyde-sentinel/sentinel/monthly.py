"""Monthly security reports (Phase 2B item 3).

``sentinel report monthly [--month YYYY-MM]`` builds a report for one calendar
month (UTC, like every timestamp Sentinel stores) from the local database:
scans and scheduled runs, detections, quarantine actions, canary events, alerts
and their delivery, current health, and the change against the previous month.

The scheduler daemon writes last month's report on the 1st (``[reports]
monthly = true``) to ``<data_dir>/reports/monthly-YYYY-MM.{html,pdf}`` (0600)
and raises an info alert saying where it is. The report itself is never sent
anywhere: it stays on the machine. Like alerts, it holds paths, hashes, scores,
rule names and process names, never file contents or command lines.
"""

from __future__ import annotations

import json
import os
import re
import socket
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from sentinel.config import Config
from sentinel.dashboard.reports import Report, Section, render_html, render_pdf
from sentinel.db import Database

MONTH_RE = re.compile(r"^(\d{4})-(0[1-9]|1[0-2])$")
TOP_FILES = 50


class ReportError(ValueError):
    pass


def bounds(month: str) -> tuple[str, str]:
    """ISO UTC [start, end) of a month, comparable with the stored timestamps."""
    m = MONTH_RE.match(month)
    if not m:
        raise ReportError(f"month must be YYYY-MM, got {month!r}")
    y, mo = int(m.group(1)), int(m.group(2))
    start = datetime(y, mo, 1, tzinfo=timezone.utc)
    end = datetime(y + (mo == 12), 1 if mo == 12 else mo + 1, 1, tzinfo=timezone.utc)
    return start.isoformat(timespec="seconds"), end.isoformat(timespec="seconds")


def previous_month(month: str) -> str:
    y, mo = (int(x) for x in month.split("-"))
    return f"{y - 1}-12" if mo == 1 else f"{y}-{mo - 1:02d}"


def month_of(ts: float) -> str:
    return datetime.fromtimestamp(ts, timezone.utc).strftime("%Y-%m")


def _counts(db: Database, month: str) -> dict[str, int]:
    a, b = bounds(month)
    one = lambda sql: db.query_one(sql, (a, b))["n"] or 0  # noqa: E731
    return {
        "scans": one("SELECT COUNT(*) n FROM scans WHERE started_at>=? AND started_at<?"),
        "files": one("SELECT COALESCE(SUM(files_scanned),0) n FROM scans WHERE started_at>=? AND started_at<?"),
        "flagged": one("SELECT COUNT(DISTINCT r.path) n FROM scan_results r JOIN scans s ON s.id=r.scan_id"
                       " WHERE r.score>0 AND s.started_at>=? AND s.started_at<?"),
        "quarantined": one("SELECT COUNT(*) n FROM quarantine WHERE quarantined_at>=? AND quarantined_at<?"),
        "restored": one("SELECT COUNT(*) n FROM quarantine WHERE restored_at>=? AND restored_at<?"),
        "canary": one("SELECT COUNT(*) n FROM canary_events WHERE suppressed=0 AND occurred_at>=? AND occurred_at<?"),
        "alerts": one("SELECT COUNT(*) n FROM alerts WHERE first_at>=? AND first_at<?"),
        "critical_high": one("SELECT COUNT(*) n FROM alerts WHERE severity IN ('critical','high')"
                             " AND first_at>=? AND first_at<?"),
        "scheduled_runs": one("SELECT COUNT(*) n FROM schedule_runs WHERE started_at>=? AND started_at<?"),
        "scheduled_failed": one("SELECT COUNT(*) n FROM schedule_runs WHERE status IN ('failed','missed')"
                                " AND started_at>=? AND started_at<?"),
    }


def _delta(now: int, before: int) -> str:
    d = now - before
    return f"{now} ({'+' if d > 0 else ''}{d} vs previous month)" if d else f"{now} (same as previous month)"


def build_monthly_report(cfg: Config, db: Database, month: str) -> Report:
    a, b = bounds(month)
    cur, prev = _counts(db, month), _counts(db, previous_month(month))
    rep = Report(f"Monthly Security Report {month}", f"{socket.gethostname()}: {a[:10]} to {b[:10]} (UTC)")
    labels = [("scans", "Scans"), ("files", "Files scanned"), ("flagged", "Distinct files flagged"),
              ("quarantined", "Files quarantined"), ("restored", "Files restored from quarantine"),
              ("canary", "Canary events (not ignored)"), ("alerts", "Alerts raised"),
              ("critical_high", "Critical/high alerts"), ("scheduled_runs", "Scheduled runs"),
              ("scheduled_failed", "Scheduled runs failed or missed")]
    rep.summary = [(label, _delta(cur[k], prev[k])) for k, label in labels]

    # health right now (when the report was generated)
    from sentinel import keystore
    from sentinel.canary.health import file_watcher_health, scheduler_health, watcher_health

    hs = [watcher_health(cfg, db), file_watcher_health(cfg, db), scheduler_health(cfg, db)]
    blocked = keystore.blocked_state(db)
    health_rows = [[h.label, h.message] for h in hs]
    health_rows.append(["QUARANTINE", f"BLOCKED: {blocked['message']}" if blocked else "key available or not needed"])
    try:
        from sentinel.ruleset.overview import overview

        ov = overview(cfg)
        act = ov["active"]
        health_rows.append(["RULESET", f"{act['version']}, {act['rules']} rules, {len(act['disabled'])} disabled by the"
                                       " FP gate" if act else "no community ruleset promoted (starter rules only)"])
    except Exception as exc:  # noqa: BLE001 - a broken ruleset dir must not stop the report
        health_rows.append(["RULESET", f"unreadable: {type(exc).__name__}"])
    sync = db.get_setting("ruleset_sync_status")
    if sync:
        st = json.loads(sync)
        health_rows.append(["LAST RULES SYNC", f"{st.get('status')} at {st.get('at')}: {st.get('message', '')}"])
    rep.sections.append(Section("Health at report time", ["Component", "State"], health_rows))

    runs = db.query("SELECT * FROM schedule_runs WHERE started_at>=? AND started_at<? ORDER BY name, id", (a, b))
    by_name: dict[str, Counter[str]] = {}
    secs: dict[str, list[float]] = {}
    for r in runs:
        by_name.setdefault(r["name"], Counter())[r["status"]] += 1
        if r["seconds"] is not None:
            secs.setdefault(r["name"], []).append(r["seconds"])
    rep.sections.append(Section(
        "Scheduled scans", ["Schedule", "Runs", "OK", "Partial", "Failed", "Missed", "Skipped", "Avg seconds"],
        [[n, sum(c.values()), c["ok"], c["partial"], c["failed"], c["missed"], c["skipped"],
          round(sum(secs.get(n, [0])) / max(1, len(secs.get(n, []))), 1)] for n, c in sorted(by_name.items())],
        note="" if runs else "No scheduled scan ran this month."))
    bad = [r for r in runs if r["status"] in ("failed", "partial", "missed")]
    if bad:
        rep.sections.append(Section("Scheduled scan problems", ["When", "Schedule", "Status", "Message"],
                                    [[r["started_at"], r["name"], r["status"], r["message"] or "-"] for r in bad[:100]]))

    top = db.query(
        "SELECT r.path, r.sha256, r.score, r.reasons, s.started_at FROM scan_results r JOIN scans s ON s.id=r.scan_id"
        " JOIN (SELECT r2.path, MAX(r2.id) id FROM scan_results r2 JOIN scans s2 ON s2.id=r2.scan_id"
        "       WHERE s2.started_at>=? AND s2.started_at<? AND r2.score>0 GROUP BY r2.path) l ON l.id=r.id"
        " ORDER BY r.score DESC, r.path LIMIT ?", (a, b, TOP_FILES))
    rep.sections.append(Section(
        f"Highest-risk files (top {TOP_FILES}, latest result per path)", ["Score", "Path", "SHA-256", "Reasons", "Seen"],
        [[r["score"], r["path"], r["sha256"], "; ".join(json.loads(r["reasons"])[:4]) or "-", r["started_at"]]
         for r in top], note="" if top else "No file was flagged this month."))

    q = db.query("SELECT * FROM quarantine WHERE (quarantined_at>=? AND quarantined_at<?) OR"
                 " (restored_at>=? AND restored_at<?) ORDER BY id", (a, b, a, b))
    rep.sections.append(Section(
        "Quarantine actions", ["ID", "Path", "SHA-256", "Score", "Quarantined", "Status", "Restored"],
        [[r["id"], r["original_path"], r["sha256"], r["score"], r["quarantined_at"], r["status"],
          r["restored_at"] or "-"] for r in q], note="" if q else "No quarantine actions this month."))

    ev = db.query("SELECT * FROM canary_events WHERE suppressed=0 AND occurred_at>=? AND occurred_at<? ORDER BY id",
                  (a, b))
    rep.sections.append(Section(
        "Canary events", ["Time", "Event", "Bait file", "Process", "PID", "User", "Executable"],
        [[e["occurred_at"], e["event_type"], e["path"], e["process"] or "unknown", e["pid"] or "?",
          e["username"] or "unknown", e["exe"] or "-"] for e in ev[:500]],
        note="" if ev else "No canary was touched this month."))

    al = db.query("SELECT severity, source, COUNT(*) alerts, SUM(count) occurrences FROM alerts"
                  " WHERE first_at>=? AND first_at<? GROUP BY severity, source", (a, b))
    order = {"critical": 0, "high": 1, "medium": 2, "info": 3}
    al.sort(key=lambda r: (order.get(r["severity"], 9), r["source"]))
    rep.sections.append(Section("Alerts", ["Severity", "Source", "Alerts", "Occurrences (incl. duplicates)"],
                                [[r["severity"].upper(), r["source"], r["alerts"], r["occurrences"]] for r in al],
                                note="" if al else "No alerts this month."))
    dl = db.query("SELECT channel, status, COUNT(*) n FROM alert_deliveries WHERE at>=? AND at<?"
                  " GROUP BY channel, status ORDER BY channel, status", (a, b))
    rep.sections.append(Section("Alert delivery", ["Channel", "Status", "Messages"],
                                [[r["channel"], r["status"], r["n"]] for r in dl],
                                note="" if dl else "No alert was delivered (dashboard only, or no alerts)."))
    rep.sections.append(Section("About this report", ["", ""], [
        ["Contents", "Paths, hashes, scores, rule names and process names from the local database. "
                     "No file contents and no process command lines."],
        ["Times", "All times are UTC. The month runs from the 1st 00:00 to the 1st of the next month."],
        ["Scope", "Only what this machine's Sentinel recorded. Files never scanned are not covered."],
    ]))
    return rep


def report_path(cfg: Config, month: str, fmt: str) -> Path:
    return cfg.reports_dir / f"monthly-{month}.{fmt}"


def write_monthly(cfg: Config, db: Database, month: str, formats: tuple[str, ...] = ("html", "pdf"),
                  out_dir: Path | None = None) -> list[Path]:
    rep = build_monthly_report(cfg, db, month)
    cfg.ensure_dirs()
    out = []
    for fmt in formats:
        if fmt not in ("html", "pdf"):
            raise ReportError(f"unknown format {fmt!r}: html or pdf")
        path = (Path(out_dir) / f"monthly-{month}.{fmt}") if out_dir else report_path(cfg, month, fmt)
        path.parent.mkdir(parents=True, exist_ok=True)
        data = render_html(rep).encode("utf-8") if fmt == "html" else render_pdf(rep)
        tmp = path.with_name(path.name + ".tmp")
        fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
        with os.fdopen(fd, "wb") as fh:
            fh.write(data)
        os.replace(tmp, path)
        out.append(path)
    return out


def maybe_generate(cfg: Config, db: Database, now: float | None = None) -> list[Path] | None:
    """Scheduler hook: once a month, write the previous month's report and say so (info alert)."""
    import time

    if not cfg.reports.monthly:
        return None
    month = previous_month(month_of(time.time() if now is None else now))
    if db.get_setting("monthly_report_done") == month:
        return None
    if month not in available_months(db):  # e.g. installed this month: nothing to report for the last one
        db.set_setting("monthly_report_done", month)
        return None
    paths = write_monthly(cfg, db, month, tuple(cfg.reports.formats))
    db.set_setting("monthly_report_done", month)
    from sentinel.alerts.engine import AlertEngine, AlertInput

    AlertEngine(cfg, db).raise_alert(AlertInput("report", month, f"Monthly report for {month} is ready",
                                                [f"File: {p}" for p in paths]
                                                + ["View it on that machine, or: sentinel report monthly --month "
                                                   + month]))
    return paths


def available_months(db: Database) -> list[str]:
    rows = db.query("SELECT DISTINCT substr(started_at, 1, 7) m FROM scans UNION SELECT DISTINCT substr(first_at, 1, 7)"
                    " FROM alerts UNION SELECT DISTINCT substr(occurred_at, 1, 7) FROM canary_events ORDER BY m DESC")
    return [r["m"] for r in rows if r["m"] and MONTH_RE.match(r["m"])]


def report_summary(rep: Report) -> dict[str, Any]:
    return {"title": rep.title, "summary": dict(rep.summary), "sections": [s.title for s in rep.sections]}
