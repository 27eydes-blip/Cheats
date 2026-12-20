"""`sentinel status --json`: one machine-readable snapshot (Phase 2B-2 item 3).

For monitoring scripts and the operator: watcher health, last scan, open alerts,
quarantine key state and ruleset version. Never includes a key, a credential or
a file's contents: where the key comes from (env / keychain / file) is reported,
the key itself never is.

"Open alerts": unacknowledged critical, high and medium alerts (``sentinel alerts
ack ID`` or the dashboard's Acknowledge button). An acknowledged alert that
happens again opens again.
"""

from __future__ import annotations

import json
import socket
import time
from typing import Any

from sentinel import __version__
from sentinel.alerts.redact import redact
from sentinel.config import Config
from sentinel.db import Database, utcnow

SCHEMA = 1


def _health(h: Any) -> dict[str, Any]:
    return {"state": h.state, "label": h.label, "message": redact(h.message), "last_beat": h.last_beat,
            "age_seconds": round(h.age_seconds, 1) if h.age_seconds is not None else None, "pid": h.pid}


def collect_status(cfg: Config, db: Database, now: float | None = None) -> dict[str, Any]:
    from sentinel import keystore
    from sentinel import schedule as S
    from sentinel.canary.health import file_watcher_health, scheduler_health, watcher_health

    now = time.time() if now is None else now
    watchers = {"canary": _health(watcher_health(cfg, db, now)),
                "file_watcher": _health(file_watcher_health(cfg, db, now)),
                "scheduler": _health(scheduler_health(cfg, db, now))}

    last = db.query_one("SELECT * FROM scans ORDER BY id DESC LIMIT 1")
    last_scan = None
    if last:
        last_scan = {"id": last["id"], "target": redact(last["target"]), "started_at": last["started_at"],
                     "finished_at": last["finished_at"], "files_scanned": last["files_scanned"],
                     "files_flagged": last["files_flagged"], "files_quarantined": last["files_quarantined"],
                     "errors": last["errors"],
                     "complete": last["finished_at"] is not None and not last.get("interrupted"),
                     "interrupted": bool(last.get("interrupted"))}
    last_run = db.query_one("SELECT name, status, started_at, message FROM schedule_runs ORDER BY id DESC LIMIT 1")

    from sentinel.alerts.engine import open_alerts

    since = now - 24 * 3600
    rows = open_alerts(db, 100_000)
    by_sev: dict[str, int] = {}
    for r in rows:
        by_sev[r["severity"]] = by_sev.get(r["severity"], 0) + 1
    suppressed = db.query_one("SELECT COUNT(*) n FROM alert_deliveries WHERE status='rate_limited' AND epoch>=?",
                              (since,))["n"]
    keep = ("id", "severity", "source", "title", "first_at", "last_at", "count", "digest_pending")
    rows = [{k: r[k] for k in keep} for r in rows]

    blocked = keystore.blocked_state(db)
    try:
        info = keystore.find_key(cfg)
        source, key_error = (info.source if info else None), None
    except keystore.KeyUnavailable as exc:
        source, key_error = None, redact(str(exc))
    live = keystore.quarantine_blocker(cfg, db) if cfg.quarantine.auto_quarantine else None

    try:
        from sentinel.ruleset.overview import overview

        act = overview(cfg)["active"]
        ruleset = {"active_version": act["version"] if act else None, "rules": act["rules"] if act else 0,
                   "fp_gate_disabled": len(act["disabled"]) if act else 0,
                   "starter_rules": True, "error": None}
    except Exception as exc:  # noqa: BLE001
        ruleset = {"active_version": None, "rules": 0, "fp_gate_disabled": 0, "starter_rules": True,
                   "error": type(exc).__name__}
    sync = db.get_setting("ruleset_sync_status")
    try:
        ruleset["last_sync"] = json.loads(sync) if sync else None
    except ValueError:
        ruleset["last_sync"] = None
    if ruleset["last_sync"] and "message" in ruleset["last_sync"]:
        ruleset["last_sync"]["message"] = redact(str(ruleset["last_sync"]["message"]))

    down = [k for k, v in watchers.items() if v["state"] == "down"]
    problems = [f"{watchers[k]['label']}: {watchers[k]['message']}" for k in down]
    if blocked or live:
        problems.append("QUARANTINE BLOCKED: " + redact((blocked or {}).get("message") or live or ""))
    from sentinel.alerts.health import delivery_problems, test_send_status

    delivery = delivery_problems(cfg, db, now)
    problems.extend("ALERTS NOT GETTING THROUGH: " + line for line in delivery["lines"])
    real_tests = {ch: t["state"] for ch, t in test_send_status(cfg, db).items()}
    from sentinel.response.isolation import is_isolated

    isolated = is_isolated(cfg)
    if isolated:
        problems.append(f"NETWORK ISOLATED by Sentinel since {isolated.get('at')}: "
                        "sentinel response restore-network (as administrator) once it is safe")
    overdue = [{"name": o["name"], "next_due_epoch": o["next_due_epoch"]} for o in S.overdue(cfg, db)]
    c = cfg.client
    return {
        "schema": SCHEMA,
        "generated_at": utcnow(),
        "version": __version__,
        "host": socket.gethostname(),
        "client": {"name": c.name or None, "plan": c.plan or None, "machines": list(c.machines)},
        "ok": not problems,
        "problems": problems,
        "watchers": watchers,
        "last_scan": last_scan,
        "last_scheduled_run": dict(last_run) if last_run else None,
        "overdue_schedules": overdue,
        "open_alerts": {"count": len(rows), "by_severity": by_sev, "definition": "unacknowledged critical, high "
                        "and medium alerts (sentinel alerts ack ID)", "suppressed_last_24h": suppressed,
                        "latest": [{k: (redact(v) if isinstance(v, str) else v) for k, v in r.items()}
                                   for r in rows[:10]]},
        "key": {"source": source, "error": key_error, "blocked": bool(blocked),
                "blocked_detail": {k: redact(str(v)) for k, v in blocked.items()} if blocked else None,
                "live_blocker": redact(live) if live else None, "auto_quarantine": cfg.quarantine.auto_quarantine},
        "ruleset": ruleset,
        "alert_delivery": {"problems": delivery["lines"], "real_test": real_tests},
        "network_isolated": isolated,
    }
