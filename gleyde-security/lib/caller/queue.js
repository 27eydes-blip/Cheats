/* "Next best call": orders one caller's own leads. Pure function, no I/O, so it is easy to
   test and to explain. Every point comes with a plain reason shown to the caller.

   Signals, all from this caller's own data:
     - follow-up timing: overdue first, then due today (sooner times first)
     - past interest: a free check done or "interested" beats a cold "no answer"
     - calling windows learned from the caller's own history: the two-hour window of the
       day when they most often reach someone in this lead's industry (or at all)
     - respect: a lead tried many times without an answer sinks, and is dropped after 6;
       anyone called in the last 2 hours waits; "not interested" and booked leads only
       come back if a follow-up date was set; do-not-call never appears (filtered by SQL too). */
import { CONVERSATION_OUTCOMES } from "./validate.js";

const CONV = new Set(CONVERSATION_OUTCOMES);
const MAX_NO_ANSWERS = 6;
const MIN_WINDOW_CALLS = 4;

export const bucketOf = (hour) => hour - (hour % 2); // two-hour windows: 8-10, 10-12, ...

/* history: [{ lead_id, outcome, industry, hour, at }] (this caller's calls, newest first is fine).
   Returns { windows, byLead } used by rankQueue. */
export function learn(history) {
  const windows = new Map(); // "<industry|*>:<bucket>" -> { calls, conv }
  const byLead = new Map(); // lead_id -> { tries, noAnswers, lastAt, convBuckets:Set }
  const bump = (key, conv) => {
    const w = windows.get(key) || { calls: 0, conv: 0 };
    w.calls++;
    if (conv) w.conv++;
    windows.set(key, w);
  };
  for (const c of history) {
    const conv = CONV.has(c.outcome);
    const b = bucketOf(c.hour);
    bump(`*:${b}`, conv);
    bump("*:all", conv);
    if (c.industry) {
      bump(`${c.industry}:${b}`, conv);
      bump(`${c.industry}:all`, conv);
    }
    if (c.lead_id) {
      const l = byLead.get(c.lead_id) || { tries: 0, noAnswers: 0, lastAt: 0, convBuckets: new Set() };
      l.tries++;
      if (c.outcome === "no_answer") l.noAnswers++;
      if (conv) l.convBuckets.add(b);
      l.lastAt = Math.max(l.lastAt, c.at);
      byLead.set(c.lead_id, l);
    }
  }
  return { windows, byLead };
}

const rate = (w) => (w && w.calls >= MIN_WINDOW_CALLS ? w.conv / w.calls : null);

/* The caller's best windows overall (for the "your best hours" line). */
export function bestWindows(windows, n = 2) {
  const out = [];
  for (const [key, w] of windows) {
    const [ind, b] = key.split(":");
    if (ind !== "*" || b === "all" || w.calls < MIN_WINDOW_CALLS) continue;
    out.push({ start: Number(b), rate: w.conv / w.calls, calls: w.calls });
  }
  return out.sort((a, b) => b.rate - a.rate || b.calls - a.calls).slice(0, n);
}

/* How this window compares with the caller's usual rate, for this industry if there's
   enough history, else overall. Returns a small score and a reason. */
function windowSignal(windows, industry, hour) {
  const b = bucketOf(hour);
  for (const ind of industry ? [industry, "*"] : ["*"]) {
    const here = rate(windows.get(`${ind}:${b}`));
    const usual = rate(windows.get(`${ind}:all`));
    if (here === null || usual === null || usual === 0) continue;
    const lift = here / usual;
    if (lift >= 1.25) return { points: Math.min(15, Math.round((lift - 1) * 20)), reason: ind === "*" ? "You usually reach people at this time" : "Good time for this industry, from your calls" };
    if (lift <= 0.6) return { points: -8, reason: null };
    return { points: 0, reason: null };
  }
  return { points: 0, reason: null };
}

const minutesOf = (hhmm) => {
  const [h, m] = String(hhmm).split(":").map(Number);
  return h * 60 + m;
};

/* leads: rows from the leads table (this caller's, live, not on the do-not-call list).
   ctx: { today: "YYYY-MM-DD", nowMs, hour, minutes, learned }. Returns the ordered queue. */
export function rankQueue(leads, ctx) {
  const { today, nowMs, hour, minutes, learned } = ctx;
  const out = [];
  for (const l of leads) {
    if (l.outcome === "do_not_call") continue;
    const reasons = [];
    let score = 0;
    const seen = learned.byLead.get(l.id) || { tries: 0, noAnswers: 0, lastAt: 0, convBuckets: new Set() };
    const due = l.follow_up_on;

    if (due && due > today) continue; // scheduled for later: respect the date that was set
    if (due && due < today) {
      const days = Math.round((Date.parse(`${today}T12:00:00Z`) - Date.parse(`${due}T12:00:00Z`)) / 86400000);
      score += 60 + Math.min(days, 7) * 3;
      reasons.push(`Follow-up overdue by ${days} day${days === 1 ? "" : "s"}`);
    } else if (due === today) {
      score += 50;
      if (l.follow_up_at) {
        const diff = minutesOf(l.follow_up_at) - minutes;
        if (diff <= 30) score += 12; // the promised time has come (or nearly)
        else if (diff > 120) score -= 10; // promised for later today
        reasons.push(`Follow-up due today at ${l.follow_up_at}`);
      } else reasons.push("Follow-up due today");
    } else {
      // No follow-up date: only leads still worth a call.
      if (["not_interested", "audit_booked"].includes(l.outcome)) continue;
    }

    if (l.fresh) {
      // Never called (imported): nearest first, and a lead with a website before one without.
      const miles = Number.isFinite(l.distance_mi) ? l.distance_mi : 60;
      score += 10 - Math.min(20, Math.round(miles / 4));
      reasons.push(l.city ? `New lead · ${l.city}, ${miles} mi` : "New lead");
      if (!l.website) {
        score -= 8;
        reasons.push("No website: nothing to check before the call");
      }
    } else if (l.outcome === "check_run") {
      score += 30;
      reasons.push("Free check done: ready for the next step");
    } else if (l.outcome === "interested") {
      score += 25;
      reasons.push("Was interested");
    } else if (l.outcome === "no_answer") score += 6;

    if (seen.noAnswers >= MAX_NO_ANSWERS && !due) continue; // enough tries: leave them be
    if (seen.noAnswers >= 3) {
      score -= 15;
      reasons.push(`No answer ${seen.noAnswers} times`);
    }
    if (seen.lastAt && nowMs - seen.lastAt < 2 * 3600 * 1000) score -= 40; // called very recently

    if (l.priority === 1) {
      score += 15;
      reasons.push("High priority");
    } else if (l.priority === 3 && !l.fresh) score -= 5; // fresh no-website leads already sank above

    if (seen.convBuckets.has(bucketOf(hour))) {
      score += 10;
      reasons.push("Picked up around this time before");
    }
    const w = windowSignal(learned.windows, l.industry, hour);
    score += w.points;
    if (w.reason) reasons.push(w.reason);

    out.push({ lead: l, score, reasons: reasons.slice(0, 3), recent: Boolean(seen.lastAt && nowMs - seen.lastAt < 2 * 3600 * 1000) });
  }
  return out.sort((a, b) => b.score - a.score || String(a.lead.follow_up_on || "9").localeCompare(String(b.lead.follow_up_on || "9")) || a.lead.updated_at - b.lead.updated_at);
}
