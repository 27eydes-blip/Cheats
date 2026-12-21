import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import worker from '../src/worker.js';
import { hashPassword } from '../src/cc/auth.js';
import { weekFrom, weeklyData, weeklyEmail, sendWeeklyReport } from '../src/cc/weekly.js';
import { localDate, zonedToUtc } from '../src/cc/calendar.js';
import { MEETINGS, WEEKLY_REPORT, BRAND, LEADERBOARD } from '../src/config.js';
import { emailHash } from '../src/cc/board.js';
import { makeD1, acceptTerms } from './d1shim.js';

// a made-up address standing in for the owners' real test account (config.js holds only the real one's hash)
LEADERBOARD.hiddenFromCallers.push(await emailHash('owner-test@gleyde.test'));

const BASE = 'https://visibility.test';
const ctx = { waitUntil: () => {} };
const PW = 'correct horse battery staple';
const TZ = MEETINGS.timezone;
// Wednesday Dec 16 2026, noon Eastern: "last week" is Mon Dec 7 to Sun Dec 13
const NOW = zonedToUtc(2026, 12, 16, 12 * 60, TZ);
const at = (d, h = 12) => zonedToUtc(2026, 12, d, h * 60, TZ);

async function setup() {
  const env = { DB: makeD1(), SITE_URL: BASE, RESEND_API_KEY: 're_test', EMAIL_FROM: 'Gleyde Marketing <noreply@gleydemarketing.test>' };
  const h = await hashPassword(PW);
  const add = (email, name, role) => env.DB.prepare('INSERT INTO users (email, name, role, pass_hash, salt, created_at) VALUES (?, ?, ?, ?, ?, ?)').bind(email, name, role, h.hash, h.salt, at(1)).run();
  await add('sam@gleyde.test', 'Sam Eyde III', 'admin');
  await add('alex@gleyde.test', 'Alex <Caller>', 'caller');
  await add('bo@gleyde.test', 'Bo Caller', 'caller');
  await add('owner-test@gleyde.test', 'Tristan Test', 'caller');
  const ids = Object.fromEntries((await env.DB.prepare('SELECT id, email FROM users').all()).results.map((u) => [u.email.split('@')[0], u.id]));
  const run = (sql, ...a) => env.DB.prepare(sql).bind(...a).run();
  await run("INSERT INTO leads (business, status, created_at, updated_at) VALUES ('Acme Dental', 'Closed Won', ?, ?)", at(1), at(1));
  const call = (who, d, conv = 0) => run("INSERT INTO calls (lead_id, user_id, outcome, conversation, created_at) VALUES (1, ?, 'no_answer', ?, ?)", ids[who], conv, at(d));
  // last week: Alex 4 dials (2 conversations), Bo 2 dials; the test account 9 (left out)
  for (let i = 0; i < 4; i++) await call('alex', 8, i < 2 ? 1 : 0);
  for (let i = 0; i < 2; i++) await call('bo', 10);
  for (let i = 0; i < 9; i++) await call('owner-test', 9);
  // the week before: Alex 3 dials; this week (not counted): Bo 5
  for (let i = 0; i < 3; i++) await call('alex', 2);
  for (let i = 0; i < 5; i++) await call('bo', 15);
  const meet = (by, created, starts, status) => run("INSERT INTO meetings (lead_id, booked_by, starts_at, ends_at, prospect_email, video_link, status, created_at) VALUES (1, ?, ?, ?, 'p@x.example', 'https://x', ?, ?)", by, starts, starts + 900e3, status, created);
  await meet(ids.alex, at(8), at(11, 18), 'held'); // booked and held last week
  await meet(0, at(9), at(12, 18), 'no_show'); // website booking, no-show last week
  await meet(ids.alex, at(10), at(13, 18), 'booked'); // nobody marked it
  await meet(ids.bo, at(12), at(18, 18), 'canceled'); // booked last week, canceled
  // Alex's deal: Growth, closed Friday Dec 11; setup paid by hand that day
  await run('INSERT INTO deals (lead_id, caller_id, package, amount_cents, closed_at, created_by) VALUES (1, ?, ?, ?, ?, ?)', ids.alex, 'growth', 300000, at(11), ids.sam);
  await run('INSERT INTO deal_terms (deal_id, setup_cents, monthly_cents) VALUES (1, 100000, 200000)');
  await run('INSERT INTO commissions (deal_id, user_id, month, pct, base_cents, amount_cents, client_paid_at, created_at) VALUES (1, ?, 0, 25, 100000, 25000, ?, ?)', ids.alex, at(11), at(11));
  const cookies = {};
  for (const [who, email] of [['sam', 'sam@gleyde.test'], ['alex', 'alex@gleyde.test']]) {
    const r = await worker.fetch(new Request(BASE + '/api/cc/login', { method: 'POST', headers: { 'content-type': 'application/json', origin: BASE, 'cf-connecting-ip': '192.0.2.' + who.length }, body: JSON.stringify({ email, password: PW }) }), env, ctx);
    assert.equal(r.status, 200, who);
    cookies[who] = r.headers.get('set-cookie').split(';')[0];
  }
  const api = async (who, path) => {
    const r = await worker.fetch(new Request(BASE + '/api/cc' + path, { headers: { origin: BASE, cookie: cookies[who] } }), env, ctx);
    return { status: r.status, body: await r.json() };
  };
  return { env, ids, api };
}

test('weeks run Monday to Monday in Eastern, across daylight saving changes', () => {
  assert.equal(weekFrom(NOW, -1), zonedToUtc(2026, 12, 7, 0, TZ));
  assert.equal(weekFrom(NOW, 0), zonedToUtc(2026, 12, 14, 0, TZ));
  // Monday 8:05 AM Eastern: last week is the Monday-Sunday just ended
  assert.equal(weekFrom(zonedToUtc(2026, 12, 14, 8 * 60 + 5, TZ), -1), zonedToUtc(2026, 12, 7, 0, TZ));
  // the week holding the November clock change is 7 days and 1 hour long
  const a = weekFrom(zonedToUtc(2026, 11, 4, 12 * 60, TZ), -1);
  assert.equal(localDate(a, TZ).d, 26);
  assert.equal(localDate(a, TZ).weekday, 1);
  assert.equal(weekFrom(zonedToUtc(2026, 11, 4, 12 * 60, TZ), 0) - a, 7 * 86400e3 + 3600e3);
});

test('weekly numbers: dials, booked, held, closes and money in, test account left out', async () => {
  const { env } = await setup();
  const d = await weeklyData(env, NOW);
  assert.equal(d.label, 'Mon, Dec 7 to Sun, Dec 13');
  const w = d.week;
  assert.deepEqual([w.dials, w.conversations, w.booked, w.bookedWebsite, w.canceled, w.held, w.noShows, w.unmarked, w.closes], [6, 2, 3, 1, 1, 1, 1, 1, 1]);
  assert.equal(w.newMrrCents, 200000);
  assert.equal(w.newSetupCents, 100000);
  assert.equal(w.moneyInCents, 100000);
  assert.equal(d.prev.dials, 3);
  assert.deepEqual(w.callers.map((c) => [c.name, c.dials, c.conversations, c.booked, c.held, c.closes]), [['Alex <Caller>', 4, 2, 2, 1, 1], ['Bo Caller', 2, 0, 0, 0, 0]]);
  assert.ok(!JSON.stringify(d).includes('Tristan Test'), 'the test account is not in the email');
});

test('weekly email: subject, comparisons, escaped names, link', async () => {
  const { env } = await setup();
  const m = weeklyEmail(await weeklyData(env, NOW), BASE);
  assert.equal(m.subject, 'Weekly numbers, Mon, Dec 7 to Sun, Dec 13: 6 dials, 3 booked, 1 closed, $1,000 in');
  assert.match(m.text, /Dials: 6 \(up 3 from 3\)/);
  assert.match(m.text, /Money in: \$1,000 \(up \$1,000 from \$0\)/);
  assert.match(m.text, /1 more meeting was booked that week and then canceled \(not counted above\)/);
  assert.match(m.text, /1 past meeting still needs held or no-show marked/);
  assert.match(m.text, /Alex <Caller>: 4 dials, 2 conversations, 2 booked, 1 held, 1 closed/);
  assert.ok(m.html.includes('Alex &lt;Caller&gt;') && !m.html.includes('Alex <Caller>'), 'names are escaped in HTML');
  assert.ok(m.html.includes(`${BASE}/team/`));
  assert.ok(!/<script|style=["'][^"']*expression/i.test(m.html));
});

test('sending by hand goes to the owners only, can be sent again, and a failed send is not logged', async () => {
  const { env } = await setup();
  const sent = [];
  let fail = true;
  const fetchImpl = async (url, init) => { sent.push(JSON.parse(init.body)); return new Response('{}', { status: fail ? 500 : 200 }); };
  const monday = zonedToUtc(2026, 12, 14, 8 * 60 + 5, TZ);
  const r1 = await sendWeeklyReport(env, monday, { fetchImpl });
  assert.equal(r1.sent, false);
  assert.equal(await env.DB.prepare('SELECT COUNT(*) AS n FROM weekly_reports').first('n'), 0);
  fail = false;
  const r2 = await sendWeeklyReport(env, monday, { fetchImpl });
  assert.equal(r2.sent, true);
  const r3 = await sendWeeklyReport(env, monday + 60e3, { fetchImpl });
  assert.equal(r3.sent, true, 'an owner can send the same week again');
  assert.equal(sent.length, 3);
  // info@ plus both founders' own addresses (Tristan, 2026-12-17); never a caller
  assert.deepEqual(sent[1].to, [BRAND.ownersInbox, ...BRAND.presenterEmails.slice().reverse()]);
  assert.equal(sent[1].to.length, 3);
  for (const to of sent[1].to) assert.ok(!/alex|bo@/.test(to));
});

test('no report runs on a timer: the daily cron and the meeting-reminder cron send no report', async () => {
  const w = readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8');
  // the 10-minute cron only sends booked prospects their meeting reminders (src/reminders.js, Dec 20 2026)
  assert.match(w, /"crons": \["0 13 \* \* \*", "\*\/10 \* \* \* \*"\]/);
  assert.equal(WEEKLY_REPORT.cron, undefined);
  const { env } = await setup();
  const orig = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url) => { calls.push(String(url)); return new Response('{}', { status: 200 }); };
  try {
    const waits = [];
    await worker.scheduled({ cron: '5 13 * * 1', scheduledTime: zonedToUtc(2026, 12, 14, 8 * 60 + 5, TZ) }, env, { waitUntil: (p) => waits.push(p) });
    await worker.scheduled({ cron: '*/10 * * * *', scheduledTime: zonedToUtc(2026, 12, 14, 8 * 60 + 10, TZ) }, env, { waitUntil: (p) => waits.push(p) });
    await Promise.all(waits);
    assert.ok(!calls.includes('https://api.resend.com/emails'));
  } finally { globalThis.fetch = orig; }
});

test('GET /weekly-report: owners get the preview, callers get nothing', async () => {
  const { api } = await setup();
  const c = await api('alex', '/weekly-report');
  assert.equal(c.status, 403);
  assert.ok(!JSON.stringify(c.body).includes('Money'));
  const o = await api('sam', '/weekly-report');
  assert.equal(o.status, 200);
  assert.match(o.body.subject, /^Weekly numbers, /);
  assert.ok(o.body.html.includes('Callers'));
});
