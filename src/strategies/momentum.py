"""Strategy 6: 12-month time-series momentum, skipping the most recent month."""

from __future__ import annotations

import numpy as np
import pandas as pd

from src.indicators.indicators import lookback_return
from src.strategies.base import BaseStrategy, StrategyConfigError, WARMUP_REASON, clip01


class MomentumStrategy(BaseStrategy):
    """12-1 momentum.

    Parameters (config ``strategies.momentum``):
        lookback (252), skip (21): return from close(t-252) to close(t-21).
        threshold (0.0): minimum |return| for a view.
        strength_scale (0.30): |return| that maps to strength 1.0.

    Entry rule:  +1 while return(t-lookback -> t-skip) > threshold.
    Exit rule:   leave long when it is <= threshold; -1 (bearish mirror) when it is
                 < -threshold (flat while shorting is disabled).
    Risk rules:  none internal; risk engine stop-loss/sizing. Evaluated daily, so the
                 signal can flip often when the return hovers near the threshold.
                 Warm-up: ``lookback`` sessions.
    Strength:    min(1, |return| / strength_scale).
    """

    REQUIRED_PARAMS = ("lookback", "skip", "threshold", "strength_scale")

    def validate_params(self) -> None:
        p = self.params
        if not 0 <= p["skip"] < p["lookback"] or p["threshold"] < 0:
            raise StrategyConfigError(f"{self.name}: need 0 <= skip < lookback, threshold >= 0")

    def compute(self, df: pd.DataFrame) -> pd.DataFrame:
        p = self.params
        r = lookback_return(df["close"], p["lookback"], p["skip"])
        sig = pd.Series(np.where(r > p["threshold"], 1, np.where(r < -p["threshold"], -1, 0)),
                        index=df.index)
        warm = r.isna()
        txt = [f"return t-{p['lookback']}..t-{p['skip']}: {v:+.1%}" for v in r]
        return pd.DataFrame({"signal": sig, "strength": clip01(r.abs() / p["strength_scale"]),
                             "reason": np.where(warm, WARMUP_REASON, txt)}, index=df.index)
