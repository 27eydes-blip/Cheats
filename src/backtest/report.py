"""Phase 4 results report (markdown + JSON). Tables only state what was computed;
the verdict lines are generated mechanically from the numbers (no cherry-picking)."""

from __future__ import annotations

import json
import math
from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd

from src.config import DISCLAIMER

METRIC_COLS = [("total_return", "Total", "pct"), ("cagr", "CAGR", "pct"), ("volatility", "Vol", "pct"),
               ("sharpe", "Sharpe", "f2"), ("sortino", "Sortino", "f2"), ("max_drawdown", "MaxDD", "pct"),
               ("max_dd_duration", "DD days", "int"), ("n_trades", "Trades", "int"),
               ("win_rate", "Win%", "pct0"), ("profit_factor", "PF", "f2"), ("avg_win", "AvgWin", "pct"),
               ("avg_loss", "AvgLoss", "pct"), ("turnover", "Turn/yr", "f1"), ("exposure", "Expo", "pct0")]


def fmt(v: Any, kind: str) -> str:
    """Format one number for a markdown table."""
    if v is None or (isinstance(v, float) and not math.isfinite(v)):
        return "inf" if isinstance(v, float) and v == float("inf") else "n/a"
    return {"pct": f"{v:+.1%}", "pct0": f"{v:.0%}", "f2": f"{v:.2f}", "f1": f"{v:.1f}",
            "int": f"{int(v):,}"}.get(kind, str(v))


def _table(header: list[str], rows: list[list[str]]) -> list[str]:
    return ["| " + " | ".join(header) + " |", "|" + "---|" * len(header)] + ["| " + " | ".join(r) + " |" for r in rows]


def _label(name: str) -> str:
    return {"vwap": "vwap (daily approx, excl.)", "ma_crossover_fast": "ma_crossover_fast (variant)"}.get(name, name)


def metrics_table(m: dict[str, dict[str, Any]], systems: list[str]) -> list[str]:
    """Full metric table for one split: every system (breaker on) and the benchmarks."""
    rows = []
    for key in [f"{s}|on" for s in systems] + ["buy_and_hold_GOOG", "buy_and_hold_SPY", "buy_and_hold_QQQ"]:
        name = key.replace("|on", "")
        rows.append([f"**{_label(name)}**" if name in ("combined",) or name.startswith("buy") else _label(name)]
                    + [fmt(m[key][c], k) for c, _, k in METRIC_COLS])
    return _table(["System"] + [h for _, h, _ in METRIC_COLS], rows)


def build_report(dev: dict, val: dict, wf: pd.DataFrame, rob: pd.DataFrame, registry: dict,
                 systems: list[str], charts: list[str], cfg: dict[str, Any]) -> str:
    """Assemble the markdown report."""
    L: list[str] = ["# ONYX MERIDIAN - Phase 4 Backtest Results (development + validation)", "",
                    f"> {DISCLAIMER}", "",
                    "**Scope:** GOOG, development and validation periods only. The locked out-of-sample "
                    "period (2022-06-13 to 2026-12-01) has NOT been run. Costs: commission "
                    f"{cfg['costs']['commission_bps']} bp, spread {cfg['costs']['spread_bps_per_side']} bp/side, "
                    f"slippage {cfg['costs']['slippage_bps']} bp. $100k start, fills at the next open, "
                    "idle cash earns the T-bill rate (^IRX), positions open at the end are valued net of "
                    "selling costs. Parameters were fixed before these results and were NOT tuned on them.", ""]
    for tag, s in (("development", dev), ("validation", val)):
        inp = s["inputs"]
        L.append(f"- **{tag}** measured {inp.start.date()} -> {inp.end.date()} "
                 f"({len(s['results'][('combined', True)].returns):,} sessions)")
    L.append("")

    # --- verdict (mechanical) ---
    L += ["## Did anything beat buy-and-hold GOOG after costs?", ""]
    rows = []
    for name in systems:
        cells = [_label(name)]
        for s in (dev, val):
            m, bh = s["metrics"][f"{name}|on"], s["metrics"]["buy_and_hold_GOOG"]
            cells += ["YES" if m["total_return"] > bh["total_return"] else "no",
                      "YES" if (m["sharpe"] or -9) > (bh["sharpe"] or -9) else "no"]
        rows.append(cells)
    L += _table(["System", "Dev: return > B&H", "Dev: Sharpe > B&H", "Val: return > B&H", "Val: Sharpe > B&H"], rows)
    for tag, s in (("Development", dev), ("Validation", val)):
        bh = s["metrics"]["buy_and_hold_GOOG"]
        beat_r = [n for n in systems if s["metrics"][f"{n}|on"]["total_return"] > bh["total_return"]]
        beat_s = [n for n in systems if (s["metrics"][f"{n}|on"]["sharpe"] or -9) > (bh["sharpe"] or -9)]
        L.append("")
        L.append(f"**{tag}:** {len(beat_r)} of {len(systems)} systems beat buy-and-hold GOOG on total return "
                 f"({', '.join(beat_r) or 'none'}); {len(beat_s)} beat it on Sharpe "
                 f"({', '.join(beat_s) or 'none'}).")
    L.append("")

    # --- side by side ---
    L += ["## Development vs validation, side by side (breaker on)", ""]
    rows = []
    for key in [f"{n}|on" for n in systems] + ["buy_and_hold_GOOG", "buy_and_hold_SPY", "buy_and_hold_QQQ"]:
        d, v = dev["metrics"][key], val["metrics"][key]
        rows.append([_label(key.replace("|on", ""))] + [fmt(d[c], k) + " / " + fmt(v[c], k) for c, k in
                    (("total_return", "pct"), ("cagr", "pct"), ("sharpe", "f2"), ("max_drawdown", "pct"),
                     ("n_trades", "int"), ("exposure", "pct0"))])
    L += _table(["System", "Total (dev / val)", "CAGR", "Sharpe", "MaxDD", "Trades", "Exposure"], rows)
    L.append("")

    for tag, s in (("Development", dev), ("Validation", val)):
        L += [f"## Full metrics - {tag} (breaker on)", ""] + metrics_table(s["metrics"], systems) + [""]

    # --- breaker ---
    L += ["## Drawdown breaker: ON vs OFF", "",
          "Same signals, same risk engine; only the 25% drawdown circuit breaker differs. "
          "Difference = ON minus OFF.", ""]
    rows = []
    for name in systems:
        cells = [_label(name)]
        for s in (dev, val):
            on, off = s["metrics"][f"{name}|on"], s["metrics"][f"{name}|off"]
            tripped = any(e["event"] == "drawdown_breaker_tripped" for e in s["results"][(name, True)].risk_events)
            cells += [fmt(on["total_return"], "pct") + " / " + fmt(off["total_return"], "pct"),
                      fmt(on["total_return"] - off["total_return"], "pct"),
                      fmt(on["max_drawdown"], "pct") + " / " + fmt(off["max_drawdown"], "pct"),
                      "tripped" if tripped else "-"]
        rows.append(cells)
    L += _table(["System", "Dev total ON / OFF", "Dev diff", "Dev MaxDD ON / OFF", "Dev breaker",
                 "Val total ON / OFF", "Val diff", "Val MaxDD ON / OFF", "Val breaker"], rows)
    L.append("")

    # --- random ---
    L += ["## Random-entry baseline (1,000 seeds per system and period)", "",
          "Same number and lengths of trades as the system, placed at random, through the same costs and "
          "risk engine. Percentile = share of random runs the system beat (50 = no better than luck).", ""]
    rows = []
    for name in systems:
        cells = [_label(name)]
        for s in (dev, val):
            r = s["random"][name]
            cells += [str(r["strategy_trades"]), fmt(r["strategy_total_return"], "pct"),
                      fmt(r["tr_50"], "pct") + f" [{fmt(r['tr_5'], 'pct')}, {fmt(r['tr_95'], 'pct')}]",
                      fmt(r["pct_total_return"], "f1"), fmt(r["pct_sharpe"], "f1")]
        rows.append(cells)
    L += _table(["System", "Dev trades", "Dev total", "Dev random median [5%, 95%]", "Dev pct (return)",
                 "Dev pct (Sharpe)", "Val trades", "Val total", "Val random median [5%, 95%]",
                 "Val pct (return)", "Val pct (Sharpe)"], rows)
    L.append("")

    # --- regimes ---
    L += ["## Performance by regime (annualised return; label = regime at the previous close)", ""]
    for tag, s in (("Development", dev), ("Validation", val)):
        rows = []
        for name in systems + ["buy_and_hold_GOOG"]:
            reg = s["regimes"][name]
            cells = [_label(name)]
            for kind, labels in (("trend", ("bull", "bear")), ("volatility", ("low_vol", "high_vol"))):
                df = reg[kind]
                for lab in labels:
                    if lab in df.index:
                        cells.append(f"{df.loc[lab, 'ann_return']:+.1%} (SR {df.loc[lab, 'sharpe']:.2f}, "
                                     f"in mkt {df.loc[lab, 'in_market']:.0%})")
                    else:
                        cells.append("n/a")
            rows.append(cells)
        days = {lab: int(df.loc[lab, "days"]) for kind in ("trend", "volatility")
                for df in [s["regimes"]["combined"][kind]] for lab in df.index}
        L += [f"**{tag}** (days: " + ", ".join(f"{k} {v}" for k, v in days.items()) + ")", ""]
        L += _table(["System", "Bull (SPY>200d)", "Bear", "Low vol", "High vol"], rows) + [""]

    # --- walk-forward ---
    L += ["## Walk-forward: calendar-year windows (development + validation; breaker on)", "",
          "Each year starts flat with $100k; nothing is refitted. Cell = total return that year; "
          "**bold** = beat buy-and-hold GOOG that year.", ""]
    years = sorted(wf["year"].unique())
    rows = []
    for name in systems:
        sub = wf[wf["system"] == name].set_index("year")
        cells = [_label(name)] + [(f"**{sub.loc[y, 'total_return']:+.0%}**" if sub.loc[y, "beat_bh"]
                                   else f"{sub.loc[y, 'total_return']:+.0%}") for y in years]
        cells.append(f"{int(sub['beat_bh'].sum())}/{len(years)}")
        rows.append(cells)
    bh = wf.drop_duplicates("year").set_index("year")["bh_goog_total_return"]
    rows.append(["*Buy & hold GOOG*"] + [f"{bh.loc[y]:+.0%}" for y in years] + ["-"])
    L += _table(["System"] + [str(y) for y in years] + ["Years beating B&H"], rows) + [""]

    # --- robustness ---
    L += ["## Robustness: one-at-a-time parameter perturbation (development only)", "",
          "Each numeric parameter at x0.8, x0.9, x1.1, x1.2 (whole numbers moved by at least 1); policy "
          "numbers +/-1 vote, +/-0.1 strength. Reported only - nothing adopted.", ""]
    ok = rob[rob["status"] == "ok"]
    rows = []
    for (target, system), g in ok.groupby(["target", "system"], sort=False):
        worst = g.loc[g["sharpe"].idxmin()]
        best = g.loc[g["sharpe"].idxmax()]
        rows.append([f"{target} -> {system}", str(len(g)), fmt(g["base_sharpe"].iloc[0], "f2"),
                     f"{fmt(g['sharpe'].min(), 'f2')} .. {fmt(g['sharpe'].max(), 'f2')}",
                     fmt(g["sharpe"].max() - g["sharpe"].min(), "f2"),
                     f"{fmt(g['total_return'].min(), 'pct')} .. {fmt(g['total_return'].max(), 'pct')}",
                     f"{worst['param']} {worst['change']}", f"{best['param']} {best['change']}"])
    L += _table(["Perturbed -> measured", "Runs", "Base Sharpe", "Sharpe range", "Spread", "Total return range",
                 "Worst", "Best"], rows)
    skipped = rob[rob["status"] != "ok"]
    L += ["", f"Invalid perturbations skipped (strategy rejected the combination): {len(skipped)}"
          + (": " + ", ".join(f"{a}.{b} {c}" for a, b, c in skipped[["target", "param", "change"]].values) if len(skipped) else ""), ""]

    # --- overfitting ---
    n = registry["distinct_strategy_parameter_sets"]
    L += ["## Overfitting guard: how many things were tested", "",
          f"- Distinct strategy / parameter sets evaluated so far: **{n}**",
          f"- Backtests run: **{registry['backtests_total']:,}** "
          f"({', '.join(f'{k}: {v:,}' for k, v in registry['backtests_by_kind'].items())})",
          f"- If {n} unrelated configurations with NO real edge were each tested at the 5% level, the chance "
          f"that at least one looks 'significant' by luck is 1 - 0.95^{n} = {1 - 0.95 ** n:.1%}.",
          "- With many configurations, the best observed Sharpe overstates what to expect going forward. "
          "Perturbation runs are highly correlated with their base, so the effective number of independent "
          "tests is smaller, but the direction of the bias is the same: **more tests inflate the chance of "
          "a lucky result.** This is why the locked out-of-sample set exists.", ""]

    L += ["## Charts", ""] + [f"- `{c}`" for c in charts] + ["", f"_{DISCLAIMER}_", ""]
    return "\n".join(L)


def to_jsonable(obj: Any) -> Any:
    """Make nested results JSON-serialisable."""
    if isinstance(obj, dict):
        return {str(k): to_jsonable(v) for k, v in obj.items()}
    if isinstance(obj, (list, tuple)):
        return [to_jsonable(v) for v in obj]
    if isinstance(obj, (np.floating, float)):
        return None if not math.isfinite(float(obj)) else float(obj)
    if isinstance(obj, (np.integer,)):
        return int(obj)
    if isinstance(obj, pd.DataFrame):
        return to_jsonable(obj.reset_index().to_dict(orient="records"))
    if isinstance(obj, (pd.Timestamp,)):
        return str(obj.date())
    return obj


def save_json(path: Path, payload: dict[str, Any]) -> None:
    """Write machine-readable results (for Phase 8)."""
    path.write_text(json.dumps(to_jsonable(payload), indent=1, default=str) + "\n")
