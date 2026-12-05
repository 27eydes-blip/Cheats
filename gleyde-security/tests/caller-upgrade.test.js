/* The call-flow upgrade: pre-call prep, call-time warnings, booking, faster outcomes,
   dial/connect/booking stats, the admin pipeline, the four practice personas and the
   "what to fix" recap. Isolation for the new routes is covered in caller-isolation.test.js. */
import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";
import { callTimeCheck, STATE_NAMES, STATE_ZONES } from "../lib/caller/calltime.js";
import { LEGACY_SCENARIOS, SCENARIOS, cleanScorecard, cleanTranscript, SCORE_SCHEMA } from "../lib/caller/practice.js";
import { bookingEmail, followUpEmail } from "../lib/caller/templates.js";
import { bookingUrl } from "../lib/caller/validate.js";
import { INDUSTRY_SCRIPTS } from "../public/caller/js/script-data.js";
import { ADMIN, addCaller, goodLead, installAccessFetch, makeEnv, resetCallerState, send } from "./helpers/caller.js";
import { healthyApis, installInternet, net, publicSite } from "./helpers/internet.js";

const PAT = "pat@gleyde.test";
const LEE = "lee@gleyde.test";
let env;

beforeEach(async () => {
  resetCallerState();
  installInternet();
  installAccessFetch(globalThis.fetch);
  env = makeEnv();
  await addCaller(env, PAT, "Pat");
  await addCaller(env, LEE, "Lee");
});

/* 2026-12-07 is a Monday; 2026-12-06 a Sunday. Times are UTC. */
const at = (iso) => Date.parse(iso);

describe("Call-time warnings (their local time)", () => {
  test("federal window is 8 am to 9 pm in the business's time zone", () => {
    const ok = callTimeCheck("NY", at("2026-12-07T15:00:00Z")); // 10 am in New York
    assert.equal(ok.ok, true);
    assert.equal(ok.level, "ok");
    assert.match(ok.message, /10 am/);
    const late = callTimeCheck("CA", at("2026-12-08T05:30:00Z")); // 9:30 pm in California
    assert.equal(late.ok, false);
    assert.match(late.message, /Don't call now/);
    const early = callTimeCheck("NY", at("2026-12-07T12:30:00Z")); // 7:30 am
    assert.equal(early.ok, false);
  });
  test("stricter states use their own window", () => {
    const fl = callTimeCheck("FL", at("2026-12-08T01:30:00Z")); // 8:30 pm in Miami
    assert.equal(fl.ok, false);
    assert.match(fl.rule, /Florida/);
    const tx = callTimeCheck("TX", at("2026-12-06T16:30:00Z")); // Sunday 10:30 am in Texas
    assert.equal(tx.ok, false, "Texas Sunday calls start at noon");
    const txWeekday = callTimeCheck("TX", at("2026-12-07T16:30:00Z"));
    assert.equal(txWeekday.ok, true);
  });
  test("near the cut-off, on Sundays and in split-zone states it warns", () => {
    assert.equal(callTimeCheck("NY", at("2026-12-08T01:45:00Z")).level, "warn"); // 8:45 pm
    assert.equal(callTimeCheck("NY", at("2026-12-06T16:00:00Z")).level, "warn"); // Sunday 11 am
    assert.match(callTimeCheck("TN", at("2026-12-07T16:00:00Z")).message, /more than one time zone/);
  });
  test("an unknown state asks for it instead of guessing", () => {
    const u = callTimeCheck(null);
    assert.equal(u.level, "unknown");
    assert.equal(u.ok, null);
    assert.match(u.message, /Add the business's state/);
    assert.equal(callTimeCheck("ZZ").level, "unknown");
  });
  test("every state has a valid time zone and a name", () => {
    for (const [code, zone] of Object.entries(STATE_ZONES)) {
      assert.doesNotThrow(() => new Intl.DateTimeFormat("en-US", { timeZone: zone }), code);
      assert.ok(STATE_NAMES[code], code);
    }
  });
});

describe("Leads: state and audit date", () => {
  test("state is validated and kept; the audit date only sticks to booked leads", async () => {
    const bad = await send(env, "POST", "leads", { email: PAT, body: goodLead({ state: "XX" }) });
    assert.equal(bad.status, 422);
    assert.ok(bad.data.fields.state);
    const a = await send(env, "POST", "leads", { email: PAT, body: goodLead({ state: "mi", booked_for: "2026-12-20" }) });
    assert.equal(a.data.lead.state, "MI");
    assert.equal(a.data.lead.booked_for, null, "not booked, so no audit date");
    const b = await send(env, "POST", "leads", { email: PAT, body: goodLead({ id: a.data.lead.id, outcome: "audit_booked", booked_for: "2026-12-20" }) });
    assert.equal(b.data.lead.booked_for, "2026-12-20");
    assert.equal(b.data.lead.state, "MI", "a re-log without a state keeps the old one");
  });
  test("the one-tap outcome records the audit date and a picked call-back date", async () => {
    const a = await send(env, "POST", "leads", { email: PAT, body: goodLead({ state: "MI" }) });
    const id = a.data.lead.id;
    const bad = await send(env, "POST", `leads/${id}/outcome`, { email: PAT, body: { outcome: "audit_booked", booked_for: "2026-13-40" } });
    assert.equal(bad.status, 422);
    const r = await send(env, "POST", `leads/${id}/outcome`, { email: PAT, body: { outcome: "audit_booked", booked_for: "2026-12-21" } });
    assert.equal(r.status, 200);
    assert.equal((await send(env, "GET", `leads/${id}`, { email: PAT })).data.lead.booked_for, "2026-12-21");
    await send(env, "POST", `leads/${id}/outcome`, { email: PAT, body: { outcome: "interested", follow_up_on: "2026-12-22" } });
    const after = (await send(env, "GET", `leads/${id}`, { email: PAT })).data.lead;
    assert.equal(after.booked_for, null, "no longer booked, so no audit date");
    assert.equal(after.follow_up_on, "2026-12-22");
  });
});

describe("Pre-call prep", () => {
  test("before any check: industry talking points, local time and consent still required", async () => {
    const a = await send(env, "POST", "leads", { email: PAT, body: goodLead({ state: "MI", industry: "legal" }) });
    const p = await send(env, "GET", `prep?lead=${a.data.lead.id}`, { email: PAT });
    assert.equal(p.status, 200);
    assert.equal(p.data.talkingPoints.source, "industry");
    assert.deepEqual(p.data.talkingPoints.points.map((x) => x.say), INDUSTRY_SCRIPTS.legal.points);
    assert.equal(p.data.callTime.state, "MI");
    assert.equal(p.data.doNotCall, false);
    assert.equal(p.data.canCheck, true);
    assert.equal(net.requests.length, 0, "prep never scans or fetches anything");
  });
  test("after an owner-approved check: the three points are the real findings", async () => {
    publicSite("smithrealty.com", { dmarc: null });
    healthyApis();
    const a = await send(env, "POST", "leads", { email: PAT, body: goodLead() });
    const noConsent = await send(env, "POST", "check", { email: PAT, body: { domain: "smithrealty.com", lead_id: a.data.lead.id } });
    assert.equal(noConsent.status, 422, "no check without the owner's yes");
    assert.equal(noConsent.data.code, "consent");
    const chk = await send(env, "POST", "check", { email: PAT, body: { domain: "smithrealty.com", consent: true, lead_id: a.data.lead.id } });
    assert.equal(chk.status, 200);
    const p = await send(env, "GET", `prep?lead=${a.data.lead.id}`, { email: PAT });
    assert.equal(p.data.talkingPoints.source, "check");
    assert.ok(p.data.talkingPoints.points.length >= 1 && p.data.talkingPoints.points.length <= 3);
    assert.deepEqual(p.data.talkingPoints.points.map((x) => x.title), chk.data.result.findings.map((f) => f.title));
  });
  test("a do-not-call lead is flagged and can't be checked", async () => {
    const a = await send(env, "POST", "leads", { email: PAT, body: goodLead({ outcome: "do_not_call" }) });
    const p = await send(env, "GET", `prep?lead=${a.data.lead.id}`, { email: PAT });
    assert.equal(p.data.doNotCall, true);
    assert.equal(p.data.canCheck, false);
  });
  test("bad and unknown ids", async () => {
    assert.equal((await send(env, "GET", "prep", { email: PAT })).status, 400);
    assert.equal((await send(env, "GET", "prep?lead=0", { email: PAT })).status, 400);
    assert.equal((await send(env, "GET", "prep?lead=999", { email: PAT })).status, 404);
  });
});

describe("Queue: call-time info for the next-lead button", () => {
  test("each queued lead carries its local-time verdict", async () => {
    await send(env, "POST", "leads", { email: PAT, body: goodLead({ state: "HI" }) });
    const q = await send(env, "GET", "queue", { email: PAT });
    assert.equal(q.status, 200);
    const item = q.data.queue[0];
    assert.equal(item.state, "HI");
    assert.ok(["ok", "warn"].includes(item.callTime.level));
    assert.equal(typeof item.callTime.ok, "boolean");
  });
});

describe("Booking link and email drafts (drafts only, never sent)", () => {
  test("only https booking links without credentials or odd ports", () => {
    assert.equal(bookingUrl("https://cal.example.com/pat").value, "https://cal.example.com/pat");
    for (const bad of ["http://cal.example.com", "javascript:alert(1)", "https://u:p@x.com", "https://x.com:8443/", "https://x.com/a b", "ftp://x.com", "https://localhost/"]) {
      assert.ok(bookingUrl(bad).error, bad);
    }
    assert.equal(bookingUrl("").value, null);
  });
  test("the profile saves it, and drafts then include a booking email", async () => {
    const bad = await send(env, "POST", "profile", { email: PAT, body: { booking_url: "http://insecure.example.com" } });
    assert.equal(bad.status, 422);
    const ok = await send(env, "POST", "profile", { email: PAT, body: { booking_url: "https://cal.example.com/pat" } });
    assert.equal(ok.status, 200);
    assert.equal(ok.data.profile.booking_url, "https://cal.example.com/pat");
    const a = await send(env, "POST", "leads", { email: PAT, body: goodLead() });
    net.requests.length = 0;
    const t = await send(env, "GET", `templates?lead=${a.data.lead.id}`, { email: PAT });
    assert.deepEqual(t.data.drafts.map((d) => d.id), ["booking", "follow_up", "no_answer"]);
    assert.match(t.data.drafts[0].body, /https:\/\/cal\.example\.com\/pat/);
    assert.equal(net.requests.length, 0, "building drafts sends nothing anywhere");
    // Lee has no booking link, so no booking draft, and never Pat's.
    const b = await send(env, "POST", "leads", { email: LEE, body: goodLead({ phone: "2125550150" }) });
    const lt = await send(env, "GET", `templates?lead=${b.data.lead.id}`, { email: LEE });
    assert.ok(!JSON.stringify(lt.data).includes("cal.example.com/pat"));
  });
  test("booking confirmation names the audit day", () => {
    const e = bookingEmail({ contactName: "Jane Smith", business: "Smith Realty", callerName: "Pat", bookingUrl: "https://x.example", bookedFor: "2026-12-21" });
    assert.match(e.body, /^Hi Jane,/);
    assert.match(e.body, /Monday, December 21/);
    assert.match(followUpEmail({ contactName: null, business: "B", callerName: "Pat" }).body, /reply and say so/);
  });
});

describe("Stats: dials, connects, bookings", () => {
  test("counts and rates come from the caller's own calls", async () => {
    const a = await send(env, "POST", "leads", { email: PAT, body: goodLead({ outcome: "no_answer" }) });
    await send(env, "POST", `leads/${a.data.lead.id}/outcome`, { email: PAT, body: { outcome: "interested" } });
    await send(env, "POST", `leads/${a.data.lead.id}/outcome`, { email: PAT, body: { outcome: "audit_booked" } });
    const s = await send(env, "GET", "stats?days=7", { email: PAT });
    assert.deepEqual(s.data.calling, { dials: 3, connects: 2, bookings: 1, connectRate: 67, bookingRate: 50 });
    const lee = await send(env, "GET", "stats", { email: LEE });
    assert.deepEqual(lee.data.calling, { dials: 0, connects: 0, bookings: 0, connectRate: null, bookingRate: null });
  });
});

describe("Admin pipeline", () => {
  test("stages and 7-day activity per caller; admins only", async () => {
    await send(env, "POST", "leads", { email: PAT, body: goodLead({ outcome: "interested" }) });
    await send(env, "POST", "leads", { email: LEE, body: goodLead({ phone: "2125550150", outcome: "audit_booked", booked_for: "2099-01-05" }) });
    assert.equal((await send(env, "GET", "admin/pipeline", { email: PAT })).status, 403);
    const r = await send(env, "GET", "admin/pipeline", { email: ADMIN });
    assert.equal(r.status, 200);
    const stage = Object.fromEntries(r.data.stages.map((x) => [x.id, x.count]));
    assert.equal(stage.interested, 1);
    assert.equal(stage.audit_booked, 1);
    assert.equal(r.data.upcomingAudits, 1);
    assert.equal(r.data.days.length, 7);
    const pat = r.data.callers.find((c) => c.name === "Pat");
    assert.equal(pat.stages.interested, 1);
    assert.equal(pat.days.at(-1).dials, 1);
  });
});

describe("Practice: four personas and a 'what to fix' recap", () => {
  test("exactly the four personas asked for", () => {
    assert.deepEqual(Object.values(SCENARIOS).map((s) => s.label), ["Busy owner", "Skeptic", "Price shopper", "Gatekeeper"]);
    for (const s of Object.values(SCENARIOS)) {
      assert.ok(s.blurb && s.persona);
      assert.ok(!/\b(hacked|breach)/i.test(s.blurb));
    }
  });
  test("old scenario ids still have readable labels but can't start a new call", () => {
    assert.equal(LEGACY_SCENARIOS["busy-realtor"], "Busy real estate broker");
    assert.ok(cleanTranscript({ scenario: "busy-realtor", history: [] }).error);
    assert.equal(cleanTranscript({ scenario: "gatekeeper", history: [] }).scenario, "gatekeeper");
  });
  test("the scorecard requires and keeps the 'fix' line, cleaned and capped", () => {
    assert.ok(SCORE_SCHEMA.required.includes("fix"));
    const card = cleanScorecard({
      scores: { opening: 7, permission: 9, honesty: 10, objections: 6, next_step: 5 },
      summary: "Good.", fix: `Ask for a specific day. Email me at pat@x.com ${"x".repeat(400)}`, tips: [], strong_version: [],
    });
    assert.ok(card.fix.startsWith("Ask for a specific day."));
    assert.ok(!card.fix.includes("pat@x.com"), "redacted");
    assert.ok(card.fix.length <= 200);
  });
  test("practice info lists the personas with their blurbs", async () => {
    const r = await send(env, "GET", "practice", { email: PAT });
    assert.deepEqual(r.data.scenarios.map((s) => s.id), ["busy-owner", "skeptic", "price-shopper", "gatekeeper"]);
    assert.ok(r.data.scenarios.every((s) => s.blurb));
  });
});
