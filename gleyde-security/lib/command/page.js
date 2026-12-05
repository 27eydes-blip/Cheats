/* Guards the Command Center page and every file under /command (HTML, CSS, JS, fonts and the
   static runbook content) inside Pages itself, so they stay private even if the Cloudflare
   Access application is missing or misconfigured. Fails closed with a plain-text page.
   It needs no database: runbooks and Break glass load even when COMMAND_DB is down. */
import { SECURITY_HEADERS } from "../http.js";
import { CALLER_PAGE_HEADERS } from "../caller/page-headers.js";
import { identifyCommand } from "./auth.js";

export const COMMAND_PAGE_HEADERS = {
  ...CALLER_PAGE_HEADERS,
  "Permissions-Policy": "accelerometer=(), camera=(), geolocation=(), gyroscope=(), magnetometer=(), microphone=(), payment=(), usb=(), interest-cohort=()",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Cross-Origin-Resource-Policy": "same-origin",
};

function denied(status, message) {
  return new Response(`Gleyde Command Center\n\n${message}\n`, {
    status,
    headers: { ...SECURITY_HEADERS, ...COMMAND_PAGE_HEADERS, "Content-Type": "text/plain; charset=utf-8" },
  });
}

export async function guardCommandPage({ request, env, next }) {
  let who;
  try {
    who = await identifyCommand(request, env);
  } catch (err) {
    console.error("Command page auth error", err?.message || err);
    return denied(503, "Sign-in is unavailable right now. Please try again shortly.");
  }
  if (!who.user) return denied(who.status, who.error);
  const res = await next();
  const out = new Response(res.body, res);
  for (const [k, v] of Object.entries({ ...SECURITY_HEADERS, ...COMMAND_PAGE_HEADERS })) out.headers.set(k, v);
  return out;
}
