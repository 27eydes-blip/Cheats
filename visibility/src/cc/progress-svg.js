// The before-and-after chart for the monthly report (server-made SVG): the website score (each check) and the
// share of AI answers naming the client (each month), both out of 100 on one axis. The client login and the
// owners' page draw the same chart in the browser (public/cc/progress-chart.js), with hover.
import { escapeHtml as e } from '../http.js';

export const SERIES = { site: { name: 'Website score', color: '#257de0' }, ai: { name: 'AI answers naming you (%)', color: '#f47230' } };
const fmt = (t) => new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'America/New_York' });
// month "2026-12" -> the middle of that month, for placing a monthly number on a time axis
export const midMonth = (m) => { const [y, mo] = m.split('-').map(Number); return Date.UTC(y, mo - 1, 15, 12); };

// data: { site: [{ t, v }], ai: [{ t, v, label }] }. Returns '' when there is nothing to draw.
export function progressSvg(data, { width = 640, height = 230 } = {}) {
  const site = (data.site || []).filter((p) => typeof p.v === 'number');
  const ai = (data.ai || []).filter((p) => typeof p.v === 'number');
  const all = [...site, ...ai];
  if (!all.length) return '';
  const L = 40, R = 150, Tp = 14, B = 30;
  let t0 = Math.min(...all.map((p) => p.t)), t1 = Math.max(...all.map((p) => p.t));
  if (t1 - t0 < 20 * 86400e3) { t0 -= 10 * 86400e3; t1 += 10 * 86400e3; }
  const x = (t) => L + ((t - t0) / (t1 - t0)) * (width - L - R);
  const y = (v) => Tp + (1 - v / 100) * (height - Tp - B);
  const grid = [0, 25, 50, 75, 100].map((v) => `<line x1="${L}" x2="${width - R}" y1="${y(v)}" y2="${y(v)}" stroke="#dfe9f6" stroke-width="1"/><text x="${L - 6}" y="${y(v) + 4}" text-anchor="end" font-size="11" fill="#55647d">${v}</text>`).join('');
  const ticks = [t0, (t0 + t1) / 2, t1].map((t, i) => `<text x="${x(t)}" y="${height - 8}" text-anchor="${['start', 'middle', 'end'][i]}" font-size="11" fill="#55647d">${e(fmt(t))}</text>`).join('');
  const line = (pts, key) => {
    if (!pts.length) return '';
    const s = SERIES[key];
    const sorted = [...pts].sort((a, b) => a.t - b.t);
    const path = sorted.map((p, i) => `${i ? 'L' : 'M'}${x(p.t).toFixed(1)},${y(p.v).toFixed(1)}`).join(' ');
    const dots = sorted.map((p) => `<circle cx="${x(p.t).toFixed(1)}" cy="${y(p.v).toFixed(1)}" r="4.5" fill="${s.color}" stroke="#fff" stroke-width="2"><title>${e(`${s.name}: ${p.v}${key === 'ai' ? '%' : '/100'} (${p.label || fmt(p.t)})`)}</title></circle>`).join('');
    const last = sorted[sorted.length - 1];
    const label = `<text x="${width - R + 10}" y="${y(last.v) + 4}" font-size="12" fill="#1f2d44">${e(key === 'ai' ? `AI answers ${last.v}%` : `Website ${last.v}/100`)}</text>`;
    return `<path d="${path}" fill="none" stroke="${s.color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>${dots}${label}`;
  };
  // keep the two end labels apart
  const lastOf = (pts) => [...pts].sort((a, b) => a.t - b.t).pop();
  let svgAi = line(ai, 'ai');
  const ls = site.length ? lastOf(site) : null, la = ai.length ? lastOf(ai) : null;
  if (ls && la && Math.abs(y(ls.v) - y(la.v)) < 16) svgAi = svgAi.replace(/(<text x="[\d.]+" y=")([\d.]+)("[^>]*>AI answers)/, (_, a, yy, b) => `${a}${Number(yy) + (y(la.v) >= y(ls.v) ? 16 : -16)}${b}`);
  const desc = `Website score: ${site.map((p) => `${p.v} on ${fmt(p.t)}`).join(', ') || 'not checked'}. AI answers naming you: ${ai.map((p) => `${p.v}% in ${p.label}`).join(', ') || 'not checked'}.`;
  return `<svg class="progress-chart" viewBox="0 0 ${width} ${height}" width="100%" role="img" aria-label="${e(desc)}" xmlns="http://www.w3.org/2000/svg">${grid}${ticks}${line(site, 'site')}${svgAi}</svg>`;
}
