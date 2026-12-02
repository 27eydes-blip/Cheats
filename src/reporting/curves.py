"""Per-strategy equity curves for the final report, REPRODUCED with the frozen code.

The dashboard bundle keeps only the combined system's daily curves. For the final report
(equity curve for every strategy vs buy-and-hold) this module re-runs the frozen main
backtests - development and validation only, no random baselines - and checks that every
reproduced total return matches the saved Phase 4 metrics before using it. Weekly
(Friday) points are kept to keep the HTML small. Refuses to run unless the freeze verifies.
Nothing here can read locked-period rows (``load_inputs`` uses ``history_through``).
"""

from __future__ import annotations

import json
import math
from pathlib import Path
from typing import Any

import pandas as pd

from src.backtest import phase4
from src.backtest.freeze import verify_freeze


class CurveMismatch(RuntimeError):
    """A reproduced backtest did not match the saved result."""


def _weekly(eq: pd.Series) -> pd.Series:
    w = eq.resample("W-FRI").last().dropna()
    if w.index[-1] != eq.index[-1]:
        w.loc[eq.index[-1]] = eq.iloc[-1]
    return w


def reproduce(cfg: dict[str, Any], saved_bundle: dict[str, Any], *, tol: float = 1e-7,
              require_freeze: bool = True, loader=phase4.load_inputs) -> dict[str, Any]:
    """{split: {"dates": [...], "curves": {...}}}. Saved totals are rounded to 8 decimals, hence ``tol``."""
    if require_freeze and not verify_freeze()["ok"]:
        raise CurveMismatch("frozen code/config differ from the latest freeze; refusing to reproduce curves")
    out: dict[str, Any] = {}
    for split in ("development", "validation"):
        inp = loader(cfg, split)
        saved = saved_bundle[split]["metrics"]
        curves: dict[str, pd.Series] = {}
        for name in phase4.system_names():
            for breaker in (True, False):
                key = f"{name}|{'on' if breaker else 'off'}"
                res = phase4.run_system(inp, cfg, name, breaker)
                tr = res.equity.iloc[-1] / res.initial_capital - 1.0
                if key in saved and not math.isclose(tr, saved[key]["total_return"], rel_tol=0, abs_tol=tol):
                    raise CurveMismatch(f"{split} {key}: reproduced {tr} != saved {saved[key]['total_return']}")
                curves[key] = _weekly(res.equity)
        for k, r in phase4.benchmarks(inp, cfg).items():
            curves[k] = _weekly(r.equity)
        idx = curves["combined|on"].index
        out[split] = {"dates": [str(d.date()) for d in idx],
                      "curves": {k: [float(x) for x in v.reindex(idx).ffill().to_list()] for k, v in curves.items()},
                      "reproduced_and_checked": True}
    return out


def load_or_build(cfg: dict[str, Any], saved_bundle: dict[str, Any], path: Path, **kw: Any) -> dict[str, Any]:
    """Cached curves (rebuilt if missing or older than the saved bundle)."""
    stamp = json.dumps(saved_bundle["development"]["metrics"].get("combined|on", {}), sort_keys=True)
    if path.exists():
        data = json.loads(path.read_text())
        if data.get("stamp") == stamp:
            return data
    data = {"stamp": stamp, **reproduce(cfg, saved_bundle, **kw)}
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data))
    return data
