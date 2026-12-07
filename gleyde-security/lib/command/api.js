/* The Command Center API: /api/command/*. Routed by functions/api/command/[[path]].js.

   Every request, in order:
     1. per-IP burst limit (memory/KV) before any crypto or database work
     2. identity: Access JWT for the Command Center app (or local dev) -> 401/403/503, fail closed
     3. per-person rate limit
     4. writes only: same origin + X-CSRF-Token + JSON body under a size cap
     5. admin-only routes (/admin/*, checklist ticks, recording an authorization) -> 403 for team
   Every query is parameterized. Every change is written to admin_log under the signed-in email.
   Secrets are reported as set / not set, never their values. */
import { bodyError, json, readBody } from "../http.js";
import { rateLimitSubject } from "../ip.js";
import { rateLimited } from "../ratelimit.js";
import { redactSecrets } from "../chat/redact.js";
import { cleanText } from "../chat/validate.js";
import { normalizeDomain } from "../scan/net.js";
import { validDate, validId } from "../caller/validate.js";
import { adminEmails } from "../caller/auth.js";
import { accessProblems, checkCommandWrite, commandCsrfToken, emailList, identifyCommand } from "./auth.js";
import { deployments, github, siteStatus } from "./status.js";
import { OWNER_IDS } from "../../public/command/js/content/people.js";
import { AUTH_STAGES, STAGE_IDS, TASK_STATUSES } from "../../public/command/js/content/pipeline.js";
import { CHECKLIST, CHECKLIST_IDS, MIGRATIONS, oldestOpen } from "../../public/command/js/content/checklist.js";
import { STAGES as CALL_SCRIPT } from "../../public/caller/js/script-data.js";

const NOINDEX = { "X-Robots-Tag": "noindex, nofollow" };
const ok = (body, status = 200) => json({ ok: true, ...body }, status, NOINDEX);
export const fail = (status, error, extra = {}) => json({ ok: false, error, ...extra }, status, NOINDEX);
const tooMany = (sec) => json({ ok: false, error: "Too many requests. Please wait a moment." }, 429, { ...NOINDEX, "Retry-After": String(sec) });

const LIMITS = { ip: { max: 600, windowSec: 300 }, read: { max: 400, windowSec: 300 }, write: { max: 80, windowSec: 300 } };
const MAX_BODY = 8 * 1024;
const ONLINE_MS = 5 * 60 * 1000;
const STATUS_IDS = TASK_STATUSES.map((s) => s.id);

/* Every setting and binding the site's code reads, grouped by system. Names only. */
export const SETTINGS = [
  { name: "TURNSTILE_SITE_KEY", kind: "text", system: "Forms (Turnstile)" },
  { name: "TURNSTILE_SECRET_KEY", kind: "secret", system: "Forms (Turnstile)" },
  { name: "RESEND_API_KEY", kind: "secret", system: "Email (Resend)" },
  { name: "CONTACT_FROM_EMAIL", kind: "text", system: "Email (Resend)" },
  { name: "CONTACT_TO_EMAIL", kind: "text", system: "Email (Resend)" },
  { name: "RATE_LIMIT_SALT", kind: "secret", system: "Protection" },
  { name: "ALLOWED_ORIGINS", kind: "text", system: "Protection", optional: true },
  { name: "RATE_LIMIT_KV", kind: "binding", system: "Protection" },
  { name: "VERIFY_SECRET", kind: "secret", system: "Security Check", optional: true },
  { name: "GOOGLE_SAFE_BROWSING_KEY", kind: "secret", system: "Security Check", optional: true },
  { name: "ANTHROPIC_API_KEY", kind: "secret", system: "AI chat" },
  { name: "CHAT_DAILY_CAP", kind: "text", system: "AI chat", optional: true },
  { name: "CHAT_DB", kind: "binding", system: "AI chat" },
  { name: "CF_ACCESS_TEAM_DOMAIN", kind: "text", system: "Cloudflare Access" },
  { name: "CF_ACCESS_AUD", kind: "text", system: "Caller dashboard" },
  { name: "CALLER_ADMIN_EMAILS", kind: "text", system: "Caller dashboard + Command Center" },
  { name: "CALLER_CSRF_SECRET", kind: "secret", system: "Caller dashboard + Command Center" },
  { name: "CALLER_DB", kind: "binding", system: "Caller dashboard" },
  { name: "CALLER_TIMEZONE", kind: "text", system: "Caller dashboard", optional: true },
  { name: "PRACTICE_DAILY_CAP", kind: "text", system: "Caller dashboard", optional: true },
  { name: "PRACTICE_MONTHLY_CAP", kind: "text", system: "Caller dashboard", optional: true },
  { name: "COMMAND_ACCESS_AUD", kind: "text", system: "Command Center" },
  { name: "COMMAND_TEAM_EMAILS", kind: "text", system: "Command Center", optional: true },
  { name: "COMMAND_DB", kind: "binding", system: "Command Center" },
  { name: "COMMAND_GITHUB_TOKEN", kind: "secret", system: "Command Center", optional: true },
  { name: "COMMAND_CF_API_TOKEN", kind: "secret", system: "Command Center", optional: true },
  { name: "COMMAND_CF_ACCOUNT_ID", kind: "text", system: "Command Center", optional: true },
];
/* Must never be set in production. Reported so an admin notices if one is. */
const DEV_ONLY = ["CALLER_DEV_EMAIL", "COMMAND_DEV_EMAIL"];

/* ------------------------------------------------------------ validation */
function text(value, max, label, { required = false, multiline = false } = {}) {
  if (value !== undefined && value !== null && typeof value !== "string") return { error: `${label} must be text.` };
  let s = cleanText(value ?? "");
  if (!multiline) s = s.replace(/\s*\n\s*/g, " ");
  if (required && !s) return { error: `${label} is required.` };
  if (s.length > max) return { error: `${label} must be ${max} characters or fewer.` };
  if (!s) return { value: null };
  return { value: redactSecrets(s).text };
}
const date = (v, label) => (v === undefined || v === null || v === "" ? { value: null } : validDate(String(v)) ? { value: String(v) } : { error: `${label} must be a date (YYYY-MM-DD).` });
const pick = (v, list, label, fallback) => (v === undefined || v === null || v === "" ? { value: fallback } : list.includes(v) ? { value: v } : { error: `${label} isn't valid.` });

/* Validates only the fields present (partial updates) unless `full`. */
function collect(body, spec, full) {
  const out = {};
  const errors = {};
  for (const [key, fn] of Object.entries(spec)) {
    if (!full && !(key in body)) continue;
    const r = fn(body[key]);
    if (r.error) errors[key] = r.error;
    else out[key] = r.value;
  }
  return { out, errors };
}

const TASK_SPEC = {
  title: (v) => text(v, 140, "Title", { required: true }),
  owner: (v) => pick(v, OWNER_IDS, "Owner", null),
  due_on: (v) => date(v, "Due date"),
  status: (v) => pick(v, STATUS_IDS, "Status", "todo"),
  notes: (v) => text(v, 1000, "Notes", { multiline: true }),
};
const CLIENT_SPEC = {
  business: (v) => text(v, 120, "Business", { required: true }),
  contact_name: (v) => text(v, 80, "Contact name"),
  website: (v) => {
    if (v === undefined || v === null || v === "") return { value: null };
    const d = normalizeDomain(String(v));
    return d.host ? { value: d.host } : { error: "Website must be a public domain name, like example.com." };
  },
  stage: (v) => pick(v, STAGE_IDS, "Stage", "lead"),
  owner: (v) => pick(v, OWNER_IDS, "Owner", null),
  follow_up_on: (v) => date(v, "Follow-up date"),
  amount_cents: (v) => (v === undefined || v === null || v === "" ? { value: null } : Number.isInteger(v) && v >= 0 && v <= 10_000_000 ? { value: v } : { error: "Amount must be whole cents, 0 or more." }),
  notes: (v) => text(v, 2000, "Notes", { multiline: true }),
};

/* ---------------------------------------------------------------- helpers */
export async function log(db, user, action, target = null, detail = null) {
  await db.prepare("INSERT INTO admin_log (at, actor_email, actor_role, action, target, detail) VALUES (?, ?, ?, ?, ?, ?)")
    .bind(Date.now(), user.email, user.role, action, target, detail ? String(detail).slice(0, 500) : null).run();
}
const noDb = () => fail(503, "The Command Center database isn't connected yet. Runbooks and Break glass still work.");
const today = (now = Date.now()) => new Date(now - 5 * 3600_000).toISOString().slice(0, 10); // US Eastern-ish day; fine for "due today"

/* --------------------------------------------------------------- handlers */
async function me(env, user) {
  if (env.COMMAND_DB) {
    await env.COMMAND_DB.prepare(
      "INSERT INTO presence (email, name, last_seen) VALUES (?, ?, ?) ON CONFLICT(email) DO UPDATE SET name = excluded.name, last_seen = excluded.last_seen",
    ).bind(user.email, user.name, Date.now()).run().catch((err) => console.error("presence", err?.message || err));
  }
  return ok({
    user: { email: user.email, name: user.name, role: user.role },
    csrf: await commandCsrfToken(env, user.email),
    db: Boolean(env.COMMAND_DB),
  });
}

async function lobby(env, user) {
  const [site, cf, gh] = await Promise.all([siteStatus(env), deployments(env), github(env)]);
  const out = {
    site,
    deploy: cf.connected ? (cf.live ? { connected: true, live: cf.live } : { connected: true, error: cf.error || "none" }) : { connected: false },
    ci: gh.ci ? gh.ci[0] || null : null,
    ciError: gh.ciError || null,
    ghCheckedAt: gh.checkedAt || null,
    branches: (gh.branches || []).map((b) => ({ branch: b.branch, head: b.head, at: b.at, error: b.error || null })),
    db: Boolean(env.COMMAND_DB),
  };
  const db = env.COMMAND_DB;
  out.setup = await setupAge(db);
  if (db) {
    const t = today();
    const counts = await db.prepare(
      "SELECT SUM(CASE WHEN status != 'done' THEN 1 ELSE 0 END) AS open, SUM(CASE WHEN status != 'done' AND due_on = ? THEN 1 ELSE 0 END) AS due_today, " +
      "SUM(CASE WHEN status != 'done' AND due_on < ? THEN 1 ELSE 0 END) AS overdue, SUM(CASE WHEN status = 'blocked' THEN 1 ELSE 0 END) AS blocked FROM tasks",
    ).bind(t, t).first();
    out.tasks = { open: counts?.open || 0, dueToday: counts?.due_today || 0, overdue: counts?.overdue || 0, blocked: counts?.blocked || 0 };
    out.followups = (await db.prepare(
      "SELECT id, business, stage, owner, follow_up_on FROM clients WHERE follow_up_on IS NOT NULL AND follow_up_on <= ? AND stage NOT IN ('paid','lost') ORDER BY follow_up_on LIMIT 8",
    ).bind(t).all()).results;
    out.online = (await db.prepare("SELECT name, last_seen FROM presence WHERE last_seen > ? ORDER BY last_seen DESC").bind(Date.now() - ONLINE_MS).all()).results;
    out.pipeline = (await db.prepare("SELECT stage, COUNT(*) AS n FROM clients GROUP BY stage").all()).results;
  }
  if (user.role === "admin" && env.CALLER_DB) {
    out.callerFollowups = (await env.CALLER_DB.prepare(
      "SELECT COUNT(*) AS n FROM leads WHERE archived_at IS NULL AND follow_up_on IS NOT NULL AND follow_up_on <= ?",
    ).bind(today()).first().catch(() => null))?.n ?? null;
  }
  return ok(out);
}

async function feed(env) {
  const [cf, gh] = await Promise.all([deployments(env), github(env)]);
  return ok({
    repo: gh.repo,
    commits: gh.commits,
    branches: gh.branches,
    ci: gh.ci || [],
    ciError: gh.ciError || null,
    deploys: cf.connected && cf.recent ? cf.recent : [],
    cfConnected: Boolean(cf.connected),
    githubToken: gh.token,
  });
}

/* Tasks ------------------------------------------------------------------ */
async function listTasks(db) {
  return ok({ tasks: (await db.prepare("SELECT * FROM tasks ORDER BY CASE status WHEN 'done' THEN 1 ELSE 0 END, due_on IS NULL, due_on, id DESC LIMIT 500").all()).results });
}
async function saveTask(db, user, body, id = null) {
  const { out, errors } = collect(body, TASK_SPEC, id === null);
  if (Object.keys(errors).length) return fail(400, "Please check the highlighted fields.", { errors });
  if (id === null && !out.owner) return fail(400, "Please pick an owner.", { errors: { owner: "Pick an owner." } });
  const now = Date.now();
  if (id === null) {
    const row = await db.prepare(
      "INSERT INTO tasks (title, owner, due_on, status, notes, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?) RETURNING *",
    ).bind(out.title, out.owner, out.due_on, out.status, out.notes, user.email, now, now).first();
    await log(db, user, "task.create", `task:${row.id}`, out.title);
    return ok({ task: row }, 201);
  }
  const keys = Object.keys(out).filter((k) => k !== "owner" || out.owner);
  if (!keys.length) return fail(400, "Nothing to change.");
  const row = await db.prepare(`UPDATE tasks SET ${keys.map((k) => `${k} = ?`).join(", ")}, updated_at = ? WHERE id = ? RETURNING *`)
    .bind(...keys.map((k) => out[k]), now, id).first();
  if (!row) return fail(404, "Not found.");
  await log(db, user, "task.update", `task:${id}`, keys.map((k) => `${k}=${k === "notes" ? "…" : out[k]}`).join(", "));
  return ok({ task: row });
}
async function deleteTask(db, user, id) {
  const row = await db.prepare("DELETE FROM tasks WHERE id = ? RETURNING title").bind(id).first();
  if (!row) return fail(404, "Not found.");
  await log(db, user, "task.delete", `task:${id}`, row.title);
  return ok({});
}

/* Clients ---------------------------------------------------------------- */
const clientOut = (r) => r && ({ ...r, authorized: Boolean(r.auth_signed_on) });
async function listClients(db) {
  return ok({ clients: (await db.prepare("SELECT * FROM clients ORDER BY updated_at DESC LIMIT 500").all()).results.map(clientOut) });
}
const AUTH_BLOCK = "Active testing is blocked until a signed authorization (agreement + Exhibit A) is recorded. An admin records it on the client.";
async function saveClient(db, user, body, id = null) {
  const { out, errors } = collect(body, CLIENT_SPEC, id === null);
  if (Object.keys(errors).length) return fail(400, "Please check the highlighted fields.", { errors });
  const now = Date.now();
  if (id === null) {
    if (AUTH_STAGES.includes(out.stage)) return fail(409, AUTH_BLOCK, { blocked: "authorization" });
    const row = await db.prepare(
      "INSERT INTO clients (business, contact_name, website, stage, owner, follow_up_on, amount_cents, notes, created_by, created_at, updated_at) " +
      "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING *",
    ).bind(out.business, out.contact_name, out.website, out.stage, out.owner, out.follow_up_on, out.amount_cents, out.notes, user.email, now, now).first();
    await log(db, user, "client.create", `client:${row.id}`, `${out.business} (${out.stage})`);
    return ok({ client: clientOut(row) }, 201);
  }
  const current = await db.prepare("SELECT * FROM clients WHERE id = ?").bind(id).first();
  if (!current) return fail(404, "Not found.");
  if (out.stage && AUTH_STAGES.includes(out.stage) && !current.auth_signed_on) return fail(409, AUTH_BLOCK, { blocked: "authorization" });
  const keys = Object.keys(out);
  if (!keys.length) return fail(400, "Nothing to change.");
  const row = await db.prepare(`UPDATE clients SET ${keys.map((k) => `${k} = ?`).join(", ")}, updated_at = ? WHERE id = ? RETURNING *`)
    .bind(...keys.map((k) => out[k]), now, id).first();
  await log(db, user, out.stage && out.stage !== current.stage ? "client.stage" : "client.update", `client:${id}`,
    out.stage && out.stage !== current.stage ? `${current.stage} → ${out.stage}` : keys.join(", "));
  return ok({ client: clientOut(row) });
}
/* Admin only: record that the client signed the agreement and Exhibit A. No file is stored. */
async function recordAuthorization(db, user, id, body) {
  const signed = date(body.signed_on, "Signed date");
  const signer = text(body.signer, 80, "Signed by", { required: true });
  const ref = text(body.reference, 200, "Where the signed copy is filed", { required: true });
  const errors = {};
  if (signed.error || !signed.value) errors.signed_on = signed.error || "Signed date is required.";
  if (signer.error) errors.signer = signer.error;
  if (ref.error) errors.reference = ref.error;
  if (body.confirm !== true) errors.confirm = "Confirm you have the signed agreement and Exhibit A.";
  if (Object.keys(errors).length) return fail(400, "Please check the highlighted fields.", { errors });
  if (signed.value > today(Date.now() + 86400_000)) return fail(400, "The signed date can't be in the future.", { errors: { signed_on: "Can't be in the future." } });
  const now = Date.now();
  const row = await db.prepare(
    "UPDATE clients SET auth_signed_on = ?, auth_signer = ?, auth_reference = ?, auth_recorded_by = ?, auth_recorded_at = ?, " +
    "stage = CASE WHEN stage IN ('lead','booked') THEN 'authorized' ELSE stage END, updated_at = ? WHERE id = ? RETURNING *",
  ).bind(signed.value, signer.value, ref.value, user.email, now, now, id).first();
  if (!row) return fail(404, "Not found.");
  await log(db, user, "client.authorization", `client:${id}`, `signed ${signed.value} by ${signer.value}`);
  return ok({ client: clientOut(row) });
}
async function deleteClient(db, user, id) {
  const row = await db.prepare("DELETE FROM clients WHERE id = ? RETURNING business").bind(id).first();
  if (!row) return fail(404, "Not found.");
  await log(db, user, "client.delete", `client:${id}`, row.business);
  return ok({});
}

/* Checklist -------------------------------------------------------------- */
/* The oldest unfinished setup step. Without the database nothing can have been ticked, so every
   step counts as open (source "list"). */
async function setupAge(db) {
  let done = new Set();
  let source = "list";
  if (db) {
    try {
      done = new Set((await db.prepare("SELECT item_id FROM checklist_state WHERE done = 1").all()).results.map((r) => r.item_id));
      source = "db";
    } catch {
      source = "list";
    }
  }
  const o = oldestOpen(done);
  return { source, total: CHECKLIST.filter((c) => !c.optional).length, ...(o ? { oldest: o } : { oldest: null }) };
}

/* Preflight: is everything the setup wizard creates actually present? Yes/no only, never a value.
   Migrations are read from wrangler's d1_migrations table when it exists; otherwise from the
   tables and columns each migration creates (marked "by table"). */
const MIGRATION_MARKERS = {
  caller: { "0001_caller.sql": { table: "callers" }, "0002_accounts.sql": { table: "practice_scores" }, "0003_call_flow.sql": { table: "leads", column: "state" }, "0004_lead_import.sql": { table: "leads", column: "fresh" } },
  command: { "0001_command.sql": { table: "checklist_state" } },
};
async function migrationState(db, key) {
  const expected = MIGRATIONS[key];
  if (!db) return { connected: false, expected, applied: [], method: null };
  try {
    const rows = (await db.prepare("SELECT name FROM d1_migrations").all()).results.map((r) => r.name);
    return { connected: true, expected, applied: expected.filter((m) => rows.includes(m)), method: "d1_migrations" };
  } catch {
    /* no d1_migrations table: fall through to the markers */
  }
  try {
    const tables = new Set((await db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all()).results.map((r) => r.name));
    const applied = [];
    for (const m of expected) {
      const mark = MIGRATION_MARKERS[key][m];
      if (!mark || !tables.has(mark.table)) continue;
      if (mark.column) {
        const cols = (await db.prepare("SELECT name FROM pragma_table_info(?)").bind(mark.table).all()).results.map((c) => c.name);
        if (!cols.includes(mark.column)) continue;
      }
      applied.push(m);
    }
    return { connected: true, expected, applied, method: "by table" };
  } catch {
    return { connected: true, expected, applied: null, method: "unreadable" };
  }
}

const STEP_FOR = Object.fromEntries(CHECKLIST.flatMap((c) => (c.sets || []).map((n) => [n, c.id])));

export async function preflightReport(env) {
  const s = secretsStatus(env);
  const [caller, command] = await Promise.all([migrationState(env.CALLER_DB, "caller"), migrationState(env.COMMAND_DB, "command")]);
  const missing = [];
  for (const st of s.settings) if (!st.set && !st.optional) missing.push({ what: `${st.name} is not set`, step: STEP_FOR[st.name] || null, kind: st.kind });
  const audSet = Boolean(String(env.COMMAND_ACCESS_AUD || "").trim()) && Boolean(String(env.CF_ACCESS_AUD || "").trim());
  const audDiffers = audSet && String(env.COMMAND_ACCESS_AUD).trim() !== String(env.CF_ACCESS_AUD).trim();
  if (audSet && !audDiffers) missing.push({ what: "COMMAND_ACCESS_AUD equals CF_ACCESS_AUD: the Command Center refuses everyone until they differ", step: "settings-access", kind: "check" });
  if (s.access.admins === 0) missing.push({ what: "CALLER_ADMIN_EMAILS has no entries: nobody is an admin", step: "settings-people", kind: "check" });
  if (!s.access.teamLock) missing.push({ what: "COMMAND_TEAM_EMAILS is empty: anyone who passes Access gets in as a team member", step: "settings-people", kind: "check" });
  for (const name of s.devOnlySet) missing.push({ what: `${name} is set: development only, remove it in production`, step: null, kind: "danger" });
  for (const [key, m] of [["caller", caller], ["command", command]]) {
    const step = `${key}-migrations`;
    if (!m.connected) continue; // the missing binding is already listed
    if (m.applied === null) missing.push({ what: `Couldn't read which ${key} migrations are applied`, step, kind: "check" });
    else for (const f of m.expected.filter((x) => !m.applied.includes(x))) missing.push({ what: `${key} migration ${f} not applied`, step, kind: "migration" });
  }
  return {
    settings: s.settings,
    devOnlySet: s.devOnlySet,
    access: { teamDomain: !s.access.problems.includes("CF_ACCESS_TEAM_DOMAIN"), audSet, audDiffers, admins: s.access.admins, teamListed: s.access.teamListed },
    migrations: { caller, command },
    missing,
    ready: missing.filter((m) => m.kind !== "danger").length === 0 && s.devOnlySet.length === 0,
    checkedAt: Date.now(),
  };
}
async function getChecklist(db) {
  return ok({ state: (await db.prepare("SELECT item_id, done, done_by, done_at FROM checklist_state").all()).results });
}
async function tick(db, user, itemId, body) {
  if (!CHECKLIST_IDS.includes(itemId)) return fail(404, "Not found.");
  if (typeof body.done !== "boolean") return fail(400, "done must be true or false.");
  const now = Date.now();
  await db.prepare(
    "INSERT INTO checklist_state (item_id, done, done_by, done_at) VALUES (?, ?, ?, ?) ON CONFLICT(item_id) DO UPDATE SET done = excluded.done, done_by = excluded.done_by, done_at = excluded.done_at",
  ).bind(itemId, body.done ? 1 : 0, user.email, now).run();
  await log(db, user, body.done ? "checklist.done" : "checklist.undone", `checklist:${itemId}`);
  return ok({ item: { item_id: itemId, done: body.done ? 1 : 0, done_by: user.email, done_at: now } });
}

/* Search (database records; static pages are searched in the browser) ---- */
async function search(db, url) {
  const q = cleanText(url.searchParams.get("q") || "").slice(0, 60).trim();
  if (q.length < 2) return ok({ tasks: [], clients: [] });
  const like = `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
  const [tasks, clients] = await Promise.all([
    db.prepare("SELECT id, title, owner, status, due_on FROM tasks WHERE title LIKE ? ESCAPE '\\' OR notes LIKE ? ESCAPE '\\' ORDER BY updated_at DESC LIMIT 8").bind(like, like).all(),
    db.prepare("SELECT id, business, website, stage FROM clients WHERE business LIKE ? ESCAPE '\\' OR website LIKE ? ESCAPE '\\' OR contact_name LIKE ? ESCAPE '\\' ORDER BY updated_at DESC LIMIT 8").bind(like, like, like).all(),
  ]);
  return ok({ tasks: tasks.results, clients: clients.results });
}

/* Admin ------------------------------------------------------------------ */
export function secretsStatus(env) {
  const isSet = (name) => {
    const v = env[name];
    if (v === undefined || v === null) return false;
    return typeof v === "string" ? v.trim().length > 0 : true;
  };
  return {
    settings: SETTINGS.map((s) => ({ name: s.name, kind: s.kind, system: s.system, optional: Boolean(s.optional), set: isSet(s.name) })),
    devOnlySet: DEV_ONLY.filter(isSet),
    access: { problems: accessProblems(env), admins: adminEmails(env).size, teamLock: emailList(env.COMMAND_TEAM_EMAILS).size > 0, teamListed: emailList(env.COMMAND_TEAM_EMAILS).size },
  };
}

async function adminLog(db, url) {
  const before = validId(url.searchParams.get("before"));
  const rows = await db.prepare(`SELECT * FROM admin_log ${before ? "WHERE id < ?" : ""} ORDER BY id DESC LIMIT 100`).bind(...(before ? [before] : [])).all();
  return ok({ log: rows.results });
}

/* Read-only rollup of the caller dashboard's leads and calls. Never writes to CALLER_DB. */
async function adminLeads(env, user) {
  const db = env.CALLER_DB;
  if (!db) return ok({ connected: false });
  const t = today();
  const [byOutcome, calls, followups, recent] = await Promise.all([
    db.prepare("SELECT outcome, COUNT(*) AS n FROM leads WHERE archived_at IS NULL GROUP BY outcome").all(),
    db.prepare("SELECT SUM(CASE WHEN day = ? THEN 1 ELSE 0 END) AS today, COUNT(*) AS week FROM calls WHERE day >= ?").bind(t, new Date(Date.now() - 7 * 86400_000).toISOString().slice(0, 10)).first(),
    db.prepare("SELECT COUNT(*) AS n FROM leads WHERE archived_at IS NULL AND follow_up_on IS NOT NULL AND follow_up_on <= ?").bind(t).first(),
    db.prepare(
      "SELECT l.id, l.business, l.website, l.outcome, l.follow_up_on, l.updated_at, c.first_name AS caller FROM leads l JOIN callers c ON c.id = l.caller_id " +
      "WHERE l.archived_at IS NULL ORDER BY l.updated_at DESC LIMIT 25",
    ).all(),
  ]);
  if (env.COMMAND_DB) await log(env.COMMAND_DB, user, "admin.view_leads").catch(() => {});
  return ok({ connected: true, byOutcome: byOutcome.results, calls: { today: calls?.today || 0, week: calls?.week || 0 }, followupsDue: followups?.n || 0, recent: recent.results });
}

/* ------------------------------------------------------------------ router */
export async function handleCommandApi(request, env) {
  const url = new URL(request.url);
  const path = url.pathname.replace(/^\/api\/command\/?/, "").replace(/\/+$/, "");
  const method = request.method.toUpperCase();
  if (!["GET", "POST"].includes(method)) return json({ ok: false, error: "Method not allowed." }, 405, { ...NOINDEX, Allow: "GET, POST" });

  const ip = request.headers.get("CF-Connecting-IP") || "";
  if (await rateLimited(env, { name: "command-ip", subject: rateLimitSubject(ip), ...LIMITS.ip })) return tooMany(LIMITS.ip.windowSec);

  const who = await identifyCommand(request, env);
  if (!who.user) return fail(who.status, who.error);
  const user = who.user;
  const write = method === "POST";
  const lim = write ? LIMITS.write : LIMITS.read;
  if (await rateLimited(env, { name: write ? "command-w" : "command-r", subject: user.email, ...lim })) return tooMany(lim.windowSec);

  let body = {};
  if (write) {
    const bad = await checkCommandWrite(request, env, user);
    if (bad) return fail(bad.status, bad.error);
    const r = await readBody(request, { maxBytes: MAX_BODY });
    if (r.error) return bodyError(r.error);
    body = r.body;
  }

  const seg = path ? path.split("/") : [];
  const admin = user.role === "admin";
  const route = `${method} ${seg.map((s) => (/^\d+$/.test(s) ? ":id" : s)).join("/")}`;
  const id = validId(seg.find((s) => /^\d+$/.test(s)));
  const ADMIN_ROUTES = ["POST checklist/:item", "POST clients/:id/authorization", "POST clients/:id/delete"];
  const routeKey = seg[0] === "checklist" && seg.length === 2 ? "POST checklist/:item" : route;
  if ((seg[0] === "admin" || ADMIN_ROUTES.includes(routeKey)) && !admin) {
    if (env.COMMAND_DB) await log(env.COMMAND_DB, user, "denied", `${method} /${path}`).catch(() => {});
    return fail(403, "Only admins can do that.");
  }

  const db = env.COMMAND_DB;
  switch (routeKey) {
    case "GET me": return me(env, user);
    case "GET lobby": return lobby(env, user);
    case "GET admin/preflight": {
      if (env.COMMAND_DB) await log(env.COMMAND_DB, user, "admin.view_preflight").catch(() => {});
      return ok(await preflightReport(env));
    }
    case "GET feed": return feed(env);
    case "GET deploy": {
      const [cf, gh] = await Promise.all([deployments(env), github(env)]);
      return ok({ cf, branches: gh.branches, ci: gh.ci || [], ciError: gh.ciError || null });
    }
    case "GET library/script": return ok({ script: CALL_SCRIPT });
    case "GET admin/secrets": {
      if (db) await log(db, user, "admin.view_secrets_status").catch(() => {});
      return ok(secretsStatus(env));
    }
    case "GET admin/leads": return adminLeads(env, user);
  }
  if (!db) return noDb();
  switch (routeKey) {
    case "GET tasks": return listTasks(db);
    case "POST tasks": return saveTask(db, user, body);
    case "POST tasks/:id": return id ? saveTask(db, user, body, id) : fail(404, "Not found.");
    case "POST tasks/:id/delete": return id ? deleteTask(db, user, id) : fail(404, "Not found.");
    case "GET clients": return listClients(db);
    case "POST clients": return saveClient(db, user, body);
    case "POST clients/:id": return id ? saveClient(db, user, body, id) : fail(404, "Not found.");
    case "POST clients/:id/authorization": return id ? recordAuthorization(db, user, id, body) : fail(404, "Not found.");
    case "POST clients/:id/delete": return id ? deleteClient(db, user, id) : fail(404, "Not found.");
    case "GET checklist": return getChecklist(db);
    case "POST checklist/:item": return tick(db, user, seg[1], body);
    case "GET search": return search(db, url);
    case "GET admin/log": return adminLog(db, url);
    default: return fail(404, "Not found.");
  }
}
