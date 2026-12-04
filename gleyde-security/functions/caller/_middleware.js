/* Guards the dashboard page and its files (/caller, /caller/*) inside Pages itself, so they
   stay private even if the Cloudflare Access application is missing or misconfigured.
   Same check as the API (Access JWT + caller list), failing closed with a plain page.
   It also sets the page's own headers: no indexing, no caching, and a tighter CSP than the
   public site (no Turnstile host, nothing but this origin). */
import { SECURITY_HEADERS } from "../../lib/http.js";
import { identify } from "../../lib/caller/auth.js";
import { CALLER_PAGE_HEADERS } from "../../lib/caller/page-headers.js";


function denied(status, message) {
  const body = `Gleyde caller dashboard\n\n${message}\n`;
  return new Response(body, {
    status,
    headers: { ...SECURITY_HEADERS, ...CALLER_PAGE_HEADERS, "Content-Type": "text/plain; charset=utf-8" },
  });
}

export async function onRequest({ request, env, next }) {
  let who;
  try {
    who = await identify(request, env);
  } catch (err) {
    console.error("Caller page auth error", err?.message || err);
    return denied(503, "Sign-in is unavailable right now. Please try again shortly.");
  }
  if (!who.user) return denied(who.status, who.error);
  const res = await next();
  const out = new Response(res.body, res);
  for (const [k, v] of Object.entries({ ...SECURITY_HEADERS, ...CALLER_PAGE_HEADERS })) out.headers.set(k, v);
  return out;
}
