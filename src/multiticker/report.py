"""Phase 5 markdown report: full tables for every ticker and system (no cherry-picking)."""

from __future__ import annotations

import math
from typing import Any

import pandas as pd

from src.config import DISCLAIMER
from src.multiticker.runner import PERIODS, system_names
from src.reporting.display import PCT_FOOTNOTE, TOO_FEW, fmt_pct, fmt_percentile

SHORT = {"ma_crossover": "MA50/200", "ma_crossover_fast": "MA20/50*", "rsi": "RSI", "macd": "MACD",
         "bollinger": "Boll", "zscore_mean_reversion": "Z-score", "momentum": "Mom", "breakout": "Brkout",
         "volume": "Volume", "trend_following": "Trend", "vwap": "VWAP**", "combined": "COMBINED"}


def _p(v: Any) -> str:
    return fmt_pct(v)          # shared rounding rule (same as the dashboard)


def _n(v: Any) -> str:
    return fmt_percentile(v)


def _t(header: list[str], rows: list[list[str]]) -> list[str]:
    return ["| " + " | ".join(header) + " |", "|" + "---|" * len(header)] + ["| " + " | ".join(r) + " |" for r in rows]


def build_report(results: list[dict[str, Any]], agg: pd.DataFrame, meta: dict[str, Any],
                 rejections_total: int | None = None, rejection_counts: dict[str, int] | None = None) -> str:
    """Markdown report. ``results`` should already be masked by
    :func:`src.reporting.display.mask_phase5` (percentiles blanked for too few trades)."""
    tickers = list(dict.fromkeys(r["ticker"] for r in results))
    n = len(tickers)
    L = ["# ONYX MERIDIAN - Phase 5 Multi-ticker Robustness (development + validation)", "",
         f"> {DISCLAIMER}", "",
         f"**Scope.** The same frozen strategies, decision policy, risk engine and costs as Phase 4 (no re-tuning), "
         f"run on {n} tickers: {', '.join(tickers)}. Same windows for every ticker: development "
         f"{meta['windows']['development'][0]} -> {meta['windows']['development'][1]}, validation "
         f"{meta['windows']['validation'][0]} -> {meta['windows']['validation'][1]}. Latest row read for any ticker: "
         f"**{meta['last_row_read']}** (the locked period starts 2022-06-13 and was not read). "
         "Locked out-of-sample test: **not run (0 calls)**.", "",
         "**Read this first.**",
         "- **Breaker OFF = signal quality.** The 25% drawdown breaker stays tripped for the rest of a backtest "
         "(client decision, unchanged), so with the breaker ON most results mainly show when it tripped. "
         "Signal quality is judged on the breaker-OFF columns; breaker-ON shows the risk-overlay outcome.",
         "- **Survivorship bias.** The universe is today's well-known large caps and ETFs, chosen in 2026. "
         "Companies that failed or shrank are absent, so buy-and-hold on these names looks better than a "
         "real-time investor could have expected, and the comparison is harder for strategies that sit in cash.",
         f"- **Random-entry resolution.** {meta['seeds']} seeds per ticker x system x period x breaker mode "
         "(GOOG breaker-ON uses Phase 4's 1,000 seeds). With 200 seeds a percentile is only resolved to about "
         "+/-3-4 points; read it as coarse.",
         "- **Beat** = total return after costs above buy-and-hold of the SAME ticker over the same window. "
         "Excess = system total return minus buy-and-hold total return (percentage points).",
         "- VWAP** is a daily approximation and is excluded from headline results; MA20/50* is a registered "
         "variant that does not vote in the combined system.",
         f"- **Too few trades.** {PCT_FOOTNOTE}",
         "- INTC's 1987 split is now a FLAG, not an ERROR, after the client-approved validator change "
         "(recorded in data_log.json); it is 17 years before any measured window.", ""]

    L += ["## Summary: how many tickers each system beats buy-and-hold on (after costs)", "",
          f"Cell = tickers beaten out of {n} - median excess return - median random-entry percentile "
          "(median over tickers with at least 5 trades; n = how many tickers that is, when fewer than all).", ""]
    rows = []
    for name in system_names():
        cells = [SHORT[name]]
        for p in PERIODS:
            for mode in ("off", "on"):
                a = agg[(agg.system == name) & (agg.period == p) & (agg.breaker == mode)].iloc[0]
                k = int(a.tickers_with_random)
                pc = (f"p{_n(a.median_random_pct)}" + (f" (n={k})" if k < n else "")) if k else f"p {TOO_FEW}"
                cells.append(f"{a.beat_bh_return}/{n} - {_p(a.median_excess_return)} - {pc}")
        rows.append(cells)
    L += _t(["System", "Dev, breaker OFF", "Dev, breaker ON", "Val, breaker OFF", "Val, breaker ON"], rows) + [""]

    off = agg[agg.breaker == "off"]
    maj = [s for s in system_names()
           if all(off[(off.system == s) & (off.period == p)].iloc[0].beat_bh_return > n / 2 for p in PERIODS)]
    pos = [s for s in system_names()
           if all(off[(off.system == s) & (off.period == p)].iloc[0].median_excess_return > 0 for p in PERIODS)]
    L += ["**Signal-quality verdict (breaker OFF):** systems beating buy-and-hold on a majority of tickers in BOTH "
          f"periods: **{', '.join(SHORT[s] for s in maj) or 'none'}**. Systems with a positive median excess return "
          f"in both periods: **{', '.join(SHORT[s] for s in pos) or 'none'}**.", ""]

    L += ["## Beating buy-and-hold on Sharpe ratio (tickers out of " + str(n) + ")", ""]
    rows = [[SHORT[s]] + [str(agg[(agg.system == s) & (agg.period == p) & (agg.breaker == m)].iloc[0].beat_bh_sharpe)
                          for p in PERIODS for m in ("off", "on")] for s in system_names()]
    L += _t(["System", "Dev OFF", "Dev ON", "Val OFF", "Val ON"], rows) + [""]

    for p in PERIODS:
        for mode in ("off", "on"):
            L += [f"## Full table - {p}, breaker {mode.upper()}", "",
                  "Cell = excess return vs buy-and-hold of that ticker (random-entry percentile). "
                  "**Bold** = beat buy-and-hold.", ""]
            rows = []
            for t in tickers:
                r = next(x for x in results if x["ticker"] == t and x["period"] == p)
                cells = [t, _p(r["buy_and_hold"]["total_return"])]
                for s in system_names():
                    m = r["systems"][f"{s}|{mode}"]
                    ex = m["total_return"] - r["buy_and_hold"]["total_return"]
                    pc = TOO_FEW if m.get("pct_na") == "too_few_trades" else _n(m.get("pct_total_return"))
                    txt = f"{_p(ex)} ({pc})"
                    cells.append(f"**{txt}**" if ex > 0 else txt)
                rows.append(cells)
            beats = ["**beat count**", ""] + [
                f"{agg[(agg.system == s) & (agg.period == p) & (agg.breaker == mode)].iloc[0].beat_bh_return}/{n}"
                for s in system_names()]
            L += _t(["Ticker", "B&H total"] + [SHORT[s] for s in system_names()], rows + [beats]) + [""]

    L += ["## Breaker trips (breaker ON runs)", ""]
    for p in PERIODS:
        tot = sum(1 for r in results if r["period"] == p for s in system_names() if r["systems"][f"{s}|on"]["breaker_trips"])
        L.append(f"- {p}: the breaker tripped in {tot} of {n * len(system_names())} ticker x system runs.")
    rej = rejections_total if rejections_total is not None else sum(len(r.get("rejections", [])) for r in results)
    rc = rejection_counts or meta.get("rejection_counts")
    if rc:
        L += ["", f"Risk-engine rejections across all Phase 5 main runs: {rc['rows']:,} audit rows, "
                  f"{rc['intents']:,} unique rejected trade intents, {rc['breaker_trips']:,} drawdown-breaker trips. "
                  "A row is one refusal on one session; a tripped breaker (which stays tripped) refuses the same "
                  "entry signal again on every session it persists, so a refusal repeated on consecutive sessions "
                  "counts as one intent. Every row is in the SQLite audit log with its system, breaker mode, period "
                  "and window.", ""]
    else:
        L += ["", f"Risk-engine rejections across all Phase 5 main runs: {rej:,} audit rows (one per refusal per "
                  "session; unique intents not computed for this saved run).", ""]
    L += [
          "## Multiple testing", "",
          f"Phase 5 adds no new parameter sets (same frozen configurations), but it evaluates them on {n} tickers x 2 "
          f"periods x 2 breaker modes = {n * 4 * len(system_names()):,} system results plus "
          f"{meta['random_backtests']:,} random-entry backtests. Across that many comparisons some ticker x system "
          "cells will beat buy-and-hold by luck; judge systems by how MANY tickers they beat and by the medians, "
          "never by the best cell.", "", f"_{DISCLAIMER}_", ""]
    return "\n".join(L)
