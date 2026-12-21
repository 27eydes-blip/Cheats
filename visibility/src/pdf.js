// A small, dependency-free PDF writer for the audit report (Letter size, the 14 standard fonts,
// WinAnsi text, word wrap, filled shapes). Enough for a clean branded document in a Worker.

import { priceLine } from './report.js';

// Times advance widths (1/1000 em) for ASCII 32..126, from the standard AFM: Times-Roman, then
// Times-Bold. The report is set in Times, the company's document typeface.
const TR = [250, 333, 408, 500, 500, 833, 778, 180, 333, 333, 500, 564, 250, 333, 250, 278, 500, 500, 500, 500, 500, 500, 500, 500, 500, 500, 278, 278, 564, 564, 564, 444,
  921, 722, 667, 667, 722, 611, 556, 722, 722, 333, 389, 722, 611, 889, 722, 722, 556, 722, 667, 556, 611, 722, 722, 944, 722, 722, 611, 333, 278, 333, 469, 500,
  333, 444, 500, 444, 500, 444, 333, 500, 500, 278, 278, 500, 278, 778, 500, 500, 500, 500, 333, 389, 278, 500, 500, 722, 500, 500, 444, 480, 200, 480, 541];
const TB = [250, 333, 555, 500, 500, 1000, 833, 278, 333, 333, 500, 570, 250, 333, 250, 278, 500, 500, 500, 500, 500, 500, 500, 500, 500, 500, 333, 333, 570, 570, 570, 500,
  930, 722, 667, 722, 722, 667, 611, 778, 778, 389, 500, 778, 667, 944, 722, 778, 611, 778, 722, 556, 667, 722, 722, 1000, 722, 722, 667, 333, 278, 333, 581, 500,
  333, 500, 556, 444, 556, 444, 333, 500, 556, 278, 333, 556, 278, 833, 556, 500, 556, 556, 444, 389, 333, 556, 500, 722, 500, 500, 444, 394, 220, 394, 520];
const WIDTHS = { F1: TR, F2: TB, F3: TB }; // Times-Roman, Times-Bold, Times-Bold for headings
// Times runs smaller than a sans face at the same point size, so every size is drawn a little larger.
const SIZE_SCALE = 1.08;

const WIN = { '’': 0x92, '‘': 0x91, '“': 0x93, '”': 0x94, '–': 0x96, '—': 0x97, '…': 0x85, '•': 0x95, '€': 0x80, '™': 0x99 };
// unicode -> WinAnsi byte string
function winAnsi(s) {
  let out = '';
  for (const ch of String(s)) {
    const c = ch.codePointAt(0);
    if (WIN[ch]) out += String.fromCharCode(WIN[ch]);
    else if (c === 0x2192) out += '->';
    else if (c < 256 && c >= 32) out += ch;
    else if (c === 10 || c === 9) out += ' ';
    else out += '?';
  }
  return out;
}

export function textWidth(s, font, size) {
  let w = 0;
  const table = WIDTHS[font] || TR;
  for (const ch of winAnsi(s)) { const c = ch.charCodeAt(0); w += c >= 32 && c <= 126 ? table[c - 32] : 500; }
  return (w * size * SIZE_SCALE) / 1000;
}

export function wrap(s, font, size, maxW) {
  const lines = [];
  for (const para of String(s).split('\n')) {
    let line = '';
    for (const word of para.split(/\s+/).filter(Boolean)) {
      const t = line ? line + ' ' + word : word;
      if (textWidth(t, font, size) <= maxW || !line) line = t;
      else { lines.push(line); line = word; }
    }
    lines.push(line);
  }
  return lines;
}

const esc = (s) => winAnsi(s).replace(/[\\()]/g, (m) => '\\' + m).replace(/[\x80-\xff]/g, (m) => '\\' + m.charCodeAt(0).toString(8).padStart(3, '0'));
const rgb = (hex) => [1, 3, 5].map((i) => (parseInt(hex.slice(i, i + 2), 16) / 255).toFixed(3)).join(' ');

export class Pdf {
  constructor() { this.W = 612; this.H = 792; this.M = 50; this.pages = []; this.newPage(); }
  newPage() { this.ops = []; this.pages.push(this.ops); this.y = this.H - this.M; this.pageNo = this.pages.length; }
  ensure(h) { if (this.y - h < this.M + 20) { this.footer(); this.newPage(); } }
  rect(x, y, w, h, fill) { this.ops.push(`${rgb(fill)} rg ${x.toFixed(1)} ${y.toFixed(1)} ${w.toFixed(1)} ${h.toFixed(1)} re f`); }
  line(x1, y1, x2, y2, color, w = 0.6) { this.ops.push(`${rgb(color)} RG ${w} w ${x1} ${y1} m ${x2} ${y2} l S`); }
  diamond(cx, cy, r, color, fill = false, w = 1) {
    const p = `${cx} ${cy + r} m ${cx + r} ${cy} l ${cx} ${cy - r} l ${cx - r} ${cy} l h`;
    this.ops.push(fill ? `${rgb(color)} rg ${p} f` : `${rgb(color)} RG ${w} w ${p} S`);
  }
  // a circle (filled) or an arc stroke from a0 to a1 degrees, clockwise from 12 o'clock
  arcPath(cx, cy, r, a0, a1) {
    const deg = Math.PI / 180, pt = (a) => [cx + r * Math.sin(a * deg), cy + r * Math.cos(a * deg)];
    const parts = [`${pt(a0).map((n) => n.toFixed(2)).join(' ')} m`];
    for (let a = a0; a < a1 - 1e-6;) {
      const b = Math.min(a + 90, a1), t = (4 / 3) * Math.tan(((b - a) * deg) / 4);
      const [x0, y0] = pt(a), [x3, y3] = pt(b);
      const c1 = [x0 + t * r * Math.cos(a * deg), y0 - t * r * Math.sin(a * deg)], c2 = [x3 - t * r * Math.cos(b * deg), y3 + t * r * Math.sin(b * deg)];
      parts.push(`${[...c1, ...c2, x3, y3].map((n) => n.toFixed(2)).join(' ')} c`);
      a = b;
    }
    return parts.join(' ');
  }
  dot(cx, cy, r, color) { this.ops.push(`${rgb(color)} rg ${this.arcPath(cx, cy, r, 0, 360)} h f`); }
  arc(cx, cy, r, a0, a1, color, w = 1) { this.ops.push(`${rgb(color)} RG ${w} w 1 J ${this.arcPath(cx, cy, r, a0, a1)} S 0 J`); }
  // The Gleyde Marketing logo mark (blue chat bubble with a white G), drawn from the 56-unit
  // design in public/brand/mark.svg. (x, y) is the top-left corner, size is the width in points.
  logoMark(x, y, size, bubble = '#1f6feb', letter = '#ffffff') {
    const k = size / 56, X = (u) => (x + u * k).toFixed(2), Y = (v) => (y - v * k).toFixed(2), c = 0.5523 * 14;
    const P = (u, v) => `${X(u)} ${Y(v)}`;
    const body = [`${P(14, 0)} m`, `${P(42, 0)} l`, `${P(42 + c, 0)} ${P(56, 14 - c)} ${P(56, 14)} c`, `${P(56, 30)} l`,
      `${P(56, 30 + c)} ${P(42 + c, 44)} ${P(42, 44)} c`, `${P(24.5, 44)} l`, `${P(11.6, 55)} l`, `${P(11, 43.6)} l`,
      `${P(14 - c, 44)} ${P(0, 30 + c)} ${P(0, 30)} c`, `${P(0, 14)} l`, `${P(0, 14 - c)} ${P(14 - c, 0)} ${P(14, 0)} c`, 'h'].join(' ');
    this.ops.push(`${rgb(bubble)} rg ${body} f`);
    // G: an arc from 42 degrees round the left side to 0 degrees, then the bar back to the centre.
    const cx = 28, cy = 22, r = 11.2, deg = Math.PI / 180;
    const pt = (a) => [cx + r * Math.cos(a), cy - r * Math.sin(a)];
    let a0 = 42 * deg; const end = 360 * deg; const parts = [`${P(...pt(a0))} m`];
    while (a0 < end - 1e-6) {
      const a1 = Math.min(a0 + 90 * deg, end), t = (4 / 3) * Math.tan((a1 - a0) / 4);
      const [x0, y0] = pt(a0), [x3, y3] = pt(a1);
      parts.push(`${P(x0 - t * r * Math.sin(a0), y0 - t * r * Math.cos(a0))} ${P(x3 + t * r * Math.sin(a1), y3 + t * r * Math.cos(a1))} ${P(x3, y3)} c`);
      a0 = a1;
    }
    parts.push(`${P(cx + 0.6, cy)} l`);
    this.ops.push(`${rgb(letter)} RG ${(5.4 * k).toFixed(2)} w 1 J 1 j ${parts.join(' ')} S 0 J 0 j`);
  }
  text(x, y, s, { font = 'F1', size = 10, color = '#1f2d44' } = {}) {
    this.ops.push(`BT /${font} ${(size * SIZE_SCALE).toFixed(2)} Tf ${rgb(color)} rg ${x.toFixed(1)} ${y.toFixed(1)} Td (${esc(s)}) Tj ET`);
  }
  // wrapped paragraph at the cursor
  para(s, { font = 'F1', size = 10, color = '#1f2d44', x = this.M, width = this.W - 2 * this.M, lead = 1.38, after = 6 } = {}) {
    for (const ln of wrap(s, font, size, width)) {
      this.ensure(size * lead);
      this.y -= size * lead;
      this.text(x, this.y, ln, { font, size, color });
    }
    this.y -= after;
  }
  heading(s) {
    this.ensure(60);
    this.y -= 18;
    this.text(this.M, this.y - 15, s, { font: 'F3', size: 16, color: '#1f2d44' });
    this.y -= 28;
  }
  footer() {
    if (this.footerText) this.text(this.M, 28, this.footerText, { size: 7.5, color: '#55647d' });
    this.text(this.W - this.M - 30, 28, `Page ${this.pageNo}`, { size: 7.5, color: '#55647d' });
  }
  bytes() {
    this.footer();
    const objs = [];
    const add = (s) => { objs.push(s); return objs.length; };
    const catalog = add(''), pagesId = add('');
    const fonts = { F1: add('<< /Type /Font /Subtype /Type1 /BaseFont /Times-Roman /Encoding /WinAnsiEncoding >>'), F2: add('<< /Type /Font /Subtype /Type1 /BaseFont /Times-Bold /Encoding /WinAnsiEncoding >>'), F3: add('<< /Type /Font /Subtype /Type1 /BaseFont /Times-Bold /Encoding /WinAnsiEncoding >>') };
    const fontRes = `<< ${Object.entries(fonts).map(([k, v]) => `/${k} ${v} 0 R`).join(' ')} >>`;
    const kids = [];
    for (const ops of this.pages) {
      const stream = ops.join('\n');
      const c = add(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
      kids.push(add(`<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${this.W} ${this.H}] /Resources << /Font ${fontRes} >> /Contents ${c} 0 R >>`));
    }
    objs[catalog - 1] = `<< /Type /Catalog /Pages ${pagesId} 0 R >>`;
    objs[pagesId - 1] = `<< /Type /Pages /Kids [${kids.map((k) => `${k} 0 R`).join(' ')}] /Count ${kids.length} >>`;
    const info = add(`<< /Title (${esc(this.title || 'Report')}) /Producer (Gleyde Marketing) /Creator (Gleyde Marketing) >>`);
    let out = '%PDF-1.4\n%\xe2\xe3\xcf\xd3\n';
    const offsets = [];
    objs.forEach((o, i) => { offsets.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
    const xref = out.length;
    out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map((o) => String(o).padStart(10, '0') + ' 00000 n \n').join('')}`;
    out += `trailer\n<< /Size ${objs.length + 1} /Root ${catalog} 0 R /Info ${info} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
    const b = new Uint8Array(out.length);
    for (let i = 0; i < out.length; i++) b[i] = out.charCodeAt(i) & 255;
    return b;
  }
}

const STATUS = { pass: ['PASS', '#15803d'], warn: ['WARNING', '#b45309'], fail: ['FAIL', '#c2334a'], skip: ['NOT RUN', '#55647d'] };

export function reportPdf(m, reportUrl) {
  const d = new Pdf();
  d.title = `AI Visibility Report: ${m.business}`;
  d.footerText = m.sample ? `OUR OWN REPORT: the free check run on our own website · Gleyde Marketing · ${reportUrl}` : `Gleyde Marketing · a division of Gleyde Technologies, LLC · ${reportUrl}`;
  const W = d.W, M = d.M;
  // cover band: light blue, like the site's sections, with a white score card
  d.rect(0, d.H - 230, W, 230, '#f3f7fc');
  d.rect(0, d.H - 231, W, 1, '#dfe9f6');
  d.rect(0, d.H - 4, W, 4, '#2f6bd6');
  d.logoMark(M, d.H - 50, 20);
  d.text(M + 28, d.H - 64, m.sample ? 'GLEYDE MARKETING  ·  OUR OWN AI VISIBILITY REPORT' : 'GLEYDE MARKETING  ·  AI VISIBILITY REPORT', { font: 'F2', size: 8.5, color: '#2558b8' });
  let ty = d.H - 100;
  for (const ln of wrap(m.business.toUpperCase(), 'F3', 24, W - 2 * M - 150)) { d.text(M, ty, ln, { font: 'F3', size: 24, color: '#1f2d44' }); ty -= 28; }
  d.text(M, ty - 4, `${m.industry} · ${m.city}${m.state ? ', ' + m.state : ''}`, { size: 11, color: '#1f2d44' });
  d.text(M, ty - 22, `${m.url}  ·  ${new Date(m.checkedAt).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' })}`, { size: 9, color: '#55647d' });
  // score ring
  const cx = W - M - 62, cy = d.H - 118;
  d.dot(cx, cy, 62, '#ffffff');
  d.arc(cx, cy, 48, 0, 360, '#dfe9f6', 7);
  if (m.score) d.arc(cx, cy, 48, 0, Math.max(4, Math.min(360, (m.score / 100) * 360)), '#2f6bd6', 7);
  const s = m.score === null ? '--' : String(m.score);
  d.text(cx - textWidth(s, 'F3', 30) / 2, cy - 4, s, { font: 'F3', size: 30, color: '#1f2d44' });
  d.text(cx - textWidth('OUT OF 100', 'F1', 6.5) / 2, cy - 18, 'OUT OF 100', { size: 6.5, color: '#55647d' });
  const gradeColor = { dominant: '#15803d', visible: '#2558b8', 'barely-there': '#b45309', invisible: '#c2334a' }[String(m.grade.label).toLowerCase().replace(/\s+/g, '-')] || '#55647d';
  d.text(cx - textWidth(m.grade.label.toUpperCase(), 'F2', 8) / 2, cy - 78, m.grade.label.toUpperCase(), { font: 'F2', size: 8, color: gradeColor });
  d.y = d.H - 255;
  // categories
  d.para(`${m.counts.pass} passed · ${m.counts.warn} warnings · ${m.counts.fail} failed · ${m.counts.skip} could not run · ${m.pages.length} page${m.pages.length === 1 ? "" : "s"} read`, { size: 9.5, color: '#55647d', after: 8 });
  for (const c of m.categories) {
    d.ensure(22);
    d.y -= 16;
    d.text(M, d.y, c.label, { font: 'F2', size: 9.5 });
    const val = c.score === null ? 'not run' : `${c.score}/100`;
    d.text(W - M - textWidth(val, 'F1', 9.5), d.y, val, { size: 9.5 });
    d.rect(M, d.y - 8, W - 2 * M, 3.5, '#dfe9f6');
    if (c.score) d.rect(M, d.y - 8, ((W - 2 * M) * c.score) / 100, 3.5, '#2f6bd6');
    d.y -= 6;
  }
  const badge = (st, x, y) => { const [t, col] = STATUS[st] || ['', '#000']; d.text(x, y, t, { font: 'F2', size: 7.5, color: col }); };

  d.heading(`Top ${m.top.length} problems`);
  if (!m.top.length) d.para('No failing or warning checks. Your foundations are in good shape.');
  m.top.forEach((x, i) => {
    d.ensure(70);
    d.y -= 14;
    d.dot(M + 7, d.y + 3, 7, '#2f6bd6');
    d.text(M + 7 - textWidth(String(i + 1), 'F2', 8) / 2, d.y, String(i + 1), { font: 'F2', size: 8, color: '#ffffff' });
    badge(x.status, M + 22, d.y);
    d.text(M + 75, d.y, x.title, { font: 'F2', size: 11 });
    d.y -= 2;
    d.para(x.found, { x: M + 22, width: W - 2 * M - 22, size: 9.5, color: '#1f2d44', after: 2 });
    d.para(`Why it matters: ${x.why}`, { x: M + 22, width: W - 2 * M - 22, size: 9, color: '#55647d', after: 2 });
    d.para(`The fix: ${x.fix}`, { x: M + 22, width: W - 2 * M - 22, size: 9, font: 'F2', color: '#2558b8', after: 6 });
  });

  d.heading('Quick wins');
  if (!m.quick.length) d.para('No quick wins left.');
  for (const x of m.quick) { d.ensure(30); d.dot(M + 3, d.y - 9, 3, '#2f6bd6'); d.para(`${x.title}: ${x.fix}`, { x: M + 14, width: W - 2 * M - 14, size: 9.5, after: 4 }); }

  d.heading('Your fix plan, step by step');
  d.para('What we fix for you, in the order we do it. Each step says which plans include it.', { size: 9.5, color: '#55647d', after: 6 });
  for (const p of m.plan) {
    d.ensure(48);
    d.para(`Step ${p.step}: ${p.title}`, { font: 'F3', size: 12.5, color: '#2558b8', after: 1 });
    d.para(p.plans, { font: 'F2', size: 8.8, color: '#55647d', after: 3 });
    for (const it of p.items) { d.ensure(24); d.dot(M + 3, d.y - 9, 2.5, '#2f6bd6'); d.para(`${it.title}. ${it.fix}`, { x: M + 14, width: W - 2 * M - 14, size: 9.2, after: 3 }); }
    d.y -= 4;
  }

  d.footer(); d.newPage();
  d.heading('What we would do for you');
  d.para('Our team makes these fixes remotely on a monthly plan. The setup fee is paid once, and there is no minimum term. We cannot promise rankings or that any AI tool will name you: results depend on your business and your market. We can promise the work, done properly, and a monthly report of what changed.', { size: 9.5, color: '#55647d', after: 10 });
  for (const p of m.packages) {
    d.ensure(130);
    const top = d.y;
    d.y -= 18;
    d.text(M + 12, d.y, p.name.toUpperCase(), { font: 'F3', size: 14 });
    if (p.recommended) d.text(W - M - 12 - textWidth('SUGGESTED FOR THIS REPORT', 'F2', 7.5), d.y, 'SUGGESTED FOR THIS REPORT', { font: 'F2', size: 7.5, color: '#b45309' });
    d.y -= 4;
    d.para(priceLine(p), { x: M + 12, font: 'F2', size: 10.5, color: '#2558b8', after: 2 });
    d.para(p.summary, { x: M + 12, width: W - 2 * M - 24, size: 9.2, after: 2 });
    p.includes.forEach((i, n) => { d.text(M + 14, d.y - 8.8 * 1.38, `${n + 1}.`, { font: 'F2', size: 8.8, color: '#2f6bd6' }); d.para(i, { x: M + 26, width: W - 2 * M - 38, size: 8.8, after: 0 }); });
    d.y -= 8;
    const h = top - d.y;
    d.ops.push(`${rgb(p.recommended ? '#2f6bd6' : '#dfe9f6')} RG ${p.recommended ? 1.2 : 0.6} w ${M} ${d.y.toFixed(1)} ${W - 2 * M} ${h.toFixed(1)} re S`);
    d.y -= 10;
  }
  d.para('Book a free 15-minute online walkthrough: reply to the email this report came with, or write to info@gleydetechnologies.com.', { font: 'F2', size: 10, color: '#2558b8', after: 4 });
  d.para(`Online version of this report: ${reportUrl}`, { size: 8.5, color: '#55647d' });

  d.heading('Every check');
  for (const k of ['crawl', 'schema', 'content', 'nap', 'trust']) {
    d.ensure(40);
    d.para(m.categories.find((c) => c.key === k).label, { font: 'F3', size: 11.5, color: '#2558b8', after: 2 });
    for (const x of m.findings.filter((f) => f.cat === k)) {
      d.ensure(30);
      d.y -= 12;
      badge(x.status, M, d.y);
      d.text(M + 55, d.y, x.title, { font: 'F2', size: 9 });
      d.para(x.found, { x: M + 55, width: W - 2 * M - 55, size: 8.5, color: '#55647d', after: 2 });
    }
  }
  d.para('Checks marked NOT RUN could not run and do not count toward the score. This is an automated review of public information, not a prediction of whether any AI tool will mention your business.', { size: 8, color: '#55647d' });
  return d.bytes();
}
