// Stripe: clients pay through a Stripe payment link, and each paid invoice marks the matching caller
// commission as owed (it used to be marked "Client paid" by hand).
//
// - Owners make one payment link per closed deal (Payouts page). At checkout the client pays only the
//   setup fee; the monthly subscription is created on hold (a Stripe trial of STRIPE.holdDays, the
//   longest Stripe allows). Monthly billing starts only when an owner presses "Start billing" on Payouts
//   (startBilling: trial_end=now), so month 1 is charged that day and each month counts from it.
//   The deal id rides along as metadata.
// - Stripe calls POST /api/stripe/webhook. The signature is checked (HMAC-SHA256 with
//   STRIPE_WEBHOOK_SECRET, 5-minute window) and every event is handled once (stripe_events).
// - invoice.paid: for links made with "Start billing" (deal_payments.billing = 'on_start') the checkout
//   invoice is the setup fee (commission month 0) and each later paid invoice is the next month (1, 2, 3).
//   A client who pays ahead (deal_terms.pay_months 3 or 12) covers that many months with each invoice.
//   Older links (billing = 'auto') charged setup + month 1 together: first invoice = months 0 and 1. Only unpaid-by-client commission rows change.
// - Agreement: every link requires the client to tick "I agree" to the Client Service Agreement (AGREEMENT in config);
//   checkout.session.completed records terms_accepted_at, the version and the business legal name they typed.
// - customer.subscription.deleted: the monthly plan ended; deal_payments.canceled_at is set (Money tab).
// - Refunds and failed payments are only logged: undo a client payment by hand on Payouts.
// Secrets: STRIPE_SECRET_KEY (a restricted key is enough, see README) and STRIPE_WEBHOOK_SECRET.

import { HttpError, json } from './http.js';
import { AGREEMENT, STRIPE } from './config.js';
import { alertLater, clean, money } from './discord.js';

export const stripeConfigured = (env) => Boolean(env.STRIPE_SECRET_KEY && env.STRIPE_WEBHOOK_SECRET);
const now = () => Date.now();
const enc = new TextEncoder();

let ready = false;
export async function ensureStripeSchema(env) {
  if (ready) return;
  await env.DB.prepare('CREATE TABLE IF NOT EXISTS deal_payments (deal_id INTEGER PRIMARY KEY, link_id TEXT NOT NULL, url TEXT NOT NULL, subscription_id TEXT, customer_email TEXT, created_by INTEGER, created_at INTEGER NOT NULL)').run();
  await env.DB.prepare('CREATE TABLE IF NOT EXISTS stripe_invoices (invoice_id TEXT PRIMARY KEY, deal_id INTEGER NOT NULL, months TEXT NOT NULL, amount_cents INTEGER NOT NULL, paid_at INTEGER NOT NULL)').run();
  await env.DB.prepare('CREATE TABLE IF NOT EXISTS stripe_events (id TEXT PRIMARY KEY, type TEXT NOT NULL, created_at INTEGER NOT NULL)').run();
  // migration 0010: how a link bills (auto = old links, setup + month 1 at checkout; on_start = monthly waits for "Start billing")
  // migration 0011: canceled_at = Stripe ended the subscription (customer.subscription.deleted), so it no longer counts as monthly revenue
  // migration 0025: the client ticked "I agree" to the Client Service Agreement at checkout (when, which version, legal name typed)
  for (const col of ["billing TEXT NOT NULL DEFAULT 'auto'", 'billing_started_at INTEGER', 'billing_started_by INTEGER', 'canceled_at INTEGER', 'agreement_version TEXT', 'terms_accepted_at INTEGER', 'client_legal_name TEXT']) {
    try { await env.DB.prepare(`ALTER TABLE deal_payments ADD COLUMN ${col}`).run(); } catch { /* already there */ }
  }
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
  // paying ahead: one charge covers payMonths months, at the discounted monthly price already in the terms
  const ahead = terms.pay_months > 1 ? terms.pay_months : 1;
  const name = `${deal.package_name || 'Gleyde Marketing'} plan: ${deal.business}`.slice(0, 200);
  const monthly = await stripeApi(env, 'prices', { currency: STRIPE.currency, unit_amount: terms.monthly_cents * ahead, recurring: { interval: 'month', ...(ahead > 1 ? { interval_count: ahead } : {}) }, product_data: { name }, metadata: { deal_id: deal.id } }, { ...opts, idempotencyKey: `deal-${deal.id}-${deal.closed_at || 0}-monthly` });
  const items = [{ price: monthly.id, quantity: 1 }];
  if (terms.setup_cents > 0) {
    const setup = await stripeApi(env, 'prices', { currency: STRIPE.currency, unit_amount: terms.setup_cents, product_data: { name: `Setup fee: ${deal.business}`.slice(0, 200) }, metadata: { deal_id: deal.id } }, { ...opts, idempotencyKey: `deal-${deal.id}-${deal.closed_at || 0}-setup` });
    items.push({ price: setup.id, quantity: 1 });
  }
  const agreementUrl = `${siteUrl}${AGREEMENT.path}`;
  const link = await stripeApi(env, 'payment_links', {
    line_items: Object.fromEntries(items.map((x, i) => [i, x])),
    metadata: { deal_id: deal.id, agreement_version: AGREEMENT.version },
    // the client must tick "I agree" to the Client Service Agreement before paying (it replaces a signature)
    consent_collection: { terms_of_service: 'required' },
    custom_text: { terms_of_service_acceptance: { message: `I have read and agree to the Gleyde Marketing [Client Service Agreement](${agreementUrl}) (version ${AGREEMENT.version}), including the setup fee today and ${ahead > 1 ? `${money(terms.monthly_cents * ahead)} for every ${ahead} months` : 'the monthly fee'} once setup is delivered.` } },
    custom_fields: { 0: { key: 'business_legal_name', label: { type: 'custom', custom: 'Business legal name' }, type: 'text' } },
    billing_address_collection: 'required',
    phone_number_collection: { enabled: true },
    // the monthly price waits (a trial) until an owner presses "Start billing"; only the setup fee is charged now
    subscription_data: { metadata: { deal_id: deal.id }, trial_period_days: STRIPE.holdDays },
    restrictions: { completed_sessions: { limit: 1 } },
    // Managed Payments (Stripe's 3.5% add-on) can be on by default for the account; it needs product tax codes, so turn it off here.
    managed_payments: { enabled: false },
    after_completion: { type: 'redirect', redirect: { url: `${siteUrl}${STRIPE.thanksPath}` } },
  }, { ...opts, idempotencyKey: `deal-${deal.id}-${deal.closed_at || 0}-link` }).catch((err) => {
    // Stripe refuses consent collection until the account has a terms of service URL (Settings > Public details)
    if (/terms of service/i.test(err.message)) throw new HttpError(502, `${err.message} Fix: in Stripe, go to Settings > Business > Public details and set the Terms of service URL to ${agreementUrl}, then make the link again.`);
    throw err;
  });
  await env.DB.prepare("INSERT INTO deal_payments (deal_id, link_id, url, created_by, created_at, billing, agreement_version) VALUES (?, ?, ?, ?, ?, 'on_start', ?)").bind(deal.id, link.id, link.url, userId || null, now(), AGREEMENT.version).run();
  return env.DB.prepare('SELECT * FROM deal_payments WHERE deal_id = ?').bind(deal.id).first();
}

// "Start billing": end the hold now, so Stripe charges month 1 today and bills monthly from today.
export async function startBilling(env, { dealId, userId }, fetchImpl = fetch) {
  await ensureStripeSchema(env);
  const pay = await env.DB.prepare('SELECT * FROM deal_payments WHERE deal_id = ?').bind(dealId).first();
  if (!pay) throw new HttpError(404, 'This deal has no Stripe payment link.');
  if (pay.billing !== 'on_start') throw new HttpError(409, 'This older payment link already bills every month on its own.');
  if (pay.billing_started_at) throw new HttpError(409, 'Monthly billing already started for this deal.');
  if (!pay.subscription_id) throw new HttpError(409, 'The client has not paid the setup fee yet, so there is nothing to start.');
  await stripeApi(env, `subscriptions/${pay.subscription_id}`, { trial_end: 'now', proration_behavior: 'none' }, { fetchImpl, idempotencyKey: `deal-${dealId}-start-billing-${Math.floor(now() / 60_000)}` });
  const t = now();
  await env.DB.prepare('UPDATE deal_payments SET billing_started_at = ?, billing_started_by = ? WHERE deal_id = ? AND billing_started_at IS NULL').bind(t, userId || null, dealId).run();
  return t;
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

export async function handleStripeWebhook(req, env, ctx) {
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
      // the agreement: Stripe only completes checkout after the box is ticked; record when, and the legal name typed
      const accepted = o.consent?.terms_of_service === 'accepted' ? Number(o.created) * 1000 || now() : null;
      const legal = String((o.custom_fields || []).find((f) => f.key === 'business_legal_name')?.text?.value || '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 200) || null;
      await env.DB.prepare('UPDATE deal_payments SET subscription_id = COALESCE(?, subscription_id), customer_email = COALESCE(?, customer_email), terms_accepted_at = COALESCE(terms_accepted_at, ?), client_legal_name = COALESCE(client_legal_name, ?), agreement_version = COALESCE(agreement_version, ?) WHERE deal_id = ?')
        .bind(sub, o.customer_details?.email || null, accepted, legal, accepted ? (o.metadata?.agreement_version || null) : null, dealId).run();
      await logEvent(env, 'stripe_signed_up', await business(dealId), o.customer_details?.email || null);
    }
  } else if (event.type === 'invoice.paid') {
    const sub = subIdFrom(o);
    let dealId = dealIdFrom(o);
    if (!dealId && sub) dealId = await env.DB.prepare('SELECT deal_id FROM deal_payments WHERE subscription_id = ?').bind(sub).first('deal_id');
    if (dealId && o.amount_paid > 0) {
      const mode = await env.DB.prepare('SELECT billing FROM deal_payments WHERE deal_id = ?').bind(dealId).first('billing');
      let months;
      if (mode === 'on_start') {
        // checkout invoice = setup fee only; every later invoice = the next month
        // (a client who pays ahead covers several months with one invoice)
        const covered = (await env.DB.prepare('SELECT months FROM stripe_invoices WHERE deal_id = ?').bind(dealId).all()).results.flatMap((r) => String(r.months).split(',').map(Number));
        const last = Math.max(0, ...covered);
        const ahead = (await env.DB.prepare('SELECT pay_months FROM deal_terms WHERE deal_id = ?').bind(dealId).first('pay_months')) || 1;
        months = o.billing_reason === 'subscription_create' ? [0] : Array.from({ length: ahead }, (_, i) => last + 1 + i);
      } else {
        // older links: the first paid invoice is the setup fee plus month 1; each later one is the next month
        const before = await env.DB.prepare('SELECT COUNT(*) n FROM stripe_invoices WHERE deal_id = ?').bind(dealId).first('n');
        months = before === 0 ? [0, 1] : [before + 1];
      }
      const t = now();
      const added = await env.DB.prepare('INSERT OR IGNORE INTO stripe_invoices (invoice_id, deal_id, months, amount_cents, paid_at) VALUES (?, ?, ?, ?, ?)').bind(String(o.id), dealId, months.join(','), o.amount_paid, t).run();
      if (added.meta?.changes) {
        await env.DB.prepare(`UPDATE commissions SET client_paid_at = ? WHERE deal_id = ? AND client_paid_at IS NULL AND month IN (${months.map(() => '?').join(',')})`).bind(t, dealId, ...months).run();
        if (sub) await env.DB.prepare('UPDATE deal_payments SET subscription_id = COALESCE(subscription_id, ?) WHERE deal_id = ?').bind(sub, dealId).run();
        const what = months.length > 2 ? `months ${months[0]} to ${months[months.length - 1]}` : months.map((m) => (m === 0 ? 'setup fee' : `month ${m}`)).join(' + ');
        const biz = await business(dealId);
        await logEvent(env, 'stripe_paid', biz, `$${(o.amount_paid / 100).toFixed(2)} (${what})`);
        alertLater(env, ctx, `💵 Payment received: **${money(o.amount_paid)}** ${what} from **${clean(biz)}**`);
      }
    }
  } else if (event.type === 'invoice.payment_failed') {
    const dealId = dealIdFrom(o) || (subIdFrom(o) ? await env.DB.prepare('SELECT deal_id FROM deal_payments WHERE subscription_id = ?').bind(subIdFrom(o)).first('deal_id') : null);
    if (dealId) {
      const biz = await business(dealId);
      await logEvent(env, 'stripe_failed', biz, `$${((o.amount_due || 0) / 100).toFixed(2)} payment failed`);
      alertLater(env, ctx, `⚠️ Payment failed: ${money(o.amount_due)} from **${clean(biz)}**. Stripe will retry; check Payouts.`);
    }
  } else if (event.type === 'checkout.session.async_payment_failed') {
    // A bank transfer (ACH) started at checkout and did not go through days later, for example the bank
    // account was never verified. Cards never send this. Nothing was paid, so nothing is marked paid.
    // The payment link is used up by then (it takes one checkout), so the client pays the open invoice instead.
    const dealId = dealIdFrom(o);
    if (dealId) {
      const biz = await business(dealId);
      await logEvent(env, 'stripe_failed', biz, 'the bank payment started at checkout did not go through');
      alertLater(env, ctx, `⚠️ Bank payment did not go through: **${clean(biz)}**. Nothing was paid. The payment link only works once, so open this client in Stripe to see why, and send them the unpaid invoice from there.`);
    }
  } else if (event.type === 'customer.subscription.deleted') {
    // the client's monthly plan ended (cancelled in Stripe, or unpaid): the Money tab stops counting it
    const sub = String(o.id || '');
    const dealId = dealIdFrom(o) || (sub ? await env.DB.prepare('SELECT deal_id FROM deal_payments WHERE subscription_id = ?').bind(sub).first('deal_id') : null);
    if (dealId) {
      await env.DB.prepare('UPDATE deal_payments SET canceled_at = COALESCE(canceled_at, ?) WHERE deal_id = ?').bind(now(), dealId).run();
      const biz = await business(dealId);
      await logEvent(env, 'stripe_canceled', biz, 'monthly plan ended in Stripe');
      alertLater(env, ctx, `🛑 Monthly plan ended in Stripe: **${clean(biz)}**`);
    }
  } else if (event.type === 'charge.refunded') {
    alertLater(env, ctx, `↩️ Refund in Stripe: ${money(o.amount_refunded)}. Check Payouts and undo the client payment by hand if needed.`);
    await logEvent(env, 'stripe_refund', o.billing_details?.email || o.receipt_email || 'a client', `$${((o.amount_refunded || 0) / 100).toFixed(2)} refunded: check Payouts and undo the client payment by hand if needed`);
  }
  return json({ ok: true });
}
