/* Command Center: who gets in, and who is refused. Each test is an attempt to get in or to
   reach something you shouldn't; the assertion is the safe outcome. Real signed tokens. */
import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";
import { onRequest as pageGuard } from "../functions/command/_middleware.js";
import { onRequest as apiRoute } from "../functions/api/command/[[path]].js";
import { csrfToken as callerCsrfToken } from "../lib/caller/auth.js";
import { attackerKey } from "./helpers/caller.js";
import {
  ADMIN, CALLER, CALLER_AUD, MEMBER, ORIGIN, OUTSIDER, commandToken, installOutside, makeEnv, resetCommandState, send, signJwt,
} from "./helpers/command.js";

let env;
beforeEach(() => {
  resetCommandState();
  installOutside();
  env = makeEnv();
});

const ROUTES = [["GET", "me"], ["GET", "lobby"], ["GET", "admin/preflight"], ["GET", "tasks"], ["GET", "clients"], ["GET", "feed"], ["GET", "admin/secrets"], ["GET", "admin/log"], ["GET", "admin/leads"], ["POST", "tasks"]];
const ADMIN_ONLY = [
  ["GET", "admin/secrets"], ["GET", "admin/log"], ["GET", "admin/leads"], ["GET", "admin/preflight"],
  ["POST", "checklist/kv", { done: true }], ["POST", "clients/1/authorization", { signed_on: "2026-12-01", signer: "Jo", reference: "Drive", confirm: true }],
  ["POST", "clients/1/delete", {}],
];

/* Runs the page guard; returns { status, body, reachedPage }. */
async function page(path, { token, host = ORIGIN, e = env } = {}) {
  let reachedPage = false;
  const headers = token ? { "Cf-Access-Jwt-Assertion": token } : {};
  const res = await pageGuard({
    request: new Request(`${host}${path}`, { headers }),
    env: e,
    next: async () => {
      reachedPage = true;
      return new Response("<!doctype html><title>Command</title>", { headers: { "Content-Type": "text/html" } });
    },
  });
  return { status: res.status, body: await res.text(), headers: res.headers, reachedPage };
}

describe("Fail closed: missing or unsafe Access settings refuse everyone", () => {
  for (const [label, over] of [
    ["no COMMAND_ACCESS_AUD", { COMMAND_ACCESS_AUD: "" }],
    ["no CF_ACCESS_TEAM_DOMAIN", { CF_ACCESS_TEAM_DOMAIN: "" }],
    ["COMMAND_ACCESS_AUD equal to the caller app's AUD", { COMMAND_ACCESS_AUD: CALLER_AUD }],
    ["no admins in CALLER_ADMIN_EMAILS", { CALLER_ADMIN_EMAILS: "" }],
    ["a team domain that isn't *.cloudflareaccess.com", { CF_ACCESS_TEAM_DOMAIN: "evil.example.com" }],
  ]) {
    test(`${label}: API 503 for an admin with a valid token`, async () => {
      env = makeEnv(over);
      const r = await send(env, "GET", "me", { email: ADMIN, token: over.COMMAND_ACCESS_AUD === CALLER_AUD ? await signJwt({ email: ADMIN, aud: [CALLER_AUD] }) : undefined });
      assert.equal(r.status, 503);
      assert.equal(r.data.ok, false);
    });
    test(`${label}: page 503 and the page is never served`, async () => {
      const p = await page("/command/", { token: await commandToken(ADMIN), e: makeEnv(over) });
      assert.equal(p.status, 503);
      assert.equal(p.reachedPage, false);
      assert.ok(!p.body.includes("<title>"));
    });
  }
});

describe("Not on the allowlist -> nothing", () => {
  for (const [method, path] of ROUTES) {
    test(`${method} /${path} with no token -> 401`, async () => {
      assert.equal((await send(env, method, path, { token: null })).status, 401);
    });
  }
  test("page with no token -> 401, page not served", async () => {
    const p = await page("/command/");
    assert.equal(p.status, 401);
    assert.equal(p.reachedPage, false);
  });
  test("every file under /command is guarded (CSS, JS, fonts, content)", async () => {
    for (const path of ["/command/cc.css", "/command/js/app.js", "/command/fonts/geist-var.woff2", "/command/js/content/systems.js", "/command/break-glass.html", "/command"]) {
      const p = await page(path);
      assert.equal(p.status, 401, path);
      assert.equal(p.reachedPage, false, path);
    }
  });
  test("a cold caller's caller-dashboard sign-in (caller app audience) -> 401 on API and page", async () => {
    const callerToken = await signJwt({ email: CALLER, aud: [CALLER_AUD] });
    assert.equal((await send(env, "GET", "me", { token: callerToken })).status, 401);
    assert.equal((await send(env, "GET", "tasks", { token: callerToken })).status, 401);
    const p = await page("/command/", { token: callerToken });
    assert.equal(p.status, 401);
    assert.equal(p.reachedPage, false);
  });
  test("even an ADMIN's caller-dashboard token doesn't open the Command Center", async () => {
    assert.equal((await send(env, "GET", "me", { token: await signJwt({ email: ADMIN, aud: [CALLER_AUD] }) })).status, 401);
  });
  test("a token signed by an attacker's key -> 401", async () => {
    assert.equal((await send(env, "GET", "me", { token: await commandToken(ADMIN, {}, { key: attackerKey.privateKey }) })).status, 401);
  });
  test("an expired token -> 401", async () => {
    const old = Math.floor(Date.now() / 1000) - 7200;
    assert.equal((await send(env, "GET", "me", { token: await commandToken(ADMIN, { iat: old, nbf: old, exp: old + 60 }) })).status, 401);
  });
  test("a token from another issuer -> 401", async () => {
    assert.equal((await send(env, "GET", "me", { token: await commandToken(ADMIN, { iss: "https://other.cloudflareaccess.com" }) })).status, 401);
  });
  test("alg none -> 401", async () => {
    const t = await commandToken(ADMIN);
    const [, p] = t.split(".");
    const none = `${Buffer.from(JSON.stringify({ alg: "none", kid: "kid-1" })).toString("base64url")}.${p}.`;
    assert.equal((await send(env, "GET", "me", { token: none })).status, 401);
  });
  test("with COMMAND_TEAM_EMAILS set, an Access-allowed email not on it -> 403 (API and page)", async () => {
    env = makeEnv({ COMMAND_TEAM_EMAILS: MEMBER });
    const r = await send(env, "GET", "me", { email: OUTSIDER });
    assert.equal(r.status, 403);
    const p = await page("/command/", { token: await commandToken(OUTSIDER), e: env });
    assert.equal(p.status, 403);
    assert.equal(p.reachedPage, false);
    assert.equal((await send(env, "GET", "me", { email: MEMBER })).status, 200);
    assert.equal((await send(env, "GET", "me", { email: ADMIN })).status, 200, "admins never need the team list");
  });
  test("COMMAND_DEV_EMAIL is ignored on a real hostname", async () => {
    env = makeEnv({ COMMAND_DEV_EMAIL: ADMIN });
    assert.equal((await send(env, "GET", "me", { token: null })).status, 401);
    const p = await page("/command/", { e: env });
    assert.equal(p.status, 401);
  });
  test("COMMAND_DEV_EMAIL works on localhost only, with the same role rules", async () => {
    env = makeEnv({ COMMAND_DEV_EMAIL: MEMBER });
    const r = await send(env, "GET", "me", { token: null, host: "http://localhost:8788" });
    assert.equal(r.status, 200);
    assert.equal(r.data.user.role, "team");
  });
});

describe("Team members are refused on admin-only pages", () => {
  for (const [method, path, body] of ADMIN_ONLY) {
    test(`team member: ${method} /${path} -> 403`, async () => {
      const r = await send(env, method, path, { email: MEMBER, body });
      assert.equal(r.status, 403);
      assert.match(r.data.error, /admins/i);
    });
    test(`admin: ${method} /${path} is allowed (not 403)`, async () => {
      const r = await send(env, method, path, { email: ADMIN, body });
      assert.notEqual(r.status, 403);
      assert.notEqual(r.status, 401);
    });
  }
  test("a refused team member's attempt is written to the admin log under their own email", async () => {
    await send(env, "GET", "admin/secrets", { email: MEMBER });
    const rows = env.COMMAND_DB.rows("SELECT actor_email, actor_role, action, target FROM admin_log WHERE action = 'denied'");
    assert.deepEqual(rows.map((r) => ({ ...r })), [{ actor_email: MEMBER, actor_role: "team", action: "denied", target: "GET /admin/secrets" }]);
  });
  test("team member can use the shared floors", async () => {
    for (const path of ["me", "lobby", "tasks", "clients", "checklist", "feed", "library/script"]) {
      assert.equal((await send(env, "GET", path, { email: MEMBER })).status, 200, path);
    }
  });
  test("roles come from the settings: admin vs team", async () => {
    assert.equal((await send(env, "GET", "me", { email: ADMIN })).data.user.role, "admin");
    assert.equal((await send(env, "GET", "me", { email: "TRISTAN@gleyde.test" })).data.user.role, "admin", "case-insensitive");
    assert.equal((await send(env, "GET", "me", { email: MEMBER })).data.user.role, "team");
  });
});

describe("Forged writes are refused (CSRF)", () => {
  const task = { title: "Set up Access", owner: "sammy" };
  test("no CSRF token -> 403", async () => {
    assert.equal((await send(env, "POST", "tasks", { body: task, csrf: "" })).status, 403);
  });
  test("a caller-dashboard CSRF token is not valid here", async () => {
    assert.equal((await send(env, "POST", "tasks", { body: task, csrf: await callerCsrfToken(env, ADMIN) })).status, 403);
  });
  test("another person's token -> 403", async () => {
    const { commandCsrfToken } = await import("../lib/command/auth.js");
    assert.equal((await send(env, "POST", "tasks", { body: task, csrf: await commandCsrfToken(env, MEMBER) })).status, 403);
  });
  test("cross-site Origin -> 403", async () => {
    assert.equal((await send(env, "POST", "tasks", { body: task, origin: "https://evil.example" })).status, 403);
  });
  test("missing Origin -> 403", async () => {
    assert.equal((await send(env, "POST", "tasks", { body: task, origin: null })).status, 403);
  });
  test("Sec-Fetch-Site cross-site -> 403", async () => {
    assert.equal((await send(env, "POST", "tasks", { body: task, headers: { "Sec-Fetch-Site": "cross-site" } })).status, 403);
  });
  test("no CSRF secret -> saving switched off (503), reading still works", async () => {
    env = makeEnv({ CALLER_CSRF_SECRET: "" });
    assert.equal((await send(env, "POST", "tasks", { body: task })).status, 503);
    assert.equal((await send(env, "GET", "tasks")).status, 200);
  });
  test("form-encoded body -> 415; oversized -> 413; PUT -> 405", async () => {
    assert.equal((await send(env, "POST", "tasks", { raw: "title=x", headers: { "Content-Type": "application/x-www-form-urlencoded" } })).status, 415);
    assert.equal((await send(env, "POST", "tasks", { raw: JSON.stringify({ title: "x".repeat(9000) }) })).status, 413);
    assert.equal((await send(env, "PUT", "tasks", { body: task })).status, 405);
  });
});

describe("Responses and headers", () => {
  test("API responses are noindex, no-store, nosniff, framing denied", async () => {
    const r = await send(env, "GET", "me");
    assert.match(r.headers.get("x-robots-tag"), /noindex/);
    assert.match(r.headers.get("cache-control"), /no-store/);
    assert.equal(r.headers.get("x-content-type-options"), "nosniff");
    assert.equal(r.headers.get("x-frame-options"), "DENY");
  });
  test("the page gets the strict CSP: no inline scripts, nothing but this origin", async () => {
    const p = await page("/command/", { token: await commandToken(ADMIN) });
    assert.equal(p.status, 200);
    assert.equal(p.reachedPage, true);
    const csp = p.headers.get("content-security-policy");
    assert.match(csp, /default-src 'none'/);
    assert.match(csp, /script-src 'self'/);
    assert.match(csp, /frame-ancestors 'none'/);
    assert.ok(!/unsafe-inline|unsafe-eval|\*|https:\/\//.test(csp), csp);
    assert.match(p.headers.get("strict-transport-security"), /max-age=63072000/);
    assert.equal(p.headers.get("referrer-policy"), "no-referrer");
  });
  test("an unexpected crash returns a generic 500, never a stack trace", async () => {
    const res = await apiRoute({ request: new Request(`${ORIGIN}/api/command/me`, { headers: { "Cf-Access-Jwt-Assertion": await commandToken(ADMIN) } }), env: { ...env, get CALLER_ADMIN_EMAILS() { throw new Error("boom at secret.js:1"); } } });
    assert.equal(res.status, 500);
    assert.ok(!(await res.text()).includes("boom"));
  });
});
