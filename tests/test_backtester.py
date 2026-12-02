"""Backtester: cost model, fill timing, cash/share accounting, interest, end valuation,
metrics, baselines, walk-forward windows, and no look-ahead through the whole loop."""

from __future__ import annotations

import math

import numpy as np
import pandas as pd
import pytest

from src.backtest.backtester import run_backtest
from src.backtest.baselines import buy_and_hold, percentile_of, random_entry_run, random_schedule
from src.backtest.costs import CostModel
from src.backtest.metrics import compute_metrics, max_drawdown_duration
from src.backtest.walk_forward import calendar_year_windows
from src.config import load_config
from src.risk.stress_scenarios import make_bars
from tests.lookahead import lookahead_violations

CFG = load_config()
C = CostModel.from_config(CFG)
CAP = CFG["backtest"]["initial_capital"]
H = 60  # history sessions before the window (risk data checks need 50)


def flags(index, true_at):
    s = pd.Series(False, index=index)
    for i in true_at:
        s.iloc[i] = True
    return s


# --- cost model -----------------------------------------------------------------

def test_cost_model_numbers():
    assert C.price_impact == pytest.approx(6e-4)              # 1 bp spread + 5 bp slippage
    assert C.commission_rate == pytest.approx(1e-4)
    assert C.buy_price(100.0) == pytest.approx(100.06)
    assert C.sell_price(100.0) == pytest.approx(99.94)
    assert C.commission(100.06 * 10) == pytest.approx(0.10006)
    # round trip at an unchanged price loses ~14 bps
    cost = C.buy_cash_per_share(100.0)
    back = C.sell_cash_per_share(100.0)
    assert 1 - back / cost == pytest.approx(0.0014, abs=2e-6)


# --- fill timing and accounting ----------------------------------------------------

def bars_with_distinct_opens():
    closes = [100.0] * H + [100.0, 101.0, 102.0, 103.0, 104.0, 105.0]
    opens = [100.0] * H + [100.5, 101.5, 102.5, 103.5, 104.5, 105.5]
    return make_bars(closes, opens)


def test_signal_at_close_fills_at_next_open_with_exact_accounting():
    b = bars_with_distinct_opens()
    idx = b.index
    entry, exit_ = flags(idx, [H]), flags(idx, [H + 2])
    r = run_backtest("t", b, entry, exit_, idx[H], idx[-1], CFG, ticker="X", use_risk=False)
    buy, sell = r.fills.iloc[0], r.fills.iloc[1]
    assert buy["date"] == idx[H + 1] and buy["ref_open"] == 101.5        # next open, not the close
    assert sell["date"] == idx[H + 3] and sell["ref_open"] == 103.5
    sized = math.floor(CAP / C.buy_cash_per_share(100.0))                 # sized on the signal close (100)
    qty = math.floor(CAP / C.buy_cash_per_share(101.5))                   # next open 101.5 -> cut
    assert sized == 999 and qty == 984 and buy["qty"] == qty
    assert "fill_reduced 999->984" in r.notes.loc[idx[H + 1]]
    cash_after_buy = CAP - qty * C.buy_price(101.5) * (1 + C.commission_rate)
    assert r.cash.loc[idx[H + 1]] == pytest.approx(cash_after_buy)
    assert r.shares.loc[idx[H + 1]] == qty
    assert r.equity.loc[idx[H + 1]] == pytest.approx(cash_after_buy + qty * 101.0)   # marked at that close
    cash_end = cash_after_buy + qty * C.sell_price(103.5) * (1 - C.commission_rate)
    assert r.cash.loc[idx[H + 3]] == pytest.approx(cash_end)
    assert r.shares.loc[idx[H + 3]] == 0
    t = r.trades.iloc[0]
    assert t["pnl"] == pytest.approx(cash_end - CAP) and t["sessions_held"] == 2
    assert r.equity.iloc[0] == CAP and r.equity.index[0] == idx[H - 1]   # starts on decision day


def test_no_fill_on_signal_day_and_no_order_on_last_day():
    b = bars_with_distinct_opens()
    idx = b.index
    r = run_backtest("t", b, flags(idx, [H, len(idx) - 1]), flags(idx, []), idx[H], idx[-1], CFG,
                     ticker="X", use_risk=False)
    assert r.shares.loc[idx[H]] == 0 and r.shares.loc[idx[H + 1]] > 0
    assert len(r.fills) == 1


def test_equity_identity_every_day(market):
    entry = market["close"] > market["close"].rolling(20).mean()
    r = run_backtest("t", market, entry, ~entry, market.index[300], market.index[-1], CFG, ticker="X")
    ident = r.cash + r.shares * market["close"].reindex(r.equity.index)
    pd.testing.assert_series_equal(r.equity.iloc[:-1], ident.iloc[:-1], check_names=False)
    assert (r.cash >= -1e-6).all() and (r.shares >= 0).all()


def test_end_of_window_position_valued_net_of_selling_costs():
    b = bars_with_distinct_opens()
    idx = b.index
    r = run_backtest("t", b, flags(idx, [H]), flags(idx, []), idx[H], idx[-1], CFG, ticker="X", use_risk=False)
    held = r.shares.iloc[-1]
    assert r.equity.iloc[-1] == pytest.approx(r.cash.iloc[-1] + held * C.sell_cash_per_share(105.0))
    assert r.trades.iloc[-1]["exit_reason"] == "end_of_window"


def test_cash_earns_previous_day_tbill_rate():
    b = make_bars([100.0] * (H + 3))
    idx = b.index
    rf = pd.Series(5.0, index=idx)                                    # 5% annual
    rf.iloc[-2] = 10.0                                                 # changes the LAST day's accrual
    r = run_backtest("t", b, flags(idx, []), flags(idx, []), idx[H], idx[-1], CFG, ticker="X",
                     rf=rf, use_risk=False)
    e = r.equity
    assert e.iloc[1] == pytest.approx(CAP * (1 + 0.05 / 252))
    assert e.iloc[-1] / e.iloc[-2] - 1 == pytest.approx(0.10 / 252)


def test_gap_up_reduces_fill_to_affordable():
    b = make_bars([100.0] * H + [100.0, 120.0, 120.0], [100.0] * H + [100.0, 120.0, 120.0])
    idx = b.index
    r = run_backtest("t", b, flags(idx, [H]), flags(idx, []), idx[H], idx[-1], CFG, ticker="X", use_risk=False)
    assert r.fills.iloc[0]["qty"] == math.floor(CAP / C.buy_cash_per_share(120.0))
    assert "fill_reduced" in r.notes.loc[idx[H + 1]]


def test_stop_loss_through_backtester_fills_next_open_at_cost():
    closes = [100.0] * H + [100.0, 100.0, 88.0, 87.0, 87.0]
    opens = [100.0] * H + [100.0, 100.0, 95.0, 85.0, 87.0]
    b = make_bars(closes, opens)
    idx = b.index
    r = run_backtest("t", b, flags(idx, [H]), flags(idx, []), idx[H], idx[-1], CFG, ticker="X")
    sells = r.fills[r.fills["side"] == "SELL"]
    assert sells.iloc[0]["source"] == "risk:stop_loss"
    assert sells.iloc[0]["date"] == idx[H + 3] and sells.iloc[0]["fill"] == pytest.approx(C.sell_price(85.0))


def test_risk_rejection_blocks_trade_in_backtest():
    vols = np.full(H + 4, 1e6)
    vols[H] = 1e5                                                       # volume collapse on signal day
    b = make_bars([100.0] * (H + 4), volumes=vols)
    idx = b.index
    r = run_backtest("t", b, flags(idx, [H]), flags(idx, []), idx[H], idx[-1], CFG, ticker="X")
    assert r.fills.empty and r.decisions.iloc[0]["rule"] == "low_volume"


def test_breaker_flag_reaches_risk_engine():
    closes = [100.0] * H + [100.0] + list(100 * 0.985 ** np.arange(1, 40))
    b = make_bars(closes)
    idx = b.index
    stop_off = dict(CFG, risk=dict(CFG["risk"], stop_loss_pct=0.99))   # isolate the breaker in this test
    on = run_backtest("t", b, flags(idx, [H]), flags(idx, []), idx[H], idx[-1], stop_off, ticker="X", breaker=True)
    off = run_backtest("t", b, flags(idx, [H]), flags(idx, []), idx[H], idx[-1], stop_off, ticker="X", breaker=False)
    assert "risk:drawdown_breaker" in set(on.fills["source"])
    assert "risk:drawdown_breaker" not in set(off.fills["source"])


# --- metrics ----------------------------------------------------------------------

def test_metrics_hand_checked():
    from src.backtest.backtester import BacktestResult
    idx = pd.bdate_range("2020-01-01", periods=5)
    eq = pd.Series([100.0, 110.0, 99.0, 99.0, 121.0], index=idx)
    trades = pd.DataFrame({"pnl": [10.0, -5.0, 20.0], "return": [0.1, -0.05, 0.2]})
    res = BacktestResult("m", "X", idx[1], idx[-1], 100.0, None, eq, eq * 0, pd.Series([0, 1, 1, 0, 1], index=idx),
                         trades, pd.DataFrame(), pd.DataFrame(), traded_notional=200.0)
    m = compute_metrics(res, None)
    r = np.array([0.10, -0.1, 0.0, 22 / 99])
    assert m["total_return"] == pytest.approx(0.21)
    assert m["sharpe"] == pytest.approx(r.mean() / r.std(ddof=1) * math.sqrt(252))
    assert m["sortino"] == pytest.approx(r.mean() / math.sqrt((np.minimum(r, 0) ** 2).mean()) * math.sqrt(252))
    assert m["max_drawdown"] == pytest.approx(99 / 110 - 1)
    assert m["max_dd_duration"] == 2
    assert m["win_rate"] == pytest.approx(2 / 3)
    assert m["profit_factor"] == pytest.approx(30 / 5)
    assert m["avg_win"] == pytest.approx(0.15) and m["avg_loss"] == pytest.approx(-0.05)
    assert m["exposure"] == pytest.approx(0.75)
    assert m["cagr"] == pytest.approx(1.21 ** (252 / 4) - 1)
    assert m["turnover"] == pytest.approx(200.0 / eq.mean() / (4 / 252))


def test_drawdown_duration_unrecovered_counts_to_end():
    assert max_drawdown_duration(pd.Series([1, 2, 1.5, 1.6, 1.7])) == 3


# --- baselines --------------------------------------------------------------------

def test_random_schedule_preserves_durations_and_no_overlap():
    rng = np.random.default_rng(0)
    d = [5, 10, 3, 20]
    s = random_schedule(200, d, rng)
    assert sorted(e - b for b, e in s) == sorted(d)
    for (b1, e1), (b2, e2) in zip(s, s[1:]):
        assert b2 >= e1 + 1
    assert s[0][0] >= 0 and s[-1][1] <= 200


def test_random_schedule_deterministic_per_seed():
    a = random_schedule(300, [7, 9, 11], np.random.default_rng(42))
    b = random_schedule(300, [7, 9, 11], np.random.default_rng(42))
    assert a == b


def test_random_entry_run_matches_time_in_market(market):
    res = random_entry_run(market, market.index[300], market.index[-1], CFG, "X", None, [20, 30, 10], 3)
    assert len(res.trades) >= 1 and (res.trades["sessions_held"] <= 30).all()


def test_percentile():
    assert percentile_of(5.0, np.arange(10)) == pytest.approx(55.0)
    assert np.isnan(percentile_of(1.0, np.array([])))


def test_buy_and_hold_buys_first_open_and_holds(market):
    r = buy_and_hold(market, market.index[300], market.index[-1], CFG, "X", None)
    assert r.fills.iloc[0]["date"] == market.index[300] and len(r.fills) == 1
    assert r.breaker_enabled is None


# --- walk-forward -----------------------------------------------------------------

def test_calendar_year_windows_stop_at_validation_end():
    idx = pd.bdate_range("2004-08-19", "2026-12-01")
    w = calendar_year_windows(idx, pd.Timestamp("2005-08-15"), CFG)
    assert w[0][0] == pd.Timestamp("2005-08-15") and w[0][1].year == 2005
    assert w[-1][1] == pd.Timestamp("2022-06-10") and w[-1][0] == pd.Timestamp("2022-01-03")
    assert len(w) == 18 and all(s.year == e.year for s, e in w)


# --- no look-ahead through the whole backtester -------------------------------------

class BacktestAdapter:
    """Signal engine -> policy -> risk engine -> backtester, as dated rows."""

    name = "backtester"
    START = 270                                   # fixed window start (position)

    def __init__(self, cfg, breaker=True):
        from src.engine.decision_policy import DecisionPolicy
        from src.strategies.registry import build_all
        self.cfg, self.breaker = cfg, breaker
        self.policy, self.strats = DecisionPolicy(cfg), build_all(cfg)

    def generate(self, df):
        from src.engine.signal_engine import run_signal_engine, to_wide
        if len(df) <= self.START + 1:              # window not reached yet: no rows
            return pd.DataFrame({"date": pd.Series(dtype="datetime64[ns]"), "signal": pd.Series(dtype=int),
                                 "target_position": pd.Series(dtype=float), "strength": pd.Series(dtype=float),
                                 "reason": pd.Series(dtype=object)})
        sig = run_signal_engine(df, self.strats)
        cond = self.policy.evaluate(sig)
        start = df.index[self.START]
        r = run_backtest("bt", df, cond["entry_condition"], cond["exit_condition"], start, df.index[-1],
                         self.cfg, ticker="X", rf=pd.Series(3.0, index=df.index), breaker=self.breaker,
                         expected_signals=list(self.policy.rules.voters), signals_wide=to_wide(sig, "signal"))
        eq = r.equity.copy()
        eq.iloc[-1] = r.cash.iloc[-1] + r.shares.iloc[-1] * df["close"].iloc[-1]   # undo end-only liquidation
        return pd.DataFrame({"date": r.equity.index, "signal": r.shares.to_numpy(),
                             "target_position": r.orders.to_numpy(), "strength": eq.to_numpy(),
                             "reason": r.notes.to_numpy() + " | cash " + r.cash.round(6).astype(str).to_numpy()})


def test_orders_recorded_on_decision_day():
    b = bars_with_distinct_opens()
    idx = b.index
    r = run_backtest("t", b, flags(idx, [H]), flags(idx, [H + 2]), idx[H], idx[-1], CFG, ticker="X", use_risk=False)
    assert r.orders.loc[idx[H]] == 999 and r.orders.loc[idx[H + 2]] == -984
    assert (r.orders.drop([idx[H], idx[H + 2]]) == 0).all()


def test_backtester_no_lookahead(market):
    a = BacktestAdapter(CFG)
    full = a.generate(market)
    assert full["signal"].diff().abs().gt(0).sum() >= 4, "must actually trade"
    v = lookahead_violations(a, market, n_cuts=8, seed=21)
    # cut points inside warm-up are trivially fine; violations anywhere fail
    assert not v, "\n".join(v[:10])


def test_loop_ignores_future_inputs(market):
    """Direct causality test of the backtest loop: changing ANY input after day t (signals or
    bars) must not change cash, shares, equity, orders or notes on or before t."""
    rng = np.random.default_rng(7)
    idx = market.index
    entry = pd.Series(rng.random(len(idx)) < 0.3, index=idx)
    exit_ = pd.Series(rng.random(len(idx)) < 0.3, index=idx)
    start = idx[100]

    def run(bars, en, ex):
        r = run_backtest("c", bars, en, ex, start, idx[-1], CFG, ticker="X", rf=pd.Series(2.0, index=idx))
        eq = r.equity.copy()
        eq.iloc[-1] = r.cash.iloc[-1] + r.shares.iloc[-1] * bars["close"].reindex(eq.index).iloc[-1]
        return pd.DataFrame({"cash": r.cash, "shares": r.shares, "eq": eq, "orders": r.orders, "notes": r.notes})

    full = run(market, entry, exit_)
    assert (full["orders"] != 0).sum() > 20
    for t in sorted(rng.choice(np.arange(150, len(idx) - 2), size=15, replace=False)):
        d = idx[t]
        en2, ex2 = entry.copy(), exit_.copy()
        en2.iloc[t + 1:] = ~en2.iloc[t + 1:]
        ex2.iloc[t + 1:] = ~ex2.iloc[t + 1:]
        bars2 = market.copy()
        bars2.iloc[t + 1:, :4] *= rng.uniform(0.5, 2.0, size=(len(idx) - t - 1, 1))
        for variant in (run(market, en2, ex2), run(bars2, entry, exit_), run(market.iloc[: t + 1], entry, exit_)):
            a, b = full.loc[:d].iloc[:-1], variant.loc[:d].iloc[:-1]      # last row: end-of-run valuation
            pd.testing.assert_frame_equal(a, b, check_exact=False, rtol=1e-12)
            assert full.loc[d, "orders"] == variant.loc[d, "orders"] or len(variant.loc[:d]) == len(variant), t
