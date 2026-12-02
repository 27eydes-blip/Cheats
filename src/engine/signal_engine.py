"""Signal engine: run every strategy and collect all signals into one table.

The engine adds no logic of its own. It runs each strategy on the same price
table, checks that every strategy produced exactly one row per session, and
stacks the results into a single long table (``SIGNAL_COLUMNS``), sorted by
date and then by registry order. A strategy that raises makes the whole run
fail loudly; signals are never silently dropped.
"""

from __future__ import annotations

from typing import Sequence

import pandas as pd

from src.strategies.base import SIGNAL_COLUMNS, BaseStrategy


class SignalEngineError(RuntimeError):
    """Raised when the strategy set or a strategy's output is invalid."""


def run_signal_engine(df: pd.DataFrame, strategies: Sequence[BaseStrategy]) -> pd.DataFrame:
    """Run all strategies on ``df`` and return one long signal table.

    Args:
        df: Processed OHLCV table (tz-naive session dates, ascending).
        strategies: Instantiated strategies (e.g. ``registry.build_all(cfg)``).

    Returns:
        DataFrame with ``SIGNAL_COLUMNS``; ``len(df) * len(strategies)`` rows,
        ordered by date, then by the order of ``strategies``.
    """
    names = [s.name for s in strategies]
    if not names:
        raise SignalEngineError("no strategies supplied")
    if len(set(names)) != len(names):
        raise SignalEngineError(f"duplicate strategy names: {names}")

    frames = []
    for order, strat in enumerate(strategies):
        out = strat.generate(df)
        if len(out) != len(df) or not (out["date"].to_numpy() == df.index.to_numpy()).all():
            raise SignalEngineError(f"{strat.name}: output dates do not match input dates")
        out = out.assign(_order=order)
        frames.append(out)
    table = pd.concat(frames, ignore_index=True)
    table = table.sort_values(["date", "_order"], kind="mergesort").drop(columns="_order")
    return table[SIGNAL_COLUMNS].reset_index(drop=True)


def to_wide(signals: pd.DataFrame, field: str) -> pd.DataFrame:
    """Pivot one field (e.g. ``signal`` or ``strength``) to date x strategy,
    keeping the strategies in their original order."""
    order = list(dict.fromkeys(signals["strategy"]))
    wide = signals.pivot(index="date", columns="strategy", values=field)
    return wide[order]


class SignalEngineAdapter:
    """Wraps the engine with a ``generate(df)`` method so the shared
    no-look-ahead checker can test the combined output like a strategy."""

    def __init__(self, strategies: Sequence[BaseStrategy]) -> None:
        self.strategies = list(strategies)
        self.name = "signal_engine"

    def generate(self, df: pd.DataFrame) -> pd.DataFrame:
        """Same as :func:`run_signal_engine`."""
        return run_signal_engine(df, self.strategies)
