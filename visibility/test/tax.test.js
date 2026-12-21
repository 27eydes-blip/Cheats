// Owners' Tax page (src/cc/tax.js): owners only, the tax profile, the set-aside meter, deadlines,
// W-9s and 1099s, and the W-9 check before a caller payout reaches $2,000 in a year.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';
import { importLeads } from '../src/cc/api.js';
import { hashPassword } from '../src/cc/auth.js';
import { businessDay, deadlines, taxMode, membersOn, memberOf } from '../src/cc/tax.js';
import { TAX } from '../src/config.js';
import { makeD1, acceptTerms } from './d1shim.js';

const BASE = 'https://visibility.test';
const ctx = { waitUntil: () => {} };
const PW = 'correct horse battery staple';

async function setup() {
  const env = { DB: makeD1(), SITE_URL: BASE };
  const h = await hashPassword(PW);
  const add = (email, name, role) => env.DB.prepare('INSERT INTO users (email, name, role, pass_hash, salt, created_at) VALUES (?, ?, ?, ?, ?, ?)').bind(email, name, role, h.hash, h.salt, Date.now()).run();
  await add('sam@gleyde.test', 'Sam Eyde III', 'admin');
  await add('tristan@gleyde.test', 'Tristan Kerr', 'admin');
  await add('alex@gleyde.test', 'Alex Caller', 'caller');
  const cookies = {};
  for (const who of ['sam', 'tristan', 'alex']) {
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
  return { env, api };
}
const CSV = 'Business,Owner,Phone,Website,City,State,Industry\nAcme Plumbing,Dana,(918) 555-0142,,Tulsa,OK,Plumber\n';
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date());

test('tax: callers never reach the Tax page or its data', async () => {
  const { api } = await setup();
  for (const [m, path, body] of [['GET', '/tax'], ['GET', '/tax?year=2026'], ['PUT', '/tax/profile', { ein: '12-3456789' }], ['POST', '/tax/w9', { userId: 3 }], ['DELETE', '/tax/w9/3'], ['POST', '/tax/payments', {}], ['DELETE', '/tax/payments/1'], ['POST', '/tax/deadlines/2027-q1', { done: true }], ['GET', '/tax?as=caller']]) {
    assert.equal((await api('alex', m, path, body)).status, 403, `${m} ${path}`);
  }
  assert.equal((await api('nobody', 'GET', '/tax')).status, 401);
});

test('tax: /tax forwards to the Tax page of /team, never indexed', async () => {
  const env = { DB: makeD1(), SITE_URL: BASE };
  for (const p of ['/tax', '/tax/']) {
    const r = await worker.fetch(new Request(BASE + p), env, ctx);
    assert.equal(r.status, 301);
    assert.equal(r.headers.get('location'), '/team/#/tax');
    assert.equal(r.headers.get('x-robots-tag'), 'noindex, nofollow');
  }
});

test('tax: deadlines move off weekends and holidays; ownership decides how the LLC files', () => {
  assert.equal(businessDay('2027-01-31'), '2027-02-01', 'a Sunday');
  assert.equal(businessDay('2028-01-15'), '2028-01-18', 'a Saturday, then Martin Luther King Jr. Day');
  assert.equal(businessDay('2027-04-15'), '2027-04-15');
  assert.equal(businessDay('2027-02-15'), '2027-02-16', 'Presidents Day');
  const prof = { formedOn: '2026-11-20', eastLansingOffice: 'no', ownership: [{ from: '2026-11-20', members: [{ name: 'Sam Eyde III', pct: 100 }] }, { from: '2027-01-01', members: [{ name: 'Sam Eyde III', pct: 51 }, { name: 'Tristan Kerr', pct: 49 }] }] };
  assert.deepEqual(taxMode(prof, 2026), { single: true, partnership: false, changed: false, singleOwner: 'Sam Eyde III' });
  assert.equal(taxMode(prof, 2027).partnership, true);
  assert.equal(membersOn(prof, '2026-12-31').length, 1);
  assert.equal(memberOf('Tristan', membersOn(prof, '2027-03-01')).pct, 49, 'first name matches');
  assert.equal(memberOf('Tristan Kerr', membersOn(prof, '2026-12-01')), null);
  const dl = deadlines(prof, [{ name: 'Sam Eyde III' }, { name: 'Tristan Kerr' }], Date.parse('2026-12-19T15:00:00Z'));
  const keys = dl.map((d) => d.key);
  assert.ok(keys.includes('2026-q4') && keys.includes('2026-1099nec') && keys.includes('2026-schc'), keys.join(' '));
  assert.ok(!keys.includes('2026-1065'), 'no partnership return while Sam owns 100%');
  assert.ok(!keys.some((k) => k.startsWith('2026-q1')), 'nothing before the LLC was formed');
  assert.equal(dl.find((d) => d.key === '2026-1099nec').due, '2027-02-01');
  assert.ok(keys.includes('2028-mi-annual') && !keys.includes('2027-mi-annual'), 'formed after Sept 30: first annual statement in 2028');
  assert.ok(!keys.some((k) => k.endsWith('eastlansing')));
  const later = deadlines(prof, [], Date.parse('2027-12-01T15:00:00Z')).map((d) => d.key);
  assert.ok(later.includes('2027-1065'), 'partnership return once Tristan is a member');
  assert.ok(deadlines({ ...prof, eastLansingOffice: 'yes' }, [], Date.parse('2026-12-19T15:00:00Z')).some((d) => d.key === '2026-eastlansing'));
});

test('tax: profile defaults, validation, and saving an ownership change', async () => {
  const { api } = await setup();
  let d = (await api('sam', 'GET', '/tax')).body;
  assert.equal(d.profile.legalName, 'Gleyde Technologies, LLC');
  assert.deepEqual(d.currentMembers, [{ name: 'Sam Eyde III', pct: 100 }]);
  assert.equal(d.mode.single, true);
  assert.deepEqual(d.summary.people.map((p) => [p.name, p.member]), [['Sam Eyde III', true], ['Tristan Kerr', false]], 'Tristan is taxed on his pay, not as an owner');
  assert.ok(d.todo.some((t) => /EIN/.test(t)) && d.todo.some((t) => /CPA/.test(t)) && d.todo.some((t) => /East Lansing/.test(t)));
  assert.equal((await api('sam', 'PUT', '/tax/profile', { ein: '123' })).status, 400);
  assert.equal((await api('sam', 'PUT', '/tax/profile', { setAsidePct: 90 })).status, 400);
  assert.equal((await api('sam', 'PUT', '/tax/profile', { cpaEmail: 'not an email' })).status, 400);
  assert.equal((await api('sam', 'PUT', '/tax/profile', { eastLansingOffice: 'maybe' })).status, 400);
  assert.match((await api('sam', 'PUT', '/tax/profile', { ownership: [{ from: '2027-01-01', members: [{ name: 'Sam', pct: 51 }, { name: 'Tristan', pct: 40 }] }] })).body.error, /91%, not 100%/);
  assert.equal((await api('sam', 'PUT', '/tax/profile', {})).status, 400);
  assert.equal((await api('tristan', 'PUT', '/tax/profile', { ein: '123456789', cpaName: 'Jo CPA', eastLansingOffice: 'no', setAsidePct: 28 })).status, 200);
  d = (await api('sam', 'GET', '/tax')).body;
  assert.equal(d.profile.ein, '12-3456789', 'stored with the dash');
  assert.equal(d.profile.setAsidePct, 28);
  assert.equal(d.profile.legalName, 'Gleyde Technologies, LLC', 'fields not sent stay');
  assert.ok(!d.todo.some((t) => /EIN|CPA|East Lansing/.test(t)));
  const next = `${d.thisYear + 1}-01-01`;
  assert.equal((await api('sam', 'PUT', '/tax/profile', { ownership: [...d.profile.ownership, { from: next, members: [{ name: 'Sam Eyde III', pct: 51 }, { name: 'Tristan Kerr', pct: 49 }] }] })).status, 200);
  d = (await api('sam', 'GET', '/tax')).body;
  assert.equal(d.profile.ownership.length, 2);
  assert.equal(d.currentMembers.length, 1, 'the change starts later');
});

test('tax: set-aside meter counts profit for owners and pay for a non-owner', async () => {
  const { env, api } = await setup();
  await importLeads(env, CSV);
  const lead = (await api('sam', 'GET', '/leads?q=acme')).body.leads[0];
  await api('sam', 'POST', '/deals', { leadId: lead.id, package: 'starter', setup: 500, monthly: 1000, callerId: 3 });
  const rows = (await api('sam', 'GET', '/payouts')).body.deals[0].commissions;
  // the setup fee ($500) comes in by hand; the caller is paid their $125
  assert.equal((await api('sam', 'PATCH', `/commissions/${rows[0].id}`, { clientPaid: true, paid: true })).status, 200);
  await api('sam', 'POST', '/expenses', { label: 'Domain', amount: 50, date: today() });
  await api('sam', 'POST', '/draws', { ownerId: 2, amount: 40, date: today() }); // Tristan: not an owner, so pay
  await api('sam', 'POST', '/draws', { ownerId: 1, amount: 30, date: today() }); // Sam: an owner's draw, not pay
  const d = (await api('sam', 'GET', '/tax')).body;
  const s = d.summary;
  assert.equal(s.receivedCents, 50000);
  assert.equal(s.callerPaidCents, 12500);
  assert.equal(s.expenseCents, 5000);
  assert.equal(s.nonMemberPayCents, 4000);
  assert.equal(s.memberDrawsCents, 3000);
  assert.equal(s.profitCents, 50000 - 12500 - 5000 - 4000);
  const sam = s.people.find((p) => p.name === 'Sam Eyde III'), tri = s.people.find((p) => p.name === 'Tristan Kerr');
  assert.equal(sam.earnedCents, 28500);
  assert.equal(sam.setAsideCents, Math.round(28500 * TAX.profile.setAsidePct / 100));
  assert.equal(tri.earnedCents, 4000);
  // 1099 list: the caller and Tristan, both under $2,000
  assert.deepEqual(d.payees.map((p) => [p.name, p.paidCents, p.state]), [['Alex Caller', 12500, 'ok'], ['Tristan Kerr', 4000, 'ok']]);
  // a tax payment lowers what is still to keep
  assert.equal((await api('sam', 'POST', '/tax/payments', { person: 'Sam Eyde III', year: d.year, quarter: 4, kind: 'federal', amount: 100, date: today(), confirmation: 'ABC123' })).status, 200);
  assert.equal((await api('sam', 'POST', '/tax/payments', { person: 'Sam Eyde III', year: d.year, quarter: 5, kind: 'federal', amount: 100, date: today() })).status, 400);
  assert.equal((await api('sam', 'POST', '/tax/payments', { person: 'Sam Eyde III', year: d.year, kind: 'state', amount: 100, date: today() })).status, 400);
  const after = (await api('sam', 'GET', '/tax')).body;
  const sam2 = after.summary.people.find((p) => p.name === 'Sam Eyde III');
  assert.equal(sam2.paidCents, 10000);
  assert.equal(sam2.leftCents, sam2.setAsideCents - 10000);
  assert.equal((await api('sam', 'DELETE', `/tax/payments/${after.payments[0].id}`)).status, 200);
  assert.equal((await api('sam', 'GET', '/tax')).body.payments.length, 0);
  // deadlines tick off and back
  const key = after.deadlines[0].key;
  await api('tristan', 'POST', `/tax/deadlines/${key}`, { done: true });
  assert.equal((await api('sam', 'GET', '/tax')).body.deadlines.find((x) => x.key === key).doneBy, 'Tristan Kerr');
  await api('tristan', 'POST', `/tax/deadlines/${key}`, { done: false });
  assert.equal((await api('sam', 'GET', '/tax')).body.deadlines.find((x) => x.key === key).doneAt, null);
});

test('tax: a caller payout that reaches $2,000 this year needs a W-9 first', async () => {
  const { env, api } = await setup();
  await importLeads(env, CSV);
  const lead = (await api('sam', 'GET', '/leads?q=acme')).body.leads[0];
  // setup $5,000 and $4,000 a month at 25%: $1,250 then $1,000 a month
  await api('sam', 'POST', '/deals', { leadId: lead.id, package: 'domination', setup: 5000, monthly: 4000, callerId: 3 });
  const rows = (await api('sam', 'GET', '/payouts')).body.deals[0].commissions;
  assert.equal((await api('sam', 'PATCH', `/commissions/${rows[0].id}`, { clientPaid: true, paid: true })).status, 200, '$1,250: under $2,000');
  let d = (await api('sam', 'GET', '/tax')).body;
  assert.equal(d.payees[0].state, 'ok', '$1,250 paid, nothing owed yet');
  await api('sam', 'PATCH', `/commissions/${rows[1].id}`, { clientPaid: true });
  d = (await api('sam', 'GET', '/tax')).body;
  assert.equal(d.payees[0].state, 'block', 'paid + owed reaches $2,000 with no W-9');
  assert.ok(d.todo.some((t) => /W-9/.test(t)));
  const refused = await api('sam', 'PATCH', `/commissions/${rows[1].id}`, { paid: true });
  assert.equal(refused.status, 409);
  assert.match(refused.body.error, /Alex Caller.*\$2,250\.00.*W-9/);
  assert.equal(await env.DB.prepare('SELECT paid_at FROM commissions WHERE id = ?').bind(rows[1].id).first('paid_at'), null, 'not marked paid');
  // a W-9 never takes a full taxpayer number
  assert.equal((await api('sam', 'POST', '/tax/w9', { userId: 3, date: today(), last4: '123456789' })).status, 400);
  assert.equal((await api('sam', 'POST', '/tax/w9', { userId: 3, date: today(), keptAt: 'SSN 123-45-6789' })).status, 400);
  assert.equal((await api('sam', 'POST', '/tax/w9', { userId: 3, date: today(), entityType: 'Pirate' })).status, 400);
  assert.equal((await api('sam', 'POST', '/tax/w9', { userId: 99, date: today() })).status, 400);
  assert.equal((await api('sam', 'POST', '/tax/w9', { userId: 3, date: today(), entityType: 'Individual or sole proprietor', last4: '6789', keptAt: 'Drive > Taxes > W-9s' })).status, 200);
  assert.equal((await api('sam', 'PATCH', `/commissions/${rows[1].id}`, { paid: true })).status, 200, 'paid once the W-9 is on file');
  d = (await api('sam', 'GET', '/tax')).body;
  assert.equal(d.payees[0].paidCents, 225000);
  assert.equal(d.payees[0].state, '1099');
  assert.equal(d.payees[0].w9.last4, '6789');
  assert.equal(JSON.stringify(d).includes('123456789'), false);
  // removing the W-9 shows it missing; owners' own draws are never blocked
  assert.equal((await api('sam', 'DELETE', '/tax/w9/3')).status, 200);
  assert.equal((await api('sam', 'GET', '/tax')).body.payees[0].state, 'missing');
  assert.equal((await api('sam', 'POST', '/draws', { ownerId: 2, amount: 2500, date: today() })).status, 200);
});
