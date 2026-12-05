"""What raises alerts. Each source reads state other processes wrote to SQLite, so it
works whichever process (scanner, watcher, scheduler) produced the event.

Event sources keep a watermark (last row id seen) in ``settings``. On the very
first check a watermark starts 24 hours back: recent events still alert, an old
history does not flood the channels on install.

Condition sources (a watcher down, the vault key missing) alert when the
condition starts, again every ``reminder_hours`` while it lasts, and once
("recovered", info) when it ends.
"""

from __future__ import annotations

import json
import os
import time
from datetime import datetime, timezone
from typing import Any, Callable

from sentinel.alerts.engine import AlertInput
from sentinel.config import Config
from sentinel.db import Database

FIRST_LOOKBACK = 24 * 3600


def _iso_ago(seconds: float) -> str:
    return datetime.fromtimestamp(time.time() - seconds, timezone.utc).isoformat(timespec="seconds")


def _watermark(db: Database, name: str, table: str, time_col: str, sql: str | None = None) -> int:
    key = f"alerts_wm:{name}"
    v = db.get_setting(key)
    if v is not None:
        return int(v)
    row = db.query_one(sql or f"SELECT MAX(id) m FROM {table} WHERE {time_col} < ?", (_iso_ago(FIRST_LOOKBACK),))  # nosec B608 - table/time_col are literals from the callers in this module
    wm = int(row["m"] or 0) if row else 0
    db.set_setting(key, str(wm))
    return wm


def _set_wm(db: Database, name: str, value: int) -> None:
    db.set_setting(f"alerts_wm:{name}", str(value))


def _base(path: str) -> str:
    return os.path.basename(path.rstrip("/\\")) or path


# ---- event sources ------------------------------------------------------------------------
def quarantine_events(cfg: Config, db: Database, now: float) -> list[AlertInput]:
    wm = _watermark(db, "quarantine", "quarantine", "quarantined_at")
    rows = db.query("SELECT * FROM quarantine WHERE id>? ORDER BY id", (wm,))
    out = []
    for r in rows:
        reasons = json.loads(r["reasons"] or "[]")
        out.append(AlertInput("quarantine", r["sha256"], f"File quarantined: {_base(r['original_path'])}",
                              [f"Path: {r['original_path']}", f"SHA-256: {r['sha256']}", f"Score: {r['score']}",
                               f"Quarantine id: {r['id']} (restore: sentinel quarantine restore {r['id']})"]
                              + [f"Reason: {x}" for x in reasons[:5]]))
    if rows:
        _set_wm(db, "quarantine", rows[-1]["id"])
    return out


def canary_events(cfg: Config, db: Database, now: float) -> list[AlertInput]:
    wm = _watermark(db, "canary", "canary_events", "occurred_at")
    rows = db.query("SELECT * FROM canary_events WHERE id>? ORDER BY id", (wm,))
    out = []
    for r in rows:
        if r["suppressed"]:
            continue
        who = r["process"] or "unknown process"
        # Process name, pid, user and executable path only: command lines can hold secrets.
        out.append(AlertInput("canary", f"{r['path']}:{r['exe'] or who}", f"Canary {r['event_type']}: {r['path']}",
                              [f"Bait file: {r['path']}", f"Event: {r['event_type']} at {r['occurred_at']}",
                               f"Process: {who}" + (f" (pid {r['pid']})" if r["pid"] else ""),
                               f"Executable: {r['exe'] or 'unknown'}", f"User: {r['username'] or 'unknown'}"]))
    if rows:
        _set_wm(db, "canary", rows[-1]["id"])
    return out


def yara_high_hits(cfg: Config, db: Database, now: float) -> list[AlertInput]:
    """HIGH-tier YARA matches. A file that was also quarantined is covered by that alert."""
    wm = _watermark(db, "yara_high", "", "", "SELECT MAX(r.id) m FROM scan_results r JOIN scans s ON s.id = r.scan_id"
                                            " WHERE s.started_at < ?")
    rows = db.query("SELECT id, scan_id, path, sha256, score, matches FROM scan_results WHERE id>? ORDER BY id", (wm,))
    out = []
    quarantined = {r["sha256"] for r in db.query("SELECT sha256 FROM quarantine WHERE quarantined_at>=?",
                                                  (_iso_ago(FIRST_LOOKBACK),))}
    for r in rows:
        if not r["matches"] or '"high"' not in r["matches"]:
            continue
        rules = [m for m in json.loads(r["matches"]) if m.get("tier") == "high" and m.get("points", 0) > 0]
        if not rules or r["sha256"] in quarantined:
            continue
        out.append(AlertInput("yara_high", r["sha256"] or r["path"], f"High-confidence YARA match: {_base(r['path'])}",
                              [f"Path: {r['path']}", f"SHA-256: {r['sha256']}", f"Score: {r['score']}",
                               f"Scan: #{r['scan_id']}"]
                              + [f"Rule: {m['rule']} ({m.get('source', '?')})" for m in rules[:5]]))
    if rows:
        _set_wm(db, "yara_high", rows[-1]["id"])
    return out


RUN_SOURCES = {"failed": "scan_failed", "partial": "scan_partial", "missed": "scan_missed", "skipped": "scan_skipped"}


def schedule_runs(cfg: Config, db: Database, now: float) -> list[AlertInput]:
    wm = _watermark(db, "schedule_runs", "schedule_runs", "started_at")
    rows = db.query("SELECT * FROM schedule_runs WHERE id>? ORDER BY id", (wm,))
    out, last = [], wm
    for r in rows:
        if r["finished_at"] is None:
            break  # still running: look again next time (the watermark stops here)
        last = r["id"]
        src = RUN_SOURCES.get(r["status"])
        if not src:
            continue
        what = {"failed": "failed", "partial": "finished with errors", "missed": "was missed",
                "skipped": "was skipped (another scan was running)"}[r["status"]]
        out.append(AlertInput(src, r["name"], f"Scheduled scan {r['name']} {what}",
                              [f"Target: {r['target']} ({r['profile']})", f"Started: {r['started_at']}",
                               f"Trigger: {r['trigger']}", f"Message: {r['message'] or '-'}",
                               f"Files: {r['files_scanned']}, flagged {r['flagged']}, errors {r['errors']}"]))
    if last != wm:
        _set_wm(db, "schedule_runs", last)
    return out


def ruleset_sync(cfg: Config, db: Database, now: float) -> list[AlertInput]:
    raw = db.get_setting("ruleset_sync_status")
    if not raw:
        return []
    st = json.loads(raw)
    if st.get("status") == "ok" or db.get_setting("alerts_seen:ruleset_sync") == st.get("at"):
        return []
    db.set_setting("alerts_seen:ruleset_sync", st.get("at", ""))
    return [AlertInput("ruleset_sync_failed", "sync", "Ruleset update failed",
                       [f"At: {st.get('at')}", f"Message: {st.get('message', '-')}",
                        "The previously promoted ruleset stays active."])]


# ---- condition sources -------------------------------------------------------------------------
def _condition(cfg: Config, db: Database, now: float, name: str, active: bool, inp: AlertInput,
               recovered: str) -> list[AlertInput]:
    key = f"alerts_state:{name}"
    last = db.get_setting(key)
    if active:
        if last is None or now - float(last) >= cfg.alerts.reminder_hours * 3600:
            db.set_setting(key, str(now))
            if last is not None:
                inp.title += " (still)"
                inp.key += f":reminder:{int(now)}"  # a reminder is not a duplicate
            return [inp]
        return []
    if last is not None:
        db.execute("DELETE FROM settings WHERE key=?", (key,))
        return [AlertInput("recovered", f"{name}:{int(now)}", recovered, [])]
    return []


def watchers_down(cfg: Config, db: Database, now: float) -> list[AlertInput]:
    from sentinel.canary.health import file_watcher_health, scheduler_health, watcher_health

    out = []
    for name, h, what in (("canary_watcher", watcher_health(cfg, db), "Canary watcher"),
                          ("file_watcher", file_watcher_health(cfg, db), "File watcher (real-time scanning)"),
                          ("scheduler", scheduler_health(cfg, db), "Scheduler (scheduled scans)")):
        out += _condition(cfg, db, now, name, h.down,
                          AlertInput("watcher_down", name, f"{what} is DOWN", [h.message]), f"{what} is back up")
    return out


def key_missing(cfg: Config, db: Database, now: float) -> list[AlertInput]:
    from sentinel import keystore

    state = keystore.blocked_state(db)
    why = state["message"] if state else None
    if why is None and cfg.quarantine.auto_quarantine and \
            db.query_one("SELECT COUNT(*) n FROM schedules WHERE enabled=1")["n"]:
        why = keystore.quarantine_blocker(cfg, db)  # this process runs the scheduled scans
    detail = [f"Reason: {why}"] if why else []
    if state:
        detail += [f"Reported by: {state['by']}, last {state['last']}",
                   f"Files flagged but not quarantined: {state.get('refused', 0)}"]
    detail.append("Fix: set GLEYDE_QUARANTINE_KEY for the scanner and services (sentinel key generate).")
    return _condition(cfg, db, now, "quarantine_key", why is not None,
                      AlertInput("key_missing", "quarantine_key", "Quarantine is blocked: no usable vault key", detail),
                      "Quarantine works again (vault key available)")


def audit_chain(cfg: Config, db: Database, now: float) -> list[AlertInput]:
    """A broken audit chain is a critical alert (raised once, reminded, and cleared when fixed)."""
    from sentinel import audit

    v = audit.verify(db)
    out = _condition(cfg, db, now, "audit_chain", not v.ok,
                     AlertInput("audit_broken", "audit_chain", "Audit log tampering detected",
                                [*v.problems[:5], "Records of what Sentinel did were changed, deleted or reordered.",
                                 "Keep copies of sentinel.db, local.key and audit.head before changing anything."]),
                     "Audit log chain verifies again")
    if out and out[0].source == "audit_broken" and ":reminder:" not in out[0].key:
        audit.record(db, "audit_broken", "system", problems=v.problems[:5])  # chained after the break
    return out


def config_changed(cfg: Config, db: Database, now: float) -> list[AlertInput]:
    from sentinel import audit
    from sentinel import config_integrity as CI

    st = CI.check_or_adopt(cfg, db)
    bad = st.status in (CI.CHANGED, CI.MISSING, CI.NO_KEY)
    out = _condition(cfg, db, now, "config_integrity", bad,
                     AlertInput("config_changed", "config_integrity", "Config file changed without being accepted",
                                [st.detail, "If this was you: sentinel config accept. If not, find out who changed it."]),
                     "Config file accepted again")
    if out and out[0].source == "config_changed" and ":reminder:" not in out[0].key:
        audit.record(db, "config_changed", "system", path=st.path, detail=st.detail)
    return out


SOURCES: list[tuple[str, Callable[[Config, Database, float], list[AlertInput]]]] = [
    ("canary", canary_events),
    ("quarantine", quarantine_events),
    ("yara_high", yara_high_hits),
    ("watchers", watchers_down),
    ("schedule_runs", schedule_runs),
    ("audit_chain", audit_chain),
    ("config_integrity", config_changed),
    ("key_missing", key_missing),
    ("ruleset_sync", ruleset_sync),
]
