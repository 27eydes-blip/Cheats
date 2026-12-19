// The before-and-after chart (owners' Clients page and the client login): the website score (each check) and the
// share of AI answers naming the client (each month), both out of 100 on one axis. Hover or focus a dot for its
// value; a plain table under the chart gives every number. No data from the page goes into innerHTML.
// The report's printed copy of this chart is made on the server (src/cc/progress-svg.js).

const NS = 'http://www.w3.org/2000/svg';
const SERIES = { site: { name: 'Website score', unit: '/100', color: '#257de0' }, ai: { name: 'AI answers naming them', unit: '%', color: '#f47230' } };
const fmt = (t) => new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
export const midMonth = (m) => { const [y, mo] = m.split('-').map(Number); return Date.UTC(y, mo - 1, 15, 12); };

function s(tag, attrs = {}, text) {
  const n = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
  if (text != null) n.textContent = text;
  return n;
}
function h(tag, cls, text) { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; }

// data: { site: [{ t, v }], ai: [{ t, v, label }] }, names: optional { ai: 'AI answers naming you' }
export function progressChart(data, names = {}) {
  const series = { site: (data.site || []).filter((p) => typeof p.v === 'number').sort((a, b) => a.t - b.t), ai: (data.ai || []).filter((p) => typeof p.v === 'number').sort((a, b) => a.t - b.t) };
  const label = (k) => names[k] || SERIES[k].name;
  const wrap = h('figure', 'pchart');
  const all = [...series.site, ...series.ai];
  if (!all.length) { wrap.append(h('p', 'muted small m-0', 'Nothing to chart yet. It fills in after the first website check or the first month of AI answers.')); return wrap; }
  // narrow screens get a narrower drawing, so the labels stay readable
  const W = Math.round(Math.max(340, Math.min(640, (window.innerWidth || 640) - 64))), H = W < 480 ? 220 : 230, L = 34, R = W < 480 ? 92 : 130, T = 14, B = 30;
  let t0 = Math.min(...all.map((p) => p.t)), t1 = Math.max(...all.map((p) => p.t));
  if (t1 - t0 < 20 * 86400e3) { t0 -= 10 * 86400e3; t1 += 10 * 86400e3; }
  const x = (t) => L + ((t - t0) / (t1 - t0)) * (W - L - R);
  const y = (v) => T + (1 - v / 100) * (H - T - B);
  const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, class: 'progress-svg', role: 'img', 'aria-label': `${label('site')} and ${label('ai')} over time. The table below lists every value.` });
  for (const v of [0, 25, 50, 75, 100]) {
    svg.append(s('line', { x1: L, x2: W - R, y1: y(v), y2: y(v), stroke: v === 0 ? '#b9c6d8' : '#e6edf6', 'stroke-width': 1 }));
    svg.append(s('text', { x: L - 6, y: y(v) + 4, 'text-anchor': 'end', 'font-size': 11, fill: '#55647d' }, String(v)));
  }
  (W < 480 ? [[t0, 'start'], [t1, 'end']] : [[t0, 'start'], [(t0 + t1) / 2, 'middle'], [t1, 'end']]).forEach(([t, a]) => svg.append(s('text', { x: x(t), y: H - 8, 'text-anchor': a, 'font-size': 11, fill: '#55647d' }, fmt(t))));
  const tip = h('div', 'progress-tip');
  tip.hidden = true;
  const show = (k, p, cx, cy) => {
    tip.textContent = `${label(k)}: ${p.v}${SERIES[k].unit} · ${p.label || fmt(p.t)}`;
    tip.hidden = false;
    const box = svg.getBoundingClientRect(), scale = box.width / W;
    tip.style.left = `${Math.min(box.width - 10, Math.max(10, cx * scale))}px`;
    tip.style.top = `${cy * scale}px`;
  };
  const hide = () => { tip.hidden = true; };
  const ends = [];
  for (const k of ['site', 'ai']) {
    const pts = series[k];
    if (!pts.length) continue;
    const c = SERIES[k].color;
    if (pts.length > 1) svg.append(s('path', { d: pts.map((p, i) => `${i ? 'L' : 'M'}${x(p.t).toFixed(1)},${y(p.v).toFixed(1)}`).join(' '), fill: 'none', stroke: c, 'stroke-width': 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }));
    for (const p of pts) {
      const cx = x(p.t), cy = y(p.v);
      const g = s('g', { tabindex: 0, class: 'progress-dot', 'aria-label': `${label(k)} ${p.v}${SERIES[k].unit}, ${p.label || fmt(p.t)}` });
      g.append(s('circle', { cx, cy, r: 12, fill: 'transparent' }), s('circle', { cx, cy, r: 4.5, fill: c, stroke: '#fff', 'stroke-width': 2 }));
      for (const ev of ['mouseenter', 'focus']) g.addEventListener(ev, () => show(k, p, cx, cy));
      for (const ev of ['mouseleave', 'blur']) g.addEventListener(ev, hide);
      svg.append(g);
    }
    const last = pts[pts.length - 1];
    ends.push({ k, yv: y(last.v), text: k === 'ai' ? `AI ${last.v}%` : `Website ${last.v}` });
  }
  if (ends.length === 2 && Math.abs(ends[0].yv - ends[1].yv) < 16) { const [a, b] = ends[0].yv <= ends[1].yv ? ends : [ends[1], ends[0]]; a.yv -= 8; b.yv += 8; }
  for (const e of ends) svg.append(s('text', { x: W - R + 10, y: e.yv + 4, 'font-size': 12, fill: '#1f2d44' }, e.text));
  const plot = h('div', 'progress-plot');
  plot.append(svg, tip);
  const legend = h('ul', 'progress-legend');
  for (const k of ['site', 'ai']) { const li = h('li'); const key = h('span', `key key-${k}`); li.append(key, label(k) + (k === 'site' ? ' (out of 100)' : ' (%)')); legend.append(li); }
  // every number, as a table (for screen readers, and for anyone who wants the exact values)
  const det = h('details', 'progress-table');
  det.append(h('summary', 'small', 'Show the numbers'));
  const tbl = h('table', 'tbl');
  const head = h('tr'); ['Date', 'What', 'Value'].forEach((t) => { const th = h('th', null, t); th.scope = 'col'; head.append(th); });
  const thead = h('thead'); thead.append(head);
  const tbody = h('tbody');
  for (const [k, p] of [...series.site.map((p) => ['site', p]), ...series.ai.map((p) => ['ai', p])].sort((a, b) => a[1].t - b[1].t)) {
    const tr = h('tr'); tr.append(h('td', null, p.label || fmt(p.t)), h('td', null, label(k)), h('td', null, `${p.v}${SERIES[k].unit}`)); tbody.append(tr);
  }
  tbl.append(thead, tbody);
  const tw = h('div', 'tbl-wrap'); tw.append(tbl);
  det.append(tw);
  wrap.append(legend, plot, det);
  return wrap;
}
