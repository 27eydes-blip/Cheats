"""Rebalance dates. A rebalance is DECIDED at the close of a rebalance date and fills at the
next session's open (same timing rule as the single-ticker backtester)."""

from __future__ import annotations

from typing import Any

import pandas as pd


def rebalance_dates(sessions: pd.DatetimeIndex, rcfg: dict[str, Any], calendar: str = "XNYS") -> pd.DatetimeIndex:
    """Decision dates within ``sessions`` (sorted, unique).

    * monthly: the last EXCHANGE session of each calendar month (XNYS calendar);
    * weekly: the last exchange session of each ISO week;
    * daily: every session;
    * every_n_sessions: sessions 0, n, 2n, ... counted from the first session.
    Month and week ends come from the exchange calendar, which is known in advance, NOT from the
    data: if the data ended mid-month, the last row would otherwise look like a month end (a
    look-ahead the shared truncation test catches). Only dates are used, never prices.
    """
    s = pd.DatetimeIndex(sessions).sort_values().unique()
    if len(s) == 0:
        return s
    f = rcfg["frequency"]
    if f == "daily":
        return s
    if f == "every_n_sessions":
        return s[:: int(rcfg["every_n_sessions"])]
    from src.data.calendar import trading_sessions
    cal = trading_sessions(s[0], s[-1] + pd.Timedelta(days=40), calendar)
    key = cal.to_period("M") if f == "monthly" else cal.to_period("W")
    ends = pd.DatetimeIndex(pd.Series(cal, index=cal).groupby(key.to_numpy()).max().to_numpy())
    return s[s.isin(ends)]
