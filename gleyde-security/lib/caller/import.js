/* Admin-only lead import from the prospect lists (Financial / Real estate / Healthcare).

   Two steps, both stateless:
     POST admin/import/preview  -> validates every row, applies the rules, returns counts,
                                   every dropped row with its reason, flagged rows and the
                                   city split. Writes nothing.
     POST admin/import/commit   -> runs the exact same plan again and inserts the new leads.
                                   Refuses unless the admin confirms and the count still
                                   matches the preview. INSERT only: an existing lead (any
                                   lead with the same phone, live or archived) is never
                                   touched, and numbers on the do-not-call list are skipped.

   The rules (planImport) are a pure function so they are easy to test and explain:
     - drop rows with no phone number, or a number that isn't a valid US/Canada number
     - drop the family company (and any row sharing its phone number)
     - dedupe by phone, then by business name + address; the nearest city's copy is kept
     - keep rows with no website, marked low priority (nothing to check before the call)
     - flag very large firms as "likely not a fit" (kept, never queued) and hold other
       Eyde-named businesses for an admin to check
     - keep list, niche, city tab + miles and "What I saw on the site" on every lead
     - split by city between the chosen callers so no two callers share a city */
import { cleanText } from "../chat/validate.js";
import { redactSecrets } from "../chat/redact.js";
import { normalizeDomain } from "../scan/net.js";
import { validState } from "./calltime.js";
import { audit, fail, ok, shownName } from "./common.js";
import { normalizePhone } from "./phone.js";
import { validId } from "./validate.js";

export const LISTS = { financial: "Financial", realestate: "Real estate", healthcare: "Healthcare" };
/* Each list's dashboard industry (drives the call script). */
const LIST_INDUSTRY = { financial: "lending", realestate: "realestate", healthcare: "healthcare" };
const LIST_ORDER = Object.keys(LISTS);

export const MAX_IMPORT_ROWS = 3000;
export const MAX_IMPORT_BODY = 2 * 1024 * 1024;

export const DROP_REASONS = {
  bad_row: "Missing list or city",
  no_business: "No business name",
  no_phone: "No phone number",
  bad_phone: "Phone isn't a valid US number",
  excluded: "Family company, removed on request",
  excluded_phone: "Same phone number as the family company",
  dnc: "Number is on the do-not-call list",
  exists: "Already in the dashboard (left as is)",
  dup_phone: "Duplicate phone number",
  dup_name_address: "Duplicate business + address",
};

/* Removed on the owner's request. Compared after normalizing (case, punctuation). */
const EXCLUDED = ["george f eyde family llc"];

/* Very large firms: a cold call to a local office won't reach a buyer. Kept, flagged,
   never queued. An admin can clear the flag on any lead. */
const LARGE_FIRMS = [
  /\bdeloitte\b/, /\bkpmg\b/, /\bpricewaterhouse/, /\bpwc\b/, /\bernst (and )?young\b/,
  /\bmerrill lynch\b/, /\bamerican express\b/, /\bameriprise\b/, /\bchase home lending\b/, /\bjp ?morgan\b/,
  /\bwells fargo\b/, /^bank of america\b/, /\bmercantile bank\b/, /^independent bank$/,
  /\baag reverse mortgage\b/, /^live well financial$/, /\bh (and )?r block\b/, /\bjackson hewitt\b/, /\bedward jones\b/,
  /\bcolliers international\b/, /\btransnation title\b/,
  /\bgreat expressions dental\b/, /^msu\b/,
];
const REVIEW = [{ re: /\beyde\b/, reason: "Eyde name: check it isn't a family company before anyone calls" }];

export const norm = (s) => String(s || "").toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9]+/g, " ").trim();
/* Address key for dedupe: same words, common abbreviations unified, suite markers dropped. */
const ABBR = { street: "st", avenue: "ave", road: "rd", drive: "dr", boulevard: "blvd", suite: "ste", highway: "hwy", east: "e", west: "w", north: "n", south: "s", lane: "ln", court: "ct", parkway: "pkwy" };
export const addressKey = (a) => norm(a).split(" ").map((w) => ABBR[w] || w).filter((w) => w !== "ste" && w !== "unit").join(" ");

const NA = /^\s*(n\/?a|none|-+)?\s*$/i;
const blank = (v) => typeof v !== "string" || NA.test(v);

function textField(v, max) {
  if (blank(v)) return null;
  const s = cleanText(v).replace(/\s*\n\s*/g, " ").trim();
  return s ? s.slice(0, max) : null;
}

/* "Lansing (0 mi)" or { city: "Lansing", miles: 0 }. */
export function parseCity(city, miles) {
  const c = typeof city === "string" ? cleanText(city).trim() : "";
  const m = /^(.+?)\s*\((\d{1,3})\s*mi\)$/i.exec(c);
  if (m) return { city: m[1].trim().slice(0, 60), miles: Number(m[2]) };
  const n = typeof miles === "number" ? miles : typeof miles === "string" && /^\d{1,3}$/.test(miles.trim()) ? Number(miles) : NaN;
  if (!c || !Number.isInteger(n) || n < 0 || n > 999) return null;
  return { city: c.slice(0, 60), miles: n };
}

export function parseList(v) {
  const k = norm(v).replace(/ /g, "");
  if (Object.hasOwn(LISTS, k)) return k;
  if (/^(leads?\d)?financial/.test(k)) return "financial";
  if (/^(leads?\d)?realestate/.test(k)) return "realestate";
  if (/^(leads?\d)?healthcare/.test(k)) return "healthcare";
  return null;
}

/* One row from the sheet -> a clean candidate, or { drop }. */
function cleanRow(raw, line) {
  const r = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  const list = parseList(r.list);
  const place = parseCity(r.city, r.miles);
  const business = textField(r.business, 120);
  const base = { line, business: business || "", list: list || "", city: place?.city || "", miles: place?.miles ?? null };
  if (!list || !place) return { ...base, drop: "bad_row" };
  if (!business) return { ...base, drop: "no_business" };
  if (blank(r.phone)) return { ...base, drop: "no_phone" };
  const phone = normalizePhone(String(r.phone));
  if (phone.error) return { ...base, drop: "bad_phone" };

  let website = null;
  if (!blank(r.website)) {
    const d = normalizeDomain(String(r.website));
    if (!d.error) website = d.host;
  }
  let note = textField(r.note, 500);
  if (note && /^n\/a\b/i.test(note)) note = null;
  if (note) note = redactSecrets(note).text;
  const email = blank(r.email) ? null : String(r.email).trim().toLowerCase();
  const address = textField(r.address, 200);
  const st = address && /,\s*([A-Za-z]{2})\s+\d{5}(-\d{4})?\s*$/.exec(address);
  return {
    ...base,
    phone: phone.phone,
    website,
    niche: textField(r.niche, 80),
    address,
    email: email && email.length <= 120 && /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/.test(email) ? email : null,
    owner: textField(r.owner, 80),
    note,
    state: st && validState(st[1].toUpperCase()) ? st[1].toUpperCase() : null,
  };
}

/* rows: raw rows. existing: [{ phone, business, address, city, caller_id, archived }] (every lead).
   dnc: Set of phones. callers: [{ id, name }] in the order the admin chose.
   Returns { leads, dropped, cities, counts }. Pure: no I/O. */
export function planImport(rows, { existing = [], dnc = new Set(), callers = [] } = {}) {
  const cleaned = rows.map((r, i) => cleanRow(r, i + 1));
  const dropped = [];
  const drop = (c, reason, extra = {}) => dropped.push({ line: c.line, business: c.business, list: c.list, city: c.city, reason, label: DROP_REASONS[reason], ...extra });

  // Pass 1: structural problems, and the family company's phone numbers.
  const excludedPhones = new Set();
  let live = [];
  for (const c of cleaned) {
    if (c.drop) drop(c, c.drop);
    else if (EXCLUDED.includes(norm(c.business))) {
      excludedPhones.add(c.phone);
      drop(c, "excluded");
    } else live.push(c);
  }
  live = live.filter((c) => (excludedPhones.has(c.phone) ? (drop(c, "excluded_phone"), false) : true));

  // Nearest first, so the copy kept on a duplicate is the closest one.
  live.sort((a, b) => a.miles - b.miles || LIST_ORDER.indexOf(a.list) - LIST_ORDER.indexOf(b.list) || a.line - b.line);

  const existingPhones = new Set(existing.map((e) => e.phone));
  const seenPhone = new Map();
  const seenNameAddr = new Map();
  for (const e of existing) if (e.address) seenNameAddr.set(`${norm(e.business)}|${addressKey(e.address)}`, { existing: true });
  const keep = [];
  for (const c of live) {
    if (dnc.has(c.phone)) { drop(c, "dnc"); continue; }
    if (existingPhones.has(c.phone)) { drop(c, "exists"); continue; }
    const first = seenPhone.get(c.phone);
    if (first) { drop(c, "dup_phone", { keptLine: first.line, keptBusiness: first.business }); continue; }
    const key = c.address ? `${norm(c.business)}|${addressKey(c.address)}` : null;
    const twin = key && seenNameAddr.get(key);
    if (twin) {
      drop(c, twin.existing ? "exists" : "dup_name_address", twin.existing ? {} : { keptLine: twin.line, keptBusiness: twin.business });
      continue;
    }
    seenPhone.set(c.phone, c);
    if (key) seenNameAddr.set(key, c);
    keep.push(c);
  }

  // Flags.
  for (const c of keep) {
    const n = norm(c.business);
    const review = REVIEW.find((r) => r.re.test(n));
    if (LARGE_FIRMS.some((re) => re.test(n))) {
      c.fit = "large_firm";
      c.fitReason = "Very large firm: likely not a fit";
    } else if (review) {
      c.fit = "review";
      c.fitReason = review.reason;
    } else c.fit = null;
  }

  // City split: each city (all three lists together) goes to one caller. A city that already
  // has an owner from an earlier import keeps it; otherwise the caller with the fewest new
  // callable leads so far takes it, walking from the nearest city out so both get close ones.
  const callerIds = new Set(callers.map((x) => x.id));
  const owner = new Map();
  const tally = new Map();
  for (const e of existing) {
    if (e.archived || !e.city || !callerIds.has(e.caller_id)) continue;
    const t = tally.get(e.city) || new Map();
    t.set(e.caller_id, (t.get(e.caller_id) || 0) + 1);
    tally.set(e.city, t);
  }
  for (const [city, t] of tally) owner.set(city, [...t.entries()].sort((a, b) => b[1] - a[1])[0][0]);

  const cityList = [];
  const byCity = new Map();
  for (const c of keep) {
    if (!byCity.has(c.city)) {
      byCity.set(c.city, { city: c.city, miles: c.miles, leads: [] });
      cityList.push(byCity.get(c.city));
    }
    byCity.get(c.city).leads.push(c);
  }
  cityList.sort((a, b) => a.miles - b.miles || a.city.localeCompare(b.city));
  const load = new Map(callers.map((x) => [x.id, 0]));
  for (const g of cityList) {
    const callable = g.leads.filter((c) => !c.fit).length;
    let id = owner.get(g.city);
    if (!id && callers.length) id = [...load.entries()].sort((a, b) => a[1] - b[1])[0][0]; // stable: ties keep the admin's order
    g.caller_id = id ?? null;
    if (id) load.set(id, load.get(id) + callable);
    for (const c of g.leads) c.caller_id = g.caller_id;
  }

  const leads = keep.map((c) => ({
    line: c.line, caller_id: c.caller_id, business: c.business, contact_name: c.owner, phone: c.phone, website: c.website,
    industry: LIST_INDUSTRY[c.list], state: c.state, list_name: c.list, niche: c.niche, address: c.address, email: c.email,
    city: c.city, distance_mi: c.miles, site_note: c.note, fit: c.fit, fit_reason: c.fitReason || null,
    priority: c.website ? 2 : 3,
  }));

  // Counts.
  const names = new Map(callers.map((x) => [x.id, x.name]));
  const reasons = Object.fromEntries(Object.keys(DROP_REASONS).map((k) => [k, 0]));
  for (const d of dropped) reasons[d.reason]++;
  const perList = Object.fromEntries(LIST_ORDER.map((k) => [k, { rows: 0, loaded: 0, callable: 0, flagged: 0, noWebsite: 0 }]));
  for (const c of cleaned) if (c.list) perList[c.list].rows++;
  const perCaller = callers.map((x) => ({ id: x.id, name: x.name, callable: 0, flagged: 0, noWebsite: 0, cities: 0, byList: Object.fromEntries(LIST_ORDER.map((k) => [k, 0])) }));
  const pc = new Map(perCaller.map((p) => [p.id, p]));
  for (const l of leads) {
    const L = perList[l.list_name];
    L.loaded++;
    if (l.fit) L.flagged++;
    else L.callable++;
    if (!l.website) L.noWebsite++;
    const p = pc.get(l.caller_id);
    if (!p) continue;
    if (l.fit) p.flagged++;
    else {
      p.callable++;
      p.byList[l.list_name]++;
    }
    if (!l.website) p.noWebsite++;
  }
  for (const g of cityList) if (pc.get(g.caller_id)) pc.get(g.caller_id).cities++;

  return {
    leads,
    dropped: dropped.sort((a, b) => a.line - b.line),
    cities: cityList.map((g) => ({
      city: g.city, miles: g.miles, caller_id: g.caller_id, caller: names.get(g.caller_id) || null, kept: Boolean(owner.get(g.city)),
      leads: g.leads.length, callable: g.leads.filter((c) => !c.fit).length,
    })),
    counts: {
      rows: rows.length,
      loaded: leads.length,
      callable: leads.filter((l) => !l.fit).length,
      flaggedLarge: leads.filter((l) => l.fit === "large_firm").length,
      flaggedReview: leads.filter((l) => l.fit === "review").length,
      noWebsite: leads.filter((l) => !l.website).length,
      dropped: dropped.length,
      reasons,
      perList,
      perCaller,
    },
  };
}

/* ------------------------------------------------------------------ handlers */

async function loadContext(db, body) {
  if (!Array.isArray(body.rows)) return { error: fail(422, "No rows to import. Choose the CSV files first.") };
  if (body.rows.length === 0) return { error: fail(422, "The files have no lead rows.") };
  if (body.rows.length > MAX_IMPORT_ROWS) return { error: fail(413, `At most ${MAX_IMPORT_ROWS} rows per import. Split the files into smaller batches.`) };
  const ids = Array.isArray(body.caller_ids) ? body.caller_ids.map(validId) : [];
  if (!ids.length || ids.length > 10 || ids.some((x) => !x) || new Set(ids).size !== ids.length) {
    return { error: fail(422, "Pick the callers to split the leads between.", { fields: { callers: "Pick at least one caller." } }) };
  }
  const found = await db.prepare(`SELECT id, first_name, display_name, active FROM callers WHERE id IN (${ids.map(() => "?").join(",")})`).bind(...ids).all();
  const byId = new Map(found.results.map((c) => [c.id, c]));
  if (ids.some((x) => !byId.get(x)?.active)) return { error: fail(422, "One of the chosen callers isn't an active caller.", { fields: { callers: "Pick active callers only." } }) };
  const callers = ids.map((x) => ({ id: x, name: shownName(byId.get(x)) }));
  const existing = (await db.prepare("SELECT phone, business, address, city, caller_id, archived_at FROM leads").all()).results
    .map((e) => ({ ...e, archived: Boolean(e.archived_at) }));
  const dnc = new Set((await db.prepare("SELECT phone FROM dnc").all()).results.map((r) => r.phone));
  return { callers, existing, dnc };
}

const summary = (plan) => ({
  counts: plan.counts,
  cities: plan.cities,
  dropped: plan.dropped,
  flagged: plan.leads.filter((l) => l.fit).map((l) => ({ line: l.line, business: l.business, list: l.list_name, city: l.city, fit: l.fit, reason: l.fit_reason })),
  sample: plan.leads.filter((l) => !l.fit).slice(0, 15).map((l) => ({
    business: l.business, list: l.list_name, niche: l.niche, city: l.city, miles: l.distance_mi, website: l.website, caller_id: l.caller_id,
  })),
});

export async function previewImport(env, user, body) {
  const ctx = await loadContext(env.CALLER_DB, body);
  if (ctx.error) return ctx.error;
  return ok(summary(planImport(body.rows, ctx)));
}

export async function commitImport(env, user, body) {
  const db = env.CALLER_DB;
  if (body.confirm !== true) return fail(400, "Preview the import and confirm it first.");
  const ctx = await loadContext(db, body);
  if (ctx.error) return ctx.error;
  const plan = planImport(body.rows, ctx);
  if (!Number.isInteger(body.expect) || body.expect !== plan.counts.loaded) {
    return fail(409, "The leads changed since the preview. Preview again before importing.", { code: "stale", counts: plan.counts });
  }
  const now = Date.now();
  const importId = `import-${new Date(now).toISOString().slice(0, 16).replace(/[-:T]/g, "")}`;
  let inserted = 0;
  const CHUNK = 50;
  for (let i = 0; i < plan.leads.length; i += CHUNK) {
    const stmts = plan.leads.slice(i, i + CHUNK).map((l) => db.prepare(
      `INSERT OR IGNORE INTO leads (caller_id, business, contact_name, phone, website, industry, outcome, priority, state,
         list_name, niche, address, email, city, distance_mi, site_note, fit, fresh, import_id, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, 'no_answer', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`,
    ).bind(l.caller_id, l.business, l.contact_name, l.phone, l.website, l.industry, l.priority, l.state,
      l.list_name, l.niche, l.address, l.email, l.city, l.distance_mi, l.site_note, l.fit, importId, now, now));
    const res = await db.batch(stmts);
    inserted += res.reduce((n, r) => n + Number(r?.meta?.changes || 0), 0);
  }
  const c = plan.counts;
  await audit(db, user, "leads_imported", importId,
    `${inserted} leads (${c.callable} callable, ${c.flaggedLarge} large firms, ${c.flaggedReview} held), ${c.dropped} rows dropped of ${c.rows}`);
  return ok({ importId, inserted, skipped: plan.leads.length - inserted, counts: c, cities: plan.cities }, 201);
}

/* ------------------------------------------------------------------ reassign */

export async function cityOwners(env) {
  const rows = await env.CALLER_DB.prepare(
    `SELECT l.city, MIN(l.distance_mi) AS miles, l.caller_id, c.first_name, c.display_name, COUNT(*) AS n, SUM(l.fresh) AS fresh
       FROM leads l JOIN callers c ON c.id = l.caller_id
      WHERE l.archived_at IS NULL AND l.city IS NOT NULL
      GROUP BY l.city, l.caller_id ORDER BY miles, l.city`,
  ).all();
  const cities = new Map();
  for (const r of rows.results) {
    const c = cities.get(r.city) || { city: r.city, miles: r.miles, owners: [] };
    c.owners.push({ caller_id: r.caller_id, name: shownName(r), leads: Number(r.n), fresh: Number(r.fresh || 0) });
    cities.set(r.city, c);
  }
  const callers = await env.CALLER_DB.prepare("SELECT id, first_name, display_name FROM callers WHERE active = 1 ORDER BY first_name").all();
  return ok({ cities: [...cities.values()], callers: callers.results.map((c) => ({ id: c.id, name: shownName(c) })) });
}

async function activeCaller(db, raw) {
  const id = validId(raw);
  if (!id) return null;
  return db.prepare("SELECT id, first_name, display_name FROM callers WHERE id = ? AND active = 1").bind(id).first();
}

/* Moves every live lead in a city to one caller. Call history stays with whoever made the calls. */
export async function assignCity(env, user, body) {
  const db = env.CALLER_DB;
  const city = typeof body.city === "string" ? cleanText(body.city).trim() : "";
  if (!city || city.length > 60) return fail(422, "Pick a city.");
  const to = await activeCaller(db, body.caller_id);
  if (!to) return fail(422, "Pick an active caller.", { fields: { caller_id: "Pick an active caller." } });
  const res = await db.prepare("UPDATE leads SET caller_id = ? WHERE city = ? AND archived_at IS NULL AND caller_id <> ?").bind(to.id, city, to.id).run();
  const moved = Number(res?.meta?.changes || 0);
  if (!moved) {
    const any = await db.prepare("SELECT 1 AS x FROM leads WHERE city = ? AND archived_at IS NULL").bind(city).first();
    if (!any) return fail(404, "No live leads in that city.");
  }
  await audit(db, user, "city_reassigned", `city:${city}`, `${moved} leads to caller:${to.id}`);
  return ok({ moved, caller: shownName(to) });
}

export async function assignLead(env, user, id, body) {
  const db = env.CALLER_DB;
  const lead = await db.prepare("SELECT id, caller_id FROM leads WHERE id = ?").bind(id).first();
  if (!lead) return fail(404, "Lead not found.");
  const to = await activeCaller(db, body.caller_id);
  if (!to) return fail(422, "Pick an active caller.", { fields: { caller_id: "Pick an active caller." } });
  await db.prepare("UPDATE leads SET caller_id = ? WHERE id = ?").bind(to.id, id).run();
  await audit(db, user, "lead_reassigned", `lead:${id}`, `caller:${lead.caller_id} -> caller:${to.id}`);
  return ok({ caller: shownName(to) });
}

/* Clear or set the "likely not a fit" / "held for review" flag on one lead. */
export async function setFit(env, user, id, body) {
  const db = env.CALLER_DB;
  const fit = body.fit === null || body.fit === "" ? null : body.fit;
  if (fit !== null && fit !== "large_firm" && fit !== "review") return fail(422, "Unknown flag.");
  const res = await db.prepare("UPDATE leads SET fit = ? WHERE id = ?").bind(fit, id).run();
  if (!Number(res?.meta?.changes || 0)) return fail(404, "Lead not found.");
  await audit(db, user, "lead_fit_changed", `lead:${id}`, fit || "cleared");
  return ok({ fit });
}
