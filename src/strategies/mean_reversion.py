"""Strategy 5: z-score mean reversion."""

from __future__ import annotations

import numpy as np
import pandas as pd

from src.indicators.indicators import zscore
from src.strategies.base import BaseStrategy, StrategyConfigError, WARMUP_REASON, clip01, latch


class ZScoreMeanReversion(BaseStrategy):
    """Mean reversion on the z-score of close vs its rolling mean.

    Parameters (config ``strategies.zscore_mean_reversion``):
        period (20): rolling mean / std window (population std).
        entry_z (1.5): entry threshold in standard deviations.
        exit_z (0.0): exit threshold.

    Entry rule:  go long (+1) when z(t) < -entry_z.
    Exit rule:   stay long until z(t) >= -exit_z, then flat.
                 Bearish mirror (-1): z > entry_z, until z <= exit_z.
    Risk rules:  no internal stop; risk engine stop-loss applies. Warm-up: ``period``.
    Strength:    min(1, |z| / entry_z).
    Note:        closely related to Bollinger Bands (same statistic, different
                 thresholds); the two will be correlated in the decision policy.
    """

    REQUIRED_PARAMS = ("period", "entry_z", "exit_z")

    def validate_params(self) -> None:
        if not 0 <= self.params["exit_z"] < self.params["entry_z"]:
            raise StrategyConfigError(f"{self.name}: need 0 <= exit_z < entry_z")

    def compute(self, df: pd.DataFrame) -> pd.DataFrame:
        p = self.params
        z = zscore(df["close"], p["period"], self.ddof)
        long_ = latch(z < -p["entry_z"], z >= -p["exit_z"])
        short = latch(z > p["entry_z"], z <= p["exit_z"])
        sig = (long_ - short).astype(int)
        warm = z.isna()
        txt = [f"z-score({p['period']}) {v:+.2f}" for v in z]
        return pd.DataFrame({"signal": sig, "strength": clip01(z.abs() / p["entry_z"]),
                             "reason": np.where(warm, WARMUP_REASON, txt)}, index=df.index)
