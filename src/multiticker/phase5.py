"""Phase 5 entry point: run, aggregate, write report + JSON, log rejections, update registry."""

from __future__ import annotations

import json
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import pandas as pd

from src.backtest.report import to_jsonable
from src.logging_utils.audit_log import AuditLog, new_run_id
from src.logging_utils import rejection_counts as rc
from src.reporting.provenance import provenance
from src.multiticker.report import build_report
from src.reporting.display import MIN_TRADES_FOR_PERCENTILE, mask_phase5
from src.multiticker.runner import PERIODS, aggregate, run_phase5, system_names, universe, windows


def phase4_dev_start(cfg: dict[str, Any]) -> pd.Timestamp:
    """Development measurement start used in Phase 4: first session with all 9 voters live on GOOG
    (computed exactly as the frozen Phase 4 code does)."""
    from src.backtest.phase4 import load_inputs
    return load_inputs(cfg, "development").start


def goog_random_from_phase4(phase4_json: Path) -> dict[str, Any]:
    """GOOG breaker-ON random-entry percentiles (1,000 seeds) from the Phase 4 results."""
    data = json.loads(phase4_json.read_text())
    return {p: data[p]["random"] for p in PERIODS}


def run(cfg: dict[str, Any], out_dir: Path, *, seeds: int, procs: int, dev_start: pd.Timestamp,
        goog_phase4_random: dict[str, Any] | None, audit_path: Any = None, registry_path: Any = None,
        require_freeze: bool = True, tickers: list[str] | None = None, loader=None, log=print) -> dict[str, Any]:
    """Full Phase 5 on development + validation."""
    out_dir.mkdir(parents=True, exist_ok=True)
    kw = {"loader": loader} if loader else {}
    results = run_phase5(cfg, dev_start, seeds=seeds, procs=procs, goog_phase4_random=goog_phase4_random,
                         tickers=tickers, require_freeze=require_freeze, log=log, **kw)
    shown = mask_phase5(results)               # presentation: n/a percentiles for too few trades
    agg = aggregate(shown)
    win = windows(cfg, dev_start)
    rand_runs = sum(m.get("random_seeds", 0) for r in results for k, m in r["systems"].items()
                    if m.get("random_source") != "phase4_1000_seeds")
    run_id = new_run_id("phase5") if audit_path is not None else None
    meta = {"seeds": seeds, "windows": {p: [str(a.date()), str(b.date())] for p, (a, b) in win.items()},
            "last_row_read": max(r["last_row_read"] for r in results), "random_backtests": rand_runs,
            "tickers": list(dict.fromkeys(r["ticker"] for r in results)),
            "min_trades_for_percentile": MIN_TRADES_FOR_PERCENTILE,
            "rejections_total": sum(len(r["rejections"]) for r in results),
            "rejection_counts": rc.totals(*rc.from_phase5_results(results)),
            "provenance": provenance(cfg, [*dict.fromkeys(r["ticker"] for r in results), "^IRX"], run_id=run_id)}
    text = build_report(shown, agg, meta)
    (out_dir / "phase5_results.md").write_text(text, encoding="utf-8")
    payload = {"meta": meta, "aggregate": agg, "results": [{k: v for k, v in r.items()
                                                            if k not in ("rejections", "risk_events")}
                                                           for r in results]}
    (out_dir / "phase5_results.json").write_text(json.dumps(to_jsonable(payload), indent=1) + "\n")
    agg.to_csv(out_dir / "phase5_summary.csv", index=False)
    if audit_path is not None:
        audit = AuditLog(audit_path, run_id=run_id)
        write_audit(audit, results)
        audit.close()
    if registry_path is not None:
        p = Path(registry_path)
        hist = json.loads(p.read_text()) if p.exists() else []
        n_sys = len(meta["tickers"]) * len(PERIODS) * 2 * len(system_names())
        hist.append({"run_at_utc": datetime.now(timezone.utc).isoformat(), "kind": "phase5_multiticker_dev_val",
                     "seeds": seeds, "tickers": len(meta["tickers"]), "system_backtests": n_sys,
                     "random_backtests": rand_runs, "benchmark_backtests": len(meta["tickers"]) * len(PERIODS),
                     "new_distinct_parameter_sets": 0, "provenance": meta["provenance"]})
        p.write_text(json.dumps(hist, indent=2) + "\n")
    return {"results": results, "aggregate": agg, "meta": meta, "report": text}


def write_audit(audit: AuditLog, results: list[dict[str, Any]]) -> None:
    """Write every collected rejection and risk event with its system, breaker mode, period and
    window (audit fix H2). Rows keep every rule that fired, the rule values and the reference price."""
    for r in results:
        window = f"{r['start']}..{r['end']}"
        for kind in ("rejections", "risk_events"):
            groups: dict[tuple[str, bool], list[dict[str, Any]]] = {}
            for x in r.get(kind, []):
                groups.setdefault((x["system"], x["breaker"]), []).append(x)
            for (system, breaker), rows in groups.items():
                with audit.context(system=system, breaker=breaker, period=r["period"], window=window):
                    rows = [{k: v for k, v in x.items() if k not in ("system", "breaker")} for x in rows]
                    if kind == "rejections":
                        audit.log_rejections_bulk(rows)
                    else:
                        audit.log_events_bulk(rows)


def rerender(out_dir: Path, audit_path: Any = None) -> dict[str, Any]:
    """Re-render the Phase 5 report, aggregate and CSV from the SAVED raw results.

    No backtest is re-run and the raw per-ticker results are kept byte-for-byte; only
    presentation (rounding, n/a percentiles, medians that skip n/a cells) is redone.
    The rejection total is recovered from the audit log if the saved meta lacks it.
    """
    path = out_dir / "phase5_results.json"
    payload = json.loads(path.read_text())
    meta, results = payload["meta"], payload["results"]
    if "rejection_counts" not in meta and audit_path is not None and Path(audit_path).exists():
        # latest COMPLETED Phase 5 run only (audit fix M1): an aborted or repeated run is never mixed in
        audit = AuditLog(audit_path, track_run=False)
        rid, rej, ev = rc.latest_completed(audit, "phase5_")
        audit.close()
        if rid is not None:
            meta["rejections_total"] = len(rej)
            meta["rejection_counts"] = rc.totals(rej, ev)
            meta["rejections_source"] = f"audit log run_id {rid}"
    meta["min_trades_for_percentile"] = MIN_TRADES_FOR_PERCENTILE
    shown = mask_phase5(results)
    agg = aggregate(shown)
    text = build_report(shown, agg, meta, rejections_total=meta.get("rejections_total"),
                        rejection_counts=meta.get("rejection_counts"))
    (out_dir / "phase5_results.md").write_text(text, encoding="utf-8")
    payload["meta"], payload["aggregate"] = meta, agg
    path.write_text(json.dumps(to_jsonable(payload), indent=1) + "\n")
    agg.to_csv(out_dir / "phase5_summary.csv", index=False)
    return {"aggregate": agg, "meta": meta, "report": text}
