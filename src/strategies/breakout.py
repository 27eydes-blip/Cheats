"""Strategy 7: Donchian channel breakout."""

from __future__ import annotations

import numpy as np
import pandas as pd

from src.indicators.indicators import donchian
from src.strategies.base import BaseStrategy, StrategyConfigError, WARMUP_REASON, clip01, latch


class BreakoutStrategy(BaseStrategy):
    """Donchian breakout (turtle style).

    Parameters (config ``strategies.breakout``):
        entry_period (20): channel for entries.
        exit_period (10): channel for exits.

    Entry rule:  go long (+1) when close(t) > highest high of the PRIOR
                 ``entry_period`` sessions (t-20 .. t-1).
    Exit rule:   stay long until close(t) < lowest low of the PRIOR ``exit_period``
                 sessions. Bearish mirror (-1): close < prior 20-session low, until
                 close > prior 10-session high (flat while shorting is disabled).
    Risk rules:  the 10-session exit channel acts as a trailing stop; the risk engine
                 adds the hard stop-loss. Warm-up: ``entry_period`` + 1 sessions.
    Strength:    long: position of the close between the exit low and the entry high,
                 min(1, (close - exit_low) / (entry_high - exit_low)); mirrored for -1.
    """

    REQUIRED_PARAMS = ("entry_period", "exit_period")

    def validate_params(self) -> None:
        if not 0 < self.params["exit_period"] <= self.params["entry_period"]:
            raise StrategyConfigError(f"{self.name}: need 0 < exit_period <= entry_period")

    def compute(self, df: pd.DataFrame) -> pd.DataFrame:
        p = self.params
        c = df["close"]
        ent = donchian(df["high"], df["low"], p["entry_period"]).shift(1)
        ext = donchian(df["high"], df["low"], p["exit_period"]).shift(1)
        long_ = latch(c > ent["upper"], c < ext["lower"])
        short = latch(c < ent["lower"], c > ext["upper"])
        sig = (long_ - short).astype(int)
        warm = ent["upper"].isna()
        long_str = (c - ext["lower"]) / (ent["upper"] - ext["lower"])
        short_str = (ext["upper"] - c) / (ext["upper"] - ent["lower"])
        strength = clip01(pd.Series(np.where(sig < 0, short_str, long_str), index=df.index))
        txt = [f"close {x:.2f}, prior {p['entry_period']}d high {h:.2f} / low {lo:.2f}"
               for x, h, lo in zip(c, ent["upper"], ent["lower"])]
        return pd.DataFrame({"signal": sig, "strength": strength,
                             "reason": np.where(warm, WARMUP_REASON, txt)}, index=df.index)
