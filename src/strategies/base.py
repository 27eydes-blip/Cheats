"""BaseStrategy: the single interface every strategy implements.

Output schema (one row per input session), produced by :meth:`BaseStrategy.generate`:

=================  ==========================================================
date               session date (tz-naive, America/New_York)
strategy           registered strategy name
signal             -1, 0 or +1 (see config ``strategies`` header for meaning)
strength           float in [0, 1]; 0 whenever signal is 0
reason             short human-readable explanation
target_position    position the strategy wants AFTER the shorting policy:
                   -1 becomes 0 while ``backtest.allow_short`` is false
=================  ==========================================================

Timing contract: the row for day t uses only data up to and including the
close of day t. A change in ``target_position`` on day t is executed at the
OPEN of day t+1 by the backtester / paper broker. Strategies never see or use
the t+1 open.
"""

from __future__ import annotations

from abc import ABC, abstractmethod
from typing import Any, ClassVar

import numpy as np
import pandas as pd

SIGNAL_COLUMNS = ["date", "strategy", "signal", "strength", "reason", "target_position"]
REQUIRED_INPUT = ("open", "high", "low", "close", "volume")
WARMUP_REASON = "warm-up: insufficient history"


class StrategyConfigError(ValueError):
    """Missing or invalid strategy parameter in config."""


class BaseStrategy(ABC):
    """Abstract base class for all rule-based strategies.

    Subclasses define ``REQUIRED_PARAMS`` and implement :meth:`compute`, which
    returns a frame indexed like the input with columns ``signal`` (int in
    {-1, 0, 1}), ``strength`` (float) and ``reason`` (str).
    """

    REQUIRED_PARAMS: ClassVar[tuple[str, ...]] = ()
    DESCRIPTION: ClassVar[str] = ""

    def __init__(self, name: str, params: dict[str, Any], allow_short: bool,
                 indicator_cfg: dict[str, Any]) -> None:
        missing = [p for p in self.REQUIRED_PARAMS if p not in params]
        if missing:
            raise StrategyConfigError(f"strategy '{name}' missing config params: {missing}")
        self.name = name
        self.params = dict(params)
        self.allow_short = bool(allow_short)
        self.ddof = int(indicator_cfg["std_ddof"])
        self.annualization = int(indicator_cfg["annualization"])
        self.validate_params()

    @property
    def exclude_from_headline(self) -> bool:
        """True for strategies (VWAP) excluded from headline results."""
        return bool(self.params.get("exclude_from_headline", False))

    @property
    def variant_of(self) -> str | None:
        """Name of the primary strategy this is a parameter variant of, if any."""
        return self.params.get("variant_of")

    def validate_params(self) -> None:
        """Optional parameter sanity checks (override in subclasses)."""

    @abstractmethod
    def compute(self, df: pd.DataFrame) -> pd.DataFrame:
        """Return ``signal``, ``strength``, ``reason`` indexed like ``df``."""

    def generate(self, df: pd.DataFrame) -> pd.DataFrame:
        """Validate input, compute signals, enforce the schema and shorting policy."""
        missing = [c for c in REQUIRED_INPUT if c not in df.columns]
        if missing:
            raise ValueError(f"{self.name}: input missing columns {missing}")
        if not df.index.is_monotonic_increasing or not df.index.is_unique:
            raise ValueError(f"{self.name}: index must be unique and increasing")

        out = self.compute(df)
        if not out.index.equals(df.index):
            raise AssertionError(f"{self.name}: output index must equal input index")
        sig = out["signal"].fillna(0).astype(int)
        if not sig.isin([-1, 0, 1]).all():
            raise AssertionError(f"{self.name}: signal outside {{-1, 0, 1}}")
        strength = out["strength"].astype("float64").fillna(0.0).clip(0.0, 1.0)
        strength = strength.where(sig != 0, 0.0)
        target = sig if self.allow_short else sig.clip(lower=0)
        return pd.DataFrame({
            "date": df.index,
            "strategy": self.name,
            "signal": sig.to_numpy(),
            "strength": strength.to_numpy(),
            "reason": out["reason"].astype(str).to_numpy(),
            "target_position": target.to_numpy(),
        })[SIGNAL_COLUMNS].reset_index(drop=True)


# ---------------------------------------------------------------------------
# Shared helpers
# ---------------------------------------------------------------------------

def latch(entry: pd.Series, exit_: pd.Series) -> pd.Series:
    """Causal on/off state machine: turns on when ``entry`` is true, off when
    ``exit_`` is true, otherwise keeps yesterday's state. Exit wins ties.
    Vectorized via forward-fill, so state at t depends only on rows <= t.
    """
    events = pd.Series(np.where(exit_.fillna(False), 0.0,
                                np.where(entry.fillna(False), 1.0, np.nan)), index=entry.index)
    return events.ffill().fillna(0.0).astype(int)


def clip01(x: pd.Series) -> pd.Series:
    """Clip to [0, 1], NaN -> 0."""
    return x.clip(0.0, 1.0).fillna(0.0)


def reasons(signal: pd.Series, long_txt: list[str], short_txt: list[str], flat_txt: list[str],
            warm: pd.Series) -> pd.Series:
    """Pick a reason string per row from precomputed long/short/flat texts."""
    out = np.where(signal.to_numpy() > 0, long_txt,
                   np.where(signal.to_numpy() < 0, short_txt, flat_txt))
    out = np.where(warm.to_numpy(), WARMUP_REASON, out)
    return pd.Series(out, index=signal.index)
