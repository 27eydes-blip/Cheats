import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';
import { hashPassword } from '../src/cc/auth.js';
import { rankBoard, boardRange, emailHash } from '../src/cc/board.js';
import { localDate } from '../src/cc/calendar.js';
import { LEADERBOARD, MEETINGS } from '../src/config.js';
import { makeD1, acceptTerms } from './d1shim.js';

const BASE = 'https://visibility.test';
const ctx = { waitUntil: () => {} };
const PW = 'correct horse battery staple';
// Stands in for the owners' real test account. Its address is kept out of this public repo (config.js
// holds only its hash), so the tests add the hash of this made-up address to the hidden list instead.
const TEST_EMAIL = 'owner-test@gleyde.test';
LEADERBOARD.hiddenFromCallers.push(await emailHash(TEST_EMAIL));

async function setup() {
  const env = { DB: makeD1(), SITE_URL: BASE };
  const h = await hashPassword(PW);
  const add = (email, name, role) => env.DB.prepare('INSERT INTO users (email, name, role, pass_hash, salt, created_at) VALUES (?, ?, ?, ?, ?, ?)').bind(email, name, role, h.hash, h.salt, Date.now()).run();
  await add('sam@gleyde.test', 'Sam Eyde III', 'admin');
  await add('alex@gleyde.test', 'Alex Caller', 'caller');
  await add('bo@gleyde.test', 'Bo Caller', 'caller');
  await add(TEST_EMAIL, 'Tristan Test', 'caller');
  await acceptTerms(env);
  const ids = Object.fromEntries((await env.DB.prepare('SELECT id, email FROM users').all()).results.map((u) => [u.email.split('@')[0], u.id]));
  const cookies = {};
  for (const [who, email] of [['sam', 'sam@gleyde.test'], ['alex', 'alex@gleyde.test'], ['test', TEST_EMAIL]]) {
    const r = await worker.fetch(new Request(BASE + '/api/cc/login', { method: 'POST', headers: { 'content-type': 'application/json', origin: BASE, 'cf-connecting-ip': '192.0.2.' + who.length }, body: JSON.stringify({ email, password: PW }) }), env, ctx);
    assert.equal(r.status, 200, who);
    cookies[who] = r.headers.get('set-cookie').split(';')[0];
  }
  const api = async (who, path) => {
    const res = await worker.fetch(new Request(BASE + '/api/cc' + path, { headers: { origin: BASE, cookie: cookies[who] } }), env, ctx);
    return { status: res.status, body: await res.json() };
  };
  return { env, api, ids };
}

test('ranking: revenue, then meetings booked, then dials; ties share a place; test accounts take no place', () => {
  const people = [{ id: 1, name: 'Ann' }, { id: 2, name: 'Ben' }, { id: 3, name: 'Cal' }, { id: 4, name: 'Dee' }, { id: 5, name: 'Test', hidden: true }];
  const t = 1000;
  const calls = [1, 1, 2, 3, 3, 3, 4, 4, 4, 5, 5, 5, 5].map((user_id) => ({ user_id, created_at: t }));
  const meetings = [{ booked_by: 2, created_at: t, status: 'booked' }, { booked_by: 3, created_at: t, status: 'held' }, { booked_by: 4, created_at: t, status: 'booked' },
    { booked_by: 4, created_at: t, status: 'canceled' }, { booked_by: 5, created_at: t, status: 'booked' }];
  const payments = [{ callerId: 1, at: t, cents: 150000 }, { callerId: 5, at: t, cents: 900000 }, { callerId: 2, at: 5000, cents: 999999 }];
  const rows = rankBoard({ people, calls, meetings, payments, from: 0, to: 2000 });
  assert.deepEqual(rows.map((r) => [r.name, r.rank]), [['Ann', 1], ['Cal', 2], ['Dee', 2], ['Ben', 4], ['Test', null]]);
  assert.equal(rows[0].revenueCents, 150000);
  assert.equal(rows.find((r) => r.name === 'Ben').revenueCents, 0, 'payments outside the period do not count');
  assert.equal(rows.find((r) => r.name === 'Dee').meetingsBooked, 1, 'canceled meetings do not count');
});

test('periods: month is the 1st to the last day, week is Monday to Sunday (Eastern)', () => {
  const now = Date.UTC(2026, 11, 15, 18); // Tue Dec 15 2026
  const m = boardRange('month', 0, now);
  assert.deepEqual(localDate(m.from, MEETINGS.timezone), { y: 2026, mo: 12, d: 1, weekday: 2 });
  assert.deepEqual(localDate(m.to, MEETINGS.timezone), { y: 2027, mo: 1, d: 1, weekday: 5 });
  assert.deepEqual(localDate(m.to - 1, MEETINGS.timezone).d, 31);
  const last = boardRange('month', 1, now);
  assert.equal(last.to, m.from);
  assert.equal(localDate(last.from, MEETINGS.timezone).mo, 11);
  const w = boardRange('week', 0, now);
  assert.equal(localDate(w.from, MEETINGS.timezone).weekday, 1);
  assert.equal(localDate(w.from, MEETINGS.timezone).d, 14);
  assert.equal(localDate(w.to - 1, MEETINGS.timezone).weekday, 0);
  assert.deepEqual(boardRange('all', 0, now), { from: 0, to: now + 1 });
});

test('the test account is on the hidden list (as a hash, not the address)', async () => {
  assert.ok(LEADERBOARD.hiddenFromCallers.includes(await emailHash(' Tristan.Martin.Kerr@Gmail.com ')));
  assert.ok(!JSON.stringify(LEADERBOARD).includes('gmail'));
});

test('GET /board: callers see every caller but no owners, no test account, no money of their own', async () => {
  const { env, api, ids } = await setup();
  const t = Date.now() - 60e3;
  for (const [who, n] of [['alex', 3], ['bo', 5], ['owner-test', 9]]) for (let i = 0; i < n; i++) {
    await env.DB.prepare("INSERT INTO calls (lead_id, user_id, outcome, created_at) VALUES (1, ?, 'no_answer', ?)").bind(ids[who], t).run();
  }
  // a paid client from a deal Alex brought in: $1,000 setup marked paid by hand
  await env.DB.prepare("INSERT INTO leads (business, status, created_at, updated_at) VALUES ('Acme', 'Closed Won', ?, ?)").bind(t, t).run();
  await env.DB.prepare('INSERT INTO deals (lead_id, caller_id, package, amount_cents, closed_at, created_by) VALUES (1, ?, ?, ?, ?, ?)').bind(ids.alex, 'starter', 400000, t, ids.sam).run();
  await env.DB.prepare('INSERT INTO deal_terms (deal_id, setup_cents, monthly_cents) VALUES (1, 100000, 100000)').run();
  await env.DB.prepare('INSERT INTO commissions (deal_id, user_id, month, pct, base_cents, amount_cents, client_paid_at, created_at) VALUES (1, ?, 0, 25, 100000, 25000, ?, ?)').bind(ids.alex, t, t).run();
  await env.DB.prepare('INSERT INTO commissions (deal_id, user_id, month, pct, base_cents, amount_cents, client_paid_at, created_at) VALUES (1, ?, 1, 25, 100000, 25000, NULL, ?)').bind(ids.alex, t).run();

  const c = (await api('alex', '/board')).body;
  assert.equal(c.period, 'month', 'monthly is the default');
  assert.deepEqual(c.rows.map((r) => [r.name, r.rank, r.dials, r.meetingsBooked, r.revenueCents]), [['Alex Caller', 1, 3, 0, 100000], ['Bo Caller', 2, 5, 0, 0]]);
  const text = JSON.stringify(c);
  for (const bad of ['Sam Eyde', 'Tristan Test', 'hidden', 'email', 'pct', 'commission', 'amount', 'earn', '25000']) assert.ok(!text.includes(bad), `callers never get ${bad}`);
  for (const r of c.rows) assert.deepEqual(Object.keys(r).sort(), ['dials', 'meetingsBooked', 'name', 'rank', 'revenueCents', 'userId']);

  const o = (await api('sam', '/board?period=all')).body;
  assert.deepEqual(o.rows.map((r) => [r.name, r.rank, r.hidden]), [['Alex Caller', 1, false], ['Bo Caller', 2, false], ['Tristan Test', null, true]]);
  assert.ok(!o.rows.some((r) => r.name === 'Sam Eyde III'), 'owners are never on the board');

  const me = (await api('test', '/board?period=week')).body;
  assert.equal(me.period, 'week');
  assert.deepEqual(me.rows.map((r) => [r.name, r.rank]), [['Alex Caller', 1], ['Bo Caller', 2], ['Tristan Test', null]], 'the test account sees its own row, unranked');

  assert.equal((await api('alex', '/board?period=month&ago=99')).body.ago, LEADERBOARD.monthsBack);
  assert.equal((await api('alex', '/board?period=bogus')).body.period, 'month');
});
