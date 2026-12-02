"""Turn a raw download into the processed table used by every later phase.

Output columns (processed parquet), indexed by tz-naive NY session ``date``:

* ``open, high, low, close`` - FULLY adjusted (splits + dividends). All signals,
  returns and simulated fills use these.
* ``raw_open, raw_high, raw_low, raw_close`` - Yahoo's ``Open/High/Low/Close``:
  split-adjusted by Yahoo but NOT dividend-adjusted. Kept for audit only.
* ``adj_factor`` - dividend back-adjustment factor computed deterministically
  from ``Close`` and ``Dividends`` (standard method: each ex-date multiplies all
  earlier prices by ``1 - D / previous close``). Applied to raw O/H/L/C.
* ``adj_close_yahoo`` - Yahoo's own ``Adj Close``, kept only to cross-check our
  factor. Yahoo recomputes it on every request with float noise, so it is not
  used for calculations and not part of the history hash.
* ``volume`` - as delivered by Yahoo (Yahoo back-adjusts volume for splits).
* ``dividends, splits`` - corporate actions on that date.

The raw input frame is never mutated. Every transformation is recorded.
Rows are never silently removed; the only removals (exact duplicate rows and
an incomplete in-progress session bar) are logged with dates and counts.
"""

from __future__ import annotations

from typing import Any

import pandas as pd

from src.data.calendar import to_session_dates

_EQUITY_RENAME = {
    "Open": "raw_open", "High": "raw_high", "Low": "raw_low", "Close": "raw_close",
    "Adj Close": "adj_close_yahoo", "Volume": "volume",
    "Dividends": "dividends", "Stock Splits": "splits", "Capital Gains": "capital_gains",
}


class CleaningError(ValueError):
    """Raised when raw data cannot be cleaned without guessing (e.g. conflicting duplicates)."""


def dividend_adjustment_factor(close: pd.Series, dividends: pd.Series) -> pd.Series:
    """Backward dividend-adjustment factor.

    On each ex-dividend date ``i`` with cash dividend ``D_i``, every EARLIER
    price is multiplied by ``1 - D_i / close_{i-1}``. The factor is 1.0 from
    the last ex-date onward. Uses only the (split-adjusted) close and the
    dividend amounts, so it is fully reproducible from hashed primary data.
    """
    div = dividends.fillna(0.0)
    m = (1.0 - div / close.shift(1)).where(div > 0, 1.0)
    return m[::-1].cumprod()[::-1].shift(-1).fillna(1.0).rename("adj_factor")


def clean(raw: pd.DataFrame, ticker: str, asset_type: str, latest_completed: pd.Timestamp,
          exchange_tz: str = "America/New_York") -> tuple[pd.DataFrame, list[dict[str, Any]]]:
    """Clean one raw download.

    Args:
        raw: Raw frame as returned by the loader (not modified).
        ticker: Symbol (for messages).
        asset_type: ``"equity"`` or ``"rate"``.
        latest_completed: Last session whose close has happened. Any later row is
            an incomplete intraday bar and is dropped (logged).
        exchange_tz: Exchange timezone for the date convention.

    Returns:
        (processed dataframe, list of transformation records).
    """
    log: list[dict[str, Any]] = []
    df = raw.copy(deep=True)

    tz_before = str(pd.DatetimeIndex(df.index).tz)
    df.index = to_session_dates(df.index, exchange_tz)
    log.append({"step": "normalize_dates",
                "detail": f"index tz '{tz_before}' -> {exchange_tz} session date, tz-naive"})

    if not df.index.is_monotonic_increasing:
        df = df.sort_index(kind="mergesort")
        log.append({"step": "sort_index", "detail": "index was not sorted; stable-sorted ascending"})

    dup_mask = df.index.duplicated(keep=False)
    if dup_mask.any():
        dups = df[dup_mask]
        conflicting = dups.groupby(level=0).nunique(dropna=False).gt(1).any(axis=1)
        if conflicting.any():
            bad = [str(d.date()) for d in conflicting[conflicting].index]
            raise CleaningError(f"{ticker}: conflicting duplicate dates {bad}; manual review required")
        dropped = sorted({str(d.date()) for d in dups.index})
        df = df[~df.index.duplicated(keep="first")]
        log.append({"step": "drop_exact_duplicates", "count": int(dup_mask.sum() - len(dropped)),
                    "dates": dropped})

    future = df.index > pd.Timestamp(latest_completed)
    if future.any():
        dates = [str(d.date()) for d in df.index[future]]
        df = df[~future]
        log.append({"step": "drop_incomplete_session",
                    "detail": f"bars after last completed session {pd.Timestamp(latest_completed).date()}",
                    "dates": dates})

    if asset_type == "rate":
        out = pd.DataFrame(index=df.index)
        out["close"] = df["Close"].astype("float64")
        log.append({"step": "select_rate_close",
                    "detail": "rate series: keep Close only (percent, annualised); no price adjustment"})
        return out, log

    df = df.rename(columns=_EQUITY_RENAME)
    log.append({"step": "rename_columns", "mapping": {k: v for k, v in _EQUITY_RENAME.items()
                                                       if v in df.columns}})

    df["adj_factor"] = dividend_adjustment_factor(df["raw_close"], df["dividends"])
    log.append({"step": "compute_adj_factor",
                "formula": "factor_t = prod over ex-dates i > t of (1 - D_i / Close_{i-1})",
                "min": float(df["adj_factor"].min()), "max": float(df["adj_factor"].max())})

    df["open"] = df["raw_open"] * df["adj_factor"]
    df["high"] = df["raw_high"] * df["adj_factor"]
    df["low"] = df["raw_low"] * df["adj_factor"]
    df["close"] = df["raw_close"] * df["adj_factor"]
    log.append({"step": "adjust_ohlc",
                "detail": "open/high/low/close = raw (split-adjusted by Yahoo) * adj_factor "
                          "-> split- and dividend-adjusted. Volume left as delivered (split-adjusted by Yahoo)."})

    cols = ["open", "high", "low", "close", "volume", "raw_open", "raw_high", "raw_low",
            "raw_close", "adj_factor", "adj_close_yahoo", "dividends", "splits"]
    out = df[[c for c in cols if c in df.columns]].astype("float64")
    log.append({"step": "select_columns", "columns": list(out.columns)})
    return out, log
