/* Who is using the Command Center, and what they may see.

   The Command Center (/command and /api/command) has its OWN Cloudflare Access application,
   separate from the caller dashboard's, so a cold caller's sign-in can never open it:
   the token's audience must be COMMAND_ACCESS_AUD, and that must differ from the caller
   app's CF_ACCESS_AUD.

   Identity (fail closed, in this order):
     1. Local development only: COMMAND_DEV_EMAIL on localhost / 127.0.0.1 (never in production).
     2. The Access JWT must verify against CF_ACCESS_TEAM_DOMAIN + COMMAND_ACCESS_AUD
        (lib/caller/access.js: RS256 signature, audience, issuer, expiry).
        Missing settings, or COMMAND_ACCESS_AUD equal to the caller app's AUD -> 503 for everyone.
     3. CALLER_ADMIN_EMAILS must list at least one admin, or everyone is refused (503).
     4. Role: "admin" if the email is in CALLER_ADMIN_EMAILS. Otherwise "team": the Access
        policy is the allowlist. If COMMAND_TEAM_EMAILS is set it is a second lock, and anyone
        not on it (or the admin list) is refused with 403.
   No email address is written in this repository: all of them live in settings. */
import { verifyAccessJwt } from "../caller/access.js";
import { adminEmails, checkWrite, hmac, csrfSecret } from "../caller/auth.js";

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);
const CSRF_WINDOW_MS = 12 * 60 * 60 * 1000;

export function emailList(value) {
  return new Set(String(value || "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean));
}

export function commandDevEmail(request, env) {
  const email = String(env.COMMAND_DEV_EMAIL || "").trim().toLowerCase();
  if (!email) return null;
  return LOCAL_HOSTS.has(new URL(request.url).hostname) ? email : null;
}

/* Settings problems that stop sign-in entirely. Empty array = configured. */
export function accessProblems(env) {
  const out = [];
  const aud = String(env.COMMAND_ACCESS_AUD || "").trim();
  if (!String(env.CF_ACCESS_TEAM_DOMAIN || "").trim()) out.push("CF_ACCESS_TEAM_DOMAIN");
  if (!aud) out.push("COMMAND_ACCESS_AUD");
  else if (aud === String(env.CF_ACCESS_AUD || "").trim()) out.push("COMMAND_ACCESS_AUD must not equal CF_ACCESS_AUD");
  return out;
}

export const displayName = (email) => {
  const first = String(email).split("@")[0].split(/[._+-]/)[0].slice(0, 30);
  return first ? first.charAt(0).toUpperCase() + first.slice(1) : "Team";
};

/* Returns { user: { email, name, role } } or { status, error }. Never throws for bad input. */
export async function identifyCommand(request, env) {
  let email = commandDevEmail(request, env);
  if (!email) {
    if (accessProblems(env).length) return { status: 503, error: "Sign-in for the Command Center isn't set up yet." };
    const v = await verifyAccessJwt(request.headers.get("Cf-Access-Jwt-Assertion"), {
      CF_ACCESS_TEAM_DOMAIN: env.CF_ACCESS_TEAM_DOMAIN,
      CF_ACCESS_AUD: String(env.COMMAND_ACCESS_AUD).trim(),
    });
    if (!v.ok) {
      if (v.reason === "not-configured") return { status: 503, error: "Sign-in for the Command Center isn't set up yet." };
      return { status: 401, error: "Please sign in through Cloudflare Access." };
    }
    email = v.email;
  }
  const admins = adminEmails(env);
  if (!admins.size) return { status: 503, error: "No Command Center admins are set (CALLER_ADMIN_EMAILS)." };
  if (admins.has(email)) return { user: { email, name: displayName(email), role: "admin" } };
  const team = emailList(env.COMMAND_TEAM_EMAILS);
  if (team.size && !team.has(email)) return { status: 403, error: "Your email isn't on the Command Center team list." };
  return { user: { email, name: displayName(email), role: "team" } };
}

/* CSRF: the same scheme and secret as the caller dashboard (CALLER_CSRF_SECRET), with its own
   label so a caller-dashboard token is never valid here, and vice versa. */
export async function commandCsrfToken(env, email, now = Date.now()) {
  const secret = csrfSecret(env);
  if (!secret) return null;
  return hmac(secret, `command-csrf:v1:${email}:${Math.floor(now / CSRF_WINDOW_MS)}`);
}

export function checkCommandWrite(request, env, user, now = Date.now()) {
  return checkWrite(request, env, user, now, commandCsrfToken);
}
