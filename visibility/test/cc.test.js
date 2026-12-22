import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';
import { importLeads, assignByNiche } from '../src/cc/api.js';
import { hashPassword } from '../src/cc/auth.js';
import { leadsFromCsv, parseCsv } from '../src/cc/csv.js';
import { openSlots, zonedToUtc, ics } from '../src/cc/calendar.js';
import { streak, leaderboard } from '../src/cc/stats.js';
import { scoreLead, REQUIRED_FOR } from '../src/cc/queue.js';
import { commissionRows } from '../src/cc/commission.js';
import { callingWindow } from '../src/compliance.js';
import { makeD1, acceptTerms } from './d1shim.js';
import { LEAD_AUTOFILL, CALLER_TERMS, CALLER_RULES, MEETINGS } from '../src/config.js';
import { siteKey } from '../src/cc/checks.js';
import { fakeInternet, GOOD_HOST } from './fixtures.js';

const BASE = 'https://visibility.test';
const ctx = { waitUntil: () => {} };
const PW = 'correct horse battery staple';
// what the Create account form sends when the caller terms box is ticked
const AGREE = { agree: true, termsVersion: CALLER_TERMS.version };

async function setup() {
  const env = { DB: makeD1(), SITE_URL: BASE };
  const h = await hashPassword(PW);
  const add = (email, name, role, key = null) => env.DB.prepare('INSERT INTO users (email, name, role, pass_hash, salt, payout_key, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)').bind(email, name, role, h.hash, h.salt, key, Date.now()).run();
  await add('sam@gleyde.test', 'Sam Eyde III', 'admin', 'sam');
  await add('tristan@gleyde.test', 'Tristan Kerr', 'admin', 'tristan');
  await add('alex@gleyde.test', 'Alex Caller', 'caller');
  await add('bo@gleyde.test', 'Bo Caller', 'caller');
  await acceptTerms(env);
  const cookies = {};
  for (const who of ['sam', 'tristan', 'alex', 'bo']) {
    const r = await worker.fetch(new Request(BASE + '/api/cc/login', { method: 'POST', headers: { 'content-type': 'application/json', origin: BASE, 'cf-connecting-ip': '192.0.2.' + who.length }, body: JSON.stringify({ email: `${who}@gleyde.test`, password: PW }) }), env, ctx);
    assert.equal(r.status, 200, who);
    const sc = r.headers.get('set-cookie');
    assert.match(sc, /HttpOnly/); assert.match(sc, /Secure/); assert.match(sc, /SameSite=Strict/); assert.match(sc, /^__Host-gcc=/);
    cookies[who] = sc.split(';')[0];
  }
  const api = async (who, method, path, body, deps) => {
    const headers = { origin: BASE, cookie: cookies[who] || '' };
    if (body !== undefined) headers['content-type'] = 'application/json';
    const res = await worker.fetch(new Request(BASE + '/api/cc' + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }), env, ctx, deps);
    return { status: res.status, body: await res.json() };
  };
  return { env, api };
}

// a full closing brief, as the /team booking form sends it (MEETINGS.closingBrief in config.js)
const BRIEF = { bestPhone: '918-555-0142', hook: 'Was surprised ChatGPT did not know them', concerns: 'None', interest: 'Interested, wants to see more' };
const BOOK = { prospectName: 'Dana Reyes', contactRole: 'Owner', brief: BRIEF, confirmedLive: true };

const CSV = `Business,Owner,Phone,Website,City,State,Industry
"Acme Plumbing, LLC",Dana,(918) 555-0142,${GOOD_HOST},Tulsa,OK,Plumber
Bright Dental,Lee,918-555-0177,brightdental.example.com,Tulsa,OK,Dentist
Bright Dental dup,Lee,918.555.0177,,Tulsa,OK,Dentist
No Phone Co,,,,Tulsa,OK,Roofer
"=HYPERLINK(""x"")",Eve,918-555-0199,,Austin,TX,Roofer
`;

test('CSV parsing: quotes, duplicates, bad rows, formula guard', () => {
  assert.deepEqual(parseCsv('a,"b,c","d ""q"""\n1,2,3'), [['a', 'b,c', 'd "q"'], ['1', '2', '3']]);
  const r = leadsFromCsv(CSV);
  assert.equal(r.leads.length, 3);
  assert.equal(r.leads[0].business, 'Acme Plumbing, LLC');
  assert.equal(r.leads[0].timezone, 'America/Chicago');
  assert.equal(r.leads[0].website, `https://${GOOD_HOST}`);
  assert.ok(r.leads[2].business.startsWith("'="), 'formula escaped');
  assert.deepEqual(r.errors.map((e) => e.line), [4, 5]);
  assert.deepEqual(leadsFromCsv('name,city\nx,y').missingColumns, ['phone']);
});

test('auth: no cookie, wrong password, logout', async () => {
  const { env, api } = await setup();
  assert.equal((await api('nobody', 'GET', '/me')).status, 401);
  const bad = await worker.fetch(new Request(BASE + '/api/cc/login', { method: 'POST', headers: { 'content-type': 'application/json', origin: BASE }, body: JSON.stringify({ email: 'sam@gleyde.test', password: 'nope' }) }), env, ctx);
  assert.equal(bad.status, 401);
  assert.equal((await api('alex', 'GET', '/me')).body.user.role, 'caller');
  assert.match((await api('alex', 'GET', '/me')).body.config.discordUrl, /^https:\/\/discord\.gg\//, 'signed-in users get the Discord invite');
  assert.equal((await api('nobody', 'GET', '/me')).body.config, undefined, 'and nobody else does');
  // New Year rate card on Home: owners only (callers never mention a price, a plan or a deal)
  {
    const { newYearRateOn } = await import('../src/config.js');
    assert.equal((await api('alex', 'GET', '/me')).body.config.newYear, undefined, 'callers do not get the New Year rate');
    const ny = (await api('sam', 'GET', '/me')).body.config.newYear;
    if (newYearRateOn()) {
      assert.equal(ny.endsLabel, 'January 31, 2027');
      assert.ok(Number.isInteger(ny.daysLeft) && ny.daysLeft >= 0);
      assert.deepEqual(ny.plans.map((x) => x.rate), [500, 1000, 2000]);
    } else assert.equal(ny, undefined, 'gone after Jan 31, 2027');
  }
  assert.equal((await api('alex', 'POST', '/logout', {})).status, 200);
  assert.equal((await api('alex', 'GET', '/me')).status, 401, 'session deleted server-side');
  const raw = await env.DB.prepare('SELECT token_hash FROM sessions LIMIT 1').first('token_hash');
  assert.equal(raw.length, 64, 'only hashes stored');
});

test('callers cannot see financials or admin areas', async () => {
  const { api } = await setup();
  for (const [m, path] of [['GET', '/payouts'], ['POST', '/deals'], ['GET', '/messages'], ['POST', '/users'], ['PUT', '/availability'], ['GET', '/users'], ['GET', '/money'], ['GET', '/money?period=all'], ['POST', '/expenses'], ['PATCH', '/expenses/1'], ['DELETE', '/expenses/1'], ['GET', '/activity']]) {
    assert.equal((await api('alex', m, path, m === 'GET' ? undefined : {})).status, 403, path);
  }
  const me = await api('alex', 'GET', '/me');
  assert.equal(me.body.config.payoutSplit, undefined);
  const stats = await api('alex', 'GET', '/stats');
  assert.equal(stats.body.revenueCents, undefined);
  assert.ok(stats.body.rows.every((r) => r.revenueCents === undefined));
  assert.ok((await api('sam', 'GET', '/stats')).body.revenueCents !== undefined);
});

test('import, private notes, caller queue with locks, DNC blocking', async () => {
  const { env, api } = await setup();
  assert.equal((await api('sam', 'POST', '/leads/import', { csv: CSV })).status, 404, 'CSV import was removed from the website');
  const imp = await importLeads(env, CSV);
  assert.equal(imp.added, 3);
  assert.equal(imp.skipped.length, 2);
  assert.equal((await importLeads(env, CSV)).duplicates, 3);

  // no niche yet: a caller gets no leads at all
  const empty = await api('alex', 'GET', '/caller/next');
  assert.equal(empty.body.lead, null);
  assert.match(empty.body.message, /niche/);
  const users = (await api('sam', 'GET', '/users')).body.users;
  const uid = (n) => users.find((u) => u.name.startsWith(n)).id;
  assert.equal((await api('sam', 'PATCH', `/users/${uid('Alex')}`, { niche: 'plumber ' })).body.assigned, 1, 'matching is case- and space-insensitive');
  assert.equal((await api('sam', 'PATCH', `/users/${uid('Bo')}`, { niche: 'Dentist' })).body.assigned, 1);
  assert.equal((await api('alex', 'PATCH', `/users/${uid('Alex')}`, { niche: 'Dentist' })).status, 403, 'callers cannot pick their own niche');
  assert.equal((await api('alex', 'GET', '/me')).body.user.niche, 'plumber');

  // put one number on the DNC list: it must never be served
  assert.equal((await api('bo', 'POST', '/dnc', { phone: '918-555-0199', reason: 'asked' })).status, 200);
  const a = await api('alex', 'GET', '/caller/next');
  const b = await api('bo', 'GET', '/caller/next');
  assert.ok(a.body.lead && b.body.lead);
  assert.notEqual(a.body.lead.id, b.body.lead.id, 'a lead on one caller’s screen is locked from the other');
  assert.ok(![a.body.lead.phone_norm, b.body.lead.phone_norm].includes('9185550199'));
  assert.equal(a.body.lead.industry, 'Plumber'); assert.equal(b.body.lead.industry, 'Dentist');
  // each caller's list is private
  const alexList = (await api('alex', 'GET', '/leads')).body;
  assert.deepEqual(alexList.leads.map((l) => l.industry), ['Plumber']);
  assert.equal(alexList.counts.reduce((n, c) => n + c.n, 0), 1, 'counts only cover the caller’s own leads');
  assert.equal((await api('sam', 'GET', '/leads')).body.leads.length, 3, 'admins see every lead');
  assert.equal((await api('sam', 'GET', '/leads?caller=none')).body.leads.length, 1, 'the Roofer lead has no owner');
  for (const [m, path, body] of [['GET', `/leads/${b.body.lead.id}`], ['PATCH', `/leads/${b.body.lead.id}`, { city: 'X' }], ['POST', `/leads/${b.body.lead.id}/notes`, { body: 'hi' }], ['POST', `/leads/${b.body.lead.id}/outcome`, { outcome: 'no_answer' }], ['POST', '/meetings', { leadId: b.body.lead.id }]]) {
    assert.equal((await api('alex', m, path, body)).status, 404, `${m} ${path}: another caller's lead is invisible`);
  }
  assert.ok(a.body.window.window.includes('AM'));
  const none = await api('alex', 'GET', `/caller/next?skip=${a.body.lead.id}`);
  assert.ok(!none.body.lead || none.body.lead.id !== a.body.lead.id, 'a skipped lead is not served again right away');

  // private notes
  const id = a.body.lead.id;
  await api('alex', 'POST', `/leads/${id}/notes`, { body: 'Owner sounds busy, try mornings' });
  await api('alex', 'POST', `/leads/${id}/notes`, { body: 'Has a web guy named Rick', private: false });
  assert.equal((await api('bo', 'GET', `/leads/${id}`)).status, 404, 'other callers cannot open the lead');
  assert.equal((await api('alex', 'GET', `/leads/${id}`)).body.notes.length, 2);
  assert.equal((await api('sam', 'GET', `/leads/${id}`)).body.notes.length, 2, 'admins see all');
  // Tristan 2026-12-18: every note is for its writer and the owners only, even after the lead moves to another caller
  await env.DB.prepare('UPDATE leads SET assigned_to = (SELECT id FROM users WHERE email LIKE ?) WHERE id = ?').bind('bo@%', id).run();
  await env.DB.prepare("INSERT INTO notes (lead_id, user_id, body, private, created_at) VALUES (?, (SELECT id FROM users WHERE email LIKE 'alex@%'), 'an old shared note', 0, 1)").bind(id).run();
  const boView = await api('bo', 'GET', `/leads/${id}`);
  assert.equal(boView.status, 200, JSON.stringify(boView.body));
  assert.equal(boView.body.notes.length, 0, 'another caller sees none of Alex\'s notes, old shared ones included');
  assert.equal((await api('sam', 'GET', `/leads/${id}`)).body.notes.length, 3);
  await env.DB.prepare('UPDATE leads SET assigned_to = (SELECT id FROM users WHERE email LIKE ?) WHERE id = ?').bind('alex@%', id).run();

  // outcomes
  // Tristan 2026-12-18: who you spoke with, notes and the callback time are all optional; only Meeting booked asks for more
  assert.deepEqual(REQUIRED_FOR, {});
  assert.equal((await api('alex', 'POST', `/leads/${id}/outcome`, { outcome: 'callback', callbackAt: Date.now() + 86400e3, contactName: 'Pat', contactEmail: 'nope' })).status, 400, 'bad email');
  const saved = await api('alex', 'POST', `/leads/${id}/outcome?next=1`, { outcome: 'callback', callbackAt: Date.now() + 86400e3, contactName: 'Pat Lee', contactRole: 'Office manager', contactEmail: 'Pat@Example.com' });
  assert.equal(saved.status, 200);
  assert.ok('next' in saved.body, 'the next lead comes back with the save');
  assert.notEqual(saved.body.next.lead?.id, id, 'not the lead just saved');
  const l = await env.DB.prepare('SELECT status, assigned_to, call_count, owner, contact_role, email FROM leads WHERE id = ?').bind(id).first();
  assert.equal(l.status, 'Callback'); assert.equal(l.call_count, 1);
  assert.equal(l.owner, 'Pat Lee'); assert.equal(l.contact_role, 'Office manager'); assert.equal(l.email, 'pat@example.com');
  // Tristan 2026-12-18: the callback time is optional; with none, the lead comes back a day later
  assert.equal((await api('alex', 'POST', `/leads/${id}/outcome`, { outcome: 'callback', contactName: 'Pat Lee', callbackAt: Date.now() + 200 * 86400e3 })).status, 400, 'a time given must be within 90 days');
  assert.equal((await api('alex', 'POST', `/leads/${id}/outcome`, { outcome: 'callback', contactName: 'Pat Lee' })).status, 200, 'no callback time is fine');
  assert.equal(await env.DB.prepare('SELECT callback_at FROM leads WHERE id = ?').bind(id).first('callback_at'), null);
  assert.notEqual((await api('alex', 'GET', '/caller/next')).body.lead?.id, id, 'not served again right away');
  await env.DB.prepare('UPDATE leads SET last_called_at = ?, locked_by = NULL WHERE id = ?').bind(Date.now() - 2 * 86400e3, id).run();
  assert.equal((await api('alex', 'GET', '/caller/next')).body.lead?.id, id, 'back in the queue a day later');
  const home = (await api('alex', 'GET', '/home')).body;
  assert.ok(home.callbacks.some((c) => c.id === id && c.callbackAt === null), 'listed on Home with no time');
  await api('bo', 'POST', `/leads/${b.body.lead.id}/outcome`, { outcome: 'dnc' });
  assert.ok(await env.DB.prepare('SELECT 1 FROM dnc WHERE phone_norm = ?').bind(b.body.lead.phone_norm).first());
  assert.equal((await env.DB.prepare('SELECT status FROM leads WHERE id = ?').bind(b.body.lead.id).first('status')), 'Do Not Call', 'a do-not-call is not a lost deal');
  const again = await api('bo', 'POST', `/leads/${b.body.lead.id}/outcome`, { outcome: 'no_answer' });
  assert.equal(again.status, 409);
  assert.equal((await api('alex', 'DELETE', '/dnc/9185550199')).status, 403, 'only admins remove DNC numbers');
  assert.equal((await api('sam', 'PATCH', `/leads/${id}`, { status: 'Closed Won' })).status, 200);
  assert.equal((await api('alex', 'PATCH', `/leads/${id}`, { status: 'Closed Won' })).status, 403);
  assert.equal((await api('alex', 'PATCH', `/leads/${id}`, { status: 'Closed Lost' })).status, 403, 'only owners mark a deal lost');

  // niches overview, changing a niche hands open leads back, deactivating frees the niche
  const nz = (await api('sam', 'GET', '/niches')).body;
  assert.ok(nz.industries.includes('Roofer'));
  assert.ok(!nz.unowned.some((x) => ['Plumber', 'Dentist'].includes(x.industry)), 'owned niches are not listed as unowned');
  assert.equal((await api('alex', 'GET', '/niches')).status, 403);
  await api('sam', 'PATCH', `/users/${uid('Bo')}`, { niche: 'Roofer' });
  const dentist = await env.DB.prepare("SELECT assigned_to FROM leads WHERE industry = 'Dentist'").first('assigned_to');
  assert.equal(dentist, uid('Bo'), 'a lead marked do-not-call is closed and stays put');
  assert.equal((await api('sam', 'PATCH', `/users/${uid('Alex')}`, { active: false })).status, 400, 'deactivating needs the typed name');
  assert.equal((await api('sam', 'PATCH', `/users/${uid('Alex')}`, { active: false, confirmName: 'Alex' })).status, 400);
  assert.equal((await api('sam', 'PATCH', `/users/${uid('Alex')}`, { active: false, confirmName: ' alex caller ' })).status, 200);
  assert.equal((await api('sam', 'PATCH', `/users/${uid('Bo')}`, { niche: 'Plumber' })).status, 200, 'the niche is free once its caller is deactivated');
  const plumberLead = await env.DB.prepare("SELECT assigned_to, status FROM leads WHERE industry = 'Plumber'").first();
  assert.equal(plumberLead.status, 'Closed Won');
  assert.equal(plumberLead.assigned_to, uid('Alex'), 'a won lead keeps the caller who worked it');
});

test('owners run the free check on a lead; the caller sees the report and talking points', async () => {
  const { env, api } = await setup();
  await importLeads(env, CSV);
  await api('sam', 'PATCH', '/users/3', { niche: 'Plumber' });
  const lead = (await api('alex', 'GET', '/leads?q=acme')).body.leads[0];
  const r = await api('sam', 'POST', `/leads/${lead.id}/audit`, {}, fakeInternet());
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.ok(r.body.reportUrl.startsWith('/r/'));
  assert.ok(Array.isArray(r.body.talkingPoints));
  const d = await api('alex', 'GET', `/leads/${lead.id}`);
  assert.equal(d.body.audit.token, r.body.token);
  assert.ok(Array.isArray(d.body.audit.talkingPoints));
});

test('callers cannot run the free check on /team (Tristan: owners only); recent reports are reused', async () => {
  const { env, api } = await setup();
  await importLeads(env, CSV);
  await api('sam', 'PATCH', '/users/3', { niche: 'Plumber' });
  const lead = (await api('alex', 'GET', '/leads?q=acme')).body.leads[0];
  await env.DB.prepare("INSERT INTO calls (lead_id, user_id, outcome, conversation, created_at) VALUES (?, 3, 'callback', 1, ?)").bind(lead.id, Date.now()).run();
  const before = await api('alex', 'GET', `/leads/${lead.id}`);
  assert.equal(before.body.check.ok, false, 'not even after a conversation');
  assert.match(before.body.check.reason, /Only the owners/);
  const no = await api('alex', 'POST', `/leads/${lead.id}/audit`, {}, fakeInternet());
  assert.equal(no.status, 403);
  assert.equal(await env.DB.prepare('SELECT COUNT(*) n FROM audits').first('n'), 0, 'no check ran, no Google lookup used');
  assert.equal((await api('sam', 'GET', `/leads/${lead.id}`)).body.check.ok, true, 'owners can');
  const own = await api('sam', 'POST', `/leads/${lead.id}/audit`, {}, fakeInternet());
  assert.equal(own.status, 200, JSON.stringify(own.body));
  // the same website written differently, on a lead with no report yet: the recent report shows, and
  // running the check again reuses it (no new Google lookup)
  await env.DB.prepare('UPDATE leads SET audit_token = NULL, website = ? WHERE id = ?').bind(`https://www.${GOOD_HOST}/`, lead.id).run();
  const shown = await api('alex', 'GET', `/leads/${lead.id}`);
  assert.equal(shown.body.audit.token, own.body.token, 'the caller sees the recent report');
  assert.equal(shown.body.check, null);
  const again = await api('sam', 'POST', `/leads/${lead.id}/audit`, {}, fakeInternet());
  assert.equal(again.status, 200);
  assert.equal(again.body.reused, true);
  assert.equal(again.body.token, own.body.token);
  assert.equal(await env.DB.prepare('SELECT COUNT(*) n FROM audits').first('n'), 1, 'reusing saves no new check');
});

test('siteKey treats the same website written differently as one', () => {
  assert.equal(siteKey('https://www.Acme.com/'), 'acme.com');
  assert.equal(siteKey('http://acme.com/index.html'), 'acme.com');
  assert.equal(siteKey('acme.com/detroit/?utm=x'), 'acme.com/detroit');
  assert.notEqual(siteKey('acme.com/detroit'), siteKey('acme.com'));
});

test('booking: open slots, one booking per slot, lead status, meeting held, deal and payout split', async () => {
  const { env, api } = await setup();
  await importLeads(env, CSV);
  await api('sam', 'PATCH', '/users/3', { niche: 'Plumber' });
  const all = Array.from({ length: 7 }, (_, d) => ({ weekday: d, start: 0, end: 1440 }));
  assert.equal((await api('sam', 'PUT', '/availability', { blocks: all })).status, 200);
  const samOnly = (await api('alex', 'GET', '/slots')).body.slots;
  assert.ok(samOnly.length > 100 && samOnly.every((x) => x.with.join() === '1'), 'an admin with no hours entered does not block the calendar');
  // Tristan: Mondays 9:00-12:00 only -> either owner opens a time ('any'), and both are named when both are free
  await env.DB.prepare('INSERT INTO availability (user_id, weekday, start_min, end_min) VALUES (2, 1, 540, 720)').run();
  const slots = (await api('alex', 'GET', '/slots')).body.slots;
  assert.equal(slots.length, samOnly.length, 'no time disappears when a second owner saves hours');
  assert.ok(slots.some((x) => x.with.length === 2));
  for (const x of slots) {
    const p = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', weekday: 'short', hour: 'numeric', hourCycle: 'h23' }).formatToParts(new Date(x.start));
    const h = Number(p.find((q) => q.type === 'hour').value);
    assert.deepEqual(x.with, p.find((q) => q.type === 'weekday').value === 'Mon' && h >= 9 && h < 12 ? [1, 2] : [1]);
  }
  assert.ok(slots[0].start > Date.now() + MEETINGS.minNoticeHours * 3600e3 - 1, 'minimum notice');
  const lead = (await api('alex', 'GET', '/leads?q=acme')).body.leads[0];
  const book = await api('alex', 'POST', '/meetings', { leadId: lead.id, startsAt: slots[0].start, prospectName: 'Dana Reyes', prospectEmail: 'dana@acme.example' , ...BOOK });
  assert.equal(book.status, 200, JSON.stringify(book.body));
  assert.match(book.body.videoLink, /^https:\/\/meet\.jit\.si\//);
  assert.match(book.body.confirmationText, /15-minute/);
  assert.equal(book.body.email.sent, false, 'no email provider configured in tests');
  const dup = await api('bo', 'POST', '/meetings', { leadId: lead.id, startsAt: slots[0].start, prospectEmail: 'x@y.example' , ...BOOK });
  assert.equal(dup.status, 404, 'another caller cannot book a lead that is not theirs');
  const dup2 = await api('sam', 'POST', '/meetings', { leadId: lead.id, startsAt: slots[0].start, prospectEmail: 'x@y.example' , ...BOOK });
  assert.equal(dup2.status, 409);
  assert.ok(!(await api('alex', 'GET', '/slots')).body.slots.some((s) => s.start === slots[0].start));
  assert.equal((await env.DB.prepare('SELECT status FROM leads WHERE id = ?').bind(lead.id).first('status')), 'Meeting Booked');

  const mt = (await api('sam', 'GET', '/meetings')).body.meetings[0];
  // callers see only the meetings they booked themselves
  assert.equal((await api('alex', 'GET', '/meetings')).body.meetings.length, 1);
  assert.equal((await api('bo', 'GET', '/meetings')).body.meetings.length, 0);
  assert.equal((await api('alex', 'PATCH', `/meetings/${mt.id}`, { status: 'held' })).status, 403);
  await api('sam', 'PATCH', `/meetings/${mt.id}`, { status: 'held' });
  assert.equal((await api('sam', 'POST', '/deals', { leadId: lead.id })).status, 400, 'package is required');
  const deal = await api('sam', 'POST', '/deals', { leadId: lead.id, package: 'growth', monthly: 2000 }); // a $2,000 monthly typed in, so the math below never depends on today's default
  assert.equal(deal.status, 200, JSON.stringify(deal.body));
  assert.equal(deal.body.caller, 'Alex Caller', 'caller = who booked the meeting');
  // Growth: $500 setup (package default) + $2,000/mo -> 25% of setup ($125) + 25% of months 1-3 ($500 each)
  assert.deepEqual(deal.body.commissions.map((c) => [c.label, c.amountCents]), [['Setup fee', 12500], ['Month 1', 50000], ['Month 2', 50000], ['Month 3', 50000]]);
  const pay = await api('sam', 'GET', '/payouts');
  const rows = pay.body.deals[0].commissions;
  assert.equal(rows.length, 4);
  assert.equal(pay.body.deals[0].setup_cents, 50000);
  assert.equal((await api('sam', 'PATCH', `/commissions/${rows[0].id}`, { paid: true })).status, 409, 'cannot pay the caller before the client pays');
  assert.equal((await api('sam', 'PATCH', `/commissions/${rows[0].id}`, { clientPaid: true })).status, 200);
  assert.equal((await api('alex', 'GET', '/home')).body.earnings.owedCents, 12500);
  assert.equal((await api('alex', 'GET', '/home')).body.earnings.upcomingCents, 150000);
  assert.equal((await api('alex', 'PATCH', `/commissions/${rows[0].id}`, { paid: true })).status, 403, 'callers cannot mark payouts');
  const mine = (await api('alex', 'GET', '/my/commission')).body;
  assert.equal(mine.commissions.length, 4, 'Alex sees his own commission rows');
  assert.equal(mine.rates.setupPct, 25);
  assert.ok(mine.commissions.every((c) => c.base_cents === undefined && c.user_id === undefined), 'no deal totals in the caller view');
  assert.equal((await api('bo', 'GET', '/my/commission')).body.commissions.length, 0, 'Bo cannot see Alex\'s commission');
  assert.equal((await api('alex', 'GET', '/payouts')).status, 403, 'callers cannot see everyone\'s payouts');
  assert.equal((await api('sam', 'PATCH', `/commissions/${rows[0].id}`, { paid: true })).status, 200);
  assert.equal((await api('alex', 'GET', '/home')).body.earnings.paidCents, 12500);
  // client cancels after paying only the setup fee: months 1-3 are never owed (Tristan, Dec 15 2026)
  await env.DB.prepare("INSERT INTO deal_payments (deal_id, link_id, url, created_at, canceled_at) VALUES (?, 'plink_test', 'https://example.test', ?, ?)").bind(deal.body.dealId ?? pay.body.deals[0].id, Date.now(), Date.now()).run();
  const after = (await api('alex', 'GET', '/my/commission')).body.commissions;
  assert.deepEqual(after.map((c) => [c.label, c.ended]), [['Setup fee', false], ['Month 1', true], ['Month 2', true], ['Month 3', true]]);
  assert.equal((await api('alex', 'GET', '/home')).body.earnings.upcomingCents, 0, 'cancelled months are not "coming"');
  await env.DB.prepare('DELETE FROM deal_payments').run();
  const stats = await api('sam', 'GET', '/stats');
  const alex = stats.body.rows.find((r) => r.name === 'Alex Caller');
  assert.equal(alex.meetingsBooked, 1);
  assert.equal(stats.body.revenueCents, 50000 + 3 * 200000, 'revenue = setup + first 3 months');
});

test('calendar helpers: DST-safe zone conversion and a valid ICS', () => {
  // 9:00 in Chicago is 15:00 UTC in winter and 14:00 UTC in summer
  assert.equal(new Date(zonedToUtc(2026, 1, 15, 540, 'America/Chicago')).toISOString(), '2026-01-15T15:00:00.000Z');
  assert.equal(new Date(zonedToUtc(2026, 7, 15, 540, 'America/Chicago')).toISOString(), '2026-07-15T14:00:00.000Z');
  const s = ics({ uid: 'u1', start: Date.UTC(2026, 0, 15, 15), end: Date.UTC(2026, 0, 15, 15, 15), summary: 'Walkthrough; Acme, Inc', description: 'Line 1\nLine 2', location: 'https://meet.jit.si/x' });
  assert.match(s, /DTSTART:20260115T150000Z/);
  assert.match(s, /SUMMARY:Walkthrough\\; Acme\\, Inc/);
  assert.ok(s.split('\r\n').every((l) => l.length <= 75));
  const none = openSlots({ availability: [], admins: [1], meetings: [] });
  assert.deepEqual(none, []);
});

test('holidays: no slots on Dec 24, Dec 25, Dec 31 or Jan 1, for anyone', () => {
  const allWeek = [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ user_id: 0, weekday, start_min: 0, end_min: 1440 }));
  const s = openSlots({ availability: allWeek, admins: [0], meetings: [], now: Date.UTC(2026, 11, 20, 12), days: 16, noticeMs: 0 });
  const days = new Set(s.map((x) => new Date(x.start).toLocaleDateString('en-CA', { timeZone: 'America/New_York' })));
  for (const d of ['2026-12-24', '2026-12-25', '2026-12-31', '2027-01-01']) assert.ok(!days.has(d), `${d} is closed`);
  for (const d of ['2026-12-23', '2026-12-26', '2026-12-30', '2027-01-02']) assert.ok(days.has(d), `${d} stays open`);
});

test('commission rows: default 25% of setup + 25% of 3 months, custom rates per caller', async () => {
  const d = commissionRows({ setupCents: 50000, monthlyCents: 100000, rates: { setupPct: 25, monthlyPct: 25, months: 3 } });
  assert.deepEqual(d.map((r) => [r.month, r.amountCents]), [[0, 12500], [1, 25000], [2, 25000], [3, 25000]]);
  assert.equal(commissionRows({ setupCents: 50000, monthlyCents: 0, rates: { setupPct: 25, monthlyPct: 25, months: 3 } }).length, 1);
  const { api } = await setup();
  assert.equal((await api('sam', 'PUT', '/users/3/commission', { setupPct: 30, monthlyPct: 35, months: 6 })).status, 400, 'needs the typed name');
  assert.equal((await api('sam', 'PUT', '/users/3/commission', { setupPct: 130, monthlyPct: 10, months: 6, confirmName: 'Alex Caller' })).status, 400);
  // commission runs from 25% to 40% (Tristan, Dec 15 2026)
  for (const [s, mo] of [[20, 30], [41, 30], [30, 10], [30, 45]]) {
    const r = await api('sam', 'PUT', '/users/3/commission', { setupPct: s, monthlyPct: mo, months: 3, confirmName: 'Alex Caller' });
    assert.equal(r.status, 400, `${s}/${mo} is outside 25-40`);
    assert.match(r.body.error, /from 25% to 40%/);
  }
  for (const pct of [25, 40]) assert.equal((await api('sam', 'PUT', '/users/3/commission', { setupPct: pct, monthlyPct: pct, months: 3, confirmName: 'Alex Caller' })).status, 200, `${pct}% is allowed`);
  assert.equal((await api('sam', 'PUT', '/users/2/commission', { setupPct: 30, monthlyPct: 35, months: 6, confirmName: 'Tristan Kerr' })).status, 403, 'callers only');
  assert.equal((await api('alex', 'PUT', '/users/3/commission', { setupPct: 90, monthlyPct: 90, months: 24, confirmName: 'Alex Caller' })).status, 403, 'callers cannot set their own');
  assert.equal((await api('sam', 'PUT', '/users/3/commission', { setupPct: 30, monthlyPct: 35, months: 6, confirmName: 'Alex Caller' })).status, 200);
  const alex = (await api('sam', 'GET', '/users')).body.users.find((u) => u.id === 3);
  assert.deepEqual([alex.setup_pct, alex.monthly_pct, alex.commission_months], [30, 35, 6]);
  assert.match((await api('alex', 'GET', '/home')).body.earnings.rates, /30% of setup \+ 35% of months 1-6/);
  assert.equal((await api('alex', 'GET', '/users')).status, 403, 'callers never see the team list or commission settings');
  assert.equal((await api('sam', 'PUT', '/users/3/commission', { useDefault: true, confirmName: 'Alex Caller' })).status, 200);
  assert.match((await api('alex', 'GET', '/home')).body.earnings.rates, /25% of setup \+ 25% of months 1-3/);
});

test('streaks and calling hours', () => {
  const day = 86400e3;
  const now = Date.UTC(2026, 11, 10, 18); // Thursday, noon in Chicago
  const calls = [];
  for (let d = 1; d <= 3; d++) for (let i = 0; i < 5; i++) calls.push(now - d * day);
  assert.equal(streak(calls, 5, now), 3);
  assert.equal(streak(calls, 6, now), 0);
  const lb = leaderboard({ users: [{ id: 1, name: 'A', role: 'caller' }], calls: calls.map((t) => ({ user_id: 1, created_at: t, conversation: 1 })), meetings: [], deals: [], from: now - 7 * day, to: now, includeRevenue: false, now });
  assert.equal(lb.rows[0].calls, 15);
  assert.equal(lb.top.name, 'A');

  const noonCT = Date.UTC(2026, 11, 10, 18);
  assert.equal(callingWindow('OK', null, noonCT).ok, true);
  assert.equal(callingWindow('CA', null, Date.UTC(2026, 11, 10, 15)).ok, false, '7 AM in California');
  const eightThirtyET = Date.UTC(2026, 11, 11, 1, 30);
  assert.equal(callingWindow('NY', null, eightThirtyET).ok, true, '8:30 PM is inside the federal 8 AM-9 PM window');
  assert.equal(callingWindow('FL', null, eightThirtyET).ok, false, 'Florida (draft rule) stops at 8 PM');
  assert.equal(callingWindow('', null, noonCT).unknown, true, 'no state: unknown time zone, never assumed ok');
});

test('create account: callers wait for an admin, founders confirm by email, nobody else becomes admin', async () => {
  const { env, api } = await setup();
  const post = (body, e = env) => worker.fetch(new Request(BASE + '/api/cc/signup', { method: 'POST', headers: { 'content-type': 'application/json', origin: BASE, 'cf-connecting-ip': '198.51.100.7' }, body: JSON.stringify({ ...AGREE, ...body }) }), e, ctx);
  const login = (email, password, e = env) => worker.fetch(new Request(BASE + '/api/cc/login', { method: 'POST', headers: { 'content-type': 'application/json', origin: BASE, 'cf-connecting-ip': '198.51.100.8' }, body: JSON.stringify({ email, password }) }), e, ctx);

  assert.equal((await post({ name: 'Cy', email: 'cy@example.org', password: 'short' })).status, 400);
  const mismatch = await worker.fetch(new Request(BASE + '/api/cc/signup', { method: 'POST', headers: { 'content-type': 'application/json', origin: BASE, 'cf-connecting-ip': '198.51.100.9' }, body: JSON.stringify({ name: 'Cy', email: 'cy@example.org', password: 'a long enough password', confirm: 'a long enough passw0rd' }) }), env, ctx);
  assert.equal(mismatch.status, 400, 'confirmation must match');
  const r = await post({ name: 'Cy New', email: 'CY@example.org', password: 'a long enough password' });
  assert.equal(r.status, 200);
  const msg = (await r.json()).message;
  const u = await env.DB.prepare("SELECT role, active FROM users WHERE email = 'cy@example.org'").first();
  assert.deepEqual({ ...u }, { role: 'caller', active: 0 });
  assert.equal((await login('cy@example.org', 'a long enough password')).status, 403, 'inactive until an admin activates it (it says it is waiting)');
  // an existing address gets the same answer and is not changed
  const again = await post({ name: 'Mallory', email: 'alex@gleyde.test', password: 'someone elses password' });
  assert.equal((await again.json()).message, msg, 'does not reveal that the account exists');
  assert.equal((await login('alex@gleyde.test', 'someone elses password')).status, 401);
  // admin activates the request
  const cy = (await api('sam', 'GET', '/users')).body.users.find((x) => x.email === 'cy@example.org');
  assert.equal((await api('sam', 'PATCH', `/users/${cy.id}`, { active: true })).status, 400, 'approving needs the typed name');
  assert.equal((await login('cy@example.org', 'a long enough password')).status, 403, 'still waiting');
  assert.equal((await api('sam', 'PATCH', `/users/${cy.id}`, { active: true, confirmName: cy.name })).status, 200);
  assert.equal((await login('cy@example.org', 'a long enough password')).status, 200);
  assert.equal(cy.signup_source, null, 'no link tag');

  // a recruiting link tag (/team/?src=sef) is cleaned and saved, and owners see it on the Team list
  const tagged = await worker.fetch(new Request(BASE + '/api/cc/signup', { method: 'POST', headers: { 'content-type': 'application/json', origin: BASE, 'cf-connecting-ip': '198.51.100.10' }, body: JSON.stringify({ name: 'Sef Student', email: 'sef@example.org', password: 'a long enough password', source: 'SEF<script>', ...AGREE }) }), env, ctx);
  assert.equal(tagged.status, 200);
  const sef = (await api('sam', 'GET', '/users')).body.users.find((x) => x.email === 'sef@example.org');
  assert.equal(sef.signup_source, 'sefscript');

  // founder address: needs email; with email it sends a one-time link that makes an admin
  const founder = 'tristankerr@gleydetechnologies.com';
  assert.equal((await post({ name: 'Tristan Kerr', email: founder, password: 'founder password 123' })).status, 503, 'no email set up: cannot confirm');
  const sent = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (u2, init) => { sent.push(JSON.parse(init.body)); return new Response('{}', { status: 200 }); };
  const env2 = { ...env, RESEND_API_KEY: 'test', EMAIL_FROM: 'team@example.org' };
  try {
    assert.equal((await post({ name: 'Tristan Kerr', email: founder, password: 'founder password 123' }, env2)).status, 200);
  } finally { globalThis.fetch = realFetch; }
  assert.equal(await env.DB.prepare('SELECT COUNT(*) n FROM users WHERE email = ?').bind(founder).first('n'), 0, 'nothing is created before the link is opened');
  const link = sent.at(-1).text.match(/https:\/\/\S+/)[0];
  assert.deepEqual(sent.at(-1).to, [founder]);
  const v = await worker.fetch(new Request(link.replace(BASE, BASE)), env2, ctx);
  assert.equal(v.status, 303); assert.match(v.headers.get('location'), /verify=ok/);
  const f = await env.DB.prepare('SELECT role, active, payout_key FROM users WHERE email = ?').bind(founder).first();
  assert.deepEqual({ ...f }, { role: 'admin', active: 1, payout_key: 'tristan' });
  assert.equal((await login(founder, 'founder password 123')).status, 200);
  const reuse = await worker.fetch(new Request(link), env2, ctx);
  assert.match(reuse.headers.get('location'), /verify=bad/, 'a link works once');
  assert.match((await worker.fetch(new Request(BASE + '/api/cc/verify?token=nope'), env, ctx)).headers.get('location'), /verify=bad/);
});

test('change password: confirmation must match, then old sessions end', async () => {
  const { api } = await setup();
  assert.equal((await api('alex', 'POST', '/password', { current: PW, next: 'brand new password 1', confirm: 'brand new password 2' })).status, 400);
  assert.equal((await api('alex', 'GET', '/me')).status, 200, 'still signed in after a mismatch');
  const ok = await api('alex', 'POST', '/password', { current: PW, next: 'brand new password 1', confirm: 'brand new password 1' });
  assert.equal(ok.status, 200);
  assert.equal((await api('alex', 'GET', '/me')).status, 401, 'signed out everywhere after a change');
});

test('home: callers see their own day and money only, admins see the team', async () => {
  const { env, api } = await setup();
  await importLeads(env, CSV);
  await api('sam', 'PATCH', '/users/3', { niche: 'Plumber' });
  await api('sam', 'PATCH', '/users/4', { niche: 'Dentist' });
  const now = Date.now();
  const run = (sql, ...a) => env.DB.prepare(sql).bind(...a).run();
  const acme = await env.DB.prepare("SELECT id FROM leads WHERE business LIKE 'Acme%'").first('id');
  const bright = await env.DB.prepare("SELECT id FROM leads WHERE business = 'Bright Dental'").first('id');
  for (let i = 0; i < 3; i++) await run('INSERT INTO calls (lead_id, user_id, outcome, conversation, created_at) VALUES (?, 3, ?, ?, ?)', acme, i ? 'no_answer' : 'booked', i ? 0 : 1, now - 1000 * (i + 1));
  await run('INSERT INTO calls (lead_id, user_id, outcome, conversation, created_at) VALUES (?, 4, ?, 1, ?)', bright, 'callback', now - 500);
  await run("UPDATE leads SET status = 'Callback', callback_at = ? WHERE id = ?", now - 60e3, bright);
  await run("INSERT INTO meetings (lead_id, booked_by, starts_at, ends_at, prospect_email, video_link, status, created_at) VALUES (?, 3, ?, ?, 'a@b.example', 'https://x', 'booked', ?)", acme, now + 3 * 86400e3, now + 3 * 86400e3 + 900e3, now - 900);
  await run("INSERT INTO deals (lead_id, caller_id, package, amount_cents, closed_at, created_by) VALUES (?, 4, 'growth', 300000, ?, 1)", bright, now - 100);
  await run("INSERT INTO commissions (deal_id, user_id, month, pct, base_cents, amount_cents, client_paid_at, created_at) VALUES (1, 4, 0, 25, 240000, 60000, ?, ?)", now, now);
  await run("INSERT INTO commissions (deal_id, user_id, month, pct, base_cents, amount_cents, client_paid_at, created_at) VALUES (1, 4, 1, 25, 300000, 75000, ?, ?)", now, now);
  await run("INSERT INTO users (email, name, role, pass_hash, salt, active, created_at) VALUES ('new@x.test', 'New Person', 'caller', 'x', 'y', 0, ?)", now);

  const alex = (await api('alex', 'GET', '/home')).body;
  assert.equal(alex.role, 'caller');
  assert.equal(alex.today.dials, 3);
  assert.equal(alex.today.conversations, 1);
  assert.equal(alex.today.booked, 1);
  assert.equal(alex.niche, 'Plumber');
  assert.equal(alex.upcoming.length, 1);
  assert.equal(alex.callbacks.length, 0, 'Bo\'s callback is not on Alex\'s list');
  assert.equal(alex.earnings.owedCents, 0, 'Alex sees no one else\'s payout');
  assert.equal(alex.rank, undefined, 'no ranks');
  assert.equal(alex.team.weekBooked, 1);
  assert.deepEqual(alex.week, { calls: 3, conversations: 1, booked: 1 });
  const raw = JSON.stringify(alex);
  for (const leak of ['300000', '60000', '75000', 'callers', 'pipeline', 'actions', 'bo@', 'payoutsOwed', 'Bo Caller', 'Bright']) assert.ok(!raw.includes(leak), `caller home leaks ${leak}`);

  const bo = (await api('bo', 'GET', '/home')).body;
  assert.equal(bo.callbacks.length, 1);
  assert.equal(bo.callbacks[0].overdue, true);
  assert.equal(bo.earnings.owedCents, 135000);
  assert.equal(bo.upcoming.length, 0);
  assert.equal(bo.team.weekBooked, 0, 'Bo\'s weekly goal counts only Bo\'s bookings');
  assert.ok(!JSON.stringify(bo).includes('Alex'), 'Bo never sees Alex');

  const sam = (await api('sam', 'GET', '/home')).body;
  assert.equal(sam.role, 'admin');
  assert.equal(sam.today.dials, 4);
  assert.equal(sam.today.bookingRate, 50);
  assert.deepEqual([sam.pipeline.booked, sam.pipeline.closed, sam.pipeline.newMrr], [1, 1, 1500], 'a deal with no terms counts the Growth regular price');
  assert.equal(sam.callers.length, 2);
  assert.equal(sam.callers.find((c) => c.name === 'Alex Caller').dialsToday, 3);
  assert.deepEqual(sam.actions.awaitingApproval.map((u) => u.name), ['New Person']);
  assert.equal(sam.actions.lowOnLeads.length, 2, 'both callers have under 20 leads');
  assert.deepEqual(sam.actions.payoutsOwed, { count: 2, cents: 135000 });
  assert.equal(sam.upcoming[0].bookedBy, 'Alex Caller');
  assert.equal((await worker.fetch(new Request(BASE + '/api/cc/home', { headers: { origin: BASE } }), env, ctx)).status, 401);
});

test('game: level ladders, XP ranks, badges, /game and the To call list', async () => {
  const { ladder, rankFor, gameState } = await import('../src/cc/game.js');
  assert.deepEqual(ladder(0, [10, 25, 50]), { value: 0, level: 0, of: 3, from: 0, to: 10, maxed: false });
  assert.deepEqual(ladder(12, [10, 25, 50]), { value: 12, level: 1, of: 3, from: 10, to: 25, maxed: false });
  assert.equal(ladder(25, [10, 25, 50]).to, 50, 'hitting a target moves to the next one');
  assert.equal(ladder(60, [10, 25, 50]).maxed, true);
  assert.equal(rankFor(0).name, 'Rookie');
  assert.equal(rankFor(250).name, 'Dialer');
  assert.equal(rankFor(10 ** 7).next, null);
  const g = gameState({ today: { dials: 12, conversations: 2, booked: 1 }, life: { dials: 12, conversations: 2, booked: 1, held: 0, closed: 0 }, best: { dials: 12, booked: 1 }, streak: 0 });
  assert.equal(g.xpToday, 12 + 10 + 50);
  assert.deepEqual(g.badges.filter((b) => b.earned).map((b) => b.id), ['first-dial', 'first-talk', 'first-book']);

  const { env, api } = await setup();
  await importLeads(env, CSV);
  await api('sam', 'PATCH', '/users/3', { niche: 'Plumber' });
  const acme = await env.DB.prepare("SELECT id FROM leads WHERE business LIKE 'Acme%'").first('id');
  const g0 = (await api('alex', 'GET', '/game')).body;
  assert.equal(g0.levels.dials.level, 0);
  assert.equal(g0.rank.name, 'Rookie');
  const list = (await api('alex', 'GET', '/leads?status=To%20call')).body;
  assert.equal(list.toCall, 1);
  assert.equal(list.leads[0].id, acme);
  assert.equal((await api('alex', 'POST', `/leads/${acme}/outcome`, { outcome: 'no_answer' })).status, 200, 'a caller can log a call from the list');
  const g1 = (await api('alex', 'GET', '/game')).body;
  assert.equal(g1.levels.dials.value, 1);
  assert.equal(g1.rank.xp, 1);
  assert.ok(g1.badges.find((b) => b.id === 'first-dial').earned);
  assert.equal((await api('bo', 'GET', '/leads?status=To%20call')).body.toCall, 0, 'Bo does not see Alex\'s list');
  const home = (await api('alex', 'GET', '/home')).body;
  assert.equal(home.game.levels.dials.value, 1);
  assert.equal((await api('sam', 'GET', '/home')).body.game, undefined);
});

test('accounts: owners are protected, only the owner of an account changes its password or details', async () => {
  const { api } = await setup();
  for (const body of [{ active: false, confirmName: 'Tristan Kerr' }, { dailyGoal: 10 }, { resetPassword: true }]) // a niche-only change is allowed (Tristan, Dec 16)
    assert.equal((await api('sam', 'PATCH', '/users/2', body)).status, 403, `Sam cannot change Tristan: ${JSON.stringify(body)}`);
  assert.equal((await api('sam', 'PATCH', '/users/1', { dailyGoal: 10 })).status, 403, 'not even their own owner row');
  for (const body of [{ resetPassword: true }, { role: 'admin' }, { payoutKey: 'sam' }, { name: 'X' }, { email: 'x@y.z' }])
    assert.equal((await api('sam', 'PATCH', '/users/3', body)).status, 403, `account info is the owner's: ${JSON.stringify(body)}`);
  assert.equal((await api('sam', 'POST', '/users', { name: 'New', email: 'n@x.test', role: 'caller' })).status, 403, 'no accounts with admin-chosen passwords');
  assert.equal((await api('sam', 'PATCH', '/users/3', { dailyGoal: 80 })).status, 200, 'work settings still editable');
  assert.equal((await api('alex', 'PATCH', '/users/4', { active: false, confirmName: 'Bo Caller' })).status, 403);
});

test('call queue: best lead to close comes first', () => {
  const now = Date.now();
  const ok = { ok: true }, closed = { ok: false }, ctx = { now, winCities: new Set(['detroit|MI']) };
  const L = (o) => ({ status: 'New', call_count: 0, city: 'Flint', state: 'MI', audit_score: null, ...o });
  const s = (l, w = ok) => scoreLead(L(l), w, ctx).score;
  assert.ok(s({ status: 'Callback', callback_at: now - 60e3, call_count: 1 }) > s({}), 'a due callback beats everything');
  assert.ok(s({}) > s({}, closed), 'callable now beats outside calling hours');
  assert.ok(s({ audit_score: 20 }) > s({ audit_score: 80 }), 'weaker AI visibility first');
  assert.ok(s({ city: 'Detroit' }) > s({}), 'a city where we already won');
  assert.ok(s({ status: 'No Answer', call_count: 1 }) > s({ status: 'No Answer', call_count: 4 }), 'repeated no-answers sink');
  assert.ok(s({}) > s({ status: 'No Answer', call_count: 1 }), 'fresh before no-answer');
  const r = scoreLead(L({ audit_score: 30, city: 'Detroit' }), ok, ctx);
  assert.ok(r.why.some((w) => /Weak AI visibility \(30\/100\)/.test(w)) && r.why.some((w) => /Detroit/.test(w)), 'explains why');
});

test('owners set their own niche and each other\'s (nothing else), then call their own list', async () => {
  const { env, api } = await setup();
  await importLeads(env, CSV);
  const users = (await api('sam', 'GET', '/users')).body.users;
  const id = (n) => users.find((u) => u.name.startsWith(n)).id;
  // Tristan (Dec 16): the owners may change each other's niche, and nothing else on an owner account
  assert.equal((await api('sam', 'PATCH', `/users/${id('Tristan')}`, { niche: 'Plumber' })).status, 200, 'Sam can set Tristan\'s niche');
  assert.equal(await env.DB.prepare('SELECT niche FROM caller_niches WHERE user_id = ?').bind(id('Tristan')).first('niche'), 'Plumber');
  assert.equal((await api('tristan', 'PATCH', `/users/${id('Sam')}`, { niche: 'Roofer' })).status, 200, 'Tristan can set Sam\'s niche');
  assert.equal((await api('tristan', 'PATCH', `/users/${id('Sam')}`, { niche: null })).status, 200, 'and clear it');
  for (const body of [{ dailyGoal: 20 }, { active: false, confirmName: 'Sam Eyde III' }, { niche: 'Dentist', dailyGoal: 20 }, { name: 'X' }, { resetPassword: true }]) {
    assert.equal((await api('tristan', 'PATCH', `/users/${id('Sam')}`, body)).status, 403, `still locked: ${Object.keys(body).join(', ')}`);
  }
  assert.equal((await api('tristan', 'PUT', `/users/${id('Sam')}/commission`, { pct: 30 })).status >= 400, true, 'no commission on an owner');
  const r = await api('tristan', 'PUT', '/me/niche', { niche: 'Dentist' });
  assert.equal(r.status, 200); assert.equal(r.body.niche, 'Dentist');
  assert.equal(await env.DB.prepare('SELECT niche FROM caller_niches WHERE user_id = ?').bind(id('Tristan')).first('niche'), 'Dentist');
  assert.equal((await api('sam', 'PATCH', `/users/${id('Bo')}`, { niche: 'Dentist' })).status, 200, 'a caller can share a niche with an owner');
  const next = (await api('tristan', 'GET', '/caller/next')).body;
  assert.equal(next.lead?.industry, 'Dentist', 'Tristan calls from his own niche');
  assert.equal(next.lead.assigned_to, id('Tristan'));
  assert.equal((await api('tristan', 'PUT', '/me/niche', { niche: '' })).status, 200, 'clearing it');
  assert.equal(await env.DB.prepare('SELECT COUNT(*) n FROM caller_niches WHERE user_id = ?').bind(id('Tristan')).first('n'), 0);
});

test('callers pick their own open niche, share it with up to the cap, switch any time, and never see who else works it', async () => {
  const cap = LEAD_AUTOFILL.callersPerNiche;
  assert.equal(cap, 5, 'Tristan: 5 people per niche');
  LEAD_AUTOFILL.callersPerNiche = 2; // a small cap so four test accounts can fill a niche
  try {
    const { env, api } = await setup();
    const users = (await api('sam', 'GET', '/users')).body.users;
    const id = (n) => users.find((u) => u.name.startsWith(n)).id;
    // the list: every automatic-lead niche, open with spots left, and no names or ids
    let c = (await api('alex', 'GET', '/me/niches')).body;
    assert.equal(c.niche, null); assert.equal(c.cap, 2);
    assert.equal(c.niches.length, LEAD_AUTOFILL.niches.length);
    const heldNames = LEAD_AUTOFILL.niches.filter((n) => n.hold).map((n) => n.name);
    assert.ok(heldNames.length >= 1 && heldNames.includes('Barbers'), 'niches where the listed phone is often a personal cell are on hold');
    assert.ok(c.niches.every((n) => (n.hold ? !n.open && n.spotsLeft === 0 && !n.recommended : n.open && !n.mine && n.spotsLeft === 2)));
    assert.deepEqual(c.niches.filter((n) => n.hold).map((n) => n.name).sort(), [...heldNames].sort());
    // recommended niches come first, niches on hold last, and a caller is never told why a niche is on hold
    const rank = (n) => (n.hold ? 2 : n.recommended ? 0 : 1);
    assert.deepEqual(c.niches.map(rank), c.niches.map(rank).sort((a, b) => a - b));
    assert.ok(c.niches[0].recommended && c.niches.at(-1).hold);
    assert.ok(!/personal cell|config\.js|Do Not Call/i.test(JSON.stringify(c)));
    const onHold = await api('alex', 'PUT', '/me/niche', { niche: 'Barbers' });
    assert.equal(onHold.status, 409, 'a niche on hold cannot be picked');
    assert.equal(onHold.body.error, 'Barbers is on hold for now. Pick another niche.');
    assert.match((await api('sam', 'PUT', '/me/niche', { niche: 'Barbers' })).body.error, /on hold: .*config\.js/, 'owners cannot pick it either, and are told where the setting is');
    assert.equal((await api('alex', 'PUT', '/me/niche', { niche: 'Basket weavers' })).status, 400, 'only niches on the list');
    assert.equal((await api('alex', 'PUT', '/me/niche', { niche: '' })).status, 400, 'a caller cannot clear their niche');
    let r = await api('alex', 'PUT', '/me/niche', { niche: 'dentists' });
    assert.equal(r.status, 200); assert.equal(r.body.niche, 'Dentists', 'saved with the list spelling');
    assert.equal((await api('alex', 'GET', '/me')).body.user.niche, 'Dentists');
    assert.equal((await api('alex', 'PUT', '/me/niche', { niche: 'Dentists' })).status, 200, 'picking your own niche again is fine');
    // one spot left, then Tristan takes it and Dentists is full
    assert.deepEqual((await api('bo', 'GET', '/me/niches')).body.niches.find((n) => n.name === 'Dentists'), { name: 'Dentists', mine: false, open: true, spotsLeft: 1, recommended: true, hold: false });
    assert.equal((await api('tristan', 'PUT', '/me/niche', { niche: 'Dentists' })).status, 200);
    c = (await api('bo', 'GET', '/me/niches')).body;
    assert.deepEqual(c.niches.find((n) => n.name === 'Dentists'), { name: 'Dentists', mine: false, open: false, spotsLeft: 0, recommended: true, hold: false });
    assert.ok(!/Alex|Tristan/.test(JSON.stringify(c)), 'no names in the niche list');
    const full = await api('bo', 'PUT', '/me/niche', { niche: 'Dentists' });
    assert.equal(full.status, 409);
    assert.ok(!/Alex|Tristan/.test(full.body.error), 'the refusal does not name who works it');
    // owners on the Team page still see who works it
    assert.match((await api('sam', 'PATCH', `/users/${id('Bo')}`, { niche: 'Dentists' })).body.error, /is full: (?=.*Alex Caller)(?=.*Tristan Kerr)/);
    // new leads in a shared niche are split, each to one person only: the one with the fewest open leads
    const t = Date.now();
    let n = 0;
    const add = (biz, status, who) => env.DB.prepare(`INSERT INTO leads (created_at, updated_at, source, business, phone, phone_norm, city, state, industry, status, assigned_to)
      VALUES (?, ?, 'manual', ?, '918-555-0100', ?, 'Tulsa', 'OK', 'Dentists', ?, ?)`).bind(t, t, biz, String(9180000000 + ++n), status, who).run();
    for (let i = 0; i < 6; i++) await add(`Shared Dental ${i}`, 'New', null);
    assert.equal(await assignByNiche(env), 6);
    const count = async (who) => env.DB.prepare('SELECT COUNT(*) n FROM leads WHERE assigned_to = ?').bind(who).first('n');
    assert.equal(await count(id('Alex')), 3); assert.equal(await count(id('Tristan')), 3);
    assert.equal(await env.DB.prepare('SELECT COUNT(*) n FROM leads WHERE assigned_to IS NULL').first('n'), 0);
    const alexLeads = (await api('alex', 'GET', '/leads?status=')).body.leads.map((l) => l.business);
    const tristanLeads = (await env.DB.prepare('SELECT business FROM leads WHERE assigned_to = ?').bind(id('Tristan')).all()).results.map((l) => l.business);
    assert.ok(alexLeads.length === 3 && !alexLeads.some((b) => tristanLeads.includes(b)), 'a caller sees only their own share');
    // switching: uncalled and callback leads go to the others in the niche, booked meetings stay
    await env.DB.prepare("UPDATE leads SET status = 'Callback' WHERE business = 'Shared Dental 1'").run();
    await add('Booked Dental', 'Meeting Booked', id('Alex'));
    assert.equal((await api('alex', 'GET', '/me/niches')).body.releasable, 3);
    r = await api('alex', 'PUT', '/me/niche', { niche: 'Plumbers' });
    assert.equal(r.status, 200); assert.equal(r.body.niche, 'Plumbers'); assert.equal(r.body.released, 3);
    assert.equal(await count(id('Tristan')), 6, 'the released leads go to the other person in Dentists');
    assert.equal(await env.DB.prepare('SELECT assigned_to FROM leads WHERE business = ?').bind('Booked Dental').first('assigned_to'), id('Alex'), 'booked meetings stay');
    // a spot opened up
    assert.equal((await api('bo', 'GET', '/me/niches')).body.niches.find((x) => x.name === 'Dentists').spotsLeft, 1);
    assert.equal((await api('bo', 'PUT', '/me/niche', { niche: 'Dentists' })).status, 200);
    assert.ok((await env.DB.prepare('SELECT COUNT(*) n FROM activity_log WHERE action = ? AND detail = ?').bind('niche_changed', 'Dentists to Plumbers').first('n')) >= 1, 'switches show on the owners\' Activity tab');
  } finally { LEAD_AUTOFILL.callersPerNiche = cap; }
});

test('owners book any 30-minute slot 24/7; callers keep the hours and the minimum notice', async () => {
  const { env, api } = await setup();
  await importLeads(env, CSV);
  await api('sam', 'PATCH', '/users/3', { niche: 'Plumber' });
  const ownerSlots = (await api('sam', 'GET', '/slots')).body;
  const callerSlots = (await api('alex', 'GET', '/slots')).body;
  assert.equal(ownerSlots.owner, true); assert.equal(callerSlots.owner, false);
  const notice = MEETINGS.minNoticeHours * 3600e3;
  assert.equal(MEETINGS.minNoticeHours, 24, 'a prospect who says yes today can meet tomorrow');
  const soon = Date.now() + notice - 3600e3;
  assert.ok(ownerSlots.slots.some((s) => s.start < soon), 'owners can book inside the notice period');
  assert.ok(!callerSlots.slots.some((s) => s.start < Date.now() + notice), 'callers keep the minimum notice');
  assert.ok(callerSlots.slots.some((s) => s.start < Date.now() + 48 * 3600e3), 'and can offer a time within two days');
  assert.ok(ownerSlots.slots.every((s) => s.start > Date.now() && s.end - s.start === 15 * 60e3 && (s.start / 60e3) % 30 === 0), 'future, 15 minutes, every 30 minutes');
  const hour = (t) => Number(new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: 'numeric', hourCycle: 'h23' }).format(new Date(t)));
  const wd = (t) => new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', weekday: 'short' }).format(new Date(t));
  const night = ownerSlots.slots.find((s) => hour(s.start) === 3 && ['Sat', 'Sun'].includes(wd(s.start)));
  assert.ok(night, 'owners get a 3 AM weekend slot');
  assert.ok(!callerSlots.slots.some((s) => s.start === night.start), 'callers do not');
  const lead = (await api('sam', 'GET', '/leads?status=New')).body.leads.find((l) => l.industry === 'Plumber');
  assert.equal((await api('alex', 'POST', '/meetings', { leadId: lead.id, startsAt: night.start, prospectEmail: 'a@b.example' , ...BOOK })).status, 409, 'a caller cannot book an owner-only time');
  assert.equal((await api('sam', 'POST', '/meetings', { leadId: lead.id, startsAt: night.start, prospectEmail: 'a@b.example' , ...BOOK })).status, 200, 'an owner can');
  assert.ok(!(await api('sam', 'GET', '/slots')).body.slots.some((s) => s.start === night.start), 'the booked time is gone for everyone');
  const ownerAsCaller = (await api('sam', 'GET', '/slots?view=callers')).body;
  assert.equal(ownerAsCaller.owner, false, 'the Calendar page shows owners the times callers can book');
  assert.deepEqual(ownerAsCaller.slots.map((s) => s.start), (await api('alex', 'GET', '/slots?view=callers')).body.slots.map((s) => s.start), 'same open times as callers see');
  assert.equal((await api('alex', 'GET', '/slots?view=owner')).body.owner, false, 'a caller cannot ask for owner times');
});

test('accounts: waiting, deactivated, temporary passwords, reset links and the activity log', async () => {
  const { env, api } = await setup();
  const { sha256 } = await import('../src/http.js');
  let ip = 10;
  const login = async (email, password) => {
    const r = await worker.fetch(new Request(BASE + '/api/cc/login', { method: 'POST', headers: { 'content-type': 'application/json', origin: BASE, 'cf-connecting-ip': `198.51.100.${ip++}` }, body: JSON.stringify({ email, password }) }), env, ctx);
    return { status: r.status, body: await r.json(), cookie: (r.headers.get('set-cookie') || '').split(';')[0] };
  };
  const post = async (path, body) => {
    const r = await worker.fetch(new Request(BASE + '/api/cc' + path, { method: 'POST', headers: { 'content-type': 'application/json', origin: BASE, 'cf-connecting-ip': `198.51.100.${ip++}` }, body: JSON.stringify(body) }), env, ctx);
    return { status: r.status, body: await r.json() };
  };
  // a new sign-up waits for approval; only the right password learns that
  assert.equal((await post('/signup', { name: 'Cy Caller', email: 'cy@x.test', password: PW, confirm: PW, ...AGREE })).status, 200);
  assert.equal((await login('cy@x.test', 'wrong password here')).status, 401);
  const waiting = await login('cy@x.test', PW);
  assert.equal(waiting.status, 403); assert.match(waiting.body.error, /waiting for approval/);
  const cy = await env.DB.prepare('SELECT id FROM users WHERE email = ?').bind('cy@x.test').first('id');
  assert.equal((await api('sam', 'PATCH', `/users/${cy}`, { active: true, confirmName: 'Cy Caller' })).status, 200);
  assert.equal((await login('cy@x.test', PW)).status, 200);
  assert.equal((await api('sam', 'PATCH', `/users/${cy}`, { active: false, confirmName: 'Cy Caller' })).status, 200);
  const off = await login('cy@x.test', PW);
  assert.equal(off.status, 403); assert.match(off.body.error, /deactivated/);
  assert.equal((await login('nobody@x.test', PW)).status, 401, 'unknown emails look like a wrong password');

  // a temporary password must be changed before anything else works
  await env.DB.prepare('UPDATE users SET must_change_pw = 1 WHERE id = 3').run();
  assert.equal((await api('alex', 'GET', '/home')).status, 403);
  assert.equal((await api('alex', 'GET', '/me')).body.user.mustChangePassword, true);
  assert.equal((await api('alex', 'POST', '/password', { current: PW, next: PW, confirm: PW })).status, 400, 'must be a new password');
  const NEW = 'a brand new password 42';
  assert.equal((await api('alex', 'POST', '/password', { current: PW, next: NEW, confirm: NEW })).status, 200);
  assert.equal(await env.DB.prepare('SELECT must_change_pw FROM users WHERE id = 3').first('must_change_pw'), 0);
  const back = await login('alex@gleyde.test', NEW);
  assert.equal(back.status, 200);

  // forgot password: no email set up means a clear message, never a hint about the account
  assert.equal((await post('/forgot', { email: 'alex@gleyde.test' })).status, 503);
  const token = 'reset-token-for-tests-123456';
  await env.DB.prepare('INSERT INTO password_resets (token_hash, user_id, expires, created_at) VALUES (?, 3, ?, ?)').bind(await sha256(token), Date.now() + 3600e3, Date.now()).run();
  assert.equal((await post('/reset', { token: 'nope', password: 'another good password', confirm: 'another good password' })).status, 400);
  assert.equal((await post('/reset', { token, password: 'short', confirm: 'short' })).status, 400);
  assert.equal((await post('/reset', { token, password: 'another good password', confirm: 'another good password' })).status, 200);
  assert.equal((await post('/reset', { token, password: 'another good password', confirm: 'another good password' })).status, 400, 'a link works once');
  assert.equal((await login('alex@gleyde.test', 'another good password')).status, 200);
  assert.equal(await env.DB.prepare('SELECT COUNT(*) n FROM sessions WHERE user_id = 3').first('n'), 1, 'older sessions were signed out');

  // activity log: owners only
  await api('bo', 'POST', '/dnc', { phone: '918-555-0100', reason: 'asked' });
  await api('sam', 'PATCH', '/users/4', { niche: 'Roofer' });
  assert.equal((await api('bo', 'GET', '/activity')).status, 403);
  const acts = (await api('sam', 'GET', '/activity')).body.activity;
  const has = (action, who, target) => acts.some((a) => a.action === action && a.who === who && (!target || a.target === target));
  assert.ok(has('account_approved', 'Sam Eyde III', 'Cy Caller'));
  assert.ok(has('account_deactivated', 'Sam Eyde III', 'Cy Caller'));
  assert.ok(has('dnc_added', 'Bo Caller', '9185550100'));
  assert.ok(has('niche_changed', 'Sam Eyde III', 'Bo Caller'));
  assert.ok(has('password_changed', 'Alex Caller'));
  assert.ok(has('password_reset', 'Alex Caller'));
});

test('call script: every niche has talk lines, placeholders are known, no prices or promises typed in', async () => {
  const { CALL_SCRIPT } = await import('../src/cc/script.js');
  const { PACKAGES } = await import('../src/config.js');
  for (const n of LEAD_AUTOFILL.niches) assert.ok(CALL_SCRIPT.niches[n.name.toLowerCase()], `script lines for ${n.name}`);
  const known = new Set(['business', 'owner', 'city', 'caller', 'callback', ...Object.keys(CALL_SCRIPT.fallback)]);
  const all = [...CALL_SCRIPT.steps.flatMap((s) => [s.h, ...s.t]), ...CALL_SCRIPT.objections.flatMap((o) => [o.q, ...o.a]),
    ...[CALL_SCRIPT.fallback, ...Object.values(CALL_SCRIPT.niches)].flatMap((t) => Object.values(t))];
  for (const line of all) {
    for (const [, k] of line.matchAll(/\{(\w+)\}/g)) assert.ok(known.has(k), `unknown placeholder {${k}} in: ${line}`);
    assert.doesNotMatch(line, /\$\d/, `price typed into the script: ${line}`);
    assert.doesNotMatch(line, /—/, 'no long dashes');
    assert.doesNotMatch(line, /we guarantee|you will rank|will recommend you/i, line);
  }
  const { monthlyNow, NEW_YEAR_RATE } = await import('../src/config.js');
  const { fromPrice } = await import('../src/cc/script.js');
  assert.equal(fromPrice(), `$${Math.min(...PACKAGES.map((p) => monthlyNow(p))).toLocaleString('en-US')}`);
  // the New Year rate: the lowest rate while it is on, the lowest full price after it ends
  assert.equal(fromPrice(NEW_YEAR_RATE.endsAt - 1), `$${Math.min(...Object.values(NEW_YEAR_RATE.monthly)).toLocaleString('en-US')}`);
  assert.equal(fromPrice(NEW_YEAR_RATE.endsAt), `$${Math.min(...PACKAGES.map((p) => p.monthly)).toLocaleString('en-US')}`);
  // callers don't run the free check, so the script never mentions one or a finding on their website
  for (const line of all) assert.doesNotMatch(line, /free check|the check\b(?!-)|your report|found a couple/i, `free check in the script: ${line}`);
  // Tristan (Dec 18 2026): callers never say a price (it depends on the work) or name the owners
  for (const line of all) assert.doesNotMatch(line, /\{fromPrice\}|\bSam\b|Tristan|New Year rate|per month|a month plus/, `price or owner name in the script: ${line}`);
  // the caller names the company in the front-desk line, the opener and the voicemail
  for (const h of ['If the front desk answers', 'Opener (the owner is on the line)', 'Voicemail (under 20 seconds, only after a few tries)'])
    assert.match(CALL_SCRIPT.steps.find((s) => s.h === h).t[0], /with Gleyde Marketing/);
  assert.ok(CALL_SCRIPT.objections.some((o) => /Do not call/.test(o.a.join(' '))), 'do-not-call answer');
  // voicemail: a caller never leaves a personal number. With no business line it gives the website only
  const { callbackLine } = await import('../src/cc/script.js');
  const vm = CALL_SCRIPT.steps.find((s) => /^Voicemail/.test(s.h)).t;
  assert.match(vm[0], /\{callback\} Thanks!$/, 'the voicemail ends with the callback line');
  assert.match(vm.join(' '), /Don't leave your own cell number/);
  assert.doesNotMatch(callbackLine(''), /\d{3}/, 'no number is read out when there is no business line');
  assert.match(callbackLine(''), /gleydemarketing\.com/);
  assert.match(callbackLine('(517) 555-0100'), /Call us back at \(517\) 555-0100/);
  assert.equal(CALL_SCRIPT.callback, callbackLine());
});

test('Stripe: payment link per deal, signed webhooks mark commission owed once', async () => {
  const { env, api } = await setup();
  const { signPayload, verifySignature } = await import('../src/stripe.js');
  await importLeads(env, CSV);
  const lead = (await api('sam', 'GET', '/leads?q=acme')).body.leads[0];
  // a $1,000 setup typed in by the owner (the package default is $500)
  const deal = (await api('sam', 'POST', '/deals', { leadId: lead.id, package: 'growth', setup: 1000, monthly: 2000, callerId: 3, meetingId: 777 })).body;
  assert.equal((await api('sam', 'POST', '/deals', { leadId: lead.id, package: 'growth', setup: 1000, callerId: 3, meetingId: 777 })).status, 409, 'one deal per meeting');
  assert.equal((await api('sam', 'GET', '/payouts')).body.stripe, false);
  assert.equal((await api('sam', 'POST', `/deals/${deal.dealId}/payment-link`, {})).status, 503, 'no keys: a clear message');

  env.STRIPE_SECRET_KEY = 'rk_test_x'; env.STRIPE_WEBHOOK_SECRET = 'whsec_test';
  const calls = [];
  const fakeStripe = { fetch: async (url, init) => {
    const body = new URLSearchParams(init.body);
    calls.push({ url, body, auth: init.headers.authorization, key: init.headers['idempotency-key'] });
    const id = url.endsWith('/prices') ? `price_${calls.length}` : 'plink_1';
    return new Response(JSON.stringify({ id, url: url.endsWith('/payment_links') ? 'https://buy.stripe.com/test_abc' : undefined }), { status: 200 });
  } };
  assert.equal((await api('alex', 'POST', `/deals/${deal.dealId}/payment-link`, {}, fakeStripe)).status, 403, 'owners only');
  const link = await api('sam', 'POST', `/deals/${deal.dealId}/payment-link`, {}, fakeStripe);
  assert.equal(link.status, 200, JSON.stringify(link.body));
  assert.equal(link.body.url, 'https://buy.stripe.com/test_abc');
  assert.equal(calls.length, 3);
  assert.equal(calls[0].body.get('unit_amount'), '200000'); assert.equal(calls[0].body.get('recurring[interval]'), 'month');
  assert.equal(calls[1].body.get('unit_amount'), '100000'); assert.equal(calls[1].body.get('recurring[interval]'), null, 'setup fee is charged once');
  assert.equal(calls[2].body.get('subscription_data[metadata][deal_id]'), String(deal.dealId));
  assert.equal(calls[2].body.get('managed_payments[enabled]'), 'false', 'Managed Payments off: it needs tax codes');
  assert.equal(calls[2].body.get('subscription_data[trial_period_days]'), '730', 'monthly billing waits for Start billing');
  assert.equal(calls[2].auth, 'Bearer rk_test_x');
  assert.match(calls[2].key, /^deal-\d+-\d+-link-[0-9a-f]{12}$/, 'idempotency key carries a hash of the request');
  // the client agreement: a required "I agree" box at checkout linking the agreement page, plus the legal name
  assert.equal(calls[2].body.get('consent_collection[terms_of_service]'), 'required', 'client must agree before paying');
  assert.match(calls[2].body.get('custom_text[terms_of_service_acceptance][message]'), /\[Client Service Agreement\]\(https?:\/\/[^)]+\/agreement\/\)/);
  assert.equal(calls[2].body.get('custom_fields[0][key]'), 'business_legal_name');
  assert.equal(calls[2].body.get('billing_address_collection'), 'required');
  assert.ok(calls[2].body.get('metadata[agreement_version]'));
  assert.equal((await api('sam', 'POST', `/deals/${deal.dealId}/payment-link`, {}, fakeStripe)).body.url, link.body.url, 'one link per deal');
  assert.equal(calls.length, 3);
  assert.equal((await api('sam', 'GET', '/payouts')).body.deals[0].payment.url, link.body.url);
  assert.equal((await api('sam', 'GET', '/payouts')).body.deals[0].payment.billing, 'on_start');
  assert.equal((await api('sam', 'POST', `/deals/${deal.dealId}/start-billing`, {}, fakeStripe)).status, 409, 'nothing to start before the setup fee is paid');

  let n = 0;
  const hook = async (type, object, { secret = 'whsec_test', t = Math.floor(Date.now() / 1000) } = {}) => {
    const raw = JSON.stringify({ id: `evt_${++n}`, type, data: { object } });
    const sig = `t=${t},v1=${await signPayload(secret, t, raw)}`;
    const r = await worker.fetch(new Request(BASE + '/api/stripe/webhook', { method: 'POST', headers: { 'content-type': 'application/json', 'stripe-signature': sig }, body: raw }), env, ctx);
    return { status: r.status, body: await r.json(), raw };
  };
  const owed = async () => (await env.DB.prepare('SELECT month FROM commissions WHERE deal_id = ? AND client_paid_at IS NOT NULL ORDER BY month').bind(deal.dealId).all()).results.map((r) => r.month);
  assert.equal((await hook('invoice.paid', { id: 'in_1' }, { secret: 'wrong' })).status, 400, 'bad signature refused');
  assert.equal((await hook('invoice.paid', { id: 'in_1' }, { t: Math.floor(Date.now() / 1000) - 600 })).status, 400, 'old signature refused');
  assert.equal(await verifySignature('whsec_test', 't=1,v1=00', '{}'), false);

  // new API shape: the deal id sits under parent.subscription_details
  const first = await hook('invoice.paid', { id: 'in_1', amount_paid: 300000, billing_reason: 'subscription_create', parent: { subscription_details: { subscription: 'sub_1', metadata: { deal_id: String(deal.dealId) } } } });
  assert.equal(first.status, 200);
  assert.deepEqual(await owed(), [0], 'checkout invoice = setup fee only');
  await hook('checkout.session.completed', { subscription: 'sub_1', created: 1766188800, consent: { terms_of_service: 'accepted' }, custom_fields: [{ key: 'business_legal_name', text: { value: ' Acme Plumbing LLC\n' } }], metadata: { deal_id: String(deal.dealId), agreement_version: '2026-12-20' }, customer_details: { email: 'dana@acme.example' } });
  const agreed = (await api('sam', 'GET', '/payouts')).body.deals[0].payment;
  assert.equal(agreed.terms_accepted_at, 1766188800000, 'acceptance time recorded');
  assert.equal(agreed.client_legal_name, 'Acme Plumbing LLC');
  assert.ok(agreed.agreement_version);
  // Start billing: owners only, ends the hold now, once
  assert.equal((await api('alex', 'POST', `/deals/${deal.dealId}/start-billing`, {}, fakeStripe)).status, 403, 'owners only');
  calls.length = 0;
  const start = await api('sam', 'POST', `/deals/${deal.dealId}/start-billing`, {}, fakeStripe);
  assert.equal(start.status, 200, JSON.stringify(start.body));
  assert.match(calls[0].url, /\/subscriptions\/sub_1$/);
  assert.equal(calls[0].body.get('trial_end'), 'now'); assert.equal(calls[0].body.get('proration_behavior'), 'none');
  assert.ok((await api('sam', 'GET', '/payouts')).body.deals[0].payment.billing_started_at > 0);
  assert.equal((await api('sam', 'POST', `/deals/${deal.dealId}/start-billing`, {}, fakeStripe)).status, 409, 'starts once');
  assert.equal(calls.length, 1);
  // old API shape, found by subscription id only
  await hook('invoice.paid', { id: 'in_2', amount_paid: 200000, billing_reason: 'subscription_update', subscription: 'sub_1' });
  assert.deepEqual(await owed(), [0, 1], 'the first monthly charge is month 1');
  await hook('invoice.paid', { id: 'in_2', amount_paid: 200000, subscription: 'sub_1' });
  assert.deepEqual(await owed(), [0, 1], 'the same invoice twice counts once');
  await hook('invoice.paid', { id: 'in_3', amount_paid: 200000, billing_reason: 'subscription_cycle', subscription: 'sub_1' });
  await hook('invoice.paid', { id: 'in_4', amount_paid: 200000, billing_reason: 'subscription_cycle', subscription: 'sub_1' });
  await hook('invoice.paid', { id: 'in_5', amount_paid: 200000, billing_reason: 'subscription_cycle', subscription: 'sub_1' });
  assert.deepEqual(await owed(), [0, 1, 2, 3], 'month 4 has no commission');
  const pay = (await api('sam', 'GET', '/payouts')).body.deals[0].payment;
  assert.equal(pay.paid_invoices, 5); assert.equal(pay.customer_email, 'dana@acme.example');
  // replaying the same event id does nothing
  const again = await worker.fetch(new Request(BASE + '/api/stripe/webhook', { method: 'POST', headers: { 'content-type': 'application/json', 'stripe-signature': `t=${Math.floor(Date.now() / 1000)},v1=${await signPayload('whsec_test', Math.floor(Date.now() / 1000), first.raw)}` }, body: first.raw }), env, ctx);
  assert.equal((await again.json()).duplicate, true);
  const acts = (await api('sam', 'GET', '/activity')).body.activity.map((a) => a.action);
  assert.ok(acts.includes('stripe_paid') && acts.includes('stripe_link') && acts.includes('stripe_signed_up') && acts.includes('billing_started'));
  const mine = (await api('alex', 'GET', '/my/commission')).body.commissions;
  assert.equal(mine.filter((c) => c.client_paid_at).length, 4, 'the caller sees it as owed to them');
  // delete: owners only, typed name, refused once a commission was paid out, turns the Stripe link off
  assert.equal((await api('alex', 'DELETE', `/deals/${deal.dealId}`, { confirmName: lead.business })).status, 403, 'owners only');
  assert.equal((await api('sam', 'DELETE', `/deals/${deal.dealId}`, { confirmName: 'nope' })).status, 400, 'typed name must match');
  const c0 = await env.DB.prepare('SELECT id FROM commissions WHERE deal_id = ? AND month = 0').bind(deal.dealId).first('id');
  await api('sam', 'PATCH', `/commissions/${c0}`, { paid: true });
  assert.equal((await api('sam', 'DELETE', `/deals/${deal.dealId}`, { confirmName: lead.business })).status, 409, 'paid out: undo first');
  await api('sam', 'PATCH', `/commissions/${c0}`, { paid: false });
  calls.length = 0;
  const del = await api('sam', 'DELETE', `/deals/${deal.dealId}`, { confirmName: lead.business.toUpperCase() }, fakeStripe);
  assert.equal(del.status, 200, JSON.stringify(del.body));
  assert.match(calls[0].url, /\/payment_links\/plink_1$/); assert.equal(calls[0].body.get('active'), 'false');
  for (const t of ['deals', 'commissions', 'deal_terms', 'deal_payments', 'stripe_invoices'])
    assert.equal(await env.DB.prepare(`SELECT COUNT(*) n FROM ${t} WHERE ${t === 'deals' ? 'id' : 'deal_id'} = ?`).bind(deal.dealId).first('n'), 0, `${t} cleared`);
  assert.equal(await env.DB.prepare('SELECT status FROM leads WHERE id = ?').bind(lead.id).first('status'), 'Meeting Held');
  assert.equal((await api('alex', 'GET', '/my/commission')).body.commissions.length, 0);
  assert.equal((await api('sam', 'GET', '/payouts')).body.deals.length, 0);
  assert.ok((await api('sam', 'GET', '/activity')).body.activity.some((a) => a.action === 'deal_deleted'));
  assert.equal((await api('sam', 'DELETE', `/deals/${deal.dealId}`, { confirmName: lead.business })).status, 404);
});

test('Stripe: older payment links (setup + month 1 at checkout) keep their commission mapping', async () => {
  const { env, api } = await setup();
  const { signPayload, ensureStripeSchema } = await import('../src/stripe.js');
  await importLeads(env, CSV);
  const lead = (await api('sam', 'GET', '/leads?q=acme')).body.leads[0];
  const deal = (await api('sam', 'POST', '/deals', { leadId: lead.id, package: 'growth', callerId: 3 })).body;
  env.STRIPE_SECRET_KEY = 'rk_test_x'; env.STRIPE_WEBHOOK_SECRET = 'whsec_test';
  await ensureStripeSchema(env);
  await env.DB.prepare("INSERT INTO deal_payments (deal_id, link_id, url, subscription_id, created_at) VALUES (?, 'plink_old', 'https://buy.stripe.com/old', 'sub_old', 1)").bind(deal.dealId).run();
  assert.equal(await env.DB.prepare('SELECT billing FROM deal_payments WHERE deal_id = ?').bind(deal.dealId).first('billing'), 'auto');
  const t = Math.floor(Date.now() / 1000);
  const raw = JSON.stringify({ id: 'evt_old_1', type: 'invoice.paid', data: { object: { id: 'in_old_1', amount_paid: 300000, billing_reason: 'subscription_create', subscription: 'sub_old' } } });
  await worker.fetch(new Request(BASE + '/api/stripe/webhook', { method: 'POST', headers: { 'content-type': 'application/json', 'stripe-signature': `t=${t},v1=${await signPayload('whsec_test', t, raw)}` }, body: raw }), env, ctx);
  const owed = (await env.DB.prepare('SELECT month FROM commissions WHERE deal_id = ? AND client_paid_at IS NOT NULL ORDER BY month').bind(deal.dealId).all()).results.map((r) => r.month);
  assert.deepEqual(owed, [0, 1]);
  assert.equal((await api('sam', 'POST', `/deals/${deal.dealId}/start-billing`, {})).status, 409, 'old links already bill monthly');
});

test('callers see only their own stuff: stats, do-not-call list, lead history, team list', async () => {
  const { env, api } = await setup();
  await importLeads(env, CSV);
  await api('sam', 'PATCH', '/users/3', { niche: 'Plumber' });
  await api('sam', 'PATCH', '/users/4', { niche: 'Dentist' });
  const run = (sql, ...a) => env.DB.prepare(sql).bind(...a).run();
  const t = Date.now();
  const acme = await env.DB.prepare("SELECT id FROM leads WHERE business LIKE 'Acme%'").first('id');
  const bright = await env.DB.prepare("SELECT id FROM leads WHERE business = 'Bright Dental'").first('id');
  await run("INSERT INTO calls (lead_id, user_id, outcome, conversation, created_at) VALUES (?, 3, 'no_answer', 0, ?)", acme, t - 5000);
  await run("INSERT INTO calls (lead_id, user_id, outcome, conversation, created_at) VALUES (?, 4, 'callback', 1, ?)", bright, t - 4000);
  // a call Bo made on Acme before it moved to Alex, and a meeting Bo booked on it
  await run("INSERT INTO calls (lead_id, user_id, outcome, conversation, created_at) VALUES (?, 4, 'no_answer', 0, ?)", acme, t - 9000);
  await run("INSERT INTO meetings (lead_id, booked_by, starts_at, ends_at, prospect_email, video_link, status, created_at) VALUES (?, 4, ?, ?, 'old@x.example', 'https://x', 'canceled', ?)", acme, t - 86400e3, t - 86400e3 + 900e3, t - 2 * 86400e3);
  await api('alex', 'POST', '/dnc', { phone: '305-555-0110', reason: 'Alex added' });
  await api('bo', 'POST', '/dnc', { phone: '305-555-0111', reason: 'Bo added' });

  const st = (await api('alex', 'GET', '/stats')).body;
  assert.deepEqual(st.rows.map((r) => r.name), ['Alex Caller'], 'only their own row');
  assert.equal(st.top, null);
  assert.equal(st.me.calls, 1);
  assert.ok(!JSON.stringify(st).includes('Bo Caller'));
  assert.equal((await api('sam', 'GET', '/stats')).body.rows.length, 2, 'owners see everyone');

  const dnc = (await api('alex', 'GET', '/dnc')).body;
  assert.deepEqual(dnc.numbers.map((n) => n.reason), ['Alex added']);
  assert.equal((await api('sam', 'GET', '/dnc')).body.numbers.length, 2);
  assert.equal((await api('alex', 'POST', '/leads/' + bright + '/outcome', { outcome: 'no_answer' })).status, 404, 'other callers\' leads look missing');

  const detail = (await api('alex', 'GET', '/leads/' + acme)).body;
  assert.deepEqual(detail.calls.map((c) => c.name).sort(), ['Alex Caller', 'Someone else']);
  assert.equal(detail.meetings.length, 0, 'meetings someone else booked stay hidden');
  assert.ok(!JSON.stringify(detail).includes('Bo Caller') && !JSON.stringify(detail).includes('old@x.example'));
  const samView = (await api('sam', 'GET', '/leads/' + acme)).body;
  assert.ok(samView.calls.some((c) => c.name === 'Bo Caller') && samView.meetings.length === 1, 'owners see the full history');

  assert.equal((await api('alex', 'GET', '/users')).status, 403);
  assert.equal((await api('alex', 'GET', '/leads/' + bright)).status, 404);
  const leads = (await api('alex', 'GET', '/leads')).body;
  assert.ok(leads.leads.every((l) => l.assigned_to === 3));
});

test('owners money tab: revenue, monthly revenue, caller pay, fees, expenses, profit', async () => {
  const { env, api } = await setup();
  const { signPayload } = await import('../src/stripe.js');
  const { expenseCharges, periodRange, monthStart, ownerPct } = await import('../src/cc/money.js');
  await importLeads(env, CSV);
  const acme = (await api('sam', 'GET', '/leads?q=acme')).body.leads[0];
  const bright = (await api('sam', 'GET', '/leads?q=bright')).body.leads[0];
  // Acme: Growth with a $1,000 setup typed in + $2,000/mo, via Stripe, caller Alex. Bright: Starter ($500 setup) by hand, caller Bo.
  const d1 = (await api('sam', 'POST', '/deals', { leadId: acme.id, package: 'growth', setup: 1000, monthly: 2000, callerId: 3 })).body.dealId;
  const d2 = (await api('sam', 'POST', '/deals', { leadId: bright.id, package: 'starter', monthly: 1000, callerId: 4 })).body.dealId;
  env.STRIPE_SECRET_KEY = 'rk_test_x'; env.STRIPE_WEBHOOK_SECRET = 'whsec_test';
  const fake = { fetch: async (url) => new Response(JSON.stringify({ id: url.endsWith('/payment_links') ? 'plink_1' : 'price_1', url: 'https://buy.stripe.com/test_m' }), { status: 200 }) };
  await api('sam', 'POST', `/deals/${d1}/payment-link`, {}, fake);
  let n = 0;
  const hook = async (type, object) => {
    const raw = JSON.stringify({ id: `evt_m${++n}`, type, data: { object } });
    const ts = Math.floor(Date.now() / 1000);
    const r = await worker.fetch(new Request(BASE + '/api/stripe/webhook', { method: 'POST', headers: { 'content-type': 'application/json', 'stripe-signature': `t=${ts},v1=${await signPayload('whsec_test', ts, raw)}` }, body: raw }), env, ctx);
    assert.equal(r.status, 200);
  };
  await hook('checkout.session.completed', { subscription: 'sub_m', metadata: { deal_id: String(d1) }, customer_details: { email: 'dana@acme.example' } });
  await hook('invoice.paid', { id: 'in_m1', amount_paid: 100000, billing_reason: 'subscription_create', subscription: 'sub_m' });
  let m = (await api('sam', 'GET', '/money')).body;
  assert.equal(m.recurring.holdCents, 200000, 'setup paid, monthly on hold');
  assert.equal(m.recurring.mrrCents, 0);
  assert.equal(m.recurring.waitingCents, 100000, 'Bright has no link and has not paid');
  await api('sam', 'POST', `/deals/${d1}/start-billing`, {}, fake);
  await hook('invoice.paid', { id: 'in_m2', amount_paid: 200000, billing_reason: 'subscription_update', subscription: 'sub_m' });
  // Bright paid its setup fee by hand
  const c = await env.DB.prepare('SELECT id FROM commissions WHERE deal_id = ? AND month = 0').bind(d2).first('id');
  await api('sam', 'PATCH', `/commissions/${c}`, { clientPaid: true });
  // expenses: validation, a one-time, a monthly
  assert.equal((await api('sam', 'POST', '/expenses', { label: '', amount: 5, date: '2026-12-01' })).status, 400);
  assert.equal((await api('sam', 'POST', '/expenses', { label: 'X', amount: -5, date: '2026-12-01' })).status, 400);
  assert.equal((await api('sam', 'POST', '/expenses', { label: 'X', amount: 5, date: 'yesterday' })).status, 400);
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date());
  const lawyer = (await api('sam', 'POST', '/expenses', { label: 'Lawyer', amount: 1500, date: today })).body.id;
  const tools = (await api('tristan', 'POST', '/expenses', { label: 'Tools', amount: '114.50', date: today, monthly: true })).body.id;
  assert.ok((await env.DB.prepare('SELECT max(spent_at) t FROM expenses').first('t')) <= Date.now(), 'an expense dated today is never in the future, at any time of day');

  m = (await api('sam', 'GET', '/money')).body;
  assert.equal(m.revenue.cents, 100000 + 200000 + 50000);
  assert.deepEqual([m.revenue.setupCents, m.revenue.monthlyCents, m.revenue.stripeCents, m.revenue.handCents], [150000, 200000, 300000, 50000]);
  assert.equal(m.costs.commissionCents, 25000 + 50000 + 12500, 'Alex setup + month 1, Bo setup');
  assert.equal(m.costs.stripeFeeCents, (2900 + 30) + (5800 + 30), 'estimate on Stripe payments only');
  assert.equal(m.costs.expenseCents, 150000 + 11450);
  // the split (Tristan, Dec 14): caller commission, Sam 10% and Tristan 10% of each payment, the rest to the business
  assert.equal(m.costs.ownerPayCents, 70000);
  assert.deepEqual(m.split.owners.map((o) => [o.name, o.pct, o.cents]), [['Sam Eyde III', 10, 35000], ['Tristan Kerr', 10, 35000]]);
  assert.equal(m.split.callerCents, 87500);
  assert.equal(m.split.businessCents, 350000 - 87500 - 70000);
  assert.equal(m.profitCents, 350000 - 87500 - 70000 - 8760 - 161450, 'business keeps: after commission, owner pay, fees and expenses');
  assert.equal(m.split.businessKeepsCents, m.profitCents);
  assert.equal(m.split.setAside, undefined); assert.equal(m.setAside, undefined);
  for (const x of m.ledger.filter((e) => e.type === 'payment')) assert.equal(x.split.callerCents + x.split.owners.reduce((a, o) => a + o.cents, 0) + x.split.businessCents, x.cents, 'each payment splits fully');
  const setupPay = m.ledger.find((e) => e.type === 'payment' && e.cents === 100000).split;
  assert.deepEqual([setupPay.callerCents, setupPay.owners.map((o) => o.cents), setupPay.businessCents], [25000, [10000, 10000], 55000], 'setup: caller 25%, owners 10% each, business 55%');
  assert.equal(m.recurring.mrrCents, 200000); assert.equal(m.recurring.arrCents, 2400000);
  assert.equal(m.owedToCallersCents, 87500);
  assert.deepEqual(m.callers.map((x) => [x.name, x.owedCents, x.waitingCents]), [['Alex Caller', 75000, 100000], ['Bo Caller', 12500, 75000]]);
  const ac = m.clients.find((x) => x.business.startsWith('Acme'));
  assert.deepEqual([ac.state, ac.collectedCents, ac.commissionCents, ac.keptCents], ['billing', 300000, 75000, 300000 - 75000 - 60000 - 8760]);
  assert.equal(ac.ownerPayCents, 60000);
  assert.equal(m.clients.find((x) => x.business === 'Bright Dental').state, 'nolink');
  assert.equal(m.months.length, 12);
  assert.equal(m.months[11].revenueCents, 350000);
  assert.equal(m.monthlyExpenseCents, 11450);
  assert.equal((await api('sam', 'GET', '/money?period=last')).body.revenue.cents, 0);
  assert.equal((await api('sam', 'GET', '/money?period=bogus')).body.period, 'month');
  // owner draws: owners only, for an owner, validated; each owner's share and what is left
  assert.equal((await api('alex', 'POST', '/draws', { ownerId: 2, amount: 100, date: today })).status, 403);
  assert.equal((await api('sam', 'POST', '/draws', { ownerId: 3, amount: 100, date: today })).status, 400, 'callers are not owners');
  assert.equal((await api('sam', 'POST', '/draws', { ownerId: 2, amount: 0, date: today })).status, 400);
  assert.equal((await api('sam', 'POST', '/draws', { ownerId: 2, amount: 100, date: 'soon' })).status, 400);
  const draw = (await api('sam', 'POST', '/draws', { ownerId: 2, amount: '100.25', date: today, note: 'December' })).body.id;
  assert.ok(draw);
  assert.equal((await api('sam', 'POST', '/expenses', { label: 'Odd', amount: 5, date: today, category: 'Not a category' })).status, 400);
  const cat = (await api('sam', 'POST', '/expenses', { label: 'Ads', amount: 10, date: today, category: 'Marketing' })).body.id;
  m = (await api('sam', 'GET', '/money')).body;
  const profitNow = 350000 - 87500 - 70000 - 8760 - 161450 - 1000;
  assert.equal(m.profitCents, profitNow);
  const tk = m.owners.find((o) => o.name === 'Tristan Kerr');
  const se = m.owners.find((o) => o.name === 'Sam Eyde III');
  assert.deepEqual([tk.pct, tk.shareCents, tk.periodShareCents, tk.drawnCents, tk.leftCents, tk.periodDrawnCents], [10, 35000, 35000, 10025, 35000 - 10025, 10025]);
  assert.equal(m.cash.ownersLeftCents, 35000 + 35000 - 10025);
  assert.equal(m.cash.businessOwnCents, m.cash.balanceCents - m.cash.ownersLeftCents - m.cash.callersOwedCents);
  assert.equal(se.drawnCents, 0);
  assert.equal(m.draws.length, 1); assert.equal(m.draws[0].note, 'December');
  // the ledger lists every payment, fee, payout, expense and draw in the period
  const types = m.ledger.map((x) => x.type);
  assert.equal(types.filter((t) => t === 'payment').length, 3);
  assert.equal(types.filter((t) => t === 'fee').length, 2);
  assert.equal(types.filter((t) => t === 'expense').length, 3);
  assert.equal(types.filter((t) => t === 'draw').length, 1);
  assert.ok(m.ledger.every((x, i) => i === 0 || m.ledger[i - 1].at >= x.at), 'newest first');
  assert.equal(m.ledger.filter((x) => x.type === 'payment').reduce((s, x) => s + x.cents, 0), m.revenue.cents);
  // cash and key numbers
  assert.equal(m.cash.drawCents, 10025);
  assert.equal(m.cash.netCents, m.cash.inCents - m.cash.callerPaidCents - m.cash.stripeFeeCents - m.cash.expenseCents - m.cash.drawCents);
  assert.equal(m.stats.payments, 3); assert.equal(m.stats.newClients, 2);
  assert.equal(m.stats.marginPct, Math.round((1000 * profitNow) / 350000) / 10);
  assert.equal(m.stats.lifetimeCents, 350000);
  assert.equal(m.expensesByCategory.find((x) => x.name === 'Marketing').cents, 1000);
  assert.equal((await api('sam', 'DELETE', `/expenses/${cat}`)).status, 200);
  assert.equal((await api('alex', 'DELETE', `/draws/${draw}`)).status, 403);
  assert.equal((await api('tristan', 'DELETE', `/draws/${draw}`)).status, 200);
  assert.equal((await api('tristan', 'DELETE', `/draws/${draw}`)).status, 404);
  assert.equal((await api('sam', 'GET', '/money')).body.owners.find((o) => o.name === 'Tristan Kerr').drawnCents, 0);
  // stop and delete expenses; the activity log records it
  assert.equal((await api('sam', 'PATCH', `/expenses/${lawyer}`, { stop: true })).status, 400, 'one-time expenses cannot be stopped');
  assert.equal((await api('sam', 'PATCH', `/expenses/${tools}`, { stop: true })).status, 200);
  assert.equal((await api('sam', 'PATCH', `/expenses/${tools}`, { stop: true })).status, 400, 'stops once');
  assert.equal((await api('sam', 'DELETE', `/expenses/${lawyer}`)).status, 200);
  assert.equal((await api('sam', 'DELETE', `/expenses/${lawyer}`)).status, 404);
  assert.equal((await api('sam', 'GET', '/money')).body.costs.expenseCents, 11450, 'a stopped monthly expense keeps its past charges');
  const acts = (await api('sam', 'GET', '/activity')).body.activity.map((a) => a.action);
  assert.ok(['expense_added', 'expense_stopped', 'expense_deleted', 'draw_added', 'draw_deleted'].every((a) => acts.includes(a)));
  // the plan ends in Stripe: monthly revenue drops
  await hook('customer.subscription.deleted', { id: 'sub_m' });
  m = (await api('sam', 'GET', '/money')).body;
  assert.equal(m.recurring.mrrCents, 0); assert.equal(m.recurring.endedCents, 200000);
  assert.equal(m.clients.find((x) => x.business.startsWith('Acme')).state, 'ended');
  // nothing about money reaches callers
  for (const who of ['alex', 'bo']) assert.equal((await api(who, 'GET', '/money')).status, 403);
  assert.deepEqual([ownerPct('tristan kerr'), ownerPct('Sam Eyde'), ownerPct('Alex Caller')], [10, 10, 0], 'owner pay by name, then first name');
  // helpers: monthly expenses repeat on the same day, Eastern months
  const start = Date.UTC(2026, 0, 31, 17);
  assert.equal(expenseCharges({ monthly: 1, spent_at: start, ended_at: null }, Date.UTC(2026, 3, 30, 17)).length, 4, 'Jan 31, then the 28th of Feb, Mar, Apr');
  assert.equal(expenseCharges({ monthly: 0, spent_at: start }, start - 1).length, 0);
  const now = Date.UTC(2026, 6, 4, 3); // July 3 11 pm Eastern
  assert.equal(periodRange('month', now).from, monthStart(now));
  assert.equal(new Date(monthStart(now)).toISOString(), '2026-07-01T04:00:00.000Z');
  assert.equal(new Date(periodRange('last', now).from).toISOString(), '2026-06-01T04:00:00.000Z');
});

test('callers see only their own commission rate, with no hint of a default or of other callers\' rates', async () => {
  const { api } = await setup();
  // Alex gets his own rate (30%); Bo stays on the default
  assert.equal((await api('sam', 'PUT', '/users/3/commission', { setupPct: 30, monthlyPct: 30, months: 3, confirmName: 'Alex Caller' })).status, 200);
  for (const [who, pct] of [['alex', 30], ['bo', 25]]) {
    const mine = (await api(who, 'GET', '/my/commission')).body;
    assert.deepEqual(mine.rates, { setupPct: pct, monthlyPct: pct, months: 3 }, `${who} sees only the numbers of their own rate`);
    const home = (await api(who, 'GET', '/home')).body;
    assert.equal(home.earnings.rates, `${pct}% of setup + ${pct}% of months 1-3`);
    const me = (await api(who, 'GET', '/me')).body;
    assert.equal(me.config.commission, undefined, 'no default rate in the caller config');
    // nothing a caller can load says "custom" or "default", or carries another rate
    for (const path of ['/my/commission', '/home', '/me', '/stats', '/leads']) {
      const body = JSON.stringify((await api(who, 'GET', path)).body);
      assert.doesNotMatch(body, /"custom"|default_?rates|setup_pct|monthly_pct|commission_months/i, `${who} ${path}`);
      assert.doesNotMatch(body, new RegExp(`${pct === 30 ? 25 : 30}% of setup`), `${who} ${path}: no other rate`);
      assert.doesNotMatch(body, /40%|minPct|maxPct|"25% to/i, `${who} ${path}: no commission range`);
    }
    for (const path of ['/users', '/payouts', '/money']) assert.equal((await api(who, 'GET', path)).status, 403, `${who} ${path}`);
  }
});

test('emails: founders’ own addresses go to the joint inbox; every booked meeting goes to all three with info@ as host', async () => {
  const { recipients } = await import('../src/email.js');
  const { BRAND } = await import('../src/config.js');
  const info = 'info@gleydetechnologies.com', tk = 'tristankerr@gleydetechnologies.com', se = 'sameyde@gleydetechnologies.com';
  assert.equal(BRAND.ownersInbox, info);
  assert.equal(BRAND.meetingHost, info);
  assert.deepEqual([...BRAND.meetingTeam].sort(), [info, se, tk].sort());
  assert.deepEqual(recipients([se, 'TristanKerr@GleydeTechnologies.com']), [info], 'both founders collapse to one copy at info@');
  assert.deepEqual(recipients([info, 'gleydetech@gmail.com', tk]), [info, 'gleydetech@gmail.com']);
  assert.deepEqual(recipients('dana@acme.example'), ['dana@acme.example']);
  assert.deepEqual(recipients([info, tk, se], { ownersDirect: true }), [info, tk, se]);

  const inv = ics({ uid: 'u2', start: Date.UTC(2027, 0, 15, 22), end: Date.UTC(2027, 0, 15, 22, 15), summary: 'Walkthrough', description: 'x', location: 'https://meet.google.com/abc', prospect: { email: 'dana@acme.example', name: 'Dana Reyes' } });
  const unfolded = inv.replace(/\r\n /g, '');
  assert.match(unfolded, new RegExp(`ORGANIZER;CN=Gleyde Marketing:mailto:${info}`));
  for (const a of [info, tk, se]) assert.match(unfolded, new RegExp(`ATTENDEE;ROLE=CHAIR;[^\\r\\n]*:mailto:${a}`), a);
  assert.match(unfolded, /ATTENDEE;CN=Dana Reyes;ROLE=REQ-PARTICIPANT;[^\r\n]*:mailto:dana@acme\.example/);
  assert.ok(inv.split('\r\n').every((l) => l.length <= 75));

  // a caller books from /team: prospect gets the invite, info@ + both founders get the notice with the invite
  const { env, api } = await setup();
  await env.DB.prepare("INSERT INTO leads (created_at, updated_at, source, business, phone, phone_norm, status, assigned_to) VALUES (0, 0, 'import', 'Acme Plumbing', '918-555-0142', '9185550142', 'New', 3)").run();
  const lead = (await api('alex', 'GET', '/leads?q=acme')).body.leads[0];
  const slot = (await api('alex', 'GET', '/slots')).body.slots[0];
  const sent = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (_u, init) => { sent.push(JSON.parse(init.body)); return new Response('{}', { status: 200 }); };
  env.RESEND_API_KEY = 'test'; env.EMAIL_FROM = 'noreply@example.org';
  try {
    const book = await api('alex', 'POST', '/meetings', { leadId: lead.id, startsAt: slot.start, prospectName: 'Dana Reyes', prospectEmail: 'dana@acme.example' , ...BOOK });
    assert.equal(book.status, 200, JSON.stringify(book.body));
    for (let i = 0; i < 50 && sent.length < 2; i++) await new Promise((r) => setTimeout(r, 10));
    // a new caller signs up: the owners' notice goes to info@ only
    await worker.fetch(new Request(BASE + '/api/cc/signup', { method: 'POST', headers: { 'content-type': 'application/json', origin: BASE, 'cf-connecting-ip': '198.51.100.77' }, body: JSON.stringify({ name: 'Cy New', email: 'cy@example.org', password: 'a long enough password', ...AGREE }) }), env, ctx);
    for (let i = 0; i < 50 && sent.length < 4; i++) await new Promise((r) => setTimeout(r, 10));
    // an owner approves them: they get a "your account is ready" email
    const cy = await env.DB.prepare("SELECT id FROM users WHERE email = 'cy@example.org'").first();
    const ok = await api('sam', 'PATCH', `/users/${cy.id}`, { active: true, confirmName: 'Cy New' });
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    for (let i = 0; i < 50 && sent.length < 5; i++) await new Promise((r) => setTimeout(r, 10));
  } finally { globalThis.fetch = realFetch; }
  const ack = sent.find((e) => /^We got your/.test(e.subject));
  assert.deepEqual(ack?.to, ['cy@example.org'], 'the new caller hears we got the request');
  const ready = sent.find((e) => /caller account is ready$/.test(e.subject));
  assert.deepEqual(ready?.to, ['cy@example.org'], 'and again when approved');
  assert.match(ready.text, /\/team\//);
  const toProspect = sent.find((e) => e.to.includes('dana@acme.example'));
  const toTeam = sent.find((e) => /^Meeting booked:/.test(e.subject));
  assert.ok(toProspect && toTeam, JSON.stringify(sent.map((e) => [e.to, e.subject])));
  for (const a of [info, tk, se]) assert.ok(toTeam.to.includes(a), a);
  assert.match(toTeam.text, /CLOSING BRIEF\nRole: Owner\n/, 'the owners get the closing brief');
  assert.match(toTeam.text, /Why they agreed to the meeting \(what caught their interest\): Was surprised ChatGPT/);
  assert.ok(!/CLOSING BRIEF|surprised ChatGPT/.test(toProspect.text), 'the prospect never sees the brief');
  const teamIcs = decodeURIComponent(escape(atob(toTeam.attachments[0].content))).replace(/\r\n /g, '');
  assert.match(teamIcs, new RegExp(`ORGANIZER;CN=Gleyde Marketing:mailto:${info}`));
  assert.match(teamIcs, /mailto:dana@acme\.example/);
  const signupNotice = sent.find((e) => /^New caller account request/.test(e.subject));
  assert.deepEqual(signupNotice.to, [info]);
  assert.ok(!sent.some((e) => e !== toTeam && e.to.some((a) => a === tk || a === se)), 'no other email goes to a founder’s own address');
  assert.ok(sent.every((e) => e.reply_to), 'every email has a reply-to (noreply@ has no inbox)');
  assert.equal(signupNotice.reply_to, info, 'replies default to info@');
  assert.equal(toTeam.reply_to, 'dana@acme.example', 'a set reply-to is kept');
});

test('Google Meet per meeting: owners connect info@, each booking gets its own Meet with the business invited, falls back to the shared room', async () => {
  const { env, api } = await setup();
  const info = 'info@gleydetechnologies.com';
  // not set up: owners see that, callers cannot see it at all, and booking keeps the shared room
  assert.equal((await api('alex', 'GET', '/google')).status, 403);
  const st0 = await api('sam', 'GET', '/google');
  assert.deepEqual([st0.body.google.configured, st0.body.google.connected], [false, false]);
  assert.equal((await api('sam', 'POST', '/google/connect', {})).status, 503);
  // read-only: the Calendar page's Google status works even before the tables exist (days the D1 write quota is used up)
  await env.DB.prepare('DROP TABLE google_auth').run();
  const st1 = await api('sam', 'GET', '/google');
  assert.equal(st1.status, 200);
  assert.equal(st1.body.google.connected, false);

  env.GOOGLE_CLIENT_ID = 'cid.apps.googleusercontent.com'; env.GOOGLE_CLIENT_SECRET = 'client-secret';
  const idToken = (email) => `x.${btoa(JSON.stringify({ email })).replace(/=+$/, '')}.y`;
  const calls = [];
  let tokenEmail = info, insertOk = true;
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (u, init = {}) => {
    const url = String(u), body = init.body ? String(init.body) : '';
    calls.push({ url, method: init.method || 'GET', body });
    if (url === 'https://oauth2.googleapis.com/token') {
      const p = new URLSearchParams(body);
      if (p.get('grant_type') === 'authorization_code') return Response.json({ access_token: 'at1', refresh_token: 'rt-secret', expires_in: 3599, id_token: idToken(tokenEmail) });
      assert.equal(p.get('refresh_token'), 'rt-secret');
      return Response.json({ access_token: 'at2', expires_in: 3599 });
    }
    if (url.startsWith('https://www.googleapis.com/calendar/v3/calendars/primary/events')) {
      if ((init.method || 'GET') === 'DELETE') return new Response(null, { status: 204 });
      if (!insertOk) return new Response('{}', { status: 500 });
      return Response.json({ id: `ev${calls.length}`, hangoutLink: `https://meet.google.com/abc-defg-h${calls.length % 10}` });
    }
    return new Response('{}', { status: 200 });
  };
  const callback = (qs) => worker.fetch(new Request(`${BASE}/api/cc/google/callback?${qs}`), env, ctx);
  try {
    // caller cannot start the connection
    assert.equal((await api('alex', 'POST', '/google/connect', {})).status, 403);
    const { url } = (await api('sam', 'POST', '/google/connect', {})).body;
    const auth = new URL(url);
    assert.equal(auth.origin, 'https://accounts.google.com');
    assert.equal(auth.searchParams.get('redirect_uri'), `${BASE}/api/cc/google/callback`);
    assert.equal(auth.searchParams.get('access_type'), 'offline');
    assert.match(auth.searchParams.get('scope'), /calendar\.events/);
    const state = auth.searchParams.get('state');
    // a made-up state is refused; the wrong Google account is refused
    assert.match((await callback('state=nope&code=c')).headers.get('location'), /google=expired/);
    tokenEmail = 'tristankerr@gleydetechnologies.com';
    assert.match((await callback(`state=${state}&code=c`)).headers.get('location'), /google=wrongaccount/);
    assert.equal(await env.DB.prepare('SELECT COUNT(*) n FROM google_auth').first('n'), 0);
    // a state works once
    assert.match((await callback(`state=${state}&code=c`)).headers.get('location'), /google=expired/);
    tokenEmail = info;
    const state2 = new URL((await api('sam', 'POST', '/google/connect', {})).body.url).searchParams.get('state');
    const ok = await callback(`state=${state2}&code=c`);
    assert.equal(ok.status, 303);
    assert.match(ok.headers.get('location'), /\/team\/#\/calendar\?google=ok$/);
    const row = await env.DB.prepare('SELECT email, token_enc FROM google_auth').first();
    assert.equal(row.email, info);
    assert.ok(!row.token_enc.includes('rt-secret'), 'the refresh token is stored encrypted');
    assert.deepEqual([(await api('sam', 'GET', '/google')).body.google.connected], [true]);

    // a caller books: the meeting gets its own Google event with the business, Tristan and Sam invited
    await env.DB.prepare("INSERT INTO leads (created_at, updated_at, source, business, phone, phone_norm, status, assigned_to) VALUES (0, 0, 'import', 'Acme Plumbing', '918-555-0142', '9185550142', 'New', 3)").run();
    const lead = (await api('alex', 'GET', '/leads?q=acme')).body.leads[0];
    const slots = (await api('alex', 'GET', '/slots')).body.slots;
    const book = await api('alex', 'POST', '/meetings', { leadId: lead.id, startsAt: slots[0].start, prospectName: 'Dana Reyes', prospectEmail: 'dana@acme.example' , ...BOOK });
    assert.equal(book.status, 200, JSON.stringify(book.body));
    assert.match(book.body.videoLink, /^https:\/\/meet\.google\.com\/abc-defg-h\d$/);
    assert.match(book.body.confirmationText, new RegExp(book.body.videoLink.replace(/[.]/g, '\\.')));
    const ins = calls.find((c) => c.method === 'POST' && c.url.includes('/calendars/primary/events'));
    assert.match(ins.url, /conferenceDataVersion=1/); assert.match(ins.url, /sendUpdates=none/);
    const ev = JSON.parse(ins.body);
    assert.deepEqual(ev.attendees.map((a) => a.email).sort(), ['dana@acme.example', 'sameyde@gleydetechnologies.com', 'tristankerr@gleydetechnologies.com']);
    assert.equal(ev.conferenceData.createRequest.conferenceSolutionKey.type, 'hangoutsMeet');
    const mt = await env.DB.prepare('SELECT id, video_link, google_event_id FROM meetings WHERE lead_id = ?').bind(lead.id).first();
    assert.equal(mt.video_link, book.body.videoLink);
    assert.ok(mt.google_event_id);
    // canceling removes the Google event
    assert.equal((await api('sam', 'PATCH', `/meetings/${mt.id}`, { status: 'canceled' })).status, 200);
    assert.ok(calls.some((c) => c.method === 'DELETE' && c.url.includes(encodeURIComponent(mt.google_event_id))));
    assert.equal(await env.DB.prepare('SELECT google_event_id FROM meetings WHERE id = ?').bind(mt.id).first('google_event_id'), null);

    // Google failing never fails a booking: it falls back to the shared room
    insertOk = false;
    const book2 = await api('sam', 'POST', '/meetings', { leadId: lead.id, startsAt: slots[1].start, prospectName: 'Dana Reyes', prospectEmail: 'dana@acme.example' , ...BOOK });
    assert.equal(book2.status, 200, JSON.stringify(book2.body));
    assert.doesNotMatch(book2.body.videoLink, /abc-defg/);
    // disconnect
    assert.equal((await api('sam', 'DELETE', '/google')).status, 200);
    assert.equal((await api('sam', 'GET', '/google')).body.google.connected, false);
  } finally { globalThis.fetch = realFetch; }
});

test('keep me signed in: a lasting cookie that renews when /team opens; unticked ends when the browser closes', async () => {
  const { env } = await setup();
  const { SESSIONS } = await import('../src/config.js');
  const { sha256 } = await import('../src/http.js');
  let ip = 40;
  const login = async (remember) => {
    const body = { email: 'alex@gleyde.test', password: PW, ...(remember === undefined ? {} : { remember }) };
    const r = await worker.fetch(new Request(BASE + '/api/cc/login', { method: 'POST', headers: { 'content-type': 'application/json', origin: BASE, 'cf-connecting-ip': `203.0.113.${ip++}` }, body: JSON.stringify(body) }), env, ctx);
    assert.equal(r.status, 200);
    return r.headers.get('set-cookie');
  };
  const me = (cookie) => worker.fetch(new Request(BASE + '/api/cc/me', { headers: { origin: BASE, cookie: cookie.split(';')[0] } }), env, ctx);
  const row = async (cookie) => env.DB.prepare('SELECT expires, created_at, remember FROM sessions WHERE token_hash = ?').bind(await sha256(cookie.split(';')[0].split('=')[1])).first();

  // unticked (or an old page that does not send it): browser-session cookie, server ends it after SESSIONS.hours
  for (const plain of [await login(false), await login()]) {
    assert.doesNotMatch(plain, /Max-Age/i, 'no Max-Age, so the browser drops it when it closes');
    const s = await row(plain);
    assert.equal(s.remember, 0);
    assert.equal(s.expires - s.created_at, SESSIONS.hours * 3600e3);
    const r = await me(plain);
    assert.equal(r.status, 200);
    assert.equal(r.headers.get('set-cookie'), null, 'nothing to renew');
  }

  // ticked: the cookie and the server session both last keepSignedInDays
  const kept = await login(true);
  const days = SESSIONS.keepSignedInDays;
  assert.match(kept, new RegExp(`Max-Age=${days * 86400}(;|$)`));
  assert.match(kept, /HttpOnly/); assert.match(kept, /Secure/); assert.match(kept, /SameSite=Strict/);
  let s = await row(kept);
  assert.equal(s.remember, 1);
  assert.equal(s.expires - s.created_at, days * 86400e3);
  const fresh = await me(kept);
  assert.equal(fresh.headers.get('set-cookie'), null, 'not renewed again the same day (saves database writes)');
  const user = (await fresh.json()).user;
  assert.equal(user.session_keep, undefined); assert.equal(user.session_expires, undefined);

  // two days later it renews: a full keepSignedInDays from now, same token
  const t = await sha256(kept.split(';')[0].split('=')[1]);
  await env.DB.prepare('UPDATE sessions SET expires = expires - ? WHERE token_hash = ?').bind(2 * 86400e3, t).run();
  const before = Date.now();
  const renewed = await me(kept);
  assert.equal(renewed.status, 200);
  const sc = renewed.headers.get('set-cookie');
  assert.equal(sc.split(';')[0], kept.split(';')[0], 'same sign-in, longer life');
  assert.match(sc, new RegExp(`Max-Age=${days * 86400}(;|$)`));
  s = await row(kept);
  assert.ok(s.expires >= before + days * 86400e3);

  // an expired kept sign-in is over
  await env.DB.prepare('UPDATE sessions SET expires = ? WHERE token_hash = ?').bind(Date.now() - 1, t).run();
  assert.equal((await me(kept)).status, 401);

  // signing out ends it at once
  const again = await login(true);
  await worker.fetch(new Request(BASE + '/api/cc/logout', { method: 'POST', headers: { origin: BASE, cookie: again.split(';')[0] } }), env, ctx);
  assert.equal((await me(again)).status, 401);
});

test('owner Discord alerts: bookings, new callers and payments post to #owners with no contact details', async () => {
  const { env, api } = await setup();
  const { signPayload } = await import('../src/stripe.js');
  const posts = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    if (String(url).startsWith('https://discord.com/api/webhooks/')) { posts.push(JSON.parse(init.body)); return new Response(null, { status: 204 }); }
    return realFetch(url, init);
  };
  const pending = [];
  const ctx2 = { waitUntil: (p) => pending.push(p) };
  const settle = async () => { await Promise.all(pending.splice(0)); };
  try {
    // no webhook set: nothing is posted
    await worker.fetch(new Request(BASE + '/api/cc/signup', { method: 'POST', headers: { 'content-type': 'application/json', origin: BASE, 'cf-connecting-ip': '198.51.100.20' }, body: JSON.stringify({ name: 'Nobody Here', email: 'nobody@example.org', password: 'a long enough password', ...AGREE }) }), env, ctx2);
    await settle();
    assert.equal(posts.length, 0);

    env.DISCORD_OWNERS_WEBHOOK = 'https://discord.com/api/webhooks/123/abc-DEF_9';
    // new caller
    await worker.fetch(new Request(BASE + '/api/cc/signup', { method: 'POST', headers: { 'content-type': 'application/json', origin: BASE, 'cf-connecting-ip': '198.51.100.21' }, body: JSON.stringify({ name: 'Jordan Lee', email: 'jordan@example.org', password: 'a long enough password', ...AGREE }) }), env, ctx2);
    await settle();
    assert.match(posts.at(-1).content, /^🙋 New caller signed up: Jordan, waiting for approval/);
    assert.doesNotMatch(posts.at(-1).content, /jordan@example\.org|Lee/);
    assert.deepEqual(posts.at(-1).allowed_mentions, { parse: [] }, 'an alert can never ping anyone');

    // caller books a meeting
    await importLeads(env, CSV);
    await api('sam', 'PATCH', '/users/3', { niche: 'Plumber' });
    await api('sam', 'PUT', '/availability', { blocks: Array.from({ length: 7 }, (_, d) => ({ weekday: d, start: 0, end: 1440 })) });
    const slots = (await api('alex', 'GET', '/slots')).body.slots;
    const lead = (await api('alex', 'GET', '/leads?q=acme')).body.leads[0];
    const res = await worker.fetch(new Request(BASE + '/api/cc/meetings', { method: 'POST', headers: { origin: BASE, cookie: '', 'content-type': 'application/json' }, body: '{}' }), env, ctx2);
    assert.equal(res.status, 401);
    const before = posts.length;
    const book = await api('alex', 'POST', '/meetings', { leadId: lead.id, startsAt: slots[0].start, prospectName: 'Dana Reyes', prospectEmail: 'dana@acme.example', ...BOOK });
    assert.equal(book.status, 200);
    assert.equal(posts.length, before + 1, 'one alert per booking');
    const m = posts.at(-1).content;
    assert.match(m, /^📅 New meeting booked: \*\*Acme Plumbing, LLC\*\*, Tulsa, .+, booked by Alex$/);
    assert.doesNotMatch(m, /dana|Reyes|555/i, 'no prospect name, email or phone');
    assert.doesNotMatch(m, /surprised ChatGPT|closing brief/i, 'the closing brief never goes to Discord');

    // Stripe payment
    env.STRIPE_SECRET_KEY = 'rk_test_x'; env.STRIPE_WEBHOOK_SECRET = 'whsec_test';
    const deal = (await api('sam', 'POST', '/deals', { leadId: lead.id, package: 'growth', callerId: 3, meetingId: book.body.meetingId })).body;
    const hook = async (id, type, object) => {
      const raw = JSON.stringify({ id, type, data: { object } });
      const t = Math.floor(Date.now() / 1000);
      return worker.fetch(new Request(BASE + '/api/stripe/webhook', { method: 'POST', headers: { 'content-type': 'application/json', 'stripe-signature': `t=${t},v1=${await signPayload('whsec_test', t, raw)}` }, body: raw }), env, ctx2);
    };
    assert.equal((await hook('evt_a', 'invoice.paid', { id: 'in_a', amount_paid: 50000, billing_reason: 'subscription_create', metadata: { deal_id: String(deal.dealId) } })).status, 200);
    await settle();
    assert.equal(posts.at(-1).content, '💵 Payment received: **$500.00** setup fee + month 1 from **Acme Plumbing, LLC**');
    await hook('evt_b', 'charge.refunded', { amount_refunded: 50000, receipt_email: 'dana@acme.example' });
    await settle();
    assert.match(posts.at(-1).content, /^↩️ Refund in Stripe: \$500\.00\./);
    assert.doesNotMatch(posts.at(-1).content, /dana/);
    // a bank transfer started at checkout that fails days later: an alert and a log line, and nothing is marked paid
    const paidBefore = await env.DB.prepare('SELECT COUNT(*) n FROM stripe_invoices').first('n');
    assert.equal((await hook('evt_c', 'checkout.session.async_payment_failed', { id: 'cs_c', metadata: { deal_id: String(deal.dealId) }, customer_details: { email: 'dana@acme.example' } })).status, 200);
    await settle();
    assert.equal(posts.at(-1).content, '⚠️ Bank payment did not go through: **Acme Plumbing, LLC**. Nothing was paid. The payment link only works once, so open this client in Stripe to see why, and send them the unpaid invoice from there.');
    assert.equal(await env.DB.prepare('SELECT COUNT(*) n FROM stripe_invoices').first('n'), paidBefore);
    assert.equal(await env.DB.prepare("SELECT detail FROM activity_log WHERE action = 'stripe_failed' ORDER BY id DESC LIMIT 1").first('detail'), 'the bank payment started at checkout did not go through');

    // Discord down: the action still succeeds
    globalThis.fetch = async (url, init) => (String(url).startsWith('https://discord.com/') ? new Response('no', { status: 500 }) : realFetch(url, init));
    const r = await worker.fetch(new Request(BASE + '/api/cc/signup', { method: 'POST', headers: { 'content-type': 'application/json', origin: BASE, 'cf-connecting-ip': '198.51.100.22' }, body: JSON.stringify({ name: 'Kim Park', email: 'kim@example.org', password: 'a long enough password', ...AGREE }) }), env, ctx2);
    await settle();
    assert.equal(r.status, 200);
  } finally { globalThis.fetch = realFetch; }
});

test('Leads search finds a business by phone number in any format, in every status (Tristan 2026-12-18)', async () => {
  const { env, api } = await setup();
  await env.DB.prepare("INSERT INTO leads (created_at, updated_at, source, business, phone, phone_norm, status, assigned_to) VALUES (0, 0, 'import', 'Acme Plumbing', '(517) 555-1234', '5175551234', 'Meeting Booked', 3)").run();
  await env.DB.prepare("INSERT INTO leads (created_at, updated_at, source, business, phone, phone_norm, status, assigned_to) VALUES (0, 0, 'import', 'Other Co', '(517) 555-9999', '5175559999', 'New', 3)").run();
  for (const q of ['(517) 555-1234', '517-555-1234', '517.555.1234', '5175551234', '+1 (517) 555-1234', '1-517-555-1234', '15175551234', '555-1234']) {
    const r = await api('alex', 'GET', `/leads?${new URLSearchParams({ status: 'To call', q })}`);
    assert.deepEqual(r.body.leads.map((l) => l.business), ['Acme Plumbing'], q);
    assert.equal(r.body.phoneSearch, true, q);
  }
  // owners too, from any chip
  const own = await api('sam', 'GET', `/leads?${new URLSearchParams({ status: 'Closed Lost', q: '+1 517 555 1234' })}`);
  assert.deepEqual(own.body.leads.map((l) => l.business), ['Acme Plumbing']);
  // a word search still keeps the chip
  const word = await api('alex', 'GET', `/leads?${new URLSearchParams({ status: 'To call', q: 'acme' })}`);
  assert.equal(word.body.leads.length, 0, 'Meeting Booked is not on To Call');
  assert.equal(word.body.phoneSearch, false);
  // a caller still only finds their own leads by number
  await env.DB.prepare('UPDATE leads SET assigned_to = NULL').run();
  assert.equal((await api('alex', 'GET', '/leads?q=5175551234')).body.leads.length, 0);
});

test('New Year rate: lower monthly prices until Jan 31, 2027 (Eastern), then full price on its own', async () => {
  const { PACKAGES, NEW_YEAR_RATE, monthlyNow, newYearRateOn } = await import('../src/config.js');
  const { priceLine } = await import('../src/report.js');
  assert.equal(new Date(NEW_YEAR_RATE.endsAt).toISOString(), '2027-02-01T05:00:00.000Z', 'ends at midnight Eastern, Jan 31 to Feb 1');
  const before = Date.UTC(2027, 1, 1, 4, 59), after = NEW_YEAR_RATE.endsAt;
  assert.ok(newYearRateOn(before) && !newYearRateOn(after));
  assert.deepEqual(PACKAGES.map((p) => [p.id, p.setup, p.monthly, monthlyNow(p, before), monthlyNow(p, after)]),
    [['starter', 500, 750, 500, 750], ['growth', 500, 1500, 1000, 1500], ['domination', 500, 2500, 2000, 2500]]);
  const growth = PACKAGES.find((p) => p.id === 'growth');
  assert.equal(priceLine({ ...growth, rate: 1000 }), '$1,500/month + $500 one-time setup. New Year rate: $1,000/month if you sign by January 31, 2027, kept as long as you stay');
  assert.equal(priceLine({ ...growth, rate: null }), '$1,500/month + $500 one-time setup');
});

test('closing brief: every booking from /team must carry it; saved with the meeting; owners and the booker see it', async () => {
  const { readBrief, briefRows } = await import('../src/cc/brief.js');
  const { MEETINGS } = await import('../src/config.js');
  assert.deepEqual(MEETINGS.closingBrief.map((f) => f.id), ['bestPhone', 'hook', 'concerns', 'interest'], 'Tristan trimmed it on Dec 18; notes have their own box');
  assert.ok(MEETINGS.closingBrief.every((f) => !f.placeholder), 'no example text in the boxes');
  assert.deepEqual(readBrief(BRIEF), BRIEF);
  assert.equal(readBrief({ ...BRIEF, concerns: '  ' }).concerns, undefined, 'concerns are optional');
  assert.throws(() => readBrief({ ...BRIEF, hook: '  ' }), /Why they agreed/);
  assert.throws(() => readBrief({ ...BRIEF, interest: 'Totally made up' }), /Pick an answer/);
  assert.throws(() => readBrief(null), /Fill in/);
  assert.equal(readBrief({ ...BRIEF, decisionMaker: 'Not sure' }).decisionMaker, undefined, 'removed questions are not saved');
  // answers to removed questions that were saved before still show
  assert.deepEqual(briefRows({ mainService: 'Water heaters' }), [['The service they most want more customers for', 'Water heaters']]);
  assert.equal(readBrief({ ...BRIEF, other: '' }).other, undefined, 'the last box is optional');
  assert.equal(readBrief({ ...BRIEF, sneaky: 'x' }).sneaky, undefined, 'unknown fields are dropped');
  assert.deepEqual(briefRows(JSON.stringify({ concerns: 'None' })), [['Concerns or objections they raised', 'None']]);

  const { env, api } = await setup();
  await env.DB.prepare("INSERT INTO leads (created_at, updated_at, source, business, phone, phone_norm, status, assigned_to) VALUES (0, 0, 'import', 'Acme Plumbing', '918-555-0142', '9185550142', 'New', 3)").run();
  const lead = (await api('alex', 'GET', '/leads?q=acme')).body.leads[0];
  const slot = (await api('alex', 'GET', '/slots')).body.slots[0];
  const base = { leadId: lead.id, startsAt: slot.start, prospectEmail: 'dana@acme.example' };
  assert.equal((await api('alex', 'POST', '/meetings', { ...base, prospectName: 'Dana Reyes', contactRole: 'Owner' })).status, 400, 'no brief, no booking');
  assert.equal((await api('alex', 'POST', '/meetings', { ...base, ...BOOK, prospectName: '' })).status, 400, 'name needed');
  // Tristan, Dec 20 2026: a real first name and a spoken yes, or no booking
  for (const bad of ['Owner', 'the owner', 'n/a', 'Unknown', '?', 'J', 'Ma’am', 'acme plumbing', 'Manager.']) {
    const r = await api('alex', 'POST', '/meetings', { ...base, ...BOOK, prospectName: bad });
    assert.equal(r.status, 400, `"${bad}" is not a first name`);
    assert.match(r.body.error, /first name/);
  }
  for (const live of [undefined, false, 'yes']) {
    const r = await api('alex', 'POST', '/meetings', { ...base, ...BOOK, confirmedLive: live });
    assert.equal(r.status, 400, `confirmedLive ${live} is not a yes`);
    assert.match(r.body.error, /tick the box/);
  }
  assert.equal((await api('alex', 'POST', '/meetings', { ...base, ...BOOK, brief: { ...BRIEF, hook: '' } })).status, 400);
  assert.equal(await env.DB.prepare('SELECT COUNT(*) n FROM meetings').first('n'), 0, 'nothing was booked by the failed tries');
  const ok = await api('alex', 'POST', '/meetings', { ...base, ...BOOK });
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  const slot2 = (await api('alex', 'GET', '/slots')).body.slots[0];
  assert.equal((await api('alex', 'POST', '/meetings', { ...base, startsAt: slot2.start, prospectName: 'Dana', confirmedLive: true, brief: { bestPhone: '1', hook: 'x', interest: 'Curious, not sold yet' } })).status, 200, 'role, concerns and anything else are optional');
  const mine = (await api('alex', 'GET', '/meetings')).body.meetings.find((x) => x.id === ok.body.meetingId);
  assert.deepEqual(JSON.parse(mine.brief), BRIEF, 'the caller who booked sees their own brief');
  assert.deepEqual(JSON.parse((await api('sam', 'GET', '/meetings')).body.meetings.find((x) => x.id === ok.body.meetingId).brief), BRIEF, 'owners see it');
  assert.equal((await api('bo', 'GET', '/meetings')).body.meetings.length, 0, 'other callers do not');
  assert.equal(await env.DB.prepare('SELECT contact_role FROM leads WHERE id = ?').bind(lead.id).first('contact_role'), 'Owner');
  const me = (await api('alex', 'GET', '/me')).body;
  assert.equal(me.config.meetings.brief.length, MEETINGS.closingBrief.length, 'the form gets the questions from config.js');
});

test('owners get the caller version of the caller tabs with ?as=caller (their own leads, meetings, numbers); it never widens anything', async () => {
  const { env, api } = await setup();
  await importLeads(env, CSV);
  const users = (await api('sam', 'GET', '/users')).body.users;
  const id = (n) => users.find((u) => u.name.startsWith(n)).id;
  await api('sam', 'PATCH', `/users/${id('Alex')}`, { niche: 'Plumber' });
  await api('tristan', 'PUT', '/me/niche', { niche: 'Dentist' });
  await api('alex', 'POST', '/dnc', { phone: '305-555-0110', reason: 'Alex added' });
  await api('tristan', 'POST', '/dnc', { phone: '305-555-0112', reason: 'Tristan added' });
  const t = Date.now();
  const bright = await env.DB.prepare("SELECT id FROM leads WHERE business = 'Bright Dental'").first('id');
  const acme = await env.DB.prepare("SELECT id FROM leads WHERE business LIKE 'Acme%'").first('id');
  await env.DB.prepare("INSERT INTO meetings (lead_id, booked_by, starts_at, ends_at, prospect_email, video_link, status, created_at) VALUES (?, ?, ?, ?, 'a@x.example', 'https://x', 'booked', ?)").bind(acme, id('Alex'), t + 3 * 86400e3, t + 3 * 86400e3 + 900e3, t).run();

  // the Owner tab: everything, as before
  const all = (await api('tristan', 'GET', '/leads')).body;
  assert.ok(all.leads.some((l) => l.assigned_to !== id('Tristan')), 'owners see every lead');
  assert.equal(typeof all.waiting, 'number');
  assert.equal((await api('tristan', 'GET', '/home')).body.role, 'admin');
  assert.equal((await api('tristan', 'GET', '/dnc')).body.numbers.length, 2);
  assert.equal((await api('tristan', 'GET', '/meetings')).body.meetings.length, 1);

  // the caller-style tabs: only Tristan's own
  const own = (await api('tristan', 'GET', '/leads?as=caller')).body;
  assert.ok(own.leads.length > 0 && own.leads.every((l) => l.assigned_to === id('Tristan')), 'only his own list');
  assert.ok(own.leads.some((l) => l.id === bright));
  assert.equal(own.waiting, undefined, 'no pool count');
  const home = (await api('tristan', 'GET', '/home?as=caller')).body;
  assert.equal(home.role, 'caller'); assert.equal(home.niche, 'Dentist');
  assert.deepEqual((await api('tristan', 'GET', '/dnc?as=caller')).body.numbers.map((n) => n.reason), ['Tristan added']);
  assert.equal((await api('tristan', 'GET', '/meetings?as=caller')).body.meetings.length, 0, 'meetings Alex booked are not on his own calendar');
  assert.ok((await api('tristan', 'GET', '/stats?as=caller')).body.rows.every((r) => r.userId === id('Tristan')));

  // a caller adding ?as=caller gets nothing more, and writes ignore it
  assert.ok((await api('alex', 'GET', '/leads?as=caller')).body.leads.every((l) => l.assigned_to === id('Alex')));
  assert.equal((await api('alex', 'GET', '/money?as=caller')).status, 403);
  assert.equal((await api('tristan', 'DELETE', '/dnc/3055550110?as=caller')).status, 200, 'owner writes still work');
});
