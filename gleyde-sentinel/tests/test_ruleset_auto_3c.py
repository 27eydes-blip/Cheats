"""Scheduled ruleset updates (Phase 3C item 4): through the false-positive gate, the last good set kept,
failures alerted and audited. Sync, gate and promote are stubbed (no git, no network)."""

from __future__ import annotations

import json
from types import SimpleNamespace as NS

import pytest

from sentinel import audit
from sentinel.alerts import sources
from sentinel.config import Config
from sentinel.db import Database
from sentinel.ruleset import auto


@pytest.fixture
def env(tmp_path):
    cfg = Config(data_dir=tmp_path / "d")
    cfg.ensure_dirs()
    cfg.rules.auto_update_hours = 24
    return cfg, Database(cfg.db_path)


def stubs(sync_ok=True, gate_ok=True, promote_raises=None):
    calls = []

    def sync(cfg, update, log):
        calls.append(("sync", update))
        return NS(reports=[NS(name="src", status="ok" if sync_ok else "failed", message="git fetch timed out")])

    def fpcheck(cfg, log):
        calls.append("fpcheck")
        return NS(passed=gate_ok, reason="rule X hit 12 clean files")

    def promote(cfg, log):
        calls.append("promote")
        if promote_raises:
            raise promote_raises
        return {"version": "2026-12-05"}

    return calls, {"sync_fn": sync, "fpcheck_fn": fpcheck, "promote_fn": promote}


def test_good_update_promotes_through_the_gate(env):
    cfg, db = env
    calls, fns = stubs()
    out = auto.maybe_update(cfg, db, now=1e9, background=False, **fns)
    assert out["status"] == "promoted" and calls == [("sync", True), "fpcheck", "promote"]
    assert json.loads(db.get_setting("ruleset_sync_status"))["status"] == "ok"
    assert sources.ruleset_sync(cfg, db, 1e9) == []
    assert audit.recent(db, 1)[0]["event"] == "ruleset_update" and audit.verify(db).ok


@pytest.mark.parametrize("kind", ["sync", "gate", "promote"])
def test_failed_update_keeps_last_good_set_and_alerts(env, kind):
    cfg, db = env
    calls, fns = stubs(sync_ok=kind != "sync", gate_ok=kind != "gate",
                       promote_raises=RuntimeError("disk full") if kind == "promote" else None)
    out = auto.maybe_update(cfg, db, now=1e9, background=False, **fns)
    assert out["status"] == "failed"
    if kind != "promote":
        assert "promote" not in calls  # never activated without a passing gate
    alerts = sources.ruleset_sync(cfg, db, 1e9)
    assert len(alerts) == 1 and alerts[0].title == "Ruleset update failed"
    assert any("last good ruleset stays active" in line for line in alerts[0].detail)
    assert sources.ruleset_sync(cfg, db, 1e9) == []  # one alert per failure, not one per tick
    entry = audit.recent(db, 1)[0]
    assert entry["event"] == "ruleset_update" and json.loads(entry["detail"])["status"] == "failed"


def test_schedule_and_off_switch(env):
    cfg, db = env
    calls, fns = stubs()
    assert auto.maybe_update(cfg, db, now=1e9, background=False, **fns)
    assert auto.maybe_update(cfg, db, now=1e9 + 3600, background=False, **fns) is None  # not due yet
    assert auto.maybe_update(cfg, db, now=1e9 + 86400, background=False, **fns)
    assert auto.maybe_update(cfg, db, now=1e9 - 86400 * 30, background=False, **fns)  # clock moved back
    cfg.rules.auto_update_hours = 0
    assert auto.maybe_update(cfg, db, now=1e12, background=False, **fns) is None
    assert Config().rules.auto_update_hours == 0  # off by default


def test_crash_does_not_retry_every_tick(env):
    cfg, db = env

    def boom(*a, **k):
        raise MemoryError("synthetic")

    out = auto.maybe_update(cfg, db, now=1e9, background=False, sync_fn=boom)
    assert out["status"] == "failed"
    assert auto.maybe_update(cfg, db, now=1e9 + 60, background=False, sync_fn=boom) is None


def test_background_thread(env):
    cfg, db = env
    _, fns = stubs()
    t = auto.maybe_update(cfg, db, now=1e9, **fns)
    t.join(10)
    assert json.loads(db.get_setting("ruleset_sync_status"))["status"] == "ok"
