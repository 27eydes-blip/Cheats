// The caller game: daily level ladders, lifetime XP and ranks, and badges.
// Everything is computed from the caller's own calls, meetings and deals; nothing is stored.

import { CALLER_GAME } from '../config.js';

// Where a number sits on a ladder: level = targets already hit, from/to = the current step.
export function ladder(value, steps) {
  let level = 0;
  while (level < steps.length && value >= steps[level]) level++;
  const maxed = level === steps.length;
  const from = level ? steps[level - 1] : 0;
  const to = maxed ? steps[steps.length - 1] : steps[level];
  return { value, level, of: steps.length, from, to, maxed };
}

export function xpFor(t, w = CALLER_GAME.xp) {
  return t.dials * w.dial + t.conversations * w.conversation + t.booked * w.booked + t.held * w.held + t.closed * w.closed;
}

export function rankFor(xp, ranks = CALLER_GAME.ranks) {
  let i = 0;
  while (i + 1 < ranks.length && xp >= ranks[i + 1].xp) i++;
  const next = ranks[i + 1] || null;
  return { level: i + 1, name: ranks[i].name, xp, from: ranks[i].xp, to: next ? next.xp : ranks[i].xp, next: next ? next.name : null };
}

// Badges: one-time milestones. `best` = best single day; `life` = lifetime totals.
export function badges({ life, best, streak }) {
  const list = [
    ['first-dial', 'First dial', 'Make your first call.', life.dials >= 1],
    ['first-talk', 'Ice breaker', 'Have your first conversation.', life.conversations >= 1],
    ['first-book', 'On the board', 'Book your first meeting.', life.booked >= 1],
    ['first-close', 'Money maker', 'A meeting you booked became a client.', life.closed >= 1],
    ['day-100', 'Century', 'Make 100 dials in one day.', best.dials >= 100],
    ['day-3-book', 'Hat trick', 'Book 3 meetings in one day.', best.booked >= 3],
    ['streak-5', 'On fire', 'Hit your daily goal 5 days in a row.', streak >= 5],
    ['streak-20', 'Unstoppable', 'Hit your daily goal 20 days in a row.', streak >= 20],
    ['life-1000', 'Thousand club', 'Make 1,000 dials.', life.dials >= 1000],
    ['life-25-book', 'Calendar filler', 'Book 25 meetings.', life.booked >= 25],
  ];
  return list.map(([id, name, desc, earned]) => ({ id, name, desc, earned }));
}

// today = { dials, conversations, booked } for the current day; life adds held and closed.
export function gameState({ today, life, best, streak }) {
  const L = CALLER_GAME.ladders;
  const xp = xpFor(life);
  return {
    levels: { dials: ladder(today.dials, L.dials), conversations: ladder(today.conversations, L.conversations), booked: ladder(today.booked, L.booked) },
    xpToday: xpFor({ ...today, held: 0, closed: 0 }),
    rank: rankFor(xp),
    badges: badges({ life, best, streak }),
  };
}

// Load one caller's numbers from D1 and build their game state.
export async function loadGame(env, userId, { todayStart, todayEnd, streak = 0 }) {
  const db = env.DB;
  const tz = await db.prepare(`SELECT COUNT(*) dials, COALESCE(SUM(conversation), 0) conversations, COALESCE(SUM(CASE WHEN outcome = 'booked' THEN 1 ELSE 0 END), 0) booked FROM calls WHERE user_id = ?1 AND created_at >= ?2 AND created_at < ?3`).bind(userId, todayStart, todayEnd).first();
  const lt = await db.prepare(`SELECT COUNT(*) dials, COALESCE(SUM(conversation), 0) conversations, COALESCE(SUM(CASE WHEN outcome = 'booked' THEN 1 ELSE 0 END), 0) booked FROM calls WHERE user_id = ?`).bind(userId).first();
  const held = (await db.prepare(`SELECT COUNT(*) n FROM meetings WHERE booked_by = ? AND status = 'held'`).bind(userId).first('n')) || 0;
  const closed = (await db.prepare('SELECT COUNT(*) n FROM deals WHERE caller_id = ?').bind(userId).first('n')) || 0;
  // best single day (UTC days are close enough for badges)
  const bd = await db.prepare(`SELECT COUNT(*) dials, COALESCE(SUM(CASE WHEN outcome = 'booked' THEN 1 ELSE 0 END), 0) booked FROM calls WHERE user_id = ? GROUP BY created_at / 86400000`).bind(userId).all();
  const best = (bd.results || []).reduce((b, r) => ({ dials: Math.max(b.dials, r.dials), booked: Math.max(b.booked, r.booked) }), { dials: 0, booked: 0 });
  const n = (x) => Number(x) || 0;
  const today = { dials: n(tz?.dials), conversations: n(tz?.conversations), booked: n(tz?.booked) };
  const life = { dials: n(lt?.dials), conversations: n(lt?.conversations), booked: n(lt?.booked), held, closed };
  return gameState({ today, life, best, streak });
}
