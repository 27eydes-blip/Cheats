"""Trading-calendar and date-convention helpers.

Convention: every date in Onyx Meridian is the America/New_York trading SESSION
date, stored as a timezone-naive ``pandas.Timestamp`` at midnight.
"""

from __future__ import annotations

from functools import lru_cache

import pandas as pd
import pandas_market_calendars as mcal


def to_session_dates(index: pd.Index, exchange_tz: str = "America/New_York") -> pd.DatetimeIndex:
    """Convert a datetime index to tz-naive exchange session dates.

    tz-aware timestamps are first converted to the exchange timezone (so a UTC
    timestamp late in the evening maps to the correct NY date), then the time
    component is dropped. tz-naive input is assumed to already be exchange-local.
    """
    idx = pd.DatetimeIndex(index)
    if idx.tz is not None:
        idx = idx.tz_convert(exchange_tz).tz_localize(None)
    return idx.normalize().rename("date")


@lru_cache(maxsize=32)
def _sessions_cached(calendar: str, start: str, end: str) -> pd.DatetimeIndex:
    cal = mcal.get_calendar(calendar)
    days = cal.valid_days(start_date=start, end_date=end)
    return pd.DatetimeIndex(days).tz_localize(None).normalize().rename("date")


def trading_sessions(start: pd.Timestamp, end: pd.Timestamp, calendar: str = "XNYS") -> pd.DatetimeIndex:
    """All exchange sessions between ``start`` and ``end`` inclusive (tz-naive dates)."""
    return _sessions_cached(calendar, str(pd.Timestamp(start).date()), str(pd.Timestamp(end).date()))


def latest_completed_session(now: pd.Timestamp | None = None, calendar: str = "XNYS",
                             exchange_tz: str = "America/New_York") -> pd.Timestamp:
    """The most recent session whose regular close has already happened."""
    now = pd.Timestamp.now(tz=exchange_tz) if now is None else pd.Timestamp(now)
    if now.tz is None:
        now = now.tz_localize(exchange_tz)
    cal = mcal.get_calendar(calendar)
    sched = cal.schedule(start_date=now - pd.Timedelta(days=14), end_date=now)
    closed = sched[sched["market_close"] <= now.tz_convert("UTC")]
    return pd.Timestamp(closed.index[-1]).normalize()
