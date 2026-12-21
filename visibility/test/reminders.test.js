// Meeting reminders (24 hours and 1 hour before) and the prospect's "Pick a new time" page (/m/<token>).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';
import { makeD1 } from './d1shim.js';
import { dueReminder, reminderEmail, sendDueReminders, bookerNoteDue, bookerNoteFrom, bookerNoteEmail } from '../src/reminders.js';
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

// ---------- the morning-of note to the caller who booked the meeting ----------

test('caller note: due at 9 AM Eastern on the day of the call, the evening before for an early call, once', () => {
  assert.equal(REMINDERS.bookerMorningHour, 9);
  const start = Date.UTC(2027, 0, 12, 23, 30); // Tuesday January 12, 6:30 PM Eastern
  const m = { status: 'booked', starts_at: start, created_at: start - 3 * 24 * HOUR };
  assert.equal(bookerNoteFrom(m), Date.UTC(2027, 0, 12, 14), '9 AM Eastern that day');
  assert.equal(bookerNoteDue(m, Date.UTC(2027, 0, 12, 13, 55)), false, 'not before 9');
  assert.equal(bookerNoteDue(m, Date.UTC(2027, 0, 12, 14, 5)), true);
  assert.equal(bookerNoteDue(m, Date.UTC(2027, 0, 12, 20)), true, 'a late cron still sends it that afternoon');
  assert.equal(bookerNoteDue(m, start - 30 * 60e3), false, 'not when the call is about to start');
  assert.equal(bookerNoteDue(m, start + 60e3), false);
  assert.equal(bookerNoteDue({ ...m, reminder_booker_at: 1 }, Date.UTC(2027, 0, 12, 14, 5)), false, 'once');
  assert.equal(bookerNoteDue({ ...m, status: 'canceled' }, Date.UTC(2027, 0, 12, 14, 5)), false);
  // booked that same morning after 9: the caller has just spoken to them
  assert.equal(bookerNoteDue({ ...m, created_at: Date.UTC(2027, 0, 12, 15) }, Date.UTC(2027, 0, 12, 16)), false);
  // a 10 AM call: 6 PM Eastern the evening before
  const early = { status: 'booked', starts_at: Date.UTC(2027, 0, 12, 15), created_at: start - 5 * 24 * HOUR };
  assert.equal(bookerNoteFrom(early), Date.UTC(2027, 0, 11, 23));
  assert.equal(bookerNoteDue(early, Date.UTC(2027, 0, 11, 22, 50)), false);
  assert.equal(bookerNoteDue(early, Date.UTC(2027, 0, 11, 23, 10)), true);
  // summer time: 9 AM Eastern is 13:00 UTC
  assert.equal(bookerNoteFrom({ starts_at: Date.UTC(2027, 6, 13, 22) }), Date.UTC(2027, 6, 13, 13));
  // switched off in config.js
  const hour = REMINDERS.bookerMorningHour;
  REMINDERS.bookerMorningHour = null;
  try { assert.equal(bookerNoteDue(m, Date.UTC(2027, 0, 12, 14, 5)), false); } finally { REMINDERS.bookerMorningHour = hour; }
});

test('caller note: the words (their names, the time in their zone, the number from the closing brief, no price or owner names)', () => {
  const start = Date.UTC(2027, 0, 12, 23, 30);
  const m = { starts_at: start, prospect_name: 'Dana Reyes', business: 'Acme Plumbing', booker_name: 'Alex Rivera', timezone: 'America/Chicago', phone_norm: '9185550100', brief: JSON.stringify({ bestPhone: '918-555-0142' }) };
  const { subject, text } = bookerNoteEmail(m, { now: Date.UTC(2027, 0, 12, 14, 5), base: BASE + '/' });
  assert.equal(subject, 'Today at 5:30 PM CST: confirm your meeting with Acme Plumbing');
  assert.match(text, /^Hi Alex,/);
  assert.match(text, /with Dana at Acme Plumbing is today at 5:30 PM CST \(their time\)/);
  assert.match(text, /"Hi Dana, it's Alex with Gleyde Marketing\. Just confirming our 15-minute video call today at 5:30 PM CST\./);
  assert.match(text, /Best number: 918-555-0142/);
  assert.match(text, /only if they told you a text is fine/);
  assert.ok(text.includes(`${BASE}/team/#/calendar`));
  assert.doesNotMatch(text, /\$\d|%|\bSam\b|Tristan|undefined|null/);
  assert.doesNotMatch(subject + text, /[\u2014\u2015]/);
  // no name on the booking, no number in the brief, sent the evening before
  const bare = bookerNoteEmail({ ...m, prospect_name: null, brief: null, starts_at: Date.UTC(2027, 0, 12, 15) }, { now: Date.UTC(2027, 0, 11, 23, 10), base: BASE });
  assert.equal(bare.subject, 'Tomorrow at 9:00 AM CST: confirm your meeting with Acme Plumbing');
  assert.match(bare.text, /with Acme Plumbing is tomorrow at 9:00 AM CST/);
  assert.match(bare.text, /"Hi, it's Alex with/);
  assert.match(bare.text, /Best number: \(918\) 555-0100/, 'falls back to the lead\'s own number');
  assert.match(bare.text, /quick call before then/);
});

test('caller note: the cron sends it once to the caller who booked, never for owner or website bookings or a do-not-call number', async () => {
  const env = mkEnv();
  const start = Date.UTC(2027, 0, 12, 23, 30), nine = Date.UTC(2027, 0, 12, 14, 5);
  const user = (email, name, role, active = 1) => env.DB.prepare("INSERT INTO users (email, name, role, pass_hash, salt, active, created_at) VALUES (?, ?, ?, 'x', 'x', ?, 0)").bind(email, name, role, active).run().then((r) => r.meta.last_row_id);
  const owner = await user('sam@gleyde.test', 'Sam Eyde III', 'admin');
  const alex = await user('alex@gleyde.test', 'Alex Rivera', 'caller');
  const gone = await user('gone@gleyde.test', 'Gone Caller', 'caller', 0);
  let n = 0;
  // every meeting already had its day-before reminder, so only the caller note is in play
  const meeting = async (bookedBy, business, { phone = `91855501${10 + n}`, at = start + n * 30 * 60e3, brief = null } = {}) => {
    n++;
    const lead = (await env.DB.prepare("INSERT INTO leads (created_at, updated_at, source, business, phone, phone_norm, timezone, status) VALUES (0, 0, 'import', ?, ?, ?, 'America/Chicago', 'Meeting Booked')").bind(business, phone, phone).run()).meta.last_row_id;
    return (await env.DB.prepare("INSERT INTO meetings (lead_id, booked_by, starts_at, ends_at, prospect_name, prospect_email, video_link, status, created_at, brief, manage_token, reminder_day_at) VALUES (?, ?, ?, ?, 'Dana Reyes', 'dana@acme.example', 'https://meet.google.com/abc-defg-hij', 'booked', ?, ?, ?, 1)")
      .bind(lead, bookedBy, at, at + 15 * 60e3, start - 4 * 24 * HOUR, brief, `tok_${n}_tok_tok_tok_tok_tok_tok`).run()).meta.last_row_id;
  };
  const { ensureReminderSchema } = await import('../src/reminders.js');
  await ensureReminderSchema(env);
  const mine = await meeting(alex, 'Acme Plumbing', { brief: JSON.stringify({ bestPhone: '918-555-0142' }) });
  const ownerBooked = await meeting(owner, 'Owner Booked Co');
  const website = await meeting(0, 'Website Booked Co');
  const left = await meeting(gone, 'Left Caller Co');
  const dnc = await meeting(alex, 'Do Not Call Co', { phone: '9185550199' });
  await env.DB.prepare("INSERT INTO dnc (phone_norm, reason, added_by, created_at) VALUES ('9185550199', 'asked', ?, 0)").bind(owner).run();
  const at = (id) => env.DB.prepare('SELECT reminder_booker_at FROM meetings WHERE id = ?').bind(id).first('reminder_booker_at');

  const mail = captureMail();
  try {
    // before 9 AM Eastern: nothing
    let r = await sendDueReminders(env, { now: nine - 30 * 60e3 });
    assert.equal(r.bookerNotes, 0); assert.equal(mail.sent.length, 0);
    r = await sendDueReminders(env, { now: nine });
    assert.equal(r.sent, 0, 'no prospect reminder is due at 9 AM');
    assert.equal(r.bookerNotes, 1);
    assert.equal(mail.sent.length, 1, 'one email: the caller who booked');
    assert.deepEqual(mail.sent[0].to, ['alex@gleyde.test']);
    assert.equal(mail.sent[0].reply_to, BRAND.contactEmail);
    assert.match(mail.sent[0].subject, /^Today at 5:30 PM CST: confirm your meeting with Acme Plumbing$/);
    assert.match(mail.sent[0].text, /Best number: 918-555-0142/);
    assert.equal(mail.sent[0].html, undefined, 'plain text');
    assert.equal(await at(mine), nine);
    assert.equal(await at(ownerBooked), null, 'an owner who booked the call runs it: no note');
    assert.equal(await at(website), null, 'website bookings have no caller');
    assert.equal(await at(left), null, 'a deactivated caller gets nothing');
    assert.equal(await at(dnc), nine, 'a do-not-call number is marked done without an email');
    // never twice
    r = await sendDueReminders(env, { now: nine + 10 * 60e3 });
    assert.equal(r.bookerNotes, 0); assert.equal(mail.sent.length, 1);
  } finally { mail.restore(); }

  // a failed send is tried again on the next run
  await env.DB.prepare('UPDATE meetings SET reminder_booker_at = NULL WHERE id = ?').bind(mine).run();
  const bad = captureMail(true);
  try {
    const r = await sendDueReminders(env, { now: nine + 20 * 60e3 });
    assert.equal(r.bookerNotes, 0);
    assert.deepEqual(r.failed.map((f) => f.kind), ['booker']);
    assert.equal(await at(mine), null);
  } finally { bad.restore(); }
  const good = captureMail();
  try { assert.equal((await sendDueReminders(env, { now: nine + 30 * 60e3 })).bookerNotes, 1); } finally { good.restore(); }

  // the prospect moves the call: the note starts over for the new time
  const tok = await env.DB.prepare('SELECT manage_token FROM meetings WHERE id = ?').bind(mine).first('manage_token');
  const open = (await (await worker.fetch(new Request(BASE + '/api/slots'), env, ctx)).json()).slots;
  const quiet = captureMail();
  try {
    await env.DB.prepare('UPDATE meetings SET starts_at = ?, ends_at = ? WHERE id = ?').bind(Date.now() + 30 * HOUR, Date.now() + 30 * HOUR + 15 * 60e3, mine).run();
    assert.equal((await worker.fetch(postForm(`/m/${tok}`, { action: 'move', start: String(open[6].start) }), env, ctx)).status, 200);
  } finally { quiet.restore(); }
  assert.equal(await at(mine), null);
});
