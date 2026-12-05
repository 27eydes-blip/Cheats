"""Scheduled ruleset updates (Phase 3C item 4).

With ``[rules] auto_update_hours`` above 0, the scheduler service runs the same three steps an operator
would, every N hours, in a background thread:

1. ``sync --update``: fetch each source at its current HEAD into a fresh staging set.
2. ``fpcheck``: the false-positive gate on the clean corpus.
3. ``promote``: activate the set only if the gate passed. The previous set is kept as ``active.prev``.

Any failure leaves the active (last good) ruleset untouched:
- a source that cannot be fetched;
- a gate that fails;
- an error.

It also records ``ruleset_sync_status`` = failed, which the alert engine turns into a "Ruleset update
failed" alert. Every attempt, good or bad, is an audit entry.

Off by default: sync needs git, network access to the rule sources, and a few minutes of CPU for the gate.
"""

from __future__ import annotations

import json
import threading
import time
from typing import Any, Callable

from sentinel.config import Config
from sentinel.db import Database, utcnow

LAST = "ruleset_auto_last"
_run_lock = threading.Lock()


def record_status(db: Database, status: str, message: str) -> None:
    from sentinel.alerts.redact import redact

    db.set_setting("ruleset_sync_status", json.dumps({"status": status, "at": utcnow(),
                                                      "message": redact(message)[:500]}))


def run_update(cfg: Config, db: Database, log: Callable[[str], None] = lambda m: None,
               sync_fn: Callable[..., Any] | None = None, fpcheck_fn: Callable[..., Any] | None = None,
               promote_fn: Callable[..., Any] | None = None) -> dict[str, Any]:
    """One full attempt. Returns {"status": "promoted"|"failed", "stage": ..., "message": ...}."""
    from sentinel import audit
    from sentinel.ruleset import gate
    from sentinel.ruleset import sync as S

    sync_fn = sync_fn or S.sync
    fpcheck_fn = fpcheck_fn or gate.fpcheck
    promote_fn = promote_fn or gate.promote
    stage = "sync"
    try:
        cfg.ensure_dirs()
        res = sync_fn(cfg, update=True, log=log)
        bad = [r for r in res.reports if r.status == "failed"]
        if bad:
            raise RuntimeError("; ".join(f"{r.name}: {r.message or r.status}" for r in bad))
        stage = "fpcheck"
        rep = fpcheck_fn(cfg, log=log)
        if not rep.passed:
            raise RuntimeError(f"false-positive gate failed: {rep.reason}")
        stage = "promote"
        man = promote_fn(cfg, log=log)
        out = {"status": "promoted", "stage": "done", "version": man.get("version"),
               "message": f"ruleset {man.get('version')} promoted"}
        record_status(db, "ok", out["message"])
    except Exception as exc:  # noqa: BLE001 - any failure keeps the last good set and raises an alert
        out = {"status": "failed", "stage": stage, "message": f"{stage}: {type(exc).__name__}: {exc}"}
        record_status(db, "failed", out["message"] + " (the last good ruleset stays active)")
    audit.record(db, "ruleset_update", "scheduler", **{k: v for k, v in out.items() if k != "message"},
                 message=out["message"][:300])
    return out


def due(cfg: Config, db: Database, now: float) -> bool:
    hours = cfg.rules.auto_update_hours
    if not hours or hours <= 0:
        return False
    try:
        last = float(db.get_setting(LAST) or 0)
    except ValueError:
        last = 0.0
    return last > now or now - last >= hours * 3600  # a last time in the future means the clock moved back


def maybe_update(cfg: Config, db: Database, now: float | None = None, background: bool = True,
                 **fns: Any) -> threading.Thread | dict[str, Any] | None:
    """For the scheduler tick. Never blocks the tick when ``background``; one attempt at a time."""
    now = time.time() if now is None else now
    if not due(cfg, db, now) or not _run_lock.acquire(blocking=False):
        return None
    db.set_setting(LAST, str(now))  # set first: a crashing update must not retry every tick

    def work() -> dict[str, Any]:
        try:
            return run_update(cfg, db, **fns)
        finally:
            _run_lock.release()

    if not background:
        return work()
    t = threading.Thread(target=work, name="ruleset-update", daemon=True)
    t.start()
    return t
