"""Strategy 8: volume spike with price confirmation."""

from __future__ import annotations

import numpy as np
import pandas as pd

from src.indicators.indicators import volume_ratio
from src.strategies.base import BaseStrategy, StrategyConfigError, WARMUP_REASON


class VolumeStrategy(BaseStrategy):
    """Volume spike with price confirmation (accumulation / distribution).

    Parameters (config ``strategies.volume``):
        lookback (20): volume ratio = volume(t) / mean volume of the PRIOR 20 sessions.
        spike_ratio (2.0): minimum ratio for a spike.
        min_return (0.0): confirmation needs close-to-close return > min_return ...
        require_close_above_open (true): ... and close > open.
        hold_days (10): sessions the signal stays active (spike day included).
        strength_ratio_cap (4.0): volume ratio that maps to strength 1.0.

    Entry rule:  +1 on a bullish spike day: ratio >= spike_ratio AND return > min_return
                 (AND close > open if required).
    Exit rule:   flat after ``hold_days`` sessions, or immediately on a bearish spike
                 (ratio >= spike_ratio AND return < -min_return [AND close < open]),
                 which starts a -1 (bearish mirror) period of ``hold_days`` sessions.
                 A new spike in the same direction restarts the holding period.
    Risk rules:  time-based exit caps holding; the risk engine adds stop-loss and the
                 low-volume rejection. Warm-up: ``lookback`` + 1 sessions.
    Strength:    min(1, volume ratio on the triggering spike day / strength_ratio_cap).
    """

    REQUIRED_PARAMS = ("lookback", "spike_ratio", "min_return", "require_close_above_open",
                       "hold_days", "strength_ratio_cap")

    def validate_params(self) -> None:
        p = self.params
        if p["spike_ratio"] <= 1 or p["hold_days"] < 1 or p["min_return"] < 0:
            raise StrategyConfigError(f"{self.name}: need spike_ratio > 1, hold_days >= 1, min_return >= 0")

    def compute(self, df: pd.DataFrame) -> pd.DataFrame:
        p = self.params
        ratio = volume_ratio(df["volume"], p["lookback"])
        ret = df["close"].pct_change()
        spike = ratio >= p["spike_ratio"]
        up = spike & (ret > p["min_return"])
        down = spike & (ret < -p["min_return"])
        if p["require_close_above_open"]:
            up &= df["close"] > df["open"]
            down &= df["close"] < df["open"]

        n = len(df)
        sig = np.zeros(n, dtype=int)
        strength = np.zeros(n)
        trig = np.full(n, "", dtype=object)
        up_a, down_a, ratio_a = up.to_numpy(), down.to_numpy(), ratio.to_numpy()
        state, held, s_val, t_txt = 0, 0, 0.0, ""
        for i in range(n):  # causal loop: uses only rows <= i
            if up_a[i]:
                state, held = 1, 1
                s_val = min(1.0, ratio_a[i] / p["strength_ratio_cap"])
                t_txt = f"bullish volume spike {ratio_a[i]:.1f}x on day"
            elif down_a[i]:
                state, held = -1, 1
                s_val = min(1.0, ratio_a[i] / p["strength_ratio_cap"])
                t_txt = f"bearish volume spike {ratio_a[i]:.1f}x on day"
            elif state != 0:
                held += 1
                if held > p["hold_days"]:
                    state, held = 0, 0
            sig[i] = state
            strength[i] = s_val if state else 0.0
            trig[i] = f"{t_txt} 1 of {p['hold_days']}, now day {held}" if state else ""
        flat_txt = [f"no confirmed spike (volume ratio {r:.2f}x)" for r in ratio_a]
        reason = np.where(sig != 0, trig, flat_txt)
        reason = np.where(ratio.isna().to_numpy(), WARMUP_REASON, reason)
        return pd.DataFrame({"signal": sig, "strength": strength, "reason": reason}, index=df.index)
