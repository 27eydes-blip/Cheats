/* Personal accounts and caller tools on top of the verified Cloudflare Access identity:
   welcome, profile, sign-in history, smart queue, quick outcome logging, personal stats,
   levels and badges, weekly recap, earnings estimate, team feed, practice mode and the
   admin caller detail page.

   Same rules as the rest of the API (enforced by the router in api.js before any handler
   here runs): verified identity, per-caller rate limits, CSRF on every write, admin role
   for /admin/*. Every query here is parameterized and every caller-facing query is scoped
   to the signed-in caller's own id. */
import { csrfToken, adminEmails, overLimit } from "./auth.js";
import { CONV_SQL, audit, fail, goalFor, initials, ok, settingInt, shownName, tooMany } from "./common.js";
import { callTimeCheck } from "./calltime.js";
import { badgesFor, levelFor } from "./levels.js";
import { formatPhone } from "./phone.js";
import { SCENARIOS, LEGACY_SCENARIOS, cleanTranscript, MAX_CALLER_TURNS, practiceConfig, redactPractice, reserve, scoreCall, sealFor, sealOk, ownerReply, usage } from "./practice.js";
import { bestWindows, learn, rankQueue } from "./queue.js";
import { improvementTip } from "./recap.js";
import { addDays, clockIn, dayIn, isMonday, longestStreak, streak, teamZone, weekStart, windowLabel } from "./time.js";
import { INDUSTRIES, OUTCOMES, shortText, validDate, validId, validateProfile } from "./validate.js";

const DAY_MS = 86400_000;
const SESSION_GUESS_MS = 8 * 3600_000; // local development has no Access token: one "session" per 8 hours

const callerRow = (db, id) => db.prepare(
  `SELECT id, email, first_name, display_name, bio, daily_goal, work_start, work_end, booking_url, signin_at, prev_signin_at, active, created_at
     FROM callers WHERE id = ?`,
).bind(id).first();

/* ---------------------------------------------------------------- sign-in history */
/* Records a new Access session (the token's iat). Called from /me, i.e. once per page load. */
export async function recordSignIn(db, user, now = Date.now()) {
  const row = await db.prepare("SELECT signin_at, prev_signin_at FROM callers WHERE id = ?").bind(user.id).first();
  let at = user.signedInAt;
  if (!at) at = row?.signin_at && now - row.signin_at < SESSION_GUESS_MS ? row.signin_at : now;
  if (!row?.signin_at || at > row.signin_at + 60_000) {
    await db.prepare("UPDATE callers SET prev_signin_at = signin_at, signin_at = ? WHERE id = ?").bind(at, user.id).run();
    return { signin_at: at, prev_signin_at: row?.signin_at || null };
  }
  return { signin_at: row.signin_at, prev_signin_at: row.prev_signin_at };
}

/* ---------------------------------------------------------------- shared numbers */
export async function weekBoard(db, week) {
  const rows = await db.prepare(
    `SELECT c.id, c.first_name, c.display_name,
            SUM(CASE WHEN k.outcome = 'audit_booked' THEN 1 ELSE 0 END) AS audits,
            SUM(CASE WHEN k.outcome IN (${CONV_SQL}) THEN 1 ELSE 0 END) AS conversations
       FROM callers c LEFT JOIN calls k ON k.caller_id = c.id AND k.day >= ?
      WHERE c.active = 1
      GROUP BY c.id ORDER BY audits DESC, conversations DESC, c.first_name ASC`,
  ).bind(week).all();
  return rows.results.map((r, i) => ({ rank: i + 1, id: r.id, name: shownName(r), audits: Number(r.audits || 0), conversations: Number(r.conversations || 0) }));
}

/* Everything levels, badges and personal bests need, for one caller. */
export async function callerFacts(db, tz, callerId, now = Date.now()) {
  const today = dayIn(tz, now);
  const totals = await db.prepare(
    `SELECT COUNT(*) AS calls, SUM(CASE WHEN outcome IN (${CONV_SQL}) THEN 1 ELSE 0 END) AS conversations,
            SUM(CASE WHEN outcome = 'audit_booked' THEN 1 ELSE 0 END) AS audits,
            SUM(CASE WHEN followup_due IS NOT NULL THEN 1 ELSE 0 END) AS fu_done,
            SUM(CASE WHEN followup_due IS NOT NULL AND followup_due >= day THEN 1 ELSE 0 END) AS fu_on_time
       FROM calls WHERE caller_id = ?`,
  ).bind(callerId).first();
  const checks = await db.prepare("SELECT COUNT(*) AS n FROM checks WHERE caller_id = ?").bind(callerId).first();
  const complaints = await db.prepare(
    "SELECT COUNT(*) AS n, SUM(CASE WHEN created_at > ? THEN 1 ELSE 0 END) AS recent FROM complaints WHERE caller_id = ?",
  ).bind(now - 90 * DAY_MS, callerId).first();
  const practice = await db.prepare(
    "SELECT COUNT(*) AS n, SUM(CASE WHEN honesty >= 8 THEN 1 ELSE 0 END) AS honest, MAX(overall) AS best FROM practice_scores WHERE caller_id = ?",
  ).bind(callerId).first();
  const days = (await db.prepare(`SELECT DISTINCT day FROM calls WHERE caller_id = ? AND outcome IN (${CONV_SQL})`).bind(callerId).all())
    .results.map((r) => r.day);
  const facts = {
    calls: Number(totals?.calls || 0), conversations: Number(totals?.conversations || 0), audits: Number(totals?.audits || 0),
    checks: Number(checks?.n || 0), followupsDone: Number(totals?.fu_done || 0), followupsOnTime: Number(totals?.fu_on_time || 0),
    complaints: Number(complaints?.n || 0), complaints90: Number(complaints?.recent || 0),
    activeDays: days.length, longestStreak: longestStreak(days), currentStreak: streak(days, today),
    practiceCount: Number(practice?.n || 0), honestPractice: Number(practice?.honest || 0), bestPractice: practice?.best ?? null,
  };
  return { facts, level: levelFor(facts), badges: badgesFor(facts) };
}

/* Calls, conversations, checks and audits for one caller from `from` (a day) on. */
async function funnel(db, callerId, from, to = "9999-12-31") {
  const c = await db.prepare(
    `SELECT COUNT(*) AS calls, SUM(CASE WHEN outcome IN (${CONV_SQL}) THEN 1 ELSE 0 END) AS conversations,
            SUM(CASE WHEN outcome = 'audit_booked' THEN 1 ELSE 0 END) AS audits,
            SUM(CASE WHEN followup_due IS NOT NULL THEN 1 ELSE 0 END) AS fu_done,
            SUM(CASE WHEN followup_due IS NOT NULL AND followup_due >= day THEN 1 ELSE 0 END) AS fu_on_time
       FROM calls WHERE caller_id = ? AND day >= ? AND day <= ?`,
  ).bind(callerId, from, to).first();
  const k = await db.prepare("SELECT COUNT(*) AS n FROM checks WHERE caller_id = ? AND day >= ? AND day <= ?").bind(callerId, from, to).first();
  return {
    calls: Number(c?.calls || 0), conversations: Number(c?.conversations || 0), checks: Number(k?.n || 0), audits: Number(c?.audits || 0),
    followupsDone: Number(c?.fu_done || 0), followupsOnTime: Number(c?.fu_on_time || 0),
  };
}

/* Per-week calls / conversations / audits for the last `weeks` weeks (oldest first). */
async function weeklyTrend(db, callerId, today, weeks = 8) {
  const first = addDays(weekStart(today), -7 * (weeks - 1));
  const rows = await db.prepare(
    `SELECT day, COUNT(*) AS calls, SUM(CASE WHEN outcome IN (${CONV_SQL}) THEN 1 ELSE 0 END) AS conversations,
            SUM(CASE WHEN outcome = 'audit_booked' THEN 1 ELSE 0 END) AS audits
       FROM calls WHERE caller_id = ? AND day >= ? GROUP BY day`,
  ).bind(callerId, first).all();
  const out = Array.from({ length: weeks }, (_, i) => ({ week: addDays(first, 7 * i), calls: 0, conversations: 0, audits: 0 }));
  for (const r of rows.results) {
    const w = out.find((x) => x.week === weekStart(r.day));
    if (!w) continue;
    w.calls += Number(r.calls || 0);
    w.conversations += Number(r.conversations || 0);
    w.audits += Number(r.audits || 0);
  }
  return out;
}

/* The caller's own calls in the last 90 days with the hour they were made (team time zone). */
async function recentHistory(db, tz, callerId, now = Date.now()) {
  const rows = await db.prepare(
    "SELECT lead_id, outcome, industry, created_at FROM calls WHERE caller_id = ? AND created_at > ? ORDER BY id DESC LIMIT 3000",
  ).bind(callerId, now - 90 * DAY_MS).all();
  return rows.results.map((r) => ({ lead_id: r.lead_id, outcome: r.outcome, industry: r.industry, at: r.created_at, hour: clockIn(tz, r.created_at).hour }));
}

async function earningsFor(db, callerId, today) {
  const cents = await settingInt(db, "commission_cents", 0);
  if (!cents) return null;
  const count = async (from) => Number((await db.prepare("SELECT COUNT(*) AS n FROM calls WHERE caller_id = ? AND outcome = 'audit_booked' AND day >= ?").bind(callerId, from).first())?.n || 0);
  const week = await count(weekStart(today));
  const month = await count(`${today.slice(0, 7)}-01`);
  const all = await count("0000-01-01");
  return { perBookingCents: cents, weekCents: week * cents, monthCents: month * cents, allCents: all * cents, weekAudits: week, monthAudits: month };
}

const profileOut = (row, user) => ({
  id: row.id, first_name: row.first_name, display_name: row.display_name || null, name: shownName(row), initials: initials(row),
  email: row.email, role: user.role, bio: row.bio || null, daily_goal: row.daily_goal ?? null,
  work_start: row.work_start || null, work_end: row.work_end || null, booking_url: row.booking_url || null,
});

/* ---------------------------------------------------------------- /me (extended) */
export async function me(env, user, extra) {
  const db = env.CALLER_DB;
  const session = await recordSignIn(db, user);
  const row = await callerRow(db, user.id);
  const goal = await goalFor(db, row);
  const practice = practiceConfig(env);
  return ok({
    user: { ...profileOut(row, user), first_name: shownName(row) },
    session,
    csrf: await csrfToken(env, user.email),
    dailyGoal: goal.goal,
    goalLimits: { min: goal.min, max: goal.max, team: goal.team },
    features: { practice: practice.enabled, earnings: (await settingInt(db, "commission_cents", 0)) > 0 },
    ...extra,
  });
}

/* ---------------------------------------------------------------- welcome */
export async function home(env, user) {
  const db = env.CALLER_DB;
  const tz = teamZone(env);
  const now = Date.now();
  const today = dayIn(tz, now);
  const row = await callerRow(db, user.id);
  const goal = await goalFor(db, row);
  const board = await weekBoard(db, weekStart(today));
  const mine = board.find((b) => b.id === user.id);
  const todayCounts = await funnel(db, user.id, today, today);
  const due = await db.prepare(
    `SELECT COUNT(*) AS n FROM leads l WHERE l.caller_id = ? AND l.archived_at IS NULL AND l.follow_up_on IS NOT NULL AND l.follow_up_on <= ?
        AND l.outcome <> 'do_not_call' AND NOT EXISTS (SELECT 1 FROM dnc d WHERE d.phone = l.phone)`,
  ).bind(user.id, today).first();
  const { facts, level } = await callerFacts(db, tz, user.id, now);
  const { minutes } = clockIn(tz, now);
  const toMin = (s) => (s ? Number(s.slice(0, 2)) * 60 + Number(s.slice(3)) : null);
  const working = row.work_start && row.work_end ? minutes >= toMin(row.work_start) && minutes < toMin(row.work_end) : null;
  return ok({
    name: shownName(row), initials: initials(row), today,
    rank: mine ? { rank: mine.rank, of: board.length, audits: mine.audits, conversations: mine.conversations } : null,
    goal: goal.goal, conversationsToday: todayCounts.conversations, followupsDue: Number(due?.n || 0),
    streak: facts.currentStreak, level,
    session: { signin_at: row.signin_at, prev_signin_at: row.prev_signin_at },
    hours: row.work_start ? { start: row.work_start, end: row.work_end, now: working } : null,
    recapReady: isMonday(today),
  });
}

/* ---------------------------------------------------------------- profile */
export async function getProfile(env, user) {
  const db = env.CALLER_DB;
  const row = await callerRow(db, user.id);
  const goal = await goalFor(db, row);
  return ok({
    profile: profileOut(row, user),
    goal: { current: goal.goal, personal: goal.personal, min: goal.min, max: goal.max, team: goal.team },
    session: { signin_at: row.signin_at, prev_signin_at: row.prev_signin_at },
    level: (await callerFacts(db, teamZone(env), user.id)).level,
  });
}

export async function saveProfile(env, user, body) {
  const db = env.CALLER_DB;
  const g = await goalFor(db, null);
  const v = validateProfile(body, { min: g.min, max: g.max });
  if (v.errors) {
    if (v.errors._) return fail(400, v.errors._);
    return fail(422, "Please fix the highlighted fields.", { fields: v.errors });
  }
  const cols = Object.keys(v.profile); // only known column names from validateProfile
  await db.prepare(`UPDATE callers SET ${cols.map((c) => `${c} = ?`).join(", ")} WHERE id = ?`).bind(...cols.map((c) => v.profile[c]), user.id).run();
  return getProfile(env, user).then(async (res) => {
    const data = await res.json();
    return ok({ ...data, redacted: v.redacted });
  });
}

/* ---------------------------------------------------------------- smart queue */
export async function queue(env, user) {
  const db = env.CALLER_DB;
  const tz = teamZone(env);
  const now = Date.now();
  const today = dayIn(tz, now);
  const { hour, minutes } = clockIn(tz, now);
  const leads = await db.prepare(
    `SELECT l.* FROM leads l
      WHERE l.caller_id = ? AND l.archived_at IS NULL AND l.outcome <> 'do_not_call' AND l.fit IS NULL
        AND NOT EXISTS (SELECT 1 FROM dnc d WHERE d.phone = l.phone)
      ORDER BY l.fresh, CASE WHEN l.fresh = 1 THEN l.website IS NULL END, CASE WHEN l.fresh = 1 THEN l.distance_mi END, l.updated_at DESC LIMIT 500`,
  ).bind(user.id).all();
  const learned = learn(await recentHistory(db, tz, user.id, now));
  const ranked = rankQueue(leads.results, { today, nowMs: now, hour, minutes, learned }).slice(0, 30);
  const upcoming = await db.prepare(
    "SELECT COUNT(*) AS n FROM leads WHERE caller_id = ? AND archived_at IS NULL AND outcome <> 'do_not_call' AND follow_up_on > ? AND follow_up_on <= ?",
  ).bind(user.id, today, addDays(today, 7)).first();
  return ok({
    day: today,
    queue: ranked.map((q) => ({
      id: q.lead.id, business: q.lead.business, contact_name: q.lead.contact_name, phone: q.lead.phone, phone_display: formatPhone(q.lead.phone),
      website: q.lead.website, industry: q.lead.industry, grade: q.lead.grade, outcome: q.lead.outcome, notes: q.lead.notes,
      next_step: q.lead.next_step, follow_up_on: q.lead.follow_up_on, follow_up_at: q.lead.follow_up_at, priority: q.lead.priority,
      updated_at: q.lead.updated_at, overdue: Boolean(q.lead.follow_up_on && q.lead.follow_up_on < today),
      due: Boolean(q.lead.follow_up_on && q.lead.follow_up_on <= today), reasons: q.reasons, calledRecently: q.recent,
      state: q.lead.state ?? null, fresh: Boolean(q.lead.fresh), list_name: q.lead.list_name ?? null, niche: q.lead.niche ?? null,
      city: q.lead.city ?? null, distance_mi: q.lead.distance_mi ?? null, address: q.lead.address ?? null, site_note: q.lead.site_note ?? null,
      callTime: (({ level, message, ok: inHours }) => ({ level, message, ok: inHours }))(callTimeCheck(q.lead.state, now)),
    })),
    bestWindows: bestWindows(learned.windows).map((w) => ({ label: windowLabel(w.start), start: w.start })),
    upcoming: Number(upcoming?.n || 0),
  });
}

/* ---------------------------------------------------------------- one-tap outcome */
export async function quickOutcome(env, user, id, body, visibleLead) {
  const db = env.CALLER_DB;
  const lead = await visibleLead(db, user, id);
  if (!lead) return fail(404, "Lead not found.");
  if (typeof body.outcome !== "string" || !Object.hasOwn(OUTCOMES, body.outcome)) return fail(422, "Please pick an outcome.", { fields: { outcome: "Please pick an outcome." } });
  const outcome = body.outcome;
  const dur = body.duration_sec === undefined || body.duration_sec === null || body.duration_sec === "" ? null : Number(body.duration_sec);
  if (dur !== null && !(Number.isInteger(dur) && dur >= 0 && dur <= 4 * 3600)) return fail(422, "Call length is out of range.");
  let next = null;
  if (body.follow_up_on !== undefined && body.follow_up_on !== null && body.follow_up_on !== "") {
    if (typeof body.follow_up_on !== "string" || !validDate(body.follow_up_on)) return fail(422, "Please enter a valid follow-up date.", { fields: { follow_up_on: "Please enter a valid follow-up date." } });
    next = body.follow_up_on;
  }
  let bookedFor = null;
  if (outcome === "audit_booked" && body.booked_for !== undefined && body.booked_for !== null && body.booked_for !== "") {
    if (typeof body.booked_for !== "string" || !validDate(body.booked_for)) return fail(422, "Please enter a valid audit date.", { fields: { booked_for: "Please enter a valid audit date." } });
    bookedFor = body.booked_for;
  }
  const blocked = await db.prepare("SELECT 1 AS b FROM dnc WHERE phone = ?").bind(lead.phone).first();
  if (blocked && outcome !== "do_not_call") return fail(409, "This number is on the do-not-call list. Don't call it.", { code: "dnc" });

  const now = Date.now();
  const day = dayIn(teamZone(env), now);
  const dueNow = lead.follow_up_on && lead.follow_up_on <= day ? lead.follow_up_on : null; // this call completes it
  let followOn = lead.follow_up_on;
  let followAt = lead.follow_up_at;
  if (dueNow) {
    followOn = null;
    followAt = null;
  }
  if (next) {
    followOn = next;
    followAt = null;
  }
  if (outcome === "do_not_call") {
    followOn = null;
    followAt = null;
  }
  const stmts = [
    db.prepare("UPDATE leads SET outcome = ?, follow_up_on = ?, follow_up_at = ?, booked_for = ?, fresh = 0, updated_at = ? WHERE id = ?")
      .bind(outcome, followOn, followAt, outcome === "audit_booked" ? bookedFor ?? lead.booked_for ?? null : null, now, lead.id),
    db.prepare("INSERT INTO calls (caller_id, lead_id, outcome, industry, duration_sec, day, created_at, followup_due) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
      .bind(user.id, lead.id, outcome, lead.industry, dur, day, now, dueNow),
  ];
  if (outcome === "do_not_call") stmts.push(db.prepare("INSERT OR IGNORE INTO dnc (phone, added_by, added_at) VALUES (?, ?, ?)").bind(lead.phone, user.id, now));
  await db.batch(stmts);
  return ok({ lead: { id: lead.id, business: lead.business, outcome, follow_up_on: followOn }, followupCompleted: Boolean(dueNow) });
}

/* ---------------------------------------------------------------- personal stats */
const PERIODS = { 7: 7, 30: 30, 90: 90, 365: 365 };

async function statsFor(db, tz, callerId, period = 30, now = Date.now()) {
  const today = dayIn(tz, now);
  const { facts, level, badges } = await callerFacts(db, tz, callerId, now);
  const f = await funnel(db, callerId, addDays(today, -(period - 1)));
  const history = await recentHistory(db, tz, callerId, now);
  const learned = learn(history);
  const hours = [];
  for (let h = 6; h < 22; h += 2) {
    const w = learned.windows.get(`*:${h}`) || { calls: 0, conv: 0 };
    hours.push({ start: h, label: windowLabel(h), calls: w.calls, conversations: w.conv });
  }
  const bestDay = await db.prepare(
    `SELECT day, COUNT(*) AS n FROM calls WHERE caller_id = ? AND outcome IN (${CONV_SQL}) GROUP BY day ORDER BY n DESC, day DESC LIMIT 1`,
  ).bind(callerId).first();
  const auditDays = await db.prepare("SELECT day FROM calls WHERE caller_id = ? AND outcome = 'audit_booked'").bind(callerId).all();
  const perWeek = new Map();
  for (const r of auditDays.results) perWeek.set(weekStart(r.day), (perWeek.get(weekStart(r.day)) || 0) + 1);
  const bestWeek = [...perWeek.entries()].sort((a, b) => b[1] - a[1] || b[0].localeCompare(a[0]))[0] || null;
  const rate = (a, b) => (b ? Math.round((a / b) * 100) : null);
  return {
    period, funnel: f, hours,
    // The words callers use: dials, connects (spoke with someone) and bookings (audits booked).
    calling: {
      dials: f.calls, connects: f.conversations, bookings: f.audits,
      connectRate: rate(f.conversations, f.calls), bookingRate: rate(f.audits, f.conversations),
    }, bestWindows: bestWindows(learned.windows).map((w) => ({ label: windowLabel(w.start), start: w.start })),
    streak: { current: facts.currentStreak, longest: facts.longestStreak },
    bests: {
      conversationsInADay: bestDay ? { count: Number(bestDay.n), day: bestDay.day } : null,
      auditsInAWeek: bestWeek ? { count: bestWeek[1], week: bestWeek[0] } : null,
      longestStreak: facts.longestStreak,
      practiceScore: facts.bestPractice,
    },
    followups: { done: facts.followupsDone, onTime: facts.followupsOnTime },
    trend: await weeklyTrend(db, callerId, today),
    level, badges, totals: { calls: facts.calls, conversations: facts.conversations, audits: facts.audits, checks: facts.checks },
    earnings: await earningsFor(db, callerId, today),
  };
}

/* Callers see only their own stats. Admins may pass ?caller=<id> to see anyone's. */
export async function stats(env, user, url) {
  const p = PERIODS[url.searchParams.get("days")] || 30;
  const asked = url.searchParams.get("caller");
  let callerId = user.id;
  let viewing = null;
  if (asked !== null && asked !== "") {
    const id = validId(asked);
    if (!id) return fail(400, "Malformed request.");
    if (id !== user.id) {
      if (user.role !== "admin") return fail(403, "You can only see your own stats.");
      const row = await callerRow(env.CALLER_DB, id);
      if (!row) return fail(404, "Caller not found.");
      callerId = id;
      viewing = { id, name: shownName(row) };
    }
  }
  return ok({ ...(await statsFor(env.CALLER_DB, teamZone(env), callerId, p)), viewing });
}

/* ---------------------------------------------------------------- weekly recap */
export async function recap(env, user, url) {
  const db = env.CALLER_DB;
  const tz = teamZone(env);
  const today = dayIn(tz);
  const thisWeek = weekStart(today);
  let week = url.searchParams.get("week");
  if (week === null || week === "") week = addDays(thisWeek, -7);
  else if (typeof week !== "string" || !validDate(week) || weekStart(week) !== week || week > thisWeek) return fail(400, "Pick a Monday that has already started.");
  const end = addDays(week, 6);
  const w = await funnel(db, user.id, week, end);
  const prev = await funnel(db, user.id, addDays(week, -7), addDays(week, -1));
  const days = await db.prepare(
    `SELECT day, SUM(CASE WHEN outcome IN (${CONV_SQL}) THEN 1 ELSE 0 END) AS conv FROM calls WHERE caller_id = ? AND day >= ? AND day <= ? GROUP BY day ORDER BY conv DESC, day ASC LIMIT 1`,
  ).bind(user.id, week, end).first();
  const practice = await db.prepare("SELECT COUNT(*) AS n, AVG(overall) AS avg FROM practice_scores WHERE caller_id = ? AND day >= ? AND day <= ?").bind(user.id, week, end).first();
  const best = bestWindows(learn(await recentHistory(db, tz, user.id)).windows);
  const highlights = [];
  if (w.audits) highlights.push(`${w.audits} audit${w.audits === 1 ? "" : "s"} booked`);
  if (w.conversations) highlights.push(`${w.conversations} real conversation${w.conversations === 1 ? "" : "s"}`);
  if (w.followupsDone) highlights.push(`${w.followupsOnTime} of ${w.followupsDone} follow-ups on time`);
  if (days && Number(days.conv) > 0) highlights.push(`Best day: ${days.day} with ${days.conv} conversation${Number(days.conv) === 1 ? "" : "s"}`);
  if (Number(practice?.n)) highlights.push(`${practice.n} practice call${Number(practice.n) === 1 ? "" : "s"}`);
  return ok({
    week, end, current: week === thisWeek, numbers: w, previous: prev, highlights,
    tip: improvementTip({ ...w, practice: Number(practice?.n || 0) }, best),
    practiceAverage: practice?.avg === null || practice?.avg === undefined ? null : Math.round(practice.avg),
  });
}

/* ---------------------------------------------------------------- team feed */
export async function team(env) {
  const rows = await env.CALLER_DB.prepare("SELECT id, first_name, display_name FROM callers WHERE active = 1 ORDER BY first_name").all();
  return ok({ people: rows.results.map((r) => ({ id: r.id, name: shownName(r) })) });
}

export async function feed(env, user) {
  const db = env.CALLER_DB;
  const wins = await db.prepare(
    `SELECT k.id, k.caller_id, k.industry, k.created_at, c.first_name, c.display_name, l.business
       FROM calls k JOIN callers c ON c.id = k.caller_id LEFT JOIN leads l ON l.id = k.lead_id
      WHERE k.outcome = 'audit_booked' ORDER BY k.id DESC LIMIT 30`,
  ).all();
  const shouts = await db.prepare(
    `SELECT s.id, s.from_id, s.to_id, s.message, s.created_at, f.first_name AS f_first, f.display_name AS f_display,
            t.first_name AS t_first, t.display_name AS t_display
       FROM shoutouts s JOIN callers f ON f.id = s.from_id LEFT JOIN callers t ON t.id = s.to_id
      WHERE s.removed_at IS NULL ORDER BY s.id DESC LIMIT 30`,
  ).all();
  const admin = user.role === "admin";
  const items = [
    ...wins.results.map((r) => ({
      kind: "win", id: r.id, at: r.created_at, from: shownName(r), you: r.caller_id === user.id,
      industry: r.industry ? INDUSTRIES[r.industry] || null : null,
      // Business names are only shown to the caller who owns the lead (and admins).
      business: r.caller_id === user.id || admin ? r.business || null : null,
    })),
    ...shouts.results.map((r) => ({
      kind: "shout", id: r.id, at: r.created_at, from: shownName({ first_name: r.f_first, display_name: r.f_display }),
      to: r.to_id ? shownName({ first_name: r.t_first, display_name: r.t_display }) : null,
      message: r.message, you: r.from_id === user.id, toYou: r.to_id === user.id, canRemove: r.from_id === user.id || admin,
    })),
  ].sort((a, b) => b.at - a.at).slice(0, 40);
  return ok({ items });
}

export async function addShout(env, user, body) {
  const db = env.CALLER_DB;
  const m = shortText(body.message, 140, "Your shout-out");
  if (m.error) return fail(422, m.error, { fields: { message: m.error } });
  let to = null;
  if (body.to_id !== undefined && body.to_id !== null && body.to_id !== "") {
    to = validId(body.to_id);
    const row = to && (await db.prepare("SELECT id FROM callers WHERE id = ? AND active = 1").bind(to).first());
    if (!row) return fail(422, "Pick a teammate from the list.", { fields: { to_id: "Pick a teammate from the list." } });
    if (to === user.id) return fail(422, "Shout-outs are for teammates.", { fields: { to_id: "Shout-outs are for teammates." } });
  }
  if (await overLimit(db, `shout:${user.id}`, 10, 3600)) return tooMany(3600);
  await db.prepare("INSERT INTO shoutouts (from_id, to_id, message, created_at) VALUES (?, ?, ?, ?)").bind(user.id, to, m.value, Date.now()).run();
  return ok({ redacted: Boolean(m.redacted) }, 201);
}

export async function removeShout(env, user, id) {
  const db = env.CALLER_DB;
  const row = await db.prepare("SELECT id, from_id FROM shoutouts WHERE id = ? AND removed_at IS NULL").bind(id).first();
  if (!row || (row.from_id !== user.id && user.role !== "admin")) return fail(404, "Not found.");
  await db.prepare("UPDATE shoutouts SET removed_at = ? WHERE id = ?").bind(Date.now(), id).run();
  if (row.from_id !== user.id) await audit(db, user, "shoutout_removed", `shoutout:${id}`);
  return ok({});
}

/* ---------------------------------------------------------------- practice mode */
const PRACTICE_BURST = { max: 10, windowSec: 60 };

export async function practiceInfo(env, user) {
  const db = env.CALLER_DB;
  const cfg = practiceConfig(env);
  const recent = await db.prepare(
    "SELECT id, scenario, opening, permission, honesty, objections, next_step, overall, summary, fix, created_at FROM practice_scores WHERE caller_id = ? ORDER BY id DESC LIMIT 8",
  ).bind(user.id).all();
  return ok({
    enabled: cfg.enabled, reason: cfg.enabled ? null : cfg.reason,
    usage: cfg.enabled ? await usage(db, cfg, user.id, dayIn(teamZone(env))) : null,
    scenarios: Object.entries(SCENARIOS).map(([id, s]) => ({ id, label: s.label, blurb: s.blurb })),
    maxTurns: MAX_CALLER_TURNS,
    recent: recent.results.map((r) => ({ ...r, scenario: SCENARIOS[r.scenario]?.label || LEGACY_SCENARIOS[r.scenario] || r.scenario })),
  });
}

async function practiceGate(env, user, body) {
  const cfg = practiceConfig(env);
  if (!cfg.enabled) return { res: fail(503, cfg.reason) };
  const t = cleanTranscript(body);
  if (t.error) return { res: fail(422, t.error) };
  if (!(await sealOk(env, user.email, t.scenario, t.history, body.seal))) {
    return { res: fail(403, "This practice call can't continue. Please start a new one.") };
  }
  if (await overLimit(env.CALLER_DB, `practice:${user.id}`, PRACTICE_BURST.max, PRACTICE_BURST.windowSec)) return { res: tooMany(PRACTICE_BURST.windowSec) };
  return { cfg, t };
}

export async function practiceTurn(env, user, body, opts = {}) {
  const g = await practiceGate(env, user, body);
  if (g.res) return g.res;
  const { cfg, t } = g;
  if (t.history.length / 2 >= MAX_CALLER_TURNS) return fail(422, "That's the end of this practice call. Get your score.");
  const line = typeof body.message === "string" ? redactPractice(body.message) : "";
  if (!line) return fail(422, "Say something to the owner first.", { fields: { message: "Type what you'd say." } });
  const db = env.CALLER_DB;
  const refused = await reserve(db, cfg, user.id, dayIn(teamZone(env)));
  if (refused) return fail(429, refused, { code: "cap" });
  const history = [...t.history, { role: "caller", text: line }];
  const r = await ownerReply(env, t.scenario, history, opts);
  if (r.error) return fail(r.status, r.error);
  history.push({ role: "owner", text: r.reply });
  return ok({ history, seal: await sealFor(env, user.email, t.scenario, history), turnsLeft: MAX_CALLER_TURNS - history.length / 2 });
}

export async function practiceScore(env, user, body, opts = {}) {
  const g = await practiceGate(env, user, body);
  if (g.res) return g.res;
  const { cfg, t } = g;
  if (t.history.length < 4) return fail(422, "Have at least two exchanges with the owner before scoring.");
  const db = env.CALLER_DB;
  const day = dayIn(teamZone(env));
  const refused = await reserve(db, cfg, user.id, day);
  if (refused) return fail(429, refused, { code: "cap" });
  const r = await scoreCall(env, t.scenario, t.history, opts);
  if (r.error) return fail(r.status, r.error);
  const c = r.card;
  // Saved: the five scores, the short summary and the one thing to fix. Never the transcript, tips or examples.
  await db.prepare(
    `INSERT INTO practice_scores (caller_id, scenario, opening, permission, honesty, objections, next_step, overall, summary, fix, day, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).bind(user.id, t.scenario, c.scores.opening, c.scores.permission, c.scores.honesty, c.scores.objections, c.scores.next_step, c.overall, c.summary || null, c.fix || null, day, Date.now()).run();
  return ok({ card: c });
}

/* ---------------------------------------------------------------- admin: caller detail */
export async function adminCaller(env, id) {
  const db = env.CALLER_DB;
  const tz = teamZone(env);
  const row = await callerRow(db, id);
  if (!row) return fail(404, "Caller not found.");
  const today = dayIn(tz);
  const s = await statsFor(db, tz, id, 30);
  const calls = await db.prepare(
    `SELECT k.id, k.outcome, k.day, k.created_at, k.duration_sec, k.followup_due, l.business
       FROM calls k LEFT JOIN leads l ON l.id = k.lead_id WHERE k.caller_id = ? ORDER BY k.id DESC LIMIT 25`,
  ).bind(id).all();
  const practice = await db.prepare(
    "SELECT scenario, overall, honesty, summary, created_at FROM practice_scores WHERE caller_id = ? ORDER BY id DESC LIMIT 5",
  ).bind(id).all();
  const complaints = await db.prepare("SELECT id, note, recorded_by, created_at FROM complaints WHERE caller_id = ? ORDER BY id DESC LIMIT 50").bind(id).all();
  const leads = await db.prepare("SELECT COUNT(*) AS n FROM leads WHERE caller_id = ? AND archived_at IS NULL").bind(id).first();
  return ok({
    caller: {
      id: row.id, email: row.email, first_name: row.first_name, name: shownName(row), initials: initials(row), display_name: row.display_name,
      bio: row.bio, daily_goal: row.daily_goal, work_start: row.work_start, work_end: row.work_end, active: Boolean(row.active),
      admin: adminEmails(env).has(row.email), created_at: row.created_at, signin_at: row.signin_at, prev_signin_at: row.prev_signin_at,
      leads: Number(leads?.n || 0),
    },
    today, stats: s,
    calls: calls.results.map((c) => ({ ...c, outcome_label: OUTCOMES[c.outcome] || c.outcome })),
    practice: practice.results.map((p) => ({ ...p, scenario: SCENARIOS[p.scenario]?.label || p.scenario })),
    complaints: complaints.results,
  });
}

export async function setCallerActive(env, user, id, body) {
  const db = env.CALLER_DB;
  if (typeof body.active !== "boolean") return fail(422, "Choose enabled or disabled.");
  const row = await db.prepare("SELECT id, email FROM callers WHERE id = ?").bind(id).first();
  if (!row) return fail(404, "Caller not found.");
  if (adminEmails(env).has(row.email)) return fail(400, "Admins are set in the CALLER_ADMIN_EMAILS setting and can't be disabled here.");
  await db.prepare("UPDATE callers SET active = ?, removed_at = ? WHERE id = ?").bind(body.active ? 1 : 0, body.active ? null : Date.now(), id).run();
  await audit(db, user, body.active ? "caller_enabled" : "caller_disabled", `caller:${id}`);
  return ok({ active: body.active });
}

export async function addComplaint(env, user, id, body) {
  const db = env.CALLER_DB;
  const row = await db.prepare("SELECT id FROM callers WHERE id = ?").bind(id).first();
  if (!row) return fail(404, "Caller not found.");
  const n = shortText(body.note, 300, "Note");
  if (n.error) return fail(422, n.error, { fields: { note: n.error } });
  await db.prepare("INSERT INTO complaints (caller_id, note, recorded_by, created_at) VALUES (?, ?, ?, ?)").bind(id, n.value, user.email, Date.now()).run();
  await audit(db, user, "complaint_recorded", `caller:${id}`);
  return ok({}, 201);
}

export async function removeComplaint(env, user, id) {
  const db = env.CALLER_DB;
  const row = await db.prepare("SELECT id, caller_id FROM complaints WHERE id = ?").bind(id).first();
  if (!row) return fail(404, "Not found.");
  await db.prepare("DELETE FROM complaints WHERE id = ?").bind(id).run();
  await audit(db, user, "complaint_removed", `caller:${row.caller_id}`, `complaint:${id}`);
  return ok({});
}

