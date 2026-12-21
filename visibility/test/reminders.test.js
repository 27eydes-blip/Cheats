// Meeting reminders (24 hours and 1 hour before) and the prospect's "Pick a new time" page (/m/<token>).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';
import { makeD1 } from './d1shim.js';
import { dueReminder, reminderEmail, sendDueReminders } from '../src/reminders.js';
import { REMINDERS, BRAND } from '../src/config.js';

const BASE = 'https://visibility.test';
const HOUR = 3600e3;
const ctx = { waitUntil: () => {} };
const mkEnv = () => ({ DB: makeD1(), SITE_URL: BASE, RESEND_API_KEY: 're_test', EMAIL_FROM: 'Gleyde Marketing <noreply@gleydemarketing.test>' });
const postJson = (path, body) => new Request(BASE + path, { method: 'POST', headers: { 'content-type': 'application/json', origin: BASE, 'cf-connecting-ip': '203.0.113.9' }, body: JSON.stringify(body) });
const postForm = (path, fields, origin = BASE) => new Request(BASE + path, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', origin, 'cf-connecting-ip': '203.0.113.9' }, body: new URLSearchParams(fields).toString() });

// every email the Worker sends goes through this instead of Resend
function captureMail(fail = false) {
  const sent = [];
  const orig = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    if (String(url) === 'https://api.resend.com/emails') { sent.push(JSON.parse(init.body)); return new Response('{}', { status: fail ? 500 : 200 }); }
    return orig(url, init);
  };
  return { sent, restore: () => { globalThis.fetch = orig; } };
}

// books a call at least two days out, so the day-before reminder applies (a call booked for tomorrow gets
// only the hour-before one: its confirmation is still fresh)
async function book(env, who = {}) {
  const all = await (await worker.fetch(new Request(BASE + '/api/slots'), env, ctx)).json();
  const open = all.slots.filter((s) => s.start >= Date.now() + 48 * HOUR);
  const r = await worker.fetch(postJson('/api/book', { name: 'Dana Reyes', email: 'dana@acme.example', business: 'Acme <b>Plumbing</b>', timezone: 'America/Chicago', startsAt: open[4].start, ...who }), env, ctx);
  assert.equal(r.status, 200);
  const m = await env.DB.prepare('SELECT * FROM meetings ORDER BY id DESC LIMIT 1').first();
  return { m, open };
}

test('dueReminder: 24 hours before, then an hour before, never for a call booked moments ago', () => {
  const start = Date.UTC(2027, 0, 12, 23);
  const m = { status: 'booked', prospect_email: 'a@b.example', starts_at: start, created_at: start - 5 * 24 * HOUR };
  assert.equal(dueReminder(m, start - 25 * HOUR), null);
  assert.equal(dueReminder(m, start - 24 * HOUR + 60e3), 'day');
  assert.equal(dueReminder({ ...m, reminder_day_at: 1 }, start - 20 * HOUR), null);
  assert.equal(dueReminder({ ...m, reminder_day_at: 1 }, start - 59 * 60e3), 'hour');
  assert.equal(dueReminder(m, start - 50 * 60e3), 'hour', 'a missed day-before reminder is not sent next to the hour-before one');
  assert.equal(dueReminder({ ...m, reminder_hour_at: 1 }, start - 30 * 60e3), null);
  assert.equal(dueReminder(m, start + 60e3), null, 'not after the start');
  assert.equal(dueReminder({ ...m, status: 'canceled' }, start - 30 * 60e3), null);
  // booked 30 hours ahead: the confirmation is fresh, so no "tomorrow" reminder; the hour-before one still goes
  const late = { ...m, created_at: start - 30 * HOUR };
  assert.equal(dueReminder(late, start - 23 * HOUR), null);
  assert.equal(dueReminder(late, start - 40 * 60e3), 'hour');
  // booked 2 hours ahead: no reminder at all
  assert.equal(dueReminder({ ...m, created_at: start - 2 * HOUR }, start - 40 * 60e3), null);
});

test('the confirmation email has the reschedule link; the cron sends each reminder once, with Meet and reschedule links', async () => {
  const env = mkEnv();
  const mail = captureMail();
  try {
    const { m } = await book(env);
    assert.match(m.manage_token, /^[A-Za-z0-9_-]{30,}$/);
    assert.equal(m.prospect_tz, 'America/Chicago');
    const confirm = mail.sent.find((x) => x.to.includes('dana@acme.example'));
    assert.ok(confirm.text.includes(`${BASE}/m/${m.manage_token}`), 'confirmation links to the reschedule page');
    assert.ok(!/Just reply to this email/.test(confirm.text));
    mail.sent.length = 0;

    // a long way off: nothing
    assert.equal((await sendDueReminders(env, { now: m.starts_at - 30 * HOUR })).sent, 0);
    // 24 hours before: the day-before reminder, once
    const dayRun = m.starts_at - 24 * HOUR + 5 * 60e3;
    assert.equal((await sendDueReminders(env, { now: dayRun })).sent, 1);
    assert.equal((await sendDueReminders(env, { now: dayRun + 10 * 60e3 })).sent, 0, 'never twice');
    const day = mail.sent[0];
    assert.deepEqual(day.to, ['dana@acme.example']);
    assert.match(day.subject, /^Reminder: your call with Gleyde Marketing tomorrow at \d+:\d\d [AP]M CST$/, 'in the time zone they booked from');
    assert.ok(day.text.includes(m.video_link) && day.text.includes(`${BASE}/m/${m.manage_token}`));
    assert.ok(day.html.includes('Pick a new time') && day.html.includes('Join the Google Meet call'));
    assert.equal(day.reply_to, BRAND.contactEmail);
    // an hour before: the second one
    assert.equal((await sendDueReminders(env, { now: m.starts_at - 55 * 60e3 })).sent, 1);
    assert.match(mail.sent[1].subject, /^Starting soon: your call with Gleyde Marketing at /);
    assert.equal((await sendDueReminders(env, { now: m.starts_at - 45 * 60e3 })).sent, 0);
    const row = await env.DB.prepare('SELECT reminder_day_at, reminder_hour_at FROM meetings WHERE id = ?').bind(m.id).first();
    assert.ok(row.reminder_day_at && row.reminder_hour_at);
    assert.equal(mail.sent.length, 2, 'no team email, no report: only the two reminders');
  } finally { mail.restore(); }
});

test('a failed reminder is tried again on the next run; no email provider means nothing is claimed', async () => {
  const env = mkEnv();
  const ok = captureMail();
  let m;
  try { ({ m } = await book(env)); } finally { ok.restore(); }
  const bad = captureMail(true);
  try {
    const r = await sendDueReminders(env, { now: m.starts_at - 23 * HOUR });
    assert.equal(r.sent, 0);
    assert.equal(r.failed.length, 1);
    assert.equal(await env.DB.prepare('SELECT reminder_day_at FROM meetings WHERE id = ?').bind(m.id).first('reminder_day_at'), null);
  } finally { bad.restore(); }
  const good = captureMail();
  try { assert.equal((await sendDueReminders(env, { now: m.starts_at - 22 * HOUR })).sent, 1); } finally { good.restore(); }
  const noEmail = { ...env, RESEND_API_KEY: undefined };
  assert.equal((await sendDueReminders(noEmail, { now: m.starts_at - 50 * 60e3 })).sent, 0);
  assert.equal(await env.DB.prepare('SELECT reminder_hour_at FROM meetings WHERE id = ?').bind(m.id).first('reminder_hour_at'), null);
});

test('reminder HTML escapes what the prospect typed', () => {
  const m = { starts_at: Date.UTC(2027, 0, 12, 23), prospect_name: '<img src=x onerror=alert(1)>', video_link: 'https://meet.google.com/abc-defg-hij', manage_token: 'tok_tok_tok_tok_tok_tok_tok', prospect_tz: 'America/New_York' };
  const { html, text } = reminderEmail('day', m, { now: m.starts_at - 24 * HOUR, base: BASE });
  assert.ok(!html.includes('<img src=x'));
  assert.ok(html.includes('&lt;img'));
  assert.match(text, /Tuesday, January 12/);
});

test('the daily cron sends no reminders, the reminder cron sends them', async () => {
  const env = mkEnv();
  const mail = captureMail();
  try {
    await book(env);
    // pretend the call is 50 minutes away and was booked days ago
    const start = Date.now() + 50 * 60e3;
    await env.DB.prepare('UPDATE meetings SET starts_at = ?, ends_at = ?, created_at = ?').bind(start, start + 15 * 60e3, start - 5 * 24 * HOUR).run();
    mail.sent.length = 0;
    const waits = [];
    await worker.scheduled({ cron: '0 13 * * *' }, env, { waitUntil: (p) => waits.push(p) });
    await Promise.all(waits);
    assert.equal(mail.sent.length, 0);
    await worker.scheduled({ cron: REMINDERS.cron }, env, { waitUntil: (p) => waits.push(p) });
    await Promise.all(waits);
    assert.equal(mail.sent.length, 1);
    assert.match(mail.sent[0].subject, /^Starting soon/);
  } finally { mail.restore(); }
});

test('/m/<token>: shows the call, moves it with one click, and tells the team', async () => {
  const env = mkEnv();
  const mail = captureMail();
  try {
    const { m, open } = await book(env);
    await env.DB.prepare('UPDATE meetings SET reminder_day_at = 1 WHERE id = ?').bind(m.id).run();
    mail.sent.length = 0;
    const path = `/m/${m.manage_token}`;
    const page = await worker.fetch(new Request(BASE + path), env, ctx);
    assert.equal(page.status, 200);
    assert.equal(page.headers.get('cache-control'), 'no-store');
    assert.match(page.headers.get('x-robots-tag') || '', /noindex/);
    const html = await page.text();
    assert.ok(html.includes('Pick a new time') && html.includes('Cancel the call'));
    assert.ok(!/style=|<script/.test(html), 'CSP: no inline styles or scripts');
    assert.ok(html.includes(`value="${open[8].start}"`), 'open times are offered');
    assert.ok(!html.includes(`value="${m.starts_at}"`), 'not its own time');
    assert.equal(await env.DB.prepare('SELECT starts_at FROM meetings WHERE id = ?').bind(m.id).first('starts_at'), m.starts_at, 'opening the link changes nothing');

    assert.equal((await worker.fetch(postForm(path, { action: 'move', start: String(open[8].start) }, 'https://evil.example'), env, ctx)).status, 403);
    assert.equal((await worker.fetch(postForm(path, { action: 'move', start: String(open[8].start + 1) }), env, ctx)).status, 409);
    const moved = await worker.fetch(postForm(path, { action: 'move', start: String(open[8].start) }), env, ctx);
    assert.equal(moved.status, 200);
    assert.match(await moved.text(), /You’re all set/);
    const row = await env.DB.prepare('SELECT * FROM meetings WHERE id = ?').bind(m.id).first();
    assert.equal(row.starts_at, open[8].start);
    assert.equal(row.status, 'booked');
    assert.equal(row.reschedules, 1);
    assert.equal(row.reminder_day_at, null, 'reminders start over for the new time');
    assert.equal(row.booked_by, m.booked_by, 'the booking keeps its caller credit');
    const toProspect = mail.sent.find((x) => x.to.includes('dana@acme.example'));
    assert.match(toProspect.subject, /^New time for your call/);
    assert.match(Buffer.from(toProspect.attachments[0].content, 'base64').toString(), /SEQUENCE:1/);
    const toTeam = mail.sent.find((x) => x.to.includes(BRAND.ownersInbox));
    assert.match(toTeam.subject, /^Meeting moved: /);
    // the old time is open again
    const slots = await (await worker.fetch(new Request(BASE + '/api/slots'), env, ctx)).json();
    assert.ok(slots.slots.some((s) => s.start === m.starts_at));
    assert.ok(!slots.slots.some((s) => s.start === open[8].start));
  } finally { mail.restore(); }
});

test('/m/<token>: cancel, a missed call can be rebooked, too many moves, unknown link', async () => {
  const env = mkEnv();
  const mail = captureMail();
  try {
    const { m, open } = await book(env);
    const path = `/m/${m.manage_token}`;
    // the team marked a no-show: the same link offers new times, and picking one books it again
    await env.DB.prepare("UPDATE meetings SET status = 'no_show' WHERE id = ?").bind(m.id).run();
    const missed = await (await worker.fetch(new Request(BASE + path), env, ctx)).text();
    assert.match(missed, /We missed you/);
    assert.ok(!missed.includes('Cancel the call'));
    assert.equal((await worker.fetch(postForm(path, { action: 'move', start: String(open[10].start) }), env, ctx)).status, 200);
    assert.equal(await env.DB.prepare('SELECT status FROM meetings WHERE id = ?').bind(m.id).first('status'), 'booked');
    assert.ok(mail.sent.some((x) => /rebooked after a no-show/.test(x.subject)));

    // cancel
    const c = await worker.fetch(postForm(path, { action: 'cancel' }), env, ctx);
    assert.match(await c.text(), /Your call is canceled/);
    assert.equal(await env.DB.prepare('SELECT status FROM meetings WHERE id = ?').bind(m.id).first('status'), 'canceled');
    assert.ok(mail.sent.some((x) => /^Meeting canceled by the prospect/.test(x.subject)));
    assert.match(await (await worker.fetch(new Request(BASE + path), env, ctx)).text(), /This call is canceled/);
    assert.equal((await worker.fetch(postForm(path, { action: 'move', start: String(open[12].start) }), env, ctx)).status, 303, 'a canceled call is not moved');

    // moved too many times: the page asks them to write instead
    await env.DB.prepare("UPDATE meetings SET status = 'booked', reschedules = ? WHERE id = ?").bind(REMINDERS.maxReschedules, m.id).run();
    const full = await (await worker.fetch(new Request(BASE + path), env, ctx)).text();
    assert.match(full, /moved a few times already/);
    assert.equal((await worker.fetch(postForm(path, { action: 'move', start: String(open[12].start) }), env, ctx)).status, 303);

    assert.equal((await worker.fetch(new Request(BASE + '/m/nosuchtokennosuchtoken00'), env, ctx)).status, 404);
  } finally { mail.restore(); }
});

test('reminders carry the New Year rate deadline while it is on, and drop it after Jan 31, 2027', () => {
  const m = { starts_at: Date.UTC(2027, 0, 12, 23), prospect_name: 'Dana', video_link: 'https://meet.google.com/abc-defg-hij', manage_token: 'tok_tok_tok_tok_tok_tok_tok', prospect_tz: 'America/New_York' };
  const on = reminderEmail('day', m, { now: m.starts_at - 24 * HOUR, base: BASE });
  assert.match(on.text, /New Year rate: plans from \$500 a month if you sign by January 31, 2027 \(20 days left\)/);
  assert.match(on.html, /New Year rate: plans from \$500 a month if you sign by January 31, 2027/);
  const late = { ...m, starts_at: Date.UTC(2027, 1, 3, 18) };
  const off = reminderEmail('hour', late, { now: late.starts_at - HOUR, base: BASE });
  assert.doesNotMatch(off.text + off.html, /New Year/);
});
