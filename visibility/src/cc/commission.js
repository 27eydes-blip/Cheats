// Caller commission: default rates, per-caller overrides, and the commission rows for a deal.
// Callers only ever see their own rows (home.js); everything else here is for owners.

import { CALLER_COMMISSION } from '../config.js';

let ready = false;
export async function ensureCommissionSchema(env) {
  if (ready) return;
  const db = env.DB;
  await db.prepare('CREATE TABLE IF NOT EXISTS caller_commission (user_id INTEGER PRIMARY KEY, setup_pct REAL NOT NULL, monthly_pct REAL NOT NULL, months INTEGER NOT NULL, updated_by INTEGER, updated_at INTEGER NOT NULL)').run();
  await db.prepare('CREATE TABLE IF NOT EXISTS deal_terms (deal_id INTEGER PRIMARY KEY, setup_cents INTEGER NOT NULL, monthly_cents INTEGER NOT NULL)').run();
  // migration 0034: how many months each charge covers (paying ahead)
  try { await db.prepare('ALTER TABLE deal_terms ADD COLUMN pay_months INTEGER NOT NULL DEFAULT 1').run(); } catch { /* already there */ }
  await db.prepare('CREATE TABLE IF NOT EXISTS commissions (id INTEGER PRIMARY KEY AUTOINCREMENT, deal_id INTEGER NOT NULL, user_id INTEGER NOT NULL, month INTEGER NOT NULL, pct REAL NOT NULL, base_cents INTEGER NOT NULL, amount_cents INTEGER NOT NULL, client_paid_at INTEGER, paid_at INTEGER, created_at INTEGER NOT NULL)').run();
  await db.prepare('CREATE INDEX IF NOT EXISTS commissions_user ON commissions(user_id)').run();
  await db.prepare('CREATE INDEX IF NOT EXISTS commissions_deal ON commissions(deal_id)').run();
  ready = true;
}

export const DEFAULT_RATES = { setupPct: CALLER_COMMISSION.setupPct, monthlyPct: CALLER_COMMISSION.monthlyPct, months: CALLER_COMMISSION.months, custom: false };

export async function ratesFor(env, userId) {
  const r = userId ? await env.DB.prepare('SELECT setup_pct, monthly_pct, months FROM caller_commission WHERE user_id = ?').bind(userId).first() : null;
  return r ? { setupPct: r.setup_pct, monthlyPct: r.monthly_pct, months: r.months, custom: true } : { ...DEFAULT_RATES };
}

// validate owner input; returns rates or an error message
export function checkRates(b) {
  const setupPct = Number(b.setupPct), monthlyPct = Number(b.monthlyPct), months = Number(b.months);
  const { minPct, maxPct } = CALLER_COMMISSION;
  if (!(setupPct >= minPct && setupPct <= maxPct) || !(monthlyPct >= minPct && monthlyPct <= maxPct)) return { error: `Commission must be from ${minPct}% to ${maxPct}%.` };
  if (!Number.isInteger(months) || months < 0 || months > 24) return { error: 'Months must be a whole number from 0 to 24.' };
  return { setupPct: Math.round(setupPct * 100) / 100, monthlyPct: Math.round(monthlyPct * 100) / 100, months };
}

// the commission rows for one deal: month 0 = setup fee, then one per monthly payment
export function commissionRows({ setupCents, monthlyCents, rates }) {
  const rows = [];
  if (setupCents > 0 && rates.setupPct > 0) rows.push({ month: 0, pct: rates.setupPct, baseCents: setupCents, amountCents: Math.round((setupCents * rates.setupPct) / 100) });
  if (monthlyCents > 0 && rates.monthlyPct > 0) for (let m = 1; m <= rates.months; m++) rows.push({ month: m, pct: rates.monthlyPct, baseCents: monthlyCents, amountCents: Math.round((monthlyCents * rates.monthlyPct) / 100) });
  return rows;
}

export const commissionLabel = (month) => (month === 0 ? 'Setup fee' : `Month ${month}`);
// what a caller may see about their own rate: the numbers only. Never whether it differs from the default
// (no "custom" flag), so nothing hints that other callers are paid more or less (Tristan, Dec 14 2026).
export const ownRates = (r) => ({ setupPct: r.setupPct, monthlyPct: r.monthlyPct, months: r.months });
export const ratesText = (r) => `${r.setupPct}% of setup + ${r.monthlyPct}% of months 1-${r.months}`;
