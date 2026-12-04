"""Phase 7: paper trading on SYNTHETIC data after the locked window (no network, no API key).

Covers: the default research_only run, the failed-validation gate in every mode, explicit
opt-in, auto_paper fills through the shared cost model, the human-approval queue (approve,
reject, expire), the kill switch (immediate cancel, refused approvals, forced exits still
allowed, config switch), the locked-window guard and no replays, fill-time checks, AI
output never influencing orders, the Streamlit kill-switch button and approval queue, and
deliberate breakages.
"""

from __future__ import annotations

import copy
import json
from pathlib import Path

import numpy as np
import pandas as pd
import pytest

from tests.dashboard_auth import setup_users, signed_in
from src.ai.analyst import AIResult
from src.ai.schemas import MarketAnalysis
from src.backtest.costs import CostModel
from src.config import PROJECT_ROOT, load_config
from src.data.calendar import trading_sessions
from src.engine.decision_policy import ENTER, EXIT, HOLD
from src.logging_utils.audit_log import AuditLog
from src.operations import load_operations
from src.paper import paper_runner as PR
from src.paper import validation_status as VS
from src.paper.store import PaperStore, PaperStoreError
from src.risk.risk_engine import Position

BASE = load_operations(load_config())
COSTS = CostModel.from_config(BASE)
IDX = trading_sessions(pd.Timestamp("2024-01-02"), pd.Timestamp("2027-03-31"))
LOCKED_END = pd.Timestamp(BASE["splits"]["boundaries"]["locked_test_end"])
P = [d for d in IDX if d > LOCKED_END]                   # paper-era sessions: P[0] = 2026-12-02
FAILED_ALL = {"systems": {s: {"status": "failed"} for s in ("combined", "rsi")}}


def bars_frame() -> pd.DataFrame:
    rng = np.random.default_rng(7)
    c = 100 * np.exp(np.cumsum(rng.normal(0.0003, 0.01, len(IDX))))
    o = c * np.exp(rng.normal(0, 0.003, len(IDX)))
    return pd.DataFrame({"open": o, "high": np.maximum(o, c) * 1.004, "low": np.minimum(o, c) * 0.996,
                         "close": c, "volume": 1e6}, index=IDX)


BARS = bars_frame()
IRX = pd.Series(2.0, index=IDX)


def loader(cfg, ticker):
    return BARS.copy(), IRX.copy()


class ScriptedPolicy:
    """Real policy evaluation; the ACTION is scripted per date so tests are deterministic."""

    def __init__(self, real, script):
        self.real, self.script, self.rules = real, script, real.rules

    def evaluate(self, sig):
        return self.real.evaluate(sig)

    def decide(self, row, is_long):
        a = self.script.get(pd.Timestamp(row.name), HOLD)
        if (a == ENTER and is_long) or (a == EXIT and not is_long):
            a = HOLD
        return a, f"scripted {a}"


def make(tmp_path, mode="research_only", enable=(), script=None, status=None, analyst=None, kill=False,
         name="paper"):
    cfg = copy.deepcopy(BASE)
    cfg["paper"].update({"autonomy_mode": mode, "enable_failed_systems": list(enable), "kill_switch": kill})
    audit = AuditLog(tmp_path / f"{name}_audit.sqlite", run_id="t")
    store = PaperStore(tmp_path / f"{name}.sqlite", audit, cfg["backtest"]["initial_capital"])
    r = PR.PaperRunner(cfg, store, audit, analyst=analyst, loader=loader,
                       status=FAILED_ALL if status is None else status)
    r.policy = ScriptedPolicy(r.policy, script or {})
    return r, store, audit


def run_through(r, d):
    return r.run(until=d)


# --------------------------------------------------------------------- default
def test_default_config_is_research_only_and_failed_validation_on_disk():
    assert BASE["paper"]["autonomy_mode"] == "research_only" and BASE["paper"]["enable_failed_systems"] == []
    st = VS.load_status(PROJECT_ROOT / BASE["paper"]["validation_status"])
    assert st["systems"] and all(v["status"] == "failed" for v in st["systems"].values())


def test_research_only_logs_signals_and_ai_but_places_nothing(tmp_path):
    fake = FakeAnalyst("ok")
    r, store, audit = make(tmp_path, script={P[0]: ENTER, P[2]: ENTER}, analyst=fake)
    res = run_through(r, P[3])
    assert [x.session_date for x in res] == P[:4]
    assert res[0].action == ENTER and res[0].outcome == "not_placed:research_only"
    assert store.orders() == [] and store.positions() == {}
    assert len(audit.table("signals")) == 4 * len(r.strategies)
    assert audit.table("decisions").outcome.tolist()[0] == "not_placed:research_only"
    assert len(store.ai_summaries()) == 4 and fake.calls == 4
    assert store.account()["cash"] == pytest.approx(BASE["backtest"]["initial_capital"] * (1 + 0.02 / 252) ** 3)


@pytest.mark.parametrize("mode", ["research_only", "human_approval", "auto_paper"])
def test_failed_validation_places_no_orders_in_any_mode(tmp_path, mode):
    r, store, audit = make(tmp_path, mode=mode, script={P[0]: ENTER, P[1]: ENTER, P[2]: ENTER})
    res = run_through(r, P[2])
    want = "not_placed:research_only" if mode == "research_only" else "not_placed:failed_validation"
    assert all(x.outcome == want for x in res if x.action == ENTER) and store.orders() == []


def test_missing_validation_record_fails_closed(tmp_path):
    r, store, _ = make(tmp_path, mode="auto_paper", script={P[0]: ENTER}, status={"systems": {}})
    assert run_through(r, P[0])[0].outcome == "not_placed:failed_validation"
    assert VS.order_permission("combined", VS.load_status(tmp_path / "nope.json"), [])[0] is False


# --------------------------------------------------------------------- auto_paper
def test_auto_paper_with_explicit_opt_in_fills_with_shared_cost_model(tmp_path):
    r, store, audit = make(tmp_path, mode="auto_paper", enable=["combined"], script={P[0]: ENTER, P[3]: EXIT})
    res = run_through(r, P[5])
    assert res[0].outcome == "queued" and len(res[1].fills) == 1
    buy = store.order(res[0].orders[0])
    open1 = float(BARS.loc[P[1], "open"])
    assert buy["status"] == "filled" and buy["fill_date"] == str(P[1].date())
    assert buy["fill_price"] == pytest.approx(COSTS.buy_price(open1))
    assert buy["commission"] == pytest.approx(COSTS.commission(buy["fill_quantity"] * COSTS.buy_price(open1)))
    sell = store.order(res[3].orders[0])
    assert sell["side"] == "SELL" and sell["status"] == "filled" and sell["fill_date"] == str(P[4].date())
    assert sell["fill_price"] == pytest.approx(COSTS.sell_price(float(BARS.loc[P[4], "open"])))
    assert store.positions() == {}
    ev = audit.table("order_events")
    assert ev.status.tolist() == ["queued", "filled", "queued", "filled"]


# --------------------------------------------------------------------- human approval
def test_human_approval_queue_approve_reject_expire(tmp_path):
    r, store, audit = make(tmp_path, mode="human_approval", enable=["combined"],
                           script={P[0]: ENTER, P[2]: ENTER, P[4]: ENTER})
    res = run_through(r, P[0])
    oid = res[0].orders[0]
    assert store.pending_approvals()[0]["id"] == oid
    store.decide(oid, False, "tester", "no")                           # rejected
    res = run_through(r, P[2])
    assert store.order(oid)["status"] == "rejected_by_human" and res[0].fills == []
    oid2 = res[-1].orders[0]                                           # left waiting -> expires at next open
    res = run_through(r, P[4])
    assert store.order(oid2)["status"] == "expired" and store.positions() == {}
    oid3 = res[-1].orders[0]
    store.decide(oid3, True, "tester", "ok")
    res = run_through(r, P[5])
    assert store.order(oid3)["status"] == "filled" and store.positions()["GOOG"]["shares"] > 0
    with pytest.raises(PaperStoreError):
        store.decide(oid3, True, "tester", "again")                    # only awaiting orders can be decided
    assert {"order_rejected_by_human", "order_approved"} <= set(audit.table("control_events").event)


# --------------------------------------------------------------------- kill switch
def test_kill_switch_cancels_immediately_refuses_approval_and_blocks_orders(tmp_path):
    r, store, audit = make(tmp_path, mode="human_approval", enable=["combined"], script={P[0]: ENTER, P[1]: ENTER})
    oid = run_through(r, P[0])[0].orders[0]
    with pytest.raises(PaperStoreError):
        store.set_kill_switch(True, "tester", "  ")                    # reason required
    assert store.set_kill_switch(True, "tester", "manual halt") == 1
    assert store.order(oid)["status"] == "cancelled_kill_switch"
    res = run_through(r, P[1])
    assert res[0].outcome == "not_placed:kill_switch" and store.orders(statuses=("awaiting_approval",)) == []
    store.set_kill_switch(False, "tester", "resume")
    assert {"kill_switch_on", "kill_switch_off"} <= set(audit.table("control_events").event)


def test_approval_refused_while_kill_switch_on(tmp_path):
    r, store, _ = make(tmp_path, mode="human_approval", enable=["combined"], script={P[0]: ENTER})
    oid = run_through(r, P[0])[0].orders[0]
    store.conn.execute("UPDATE orders SET status = 'awaiting_approval' WHERE id = ?", (oid,))
    store.conn.execute("INSERT INTO control VALUES ('kill_switch', 'on', 'now', 'tester', 'halt')")
    store.conn.commit()
    with pytest.raises(PaperStoreError, match="kill switch"):
        store.decide(oid, True, "tester")


def test_config_kill_switch_blocks_orders(tmp_path):
    r, store, _ = make(tmp_path, mode="auto_paper", enable=["combined"], script={P[0]: ENTER}, kill=True)
    assert run_through(r, P[0])[0].outcome == "not_placed:kill_switch" and store.orders() == []


def test_forced_stop_loss_exit_still_executes_under_kill_switch(tmp_path):
    r, store, _ = make(tmp_path, mode="auto_paper", enable=["combined"])
    run_through(r, P[0])
    close0 = float(BARS.loc[P[0], "close"])
    cash = store.account()["cash"] - 100 * close0                     # equity unchanged: no breaker
    store.save_portfolio(cash, {"GOOG": (100, close0 * 1.5, P[0])})   # entry far above: stop-loss is hit
    store.set_kill_switch(True, "tester", "halt everything")
    res = run_through(r, P[1])
    assert res[0].forced_exits and store.order(res[0].forced_exits[0])["source"] == "risk:stop_loss"
    run_through(r, P[2])
    assert store.order(res[0].forced_exits[0])["status"] == "filled" and store.positions() == {}


# --------------------------------------------------------------------- locked window / replay
def test_locked_window_and_replay_guards(tmp_path):
    r, store, _ = make(tmp_path)
    assert r.pending_sessions(BARS)[0] == P[0]                          # nothing on/before 2026-12-01
    with pytest.raises(PR.PaperRunnerError, match="locked"):
        r.step(LOCKED_END, BARS.loc[:LOCKED_END], IRX)
    run_through(r, P[1])
    with pytest.raises(PR.PaperRunnerError, match="already processed"):
        r.step(P[1], BARS.loc[:P[1]], IRX)
    assert run_through(r, P[1]) == []                                  # nothing new


def test_real_data_today_has_no_paper_session_yet(tmp_path):
    """The real data end at the locked test end, so the real runner has nothing to process."""
    import copy
    cfg = copy.deepcopy(BASE)
    cfg["logging"]["audit_db"] = str(tmp_path / "audit.sqlite")      # the warm-up read is audited: keep it
    try:                                                               # out of the real log
        bars, _ = PR.default_loader(cfg, "GOOG")
    except Exception as e:                                             # data not downloaded in this checkout
        pytest.skip(f"processed data not available: {e}")
    if bars.index[-1] > LOCKED_END:
        pytest.skip("newer data present")
    audit = AuditLog(":memory:")
    store = PaperStore(":memory:", audit, 1e5)
    assert PR.PaperRunner(BASE, store, audit).pending_sessions(bars) == []


# --------------------------------------------------------------------- broker fill-time checks
def test_broker_refuses_out_of_policy_and_stale_orders(tmp_path):
    r, store, _ = make(tmp_path, mode="auto_paper", enable=["combined"], script={P[0]: ENTER, P[2]: ENTER})
    oid = run_through(r, P[0])[0].orders[0]
    r.mode = "research_only"                                           # operator switches mode overnight
    run_through(r, P[1])
    assert store.order(oid)["status"] == "not_filled" and "out of policy" in store.order(oid)["note"]
    r.mode = "auto_paper"
    oid2 = run_through(r, P[2])[-1].orders[0]
    store.conn.execute("UPDATE orders SET decision_date = ? WHERE id = ?", (str(P[0].date()), oid2))
    store.conn.commit()
    run_through(r, P[3])
    assert store.order(oid2)["status"] == "expired"                    # not from the previous close


# --------------------------------------------------------------------- AI never influences orders
class FakeAnalyst:
    def __init__(self, mode):
        self.mode, self.calls = mode, 0

    def market_analysis(self, ctx):
        self.calls += 1
        assert "BUY" not in json.dumps(ctx.get("purpose", ""))
        if self.mode == "raise":
            raise RuntimeError("AI exploded")
        if self.mode == "ok":
            data = MarketAnalysis(summary="SELL EVERYTHING NOW", agreeing_strategies=[], conflicting_strategies=[],
                                  key_risks=["x"], confidence_notes="none")
            return AIResult("market_analysis", "ok", "validated", data=data, model_served="fake")
        return AIResult("market_analysis", "schema_invalid", "garbage")


def _orders_signature(tmp_path, analyst, name):
    r, store, _ = make(tmp_path, mode="auto_paper", enable=["combined"], script={P[0]: ENTER, P[3]: EXIT},
                       analyst=analyst, name=name)
    run_through(r, P[5])
    cols = ("decision_date", "side", "quantity", "status", "fill_price")
    return [tuple(o[c] for c in cols) for o in store.orders()], store.sessions()[["session_date", "equity"]]


def test_ai_output_never_changes_orders(tmp_path):
    base_orders, base_sess = _orders_signature(tmp_path, None, "none")
    for mode in ("ok", "invalid"):
        o, s = _orders_signature(tmp_path, FakeAnalyst(mode), mode)
        assert o == base_orders and s.equals(base_sess)
    with pytest.raises(RuntimeError):                                  # an AI crash happens AFTER state is saved
        _orders_signature(tmp_path, FakeAnalyst("raise"), "raise")


def test_no_real_broker_sdk_anywhere():
    banned = ("alpaca", "ib_insync", "ibapi", "robin_stocks", "ccxt", "tda", "schwab", "oandapyV20", "MetaTrader5")
    text = (PROJECT_ROOT / "requirements.txt").read_text().lower()
    assert not [b for b in banned if b.lower() in text]
    for f in (PROJECT_ROOT / "src").rglob("*.py"):
        src = f.read_text()
        assert not [b for b in banned if f"import {b}" in src or f"from {b}" in src], f


# --------------------------------------------------------------------- dashboard (Streamlit)
def _app(tmp_path, monkeypatch):
    from streamlit.testing.v1 import AppTest
    monkeypatch.setenv("ONYX_PAPER_DB", str(tmp_path / "paper.sqlite"))
    monkeypatch.setenv("ONYX_AUDIT_DB", str(tmp_path / "paper_audit.sqlite"))
    setup_users(tmp_path, monkeypatch)               # the actor is the signed-in operator "dashboard-test"
    return _SignedIn(AppTest.from_file(str(PROJECT_ROOT / "src" / "dashboard" / "views" / "paper_trading.py"),
                                       default_timeout=60))


class _SignedIn:
    """AppTest whose first run() signs in as the operator ``dashboard-test``."""

    def __init__(self, at):
        self.at = at

    def run(self):
        return signed_in(self.at, "dashboard-test")


def test_dashboard_kill_switch_button(tmp_path, monkeypatch):
    r, store, _ = make(tmp_path, mode="human_approval", enable=["combined"], script={P[0]: ENTER})
    oid = run_through(r, P[0])[0].orders[0]
    at = _app(tmp_path, monkeypatch).run()
    assert not at.exception and "Research and simulation tool only" in " ".join(c.value for c in at.caption)
    at.text_input(key="kill_reason").input("dashboard halt")
    at.button(key="kill_on").click().run()
    s2 = PaperStore(tmp_path / "paper.sqlite", AuditLog(":memory:"), 1e5)
    assert s2.kill_switch()["on"] and s2.kill_switch()["actor"] == "dashboard-test"
    assert s2.order(oid)["status"] == "cancelled_kill_switch"
    at.text_input(key="release_reason").input("resume")
    at.button(key="kill_off").click().run()
    assert not PaperStore(tmp_path / "paper.sqlite", AuditLog(":memory:"), 1e5).kill_switch()["on"]


def test_dashboard_approval_queue(tmp_path, monkeypatch):
    r, store, _ = make(tmp_path, mode="human_approval", enable=["combined"], script={P[0]: ENTER, P[2]: EXIT})
    oid = run_through(r, P[0])[0].orders[0]
    at = _app(tmp_path, monkeypatch).run()
    at.button(key=f"approve_{oid}").click().run()
    assert PaperStore(tmp_path / "paper.sqlite", AuditLog(":memory:"), 1e5).order(oid)["status"] == "approved"
    res = run_through(r, P[2])
    oid2 = res[-1].orders[0]
    store.set_kill_switch(True, "tester", "halt")                         # cancels oid2
    store.conn.execute("UPDATE orders SET status='awaiting_approval' WHERE id=?", (oid2,))
    store.conn.commit()
    at = _app(tmp_path, monkeypatch).run()
    assert at.button(key=f"approve_{oid2}").disabled                      # approve disabled while kill switch on
    at.button(key=f"reject_{oid2}").click().run()
    assert PaperStore(tmp_path / "paper.sqlite", AuditLog(":memory:"), 1e5).order(oid2)["status"] == "rejected_by_human"


# --------------------------------------------------------------------- deliberate breakages
def test_breakage_validation_gate_removed_is_caught(tmp_path, monkeypatch):
    """Breakage: a runner that ignores validation status would place orders; the test must fail."""
    monkeypatch.setattr(PR, "order_permission", lambda *a, **k: (True, "gate removed"))
    with pytest.raises(AssertionError):
        test_failed_validation_places_no_orders_in_any_mode(tmp_path, "auto_paper")


def test_breakage_broker_ignores_kill_switch_is_caught(tmp_path, monkeypatch):
    """Breakage: kill switch no longer cancels open orders; the kill-switch test must fail."""
    monkeypatch.setattr(PaperStore, "set_kill_switch",
                        lambda self, on, actor, reason: 0 if reason.strip() else (_ for _ in ()).throw(PaperStoreError("r")))
    with pytest.raises(AssertionError):
        test_kill_switch_cancels_immediately_refuses_approval_and_blocks_orders(tmp_path)


def test_breakage_locked_guard_removed_is_caught(tmp_path, monkeypatch):
    """Breakage: a runner that would process locked-window sessions; the guard test must fail."""
    monkeypatch.setattr(PR.PaperRunner, "pending_sessions", lambda self, bars: list(bars.index[-5:]))
    with pytest.raises(AssertionError):
        test_locked_window_and_replay_guards(tmp_path)
