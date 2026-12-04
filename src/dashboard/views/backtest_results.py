"""Backtest Results page: the verdict, metrics, curves, random baselines, multi-ticker results."""

from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[3]))

import pandas as pd  # noqa: E402
import plotly.graph_objects as go  # noqa: E402
import streamlit as st  # noqa: E402

from src.dashboard.common import explain, BETTER, GOLD, footer, header, missing, plot_layout  # noqa: E402
from src.reporting.display import TOO_FEW, fmt_pct, fmt_percentile, percentile_ok  # noqa: E402
from src.reporting.final_report import LABEL, PERIODS, verdict  # noqa: E402

c = header("Backtest Results", "GOOG, $100,000 start, costs included. Development 2005-2017 (in-sample) and "
                               "validation 2017-12-28 to 2022-06-10. The locked out-of-sample test has NOT been run.")
explain(
        'Each line is **$100,000** traded by one strategy on GOOG, after trading costs. The grey line is **buy-and-hold**: just owning GOOG.',
        '**Development** (2005-2017) is where the rules were built; **validation** (2018-mid 2022) is the fair test. Only validation decides pass or fail.',
        '**Random timing**: the strategy is compared with 1,000 random buy/sell schedules with similar holding lengths. Landing mid-pack looks like luck.',
        '**Drawdown** = the biggest fall from a peak. **Breaker ON** means the 25% drawdown circuit breaker could stop trading.')
bundle = c.json(c.reports / "phase4" / "dashboard_data.json")
p5 = c.json(c.reports / "phase5" / "phase5_results.json")
if bundle is None:
    missing("Phase 4 results", "python main.py backtest")
else:
    rows = verdict(bundle, p5)
    if not any(r["edge"] for r in rows):
        st.markdown("<p class='verdict'><b>No strategy has shown an edge so far.</b> No system beat buy-and-hold "
                    "after costs on GOOG and on a majority of tickers in both periods (breaker OFF).</p>",
                    unsafe_allow_html=True)
    n = len(p5["meta"]["tickers"]) if p5 else 0
    st.dataframe(pd.DataFrame([{
        "System": LABEL[r["system"]],
        "GOOG dev": fmt_pct(r["goog_development"][0]), "B&H dev": fmt_pct(r["goog_development"][1]),
        "GOOG val": fmt_pct(r["goog_validation"][0]), "B&H val": fmt_pct(r["goog_validation"][1]),
        f"Tickers beaten dev (of {n})": r["p5_development"][0] if r["p5_development"] else None,
        f"Tickers beaten val (of {n})": r["p5_validation"][0] if r["p5_validation"] else None,
        "Beat buy-and-hold?": "YES" if r["edge"] else "NO"} for r in rows]), width="stretch", hide_index=True)

    period = st.radio("Period", list(PERIODS), horizontal=True, format_func=str.title)
    mode = st.radio("Drawdown breaker", ["off", "on"], horizontal=True,
                    format_func=lambda m: "OFF (signal quality)" if m == "off" else "ON (as designed)")
    d = bundle[period]
    fig = go.Figure()
    for key, label, color, dash, width in ((f"combined_{mode}", "Combined system", GOLD, "solid", 3),
                                           ("buy_and_hold_GOOG", "Buy & hold GOOG", BETTER, "solid", 1.6),
                                           ("buy_and_hold_SPY", "Buy & hold SPY", "#0aac23", "dash", 1.4),
                                           ("buy_and_hold_QQQ", "Buy & hold QQQ", "#e24d8b", "dot", 1.4)):
        fig.add_trace(go.Scatter(x=d["dates"], y=d["curves"][key], name=label,
                                 line=dict(color=color, dash=dash, width=width)))
    fig.update_layout(**plot_layout(400, yaxis=dict(gridcolor="#1c1c1c", type="log", tickformat="$~s")))
    st.plotly_chart(fig, width="stretch")

    m, rnd = d["metrics"], d["random"]
    tab = []
    for s in LABEL:
        x, r = m[f"{s}|{mode}"], rnd.get(s, {})
        tab.append({"System": LABEL[s], "Total": fmt_pct(x["total_return"], 1), "CAGR": fmt_pct(x["cagr"], 1),
                    "Sharpe": round(x["sharpe"], 2), "Max DD": fmt_pct(x["max_drawdown"], 1), "Trades": x["n_trades"],
                    "Exposure": fmt_pct(x["exposure"], 0, signed=False),
                    "Random pct (breaker ON)": TOO_FEW if not percentile_ok(r.get("strategy_trades"))
                    else fmt_percentile(r.get("pct_total_return"), 1)})
    for b in ("buy_and_hold_GOOG", "buy_and_hold_SPY", "buy_and_hold_QQQ"):
        x = m[b]
        tab.append({"System": b.replace("buy_and_hold_", "Buy & hold "), "Total": fmt_pct(x["total_return"], 1),
                    "CAGR": fmt_pct(x["cagr"], 1), "Sharpe": round(x["sharpe"], 2),
                    "Max DD": fmt_pct(x["max_drawdown"], 1), "Trades": x["n_trades"], "Exposure": "100%",
                    "Random pct (breaker ON)": ""})
    st.dataframe(pd.DataFrame(tab), width="stretch", hide_index=True)
    st.caption("Random pct: share of 1,000 random-entry runs with the same trade lengths that the system beat "
               "(50 = no better than luck). Fewer than 5 trades: n/a (too few trades).")

    if p5:
        st.subheader(f"Multi-ticker (Phase 5): tickers beaten out of {n}")
        agg = {(r["system"], r["period"], r["breaker"]): r for r in p5["aggregate"]}
        st.dataframe(pd.DataFrame([{"System": LABEL[s], **{f"{p[:3].title()} · {mo.upper()}":
                                    f"{agg[(s, p, mo)]['beat_bh_return']}/{n} · {fmt_pct(agg[(s, p, mo)]['median_excess_return'])}"
                                    for p in PERIODS for mo in ("off", "on")}} for s in LABEL]),
                     width="stretch", hide_index=True)
        st.caption("Survivorship bias: the universe is today's large caps and ETFs, which flatters buy-and-hold.")
    ch = c.json(c.reports / "final" / "freeze3_percentile_changes.json")
    if ch:
        s = ch["summary"]
        st.subheader("Freeze #3 (random-baseline fix)")
        st.write(f"Total-return percentiles changed: {s['changed']:,} of {s['percentiles_total_return']:,}; median "
                 f"change {s['median_abs_change']:.1f} points, largest {s['max_abs_change']:.1f}. Validation is no "
                 "longer a clean check for this one measurement.")
    rep = c.reports / "final" / "onyx_meridian_report.html"
    st.caption(f"Full standalone report: {rep if rep.exists() else 'run `python main.py report`'}")
footer()
