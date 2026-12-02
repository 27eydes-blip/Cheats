"""Baselines: buy-and-hold and the random-entry baseline.

Buy-and-hold (client decision #5): buy at the first window session's open in whole
shares with full costs, idle cash earns ^IRX, no risk engine, valued at the end
minus selling costs.

Random entry (client decision #6): take the strategy's ACTUAL trades in the window
(count and lengths in sessions, from its breaker-on run), place the same lengths at
uniformly random non-overlapping positions, and run them through the same
backtester, cost model and risk engine (breaker on). Repeated for many seeds; the
strategy's percentile within that distribution is reported.
"""

from __future__ import annotations

from typing import Any

import numpy as np
import pandas as pd

from src.backtest.backtester import BacktestResult, _decision_day, run_backtest


def buy_and_hold(bars: pd.DataFrame, start: Any, end: Any, cfg: dict[str, Any], ticker: str,
                 rf: pd.Series | None) -> BacktestResult:
    """Buy at the first open of the window and hold to the end."""
    bars = bars.loc[:pd.Timestamp(end)]
    d0 = bars.index[_decision_day(bars.index, pd.Timestamp(start))]
    entry = pd.Series(bars.index == d0, index=bars.index)
    never = pd.Series(False, index=bars.index)
    return run_backtest(f"buy_and_hold_{ticker}", bars, entry, never, start, end, cfg,
                        ticker=ticker, rf=rf, use_risk=False)


def random_schedule(n_sessions: int, durations: list[int], rng: np.random.Generator
                    ) -> list[tuple[int, int]]:
    """Random non-overlapping (entry_fill_pos, exit_fill_pos) pairs within ``n_sessions``
    window positions (0 = first window session). Each interval keeps its duration;
    consecutive intervals are separated by at least one session (the next entry is
    decided at a close while flat). Durations are shuffled; if they cannot all fit,
    the longest are trimmed proportionally."""
    d = [max(1, int(x)) for x in durations]
    if not d:
        return []
    rng.shuffle(d)
    k = len(d)
    free = n_sessions - sum(d) - (k - 1)
    if free < 0:
        scale = max(0.0, (n_sessions - (k - 1))) / sum(d)
        d = [max(1, int(x * scale)) for x in d]
        free = max(0, n_sessions - sum(d) - (k - 1))
    cuts = np.sort(rng.integers(0, free + 1, size=k))
    gaps = np.diff(np.r_[0, cuts])                     # k gaps before each interval
    out, pos = [], 0
    for j, (g, dur) in enumerate(zip(gaps, d)):
        pos += int(g) + (1 if j > 0 else 0)
        out.append((pos, min(pos + dur, n_sessions)))
        pos += dur
    return out


def random_entry_run(bars: pd.DataFrame, start: Any, end: Any, cfg: dict[str, Any], ticker: str,
                     rf: pd.Series | None, durations: list[int], seed: int) -> BacktestResult:
    """One random-entry backtest with the given trade durations."""
    bars = bars.loc[:pd.Timestamp(end)]
    idx = bars.index
    d0 = _decision_day(idx, pd.Timestamp(start))
    run_idx = idx[d0:]
    win = run_idx[1:] if run_idx[0] < pd.Timestamp(start) else run_idx
    offset = len(run_idx) - len(win)
    sched = random_schedule(len(win), durations, np.random.default_rng(seed))
    entry = pd.Series(False, index=run_idx)
    exit_ = pd.Series(False, index=run_idx)
    for s, e in sched:
        entry.iloc[s + offset - 1] = True                 # decided at the previous close
        if e < len(win):
            exit_.iloc[e + offset - 1] = True
    return run_backtest(f"random_{seed}", bars, entry, exit_, start, end, cfg, ticker=ticker, rf=rf,
                        use_risk=True, breaker=True)


def percentile_of(value: float, dist: np.ndarray) -> float:
    """Percent of the distribution strictly below ``value`` plus half of ties."""
    dist = np.asarray(dist, dtype=float)
    dist = dist[np.isfinite(dist)]
    if not len(dist) or not np.isfinite(value):
        return float("nan")
    return float(100.0 * ((dist < value).sum() + 0.5 * (dist == value).sum()) / len(dist))


def trade_durations(res: BacktestResult) -> list[int]:
    """Holding lengths of a run's trades, in the units ``random_schedule`` places.

    A closed trade from the fill at session i to the exit fill at session j is exposed for
    j - i sessions (``sessions_held``). A trade still OPEN at the end of the window is valued
    at the final CLOSE, i.e. it is exposed through the last session: one session more than
    its ``sessions_held`` (last index - entry index). Freeze #3 (2026-12-02) fixed this: the
    old code dropped that session, so a strategy long for the whole window could never be
    reproduced by the random baseline (MSFT momentum, validation, scored percentile 0).
    """
    if not len(res.trades):
        return []
    end = res.trades["exit_reason"] == "end_of_window"
    return [max(1, int(x) + (1 if e else 0)) for x, e in zip(res.trades["sessions_held"], end)]
