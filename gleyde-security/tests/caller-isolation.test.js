/* Every caller sees only their own work. Pat fills in a lead (unique business, contact, notes,
   phone), logs calls on it and saves a profile; then Lee asks EVERY read route for anything of
   Pat's. Nothing of Pat's may come back, from any route, in any form. Admins see everyone. */
import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";
import { ADMIN, addCaller, goodLead, installAccessFetch, makeEnv, resetCallerState, send } from "./helpers/caller.js";
import { installInternet } from "./helpers/internet.js";

const PAT = "pat@gleyde.test";
const LEE = "lee@gleyde.test";
const SECRET = {
  business: "Zanzibar Orthodontics Private",
  contact: "Quintessa Vandermolen",
  notes: "pat-only-note-7731 do not share",
  next: "pat-only-next-step-4410",
  phone: "6165550177",
  website: "zanzibarorthoprivate.com",
};
const LEAKS = [SECRET.business, "Zanzibar", SECRET.contact, "Quintessa", SECRET.notes, "pat-only", SECRET.phone, "555-0177", "0177", SECRET.website, PAT];

let env;
let patLead;

beforeEach(async () => {
  resetCallerState();
  installInternet();
  installAccessFetch(globalThis.fetch);
  env = makeEnv();
  await addCaller(env, PAT, "Pat");
  await addCaller(env, LEE, "Lee");
  const r = await send(env, "POST", "leads", {
    email: PAT,
    body: goodLead({ business: SECRET.business, contact_name: SECRET.contact, notes: SECRET.notes, next_step: SECRET.next, phone: SECRET.phone, website: SECRET.website, follow_up_on: "2026-12-01" }),
  });
  assert.ok([200, 201].includes(r.status), JSON.stringify(r.data));
  patLead = r.data.lead;
  assert.equal((await send(env, "POST", `leads/${patLead.id}/outcome`, { email: PAT, body: { outcome: "no_answer" } })).status, 200);
  assert.equal((await send(env, "POST", `leads/${patLead.id}/outcome`, { email: PAT, body: { outcome: "interested", duration_sec: 240 } })).status, 200);
  assert.equal((await send(env, "POST", "profile", { email: PAT, body: { bio: "pat-only bio line" } })).status, 200);
});

const READS = () => [
  "me", "home", "today", "leads", "leads?q=Zanzibar", "leads?q=616", "leads?mine=0&archived=1", `leads/${patLead.id}`,
  "followups", "queue", "wins", "stats", "recap", "team", "feed", "profile", "practice", `templates?lead=${patLead.id}`,
  `dnc/check?phone=${SECRET.phone}`, "admin/stats", "admin/audit", `admin/callers/1`, `admin/callers/2`,
  `prep?lead=${patLead.id}`, "stats?caller=1", "stats?caller=2", "stats?caller=3", "admin/pipeline",
];

describe("Caller data isolation: a caller can never read another caller's data", () => {
  test("Lee asks every read route; nothing of Pat's comes back", async () => {
    for (const path of READS()) {
      const r = await send(env, "GET", path, { email: LEE });
      assert.ok([200, 403, 404].includes(r.status), `${path}: unexpected ${r.status}`);
      const body = JSON.stringify(r.data);
      // The do-not-call check echoes back the number Lee typed (formatted); that's Lee's own input,
      // so only the phone forms are exempt there. It must still reveal nothing else about Pat's lead.
      const leaks = path.startsWith("dnc/check") ? LEAKS.filter((l) => !/^[\d-]+$/.test(l)) : LEAKS;
      for (const leak of leaks) assert.ok(!body.includes(leak), `GET ${path} leaked "${leak}"`);
      if (path.startsWith("dnc/check")) assert.deepEqual(Object.keys(r.data).sort(), ["blocked", "ok", "phone"]);
    }
  });

  test("Pat's lead by id, notes and email drafts are 404 for Lee (not 403: existence isn't revealed)", async () => {
    assert.equal((await send(env, "GET", `leads/${patLead.id}`, { email: LEE })).status, 404);
    assert.equal((await send(env, "GET", `templates?lead=${patLead.id}`, { email: LEE })).status, 404);
    assert.equal((await send(env, "GET", `prep?lead=${patLead.id}`, { email: LEE })).status, 404);
  });

  test("Lee can't read Pat's stats or the team pipeline; Pat's own id works for Pat", async () => {
    const pat = await send(env, "GET", "me", { email: PAT });
    const patId = pat.data.user.id;
    const lee = await send(env, "GET", `stats?caller=${patId}`, { email: LEE });
    assert.equal(lee.status, 403);
    assert.equal(lee.data.error, "You can only see your own stats.");
    assert.equal((await send(env, "GET", "admin/pipeline", { email: LEE })).status, 403);
    const own = await send(env, "GET", `stats?caller=${patId}`, { email: PAT });
    assert.equal(own.status, 200);
    assert.equal(own.data.viewing, null);
    assert.equal((await send(env, "GET", "stats?caller=abc", { email: LEE })).status, 400);
  });

  test("Lee's own stats count only Lee's calls", async () => {
    const lee = await send(env, "GET", "stats", { email: LEE });
    assert.equal(lee.status, 200);
    const pat = await send(env, "GET", "stats", { email: PAT });
    assert.equal(pat.status, 200);
    assert.notDeepEqual(JSON.stringify(lee.data), JSON.stringify(pat.data), "Pat's activity shows only in Pat's stats");
    const leeToday = await send(env, "GET", "today", { email: LEE });
    assert.ok(!JSON.stringify(leeToday.data).includes(SECRET.business));
  });

  test("Lee can't change Pat's data through any write route", async () => {
    const writes = [
      ["POST", "leads", goodLead({ id: patLead.id, business: "Hijacked", phone: "2125550199" })],
      ["POST", `leads/${patLead.id}/outcome`, { outcome: "do_not_call" }],
      ["POST", `leads/${patLead.id}/notes-delete`, {}],
      ["POST", "check", { lead_id: patLead.id, url: "https://example.com", consent: true }],
    ];
    for (const [m, p, body] of writes) {
      const r = await send(env, m, p, { email: LEE, body });
      assert.ok([400, 403, 404, 422].includes(r.status), `${m} ${p}: ${r.status}`);
    }
    const row = env.CALLER_DB.rows("SELECT business, notes, outcome FROM leads WHERE id = ?", patLead.id)[0];
    assert.equal(row.business, SECRET.business);
    assert.equal(row.notes, SECRET.notes);
    assert.notEqual(row.outcome, "do_not_call");
  });

  test("the team views show first names and counts only", async () => {
    for (const path of ["team", "feed", "wins", "home"]) {
      const r = await send(env, "GET", path, { email: LEE });
      assert.equal(r.status, 200, path);
      const body = JSON.stringify(r.data);
      assert.ok(!/@gleyde\.test/.test(body.replace(LEE, "")), `${path} shows no other caller's email`);
    }
  });

  test("an admin (CALLER_ADMIN_EMAILS) sees everyone's leads", async () => {
    const r = await send(env, "GET", "leads", { email: ADMIN });
    assert.equal(r.status, 200);
    assert.ok(JSON.stringify(r.data).includes(SECRET.business));
    const one = await send(env, "GET", `leads/${patLead.id}`, { email: ADMIN });
    assert.equal(one.status, 200);
  });

  test("an admin sees anyone's stats, prep and the team pipeline", async () => {
    const patId = (await send(env, "GET", "me", { email: PAT })).data.user.id;
    const st = await send(env, "GET", `stats?caller=${patId}`, { email: ADMIN });
    assert.equal(st.status, 200);
    assert.equal(st.data.viewing.name, "Pat");
    assert.equal(st.data.calling.dials, 3); // the first save plus two quick outcomes
    assert.equal((await send(env, "GET", "stats?caller=9999", { email: ADMIN })).status, 404);
    assert.equal((await send(env, "GET", `prep?lead=${patLead.id}`, { email: ADMIN })).status, 200);
    const pipe = await send(env, "GET", "admin/pipeline", { email: ADMIN });
    assert.equal(pipe.status, 200);
    assert.equal(pipe.data.stages.find((x) => x.id === "interested").count, 1);
    const patRow = pipe.data.callers.find((c) => c.name === "Pat");
    assert.equal(patRow.week.dials, 3);
    assert.ok(!JSON.stringify(pipe.data).includes("@"), "the pipeline shows first names, never emails");
  });
});
