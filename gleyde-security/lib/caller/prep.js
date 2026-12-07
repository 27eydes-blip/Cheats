/* Pre-call prep and the admin pipeline.

   Prep never scans anything by itself. It shows what is already known about a lead: the
   do-not-call status, the business's local time, and three plain-English talking points.
   Those come from the lead's last owner-approved Security Check if there is one, otherwise
   from the industry script. Running a check still goes through POST /check, which refuses
   without the "owner said yes" box (consent is recorded with the check). */
import { INDUSTRY_SCRIPTS } from "../../public/caller/js/script-data.js";
import { callTimeCheck } from "./calltime.js";
import { CONV_SQL, fail, ok, shownName } from "./common.js";
import { formatPhone } from "./phone.js";
import { findingsForCaller } from "./talking-points.js";
import { addDays, dayIn, teamZone } from "./time.js";
import { OUTCOMES, validId } from "./validate.js";

const industryKey = (k) => (k && Object.hasOwn(INDUSTRY_SCRIPTS, k) ? k : "other");

export async function prep(env, user, url, visibleLead) {
  const db = env.CALLER_DB;
  const id = validId(url.searchParams.get("lead"));
  if (!id) return fail(400, "Pick a lead first.");
  const lead = await visibleLead(db, user, id);
  if (!lead) return fail(404, "Lead not found.");
  const blocked = await db.prepare("SELECT 1 AS b FROM dnc WHERE phone = ?").bind(lead.phone).first();
  const doNotCall = Boolean(blocked) || lead.outcome === "do_not_call";
  // Only checks tied to this lead, or this caller's own check of the same website.
  const check = await db.prepare(
    "SELECT result_json, created_at FROM checks WHERE lead_id = ? OR (domain = ? AND caller_id = ?) ORDER BY id DESC LIMIT 1",
  ).bind(lead.id, lead.website || "", user.id).first();
  let checked = null;
  if (check) {
    try {
      const r = JSON.parse(check.result_json);
      checked = { domain: r.domain, grade: r.grade, headline: r.headline, at: check.created_at, findings: findingsForCaller(r.priorities) };
    } catch {
      checked = null;
    }
  }
  const ind = industryKey(lead.industry);
  const points = checked?.findings?.length
    ? checked.findings.map((f) => ({ title: f.title, say: f.say, leadsTo: f.leadsTo }))
    : INDUSTRY_SCRIPTS[ind].points.map((say) => ({ title: null, say, leadsTo: null }));
  const calls = await db.prepare("SELECT outcome, created_at FROM calls WHERE lead_id = ? ORDER BY id DESC LIMIT 3").bind(lead.id).all();
  return ok({
    lead: {
      id: lead.id, business: lead.business, contact_name: lead.contact_name, phone: lead.phone, phone_display: formatPhone(lead.phone),
      website: lead.website, industry: lead.industry, state: lead.state ?? null, outcome: lead.outcome, next_step: lead.next_step,
      follow_up_on: lead.follow_up_on, booked_for: lead.booked_for ?? null,
    },
    doNotCall,
    callTime: callTimeCheck(lead.state),
    industry: ind,
    check: checked,
    talkingPoints: { source: checked?.findings?.length ? "check" : "industry", points: points.slice(0, 3) },
    canCheck: !doNotCall && Boolean(lead.website),
    recentCalls: calls.results.map((c) => ({ outcome: OUTCOMES[c.outcome] || c.outcome, at: c.created_at })),
  });
}

/* Pipeline by stage (live leads by their latest outcome) and activity by caller (dials per
   day, last 7 days). Admin only: the router checks the role before calling this. */
export const STAGE_ORDER = ["new", "no_answer", "interested", "check_run", "audit_booked", "not_interested", "do_not_call"];

export async function pipeline(env) {
  const db = env.CALLER_DB;
  const today = dayIn(teamZone(env));
  const from = addDays(today, -6);
  const callers = await db.prepare("SELECT id, first_name, display_name, active FROM callers ORDER BY active DESC, first_name").all();
  const byStage = await db.prepare(
    `SELECT caller_id, CASE WHEN fresh = 1 THEN 'new' ELSE outcome END AS outcome, COUNT(*) AS n
       FROM leads WHERE archived_at IS NULL AND fit IS NULL GROUP BY 1, 2`,
  ).all();
  const due = await db.prepare(
    "SELECT caller_id, COUNT(*) AS n FROM leads WHERE archived_at IS NULL AND outcome <> 'do_not_call' AND follow_up_on IS NOT NULL AND follow_up_on <= ? GROUP BY caller_id",
  ).bind(today).all();
  const upcoming = await db.prepare(
    "SELECT COUNT(*) AS n FROM leads WHERE archived_at IS NULL AND outcome = 'audit_booked' AND booked_for >= ?",
  ).bind(today).first();
  const act = await db.prepare(
    `SELECT caller_id, day, COUNT(*) AS dials, SUM(CASE WHEN outcome IN (${CONV_SQL}) THEN 1 ELSE 0 END) AS connects,
            SUM(CASE WHEN outcome = 'audit_booked' THEN 1 ELSE 0 END) AS bookings
       FROM calls WHERE day >= ? GROUP BY caller_id, day`,
  ).bind(from).all();
  const days = Array.from({ length: 7 }, (_, i) => addDays(from, i));
  const stages = Object.fromEntries(STAGE_ORDER.map((k) => [k, 0]));
  const per = new Map(callers.results.map((c) => [c.id, {
    id: c.id, name: shownName(c), active: Boolean(c.active), stages: Object.fromEntries(STAGE_ORDER.map((k) => [k, 0])),
    due: 0, days: days.map((d) => ({ day: d, dials: 0, connects: 0, bookings: 0 })), week: { dials: 0, connects: 0, bookings: 0 },
  }]));
  for (const r of byStage.results) {
    if (!Object.hasOwn(stages, r.outcome)) continue;
    stages[r.outcome] += Number(r.n);
    const p = per.get(r.caller_id);
    if (p) p.stages[r.outcome] += Number(r.n);
  }
  for (const r of due.results) if (per.get(r.caller_id)) per.get(r.caller_id).due = Number(r.n);
  for (const r of act.results) {
    const p = per.get(r.caller_id);
    const d = p?.days.find((x) => x.day === r.day);
    if (!d) continue;
    for (const k of ["dials", "connects", "bookings"]) {
      d[k] = Number(r[k] || 0);
      p.week[k] += d[k];
    }
  }
  return ok({
    today, days,
    stages: STAGE_ORDER.map((k) => ({ id: k, label: k === "new" ? "New (not called)" : OUTCOMES[k], count: stages[k] })),
    upcomingAudits: Number(upcoming?.n || 0),
    callers: [...per.values()],
  });
}
