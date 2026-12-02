"""Phase 1 orchestration: download -> save raw -> clean -> validate -> log -> report."""

from __future__ import annotations

from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import pandas as pd

from src.config import PROJECT_ROOT, asset_type, file_sha256, phase1_tickers, resolve_path
from src.data import cleaner, loader, validator
from src.data.calendar import latest_completed_session
from src.data.loader import FetchFn, safe_name
from src.data.quality_report import render_quality_report


def processed_path(cfg: dict[str, Any], ticker: str) -> Path:
    """Path of the processed parquet for a ticker."""
    return resolve_path(cfg, "processed") / f"{safe_name(ticker)}.parquet"


def load_processed(cfg: dict[str, Any], ticker: str) -> pd.DataFrame:
    """Load a processed table, refusing data whose last validation had ERRORs."""
    log = loader.load_data_log(cfg)
    val = log.get("datasets", {}).get(ticker, {}).get("validation")
    if val is None:
        raise RuntimeError(f"{ticker}: no validation record; run `python main.py data` first")
    if not val.get("passed", False):
        raise RuntimeError(f"{ticker}: last validation has ERRORs; resolve before use")
    path = processed_path(cfg, ticker)
    if not path.exists():
        raise FileNotFoundError(f"{path} missing; run `python main.py data` (data is not committed)")
    if file_sha256(path) != val.get("processed_file_sha256"):
        raise RuntimeError(f"{ticker}: processed file hash does not match data_log.json")
    return pd.read_parquet(path)


def run_phase1(cfg: dict[str, Any], tickers: list[str] | None = None,
               fetch: FetchFn = loader.yfinance_fetch,
               now: pd.Timestamp | None = None,
               report_name: str = "data_quality.md") -> dict[str, Any]:
    """Download, clean, validate and report every Phase 1 ticker.

    Returns:
        Mapping with per-ticker validation reports, the report text and paths.
    """
    tickers = tickers or phase1_tickers(cfg)
    d = cfg["data"]
    now_ts = pd.Timestamp.now(tz="UTC") if now is None else pd.Timestamp(now)
    now_utc = now_ts.tz_convert("UTC").to_pydatetime() if now_ts.tz else now_ts.tz_localize("UTC").to_pydatetime()
    latest = latest_completed_session(now_ts, d["calendar"], d["exchange_timezone"])
    log = loader.load_data_log(cfg)

    reports: dict[str, validator.ValidationReport] = {}
    records: dict[str, dict[str, Any]] = {}
    for t in tickers:
        a_type = asset_type(cfg, t)
        raw, rec = loader.download_and_record(t, cfg, log, hash_through=latest, fetch=fetch,
                                              now_utc=now_utc)
        processed, steps = cleaner.clean(raw, t, a_type, latest, d["exchange_timezone"])
        out_path = processed_path(cfg, t)
        processed.to_parquet(out_path)
        rep = validator.validate(processed, t, a_type, cfg["validation"], d["calendar"], latest)
        ds = log["datasets"][t]
        ds["transformations"] = {
            "applied_at_utc": datetime.now(timezone.utc).isoformat(),
            "input_raw_file": rec["raw_file"],
            "steps": steps,
        }
        ds["validation"] = {
            "validated_at_utc": datetime.now(timezone.utc).isoformat(),
            "processed_file": str(out_path.relative_to(PROJECT_ROOT)) if out_path.is_relative_to(PROJECT_ROOT) else str(out_path),
            "processed_file_sha256": file_sha256(out_path),
            "rows": rep.rows, "first_date": rep.first_date, "last_date": rep.last_date,
            "passed": rep.passed, "counts": rep.counts(),
        }
        reports[t], records[t] = rep, rec

    loader.save_data_log(cfg, log)
    text = render_quality_report(cfg, reports, records, latest, now_utc)
    rpt_dir = resolve_path(cfg, "reports")
    rpt_path = rpt_dir / report_name
    rpt_path.write_text(text, encoding="utf-8")
    return {"reports": reports, "records": records, "text": text, "report_path": rpt_path,
            "latest_completed": latest}
