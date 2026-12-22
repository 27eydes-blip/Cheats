// Cloudflare Turnstile on the public forms (the free check, booking and the message form): a check that a
// person is sending the form, invisible to almost everyone. Tristan, Dec 22 2026 ("finish alerts and sign-in").
//
// OFF until both exist on the Worker: TURNSTILE_SITE_KEY (public) and TURNSTILE_SECRET_KEY (secret). While
// off, nothing is loaded from outside, the CSP stays closed, and the forms work as they always have (hidden
// field, per-visitor and site-wide limits).
//
// If Cloudflare's own check cannot be reached the form goes through: a real person's booking matters more
// than one spam message, and the other limits still apply.

import { HttpError, clientIp } from './http.js';
import { BRAND } from './config.js';

const VERIFY = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
export const turnstileOn = (env) => Boolean(env.TURNSTILE_SITE_KEY && env.TURNSTILE_SECRET_KEY);

export async function checkPerson(req, env, token, fetchImpl = fetch) {
  if (!turnstileOn(env)) return;
  const refuse = () => { throw new HttpError(403, `We could not confirm that a person sent this. Reload the page and try again, or email ${BRAND.contactEmail}.`, { personCheck: true }); };
  if (typeof token !== 'string' || !token || token.length > 2048) refuse();
  let out;
  try {
    const r = await fetchImpl(VERIFY, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ secret: env.TURNSTILE_SECRET_KEY, response: token, remoteip: clientIp(req) }), signal: AbortSignal.timeout(5000) });
    if (r.status >= 500) throw new Error(`HTTP ${r.status}`);
    out = await r.json();
  } catch (e) {
    console.error(JSON.stringify({ at: 'turnstile', error: String(e?.message || e).slice(0, 200) }));
    return;
  }
  if (out.success) return;
  const codes = out['error-codes'] || [];
  // a wrong or missing secret is our mistake, not the visitor's
  if (codes.some((c) => /secret|internal-error/.test(c))) { console.error(JSON.stringify({ at: 'turnstile', error: codes.join(',') })); return; }
  refuse();
}
