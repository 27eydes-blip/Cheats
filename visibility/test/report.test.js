import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker, { route } from '../src/worker.js';
import { buildReport, reportHtml, recommendPackage } from '../src/report.js';
import { reportPdf, wrap } from '../src/pdf.js';
import { PACKAGES } from '../src/config.js';
import { runAudit } from '../src/audit/index.js';
import { fakeInternet, BAD_HOST } from './fixtures.js';
import { mkEnv, post } from './worker.test.js';

const ctx = { waitUntil: () => {} };
const BASE = 'https://visibility.test';

async function badReport() {
  const r = await runAudit({ name: 'Bad <Plumb> & "Co"', city: 'Tulsa', industry: 'Plumbing', url: BAD_HOST }, fakeInternet());
  return buildReport({ result_json: JSON.stringify(r) });
}

test('report model: top 5, quick wins, step-by-step fix plan (no day counts) and packages from config', async () => {
  const m = await badReport();
  assert.equal(m.top.length, 5);
  assert.ok(m.quick.length > 0 && m.quick.every((q) => q.effort === 'quick'));
  assert.deepEqual(m.plan.map((p) => p.step), m.plan.map((_, i) => i + 1), 'steps are numbered in order');
  assert.ok(m.plan.every((p) => p.items.length >= 1 && p.title && p.plans));
  assert.equal(m.plan[0].plans, 'Every plan');
  assert.equal(m.plan.at(-1).title, 'Every month: check again and keep it right');
  const html = reportHtml(m, 'tok');
  assert.match(html, /Your fix plan, step by step/);
  assert.ok(!/\b(30|60|90)[ -]?days?\b|30 \/ 60|30\/60/i.test(html), 'no 30/60/90 day framing (Tristan, 2026-12-19)');
  assert.ok(m.plan[0].items.some((i) => i.title === 'AI crawlers allowed in robots.txt'));
  assert.equal(m.packages.length, PACKAGES.length);
  assert.equal(m.packages.filter((p) => p.recommended).length, 1);
  assert.equal(recommendPackage(90), 'starter');
  assert.equal(recommendPackage(60), 'growth');
  assert.equal(recommendPackage(10), 'domination');
});

test('report HTML escapes site data and shows config prices (not hardcoded)', async () => {
  const m = await badReport();
  const html = reportHtml(m, 'tok');
  assert.ok(!html.includes('<Plumb>'));
  assert.ok(html.includes('Bad Plumb &amp; &quot;Co&quot;'), 'angle brackets stripped at input, quotes escaped at output');
  for (const p of PACKAGES) assert.ok(html.includes('$' + p.monthly.toLocaleString('en-US') + '/month'), p.name);
  assert.match(html, /noindex/);
  assert.ok(!/style="/.test(html), 'no inline styles (CSP)');
  assert.ok(!/<script>/.test(html), 'no inline scripts (CSP)');
});

test('PDF is a well-formed document with a correct xref table', async () => {
  const m = await badReport();
  const bytes = reportPdf(m, 'https://visibility.test/r/tok');
  const s = Buffer.from(bytes).toString('latin1');
  assert.ok(s.startsWith('%PDF-1.4'));
  assert.ok(s.trimEnd().endsWith('%%EOF'));
  const xref = Number(/startxref\n(\d+)/.exec(s)[1]);
  assert.equal(s.slice(xref, xref + 4), 'xref');
  const entries = [...s.slice(xref).matchAll(/(\d{10}) 00000 n /g)].map((x) => Number(x[1]));
  entries.forEach((off, i) => assert.equal(s.slice(off, off + `${i + 1} 0 obj`.length), `${i + 1} 0 obj`));
  assert.match(s, /\/Count [3-9]/);
  assert.ok(s.includes('(STARTER) Tj'));
  for (const w of wrap('a '.repeat(400), 'F1', 10, 200)) assert.ok(w.length < 60);
});

test('report page and PDF carry the Gleyde Marketing logo, not the old name', async () => {
  const src = (await import('node:fs')).readFileSync(new URL('../src/report.js', import.meta.url), 'utf8');
  assert.match(src, /src="\/brand\/logo\.svg"/, 'the report header is white now, so it uses the light-background logo');
  assert.doesNotMatch(src, /<small>AI Visibility<\/small>/);
  const pdf = (await import('node:fs')).readFileSync(new URL('../src/pdf.js', import.meta.url), 'utf8');
  assert.match(pdf, /d\.logoMark\(/);
  assert.match(pdf, /GLEYDE MARKETING  ·  AI VISIBILITY REPORT/);
});

test('report page and PDF use the site\'s light look (white and light blue, no navy cover)', async () => {
  const fs = await import('node:fs');
  const pdf = fs.readFileSync(new URL('../src/pdf.js', import.meta.url), 'utf8');
  assert.doesNotMatch(pdf, /#0a1630|#22d3ee/i, 'no dark navy band or cyan in the PDF');
  assert.match(pdf, /d\.rect\(0, d\.H - 230, W, 230, '#f3f7fc'\)/, 'light-blue cover band');
  const css = fs.readFileSync(new URL('../public/report.css', import.meta.url), 'utf8');
  const tail = css.slice(css.indexOf("the site's light look"));
  assert.match(tail, /\.r-top \{ background: #fff/);
  assert.match(tail, /\.site-footer \{ background: #fff/);
  assert.match(tail, /\.result-cta \{ background: var\(--ice\)/);
});

test('report header on a phone: one row, and the download link keeps its full name when the label shortens', async () => {
  const fs = await import('node:fs');
  const css = fs.readFileSync(new URL('../public/report.css', import.meta.url), 'utf8');
  assert.match(css, /@media \(max-width: 30rem\) \{[^\n]*\.r-top \.actions \{ flex-wrap: nowrap;[^\n]*white-space: nowrap;/, 'the two buttons never stack under each other');
  assert.match(css, /@media \(max-width: 22\.49rem\) \{ \.r-top \.btn-long \{ display: none; \} \}/, 'under 360px the label shortens to "PDF"');
  for (const f of ['../src/report.js', '../src/cc/clients.js']) {
    const src = fs.readFileSync(new URL(f, import.meta.url), 'utf8');
    assert.match(src, /download aria-label="Download PDF"><span><span class="btn-long">Download <\/span>PDF<\/span><\/a>/, f);
  }
});

test('report routes: page, PDF, unknown token, and malformed paths', async () => {
  const env = mkEnv();
  const r = await route(post('/api/audit', { name: 'Bad Plumb', city: 'Tulsa', industry: 'Plumbing', url: BAD_HOST }), env, ctx, fakeInternet());
  const { token } = await r.json();
  const page = await worker.fetch(new Request(`${BASE}/r/${token}`), env, ctx);
  assert.equal(page.status, 200);
  assert.equal(page.headers.get('x-robots-tag'), 'noindex, nofollow');
  assert.match(await page.text(), /Top 5 problems/);
  const pdf = await worker.fetch(new Request(`${BASE}/r/${token}.pdf`), env, ctx);
  assert.equal(pdf.headers.get('content-type'), 'application/pdf');
  assert.match(pdf.headers.get('content-disposition'), /AI-Visibility-Report-Bad-Plumb\.pdf/);
  assert.equal((await worker.fetch(new Request(`${BASE}/r/${'A'.repeat(32)}`), env, ctx)).status, 404);
  const odd = await worker.fetch(new Request(`${BASE}/r/'or'1'='1`), env, ctx);
  assert.ok(!(await odd.text()).includes('Top 5 problems'), 'malformed tokens never reach the database');
});

test('our own report at /sample-report: labelled as ours, real Dec 18 check when nothing newer, never indexed', async () => {
  const env = mkEnv();
  const page = await worker.fetch(new Request(`${BASE}/sample-report`), env, ctx);
  assert.equal(page.status, 200);
  assert.match(page.headers.get('x-robots-tag') || '', /noindex/);
  const html = await page.text();
  assert.match(html, /This is our own report/);
  assert.match(html, /gleydemarketing\.com/);
  assert.ok(!/made-up|made up/i.test(html), 'nothing on it is made up any more');
  assert.match(html, /<title>Our own AI Visibility Report/);
  assert.match(html, /December 18, 2026/);
  assert.match(html, />66</);
  assert.match(html, /href="\/sample-report\.pdf"/);
  assert.match(html, /href="\/#check"/);
  assert.ok(!html.includes('/r/.pdf'), 'no broken token links');
  assert.ok(!/style="/.test(html), 'no inline styles (CSP)');
  for (const p of PACKAGES) assert.ok(html.includes('$' + p.monthly.toLocaleString('en-US') + '/month'), p.name);
  const pdf = await worker.fetch(new Request(`${BASE}/sample-report.pdf`), env, ctx);
  assert.equal(pdf.status, 200);
  assert.equal(pdf.headers.get('content-type'), 'application/pdf');
  assert.match(Buffer.from(await pdf.arrayBuffer()).toString('latin1'), /OUR OWN/);
  assert.equal((await worker.fetch(new Request(`${BASE}/sample-report/`), env, ctx)).status, 301);
});

test('the saved own check is the real gleydemarketing.com check (66/100), not a made-up site', async () => {
  const { default: saved } = await import('../src/sample-result.js');
  assert.equal(new URL(saved.finalUrl).hostname, 'gleydemarketing.com');
  assert.equal(saved.input.name, 'Gleyde Marketing');
  assert.equal(saved.score, 66);
  assert.equal(saved.checkedAt.slice(0, 10), '2026-12-19'); // 10:46 PM Eastern on December 18
});

test('/sample-report follows the newest check of our own client record, never a public check of our address', async () => {
  const env = mkEnv();
  const { ensureClientSchema } = await import('../src/cc/clients.js');
  await ensureClientSchema(env);
  const run = (sql, ...a) => env.DB.prepare(sql).bind(...a).run();
  const saved = (await import('../src/sample-result.js')).default;
  const audit = async (token, name, score, at) => run(`INSERT INTO audits (token, created_at, source, business_name, city, state, industry, website, final_url, score, result_json) VALUES (?, ?, 'public', ?, 'East Lansing', 'MI', 'x', 'gleydemarketing.com', 'https://gleydemarketing.com/', ?, ?)`,
    token, at, name, score, JSON.stringify({ ...saved, input: { ...saved.input, name }, score, checkedAt: new Date(at).toISOString() }));
  // a visitor runs the public check on our address under another name: not linked to a client, ignored
  await audit('pub'.padEnd(24, 'x'), 'Someone Else Co', 12, Date.parse('2027-01-05T12:00:00Z'));
  let html = await (await worker.fetch(new Request(`${BASE}/sample-report`), env, ctx)).text();
  assert.ok(!html.includes('Someone Else Co'));
  assert.match(html, /December 18, 2026/);
  // another client's newer check: ignored
  await run(`INSERT INTO clients (business, website, city, state, niche, active, created_by, created_at, updated_at) VALUES ('Other', 'https://gleydemarketing.com.evil.example/', 'X', 'MI', 'x', 1, 1, 1, 1)`);
  await audit('oth'.padEnd(24, 'x'), 'Other', 20, Date.parse('2027-01-06T12:00:00Z'));
  await run('INSERT INTO client_audits (client_id, token, score, created_at) VALUES (1, ?, 20, ?)', 'oth'.padEnd(24, 'x'), Date.parse('2027-01-06T12:00:00Z'));
  html = await (await worker.fetch(new Request(`${BASE}/sample-report`), env, ctx)).text();
  assert.ok(!html.includes('>20<'));
  // our own client record's newer check: shown
  await run(`INSERT INTO clients (business, website, city, state, niche, active, created_by, created_at, updated_at) VALUES ('Gleyde Marketing', 'https://gleydemarketing.com/', 'East Lansing', 'MI', 'Marketing agency', 1, 1, 1, 1)`);
  await audit('own'.padEnd(24, 'x'), 'Gleyde Marketing', 81, Date.parse('2027-01-07T12:00:00Z'));
  await run('INSERT INTO client_audits (client_id, token, score, created_at) VALUES (2, ?, 81, ?)', 'own'.padEnd(24, 'x'), Date.parse('2027-01-07T12:00:00Z'));
  html = await (await worker.fetch(new Request(`${BASE}/sample-report`), env, ctx)).text();
  assert.match(html, />81</);
  assert.match(html, /January 7, 2027/);
});
