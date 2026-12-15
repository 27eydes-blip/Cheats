// Command Center home screens (/api/cc/home): a caller's own day, or the admins' team view.
// Callers get only their own numbers, earnings, weekly goal and best hours: nothing about anyone else.

import { CALLER_GOALS, MEETINGS, PACKAGES } from '../config.js';
import { ratesFor, ratesText } from './commission.js';
import { ensureStripeSchema } from '../stripe.js';
import { localDate, zonedToUtc } from './calendar.js';
import { leaderboard, weekStart, streak } from './stats.js';
import { fmtPhone } from '../audit/extract.js';
import { loadGame } from './game.js';
import { completeLead } from './constants.js';

const TZ = MEETINGS.timezone;
const OPEN = "('New', 'Called', 'No Answer', 'Callback', 'Meeting Booked')";
const CALLABLE = "('New', 'Called', 'No Answer', 'Callback')";
export const LOW_LEADS = 20; // a caller with fewer callable leads than this needs a new batch

export function dayBounds(now) {
  const { y, mo, d } = localDate(now, TZ);
  const start = zonedToUtc(y, mo, d, 0, TZ);
  const next = new Date(Date.UTC(y, mo - 1, d + 1));
  return { start, end: zonedToUtc(next.getUTCFullYear(), next.getUTCMonth() + 1, next.getUTCDate(), 0, TZ) };
}
const monthStart = (now) => { const { y, mo } = localDate(now, TZ); return zonedToUtc(y, mo, 1, 0, TZ); };
const hourOf = (t) => Number(new Intl.DateTimeFormat('en-US', { timeZone: TZ, hour: 'numeric', hourCycle: 'h23' }).format(new Date(t)));

// connect rate by hour of day (team time zone), from the team's last 30 days of dials
export function bestHours(calls) {
  const by = new Map();
  for (const c of calls) { const h = hourOf(c.created_at); const r = by.get(h) || { hour: h, dials: 0, conversations: 0 }; r.dials++; if (c.conversation) r.conversations++; by.set(h, r); }
  const rows = [...by.values()].sort((a, b) => a.hour - b.hour).map((r) => ({ ...r, rate: Math.round((100 * r.conversations) / r.dials) }));
  const ranked = rows.filter((r) => r.dials >= 5).sort((a, b) => b.rate - a.rate);
  return { rows, best: ranked[0]?.hour ?? null };
}

export async function homeData(env, me, now = Date.now()) {
  const admin = me.role === 'admin';
  const { start: today, end: tomorrow } = dayBounds(now);
  const wk = weekStart(now), mon = monthStart(now), since30 = now - 30 * 86400e3;
  const all = (sql, ...a) => env.DB.prepare(sql).bind(...a).all().then((r) => r.results);
  const [users, calls, meetings, deals] = await Promise.all([
    all('SELECT u.id, u.name, u.role, u.daily_goal, u.active, u.created_at, n.niche FROM users u LEFT JOIN caller_niches n ON n.user_id = u.id'),
    all('SELECT user_id, outcome, conversation, created_at FROM calls WHERE created_at >= ?', Math.min(wk, since30, today - 400 * 86400e3)),
    all('SELECT m.id, m.booked_by, m.starts_at, m.status, m.created_at, l.business FROM meetings m JOIN leads l ON l.id = m.lead_id WHERE m.created_at >= ? OR m.starts_at >= ?', Math.min(wk, mon), today),
    all('SELECT caller_id, amount_cents, package, closed_at FROM deals WHERE closed_at >= ?', Math.min(wk, mon)),
  ]);
  const active = users.filter((u) => u.active);
  const board = leaderboard({ users: active, calls, meetings, deals, from: wk, to: now + 1, includeRevenue: false, now });
  const team = {
    bestHours: bestHours(calls.filter((c) => c.created_at >= since30)),
    weekBooked: meetings.filter((m) => m.created_at >= wk && m.booked_by).length,
    weekGoal: CALLER_GOALS.weeklyMeetings * Math.max(1, active.filter((u) => u.role === 'caller').length),
  };
  const upcoming = (mine) => meetings.filter((m) => m.status === 'booked' && m.starts_at >= now && (!mine || m.booked_by === me.id))
    .sort((a, b) => a.starts_at - b.starts_at).slice(0, 10)
    .map((m) => ({ id: m.id, business: m.business, startsAt: m.starts_at, bookedBy: users.find((u) => u.id === m.booked_by)?.name || (m.booked_by === 0 ? 'Website' : '') }));

  if (!admin) {
    const mineToday = calls.filter((c) => c.user_id === me.id && c.created_at >= today && c.created_at < tomorrow);
    const goal = active.find((u) => u.id === me.id)?.daily_goal || CALLER_GOALS.dailyCalls;
    const callbacks = (await all(`SELECT id, business, phone_norm, callback_at, timezone FROM leads WHERE assigned_to = ? AND status = 'Callback' AND callback_at < ? ORDER BY callback_at LIMIT 25`, me.id, tomorrow))
      .map((l) => ({ id: l.id, business: l.business, phone: fmtPhone(l.phone_norm), callbackAt: l.callback_at, overdue: l.callback_at < now, timezone: l.timezone }));
    const openLeads = (await env.DB.prepare(`SELECT COUNT(*) n FROM leads WHERE assigned_to = ? AND status IN ${CALLABLE}`).bind(me.id).first('n')) || 0;
    await ensureStripeSchema(env);
    // ended = the client's monthly plan was cancelled, so unpaid months will never be owed (Tristan, Dec 15 2026)
    const pays = await all('SELECT x.amount_cents, x.client_paid_at, x.paid_at, p.canceled_at AS ended FROM commissions x LEFT JOIN deal_payments p ON p.deal_id = x.deal_id WHERE x.user_id = ?', me.id);
    const rates = await ratesFor(env, me.id);
    const mine = board.rows.find((r) => r.userId === me.id) || null;
    const myStreak = streak(calls.filter((c) => c.user_id === me.id).map((c) => c.created_at), goal, now);
    return {
      game: await loadGame(env, me.id, { todayStart: today, todayEnd: tomorrow, streak: myStreak }),
      role: 'caller',
      today: { dials: mineToday.length, conversations: mineToday.filter((c) => c.conversation).length, booked: mineToday.filter((c) => c.outcome === 'booked').length, goal, conversationGoal: CALLER_GOALS.dailyConversations },
      streak: myStreak,
      openLeads, niche: active.find((u) => u.id === me.id)?.niche || null,
      callbacks, upcoming: upcoming(true),
      earnings: {
        rates: ratesText(rates),
        months: rates.months,
        monthCents: pays.filter((p) => p.paid_at && p.paid_at >= mon).reduce((s, p) => s + p.amount_cents, 0),
        owedCents: pays.filter((p) => p.client_paid_at && !p.paid_at).reduce((s, p) => s + p.amount_cents, 0),
        upcomingCents: pays.filter((p) => !p.client_paid_at && !p.ended).reduce((s, p) => s + p.amount_cents, 0),
        paidCents: pays.filter((p) => p.paid_at).reduce((s, p) => s + p.amount_cents, 0),
      },
      // only their own numbers: no ranks, no other callers' names, no team totals (Tristan, 2026-12-14)
      week: mine ? { calls: mine.calls, conversations: mine.conversations, booked: mine.meetingsBooked } : { calls: 0, conversations: 0, booked: 0 },
      team: {
        bestHours: bestHours(calls.filter((c) => c.user_id === me.id && c.created_at >= since30)),
        weekBooked: meetings.filter((m) => m.created_at >= wk && m.booked_by === me.id).length,
        weekGoal: CALLER_GOALS.weeklyMeetings,
      },
    };
  }

  const span = (from, to = now + 1) => {
    const c = calls.filter((x) => x.created_at >= from && x.created_at < to);
    const conv = c.filter((x) => x.conversation).length, booked = c.filter((x) => x.outcome === 'booked').length;
    return { dials: c.length, conversations: conv, booked, bookingRate: conv ? Math.round((100 * booked) / conv) : null };
  };
  const monthMeetings = meetings.filter((m) => m.created_at >= mon);
  const monthDeals = deals.filter((d) => d.closed_at >= mon);
  const monthly = (id) => PACKAGES.find((p) => p.id === id)?.monthly || 0;
  const open = await all(`SELECT assigned_to, COUNT(*) n, SUM(CASE WHEN status IN ${CALLABLE} AND ${completeLead()} THEN 1 ELSE 0 END) callable FROM leads WHERE status IN ${OPEN} GROUP BY assigned_to`);
  const lastCall = await all('SELECT user_id, MAX(created_at) t FROM calls GROUP BY user_id');
  const callers = active.filter((u) => u.role === 'caller').map((u) => {
    const c = calls.filter((x) => x.user_id === u.id);
    const o = open.find((x) => x.assigned_to === u.id);
    return {
      id: u.id, name: u.name, niche: u.niche || null,
      lastActive: lastCall.find((x) => x.user_id === u.id)?.t || null,
      dialsToday: c.filter((x) => x.created_at >= today && x.created_at < tomorrow).length,
      bookedWeek: meetings.filter((m) => m.booked_by === u.id && m.created_at >= wk).length,
      openLeads: o?.n || 0, callable: o?.callable || 0,
    };
  }).sort((a, b) => b.dialsToday - a.dialsToday || a.name.localeCompare(b.name));
  const owed = await env.DB.prepare('SELECT COUNT(*) n, COALESCE(SUM(amount_cents), 0) cents FROM commissions WHERE client_paid_at IS NOT NULL AND paid_at IS NULL').first();
  const pending = users.filter((u) => !u.active && u.role === 'caller' && !calls.some((c) => c.user_id === u.id) && u.created_at >= now - 60 * 86400e3);
  const unowned = (await env.DB.prepare(`SELECT COUNT(*) n FROM leads WHERE assigned_to IS NULL AND status IN ${CALLABLE}`).first('n')) || 0;
  return {
    role: 'admin',
    today: span(today, tomorrow), week: span(wk),
    pipeline: {
      booked: monthMeetings.length,
      held: monthMeetings.filter((m) => m.status === 'held').length,
      closed: monthDeals.length,
      newMrr: monthDeals.reduce((s, d) => s + monthly(d.package), 0),
    },
    callers,
    actions: {
      awaitingApproval: pending.map((u) => ({ id: u.id, name: u.name })),
      lowOnLeads: callers.filter((c) => c.niche && c.callable < LOW_LEADS).map((c) => ({ id: c.id, name: c.name, niche: c.niche, callable: c.callable })),
      noNiche: callers.filter((c) => !c.niche).map((c) => ({ id: c.id, name: c.name })),
      unownedLeads: unowned,
      payoutsOwed: { count: owed?.n || 0, cents: owed?.cents || 0 },
    },
    upcoming: upcoming(false),
    team,
  };
}
