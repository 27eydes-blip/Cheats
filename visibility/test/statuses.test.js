// Lead statuses tell the truth (Tristan, 2026-12-18): a "no" on a cold call is not a lost deal.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { STATUSES, OUTCOMES, OWNER_STATUSES, STATUS_LABELS } from '../src/cc/constants.js';
import { leaderboard } from '../src/cc/stats.js';
import { makeD1 } from './d1shim.js';

test('cold-call results get their own statuses; Closed Lost is only for owners after a meeting', () => {
  assert.equal(OUTCOMES.not_interested.status, 'Not Interested');
  assert.equal(OUTCOMES.wrong_number.status, 'Wrong Number');
  assert.equal(OUTCOMES.dnc.status, 'Do Not Call');
  for (const o of Object.values(OUTCOMES)) {
    assert.ok(STATUSES.includes(o.status), o.status);
    assert.notEqual(o.status, 'Closed Lost', `${o.label} must not file a lead as Closed Lost`);
    assert.ok(!OWNER_STATUSES.includes(o.status), `${o.label} is a caller result`);
  }
  assert.deepEqual(OWNER_STATUSES, ['Meeting Held', 'Closed Won', 'Closed Lost']);
  assert.equal(STATUS_LABELS.Called, 'Maybe Later', '"Called" is shown as Maybe Later');
  assert.equal(OUTCOMES.not_now.label, 'Maybe later');
});

test('migration 0020 moves cold-call no\'s out of Closed Lost and keeps real lost deals', () => {
  const D = makeD1()._db;
  const t = 1_700_000_000_000;
  const lead = (id, phone) => D.prepare("INSERT INTO leads (id, created_at, updated_at, source, business, phone_norm, status) VALUES (?, ?, ?, 'auto', ?, ?, 'Closed Lost')").run(id, t, t, `Biz ${id}`, phone);
  const call = (lead, outcome, at) => D.prepare('INSERT INTO calls (lead_id, user_id, outcome, conversation, created_at) VALUES (?, 2, ?, 1, ?)').run(lead, outcome, at);
  lead(1, '5550000001'); call(1, 'no_answer', t); call(1, 'not_interested', t + 1);
  lead(2, '5550000002'); call(2, 'wrong_number', t);
  lead(3, '5550000003'); call(3, 'not_interested', t); D.prepare("INSERT INTO dnc (phone_norm, created_at) VALUES ('5550000003', ?)").run(t);
  lead(4, '5550000004'); call(4, 'dnc', t);
  lead(5, '5550000005'); call(5, 'not_interested', t); // had the meeting, didn't sign: a real lost deal
  D.prepare("INSERT INTO meetings (lead_id, booked_by, starts_at, ends_at, prospect_email, video_link, status, created_at) VALUES (5, 2, ?, ?, 'p@x.test', 'https://x', 'held', ?)").run(t, t, t);
  lead(6, '5550000006'); // marked lost by hand, no calls: left alone
  D.exec(readFileSync(new URL('../migrations/0020_lead_status_fix.sql', import.meta.url), 'utf8'));
  const st = Object.fromEntries(D.prepare('SELECT id, status, updated_at FROM leads').all().map((r) => [r.id, r.status]));
  assert.deepEqual(st, { 1: 'Not Interested', 2: 'Wrong Number', 3: 'Do Not Call', 4: 'Do Not Call', 5: 'Closed Lost', 6: 'Closed Lost' });
  assert.ok(D.prepare('SELECT updated_at FROM leads').all().every((r) => r.updated_at === t), 'list order is kept');
});

test('My stats: canceled meetings are not "booked", and an unmarked meeting is not a no-show', () => {
  const now = Date.UTC(2026, 11, 18, 20);
  const at = now - 3600e3;
  const m = (status) => ({ booked_by: 2, created_at: at, starts_at: at, status });
  const { rows } = leaderboard({
    users: [{ id: 2, name: 'Alex', role: 'caller' }], calls: [], deals: [],
    meetings: [m('held'), m('booked'), m('canceled'), m('no_show')], from: now - 86400e3, to: now + 1, now,
  });
  const r = rows[0];
  assert.equal(r.meetingsBooked, 3, 'canceled does not count');
  assert.equal(r.meetingsHeld, 1);
  assert.equal(r.showRate, 50, 'held 1 of the 2 marked held or no-show; the unmarked one is left out');
});
