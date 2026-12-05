/* Command Center API behaviour: tasks, the client pipeline's authorization gate, the admin log,
   secrets status (names and yes/no only), server-side status reads, and database-down behaviour. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { beforeEach, describe, test } from "node:test";
import { ADMIN, ADMIN2, MEMBER, installOutside, makeEnv, outside, resetCommandState, send } from "./helpers/command.js";
import { SETTINGS } from "../lib/command/api.js";

let env;
beforeEach(() => {
  resetCommandState();
  installOutside();
  env = makeEnv();
});

const newClient = async (over = {}, email = MEMBER) => (await send(env, "POST", "clients", { email, body: { business: "Smith Realty", website: "https://smithrealty.com/", owner: "mateo", ...over } }));
const authorize = (id, email = ADMIN, over = {}) => send(env, "POST", `clients/${id}/authorization`, { email, body: { signed_on: "2026-12-01", signer: "Jane Smith", reference: "Shared drive / Clients / Smith", confirm: true, ...over } });

describe("Tasks board", () => {
  test("create, update, finish, delete; owners must be on the team", async () => {
    const c = await send(env, "POST", "tasks", { email: MEMBER, body: { title: "Write runbook", owner: "pierce", due_on: "2026-12-10" } });
    assert.equal(c.status, 201);
    assert.equal(c.data.task.created_by, MEMBER);
    const id = c.data.task.id;
    assert.equal((await send(env, "POST", `tasks/${id}`, { email: MEMBER, body: { status: "done" } })).data.task.status, "done");
    assert.equal((await send(env, "POST", "tasks", { body: { title: "x", owner: "not-on-team" } })).status, 400, "people not on the team can't own tasks");
    assert.equal((await send(env, "POST", "tasks", { body: { title: "x", owner: "sammy", due_on: "2026-02-30" } })).status, 400);
    assert.equal((await send(env, "POST", "tasks", { body: { title: "", owner: "sammy" } })).status, 400);
    assert.equal((await send(env, "POST", `tasks/${id}/delete`, { email: MEMBER })).status, 200);
    assert.equal((await send(env, "GET", "tasks")).data.tasks.length, 0);
  });
  test("secrets pasted into notes are redacted before they are saved", async () => {
    const key = ["sk", "ant", "api03", "A".repeat(40)].join("-");
    const r = await send(env, "POST", "tasks", { body: { title: "Rotate key", owner: "sammy", notes: `the key is ${key}` } });
    assert.ok(!r.text.includes(key));
    assert.ok(!JSON.stringify(env.COMMAND_DB.rows("SELECT * FROM tasks")).includes(key));
  });
  test("SQL-looking input is just text", async () => {
    const r = await send(env, "POST", "tasks", { body: { title: "x'); DROP TABLE tasks; --", owner: "sammy" } });
    assert.equal(r.status, 201);
    assert.equal(env.COMMAND_DB.rows("SELECT COUNT(*) AS n FROM tasks")[0].n, 1);
  });
});

describe("Client pipeline: Active Testing is blocked until a signed authorization is recorded", () => {
  test("a new client can't start in an authorized stage", async () => {
    for (const stage of ["authorized", "testing", "report", "fixes", "paid"]) {
      const r = await newClient({ stage }, ADMIN);
      assert.equal(r.status, 409, stage);
      assert.equal(r.data.blocked, "authorization");
    }
  });
  test("moving to Active testing without an authorization -> 409, even for an admin", async () => {
    const id = (await newClient()).data.client.id;
    assert.equal((await send(env, "POST", `clients/${id}`, { email: MEMBER, body: { stage: "booked" } })).status, 200);
    const r = await send(env, "POST", `clients/${id}`, { email: ADMIN, body: { stage: "testing" } });
    assert.equal(r.status, 409);
    assert.match(r.data.error, /Active testing is blocked/);
    assert.equal(env.COMMAND_DB.rows("SELECT stage FROM clients WHERE id = ?", id)[0].stage, "booked");
  });
  test("the database itself refuses it too (defence in depth)", () => {
    assert.throws(() => env.COMMAND_DB.raw.prepare(
      "INSERT INTO clients (business, stage, created_by, created_at, updated_at) VALUES ('X', 'testing', 'a', 1, 1)",
    ).run(), /CHECK constraint/);
  });
  test("recording the authorization needs every field and a confirmation", async () => {
    const id = (await newClient()).data.client.id;
    assert.equal((await authorize(id, ADMIN, { confirm: false })).status, 400);
    assert.equal((await authorize(id, ADMIN, { reference: "" })).status, 400);
    assert.equal((await authorize(id, ADMIN, { signed_on: "2999-01-01" })).status, 400);
  });
  test("once an admin records it, the client moves to Authorized and testing is allowed", async () => {
    const id = (await newClient()).data.client.id;
    const a = await authorize(id, ADMIN2);
    assert.equal(a.status, 200);
    assert.equal(a.data.client.stage, "authorized");
    assert.equal(a.data.client.auth_recorded_by, ADMIN2);
    assert.equal((await send(env, "POST", `clients/${id}`, { email: MEMBER, body: { stage: "testing" } })).status, 200);
  });
  test("website is normalized; private or junk hosts are refused", async () => {
    assert.equal((await newClient()).data.client.website, "smithrealty.com");
    assert.equal((await newClient({ website: "http://127.0.0.1" })).status, 400);
    assert.equal((await newClient({ website: "localhost" })).status, 400);
  });
});

describe("Admin log: every change under the person's own login", () => {
  test("creates, stage changes and authorizations are logged with email and role", async () => {
    const t = await send(env, "POST", "tasks", { email: MEMBER, body: { title: "T", owner: "mateo" } });
    const id = (await newClient({}, MEMBER)).data.client.id;
    await send(env, "POST", `clients/${id}`, { email: MEMBER, body: { stage: "booked" } });
    await authorize(id, ADMIN);
    await send(env, "POST", "checklist/kv", { email: ADMIN2, body: { done: true } });
    const rows = env.COMMAND_DB.rows("SELECT actor_email, actor_role, action, target FROM admin_log ORDER BY id").map((r) => ({ ...r }));
    assert.deepEqual(rows, [
      { actor_email: MEMBER, actor_role: "team", action: "task.create", target: `task:${t.data.task.id}` },
      { actor_email: MEMBER, actor_role: "team", action: "client.create", target: `client:${id}` },
      { actor_email: MEMBER, actor_role: "team", action: "client.stage", target: `client:${id}` },
      { actor_email: ADMIN, actor_role: "admin", action: "client.authorization", target: `client:${id}` },
      { actor_email: ADMIN2, actor_role: "admin", action: "checklist.done", target: "checklist:kv" },
    ]);
    const log = await send(env, "GET", "admin/log", { email: ADMIN });
    assert.equal(log.data.log.length, 5);
  });
  test("checklist ticks only accept known items", async () => {
    assert.equal((await send(env, "POST", "checklist/not-a-step", { body: { done: true } })).status, 404);
    assert.equal((await send(env, "POST", "checklist/kv", { body: { done: "yes" } })).status, 400);
  });
});

describe("Secrets status: names and yes/no only, never values", () => {
  test("no value of any setting appears in the response", async () => {
    const values = {
      RESEND_API_KEY: "re_TESTVALUE_ShouldNeverAppear_1234", ANTHROPIC_API_KEY: "VALUE-ANTHROPIC-should-not-leak",
      TURNSTILE_SECRET_KEY: "VALUE-TURNSTILE-should-not-leak", COMMAND_GITHUB_TOKEN: "VALUE-GITHUB-should-not-leak",
      COMMAND_CF_API_TOKEN: "VALUE-CF-should-not-leak", RATE_LIMIT_SALT: "VALUE-SALT-should-not-leak",
    };
    env = makeEnv(values);
    const r = await send(env, "GET", "admin/secrets", { email: ADMIN });
    assert.equal(r.status, 200);
    for (const v of [...Object.values(values), env.CALLER_CSRF_SECRET, ADMIN, ADMIN2]) assert.ok(!r.text.includes(v), `leaked ${v.slice(0, 12)}`);
    const byName = Object.fromEntries(r.data.settings.map((s) => [s.name, s.set]));
    assert.equal(byName.RESEND_API_KEY, true);
    assert.equal(byName.GOOGLE_SAFE_BROWSING_KEY, false);
    assert.equal(byName.COMMAND_DB, true);
    assert.equal(r.data.access.admins, 2);
    for (const s of r.data.settings) assert.deepEqual(Object.keys(s).sort(), ["kind", "name", "optional", "set", "system"]);
  });
  test("flags dev-only settings if someone set them in production", async () => {
    env = makeEnv({ CALLER_DEV_EMAIL: "x@y.z" });
    assert.deepEqual((await send(env, "GET", "admin/secrets")).data.devOnlySet, ["CALLER_DEV_EMAIL"]);
  });
  test("the list names every env var the site's code reads", () => {
    const src = ["functions/api/contact.js", "functions/api/scan.js", "functions/api/deep-scan.js", "functions/api/verify.js", "functions/api/config.js",
      "functions/api/chat/index.js", "lib/chat/reply.js", "lib/caller/auth.js", "lib/caller/access.js", "lib/caller/api.js", "lib/caller/accounts.js",
      "lib/caller/practice.js", "lib/caller/time.js", "lib/ratelimit.js", "lib/email.js", "lib/http.js", "lib/turnstile.js", "lib/scanner.js", "lib/command/api.js", "lib/command/auth.js", "lib/command/status.js"]
      .map((f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8")).join("\n");
    const used = new Set([...src.matchAll(/env\.([A-Z][A-Z0-9_]+)/g)].map((m) => m[1]));
    const listed = new Set([...SETTINGS.map((s) => s.name), "CALLER_DEV_EMAIL", "COMMAND_DEV_EMAIL", "COMMAND_GITHUB_REPO", "COMMAND_GITHUB_BRANCHES", "COMMAND_SITE_URL"]);
    assert.deepEqual([...used].filter((n) => !listed.has(n)), []);
  });
});

describe("Server-side status (GitHub, Cloudflare, uptime): tokens never reach the browser", () => {
  test("lobby shows site, deploy and CI; tokens are only sent to their own APIs", async () => {
    env = makeEnv({ COMMAND_GITHUB_TOKEN: "GHTOKEN-value-1234567890", COMMAND_CF_API_TOKEN: "CFTOKEN-value-1234567890", COMMAND_CF_ACCOUNT_ID: "b".repeat(32) });
    const r = await send(env, "GET", "lobby", { email: MEMBER });
    assert.equal(r.status, 200);
    assert.equal(r.data.site.ok, true);
    assert.equal(r.data.deploy.live.commit, "26f04b3");
    assert.equal(r.data.ci.conclusion, "failure");
    assert.ok(!r.text.includes("TOKEN-value"));
    for (const c of outside.calls) {
      if (c.auth?.includes("GHTOKEN")) assert.ok(c.url.startsWith("https://api.github.com/"), c.url);
      if (c.auth?.includes("CFTOKEN")) assert.ok(c.url.startsWith("https://api.cloudflare.com/"), c.url);
    }
    const feed = await send(env, "GET", "feed", { email: MEMBER });
    assert.equal(feed.data.commits[0].sha, "5b6af53");
    assert.equal(feed.data.commits[0].message, "Morning checklist");
    assert.ok(!feed.text.includes("TOKEN-value"));
  });
  test("without tokens, deploy says not connected instead of failing", async () => {
    const r = await send(env, "GET", "lobby");
    assert.equal(r.data.deploy.connected, false);
  });
  test("site down is reported, not thrown", async () => {
    outside.siteStatus = 502;
    const r = await send(env, "GET", "lobby");
    assert.equal(r.data.site.ok, false);
    assert.equal(r.data.site.status, 502);
    outside.siteStatus = 200;
  });
  test("a bad COMMAND_SITE_URL can't point the uptime check at http or elsewhere unsafely", async () => {
    env = makeEnv({ COMMAND_SITE_URL: "http://169.254.169.254/" });
    const r = await send(env, "GET", "lobby");
    assert.equal(r.data.site.url, "https://gleyde.com/");
  });
});

describe("Database down: the building stays open", () => {
  test("me, lobby, feed, library and secrets status still work with no database", async () => {
    env = makeEnv({ COMMAND_DB: undefined });
    for (const path of ["me", "lobby", "feed", "library/script", "admin/secrets"]) assert.equal((await send(env, "GET", path)).status, 200, path);
  });
  test("database pages answer a friendly 503", async () => {
    env = makeEnv({ COMMAND_DB: undefined });
    const r = await send(env, "GET", "tasks");
    assert.equal(r.status, 503);
    assert.match(r.data.error, /Runbooks and Break glass still work/);
  });
});

describe("Admin rollup of the caller dashboard (read-only)", () => {
  test("counts and recent leads for admins; never writes to the caller database", async () => {
    const db = env.CALLER_DB;
    db.raw.exec("INSERT INTO callers (email, first_name, active, created_at) VALUES ('c@x.test', 'Casey', 1, 1)");
    db.raw.exec("INSERT INTO leads (caller_id, business, phone, outcome, created_at, updated_at) VALUES (1, 'Acme Dental', '5175550100', 'interested', 1, 1)");
    const before = db.raw.prepare("SELECT COUNT(*) AS n FROM audit_log").get().n;
    const r = await send(env, "GET", "admin/leads", { email: ADMIN });
    assert.equal(r.status, 200);
    assert.equal(r.data.recent[0].business, "Acme Dental");
    assert.equal(r.data.recent[0].caller, "Casey");
    assert.ok(!r.text.includes("5175550100"), "no phone numbers in the rollup");
    assert.ok(!r.text.includes("c@x.test"), "no caller emails in the rollup");
    assert.equal(db.raw.prepare("SELECT COUNT(*) AS n FROM audit_log").get().n, before);
  });
  test("the call script is served from the caller dashboard's own file (one source of truth)", async () => {
    const r = await send(env, "GET", "library/script", { email: MEMBER });
    assert.equal(r.data.script[0].id, "opening");
  });
});

describe("Search", () => {
  test("finds tasks and clients; % and _ are literal", async () => {
    await send(env, "POST", "tasks", { body: { title: "Rotate the Resend key", owner: "sammy" } });
    await newClient({ business: "Lakeside Law" });
    const r = await send(env, "GET", "search?q=resend");
    assert.equal(r.data.tasks.length, 1);
    assert.equal((await send(env, "GET", "search?q=lakeside")).data.clients.length, 1);
    assert.equal((await send(env, "GET", "search?q=%25%25")).data.tasks.length, 0);
  });
});
