/* Setup wizard and Preflight: the wizard's migration list matches the migrations folders, Preflight
   reports presence only (never a value), finds what is missing, reads applied migrations, and is
   admin-only. The Lobby reports the oldest unfinished setup step. */
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import { ADMIN, MEMBER, OUTSIDER, SECRET, installOutside, makeEnv, resetCommandState, send } from "./helpers/command.js";
import { CHECKLIST, MIGRATIONS, PHASES, oldestOpen } from "../public/command/js/content/checklist.js";
import { SETTINGS } from "../lib/command/api.js";

const SITE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
let env;
beforeEach(() => {
  resetCommandState();
  installOutside();
  env = makeEnv({ COMMAND_TEAM_EMAILS: `${MEMBER}` });
});

describe("Setup wizard content", () => {
  test("MIGRATIONS lists exactly the files in migrations-caller and migrations-command", () => {
    for (const key of ["caller", "command"]) {
      const files = readdirSync(path.join(SITE, `migrations-${key}`)).filter((f) => f.endsWith(".sql")).sort();
      assert.deepEqual(MIGRATIONS[key], files, key);
    }
  });
  test("every step has a phase, a click path or command, a verify test and a date", () => {
    const phaseIds = PHASES.map((p) => p.id);
    for (const c of CHECKLIST) {
      assert.ok(phaseIds.includes(c.phase), `${c.id} phase`);
      assert.ok(c.do.length > 0 && c.verify.length > 0, `${c.id} do/verify`);
      assert.match(c.since, /^\d{4}-\d{2}-\d{2}$/, c.id);
      for (const s of c.sets) assert.ok(s.startsWith("migrations:") || SETTINGS.some((x) => x.name === s), `${c.id} sets unknown ${s}`);
    }
  });
  test("every required setting is created by some step", () => {
    const made = new Set(CHECKLIST.flatMap((c) => c.sets));
    const notInWizard = SETTINGS.filter((s) => !s.optional && !made.has(s.name)).map((s) => s.name);
    // These already exist in production (they run the public site): the wizard doesn't create them.
    assert.deepEqual(notInWizard.sort(), ["ANTHROPIC_API_KEY", "CHAT_DB", "CONTACT_FROM_EMAIL", "CONTACT_TO_EMAIL", "RATE_LIMIT_SALT", "RESEND_API_KEY", "TURNSTILE_SECRET_KEY", "TURNSTILE_SITE_KEY"]);
  });
  test("oldestOpen picks the oldest unticked required step and skips optional ones", () => {
    const now = Date.parse("2026-12-05T12:00:00Z");
    const o = oldestOpen(new Set(), now);
    assert.equal(o.since, "2026-12-04");
    assert.equal(o.days, 1);
    assert.equal(o.open, CHECKLIST.filter((c) => !c.optional).length);
    const all = new Set(CHECKLIST.filter((c) => !c.optional).map((c) => c.id));
    assert.equal(oldestOpen(all, now), null, "optional steps never count");
  });
});

describe("Preflight API", () => {
  test("team members and outsiders are refused", async () => {
    assert.equal((await send(env, "GET", "admin/preflight", { email: MEMBER })).status, 403);
    assert.equal((await send(env, "GET", "admin/preflight", { email: OUTSIDER })).status, 403);
    assert.equal((await send(env, "GET", "admin/preflight", { token: null })).status, 401);
  });
  test("yes/no only: no setting's value appears in the response", async () => {
    const r = await send(env, "GET", "admin/preflight");
    assert.equal(r.status, 200);
    for (const v of [SECRET, "salt", env.COMMAND_ACCESS_AUD, env.CF_ACCESS_AUD, env.CF_ACCESS_TEAM_DOMAIN, ADMIN, MEMBER]) assert.ok(!r.text.includes(v), `leaks ${v}`);
    assert.equal(r.data.access.admins, 2);
    assert.equal(r.data.access.audDiffers, true);
  });
  test("reads applied migrations and lists what's missing", async () => {
    const r = await send(env, "GET", "admin/preflight");
    assert.deepEqual(r.data.migrations.caller.applied, MIGRATIONS.caller);
    assert.deepEqual(r.data.migrations.command.applied, MIGRATIONS.command);
    const what = r.data.missing.map((m) => m.what);
    assert.ok(what.includes("RATE_LIMIT_KV is not set"));
    assert.ok(!what.some((w) => /COMMAND_DB|CALLER_DB|migration/.test(w)));
    assert.equal(r.data.missing.find((m) => m.what === "RATE_LIMIT_KV is not set").step, "kv");
  });
  test("an unbound database, a matching audience and a dev-only setting are all flagged", async () => {
    env = makeEnv({ CALLER_DB: undefined, COMMAND_ACCESS_AUD: undefined, COMMAND_DEV_EMAIL: "x" });
    // With COMMAND_ACCESS_AUD unset nobody can sign in, so check the report function directly.
    const { preflightReport } = await import("../lib/command/api.js");
    const d = await preflightReport(env);
    const what = d.missing.map((m) => m.what);
    assert.ok(what.includes("CALLER_DB is not set"));
    assert.ok(what.includes("COMMAND_ACCESS_AUD is not set"));
    assert.ok(what.some((w) => /COMMAND_DEV_EMAIL is set/.test(w)));
    assert.equal(d.migrations.caller.connected, false);
    assert.equal(d.ready, false);
    const same = await preflightReport(makeEnv({ COMMAND_ACCESS_AUD: env.CF_ACCESS_AUD }));
    assert.ok(same.missing.some((m) => /equals CF_ACCESS_AUD/.test(m.what)));
  });
  test("a migration that wasn't applied shows as missing", async () => {
    env.CALLER_DB.raw.exec("ALTER TABLE leads DROP COLUMN state");
    const { preflightReport } = await import("../lib/command/api.js");
    const d = await preflightReport(env);
    assert.ok(d.missing.some((m) => m.what === "caller migration 0003_call_flow.sql not applied"));
  });
  test("viewing Preflight is logged under the admin's own email", async () => {
    await send(env, "GET", "admin/preflight");
    const rows = env.COMMAND_DB.rows("SELECT actor_email, action FROM admin_log WHERE action = 'admin.view_preflight'");
    assert.equal(rows.length, 1);
    assert.equal(rows[0].actor_email, ADMIN);
  });
});

describe("Lobby: oldest unfinished setup step", () => {
  test("comes from the ticks in the database", async () => {
    const first = (await send(env, "GET", "lobby", { email: MEMBER })).data.setup;
    assert.equal(first.source, "db");
    assert.equal(first.oldest.id, "secret-scan-backup");
    await send(env, "POST", "checklist/secret-scan-backup", { body: { done: true } });
    const after = (await send(env, "GET", "lobby", { email: MEMBER })).data.setup;
    assert.notEqual(after.oldest.id, "secret-scan-backup");
    assert.equal(after.oldest.open, first.oldest.open - 1);
  });
  test("without the database every step counts as open", async () => {
    env = makeEnv({ COMMAND_DB: undefined });
    const s = (await send(env, "GET", "lobby")).data.setup;
    assert.equal(s.source, "list");
    assert.equal(s.oldest.open, s.total);
  });
  test("an unreachable site is its own state, not 'down', and no token reaches the browser", async () => {
    const { installAccessFetch } = await import("./helpers/caller.js");
    installAccessFetch(async (url) => {
      if (String(url).startsWith("https://gleyde.com/")) throw new TypeError("fetch failed");
      return new Response("offline", { status: 503 });
    });
    env = makeEnv({ COMMAND_GITHUB_TOKEN: "ghp_" + "x".repeat(36), COMMAND_CF_API_TOKEN: "cf-token-value-123", COMMAND_CF_ACCOUNT_ID: "a".repeat(32) });
    const r = await send(env, "GET", "lobby");
    assert.equal(r.data.site.state, "unreachable");
    assert.equal(r.data.ciError, "unavailable");
    assert.equal(r.data.deploy.connected, true);
    assert.ok(!r.text.includes("ghp_") && !r.text.includes("cf-token-value"));
  });
});
