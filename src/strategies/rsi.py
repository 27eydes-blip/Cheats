"""Strategy 2: RSI mean reversion (Wilder RSI)."""

from __future__ import annotations

import numpy as np
import pandas as pd

from src.indicators.indicators import rsi
from src.strategies.base import BaseStrategy, StrategyConfigError, WARMUP_REASON, clip01, latch


class RSIStrategy(BaseStrategy):
    """RSI oversold/overbought mean reversion.

    Parameters (config ``strategies.rsi``):
        period (14): Wilder RSI period.
        oversold (30), exit_level (50), overbought (70).

    Entry rule:  go long (+1) when RSI(t) < oversold.
    Exit rule:   stay long until RSI(t) > exit_level, then flat (0).
                 Bearish mirror (-1): enter when RSI > overbought, exit when
                 RSI < exit_level (flat while shorting is disabled).
    Risk rules:  no internal stop; the independent risk engine applies the
                 stop-loss and position limits. Warm-up: signal 0 until RSI exists.
    Strength:    min(1, |RSI - exit_level| / (exit_level - oversold)); 1.0 at the
                 entry threshold, fading to 0 as RSI returns to the exit level.
    """

    REQUIRED_PARAMS = ("period", "oversold", "exit_level", "overbought")

    def validate_params(self) -> None:
        p = self.params
        if not 0 < p["oversold"] < p["exit_level"] < p["overbought"] < 100:
            raise StrategyConfigError(f"{self.name}: need 0 < oversold < exit_level < overbought < 100")

    def compute(self, df: pd.DataFrame) -> pd.DataFrame:
        p = self.params
        r = rsi(df["close"], p["period"])
        long_ = latch(r < p["oversold"], r > p["exit_level"])
        short = latch(r > p["overbought"], r < p["exit_level"])
        sig = (long_ - short).astype(int)
        warm = r.isna()
        strength = clip01((r - p["exit_level"]).abs() / (p["exit_level"] - p["oversold"]))
        state = np.where(sig > 0, "long state", np.where(sig < 0, "bearish state", "flat"))
        txt = [f"RSI{p['period']} {v:.1f} ({s})" for v, s in zip(r, state)]
        return pd.DataFrame({"signal": sig, "strength": strength,
                             "reason": np.where(warm, WARMUP_REASON, txt)}, index=df.index)
