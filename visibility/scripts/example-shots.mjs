// Makes the pictures in the home page's "What you see" section (public/examples/*.webp).
//
//   node scripts/example-shots.mjs            (from visibility/; needs Playwright's Chromium)
//
// It starts the local test server, adds one made-up client ("Example Heating & Cooling", see
// scripts/example-site.mjs) with four months of sample history, opens the same pages a real client sees
// (the full website check, the check before and after, and the progress page) and saves them with an
// "Example" banner across the top. The website scores come from the real audit engine reading the made-up
// site; the AI answers, speed numbers, listings and tasks are sample data written below.
// Run it again whenever the report or the progress page changes its look, then make sure the numbers and
// picture sizes in public/index.html (#example) still match what this prints. test/site.test.js checks
// the sizes and that the section says the business is made up.
import { writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { start } from '../tests/server.mjs';
import { sha256 } from '../src/http.js';
import { CLIENT_TOOLKIT } from '../src/config.js';
import { auditStage, STAGES, NAME, HOST, CITY, STATE, NICHE, PHONE } from './example-site.mjs';

const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'examples');
const BANNER = 'Example: a made-up business with sample numbers, to show what our clients see';
const PORT = Number(process.argv[2]) || 8793;
const T = (iso) => Date.parse(iso);
const tok = () => randomBytes(16).toString('hex');

const s = await start(PORT);
const DB = s.env.DB;
const run = (sql, ...a) => DB.prepare(sql).bind(...a).run();

// ---------- the made-up client ----------
const questions = CLIENT_TOOLKIT.questionTemplates.map((q) => q.replaceAll('{niche}', 'HVAC company').replaceAll('{city}', CITY).replaceAll('{state}', STATE));
const competitors = ['Sample Comfort Co.', 'Placeholder Heating & Air', 'Demo Mechanical'];
const apps = CLIENT_TOOLKIT.defaultApps;
const t0 = T('2026-09-08T14:00:00Z');
const ok = (day, by) => ({ status: 'ok', url: null, note: null, checkedAt: T(`${day}T16:00:00Z`), by });
await run(`INSERT INTO clients (business, website, city, state, niche, address, phone, hours, contact_name, contact_email, competitors, questions, apps, listings, notes, active, created_by, created_at, updated_at)
 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, 1, 1, ?, ?)`, NAME, `https://${HOST}/`, CITY, STATE, NICHE, `${CITY}, ${STATE}`, PHONE, 'Mon-Fri 7am-6pm', 'Alex Example', 'alex@example.com',
  JSON.stringify(competitors), JSON.stringify(questions), JSON.stringify(apps),
  JSON.stringify({ bing: ok('2026-10-21', 'Example'), apple: ok('2026-11-18', 'Example'), facebook: ok('2026-10-09', 'Example'), yelp: ok('2026-12-15', 'Example') }), t0, t0);
const cid = 1;

// website checks: the real audit engine on the made-up site at each stage
const tokens = [], scores = [];
for (const st of STAGES) {
  const r = await auditStage(st);
  const at = T(st.date);
  r.checkedAt = new Date(at).toISOString();
  const token = tok();
  tokens.push(token); scores.push(r.score);
  await run(`INSERT INTO audits (token, created_at, source, business_name, city, state, industry, website, final_url, score, result_json, run_by) VALUES (?, ?, 'caller', ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
    token, at, NAME, CITY, STATE, NICHE, HOST, r.finalUrl, r.score, JSON.stringify(r));
  await run('INSERT INTO client_audits (client_id, token, score, created_at) VALUES (?, ?, ?, ?)', cid, token, r.score, at);
}
await run('UPDATE clients SET baseline_token = ? WHERE id = ?', tokens[0], cid);

// AI answers (sample): which of the ten questions named the business, by month and app
const named = {
  '2026-09': [[], [2], [0, 4]],
  '2026-10': [[7], [0, 2, 7], [0, 2, 4]],
  '2026-11': [[3, 7, 9], [0, 2, 3, 7, 9], [0, 2, 3, 4]],
  '2026-12': [[0, 2, 3, 7, 9], [0, 2, 3, 4, 7, 9], [0, 2, 3, 4, 7, 9]],
};
const asked = { '2026-09': '2026-09-09', '2026-10': '2026-10-15', '2026-11': '2026-11-14', '2026-12': '2026-12-15' };
const pct = {};
for (const [month, byApp] of Object.entries(named)) {
  pct[month] = Math.round((100 * byApp.flat().length) / (apps.length * questions.length));
  for (const [ai, app] of apps.entries()) for (let qi = 0; qi < questions.length; qi++) {
    const n = byApp[ai].includes(qi);
    const rivals = n ? (qi % 3 === 0 ? [competitors[0]] : []) : [competitors[qi % 3], ...(qi % 2 ? [competitors[(qi + 1) % 3]] : [])];
    await run('INSERT INTO client_answers (client_id, month, app, qi, question, answer, named, rivals, user_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?)',
      cid, month, app, qi, questions[qi], n ? `${NAME} is a well reviewed choice in ${CITY}...` : `${rivals[0]} is a popular choice...`, n ? 1 : 0, JSON.stringify(rivals), T(`${asked[month]}T16:00:00Z`));
  }
}

// speed checks (sample Google PageSpeed numbers, the same phone scores the website checks used)
const speed = [['2026-09-10', 84, 70], ['2026-10-14', 91, 85], ['2026-11-13', 96, 100], ['2026-12-12', 100, 100]];
for (const [i, [day, acc, seo]] of speed.entries()) {
  const { psi: perf, lcp } = STAGES[i];
  const mobile = { performance: perf, accessibility: acc, bestPractices: 92, seo, lcpMs: lcp, cls: 0.04, tbtMs: 180, fcpMs: 1500, viewport: true, field: null, fixes: [] };
  const desktop = { performance: Math.min(99, perf + 22), accessibility: Math.min(100, acc + 1), bestPractices: 96, seo, lcpMs: Math.round(lcp / 3), cls: 0.01, tbtMs: 20, fcpMs: 500, viewport: true, field: null, fixes: [] };
  await run('INSERT INTO client_speed (client_id, url, mobile, desktop, auto, created_at) VALUES (?, ?, ?, ?, 0, ?)', cid, `https://${HOST}/`, JSON.stringify(mobile), JSON.stringify(desktop), T(`${day}T15:05:00Z`));
}

// the work list the client sees: done (with the day) and up next
const tasks = [
  ['Let ChatGPT, Claude and Perplexity read the website (robots.txt fix)', '2026-09-18'], ['Add a sitemap', '2026-09-18'], ['Use one phone number everywhere, with tap-to-call', '2026-09-24'],
  ['Claim and verify the Google Business Profile', '2026-09-30'], ['Add business schema code to the website', '2026-10-02'], ['Correct the Facebook page details', '2026-10-09'],
  ['Claim and correct Bing Places', '2026-10-21'], ['Rewrite the homepage to say what you do and where', '2026-10-30'], ['Add an FAQ section', '2026-11-06'],
  ['Link your profiles from the footer', '2026-11-12'], ['Claim and correct the Apple Maps listing', '2026-11-18'], ['Add a page for each service', '2026-12-04'],
  [`Add town pages for ${CITY}, East Lansing and Okemos`, '2026-12-08'], ['Add an About page that names the owner', '2026-12-10'], ['Speed up the site on phones', '2026-12-11'],
  ['Get to 50 Google reviews', null], ['Answer more customer questions on the website', null], ['Send review requests to this month\u2019s customers', null],
];
for (const [title, day] of tasks) await run('INSERT INTO client_tasks (client_id, title, detail, done_at, show_client, created_by, created_at) VALUES (?, ?, NULL, ?, 1, 1, ?)', cid, title, day ? T(`${day}T18:00:00Z`) : null, t0);

// review requests sent to the client's customers, and the four monthly reports
for (let i = 0; i < 18; i++) await run('INSERT INTO client_customers (client_id, name, email, token, added_at, requested_at) VALUES (?, ?, ?, ?, ?, ?)', cid, `Customer ${i + 1}`, `customer${i + 1}@example.com`, tok(), t0, T(`2026-${i < 6 ? '10' : i < 11 ? '11' : '12'}-${String(5 + i).padStart(2, '0')}T17:00:00Z`));
for (const [month, sent] of [['2026-09', '2026-10-01'], ['2026-10', '2026-11-02'], ['2026-11', '2026-12-01'], ['2026-12', '2026-12-15']]) {
  await run('INSERT INTO client_reports (client_id, month, token, sent_to, sent_at, created_at) VALUES (?, ?, ?, ?, ?, ?)', cid, month, tok(), 'alex@example.com', T(`${sent}T14:00:00Z`), T(`${sent}T14:00:00Z`));
}
// a client sign-in, so the progress page opens
const sess = randomBytes(32).toString('hex');
await run('INSERT INTO client_sessions (token_hash, client_id, expires, created_at) VALUES (?, ?, ?, ?)', await sha256(sess), cid, Date.now() + 86400e3, Date.now());

// ---------- the pictures ----------
const browser = await chromium.launch();
async function open(path, scale) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: scale });
  await ctx.addCookies([{ name: 'gcl', value: sess, url: s.url }]);
  const p = await ctx.newPage();
  const res = await p.goto(s.url + path, { waitUntil: 'networkidle' });
  if (!res.ok()) throw new Error(`${path} answered ${res.status()}`);
  await p.waitForTimeout(700); // let the fade-in finish
  await p.evaluate((text) => {
    const d = document.createElement('div');
    d.textContent = text;
    Object.assign(d.style, { background: '#EAF2FF', color: '#1F4FA8', font: '600 14px Inter, system-ui, sans-serif', padding: '9px 12px', textAlign: 'center', borderBottom: '1px solid #C9DCFB' });
    document.body.prepend(d);
  }, BANNER);
  return p;
}
// PNG bytes to a WebP file at the given width (Chromium's own encoder, so no extra package is needed)
const tool = await browser.newPage();
async function saveWebp(name, png, width, quality = 0.82) {
  const out = await tool.evaluate(async ({ b64, width, quality }) => {
    const img = new Image();
    img.src = `data:image/png;base64,${b64}`;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = width; c.height = Math.round((img.naturalHeight * width) / img.naturalWidth);
    const g = c.getContext('2d', { alpha: false });
    g.imageSmoothingQuality = 'high';
    g.drawImage(img, 0, 0, c.width, c.height);
    return { data: c.toDataURL('image/webp', quality).split(',')[1], width: c.width, height: c.height };
  }, { b64: png.toString('base64'), width, quality });
  const bytes = Buffer.from(out.data, 'base64');
  writeFileSync(join(OUT, `${name}.webp`), bytes);
  return `${name}.webp ${out.width}x${out.height} (${Math.round(bytes.length / 1024)} KB)`;
}

const made = [];
try {
  // the top of the first and the latest website check, for the Before and After buttons
  for (const [name, token] of [['example-before', tokens[0]], ['example-after', tokens.at(-1)]]) {
    const p = await open(`/r/${token}`, 2);
    made.push(await saveWebp(name, await p.screenshot({ fullPage: true, clip: { x: 0, y: 0, width: 1280, height: 935 } }), 1200));
    await p.context().close();
  }
  // the latest full check, down to where our own offer starts
  let p = await open(`/r/${tokens.at(-1)}`, 1);
  const cut = await p.evaluate(() => Math.round(document.getElementById('pk-h').getBoundingClientRect().top + scrollY - 40));
  made.push(await saveWebp('example-report', await p.screenshot({ fullPage: true, clip: { x: 0, y: 0, width: 1280, height: cut } }), 1280));
  await p.context().close();
  // the client's progress page
  p = await open('/client', 1);
  made.push(await saveWebp('example-progress', await p.screenshot({ fullPage: true }), 1280));
  await p.context().close();
} finally {
  await browser.close();
  s.server.close();
}

console.log(`Website score: ${scores.join(', ')} (first to latest check)`);
console.log(`AI answers naming the business: ${Object.values(pct).map((n) => `${n}%`).join(', ')}`);
console.log(`Speed on phones: ${STAGES.map((x) => x.psi).join(', ')}`);
for (const line of made) console.log(line);
console.log('Now check that the numbers and picture sizes in public/index.html (#example) match these.');
