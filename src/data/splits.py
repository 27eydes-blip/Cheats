"""Chronological development / validation / locked-test split.

Boundaries are the FIXED dates in ``config.splits.boundaries`` (written once at
the start of Phase 4; never recomputed). Only development and validation
history can be obtained here. Locked-test rows are reachable only through
``run_locked_oos_test()`` (Phase 4), which checks the freeze and logs every call.
"""

from __future__ import annotations

from typing import Any

import pandas as pd

OPEN_SPLITS = ("development", "validation")


class LockedDataError(PermissionError):
    """Raised on any attempt to read locked-test data outside run_locked_oos_test()."""


def split_bounds(index: pd.DatetimeIndex | None, cfg: dict[str, Any]) -> dict[str, tuple[pd.Timestamp, pd.Timestamp]]:
    """(start, end) of each split from the fixed config dates. ``index`` is accepted for
    backwards compatibility and only used to check the dates fall inside the data."""
    b = cfg["splits"]["boundaries"]
    out = {name: (pd.Timestamp(b[f"{name}_start"]), pd.Timestamp(b[f"{name}_end"]))
           for name in ("development", "validation", "locked_test")}
    if not out["development"][1] < out["validation"][0] <= out["validation"][1] < out["locked_test"][0]:
        raise ValueError("split boundaries must be ordered and non-overlapping")
    if index is not None and len(index) and index[0] > out["development"][0]:
        raise ValueError("data starts after the development start date")
    return out


def history_through(df: pd.DataFrame, cfg: dict[str, Any], split: str) -> pd.DataFrame:
    """All rows up to and including the END of ``split`` (earlier rows are warm-up history).

    Raises:
        LockedDataError: for ``locked_test`` or anything that is not an open split.
    """
    if split not in OPEN_SPLITS:
        raise LockedDataError(f"'{split}' data is only reachable via run_locked_oos_test()")
    return df.loc[: split_bounds(None, cfg)[split][1]].copy()


def development_slice(df: pd.DataFrame, cfg: dict[str, Any]) -> pd.DataFrame:
    """Development rows only (copy)."""
    start, end = split_bounds(df.index, cfg)["development"]
    return df.loc[start:end].copy()
