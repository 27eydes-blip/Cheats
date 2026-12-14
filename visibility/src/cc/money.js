// Owners' Money tab (GET /api/cc/money, owners only): what clients paid, what callers earned,
// Stripe fees (estimated), expenses, profit, and the monthly revenue the business has right now.
// Callers never reach this file: every route that uses it checks for an owner first (api.js).
//
// Where each number comes from:
// - Client payments: every paid Stripe invoice (stripe_invoices), plus payments an owner marked
//   "Client paid (by hand)" on Payouts (commission rows with client_paid_at that no Stripe invoice covers;
//   the row's base is the client's payment). A by-hand payment on a deal with no caller leaves no trace,
//   so it cannot be counted: the tab says so.
// - Caller commission: commission rows, earned when the client's matching payment came in.
// - Stripe fees: an estimate (OWNER_MONEY.stripeFee in config.js) on each Stripe payment.
// - Expenses: what the owners enter on the Money tab (one-time, or every month until stopped).
// All months and days follow the team time zone (Eastern).

import { MEETINGS, OWNER_MONEY, PACKAGES } from '../config.js';
import { localDate, zonedToUtc } from './calendar.js';
import { ensureStripeSchema } from '../stripe.js';

const TZ = MEETINGS.timezone;
export const PERIODS = { month: 'This month', last: 'Last month', year: 'This year', all: 'All time' };

let ready = false;
export async function ensureMoneySchema(env) {
  if (ready) return;
  await env.DB.prepare('CREATE TABLE IF NOT EXISTS expenses (id INTEGER PRIMARY KEY AUTOINCREMENT, label TEXT NOT NULL, amount_cents INTEGER NOT NULL, monthly INTEGER NOT NULL DEFAULT 0, spent_at INTEGER NOT NULL, ended_at INTEGER, created_by INTEGER, created_at INTEGER NOT NULL)').run();
  await env.DB.prepare('CREATE INDEX IF NOT EXISTS expenses_spent ON expenses (spent_at)').run();
  await ensureStripeSchema(env);
  ready = true;
}

// first instant of the month `add` months from the month holding `at` (team time zone)
export function monthStart(at, add = 0) {
  const { y, mo } = localDate(at, TZ);
  const d = new Date(Date.UTC(y, mo - 1 + add, 1));
  return zonedToUtc(d.getUTCFullYear(), d.getUTCMonth() + 1, 1, 0, TZ);
}
export function periodRange(period, now = Date.now()) {
  if (period === 'last') return { from: monthStart(now, -1), to: monthStart(now) };
  if (period === 'year') return { from: zonedToUtc(localDate(now, TZ).y, 1, 1, 0, TZ), to: now + 1 };
  if (period === 'all') return { from: 0, to: now + 1 };
  return { from: monthStart(now), to: now + 1 };
}
const monthKey = (at) => { const { y, mo } = localDate(at, TZ); return `${y}-${String(mo).padStart(2, '0')}`; };

// each charge of an expense up to `until`: a one-time expense once, a monthly one on the same day each month
export function expenseCharges(e, until) {
  if (!e.monthly) return e.spent_at <= until ? [e.spent_at] : [];
  const end = Math.min(until, e.ended_at ?? Infinity);
  const { y, mo, d } = localDate(e.spent_at, TZ);
  const out = [];
  for (let k = 0; k < 600; k++) {
    const m = new Date(Date.UTC(y, mo - 1 + k, 1));
    const t = zonedToUtc(m.getUTCFullYear(), m.getUTCMonth() + 1, Math.min(d, 28), 0, TZ);
    if (t > end) break;
    out.push(t);
  }
  return out;
}

export const stripeFeeCents = (cents) => (cents > 0 ? Math.round((cents * OWNER_MONEY.stripeFee.pct) / 100) + OWNER_MONEY.stripeFee.fixedCents : 0);

// every client payment: { dealId, at, cents, setupCents, monthlyCents, via: 'stripe' | 'hand' }
function clientPayments({ invoices, commissions, terms }) {
  const out = [];
  const stripeMonths = new Map(); // deal id -> months Stripe already covers
  for (const i of invoices) {
    const months = String(i.months).split(',').map(Number);
    const set = stripeMonths.get(i.deal_id) || new Set();
    months.forEach((m) => set.add(m));
    stripeMonths.set(i.deal_id, set);
    const setupCents = months.includes(0) ? Math.min(i.amount_cents, terms.get(i.deal_id)?.setup_cents ?? i.amount_cents) : 0;
    out.push({ dealId: i.deal_id, at: i.paid_at, cents: i.amount_cents, setupCents, monthlyCents: i.amount_cents - setupCents, via: 'stripe' });
  }
  for (const c of commissions) {
    if (!c.client_paid_at || stripeMonths.get(c.deal_id)?.has(c.month)) continue;
    out.push({ dealId: c.deal_id, at: c.client_paid_at, cents: c.base_cents, setupCents: c.month === 0 ? c.base_cents : 0, monthlyCents: c.month === 0 ? 0 : c.base_cents, via: 'hand' });
  }
  return out;
}

// where a client stands today: billing every month, setup paid with monthly on hold, waiting to pay, ended
function clientState(d, pay, handMonths) {
  if (pay?.canceled_at) return { key: 'ended', label: 'Monthly plan ended', since: pay.canceled_at };
  if (pay?.billing_started_at) return { key: 'billing', label: 'Billing every month', since: pay.billing_started_at };
  if (pay && pay.billing !== 'on_start' && pay.subscription_id) return { key: 'billing', label: 'Billing every month', since: null };
  if (pay?.subscription_id) return { key: 'hold', label: 'Setup paid, monthly on hold' };
  if (pay) return { key: 'waiting', label: 'Waiting for the setup payment' };
  if (handMonths > 0) return { key: 'billing', label: 'Paying by hand', since: null };
  if (d.setup_cents == null) return { key: 'old', label: 'Recorded before payment tracking' };
  return { key: 'nolink', label: 'No payment link yet' };
}

export async function moneyData(env, { period = 'month', now = Date.now() } = {}) {
  await ensureMoneySchema(env);
  if (!PERIODS[period]) period = 'month';
  const { from, to } = periodRange(period, now);
  const all = (sql, ...a) => env.DB.prepare(sql).bind(...a).all().then((r) => r.results);
  const [deals, pays, invoices, commissions, expenses] = await Promise.all([
    all(`SELECT d.id, d.package, d.closed_at, d.amount_cents, l.business, c.name AS caller_name, t.setup_cents, t.monthly_cents
      FROM deals d JOIN leads l ON l.id = d.lead_id LEFT JOIN users c ON c.id = d.caller_id LEFT JOIN deal_terms t ON t.deal_id = d.id ORDER BY d.closed_at DESC`),
    all('SELECT deal_id, subscription_id, billing, billing_started_at, canceled_at FROM deal_payments'),
    all('SELECT deal_id, months, amount_cents, paid_at FROM stripe_invoices'),
    all('SELECT x.deal_id, x.user_id, x.month, x.base_cents, x.amount_cents, x.client_paid_at, x.paid_at, u.name AS caller FROM commissions x LEFT JOIN users u ON u.id = x.user_id'),
    all('SELECT e.*, u.name AS added_by FROM expenses e LEFT JOIN users u ON u.id = e.created_by ORDER BY e.spent_at DESC, e.id DESC'),
  ]);
  const terms = new Map(deals.map((d) => [d.id, d]));
  const payments = clientPayments({ invoices, commissions, terms });
  const inP = (t) => t != null && t >= from && t < to;
  const sum = (rows, f = (r) => r) => rows.reduce((s, r) => s + f(r), 0);

  // ---- the period ----
  const paid = payments.filter((p) => inP(p.at));
  const earned = commissions.filter((c) => inP(c.client_paid_at));
  const stripePaid = paid.filter((p) => p.via === 'stripe');
  const charges = expenses.map((e) => ({ e, times: expenseCharges(e, now).filter(inP) }));
  const revenue = {
    cents: sum(paid, (p) => p.cents),
    setupCents: sum(paid, (p) => p.setupCents),
    monthlyCents: sum(paid, (p) => p.monthlyCents),
    stripeCents: sum(stripePaid, (p) => p.cents),
    handCents: sum(paid.filter((p) => p.via === 'hand'), (p) => p.cents),
    payments: paid.length,
  };
  const costs = {
    commissionCents: sum(earned, (c) => c.amount_cents),
    stripeFeeCents: sum(stripePaid, (p) => stripeFeeCents(p.cents)),
    expenseCents: sum(charges, (x) => x.e.amount_cents * x.times.length),
  };
  const profitCents = revenue.cents - costs.commissionCents - costs.stripeFeeCents - costs.expenseCents;
  const share = (pct) => Math.round((Math.max(0, profitCents) * pct) / 100);

  // ---- callers: owed now, coming, paid in the period ----
  const callers = new Map();
  for (const c of commissions) {
    const r = callers.get(c.user_id) || { name: c.caller || 'Unknown', owedCents: 0, waitingCents: 0, paidCents: 0, paidAllCents: 0 };
    if (c.paid_at) { r.paidAllCents += c.amount_cents; if (inP(c.paid_at)) r.paidCents += c.amount_cents; }
    else if (c.client_paid_at) r.owedCents += c.amount_cents;
    else r.waitingCents += c.amount_cents;
    callers.set(c.user_id, r);
  }

  // ---- clients today ----
  const clients = deals.map((d) => {
    const pay = pays.find((p) => p.deal_id === d.id) || null;
    const mine = payments.filter((p) => p.dealId === d.id);
    const handMonths = mine.filter((p) => p.via === 'hand' && p.monthlyCents > 0).length;
    const state = clientState(d, pay, handMonths);
    const comm = commissions.filter((c) => c.deal_id === d.id);
    const collected = sum(mine, (p) => p.cents);
    const commissionCents = sum(comm.filter((c) => c.client_paid_at), (c) => c.amount_cents);
    const fees = sum(mine.filter((p) => p.via === 'stripe'), (p) => stripeFeeCents(p.cents));
    return {
      id: d.id, business: d.business, package: PACKAGES.find((p) => p.id === d.package)?.name || d.package || null, caller: d.caller_name || null, closedAt: d.closed_at,
      setupCents: d.setup_cents ?? null, monthlyCents: d.monthly_cents ?? null, state: state.key, stateLabel: state.label, since: state.since ?? null,
      collectedCents: collected, commissionCents, keptCents: collected - commissionCents - fees,
    };
  });
  const mrrOf = (key) => sum(clients.filter((c) => c.state === key), (c) => c.monthlyCents || 0);
  const recurring = {
    mrrCents: mrrOf('billing'),
    holdCents: mrrOf('hold'),
    waitingCents: mrrOf('waiting') + mrrOf('nolink'),
    setupWaitingCents: sum(clients.filter((c) => c.state === 'waiting' || c.state === 'nolink'), (c) => c.setupCents || 0),
    endedCents: mrrOf('ended'),
    counts: Object.fromEntries(['billing', 'hold', 'waiting', 'nolink', 'ended'].map((k) => [k, clients.filter((c) => c.state === k).length])),
  };
  recurring.arrCents = recurring.mrrCents * 12;

  // ---- the last 12 months, oldest first ----
  const months = [];
  for (let k = 11; k >= 0; k--) {
    const a = monthStart(now, -k), b = monthStart(now, -k + 1);
    const inM = (t) => t != null && t >= a && t < b;
    const rev = sum(payments.filter((p) => inM(p.at)), (p) => p.cents);
    const com = sum(commissions.filter((c) => inM(c.client_paid_at)), (c) => c.amount_cents);
    const fee = sum(payments.filter((p) => p.via === 'stripe' && inM(p.at)), (p) => stripeFeeCents(p.cents));
    const exp = sum(expenses, (e) => e.amount_cents * expenseCharges(e, now).filter(inM).length);
    months.push({ key: monthKey(a), start: a, revenueCents: rev, commissionCents: com, stripeFeeCents: fee, expenseCents: exp, profitCents: rev - com - fee - exp });
  }

  return {
    period, periodLabel: PERIODS[period], periods: PERIODS, from, to,
    revenue, costs, profitCents,
    split: { draft: true, owners: OWNER_MONEY.ownerSplit.map((o) => ({ name: o.name, pct: o.pct, cents: share(o.pct) })) },
    setAside: { suggestion: true, buckets: OWNER_MONEY.setAside.map((b) => ({ name: b.name, pct: b.pct, cents: share(b.pct) })) },
    stripeFee: OWNER_MONEY.stripeFee,
    callers: [...callers.values()].sort((a, b) => b.owedCents - a.owedCents || a.name.localeCompare(b.name)),
    owedToCallersCents: sum([...callers.values()], (c) => c.owedCents),
    recurring, clients, months,
    expenses: expenses.map((e) => ({ id: e.id, label: e.label, amountCents: e.amount_cents, monthly: Boolean(e.monthly), spentAt: e.spent_at, endedAt: e.ended_at, addedBy: e.added_by || null,
      periodCents: e.amount_cents * (charges.find((x) => x.e.id === e.id)?.times.length || 0) })),
    monthlyExpenseCents: sum(expenses.filter((e) => e.monthly && !e.ended_at && e.spent_at <= now), (e) => e.amount_cents),
  };
}
