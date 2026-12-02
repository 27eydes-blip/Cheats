"""Turn Phase 4 run outputs into a JSON-able bundle for the dashboard.

Presentation only: every number is copied or derived arithmetically (drawdowns,
monthly returns, rolling Sharpe for sparklines) from the frozen run's outputs.
"""

from __future__ import annotations

import datetime as _dt
import math
from typing import Any

import numpy as np
import pandas as pd

from src.backtest.metrics import rf_daily

SYSTEMS_ORDER = ["combined", "ma_crossover", "ma_crossover_fast", "rsi", "macd", "bollinger",
                 "zscore_mean_reversion", "momentum", "breakout", "volume", "trend_following", "vwap"]


def _clean(x: Any) -> Any:
    if isinstance(x, dict):
        return {str(k): _clean(v) for k, v in x.items()}
    if isinstance(x, (list, tuple)):
        return [_clean(v) for v in x]
    if isinstance(x, np.ndarray):
        return [_clean(v) for v in x.tolist()]
    if isinstance(x, (float, np.floating)):
        return None if not math.isfinite(float(x)) else round(float(x), 8)
    if isinstance(x, (np.integer,)):
        return int(x)
    if isinstance(x, (np.bool_,)):
        return bool(x)
    if isinstance(x, pd.Timestamp):
        return str(x.date())
    if isinstance(x, (_dt.date, _dt.datetime)):
        return x.isoformat()[:10]
    return x


def _episodes(eq: pd.Series, n: int = 3) -> list[dict[str, Any]]:
    """The n deepest drawdown episodes: peak -> trough -> recovery (or end)."""
    dd = eq / eq.cummax() - 1.0
    out, i, idx = [], 0, eq.index
    vals = dd.to_numpy()
    while i < len(vals):
        if vals[i] < 0:
            j = i
            while j < len(vals) and vals[j] < 0:
                j += 1
            seg = dd.iloc[i:j]
            out.append({"start": idx[max(i - 1, 0)], "trough": seg.idxmin(), "end": idx[min(j, len(idx) - 1)],
                        "depth": float(seg.min()), "recovered": j < len(vals)})
            i = j
        else:
            i += 1
    return sorted(out, key=lambda e: e["depth"])[:n]


def _weekly(s: pd.Series) -> pd.Series:
    return s.resample("W-FRI").last().dropna()


def _split_bundle(split: dict[str, Any], dists: dict[str, np.ndarray]) -> dict[str, Any]:
    inp, res, bench = split["inputs"], split["results"], split["benchmarks"]
    on = res[("combined", True)]
    idx = on.equity.index
    curves = {"combined_on": on.equity, "combined_off": res[("combined", False)].equity}
    for k, r in bench.items():
        curves[k] = r.equity.reindex(idx).ffill()
    dd = {k: (v / v.cummax() - 1.0) for k, v in curves.items() if k in ("combined_on", "combined_off", "buy_and_hold_GOOG")}

    trips = {}
    for (name, breaker), r in res.items():
        if breaker:
            d = [e["date"] for e in r.risk_events if e["event"] == "drawdown_breaker_tripped"]
            if d:
                trips[name] = d

    def monthly(eq: pd.Series) -> list[dict[str, Any]]:
        me = eq.resample("ME").last()
        m = me.pct_change()
        m.iloc[0] = me.iloc[0] / eq.iloc[0] - 1.0
        return [{"y": int(d.year), "m": int(d.month), "r": float(v)} for d, v in m.items()]

    def spark(eq: pd.Series, trades: pd.DataFrame) -> dict[str, Any]:
        r = eq.pct_change()
        ex = r - rf_daily(inp.rf, eq.index, 0.0)
        roll = (ex.rolling(252).mean() / ex.rolling(252).std() * math.sqrt(252))
        wins = (trades["pnl"] > 0).astype(float)
        return {"equity": _weekly(eq).to_list(), "sharpe": _weekly(roll).to_list(),
                "drawdown": _weekly(eq / eq.cummax() - 1).to_list(),
                "win_rate": (wins.expanding().mean().to_list() if len(trades) else [])}

    regimes = {}
    for name in ("combined", "buy_and_hold_GOOG"):
        regimes[name] = {k: v.reset_index().to_dict(orient="records") for k, v in split["regimes"][name].items()}

    random = {}
    for name in SYSTEMS_ORDER:
        r = split["random"].get(name, {})
        random[name] = {**r, "dist": dists.get(name, np.array([]))}

    return {"start": inp.start, "end": inp.end, "dates": [str(d.date()) for d in idx],
            "curves": {k: v.to_list() for k, v in curves.items()},
            "drawdown": {k: v.to_list() for k, v in dd.items()},
            "episodes": {"combined_on": _episodes(curves["combined_on"]),
                         "combined_off": _episodes(curves["combined_off"])},
            "breaker_trips": trips,
            "breaker_trips_off_run": {},
            "monthly": {"combined_on": monthly(on.equity), "combined_off": monthly(curves["combined_off"]),
                        "buy_and_hold_GOOG": monthly(bench["buy_and_hold_GOOG"].equity)},
            "spark": {"combined_on": spark(on.equity, on.trades),
                      "combined_off": spark(curves["combined_off"], res[("combined", False)].trades),
                      "buy_and_hold_GOOG": spark(bench["buy_and_hold_GOOG"].equity,
                                                 bench["buy_and_hold_GOOG"].trades)},
            "metrics": split["metrics"], "regimes": regimes, "random": random}


def build_bundle(run: dict[str, Any], dists: dict[tuple[str, str], np.ndarray], meta: dict[str, Any]) -> dict[str, Any]:
    """Full dashboard bundle (development + validation, robustness, walk-forward, meta)."""
    out = {"meta": meta, "systems": SYSTEMS_ORDER}
    for key, tag in (("dev", "development"), ("val", "validation")):
        out[tag] = _split_bundle(run[key], {n: d for (s, n), d in dists.items() if s == tag})
    rob = run["robustness"]
    out["robustness"] = rob[rob["status"] == "ok"].to_dict(orient="records")
    out["robustness_skipped"] = int((rob["status"] != "ok").sum())
    out["walk_forward"] = run["walk_forward"].to_dict(orient="records")
    out["registry"] = run["registry"]
    return _clean(out)
