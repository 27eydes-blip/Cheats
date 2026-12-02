"""Walk-forward test windows (client decision #7: ``walk_forward.test_window: calendar_year``).

Parameters are NEVER refitted. Each window gets all prior history for indicator
warm-up and starts flat with the initial capital. Windows cover the development
and validation periods only and never reach the locked test set.
"""

from __future__ import annotations

from typing import Any

import pandas as pd

from src.data.splits import split_bounds


def calendar_year_windows(index: pd.DatetimeIndex, first_eval: pd.Timestamp,
                          cfg: dict[str, Any]) -> list[tuple[pd.Timestamp, pd.Timestamp]]:
    """(start, end) session pairs per calendar year from ``first_eval`` to the end of validation."""
    if cfg["walk_forward"]["test_window"] != "calendar_year":
        raise ValueError("only walk_forward.test_window = calendar_year is implemented")
    last = split_bounds(None, cfg)["validation"][1]
    sessions = index[(index >= pd.Timestamp(first_eval)) & (index <= last)]
    out = []
    for _, grp in pd.Series(sessions, index=sessions).groupby(sessions.year):
        out.append((grp.index[0], grp.index[-1]))
    return out
