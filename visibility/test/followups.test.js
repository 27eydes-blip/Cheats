// After a meeting (Tristan, Dec 22 2026: "Fix four booking gaps"): calls nobody marked, three follow-up
// notes an owner sends, and a time opening when either owner is free.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';
import { hashPassword } from '../src/cc/auth.js';
import { openSlots } from '../src/cc/calendar.js';
import { followUps, followUpNote } from '../src/cc/followups.js';
import { FOLLOW_UPS, MEETINGS, NEW_YEAR_RATE } from '../src/config.js';
import { makeD1, acceptTerms } from './d1shim.js';

const BASE = 'https://visibility.test', PW = 'correct horse battery staple', ctx = { waitUntil: () => {} }, DAY = 86400e3;

async function setup() {
  const env = { DB: makeD1(), SITE_URL: BASE };
  const h = await hashPassword(PW);
  for (const [e, n, r] of [['sam@gleyde.test', 'Sam Eyde III', 'admin'], ['alex@gleyde.test', 'Alex Caller', 'caller']]) await env.DB.prepare('INSERT INTO users (email, name, role, pass_hash, salt, created_at) VALUES (?, ?, ?, ?, ?, ?)').bind(e, n, r, h.hash, h.salt, Date.now()).run();
  await acceptTerms(env);
  const signIn = async (email) => {
    const r = await worker.fetch(new Request(BASE + '/api/cc/login', { method: 'POST', headers: { 'content-type': 'application/json', origin: BASE }, body: JSON.stringify({ email, password: PW }) }), env, ctx);
    const cookie = r.headers.get('set-cookie').split(';')[0];
    return async (method, path, body) => { const res = await worker.fetch(new Request(BASE + '/api/cc' + path, { method, headers: { origin: BASE, cookie, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body && JSON.stringify(body) }), env, ctx); return { status: res.status, body: await res.json() }; };
  };
  const meeting = async (business, leadStatus, status, startsAt) => {
    const lead = (await env.DB.prepare('INSERT INTO leads (created_at, updated_at, business, status) VALUES (1, 1, ?, ?)').bind(business, leadStatus).run()).meta.last_row_id;
    const id = (await env.DB.prepare('INSERT INTO meetings (lead_id, starts_at, ends_at, status, prospect_name, prospect_email, booked_by, video_link, created_at) VALUES (?, ?, ?, ?, ?, ?, 2, ?, 1)').bind(lead, startsAt, startsAt + 15 * 60e3, status, 'Pat Example', 'pat@acme.test', '').run()).meta.last_row_id;
    return { lead, id };
  };
  return { env, signIn, meeting };
}

test('after a meeting: unmarked calls and the three notes, each due on its day, owners only, nothing sent', async (t) => {
  const { env, signIn, meeting } = await setup();
  const real = globalThis.fetch; let out = 0;
  t.after(() => { globalThis.fetch = real; });
  globalThis.fetch = async () => { out++; throw new Error('nothing may be sent'); };
  const owner = await signIn('sam@gleyde.test'), caller = await signIn('alex@gleyde.test'), now = Date.now();
  await meeting('Forgotten Roofing', 'Booked', 'booked', now - 3 * 3600e3);
  await meeting('Later Plumbing', 'Booked', 'booked', now + DAY);
  const held = await meeting('Acme Plumbing', 'Meeting Held', 'held', now - 3600e3);
  await meeting('Said No LLC', 'Closed Lost', 'held', now - 5 * DAY);
  await meeting('Long Ago Inc', 'Meeting Held', 'held', now - 90 * DAY);

  assert.equal((await caller('GET', '/followups')).status, 403);
  assert.equal((await caller('POST', `/meetings/${held.id}/followup`, { action: 'sent', n: 1 })).status, 403);
  let f = (await owner('GET', '/followups')).body;
  assert.deepEqual(f.unmarked.map((x) => x.business), ['Forgotten Roofing']);
  assert.deepEqual(f.notes.map((x) => [x.business, x.n, x.due]), [['Acme Plumbing', 1, true]], 'the recap is due the same day');
  let home = (await owner('GET', '/home')).body;
  assert.equal(home.actions.unmarkedMeetings.length, 1); assert.equal(home.actions.followUpsDue[0].label, FOLLOW_UPS[0].label);

  assert.equal((await owner('POST', `/meetings/${held.id}/followup`, { action: 'sent', n: 1 })).status, 200);
  assert.equal((await owner('POST', `/meetings/${held.id}/followup`, { action: 'sent', n: 1 })).status, 409, 'a double press counts once');
  f = (await owner('GET', '/followups')).body;
  assert.deepEqual(f.notes.map((x) => [x.n, x.due]), [[2, false]]);
  assert.equal((await owner('GET', '/home')).body.actions.followUpsDue.length, 0);
  assert.equal((await followUps(env, { now: now + 5 * DAY })).notes[0].due, true, 'note 2 is due after four days');
  await owner('POST', `/meetings/${held.id}/followup`, { action: 'sent', n: 2 });
  assert.equal((await followUps(env, { now: now + 8 * DAY })).notes[0].due, false);
  assert.equal((await followUps(env, { now: now + 11 * DAY })).notes[0].due, true);
  await owner('POST', `/meetings/${held.id}/followup`, { action: 'sent', n: 3 });
  assert.equal((await owner('GET', '/followups')).body.notes.length, 0, 'three notes, then it stops');

  const second = await meeting('Bright Dental', 'Meeting Held', 'held', now - 3600e3);
  assert.equal((await owner('GET', '/followups')).body.notes.length, 1);
  assert.equal((await owner('POST', `/meetings/${second.id}/followup`, { action: 'stop' })).status, 200);
  assert.equal((await owner('GET', '/followups')).body.notes.length, 0);
  const third = await meeting('Signed Co', 'Meeting Held', 'held', now - 3600e3);
  await env.DB.prepare("INSERT INTO deals (lead_id, package, amount_cents, closed_at, created_by) VALUES (?, 'starter', 50000, ?, 1)").bind(third.lead, now).run();
  assert.equal((await owner('GET', '/followups')).body.notes.length, 0, 'a business with a deal is not chased');
  assert.equal(out, 0);
});

test('follow-up notes: honest words, the New Year rate only while it runs, and no owner name', () => {
  const m = { prospect_name: 'Pat Example', business: 'Acme Plumbing', score: 61, audit_token: 'tok' };
  for (const n of [0, 1, 2]) {
    const { subject, text } = followUpNote(n, m, { base: BASE, now: NEW_YEAR_RATE.endsAt - 1 });
    assert.ok(subject && text.startsWith('Hi Pat,'));
    assert.doesNotMatch(subject + text, /Tristan|Sam\b|founding|guarantee|[\u2014\u2015]/i);
    assert.doesNotMatch(followUpNote(n, m, { base: BASE, now: NEW_YEAR_RATE.endsAt }).text, /New Year/);
  }
  assert.match(followUpNote(0, m, { base: BASE }).text, /No one can promise a ranking/);
  assert.match(followUpNote(2, m, { base: BASE, now: NEW_YEAR_RATE.endsAt - 1 }).text, /January 31/);
  assert.match(followUpNote(0, { ...m, audit_token: null, score: null, prospect_name: null }, {}).text, /\[first name\][\s\S]*\[report link\]/);
});

test('booking: a time opens when either owner is free', () => {
  assert.equal(MEETINGS.requires, 'any');
  const now = Date.UTC(2027, 0, 11, 5); // Monday Jan 11 2027, midnight Eastern
  const av = [{ user_id: 1, weekday: 2, start_min: 720, end_min: 780 }, { user_id: 2, weekday: 2, start_min: 1020, end_min: 1080 }];
  const slots = openSlots({ availability: av, admins: [1, 2], meetings: [], now, days: 7, noticeMs: 0 });
  assert.ok(slots.some((s) => s.with.length === 1 && s.with[0] === 1), 'one owner\'s lunch hour opens');
  assert.ok(slots.some((s) => s.with[0] === 2), 'the other owner\'s evening opens');
  assert.equal(openSlots({ availability: av, admins: [1, 2], meetings: [], now, days: 7, noticeMs: 0, requires: 'all' }).length, 0, 'the rule can still be turned back to both');
});
