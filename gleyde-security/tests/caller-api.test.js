/* Caller dashboard API: behaviour tests through the real handler, a real-schema
   database and real signed Access tokens. */
import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";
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

describe("Who am I", () => {
  test("a caller gets their first name, role and a CSRF token", async () => {
    const r = await send(env, "GET", "me", { email: PAT });
    assert.equal(r.status, 200);
    assert.equal(r.data.user.first_name, "Pat");
    assert.equal(r.data.user.role, "caller");
    assert.match(r.data.csrf, /^[A-Za-z0-9_-]{40,}$/);
    assert.equal(r.headers.get("Cache-Control"), "no-store");
    assert.equal(r.headers.get("X-Robots-Tag"), "noindex, nofollow");
  });
  test("an admin from CALLER_ADMIN_EMAILS is created on first visit", async () => {
    const r = await send(env, "GET", "me", { email: ADMIN });
    assert.equal(r.data.user.role, "admin");
    assert.equal(r.data.user.first_name, "Sammy");
  });
  test("a signed-in email that isn't on the caller list is refused", async () => {
    const r = await send(env, "GET", "me", { email: "stranger@gmail.com" });
    assert.equal(r.status, 403);
  });
});

describe("Lead log", () => {
  test("saves a lead, normalizes the phone and counts the call", async () => {
    const r = await send(env, "POST", "leads", { email: PAT, body: goodLead() });
    assert.equal(r.status, 201);
    assert.equal(r.data.lead.phone, "+15175550142");
    assert.equal(r.data.lead.phone_display, "(517) 555-0142");
    assert.equal(r.data.lead.website, "smithrealty.com");
    const today = await send(env, "GET", "today", { email: PAT });
    assert.deepEqual(today.data.stats, { calls: 1, conversations: 1, checks: 0, audits: 0 });
  });
  test("the same number in another format updates the same lead (dedupe)", async () => {
    const a = await send(env, "POST", "leads", { email: PAT, body: goodLead() });
    const b = await send(env, "POST", "leads", { email: PAT, body: goodLead({ phone: "+1 517.555.0142", outcome: "audit_booked", notes: "" }) });
    assert.equal(b.status, 200);
    assert.equal(b.data.deduped, true);
    assert.equal(b.data.lead.id, a.data.lead.id);
    assert.equal(b.data.lead.notes, "Wants to talk Friday."); // a quick re-log keeps earlier notes
    assert.equal(env.CALLER_DB.rows("SELECT COUNT(*) AS n FROM leads")[0].n, 1);
    assert.equal(env.CALLER_DB.rows("SELECT COUNT(*) AS n FROM calls")[0].n, 2);
  });
  test("a number another caller is working is refused without revealing their lead", async () => {
    await send(env, "POST", "leads", { email: PAT, body: goodLead({ business: "Secret Client LLC" }) });
    const r = await send(env, "POST", "leads", { email: LEE, body: goodLead({ business: "Other" }) });
    assert.equal(r.status, 409);
    assert.equal(r.data.code, "taken");
    assert.ok(!JSON.stringify(r.data).includes("Secret Client"));
  });
  test("secrets in notes are redacted before saving, and the caller is told", async () => {
    const r = await send(env, "POST", "leads", { email: PAT, body: goodLead({ notes: "wifi password is Tr0ub4dor&3, API key " + "AKIA" + "ABCDEFGHIJKLMNOP" }) });
    assert.equal(r.data.redacted, true);
    const stored = env.CALLER_DB.rows("SELECT notes FROM leads")[0].notes;
    assert.ok(!/Tr0ub4dor|AKIA/.test(stored), stored);
  });
  test("field errors come back per field", async () => {
    const r = await send(env, "POST", "leads", { email: PAT, body: { business: "", phone: "12", outcome: "nope" } });
    assert.equal(r.status, 422);
    assert.deepEqual(Object.keys(r.data.fields).sort(), ["business", "outcome", "phone"]);
  });
  test("a caller can delete the notes on their own lead (recorded)", async () => {
    const a = await send(env, "POST", "leads", { email: PAT, body: goodLead() });
    const r = await send(env, "POST", `leads/${a.data.lead.id}/notes-delete`, { email: PAT });
    assert.equal(r.status, 200);
    assert.equal(env.CALLER_DB.rows("SELECT notes FROM leads")[0].notes, null);
    assert.equal(env.CALLER_DB.rows("SELECT action FROM audit_log")[0].action, "notes_deleted");
  });
});

describe("Do not call", () => {
  test("is permanent, shared and blocks every caller", async () => {
    const a = await send(env, "POST", "leads", { email: PAT, body: goodLead({ outcome: "do_not_call", follow_up_on: "2026-12-10" }) });
    assert.equal(a.data.lead.follow_up_on, null);
    const check = await send(env, "GET", `dnc/check?phone=${encodeURIComponent("517-555-0142")}`, { email: LEE });
    assert.equal(check.data.blocked, true);
    // Re-adding it (by anyone, in any format) is refused with a clear warning.
    const again = await send(env, "POST", "leads", { email: PAT, body: goodLead({ phone: "5175550142", outcome: "interested" }) });
    assert.equal(again.status, 409);
    assert.equal(again.data.code, "dnc");
    assert.match(again.data.error, /do-not-call/);
    // Even an admin deleting the lead leaves the number blocked.
    await send(env, "DELETE", `admin/leads/${a.data.lead.id}`, { email: ADMIN });
    assert.equal((await send(env, "GET", "dnc/check?phone=5175550142", { email: PAT })).data.blocked, true);
  });
  test("a clear number reports as not blocked", async () => {
    const r = await send(env, "GET", "dnc/check?phone=2125550100", { email: PAT });
    assert.equal(r.data.blocked, false);
    assert.equal(r.data.phone, "(212) 555-0100");
  });
  test("blocked numbers never appear in the follow-up queue", async () => {
    const env2 = env;
    await send(env2, "POST", "leads", { email: PAT, body: goodLead({ phone: "2125550100", follow_up_on: "2026-01-01" }) });
    env2.CALLER_DB.raw.prepare("INSERT INTO dnc (phone, added_at) VALUES ('+12125550100', 1)").run();
    const r = await send(env2, "GET", "followups", { email: PAT });
    assert.equal(r.data.queue.length, 0);
  });
});

describe("Follow-ups", () => {
  test("today's queue is sorted by priority, then date and time", async () => {
    await send(env, "POST", "leads", { email: PAT, body: goodLead({ business: "Low", phone: "2125550101", priority: 3, follow_up_on: "2026-01-01" }) });
    await send(env, "POST", "leads", { email: PAT, body: goodLead({ business: "High later", phone: "2125550102", priority: 1, follow_up_on: "2026-01-02", follow_up_at: "15:00" }) });
    await send(env, "POST", "leads", { email: PAT, body: goodLead({ business: "High early", phone: "2125550103", priority: 1, follow_up_on: "2026-01-02", follow_up_at: "09:00" }) });
    await send(env, "POST", "leads", { email: PAT, body: goodLead({ business: "Future", phone: "2125550104", follow_up_on: "2099-01-01" }) });
    const r = await send(env, "GET", "followups", { email: PAT });
    assert.deepEqual(r.data.queue.map((l) => l.business), ["High early", "High later", "Low"]);
    assert.ok(r.data.queue.every((l) => l.overdue));
  });
});

describe("Permission gate for the Security Check", () => {
  beforeEach(() => {
    publicSite("smithrealty.com");
    healthyApis();
  });
  test("no tickbox, no check (and nothing is fetched)", async () => {
    for (const consent of [undefined, false, "true", "on", 1, "yes"]) {
      net.requests = [];
      const r = await send(env, "POST", "check", { email: PAT, body: { domain: "smithrealty.com", consent } });
      assert.equal(r.status, 422, String(consent));
      assert.equal(r.data.code, "consent");
      assert.equal(net.requests.length, 0);
    }
    assert.equal(env.CALLER_DB.rows("SELECT COUNT(*) AS n FROM checks")[0].n, 0);
  });
  test("with the tickbox: runs, records who ticked it and when, returns grade + top 3 with talking points", async () => {
    const before = Date.now();
    const r = await send(env, "POST", "check", { email: PAT, body: { domain: "https://SmithRealty.com/", consent: true, industry: "realestate" } });
    assert.equal(r.status, 200, JSON.stringify(r.data));
    assert.match(r.data.result.grade, /^[ABCDF]$/);
    assert.ok(r.data.result.findings.length <= 3);
    for (const f of r.data.result.findings) assert.ok(f.say && f.leadsTo && f.title);
    assert.equal(r.data.consent.by, "Pat");
    const row = env.CALLER_DB.rows("SELECT c.consent_by, c.consent_at, k.email FROM checks c JOIN callers k ON k.id = c.consent_by")[0];
    assert.equal(row.email, PAT);
    assert.ok(row.consent_at >= before);
    assert.ok(net.requests.length > 0);
  });
  test("a recent result is reused instead of re-scanning the business's site", async () => {
    await send(env, "POST", "check", { email: PAT, body: { domain: "smithrealty.com", consent: true } });
    net.requests = [];
    const r = await send(env, "POST", "check", { email: LEE, body: { domain: "smithrealty.com", consent: true } });
    assert.equal(r.data.cached, true);
    assert.equal(net.requests.length, 0);
    assert.equal(env.CALLER_DB.rows("SELECT COUNT(*) AS n FROM checks")[0].n, 2); // each consent is still recorded
  });
  test("private and invalid targets are refused (scanner SSRF guard still applies)", async () => {
    for (const domain of ["localhost", "127.0.0.1", "http://169.254.169.254/", "intranet.local", "user:pw@x.com"]) {
      const r = await send(env, "POST", "check", { email: PAT, body: { domain, consent: true } });
      assert.equal(r.status, 422, domain);
    }
  });
  test("checking for a lead updates that lead's grade; another caller's lead is refused", async () => {
    const a = await send(env, "POST", "leads", { email: PAT, body: goodLead({ website: "" }) });
    const r = await send(env, "POST", "check", { email: PAT, body: { domain: "smithrealty.com", consent: true, lead_id: a.data.lead.id } });
    const lead = env.CALLER_DB.rows("SELECT grade, website FROM leads")[0];
    assert.equal(lead.grade, r.data.result.grade);
    assert.equal(lead.website, "smithrealty.com");
    const other = await send(env, "POST", "check", { email: LEE, body: { domain: "smithrealty.com", consent: true, lead_id: a.data.lead.id } });
    assert.equal(other.status, 404);
  });
  test("email drafts use the stored check's real findings", async () => {
    const a = await send(env, "POST", "leads", { email: PAT, body: goodLead() });
    const none = await send(env, "GET", `templates?lead=${a.data.lead.id}`, { email: PAT });
    assert.deepEqual(none.data.drafts.map((d) => d.id), ["follow_up", "no_answer"]);
    const chk = await send(env, "POST", "check", { email: PAT, body: { domain: "smithrealty.com", consent: true, lead_id: a.data.lead.id } });
    const r = await send(env, "GET", `templates?lead=${a.data.lead.id}`, { email: PAT });
    assert.deepEqual(r.data.drafts.map((d) => d.id), ["after_check", "follow_up", "no_answer"]);
    assert.match(r.data.drafts[0].body, new RegExp(`grade of ${chk.data.result.grade}`));
    assert.match(r.data.drafts[0].body, /^Hi Jane,/);
  });
});

describe("Today, leaderboard and wins", () => {
  test("leaderboard ranks audits, then conversations, with first names only", async () => {
    await send(env, "POST", "leads", { email: PAT, body: goodLead({ phone: "2125550111", outcome: "no_answer" }) });
    await send(env, "POST", "leads", { email: PAT, body: goodLead({ phone: "2125550112", outcome: "no_answer" }) });
    await send(env, "POST", "leads", { email: PAT, body: goodLead({ phone: "2125550113", outcome: "interested" }) });
    await send(env, "POST", "leads", { email: LEE, body: goodLead({ phone: "2125550114", outcome: "audit_booked" }) });
    const r = await send(env, "GET", "today", { email: PAT });
    assert.deepEqual(r.data.leaderboard.slice(0, 2).map((p) => [p.first_name, p.audits, p.conversations]), [["Lee", 1, 1], ["Pat", 0, 1]]);
    assert.ok(!JSON.stringify(r.data.leaderboard).includes("@"));
    assert.equal(r.data.stats.calls, 3);
    assert.equal(r.data.stats.conversations, 1);
    assert.equal(r.data.streak, 1);
  });
  test("wins feed shows teammates' wins without their business names", async () => {
    await send(env, "POST", "leads", { email: LEE, body: goodLead({ business: "Lee's Client", outcome: "audit_booked" }) });
    const pat = await send(env, "GET", "wins", { email: PAT });
    assert.equal(pat.data.wins[0].first_name, "Lee");
    assert.equal(pat.data.wins[0].business, null);
    assert.equal(pat.data.wins[0].industry, "Real estate");
    const lee = await send(env, "GET", "wins", { email: LEE });
    assert.equal(lee.data.wins[0].business, "Lee's Client");
  });
});

describe("Admin", () => {
  test("sees every caller's leads; callers see only their own", async () => {
    await send(env, "POST", "leads", { email: PAT, body: goodLead({ business: "Pat's", phone: "2125550121" }) });
    await send(env, "POST", "leads", { email: LEE, body: goodLead({ business: "Lee's", phone: "2125550122" }) });
    const admin = await send(env, "GET", "leads", { email: ADMIN });
    assert.deepEqual(admin.data.leads.map((l) => l.business).sort(), ["Lee's", "Pat's"]);
    const pat = await send(env, "GET", "leads", { email: PAT });
    assert.deepEqual(pat.data.leads.map((l) => l.business), ["Pat's"]);
  });
  test("team stats include every caller", async () => {
    await send(env, "POST", "leads", { email: PAT, body: goodLead({ outcome: "audit_booked" }) });
    const r = await send(env, "GET", "admin/stats", { email: ADMIN });
    const pat = r.data.callers.find((c) => c.first_name === "Pat");
    assert.equal(pat.week.audits, 1);
    assert.equal(r.data.team.auditsWeek, 1);
    assert.equal(r.data.settings.retention_months, 12);
  });
  test("add and remove a caller; removal locks them out immediately; both are audited", async () => {
    const add = await send(env, "POST", "admin/callers", { email: ADMIN, body: { email: "New@Gleyde.test", first_name: "Robin" } });
    assert.equal(add.status, 201);
    assert.equal((await send(env, "GET", "me", { email: "new@gleyde.test" })).status, 200);
    const rm = await send(env, "POST", `admin/callers/${add.data.id}/remove`, { email: ADMIN });
    assert.equal(rm.status, 200);
    assert.equal((await send(env, "GET", "me", { email: "new@gleyde.test" })).status, 403);
    const actions = env.CALLER_DB.rows("SELECT action FROM audit_log ORDER BY id").map((r) => r.action);
    assert.deepEqual(actions, ["caller_added", "caller_removed"]);
  });
  test("an admin can't be removed from inside the app", async () => {
    const me = await send(env, "GET", "me", { email: ADMIN });
    assert.ok(me.data.user);
    const id = env.CALLER_DB.rows("SELECT id FROM callers WHERE email = ?", ADMIN)[0].id;
    assert.equal((await send(env, "POST", `admin/callers/${id}/remove`, { email: ADMIN })).status, 400);
  });
  test("deleting a lead is audited and keeps call counts", async () => {
    const a = await send(env, "POST", "leads", { email: PAT, body: goodLead() });
    const r = await send(env, "DELETE", `admin/leads/${a.data.lead.id}`, { email: ADMIN });
    assert.equal(r.status, 200);
    assert.equal(env.CALLER_DB.rows("SELECT COUNT(*) AS n FROM leads")[0].n, 0);
    assert.equal(env.CALLER_DB.rows("SELECT COUNT(*) AS n FROM calls")[0].n, 1);
    assert.equal(env.CALLER_DB.rows("SELECT action, target FROM audit_log")[0].action, "lead_deleted");
  });
  test("export is a CSV download, audited", async () => {
    await send(env, "POST", "leads", { email: PAT, body: goodLead() });
    const r = await send(env, "POST", "admin/export", { email: ADMIN, body: {} });
    assert.equal(r.status, 200);
    assert.match(r.headers.get("Content-Type"), /^text\/csv/);
    assert.match(r.headers.get("Content-Disposition"), /^attachment; filename="gleyde-leads-\d{4}-\d{2}-\d{2}\.csv"$/);
    assert.match(r.data, /"Smith Realty"/);
    assert.match(r.data, /"\(517\) 555-0142"/);
    assert.equal(env.CALLER_DB.rows("SELECT action, detail FROM audit_log")[0].detail, "1 leads");
  });
  test("retention setting: validated, audited, and archives old leads", async () => {
    assert.equal((await send(env, "POST", "admin/settings", { email: ADMIN, body: { retention_months: 0 } })).status, 422);
    assert.equal((await send(env, "POST", "admin/settings", { email: ADMIN, body: { retention_months: "12; DROP TABLE leads" } })).status, 422);
    await send(env, "POST", "leads", { email: PAT, body: goodLead() });
    env.CALLER_DB.raw.prepare("UPDATE leads SET updated_at = ?").run(Date.now() - 400 * 86400_000);
    const ok = await send(env, "POST", "admin/settings", { email: ADMIN, body: { retention_months: 12, daily_goal: 15 } });
    assert.equal(ok.status, 200);
    await send(env, "GET", "me", { email: PAT }); // next request runs the sweep
    assert.ok(env.CALLER_DB.rows("SELECT archived_at FROM leads")[0].archived_at);
    assert.equal((await send(env, "GET", "leads", { email: PAT })).data.leads.length, 0); // hidden from the caller
    assert.equal((await send(env, "GET", "leads?archived=1", { email: ADMIN })).data.leads.length, 1); // kept for admin
    assert.equal((await send(env, "GET", "today", { email: PAT })).data.goal, 15);
  });
});

describe("Rate limits", () => {
  test("reads are limited per caller", async () => {
    let last;
    for (let i = 0; i < 301; i++) last = await send(env, "GET", "followups", { email: PAT });
    assert.equal(last.status, 429);
    assert.ok(last.headers.get("Retry-After"));
    assert.equal((await send(env, "GET", "followups", { email: LEE })).status, 200); // others unaffected
  });
  test("writes are limited per caller", async () => {
    let last;
    for (let i = 0; i < 61; i++) last = await send(env, "POST", "leads", { email: PAT, body: {} });
    assert.equal(last.status, 429);
  });
  test("security checks are limited per caller", async () => {
    publicSite("smithrealty.com");
    healthyApis();
    let last;
    for (let i = 0; i < 21; i++) last = await send(env, "POST", "check", { email: PAT, body: { domain: "smithrealty.com", consent: true } });
    assert.equal(last.status, 429);
  });
  test("fresh checks of one website are capped for everyone combined", async () => {
    let target;
    for (let i = 0; i < 4; i++) {
      env.CALLER_DB.raw.exec("DELETE FROM checks"); // defeat the cache to force fresh scans
      publicSite("busy.example.com");
      healthyApis();
      target = await send(env, "POST", "check", { email: i % 2 ? PAT : LEE, body: { domain: "busy.example.com", consent: true } });
    }
    assert.equal(target.status, 429);
    assert.equal(target.data.code, "target");
  });
  test("unauthenticated floods are cut off per IP before any token work", async () => {
    let last;
    for (let i = 0; i < 601; i++) last = await send(env, "GET", "me", { token: "x", ip: "203.0.113.9" });
    assert.equal(last.status, 429);
  });
});
