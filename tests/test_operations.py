"""Operations config (outside the freeze) and the append-only audit-log extensions."""

from __future__ import annotations

import re

import pytest

from src.backtest.freeze import verify_freeze
from src.config import PROJECT_ROOT, load_config
from src.logging_utils import audit_log
from src.logging_utils.audit_log import TABLES, AuditLog
from src.operations import OperationsConfigError, load_operations

CFG = load_config()


def write(tmp_path, text):
    p = tmp_path / "ops.yaml"
    p.write_text(text)
    return p


def test_defaults_are_safe():
    o = load_operations(CFG)
    assert o["paper"]["autonomy_mode"] == "research_only" and o["paper"]["kill_switch"] is False
    assert o["paper"]["enable_failed_systems"] == [] and o["ai"]["enabled"] is False


def test_operations_never_touch_the_frozen_config():
    before = verify_freeze()
    load_operations(CFG)
    assert before["ok"] and verify_freeze()["ok"]
    assert CFG["paper"] == load_config()["paper"]                     # caller's cfg not mutated


def test_kill_switches_are_ored(tmp_path):
    on = load_operations(CFG, write(tmp_path, "paper:\n  kill_switch: true\n  autonomy_mode: auto_paper\n"))
    assert on["paper"]["kill_switch"] is True and on["paper"]["autonomy_mode"] == "auto_paper"
    frozen_on = dict(CFG, paper={**CFG["paper"], "kill_switch": True})
    off = load_operations(frozen_on, write(tmp_path, "paper:\n  kill_switch: false\n"))
    assert off["paper"]["kill_switch"] is True                       # operations cannot switch it off


@pytest.mark.parametrize("bad", ["paper:\n  autonomy_mode: live\n", "ai:\n  effort: turbo\n",
                                 "paper:\n  enable_failed_systems: combined\n", "ai:\n  enabled: 'yes'\n"])
def test_invalid_operations_rejected(tmp_path, bad):
    with pytest.raises(OperationsConfigError):
        load_operations(CFG, write(tmp_path, bad))


def test_audit_log_is_append_only():
    src = (PROJECT_ROOT / "src" / "logging_utils" / "audit_log.py").read_text()
    # the only UPDATE / DELETE allowed in the module is the trigger that refuses them (audit fix M5);
    # the database itself is tested in test_audit_append_only.py
    src = re.sub(r'""".*?"""', "", src, flags=re.S)
    code = [ln for ln in src.splitlines() if "TRIGGER" not in ln and "RAISE(ABORT" not in ln
            and 'for op in ("UPDATE", "DELETE")' not in ln and not ln.strip().startswith("#")]
    assert not re.search(r"\b(UPDATE|DELETE|DROP|REPLACE)\b", "\n".join(code))
    assert not [m for m in dir(AuditLog) if m.startswith(("update", "delete", "remove", "clear"))]


def test_new_audit_tables_round_trip():
    a = AuditLog(":memory:", run_id="r")
    a.log_signal(session_date="2026-12-02", ticker="GOOG", strategy="rsi", signal=1, strength=float("nan"), reason="x")
    a.log_decision(session_date="2026-12-02", ticker="GOOG", system="combined", action="HOLD", outcome="no_order",
                   reason="r", values={"long_votes": 2})
    a.log_order_event(order_id=1, session_date="2026-12-02", ticker="GOOG", side="BUY", quantity=5,
                      status="awaiting_approval", actor="runner", values={}, message="m")
    a.log_control(event="kill_switch_on", actor="dashboard", values={"reason": "test"}, message="m")
    a.log_config_snapshot(config_hash="h", config={"a": 1}, operations_hash="o", operations={"b": 2}, code_version="c")
    for t in TABLES:
        a.table(t)
    assert a.table("signals").strength.isna().all() and a.table("decisions").action.iloc[0] == "HOLD"
    with pytest.raises(ValueError):
        a.table("sqlite_master")
    assert audit_log.TABLES[:2] == ("rejections", "risk_events")


def test_partial_operations_file_gets_safe_defaults(tmp_path):
    o = load_operations(CFG, write(tmp_path, "paper:\n  autonomy_mode: human_approval\n"))
    assert o["paper"]["enable_failed_systems"] == [] and o["paper"]["validation_status"].endswith(".json")
    assert o["ai"]["enabled"] is False and o["paper"]["autonomy_mode"] == "human_approval"
    empty = load_operations(CFG, tmp_path / "missing.yaml")
    assert empty["paper"]["autonomy_mode"] == "research_only" and empty["paper"]["kill_switch"] is False
