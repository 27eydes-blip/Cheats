/* Who is calling, what they may do, and request-forgery protection for the dashboard.

   Identity (fail closed, in this order):
     1. Local development only: CALLER_DEV_EMAIL is honoured when the request is for
        localhost / 127.0.0.1. Cloudflare never routes those hostnames to a deployed site,
        and the variable is never set in production (see .dev.vars.example).
     2. Otherwise the Cloudflare Access JWT must verify (lib/caller/access.js).
     3. The verified email must be an admin (CALLER_ADMIN_EMAILS) or an ACTIVE row in
        `callers`. Access is the first allowlist; this table is the second, so removing a
        caller in the dashboard locks them out even before the Access policy is updated.

   CSRF: Access signs people in with a cookie, which a browser attaches to cross-site
   requests too. So every write must (a) come from this site's own origin, (b) be JSON, and
   (c) carry X-CSRF-Token: an HMAC of the caller's email and a 12-hour window, keyed with
   CALLER_CSRF_SECRET. Another site can't read or compute it. */
import { verifyAccessJwt } from "./access.js";
import { allowedOrigins } from "../http.js";

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);
const CSRF_WINDOW_MS = 12 * 60 * 60 * 1000;

export function adminEmails(env) {
  return new Set(String(env.CALLER_ADMIN_EMAILS || "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean));
}

export function devEmail(request, env) {
  const email = String(env.CALLER_DEV_EMAIL || "").trim().toLowerCase();
  if (!email) return null;
  return LOCAL_HOSTS.has(new URL(request.url).hostname) ? email : null;
}

const titleCase = (s) => s.charAt(0).toUpperCase() + s.slice(1);

/* Returns { user: { id, email, first_name, role } } or { status, error }. */
export async function identify(request, env) {
  let email = devEmail(request, env);
  let signedInAt = null; // when this Access session began (the token's iat), for "last sign-in"
  if (!email) {
    const v = await verifyAccessJwt(request.headers.get("Cf-Access-Jwt-Assertion"), env);
    if (!v.ok) {
      if (v.reason === "not-configured") return { status: 503, error: "Sign-in for the caller dashboard isn't set up yet." };
      return { status: 401, error: "Please sign in through Cloudflare Access." };
    }
    email = v.email;
    if (typeof v.claims.iat === "number") signedInAt = v.claims.iat * 1000;
  }
  const db = env.CALLER_DB;
  if (!db) return { status: 503, error: "The caller database isn't connected yet." };

  if (adminEmails(env).has(email)) {
    // Admins are defined by the setting, so make sure they always have an active row.
    const name = titleCase(email.split("@")[0].split(/[._+-]/)[0].slice(0, 40)) || "Admin";
    await db.prepare(
      "INSERT INTO callers (email, first_name, active, created_at) VALUES (?, ?, 1, ?) " +
      "ON CONFLICT(email) DO UPDATE SET active = 1, removed_at = NULL",
    ).bind(email, name, Date.now()).run();
    const row = await db.prepare("SELECT id, email, first_name FROM callers WHERE email = ?").bind(email).first();
    return { user: { ...row, role: "admin", signedInAt } };
  }
  const row = await db.prepare("SELECT id, email, first_name FROM callers WHERE email = ? AND active = 1").bind(email).first();
  if (!row) return { status: 403, error: "Your email isn't on the caller list. Ask an admin to add you." };
  return { user: { ...row, role: "caller", signedInAt } };
}

/* ------------------------------------------------------------------ CSRF */
const enc = new TextEncoder();

export function csrfSecret(env) {
  const s = String(env.CALLER_CSRF_SECRET || "");
  return s.length >= 32 ? s : null;
}

export async function hmac(secret, text) {
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", key, enc.encode(text)));
  return btoa(String.fromCharCode(...sig)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export async function csrfToken(env, email, now = Date.now()) {
  const secret = csrfSecret(env);
  if (!secret) return null;
  return hmac(secret, `caller-csrf:v1:${email}:${Math.floor(now / CSRF_WINDOW_MS)}`);
}

export function sameString(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/* Returns null when the write may go ahead, else { status, error }.
   `tokenFor` lets the Command Center reuse this check with its own token label. */
export async function checkWrite(request, env, user, now = Date.now(), tokenFor = csrfToken) {
  // A browser always sends Origin on a POST/DELETE fetch; a missing one is refused.
  const origin = request.headers.get("Origin");
  if (!origin || !allowedOrigins(request, env).has(origin)) return { status: 403, error: "Forbidden." };
  const site = request.headers.get("Sec-Fetch-Site");
  if (site && site !== "same-origin") return { status: 403, error: "Forbidden." };
  if (!csrfSecret(env)) return { status: 503, error: "Saving is switched off until the dashboard's CSRF secret is set." };
  const sent = request.headers.get("X-CSRF-Token") || "";
  for (const t of [now, now - CSRF_WINDOW_MS]) {
    if (sameString(sent, await tokenFor(env, user.email, t))) return null;
  }
  return { status: 403, error: "Your session expired. Please reload the page." };
}

/* ------------------------------------------------------------- rate limits */
/* Counts one hit and returns true when `key` is over `max` in the current window.
   D1 runs one write at a time, so this upsert is an exact counter across isolates. */
export async function overLimit(db, key, max, windowSec, now = Date.now()) {
  const windowId = Math.floor(now / 1000 / windowSec);
  const row = await db.prepare(
    "INSERT INTO rate_limits (key, count, expires_at) VALUES (?, 1, ?) " +
    "ON CONFLICT(key) DO UPDATE SET count = count + 1 RETURNING count",
  ).bind(`${key}:${windowId}`, (windowId + 1) * windowSec * 1000).first();
  return Number(row?.count || 0) > max;
}
