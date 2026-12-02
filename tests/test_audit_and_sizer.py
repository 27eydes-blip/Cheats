"""Audit log (append-only SQLite) and the deterministic sizer."""

from __future__ import annotations

import json

import pandas as pd
import pytest

from src.config import load_config
from src.engine.sizer import affordable_shares, cost_rate, target_shares
from src.logging_utils.audit_log import AuditLog

CFG = load_config()


def test_audit_log_roundtrip_file(tmp_path):
    path = tmp_path / "sub" / "audit.sqlite"
    log = AuditLog(path, run_id="r1")
    log.log_rejection(decision_date="2020-01-02", ticker="GOOG", side="BUY", quantity=10,
                      reference_price=100.0, source="policy", rule="low_volume",
                      all_rules=["low_volume", "stale_data"], values={"low_volume": {"ratio": 0.2}},
                      message="low volume")
    log.log_event(event_date="2020-01-02", ticker=None, event="daily_loss_halt",
                  values={"daily_return": -0.04}, message="halt")
    log.close()
    log2 = AuditLog(path)
    rej, ev = log2.rejections(), log2.events()
    assert len(rej) == 1 and len(ev) == 1
    row = rej.iloc[0]
    assert row["rule"] == "low_volume" and row["decision_date"] == "2020-01-02"
    assert json.loads(row["all_rules"]) == ["low_volume", "stale_data"]
    assert json.loads(row["rule_values"])["low_volume"]["ratio"] == 0.2
    assert pd.Timestamp(row["logged_at_utc"]).tzinfo is not None
    assert row["run_id"] == "r1"
    assert ev.iloc[0]["event"] == "daily_loss_halt"


def test_cost_rate_from_config():
    c = CFG["costs"]
    assert cost_rate(CFG) == pytest.approx((c["commission_bps"] + c["spread_bps_per_side"]
                                            + c["slippage_bps"]) / 1e4)


def test_target_shares_whole_and_affordable():
    # 100,000 / (100 * 1.0007) = 999.3 -> 999 whole shares
    assert target_shares(100_000.0, 100.0, CFG) == 999
    assert 999 * 100.0 * (1 + cost_rate(CFG)) <= 100_000.0
    assert target_shares(100_000.0, 0.0, CFG) == 0
    assert target_shares(-5.0, 100.0, CFG) == 0


def test_affordable_shares_after_gap():
    # Sized at close 100 (999 shares); next open gaps to 110 -> only 908 affordable.
    assert affordable_shares(100_000.0, 110.0, CFG) == 908
    assert affordable_shares(0.0, 110.0, CFG) == 0
