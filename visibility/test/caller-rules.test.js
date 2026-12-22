// Caller terms (the tick box), the first-week rule, niches on hold and the owners' "Needs you" lines that
// came out of the Dec 21 2026 gaps review.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';
import { hashPassword } from '../src/cc/auth.js';
import { idleDays, approvedEmail, firstCallsEmail } from '../src/cc/api.js';
import { homeData } from '../src/cc/home.js';
import { makeD1, acceptTerms } from './d1shim.js';
import { readFileSync } from 'node:fs';
import { BRAND, CALLER_TERMS, CALLER_RULES, CALLER_GOALS, MEETINGS } from '../src/config.js';

const BASE = 'https://visibility.test';
const ctx = { waitUntil: () => {} };
const PW = 'correct horse battery staple';
const DAY = 86400e3;

async function setup({ agreed = true } = {}) {
  const env = { DB: makeD1(), SITE_URL: BASE };
  const h = await hashPassword(PW);
  const add = (email, name, role, key = null) => env.DB.prepare('INSERT INTO users (email, name, role, pass_hash, salt, payout_key, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)').bind(email, name, role, h.hash, h.salt, key, Date.now()).run();
  await add('sam@gleyde.test', 'Sam Eyde III', 'admin', 'sam');
  await add('tristan@gleyde.test', 'Tristan Kerr', 'admin', 'tristan');
  await add('alex@gleyde.test', 'Alex Caller', 'caller');
  await add('bo@gleyde.test', 'Bo Caller', 'caller');
  if (agreed) await acceptTerms(env);
  const cookies = {};
  for (const who of ['sam', 'tristan', 'alex', 'bo']) {
    const r = await worker.fetch(new Request(BASE + '/api/cc/login', { method: 'POST', headers: { 'content-type': 'application/json', origin: BASE, 'cf-connecting-ip': '192.0.2.' + who.length }, body: JSON.stringify({ email: `${who}@gleyde.test`, password: PW }) }), env, ctx);
    assert.equal(r.status, 200, who);
    cookies[who] = r.headers.get('set-cookie').split(';')[0];
  }
  const api = async (who, method, path, body) => {
    const headers = { origin: BASE, cookie: cookies[who] || '' };
    if (body !== undefined) headers['content-type'] = 'application/json';
    const res = await worker.fetch(new Request(BASE + '/api/cc' + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }), env, ctx);
    return { status: res.status, body: await res.json() };
  };
  const id = async (name) => env.DB.prepare('SELECT id FROM users WHERE name LIKE ?').bind(name + '%').first('id');
  return { env, api, id };
}

// every email the Worker sends goes here instead of Resend
function captureMail(env) {
  const sent = [];
  const orig = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    if (String(url) === 'https://api.resend.com/emails') { sent.push(JSON.parse(init.body)); return new Response('{}', { status: 200 }); }
    return orig(url, init);
  };
  env.RESEND_API_KEY = 're_test'; env.EMAIL_FROM = 'Gleyde Marketing <noreply@gleydemarketing.test>';
  return { sent, restore: () => { globalThis.fetch = orig; delete env.RESEND_API_KEY; delete env.EMAIL_FROM; } };
}

// the first-week rule starts on a fixed day (CALLER_RULES.from); tests run it as if it had always been on
function ruleAlwaysOn(t) {
  const from = CALLER_RULES.from;
  CALLER_RULES.from = 0;
  t.after(() => { CALLER_RULES.from = from; });
}

test('caller terms: plain words, no price, no pay rate, and nothing that names an owner', () => {
  assert.match(CALLER_TERMS.version, /^\d{4}-\d{2}-\d{2}/);
  assert.ok(CALLER_TERMS.points.length >= 6 && CALLER_TERMS.points.length <= 10, 'one screen');
  const all = CALLER_TERMS.points.join(' ');
  assert.match(all, /18 or older/);
  assert.match(all, /independent contractor/i);
  assert.match(all, /commission/i);
  assert.match(all, /Do not call/i);
  assert.match(all, /W-9/);
  assert.doesNotMatch(all, /\$\d|\d+ ?%|percent/i, 'no price and no rate: each caller sees their own rate on Home');
  assert.doesNotMatch(all, /\bSam\b|Tristan|Eyde|Kerr/, 'no owner names');
  assert.doesNotMatch(all, /[\u2014\u2015]/, 'no long dashes');
  for (const p of CALLER_TERMS.points) assert.ok(p.length <= 320, `short enough to read: ${p}`);
});

test('caller terms: a caller who has not agreed to the current version can do nothing else until they do', async () => {
  const { env, api, id } = await setup({ agreed: false });
  const alex = await id('Alex');

  // the terms are public (the Create account form shows them before anyone has an account)
  const pub = await worker.fetch(new Request(BASE + '/api/cc/terms'), env, ctx);
  assert.equal(pub.status, 200);
  assert.deepEqual((await pub.json()).terms, CALLER_TERMS);

  // /me still answers, and says the terms are needed
  let me = await api('alex', 'GET', '/me');
  assert.equal(me.status, 200);
  assert.equal(me.body.user.needsTerms, true);
  assert.deepEqual(me.body.config.callerTerms, CALLER_TERMS);

  // everything else is refused by the server, reads and writes
  for (const [method, path, body] of [['GET', '/home'], ['GET', '/leads'], ['POST', '/leads/next', {}], ['GET', '/me/niches'], ['PUT', '/me/niche', { niche: 'Dentists' }], ['GET', '/slots'], ['GET', '/payouts']]) {
    const r = await api('alex', method, path, body);
    assert.equal(r.status, 403, `${method} ${path}`);
    assert.equal(r.body.needTerms, true, `${method} ${path}`);
    assert.equal(r.body.error, 'Read and agree to the caller terms first.');
  }

  // agreeing: the box must be ticked and the version must be the one on the server
  assert.equal((await api('alex', 'POST', '/me/terms', {})).status, 400);
  assert.equal((await api('alex', 'POST', '/me/terms', { agree: 'yes', version: CALLER_TERMS.version })).status, 400, 'a real tick, not a truthy string');
  const stale = await api('alex', 'POST', '/me/terms', { agree: true, version: '2020-01-01' });
  assert.equal(stale.status, 409);
  assert.deepEqual(stale.body.terms, CALLER_TERMS, 'the newer terms come back so the page can show them');
  assert.equal(await env.DB.prepare('SELECT terms_version FROM users WHERE id = ?').bind(alex).first('terms_version'), null);
  const before = Date.now();
  const ok = await api('alex', 'POST', '/me/terms', { agree: true, version: CALLER_TERMS.version });
  assert.equal(ok.status, 200);
  const row = await env.DB.prepare('SELECT terms_version, terms_at FROM users WHERE id = ?').bind(alex).first();
  assert.equal(row.terms_version, CALLER_TERMS.version);
  assert.ok(row.terms_at >= before);
  assert.equal(await env.DB.prepare("SELECT COUNT(*) n FROM activity_log WHERE action = 'terms_accepted' AND target = 'Alex Caller'").first('n'), 1, 'owners see it on the Activity tab');

  // and now the app works
  me = await api('alex', 'GET', '/me');
  assert.equal(me.body.user.needsTerms, false);
  assert.equal((await api('alex', 'GET', '/home')).status, 200);
  // Bo has not agreed yet and is still held back; one caller agreeing changes nothing for another
  assert.equal((await api('bo', 'GET', '/home')).status, 403);

  // owners are not callers: never asked, never blocked
  const sam = await api('sam', 'GET', '/me');
  assert.equal(sam.body.user.needsTerms, false);
  assert.equal((await api('sam', 'GET', '/home')).status, 200);
  // the Team page shows owners who has agreed
  const users = (await api('sam', 'GET', '/users')).body;
  assert.equal(users.termsVersion, CALLER_TERMS.version);
  assert.equal(users.users.find((u) => u.id === alex).terms_version, CALLER_TERMS.version);
  assert.equal(users.users.find((u) => u.name === 'Bo Caller').terms_version, null);

  // a new version asks everyone again
  await env.DB.prepare("UPDATE users SET terms_version = '2020-01-01' WHERE id = ?").bind(alex).run();
  assert.equal((await api('alex', 'GET', '/me')).body.user.needsTerms, true);
  assert.equal((await api('alex', 'GET', '/home')).status, 403);

  // a temporary password comes first: change it, then the terms
  await env.DB.prepare('UPDATE users SET must_change_pw = 1 WHERE id = ?').bind(alex).run();
  const pw = await api('alex', 'GET', '/home');
  assert.equal(pw.status, 403);
  assert.equal(pw.body.mustChangePassword, true);
  assert.equal(pw.body.needTerms, undefined);
});

test('create account: the caller terms box must be ticked, for the version on the server, and it is saved', async () => {
  const { env } = await setup();
  let ip = 30;
  const post = (body) => worker.fetch(new Request(BASE + '/api/cc/signup', { method: 'POST', headers: { 'content-type': 'application/json', origin: BASE, 'cf-connecting-ip': `198.51.100.${ip++}` }, body: JSON.stringify(body) }), env, ctx);
  const base = { name: 'Dee New', email: 'dee@example.org', password: 'a long enough password' };
  const count = () => env.DB.prepare("SELECT COUNT(*) n FROM users WHERE email = 'dee@example.org'").first('n');

  const noTick = await post(base);
  assert.equal(noTick.status, 400);
  assert.equal((await noTick.json()).error, 'Tick the box to agree to the caller terms.');
  assert.equal((await post({ ...base, agree: 'true', termsVersion: CALLER_TERMS.version })).status, 400);
  const stale = await post({ ...base, agree: true, termsVersion: '2020-01-01' });
  assert.equal(stale.status, 409);
  assert.deepEqual((await stale.json()).terms, CALLER_TERMS);
  assert.equal(await count(), 0, 'no account is made without the tick');

  const before = Date.now();
  assert.equal((await post({ ...base, agree: true, termsVersion: CALLER_TERMS.version })).status, 200);
  const row = await env.DB.prepare("SELECT role, active, terms_version, terms_at FROM users WHERE email = 'dee@example.org'").first();
  assert.equal(row.role, 'caller'); assert.equal(row.active, 0);
  assert.equal(row.terms_version, CALLER_TERMS.version);
  assert.ok(row.terms_at >= before);
});

test('first-week rule: days are counted from approval, never before the rule began', () => {
  const t = Date.UTC(2027, 0, 20, 12);
  assert.equal(CALLER_RULES.firstCallDays, 7);
  assert.equal(idleDays({ approved_at: t - 8 * DAY, created_at: t - 30 * DAY }, t), 8, 'from the day an owner approved the account');
  assert.equal(idleDays({ approved_at: null, created_at: t - 3 * DAY }, t), 3, 'older accounts: from the day they signed up');
  // approved long before the rule: the count starts the day the rule began, so nobody is late on day one
  const early = CALLER_RULES.from + 2 * DAY + 3600e3;
  assert.equal(idleDays({ approved_at: CALLER_RULES.from - 40 * DAY }, early), 2);
  assert.equal(idleDays({ approved_at: CALLER_RULES.from - 40 * DAY }, CALLER_RULES.from - DAY), 0, 'never negative');
});

test('first-week rule: owners see who has not called, send one reminder (asked first on the page), and nothing is automatic', async (t) => {
  ruleAlwaysOn(t);
  const { env, api, id } = await setup();
  const alex = await id('Alex'), bo = await id('Bo'), sam = await id('Sam');
  const now = Date.now();
  await env.DB.prepare('UPDATE users SET approved_at = ? WHERE id = ?').bind(now - 8 * DAY - 3600e3, alex).run();
  await env.DB.prepare('UPDATE users SET approved_at = ? WHERE id = ?').bind(now - 2 * DAY - 3600e3, bo).run();

  // Team page data
  let list = (await api('sam', 'GET', '/users')).body;
  assert.deepEqual(list.rules, { firstCallDays: 7 });
  const row = (uid) => list.users.find((u) => u.id === uid);
  assert.equal(row(alex).idle_days, 8); assert.equal(row(alex).calls, 0);
  assert.equal(row(bo).idle_days, 2);
  assert.equal(row(sam).idle_days, null, 'owners are not on the first-week clock');

  // owners' Home: only the caller who is past the 7 days
  let home = (await api('sam', 'GET', '/home')).body;
  assert.deepEqual(home.actions.noCallsYet, [{ id: alex, name: 'Alex Caller', days: 8, nudgedAt: null }]);

  // callers' Home: their own countdown, and nothing about anyone else
  const alexHome = (await api('alex', 'GET', '/home')).body;
  assert.deepEqual(alexHome.firstWeek, { days: 7, daysLeft: 0 });
  assert.equal(alexHome.w9, false);
  const boHome = (await api('bo', 'GET', '/home')).body;
  assert.deepEqual(boHome.firstWeek, { days: 7, daysLeft: 5 });
  assert.ok(!/Alex/.test(JSON.stringify(boHome)), 'a caller never sees another caller');
  assert.equal(boHome.actions, undefined, 'and never the owners\' list');
  // an owner looking at the caller version of Home is not a new caller
  const lens = (await api('sam', 'GET', '/home?as=caller')).body;
  assert.equal(lens.firstWeek, null); assert.equal(lens.w9, null);

  // the reminder: owners only, active callers with no calls only
  assert.equal((await api('alex', 'POST', `/users/${alex}/nudge`, {})).status, 403);
  assert.equal((await api('sam', 'POST', `/users/${alex}/nudge`, {})).status, 503, 'no email provider: said plainly, nothing claimed');
  assert.equal(await env.DB.prepare('SELECT nudged_at FROM users WHERE id = ?').bind(alex).first('nudged_at'), null);
  const mail = captureMail(env);
  try {
    assert.equal((await api('sam', 'POST', `/users/${sam}/nudge`, {})).status, 400);
    assert.equal((await api('sam', 'POST', '/users/9999/nudge', {})).status, 404);
    assert.equal(mail.sent.length, 0);
    const sent = await api('sam', 'POST', `/users/${alex}/nudge`, {});
    assert.equal(sent.status, 200, JSON.stringify(sent.body));
    assert.equal(sent.body.message, 'Reminder sent to Alex Caller.');
    assert.equal(mail.sent.length, 1);
    const m = mail.sent[0];
    assert.deepEqual(m.to, ['alex@gleyde.test']);
    assert.equal(m.reply_to, BRAND.contactEmail);
    assert.equal(m.subject, 'Ready for your first calls?');
    assert.match(m.text, /^Hi Alex,/);
    assert.match(m.text, /open for 8 days and no calls are logged yet/);
    assert.match(m.text, /first 7 days/);
    assert.doesNotMatch(m.text, /\$\d|%|\bSam\b|Tristan/, 'no pay, no price, no owner names');
    assert.doesNotMatch(m.text, /[\u2014\u2015]/);
    assert.ok(await env.DB.prepare('SELECT nudged_at FROM users WHERE id = ?').bind(alex).first('nudged_at'));
    assert.equal(await env.DB.prepare("SELECT detail FROM activity_log WHERE action = 'caller_nudged' AND target = 'Alex Caller'").first('detail'), 'no calls after 8 days');
    // not twice in a day
    const again = await api('tristan', 'POST', `/users/${alex}/nudge`, {});
    assert.equal(again.status, 409);
    assert.match(again.body.error, /already sent a reminder in the last 24 hours/);
    assert.equal(mail.sent.length, 1);
    // a day later it can be sent again
    await env.DB.prepare('UPDATE users SET nudged_at = ? WHERE id = ?').bind(now - 25 * 3600e3, alex).run();
    assert.equal((await api('sam', 'POST', `/users/${alex}/nudge`, {})).status, 200);
    home = (await api('sam', 'GET', '/home')).body;
    assert.ok(home.actions.noCallsYet[0].nudgedAt >= now, 'Home shows when the last reminder went');

    // once a caller logs a call they are off every list and cannot be reminded
    await env.DB.prepare("INSERT INTO leads (created_at, updated_at, source, business, phone, phone_norm, status, assigned_to) VALUES (0, 0, 'import', 'Acme Plumbing', '918-555-0142', '9185550142', 'New', ?)").bind(alex).run();
    const leadId = await env.DB.prepare('SELECT id FROM leads LIMIT 1').first('id');
    await env.DB.prepare("INSERT INTO calls (lead_id, user_id, outcome, conversation, created_at) VALUES (?, ?, 'no_answer', 0, ?)").bind(leadId, alex, now).run();
    const called = await api('sam', 'POST', `/users/${alex}/nudge`, {});
    assert.equal(called.status, 409);
    assert.match(called.body.error, /already logged calls/);
    list = (await api('sam', 'GET', '/users')).body;
    assert.equal(row(alex).idle_days, null); assert.equal(row(alex).calls, 1);
    assert.deepEqual((await api('sam', 'GET', '/home')).body.actions.noCallsYet, []);
    assert.equal((await api('alex', 'GET', '/home')).body.firstWeek, null, 'the first-week card goes away after the first call');

    // a deactivated caller gets no reminder
    assert.equal((await api('sam', 'PATCH', `/users/${bo}`, { active: false, confirmName: 'Bo Caller' })).status, 200);
    assert.equal((await api('sam', 'POST', `/users/${bo}/nudge`, {})).status, 400);
  } finally { mail.restore(); }
  // nothing above happened on its own: the daily cron changes no account and sends no reminder
  const activeBefore = await env.DB.prepare('SELECT COUNT(*) n FROM users WHERE active = 1').first('n');
  const waits = [];
  await worker.scheduled({ cron: '0 13 * * *' }, env, { waitUntil: (p) => waits.push(p) });
  await Promise.all(waits);
  assert.equal(await env.DB.prepare('SELECT COUNT(*) n FROM users WHERE active = 1').first('n'), activeBefore);
});

test('approving a caller: starts the first-week clock and the email says what happens next', async (t) => {
  ruleAlwaysOn(t);
  const { env, api } = await setup();
  const mail = captureMail(env);
  try {
    const r = await worker.fetch(new Request(BASE + '/api/cc/signup', { method: 'POST', headers: { 'content-type': 'application/json', origin: BASE, 'cf-connecting-ip': '198.51.100.44' }, body: JSON.stringify({ name: 'Dee New', email: 'dee@example.org', password: 'a long enough password', agree: true, termsVersion: CALLER_TERMS.version }) }), env, ctx);
    assert.equal(r.status, 200);
    const dee = (await api('sam', 'GET', '/users')).body.users.find((u) => u.email === 'dee@example.org');
    assert.equal(dee.active, 0); assert.equal(dee.approved_at, null); assert.equal(dee.idle_days, null, 'not on the clock until approved');
    // waiting for approval is not "has not called yet"
    const waiting = (await api('sam', 'GET', '/home')).body.actions;
    assert.deepEqual(waiting.noCallsYet, []);
    assert.deepEqual(waiting.awaitingApproval, [{ id: dee.id, name: 'Dee New' }]);
    mail.sent.length = 0;
    const before = Date.now();
    assert.equal((await api('sam', 'PATCH', `/users/${dee.id}`, { active: true, confirmName: 'Dee New' })).status, 200);
    const row = await env.DB.prepare('SELECT active, approved_at, nudged_at FROM users WHERE id = ?').bind(dee.id).first();
    assert.equal(row.active, 1); assert.ok(row.approved_at >= before); assert.equal(row.nudged_at, null);
    const hello = mail.sent.find((x) => x.to.includes('dee@example.org'));
    assert.ok(hello, 'the caller is told they are approved');
    assert.match(hello.text, /^Hi Dee,/);
    assert.match(hello.text, /Kickoff call/);
    assert.match(hello.text, /first 7 days/);
    assert.match(hello.text, /W-9/);
    assert.match(hello.text, /do not post it in a chat/i);
    assert.doesNotMatch(hello.text, /\$\d|%|\bSam\b|Tristan/);

    // paused and approved again: the clock starts over
    await env.DB.prepare('UPDATE users SET approved_at = ?, nudged_at = ? WHERE id = ?').bind(before - 20 * DAY, before - 10 * DAY, dee.id).run();
    assert.equal((await api('sam', 'GET', '/users')).body.users.find((u) => u.id === dee.id).idle_days, 20);
    assert.equal((await api('sam', 'PATCH', `/users/${dee.id}`, { active: false, confirmName: 'Dee New' })).status, 200);
    const paused = (await api('sam', 'GET', '/home')).body;
    assert.deepEqual(paused.actions.awaitingApproval, [], 'a paused account is not shown as a new sign-up');
    assert.ok(!paused.actions.noCallsYet.some((p) => p.name === 'Dee New'));
    assert.equal((await api('sam', 'PATCH', `/users/${dee.id}`, { active: true, confirmName: 'Dee New' })).status, 200);
    const again = await env.DB.prepare('SELECT approved_at, nudged_at FROM users WHERE id = ?').bind(dee.id).first();
    assert.ok(again.approved_at >= before); assert.equal(again.nudged_at, null);
  } finally { mail.restore(); }
});

test('the two emails read well on their own', () => {
  const a = approvedEmail({ name: 'Jordan Lee' }, BASE);
  assert.match(a, new RegExp(`${BASE}/team/`));
  assert.match(a, /irs\.gov\/forms-pubs\/about-form-w-9/);
  const one = firstCallsEmail({ name: '' }, 1, BASE);
  assert.match(one, /^Hi there,/);
  assert.match(one, /open for 1 day and/);
  for (const text of [a, one]) {
    assert.doesNotMatch(text, /[\u2014\u2015]/);
    assert.doesNotMatch(text, /undefined|null|NaN/);
    assert.match(text, new RegExp(`${BRAND.division}\\n${BRAND.company.replace(/[.,]/g, '\\$&')}$`));
  }
});

test('owners\' Home: a W-9 on file, an owner without saved hours, wrong numbers and the backup reminder', async () => {
  const { env, api, id } = await setup();
  const alex = await id('Alex'), sam = await id('Sam'), tristan = await id('Tristan');

  // W-9: the caller sees only whether theirs is on file
  assert.equal((await api('alex', 'GET', '/home')).body.w9, false);
  await env.DB.prepare('INSERT INTO tax_w9 (user_id, received_at, created_at) VALUES (?, ?, ?)').bind(alex, Date.now(), Date.now()).run();
  assert.equal((await api('alex', 'GET', '/home')).body.w9, true);
  assert.equal((await api('bo', 'GET', '/home')).body.w9, false);

  // meeting hours: nobody has saved any, so nobody is singled out
  let a = (await api('sam', 'GET', '/home')).body.actions;
  assert.deepEqual(a.noHours, []);
  // one owner has, the other has not: the calendar ignores the other one, and Home says so
  await env.DB.prepare('INSERT INTO availability (user_id, weekday, start_min, end_min) VALUES (?, 1, 540, 720)').bind(tristan).run();
  a = (await api('sam', 'GET', '/home')).body.actions;
  assert.deepEqual(a.noHours, [{ id: sam, name: 'Sam Eyde III' }]);
  await env.DB.prepare('INSERT INTO availability (user_id, weekday, start_min, end_min) VALUES (?, 2, 540, 720)').bind(sam).run();
  assert.deepEqual((await api('sam', 'GET', '/home')).body.actions.noHours, []);

  // wrong numbers: a share of every logged call; the warning needs enough calls to mean something
  assert.deepEqual(a.wrongNumbers, { calls: 0, wrong: 0, pct: 0, warn: false });
  await env.DB.prepare("INSERT INTO leads (created_at, updated_at, source, business, phone, phone_norm, status, assigned_to) VALUES (0, 0, 'import', 'Acme Plumbing', '918-555-0142', '9185550142', 'New', ?)").bind(alex).run();
  const leadId = await env.DB.prepare('SELECT id FROM leads LIMIT 1').first('id');
  const log = (outcome, n) => env.DB.batch(Array.from({ length: n }, () => env.DB.prepare('INSERT INTO calls (lead_id, user_id, outcome, conversation, created_at) VALUES (?, ?, ?, 0, ?)').bind(leadId, alex, outcome, Date.now())));
  await log('wrong_number', 5); await log('no_answer', 15);
  a = (await api('sam', 'GET', '/home')).body.actions;
  assert.deepEqual(a.wrongNumbers, { calls: 20, wrong: 5, pct: 25, warn: false }, 'too few calls to warn');
  await log('wrong_number', 7); await log('no_answer', 73);
  a = (await api('sam', 'GET', '/home')).body.actions;
  assert.deepEqual(a.wrongNumbers, { calls: 100, wrong: 12, pct: 12, warn: true });
  await log('no_answer', 100);
  assert.equal((await api('sam', 'GET', '/home')).body.actions.wrongNumbers.warn, false, '6% is under the line');

  // none of this reaches a caller
  const callerHome = JSON.stringify((await api('alex', 'GET', '/home')).body);
  assert.ok(!/wrongNumbers|noHours|noCallsYet|backup/.test(callerHome));

  // before the day the rule began, the countdown never shows more than the full week
  const early = await homeData(env, { id: await id('Bo'), role: 'caller', name: 'Bo Caller' }, CALLER_RULES.from - 3 * DAY);
  assert.deepEqual(early.firstWeek, { days: 7, daysLeft: 7 });
  // homeData can be asked about another moment (the first-week countdown is tested with it)
  const later = await homeData(env, { id: sam, role: 'admin', name: 'Sam Eyde III' }, CALLER_RULES.from + 9 * DAY);
  assert.ok(Array.isArray(later.actions.noCallsYet));
  assert.ok(later.actions.noCallsYet.every((u) => u.days >= CALLER_RULES.firstCallDays));
  assert.ok(later.actions.noCallsYet.some((u) => u.name === 'Bo Caller'), 'nine days after the rule began, a caller who never called is listed');
});

// The training pages are in a repository anyone can read, and a new caller is pointed at the onboarding
// page. Dec 21 2026 gaps review: it still said callers offer a free check, named the owners, and printed an
// old draft split of every deal between a caller and the two owners.
test('the caller onboarding page and the other documents match the rules callers work under', () => {
  const read = (f) => readFileSync(new URL(f, import.meta.url), 'utf8');
  const on = read('../docs/onboarding.md');
  // the numbers on the page are the ones in config
  assert.ok(on.includes(`${CALLER_GOALS.dailyCalls} calls a day, ${CALLER_GOALS.dailyConversations} conversations a day, ${CALLER_GOALS.weeklyMeetings} meetings booked a week`), 'goals');
  assert.ok(on.includes(`first ${CALLER_RULES.firstCallDays} days`), 'the first-week rule');
  assert.ok(on.includes(`at least ${MEETINGS.minNoticeHours} hours' notice`), 'the notice period');
  assert.ok(on.includes(`free ${MEETINGS.lengthMin}-minute video call with our team`), 'what the caller asks for');
  // a caller never sees a rate, a range, a price or the owners' pay, and never names the owners
  assert.doesNotMatch(on, /\d ?%|percent/i, 'no rates: each caller sees their own on Home');
  assert.doesNotMatch(on, /\$ ?\d/, 'no prices');
  assert.doesNotMatch(on, /\bSam\b|Tristan|Eyde|Kerr/, 'no owner names');
  assert.match(on, /commission only/);
  assert.match(on, /Your rate is on your Home page/);
  // callers do not run or offer the free check, and never say they checked a website
  assert.doesNotMatch(on, /offer a free check|read the free check/i);
  assert.match(on, /Callers don't run the free check/);
  assert.match(on, /Never leave your own cell number/);
  assert.match(on, /not legal advice/);

  // every document: the old split, the old branch and "nothing is live" are gone, and no long dashes
  for (const f of ['../docs/onboarding.md', '../docs/fulfillment-playbook.md', '../docs/call-script.md', '../docs/objections.md', '../README.md', '../TRISTAN-START-HERE.md', '../CLAUDE.md']) {
    const t = read(f);
    assert.doesNotMatch(t, /PAYOUT_SPLIT|payout split|30% auditor|20% caller/i, `${f}: the old draft split`);
    assert.doesNotMatch(t, /gleyde-visibility-phase-1|Nothing is live yet/, `${f}: the site is live and main is the branch`);
    assert.doesNotMatch(t, /[\u2014\u2015]/, `${f}: no long dashes`);
    assert.doesNotMatch(t, /[\w.+-]+@(gmail|yahoo|outlook|hotmail|icloud)\.com/i, `${f}: no personal email addresses in a public repository`);
  }
  // the work playbook sends people to the one list of what each plan includes instead of repeating it
  const play = read('../docs/fulfillment-playbook.md');
  assert.match(play, /`PACKAGES` in `src\/config\.js`/);
  assert.doesNotMatch(play, /Growth adds|Domination adds/, 'plan scope lives in config only');
  assert.match(play, /Nothing runs on a timer/);
});
