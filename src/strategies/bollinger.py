"""Strategy 4: Bollinger Bands mean reversion."""

from __future__ import annotations

import numpy as np
import pandas as pd

from src.indicators.indicators import bollinger
from src.strategies.base import BaseStrategy, StrategyConfigError, WARMUP_REASON, clip01, latch


class BollingerStrategy(BaseStrategy):
    """Bollinger Band mean reversion at the bands.

    Parameters (config ``strategies.bollinger``):
        period (20): SMA / standard-deviation window.
        num_std (2.0): band width in standard deviations (population std).

    Entry rule:  go long (+1) when close(t) < lower band.
    Exit rule:   stay long until close(t) >= middle band (SMA), then flat.
                 Bearish mirror (-1): close > upper band, until close <= middle band.
    Risk rules:  no internal stop (a falling price can stay below the band);
                 the risk engine's stop-loss caps the loss. Warm-up: ``period`` sessions.
    Strength:    min(1, |close - middle| / (num_std * std)): 1.0 at/after the band,
                 fading as price reverts to the middle.
    """

    REQUIRED_PARAMS = ("period", "num_std")

    def validate_params(self) -> None:
        if self.params["num_std"] <= 0:
            raise StrategyConfigError(f"{self.name}: num_std must be > 0")

    def compute(self, df: pd.DataFrame) -> pd.DataFrame:
        p = self.params
        c = df["close"]
        b = bollinger(c, p["period"], p["num_std"], self.ddof)
        long_ = latch(c < b["lower"], c >= b["middle"])
        short = latch(c > b["upper"], c <= b["middle"])
        sig = (long_ - short).astype(int)
        warm = b["middle"].isna()
        strength = clip01((c - b["middle"]).abs() / (p["num_std"] * b["std"]))
        txt = [f"close {x:.2f}, bands {lo:.2f}/{mid:.2f}/{up:.2f}"
               for x, lo, mid, up in zip(c, b["lower"], b["middle"], b["upper"])]
        return pd.DataFrame({"signal": sig, "strength": strength,
                             "reason": np.where(warm, WARMUP_REASON, txt)}, index=df.index)
