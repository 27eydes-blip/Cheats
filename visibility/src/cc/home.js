// Command Center home screens (/api/cc/home): a caller's own day, or the admins' team view.
// Callers get only their own numbers, earnings and weekly goal: nothing about anyone else.

import { BACKUP, lastBackupAt } from './backup.js';
import { CALLER_GOALS, CALLER_RULES, MEETINGS, PACKAGES } from '../config.js';
import { driveBackupState } from './drive-backup.js';
import { signedNotAdded } from './clients.js';
import { followUps } from './followups.js';
import { registryDue } from './registry.js';
import { ratesFor, ratesText, ensureCommissionSchema } from './commission.js';
import { ensureStripeSchema } from '../stripe.js';
import { localDate, zonedToUtc } from './calendar.js';
import { leaderboard, weekStart, streak } from './stats.js';
import { fmtPhone } from '../audit/extract.js';
import { loadGame } from './game.js';
import { completeLead } from './constants.js';

const TZ = MEETINGS.timezone;
const OPEN = "('New', 'Called', 'No Answer', 'Callback', 'Meeting Booked')";
const CALLABLE = "('New', 'Called', 'No Answer', 'Callback')";
// "leads left to call" counts exactly what the To Call list shows: complete leads not on the do-not-call list
const TO_CALL = (a = '') => `${a}status IN ${CALLABLE} AND ${completeLead(a.replace('.', ''))} AND ${a}phone_norm NOT IN (SELECT phone_norm FROM dnc)`;
const live = (m) => m.status !== 'canceled'; // a canceled meeting does not count as booked
export const LOW_LEADS = 20; // a caller with fewer callable leads than this needs a new batch

export function dayBounds(now) {
  const { y, mo, d } = localDate(now, TZ);
  const start = zonedToUtc(y, mo, d, 0, TZ);
  const next = new Date(Date.UTC(y, mo - 1, d + 1));
  return { start, end: zonedToUtc(next.getUTCFullYear(), next.getUTCMonth() + 1, next.getUTCDate(), 0, TZ) };
}
const monthStart = (now) => { const { y, mo } = localDate(now, TZ); return zonedToUtc(y, mo, 1, 0, TZ); };

export async function homeData(env, me, now = Date.now()) {
  const admin = me.role === 'admin';
  const { start: today, end: tomorrow } = dayBounds(now);
  const wk = weekStart(now), mon = monthStart(now);
  const all = (sql, ...a) => env.DB.prepare(sql).bind(...a).all().then((r) => r.results);
  await ensureCommissionSchema(env); // deal_terms: the monthly price each client actually signed at
  const [users, calls, meetings, deals] = await Promise.all([
    all('SELECT u.id, u.name, u.role, u.daily_goal, u.active, u.created_at, u.approved_at, u.nudged_at, u.deactivated_at, n.niche FROM users u LEFT JOIN caller_niches n ON n.user_id = u.id'),
    all('SELECT user_id, outcome, conversation, created_at FROM calls WHERE created_at >= ?', Math.min(wk, today - 400 * 86400e3)),
    all('SELECT m.id, m.booked_by, m.starts_at, m.status, m.created_at, l.business FROM meetings m JOIN leads l ON l.id = m.lead_id WHERE m.created_at >= ? OR m.starts_at >= ?', Math.min(wk, mon), Math.min(mon, today)),
    all('SELECT d.caller_id, d.amount_cents, d.package, d.closed_at, t.monthly_cents FROM deals d LEFT JOIN deal_terms t ON t.deal_id = d.id WHERE d.closed_at >= ?', Math.min(wk, mon)),
  ]);
  const active = users.filter((u) => u.active);
  const board = leaderboard({ users: active, calls, meetings, deals, from: wk, to: now + 1, includeRevenue: false, now });
  const team = {
    weekBooked: meetings.filter((m) => m.created_at >= wk && m.booked_by && live(m)).length,
    weekGoal: CALLER_GOALS.weeklyMeetings * Math.max(1, active.filter((u) => u.role === 'caller').length),
  };
  const upcoming = (mine) => meetings.filter((m) => m.status === 'booked' && m.starts_at >= now && (!mine || m.booked_by === me.id))
    .sort((a, b) => a.starts_at - b.starts_at).slice(0, 10)
    .map((m) => ({ id: m.id, business: m.business, startsAt: m.starts_at, bookedBy: users.find((u) => u.id === m.booked_by)?.name || (m.booked_by === 0 ? 'Website' : '') }));

  if (!admin) {
    const mineToday = calls.filter((c) => c.user_id === me.id && c.created_at >= today && c.created_at < tomorrow);
    const goal = active.find((u) => u.id === me.id)?.daily_goal || CALLER_GOALS.dailyCalls;
    const callbacks = (await all(`SELECT id, business, phone_norm, callback_at, timezone FROM leads WHERE assigned_to = ? AND status = 'Callback' AND (callback_at < ? OR callback_at IS NULL) ORDER BY callback_at IS NULL, callback_at LIMIT 25`, me.id, tomorrow))
      .map((l) => ({ id: l.id, business: l.business, phone: fmtPhone(l.phone_norm), callbackAt: l.callback_at, overdue: l.callback_at != null && l.callback_at < now, timezone: l.timezone }));
    const openLeads = (await env.DB.prepare(`SELECT COUNT(*) n FROM leads WHERE assigned_to = ? AND ${TO_CALL()}`).bind(me.id).first('n')) || 0;
    await ensureStripeSchema(env);
    // ended = the client's monthly plan was cancelled, so unpaid months will never be owed (Tristan, Dec 15 2026)
    const pays = await all('SELECT x.amount_cents, x.client_paid_at, x.paid_at, p.canceled_at AS ended FROM commissions x LEFT JOIN deal_payments p ON p.deal_id = x.deal_id WHERE x.user_id = ?', me.id);
    const rates = await ratesFor(env, me.id);
    const mine = board.rows.find((r) => r.userId === me.id) || null;
    const myStreak = streak(calls.filter((c) => c.user_id === me.id).map((c) => c.created_at), goal, now);
    // The first-week card (CALLER_RULES): shown until this person has logged a call. daysLeft counts down
    // from the day they were approved. w9: whether an owner has recorded their W-9 (Owner > Taxes).
    const mineRow = users.find((u) => u.id === me.id) || {};
    const everCalled = Boolean(await env.DB.prepare('SELECT 1 FROM calls WHERE user_id = ? LIMIT 1').bind(me.id).first());
    let w9 = null;
    try { w9 = Boolean(await env.DB.prepare('SELECT 1 FROM tax_w9 WHERE user_id = ?').bind(me.id).first()); } catch { w9 = null; /* the Taxes page has not been opened yet, so the table is not there */ }
    const startedAt = Math.max(mineRow.approved_at || mineRow.created_at || 0, CALLER_RULES.from);
    const realCaller = mineRow.role === 'caller'; // an owner looking at the caller version of Home is not a new caller
    if (!realCaller) w9 = null;
    const firstWeek = realCaller && !everCalled
      ? { days: CALLER_RULES.firstCallDays, daysLeft: Math.min(CALLER_RULES.firstCallDays, Math.max(0, CALLER_RULES.firstCallDays - Math.floor((now - startedAt) / 86400e3))) } : null;
    return {
      firstWeek, w9,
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
        weekBooked: meetings.filter((m) => m.created_at >= wk && m.booked_by === me.id && live(m)).length,
        weekGoal: CALLER_GOALS.weeklyMeetings,
      },
    };
  }

  const span = (from, to = now + 1) => {
    const c = calls.filter((x) => x.created_at >= from && x.created_at < to);
    const conv = c.filter((x) => x.conversation).length, booked = c.filter((x) => x.outcome === 'booked').length;
    return { dials: c.length, conversations: conv, booked, bookingRate: conv ? Math.round((100 * booked) / conv) : null };
  };
  // booked = booked this month and not canceled; held = meetings whose time fell this month, marked held
  const monthMeetings = meetings.filter((m) => m.created_at >= mon && live(m));
  const heldMonth = meetings.filter((m) => m.starts_at >= mon && m.starts_at <= now && m.status === 'held').length;
  const monthDeals = deals.filter((d) => d.closed_at >= mon);
  const monthly = (id) => PACKAGES.find((p) => p.id === id)?.monthly || 0;
  const open = await all(`SELECT assigned_to, COUNT(*) n, SUM(CASE WHEN ${TO_CALL()} THEN 1 ELSE 0 END) callable FROM leads WHERE status IN ${OPEN} GROUP BY assigned_to`);
  const lastCall = await all('SELECT user_id, MAX(created_at) t FROM calls GROUP BY user_id');
  const callers = active.filter((u) => u.role === 'caller').map((u) => {
    const c = calls.filter((x) => x.user_id === u.id);
    const o = open.find((x) => x.assigned_to === u.id);
    return {
      id: u.id, name: u.name, niche: u.niche || null,
      lastActive: lastCall.find((x) => x.user_id === u.id)?.t || null,
      dialsToday: c.filter((x) => x.created_at >= today && x.created_at < tomorrow).length,
      bookedWeek: meetings.filter((m) => m.booked_by === u.id && m.created_at >= wk && live(m)).length,
      openLeads: o?.n || 0, callable: o?.callable || 0,
    };
  }).sort((a, b) => b.dialsToday - a.dialsToday || a.name.localeCompare(b.name));
  const owed = await env.DB.prepare('SELECT COUNT(*) n, COALESCE(SUM(amount_cents), 0) cents FROM commissions WHERE client_paid_at IS NOT NULL AND paid_at IS NULL').first();
  // waiting for a first approval: a paused (deactivated) account is not a new sign-up
  const pending = users.filter((u) => !u.active && !u.deactivated_at && u.role === 'caller' && !calls.some((c) => c.user_id === u.id) && u.created_at >= now - 60 * 86400e3);
  const unowned = (await env.DB.prepare(`SELECT COUNT(*) n FROM leads WHERE assigned_to IS NULL AND status IN ${CALLABLE}`).first('n')) || 0;
  // The first-week rule (CALLER_RULES): active callers who have never logged a call, firstCallDays or more
  // after they could start. Owners decide what happens (remind or pause on the Team page); nothing is automatic.
  const everCalled = new Set(lastCall.map((x) => x.user_id));
  const noCallsYet = active.filter((u) => u.role === 'caller' && !everCalled.has(u.id))
    .map((u) => ({ id: u.id, name: u.name, days: Math.max(0, Math.floor((now - Math.max(u.approved_at || u.created_at || 0, CALLER_RULES.from)) / 86400e3)), nudgedAt: u.nudged_at || null }))
    .filter((u) => u.days >= CALLER_RULES.firstCallDays);
  // An owner with no saved weekly hours is left out of the meeting calendar while the other owner has some,
  // so prospects can book times that owner never agreed to.
  const hours = new Set((await all('SELECT DISTINCT user_id FROM availability')).map((r) => r.user_id));
  const owners = active.filter((u) => u.role === 'admin');
  const noHours = owners.some((u) => hours.has(u.id)) ? owners.filter((u) => !hours.has(u.id)).map((u) => ({ id: u.id, name: u.name })) : [];
  // Wrong numbers: when a lot of logged calls reach one, the lead list needs a phone check before callers get it.
  const wrong = (await env.DB.prepare("SELECT COUNT(*) n, COALESCE(SUM(CASE WHEN outcome = 'wrong_number' THEN 1 ELSE 0 END), 0) w FROM calls").first()) || { n: 0, w: 0 };
  const wrongPct = wrong.n ? Math.round((100 * wrong.w) / wrong.n) : 0;
  // the newest backup an owner downloaded (Owner > Overview), for the "keep a copy outside Cloudflare" reminder
  const lastBackup = await lastBackupAt(env), drive = await driveBackupState(env);
  // calls nobody marked, and follow-up notes due today
  const after = await followUps(env, { now });
  // this owner's own 2-step sign-in (twostep.js): a reminder on their Home until it is on
  const twoStepOn = Boolean(await env.DB.prepare('SELECT totp_secret IS NOT NULL AS x FROM users WHERE id = ?').bind(me.id).first('x'));
  return {
    role: 'admin',
    today: span(today, tomorrow), week: span(wk),
    pipeline: {
      booked: monthMeetings.length,
      held: heldMonth,
      closed: monthDeals.length,
      // the monthly price each client signed at (the New Year rate where it applied), else the package's
      newMrr: monthDeals.reduce((s, d) => s + (d.monthly_cents != null ? d.monthly_cents / 100 : monthly(d.package)), 0),
    },
    callers,
    actions: {
      awaitingApproval: pending.map((u) => ({ id: u.id, name: u.name })),
      lowOnLeads: callers.filter((c) => c.niche && c.callable < LOW_LEADS).map((c) => ({ id: c.id, name: c.name, niche: c.niche, callable: c.callable })),
      noNiche: callers.filter((c) => !c.niche).map((c) => ({ id: c.id, name: c.name })),
      unownedLeads: unowned,
      payoutsOwed: { count: owed?.n || 0, cents: owed?.cents || 0 },
      noCallsYet, noHours,
      wrongNumbers: { calls: wrong.n, wrong: wrong.w, pct: wrongPct, warn: wrong.n >= CALLER_RULES.wrongNumbers.minCalls && wrongPct >= CALLER_RULES.wrongNumbers.warnPct },
      backup: { lastAt: lastBackup || null, due: !lastBackup || lastBackup < now - BACKUP.remindAfterDays * 86400e3, everyDays: BACKUP.remindAfterDays, drive },
      twoStepOff: !twoStepOn,
      registry: await registryDue(env, now),
      signedNotAdded: (await signedNotAdded(env)).map((x) => ({ dealId: x.dealId, business: x.business })),
      unmarkedMeetings: after.unmarked,
      followUpsDue: after.notes.filter((x) => x.due).map((x) => ({ id: x.id, business: x.business, n: x.n, of: x.of, label: x.label })),
    },
    upcoming: upcoming(false),
    team,
  };
}
