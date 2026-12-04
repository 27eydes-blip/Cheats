/* Server-side Cloudflare Turnstile verification. */
import { allowedOrigins } from "./http.js";

/* Cloudflare's published test secrets (always pass; used in local development). */
const TEST_SECRETS = new Set([
  "1x0000000000000000000000000000000AA",
  "2x0000000000000000000000000000000AA",
  "3x0000000000000000000000000000000AA",
]);

/* True only if Cloudflare confirms the token AND it was solved on this site for `action`. */
/* One structured log line per failed verification, with the likely fix. Logs only public values
   (Turnstile error codes, the hostname/action Cloudflare reported); never the secret or the token. */
function logTurnstile(reason, info = {}) {
  console.warn(JSON.stringify({ event: "turnstile_failed", reason, ...info }));
}

export async function verifyTurnstile(env, request, token, ip, action) {
  const secret = env.TURNSTILE_SECRET_KEY;
  if (!secret) {
    console.error(JSON.stringify({ event: "turnstile_failed", reason: "config", hint: "TURNSTILE_SECRET_KEY is not set in Pages -> Settings -> Variables and Secrets." }));
    return false;
  }
  if (typeof token !== "string" || !token || token.length > 2048) {
    logTurnstile("no_token", { hint: "The visitor didn't complete the check. If this is frequent, the widget may not be loading: check TURNSTILE_SITE_KEY and the widget's hostnames." });
    return false;
  }
  const form = new FormData();
  form.append("secret", secret);
  form.append("response", token);
  if (ip) form.append("remoteip", ip);
  try {
    const res = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", { method: "POST", body: form });
    const out = await res.json();
    if (out?.success !== true) {
      const codes = Array.isArray(out?.["error-codes"]) ? out["error-codes"].map(String).slice(0, 5) : [];
      const hint = codes.includes("invalid-input-secret")
        ? "TURNSTILE_SECRET_KEY is wrong: copy the secret key of the same widget as TURNSTILE_SITE_KEY."
        : codes.includes("timeout-or-duplicate")
          ? "The token expired or was reused (visitor waited over 5 minutes or resubmitted). Usually harmless."
          : "Cloudflare rejected the token.";
      logTurnstile("rejected", { codes, hint });
      return false;
    }
    if (TEST_SECRETS.has(secret)) return true; // test keys return placeholder hostname/action
    const hosts = new Set([...allowedOrigins(request, env)].map((o) => {
      try { return new URL(o).hostname; } catch { return ""; }
    }));
    if (out.action !== action) {
      logTurnstile("wrong_action", { got: String(out.action || "").slice(0, 40), expected: action });
      return false;
    }
    if (!hosts.has(out.hostname)) {
      logTurnstile("wrong_hostname", {
        got: String(out.hostname || "").slice(0, 100),
        hint: "Solved on a hostname this site doesn't accept. Add it to ALLOWED_ORIGINS if it's yours, and to the widget's hostnames in Turnstile.",
      });
      return false;
    }
    return true;
  } catch (err) {
    console.error(JSON.stringify({ event: "turnstile_failed", reason: "network", error: err?.name || "Error", hint: "Couldn't reach Cloudflare's siteverify. Usually temporary." }));
    return false;
  }
}
