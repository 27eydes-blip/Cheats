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
from src.data.quality_report import render_quality_report, summary as quality_summary


def processed_path(cfg: dict[str, Any], ticker: str) -> Path:
    """Path of the processed parquet for a ticker."""
    return resolve_path(cfg, "processed") / f"{safe_name(ticker)}.parquet"


_PAPER_WARMUP = "src.paper.paper_runner.default_loader"


def _called_from_locked_test() -> bool:
    """True when ``run_locked_oos_test`` is on the call stack (it is the locked test's only door)."""
    import sys
    from src.backtest.locked import run_locked_oos_test
    target = run_locked_oos_test.__code__
    f = sys._getframe(2)
    while f is not None:
        if f.f_code is target:
            return True
        f = f.f_back
    return False


def _log_paper_access(cfg: dict[str, Any], ticker: str, df: pd.DataFrame, val_end: pd.Timestamp) -> None:
    from src.logging_utils.audit_log import AuditLog, parent_run
    locked = df.loc[df.index > val_end]
    audit = AuditLog(PROJECT_ROOT / cfg["logging"]["audit_db"], run_id=parent_run() or "paper_warmup",
                     track_run=False)
    try:
        audit.log_control(
            event="locked_rows_read_for_paper_warmup", actor=_PAPER_WARMUP,
            values={"ticker": ticker, "rows_after_validation_end": int(len(locked)),
                    "first": None if locked.empty else str(locked.index[0].date()),
                    "last": None if locked.empty else str(locked.index[-1].date())},
            message="paper trading warm-up read rows after the validation end (indicator history only; "
                    "no performance is computed on them)")
    finally:
        audit.close()


def load_processed(cfg: dict[str, Any], ticker: str, *, include_locked: bool = False) -> pd.DataFrame:
    """Load a processed table, refusing data whose last validation had ERRORs.

    Locked-data guard (2026-12-03 audit fix M3): by default only rows up to the END OF VALIDATION
    are returned. Rows after it are returned to exactly two callers:

    * the locked out-of-sample test (``run_locked_oos_test`` on the call stack);
    * the paper runner's warm-up loader (``paper_runner.default_loader`` calling with
      ``include_locked=True``). Every such call is written to the audit log.

    ``include_locked=True`` from anywhere else raises :class:`LockedDataError`.
    """
    from src.data.splits import LockedDataError, split_bounds
    val_end = split_bounds(None, cfg)["validation"][1]
    full_ok = _called_from_locked_test()
    paper = False
    if include_locked and not full_ok:
        import sys
        from src.paper.paper_runner import default_loader
        if sys._getframe(1).f_code is not default_loader.__code__:
            raise LockedDataError("rows after the validation end are only returned to run_locked_oos_test() "
                                  f"and {_PAPER_WARMUP}; refused")
        paper = full_ok = True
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
    df = pd.read_parquet(path)
    if not full_ok:
        return df.loc[:val_end]
    if paper:
        _log_paper_access(cfg, ticker, df, val_end)
    return df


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
    rows_through: dict[str, int] = {}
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
        rows_through[t] = _rows_through(cfg, processed)

    loader.save_data_log(cfg, log)
    text, rpt_path = _write_quality_report(cfg, reports, records, latest, now_utc, rows_through, report_name)
    return {"reports": reports, "records": records, "text": text, "report_path": rpt_path,
            "latest_completed": latest}


def _rows_through(cfg: dict[str, Any], df: pd.DataFrame) -> int:
    from src.data.quality_report import validation_end
    return int((df.index <= validation_end(cfg)).sum())


def _write_quality_report(cfg, reports, records, latest, now_utc, rows_through, report_name):
    import json
    text = render_quality_report(cfg, reports, records, latest, now_utc, rows_through)
    rpt_dir = resolve_path(cfg, "reports")
    rpt_path = rpt_dir / report_name
    rpt_path.write_text(text, encoding="utf-8")
    rpt_path.with_suffix(".json").write_text(json.dumps(quality_summary(cfg, reports, rows_through), indent=1) + "\n")
    return text, rpt_path


def regenerate_quality_report(cfg: dict[str, Any], tickers: list[str] | None = None,
                              report_name: str = "data_quality.md") -> dict[str, Any]:
    """Rebuild a data-quality report from the STORED processed files (no download, no change to the
    data or to data_log.json). Used to re-render reports under the locked-period redaction.

    Each file's hash is checked against data_log.json; validation runs on every row with the
    same "latest session" the download used, so the findings are those originally recorded."""
    tickers = tickers or phase1_tickers(cfg)
    d = cfg["data"]
    log = loader.load_data_log(cfg)
    reports, records, rows_through = {}, {}, {}
    latest = None
    for t in tickers:
        ds = log["datasets"][t]
        path = processed_path(cfg, t)
        if file_sha256(path) != ds["validation"]["processed_file_sha256"]:
            raise RuntimeError(f"{t}: processed file hash does not match data_log.json; refusing")
        rec = ds["downloads"][-1]
        through = pd.Timestamp(rec["content_hash"]["through"])
        latest = through if latest is None else max(latest, through)
        df = pd.read_parquet(path)       # ingestion layer: validation must see every row
        rep = validator.validate(df, t, asset_type(cfg, t), cfg["validation"], d["calendar"], through)
        if rep.counts() != ds["validation"]["counts"]:
            raise RuntimeError(f"{t}: re-validation counts {rep.counts()} differ from data_log.json "
                               f"{ds['validation']['counts']}; refusing to re-render")
        reports[t], records[t], rows_through[t] = rep, rec, _rows_through(cfg, df)
    text, path = _write_quality_report(cfg, reports, records, latest, datetime.now(timezone.utc), rows_through,
                                       report_name)
    return {"reports": reports, "text": text, "report_path": path}


def revalidate(cfg: dict[str, Any], tickers: list[str], change: dict[str, Any],
               now: pd.Timestamp | None = None) -> dict[str, Any]:
    """Re-run validation on the stored processed files after a validator rule change.

    No data is downloaded or modified: each processed file's hash is checked against
    data_log.json first. The rule change (what, why, who approved) and its effect on
    every dataset (passed / counts before and after) are appended to
    ``data_log.json["validator_changes"]``.
    """
    d = cfg["data"]
    now_ts = pd.Timestamp.now(tz="UTC") if now is None else pd.Timestamp(now)
    latest = latest_completed_session(now_ts, d["calendar"], d["exchange_timezone"])
    log = loader.load_data_log(cfg)
    effect: dict[str, Any] = {}
    reports: dict[str, validator.ValidationReport] = {}
    for t in tickers:
        ds = log["datasets"][t]
        path = processed_path(cfg, t)
        if file_sha256(path) != ds["validation"]["processed_file_sha256"]:
            raise RuntimeError(f"{t}: processed file hash does not match data_log.json; refusing to revalidate")
        df = pd.read_parquet(path)
        before = {"passed": ds["validation"]["passed"], "counts": ds["validation"]["counts"]}
        rep = validator.validate(df, t, asset_type(cfg, t), cfg["validation"], d["calendar"], latest)
        ds["validation"].update({"validated_at_utc": datetime.now(timezone.utc).isoformat(),
                                 "passed": rep.passed, "counts": rep.counts(),
                                 "validator_rule": change["id"]})
        effect[t] = {"before": before, "after": {"passed": rep.passed, "counts": rep.counts()}}
        reports[t] = rep
    log.setdefault("validator_changes", []).append({**change, "applied_at_utc": datetime.now(timezone.utc).isoformat(),
                                                   "effect": effect})
    loader.save_data_log(cfg, log)
    return {"reports": reports, "effect": effect}
