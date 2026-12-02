"""Standalone interactive HTML dashboard (Plotly, embedded inline; works offline).

Presentation only: renders the bundle produced by ``reporting.bundle``. No
number is computed here except formatting and the beat/trail comparisons that
are stated on screen.
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from plotly.offline import get_plotlyjs

from src.reporting import theme as T
from src.reporting.display import JS_FORMAT, PCT_FOOTNOTE

TEMPLATE = r"""<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Onyx Meridian Backtest</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600&family=JetBrains+Mono:wght@400;500;700&display=swap" rel="stylesheet">
<style>
:root{
  --bg:#0A0A0A; --panel:#111111; --panel2:#0d0d0d; --edge:#262626; --grid:#1c1c1c;
  --silver:#C9CDD2; --dim:#8B9096; --faint:#5A5F66; --gold:#C9A96E; --gold2:#E3C892;
  --better:#338ced; --worse:#eb6263;
  --mono:"JetBrains Mono",ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;
  --sans:"Inter",system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;
}
*{box-sizing:border-box}
html,body{margin:0;background:var(--bg);color:var(--silver);font-family:var(--sans);-webkit-font-smoothing:antialiased}
body{background:radial-gradient(1200px 600px at 15% -10%,rgba(201,169,110,.07),transparent 60%),
     radial-gradient(900px 500px at 110% 10%,rgba(51,140,237,.04),transparent 60%),var(--bg);min-height:100vh}
body::before{content:"";position:fixed;inset:0;pointer-events:none;z-index:0;
  background-image:linear-gradient(rgba(255,255,255,.018) 1px,transparent 1px),linear-gradient(90deg,rgba(255,255,255,.018) 1px,transparent 1px);
  background-size:48px 48px;mask-image:linear-gradient(to bottom,rgba(0,0,0,.9),rgba(0,0,0,.2))}
.num,.mono{font-family:var(--mono);font-variant-numeric:tabular-nums}
.label{font-family:var(--sans);font-size:10.5px;letter-spacing:.22em;text-transform:uppercase;color:var(--dim);font-weight:500}
header{position:sticky;top:0;z-index:50;backdrop-filter:blur(14px);-webkit-backdrop-filter:blur(14px);
  background:rgba(10,10,10,.82);border-bottom:1px solid var(--edge)}
.hwrap{max-width:1320px;margin:0 auto;padding:14px 24px;display:flex;align-items:center;gap:20px;flex-wrap:wrap}
.brand{display:flex;flex-direction:column;gap:3px;margin-right:auto}
.brand h1{margin:0;font-family:var(--sans);font-weight:600;font-size:17px;letter-spacing:.42em;color:var(--gold);
  text-shadow:0 0 18px rgba(201,169,110,.35)}
.brand .tag{font-size:10px;letter-spacing:.3em;text-transform:uppercase;color:var(--dim)}
.controls{display:flex;gap:14px;flex-wrap:wrap;align-items:center}
.seg{display:flex;border:1px solid var(--edge);border-radius:999px;padding:3px;background:var(--panel2)}
.seg button{all:unset;cursor:pointer;font-family:var(--sans);font-size:10.5px;letter-spacing:.18em;text-transform:uppercase;
  color:var(--dim);padding:7px 13px;border-radius:999px;transition:all .25s}
.seg button[aria-pressed="true"]{background:linear-gradient(180deg,#1d1a14,#14120e);color:var(--gold);box-shadow:inset 0 0 0 1px rgba(201,169,110,.45),0 0 14px rgba(201,169,110,.18)}
.seg button:focus-visible,.chip:focus-visible,th:focus-visible{outline:1px solid var(--gold);outline-offset:2px}
.seglabel{font-size:9.5px;letter-spacing:.2em;text-transform:uppercase;color:var(--faint);margin-right:6px}
main{position:relative;z-index:1;max-width:1320px;margin:0 auto;padding:22px 24px 40px}
.scope{font-size:12px;color:var(--dim);margin:0 0 18px;line-height:1.6}
.scope b{color:var(--silver);font-weight:500}
.kpis{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:14px;margin-bottom:16px}
.card{background:linear-gradient(180deg,rgba(255,255,255,.022),rgba(255,255,255,0) 40%),var(--panel);border:1px solid var(--edge);
  border-radius:14px;box-shadow:0 1px 0 rgba(255,255,255,.03) inset,0 20px 40px -24px rgba(0,0,0,.9);padding:18px 18px 14px;
  opacity:0;transform:translateY(14px);transition:opacity .7s ease,transform .7s cubic-bezier(.2,.7,.2,1)}
.card.in{opacity:1;transform:none}
.kpi .value{font-family:var(--mono);font-size:30px;font-weight:500;color:var(--silver);margin:10px 0 4px;letter-spacing:-.01em}
.kpi .cmp{font-family:var(--mono);font-size:11.5px;color:var(--dim)}
.badge{display:inline-flex;align-items:center;gap:6px;font-family:var(--sans);font-size:9.5px;letter-spacing:.2em;text-transform:uppercase;
  padding:4px 8px;border-radius:999px;margin-top:9px;font-weight:600}
.badge.beat{color:#cfe3fb;background:rgba(51,140,237,.14);box-shadow:inset 0 0 0 1px rgba(51,140,237,.5)}
.badge.lose{color:#f7d0d0;background:rgba(235,98,99,.12);box-shadow:inset 0 0 0 1px rgba(235,98,99,.5)}
.badge.na{color:var(--dim);background:rgba(255,255,255,.04);box-shadow:inset 0 0 0 1px var(--edge)}
.spark{display:block;width:100%;height:42px;margin-top:10px}
.grid2{display:grid;grid-template-columns:minmax(0,1.15fr) minmax(0,.85fr);gap:16px;margin-top:16px}
.cardhead{display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap;margin-bottom:6px}
.cardhead h2{margin:0;font-size:12px;letter-spacing:.26em;text-transform:uppercase;font-weight:600;color:var(--silver)}
.cardhead p{margin:5px 0 0;font-size:11.5px;color:var(--dim);line-height:1.5;max-width:720px}
.mt{margin-top:16px}
.chips{display:flex;gap:8px;flex-wrap:wrap}
.chip{cursor:pointer;display:inline-flex;align-items:center;gap:8px;font-size:10px;letter-spacing:.16em;text-transform:uppercase;color:var(--dim);
  border:1px solid var(--edge);border-radius:999px;padding:6px 11px;background:var(--panel2);user-select:none;transition:all .2s}
.chip .sw{width:18px;height:0;border-top:2px solid currentColor}
.chip[aria-pressed="false"]{opacity:.38}
.chip[aria-pressed="true"]{color:var(--silver)}
.plot{width:100%}
.tablewrap{overflow-x:auto;margin-top:8px;border-radius:10px;border:1px solid var(--edge)}
table{border-collapse:collapse;width:100%;min-width:980px;font-size:12px}
th,td{padding:9px 10px;text-align:right;border-bottom:1px solid #1b1b1b;white-space:nowrap}
th{position:sticky;top:0;background:#0f0f0f;font-family:var(--sans);font-size:9.5px;letter-spacing:.18em;text-transform:uppercase;color:var(--dim);
  cursor:pointer;font-weight:500}
th.grp{cursor:default;text-align:center;color:var(--gold);border-bottom:1px solid rgba(201,169,110,.35)}
th:first-child,td:first-child{text-align:left;position:sticky;left:0;background:#0f0f0f;z-index:1}
td{font-family:var(--mono);font-variant-numeric:tabular-nums;color:var(--silver)}
td:first-child{font-family:var(--sans);font-size:12px;letter-spacing:.04em}
tr.combined td:first-child{color:var(--gold)}
tr.bench td{color:var(--dim)} tr.bench td:first-child{font-style:italic}
tr:hover td{background:rgba(201,169,110,.045)}
td.better{background:rgba(51,140,237,.12);color:#d9e9fb} td.worse{background:rgba(235,98,99,.10);color:#f3d6d6}
.sep{border-left:1px solid rgba(201,169,110,.25)}
th .arrow{color:var(--gold);margin-left:4px}
select{background:var(--panel2);color:var(--silver);border:1px solid var(--edge);border-radius:8px;padding:7px 10px;font-family:var(--mono);font-size:12px}
.note{font-size:11px;color:var(--dim);margin-top:8px;line-height:1.55}
.trips{display:flex;gap:8px;flex-wrap:wrap;margin-top:8px}
.trip{font-family:var(--mono);font-size:10.5px;color:var(--silver);border:1px dashed #3a3a3a;border-radius:6px;padding:4px 7px}
footer{position:relative;z-index:1;border-top:1px solid var(--edge);margin-top:10px}
.fwrap{max-width:1320px;margin:0 auto;padding:22px 24px 34px;display:flex;flex-direction:column;gap:10px}
.disc{font-size:11.5px;color:var(--silver);line-height:1.6;border-left:2px solid var(--gold);padding-left:12px}
.meta{font-family:var(--mono);font-size:10.5px;color:var(--faint);line-height:1.7;overflow-wrap:anywhere}
@media (max-width: 980px){ .grid2{grid-template-columns:minmax(0,1fr)} .kpis{grid-template-columns:repeat(2,minmax(0,1fr))} }
@media (max-width: 560px){
  .hwrap{padding:10px 16px;gap:10px} main{padding:16px 16px 28px} .fwrap{padding:18px 16px 26px}
  .brand h1{font-size:14px;letter-spacing:.32em} .kpi .value{font-size:22px} .card{padding:14px 12px 10px;border-radius:12px}
  .kpis{gap:10px} .seg button{padding:6px 9px;font-size:9.5px;letter-spacing:.12em} .seglabel{display:none}
}
@media (prefers-reduced-motion: reduce){ .card{transition:none;opacity:1;transform:none} }
</style>
</head>
<body>
<header><div class="hwrap">
  <div class="brand"><h1>ONYX MERIDIAN</h1><div class="tag">Precision Beyond Prediction · AI Trading Solutions</div></div>
  <div class="controls">
    <div class="seg" role="group" aria-label="Period"><span class="seglabel" style="align-self:center;padding-left:8px">Period</span>
      <button data-split="development" aria-pressed="true">In-sample</button><button data-split="validation" aria-pressed="false">Validation</button></div>
    <div class="seg" role="group" aria-label="Drawdown breaker"><span class="seglabel" style="align-self:center;padding-left:8px">Breaker</span>
      <button data-breaker="on" aria-pressed="true">On</button><button data-breaker="off" aria-pressed="false">Off</button><button data-breaker="both" aria-pressed="false">Both</button></div>
  </div>
</div></header>
<main>
  <p class="scope" id="scope"></p>
  <section class="kpis" id="kpis"></section>

  <section class="card" id="heroCard">
    <div class="cardhead"><div><h2>Equity curve</h2><p id="heroSub"></p></div><div class="chips" id="chips"></div></div>
    <div id="hero" class="plot"></div>
  </section>

  <section class="card mt">
    <div class="cardhead"><div><h2>Strategy scorecard</h2><p>Every system on its own and the combined system, in-sample (development) and validation side by side, after costs. Click a column to sort. Cells are tinted <span style="color:#9cc6f5">blue ▲</span> when better than buy-and-hold GOOG in that period and <span style="color:#f3a5a5">red ▼</span> when worse.</p></div></div>
    <div class="tablewrap"><table id="score"></table></div>
  </section>

  <section class="card mt">
    <div class="cardhead"><div><h2>Underwater</h2><p id="uwSub"></p></div></div>
    <div id="underwater" class="plot"></div>
    <div class="trips" id="trips"></div>
  </section>

  <div class="grid2">
    <section class="card"><div class="cardhead"><div><h2>Monthly returns</h2><p>Combined system. Black = worst month, gold = best. Every cell shows its value.</p></div></div><div id="heat" class="plot"></div></section>
    <section class="card"><div class="cardhead"><div><h2>Regimes</h2><p>Annualised return by market regime, labelled at the previous close. Bull/bear: SPY vs its 200-day average. Volatility: GOOG 21-day volatility vs its median to date.</p></div></div><div id="regime" class="plot"></div></section>
  </div>

  <div class="grid2">
    <section class="card"><div class="cardhead"><div><h2>Random-entry baseline</h2><p id="randSub"></p></div><select id="randSel" aria-label="System"></select></div><div id="rand" class="plot"></div></section>
    <section class="card"><div class="cardhead"><div><h2>Robustness</h2><p id="robSub"></p></div></div><div id="rob" class="plot"></div></section>
  </div>
  <section class="card mt" id="p5card" style="display:none">
    <div class="cardhead"><div><h2>Multi-ticker robustness · Phase 5</h2><p id="p5sub"></p></div></div>
    <div class="tablewrap"><table id="p5sum" style="min-width:760px"></table></div>
    <div class="cardhead" style="margin-top:18px"><div><h2 style="font-size:11px">Excess return vs buy-and-hold, every ticker × system</h2><p id="p5heatSub"></p></div></div>
    <div style="overflow-x:auto"><div id="p5heat" class="plot" style="min-width:760px"></div></div>
    <p class="note" id="p5note"></p>
  </section>
</main>
<footer><div class="fwrap"><div class="disc">__DISCLAIMER__</div><div class="meta" id="meta"></div></div></footer>
<script>__PLOTLY__</script>
<script>
const D = __DATA__;
const PCTNOTE = __PCTNOTE__;
const C = {gold:"#C9A96E", gold2:"#E3C892", silver:"#C9CDD2", dim:"#8B9096", faint:"#5A5F66", grid:"#1c1c1c", edge:"#262626",
  GOOG:"#338ced", SPY:"#0aac23", QQQ:"#e24d8b", better:"#338ced", worse:"#eb6263"};
const MONO = '"JetBrains Mono",ui-monospace,Menlo,Consolas,monospace';
const S = {split:"development", breaker:"on", show:{combined:true, GOOG:true, SPY:true, QQQ:true}, rand:"combined"};
const LABEL = {combined:"Combined system", ma_crossover:"MA crossover 50/200", ma_crossover_fast:"MA crossover 20/50 (variant)",
  rsi:"RSI", macd:"MACD", bollinger:"Bollinger", zscore_mean_reversion:"Z-score reversion", momentum:"Momentum 12-1",
  breakout:"Breakout", volume:"Volume spike", trend_following:"Trend following", vwap:"VWAP (daily approx.)",
  buy_and_hold_GOOG:"Buy & hold GOOG", buy_and_hold_SPY:"Buy & hold SPY", buy_and_hold_QQQ:"Buy & hold QQQ", decision_policy:"Decision policy"};
const SHORT = {ma_crossover:"MA 50/200", ma_crossover_fast:"MA 20/50 var.", rsi:"RSI", macd:"MACD", bollinger:"Bollinger",
  zscore_mean_reversion:"Z-score", momentum:"Momentum", breakout:"Breakout", volume:"Volume", trend_following:"Trend",
  vwap:"VWAP approx.", decision_policy:"Policy"};
__FMT__
const pct = (v,d=1) => fmtPct(v, d);
const pct0 = v => fmtPct(v, 0, false);
const f2 = v => v==null ? "n/a" : pyFixed(v, 2);
const isPhone = () => window.innerWidth < 560;
const cfg = {responsive:true, displaylogo:false, displayModeBar:false};
const heroCfg = {responsive:true, displaylogo:false, displayModeBar:"hover", modeBarButtonsToRemove:["select2d","lasso2d","autoScale2d","toggleSpikelines"]};
const base = () => ({paper_bgcolor:"rgba(0,0,0,0)", plot_bgcolor:"rgba(0,0,0,0)", font:{family:MONO, color:C.silver, size: isPhone()?10:11},
  margin:{l: isPhone()?44:58, r:14, t:10, b: isPhone()?36:40}, hoverlabel:{bgcolor:"#0d0d0d", bordercolor:C.gold, font:{family:MONO, color:C.silver, size:11}},
  xaxis:{gridcolor:C.grid, zeroline:false, linecolor:C.edge, tickfont:{color:C.dim}},
  yaxis:{gridcolor:C.grid, zeroline:false, linecolor:C.edge, tickfont:{color:C.dim}},
  transition:{duration:450, easing:"cubic-in-out"}, showlegend:false});
const split = () => D[S.split];
function money(v){ return v >= 1e6 ? "$" + pyFixed(v/1e6, v%1e6?1:0) + "M" : "$" + pyFixed(v/1e3, 0) + "K"; }
function logTicks(lo, hi, phone){
  const steps = phone ? [1, 3] : [1, 2, 5], out = [];
  for (let e = Math.floor(Math.log10(lo)) - 1; e <= Math.ceil(Math.log10(hi)); e++)
    steps.forEach(st => { const v = st * Math.pow(10, e); if (v >= lo*0.9 && v <= hi*1.1) out.push(v); });
  return out;
}
const ord = n => { const k = Number(pyFixed(n, 0)), s = ["th","st","nd","rd"], v = k % 100; return k + (s[(v-20)%10] || s[v] || s[0]); };
const SYS = D.systems.filter(n => D.development.metrics[n + "|on"] && D.validation.metrics[n + "|on"]);
const mkey = name => name + "|" + (S.breaker==="off" ? "off" : "on");

function scope(){
  const s = split(), other = S.split==="development" ? "validation" : "development";
  document.getElementById("scope").innerHTML = `<b>GOOG · ${S.split==="development"?"In-sample (development)":"Validation"} · ${s.start} → ${s.end}</b> · $100K start · fills at the next open · costs ${D.meta.costs.commission_bps} bp commission + ${D.meta.costs.spread_bps_per_side} bp spread + ${D.meta.costs.slippage_bps} bp slippage per side · idle cash earns T-bills. Parameters were fixed before these results. <b>The locked out-of-sample test has not been run.</b><br><span style="color:var(--gold)">Breaker OFF = signal quality.</span> The 25% drawdown breaker stays tripped for the rest of a backtest (client decision, unchanged), so breaker-ON results mostly show when it tripped; judge the signals on breaker OFF.`;
}

function spark(values, color, area){
  const v = values.filter(x => x!=null);
  if (v.length < 2) return '<svg class="spark"></svg>';
  const w=260, h=42, mn=Math.min(...v), mx=Math.max(...v), r=(mx-mn)||1;
  const pts = v.map((y,i)=>[(i/(v.length-1))*w, h-2-((y-mn)/r)*(h-4)]);
  const d = pts.map((p,i)=>(i?"L":"M")+p[0].toFixed(1)+","+p[1].toFixed(1)).join("");
  const fill = area ? `<path d="${d}L${w},${h}L0,${h}Z" fill="${color}" opacity=".10"/>` : "";
  return `<svg class="spark" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true">${fill}<path d="${d}" fill="none" stroke="${color}" stroke-width="1.6" vector-effect="non-scaling-stroke" style="filter:drop-shadow(0 0 4px rgba(201,169,110,.45))"/></svg>`;
}

function kpis(){
  const s = split(), m = s.metrics[mkey("combined")], b = s.metrics.buy_and_hold_GOOG;
  const sp = s.spark[S.breaker==="off" ? "combined_off" : "combined_on"];
  const tiles = [
    {k:"Total return", v:pct(m.total_return), bv:pct(b.total_return), beat: m.total_return > b.total_return, sp: sp.equity},
    {k:"Sharpe ratio", v:f2(m.sharpe), bv:f2(b.sharpe), beat: (m.sharpe??-9) > (b.sharpe??-9), sp: sp.sharpe},
    {k:"Max drawdown", v:pct(m.max_drawdown), bv:pct(b.max_drawdown), beat: m.max_drawdown > b.max_drawdown, sp: sp.drawdown, area:true},
    {k:"Win rate", v:pct0(m.win_rate), bv:pct0(b.win_rate) + " (1 trade)", beat: (m.win_rate??-1) > (b.win_rate??-1), sp: sp.win_rate,
     note:`${m.n_trades} closed trades`},
  ];
  document.getElementById("kpis").innerHTML = tiles.map(t => `
    <div class="card kpi in"><div class="label">${t.k}</div><div class="value">${t.v}</div>
      <div class="cmp">Buy &amp; hold GOOG ${t.bv}${t.note? " · " + t.note : ""}</div>
      <span class="badge ${t.beat?"beat":"lose"}">${t.beat?"▲ Beats":"▼ Trails"} B&amp;H</span>
      ${spark(t.sp, C.gold, t.area)}</div>`).join("");
}

function chips(){
  const items = [["combined","Combined",C.gold,"solid"],["GOOG","B&H GOOG",C.GOOG,"solid"],["SPY","B&H SPY",C.SPY,"dashed"],["QQQ","B&H QQQ",C.QQQ,"dotted"]];
  document.getElementById("chips").innerHTML = items.map(([k,l,c,st]) =>
    `<span class="chip" role="button" tabindex="0" aria-pressed="${S.show[k]}" data-series="${k}" style="color:${c}"><span class="sw" style="border-top-style:${st}"></span><span style="color:var(--silver)">${l}</span></span>`).join("");
  document.querySelectorAll(".chip").forEach(el => {
    const go = () => { S.show[el.dataset.series] = !S.show[el.dataset.series]; chips(); hero(); };
    el.onclick = go; el.onkeydown = e => { if (e.key==="Enter"||e.key===" "){ e.preventDefault(); go(); } };
  });
}

function hero(){
  const s = split(), x = s.dates, cv = s.curves, ph = isPhone();
  const t = [];
  const line = (y, name, color, dash, width, visible, extra={}) => t.push(Object.assign({x, y, name, type:"scatter", mode:"lines",
     line:{color, width, dash}, visible: visible ? true : false, hovertemplate:"%{y:$,.0f}<extra>" + name + "</extra>"}, extra));
  const showOn = S.show.combined && S.breaker!=="off", showOff = S.show.combined && S.breaker!=="on";
  line(cv.buy_and_hold_QQQ, "B&H QQQ", C.QQQ, "dot", 1.4, S.show.QQQ);
  line(cv.buy_and_hold_SPY, "B&H SPY", C.SPY, "dash", 1.4, S.show.SPY);
  line(cv.buy_and_hold_GOOG, "B&H GOOG", C.GOOG, "solid", 1.5, S.show.GOOG);
  line(cv.combined_off, "Combined · breaker off", C.gold, "dash", 1.6, showOff);
  line(cv.combined_on, "glow", C.gold, "solid", 9, showOn, {opacity:.10, hoverinfo:"skip", hovertemplate:null});
  line(cv.combined_on, "Combined · breaker on", C.gold, "solid", 2.6, showOn);
  const L = base();
  L.hovermode = "x unified";
  L.xaxis = Object.assign(L.xaxis, {showspikes:true, spikemode:"across", spikecolor:C.gold, spikethickness:1, spikedash:"dot",
     rangeslider:{visible:true, bgcolor:"#0d0d0d", bordercolor:C.edge, thickness: ph?0.09:0.07}, type:"date"});
  const allv = Object.values(cv).flat().filter(v=>v>0), tv = logTicks(Math.min(...allv), Math.max(...allv), ph);
  L.yaxis = Object.assign(L.yaxis, {type:"log", tickvals:tv, ticktext:tv.map(money), showspikes:true, spikecolor:C.faint, spikethickness:1, spikedash:"dot", spikemode:"across"});
  L.height = ph ? 380 : 500;
  L.margin.r = ph ? 14 : 150;
  const ann = [];
  if (!ph) {
    const ends = [];
    if (S.show.GOOG) ends.push(["B&H GOOG", cv.buy_and_hold_GOOG, C.GOOG]);
    if (S.show.SPY) ends.push(["B&H SPY", cv.buy_and_hold_SPY, C.SPY]);
    if (S.show.QQQ) ends.push(["B&H QQQ", cv.buy_and_hold_QQQ, C.QQQ]);
    if (showOn) ends.push(["COMBINED", cv.combined_on, C.gold]);
    if (showOff) ends.push(["COMB. OFF", cv.combined_off, C.gold]);
    const all = Object.values(cv).flat().filter(v=>v>0), lo = Math.log10(Math.min(...all)), hi = Math.log10(Math.max(...all)), gap=(hi-lo)*0.055;
    ends.sort((a,b)=>a[1][a[1].length-1]-b[1][b[1].length-1]);
    let prev = -1e9;
    ends.forEach(([n, arr, c]) => { const v = arr[arr.length-1]; let y = Math.max(Math.log10(v), prev+gap); prev = y;
      ann.push({x:1, xref:"paper", y, yref:"y", text:`${n}  ${money(v)}`, showarrow:false, xanchor:"left", xshift:8,
        font:{family:MONO, size:10.5, color:c}}); });
  }
  L.annotations = ann;
  Plotly.react("hero", t, L, isPhone() ? cfg : heroCfg);
  const m = s.metrics;
  document.getElementById("heroSub").textContent = `Combined system vs buy-and-hold. Log scale. Drag the slider to zoom; hover for a unified readout. Final: combined ${pct(m["combined|on"].total_return)} (breaker on) / ${pct(m["combined|off"].total_return)} (off) · GOOG ${pct(m.buy_and_hold_GOOG.total_return)} · SPY ${pct(m.buy_and_hold_SPY.total_return)} · QQQ ${pct(m.buy_and_hold_QQQ.total_return)}.`;
}

let sortState = {col:null, dir:-1};
function scorecard(){
  const cols = [["total_return","Total",pct,1],["cagr","CAGR",pct,1],["sharpe","Sharpe",f2,1],["max_drawdown","Max DD",pct,1],["n_trades","Trades",v=>v==null?"n/a":v,0],["exposure","Expo",pct0,0]];
  const splits = [["development","In-sample (development)"],["validation","Validation"]];
  const bk = S.breaker==="off" ? "off" : "on";
  let rows = SYS.map(n => ({name:n, cells: splits.map(([sp]) => D[sp].metrics[n + "|" + bk])}));
  if (sortState.col){ const [sp, c] = sortState.col.split(":"); const i = sp==="development"?0:1;
    rows.sort((a,b) => ((a.cells[i][c]??-1e9) - (b.cells[i][c]??-1e9)) * sortState.dir); }
  const bench = ["buy_and_hold_GOOG","buy_and_hold_SPY","buy_and_hold_QQQ"].map(n => ({name:n, bench:true, cells: splits.map(([sp]) => D[sp].metrics[n])}));
  const arrow = key => sortState.col===key ? `<span class="arrow">${sortState.dir<0?"▼":"▲"}</span>` : "";
  let h = `<thead><tr><th rowspan="2" tabindex="0">System</th>` + splits.map(([sp,l]) => `<th class="grp sep" colspan="${cols.length+1}">${l}</th>`).join("") + `</tr><tr>`;
  splits.forEach(([sp]) => { cols.forEach(([c,l],i) => h += `<th tabindex="0" data-sort="${sp}:${c}" class="${i===0?"sep":""}">${l}${arrow(sp+":"+c)}</th>`); h += `<th>vs B&amp;H</th>`; });
  h += `</tr></thead><tbody>`;
  [...rows, ...bench].forEach(r => {
    h += `<tr class="${r.name==="combined"?"combined":""} ${r.bench?"bench":""}"><td>${LABEL[r.name]||r.name}</td>`;
    splits.forEach(([sp], i) => {
      const m = r.cells[i], b = D[sp].metrics.buy_and_hold_GOOG;
      cols.forEach(([c,l,fmt,cmp], j) => {
        let cls = j===0 ? "sep" : "";
        if (!r.bench && cmp && m[c]!=null && b[c]!=null){ const better = m[c] > b[c]; cls += better ? " better" : " worse"; }
        const glyph = (!r.bench && cmp && m[c]!=null && b[c]!=null) ? (m[c] > b[c] ? " ▲" : " ▼") : "";
        h += `<td class="${cls}">${fmt(m[c])}${glyph}</td>`;
      });
      const beat = !r.bench && m.total_return > b.total_return;
      h += `<td>${r.bench ? "—" : (beat ? "BEATS" : "trails")}</td>`;
    });
    h += `</tr>`;
  });
  const tbl = document.getElementById("score"); tbl.innerHTML = h + "</tbody>";
  tbl.querySelectorAll("th[data-sort]").forEach(th => { const go = () => { const k = th.dataset.sort;
      sortState = {col:k, dir: sortState.col===k ? -sortState.dir : -1}; scorecard(); };
    th.onclick = go; th.onkeydown = e => { if (e.key==="Enter"){ go(); } }; });
}

function underwater(){
  const s = split(), x = s.dates, ph = isPhone(), runs = S.breaker==="both" ? ["on","off"] : [S.breaker];
  const t = [{x, y:s.drawdown.buy_and_hold_GOOG, name:"B&H GOOG", type:"scatter", mode:"lines", line:{color:C.GOOG, width:1.3}, hovertemplate:"%{y:.1%}<extra>B&H GOOG</extra>"}];
  runs.forEach(r => t.push({x, y:s.drawdown["combined_"+r], name:"Combined · breaker "+r, type:"scatter", mode:"lines",
     fill: r==="on" ? "tozeroy" : "none", fillcolor:"rgba(201,169,110,.13)", line:{color:C.gold, width: r==="on"?2:1.4, dash: r==="on"?"solid":"dash"},
     hovertemplate:"%{y:.1%}<extra>Combined · breaker "+r+"</extra>"}));
  const L = base(); L.hovermode = "x unified"; L.height = ph ? 300 : 340;
  L.yaxis = Object.assign(L.yaxis, {tickformat:".0%"}); L.xaxis.type = "date";
  const shapes = [], ann = [];
  const eps = s.episodes["combined_" + (S.breaker==="off"?"off":"on")];
  eps.forEach((e,i) => { shapes.push({type:"rect", xref:"x", yref:"paper", x0:e.start, x1:e.end, y0:0, y1:1, fillcolor:"rgba(201,205,210,.05)", line:{width:0}, layer:"below"});
    ann.push({x:e.trough, y:e.depth, xref:"x", yref:"y", text:`#${i+1} ${pct(e.depth)}`, showarrow:true, arrowcolor:C.faint, arrowwidth:1, ax:0, ay:-22,
       font:{family:MONO, size:10, color:C.silver}, bgcolor:"rgba(10,10,10,.75)"}); });
  const trips = S.breaker!=="off" ? (s.breaker_trips.combined || []) : [];
  trips.forEach(d => { shapes.push({type:"line", xref:"x", yref:"paper", x0:d, x1:d, y0:0, y1:1, line:{color:C.silver, width:1, dash:"dot"}});
    ann.push({x:d, y:1, xref:"x", yref:"paper", text:"BREAKER " + d, showarrow:false, yanchor:"bottom", xanchor:"left", xshift:4, font:{family:MONO, size:10, color:C.silver}}); });
  L.shapes = shapes; L.annotations = ann; L.margin.t = 22;
  Plotly.react("underwater", t, L, cfg);
  const m = s.metrics;
  document.getElementById("uwSub").textContent = `Equity below its running peak. Shaded: the three deepest drawdown episodes of the combined system (peak → recovery). Dotted lines: drawdown-breaker trips. Max drawdown: combined ${pct(m["combined|on"].max_drawdown)} (on) / ${pct(m["combined|off"].max_drawdown)} (off) · B&H GOOG ${pct(m.buy_and_hold_GOOG.max_drawdown)}.`;
  const others = Object.entries(s.breaker_trips).filter(([n]) => n!=="combined");
  document.getElementById("trips").innerHTML = (trips.length ? "" : `<span class="trip">Combined system: breaker did not trip in this period</span>`) +
     others.map(([n, ds]) => `<span class="trip">${LABEL[n]||n}: breaker tripped ${ds.join(", ")}</span>`).join("");
}

function heat(){
  const s = split(), rows = s.monthly[S.breaker==="off" ? "combined_off" : "combined_on"];
  const years = [...new Set(rows.map(r=>r.y))].sort(), z = years.map(()=>Array(12).fill(null));
  rows.forEach(r => z[years.indexOf(r.y)][r.m-1] = r.r);
  const lim = Math.max(...rows.map(r=>Math.abs(r.r))) || 0.01, ph = isPhone();
  const txt = z.map(row => row.map(v => v==null ? "" : fmtPct(v, ph?0:1).slice(0, -1)));
  const L = base(); L.height = Math.max(260, years.length * (ph?20:24) + 70); L.margin = {l:46, r:10, t:8, b:30};
  L.xaxis = Object.assign(L.xaxis, {side:"top", tickfont:{color:C.dim, size: ph?8:10}, showgrid:false});
  L.yaxis = Object.assign(L.yaxis, {autorange:"reversed", tickfont:{color:C.dim}, showgrid:false, dtick:1});
  Plotly.react("heat", [{type:"heatmap", z, x:["JAN","FEB","MAR","APR","MAY","JUN","JUL","AUG","SEP","OCT","NOV","DEC"], y:years,
    zmin:-lim, zmax:lim, xgap:2, ygap:2, text:txt, texttemplate:"%{text}", textfont:{family:MONO, size: ph?7:9},
    colorscale:[[0,"#000000"],[0.35,"#1b1710"],[0.5,"#3a3122"],[0.7,"#7d6640"],[0.88,"#C9A96E"],[1,"#E3C892"]],
    showscale:false, hovertemplate:"%{y} %{x}: %{z:+.2%}<extra></extra>"}], L, cfg);
}

function regime(){
  const s = split(), ph = isPhone();
  const cats = [["trend","bull","Bull"],["trend","bear","Bear"],["volatility","low_vol","Low vol"],["volatility","high_vol","High vol"]];
  const val = (name, k, lab) => { const r = (s.regimes[name][k]||[]).find(x => x.regime===lab); return r ? r.ann_return : null; };
  const mk = (name, label, color) => ({type:"bar", name:label, x:cats.map(c=>c[2]), y:cats.map(c=>val(name,c[0],c[1])), marker:{color, line:{width:0}},
    text:cats.map(c=>pct(val(name,c[0],c[1]),0)), textposition:"outside", textfont:{family:MONO, size: ph?9:10, color:C.silver}, cliponaxis:false,
    hovertemplate:"%{x}: %{y:+.1%}<extra>"+label+"</extra>"});
  const L = base(); L.barmode = "group"; L.bargap = 0.35; L.bargroupgap = 0.12; L.height = ph ? 300 : 340; L.showlegend = true;
  L.legend = {orientation:"h", x:0, y:1.12, font:{family:MONO, size:10, color:C.silver}};
  L.yaxis = Object.assign(L.yaxis, {tickformat:".0%", zeroline:true, zerolinecolor:"#333"}); L.margin.t = 34;
  Plotly.react("regime", [mk("combined","Combined (breaker on)",C.gold), mk("buy_and_hold_GOOG","B&H GOOG",C.GOOG)], L, cfg);
}

function randomPanel(){
  const sel = document.getElementById("randSel");
  if (!sel.options.length){ sel.innerHTML = SYS.map(n => `<option value="${n}">${LABEL[n]||n}</option>`).join(""); sel.onchange = () => { S.rand = sel.value; randomPanel(); }; }
  sel.value = S.rand;
  const r = split().random[S.rand], ph = isPhone();
  const sub = document.getElementById("randSub");
  Plotly.purge("rand"); document.getElementById("rand").innerHTML = "";
  if (!r || !r.dist || !r.dist.length){ document.getElementById("rand").innerHTML = '<p class="note">No trades in this period, so there is no random baseline to compare against.</p>';
    sub.textContent = "Same number and lengths of trades as the system, placed at random, through the same costs and risk engine."; return; }
  const L = base(); L.height = ph ? 300 : 340; L.bargap = 0.04; L.margin.t = 30;
  const right = r.strategy_total_return >= r.tr_50;
  L.xaxis = Object.assign(L.xaxis, {tickformat:"+.0%", title:{text:"Total return of random-entry runs", font:{size:10, color:C.dim}}});
  L.yaxis.title = {text:"Runs", font:{size:10, color:C.dim}};
  L.shapes = [{type:"line", x0:r.strategy_total_return, x1:r.strategy_total_return, y0:0, y1:1, yref:"paper", line:{color:C.gold, width:2.5}},
              {type:"line", x0:r.tr_50, x1:r.tr_50, y0:0, y1:1, yref:"paper", line:{color:C.dim, width:1, dash:"dash"}}];
  L.annotations = [{x:0, xref:"paper", y:1, yref:"paper", yanchor:"bottom", text:`<b>${(LABEL[S.rand]||S.rand).toUpperCase()} ${pct(r.strategy_total_return)} · ${r.pct_na ? "PERCENTILE n/a (too few trades)" : "PERCENTILE " + fmtPctl(r.pct_total_return, 1)}</b>`,
      showarrow:false, font:{family:MONO, size: ph?9.5:10.5, color:C.gold}, xanchor:"left"},
    {x:r.tr_50, y:0.9, yref:"paper", text:"median " + pct(r.tr_50), showarrow:false, font:{family:MONO, size:9.5, color:C.dim},
     xanchor: right ? "right" : "left", xshift: right ? -6 : 6, bgcolor:"rgba(10,10,10,.8)"}];
  Plotly.newPlot("rand", [{type:"histogram", x:r.dist, nbinsx: ph?28:45, marker:{color:"rgba(201,205,210,.35)", line:{color:"rgba(201,205,210,.6)", width:0.5}},
     hovertemplate:"%{x}<br>%{y} runs<extra></extra>"}], L, cfg);
  sub.textContent = `${r.n_seeds.toLocaleString()} random runs with the same ${r.strategy_trades} trade lengths, same costs and risk engine. Gold line: the system. Percentile = share of random runs it beat (50 = no better than luck). ${r.pct_na ? `Only ${r.strategy_trades} trade${r.strategy_trades===1?"":"s"}: ${PCTNOTE}` : `Sharpe percentile: ${fmtPctl(r.pct_sharpe, 1)}.`}`;
}

function robustness(){
  const rows = D.robustness, ph = isPhone();
  const groups = {}; rows.forEach(r => { const k = (SHORT[r.target]||r.target) + " → " + (r.system==="combined" ? "combined" : "itself"); (groups[k] = groups[k] || []).push(r); });
  const keys = Object.keys(groups);
  const y = keys, base_ = keys.map(k => groups[k][0].base_sharpe), mins = keys.map(k => Math.min(...groups[k].map(r => r.sharpe ?? 0))), maxs = keys.map(k => Math.max(...groups[k].map(r => r.sharpe ?? 0)));
  const worst = keys.map(k => { const g = groups[k].reduce((a,b) => (a.sharpe??9) < (b.sharpe??9) ? a : b); return `${g.param} ${g.change}`; });
  const best = keys.map(k => { const g = groups[k].reduce((a,b) => (a.sharpe??-9) > (b.sharpe??-9) ? a : b); return `${g.param} ${g.change}`; });
  const t = [];
  keys.forEach((k,i) => t.push({type:"scatter", mode:"lines", x:[mins[i], maxs[i]], y:[k,k], line:{color:"rgba(201,205,210,.45)", width:4}, hoverinfo:"skip", showlegend:false}));
  t.push({type:"scatter", mode:"markers", x:mins, y, name:"Worst perturbation", marker:{color:C.worse, size:7, symbol:"line-ns-open", line:{width:2, color:C.worse}},
          customdata:worst, hovertemplate:"Worst: %{x:.2f} (%{customdata})<extra></extra>"});
  t.push({type:"scatter", mode:"markers", x:maxs, y, name:"Best perturbation", marker:{color:C.better, size:7, symbol:"line-ns-open", line:{width:2, color:C.better}},
          customdata:best, hovertemplate:"Best: %{x:.2f} (%{customdata})<extra></extra>"});
  t.push({type:"scatter", mode:"markers", x:base_, y, name:"As configured", marker:{color:C.gold, size:10, symbol:"diamond", line:{color:"#0A0A0A", width:1}},
          hovertemplate:"As configured: %{x:.2f}<extra></extra>"});
  const L = base(); L.height = Math.max(340, keys.length * (ph?24:22) + 90); L.showlegend = true;
  L.legend = {orientation:"h", x:0, y:-0.12, yanchor:"top", font:{family:MONO, size:10, color:C.silver}};
  L.margin = {l: 10, r:14, t:8, b:80};
  L.yaxis = Object.assign(L.yaxis, {autorange:"reversed", tickfont:{size: ph?9:10, color:C.silver}, automargin:true});
  L.legend.y = -0.1;
  Plotly.react("rob", t, L, cfg);
  document.getElementById("robSub").textContent = `Horizontal axis: Sharpe ratio on development data. Each parameter moved one at a time to ×0.8, ×0.9, ×1.1 and ×1.2; policy numbers ±1 vote and ±0.1 strength. Reported, never adopted. ${rows.length} runs; ${D.robustness_skipped} invalid combinations skipped.`;
}

const P5SHORT = {ma_crossover:"MA50/200", ma_crossover_fast:"MA20/50*", rsi:"RSI", macd:"MACD", bollinger:"Boll",
  zscore_mean_reversion:"Z-score", momentum:"Mom", breakout:"Brkout", volume:"Volume", trend_following:"Trend", vwap:"VWAP**", combined:"COMBINED"};
function p5(){
  if (!D.phase5) return;
  document.getElementById("p5card").style.display = "";
  const P = D.phase5, n = P.meta.tickers.length, sys = Object.keys(P5SHORT);
  const mode = S.breaker==="on" ? "on" : "off";
  document.getElementById("p5sub").textContent = `The same frozen system on ${n} tickers (${P.meta.tickers.join(", ")}). Same windows as GOOG; no row after ${P.meta.last_row_read} read for any ticker. Cell: tickers beaten out of ${n} · median excess return vs that ticker's buy-and-hold · median random-entry percentile over tickers with at least 5 trades (n = how many, when fewer than all).`;
  const agg = (s, p, m) => P.aggregate.find(r => r.system===s && r.period===p && r.breaker===m);
  let h = `<thead><tr><th>System</th><th class="sep">Dev · breaker OFF</th><th>Dev · breaker ON</th><th class="sep">Val · breaker OFF</th><th>Val · breaker ON</th></tr></thead><tbody>`;
  sys.forEach(s => { h += `<tr class="${s==="combined"?"combined":""}"><td>${P5SHORT[s]}</td>`;
    [["development","off"],["development","on"],["validation","off"],["validation","on"]].forEach(([p,m],i) => { const a = agg(s,p,m);
      const cls = (i%2===0?"sep ":"") + (a.beat_bh_return > n/2 ? "better" : "worse");
      h += `<td class="${cls}">${a.beat_bh_return}/${n} · ${pct(a.median_excess_return,0)} · ${a.tickers_with_random ? "p" + fmtPctl(a.median_random_pct) + (a.tickers_with_random < n ? ` (n=${a.tickers_with_random})` : "") : "p n/a (too few trades)"}</td>`; });
    h += `</tr>`; });
  document.getElementById("p5sum").innerHTML = h + "</tbody>";
  const rows = P.results.filter(r => r.period===S.split), tick = rows.map(r => r.ticker);
  const z = rows.map(r => sys.map(s => r.systems[s+"|"+mode].total_return - r.buy_and_hold.total_return));
  const txt = rows.map(r => sys.map(s => { const m = r.systems[s+"|"+mode], e = m.total_return - r.buy_and_hold.total_return;
      return fmtPct(e, 0) + (m.pct_na==="too_few_trades" ? "<br>n/a (too few trades)" : m.pct_total_return==null ? "" : " p" + fmtPctl(m.pct_total_return)); }));
  const lim = Math.min(3, Math.max(...z.flat().map(Math.abs)));
  const L = base(); L.height = tick.length * 36 + 90; L.margin = {l:52, r:10, t:40, b:16};
  L.xaxis = Object.assign(L.xaxis, {side:"top", tickfont:{color:C.dim, size:9.5}, showgrid:false});
  L.yaxis = Object.assign(L.yaxis, {autorange:"reversed", tickfont:{color:C.silver, size:10}, showgrid:false});
  Plotly.react("p5heat", [{type:"heatmap", z, x:sys.map(s=>P5SHORT[s]), y:tick, zmid:0, zmin:-lim, zmax:lim, xgap:2, ygap:2,
     colorscale:[[0,"#eb6263"],[0.5,"#2a2a2a"],[1,"#338ced"]], text:txt, texttemplate:"%{text}", textfont:{family:MONO, size:8, color:"#e8e8e8"},
     customdata: rows.map(r => sys.map(() => r.buy_and_hold.total_return)), showscale:false,
     hovertemplate:"%{y} · %{x}<br>excess vs B&H: %{z:+.1%}<br>B&H total: %{customdata:+.1%}<extra></extra>"}], L, cfg);
  document.getElementById("p5heatSub").textContent = `${S.split==="development"?"In-sample (development)":"Validation"} · breaker ${mode.toUpperCase()} (use the header toggles). Blue = beat that ticker's buy-and-hold after costs, red = lost. "p" = random-entry percentile.`;
  document.getElementById("p5note").innerHTML = `<b>Too few trades:</b> ${PCTNOTE} <b>Survivorship bias:</b> the universe is today's large caps and ETFs, chosen in 2026; companies that failed or shrank are absent, which flatters buy-and-hold on these names. <b>Random-entry resolution:</b> ${P.meta.seeds} seeds per ticker × system × period × breaker mode (${P.meta.seeds >= 100 ? "about ±3–4 percentile points" : "very coarse"}); GOOG breaker-ON uses Phase 4's 1,000 seeds. VWAP** is a daily approximation excluded from headline results; MA20/50* does not vote. More comparisons mean more lucky cells — judge by counts and medians, never by the best cell.`;
}

function meta(){
  const f = D.meta.freeze || {};
  document.getElementById("meta").innerHTML = `Freeze ${f.frozen_at_utc||"n/a"} · config ${String(f.config_hash||"").slice(0,16)} · code ${String(f.code_hash||"").slice(0,16)} · ${D.meta.seeds} random seeds per system and period · ` +
    `${D.registry.distinct_strategy_parameter_sets} distinct strategy/parameter sets and ${D.registry.backtests_total.toLocaleString()} backtests run in total (more tests inflate the chance of a lucky result) · locked out-of-sample test: NOT RUN`;
}

function renderAll(){ scope(); kpis(); hero(); scorecard(); underwater(); heat(); regime(); randomPanel(); robustness(); p5(); }
document.querySelectorAll("[data-split]").forEach(b => b.onclick = () => { S.split = b.dataset.split;
  document.querySelectorAll("[data-split]").forEach(x => x.setAttribute("aria-pressed", x===b)); renderAll(); });
document.querySelectorAll("[data-breaker]").forEach(b => b.onclick = () => { S.breaker = b.dataset.breaker;
  document.querySelectorAll("[data-breaker]").forEach(x => x.setAttribute("aria-pressed", x===b)); renderAll(); });
chips(); renderAll(); meta();
const io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting){ e.target.classList.add("in"); io.unobserve(e.target); } }), {threshold:0.06});
document.querySelectorAll(".card").forEach((c,i) => { c.style.transitionDelay = (Math.min(i,6)*60) + "ms"; io.observe(c); });
let rt; window.addEventListener("resize", () => { clearTimeout(rt); rt = setTimeout(renderAll, 200); });
</script>
</body>
</html>
"""


def write_dashboard(bundle: dict[str, Any], path: Path) -> Path:
    """Render the dashboard HTML to ``path`` (self-contained, Plotly inline)."""
    html = (TEMPLATE.replace("__DATA__", json.dumps(bundle, separators=(",", ":")).replace("</", "<\\/"))
            .replace("__DISCLAIMER__", T.DISCLAIMER)
            .replace("__FMT__", JS_FORMAT)
            .replace("__PCTNOTE__", json.dumps(PCT_FOOTNOTE))
            .replace("__PLOTLY__", get_plotlyjs()))
    path.write_text(html, encoding="utf-8")
    return path
