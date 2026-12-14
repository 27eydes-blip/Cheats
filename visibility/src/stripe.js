// Stripe: clients pay through a Stripe payment link, and each paid invoice marks the matching caller
// commission as owed (it used to be marked "Client paid" by hand).
//
// - Owners make one payment link per closed deal (Payouts page). It charges the setup fee once and the
//   monthly price every month, as a subscription. The deal id rides along as metadata.
// - Stripe calls POST /api/stripe/webhook. The signature is checked (HMAC-SHA256 with
//   STRIPE_WEBHOOK_SECRET, 5-minute window) and every event is handled once (stripe_events).
// - invoice.paid: the first paid invoice covers the setup fee (commission month 0) and month 1; each
//   later paid invoice covers the next month. Only unpaid-by-client commission rows change.
// - Refunds and failed payments are only logged: undo a client payment by hand on Payouts.
// Secrets: STRIPE_SECRET_KEY (a restricted key is enough, see README) and STRIPE_WEBHOOK_SECRET.

import { HttpError, json } from './http.js';
import { STRIPE } from './config.js';

export const stripeConfigured = (env) => Boolean(env.STRIPE_SECRET_KEY && env.STRIPE_WEBHOOK_SECRET);
const now = () => Date.now();
const enc = new TextEncoder();

let ready = false;
export async function ensureStripeSchema(env) {
  if (ready) return;
  await env.DB.prepare('CREATE TABLE IF NOT EXISTS deal_payments (deal_id INTEGER PRIMARY KEY, link_id TEXT NOT NULL, url TEXT NOT NULL, subscription_id TEXT, customer_email TEXT, created_by INTEGER, created_at INTEGER NOT NULL)').run();
  await env.DB.prepare('CREATE TABLE IF NOT EXISTS stripe_invoices (invoice_id TEXT PRIMARY KEY, deal_id INTEGER NOT NULL, months TEXT NOT NULL, amount_cents INTEGER NOT NULL, paid_at INTEGER NOT NULL)').run();
  await env.DB.prepare('CREATE TABLE IF NOT EXISTS stripe_events (id TEXT PRIMARY KEY, type TEXT NOT NULL, created_at INTEGER NOT NULL)').run();
  ready = true;
}

// Stripe's API takes form-encoded bodies with bracketed keys: line_items[0][price]=...
function form(obj, prefix = '', out = new URLSearchParams()) {
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined || v === null) continue;
    const key = prefix ? `${prefix}[${k}]` : k;
    if (typeof v === 'object') form(v, key, out);
    else out.append(key, String(v));
  }
  return out;
}

export async function stripeApi(env, path, params, { fetchImpl = fetch, idempotencyKey } = {}) {
  if (!env.STRIPE_SECRET_KEY) throw new HttpError(503, 'Stripe is not set up yet. Ask Tristan to add the Stripe keys.');
  const body = form(params).toString();
  // Stripe replays an idempotency key's first answer, even an error, for 24 hours. Adding a hash of the
  // body means a retry with fixed parameters (after a refused request) gets a fresh key.
  const key = idempotencyKey ? `${idempotencyKey}-${hex(await crypto.subtle.digest('SHA-256', enc.encode(body))).slice(0, 12)}` : null;
  const r = await fetchImpl(`https://api.stripe.com/v1/${path}`, {
    method: 'POST',
    headers: { authorization: `Bearer ${env.STRIPE_SECRET_KEY}`, 'content-type': 'application/x-www-form-urlencoded', ...(key ? { 'idempotency-key': key } : {}) },
    body,
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new HttpError(502, `Stripe said: ${data?.error?.message || `error ${r.status}`}`);
  return data;
}

// One reusable link per deal: setup fee once + the monthly price as a subscription.
export async function createPaymentLink(env, { deal, terms, siteUrl, userId }, fetchImpl = fetch) {
  await ensureStripeSchema(env);
  const existing = await env.DB.prepare('SELECT * FROM deal_payments WHERE deal_id = ?').bind(deal.id).first();
  if (existing) return existing;
  if (!terms || !(terms.monthly_cents > 0)) throw new HttpError(400, 'This deal has no monthly price, so it cannot be paid through Stripe. Mark payments by hand.');
  const opts = { fetchImpl };
  const name = `${deal.package_name || 'Gleyde Marketing'} plan: ${deal.business}`.slice(0, 200);
  const monthly = await stripeApi(env, 'prices', { currency: STRIPE.currency, unit_amount: terms.monthly_cents, recurring: { interval: 'month' }, product_data: { name }, metadata: { deal_id: deal.id } }, { ...opts, idempotencyKey: `deal-${deal.id}-${deal.closed_at || 0}-monthly` });
  const items = [{ price: monthly.id, quantity: 1 }];
  if (terms.setup_cents > 0) {
    const setup = await stripeApi(env, 'prices', { currency: STRIPE.currency, unit_amount: terms.setup_cents, product_data: { name: `Setup fee: ${deal.business}`.slice(0, 200) }, metadata: { deal_id: deal.id } }, { ...opts, idempotencyKey: `deal-${deal.id}-${deal.closed_at || 0}-setup` });
    items.push({ price: setup.id, quantity: 1 });
  }
  const link = await stripeApi(env, 'payment_links', {
    line_items: Object.fromEntries(items.map((x, i) => [i, x])),
    metadata: { deal_id: deal.id },
    subscription_data: { metadata: { deal_id: deal.id } },
    restrictions: { completed_sessions: { limit: 1 } },
    // Managed Payments (Stripe's 3.5% add-on) can be on by default for the account; it needs product tax codes, so turn it off here.
    managed_payments: { enabled: false },
    after_completion: { type: 'redirect', redirect: { url: `${siteUrl}${STRIPE.thanksPath}` } },
  }, { ...opts, idempotencyKey: `deal-${deal.id}-${deal.closed_at || 0}-link` });
  await env.DB.prepare('INSERT INTO deal_payments (deal_id, link_id, url, created_by, created_at) VALUES (?, ?, ?, ?, ?)').bind(deal.id, link.id, link.url, userId || null, now()).run();
  return env.DB.prepare('SELECT * FROM deal_payments WHERE deal_id = ?').bind(deal.id).first();
}

// ---------- webhook ----------
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
function sameHex(a, b) {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
export async function signPayload(secret, t, raw) {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', key, enc.encode(`${t}.${raw}`)));
}
export async function verifySignature(secret, header, raw, at = now()) {
  if (!secret || !header) return false;
  const parts = header.split(',').map((x) => x.split('='));
  const t = Number(parts.find(([k]) => k === 't')?.[1]);
  const sigs = parts.filter(([k]) => k === 'v1').map(([, v]) => v || '');
  if (!Number.isFinite(t) || !sigs.length || Math.abs(at / 1000 - t) > 300) return false;
  const want = await signPayload(secret, t, raw);
  return sigs.some((s) => sameHex(s, want));
}

async function logEvent(env, action, target, detail) {
  try {
    await env.DB.prepare('INSERT INTO activity_log (user_id, action, target, detail, created_at) VALUES (NULL, ?, ?, ?, ?)').bind(action, target, detail, now()).run();
  } catch { /* the activity log is created by the Command Center; never block a payment on it */ }
}
const dealIdFrom = (o) => {
  const id = Number(o?.metadata?.deal_id ?? o?.subscription_details?.metadata?.deal_id ?? o?.parent?.subscription_details?.metadata?.deal_id);
  return Number.isInteger(id) && id > 0 ? id : null;
};
const subIdFrom = (inv) => {
  const s = inv.subscription ?? inv.parent?.subscription_details?.subscription ?? null;
  return typeof s === 'string' ? s : s?.id || null;
};

export async function handleStripeWebhook(req, env) {
  if (!env.STRIPE_WEBHOOK_SECRET) return json({ ok: false, error: 'Stripe is not set up.' }, 503);
  const raw = await req.text();
  if (raw.length > 512_000) return json({ ok: false, error: 'Too large.' }, 413);
  if (!(await verifySignature(env.STRIPE_WEBHOOK_SECRET, req.headers.get('stripe-signature'), raw))) return json({ ok: false, error: 'Bad signature.' }, 400);
  let event;
  try { event = JSON.parse(raw); } catch { return json({ ok: false, error: 'Bad JSON.' }, 400); }
  await ensureStripeSchema(env);
  const fresh = await env.DB.prepare('INSERT OR IGNORE INTO stripe_events (id, type, created_at) VALUES (?, ?, ?)').bind(String(event.id), String(event.type), now()).run();
  if (!fresh.meta?.changes) return json({ ok: true, duplicate: true });
  const o = event.data?.object || {};
  const business = async (dealId) => (await env.DB.prepare('SELECT l.business FROM deals d JOIN leads l ON l.id = d.lead_id WHERE d.id = ?').bind(dealId).first('business')) || `deal ${dealId}`;

  if (event.type === 'checkout.session.completed') {
    const dealId = dealIdFrom(o);
    if (dealId) {
      const sub = typeof o.subscription === 'string' ? o.subscription : o.subscription?.id || null;
      await env.DB.prepare('UPDATE deal_payments SET subscription_id = COALESCE(?, subscription_id), customer_email = COALESCE(?, customer_email) WHERE deal_id = ?')
        .bind(sub, o.customer_details?.email || null, dealId).run();
      await logEvent(env, 'stripe_signed_up', await business(dealId), o.customer_details?.email || null);
    }
  } else if (event.type === 'invoice.paid') {
    const sub = subIdFrom(o);
    let dealId = dealIdFrom(o);
    if (!dealId && sub) dealId = await env.DB.prepare('SELECT deal_id FROM deal_payments WHERE subscription_id = ?').bind(sub).first('deal_id');
    if (dealId && o.amount_paid > 0) {
      const before = await env.DB.prepare('SELECT COUNT(*) n FROM stripe_invoices WHERE deal_id = ?').bind(dealId).first('n');
      // the first paid invoice is the setup fee plus month 1; each later one is the next month
      const months = before === 0 ? [0, 1] : [before + 1];
      const t = now();
      const added = await env.DB.prepare('INSERT OR IGNORE INTO stripe_invoices (invoice_id, deal_id, months, amount_cents, paid_at) VALUES (?, ?, ?, ?, ?)').bind(String(o.id), dealId, months.join(','), o.amount_paid, t).run();
      if (added.meta?.changes) {
        await env.DB.prepare(`UPDATE commissions SET client_paid_at = ? WHERE deal_id = ? AND client_paid_at IS NULL AND month IN (${months.map(() => '?').join(',')})`).bind(t, dealId, ...months).run();
        if (sub) await env.DB.prepare('UPDATE deal_payments SET subscription_id = COALESCE(subscription_id, ?) WHERE deal_id = ?').bind(sub, dealId).run();
        await logEvent(env, 'stripe_paid', await business(dealId), `$${(o.amount_paid / 100).toFixed(2)} (${months.map((m) => (m === 0 ? 'setup fee' : `month ${m}`)).join(' + ')})`);
      }
    }
  } else if (event.type === 'invoice.payment_failed') {
    const dealId = dealIdFrom(o) || (subIdFrom(o) ? await env.DB.prepare('SELECT deal_id FROM deal_payments WHERE subscription_id = ?').bind(subIdFrom(o)).first('deal_id') : null);
    if (dealId) await logEvent(env, 'stripe_failed', await business(dealId), `$${((o.amount_due || 0) / 100).toFixed(2)} payment failed`);
  } else if (event.type === 'charge.refunded') {
    await logEvent(env, 'stripe_refund', o.billing_details?.email || o.receipt_email || 'a client', `$${((o.amount_refunded || 0) / 100).toFixed(2)} refunded: check Payouts and undo the client payment by hand if needed`);
  }
  return json({ ok: true });
}
