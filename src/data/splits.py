"""Chronological development / validation / locked-test split.

Boundaries are computed by row count on the primary ticker's processed index
using the pre-registered fractions in ``config.splits``. Phase 2 may use ONLY
the development slice. The locked test slice is reachable only through the
Phase 4 ``run_locked_oos_test()`` function (not implemented yet).
"""

from __future__ import annotations

from typing import Any

import pandas as pd


def split_bounds(index: pd.DatetimeIndex, cfg: dict[str, Any]) -> dict[str, tuple[pd.Timestamp, pd.Timestamp]]:
    """First/last date of each split for a sorted date index."""
    n = len(index)
    s = cfg["splits"]
    dev_end = int(n * float(s["development"]))
    val_end = int(n * (float(s["development"]) + float(s["validation"])))
    if not 0 < dev_end < val_end < n:
        raise ValueError("index too short for the configured split")
    return {
        "development": (index[0], index[dev_end - 1]),
        "validation": (index[dev_end], index[val_end - 1]),
        "locked_test": (index[val_end], index[-1]),
    }


def development_slice(df: pd.DataFrame, cfg: dict[str, Any]) -> pd.DataFrame:
    """Rows of ``df`` up to and including the last development date.

    Returns a copy, so nothing downstream can reach later rows through it.
    """
    _, end = split_bounds(df.index, cfg)["development"]
    return df.loc[:end].copy()
