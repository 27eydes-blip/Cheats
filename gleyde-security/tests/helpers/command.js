/* Test kit for the Command Center: reuses the caller kit's real RS256 "Access" key, and adds a
   database with the real Command Center migration plus request builders. */
import { _resetAccessKeyCache } from "../../lib/caller/access.js";
import { handleCommandApi } from "../../lib/command/api.js";
import { commandCsrfToken } from "../../lib/command/auth.js";
import { _resetStatusCache } from "../../lib/command/status.js";
import { _resetRateLimitMemory } from "../../lib/ratelimit.js";
import { AUD as CALLER_AUD, ORIGIN, TEAM, installAccessFetch, signJwt } from "./caller.js";
import { CALLER_MIGRATION, FakeD1 } from "./fake-d1.js";

export { CALLER_AUD, ORIGIN, TEAM, signJwt };
export const COMMAND_AUD = "c".repeat(64);
export const ADMIN = "sammy@gleyde.test";
export const ADMIN2 = "tristan@gleyde.test";
export const MEMBER = "mateo@gleyde.test";
export const OUTSIDER = "stranger@example.test";
export const CALLER = "caller@gleyde.test";
export const SECRET = "change-me-to-a-long-random-string";
export const COMMAND_MIGRATION = [new URL("../../migrations-command/0001_command.sql", import.meta.url)];

/* Fake outside world: the public site, GitHub and Cloudflare. Counts calls, records auth headers. */
export const outside = { calls: [], siteStatus: 200 };
export function installOutside() {
  outside.calls = [];
  installAccessFetch(async (input, init = {}) => {
    const url = String(input);
    const auth = init.headers?.Authorization || null;
    outside.calls.push({ url, auth });
    if (url.startsWith("https://gleyde.com/")) return new Response("ok", { status: outside.siteStatus });
    if (url.includes("/actions/workflows/gleyde-security.yml/runs")) {
      return Response.json({ workflow_runs: [{ created_at: "2026-12-05T10:00:00Z", head_branch: "overnight/combined", head_sha: "5b6af53aaaa", status: "completed", conclusion: "failure", event: "push", html_url: "https://github.com/x/y/actions/runs/1" }] });
    }
    if (url.startsWith("https://api.github.com/repos/") && url.includes("/commits?")) {
      return Response.json([{ sha: "5b6af53aaaaaaa", commit: { author: { name: "Dev", date: "2026-12-04T08:08:10Z" }, message: "Morning checklist\n\nbody" } }]);
    }
    if (url.startsWith("https://api.cloudflare.com/")) {
      return Response.json({ result: [{ created_on: "2026-12-04T07:22:15Z", environment: "production", deployment_trigger: { metadata: { branch: "main", commit_hash: "26f04b3f379", commit_message: "Gleyde site: add the caller dashboard", commit_dirty: true } }, latest_stage: { status: "success" } }] });
    }
    return new Response("offline", { status: 503 });
  });
}

export function makeEnv(over = {}) {
  return {
    COMMAND_DB: new FakeD1(COMMAND_MIGRATION),
    CALLER_DB: new FakeD1(CALLER_MIGRATION),
    CF_ACCESS_TEAM_DOMAIN: TEAM,
    CF_ACCESS_AUD: CALLER_AUD,
    COMMAND_ACCESS_AUD: COMMAND_AUD,
    CALLER_ADMIN_EMAILS: `${ADMIN}, ${ADMIN2}`,
    CALLER_CSRF_SECRET: SECRET,
    RATE_LIMIT_SALT: "salt",
    ...over,
  };
}

export function resetCommandState() {
  _resetRateLimitMemory();
  _resetAccessKeyCache();
  _resetStatusCache();
}

export const commandToken = (email, claims = {}, opts = {}) => signJwt({ email, aud: [COMMAND_AUD], ...claims }, opts);

let ipN = 0;
/* Sends a request as `email` with a Command Center token unless `token` is given (null = none). */
export async function send(env, method, path, { email = ADMIN, body, token, headers = {}, raw, csrf, origin = ORIGIN, host = ORIGIN } = {}) {
  const h = { Accept: "application/json", "CF-Connecting-IP": `203.0.113.${(ipN++ % 200) + 1}` };
  if (token !== null) h["Cf-Access-Jwt-Assertion"] = token ?? (await commandToken(email));
  let reqBody;
  if (method !== "GET") {
    if (origin) h.Origin = origin;
    h["Content-Type"] = "application/json";
    h["X-CSRF-Token"] = csrf ?? (await commandCsrfToken(env, email));
    reqBody = raw ?? JSON.stringify(body ?? {});
  }
  const res = await handleCommandApi(new Request(`${host}/api/command/${path}`, { method, headers: { ...h, ...headers }, body: reqBody }), env);
  const type = res.headers.get("Content-Type") || "";
  const data = type.includes("json") ? await res.json() : await res.text();
  return { status: res.status, data, headers: res.headers, text: JSON.stringify(data) };
}
