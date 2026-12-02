"""Which random-entry percentiles changed with freeze #3 (trade-length fix).

Compares the archived pre-fix results with the re-run. The random seeds are the same in
both runs, so a percentile can only change if the system's trade lengths changed, i.e. it
had a trade still open at the end of the window. Main backtest numbers must be identical
(the fix touches only the random baseline); this is checked too.
"""

from __future__ import annotations

import json
import math
from pathlib import Path
from typing import Any


def _f(v: Any) -> float | None:
    return None if v is None or (isinstance(v, float) and not math.isfinite(v)) else float(v)


def compare(old_p4: Path, new_p4: Path, old_p5: Path, new_p5: Path) -> dict[str, Any]:
    """Rows for every percentile (Phase 4 GOOG and Phase 5 ticker cells), old vs new."""
    rows, main_diffs = [], []
    o4, n4 = json.loads(old_p4.read_text()), json.loads(new_p4.read_text())
    for split in ("development", "validation"):
        for k, m in n4[split]["metrics"].items():
            om = o4[split]["metrics"].get(k, {})
            if not math.isclose(m.get("total_return", 0), om.get("total_return", 0), rel_tol=0, abs_tol=1e-12):
                main_diffs.append(f"phase4 {split} {k}")
        for name, r in n4[split]["random"].items():
            orr = o4[split]["random"].get(name, {})
            for metric in ("pct_total_return", "pct_sharpe"):
                a, b = _f(orr.get(metric)), _f(r.get(metric))
                rows.append({"phase": 4, "ticker": "GOOG", "period": split, "system": name, "breaker": "on",
                             "metric": metric, "old": a, "new": b, "trades": r.get("strategy_trades"),
                             "changed": a != b})
    o5, n5 = json.loads(old_p5.read_text()), json.loads(new_p5.read_text())
    old = {(r["ticker"], r["period"]): r for r in o5["results"]}
    for r in n5["results"]:
        orr = old[(r["ticker"], r["period"])]
        for key, m in r["systems"].items():
            om = orr["systems"][key]
            if not math.isclose(m["total_return"], om["total_return"], rel_tol=0, abs_tol=1e-12):
                main_diffs.append(f"phase5 {r['ticker']} {r['period']} {key}")
            name, mode = key.split("|")
            for metric in ("pct_total_return", "pct_sharpe"):
                a, b = _f(om.get(metric)), _f(m.get(metric))
                rows.append({"phase": 5, "ticker": r["ticker"], "period": r["period"], "system": name, "breaker": mode,
                             "metric": metric, "old": a, "new": b, "trades": m.get("n_trades"), "changed": a != b})
    ret = [x for x in rows if x["metric"] == "pct_total_return"]
    ch = [x for x in ret if x["changed"]]
    deltas = [abs(x["new"] - x["old"]) for x in ch if x["old"] is not None and x["new"] is not None]
    return {"rows": rows, "main_result_differences": main_diffs,
            "summary": {"percentiles_total_return": len(ret), "changed": len(ch),
                        "changed_phase4": sum(x["phase"] == 4 for x in ch),
                        "changed_phase5": sum(x["phase"] == 5 for x in ch),
                        "max_abs_change": max(deltas) if deltas else 0.0,
                        "median_abs_change": sorted(deltas)[len(deltas) // 2] if deltas else 0.0,
                        "changed_ge_10_points": sum(d >= 10 for d in deltas)}}


def markdown(cmp: dict[str, Any], top: int = 40) -> str:
    """Markdown summary + the largest changes + every Phase 4 change."""
    s = cmp["summary"]
    ch = sorted([r for r in cmp["rows"] if r["metric"] == "pct_total_return" and r["changed"]],
                key=lambda r: -abs((r["new"] or 0) - (r["old"] or 0)))
    fmt = lambda v: "n/a" if v is None else f"{v:.1f}"  # noqa: E731
    L = ["# Freeze #3: random-entry percentiles before and after the trade-length fix", "",
         "> Research and simulation tool only. Not investment advice. No profitability is implied or guaranteed. "
         "Trading involves risk, including loss of capital. Backtests are research tools, not proof of future "
         "performance.", "",
         "The fix touches only the random-entry baseline (a trade still open at the end of a window now counts its "
         "full length). Same seeds in both runs, so a percentile changes only where a system held a position at the "
         "end of the window. **Validation is no longer a clean check for this one measurement**: the fix was made "
         "after validation results had been seen. No strategy, policy, risk or cost value changed, and the locked "
         "test has not been run.", "",
         f"- Main backtest results identical before and after: **{'yes' if not cmp['main_result_differences'] else 'NO - ' + ', '.join(cmp['main_result_differences'][:5])}**",
         f"- Total-return percentiles compared: {s['percentiles_total_return']:,}; changed: **{s['changed']:,}** "
         f"(Phase 4: {s['changed_phase4']}, Phase 5: {s['changed_phase5']})",
         f"- Size of the changes: median {s['median_abs_change']:.1f} points, largest {s['max_abs_change']:.1f}; "
         f"{s['changed_ge_10_points']} changed by 10 points or more.", "",
         "Raw percentiles (before the presentation rule that shows n/a for fewer than 5 trades).", "",
         "## Phase 4 (GOOG, 1,000 seeds, breaker ON)", "",
         "| Period | System | Trades | Pct (return) old -> new | Pct (Sharpe) old -> new |", "|---|---|---|---|---|"]
    p4 = {(r["period"], r["system"], r["metric"]): r for r in cmp["rows"] if r["phase"] == 4}
    for (period, system, metric), r in p4.items():
        if metric != "pct_total_return":
            continue
        sh = p4[(period, system, "pct_sharpe")]
        mark = " **(changed)**" if r["changed"] or sh["changed"] else ""
        L.append(f"| {period} | {system}{mark} | {r['trades']} | {fmt(r['old'])} -> {fmt(r['new'])} | "
                 f"{fmt(sh['old'])} -> {fmt(sh['new'])} |")
    L += ["", f"## Largest Phase 4 + 5 changes (total-return percentile, top {top})", "",
          "| Phase | Ticker | Period | System | Breaker | Trades | Old | New | Change |", "|---|---|---|---|---|---|---|---|---|"]
    for r in ch[:top]:
        L.append(f"| {r['phase']} | {r['ticker']} | {r['period']} | {r['system']} | {r['breaker']} | {r['trades']} | "
                 f"{fmt(r['old'])} | {fmt(r['new'])} | {(r['new'] or 0) - (r['old'] or 0):+.1f} |")
    L += ["", "The full list is in `freeze3_percentile_changes.json`.", ""]
    return "\n".join(L)
