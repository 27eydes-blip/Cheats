"""Strategy 10: rolling DAILY VWAP approximation.

LIMITATION: a true VWAP is computed from intraday trades and resets each
session. With daily bars only, this strategy uses a rolling multi-day
volume-weighted average of the daily typical price (H+L+C)/3. It is an
approximation, labelled as such everywhere, and is excluded from headline
results by default (``strategies.vwap.exclude_from_headline: true``) and from
the decision policy vote (``decision_policy.exclude_strategies``).
"""

from __future__ import annotations

import numpy as np
import pandas as pd

from src.indicators.indicators import rolling_vwap
from src.strategies.base import BaseStrategy, StrategyConfigError, WARMUP_REASON, clip01


class VWAPStrategy(BaseStrategy):
    """Price vs rolling daily VWAP approximation.

    Parameters (config ``strategies.vwap``):
        period (20): sessions in the rolling VWAP.
        band (0.0): required distance from VWAP as a fraction.
        strength_scale (0.05): |close / VWAP - 1| that maps to strength 1.0.
        exclude_from_headline (true), label: documentation of the approximation.

    Entry rule:  +1 while close(t) > VWAP(t) * (1 + band).
    Exit rule:   leave long when close(t) <= VWAP * (1 + band); -1 (bearish mirror)
                 when close(t) < VWAP * (1 - band) (flat while shorting is disabled).
    Risk rules:  none internal; risk engine applies. Warm-up: ``period`` sessions.
    Strength:    min(1, |close / VWAP - 1| / strength_scale).
    """

    REQUIRED_PARAMS = ("period", "band", "strength_scale", "exclude_from_headline", "label")

    def validate_params(self) -> None:
        if self.params["band"] < 0:
            raise StrategyConfigError(f"{self.name}: band must be >= 0")

    def compute(self, df: pd.DataFrame) -> pd.DataFrame:
        p = self.params
        c = df["close"]
        v = rolling_vwap(df["high"], df["low"], c, df["volume"], p["period"])
        dev = c / v - 1.0
        sig = pd.Series(np.where(dev > p["band"], 1, np.where(dev < -p["band"], -1, 0)), index=df.index)
        warm = v.isna()
        txt = [f"close {x:.2f} vs daily-VWAP approx {w:.2f} ({d:+.2%})" for x, w, d in zip(c, v, dev)]
        return pd.DataFrame({"signal": sig, "strength": clip01(dev.abs() / p["strength_scale"]),
                             "reason": np.where(warm, WARMUP_REASON, txt)}, index=df.index)
