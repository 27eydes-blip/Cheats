"""Strategy 1: moving-average crossover (primary 50/200 and fast 20/50 variant)."""

from __future__ import annotations

import numpy as np
import pandas as pd

from src.indicators.indicators import sma
from src.strategies.base import BaseStrategy, StrategyConfigError, WARMUP_REASON, clip01


class MACrossover(BaseStrategy):
    """Moving-average crossover (trend).

    Parameters (config ``strategies.ma_crossover`` / ``ma_crossover_fast``):
        fast (50 / 20), slow (200 / 50): SMA periods of the close.
        strength_scale (0.05): |fast/slow - 1| that maps to strength 1.0.

    Entry rule:  +1 (long) while SMA(fast) > SMA(slow) at the close of day t.
    Exit rule:   leave long when SMA(fast) <= SMA(slow). When SMA(fast) < SMA(slow)
                 the signal is -1 (bearish mirror; flat while shorting is disabled).
    Risk rules:  none inside the strategy; stop-loss, sizing and halts are applied by
                 the independent risk engine (Phase 3). Warm-up: signal 0 until
                 ``slow`` sessions of history exist.
    Strength:    min(1, |fast/slow - 1| / strength_scale).
    """

    REQUIRED_PARAMS = ("fast", "slow", "strength_scale")

    def validate_params(self) -> None:
        if not 0 < self.params["fast"] < self.params["slow"]:
            raise StrategyConfigError(f"{self.name}: need 0 < fast < slow")

    def compute(self, df: pd.DataFrame) -> pd.DataFrame:
        p = self.params
        fast, slow = sma(df["close"], p["fast"]), sma(df["close"], p["slow"])
        spread = fast / slow - 1.0
        warm = spread.isna()
        sig = np.sign(spread).fillna(0).astype(int)
        txt = [f"SMA{p['fast']} {a:.2f} vs SMA{p['slow']} {b:.2f} ({d:+.2%})"
               for a, b, d in zip(fast, slow, spread)]
        return pd.DataFrame({"signal": sig,
                             "strength": clip01(spread.abs() / p["strength_scale"]),
                             "reason": np.where(warm, WARMUP_REASON, txt)}, index=df.index)
