// Command Center API (/api/cc/*). Every route needs a signed-in user. Admin-only routes are marked.
// Callers never receive deal totals, revenue, other callers' payouts, or other users' notes. They see only their own commission (GET /my/commission).

import { json, readJson, HttpError, str, isWriteLimit, WRITE_LIMIT_MESSAGE, EMAIL_RE, randomToken, rateLimit, webUrl } from '../http.js';
import { requireUser, login, logout, changePassword, hashPassword, passwordProblem, renewSession } from './auth.js';
import { STATUSES, OWNER_STATUSES, STATUS_LABELS, OUTCOMES, RETRY_MS, completeLead } from './constants.js';
import { scoreLead, cityKey, REQUIRED_FOR } from './queue.js';
import { leadsFromCsv } from './csv.js';
import { buildBackup } from './backup.js';
import { driveBackup } from './drive-backup.js';
import { followUps, saveFollowUp } from './followups.js';
import { areaRows, blockNumber, ensureRegistry, finishArea, savePart } from './registry.js';
import { openSlots, ics, zonedToUtc } from './calendar.js';
import { leaderboard, weekStart } from './stats.js';
import { ensureCommissionSchema, ratesFor, checkRates, commissionRows, commissionLabel, DEFAULT_RATES, ownRates } from './commission.js';
import { callingWindow, timezoneForState } from '../compliance.js';
import { normPhone, fmtPhone, phoneQuery } from '../audit/extract.js';
import { runAudit } from '../audit/index.js';
import { saveAudit, siteUrl } from '../public.js';
import { topProblems } from '../audit/score.js';
import { sendEmail, emailConfigured } from '../email.js';
import { ensureReminderSchema, newManageToken, manageUrl } from '../reminders.js';
import { googleStatus, googleConnectUrl, googleCallback, googleDisconnect, meetingRoom, deleteMeetEvent } from '../google.js';
import { TRAFFIC, CALLER_GOALS, CALLER_GAME, CALLER_COMMISSION, CALLER_TERMS, CALLER_RULES, MEETINGS, PACKAGES, PAY_AHEAD, payAheadOn, NEW_YEAR_RATE, monthlyNow, newYearLine, newYearDaysLeft, CALLING_HOURS, BRAND, OWNER_MONEY, TEAM_CHAT, LEAD_AUTOFILL, LIMITS, REGISTRY } from '../config.js';
import { callScript } from './script.js';
import { signup, verify } from './signup.js';
import { forgot, resetPassword } from './reset.js';
import { handleTwoStep, signInCode } from './twostep.js';
import { createPaymentLink, ensureStripeSchema, startBilling, stripeApi, stripeConfigured } from '../stripe.js';
import { homeData, dayBounds } from './home.js';
import { loadGame } from './game.js';
import { streak as goalStreak } from './stats.js';
import { topUp, topUpIfPossible, returnToPool, poolSummary, autofillNiche, nicheHold, poolList, poolCount } from './autofill.js';
import { moneyData, ensureMoneySchema } from './money.js';
import { handleTax, payoutProblem } from './tax.js';
import { handleFuture } from './future.js';
import { weeklyData, weeklyEmail, weekFrom, sendWeeklyReport, weeklySentAt } from './weekly.js';
import { boardData, isHiddenFromCallers } from './board.js';
import { checkAccess, recentAuditFor } from './checks.js';
import { handleClients } from './clients.js';
import { readBrief, briefText, readFirstName, readConfirmedLive } from './brief.js';
import { alertLater, clean, firstName, fmtAlertTime } from '../discord.js';
import { trafficSummary } from '../traffic.js';

const now = () => Date.now();
const OPEN = "('New', 'Called', 'No Answer', 'Callback', 'Meeting Booked')";
const nicheKey = (v) => String(v || '').trim().toLowerCase();

// caller_niches is created here too, so the feature works even before migration 0003 is applied remotely
let schemaReady = false;
async function ensureSchema(env) {
  if (schemaReady) return;
  await env.DB.prepare('CREATE TABLE IF NOT EXISTS caller_niches (user_id INTEGER PRIMARY KEY, niche TEXT NOT NULL)').run();
  await env.DB.prepare('CREATE TABLE IF NOT EXISTS signup_tokens (token_hash TEXT PRIMARY KEY, email TEXT NOT NULL, name TEXT NOT NULL, pass_hash TEXT NOT NULL, salt TEXT NOT NULL, expires INTEGER NOT NULL, created_at INTEGER NOT NULL)').run();
  await ensureCommissionSchema(env);
  try { await env.DB.prepare('ALTER TABLE leads ADD COLUMN contact_role TEXT').run(); } catch { /* already there */ }
  // migration 0008: deactivated vs waiting accounts, forced password change, reset links, activity log
  for (const col of ['deactivated_at INTEGER', 'must_change_pw INTEGER NOT NULL DEFAULT 0']) {
    try { await env.DB.prepare(`ALTER TABLE users ADD COLUMN ${col}`).run(); } catch { /* already there */ }
  }
  // migration 0027: where a caller heard about us (?src= on the /team link), for comparing recruiting plays
  try { await env.DB.prepare('ALTER TABLE users ADD COLUMN signup_source TEXT').run(); } catch { /* already there */ }
  // migration 0028: caller terms accepted, when an owner approved the account, last first-calls reminder
  // (one read to see what is missing, instead of four writes that fail once the columns exist)
  const userCols = new Set((await env.DB.prepare('PRAGMA table_info(users)').all()).results.map((c) => c.name));
  // migration 0032: 2-step sign-in for owners (twostep.js)
  for (const [name, type] of [['terms_version', 'TEXT'], ['terms_at', 'INTEGER'], ['approved_at', 'INTEGER'], ['nudged_at', 'INTEGER'],
    ['totp_secret', 'TEXT'], ['totp_pending', 'TEXT'], ['totp_last_step', 'INTEGER'], ['totp_on_at', 'INTEGER'], ['recovery_codes', 'TEXT']]) {
    if (!userCols.has(name)) { try { await env.DB.prepare(`ALTER TABLE users ADD COLUMN ${name} ${type}`).run(); } catch { /* added by another request */ } }
  }
  // migration 0018: the closing brief saved with each meeting booked from /team
  try { await env.DB.prepare('ALTER TABLE meetings ADD COLUMN brief TEXT').run(); } catch { /* already there */ }
  // migration 0016: "Keep me signed in"
  try { await env.DB.prepare('ALTER TABLE sessions ADD COLUMN remember INTEGER NOT NULL DEFAULT 0').run(); } catch { /* already there */ }
  await env.DB.prepare('CREATE TABLE IF NOT EXISTS password_resets (token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL, expires INTEGER NOT NULL, created_at INTEGER NOT NULL)').run();
  await env.DB.prepare('CREATE TABLE IF NOT EXISTS activity_log (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, action TEXT NOT NULL, target TEXT, detail TEXT, created_at INTEGER NOT NULL)').run();
  await env.DB.prepare('CREATE INDEX IF NOT EXISTS activity_log_time ON activity_log (created_at)').run();
  schemaReady = true;
}

const rateLine = (r) => `${r.setupPct}% of setup + ${r.monthlyPct}% of months 1-${r.months}`;
async function commissionName(env, c) {
  const r = await env.DB.prepare('SELECT l.business, u.name FROM deals d JOIN leads l ON l.id = d.lead_id LEFT JOIN users u ON u.id = ? WHERE d.id = ?').bind(c.user_id, c.deal_id).first();
  return r ? `${r.business}, month ${c.month} (${r.name || 'caller'})` : `commission ${c.id}`;
}

// Owner activity log: who changed what, and when. Owners read it on the Activity tab.
export async function logActivity(env, userId, action, target, detail) {
  try {
    await env.DB.prepare('INSERT INTO activity_log (user_id, action, target, detail, created_at) VALUES (?, ?, ?, ?, ?)')
      .bind(userId || null, action, target == null ? null : String(target).slice(0, 200), detail == null ? null : String(detail).slice(0, 500), Date.now()).run();
  } catch (e) { console.error('activity log', e); } // never block the change itself
}

// give every unassigned open lead to an active person who works its niche. With several people in one
// niche, each lead goes to the one with the fewest open leads at that moment, so lists stay even and a
// lead is never on two lists.
export async function assignByNiche(env) {
  const holders = (await env.DB.prepare(`SELECT n.user_id, lower(trim(n.niche)) AS k,
      (SELECT COUNT(*) FROM leads l WHERE l.assigned_to = n.user_id AND l.status IN ${OPEN}) AS open,
      (SELECT COUNT(*) FROM leads l WHERE l.assigned_to = n.user_id AND l.status = 'New') AS fresh
    FROM caller_niches n JOIN users u ON u.id = n.user_id WHERE u.active = 1 AND u.role IN ('caller', 'admin')`).all()).results
    // a niche on hold hands nothing out: its leads wait unassigned until the hold is lifted
    .filter((h) => !nicheHold(h.k));
  if (!holders.length) return 0;
  const byNiche = new Map();
  for (const h of holders) { if (!byNiche.has(h.k)) byNiche.set(h.k, []); byNiche.get(h.k).push(h); }
  const keys = [...byNiche.keys()];
  const leads = (await env.DB.prepare(`SELECT id, status, lower(trim(industry)) AS k FROM leads
    WHERE assigned_to IS NULL AND industry IS NOT NULL AND status IN ${OPEN} AND lower(trim(industry)) IN (${keys.map(() => '?').join(',')}) ORDER BY id`).bind(...keys).all()).results;
  if (!leads.length) return 0;
  const t = now(), stmts = [];
  for (const l of leads) {
    // Tristan: 50 at a time. An uncalled lead only goes to someone with room under perCaller; if nobody in
    // the niche has room it waits for the next one who does. Follow-ups (called, no answer, callback) always go.
    const fresh = l.status === 'New';
    const room = byNiche.get(l.k).filter((h) => !fresh || h.fresh < LEAD_AUTOFILL.perCaller);
    if (!room.length) continue;
    const h = room.reduce((a, b) => (b.open < a.open || (b.open === a.open && b.user_id < a.user_id) ? b : a));
    h.open++;
    if (fresh) h.fresh++;
    // `assigned_to IS NULL` again here, so a lead taken in the meantime is never moved
    stmts.push(env.DB.prepare('UPDATE leads SET assigned_to = ?, updated_at = ? WHERE id = ? AND assigned_to IS NULL').bind(h.user_id, t, l.id));
  }
  let changed = 0;
  for (let i = 0; i < stmts.length; i += 100) changed += (await env.DB.batch(stmts.slice(i, i + 100))).reduce((n, r) => n + (r.meta?.changes || 0), 0);
  return changed;
}

// leads a caller has not booked yet are given up: uncalled automatic ones go back into the business pool
// (handed out again nearest first), the rest (follow-ups, by-hand leads) go to others in the niche
async function releaseLeads(env, userId, keepNiche) {
  const pooled = await returnToPool(env, userId, keepNiche);
  const r = await env.DB.prepare(`UPDATE leads SET assigned_to = NULL, locked_by = NULL, locked_until = NULL, updated_at = ?
    WHERE assigned_to = ? AND status IN ('New', 'Called', 'No Answer', 'Callback') AND lower(trim(coalesce(industry, ''))) <> ?`).bind(now(), userId, keepNiche ? nicheKey(keepNiche) : '\u0000').run();
  return pooled + (r.meta?.changes || 0);
}

async function nicheOf(env, userId) {
  return (await env.DB.prepare('SELECT niche FROM caller_niches WHERE user_id = ?').bind(userId).first('niche')) || null;
}

// What /me says about someone's niche. A caller whose niche is on hold gets niche: null (so the page sends
// them to the picker) and heldNiche: the niche they must leave. Owners keep theirs on screen, marked.
async function myNiche(env, me) {
  const niche = await nicheOf(env, me.id);
  if (niche && nicheHold(niche)) return me.role === 'admin' ? { niche, heldNiche: niche } : { niche: null, heldNiche: niche };
  return { niche };
}

// `quiet`: the person choosing is a caller, who must never learn who else works a niche.
// Up to LEAD_AUTOFILL.callersPerNiche people can share one niche; each keeps a private list.
const CAP = () => Math.max(1, LEAD_AUTOFILL.callersPerNiche || 1);
async function setNiche(env, userId, raw, { quiet = false } = {}) {
  const niche = str(raw || '', 80).trim();
  const others = async () => (await env.DB.prepare(`SELECT u.name FROM caller_niches n JOIN users u ON u.id = n.user_id
      WHERE u.active = 1 AND n.user_id <> ? AND lower(trim(n.niche)) = ? ORDER BY n.rowid`).bind(userId, nicheKey(niche)).all()).results.map((r) => r.name);
  const fullError = (names) => new HttpError(409, quiet
    ? `${niche} just filled up. Pick another open niche.`
    : `${niche} is full: ${names.join(', ')} already work it, and ${CAP()} is the most one niche can have.`);
  // a niche on hold (LEAD_AUTOFILL.niches in config.js) cannot be picked by anyone, owners included
  if (niche && nicheHold(niche)) throw new HttpError(409, quiet
    ? `${niche} is on hold for now. Pick another niche.`
    : `${niche} is on hold: its listed phone numbers are often personal cells, so it waits until numbers are checked against the Do Not Call registry. Pick another niche. (To open it again, remove "hold" from that niche in LEAD_AUTOFILL in config.js.)`);
  if (niche) {
    const before = await nicheOf(env, userId);
    if (nicheKey(before) !== nicheKey(niche)) {
      const names = await others();
      if (names.length >= CAP()) throw fullError(names);
    }
    await env.DB.prepare('INSERT INTO caller_niches (user_id, niche) VALUES (?, ?) ON CONFLICT(user_id) DO UPDATE SET niche = excluded.niche').bind(userId, niche).run();
    // people joining the same niche at the same moment: whoever pushes it past the cap backs out
    const after = await others();
    if (nicheKey(before) !== nicheKey(niche) && after.length >= CAP()) {
      if (before) await env.DB.prepare('UPDATE caller_niches SET niche = ? WHERE user_id = ?').bind(before, userId).run();
      else await env.DB.prepare('DELETE FROM caller_niches WHERE user_id = ?').bind(userId).run();
      throw fullError(after);
    }
  } else await env.DB.prepare('DELETE FROM caller_niches WHERE user_id = ?').bind(userId).run();
  const released = await releaseLeads(env, userId, niche);
  const assigned = await assignByNiche(env);
  const auto = niche && autofillNiche(niche) ? (await topUp(env, userId)).added : 0;
  return { assigned: assigned + auto, released };
}
// leads that go back to the pool if this person leaves their niche (not booked meetings or later)
async function releasable(env, userId) {
  return (await env.DB.prepare(`SELECT COUNT(*) n FROM leads WHERE assigned_to = ? AND status IN ('New', 'Called', 'No Answer', 'Callback')`).bind(userId).first('n')) || 0;
}
// The niches a caller can choose from: the automatic-lead niches, each open (with spots left) or full.
// Never says who works one.
async function nicheChoices(env, userId) {
  const held = (await env.DB.prepare(`SELECT n.user_id, lower(trim(n.niche)) AS k FROM caller_niches n JOIN users u ON u.id = n.user_id WHERE u.active = 1`).all()).results;
  const mine = nicheKey(await nicheOf(env, userId));
  // recommended niches first, niches on hold last; inside each group the order of config.js
  const order = (n) => (n.hold ? 2 : n.recommended ? 0 : 1);
  return [...LEAD_AUTOFILL.niches].sort((a, b) => order(a) - order(b)).map((n) => {
    const k = nicheKey(n.name);
    const spotsLeft = Math.max(0, CAP() - held.filter((h) => h.k === k && h.user_id !== userId).length);
    const flags = { recommended: Boolean(n.recommended) && !n.hold, hold: Boolean(n.hold) };
    if (n.hold) return { name: n.name, mine: k === mine, open: false, spotsLeft: 0, ...flags };
    return k === mine ? { name: n.name, mine: true, open: false, spotsLeft, ...flags } : { name: n.name, mine: false, open: spotsLeft > 0, spotsLeft, ...flags };
  });
}
const int = (v) => (Number.isInteger(Number(v)) ? Number(v) : NaN);
// a YYYY-MM-DD date from a form, as the start of that day in Eastern time (so a payment dated today counts right away, even before noon); between 2020 and a year from now
function dayAt(v, msg) {
  const day = /^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) ? String(v).split('-').map(Number) : null;
  if (!day) throw new HttpError(400, msg);
  const t = zonedToUtc(day[0], day[1], day[2], 0, MEETINGS.timezone);
  if (!(t > Date.UTC(2020, 0, 1) && t < now() + 366 * 86400e3)) throw new HttpError(400, 'Pick a date between 2020 and a year from now.');
  return t;
}

// The first-week rule: whole days since a caller could start (approved, or the day the rule began if later).
// Accounts approved before approved_at existed fall back to the day they signed up.
export function idleDays(u, t = now()) {
  const start = Math.max(u.approved_at || u.created_at || 0, CALLER_RULES.from);
  return Math.max(0, Math.floor((t - start) / 86400e3));
}
const first = (name) => String(name || '').trim().split(/\s+/)[0] || 'there';
// the email a caller gets when an owner approves the account
export function approvedEmail(u, base) {
  return `Hi ${first(u.name)},

Good news: your caller account is approved. Sign in with the email and password you chose, pick your niche, and you are ready to start calling:

${base}/team/

What happens next:

1. Kickoff call. One of us will set up a 20-minute call with you in the next two days: one practice call together, then your first real calls. Reply to this email with two times that work for you.
2. Your first calls. Plan to make them in your first ${CALLER_RULES.firstCallDays} days. After that, leads that have not been called may go back to the pool for someone else.
3. Tax form. We will ask you for an IRS Form W-9, the standard form for contractors (irs.gov/forms-pubs/about-form-w-9). Ask us how to send it. Please do not post it in a chat.

Questions? Just reply to this email.

${BRAND.division}
${BRAND.company}`;
}
// the reminder an owner can send a caller who has not logged a call yet (Team page, asks first)
export function firstCallsEmail(u, days, base) {
  return `Hi ${first(u.name)},

Your ${BRAND.division} caller account has been open for ${days} day${days === 1 ? '' : 's'} and no calls are logged yet. The first few calls are the hardest part, and we would like to help you through them.

Reply to this email with two times that work this week, and one of us will get on a quick call with you: one practice run, then your first real calls together.

Or jump in on your own: ${base}/team/

If no calls are logged in your first ${CALLER_RULES.firstCallDays} days, your leads may go back to the pool and your account may be paused. If you need more time, or calling turns out not to be for you, just tell us. Either answer is fine.

${BRAND.division}
${BRAND.company}`;
}

export async function handleCc(req, env, ctx, deps = {}) {
  const url = new URL(req.url);
  const path = url.pathname.replace(/^\/api\/cc/, '') || '/';
  const m = req.method;
  if (path === '/login' && m === 'POST') { await ensureSchema(env); return login(req, env, ctx, { checkCode: signInCode, log: logActivity }); }
  if (path === '/forgot' && m === 'POST') { await ensureSchema(env); return forgot(req, env, ctx, logActivity); }
  if (path === '/reset' && m === 'POST') { await ensureSchema(env); return resetPassword(req, env, logActivity); }
  if (path === '/logout' && m === 'POST') return logout(req, env);
  if (path === '/signup' && m === 'POST') { await ensureSchema(env); return signup(req, env, ctx); }
  if (path === '/verify' && m === 'GET') { await ensureSchema(env); return verify(req, env); }
  // the caller terms shown on Create account (public: anyone signing up reads them before they tick the box)
  if (path === '/terms' && m === 'GET') return json({ ok: true, terms: CALLER_TERMS });
  if (path === '/google/callback' && m === 'GET') { await ensureSchema(env); return googleCallback(req, env, siteUrl(env, req)); }

  await ensureSchema(env);
  const me = await requireUser(req, env);
  // ?as=caller on a read: an owner sees the caller version of a page (their own leads, meetings, numbers
  // and do-not-call entries), for the caller-style tabs. It only ever narrows what is returned; writes ignore it.
  const asCaller = me.role === 'admin' && m === 'GET' && url.searchParams.get('as') === 'caller';
  const admin = me.role === 'admin' && !asCaller;
  const log = (action, target, detail) => logActivity(env, me.id, action, target, detail);
  // A temporary password must be changed before anything else works (the server enforces it, not just the page).
  if (me.must_change_pw && !(path === '/me' && m === 'GET') && !(path === '/password' && m === 'POST')) throw new HttpError(403, 'Change your temporary password first.', { mustChangePassword: true });
  // Callers agree to the current caller terms (CALLER_TERMS in config.js) before anything else works. New
  // callers tick the box when they create the account; anyone who joined before this version is asked once.
  const needsTerms = me.role === 'caller' && (await env.DB.prepare('SELECT terms_version FROM users WHERE id = ?').bind(me.id).first('terms_version')) !== CALLER_TERMS.version;
  if (needsTerms && !me.must_change_pw && !(path === '/me' && m === 'GET') && !(path === '/me/terms' && m === 'POST') && !(path === '/password' && m === 'POST')) throw new HttpError(403, 'Read and agree to the caller terms first.', { needTerms: true });
  const needAdmin = () => { if (!admin) throw new HttpError(403, 'Admins only.'); };
  let p;
  const at = (re) => (p = re.exec(path));

  if (path === '/me' && m === 'GET') {
    const renewed = await renewSession(req, env, me);
    return json({
      // a caller whose niche was put on hold has no niche to work: the page asks them to pick another one
      ok: true, user: { ...me, must_change_pw: undefined, session_keep: undefined, session_expires: undefined, mustChangePassword: Boolean(me.must_change_pw), needsTerms, ...(await myNiche(env, me)),
        // owners: whether their own 2-step sign-in is on (the Password box shows it)
        ...(me.role === 'admin' ? { twoStep: Boolean(await env.DB.prepare('SELECT totp_secret IS NOT NULL AS x FROM users WHERE id = ?').bind(me.id).first('x')) } : {}) }, emailConfigured: emailConfigured(env),
      config: { statuses: STATUSES, ownerStatuses: OWNER_STATUSES, statusLabels: STATUS_LABELS, outcomes: OUTCOMES, required: REQUIRED_FOR, goals: CALLER_GOALS, game: CALLER_GAME, leads: { perCaller: LEAD_AUTOFILL.perCaller }, meetings: { lengthMin: MEETINGS.lengthMin, timezone: MEETINGS.timezone, daysAhead: MEETINGS.daysAhead, minNoticeHours: MEETINGS.minNoticeHours, brief: MEETINGS.closingBrief, briefRetired: MEETINGS.closingBriefRetired }, callingHours: CALLING_HOURS, script: callScript(),
        // the terms every caller agreed to (callers can read them again on the Compliance page; owners see what callers agree to)
        callerTerms: CALLER_TERMS, packages: PACKAGES.map((x) => ({ id: x.id, name: x.name, ...(admin ? { setup: x.setup, monthly: monthlyNow(x), fullMonthly: x.monthly, rate: monthlyNow(x) !== x.monthly ? NEW_YEAR_RATE.name : null } : {}) })), ...(admin ? { commission: CALLER_COMMISSION, contactEmail: BRAND.contactEmail, payAhead: payAheadOn() ? { pct: PAY_AHEAD.pct, months: PAY_AHEAD.months } : null } : {}),
        // owners only: callers never mention a price, a plan or a deal (script.js)
        ...(admin && newYearDaysLeft() != null ? { newYear: { name: NEW_YEAR_RATE.name, endsLabel: NEW_YEAR_RATE.endsLabel, daysLeft: newYearDaysLeft(), plans: PACKAGES.filter((x) => NEW_YEAR_RATE.monthly[x.id] != null).map((x) => ({ name: x.name, rate: NEW_YEAR_RATE.monthly[x.id], full: x.monthly })) } } : {}),
        ...(TEAM_CHAT.discordUrl && !me.must_change_pw ? { discordUrl: TEAM_CHAT.discordUrl } : {}) },
    }, 200, renewed);
  }
  // client toolkit (owners only): src/cc/clients.js
  if (path === '/clients' || path.startsWith('/clients/')) { needAdmin(); return handleClients(req, env, me, path, deps, log); }
  if (path === '/password' && m === 'POST') { const r = await changePassword(req, env, me); await log('password_changed', me.name, null); return r; }
  // an owner's own 2-step sign-in: see it, turn it on or off, make new recovery codes (twostep.js)
  if (path === '/me/two-step' || path.startsWith('/me/two-step/')) return handleTwoStep(req, env, ctx, me, path, log);
  if (path === '/me/terms' && m === 'POST') {
    const b = await readJson(req);
    if (b.agree !== true) throw new HttpError(400, 'Tick the box to agree to the caller terms.');
    if (b.version !== CALLER_TERMS.version) throw new HttpError(409, 'The caller terms were just updated. Read them again, then tick the box.', { terms: CALLER_TERMS });
    await env.DB.prepare('UPDATE users SET terms_version = ?, terms_at = ? WHERE id = ?').bind(CALLER_TERMS.version, now(), me.id).run();
    await log('terms_accepted', me.name, `version ${CALLER_TERMS.version}`);
    return json({ ok: true, version: CALLER_TERMS.version });
  }
  if (path === '/game' && m === 'GET') {
    const t = now(); const { start, end } = dayBounds(t);
    const goal = (await env.DB.prepare('SELECT daily_goal FROM users WHERE id = ?').bind(me.id).first('daily_goal')) || CALLER_GOALS.dailyCalls;
    const times = (await env.DB.prepare('SELECT created_at FROM calls WHERE user_id = ? AND created_at >= ?').bind(me.id, t - 400 * 86400e3).all()).results.map((r) => r.created_at);
    return json({ ok: true, ...(await loadGame(env, me.id, { todayStart: start, todayEnd: end, streak: goalStreak(times, goal, t) })) });
  }
  if (path === '/home' && m === 'GET') return json({ ok: true, ...(await homeData(env, asCaller ? { ...me, role: 'caller' } : me)) });
  // owners: visitors to the public site (our own count, src/traffic.js)
  if (path === '/traffic' && m === 'GET') { needAdmin(); return json({ ok: true, on: TRAFFIC.on, ...(await trafficSummary(env, int(url.searchParams.get('days') || 30) || 30)) }); }

  // ---------- leads ----------
  if (path === '/leads' && m === 'GET') {
    await topUpIfPossible(env, me.id); // anyone with a niche who worked through the list gets more right away
    const status = url.searchParams.get('status');
    const q = str(url.searchParams.get('q') || '', 80).toLowerCase();
    const page = Math.max(0, int(url.searchParams.get('page') || 0) || 0);
    const where = [], args = [];
    // a phone number in the search box looks through every status, so a Booked or Closed business is found too
    const pq = phoneQuery(q);
    const toCall = status === 'To call' && !pq.phone;
    if (toCall) where.push(`l.status IN ('New', 'Called', 'No Answer', 'Callback') AND d.phone_norm IS NULL AND ${completeLead('l')}`);
    else if (status && !pq.phone && STATUSES.includes(status)) { where.push('l.status = ?'); args.push(status); }
    const cw = [], ca = [];
    if (!admin) { cw.push('assigned_to = ?'); ca.push(me.id); }
    else {
      const who = url.searchParams.get('caller');
      if (who === 'none') cw.push('assigned_to IS NULL');
      else if (who && Number.isFinite(int(who))) { cw.push('assigned_to = ?'); ca.push(int(who)); }
      const niche = str(url.searchParams.get('niche') || '', 80).trim();
      if (niche) { cw.push("industry_key = ?"); ca.push(nicheKey(niche)); } // expanded by col() below
    }
    // prefix a column filter with a table alias ('' or 'l.'); industry_key is the trimmed lower-case industry
    const col = (w, a) => (w.startsWith('industry_key') ? w.replace('industry_key', `lower(trim(coalesce(${a}industry, '')))`) : a + w);
    where.push(...cw.map((w) => col(w, 'l.'))); args.push(...ca);
    if (q) { where.push('(lower(l.business) LIKE ? OR lower(l.city) LIKE ? OR l.phone_norm LIKE ? OR lower(l.owner) LIKE ?)'); const like = `%${q.replace(/[%_]/g, '')}%`; args.push(like, like, `%${pq.digits || '~'}%`, like); }
    const sql = `SELECT l.id, l.business, l.owner, l.phone, l.city, l.state, l.industry, l.website, l.status, l.source, l.callback_at, l.last_called_at, l.call_count, l.audit_token, l.assigned_to,
      (SELECT name FROM users WHERE id = l.assigned_to) AS assigned_name, (d.phone_norm IS NOT NULL) AS dnc
      FROM leads l LEFT JOIN dnc d ON d.phone_norm = l.phone_norm ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY ${toCall ? "CASE WHEN l.status = 'Callback' AND l.callback_at <= ? THEN 0 WHEN l.status = 'New' THEN 1 WHEN l.status = 'Callback' THEN 3 ELSE 2 END, COALESCE(l.callback_at, l.last_called_at, 0), l.id" : 'l.updated_at DESC'} LIMIT 100 OFFSET ?`;
    const { results } = await env.DB.prepare(sql).bind(...args, ...(toCall ? [now()] : []), page * 100).all();
    const toCallN = (await env.DB.prepare(`SELECT COUNT(*) n FROM leads l LEFT JOIN dnc d ON d.phone_norm = l.phone_norm WHERE l.status IN ('New', 'Called', 'No Answer', 'Callback') AND d.phone_norm IS NULL AND ${completeLead('l')}${cw.length ? ' AND ' + cw.map((w) => col(w, 'l.')).join(' AND ') : ''}`).bind(...ca).first('n')) || 0;
    const counts = (await env.DB.prepare(`SELECT status, COUNT(*) n FROM leads ${cw.length ? 'WHERE ' + cw.map((w) => col(w, '')).join(' AND ') : ''} GROUP BY status`).bind(...ca).all()).results;
    const waiting = admin ? await poolCount(env, url.searchParams.get('niche')) : undefined;
    return json({ ok: true, leads: results, counts, toCall: toCallN, waiting, phoneSearch: pq.phone });
  }
  if (at(/^\/leads\/(\d+)$/) && m === 'GET') return json({ ok: true, ...(await leadDetail(env, me, int(p[1]))) });
  if (at(/^\/leads\/(\d+)$/) && m === 'PATCH') {
    const id = int(p[1]);
    const b = await readJson(req);
    const lead = await getLeadFor(env, me, id);
    const sets = [], args = [];
    if (b.status !== undefined) {
      if (!STATUSES.includes(b.status)) throw new HttpError(400, 'Unknown status.');
      if (OWNER_STATUSES.includes(b.status) && !admin) throw new HttpError(403, 'Only owners mark a meeting held, won or lost.');
      sets.push('status = ?'); args.push(b.status);
    }
    for (const [k, n] of [['owner', 120], ['city', 80], ['industry', 80], ['business', 160]]) if (typeof b[k] === 'string') { sets.push(`${k} = ?`); args.push(str(b[k], n) || null); }
    if (typeof b.email === 'string') { const em = str(b.email, 200).toLowerCase(); if (em && !EMAIL_RE.test(em)) throw new HttpError(400, 'That email does not look right.'); sets.push('email = ?'); args.push(em || null); }
    // only a plain http(s) address: the page shows it as a link the owners click
    if (typeof b.website === 'string') { const w = webUrl(b.website); if (w === null) throw new HttpError(400, 'Enter a website address like example.com.'); sets.push('website = ?'); args.push(w || null); }
    if (typeof b.state === 'string') { const st = str(b.state, 2).toUpperCase(); sets.push('state = ?', 'timezone = ?'); args.push(st || null, timezoneForState(st)); }
    if (typeof b.phone === 'string') { const pn = normPhone(b.phone); if (!pn) throw new HttpError(400, 'Enter a 10-digit phone number.'); sets.push('phone = ?', 'phone_norm = ?'); args.push(str(b.phone, 40), pn); }
    if (b.assignedTo !== undefined) {
      needAdmin();
      if (b.assignedTo !== null && !(await env.DB.prepare('SELECT 1 FROM users WHERE id = ? AND active = 1').bind(Number.isFinite(int(b.assignedTo)) ? int(b.assignedTo) : -1).first())) throw new HttpError(400, 'Pick someone on the team.');
      sets.push('assigned_to = ?'); args.push(b.assignedTo === null ? null : int(b.assignedTo));
    }
    if (!sets.length) throw new HttpError(400, 'Nothing to change.');
    await env.DB.prepare(`UPDATE leads SET ${sets.join(', ')}, updated_at = ? WHERE id = ?`).bind(...args, now(), lead.id).run();
    if (b.assignedTo !== undefined && (b.assignedTo === null ? null : int(b.assignedTo)) !== lead.assigned_to) {
      const to = b.assignedTo === null ? null : await env.DB.prepare('SELECT name FROM users WHERE id = ?').bind(int(b.assignedTo)).first('name');
      await log('lead_reassigned', lead.business, `to ${to || 'no caller'}`);
    }
    if (b.status !== undefined && b.status !== lead.status) await log('lead_status', lead.business, `${lead.status} to ${b.status}`);
    return json({ ok: true, ...(await leadDetail(env, me, id)) });
  }
  if (at(/^\/leads\/(\d+)\/notes$/) && m === 'POST') {
    const lead = await getLeadFor(env, me, int(p[1]));
    const b = await readJson(req);
    const body = str(b.body, 4000);
    if (!body) throw new HttpError(400, 'Write a note first.');
    await env.DB.prepare('INSERT INTO notes (lead_id, user_id, body, private, created_at) VALUES (?, ?, ?, ?, ?)').bind(lead.id, me.id, body, 1, now()).run();
    return json({ ok: true, notes: await notesFor(env, me, lead.id) });
  }
  if (at(/^\/leads\/(\d+)\/audit$/) && m === 'POST') {
    const lead = await getLeadFor(env, me, int(p[1]));
    if (!lead.website) throw new HttpError(400, 'This lead has no website to check.');
    const access = checkAccess(me);
    if (!access.ok) throw new HttpError(403, access.reason);
    // a recent report for the same website is reused: no new Google lookup
    const recent = await recentAuditFor(env, lead.website);
    if (recent) {
      await env.DB.prepare('UPDATE leads SET audit_token = ?, updated_at = ? WHERE id = ?').bind(recent.token, now(), lead.id).run();
      return json({ ok: true, reused: true, token: recent.token, reportUrl: `/r/${recent.token}`, score: recent.score, talkingPoints: talkingPoints(JSON.parse(recent.result_json)) });
    }
    const result = await runAudit({ name: lead.business, city: lead.city || '', state: lead.state || '', industry: lead.industry || 'local business', url: lead.website }, { env, ...deps });
    if (!result.ok) return json({ ok: false, error: result.error || Object.values(result.errors || {})[0] || 'The check could not run.' }, 422);
    const token = await saveAudit(env, result, { source: 'caller', leadId: lead.id, runBy: me.id });
    await env.DB.prepare('UPDATE leads SET audit_token = ?, updated_at = ? WHERE id = ?').bind(token, now(), lead.id).run();
    return json({ ok: true, token, reportUrl: `/r/${token}`, score: result.score, talkingPoints: talkingPoints(result) });
  }
  if (at(/^\/leads\/(\d+)\/outcome$/) && m === 'POST') {
    const lead = await getLeadFor(env, me, int(p[1]));
    const b = await readJson(req);
    const o = OUTCOMES[b.outcome];
    if (!o || o.viaBooking) throw new HttpError(400, 'Choose an outcome.');
    const onDnc = lead.phone_norm && (await env.DB.prepare('SELECT 1 FROM dnc WHERE phone_norm = ?').bind(lead.phone_norm).first());
    if (onDnc && b.outcome !== 'dnc') throw new HttpError(409, 'This number is on the do-not-call list. It cannot be called.');
    const contactName = str(b.contactName, 100), contactRole = str(b.contactRole, 60), contactEmail = str(b.contactEmail, 200).toLowerCase();
    const note = str(b.note, 4000);
    for (const f of REQUIRED_FOR[b.outcome] || []) {
      if (f === 'contactName' && !contactName) throw new HttpError(400, 'Enter the name of the person you spoke with.');
      if (f === 'note' && !note) throw new HttpError(400, 'Add a note: why were they not interested?');
    }
    if (contactEmail && !EMAIL_RE.test(contactEmail)) throw new HttpError(400, 'That email does not look right.');
    let callbackAt = null;
    // the time is optional; one that is given must be within the next 90 days
    if (o.askTime && b.callbackAt != null && b.callbackAt !== '') {
      callbackAt = int(b.callbackAt);
      if (!Number.isFinite(callbackAt) || callbackAt < now() - 60e3 || callbackAt > now() + 90 * 86400e3) throw new HttpError(400, 'Pick a callback time within the next 90 days, or leave it empty.');
    }
    const t = now();
    const stmts = [
      env.DB.prepare('INSERT INTO calls (lead_id, user_id, outcome, conversation, created_at) VALUES (?, ?, ?, ?, ?)').bind(lead.id, me.id, b.outcome, o.conversation ? 1 : 0, t),
      env.DB.prepare(`UPDATE leads SET status = ?, last_called_at = ?, call_count = call_count + 1, callback_at = ?, locked_by = NULL, locked_until = NULL, updated_at = ?,
        assigned_to = CASE WHEN ? THEN ? ELSE assigned_to END, owner = COALESCE(?, owner), contact_role = COALESCE(?, contact_role), email = COALESCE(?, email) WHERE id = ?`)
        .bind(o.status, t, callbackAt, t, o.askTime ? 1 : 0, me.id, contactName || null, contactRole || null, contactEmail || null, lead.id),
    ];
    if (o.addsDnc && lead.phone_norm) { await ensureRegistry(env); stmts.push(blockNumber(env, lead.phone_norm, 'Asked not to be called (on a call)', me.id, t)); }
    if (note) stmts.push(env.DB.prepare('INSERT INTO notes (lead_id, user_id, body, private, created_at) VALUES (?, ?, ?, ?, ?)').bind(lead.id, me.id, note, 1, t));
    await env.DB.batch(stmts);
    await refillForCalls(env, me.id);
    // the next lead comes back with the save, so the Call tab shows it with no second wait
    return json({ ok: true, ...(url.searchParams.get('next') ? { next: await nextLead(env, me, admin, 0) } : {}) });
  }

  // ---------- caller queue ----------
  if (path === '/caller/next' && m === 'GET') return json({ ok: true, ...(await nextLead(env, me, admin, int(url.searchParams.get('skip') || 0) || 0)) });

  // ---------- do not call ----------
  // the list blocks every number for everyone, but a caller only sees the numbers they added themselves
  // numbers found on the national registry are only counted here (Owner > Do not call shows them by area code)
  if (path === '/dnc' && m === 'GET') {
    await ensureRegistry(env);
    const { results } = await env.DB.prepare(`SELECT d.phone_norm, d.reason, d.created_at, u.name AS added_by FROM dnc d LEFT JOIN users u ON u.id = d.added_by WHERE d.source IS NULL ${admin ? '' : 'AND d.added_by = ?'} ORDER BY d.created_at DESC LIMIT 1000`).bind(...(admin ? [] : [me.id])).all();
    return json({ ok: true, mine: !admin, numbers: results.map((r) => ({ ...r, phone: fmtPhone(r.phone_norm) })) });
  }
  // the National Do Not Call Registry (registry.js): owners load the FTC's list for their area codes
  if (path === '/dnc/registry' && m === 'GET') {
    needAdmin();
    return json({ ok: true, areas: await areaRows(env), goodForDays: REGISTRY.goodForDays, suggested: REGISTRY.suggested, minNumbers: REGISTRY.minNumbers, prefixesPerPart: REGISTRY.prefixesPerPart, onlyCheckedAreas: REGISTRY.onlyCheckedAreas, siteUrl: REGISTRY.siteUrl });
  }
  if (path === '/dnc/registry/part' && m === 'POST') { needAdmin(); return json({ ok: true, ...(await savePart(env, await readJson(req, 400_000))) }); }
  if (path === '/dnc/registry/finish' && m === 'POST') {
    needAdmin();
    const r = await finishArea(env, await readJson(req), me);
    await log('registry_loaded', `Area code ${r.areaCode}`, `${r.numbers.toLocaleString('en-US')} numbers; ${r.blocked} of our ${r.checked} open leads blocked`);
    return json({ ok: true, ...r });
  }
  if (path === '/dnc' && m === 'POST') {
    // one entry blocks that number for the whole team, so a caller cannot add them without limit
    if (!admin) { const lim = await rateLimit(env, `dnc:${me.id}`, LIMITS.dncAddsPerUserPerHour, 3600); if (!lim.ok) throw new HttpError(429, 'That is a lot of numbers in one hour. Ask Sam or Tristan to add the rest.', { retryAfter: lim.retryAfter }); }
    const b = await readJson(req);
    const pn = normPhone(b.phone);
    if (!pn) throw new HttpError(400, 'Enter a 10-digit phone number.');
    await ensureRegistry(env);
    const added = await blockNumber(env, pn, str(b.reason, 200) || null, me.id, now()).run();
    if (added.meta?.changes) await log('dnc_added', pn, str(b.reason, 200) || null);
    await env.DB.prepare("UPDATE leads SET status = 'Do Not Call', updated_at = ? WHERE phone_norm = ? AND status NOT IN ('Closed Won', 'Do Not Call')").bind(now(), pn).run();
    return json({ ok: true });
  }
  if (at(/^\/dnc\/(\d{10})$/) && m === 'DELETE') {
    needAdmin();
    const gone = await env.DB.prepare('DELETE FROM dnc WHERE phone_norm = ?').bind(p[1]).run();
    if (gone.meta?.changes) await log('dnc_removed', p[1], null);
    return json({ ok: true });
  }

  // ---------- calendar ----------
  if (path === '/availability' && m === 'GET') {
    return json({ ok: true, timezone: MEETINGS.timezone, availability: (await env.DB.prepare('SELECT a.*, u.name FROM availability a JOIN users u ON u.id = a.user_id WHERE u.active = 1 ORDER BY a.user_id, a.weekday, a.start_min').all()).results });
  }
  if (path === '/availability' && m === 'PUT') {
    needAdmin();
    const b = await readJson(req);
    const blocks = Array.isArray(b.blocks) ? b.blocks.slice(0, 60) : [];
    for (const x of blocks) if (!(int(x.weekday) >= 0 && int(x.weekday) <= 6 && int(x.start) >= 0 && int(x.end) <= 1440 && int(x.start) < int(x.end))) throw new HttpError(400, 'Each block needs a weekday and a start before its end.');
    await env.DB.batch([env.DB.prepare('DELETE FROM availability WHERE user_id = ?').bind(me.id),
      ...blocks.map((x) => env.DB.prepare('INSERT INTO availability (user_id, weekday, start_min, end_min) VALUES (?, ?, ?, ?)').bind(me.id, int(x.weekday), int(x.start), int(x.end)))]);
    await log('availability_saved', me.name, `${blocks.length} weekly time block${blocks.length === 1 ? '' : 's'}`);
    return json({ ok: true });
  }
  // ?view=callers: owners see the times callers and the website can book (their saved hours, the minimum notice)
  if (path === '/slots' && m === 'GET') {
    const asOwner = admin && url.searchParams.get('view') !== 'callers';
    return json({ ok: true, timezone: MEETINGS.timezone, owner: asOwner, slots: await slots(env, { owner: asOwner }) });
  }
  if (path === '/meetings' && m === 'GET') {
    const from = int(url.searchParams.get('from')) || now() - 7 * 86400e3;
    const { results } = await env.DB.prepare(`SELECT mt.*, l.business, l.phone, l.city, l.state, l.audit_token, u.name AS booked_by_name FROM meetings mt JOIN leads l ON l.id = mt.lead_id
      LEFT JOIN users u ON u.id = mt.booked_by WHERE mt.starts_at >= ? ${admin ? '' : 'AND mt.booked_by = ?'} ORDER BY mt.starts_at LIMIT 300`).bind(...(admin ? [from] : [from, me.id])).all();
    return json({ ok: true, meetings: results });
  }
  // owners: calls nobody marked, and the notes to send after a meeting that did not close (followups.js)
  if (path === '/followups' && m === 'GET') { needAdmin(); return json({ ok: true, ...(await followUps(env, { base: siteUrl(env, req) })) }); }
  if (at(/^\/meetings\/(\d+)\/followup$/) && m === 'POST') { needAdmin(); return json({ ok: true, ...(await saveFollowUp(req, env, int(p[1]), log)) }); }
  if (path === '/meetings' && m === 'POST') return bookMeeting(req, env, ctx, me);
  // ---------- Google Calendar (owners): each booked meeting gets its own Google event + Meet link on info@ ----------
  if (path === '/google' && m === 'GET') { needAdmin(); return json({ ok: true, google: await googleStatus(env), redirectUri: `${siteUrl(env, req)}/api/cc/google/callback` }); }
  if (path === '/google/connect' && m === 'POST') { needAdmin(); return json({ ok: true, url: await googleConnectUrl(env, me, siteUrl(env, req)) }); }
  if (path === '/google' && m === 'DELETE') { needAdmin(); await googleDisconnect(env); await log('google_disconnected', 'Google Calendar', null); return json({ ok: true }); }
  if (at(/^\/meetings\/(\d+)$/) && m === 'PATCH') {
    needAdmin();
    const b = await readJson(req);
    if (!['held', 'no_show', 'canceled', 'booked'].includes(b.status)) throw new HttpError(400, 'Unknown meeting status.');
    const mt = await env.DB.prepare('SELECT * FROM meetings WHERE id = ?').bind(int(p[1])).first();
    if (!mt) throw new HttpError(404, 'Meeting not found.');
    await env.DB.prepare('UPDATE meetings SET status = ? WHERE id = ?').bind(b.status, mt.id).run();
    // a canceled meeting's own Google event (and Meet link) is removed from the info@ calendar, quietly
    if (b.status === 'canceled' && mt.google_event_id && (await deleteMeetEvent(env, mt.google_event_id))) await env.DB.prepare('UPDATE meetings SET google_event_id = NULL WHERE id = ?').bind(mt.id).run();
    if (b.status !== mt.status) await log('meeting_status', (await env.DB.prepare('SELECT business FROM leads WHERE id = ?').bind(mt.lead_id).first('business')) || `meeting ${mt.id}`, `${mt.status} to ${b.status}`);
    const leadStatus = { held: 'Meeting Held', no_show: 'Callback', canceled: 'Callback', booked: 'Meeting Booked' }[b.status];
    await env.DB.prepare("UPDATE leads SET status = ?, callback_at = CASE WHEN ? = 'Callback' THEN ? ELSE callback_at END, updated_at = ? WHERE id = ? AND status NOT IN ('Closed Won')")
      .bind(leadStatus, leadStatus, now(), now(), mt.lead_id).run();
    return json({ ok: true });
  }

  // ---------- leaderboard (callers and owners; never commission or earnings) ----------
  if (path === '/board' && m === 'GET') return json({ ok: true, ...(await boardData(env, me, { period: url.searchParams.get('period') || undefined, ago: url.searchParams.get('ago') })) });

  // ---------- stats ----------
  if (path === '/stats' && m === 'GET') {
    const weeksBack = Math.min(12, Math.max(0, int(url.searchParams.get('weeksAgo') || 0) || 0));
    const thisWeek = weekStart(now());
    const from = weekStart(thisWeek - weeksBack * 7 * 86400e3 + 3600e3), to = weeksBack ? weekStart(from + 8 * 86400e3) : now() + 1;
    const since = Math.min(from, now() - 400 * 86400e3);
    const [users, calls, meetings, deals] = await Promise.all([
      env.DB.prepare('SELECT id, name, role, daily_goal FROM users WHERE active = 1').all(),
      env.DB.prepare('SELECT user_id, created_at, conversation FROM calls WHERE created_at >= ?').bind(since).all(),
      env.DB.prepare('SELECT booked_by, starts_at, status, created_at FROM meetings WHERE created_at >= ? OR starts_at >= ?').bind(since, since).all(),
      env.DB.prepare('SELECT caller_id, amount_cents, closed_at FROM deals WHERE closed_at >= ?').bind(since).all(),
    ]);
    const board = leaderboard({ users: users.results, calls: calls.results, meetings: meetings.results, deals: deals.results, from, to, includeRevenue: admin });
    const mine = board.rows.find((r) => r.userId === me.id) || null;
    // callers see only their own numbers, never another caller's (Tristan, 2026-12-14)
    if (!admin) return json({ ok: true, from, to, weeksAgo: weeksBack, rows: mine ? [mine] : [], top: null, me: mine, goals: CALLER_GOALS });
    return json({ ok: true, from, to, weeksAgo: weeksBack, rows: board.rows, top: board.top, me: mine, goals: CALLER_GOALS, ...(admin ? { revenueCents: board.rows.reduce((s, r) => s + (r.revenueCents || 0), 0) } : {}) });
  }

  // ---------- admin: deals and payouts ----------
  if (path === '/deals' && m === 'POST') {
    needAdmin();
    const b = await readJson(req);
    const lead = await getLead(env, int(b.leadId));
    const pkg = PACKAGES.find((x) => x.id === b.package);
    if (!pkg) throw new HttpError(400, 'Choose the package the client bought.');
    const cents = (v, dflt) => (v === undefined || v === null || v === '' ? dflt * 100 : Math.round(Number(v) * 100));
    const setupCents = cents(b.setup, pkg.setup), fullCents = cents(b.monthly, monthlyNow(pkg));
    // paying ahead: b.monthly is the price before the discount, and what is saved is the price after it
    const payMonths = b.payMonths == null || b.payMonths === '' ? 1 : int(b.payMonths);
    if (payMonths !== 1 && !PAY_AHEAD.months.includes(payMonths)) throw new HttpError(400, 'Choose how the client pays.');
    if (payMonths !== 1 && !payAheadOn()) throw new HttpError(400, 'Paying ahead starts on February 1, 2027, when the New Year rate ends.');
    const monthlyCents = payMonths === 1 ? fullCents : Math.round((fullCents * (100 - PAY_AHEAD.pct)) / 100);
    if (!(setupCents >= 0 && setupCents < 10_000_000) || !(monthlyCents >= 0 && monthlyCents < 10_000_000) || setupCents + monthlyCents === 0) throw new HttpError(400, 'Enter the setup fee and the monthly price in dollars.');
    if (int(b.meetingId) && await env.DB.prepare('SELECT id FROM deals WHERE meeting_id = ?').bind(int(b.meetingId)).first('id')) throw new HttpError(409, 'A deal is already recorded for this meeting. See Payouts.');
    const callerId = int(b.callerId) || (await env.DB.prepare("SELECT booked_by FROM meetings WHERE lead_id = ? AND status != 'canceled' ORDER BY created_at DESC").bind(lead.id).first('booked_by')) || null;
    const caller = callerId ? await env.DB.prepare("SELECT id, name, role FROM users WHERE id = ?").bind(callerId).first() : null;
    const rates = caller && caller.role === 'caller' ? await ratesFor(env, caller.id) : null;
    const rows = rates ? commissionRows({ setupCents, monthlyCents, rates }) : [];
    const months = rates ? rates.months : CALLER_COMMISSION.months;
    const t = now();
    // amount_cents = setup + the first months of the retainer (the contract value commission is paid on)
    const r = await env.DB.prepare('INSERT INTO deals (lead_id, meeting_id, caller_id, auditor_id, package, amount_cents, closed_at, created_by, note) VALUES (?, ?, ?, NULL, ?, ?, ?, ?, ?)')
      .bind(lead.id, int(b.meetingId) || null, caller?.id || null, pkg.id, setupCents + monthlyCents * months, t, me.id, str(b.note, 500) || null).run();
    const dealId = r.meta.last_row_id;
    await env.DB.batch([
      env.DB.prepare('INSERT INTO deal_terms (deal_id, setup_cents, monthly_cents, pay_months) VALUES (?, ?, ?, ?)').bind(dealId, setupCents, monthlyCents, payMonths),
      ...rows.map((x) => env.DB.prepare('INSERT INTO commissions (deal_id, user_id, month, pct, base_cents, amount_cents, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)').bind(dealId, caller.id, x.month, x.pct, x.baseCents, x.amountCents, t)),
      env.DB.prepare("UPDATE leads SET status = 'Closed Won', updated_at = ? WHERE id = ?").bind(t, lead.id),
    ]);
    await log('deal_recorded', lead.business, `${pkg.name}: $${setupCents / 100} setup + $${monthlyCents / 100}/mo${payMonths > 1 ? `, paid ${payMonths} months at a time` : ''}${caller ? `, caller ${caller.name}` : ''}`);
    return json({ ok: true, dealId, caller: caller ? caller.name : null, rates, commissions: rows.map((x) => ({ ...x, label: commissionLabel(x.month) })) });
  }
  // A caller's own commission: rate and every commission row that is theirs. Never other callers', never deal totals,
  // and never whether their rate is the default or their own (that would hint others are paid differently).
  if (path === '/my/commission' && m === 'GET') {
    const rates = ownRates(await ratesFor(env, me.id));
    await ensureStripeSchema(env);
    // ended: the client cancelled their monthly plan, so months they never pay are not owed to the caller (Tristan, Dec 15 2026)
    const rows = (await env.DB.prepare(`SELECT x.id, x.deal_id, x.month, x.pct, x.amount_cents, x.client_paid_at, x.paid_at, l.business, d.package, d.closed_at, p.canceled_at
      FROM commissions x JOIN deals d ON d.id = x.deal_id JOIN leads l ON l.id = d.lead_id LEFT JOIN deal_payments p ON p.deal_id = x.deal_id WHERE x.user_id = ? ORDER BY d.closed_at DESC, x.month`).bind(me.id).all()).results;
    return json({ ok: true, rates, commissions: rows.map(({ canceled_at, ...x }) => ({ ...x, ended: !!canceled_at && !x.client_paid_at, label: commissionLabel(x.month) })) });
  }
  if (path === '/payouts' && m === 'GET') {
    needAdmin();
    const deals = (await env.DB.prepare(`SELECT d.id, d.package, d.amount_cents, d.closed_at, l.business, c.name AS caller_name, t.setup_cents, t.monthly_cents, t.pay_months FROM deals d JOIN leads l ON l.id = d.lead_id
      LEFT JOIN users c ON c.id = d.caller_id LEFT JOIN deal_terms t ON t.deal_id = d.id ORDER BY d.closed_at DESC LIMIT 500`).all()).results;
    const rows = (await env.DB.prepare('SELECT x.*, u.name AS user_name FROM commissions x LEFT JOIN users u ON u.id = x.user_id ORDER BY x.deal_id DESC, x.month').all()).results;
    await ensureStripeSchema(env);
    const pays = (await env.DB.prepare('SELECT p.deal_id, p.url, p.subscription_id, p.customer_email, p.billing, p.billing_started_at, p.agreement_version, p.terms_accepted_at, p.client_legal_name, (SELECT COUNT(*) FROM stripe_invoices i WHERE i.deal_id = p.deal_id) AS paid_invoices FROM deal_payments p').all()).results;
    for (const d of deals) d.payment = pays.find((x) => x.deal_id === d.id) || null;
    return json({ ok: true, stripe: stripeConfigured(env), defaults: DEFAULT_RATES, deals: deals.map((d) => ({ ...d, commissions: rows.filter((x) => x.deal_id === d.id).map((x) => ({ ...x, label: commissionLabel(x.month) })) })) });
  }
  // owners: a Stripe payment link for one closed deal (setup fee once + monthly subscription)
  if (at(/^\/deals\/(\d+)\/payment-link$/) && m === 'POST') {
    needAdmin();
    const deal = await env.DB.prepare('SELECT d.id, d.package, d.closed_at, l.business FROM deals d JOIN leads l ON l.id = d.lead_id WHERE d.id = ?').bind(int(p[1])).first();
    if (!deal) throw new HttpError(404, 'Deal not found.');
    const terms = await env.DB.prepare('SELECT setup_cents, monthly_cents, pay_months FROM deal_terms WHERE deal_id = ?').bind(deal.id).first();
    deal.package_name = PACKAGES.find((x) => x.id === deal.package)?.name || null;
    const link = await createPaymentLink(env, { deal, terms, siteUrl: siteUrl(env, req), userId: me.id }, deps.fetch || fetch);
    await log('stripe_link', deal.business, null);
    return json({ ok: true, url: link.url });
  }
  // owners: start the monthly subscription once the work is delivered (charges month 1 today; never starts on its own)
  if (at(/^\/deals\/(\d+)\/start-billing$/) && m === 'POST') {
    needAdmin();
    const deal = await env.DB.prepare('SELECT d.id, l.business FROM deals d JOIN leads l ON l.id = d.lead_id WHERE d.id = ?').bind(int(p[1])).first();
    if (!deal) throw new HttpError(404, 'Deal not found.');
    const t = await startBilling(env, { dealId: deal.id, userId: me.id }, deps.fetch || fetch);
    const ahead = (await env.DB.prepare('SELECT pay_months FROM deal_terms WHERE deal_id = ?').bind(deal.id).first('pay_months')) || 1;
    await log('billing_started', deal.business, null);
    return json({ ok: true, startedAt: t, message: ahead > 1 ? `Billing started for ${deal.business}. Stripe charges the first ${ahead} months today and then every ${ahead} months from today.` : `Monthly billing started for ${deal.business}. Stripe charges month 1 today and then every month from today.` });
  }
  // owners: delete a deal recorded by mistake (or a test deal). Removes its commission rows, terms and Stripe
  // records, turns its Stripe payment link off, and puts the lead back to Meeting Held. Typed business name confirms.
  if (at(/^\/deals\/(\d+)$/) && m === 'DELETE') {
    needAdmin();
    const deal = await env.DB.prepare('SELECT d.id, d.lead_id, l.business FROM deals d JOIN leads l ON l.id = d.lead_id WHERE d.id = ?').bind(int(p[1])).first();
    if (!deal) throw new HttpError(404, 'Deal not found.');
    const b = await readJson(req);
    if (str(b.confirmName, 200).trim().toLowerCase() !== String(deal.business).trim().toLowerCase()) throw new HttpError(400, `To confirm, type the business name exactly as shown: ${deal.business}`);
    const paidOut = await env.DB.prepare('SELECT COUNT(*) n FROM commissions WHERE deal_id = ? AND paid_at IS NOT NULL').bind(deal.id).first('n');
    if (paidOut) throw new HttpError(409, 'A commission on this deal was already paid to the caller. Undo that payment first.');
    await ensureStripeSchema(env);
    const pay = await env.DB.prepare('SELECT link_id FROM deal_payments WHERE deal_id = ?').bind(deal.id).first();
    let linkNote = '';
    if (pay?.link_id) {
      try { await stripeApi(env, `payment_links/${pay.link_id}`, { active: false }, { fetchImpl: deps.fetch || fetch }); linkNote = ' Its Stripe payment link was turned off.'; }
      catch { linkNote = ' Turn its payment link off in Stripe by hand (Payment Links).'; }
    }
    const res = await env.DB.batch([
      env.DB.prepare('DELETE FROM commissions WHERE deal_id = ?').bind(deal.id),
      env.DB.prepare('DELETE FROM deal_terms WHERE deal_id = ?').bind(deal.id),
      env.DB.prepare('DELETE FROM deal_payments WHERE deal_id = ?').bind(deal.id),
      env.DB.prepare('DELETE FROM stripe_invoices WHERE deal_id = ?').bind(deal.id),
      env.DB.prepare('DELETE FROM deals WHERE id = ?').bind(deal.id),
      env.DB.prepare("UPDATE leads SET status = 'Meeting Held', updated_at = ? WHERE id = ? AND status = 'Closed Won' AND NOT EXISTS (SELECT 1 FROM deals WHERE lead_id = ? AND id != ?)").bind(now(), deal.lead_id, deal.lead_id, deal.id),
    ]);
    await log('deal_deleted', deal.business, pay ? 'had a Stripe payment link' : null);
    const reset = res[res.length - 1]?.meta?.changes > 0;
    return json({ ok: true, message: `Deal deleted.${reset ? ` ${deal.business} is back to Meeting Held.` : ''}${linkNote}` });
  }
  if (at(/^\/commissions\/(\d+)$/) && m === 'PATCH') {
    needAdmin();
    const b = await readJson(req);
    const c = await env.DB.prepare('SELECT * FROM commissions WHERE id = ?').bind(int(p[1])).first();
    if (!c) throw new HttpError(404, 'Commission not found.');
    if (typeof b.clientPaid === 'boolean') {
      if (!b.clientPaid && c.paid_at) throw new HttpError(409, 'This commission was already paid to the caller. Undo that first.');
      await env.DB.prepare('UPDATE commissions SET client_paid_at = ? WHERE id = ?').bind(b.clientPaid ? now() : null, c.id).run();
      await log(b.clientPaid ? 'client_paid' : 'client_paid_undone', await commissionName(env, c), null);
    }
    if (typeof b.paid === 'boolean') {
      if (b.paid && !c.client_paid_at && b.clientPaid !== true) throw new HttpError(409, 'Mark the client’s payment as received first.');
      // a W-9 must be on file before the payout that takes a caller to $2,000+ in a year (Owner > Taxes)
      if (b.paid && !c.paid_at) { const why = await payoutProblem(env, c.user_id, c.amount_cents); if (why) throw new HttpError(409, why, { needW9: true }); }
      await env.DB.prepare('UPDATE commissions SET paid_at = ? WHERE id = ?').bind(b.paid ? now() : null, c.id).run();
      await log(b.paid ? 'commission_paid' : 'commission_paid_undone', await commissionName(env, c), `$${(c.amount_cents / 100).toFixed(2)}`);
    }
    return json({ ok: true });
  }

  // ---------- owners: money (revenue, monthly revenue, caller pay, fees, expenses, profit) ----------
  // owners only: preview the weekly numbers email for last week (?week=this for the week so far), and
  // send it by hand (POST, same ?week). Nothing sends it on a timer (Tristan, Dec 19 2026).
  if (path === '/weekly-report' && (m === 'GET' || m === 'POST')) {
    needAdmin();
    const now = url.searchParams.get('week') === 'this' ? weekFrom(Date.now(), 1) : Date.now();
    if (m === 'POST') {
      const r = await sendWeeklyReport(env, now, { siteUrl: siteUrl(env, req) });
      if (!r.sent) throw new HttpError(502, r.error ? `The email did not send: ${r.error}` : 'The email did not send. Is email set up on the server?');
      await log('weekly_report_sent', me.name, r.week);
      return json({ ok: true, message: `Sent the numbers for ${r.week} to the owners.` });
    }
    const d = await weeklyData(env, now);
    return json({ ok: true, ...weeklyEmail(d, siteUrl(env, req)), data: d, sentAt: await weeklySentAt(env, d.from) });
  }
  // owners: the Tax page (src/cc/tax.js)
  if (path === '/tax' || path.startsWith('/tax/')) { needAdmin(); return handleTax(req, env, path, m, me, url, log); }
  // owners: the Future to-do list (src/cc/future.js)
  if (path === '/future' || path.startsWith('/future/')) { needAdmin(); return handleFuture(req, env, path, m, me, log); }
  if (path === '/money' && m === 'GET') { needAdmin(); return json({ ok: true, ...(await moneyData(env, { period: url.searchParams.get('period') || 'month' })) }); }
  if (path === '/expenses' && m === 'POST') {
    needAdmin();
    await ensureMoneySchema(env);
    const b = await readJson(req);
    const label = str(b.label, 120).trim();
    if (!label) throw new HttpError(400, 'Say what the expense is for.');
    const cents = Math.round(Number(b.amount) * 100);
    if (!(cents > 0 && cents < 100_000_000)) throw new HttpError(400, 'Enter the amount in dollars.');
    const spentAt = dayAt(b.date, 'Pick the date it was paid.');
    const category = b.category ? OWNER_MONEY.expenseCategories.find((c) => c === b.category) : null;
    if (b.category && !category) throw new HttpError(400, 'Pick a category from the list.');
    const r = await env.DB.prepare('INSERT INTO expenses (label, amount_cents, monthly, spent_at, category, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)').bind(label, cents, b.monthly ? 1 : 0, spentAt, category, me.id, now()).run();
    await log('expense_added', label, `$${(cents / 100).toFixed(2)}${b.monthly ? ' a month' : ''}`);
    return json({ ok: true, id: r.meta.last_row_id });
  }
  if (at(/^\/expenses\/(\d+)$/) && (m === 'PATCH' || m === 'DELETE')) {
    needAdmin();
    await ensureMoneySchema(env);
    const e = await env.DB.prepare('SELECT * FROM expenses WHERE id = ?').bind(int(p[1])).first();
    if (!e) throw new HttpError(404, 'Expense not found.');
    if (m === 'DELETE') {
      await env.DB.prepare('DELETE FROM expenses WHERE id = ?').bind(e.id).run();
      await log('expense_deleted', e.label, `$${(e.amount_cents / 100).toFixed(2)}${e.monthly ? ' a month' : ''}`);
      return json({ ok: true });
    }
    const b = await readJson(req);
    if (b.stop !== true || !e.monthly || e.ended_at) throw new HttpError(400, 'Only a running monthly expense can be stopped.');
    await env.DB.prepare('UPDATE expenses SET ended_at = ? WHERE id = ?').bind(now(), e.id).run();
    await log('expense_stopped', e.label, 'no more monthly charges');
    return json({ ok: true });
  }

  // owner draws: money an owner takes out of the business. Either owner records one (Tristan keeps the books).
  if (path === '/draws' && m === 'POST') {
    needAdmin();
    await ensureMoneySchema(env);
    const b = await readJson(req);
    const owner = await env.DB.prepare("SELECT id, name FROM users WHERE id = ? AND role = 'admin'").bind(int(b.ownerId)).first();
    if (!owner) throw new HttpError(400, 'Pick which owner took the money.');
    const cents = Math.round(Number(b.amount) * 100);
    if (!(cents > 0 && cents < 100_000_000)) throw new HttpError(400, 'Enter the amount in dollars.');
    const drawnAt = dayAt(b.date, 'Pick the date of the draw.');
    const note = str(b.note, 200).trim() || null;
    const r = await env.DB.prepare('INSERT INTO owner_draws (user_id, amount_cents, drawn_at, note, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?)').bind(owner.id, cents, drawnAt, note, me.id, now()).run();
    await log('draw_added', owner.name, `$${(cents / 100).toFixed(2)}${note ? `: ${note}` : ''}`);
    return json({ ok: true, id: r.meta.last_row_id });
  }
  if (at(/^\/draws\/(\d+)$/) && m === 'DELETE') {
    needAdmin();
    await ensureMoneySchema(env);
    const d = await env.DB.prepare('SELECT d.*, u.name FROM owner_draws d LEFT JOIN users u ON u.id = d.user_id WHERE d.id = ?').bind(int(p[1])).first();
    if (!d) throw new HttpError(404, 'Draw not found.');
    await env.DB.prepare('DELETE FROM owner_draws WHERE id = ?').bind(d.id).run();
    await log('draw_deleted', d.name || 'owner', `$${(d.amount_cents / 100).toFixed(2)}`);
    return json({ ok: true });
  }

  // ---------- admin: team and messages ----------
  if (path === '/users' && m === 'GET') {
    needAdmin(); // callers see no list of the team
    const { results } = await env.DB.prepare(`SELECT u.id, u.name, ${admin ? `u.email, u.active, u.daily_goal, u.payout_key, u.created_at, u.signup_source, u.approved_at, u.deactivated_at, u.nudged_at, u.terms_version, u.terms_at, (u.totp_secret IS NOT NULL) AS two_step, n.niche,
      (SELECT COUNT(*) FROM leads l WHERE l.assigned_to = u.id AND l.status IN ${OPEN}) AS open_leads, (SELECT COUNT(*) FROM calls c WHERE c.user_id = u.id) AS calls, cc.setup_pct, cc.monthly_pct, cc.months AS commission_months,` : ''} u.role
      FROM users u LEFT JOIN caller_niches n ON n.user_id = u.id ${admin ? 'LEFT JOIN caller_commission cc ON cc.user_id = u.id' : ''} ${admin ? '' : 'WHERE u.active = 1'} ORDER BY u.role, u.name`).all();
    // the first-week rule (CALLER_RULES): for each active caller with no calls, how many days since they could start
    for (const u of results) u.idle_days = u.role === 'caller' && u.active && !u.calls ? idleDays(u) : null;
    return json({ ok: true, users: results, rules: { firstCallDays: CALLER_RULES.firstCallDays }, termsVersion: CALLER_TERMS.version });
  }
  // owners: one file with the business records, to keep outside Cloudflare (src/cc/backup.js). No passwords,
  // sessions or sign-in links are in it. Each download is written to the activity log.
  if (path === '/backup' && m === 'GET') {
    needAdmin();
    const out = await buildBackup(env, me);
    const rows = Object.values(out.backup.counts).reduce((a, b) => a + b, 0);
    await log('backup_downloaded', null, `${Object.keys(out.backup.counts).length} tables, ${rows.toLocaleString('en-US')} rows`);
    return json({ ok: true, ...out });
  }
  // owners: save a copy to the info@ Google Drive now (the daily cron does it once a week, drive-backup.js)
  if (path === '/backup/drive' && m === 'POST') {
    needAdmin();
    try { return json({ ok: true, ...(await driveBackup(env, me)) }); }
    catch (e) { if (e instanceof HttpError) throw e; throw new HttpError(502, e.message); }
  }
  // owners: send one caller the "make your first calls" reminder (the first-week rule). Never sent on its own.
  if (at(/^\/users\/(\d+)\/nudge$/) && m === 'POST') {
    needAdmin();
    const u = await env.DB.prepare("SELECT id, name, email, role, active, created_at, approved_at, nudged_at, (SELECT COUNT(*) FROM calls c WHERE c.user_id = users.id) AS calls FROM users WHERE id = ?").bind(int(p[1])).first();
    if (!u) throw new HttpError(404, 'User not found.');
    if (u.role !== 'caller' || !u.active) throw new HttpError(400, 'Reminders go to active callers only.');
    if (u.calls) throw new HttpError(409, `${u.name} has already logged calls.`);
    if (u.nudged_at && u.nudged_at > now() - 86400e3) throw new HttpError(409, `${u.name} was already sent a reminder in the last 24 hours.`);
    if (!emailConfigured(env)) throw new HttpError(503, 'Email is not set up on the server, so the reminder cannot be sent.');
    const days = idleDays(u);
    const sent = await sendEmail(env, { to: u.email, ownersDirect: true, replyTo: BRAND.contactEmail, subject: 'Ready for your first calls?', text: firstCallsEmail(u, days, siteUrl(env, req)) });
    if (!sent.sent) throw new HttpError(502, `The reminder did not send: ${sent.error || 'unknown error'}`);
    await env.DB.prepare('UPDATE users SET nudged_at = ? WHERE id = ?').bind(now(), u.id).run();
    await log('caller_nudged', u.name, `no calls after ${days} day${days === 1 ? '' : 's'}`);
    return json({ ok: true, message: `Reminder sent to ${u.name}.` });
  }
  if (path === '/users' && m === 'POST') {
    needAdmin();
    // Only the person who owns an account sets its password: new people use Create account, an admin approves them.
    throw new HttpError(403, 'New team members use the Create account button on the sign-in page. Approve them here once they have.');
  }
  if (at(/^\/users\/(\d+)\/commission$/) && m === 'PUT') {
    needAdmin();
    const target = await env.DB.prepare('SELECT id, name, role FROM users WHERE id = ?').bind(int(p[1])).first();
    if (!target) throw new HttpError(404, 'User not found.');
    if (target.role !== 'caller') throw new HttpError(403, 'Commission is set for callers only.');
    const b = await readJson(req);
    if (str(b.confirmName, 100).trim().toLowerCase() !== String(target.name).trim().toLowerCase()) throw new HttpError(400, `To confirm, type the name exactly as shown: ${target.name}`);
    if (b.useDefault === true) {
      await env.DB.prepare('DELETE FROM caller_commission WHERE user_id = ?').bind(target.id).run();
      await log('commission_default', target.name, rateLine(DEFAULT_RATES));
      return json({ ok: true, rates: DEFAULT_RATES });
    }
    const r = checkRates(b);
    if (r.error) throw new HttpError(400, r.error);
    await env.DB.prepare('INSERT INTO caller_commission (user_id, setup_pct, monthly_pct, months, updated_by, updated_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(user_id) DO UPDATE SET setup_pct = excluded.setup_pct, monthly_pct = excluded.monthly_pct, months = excluded.months, updated_by = excluded.updated_by, updated_at = excluded.updated_at')
      .bind(target.id, r.setupPct, r.monthlyPct, r.months, me.id, now()).run();
    await log('commission_changed', target.name, rateLine(r));
    return json({ ok: true, rates: { ...r, custom: true } });
  }
  if (at(/^\/users\/(\d+)$/) && m === 'PATCH') {
    needAdmin();
    const id = int(p[1]);
    const b = await readJson(req);
    const target = await env.DB.prepare('SELECT id, name, email, role, active FROM users WHERE id = ?').bind(id).first();
    if (!target) throw new HttpError(404, 'User not found.');
    // Admin accounts are protected from everyone, the other admin included, with one exception
    // (Tristan, Dec 16): the two owners may change each other's niche, and nothing else.
    if (target.role === 'admin' && !(Object.keys(b).length === 1 && b.niche !== undefined)) throw new HttpError(403, 'Owner accounts cannot be changed from the Team page, except their niche. Each owner manages their own password and details.');
    // Account info (password, name, email, role) belongs to the account owner alone.
    if (b.resetPassword !== undefined || b.role !== undefined || b.payoutKey !== undefined || b.name !== undefined || b.email !== undefined) throw new HttpError(403, 'Only the person who owns this account can change its password or account details.');
    const sets = [], args = [];
    if (typeof b.active === 'boolean' && Boolean(target.active) !== b.active) {
      // approve / deactivate: the admin must type the person's name to confirm
      if (str(b.confirmName, 100).trim().toLowerCase() !== String(target.name).trim().toLowerCase()) throw new HttpError(400, `To confirm, type the name exactly as shown: ${target.name}`);
      sets.push('active = ?', 'deactivated_at = ?'); args.push(b.active ? 1 : 0, b.active ? null : now());
      // the first-week rule counts from the newest approval (so someone paused and approved again starts fresh)
      if (b.active) { sets.push('approved_at = ?', 'nudged_at = NULL'); args.push(now()); }
    }
    if (b.dailyGoal !== undefined) { const g = int(b.dailyGoal); if (!(g >= 1 && g <= 500)) throw new HttpError(400, 'Daily goal must be 1 to 500.'); sets.push('daily_goal = ?'); args.push(g); }
    let assigned;
    if (b.niche !== undefined) {
      const u = await env.DB.prepare('SELECT role, active FROM users WHERE id = ?').bind(id).first();
      if (!u) throw new HttpError(404, 'User not found.');
      if (u.role !== 'caller' && u.role !== 'admin' && b.niche) throw new HttpError(400, 'Only callers and owners work a niche.');
      const before = await nicheOf(env, id);
      ({ assigned } = await setNiche(env, id, b.niche === null ? '' : b.niche));
      const after = await nicheOf(env, id);
      if ((before || '') !== (after || '')) await log('niche_changed', target.name, `${before || 'none'} to ${after || 'none'}`);
      if (!sets.length) return json({ ok: true, assigned });
    }
    if (!sets.length) throw new HttpError(400, 'Nothing to change.');
    await env.DB.prepare(`UPDATE users SET ${sets.join(', ')} WHERE id = ?`).bind(...args, id).run();
    if (b.active === false) await env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(id).run();
    if (b.active === false) { await env.DB.prepare('DELETE FROM caller_niches WHERE user_id = ?').bind(id).run(); await releaseLeads(env, id, null); }
    if (typeof b.active === 'boolean' && Boolean(target.active) !== b.active) await log(b.active ? 'account_approved' : 'account_deactivated', target.name, null);
    if (b.active === true && !target.active && target.email) {
      // tell the caller they can start
      const hi = sendEmail(env, { to: target.email, ownersDirect: true, replyTo: BRAND.contactEmail, subject: `Your ${BRAND.division} caller account is ready`, text: approvedEmail(target, siteUrl(env, req)) });
      if (ctx?.waitUntil) ctx.waitUntil(hi); else await hi;
    }
    if (b.dailyGoal !== undefined) await log('goal_changed', target.name, `${int(b.dailyGoal)} calls a day`);
    return json({ ok: true, assigned });
  }
  // Owners set their own niche here; the other owner can also change it from Team
  // (PATCH /users/:id allows a niche-only change on an owner, nothing else).
  // Callers pick their own niche as soon as they are approved, from the open automatic-lead niches,
  // and can switch to any open one whenever they like. They never see who holds a taken niche.
  if (path === '/me/niches' && m === 'GET') {
    const mineNow = await nicheOf(env, me.id);
    return json({ ok: true, niche: mineNow, held: Boolean(mineNow && nicheHold(mineNow)), niches: await nicheChoices(env, me.id), releasable: await releasable(env, me.id), perCaller: LEAD_AUTOFILL.perCaller, cap: CAP() });
  }
  if (path === '/me/niche' && m === 'PUT') {
    const b = await readJson(req);
    const before = await nicheOf(env, me.id);
    let want = str(b.niche || '', 80).trim();
    if (!admin) {
      const pick = autofillNiche(want);
      if (!pick) throw new HttpError(400, 'Pick one of the niches on the list.');
      want = pick.name;
      if (nicheKey(before) === nicheKey(want)) return json({ ok: true, niche: before, assigned: 0, released: 0 });
    }
    const { assigned, released } = await setNiche(env, me.id, want, { quiet: !admin });
    const after = await nicheOf(env, me.id);
    if ((before || '') !== (after || '')) await log('niche_changed', me.name, `${before || 'none'} to ${after || 'none'}`);
    return json({ ok: true, niche: after || null, assigned, released });
  }
  // owners: the loaded businesses that no caller has been given yet
  if (path === '/pool' && m === 'GET') {
    needAdmin();
    return json({ ok: true, ...(await poolList(env, { niche: url.searchParams.get('niche'), q: url.searchParams.get('q'), page: int(url.searchParams.get('page') || 0) || 0 })) });
  }
  if (path === '/niches' && m === 'GET') {
    needAdmin();
    const unowned = (await env.DB.prepare(`SELECT min(trim(industry)) AS industry, COUNT(*) AS n FROM leads
      WHERE assigned_to IS NULL AND status IN ${OPEN} GROUP BY lower(trim(coalesce(industry, ''))) ORDER BY n DESC LIMIT 60`).all()).results;
    const industries = (await env.DB.prepare('SELECT DISTINCT trim(industry) AS industry FROM leads WHERE industry IS NOT NULL AND trim(industry) <> \'\' ORDER BY 1 LIMIT 300').all()).results.map((r) => r.industry);
    return json({ ok: true, unowned, industries, autofill: await poolSummary(env) });
  }
  if (path === '/activity' && m === 'GET') {
    needAdmin();
    const before = int(url.searchParams.get('before')) || now() + 1;
    const { results } = await env.DB.prepare(`SELECT a.id, a.action, a.target, a.detail, a.created_at, u.name AS who FROM activity_log a LEFT JOIN users u ON u.id = a.user_id
      WHERE a.created_at < ? ORDER BY a.created_at DESC, a.id DESC LIMIT 200`).bind(before).all();
    return json({ ok: true, activity: results });
  }
  if (path === '/messages' && m === 'GET') { needAdmin(); return json({ ok: true, messages: (await env.DB.prepare('SELECT * FROM contact_messages ORDER BY created_at DESC LIMIT 200').all()).results }); }
  if (at(/^\/messages\/(\d+)$/) && m === 'PATCH') { needAdmin(); const b = await readJson(req); await env.DB.prepare('UPDATE contact_messages SET handled = ? WHERE id = ?').bind(b.handled ? 1 : 0, int(p[1])).run(); return json({ ok: true }); }

  throw new HttpError(404, 'Not found.');
}

async function getLead(env, id) {
  if (!Number.isFinite(id)) throw new HttpError(400, 'Bad lead id.');
  const l = await env.DB.prepare('SELECT * FROM leads WHERE id = ?').bind(id).first();
  if (!l) throw new HttpError(404, 'Lead not found.');
  return l;
}

// callers only ever reach leads assigned to them; anything else looks like it does not exist
async function getLeadFor(env, me, id) {
  const l = await getLead(env, id);
  if (me.role !== 'admin' && l.assigned_to !== me.id) throw new HttpError(404, 'Lead not found.');
  return l;
}

async function notesFor(env, me, leadId) {
  // Tristan, 2026-12-18: every note goes only to the person who wrote it and the owners (Sam and
  // Tristan). There is no "private" choice any more; old shared notes are hidden from other callers too.
  const { results } = await env.DB.prepare(`SELECT n.id, n.body, n.created_at, n.user_id, u.name AS author, u.email AS author_email FROM notes n LEFT JOIN users u ON u.id = n.user_id
    WHERE n.lead_id = ? AND (n.user_id = ? OR ? = 1) ORDER BY n.created_at DESC`).bind(leadId, me.id, me.role === 'admin' ? 1 : 0).all();
  // owners-only test accounts (LEADERBOARD.hiddenFromCallers) are never named to a caller
  const out = [];
  for (const { author_email, ...n } of results) out.push(me.role !== 'admin' && n.user_id !== me.id && await isHiddenFromCallers(author_email) ? { ...n, author: 'Someone else' } : n);
  return out;
}

// Tristan: 50 at a time. After each logged call the list is topped back up to LEAD_AUTOFILL.perCaller
// uncalled businesses, so it never runs dry and never holds more. Skipped if today's D1 writes are used up.
async function refillForCalls(env, userId) {
  return (await topUpIfPossible(env, userId)).added || 0;
}

// a write that may be skipped: null when today's D1 writes are used up
async function writeIfPossible(fn) {
  try { return await fn(); } catch (e) { if (isWriteLimit(e)) return null; throw e; }
}

// One lead at a time, best first (see src/cc/queue.js). Skipped leads go back to the list.
async function nextLead(env, me, admin, skip) {
  // an owner with a niche calls their own list like a caller; without one they can pick up unassigned leads
  const mineNow = await nicheOf(env, me.id);
  // a niche on hold is not called at all, even the businesses already on the list
  if (mineNow && nicheHold(mineNow)) return { lead: null, message: `${mineNow} is on hold for now, so its businesses are not being called. Pick another niche on the Niche page and its leads show up here.` };
  const ownList = !admin || Boolean(mineNow);
  await topUpIfPossible(env, me.id);
  if (skip) await writeIfPossible(() => env.DB.prepare('UPDATE leads SET locked_by = NULL, locked_until = NULL WHERE id = ? AND locked_by = ?').bind(skip, me.id).run());
  const t = now();
  const { results } = await env.DB.prepare(`SELECT l.*, a.score AS audit_score FROM leads l LEFT JOIN audits a ON a.token = l.audit_token
    WHERE l.status IN ('New', 'No Answer', 'Callback', 'Called')
      AND l.phone_norm IS NOT NULL AND l.phone_norm NOT IN (SELECT phone_norm FROM dnc) AND ${completeLead('l')}
      AND (l.assigned_to = ?1 OR (?6 = 1 AND l.assigned_to IS NULL))
      AND (l.locked_by IS NULL OR l.locked_by = ?1 OR l.locked_until < ?2)
      AND l.id <> ?3
      AND (l.status <> 'Callback' OR l.callback_at <= ?2 + 900000 OR (l.callback_at IS NULL AND (l.last_called_at IS NULL OR l.last_called_at < ?2 - ?7)))
      AND (l.status = 'Callback' OR l.last_called_at IS NULL
           OR (l.status = 'No Answer' AND l.last_called_at < ?2 - ?4) OR (l.status = 'Called' AND l.last_called_at < ?2 - ?5))
    ORDER BY CASE l.status WHEN 'Callback' THEN 0 WHEN 'New' THEN 1 ELSE 2 END, l.callback_at, l.last_called_at, l.id LIMIT 300`)
    .bind(me.id, t, skip, RETRY_MS['No Answer'], RETRY_MS.Called, ownList ? 0 : 1, RETRY_MS.Callback).all();
  // cities where a lead in the same niche got to a meeting or a sale
  const niches = [...new Set(results.map((l) => String(l.industry || '').trim().toLowerCase()))];
  const winCities = new Set();
  if (niches.length) {
    const wins = (await env.DB.prepare(`SELECT city, state FROM leads WHERE status IN ('Meeting Booked', 'Meeting Held', 'Closed Won')
      AND lower(trim(coalesce(industry, ''))) IN (${niches.map(() => '?').join(',')})`).bind(...niches).all()).results;
    for (const w of wins) winCities.add(cityKey(w));
  }
  const ranked = results.map((l) => ({ l, r: scoreLead(l, callingWindow(l.state, l.timezone, t), { now: t, winCities }) }))
    .sort((a, b) => b.r.score - a.r.score || a.l.id - b.l.id);
  for (const { l, r } of ranked) {
    const u = await writeIfPossible(() => env.DB.prepare('UPDATE leads SET locked_by = ?, locked_until = ? WHERE id = ? AND (locked_by IS NULL OR locked_by = ? OR locked_until < ?)')
      .bind(me.id, t + CALLER_GOALS.leadLockMinutes * 60e3, l.id, me.id, t).run());
    // out of writes for today: still show the best lead (it is on this person's own list), unlocked
    if (!u) return { ...(await leadDetail(env, me, l.id)), why: r.why, left: ranked.length - 1, saveWarning: WRITE_LIMIT_MESSAGE };
    if (u.meta.changes === 1) return { ...(await leadDetail(env, me, l.id)), why: r.why, left: ranked.length - 1 };
  }
  if (!admin && !(await nicheOf(env, me.id))) return { lead: null, message: 'You have not picked a niche yet. Pick one on the Niche page and its leads show up here.' };
  return { lead: null, message: admin ? 'No leads are ready to call right now. Check back when callbacks come due.' : 'No leads in your list are ready to call right now. Callbacks come back when they are due, and new businesses in your niche are added every morning.' };
}

async function leadDetail(env, me, id) {
  const l = await getLeadFor(env, me, id);
  const dnc = l.phone_norm ? Boolean(await env.DB.prepare('SELECT 1 FROM dnc WHERE phone_norm = ?').bind(l.phone_norm).first()) : false;
  const calls = (await env.DB.prepare('SELECT c.outcome, c.created_at, c.user_id, u.name FROM calls c LEFT JOIN users u ON u.id = c.user_id WHERE c.lead_id = ? ORDER BY c.created_at DESC LIMIT 50').bind(id).all()).results
    .map(({ user_id, ...c }) => (me.role === 'admin' || user_id === me.id ? c : { ...c, name: 'Someone else' })); // callers never see who else called
  const meetings = (await env.DB.prepare(`SELECT id, starts_at, status, prospect_email, video_link FROM meetings WHERE lead_id = ? ${me.role === 'admin' ? '' : 'AND booked_by = ?'} ORDER BY starts_at DESC`).bind(id, ...(me.role === 'admin' ? [] : [me.id])).all()).results;
  let audit = null;
  if (l.audit_token) {
    const a = await env.DB.prepare('SELECT token, score, created_at, result_json FROM audits WHERE token = ?').bind(l.audit_token).first();
    if (a) audit = { token: a.token, score: a.score, created_at: a.created_at, reportUrl: `/r/${a.token}`, talkingPoints: talkingPoints(JSON.parse(a.result_json)) };
  }
  // no report on the lead yet: show a recent one for the same website (shown only, saved when they run the check)
  if (!audit && l.website) {
    const a = await recentAuditFor(env, l.website);
    if (a) audit = { token: a.token, score: a.score, created_at: a.created_at, reportUrl: `/r/${a.token}`, talkingPoints: talkingPoints(JSON.parse(a.result_json)), reused: true };
  }
  const check = audit || !l.website ? null : checkAccess(me);
  const { locked_by, locked_until, ...lead } = l;
  void locked_by; void locked_until;
  return { lead: { ...lead, phone_display: fmtPhone(l.phone_norm) || l.phone }, dnc, window: callingWindow(l.state, l.timezone), notes: await notesFor(env, me, id), calls, meetings, audit, check };
}

// true, specific things a caller can say, straight from the audit findings
export function talkingPoints(result) {
  return topProblems(result.findings, 3).map((f) => ({ title: f.title, status: f.status, said: f.found }));
}

// owner: true gives Sam and Tristan every 30-minute slot, 24/7, no notice (MEETINGS.ownerBooking).
// Everyone else (callers, the public website) gets the saved hours and the minimum notice (MEETINGS.minNoticeHours).
export async function slots(env, { owner = false } = {}) {
  if (owner) {
    const meetings = (await env.DB.prepare("SELECT starts_at, ends_at, status FROM meetings WHERE status = 'booked' AND starts_at > ?").bind(now() - 86400e3).all()).results;
    const o = MEETINGS.ownerBooking;
    return openSlots({ availability: [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ user_id: 0, weekday, start_min: 0, end_min: 1440 })), admins: [0], meetings, step: o.slotStepMin, noticeMs: o.minNoticeMinutes * 60e3 });
  }
  const admins = (await env.DB.prepare("SELECT id FROM users WHERE role = 'admin' AND active = 1").all()).results.map((r) => r.id);
  const availability = (await env.DB.prepare('SELECT user_id, weekday, start_min, end_min FROM availability').all()).results;
  const meetings = (await env.DB.prepare("SELECT starts_at, ends_at, status FROM meetings WHERE status = 'booked' AND starts_at > ?").bind(now() - 86400e3).all()).results;
  // nobody has saved weekly hours yet: offer the default hours from config.js
  if (!availability.some((a) => admins.includes(a.user_id)) && MEETINGS.defaultHours) {
    const h = MEETINGS.defaultHours;
    return openSlots({ availability: h.weekdays.map((weekday) => ({ user_id: 0, weekday, start_min: h.startMin, end_min: h.endMin })), admins: [0], meetings });
  }
  return openSlots({ availability, admins, meetings });
}

async function bookMeeting(req, env, ctx, me) {
  const b = await readJson(req);
  const lead = await getLeadFor(env, me, int(b.leadId));
  const email = str(b.prospectEmail, 200).toLowerCase();
  const name = readFirstName(b.prospectName, lead.business);
  const role = str(b.contactRole, 60), note = str(b.note, 4000);
  if (!EMAIL_RE.test(email)) throw new HttpError(400, 'Enter the prospect’s email so we can send the video link and report.');
  const brief = readBrief(b.brief);
  readConfirmedLive(b.confirmedLive);
  if (lead.phone_norm && (await env.DB.prepare('SELECT 1 FROM dnc WHERE phone_norm = ?').bind(lead.phone_norm).first())) throw new HttpError(409, 'This number is on the do-not-call list.');
  const start = int(b.startsAt);
  const slot = (await slots(env, { owner: me.role === 'admin' })).find((s) => s.start === start);
  if (!slot) throw new HttpError(409, 'That time is no longer open. Pick another slot.');
  const shared = env.MEETING_VIDEO_URL || MEETINGS.jitsiBase + randomToken(9).replace(/[-_]/g, 'x');
  let video = shared;
  const t = now();
  let meetingId;
  await ensureReminderSchema(env);
  const manageToken = newManageToken();
  try {
    const r = await env.DB.prepare('INSERT INTO meetings (lead_id, booked_by, starts_at, ends_at, prospect_name, prospect_email, video_link, status, created_at, brief, manage_token) VALUES (?, ?, ?, ?, ?, ?, ?, \'booked\', ?, ?, ?)')
      .bind(lead.id, me.id, slot.start, slot.end, name || null, email, video, t, JSON.stringify(brief), manageToken).run();
    meetingId = r.meta.last_row_id;
  } catch { throw new HttpError(409, 'Someone just booked that time. Pick another slot.'); }
  await env.DB.batch([
    env.DB.prepare('INSERT INTO calls (lead_id, user_id, outcome, conversation, created_at) VALUES (?, ?, \'booked\', 1, ?)').bind(lead.id, me.id, t),
    env.DB.prepare("UPDATE leads SET status = 'Meeting Booked', email = COALESCE(email, ?), owner = COALESCE(owner, ?), last_called_at = ?, call_count = call_count + 1, locked_by = NULL, locked_until = NULL, updated_at = ? WHERE id = ?")
      .bind(email, name || null, t, t, lead.id),
    ...(role ? [env.DB.prepare('UPDATE leads SET contact_role = ? WHERE id = ?').bind(role, lead.id)] : []),
    ...(note ? [env.DB.prepare('INSERT INTO notes (lead_id, user_id, body, private, created_at) VALUES (?, ?, ?, ?, ?)').bind(lead.id, me.id, note, 1, t)] : []),
  ]);
  await refillForCalls(env, me.id);
  const base = siteUrl(env, req);
  const report0 = lead.audit_token ? `${base}/r/${lead.audit_token}` : null;
  const room = await meetingRoom(env, { meetingId, start: slot.start, end: slot.end, summary: `AI Visibility walkthrough: ${lead.business}`, description: `15-minute walkthrough with ${BRAND.meetingWith}.${report0 ? `\nReport: ${report0}` : ''}\nBooked by ${me.name}.`, prospect: { email, name } }, shared);
  video = room.video;
  const tz = lead.timezone || MEETINGS.timezone;
  const when = new Intl.DateTimeFormat('en-US', { timeZone: tz, weekday: 'long', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }).format(new Date(slot.start));
  const report = lead.audit_token ? `${base}/r/${lead.audit_token}` : null;
  const text = `Hi${name ? ' ' + name.split(' ')[0] : ''},

Thanks for making time to talk. Your 15-minute AI Visibility walkthrough with ${BRAND.meetingWith} is booked for:

${when}

Join the video call here: ${video}

${report ? `Your free AI Visibility Report for ${lead.business} is here, if you would like to look before we talk:\n${report}\n\n` : ''}On the call we will go through what the report found, what matters most for your business, and what fixing it would involve. There is no obligation, and we will not promise rankings or that any AI tool will name you: results depend on your business and your market.

We will send you a reminder the day before and an hour before the call.

Need a different time? Pick one here: ${manageUrl(base, manageToken)}

${newYearLine() ? `${newYearLine()}\n\n` : ''}${BRAND.division}
${BRAND.company}
${BRAND.contactEmail}`;
  const invite = ics({ uid: `meeting-${meetingId}@gleyde-visibility`, start: slot.start, end: slot.end, summary: `AI Visibility walkthrough: ${lead.business}`, description: `15-minute walkthrough with ${BRAND.meetingWith}.\nVideo: ${video}${report ? `\nReport: ${report}` : ''}`, location: video, prospect: { email, name } });
  const send = async () => {
    const s = await sendEmail(env, {
      to: email, replyTo: BRAND.contactEmail,
      subject: `Your AI Visibility walkthrough: ${when}`,
      text,
      attachments: [{ filename: 'walkthrough.ics', contentType: 'text/calendar; method=REQUEST', content: invite }],
    });
    if (s.sent) await env.DB.prepare('UPDATE meetings SET email_sent = 1 WHERE id = ?').bind(meetingId).run();
    // every booked meeting goes to info@ and both founders (Tristan, 2026-12-15), with the calendar invite
    // with a Google event the team already has it on their calendars, so no second invite is attached
    await sendEmail(env, { to: [...BRAND.meetingTeam, ...BRAND.teamInbox], ownersDirect: true, replyTo: email, subject: `Meeting booked: ${lead.business}, ${when}`, text: `Booked by ${me.name}.\nProspect: ${name || '-'} <${email}>, ${fmtPhone(lead.phone_norm)}\nVideo: ${video}${room.google ? ' (its own Google Meet, on the info@ calendar)' : ` (shared room${room.note ? `: ${room.note}` : ''})`}\nReport: ${report || 'no audit yet'}\nConfirmation email to prospect: ${s.sent ? 'sent' : 'NOT sent (' + s.error + ')'}\n\nCLOSING BRIEF\n${role ? `Role: ${role}\n` : ''}${briefText(brief)}${note ? `\n\nCall notes:\n${note}` : ''}`,
      ...(room.google ? {} : { attachments: [{ filename: 'walkthrough.ics', contentType: 'text/calendar; method=REQUEST', content: invite }] }) });
    return s;
  };
  alertLater(env, ctx, `📅 New meeting booked: **${clean(lead.business)}**${lead.city ? `, ${clean(lead.city)}` : ''}, ${fmtAlertTime(slot.start)}, booked by ${firstName(me.name)}`);
  let emailResult = { sent: false, error: 'email not configured' };
  if (emailConfigured(env)) { if (ctx?.waitUntil) { const pr = send(); ctx.waitUntil(pr); emailResult = { sent: true, pending: true }; } else emailResult = await send(); }
  return json({ ok: true, meetingId, startsAt: slot.start, videoLink: video, when, email: emailResult, confirmationText: text });
}

// Bulk-add leads from CSV text. Not reachable from the website (Tristan removed CSV import on
// 2026-12-12); kept for tests and the demo seed. New leads go to the caller who owns their niche.
export async function importLeads(env, csv) {
  const { leads, errors, missingColumns } = leadsFromCsv(typeof csv === 'string' ? csv : '');
  if (missingColumns.length) return { ok: false, missingColumns };
  let added = 0, dup = 0, dncCount = 0;
  const t = now();
  const stmts = [];
  for (const l of leads) {
    if (await env.DB.prepare('SELECT id FROM leads WHERE phone_norm = ?').bind(l.phone_norm).first()) { dup++; continue; }
    if (await env.DB.prepare('SELECT 1 FROM dnc WHERE phone_norm = ?').bind(l.phone_norm).first()) dncCount++;
    stmts.push(env.DB.prepare(`INSERT INTO leads (created_at, updated_at, source, business, owner, phone, phone_norm, email, website, city, state, timezone, industry, status)
      VALUES (?, ?, 'import', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'New')`).bind(t, t, l.business, l.owner || null, l.phone, l.phone_norm, l.email || null, l.website || null, l.city || null, l.state || null, l.timezone, l.industry || null));
    added++;
  }
  for (let i = 0; i < stmts.length; i += 50) await env.DB.batch(stmts.slice(i, i + 50));
  return { ok: true, added, duplicates: dup, onDncList: dncCount, skipped: errors, assigned: await assignByNiche(env) };
}
