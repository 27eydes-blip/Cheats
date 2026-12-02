"""Market regimes (pre-registered definitions; client decision #8 on labelling).

* Trend: BULL when SPY close > its ``regimes.trend_sma``-day SMA at the close, else BEAR.
* Volatility: HIGH_VOL when GOOG's ``regimes.vol_window``-day annualised realised
  volatility is above its EXPANDING median of all values up to that day (from 2004),
  else LOW_VOL.
Each day's return is labelled with the regime as of the PREVIOUS close, so the
label never uses the day being measured.
"""

from __future__ import annotations

from typing import Any

import numpy as np
import pandas as pd

from src.indicators.indicators import realized_vol, sma


def trend_regime(spy_close: pd.Series, cfg: dict[str, Any]) -> pd.Series:
    """'bull' / 'bear' as of each close (NaN during warm-up)."""
    m = sma(spy_close, int(cfg["regimes"]["trend_sma"]))
    lab = pd.Series(np.where(spy_close > m, "bull", "bear"), index=spy_close.index, dtype=object)
    return lab.where(m.notna())


def vol_regime(close: pd.Series, cfg: dict[str, Any]) -> pd.Series:
    """'high_vol' / 'low_vol' as of each close (NaN during warm-up)."""
    v = realized_vol(close, int(cfg["regimes"]["vol_window"]), int(cfg["indicators"]["annualization"]),
                     int(cfg["indicators"]["std_ddof"]))
    med = v.expanding().median()
    lab = pd.Series(np.where(v > med, "high_vol", "low_vol"), index=close.index, dtype=object)
    return lab.where(v.notna())


def labels_for_returns(regime: pd.Series) -> pd.Series:
    """Shift so the label on day t is the regime at the close of t-1."""
    return regime.shift(1)
