"""Risk engine: every rule in isolation (synthetic stress cases), logging, no look-ahead."""

from __future__ import annotations

import copy

import numpy as np
import pandas as pd
import pytest

from src.config import load_config
from src.logging_utils.audit_log import AuditLog
from src.risk import stress_scenarios as S
from src.risk.risk_engine import (BUY, SELL, PortfolioState, Position, RiskEngine, RiskEngineError,
                                  TradeProposal)
from src.risk.simulator import RiskAdapter, RiskSimulator
from tests.lookahead import lookahead_violations

CFG = load_config()
R = CFG["risk"]


def engine(cfg=CFG, **kw):
    return RiskEngine(cfg, audit=AuditLog(":memory:"), **kw)


def flat_bars(n=S.CALM + 1, px=100.0):
    return S.make_bars([px] * n)


# --- stop-loss ------------------------------------------------------------------

def test_gap_through_stop():
    r = S.gap_through_stop(CFG)
    entry, exit_ = r.data["entry"], r.data["exit"]
    assert entry["price"] == 100.0
    ev = [e for e in r.data["sim"].risk.events if e["event"] == "stop_loss_triggered"]
    assert len(ev) == 1 and ev[0]["values"]["close"] == 81.0          # triggered on the close
    assert exit_["source"] == "risk:stop_loss" and exit_["price"] == 79.0   # filled at next open
    assert exit_["return_vs_entry"] == pytest.approx(-0.21)            # worse than the 10% stop
    assert exit_["date"] == r.data["sim"].market["X"].index[S.CALM + 4]


def test_stop_reentry_requires_a_quiet_session():
    sim = S.gap_through_stop(CFG).data["sim"]
    buys = [d for d in sim.decisions if d["side"] == BUY]
    assert [b["approved"] for b in buys] == [True, False, False, True]
    assert all(b["rule"] == "stop_loss_reentry" for b in buys[1:3])
    assert any(e["event"] == "stop_loss_rearmed" for e in sim.risk.events)


def test_stop_uses_entry_fill_price_and_boundary():
    bars = S.make_bars([100.0] * S.CALM + [90.01, 90.0])
    port = PortfolioState(cash=0.0, positions={"X": Position(10, 100.0, bars.index[0])})
    eng = engine()
    assert eng.mark_to_market(bars.index[-2], port, {"X": bars}) == []      # 90.01 > stop 90
    forced = eng.mark_to_market(bars.index[-1], port, {"X": bars})          # 90.00 <= stop
    assert len(forced) == 1 and forced[0].side == SELL and forced[0].quantity == 10


# --- data rules -----------------------------------------------------------------

def test_data_gap_rules():
    d = S.data_gap(CFG).data
    assert d["clean data (control)"].approved
    assert d["3 sessions missing in last 50"].rule == "missing_data"
    assert len(d["3 sessions missing in last 50"].values["missing_data"]["missing_sessions"]) == 3
    assert d["NaN close on latest bar"].rule == "missing_data"
    assert d["voter 'c' produced no signal"].values["missing_data"]["strategies_without_signal"] == ["c"]
    assert d["feed stopped: as-of 5 sessions after last bar"].rule == "stale_data"
    assert d["only 30 sessions of history"].rule == "missing_data"
    assert d["EXIT while 3 sessions are missing"].approved                  # exits always allowed (#4)


@pytest.mark.parametrize("behind,stale", [(3, False), (4, True)])
def test_stale_boundary(behind, stale):
    bars = flat_bars()
    as_of = S.trading_sessions(bars.index[-1], bars.index[-1] + pd.Timedelta(days=14))[behind]
    rules = [x[0] for x in engine().check_data("X", bars, as_of)]
    assert ("stale_data" in rules) is stale


def test_check_data_ignores_rows_after_as_of():
    bars = flat_bars(S.CALM + 5)
    as_of = bars.index[S.CALM]
    poisoned = bars.copy()
    poisoned.iloc[S.CALM + 1:] = np.nan                                   # garbage in the future
    assert engine().check_data("X", poisoned, as_of) == engine().check_data("X", bars, as_of) == []


def test_volume_collapse():
    d = S.volume_collapse(CFG).data
    assert d["volume 25% of mean, BUY"].rule == "low_volume"
    assert d["volume 25% of mean, BUY"].values["low_volume"]["ratio"] == pytest.approx(0.25)
    assert d["volume 25% of mean, SELL"].approved
    assert d["volume 35% of mean, BUY"].approved


def test_low_volume_mean_excludes_today():
    vols = np.full(S.CALM + 1, 1_000_000.0)
    vols[-1] = 290_000.0          # 29% of the prior mean (today excluded) -> reject
    bars = S.make_bars([100.0] * (S.CALM + 1), volumes=vols)
    rules = [x[0] for x in engine().check_data("X", bars, bars.index[-1])]
    assert rules == ["low_volume"]


# --- daily loss / drawdown --------------------------------------------------------

def test_daily_loss_breach():
    r = S.daily_loss_breach(CFG)
    decisions = [v for k, v in r.data.items() if "BUY" in k]
    assert [x.approved for x in decisions] == [False, True]
    assert decisions[0].rule == "daily_loss_halt"
    ev = [e for e in r.data["engine"].events if e["event"] == "daily_loss_halt"]
    assert len(ev) == 1 and ev[0]["values"]["daily_return"] == pytest.approx(-0.04)


def test_daily_loss_does_not_block_exits():
    a = S.make_bars([100.0] * (S.CALM + 1) + [90.0])
    port = PortfolioState(cash=0.0, positions={"A": Position(1000, 100.0, a.index[0])})
    eng = engine()
    eng.mark_to_market(a.index[-2], port, {"A": a})
    eng.mark_to_market(a.index[-1], port, {"A": a})
    assert eng.entry_halt_date == a.index[-1]
    assert eng.review(TradeProposal(a.index[-1], "A", SELL, 1000, 90.0, "policy"), port, {"A": a}).approved


def test_drawdown_breach_breaker_on_vs_off():
    r = S.drawdown_breach(CFG)
    on, off = r.data["on"]["sim"], r.data["off"]["sim"]
    trips = [e for e in on.risk.events if e["event"] == "drawdown_breaker_tripped"]
    assert len(trips) == 1 and trips[0]["values"]["drawdown"] <= -R["max_drawdown_pct"]
    assert on.fills[-1]["source"] == "risk:drawdown_breaker"
    after = [d for d in on.decisions if d["date"] > trips[0]["date"] and d["side"] == BUY]
    assert after and all(d["rule"] == "drawdown_breaker" for d in after)   # stays tripped
    assert not on.portfolio.positions
    assert not any(e["event"] == "drawdown_breaker_tripped" for e in off.risk.events)
    assert sum(f["side"] == BUY for f in off.fills) > sum(f["side"] == BUY for f in on.fills)
    # No single day lost >= 3%, so the daily-loss rule is not what stopped trading.
    assert not any(e["event"] == "daily_loss_halt" for e in on.risk.events)


def test_breaker_manual_reset():
    bars = S.make_bars([100.0] * S.CALM + [70.0, 70.0])
    port = PortfolioState(cash=0.0, positions={"X": Position(1000, 100.0, bars.index[0])})
    eng = engine()
    eng.mark_to_market(bars.index[-3], port, {"X": bars})
    forced = eng.mark_to_market(bars.index[-2], port, {"X": bars})
    assert eng.breaker_tripped and forced[0].source == "risk:drawdown_breaker"
    eng.reset_drawdown_breaker("operator reviewed", bars.index[-2])
    assert not eng.breaker_tripped
    assert any(e["event"] == "drawdown_breaker_reset" for e in eng.events)


# --- kill switch / limits / malformed ----------------------------------------------

def test_kill_switch_runtime_and_config():
    r = S.kill_switch(CFG)
    rt = r.data["runtime"]
    policy = [d for d in rt.decisions if d["source"] == "policy" and d["date"] > rt.market["X"].index[S.CALM]]
    assert policy and all(d["rule"] == "kill_switch" for d in policy)       # policy orders blocked
    forced = [d for d in rt.decisions if d["source"] == "risk:stop_loss"]
    assert len(forced) == 1 and forced[0]["approved"]                       # stop-loss exit passes
    assert not rt.portfolio.positions                                       # not trapped
    assert any(f["source"] == "risk:stop_loss" for f in rt.fills)
    cf = r.data["config"]
    assert cf.decisions and not any(d["approved"] for d in cf.decisions) and not cf.fills


def test_kill_switch_passes_forced_exits_only():
    """Client decision (Phase 3 review): the kill switch blocks entries and policy orders,
    but forced risk exits (stop-loss, drawdown breaker) always go through."""
    bars = S.make_bars([100.0] * S.CALM + [70.0])
    d = bars.index[-1]
    port = PortfolioState(cash=0.0, positions={"X": Position(1000, 100.0, bars.index[0])})
    eng = engine()
    eng.activate_kill_switch("halt")
    eng.mark_to_market(bars.index[-2], port, {"X": bars})
    forced = eng.mark_to_market(d, port, {"X": bars})
    assert [f.source for f in forced] == ["risk:drawdown_breaker"]
    assert eng.review(forced[0], port, {"X": bars}).approved
    for source in ("risk:stop_loss", "risk:drawdown_breaker"):
        assert eng.review(TradeProposal(d, "X", SELL, 1000, 70.0, source), port, {"X": bars}).approved
    assert eng.review(TradeProposal(d, "X", SELL, 1000, 70.0, "policy"), port, {"X": bars}).rule == "kill_switch"
    assert eng.review(TradeProposal(d, "X", BUY, 1, 70.0, "policy"), port, {"X": bars}).rule == "kill_switch"
    # a "forced" label cannot be abused to open or flip a position
    assert eng.review(TradeProposal(d, "X", BUY, 1, 70.0, "risk:stop_loss"), port, {"X": bars}).rule == "kill_switch"
    assert eng.review(TradeProposal(d, "X", SELL, 1500, 70.0, "risk:stop_loss"), port,
                      {"X": bars}).rule == "short_selling_disabled"


@pytest.mark.parametrize("flag", ["risk", "paper"])
def test_either_kill_flag_halts(flag):
    c = copy.deepcopy(CFG)
    c[flag]["kill_switch"] = True
    bars = flat_bars()
    port = PortfolioState(cash=100_000.0)
    eng = engine(c)
    eng.mark_to_market(bars.index[-1], port, {"X": bars})
    assert eng.review(TradeProposal(bars.index[-1], "X", BUY, 10, 100.0, "policy"), port, {"X": bars}).rule == "kill_switch"


def test_kill_switch_release():
    bars = flat_bars()
    port = PortfolioState(cash=100_000.0)
    eng = engine()
    eng.activate_kill_switch("test")
    eng.mark_to_market(bars.index[-1], port, {"X": bars})
    p = TradeProposal(bars.index[-1], "X", BUY, 10, 100.0, "policy")
    assert not eng.review(p, port, {"X": bars}).approved
    eng.deactivate_kill_switch("cleared")
    assert eng.review(p, port, {"X": bars}).approved


def test_limits_and_malformed():
    d = S.limits_and_malformed(CFG).data
    assert d["BUY 1,050 A (105% of equity), flat"].rule == "max_position_size"
    assert d["BUY sizer quantity (control)"].approved
    big = d["BUY 1,000 B while 60% in A"]
    assert big.rule == "max_total_exposure" and "max_position_size" not in big.triggered
    assert d["SELL 700 A while holding 600"].rule == "short_selling_disabled"
    for k in ("BUY -5 A (negative quantity)", "BUY 10 A at price NaN", "BUY 10 ZZZ (unknown ticker)"):
        assert d[k].rule == "invalid_proposal"


def test_entries_blocked_by_breaker_but_exits_allowed():
    bars = S.make_bars([100.0] * S.CALM + [70.0])
    port = PortfolioState(cash=0.0, positions={"X": Position(1000, 100.0, bars.index[0])})
    eng = engine()
    eng.mark_to_market(bars.index[-2], port, {"X": bars})
    eng.mark_to_market(bars.index[-1], port, {"X": bars})
    assert eng.breaker_tripped
    assert eng.review(TradeProposal(bars.index[-1], "X", SELL, 1000, 70.0, "risk"), port, {"X": bars}).approved
    assert eng.review(TradeProposal(bars.index[-1], "X", BUY, 1, 70.0, "policy"), port, {"X": bars}).rule == "drawdown_breaker"


def test_breaker_disabled_never_trips():
    bars = S.make_bars([100.0] * S.CALM + [50.0])
    port = PortfolioState(cash=0.0, positions={"X": Position(1000, 100.0, bars.index[0])})
    eng = engine(drawdown_breaker_enabled=False)
    eng.mark_to_market(bars.index[-2], port, {"X": bars})
    forced = eng.mark_to_market(bars.index[-1], port, {"X": bars})
    assert not eng.breaker_tripped
    assert [f.source for f in forced] == ["risk:stop_loss"]                 # stop still works


# --- misuse, logging ----------------------------------------------------------------

def test_review_requires_mark_first_and_increasing_dates():
    bars = flat_bars()
    port = PortfolioState(cash=1000.0)
    eng = engine()
    with pytest.raises(RiskEngineError):
        eng.review(TradeProposal(bars.index[-1], "X", BUY, 1, 100.0, "policy"), port, {"X": bars})
    eng.mark_to_market(bars.index[-1], port, {"X": bars})
    with pytest.raises(RiskEngineError):
        eng.mark_to_market(bars.index[-2], port, {"X": bars})


def test_every_rejection_is_logged_with_rule_values_timestamp():
    sims = [S.gap_through_stop(CFG).data, S.drawdown_breach(CFG).data["on"]]
    for d in sims:
        sim, audit = d["sim"], d["audit"]
        rej = audit.rejections()
        assert len(rej) == len(sim.risk.rejections) == sum(not x["approved"] for x in sim.decisions) > 0
        assert rej["rule"].notna().all() and rej["rule_values"].str.len().gt(2).all()
        assert rej["logged_at_utc"].notna().all()
        assert set(rej["rule"]) == {x.rule for x in sim.risk.rejections}
        assert len(audit.events()) == len(sim.risk.events)


def test_fill_reduced_when_open_gaps_up():
    bars = S.make_bars([100.0] * S.CALM + [100.0, 110.0], opens=[100.0] * S.CALM + [100.0, 110.0])
    intent = pd.Series(0, index=bars.index)
    intent.iloc[S.CALM] = 1
    sim = RiskSimulator(CFG, {"X": bars}, {"X": intent}, 100_000.0)
    out = sim.run()
    assert sim.fills[0]["qty"] == 908 and "fill_reduced X 999->908" in out["notes"].iloc[-1]


# --- no look-ahead ------------------------------------------------------------------

def _intent(df: pd.DataFrame) -> pd.Series:
    """Causal, sticky intent: long except one flat session every 25 (lets stops re-arm), so
    stop-losses, re-entry blocks, daily-loss halts and the breaker are all exercised."""
    pos = np.arange(len(df))
    return pd.Series(np.where(pos % 25 == 0, 0, 1), index=df.index)


@pytest.mark.parametrize("breaker", [True, False])
def test_risk_engine_no_lookahead(market, breaker):
    adapter = RiskAdapter(CFG, _intent, 100_000.0, drawdown_breaker_enabled=breaker)
    full = adapter.generate(market)
    for needed in ("stop_loss_triggered", "daily_loss_halt", "REJECTED", "APPROVED"):
        assert full["reason"].str.contains(needed).any(), f"scenario must exercise {needed}"
    assert bool(full["reason"].str.contains("drawdown_breaker_tripped").any()) == breaker
    v = lookahead_violations(adapter, market, n_cuts=10, seed=9)
    assert not v, "\n".join(v[:10])


def test_policy_plus_risk_end_to_end_no_lookahead(market):
    from src.engine.decision_policy import PolicyAdapter
    pol = PolicyAdapter(CFG)
    adapter = RiskAdapter(CFG, lambda df: pol.generate(df).set_index("date")["signal"], 100_000.0)
    v = lookahead_violations(adapter, market, n_cuts=5, seed=4)
    assert not v, "\n".join(v[:10])
