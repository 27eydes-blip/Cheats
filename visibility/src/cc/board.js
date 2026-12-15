// The caller leaderboard (GET /api/cc/board), seen by callers and owners (Tristan, 2026-12-15).
//
// Who is on it: every active account that is not an owner (role 'caller'). Accounts listed in
// LEADERBOARD.hiddenFromCallers (test accounts) are never sent to callers; owners see them, unranked.
// Rank: revenue produced, then meetings booked, then dials. Equal on all three = the same rank.
// Shown: full name, dials, meetings booked, revenue produced. Never commission, earnings or rates.
//
// Where each number comes from (all in the team time zone, Eastern):
// - Dials: calls the person logged in the period.
// - Meetings booked: meetings the person booked in the period, not counting canceled ones.
// - Revenue produced: client payments received in the period on deals the person brought in
//   (paid Stripe invoices, plus payments an owner marked "Client paid" by hand on Payouts).
// Periods: month = the 1st to the last day of the month (the default), week = Monday to Sunday, all = all time.

import { LEADERBOARD, MEETINGS } from '../config.js';
import { localDate, zonedToUtc } from './calendar.js';
import { weekStart } from './stats.js';
import { clientPayments, ensureMoneySchema } from './money.js';

const TZ = MEETINGS.timezone;
export const BOARD_PERIODS = ['month', 'week', 'all'];

function monthStartAt(at, add = 0) {
  const { y, mo } = localDate(at, TZ);
  const d = new Date(Date.UTC(y, mo - 1 + add, 1));
  return zonedToUtc(d.getUTCFullYear(), d.getUTCMonth() + 1, 1, 0, TZ);
}

// { from, to } for a period, `ago` months or weeks back (0 = the current one). `to` is exclusive.
export function boardRange(period, ago = 0, now = Date.now()) {
  if (period === 'all') return { from: 0, to: now + 1 };
  if (period === 'week') {
    const from = weekStart(weekStart(now) - ago * 7 * 86400e3 + 3600e3);
    return { from, to: weekStart(from + 8 * 86400e3) };
  }
  return { from: monthStartAt(now, -ago), to: monthStartAt(now, 1 - ago) };
}

// SHA-256 (hex) of a lower-case, trimmed email. The hidden list is kept as hashes so the addresses
// are not written in this repository.
export async function emailHash(email) {
  const bytes = new TextEncoder().encode(String(email || '').trim().toLowerCase());
  const buf = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
export async function isHiddenFromCallers(email, list = LEADERBOARD.hiddenFromCallers) {
  if (!email || !list?.length) return false;
  return list.includes(await emailHash(email));
}

// Pure ranking. people: [{ id, name, hidden }], calls: [{ user_id, created_at }],
// meetings: [{ booked_by, created_at, status }], payments: [{ callerId, at, cents }]
export function rankBoard({ people, calls, meetings, payments, from, to }) {
  const inRange = (t) => t >= from && t < to;
  const rows = people.map((p) => ({
    userId: p.id,
    name: p.name,
    hidden: Boolean(p.hidden),
    dials: calls.filter((c) => c.user_id === p.id && inRange(c.created_at)).length,
    meetingsBooked: meetings.filter((m) => m.booked_by === p.id && m.status !== 'canceled' && inRange(m.created_at)).length,
    revenueCents: payments.filter((x) => x.callerId === p.id && inRange(x.at)).reduce((s, x) => s + x.cents, 0),
  }));
  const better = (a, b) => b.revenueCents - a.revenueCents || b.meetingsBooked - a.meetingsBooked || b.dials - a.dials;
  rows.sort((a, b) => a.hidden - b.hidden || better(a, b) || a.name.localeCompare(b.name));
  // hidden (test) accounts never take a place from a real caller
  let place = 0;
  rows.forEach((r, i) => {
    if (r.hidden) { r.rank = null; return; }
    const prev = rows[i - 1];
    place = prev && !prev.hidden && better(prev, r) === 0 ? place : i + 1;
    r.rank = place;
  });
  return rows;
}

export async function boardData(env, me, { period = LEADERBOARD.defaultPeriod, ago = 0, now = Date.now() } = {}) {
  if (!BOARD_PERIODS.includes(period)) period = LEADERBOARD.defaultPeriod;
  const most = period === 'week' ? LEADERBOARD.weeksBack : period === 'month' ? LEADERBOARD.monthsBack : 0;
  ago = Math.min(most, Math.max(0, Math.floor(Number(ago) || 0)));
  const owner = me.role === 'admin';
  const { from, to } = boardRange(period, ago, now);
  await ensureMoneySchema(env);
  const all = (sql, ...a) => env.DB.prepare(sql).bind(...a).all().then((r) => r.results);
  const [users, calls, meetings, deals, terms, invoices, commissions] = await Promise.all([
    all("SELECT id, name, email FROM users WHERE active = 1 AND role = 'caller'"),
    all('SELECT user_id, created_at FROM calls WHERE created_at >= ? AND created_at < ?', from, to),
    all('SELECT booked_by, created_at, status FROM meetings WHERE created_at >= ? AND created_at < ?', from, to),
    all('SELECT id, caller_id FROM deals WHERE caller_id IS NOT NULL'),
    all('SELECT deal_id AS id, setup_cents FROM deal_terms'),
    all('SELECT deal_id, months, amount_cents, paid_at FROM stripe_invoices'),
    all('SELECT deal_id, month, base_cents, client_paid_at FROM commissions'),
  ]);
  const callerOf = new Map(deals.map((d) => [d.id, d.caller_id]));
  const payments = clientPayments({ invoices, commissions, terms: new Map(terms.map((t) => [t.id, t])) })
    .map((p) => ({ callerId: callerOf.get(p.dealId) ?? null, at: p.at, cents: p.cents }));
  const people = [];
  for (const u of users) {
    const hidden = await isHiddenFromCallers(u.email);
    // callers never receive a hidden account (a hidden account still sees its own row)
    if (hidden && !owner && u.id !== me.id) continue;
    people.push({ id: u.id, name: u.name, hidden });
  }
  const rows = rankBoard({ people, calls, meetings, payments, from, to });
  // callers learn nothing about who is hidden
  const out = rows.map((r) => (owner ? r : { userId: r.userId, name: r.name, rank: r.rank, dials: r.dials, meetingsBooked: r.meetingsBooked, revenueCents: r.revenueCents }));
  return { period, ago, from, to: period === 'all' ? null : to, rows: out, weeksBack: LEADERBOARD.weeksBack, monthsBack: LEADERBOARD.monthsBack };
}
