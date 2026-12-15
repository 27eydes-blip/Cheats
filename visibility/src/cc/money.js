// Owners' Money tab (GET /api/cc/money, owners only): what clients paid, what callers earned,
// Stripe fees (estimated), expenses, the owners' pay, what the business keeps, and the monthly revenue
// the business has right now.
//
// The split of each client payment (Tristan, Dec 14 2026): the caller's commission, then each owner's
// OWNER_MONEY.ownerPay percent of the full payment, and the rest to the business account. Stripe fees and
// expenses are paid from the business share.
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

import { CALLER_COMMISSION, MEETINGS, OWNER_MONEY, PACKAGES } from '../config.js';
import { localDate, zonedToUtc } from './calendar.js';
import { ensureStripeSchema } from '../stripe.js';

const TZ = MEETINGS.timezone;
export const PERIODS = { month: 'This month', last: 'Last month', year: 'This year', all: 'All time' };

let ready = false;
export async function ensureMoneySchema(env) {
  if (ready) return;
  await env.DB.prepare('CREATE TABLE IF NOT EXISTS expenses (id INTEGER PRIMARY KEY AUTOINCREMENT, label TEXT NOT NULL, amount_cents INTEGER NOT NULL, monthly INTEGER NOT NULL DEFAULT 0, spent_at INTEGER NOT NULL, ended_at INTEGER, created_by INTEGER, created_at INTEGER NOT NULL)').run();
  await env.DB.prepare('CREATE INDEX IF NOT EXISTS expenses_spent ON expenses (spent_at)').run();
  // migration 0012: owner draws and expense categories
  await env.DB.prepare('CREATE TABLE IF NOT EXISTS owner_draws (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, amount_cents INTEGER NOT NULL, drawn_at INTEGER NOT NULL, note TEXT, created_by INTEGER, created_at INTEGER NOT NULL)').run();
  await env.DB.prepare('CREATE INDEX IF NOT EXISTS owner_draws_time ON owner_draws (drawn_at)').run();
  try { await env.DB.prepare('ALTER TABLE expenses ADD COLUMN category TEXT').run(); } catch { /* already there */ }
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
const monthsLabel = (months) => months.map((m) => (m === 0 ? 'setup fee' : `month ${m}`)).join(' + ');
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

// owner pay percent for an owner's name: the full name in OWNER_MONEY.ownerPay, else the first name
export function ownerPct(name) {
  const n = String(name || '').trim().toLowerCase();
  const list = OWNER_MONEY.ownerPay;
  const hit = list.find((o) => o.name.toLowerCase() === n) || list.find((o) => o.name.toLowerCase().split(' ')[0] === n.split(' ')[0]);
  return hit ? hit.pct : 0;
}

// every client payment: { dealId, at, cents, setupCents, monthlyCents, via: 'stripe' | 'hand' }
export function clientPayments({ invoices, commissions, terms }) {
  const out = [];
  const stripeMonths = new Map(); // deal id -> months Stripe already covers
  for (const i of invoices) {
    const months = String(i.months).split(',').map(Number);
    const set = stripeMonths.get(i.deal_id) || new Set();
    months.forEach((m) => set.add(m));
    stripeMonths.set(i.deal_id, set);
    const setupCents = months.includes(0) ? Math.min(i.amount_cents, terms.get(i.deal_id)?.setup_cents ?? i.amount_cents) : 0;
    out.push({ dealId: i.deal_id, at: i.paid_at, cents: i.amount_cents, setupCents, monthlyCents: i.amount_cents - setupCents, via: 'stripe', months });
  }
  for (const c of commissions) {
    if (!c.client_paid_at || stripeMonths.get(c.deal_id)?.has(c.month)) continue;
    out.push({ dealId: c.deal_id, at: c.client_paid_at, cents: c.base_cents, setupCents: c.month === 0 ? c.base_cents : 0, monthlyCents: c.month === 0 ? 0 : c.base_cents, via: 'hand', months: [c.month] });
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
  const [deals, pays, invoices, commissions, expenses, draws, owners] = await Promise.all([
    all(`SELECT d.id, d.package, d.closed_at, d.amount_cents, l.business, c.name AS caller_name, t.setup_cents, t.monthly_cents
      FROM deals d JOIN leads l ON l.id = d.lead_id LEFT JOIN users c ON c.id = d.caller_id LEFT JOIN deal_terms t ON t.deal_id = d.id ORDER BY d.closed_at DESC`),
    all('SELECT deal_id, subscription_id, billing, billing_started_at, canceled_at FROM deal_payments'),
    all('SELECT deal_id, months, amount_cents, paid_at FROM stripe_invoices'),
    all('SELECT x.deal_id, x.user_id, x.month, x.base_cents, x.amount_cents, x.client_paid_at, x.paid_at, u.name AS caller FROM commissions x LEFT JOIN users u ON u.id = x.user_id'),
    all('SELECT e.*, u.name AS added_by FROM expenses e LEFT JOIN users u ON u.id = e.created_by ORDER BY e.spent_at DESC, e.id DESC'),
    all('SELECT d.*, u.name AS owner, c.name AS added_by FROM owner_draws d LEFT JOIN users u ON u.id = d.user_id LEFT JOIN users c ON c.id = d.created_by ORDER BY d.drawn_at DESC, d.id DESC'),
    all("SELECT id, name FROM users WHERE role = 'admin' ORDER BY id"),
  ]);
  const terms = new Map(deals.map((d) => [d.id, d]));
  const payments = clientPayments({ invoices, commissions, terms });
  // who gets what from each payment: caller commission earned on its months, each owner's percent, the rest to the business
  const ownerList = owners.map((o) => ({ id: o.id, name: o.name, pct: ownerPct(o.name) }));
  for (const p of payments) {
    p.callerCents = commissions.filter((c) => c.deal_id === p.dealId && c.client_paid_at && p.months.includes(c.month)).reduce((s, c) => s + c.amount_cents, 0);
    p.owners = ownerList.map((o) => ({ id: o.id, name: o.name, cents: Math.round((p.cents * o.pct) / 100) }));
    p.ownerCents = p.owners.reduce((s, o) => s + o.cents, 0);
    p.businessCents = p.cents - p.callerCents - p.ownerCents;
    p.feeCents = p.via === 'stripe' ? stripeFeeCents(p.cents) : 0;
  }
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
  costs.ownerPayCents = sum(paid, (p) => p.ownerCents);
  // what the business keeps: after caller commission, owner pay, Stripe fees and expenses
  const profitCents = revenue.cents - costs.commissionCents - costs.ownerPayCents - costs.stripeFeeCents - costs.expenseCents;
  const split = {
    callerCents: costs.commissionCents,
    owners: ownerList.map((o) => ({ id: o.id, name: o.name, pct: o.pct, cents: sum(paid, (p) => p.owners.find((x) => x.id === o.id)?.cents || 0) })),
    businessCents: revenue.cents - costs.commissionCents - costs.ownerPayCents,
    stripeFeeCents: costs.stripeFeeCents, expenseCents: costs.expenseCents, businessKeepsCents: profitCents,
  };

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
    const fees = sum(mine, (p) => p.feeCents);
    const ownerPayCents = sum(mine, (p) => p.ownerCents);
    // when monthly billing started (or the first monthly payment) and when the plan ended: for monthly revenue over time
    const firstMonthly = mine.filter((p) => p.monthlyCents > 0).map((p) => p.at).sort((a, b) => a - b)[0] ?? null;
    const startedAt = state.key === 'billing' || state.key === 'ended' ? (pay?.billing_started_at || firstMonthly || (pay?.subscription_id ? d.closed_at : null)) : null;
    return {
      startedAt, endedAt: pay?.canceled_at || null, payments: mine.length,
      id: d.id, business: d.business, package: PACKAGES.find((p) => p.id === d.package)?.name || d.package || null, caller: d.caller_name || null, closedAt: d.closed_at,
      setupCents: d.setup_cents ?? null, monthlyCents: d.monthly_cents ?? null, state: state.key, stateLabel: state.label, since: state.since ?? null,
      collectedCents: collected, commissionCents, ownerPayCents, keptCents: collected - commissionCents - ownerPayCents - fees,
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
    const own = sum(payments.filter((p) => inM(p.at)), (p) => p.ownerCents);
    months.push({
      key: monthKey(a), start: a, revenueCents: rev, commissionCents: com, ownerPayCents: own, stripeFeeCents: fee, expenseCents: exp, profitCents: rev - com - own - fee - exp,
      setupCents: sum(payments.filter((p) => inM(p.at)), (p) => p.setupCents),
      callerPaidCents: sum(commissions.filter((c) => inM(c.paid_at)), (c) => c.amount_cents),
      drawCents: sum(draws.filter((x) => inM(x.drawn_at)), (x) => x.amount_cents),
      newClients: deals.filter((d) => inM(d.closed_at)).length,
      ended: clients.filter((c) => inM(c.endedAt)).length,
      // monthly revenue running at the end of the month (or now, for this month)
      mrrCents: sum(clients.filter((c) => c.startedAt && c.startedAt < Math.min(b, now + 1) && !(c.endedAt && c.endedAt < Math.min(b, now + 1))), (c) => c.monthlyCents || 0),
    });
  }

  // ---- owners: their pay from every client payment so far, what each has drawn, what is left ----
  const allRev = sum(payments, (p) => p.cents);
  const allCom = sum(commissions.filter((c) => c.client_paid_at), (c) => c.amount_cents);
  const allFee = sum(payments.filter((p) => p.via === 'stripe'), (p) => stripeFeeCents(p.cents));
  const allExp = sum(expenses, (e) => e.amount_cents * expenseCharges(e, now).length);
  const allOwn = sum(payments, (p) => p.ownerCents);
  const lifetimeProfit = allRev - allCom - allOwn - allFee - allExp; // what the business kept, all time
  const ownerRows = ownerList.map((o) => {
    const mine = draws.filter((x) => x.user_id === o.id);
    const payOf = (rows) => sum(rows, (p) => p.owners.find((x) => x.id === o.id)?.cents || 0);
    const shareCents = payOf(payments);
    const drawnCents = sum(mine, (x) => x.amount_cents);
    return { id: o.id, name: o.name, pct: o.pct, shareCents, periodShareCents: payOf(paid), drawnCents, leftCents: shareCents - drawnCents, periodDrawnCents: sum(mine.filter((x) => inP(x.drawn_at)), (x) => x.amount_cents) };
  });

  // ---- cash: what actually came in and went out (caller payouts when paid, not when earned) ----
  const callerPaidP = sum(commissions.filter((c) => inP(c.paid_at)), (c) => c.amount_cents);
  const drawsP = sum(draws.filter((x) => inP(x.drawn_at)), (x) => x.amount_cents);
  const cash = {
    inCents: revenue.cents,
    callerPaidCents: callerPaidP, stripeFeeCents: costs.stripeFeeCents, expenseCents: costs.expenseCents, drawCents: drawsP,
    netCents: revenue.cents - callerPaidP - costs.stripeFeeCents - costs.expenseCents - drawsP,
    // everything ever in minus everything ever out: roughly what should be in the business account
    balanceCents: allRev - sum(commissions.filter((c) => c.paid_at), (c) => c.amount_cents) - allFee - allExp - sum(draws, (x) => x.amount_cents),
  };
  // of that balance: owner pay not drawn yet and commission owed to callers still belong to them
  cash.ownersLeftCents = sum(ownerRows, (o) => Math.max(0, o.leftCents));
  cash.callersOwedCents = sum(commissions.filter((c) => c.client_paid_at && !c.paid_at), (c) => c.amount_cents);
  cash.businessOwnCents = cash.balanceCents - cash.ownersLeftCents - cash.callersOwedCents;

  // ---- every money event in the period, newest first ----
  const biz = (id) => deals.find((d) => d.id === id)?.business || `deal ${id}`;
  const ledger = [
    ...paid.map((p) => ({ at: p.at, type: 'payment', what: `${biz(p.dealId)}: ${monthsLabel(p.months)}`, how: p.via === 'stripe' ? 'Stripe' : 'By hand', cents: p.cents,
      split: { callerCents: p.callerCents, owners: p.owners.map((o) => ({ name: o.name, cents: o.cents })), businessCents: p.businessCents, feeCents: p.feeCents } })),
    ...stripePaid.map((p) => ({ at: p.at, type: 'fee', what: `Stripe fee on ${biz(p.dealId)} (estimate)`, how: 'Stripe', cents: -stripeFeeCents(p.cents) })),
    ...commissions.filter((c) => inP(c.paid_at)).map((c) => ({ at: c.paid_at, type: 'payout', what: `${c.caller || 'Caller'}: ${biz(c.deal_id)}, ${monthsLabel([c.month])}`, how: 'Caller commission', cents: -c.amount_cents })),
    ...charges.flatMap(({ e, times }) => times.map((t) => ({ at: t, type: 'expense', what: e.label, how: e.category || (e.monthly ? 'Monthly' : 'Once'), cents: -e.amount_cents }))),
    ...draws.filter((x) => inP(x.drawn_at)).map((x) => ({ at: x.drawn_at, type: 'draw', what: `${x.owner || 'Owner'}${x.note ? `: ${x.note}` : ''}`, how: 'Owner draw', cents: -x.amount_cents })),
  ].sort((a, b) => b.at - a.at || b.cents - a.cents);

  // ---- key numbers for the period ----
  const closedP = deals.filter((d) => inP(d.closed_at));
  const billing = clients.filter((c) => c.state === 'billing');
  const signedSetup = sum(deals.filter((d) => d.setup_cents != null), (d) => d.setup_cents);
  const collectedSetup = sum(payments, (p) => p.setupCents);
  const pctOf = (a, b) => (b ? Math.round((1000 * a) / b) / 10 : null);
  const stats = {
    marginPct: pctOf(profitCents, revenue.cents),
    commissionPct: pctOf(costs.commissionCents, revenue.cents),
    ownerPayPct: pctOf(costs.ownerPayCents, revenue.cents),
    expensePct: pctOf(costs.expenseCents, revenue.cents),
    payments: revenue.payments,
    avgPaymentCents: revenue.payments ? Math.round(revenue.cents / revenue.payments) : null,
    newClients: closedP.length,
    newMrrCents: sum(closedP, (d) => d.monthly_cents || 0),
    newSetupCents: sum(closedP, (d) => d.setup_cents || 0),
    ended: clients.filter((c) => inP(c.endedAt)).length,
    endedMrrCents: sum(clients.filter((c) => inP(c.endedAt)), (c) => c.monthlyCents || 0),
    avgMonthlyCents: billing.length ? Math.round(recurring.mrrCents / billing.length) : null,
    clientsTotal: clients.length,
    lifetimeCents: allRev,
    lifetimeProfitCents: lifetimeProfit,
    avgPerClientCents: clients.length ? Math.round(allRev / clients.length) : null,
    setupCollectedPct: pctOf(collectedSetup, signedSetup),
    churnPct: pctOf(clients.filter((c) => inP(c.endedAt)).length, clients.filter((c) => c.startedAt && c.startedAt < to).length),
    commissionEarnedAllCents: allCom, ownerPayAllCents: allOwn,
    callerPaidAllCents: sum(commissions.filter((c) => c.paid_at), (c) => c.amount_cents),
    stripeFeeAllCents: allFee, expenseAllCents: allExp,
    drawsAllCents: sum(draws, (x) => x.amount_cents),
  };
  const byCategory = new Map();
  for (const { e, times } of charges) if (times.length) byCategory.set(e.category || 'Other', (byCategory.get(e.category || 'Other') || 0) + e.amount_cents * times.length);

  return {
    period, periodLabel: PERIODS[period], periods: PERIODS, from, to,
    revenue, costs, profitCents,
    split,
    stripeFee: OWNER_MONEY.stripeFee, callerCommission: CALLER_COMMISSION,
    callers: [...callers.values()].sort((a, b) => b.owedCents - a.owedCents || a.name.localeCompare(b.name)),
    owedToCallersCents: sum([...callers.values()], (c) => c.owedCents),
    recurring, clients: clients.map(({ startedAt, endedAt, ...c }) => ({ ...c, startedAt, endedAt })), months,
    cash, stats, ledger, owners: ownerRows, lifetimeProfitCents: lifetimeProfit,
    draws: draws.map((x) => ({ id: x.id, ownerId: x.user_id, owner: x.owner || 'Owner', amountCents: x.amount_cents, drawnAt: x.drawn_at, note: x.note || null, addedBy: x.added_by || null })),
    expenseCategories: OWNER_MONEY.expenseCategories,
    expensesByCategory: [...byCategory.entries()].map(([name, cents]) => ({ name, cents })).sort((a, b) => b.cents - a.cents),
    expenses: expenses.map((e) => ({ id: e.id, label: e.label, category: e.category || null, amountCents: e.amount_cents, monthly: Boolean(e.monthly), spentAt: e.spent_at, endedAt: e.ended_at, addedBy: e.added_by || null,
      periodCents: e.amount_cents * (charges.find((x) => x.e.id === e.id)?.times.length || 0) })),
    monthlyExpenseCents: sum(expenses.filter((e) => e.monthly && !e.ended_at && e.spent_at <= now), (e) => e.amount_cents),
  };
}
