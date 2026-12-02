"""Strategy 3: MACD signal-line crossover."""

from __future__ import annotations

import numpy as np
import pandas as pd

from src.indicators.indicators import macd
from src.strategies.base import BaseStrategy, StrategyConfigError, WARMUP_REASON, clip01


class MACDStrategy(BaseStrategy):
    """MACD (12/26/9) signal-line crossover (trend/momentum).

    Parameters (config ``strategies.macd``):
        fast (12), slow (26), signal (9): EMA periods.
        strength_scale (0.01): |histogram| / close that maps to strength 1.0.

    Entry rule:  +1 while the MACD line is above its signal line at the close of t
                 (i.e. from a bullish crossover until the next bearish one).
    Exit rule:   leave long when MACD <= signal line; -1 (bearish mirror) while
                 MACD < signal (flat while shorting is disabled).
    Risk rules:  none internal; stop-loss and sizing by the risk engine.
                 Warm-up: signal 0 until the signal line exists.
    Strength:    min(1, |histogram| / close / strength_scale).
    """

    REQUIRED_PARAMS = ("fast", "slow", "signal", "strength_scale")

    def validate_params(self) -> None:
        if not 0 < self.params["fast"] < self.params["slow"]:
            raise StrategyConfigError(f"{self.name}: need 0 < fast < slow")

    def compute(self, df: pd.DataFrame) -> pd.DataFrame:
        p = self.params
        m = macd(df["close"], p["fast"], p["slow"], p["signal"])
        warm = m["hist"].isna()
        sig = np.sign(m["hist"]).fillna(0).astype(int)
        strength = clip01(m["hist"].abs() / df["close"] / p["strength_scale"])
        txt = [f"MACD {a:.3f} vs signal {b:.3f} (hist {h:+.3f})"
               for a, b, h in zip(m["macd"], m["signal"], m["hist"])]
        return pd.DataFrame({"signal": sig, "strength": strength,
                             "reason": np.where(warm, WARMUP_REASON, txt)}, index=df.index)
