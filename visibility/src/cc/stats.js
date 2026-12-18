// Leaderboard, streaks and the payout split. Pure functions over rows, so they are easy to test.

import { CALLER_GOALS, MEETINGS } from '../config.js';
import { dayKey, localDate, zonedToUtc } from './calendar.js';

const TZ = MEETINGS.timezone;

// Monday 00:00 (team time zone) of the week containing `at`
export function weekStart(at, tz = TZ) {
  const { y, mo, d, weekday } = localDate(at, tz);
  const back = (weekday + 6) % 7;
  const base = new Date(Date.UTC(y, mo - 1, d - back));
  return zonedToUtc(base.getUTCFullYear(), base.getUTCMonth() + 1, base.getUTCDate(), 0, tz);
}

// consecutive days (ending today, or yesterday if today is not done yet) with calls >= goal.
// Weekends without calls do not break a streak.
export function streak(callTimes, goal, now = Date.now(), tz = TZ) {
  const perDay = new Map();
  for (const t of callTimes) { const k = dayKey(t, tz); perDay.set(k, (perDay.get(k) || 0) + 1); }
  let n = 0;
  const today = dayKey(now, tz);
  for (let i = 0; i < 400; i++) {
    const at = now - i * 86400e3;
    const k = dayKey(at, tz);
    const c = perDay.get(k) || 0;
    const wd = localDate(at, tz).weekday;
    if (c >= goal) { n++; continue; }
    if (k === today) continue; // today still in progress
    if ((wd === 0 || wd === 6) && c === 0) continue;
    break;
  }
  return n;
}

// rows: users [{id,name,role,daily_goal}], calls [{user_id, created_at, conversation}],
// meetings [{booked_by, starts_at, status, created_at}], deals [{caller_id, amount_cents, closed_at}]
export function leaderboard({ users, calls, meetings, deals, from, to, includeRevenue, now = Date.now() }) {
  const inRange = (t) => t >= from && t < to;
  const rows = users.filter((u) => u.role === 'caller' || calls.some((c) => c.user_id === u.id)).map((u) => {
    const myCalls = calls.filter((c) => c.user_id === u.id);
    const wk = myCalls.filter((c) => inRange(c.created_at));
    // canceled meetings don't count as booked, same as the Leaderboard
    const booked = meetings.filter((m) => m.booked_by === u.id && m.status !== 'canceled' && inRange(m.created_at));
    // show rate: of the meetings an owner has marked held or no-show (a meeting not marked yet is not a no-show)
    const marked = meetings.filter((m) => m.booked_by === u.id && inRange(m.starts_at) && (m.status === 'held' || m.status === 'no_show'));
    const held = marked.filter((m) => m.status === 'held').length;
    const closed = deals.filter((d) => d.caller_id === u.id && inRange(d.closed_at));
    const goal = u.daily_goal || CALLER_GOALS.dailyCalls;
    const today = dayKey(now, TZ);
    const r = {
      userId: u.id, name: u.name,
      calls: wk.length,
      conversations: wk.filter((c) => c.conversation).length,
      meetingsBooked: booked.length,
      meetingsHeld: held,
      showRate: marked.length ? Math.round((100 * held) / marked.length) : null,
      closed: closed.length,
      closeRate: held ? Math.round((100 * closed.length) / held) : null,
      callsToday: myCalls.filter((c) => dayKey(c.created_at, TZ) === today).length,
      dailyGoal: goal,
      streak: streak(myCalls.map((c) => c.created_at), goal, now),
    };
    if (includeRevenue) r.revenueCents = closed.reduce((s, d) => s + d.amount_cents, 0);
    return r;
  });
  rows.sort((a, b) => b.meetingsBooked - a.meetingsBooked || b.conversations - a.conversations || b.calls - a.calls);
  const top = rows.find((r) => r.calls > 0) || null;
  return { rows, top };
}

