"""Final standalone HTML report (Phase 8). Presentation only: every number comes from saved,
frozen-pipeline results (or the checked reproduction in ``curves.py``).

Sections: the plain answer (which systems beat buy-and-hold after costs and which did not),
status (freezes, locked test, paper/AI state), equity curves for every strategy vs
buy-and-hold, drawdowns, the metrics comparison table, random-entry percentiles, multi-ticker
results, the freeze #3 percentile changes, method and limitations. Plotly is embedded
inline, so the file works offline.
"""

from __future__ import annotations

import html
import json
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import plotly.graph_objects as go
from plotly.offline import get_plotlyjs

from src.reporting import theme as T
from src.reporting.display import PCT_FOOTNOTE, TOO_FEW, fmt_pct, fmt_percentile, mask_phase5, percentile_ok

LABEL = {"combined": "Combined system", "ma_crossover": "MA 50/200", "ma_crossover_fast": "MA 20/50 (variant)",
         "rsi": "RSI", "macd": "MACD", "bollinger": "Bollinger", "zscore_mean_reversion": "Z-score reversion",
         "momentum": "Momentum", "breakout": "Breakout", "volume": "Volume", "trend_following": "Trend following",
         "vwap": "VWAP (daily approx.)"}
BENCH = ("buy_and_hold_GOOG", "buy_and_hold_SPY", "buy_and_hold_QQQ")
PERIODS = ("development", "validation")

CSS = f"""
:root {{ --bg:{T.BG}; --panel:{T.PANEL}; --edge:{T.PANEL_EDGE}; --silver:{T.SILVER}; --dim:{T.SILVER_DIM};
  --faint:{T.SILVER_FAINT}; --gold:{T.GOLD}; --better:{T.BETTER}; --worse:{T.WORSE}; }}
* {{ box-sizing:border-box; }}
html, body {{ margin:0; background:var(--bg); color:var(--silver);
  font:15px/1.6 Inter, system-ui, -apple-system, "Segoe UI", sans-serif; }}
main {{ max-width:1180px; margin:0 auto; padding:28px 16px 60px; }}
header h1 {{ font-weight:500; letter-spacing:.32em; font-size:clamp(20px,4vw,30px); margin:0; color:#E6E6E6; }}
header .sub {{ color:var(--gold); letter-spacing:.38em; font-size:11px; text-transform:uppercase; margin-top:8px; }}
.disclaimer {{ border:1px solid var(--edge); border-left:3px solid var(--gold); padding:12px 14px; margin:18px 0;
  font-size:13px; color:var(--dim); background:#0e0e0e; }}
h2 {{ font-weight:500; letter-spacing:.22em; text-transform:uppercase; font-size:13px; color:#E6E6E6;
  margin:42px 0 12px; padding-bottom:8px; border-bottom:1px solid var(--edge); }}
h3 {{ font-weight:500; font-size:14px; color:var(--silver); margin:22px 0 8px; letter-spacing:.06em; }}
p, li {{ color:var(--silver); }} .dim {{ color:var(--dim); }} .small {{ font-size:12.5px; }}
.answer {{ font-size:clamp(17px,2.4vw,21px); color:#EDEDED; line-height:1.5; margin:8px 0 6px; }}
.answer b {{ color:var(--gold); font-weight:500; }}
.grid {{ display:grid; grid-template-columns:repeat(auto-fit,minmax(200px,1fr)); gap:10px; margin:14px 0; }}
.tile {{ background:var(--panel); border:1px solid var(--edge); border-radius:10px; padding:12px 14px; }}
.tile .k {{ font-size:10.5px; letter-spacing:.2em; text-transform:uppercase; color:var(--dim); }}
.tile .v {{ font:500 20px/1.3 "JetBrains Mono", ui-monospace, monospace; color:#EDEDED; margin-top:4px; }}
.tile .n {{ font-size:12px; color:var(--dim); }}
.wrap {{ overflow-x:auto; -webkit-overflow-scrolling:touch; border:1px solid var(--edge); border-radius:10px; }}
table {{ border-collapse:collapse; width:100%; font:12.5px/1.45 "JetBrains Mono", ui-monospace, monospace; }}
th, td {{ padding:7px 10px; border-bottom:1px solid #1a1a1a; text-align:right; white-space:nowrap; }}
th {{ color:var(--dim); font-weight:500; letter-spacing:.06em; background:#0f0f0f; position:sticky; top:0; }}
td:first-child, th:first-child {{ text-align:left; }}
tr.combined td {{ color:var(--gold); }} tr.bench td {{ color:#9fc3ef; }}
.better {{ color:var(--better); }} .worse {{ color:var(--worse); }} .na {{ color:var(--faint); }}
.chart {{ background:var(--panel); border:1px solid var(--edge); border-radius:10px; padding:6px; margin:10px 0; }}
.pill {{ display:inline-block; padding:2px 9px; border-radius:20px; border:1px solid var(--edge); font-size:11.5px;
  letter-spacing:.08em; }}
.pill.fail {{ color:var(--worse); border-color:#4a2526; }} .pill.ok {{ color:var(--better); }}
footer {{ margin-top:48px; color:var(--dim); font-size:12.5px; border-top:1px solid var(--edge); padding-top:14px; }}
@media (max-width:640px) {{ main {{ padding:18px 16px 40px; }} th, td {{ padding:6px 8px; }} }}
"""


def _e(s: Any) -> str:
    return html.escape(str(s))


def _layout(height: int, log_y: bool = False, y_fmt: str = "$,.0f") -> dict[str, Any]:
    return dict(height=height, paper_bgcolor=T.PANEL, plot_bgcolor=T.PANEL, margin=dict(l=56, r=12, t=30, b=40),
                font=dict(family=f"{T.SANS}, system-ui, sans-serif", color=T.SILVER, size=11),
                hovermode="x unified", hoverlabel=dict(bgcolor="#151515", font=dict(color=T.SILVER)),
                legend=dict(orientation="h", x=0, y=-0.14, yanchor="top", font=dict(size=10.5)),
                xaxis=dict(gridcolor=T.GRID, zeroline=False, showspikes=False),
                yaxis=dict(gridcolor=T.GRID, zeroline=False, type="log" if log_y else "linear", tickformat=y_fmt))


def _fig_html(fig: go.Figure, div_id: str) -> str:
    return ('<div class="chart">' + fig.to_html(full_html=False, include_plotlyjs=False, div_id=div_id,
                                                config={"responsive": True, "displaylogo": False,
                                                        "modeBarButtonsToRemove": ["lasso2d", "select2d"]})
            + "</div>")


def equity_figure(curves: dict[str, Any], split: str, mode: str) -> go.Figure:
    """Every strategy (silver) + combined (gold) + buy-and-hold benchmarks, log scale."""
    c = curves[split]
    x = c["dates"]
    fig = go.Figure()
    first = True
    for name in LABEL:
        if name == "combined":
            continue
        fig.add_trace(go.Scatter(x=x, y=c["curves"][f"{name}|{mode}"], name="Individual strategies" if first else LABEL[name],
                                 legendgroup="strategies", showlegend=first, mode="lines",
                                 line=dict(color="rgba(201,205,210,.38)", width=1),
                                 hovertemplate=f"{LABEL[name]}: %{{y:$,.0f}}<extra></extra>"))
        first = False
    for b in BENCH:
        s = T.SERIES[b]
        fig.add_trace(go.Scatter(x=x, y=c["curves"][b], name=s["label"], mode="lines",
                                 line=dict(color=s["color"], width=1.8, dash=s["dash"]),
                                 hovertemplate=f"{s['label']}: %{{y:$,.0f}}<extra></extra>"))
    fig.add_trace(go.Scatter(x=x, y=c["curves"][f"combined|{mode}"], name="Combined system", mode="lines",
                             line=dict(color=T.GOLD, width=3), hovertemplate="Combined: %{y:$,.0f}<extra></extra>"))
    ys = [v for tr in fig.data for v in tr.y if v and v > 0]
    lo, hi = min(ys) * 0.95, max(ys) * 1.05
    ticks = [k * 10 ** e for e in range(3, 9) for k in (1, 2, 5) if lo <= k * 10 ** e <= hi]
    lay = _layout(430, log_y=True)
    lay["yaxis"].update(tickvals=ticks, tickformat="$~s")
    fig.update_layout(**lay)
    return fig


def drawdown_figure(curves: dict[str, Any], split: str) -> go.Figure:
    """Drawdowns of the combined system (breaker ON / OFF) vs buy-and-hold GOOG."""
    c = curves[split]
    fig = go.Figure()
    for key, label, color, dash in (("buy_and_hold_GOOG", "Buy & hold GOOG", T.BETTER, "solid"),
                                    ("combined|off", "Combined, breaker OFF", T.GOLD, "dot"),
                                    ("combined|on", "Combined, breaker ON", T.GOLD, "solid")):
        y = c["curves"][key]
        peak, dd = float("-inf"), []
        for v in y:
            peak = max(peak, v)
            dd.append(v / peak - 1.0)
        fig.add_trace(go.Scatter(x=c["dates"], y=dd, name=label, mode="lines", line=dict(color=color, width=1.8, dash=dash),
                                 fill="tozeroy" if key == "buy_and_hold_GOOG" else None,
                                 fillcolor="rgba(51,140,237,.08)", hovertemplate=f"{label}: %{{y:.1%}}<extra></extra>"))
    fig.update_layout(**_layout(300, y_fmt=".0%"))
    return fig


def phase5_figure(p5: dict[str, Any], period: str = "validation", mode: str = "off") -> go.Figure:
    """Excess return vs each ticker's buy-and-hold (blue beat / red lost)."""
    rows = [r for r in p5["results"] if r["period"] == period]
    systems = list(LABEL)
    z = [[r["systems"][f"{s}|{mode}"]["total_return"] - r["buy_and_hold"]["total_return"] for s in systems] for r in rows]
    lim = min(3.0, max(abs(v) for row in z for v in row))
    fig = go.Figure(go.Heatmap(z=z, x=[LABEL[s].replace(" (daily approx.)", "*").replace(" (variant)", "*") for s in systems],
                               y=[r["ticker"] for r in rows], zmid=0, zmin=-lim, zmax=lim, xgap=2, ygap=2,
                               colorscale=[[0, T.WORSE], [0.5, "#2a2a2a"], [1, T.BETTER]], showscale=False,
                               text=[[fmt_pct(v) for v in row] for row in z], texttemplate="%{text}",
                               textfont=dict(size=9, family=T.MONO, color="#e8e8e8"),
                               hovertemplate="%{y} · %{x}<br>excess vs buy-and-hold: %{z:+.1%}<extra></extra>"))
    lay = _layout(len(rows) * 24 + 90)
    lay["margin"] = dict(l=52, r=8, t=40, b=10)
    lay["xaxis"] = dict(side="top", tickfont=dict(size=9.5), showgrid=False)
    lay["yaxis"] = dict(autorange="reversed", showgrid=False)
    lay["hovermode"] = "closest"
    fig.update_layout(**lay)
    return fig


def _cls(v: float | None, ref: float | None) -> str:
    if v is None or ref is None:
        return ""
    return "better" if v > ref else "worse"


def verdict(bundle: dict[str, Any], p5: dict[str, Any] | None) -> list[dict[str, Any]]:
    """Per system: beat buy-and-hold GOOG (breaker OFF) in dev / val, Phase 5 tickers beaten."""
    out = []
    n = len(p5["meta"]["tickers"]) if p5 else 0
    agg = {(r["system"], r["period"], r["breaker"]): r for r in (p5["aggregate"] if p5 else [])}
    for s in LABEL:
        row = {"system": s}
        for p in PERIODS:
            m = bundle[p]["metrics"]
            tr, bh = m[f"{s}|off"]["total_return"], m["buy_and_hold_GOOG"]["total_return"]
            row[f"goog_{p}"] = (tr, bh, tr > bh)
            a = agg.get((s, p, "off"))
            row[f"p5_{p}"] = (a["beat_bh_return"], n) if a else None
        row["edge"] = all(row[f"goog_{p}"][2] for p in PERIODS) and all(
            row[f"p5_{p}"] and row[f"p5_{p}"][0] * 2 > n for p in PERIODS)
        out.append(row)
    return out


def build(bundle: dict[str, Any], curves: dict[str, Any], p5: dict[str, Any] | None, status: dict[str, Any] | None,
          freezes: list[dict[str, Any]], locked_calls: int, ops: dict[str, Any],
          changes: dict[str, Any] | None = None) -> str:
    """Render the report HTML."""
    p5m = dict(p5, results=mask_phase5(p5["results"])) if p5 else None
    v = verdict(bundle, p5)
    winners = [LABEL[r["system"]] for r in v if r["edge"]]
    n = len(p5["meta"]["tickers"]) if p5 else 0
    gen = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M UTC")
    H: list[str] = []
    a = H.append
    a(f"<header><h1>{_e(T.TITLE)} - {_e(T.SUBTITLE)}</h1><div class='sub'>{_e(T.TAGLINE)}</div></header>")
    a(f"<div class='disclaimer'><b>{_e(T.DISCLAIMER)}</b></div>")
    a("<h2>The answer</h2>")
    if winners:
        a(f"<p class='answer'>Systems that beat buy-and-hold after costs on GOOG and on a majority of tickers in both "
          f"periods: <b>{_e(', '.join(winners))}</b>.</p>")
    else:
        a("<p class='answer'><b>No strategy has shown an edge so far.</b> None of the ten strategies, the variant, or the "
          "combined system beat simply buying and holding after trading costs in a consistent way.</p>")
    a("<p class='dim'>Bar used throughout: total return after costs above buy-and-hold of the same ticker, with the "
      "drawdown breaker OFF (signal quality), in BOTH development and validation, on GOOG and on a majority of the "
      f"{n} Phase 5 tickers. The locked out-of-sample test has <b>not</b> been run.</p>")
    a("<div class='wrap'><table><thead><tr><th>System</th><th>GOOG dev (vs B&amp;H)</th><th>GOOG val (vs B&amp;H)</th>"
      f"<th>Tickers beaten, dev (of {n})</th><th>Tickers beaten, val (of {n})</th><th>Beat buy-and-hold?</th></tr></thead><tbody>")
    for r in v:
        cells = []
        for p in PERIODS:
            tr, bh, ok = r[f"goog_{p}"]
            cells.append(f"<td class='{'better' if ok else 'worse'}'>{fmt_pct(tr)} ({fmt_pct(bh)})</td>")
        for p in PERIODS:
            x = r[f"p5_{p}"]
            cells.append(f"<td class='{'better' if x and x[0] * 2 > x[1] else 'worse'}'>{x[0] if x else 'n/a'}</td>")
        a(f"<tr class='{'combined' if r['system'] == 'combined' else ''}'><td>{_e(LABEL[r['system']])}</td>{''.join(cells)}"
          f"<td>{'<span class=\"pill ok\">YES</span>' if r['edge'] else '<span class=\"pill fail\">NO</span>'}</td></tr>")
    a("</tbody></table></div>")

    a("<h2>Status</h2><div class='grid'>")
    tiles = [("Locked out-of-sample test", "NOT RUN", f"{locked_calls} calls"),
             ("Freezes recorded", str(len(freezes)), _e(freezes[-1]["reason"][:90] + "...") if freezes else ""),
             ("Validation status", "ALL FAILED" if status and all(x["status"] == "failed" for x in status["systems"].values())
              else "see table", "fail-closed record used by paper trading"),
             ("Paper trading", ops["paper"]["autonomy_mode"], "no orders; signals only" if ops["paper"]["autonomy_mode"] == "research_only" else ""),
             ("AI layer", "ON" if ops["ai"]["enabled"] else "OFF", "research summaries only; never trades"),
             ("Broker connection", "NONE", "simulation only")]
    for k, val, note in tiles:
        a(f"<div class='tile'><div class='k'>{_e(k)}</div><div class='v'>{_e(val)}</div><div class='n'>{note}</div></div>")
    a("</div>")

    for p in PERIODS:
        title = "Development (in-sample)" if p == "development" else "Validation (out-of-sample, not locked)"
        a(f"<h2>Equity curves - {title}</h2><p class='small dim'>{str(bundle[p]['start'])[:10]} to {str(bundle[p]['end'])[:10]}; "
          "$100,000 start; costs included; log scale; weekly points. Grey: each individual strategy. Gold: combined "
          "system. Curves were reproduced with the frozen code and checked against the saved results.</p>")
        for mode, label in (("off", "Breaker OFF (signal quality)"), ("on", "Breaker ON (risk overlay as designed)")):
            a(f"<h3>{label}</h3>" + _fig_html(equity_figure(curves, p, mode), f"eq_{p}_{mode}"))
        a("<h3>Drawdowns</h3>" + _fig_html(drawdown_figure(curves, p), f"dd_{p}"))

    a("<h2>Metrics comparison</h2><p class='small dim'>GOOG, after costs. Random pct = percentile of total return "
      f"among random-entry runs with the same trade lengths (1,000 seeds, breaker ON). {_e(PCT_FOOTNOTE)}</p>")
    for p in PERIODS:
        m, rnd = bundle[p]["metrics"], bundle[p]["random"]
        a(f"<h3>{p.title()}</h3><div class='wrap'><table><thead><tr><th>System</th><th>Breaker</th><th>Total</th>"
          "<th>CAGR</th><th>Sharpe</th><th>Max DD</th><th>Trades</th><th>Exposure</th><th>Random pct</th></tr></thead><tbody>")
        bh = m["buy_and_hold_GOOG"]["total_return"]
        for s in LABEL:
            for mode in ("off", "on"):
                x = m[f"{s}|{mode}"]
                r = rnd.get(s, {})
                pct = r.get("pct_total_return") if mode == "on" else None
                pc = ("" if mode == "off" else TOO_FEW if not percentile_ok(r.get("strategy_trades")) else fmt_percentile(pct, 1))
                a(f"<tr class='{'combined' if s == 'combined' else ''}'><td>{_e(LABEL[s])}</td><td>{mode.upper()}</td>"
                  f"<td class='{_cls(x['total_return'], bh)}'>{fmt_pct(x['total_return'], 1)}</td><td>{fmt_pct(x['cagr'], 1)}</td>"
                  f"<td>{x['sharpe']:.2f}</td><td>{fmt_pct(x['max_drawdown'], 1)}</td><td>{x['n_trades']}</td>"
                  f"<td>{fmt_pct(x['exposure'], 0, signed=False)}</td><td class='{'na' if pc == TOO_FEW else ''}'>{pc}</td></tr>")
        for b in BENCH:
            x = m[b]
            a(f"<tr class='bench'><td>{_e(T.SERIES[b]['label'])}</td><td>-</td><td>{fmt_pct(x['total_return'], 1)}</td>"
              f"<td>{fmt_pct(x['cagr'], 1)}</td><td>{x['sharpe']:.2f}</td><td>{fmt_pct(x['max_drawdown'], 1)}</td>"
              f"<td>{x['n_trades']}</td><td>{fmt_pct(x['exposure'], 0, signed=False)}</td><td></td></tr>")
        a("</tbody></table></div>")

    if p5m:
        a(f"<h2>Multi-ticker results (Phase 5)</h2><p class='small dim'>The same frozen system on {n} tickers, no re-tuning. "
          "Cell: tickers where the system beat that ticker's buy-and-hold after costs · median excess return · median "
          "random-entry percentile (tickers with at least 5 trades; n = how many when fewer than all). "
          "<b>Survivorship bias:</b> the universe is today's large caps and ETFs.</p>")
        agg = {(r["system"], r["period"], r["breaker"]): r for r in p5m["aggregate"]}
        a("<div class='wrap'><table><thead><tr><th>System</th><th>Dev · OFF</th><th>Dev · ON</th><th>Val · OFF</th>"
          "<th>Val · ON</th></tr></thead><tbody>")
        for s in LABEL:
            cells = []
            for p in PERIODS:
                for mode in ("off", "on"):
                    r = agg[(s, p, mode)]
                    k = int(r.get("tickers_with_random", 0) or 0)
                    pc = (f"p{fmt_percentile(r['median_random_pct'])}" + (f" (n={k})" if k < n else "")) if k else f"p {TOO_FEW}"
                    cls = "better" if r["beat_bh_return"] * 2 > n else "worse"
                    cells.append(f"<td class='{cls}'>{r['beat_bh_return']}/{n} · {fmt_pct(r['median_excess_return'])} · {pc}</td>")
            a(f"<tr class='{'combined' if s == 'combined' else ''}'><td>{_e(LABEL[s])}</td>{''.join(cells)}</tr>")
        a("</tbody></table></div><h3>Every ticker, validation, breaker OFF: excess return vs buy-and-hold</h3>")
        a(_fig_html(phase5_figure(p5m), "p5heat"))

    if changes:
        s = changes["summary"]
        a("<h2>Freeze #3: random-baseline fix</h2>")
        a("<p>A trade still open at the end of a window is now counted for its full length in the random-entry "
          "baseline (it was one session short). Only the random-entry percentiles can change; strategy, policy, risk "
          "and cost settings did not change. <b>Validation is no longer a clean check for this one measurement</b>, "
          "because the fix was made after validation results had been seen.</p>")
        a(f"<p class='dim'>Main results identical before and after: <b>{'yes' if not changes['main_result_differences'] else 'NO'}</b>. "
          f"Total-return percentiles changed: <b>{s['changed']:,}</b> of {s['percentiles_total_return']:,} "
          f"(Phase 4: {s['changed_phase4']}, Phase 5: {s['changed_phase5']}); median change {s['median_abs_change']:.1f} "
          f"points, largest {s['max_abs_change']:.1f}.</p>")

    a("<h2>Method and limitations</h2><ul>")
    for li in ("Data: daily bars from yfinance, an unofficial and unlicensed source; it must be replaced by a licensed feed "
               "before any real-money use.",
               "Signals at the close of day t, fills at the next open; commission 1 bp, spread 1 bp per side, slippage 5 bp; "
               "whole shares; idle cash earns 3-month T-bill rates.",
               "Fixed split: development 2004-2017, validation 2017-12-28 to 2022-06-10, locked test 2022-06-13 to 2026-12-01 "
               "(never read except by the one locked-test function, which has not been run).",
               "Parameters, decision policy, risk limits and costs were fixed before any result was seen and were not changed "
               "in response to results. Freeze #3 was a bug fix to the random baseline only.",
               "Many systems, periods and tickers were tested; some cells will look good by luck. Judge by counts and medians.",
               "The 25% drawdown breaker stays tripped once tripped, so breaker-ON results mostly show when it tripped.",
               "Daily data only: VWAP is an approximation, and stops can gap well past their level.",
               "Survivorship bias in the multi-ticker universe flatters buy-and-hold.",
               "Paper trading is simulated only; there is no broker connection. Every system failed validation, so paper "
               "trading places no orders unless the client explicitly enables a failed system."):
        a(f"<li>{_e(li)}</li>")
    a("</ul>")
    a(f"<footer><b>{_e(T.DISCLAIMER)}</b><br>Generated {gen} from saved results. Freezes: {len(freezes)}; "
      f"locked test calls: {locked_calls}.</footer>")
    body = "\n".join(H)
    return (f"<!doctype html><html lang='en'><head><meta charset='utf-8'><meta name='viewport' "
            f"content='width=device-width, initial-scale=1'><title>ONYX MERIDIAN Final Report</title>"
            f"<style>{CSS}</style><script>{get_plotlyjs()}</script></head><body><main>{body}</main></body></html>")


def write(path: Path, **kw: Any) -> Path:
    """Render and save."""
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(build(**kw), encoding="utf-8")
    return path


def load_inputs(root: Path, cfg: dict[str, Any], ops: dict[str, Any], *, reproduce_curves: bool = True) -> dict[str, Any]:
    """Gather saved inputs for :func:`build` from the project folders."""
    from src.paper.validation_status import load_status
    from src.reporting.curves import load_or_build

    rep = root / "reports"
    bundle = json.loads((rep / "phase4" / "dashboard_data.json").read_text())
    p5p = rep / "phase5" / "phase5_results.json"
    curves = load_or_build(cfg, bundle, rep / "final" / "curves.json") if reproduce_curves else None
    ch = rep / "final" / "freeze3_percentile_changes.json"
    locked = root / "metadata" / "locked_test_log.json"
    return {"bundle": bundle, "curves": curves, "p5": json.loads(p5p.read_text()) if p5p.exists() else None,
            "status": load_status(root / ops["paper"]["validation_status"]),
            "freezes": json.loads((root / "metadata" / "freeze_log.json").read_text()),
            "locked_calls": len(json.loads(locked.read_text())) if locked.exists() else 0, "ops": ops,
            "changes": json.loads(ch.read_text()) if ch.exists() else None}
