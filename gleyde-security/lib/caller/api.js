/* The caller dashboard API: /api/caller/*. Routed by functions/api/caller/[[path]].js.

   Every request, in order:
     1. per-IP burst limit (memory) before any crypto or database work
     2. identity: Access JWT (or local dev) + caller list  -> 401/403/503, fail closed
     3. per-caller rate limit in D1 (reads, writes and the Security Check separately)
     4. writes only: same origin + X-CSRF-Token + JSON body under a size cap
     5. role check for /admin/*
   Every query is parameterized. Callers only ever see their own leads; the do-not-call
   list and first names on the leaderboard and wins feed are shared. */
import { bodyError, json, readBody, SECURITY_HEADERS } from "../http.js";
import { rateLimitSubject } from "../ip.js";
import { rateLimited } from "../ratelimit.js";
import { INDUSTRIES as SCAN_INDUSTRIES, applyIndustry } from "../scan/advice.js";
import { ScanError, normalizeDomain, runScan } from "../scanner.js";
import { adminEmails, checkWrite, identify, overLimit } from "./auth.js";
import { toCsv } from "./csv.js";
import { formatPhone, normalizePhone } from "./phone.js";
import { findingsForCaller } from "./talking-points.js";
import { afterCheckEmail, bookingEmail, followUpEmail, noAnswerEmail } from "./templates.js";
import { addDays, dayIn, streak, teamZone, weekStart } from "./time.js";
import { INDUSTRIES, OUTCOMES, validId, validateCaller, validateLead } from "./validate.js";
import { CONV_SQL, NOINDEX, audit, fail, goalFor, ok, setting, settingInt, shownName, tooMany } from "./common.js";
import * as acct from "./accounts.js";
import { pipeline, prep } from "./prep.js";
import { MAX_IMPORT_BODY, assignCity, assignLead, cityOwners, commitImport, previewImport, setFit } from "./import.js";
import { STATE_NAMES } from "./calltime.js";

const LIMITS = {
  ip: { max: 600, windowSec: 300 },
  read: { max: 300, windowSec: 300 },
  write: { max: 60, windowSec: 300 },
  check: { max: 20, windowSec: 3600 },
  target: { max: 3, windowSec: 900 }, // fresh checks of one domain, everyone combined
  export: { max: 10, windowSec: 3600 },
  import: { max: 30, windowSec: 3600 },
};
const CHECK_CACHE_MS = 15 * 60 * 1000;
const MAX_BODY = 8 * 1024;
const MAX_PRACTICE_BODY = 24 * 1024; // a practice transcript (20 short lines) travels with each turn
/* Archives leads untouched for longer than the retention period. Runs at most hourly per isolate. */
let lastSweep = 0;
export function _resetSweep() {
  lastSweep = 0;
}
async function retentionSweep(db, now = Date.now()) {
  if (now - lastSweep < 3600_000) return;
  lastSweep = now;
  const months = await setting(db, "retention_months", 12);
  const cutoff = now - months * 30.44 * 86400_000;
  await db.batch([
    db.prepare("UPDATE leads SET archived_at = ? WHERE archived_at IS NULL AND updated_at < ?").bind(now, cutoff),
    db.prepare("DELETE FROM rate_limits WHERE expires_at < ?").bind(now),
  ]);
}

const leadOut = (r) => r && ({
  id: r.id, business: r.business, contact_name: r.contact_name, phone: r.phone, phone_display: formatPhone(r.phone),
  website: r.website, industry: r.industry, grade: r.grade, outcome: r.outcome, notes: r.notes, next_step: r.next_step,
  follow_up_on: r.follow_up_on, follow_up_at: r.follow_up_at, priority: r.priority, created_at: r.created_at,
  state: r.state ?? null, booked_for: r.booked_for ?? null,
  list_name: r.list_name ?? null, niche: r.niche ?? null, address: r.address ?? null, email: r.email ?? null, city: r.city ?? null,
  distance_mi: r.distance_mi ?? null, site_note: r.site_note ?? null, fit: r.fit ?? null, fresh: Boolean(r.fresh),
  updated_at: r.updated_at, archived: Boolean(r.archived_at), ...(r.caller_name !== undefined ? { caller_name: r.caller_name, caller_id: r.caller_id } : {}),
});

/* The lead if this user may see it: their own, or any lead for an admin. */
async function visibleLead(db, user, id) {
  const lead = await db.prepare(
    "SELECT l.*, c.first_name AS caller_name FROM leads l JOIN callers c ON c.id = l.caller_id WHERE l.id = ?",
  ).bind(id).first();
  if (!lead) return null;
  if (user.role !== "admin" && (lead.caller_id !== user.id || lead.archived_at || lead.fit)) return null;
  return lead;
}

/* ----------------------------------------------------------------- handlers */

async function me(env, user) {
  return acct.me(env, user, { outcomes: OUTCOMES, industries: INDUSTRIES, states: STATE_NAMES, today: dayIn(teamZone(env)) });
}

async function today(env, user) {
  const db = env.CALLER_DB;
  const day = dayIn(teamZone(env));
  const week = weekStart(day);
  const mine = await db.prepare(
    `SELECT COUNT(*) AS calls, SUM(CASE WHEN outcome IN (${CONV_SQL}) THEN 1 ELSE 0 END) AS conversations,
            SUM(CASE WHEN outcome = 'audit_booked' THEN 1 ELSE 0 END) AS audits
       FROM calls WHERE caller_id = ? AND day = ?`,
  ).bind(user.id, day).first();
  const checks = await db.prepare("SELECT COUNT(*) AS n FROM checks WHERE caller_id = ? AND day = ?").bind(user.id, day).first();
  const days = await db.prepare(
    `SELECT DISTINCT day FROM calls WHERE caller_id = ? AND day >= ? AND outcome IN (${CONV_SQL})`,
  ).bind(user.id, addDays(day, -400)).all();
  const board = await db.prepare(
    `SELECT c.id, c.first_name, c.display_name,
            SUM(CASE WHEN k.outcome = 'audit_booked' THEN 1 ELSE 0 END) AS audits,
            SUM(CASE WHEN k.outcome IN (${CONV_SQL}) THEN 1 ELSE 0 END) AS conversations
       FROM callers c LEFT JOIN calls k ON k.caller_id = c.id AND k.day >= ?
      WHERE c.active = 1
      GROUP BY c.id ORDER BY audits DESC, conversations DESC, c.first_name ASC LIMIT 10`,
  ).bind(week).all();
  return ok({
    day,
    stats: {
      calls: Number(mine?.calls || 0),
      conversations: Number(mine?.conversations || 0),
      checks: Number(checks?.n || 0),
      audits: Number(mine?.audits || 0),
    },
    goal: (await goalFor(db, await db.prepare("SELECT daily_goal FROM callers WHERE id = ?").bind(user.id).first())).goal,
    streak: streak(days.results.map((r) => r.day), day),
    leaderboard: board.results.map((r, i) => ({
      rank: i + 1, first_name: shownName(r), audits: Number(r.audits || 0), conversations: Number(r.conversations || 0), you: r.id === user.id,
    })),
  });
}

function likePattern(q) {
  return `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}

async function listLeads(env, user, url) {
  const db = env.CALLER_DB;
  const q = String(url.searchParams.get("q") || "").trim().slice(0, 80);
  const where = ["1 = 1"];
  const args = [];
  if (user.role !== "admin" || url.searchParams.get("mine") === "1") {
    where.push("l.caller_id = ?");
    args.push(user.id);
  }
  if (user.role !== "admin" || url.searchParams.get("archived") !== "1") where.push("l.archived_at IS NULL");
  // Callers never see a do-not-call lead again, nor a lead an admin flagged as not a fit.
  if (user.role !== "admin") where.push("l.outcome <> 'do_not_call' AND l.fit IS NULL AND NOT EXISTS (SELECT 1 FROM dnc d WHERE d.phone = l.phone)");
  if (user.role === "admin" && url.searchParams.get("flagged") === "1") where.push("l.fit IS NOT NULL");
  if (q) {
    const digits = q.replace(/\D/g, "");
    where.push("(l.business LIKE ? ESCAPE '\\' OR l.contact_name LIKE ? ESCAPE '\\' OR l.website LIKE ? ESCAPE '\\'" + (digits.length >= 3 ? " OR l.phone LIKE ?" : "") + ")");
    args.push(likePattern(q), likePattern(q), likePattern(q));
    if (digits.length >= 3) args.push(`%${digits}%`);
  }
  const rows = await db.prepare(
    `SELECT l.*, c.first_name AS caller_name FROM leads l JOIN callers c ON c.id = l.caller_id
      WHERE ${where.join(" AND ")} ORDER BY l.updated_at DESC LIMIT 100`,
  ).bind(...args).all();
  return ok({ leads: rows.results.map(leadOut) });
}

async function getLead(env, user, id) {
  const db = env.CALLER_DB;
  const lead = await visibleLead(db, user, id);
  if (!lead) return fail(404, "Lead not found.");
  const calls = await db.prepare("SELECT outcome, duration_sec, created_at FROM calls WHERE lead_id = ? ORDER BY id DESC LIMIT 20").bind(id).all();
  const blocked = await db.prepare("SELECT 1 AS b FROM dnc WHERE phone = ?").bind(lead.phone).first();
  return ok({ lead: leadOut(lead), calls: calls.results, doNotCall: Boolean(blocked) });
}

async function saveLead(env, user, body) {
  const db = env.CALLER_DB;
  const v = validateLead(body);
  if (v.errors) return fail(422, "Please fix the highlighted fields.", { fields: v.errors });
  const lead = v.lead;
  const now = Date.now();
  const day = dayIn(teamZone(env), now);

  const blocked = await db.prepare("SELECT 1 AS b FROM dnc WHERE phone = ?").bind(lead.phone).first();
  if (blocked && lead.outcome !== "do_not_call") {
    return fail(409, "This number is on the do-not-call list. Don't call it, and don't add it as a lead.", { code: "dnc" });
  }

  const wantId = body.id === undefined || body.id === null || body.id === "" ? null : validId(body.id);
  if (body.id !== undefined && body.id !== null && body.id !== "" && !wantId) return fail(400, "Malformed request.");
  let existing = null;
  if (wantId) {
    existing = await visibleLead(db, user, wantId);
    if (!existing) return fail(404, "Lead not found.");
  }
  const samePhone = await db.prepare("SELECT id, caller_id FROM leads WHERE phone = ? AND archived_at IS NULL").bind(lead.phone).first();
  if (samePhone && (!existing || samePhone.id !== existing.id)) {
    if (existing) return fail(409, "Another lead already has this phone number.", { code: "duplicate", fields: { phone: "Another lead already has this number." } });
    if (samePhone.caller_id !== user.id && user.role !== "admin") {
      return fail(409, "A teammate is already working this number, so it isn't yours to call.", { code: "taken" });
    }
    existing = await visibleLead(db, user, samePhone.id); // dedupe: same number -> same lead
  }

  let leadId;
  const fields = [lead.business, lead.contact_name, lead.phone, lead.website, lead.industry, lead.grade, lead.outcome,
    lead.notes, lead.next_step, lead.follow_up_on, lead.follow_up_at, lead.priority, lead.state, lead.booked_for];
  if (existing) {
    leadId = existing.id;
    // Keep earlier notes unless new ones were written (a quick re-log shouldn't wipe them).
    if (lead.notes === null) fields[7] = existing.notes;
    if (lead.grade === null) fields[5] = existing.grade;
    if (lead.state === null && body.state === undefined) fields[12] = existing.state ?? null;
    await db.prepare(
      `UPDATE leads SET business = ?, contact_name = ?, phone = ?, website = ?, industry = ?, grade = ?, outcome = ?,
              notes = ?, next_step = ?, follow_up_on = ?, follow_up_at = ?, priority = ?, state = ?, booked_for = ?, fresh = 0, updated_at = ? WHERE id = ?`,
    ).bind(...fields, now, leadId).run();
  } else {
    const row = await db.prepare(
      `INSERT INTO leads (caller_id, business, contact_name, phone, website, industry, grade, outcome, notes, next_step,
                          follow_up_on, follow_up_at, priority, state, booked_for, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`,
    ).bind(user.id, ...fields, now, now).first();
    leadId = row.id;
  }
  // A call on a lead whose follow-up was due (today or earlier) completes that follow-up.
  const followupDue = existing?.follow_up_on && existing.follow_up_on <= day ? existing.follow_up_on : null;
  const stmts = [
    db.prepare("INSERT INTO calls (caller_id, lead_id, outcome, industry, duration_sec, day, created_at, followup_due) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
      .bind(user.id, leadId, lead.outcome, lead.industry, lead.duration_sec, day, now, followupDue),
  ];
  if (lead.outcome === "do_not_call") {
    stmts.push(db.prepare("INSERT OR IGNORE INTO dnc (phone, added_by, added_at) VALUES (?, ?, ?)").bind(lead.phone, user.id, now));
  }
  await db.batch(stmts);
  const saved = await visibleLead(db, user, leadId);
  return ok({ lead: leadOut(saved), deduped: Boolean(existing && !wantId), redacted: v.redacted, redactedKinds: v.kinds }, existing ? 200 : 201);
}

async function deleteNotes(env, user, id) {
  const db = env.CALLER_DB;
  const lead = await visibleLead(db, user, id);
  if (!lead) return fail(404, "Lead not found.");
  await db.prepare("UPDATE leads SET notes = NULL, updated_at = ? WHERE id = ?").bind(Date.now(), id).run();
  await audit(db, user, "notes_deleted", `lead:${id}`);
  return ok({});
}

async function dncCheck(env, url) {
  const p = normalizePhone(url.searchParams.get("phone") || "");
  if (p.error) return fail(422, p.error, { fields: { phone: p.error } });
  const row = await env.CALLER_DB.prepare("SELECT added_at FROM dnc WHERE phone = ?").bind(p.phone).first();
  return ok({ phone: p.display, blocked: Boolean(row) });
}

async function followups(env, user) {
  const db = env.CALLER_DB;
  const day = dayIn(teamZone(env));
  const rows = await db.prepare(
    `SELECT l.* FROM leads l
      WHERE l.caller_id = ? AND l.archived_at IS NULL AND l.follow_up_on IS NOT NULL AND l.follow_up_on <= ?
        AND l.outcome <> 'do_not_call' AND NOT EXISTS (SELECT 1 FROM dnc d WHERE d.phone = l.phone)
      ORDER BY l.priority ASC, l.follow_up_on ASC, (l.follow_up_at IS NULL) ASC, l.follow_up_at ASC LIMIT 100`,
  ).bind(user.id, day).all();
  const upcoming = await db.prepare(
    "SELECT COUNT(*) AS n FROM leads WHERE caller_id = ? AND archived_at IS NULL AND outcome <> 'do_not_call' AND follow_up_on > ? AND follow_up_on <= ?",
  ).bind(user.id, day, addDays(day, 7)).first();
  return ok({ day, queue: rows.results.map((r) => ({ ...leadOut(r), overdue: r.follow_up_on < day })), upcoming: Number(upcoming?.n || 0) });
}

async function wins(env, user) {
  const rows = await env.CALLER_DB.prepare(
    `SELECT k.id, k.caller_id, k.industry, k.created_at, c.first_name, c.display_name, l.business
       FROM calls k JOIN callers c ON c.id = k.caller_id LEFT JOIN leads l ON l.id = k.lead_id
      WHERE k.outcome = 'audit_booked' ORDER BY k.id DESC LIMIT 30`,
  ).all();
  return ok({
    wins: rows.results.map((r) => ({
      id: r.id, first_name: shownName(r), industry: r.industry ? INDUSTRIES[r.industry] || null : null, at: r.created_at,
      // Business names are only shown to the caller who owns the lead (and admins).
      business: r.caller_id === user.id || user.role === "admin" ? r.business || null : null, you: r.caller_id === user.id,
    })),
  });
}

const SCANNER_INDUSTRY = { realestate: "realestate", lending: "lending", legal: "legal", homeservices: "homeservices", healthcare: "healthcare", retail: "retail" };

async function runCheck(env, user, body, request) {
  const db = env.CALLER_DB;
  if (body.consent !== true) {
    const msg = "Tick the box to confirm the owner said yes to this check.";
    return fail(422, msg, { code: "consent", fields: { consent: msg } });
  }
  const { host, error } = normalizeDomain(body.domain);
  if (error) return fail(422, error, { fields: { domain: error } });
  const industry = typeof body.industry === "string" && Object.hasOwn(SCANNER_INDUSTRY, body.industry) ? SCANNER_INDUSTRY[body.industry] : "";
  let leadId = null;
  if (body.lead_id !== undefined && body.lead_id !== null && body.lead_id !== "") {
    leadId = validId(body.lead_id);
    if (!leadId || !(await visibleLead(db, user, leadId))) return fail(404, "Lead not found.");
  }
  if (await overLimit(db, `check:${user.id}`, LIMITS.check.max, LIMITS.check.windowSec)) return tooMany(LIMITS.check.windowSec);

  const now = Date.now();
  let result = null;
  const cached = await db.prepare("SELECT result_json FROM checks WHERE domain = ? AND created_at > ? ORDER BY id DESC LIMIT 1")
    .bind(host, now - CHECK_CACHE_MS).first();
  if (cached) {
    try {
      result = JSON.parse(cached.result_json);
    } catch {
      result = null;
    }
  }
  if (!result) {
    if (await overLimit(db, `target:${host}`, LIMITS.target.max, LIMITS.target.windowSec)) {
      return fail(429, "That website was checked a few minutes ago. Please try again in 15 minutes.", { code: "target" });
    }
    let report;
    try {
      report = await runScan(host, {
        userAgent: `GleydeSecurityCheck/1.0 (passive; owner-approved; +${new URL(request.url).origin}/security-check)`,
        safeBrowsingKey: env.GOOGLE_SAFE_BROWSING_KEY || "",
      });
    } catch (err) {
      if (err instanceof ScanError) return fail(err.code === "dns" ? 502 : 422, err.message, { fields: { domain: err.message } });
      throw err;
    }
    applyIndustry(report, industry);
    // Store only what the dashboard shows: grade, headline and the top findings.
    result = {
      domain: report.domain, grade: report.grade, score: report.score, headline: report.headline, scannedAt: report.scannedAt,
      summary: report.summary, priorities: report.priorities, industryNote: report.industry?.note || null, disclaimer: report.disclaimer,
    };
  } else if (industry) {
    result = { ...result, industryNote: SCAN_INDUSTRIES[industry].note };
  }

  await db.prepare(
    "INSERT INTO checks (caller_id, lead_id, domain, consent_by, consent_at, grade, score, result_json, day, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
  ).bind(user.id, leadId, host, user.id, now, result.grade, result.score, JSON.stringify(result), dayIn(teamZone(env), now), now).run();
  if (leadId) {
    await db.prepare("UPDATE leads SET grade = ?, website = COALESCE(website, ?), updated_at = ? WHERE id = ?").bind(result.grade, host, now, leadId).run();
  }
  return ok({
    cached: Boolean(cached),
    consent: { by: user.first_name, at: now },
    result: {
      domain: result.domain, grade: result.grade, score: result.score, headline: result.headline, scannedAt: result.scannedAt,
      summary: result.summary, findings: findingsForCaller(result.priorities), industryNote: result.industryNote, disclaimer: result.disclaimer,
    },
  });
}

async function templates(env, user, url) {
  const db = env.CALLER_DB;
  const id = validId(url.searchParams.get("lead"));
  if (!id) return fail(400, "Pick a lead first.");
  const lead = await visibleLead(db, user, id);
  if (!lead) return fail(404, "Lead not found.");
  const check = await db.prepare(
    "SELECT result_json FROM checks WHERE lead_id = ? OR (domain = ? AND caller_id = ?) ORDER BY id DESC LIMIT 1",
  ).bind(id, lead.website || "", user.id).first();
  const drafts = [{ id: "no_answer", label: "After no answer", ...noAnswerEmail({ contactName: lead.contact_name, business: lead.business, callerName: user.first_name }) }];
  drafts.unshift({ id: "follow_up", label: "Follow-up", ...followUpEmail({ contactName: lead.contact_name, business: lead.business, callerName: user.first_name }) });
  const me = await db.prepare("SELECT booking_url FROM callers WHERE id = ?").bind(user.id).first();
  if (me?.booking_url) {
    drafts.unshift({ id: "booking", label: lead.outcome === "audit_booked" ? "Booking confirmation" : "Booking link", ...bookingEmail({
      contactName: lead.contact_name, business: lead.business, callerName: user.first_name, bookingUrl: me.booking_url,
      bookedFor: lead.outcome === "audit_booked" ? lead.booked_for : null,
    }) });
  }
  if (check) {
    const r = JSON.parse(check.result_json);
    drafts.unshift({
      id: "after_check", label: "After a security check",
      ...afterCheckEmail({ contactName: lead.contact_name, business: lead.business, domain: r.domain, grade: r.grade, findings: findingsForCaller(r.priorities), callerName: user.first_name }),
    });
  }
  return ok({ lead: { id: lead.id, business: lead.business }, drafts, hasCheck: Boolean(check) });
}

/* ------------------------------------------------------------------ admin */

async function adminStats(env) {
  const db = env.CALLER_DB;
  const day = dayIn(teamZone(env));
  const week = weekStart(day);
  const month = addDays(day, -29);
  const per = await db.prepare(
    `SELECT c.id, c.first_name, c.display_name, c.email, c.active,
            SUM(CASE WHEN k.day = ?1 THEN 1 ELSE 0 END) AS calls_today,
            SUM(CASE WHEN k.day = ?1 AND k.outcome IN (${CONV_SQL}) THEN 1 ELSE 0 END) AS conv_today,
            SUM(CASE WHEN k.day >= ?2 THEN 1 ELSE 0 END) AS calls_week,
            SUM(CASE WHEN k.day >= ?2 AND k.outcome IN (${CONV_SQL}) THEN 1 ELSE 0 END) AS conv_week,
            SUM(CASE WHEN k.day >= ?2 AND k.outcome = 'audit_booked' THEN 1 ELSE 0 END) AS audits_week,
            SUM(CASE WHEN k.day >= ?3 AND k.outcome = 'audit_booked' THEN 1 ELSE 0 END) AS audits_30d,
            SUM(CASE WHEN k.day >= ?3 THEN 1 ELSE 0 END) AS calls_30d
       FROM callers c LEFT JOIN calls k ON k.caller_id = c.id AND k.day >= ?3
      GROUP BY c.id ORDER BY c.active DESC, audits_week DESC, c.first_name`,
  ).bind(day, week, month).all();
  const checks = await db.prepare("SELECT caller_id, COUNT(*) AS n FROM checks WHERE day >= ? GROUP BY caller_id").bind(week).all();
  const checkMap = new Map(checks.results.map((r) => [r.caller_id, Number(r.n)]));
  const counts = await db.prepare(
    "SELECT (SELECT COUNT(*) FROM leads WHERE archived_at IS NULL) AS leads, (SELECT COUNT(*) FROM leads WHERE archived_at IS NOT NULL) AS archived, (SELECT COUNT(*) FROM dnc) AS dnc",
  ).first();
  const admins = adminEmails(env);
  const callers = per.results.map((r) => ({
    id: r.id, first_name: r.first_name, email: r.email, active: Boolean(r.active), admin: admins.has(r.email),
    today: { calls: Number(r.calls_today || 0), conversations: Number(r.conv_today || 0) },
    week: { calls: Number(r.calls_week || 0), conversations: Number(r.conv_week || 0), audits: Number(r.audits_week || 0), checks: checkMap.get(r.id) || 0 },
    last30: { calls: Number(r.calls_30d || 0), audits: Number(r.audits_30d || 0) },
  }));
  const sum = (k1, k2) => callers.reduce((s, c) => s + c[k1][k2], 0);
  return ok({
    day,
    team: {
      callsToday: sum("today", "calls"), conversationsToday: sum("today", "conversations"),
      callsWeek: sum("week", "calls"), conversationsWeek: sum("week", "conversations"), auditsWeek: sum("week", "audits"), checksWeek: sum("week", "checks"),
      leads: Number(counts?.leads || 0), archived: Number(counts?.archived || 0), dnc: Number(counts?.dnc || 0),
    },
    callers,
    settings: {
      retention_months: await setting(db, "retention_months", 12), daily_goal: await setting(db, "daily_goal", 10),
      goal_min: await setting(db, "goal_min", 3), goal_max: await setting(db, "goal_max", 50),
      commission_cents: await settingInt(db, "commission_cents", 0),
    },
  });
}

async function addCaller(env, user, body) {
  const db = env.CALLER_DB;
  const v = validateCaller(body);
  if (v.errors) return fail(422, "Please fix the highlighted fields.", { fields: v.errors });
  await db.prepare(
    "INSERT INTO callers (email, first_name, active, created_at) VALUES (?, ?, 1, ?) " +
    "ON CONFLICT(email) DO UPDATE SET first_name = excluded.first_name, active = 1, removed_at = NULL",
  ).bind(v.caller.email, v.caller.first_name, Date.now()).run();
  const row = await db.prepare("SELECT id FROM callers WHERE email = ?").bind(v.caller.email).first();
  await audit(db, user, "caller_added", `caller:${row.id}`);
  return ok({ id: row.id }, 201);
}

async function removeCaller(env, user, id) {
  const db = env.CALLER_DB;
  const row = await db.prepare("SELECT id, email FROM callers WHERE id = ?").bind(id).first();
  if (!row) return fail(404, "Caller not found.");
  if (adminEmails(env).has(row.email)) return fail(400, "Admins are set in the CALLER_ADMIN_EMAILS setting and can't be removed here.");
  await db.prepare("UPDATE callers SET active = 0, removed_at = ? WHERE id = ?").bind(Date.now(), id).run();
  await audit(db, user, "caller_removed", `caller:${id}`);
  return ok({});
}

async function deleteLead(env, user, id) {
  const db = env.CALLER_DB;
  const row = await db.prepare("SELECT id FROM leads WHERE id = ?").bind(id).first();
  if (!row) return fail(404, "Lead not found.");
  await db.batch([
    db.prepare("UPDATE calls SET lead_id = NULL WHERE lead_id = ?").bind(id),
    db.prepare("UPDATE checks SET lead_id = NULL WHERE lead_id = ?").bind(id),
    db.prepare("DELETE FROM leads WHERE id = ?").bind(id),
  ]);
  // The do-not-call entry (if any) stays: that list is permanent by design.
  await audit(db, user, "lead_deleted", `lead:${id}`);
  return ok({});
}

const EXPORT_COLUMNS = [
  { key: "id", label: "Lead ID" }, { key: "caller_name", label: "Caller" }, { key: "business", label: "Business" },
  { key: "contact_name", label: "Contact" }, { key: "phone_display", label: "Phone" }, { key: "website", label: "Website" },
  { key: "industry_label", label: "Industry" }, { key: "grade", label: "Grade" }, { key: "outcome_label", label: "Outcome" },
  { key: "next_step", label: "Next step" }, { key: "follow_up_on", label: "Follow-up date" }, { key: "notes", label: "Notes" },
  { key: "created", label: "Created (UTC)" }, { key: "updated", label: "Updated (UTC)" }, { key: "archived", label: "Archived" },
];

async function exportLeads(env, user, body) {
  const db = env.CALLER_DB;
  if (await overLimit(db, `export:${user.id}`, LIMITS.export.max, LIMITS.export.windowSec)) return tooMany(LIMITS.export.windowSec);
  const includeArchived = body.include_archived === true;
  const rows = await db.prepare(
    `SELECT l.*, c.first_name AS caller_name FROM leads l JOIN callers c ON c.id = l.caller_id
      ${includeArchived ? "" : "WHERE l.archived_at IS NULL"} ORDER BY l.id`,
  ).all();
  const data = rows.results.map((r) => ({
    ...r, phone_display: formatPhone(r.phone), industry_label: INDUSTRIES[r.industry] || "", outcome_label: OUTCOMES[r.outcome] || r.outcome,
    created: new Date(r.created_at).toISOString(), updated: new Date(r.updated_at).toISOString(), archived: r.archived_at ? "yes" : "",
  }));
  await audit(db, user, "leads_exported", null, `${data.length} leads${includeArchived ? " incl. archived" : ""}`);
  const name = `gleyde-leads-${dayIn(teamZone(env))}.csv`;
  return new Response(toCsv(EXPORT_COLUMNS, data), {
    status: 200,
    headers: { ...SECURITY_HEADERS, ...NOINDEX, "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${name}"` },
  });
}

async function saveSettings(env, user, body) {
  const db = env.CALLER_DB;
  const errors = {};
  const updates = [];
  if (body.retention_months !== undefined) {
    const n = Number(body.retention_months);
    if (!Number.isInteger(n) || n < 1 || n > 60) errors.retention_months = "Retention must be 1 to 60 months.";
    else updates.push(["retention_months", n]);
  }
  if (body.daily_goal !== undefined) {
    const n = Number(body.daily_goal);
    if (!Number.isInteger(n) || n < 1 || n > 200) errors.daily_goal = "The daily goal must be 1 to 200 conversations.";
    else updates.push(["daily_goal", n]);
  }
  for (const [key, label] of [["goal_min", "The lowest personal goal"], ["goal_max", "The highest personal goal"]]) {
    if (body[key] === undefined) continue;
    const n = Number(body[key]);
    if (!Number.isInteger(n) || n < 1 || n > 200) errors[key] = `${label} must be 1 to 200.`;
    else updates.push([key, n]);
  }
  const lo = updates.find(([k]) => k === "goal_min")?.[1] ?? (await setting(db, "goal_min", 3));
  const hi = updates.find(([k]) => k === "goal_max")?.[1] ?? (await setting(db, "goal_max", 50));
  if (!errors.goal_min && !errors.goal_max && lo > hi) errors.goal_max = "The highest goal can't be below the lowest.";
  if (body.commission_cents !== undefined) {
    const n = Number(body.commission_cents);
    if (!Number.isInteger(n) || n < 0 || n > 100000) errors.commission_cents = "Commission must be $0 to $1,000 per booking.";
    else updates.push(["commission_cents", n]);
  }
  if (Object.keys(errors).length) return fail(422, "Please fix the highlighted fields.", { fields: errors });
  if (!updates.length) return fail(400, "Nothing to change.");
  await db.batch(updates.map(([k, v]) => db.prepare("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").bind(k, String(v))));
  for (const [k, v] of updates) await audit(db, user, "setting_changed", k, String(v));
  lastSweep = 0; // apply a new retention period straight away
  return ok({});
}

async function auditList(env) {
  const rows = await env.CALLER_DB.prepare("SELECT at, actor_email, action, target, detail FROM audit_log ORDER BY id DESC LIMIT 100").all();
  return ok({ entries: rows.results });
}

/* ------------------------------------------------------------------ router */

/* Tests pass a fake model transport here; production leaves it empty. */
let practiceOpts = {};
export function _setPracticeFetch(fetchImpl) {
  practiceOpts = fetchImpl ? { fetchImpl } : {};
}

export async function handleCallerApi(request, env) {
  const url = new URL(request.url);
  const path = url.pathname.replace(/^\/api\/caller\/?/, "").replace(/\/+$/, "");
  const method = request.method.toUpperCase();
  if (!["GET", "POST", "DELETE"].includes(method)) return json({ ok: false, error: "Method not allowed." }, 405, { ...NOINDEX, Allow: "GET, POST, DELETE" });

  const ip = request.headers.get("CF-Connecting-IP") || "";
  if (await rateLimited(env, { name: "caller-ip", subject: rateLimitSubject(ip), ...LIMITS.ip })) return tooMany(LIMITS.ip.windowSec);

  const who = await identify(request, env);
  if (!who.user) return fail(who.status, who.error);
  const user = who.user;
  const db = env.CALLER_DB;

  const write = method !== "GET";
  const lim = write ? LIMITS.write : LIMITS.read;
  if (await overLimit(db, `${write ? "w" : "r"}:${user.id}`, lim.max, lim.windowSec)) return tooMany(lim.windowSec);

  let body = {};
  if (write) {
    const bad = await checkWrite(request, env, user);
    if (bad) return fail(bad.status, bad.error);
    if (method === "POST") {
      const importing = path === "admin/import/preview" || path === "admin/import/commit";
      if (importing && user.role !== "admin") return fail(403, "Only admins can do that."); // before reading a large body
      const r = await readBody(request, { maxBytes: importing ? MAX_IMPORT_BODY : path.startsWith("practice/") ? MAX_PRACTICE_BODY : MAX_BODY });
      if (r.error) return bodyError(r.error);
      body = r.body;
    }
  }

  await retentionSweep(db).catch((err) => console.error("Retention sweep failed", err?.message || err));

  const seg = path ? path.split("/") : [];
  const route = `${method} ${seg.map((s) => (/^\d+$/.test(s) ? ":id" : s)).join("/")}`;
  const id = validId(seg.find((s) => /^\d+$/.test(s)));
  const admin = user.role === "admin";
  if (seg[0] === "admin" && !admin) return fail(403, "Only admins can do that.");

  switch (route) {
    case "GET me": return me(env, user);
    case "GET today": return today(env, user);
    case "GET leads": return listLeads(env, user, url);
    case "POST leads": return saveLead(env, user, body);
    case "GET leads/:id": return id ? getLead(env, user, id) : fail(404, "Not found.");
    case "POST leads/:id/notes-delete": return id ? deleteNotes(env, user, id) : fail(404, "Not found.");
    case "GET dnc/check": return dncCheck(env, url);
    case "GET followups": return followups(env, user);
    case "GET wins": return wins(env, user);
    case "POST check": return runCheck(env, user, body, request);
    case "GET templates": return templates(env, user, url);
    case "GET prep": return prep(env, user, url, visibleLead);
    case "GET admin/stats": return adminStats(env);
    case "GET admin/pipeline": return pipeline(env);
    case "POST admin/callers": return addCaller(env, user, body);
    case "POST admin/callers/:id/remove": return id ? removeCaller(env, user, id) : fail(404, "Not found.");
    case "DELETE admin/leads/:id": return id ? deleteLead(env, user, id) : fail(404, "Not found.");
    case "POST admin/export": return exportLeads(env, user, body);
    case "POST admin/settings": return saveSettings(env, user, body);
    case "GET admin/audit": return auditList(env);
    case "POST admin/import/preview":
    case "POST admin/import/commit":
      if (await overLimit(db, `import:${user.id}`, LIMITS.import.max, LIMITS.import.windowSec)) return tooMany(LIMITS.import.windowSec);
      return route.endsWith("commit") ? commitImport(env, user, body) : previewImport(env, user, body);
    case "GET admin/cities": return cityOwners(env);
    case "POST admin/cities/assign": return assignCity(env, user, body);
    case "POST admin/leads/:id/assign": return id ? assignLead(env, user, id, body) : fail(404, "Not found.");
    case "POST admin/leads/:id/fit": return id ? setFit(env, user, id, body) : fail(404, "Not found.");
    case "GET home": return acct.home(env, user);
    case "GET profile": return acct.getProfile(env, user);
    case "POST profile": return acct.saveProfile(env, user, body);
    case "GET queue": return acct.queue(env, user);
    case "POST leads/:id/outcome": return id ? acct.quickOutcome(env, user, id, body, visibleLead) : fail(404, "Not found.");
    case "GET stats": return acct.stats(env, user, url);
    case "GET recap": return acct.recap(env, user, url);
    case "GET team": return acct.team(env);
    case "GET feed": return acct.feed(env, user);
    case "POST shoutouts": return acct.addShout(env, user, body);
    case "POST shoutouts/:id/remove": return id ? acct.removeShout(env, user, id) : fail(404, "Not found.");
    case "GET practice": return acct.practiceInfo(env, user);
    case "POST practice/turn": return acct.practiceTurn(env, user, body, practiceOpts);
    case "POST practice/score": return acct.practiceScore(env, user, body, practiceOpts);
    case "GET admin/callers/:id": return id ? acct.adminCaller(env, id) : fail(404, "Not found.");
    case "POST admin/callers/:id/active": return id ? acct.setCallerActive(env, user, id, body) : fail(404, "Not found.");
    case "POST admin/callers/:id/complaints": return id ? acct.addComplaint(env, user, id, body) : fail(404, "Not found.");
    case "POST admin/complaints/:id/remove": return id ? acct.removeComplaint(env, user, id) : fail(404, "Not found.");
    default: return fail(404, "Not found.");
  }
}
