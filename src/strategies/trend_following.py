"""Strategy 9: trend following with ATR trailing stop and volatility filter."""

from __future__ import annotations

import numpy as np
import pandas as pd

from src.indicators.indicators import atr, realized_vol, sma
from src.strategies.base import BaseStrategy, StrategyConfigError, WARMUP_REASON


class TrendFollowingStrategy(BaseStrategy):
    """Trend following: price above its 100-day SMA, ATR trailing stop, vol filter.

    Parameters (config ``strategies.trend_following``):
        sma_period (100), atr_period (14), atr_multiple (3.0),
        vol_window (21), max_annual_vol (0.45), strength_scale (0.10).

    Entry rule:  go long (+1) when close(t) > SMA(100) AND 21-day annualised realised
                 volatility <= max_annual_vol (no NEW entries in high volatility) AND
                 the long side is armed (see re-arm rule).
    Exit rule:   exit when close(t) < trailing stop, where the stop is the highest value
                 of (close - atr_multiple * ATR) since entry, OR when close(t) < SMA(100).
                 Re-arm rule: after a trailing-stop exit, a new long entry is allowed only
                 after the close has first gone back to or below the SMA (prevents
                 re-entering the next day in the same move).
                 Bearish mirror (-1): close < SMA with the same filter, stop above price
                 (lowest close + atr_multiple * ATR), exit on close > stop or > SMA.
    Risk rules:  ATR trailing stop (in-strategy) plus the risk engine's hard stop-loss;
                 volatility filter blocks entries when vol is high. Warm-up: until SMA,
                 ATR and volatility all exist.
    Strength:    min(1, |close / SMA - 1| / strength_scale).
    """

    REQUIRED_PARAMS = ("sma_period", "atr_period", "atr_multiple", "vol_window",
                       "max_annual_vol", "strength_scale")

    def validate_params(self) -> None:
        p = self.params
        if p["atr_multiple"] <= 0 or p["max_annual_vol"] <= 0:
            raise StrategyConfigError(f"{self.name}: atr_multiple and max_annual_vol must be > 0")

    def compute(self, df: pd.DataFrame) -> pd.DataFrame:
        p = self.params
        c = df["close"]
        ma = sma(c, p["sma_period"])
        a = atr(df["high"], df["low"], c, p["atr_period"])
        vol = realized_vol(c, p["vol_window"], self.annualization, self.ddof)
        warm = (ma.isna() | a.isna() | vol.isna()).to_numpy()
        ca, ma_a, at_a, vol_a = c.to_numpy(), ma.to_numpy(), a.to_numpy(), vol.to_numpy()
        m, vmax = p["atr_multiple"], p["max_annual_vol"]

        n = len(df)
        sig = np.zeros(n, dtype=int)
        reason = np.full(n, WARMUP_REASON, dtype=object)
        state, stop = 0, np.nan
        armed_long = armed_short = True
        for i in range(n):  # causal loop: uses only rows <= i
            if warm[i]:
                continue
            x, s, at, v = ca[i], ma_a[i], at_a[i], vol_a[i]
            note = ""
            if state == 1:
                stop = max(stop, x - m * at)
                if x < stop:
                    state, note = 0, f"exit: close {x:.2f} < ATR trailing stop {stop:.2f}"
                    armed_long = x <= s
                elif x < s:
                    state, note = 0, f"exit: close {x:.2f} < SMA{p['sma_period']} {s:.2f}"
            elif state == -1:
                stop = min(stop, x + m * at)
                if x > stop:
                    state, note = 0, f"exit bearish: close {x:.2f} > ATR stop {stop:.2f}"
                    armed_short = x >= s
                elif x > s:
                    state, note = 0, f"exit bearish: close {x:.2f} > SMA{p['sma_period']} {s:.2f}"
            else:
                if not armed_long and x <= s:
                    armed_long = True
                if not armed_short and x >= s:
                    armed_short = True
                if armed_long and x > s and v <= vmax:
                    state, stop = 1, x - m * at
                    note = f"entry: close {x:.2f} > SMA {s:.2f}, vol {v:.0%} <= {vmax:.0%}"
                elif armed_short and x < s and v <= vmax:
                    state, stop = -1, x + m * at
                    note = f"bearish entry: close {x:.2f} < SMA {s:.2f}, vol {v:.0%} <= {vmax:.0%}"
                elif v > vmax:
                    note = f"no entry: vol {v:.0%} > {vmax:.0%} filter"
            sig[i] = state
            if not note:
                note = (f"in trend: close {x:.2f}, SMA {s:.2f}, stop {stop:.2f}" if state
                        else f"flat: close {x:.2f}, SMA {s:.2f}"
                        + ("" if armed_long and armed_short else " (waiting to re-arm)"))
            reason[i] = note
        strength = (c / ma - 1.0).abs() / p["strength_scale"]
        return pd.DataFrame({"signal": sig, "strength": strength.clip(0, 1).fillna(0.0),
                             "reason": reason}, index=df.index)
