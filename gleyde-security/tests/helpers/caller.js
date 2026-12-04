/* Test kit for the caller dashboard: a real RS256 signing key standing in for Cloudflare
   Access, signed tokens, a database with the real caller migration, and request builders. */
import { _resetAccessKeyCache } from "../../lib/caller/access.js";
import { _resetSweep, handleCallerApi } from "../../lib/caller/api.js";
import { csrfToken } from "../../lib/caller/auth.js";
import { _resetRateLimitMemory } from "../../lib/ratelimit.js";
import { CALLER_MIGRATION, FakeD1 } from "./fake-d1.js";

export const TEAM = "gleyde-test.cloudflareaccess.com";
export const AUD = "a".repeat(64);
export const ORIGIN = "https://gleyde.test";
export const ADMIN = "sammy@gleyde.test";
export const SECRET = "change-me-to-a-long-random-string"; // the documented placeholder (33 chars)

const b64url = (bytes) => Buffer.from(bytes).toString("base64url");
const enc = (obj) => b64url(Buffer.from(JSON.stringify(obj)));

/* Two key pairs: the team's real key, and an attacker's key with the same kid. */
async function makeKey() {
  return crypto.subtle.generateKey(
    { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["sign", "verify"],
  );
}
export const teamKey = await makeKey();
export const attackerKey = await makeKey();
const teamJwk = { ...(await crypto.subtle.exportKey("jwk", teamKey.publicKey)), kid: "kid-1" };

export async function signJwt(claims = {}, { key = teamKey.privateKey, header = {} } = {}) {
  const now = Math.floor(Date.now() / 1000);
  const h = enc({ alg: "RS256", kid: "kid-1", typ: "JWT", ...header });
  const p = enc({ aud: [AUD], iss: `https://${TEAM}`, email: "caller@gleyde.test", iat: now, nbf: now, exp: now + 3600, sub: "u1", ...claims });
  const sig = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(`${h}.${p}`));
  return `${h}.${p}.${b64url(new Uint8Array(sig))}`;
}

/* Serves the Access certs URL; everything else goes to `inner` (e.g. the fake internet). */
export let certFetches = 0;
export function installAccessFetch(inner = globalThis.fetch) {
  certFetches = 0;
  globalThis.fetch = async (input, init) => {
    const url = String(input);
    if (url === `https://${TEAM}/cdn-cgi/access/certs`) {
      certFetches++;
      return Response.json({ keys: [teamJwk], public_cert: { kid: "kid-1", cert: "x" } });
    }
    if (inner) return inner(input, init);
    return new Response("offline", { status: 503 });
  };
}

export function makeEnv(over = {}) {
  return {
    CALLER_DB: new FakeD1(CALLER_MIGRATION),
    CF_ACCESS_TEAM_DOMAIN: TEAM,
    CF_ACCESS_AUD: AUD,
    CALLER_ADMIN_EMAILS: ADMIN,
    CALLER_CSRF_SECRET: SECRET,
    RATE_LIMIT_SALT: "salt",
    ...over,
  };
}

export async function addCaller(env, email, first) {
  const row = await env.CALLER_DB.prepare("INSERT INTO callers (email, first_name, active, created_at) VALUES (?, ?, 1, ?) RETURNING id")
    .bind(email, first, Date.now()).first();
  return row.id;
}

export function resetCallerState() {
  _resetRateLimitMemory();
  _resetAccessKeyCache();
  _resetSweep();
}

let ipN = 0;
/* Builds and sends a request as `email` (a signed token unless `token` is given).
   Writes get a valid Origin + CSRF token unless overridden. */
export async function send(env, method, path, { email = "caller@gleyde.test", body, token, headers = {}, raw, csrf, origin = ORIGIN, ip } = {}) {
  const h = { Accept: "application/json", "CF-Connecting-IP": ip ?? `198.51.100.${(ipN++ % 200) + 1}` };
  if (token !== null) h["Cf-Access-Jwt-Assertion"] = token ?? (await signJwt({ email }));
  let reqBody;
  if (method !== "GET") {
    if (origin) h.Origin = origin;
    h["Content-Type"] = "application/json";
    h["X-CSRF-Token"] = csrf ?? (await csrfToken(env, email));
    reqBody = raw ?? JSON.stringify(body ?? {});
  }
  const res = await handleCallerApi(new Request(`${ORIGIN}/api/caller/${path}`, { method, headers: { ...h, ...headers }, body: reqBody }), env);
  const type = res.headers.get("Content-Type") || "";
  const data = type.includes("json") ? await res.json() : await res.text();
  return { status: res.status, data, headers: res.headers };
}

export const goodLead = (over = {}) => ({
  business: "Smith Realty", contact_name: "Jane Smith", phone: "(517) 555-0142", website: "smithrealty.com",
  industry: "realestate", outcome: "interested", notes: "Wants to talk Friday.", next_step: "Call back", follow_up_on: "2026-12-01", priority: 1, ...over,
});
