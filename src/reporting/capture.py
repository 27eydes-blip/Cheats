"""Run the FROZEN Phase 4 pipeline and capture what the dashboard needs.

No frozen file is modified. Two pass-through hooks are installed for the
duration of the run only:
* ``phase4.random_baseline`` is wrapped so each returned distribution is also
  kept (the frozen code only keeps percentiles); the wrapper returns the
  identical object.
* ``src.backtest.charts.all_charts`` is pointed at the premium renderer, which
  reads the same results and writes the same chart file names.
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import numpy as np

from src.backtest import charts as frozen_charts
from src.backtest import phase4
from src.reporting import premium_charts
from src.reporting.bundle import build_bundle


def run_and_capture(cfg: dict[str, Any], seeds: int, procs: int, out_dir: Path, *,
                    audit_path: Any = None, registry_path: Any = None, require_freeze: bool = True,
                    log=print) -> dict[str, Any]:
    """Frozen ``run_phase4`` + captured distributions + premium charts + dashboard bundle."""
    from src.backtest.freeze import load_freeze_log
    from src.reporting.dashboard import write_dashboard

    names = {phase4.hash_seed(s, n): (s, n) for s in ("development", "validation") for n in phase4.system_names()}
    dists: dict[tuple[str, str], np.ndarray] = {}
    orig_rb, orig_charts = phase4.random_baseline, frozen_charts.all_charts

    def capturing_rb(inp, cfg_, durations, seeds_, procs_, seed0=0):
        d = orig_rb(inp, cfg_, durations, seeds_, procs_, seed0)
        if seed0 in names:
            dists[names[seed0]] = d["total_return"]
        return d

    phase4.random_baseline = capturing_rb
    frozen_charts.all_charts = premium_charts.all_charts
    try:
        run = phase4.run_phase4(cfg, seeds, procs, out_dir, audit_path=audit_path,
                                require_freeze=require_freeze, registry_path=registry_path, log=log)
    finally:
        phase4.random_baseline, frozen_charts.all_charts = orig_rb, orig_charts

    freezes = load_freeze_log()
    meta = {"seeds": seeds, "costs": cfg["costs"], "initial_capital": cfg["backtest"]["initial_capital"],
            "freeze": {k: freezes[-1][k] for k in ("frozen_at_utc", "config_hash", "code_hash")} if freezes else {},
            "freeze_count": len(freezes), "locked_test_run": False, "provenance": run.get("provenance")}
    bundle = build_bundle(run, dists, meta)
    (Path(out_dir) / "dashboard_data.json").write_text(json.dumps(bundle))
    html = write_dashboard(bundle, Path(out_dir) / "onyx_meridian_dashboard.html")
    log(f"dashboard: {html}")
    return {"run": run, "bundle": bundle, "dashboard": html}
