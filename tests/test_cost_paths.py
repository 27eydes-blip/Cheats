"""Audit fix M4: when can a run WITH costs end above the same run at ZERO cost?

1. Without the risk engine and on the same entry/exit schedule, costs never help: the trades
   happen on the same dates, and the real-cost equity is never above the zero-cost equity except
   for whole-share rounding (costs buy at most a few fewer shares, which loses less in a fall).
   The final equity is always lower.
2. WITH the risk engine, costs CAN occasionally improve a run. This is documented behaviour, not a
   bug: the stop-loss is measured from the entry FILL price, which costs raise, so a stop can fire
   a session sooner. If the price then keeps falling, the earlier exit saves money. The audit found
   44 of 1,150 real-cost runs above their zero-cost twins, all through a stop-loss (15) or the
   drawdown breaker (29) reacting at a different time, and 0 of 980 on identical trade paths. No rule
   was changed; the second test pins the mechanism down on a hand-built price path.
"""

from __future__ import annotations

import copy

import numpy as np
import pandas as pd

from src.backtest.backtester import run_backtest
from src.config import load_config
from src.data.calendar import trading_sessions

CFG = load_config()
ZERO = copy.deepcopy(CFG)
ZERO["costs"] = {"commission_bps": 0.0, "spread_bps_per_side": 0.0, "slippage_bps": 0.0}
IDX = trading_sessions(pd.Timestamp("2010-01-04"), pd.Timestamp("2013-12-31"))
START, END = IDX[300], IDX[-1]


def _bars(close: np.ndarray, open_: np.ndarray | None = None) -> pd.DataFrame:
    o = close if open_ is None else open_
    return pd.DataFrame({"open": o, "high": np.maximum(o, close), "low": np.minimum(o, close), "close": close,
                         "volume": 1e6}, index=IDX[:len(close)])


def test_without_risk_costs_never_help_on_the_same_schedule():
    for seed in range(40):
        rng = np.random.default_rng(seed)
        c = 100 * np.exp(np.cumsum(rng.normal(0.0002, 0.02, len(IDX))))
        o = c * np.exp(rng.normal(0, 0.005, len(IDX)))
        bars = _bars(c, o)
        entry = pd.Series(rng.random(len(IDX)) < 0.05, index=IDX)
        exit_ = pd.Series(rng.random(len(IDX)) < 0.05, index=IDX)
        real = run_backtest("r", bars, entry, exit_, START, END, CFG, use_risk=False)
        zero = run_backtest("z", bars, entry, exit_, START, END, ZERO, use_risk=False)
        assert real.trades["entry_date"].tolist() == zero.trades["entry_date"].tolist(), seed
        assert real.trades["exit_date"].tolist() == zero.trades["exit_date"].tolist(), seed
        # whole-share rounding: holding fewer shares loses less when the price is below the entry
        entry_px = pd.Series(np.nan, index=zero.equity.index)
        for t in zero.trades.itertuples():
            entry_px.loc[t.entry_date:t.exit_date] = t.entry_price
        fewer = (zero.shares - real.shares).clip(lower=0)
        bound = fewer * (entry_px - bars["close"].reindex(zero.equity.index)).clip(lower=0).fillna(0)
        assert (real.equity <= zero.equity + bound + 1e-6).all(), seed
        if len(zero.trades):
            assert real.equity.iloc[-1] < zero.equity.iloc[-1], seed


def test_costs_can_trigger_the_stop_loss_one_session_sooner_and_improve_the_run():
    """Hand-built path. Entry fills at an open of 100. The next close is 90.03, a 9.97% loss.

    * zero cost: entry fill 100.00, stop 90.00  -> 90.03 is above the stop: still long;
    * real cost: entry fill 100.06 (spread + slippage), stop 90.054 -> 90.03 is below it: stop fires.
    The price then falls to 50. The real-cost run is out at about 90; the zero-cost run rides the
    fall until the drawdown breaker forces it out at about 50."""
    n = 340
    c = np.full(n, 100.0)
    i0 = 300                                   # entry decided at this close, fills at the next open
    c[i0 + 1] = 90.03
    c[i0 + 2:] = 50.0
    o = c.copy()
    o[i0 + 1] = 100.0                          # entry fill
    o[i0 + 2] = 90.03                          # the stop-out fills at this open, before the fall
    bars = _bars(c, o)
    entry = pd.Series(False, index=bars.index)
    entry.iloc[i0] = True
    never = pd.Series(False, index=bars.index)
    start, end = bars.index[i0], bars.index[-1]
    real = run_backtest("r", bars, entry, never, start, end, CFG)
    zero = run_backtest("z", bars, entry, never, start, end, ZERO)
    stops = lambda r: [e for e in r.risk_events if e["event"] == "stop_loss_triggered"]  # noqa: E731
    assert len(stops(real)) == 1 and stops(real)[0]["date"] == bars.index[i0 + 1]
    assert stops(zero) == []
    assert real.trades["exit_reason"].iloc[0] == "risk:stop_loss"
    assert real.equity.iloc[-1] > zero.equity.iloc[-1] * 1.5     # costs "helped": an earlier exit, not skill
