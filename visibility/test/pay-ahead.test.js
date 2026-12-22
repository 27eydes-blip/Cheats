// Paying ahead (Tristan, Dec 22 2026: the offer from February 1): 10% off for 3 or 12 months at a time.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import worker from '../src/worker.js';
import { hashPassword } from '../src/cc/auth.js';
import { signPayload } from '../src/stripe.js';
import { moneyData } from '../src/cc/money.js';
import { AGREEMENT, NEW_YEAR_RATE, PACKAGES, PAY_AHEAD, newYearRateOn, payAheadOn } from '../src/config.js';
import { makeD1, acceptTerms } from './d1shim.js';

const BASE = 'https://visibility.test', PW = 'correct horse battery staple', ctx = { waitUntil: () => {} };

async function setup() {
  const env = { DB: makeD1(), SITE_URL: BASE, STRIPE_SECRET_KEY: 'rk_test_x', STRIPE_WEBHOOK_SECRET: 'whsec_test' };
  const h = await hashPassword(PW);
  for (const [e, n, r] of [['sam@gleyde.test', 'Sam Eyde III', 'admin'], ['alex@gleyde.test', 'Alex Caller', 'caller']]) await env.DB.prepare('INSERT INTO users (email, name, role, pass_hash, salt, created_at) VALUES (?, ?, ?, ?, ?, ?)').bind(e, n, r, h.hash, h.salt, Date.now()).run();
  await acceptTerms(env);
  await env.DB.prepare("INSERT INTO leads (created_at, updated_at, business, status) VALUES (1, 1, 'Acme Plumbing', 'Meeting Held')").run();
  const r = await worker.fetch(new Request(BASE + '/api/cc/login', { method: 'POST', headers: { 'content-type': 'application/json', origin: BASE }, body: JSON.stringify({ email: 'sam@gleyde.test', password: PW }) }), env, ctx);
  const cookie = r.headers.get('set-cookie').split(';')[0];
  const api = async (method, path, body) => { const res = await worker.fetch(new Request(BASE + '/api/cc' + path, { method, headers: { origin: BASE, cookie, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body && JSON.stringify(body) }), env, ctx); return { status: res.status, body: await res.json() }; };
  return { env, api };
}

test('paying ahead: starts when the New Year rate ends, and the two never overlap', () => {
  assert.equal(PAY_AHEAD.from, NEW_YEAR_RATE.endsAt);
  for (const t of [PAY_AHEAD.from - 1, PAY_AHEAD.from]) assert.notEqual(newYearRateOn(t), payAheadOn(t));
});

test('paying ahead: refused before February 1, then discounted, charged for all months at once, and commission follows', async (t) => {
  const { env, api } = await setup();
  const real = globalThis.fetch, from = PAY_AHEAD.from, calls = [];
  t.after(() => { globalThis.fetch = real; PAY_AHEAD.from = from; });
  globalThis.fetch = async (url, init) => { calls.push({ url: String(url), body: new URLSearchParams(init.body) }); return new Response(JSON.stringify({ id: `x_${calls.length}`, url: 'https://buy.stripe.com/test' }), { status: 200 }); };
  const lead = await env.DB.prepare('SELECT id FROM leads').first('id');
  const deal = { leadId: lead, package: 'starter', setup: 500, monthly: 750, payMonths: 3, callerId: 2 };
  PAY_AHEAD.from = Date.now() + 1000;
  const early = await api('POST', '/deals', deal);
  assert.equal(early.status, 400); assert.match(early.body.error, /February 1/);
  assert.equal((await api('GET', '/me')).body.config.payAhead, null, 'the choice is not offered yet');
  PAY_AHEAD.from = 0;
  assert.deepEqual((await api('GET', '/me')).body.config.payAhead, { pct: 10, months: [3, 12] });
  assert.equal((await api('POST', '/deals', { ...deal, payMonths: 6 })).status, 400);
  const made = await api('POST', '/deals', deal);
  assert.equal(made.status, 200, JSON.stringify(made.body));
  const id = made.body.dealId;
  assert.deepEqual({ ...(await env.DB.prepare('SELECT monthly_cents, pay_months FROM deal_terms WHERE deal_id = ?').bind(id).first()) }, { monthly_cents: 67500, pay_months: 3 });
  assert.equal(made.body.commissions[1].amountCents, 16875, 'commission is on what the client really pays');

  assert.equal((await api('POST', `/deals/${id}/payment-link`, {})).status, 200);
  assert.equal(calls[0].body.get('unit_amount'), '202500');
  assert.equal(calls[0].body.get('recurring[interval]'), 'month'); assert.equal(calls[0].body.get('recurring[interval_count]'), '3');
  assert.match(calls[2].body.get('custom_text[terms_of_service_acceptance][message]'), /\$2,025(\.00)? for every 3 months once setup is delivered/);

  let n = 0;
  const paid = async (cents, reason) => {
    const raw = JSON.stringify({ id: `evt_${++n}`, type: 'invoice.paid', data: { object: { id: `in_${n}`, amount_paid: cents, billing_reason: reason, subscription: 'sub_1', metadata: { deal_id: String(id) } } } });
    const s = Math.floor(Date.now() / 1000);
    assert.equal((await worker.fetch(new Request(BASE + '/api/stripe/webhook', { method: 'POST', headers: { 'stripe-signature': `t=${s},v1=${await signPayload('whsec_test', s, raw)}` }, body: raw }), env, ctx)).status, 200);
  };
  const owed = async () => (await env.DB.prepare('SELECT month FROM commissions WHERE deal_id = ? AND client_paid_at IS NOT NULL ORDER BY month').bind(id).all()).results.map((r) => r.month);
  await paid(50000, 'subscription_create');
  assert.deepEqual(await owed(), [0]);
  assert.match((await api('POST', `/deals/${id}/start-billing`, {})).body.message, /first 3 months today and then every 3 months/);
  await paid(202500, 'subscription_update');
  assert.deepEqual(await owed(), [0, 1, 2, 3]);
  await paid(202500, 'subscription_cycle');
  assert.deepEqual((await env.DB.prepare('SELECT months FROM stripe_invoices ORDER BY invoice_id').all()).results.map((r) => r.months), ['0', '1,2,3', '4,5,6']);
  const m = await moneyData(env, { period: 'all' });
  assert.equal(m.recurring.mrrCents, 67500, 'monthly revenue is one month, not one charge');
  assert.equal(m.revenue.cents, 455000);
});

test('paying ahead: the page and the agreement say the same as the config, and stay quiet until February 1', () => {
  const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  const line = /<p class="plans-note" data-after-promo hidden>([\s\S]*?)<\/p>/.exec(html)[1];
  assert.match(line, new RegExp(`take ${PAY_AHEAD.pct}% off`)); assert.match(line, /3 or 12 months/); assert.match(line, /refund/);
  const terms = readFileSync(new URL('../public/agreement/index.html', import.meta.url), 'utf8');
  assert.match(terms, new RegExp(`from February 1, 2027 you can choose to pay the monthly fee for ${PAY_AHEAD.months[0]} months or ${PAY_AHEAD.months[1]} months at a time and take ${PAY_AHEAD.pct}% off`));
  assert.match(terms, /6\.9 <strong>Refund when a paid-ahead period ends early/);
  assert.match(AGREEMENT.version, /-v4$/);
  assert.ok(PACKAGES.every((p) => Number.isInteger(p.monthly * (100 - PAY_AHEAD.pct))), 'whole cents');
});
