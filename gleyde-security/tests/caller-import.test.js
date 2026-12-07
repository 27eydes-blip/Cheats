/* Lead import: the rules (pure planner), the admin-only API, and what callers then see. */
import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";
import { addressKey, parseCity, parseList, planImport } from "../lib/caller/import.js";
import { parseCsv, rowsFromFile, sourceFromName } from "../public/caller/js/csv-read.js";
import { ADMIN, addCaller, goodLead, installAccessFetch, makeEnv, resetCallerState, send } from "./helpers/caller.js";
import { installInternet } from "./helpers/internet.js";

const row = (over = {}) => ({
  list: "Financial", city: "Lansing (0 mi)", business: "Acme Tax", niche: "Tax Return Preparation",
  address: "1 Main St, Lansing, MI 48933", phone: "(517) 555-0101", email: "N/A", website: "https://acmetax.com", owner: "Ann Acme (Owner)",
  note: "No browser security headers", ...over,
});
const CALLERS = [{ id: 11, name: "Pierce" }, { id: 12, name: "Mateo" }];
const plan = (rows, opts = {}) => planImport(rows, { callers: CALLERS, ...opts });

describe("Import rules", () => {
  test("reads the city tab and miles, and the list name", () => {
    assert.deepEqual(parseCity("Grand Ledge (10 mi)"), { city: "Grand Ledge", miles: 10 });
    assert.deepEqual(parseCity("Mason", "12"), { city: "Mason", miles: 12 });
    assert.equal(parseCity("Mason"), null);
    assert.equal(parseList("Real estate"), "realestate");
    assert.equal(parseList("healthcare"), "healthcare");
    assert.equal(parseList("Groceries"), null);
  });

  test("drops rows with no phone or an invalid phone, with the reason", () => {
    const p = plan([row(), row({ phone: "N/A", business: "No Phone Co" }), row({ phone: "555-01", business: "Short" })]);
    assert.equal(p.counts.loaded, 1);
    assert.deepEqual(p.dropped.map((d) => [d.business, d.reason]), [["No Phone Co", "no_phone"], ["Short", "bad_phone"]]);
    assert.equal(p.counts.reasons.no_phone, 1);
  });

  test("removes the family company and anything sharing its phone number", () => {
    const p = plan([
      row({ list: "Real estate", business: "George F Eyde Family LLC", phone: "(517) 903-0000" }),
      row({ list: "Real estate", business: "Eyde Development", phone: "517-903-0000" }),
      row({ business: "Unrelated", phone: "(517) 555-0199" }),
    ]);
    assert.deepEqual(p.leads.map((l) => l.business), ["Unrelated"]);
    assert.deepEqual(p.dropped.map((d) => d.reason), ["excluded", "excluded_phone"]);
  });

  test("holds other Eyde-named businesses for review, flags very large firms, never drops them", () => {
    const p = plan([
      row({ business: "Sam Eyde Management", phone: "(517) 555-0102" }),
      row({ business: "Deloitte & Touche LLP", phone: "(313) 555-0103" }),
      row({ business: "First National Bank of America", phone: "(517) 555-0104" }),
    ]);
    const fit = Object.fromEntries(p.leads.map((l) => [l.business, l.fit]));
    assert.deepEqual(fit, { "Sam Eyde Management": "review", "Deloitte & Touche LLP": "large_firm", "First National Bank of America": null });
    assert.equal(p.counts.callable, 1);
  });

  test("dedupes by phone, then business + address, keeping the nearest copy", () => {
    const p = plan([
      row({ city: "Flint (48 mi)", business: "Far Copy", phone: "(517) 555-0105" }),
      row({ city: "Okemos (7 mi)", business: "Near Copy", phone: "517.555.0105" }),
      row({ business: "Smith Dental", address: "200 Oak Street, Suite 4, Lansing, MI 48933", phone: "(517) 555-0106", list: "Healthcare" }),
      row({ business: "SMITH DENTAL", address: "200 Oak St Ste 4, Lansing, MI 48933", phone: "(517) 555-0107", list: "Healthcare" }),
    ]);
    assert.deepEqual(p.leads.map((l) => l.business).sort(), ["Near Copy", "Smith Dental"]);
    const reasons = Object.fromEntries(p.dropped.map((d) => [d.business, [d.reason, d.keptBusiness]]));
    assert.deepEqual(reasons["Far Copy"], ["dup_phone", "Near Copy"]);
    assert.deepEqual(reasons["SMITH DENTAL"], ["dup_name_address", "Smith Dental"]);
    assert.equal(addressKey("200 Oak Street, Suite 4"), addressKey("200 Oak St Ste 4"));
  });

  test("never overwrites: an existing number (live or archived) or a do-not-call number is skipped", () => {
    const p = plan([row({ phone: "(517) 555-0108" }), row({ business: "B", phone: "(517) 555-0109" }), row({ business: "C", phone: "(517) 555-0110" })], {
      existing: [{ phone: "+15175550108", business: "Old", address: null, city: null, caller_id: 11, archived: true }],
      dnc: new Set(["+15175550109"]),
    });
    assert.deepEqual(p.leads.map((l) => l.business), ["C"]);
    assert.deepEqual(p.dropped.map((d) => d.reason).sort(), ["dnc", "exists"]);
  });

  test("keeps no-website rows at low priority, and the niche, list, city, miles and site note", () => {
    const p = plan([row({ website: "N/A", note: "N/A (no website listed)" }), row({ business: "Web Co", phone: "(517) 555-0111" })]);
    const [noSite, web] = [p.leads.find((l) => l.business === "Acme Tax"), p.leads.find((l) => l.business === "Web Co")];
    assert.equal(noSite.website, null);
    assert.equal(noSite.priority, 3);
    assert.equal(noSite.site_note, null);
    assert.equal(web.priority, 2);
    assert.equal(web.website, "acmetax.com");
    assert.equal(web.site_note, "No browser security headers");
    assert.deepEqual([web.list_name, web.niche, web.city, web.distance_mi, web.industry, web.state, web.contact_name, web.email],
      ["financial", "Tax Return Preparation", "Lansing", 0, "lending", "MI", "Ann Acme (Owner)", null]);
  });

  test("splits by city: one caller per city across all lists, balanced, nearest out", () => {
    const rows = [];
    let n = 200;
    for (const [city, count] of [["Lansing (0 mi)", 4], ["East Lansing (4 mi)", 3], ["Okemos (7 mi)", 3], ["Mason (12 mi)", 1]]) {
      for (let i = 0; i < count; i++) for (const list of ["Financial", "Healthcare"]) rows.push(row({ list, city, business: `B${n}`, phone: `(517) 555-0${n++}` }));
    }
    const p = plan(rows);
    const owner = {};
    for (const l of p.leads) {
      owner[l.city] ??= l.caller_id;
      assert.equal(owner[l.city], l.caller_id, `${l.city} split between callers`);
    }
    assert.deepEqual(owner, { Lansing: 11, "East Lansing": 12, Okemos: 12, Mason: 11 });
    assert.deepEqual(p.counts.perCaller.map((c) => c.callable), [10, 12]);
  });

  test("a city that already has an owner keeps it", () => {
    const p = plan([row()], { existing: [{ phone: "+15175550999", business: "X", city: "Lansing", caller_id: 12, archived: false }] });
    assert.equal(p.leads[0].caller_id, 12);
    assert.equal(p.cities[0].kept, true);
  });

  test("strips control characters and redacts secrets in the site note", () => {
    const p = plan([row({ note: "Login page shows password: hunter2hunter2‮" })]);
    assert.ok(!p.leads[0].site_note.includes("‮"));
    assert.ok(!p.leads[0].site_note.includes("hunter2hunter2"));
  });
});

describe("Reading the CSV files", () => {
  test("parses quotes, commas and line breaks inside quotes", () => {
    assert.deepEqual(parseCsv('a,b\r\n"x, y","say ""hi""\nthere"\r\n'), [["a", "b"], ["x, y", 'say "hi"\nthere']]);
  });
  test("takes the list and city from a Google tab download's file name", () => {
    assert.deepEqual(sourceFromName("Gleyde Leads 3 - Healthcare (Dental, Chiro, Eye Care, PT) - Mount Pleasant (61 mi).csv"), { list: "Healthcare", city: "Mount Pleasant (61 mi)" });
    const r = rowsFromFile("Gleyde Leads 1 - Financial (Mortgage, Tax, Accounting, Auto Dealers) - Lansing (0 mi).csv",
      "Business,Niche,Address,Phone,Email,Website,Owner,What I saw on the site\nAcme,Tax,\"1 Main St, Lansing\",(517) 555-0101,N/A,N/A,N/A,N/A\n");
    assert.deepEqual(r.rows[0], { list: "Financial", city: "Lansing (0 mi)", business: "Acme", niche: "Tax", address: "1 Main St, Lansing", phone: "(517) 555-0101", email: "N/A", website: "N/A", owner: "N/A", note: "N/A" });
  });
  test("a combined file brings its own List and City columns", () => {
    const r = rowsFromFile("all.csv", "List,City,Business,Phone\nReal estate,Okemos (7 mi),Home Co,5175550101\n");
    assert.deepEqual(r.rows[0], { list: "Real estate", city: "Okemos (7 mi)", business: "Home Co", phone: "5175550101" });
  });
  test("refuses a file without the column names", () => {
    assert.ok(rowsFromFile("x.csv", "Acme,5175550101\nB,5175550102\n").error);
  });
});

describe("Import API", () => {
  const PIERCE = "pierce@gleyde.test";
  const MATEO = "mateo@gleyde.test";
  let env;
  let ids;
  beforeEach(async () => {
    resetCallerState();
    installInternet();
    installAccessFetch(globalThis.fetch);
    env = makeEnv();
    ids = [await addCaller(env, PIERCE, "Pierce"), await addCaller(env, MATEO, "Mateo")];
  });
  const rows = () => [
    row({ city: "Lansing (0 mi)", business: "Near Site", phone: "(517) 555-0301" }),
    row({ city: "Lansing (0 mi)", business: "Near No Site", phone: "(517) 555-0302", website: "N/A" }),
    row({ city: "Flint (48 mi)", business: "Far Site", phone: "(517) 555-0303" }),
    row({ city: "Lansing (0 mi)", business: "Deloitte", phone: "(517) 555-0304" }),
    row({ city: "Okemos (7 mi)", business: "Okemos Co", phone: "(517) 555-0305", list: "Healthcare" }),
    row({ city: "Okemos (7 mi)", business: "No Phone", phone: "N/A" }),
  ];
  const count = () => env.CALLER_DB.rows("SELECT COUNT(*) AS n FROM leads")[0].n;

  test("callers can't preview, import or reassign", async () => {
    for (const path of ["admin/import/preview", "admin/import/commit", "admin/cities/assign"]) {
      const r = await send(env, "POST", path, { email: PIERCE, body: { rows: rows(), caller_ids: ids, confirm: true, expect: 4 } });
      assert.equal(r.status, 403, path);
    }
    assert.equal((await send(env, "GET", "admin/cities", { email: PIERCE })).status, 403);
    assert.equal(count(), 0);
  });

  test("a caller's oversized body is refused before it is read", async () => {
    const big = JSON.stringify({ rows: Array.from({ length: 4000 }, () => row()) });
    assert.equal((await send(env, "POST", "admin/import/preview", { email: PIERCE, raw: big })).status, 403);
  });

  test("import needs a valid CSRF token", async () => {
    const r = await send(env, "POST", "admin/import/commit", { email: ADMIN, csrf: "", body: { rows: rows(), caller_ids: ids, confirm: true, expect: 4 } });
    assert.equal(r.status, 403);
    assert.equal(count(), 0);
  });

  test("preview writes nothing and reports counts, drops and the split", async () => {
    const r = await send(env, "POST", "admin/import/preview", { email: ADMIN, body: { rows: rows(), caller_ids: ids } });
    assert.equal(r.status, 200);
    assert.equal(count(), 0);
    assert.equal(r.data.counts.loaded, 5);
    assert.equal(r.data.counts.callable, 4);
    assert.equal(r.data.counts.flaggedLarge, 1);
    assert.equal(r.data.counts.reasons.no_phone, 1);
    assert.equal(r.data.dropped[0].label, "No phone number");
    assert.deepEqual(r.data.cities.map((c) => [c.city, c.caller]), [["Lansing", "Pierce"], ["Okemos", "Mateo"], ["Flint", "Mateo"]]);
  });

  test("bad input is refused: no callers, an inactive caller, too many rows", async () => {
    assert.equal((await send(env, "POST", "admin/import/preview", { email: ADMIN, body: { rows: rows(), caller_ids: [] } })).status, 422);
    env.CALLER_DB.raw.prepare("UPDATE callers SET active = 0 WHERE id = ?").run(ids[1]);
    assert.equal((await send(env, "POST", "admin/import/preview", { email: ADMIN, body: { rows: rows(), caller_ids: ids } })).status, 422);
    assert.equal((await send(env, "POST", "admin/import/preview", { email: ADMIN, body: { rows: "x", caller_ids: [ids[0]] } })).status, 422);
  });

  test("commit needs confirmation and a matching count, then inserts and audits", async () => {
    const body = { rows: rows(), caller_ids: ids };
    assert.equal((await send(env, "POST", "admin/import/commit", { email: ADMIN, body })).status, 400);
    assert.equal((await send(env, "POST", "admin/import/commit", { email: ADMIN, body: { ...body, confirm: true, expect: 9 } })).status, 409);
    assert.equal(count(), 0);
    const r = await send(env, "POST", "admin/import/commit", { email: ADMIN, body: { ...body, confirm: true, expect: 5 } });
    assert.equal(r.status, 201);
    assert.equal(r.data.inserted, 5);
    const lead = env.CALLER_DB.rows("SELECT * FROM leads WHERE business = 'Near Site'")[0];
    assert.equal(lead.fresh, 1);
    assert.equal(lead.city, "Lansing");
    assert.equal(lead.list_name, "financial");
    assert.equal(lead.caller_id, ids[0]);
    const a = env.CALLER_DB.rows("SELECT action, detail FROM audit_log WHERE action = 'leads_imported'");
    assert.equal(a.length, 1);
    assert.match(a[0].detail, /^5 leads/);
  });

  test("running the same import again adds nothing and changes nothing", async () => {
    await send(env, "POST", "leads", { email: PIERCE, body: goodLead({ phone: "(517) 555-0301", business: "Worked Lead", notes: "keep me" }) });
    const body = { rows: rows(), caller_ids: ids, confirm: true };
    const first = await send(env, "POST", "admin/import/preview", { email: ADMIN, body });
    assert.equal(first.data.counts.reasons.exists, 1);
    await send(env, "POST", "admin/import/commit", { email: ADMIN, body: { ...body, expect: first.data.counts.loaded } });
    const again = await send(env, "POST", "admin/import/preview", { email: ADMIN, body });
    assert.equal(again.data.counts.loaded, 0);
    const kept = env.CALLER_DB.rows("SELECT business, notes, fresh FROM leads WHERE phone = '+15175550301'")[0];
    assert.deepEqual({ ...kept }, { business: "Worked Lead", notes: "keep me", fresh: 0 });
  });

  test("the queue puts new leads nearest first, websites first, and never shows flagged ones", async () => {
    const body = { rows: rows(), caller_ids: [ids[0]], confirm: true, expect: 5 };
    await send(env, "POST", "admin/import/commit", { email: ADMIN, body });
    const q = await send(env, "GET", "queue", { email: PIERCE });
    const names = q.data.queue.map((x) => x.business);
    assert.deepEqual(names, ["Near Site", "Okemos Co", "Near No Site", "Far Site"]);
    assert.ok(!names.includes("Deloitte"));
    const first = q.data.queue[0];
    assert.equal(first.fresh, true);
    assert.equal(first.city, "Lansing");
    assert.equal(first.site_note, "No browser security headers");
    assert.ok(first.reasons.includes("New lead · Lansing, 0 mi"));
    const list = await send(env, "GET", "leads", { email: PIERCE });
    assert.ok(!list.data.leads.some((l) => l.business === "Deloitte"));
  });

  test("a lead marked do-not-call never shows again for callers", async () => {
    await send(env, "POST", "admin/import/commit", { email: ADMIN, body: { rows: rows(), caller_ids: [ids[0]], confirm: true, expect: 5 } });
    const lead = env.CALLER_DB.rows("SELECT id FROM leads WHERE business = 'Near Site'")[0];
    const r = await send(env, "POST", `leads/${lead.id}/outcome`, { email: PIERCE, body: { outcome: "do_not_call" } });
    assert.equal(r.status, 200);
    assert.equal(env.CALLER_DB.rows("SELECT fresh FROM leads WHERE id = ?", lead.id)[0].fresh, 0);
    for (const path of ["queue", "leads", "leads?q=Near", "followups"]) {
      const res = await send(env, "GET", path, { email: PIERCE });
      assert.ok(!JSON.stringify(res.data).includes("Near Site"), path);
    }
    assert.equal(env.CALLER_DB.rows("SELECT COUNT(*) AS n FROM dnc WHERE phone = '+15175550301'")[0].n, 1);
  });

  test("admins move a city or one lead to another caller, and clear a flag", async () => {
    await send(env, "POST", "admin/import/commit", { email: ADMIN, body: { rows: rows(), caller_ids: ids, confirm: true, expect: 5 } });
    const c = await send(env, "GET", "admin/cities", { email: ADMIN });
    assert.deepEqual(c.data.cities.map((x) => x.city), ["Lansing", "Okemos", "Flint"]);
    const mv = await send(env, "POST", "admin/cities/assign", { email: ADMIN, body: { city: "Lansing", caller_id: ids[1] } });
    assert.equal(mv.data.moved, 3);
    assert.equal(env.CALLER_DB.rows("SELECT COUNT(*) AS n FROM leads WHERE city = 'Lansing' AND caller_id = ?", ids[1])[0].n, 3);
    assert.equal((await send(env, "POST", "admin/cities/assign", { email: ADMIN, body: { city: "Atlantis", caller_id: ids[1] } })).status, 404);

    const one = env.CALLER_DB.rows("SELECT id FROM leads WHERE business = 'Far Site'")[0].id;
    assert.equal((await send(env, "POST", `admin/leads/${one}/assign`, { email: ADMIN, body: { caller_id: ids[0] } })).status, 200);
    assert.equal(env.CALLER_DB.rows("SELECT caller_id FROM leads WHERE id = ?", one)[0].caller_id, ids[0]);

    const firm = env.CALLER_DB.rows("SELECT id FROM leads WHERE business = 'Deloitte'")[0].id;
    assert.equal((await send(env, "GET", `leads/${firm}`, { email: MATEO })).status, 404); // flagged: hidden from callers
    assert.equal((await send(env, "POST", `admin/leads/${firm}/fit`, { email: ADMIN, body: { fit: "bogus" } })).status, 422);
    assert.equal((await send(env, "POST", `admin/leads/${firm}/fit`, { email: ADMIN, body: { fit: null } })).status, 200);
    const q = await send(env, "GET", "queue", { email: MATEO });
    assert.ok(q.data.queue.some((x) => x.business === "Deloitte"));
    const actions = env.CALLER_DB.rows("SELECT action FROM audit_log").map((a) => a.action);
    for (const a of ["city_reassigned", "lead_reassigned", "lead_fit_changed"]) assert.ok(actions.includes(a), a);
  });

  test("the pipeline counts imported leads as New, not No answer", async () => {
    await send(env, "POST", "admin/import/commit", { email: ADMIN, body: { rows: rows(), caller_ids: ids, confirm: true, expect: 5 } });
    const p = await send(env, "GET", "admin/pipeline", { email: ADMIN });
    const st = Object.fromEntries(p.data.stages.map((s) => [s.id, s.count]));
    assert.equal(st.new, 4);
    assert.equal(st.no_answer, 0);
  });
});
