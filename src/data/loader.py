"""Raw data download, immutable raw storage, content hashing and the data log.

Design rules:
* Raw files are written once, to a timestamped filename, and never modified or
  overwritten (``save_raw`` refuses to overwrite).
* Data is not committed to git. Each session re-downloads and compares a
  content hash with the one recorded in ``metadata/data_log.json`` so that any
  silent revision of history by the source is detected and reported.
* yfinance is an UNOFFICIAL source. It must be replaced by a licensed feed
  before any real-money use.
"""

from __future__ import annotations

import hashlib
import json
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable

import numpy as np
import pandas as pd

from src.config import PROJECT_ROOT, file_sha256, resolve_path
from src.data.calendar import to_session_dates

SOURCE_NOTE = (
    "yfinance (unofficial Yahoo Finance scraper). Not a licensed data feed; "
    "replace with a licensed feed before any real-money use."
)
DATA_LOG_SCHEMA_VERSION = 1
# Primary columns only. "Adj Close" is DERIVED by Yahoo and recomputed on every
# request with float noise (observed ~1e-6 relative), so it is excluded from the
# history hash; our own adjustment is derived from these columns instead and
# cross-checked against Yahoo's Adj Close by the validator.
RAW_HASH_COLUMNS = ["Open", "High", "Low", "Close", "Volume", "Dividends", "Stock Splits"]

FetchFn = Callable[[str, str | None, str | None], pd.DataFrame]


def yfinance_fetch(ticker: str, start: str | None = None, end: str | None = None) -> pd.DataFrame:
    """Download full daily history from yfinance, unadjusted, with corporate actions.

    ``auto_adjust=False`` keeps both ``Close`` (split-adjusted by Yahoo, NOT
    dividend-adjusted) and ``Adj Close`` (split- and dividend-adjusted).
    """
    import yfinance as yf

    kwargs: dict[str, Any] = {"interval": "1d", "auto_adjust": False, "actions": True,
                              "raise_errors": True}
    if start is None and end is None:
        kwargs["period"] = "max"
    else:
        kwargs["start"], kwargs["end"] = start, end
    df = yf.Ticker(ticker).history(**kwargs)
    if df is None or df.empty:
        raise RuntimeError(f"yfinance returned no data for {ticker}")
    return df


def source_version() -> str:
    """Installed yfinance version (recorded in the data log)."""
    try:
        import yfinance as yf
        return str(yf.__version__)
    except Exception:  # pragma: no cover - only when yfinance is absent
        return "unavailable"


def safe_name(ticker: str) -> str:
    """Filesystem-safe ticker name (``^IRX`` -> ``IRX``)."""
    return "".join(ch for ch in ticker if ch.isalnum() or ch in "-_").upper()


def save_raw(df: pd.DataFrame, ticker: str, raw_dir: Path, stamp: str) -> Path:
    """Write a raw download to an immutable, timestamped parquet file.

    Raises:
        FileExistsError: if the target file already exists (raw is never overwritten).
    """
    path = raw_dir / f"{safe_name(ticker)}_{stamp}.parquet"
    if path.exists():
        raise FileExistsError(f"Refusing to overwrite raw file: {path}")
    df.to_parquet(path)
    return path


def content_hash(df: pd.DataFrame, decimals: int, through: pd.Timestamp | None = None,
                 columns: list[str] | None = None) -> dict[str, Any]:
    """Deterministic content hash of a price table, per column and overall.

    Values are rounded to ``decimals`` before hashing so that float noise in the
    last bits does not register as a change. Dates are NY session dates.

    Args:
        df: Raw (or raw-like) frame with a datetime index.
        decimals: Rounding precision.
        through: Only rows with session date <= ``through`` are hashed.
        columns: Columns to hash (default: the raw OHLCV/actions columns present).
    """
    sub = df.copy()
    sub.index = to_session_dates(sub.index)
    if through is not None:
        sub = sub[sub.index <= pd.Timestamp(through)]
    cols = [c for c in (columns or RAW_HASH_COLUMNS) if c in sub.columns]
    dates = sub.index.strftime("%Y-%m-%d")
    per_col: dict[str, str] = {}
    for col in cols:
        vals = sub[col].to_numpy(dtype="float64")
        txt = "\n".join(
            f"{d},{'nan' if np.isnan(v) else f'{round(v, decimals):.{decimals}f}'}"
            for d, v in zip(dates, vals)
        )
        per_col[col] = hashlib.sha256(txt.encode()).hexdigest()
    overall = hashlib.sha256(
        ("|".join(f"{c}:{h}" for c, h in per_col.items()) + f"|rows:{len(sub)}").encode()
    ).hexdigest()
    return {
        "overall": overall,
        "columns": per_col,
        "rows": int(len(sub)),
        "through": None if sub.empty else str(sub.index.max().date()),
        "decimals": decimals,
    }


def compare_with_previous(df: pd.DataFrame, previous: dict[str, Any] | None,
                          decimals: int) -> dict[str, Any]:
    """Compare a fresh download against the most recent logged download.

    The comparison re-hashes the fresh data over exactly the rows the previous
    hash covered, so appended new sessions do not count as a change.

    Returns:
        ``status`` is one of ``first_download``, ``identical``,
        ``extended_history_unchanged`` or ``history_changed``, plus details.
    """
    if not previous:
        return {"status": "first_download"}
    prev_hash = previous["content_hash"]
    through = pd.Timestamp(prev_hash["through"]) if prev_hash.get("through") else None
    fresh = content_hash(df, decimals=prev_hash.get("decimals", decimals), through=through,
                         columns=list(prev_hash["columns"].keys()))
    changed = [c for c, h in prev_hash["columns"].items() if fresh["columns"].get(c) != h]
    rows_match = fresh["rows"] == prev_hash["rows"]
    result: dict[str, Any] = {
        "previous_downloaded_at_utc": previous.get("downloaded_at_utc"),
        "compared_through": prev_hash.get("through"),
        "previous_rows": prev_hash["rows"],
        "fresh_rows_in_window": fresh["rows"],
        "changed_columns": changed,
    }
    if changed or not rows_match:
        result["status"] = "history_changed"
        # If the previous raw file is still on disk, quantify the change.
        prev_file = previous.get("raw_file")
        if prev_file and (PROJECT_ROOT / prev_file).exists():
            result["max_abs_diff"] = _max_abs_diff(df, pd.read_parquet(PROJECT_ROOT / prev_file),
                                                   changed, through)
    else:
        total_rows = content_hash(df, decimals=decimals)["rows"]
        result["status"] = "identical" if total_rows == prev_hash["rows"] else "extended_history_unchanged"
    return result


def _max_abs_diff(new: pd.DataFrame, old: pd.DataFrame, cols: list[str],
                  through: pd.Timestamp | None) -> dict[str, float]:
    a, b = new.copy(), old.copy()
    a.index, b.index = to_session_dates(a.index), to_session_dates(b.index)
    if through is not None:
        a, b = a[a.index <= through], b[b.index <= through]
    out: dict[str, float] = {}
    for c in cols:
        if c in a.columns and c in b.columns:
            j = a[[c]].join(b[[c]], lsuffix="_new", rsuffix="_old", how="outer")
            out[c] = float((j[f"{c}_new"] - j[f"{c}_old"]).abs().max())
    return out


# ---------------------------------------------------------------------------
# Data log
# ---------------------------------------------------------------------------

def data_log_path(cfg: dict[str, Any]) -> Path:
    """Location of ``metadata/data_log.json``."""
    return resolve_path(cfg, "metadata") / "data_log.json"


def load_data_log(cfg: dict[str, Any]) -> dict[str, Any]:
    """Load the data log, or return an empty skeleton."""
    path = data_log_path(cfg)
    if path.exists():
        return json.loads(path.read_text(encoding="utf-8"))
    return {
        "schema_version": DATA_LOG_SCHEMA_VERSION,
        "date_convention": (
            f"All dates are {cfg['data']['exchange_timezone']} trading-session dates, "
            "stored timezone-naive."
        ),
        "source_note": SOURCE_NOTE,
        "datasets": {},
    }


def save_data_log(cfg: dict[str, Any], log: dict[str, Any]) -> Path:
    """Write the data log (pretty-printed, stable key order)."""
    path = data_log_path(cfg)
    path.write_text(json.dumps(log, indent=2, sort_keys=False, default=str) + "\n", encoding="utf-8")
    return path


def latest_download(log: dict[str, Any], ticker: str) -> dict[str, Any] | None:
    """Most recent logged download record for a ticker."""
    downloads = log.get("datasets", {}).get(ticker, {}).get("downloads", [])
    return downloads[-1] if downloads else None


def download_and_record(ticker: str, cfg: dict[str, Any], log: dict[str, Any],
                        hash_through: pd.Timestamp,
                        fetch: FetchFn = yfinance_fetch,
                        now_utc: datetime | None = None) -> tuple[pd.DataFrame, dict[str, Any]]:
    """Download one ticker, save it raw, hash it, compare with history, log it.

    Args:
        ticker: Symbol to download.
        cfg: Loaded configuration.
        log: Data log dict (mutated in place: a download record is appended).
        hash_through: Last COMPLETED session; rows after it (a partial intraday
            bar) are excluded from the content hash.
        fetch: Download function (injectable for tests).
        now_utc: Timestamp override (tests).

    Returns:
        (raw dataframe exactly as downloaded, the download record).
    """
    now_utc = now_utc or datetime.now(timezone.utc)
    stamp = now_utc.strftime("%Y%m%dT%H%M%S%fZ")
    d = cfg["data"]
    raw = fetch(ticker, d.get("start_date"), d.get("end_date"))
    raw_dir = resolve_path(cfg, "raw")
    raw_path = save_raw(raw, ticker, raw_dir, stamp)

    decimals = int(d["hash_decimals"])
    previous = latest_download(log, ticker)
    comparison = compare_with_previous(raw, previous, decimals)
    sessions = to_session_dates(raw.index)
    record = {
        "downloaded_at_utc": now_utc.isoformat(),
        "source": d["source"],
        "source_note": SOURCE_NOTE,
        "source_version": source_version() if fetch is yfinance_fetch else "injected",
        "request": {"ticker": ticker, "interval": "1d", "auto_adjust": False, "actions": True,
                    "start": d.get("start_date") or "max", "end": d.get("end_date") or "latest"},
        "raw_file": str(raw_path.relative_to(PROJECT_ROOT)) if raw_path.is_relative_to(PROJECT_ROOT) else str(raw_path),
        "raw_file_sha256": file_sha256(raw_path),
        "raw_columns": list(map(str, raw.columns)),
        "raw_index_timezone": str(pd.DatetimeIndex(raw.index).tz),
        "rows": int(len(raw)),
        "first_date": str(sessions.min().date()),
        "last_date": str(sessions.max().date()),
        "content_hash": content_hash(raw, decimals=decimals, through=hash_through),
        "comparison_with_previous": comparison,
    }
    ds = log.setdefault("datasets", {}).setdefault(ticker, {"downloads": []})
    ds.setdefault("downloads", []).append(record)
    return raw, record
