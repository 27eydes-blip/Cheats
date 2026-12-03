"""Phase 10: the shared no-look-ahead test extended to the portfolio engine, the single-ticker
golden fingerprint, and deliberate breakages that the tests must catch."""

from __future__ import annotations

import json

import numpy as np
import pandas as pd
import pytest

from src.backtest import freeze as fz
from src.config import PROJECT_ROOT
from src.data.calendar import trading_sessions
from src.portfolio import engine as E
from src.portfolio.engine import CorporateAction, run_portfolio
from tests import test_portfolio as TP
from tests.lookahead import portfolio_lookahead_violations

IDX = trading_sessions(pd.Timestamp("2019-01-02"), pd.Timestamp("2019-12-31"))


def world(seed: int = 5, n: int = 6):
    rng = np.random.default_rng(seed)
    bars = {}
    for k in range(n):
        c = 50 * np.exp(np.cumsum(rng.normal(0.0002, 0.02, len(IDX))))
        o = c * np.exp(rng.normal(0, 0.005, len(IDX)))
        bars[f"T{k}"] = TP.flat(IDX, o, c)
    bars["T5"] = bars["T5"].loc[:"2019-08-30"]
    scores = pd.DataFrame(rng.normal(size=(len(IDX), n)), index=IDX, columns=list(bars))
    return bars, scores


P = TP.pcfg(rebalance={"frequency": "daily"}, selection={"top_n": 3},
            sizing={"method": "volatility_scaled", "vol_lookback": 20, "max_position_pct": 0.3},
            risk={"max_position_pct": 0.35, "max_group_pct": 0.5, "max_daily_loss_pct": 0.012, "max_drawdown_pct": 0.6})
GROUPS = {"T0": "g1", "T1": "g1", "T2": "g2", "T3": "g2"}
ACTS = [CorporateAction(pd.Timestamp("2019-08-30"), "T5", "delisting")]


def runner(bars, scores, end):
    return run_portfolio(bars, scores, IDX[25], end, TP.CFG, P, groups=GROUPS, actions=ACTS,
                         rf=pd.Series(2.0, index=IDX))


def test_portfolio_engine_has_no_lookahead():
    bars, scores = world()
    res = runner(bars, scores, IDX[-1])
    assert len(res.fills) > 60 and len(res.rebalances) > 40            # the check exercises real trading
    assert "daily_loss_halt" in set(res.rejections["rule"])             # ... and the risk rules
    v = portfolio_lookahead_violations(runner, bars, scores, n_cuts=8, seed=1)
    assert not v, "\n".join(v[:10])


# ------------------------------------------------------------------ deliberate breakages
def test_breakage_sizing_with_next_close_is_caught(monkeypatch):
    """Sizing with tomorrow's close must be flagged by the look-ahead test."""
    def leaky(hist, t, d):
        b = BARS_FOR_LEAK[t]
        later = b["close"].loc[b.index > d]
        return float(later.iloc[0]) if len(later) else float(b["close"].loc[:d].iloc[-1])
    global BARS_FOR_LEAK
    bars, scores = world()
    BARS_FOR_LEAK = bars

    def leaky_runner(b, s, end):
        global BARS_FOR_LEAK
        BARS_FOR_LEAK = b
        return runner(b, s, end)
    monkeypatch.setattr(E, "sizing_price", leaky)
    assert portfolio_lookahead_violations(leaky_runner, bars, scores, n_cuts=4, seed=1)


BARS_FOR_LEAK: dict = {}


def test_breakage_fill_at_same_day_close_is_caught(monkeypatch):
    """Filling at the fill session's CLOSE instead of its OPEN must fail the hand-calculated test."""
    monkeypatch.setattr(E, "fill_price_reference", lambda bars, t, d: float(bars[t]["close"].loc[d]))
    with pytest.raises(AssertionError):
        TP.test_hand_calculated_two_asset_portfolio()


def test_breakage_cost_model_skipped_is_caught(monkeypatch):
    from src.backtest.costs import CostModel
    monkeypatch.setattr(CostModel, "buy_price", lambda self, ref: ref)
    with pytest.raises(AssertionError):
        TP.test_hand_calculated_two_asset_portfolio()


def test_breakage_silent_delisting_is_caught(monkeypatch):
    monkeypatch.setattr(E, "_note", lambda notes, d, t, kind, msg: None)
    with pytest.raises(AssertionError):
        TP.test_delisting_liquidates_at_last_close_with_a_note()


def test_breakage_rebalancing_every_day_is_caught(monkeypatch):
    monkeypatch.setattr(E, "rebalance_dates", lambda sessions, rcfg: sessions)
    with pytest.raises(AssertionError):
        TP.test_rebalance_decided_at_month_end_close_fills_next_open_only()


def test_breakage_risk_engine_ignoring_caps_is_caught(monkeypatch):
    from src.portfolio import risk
    monkeypatch.setattr(risk.PortfolioRiskEngine, "review",
                        lambda self, d, orders, shares, prices, cash, equity: orders)
    with pytest.raises(AssertionError):
        TP.test_position_cap_cuts_the_buy_and_logs_it()


# ------------------------------------------------------------------ single-ticker results unchanged
def test_single_ticker_results_byte_identical_to_before_phase10():
    """Fingerprints recorded from commit cae6da2 (freeze #4) before any Phase 10 code existed."""
    from tests.golden_single_ticker import fingerprints
    want = json.loads((PROJECT_ROOT / "tests" / "golden" / "single_ticker_hashes.json").read_text())
    assert fingerprints() == want


def test_frozen_code_untouched_since_freeze4():
    """Every frozen file (including the single-ticker risk engine and backtester) is byte-identical
    to freeze #4; Phase 10 added no file inside the frozen folders."""
    rec = fz.load_freeze_log()[3]
    assert "Extend the freeze" in rec["reason"]
    assert fz.code_hashes() == rec["code_files"]


def test_breakage_golden_fingerprint_detects_a_backtester_change(monkeypatch):
    from src.backtest.costs import CostModel
    orig = CostModel.commission
    monkeypatch.setattr(CostModel, "commission", lambda self, n: orig(self, n) * 1.000001)
    with pytest.raises(AssertionError):
        test_single_ticker_results_byte_identical_to_before_phase10()
