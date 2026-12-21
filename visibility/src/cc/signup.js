// "Create account" for the Command Center.
// - A founder's address (BRAND.presenterEmails) gets an emailed confirmation link. Opening it creates
//   that founder's admin account with the password they chose. Nobody else can become admin.
//   It never changes an account that already exists: anyone can type a founder's address into this
//   form with a password of their own, and a click on the link (or a mail scanner opening it) must
//   not hand them the account. A founder who forgot their password uses "Forgot password".
// - Any other address becomes a caller account that stays inactive until an admin activates it on the
//   Team page, so a stranger who signs up sees nothing.
// The answer never says whether an account already exists for an address.
// - A caller must tick "I agree" to the caller terms (CALLER_TERMS in config.js) to create an account; the
//   version they agreed to is saved with the account. Founders are not callers, so they are not asked.

import { json, readJson, HttpError, str, EMAIL_RE, enforce, enforceSiteWide, looksLikeLink, sha256, randomToken } from '../http.js';
import { hashPassword, passwordProblem } from './auth.js';
import { sendEmail, emailConfigured } from '../email.js';
import { BRAND, LIMITS, CALLER_TERMS } from '../config.js';
import { siteUrl } from '../public.js';
import { alertLater, firstName } from '../discord.js';

const LINK_MS = 24 * 3600e3;
const founderKey = (email) => {
  const i = BRAND.presenterEmails.map((e) => e.toLowerCase()).indexOf(email);
  return i < 0 ? null : ['sam', 'tristan'][i] || null;
};
// ?src= on a recruiting link (for example /team/?src=sef): letters, digits and dashes only, so it is safe to show
export const cleanSource = (v) => String(v ?? '').toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 40) || null;
const REQUESTED = 'Thanks. Your account request is in. Sam or Tristan will activate it, and then you can sign in with this email and password.';

export async function signup(req, env, ctx) {
  await enforce(env, req, 'signup', [[LIMITS.signupPerIpPerHour, 3600]]);
  const b = await readJson(req);
  const email = str(b.email, 200).toLowerCase(), name = str(b.name, 100), source = cleanSource(b.source);
  if (!EMAIL_RE.test(email)) throw new HttpError(400, 'Enter a valid email.');
  if (name.length < 2) throw new HttpError(400, 'Enter your name.');
  if (looksLikeLink(name)) throw new HttpError(400, 'Enter just your name, with no links or email addresses.');
  if (b.confirm !== undefined && b.confirm !== b.password) throw new HttpError(400, 'The two passwords do not match.');
  const prob = passwordProblem(b.password);
  if (prob) throw new HttpError(400, prob);
  if (!founderKey(email)) {
    if (b.agree !== true) throw new HttpError(400, 'Tick the box to agree to the caller terms.');
    // they must have read the version the server has now (the form shows it and sends its version back)
    if (b.termsVersion !== CALLER_TERMS.version) throw new HttpError(409, 'The caller terms were just updated. Read them again, then tick the box.', { terms: CALLER_TERMS });
  }
  await enforceSiteWide(env, 'signup', LIMITS.signupsPerDay, 86400, 'We have had a lot of sign-ups today. Please try again tomorrow, or email us.');
  const h = await hashPassword(b.password);
  const t = Date.now();

  if (founderKey(email)) {
    if (!emailConfigured(env)) throw new HttpError(503, 'Email is not set up on the server yet, so we cannot confirm this address. Ask the person who manages the site to run create-user for you.');
    const answer = json({ ok: true, message: `Check ${email} for a confirmation link. It works for 24 hours.` });
    if (await env.DB.prepare('SELECT 1 FROM users WHERE email = ?').bind(email).first()) {
      // same answer either way; the mailbox owner is told how to get back in
      const s = sendEmail(env, { to: email, ownersDirect: true, subject: 'You already have a Command Center account', text: `Hi,\n\nSomeone (hopefully you) tried to create a ${BRAND.division} Command Center account with this address, but it already has one. Nothing was changed.\n\nIf you forgot your password, press "Forgot password" on the sign-in page:\n\n${siteUrl(env, req)}/team/\n\nIf this was not you, you can ignore this email.\n\n${BRAND.division}` });
      if (ctx?.waitUntil) ctx.waitUntil(s); else await s;
      return answer;
    }
    const token = randomToken(24);
    await env.DB.batch([
      env.DB.prepare('DELETE FROM signup_tokens WHERE email = ? OR expires < ?').bind(email, t),
      env.DB.prepare('INSERT INTO signup_tokens (token_hash, email, name, pass_hash, salt, expires, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)').bind(await sha256(token), email, name, h.hash, h.salt, t + LINK_MS, t),
    ]);
    const link = `${siteUrl(env, req)}/api/cc/verify?token=${encodeURIComponent(token)}`;
    const s = await sendEmail(env, { to: email, ownersDirect: true, subject: 'Confirm your Command Center account', text: `Hi ${name.split(' ')[0]},\n\nOpen this link within 24 hours to finish setting up your ${BRAND.division} Command Center account:\n\n${link}\n\nIf you did not ask for this, ignore this email and nothing changes.\n\n${BRAND.division}` });
    if (!s.sent) throw new HttpError(502, `We could not send the confirmation email (${s.error}). Try again in a few minutes.`);
    return answer;
  }

  const exists = await env.DB.prepare('SELECT 1 FROM users WHERE email = ?').bind(email).first();
  if (!exists) {
    await env.DB.prepare("INSERT INTO users (email, name, role, pass_hash, salt, active, created_at, signup_source, terms_version, terms_at) VALUES (?, ?, 'caller', ?, ?, 0, ?, ?, ?, ?)").bind(email, name, h.hash, h.salt, t, source, CALLER_TERMS.version, t).run();
    const notify = sendEmail(env, { to: BRAND.presenterEmails, subject: `New caller account request: ${name}`, text: `${name} <${email}> asked for a caller account.${source ? ` They came from the "${source}" link.` : ''}\n\nActivate it on the Team page (they pick their own niche when they sign in): ${siteUrl(env, req)}/team/#/team\nIf you do not know this person, leave it inactive.` });
    // and tell the person we got it, so they are not left wondering
    const ack = sendEmail(env, { to: email, ownersDirect: true, replyTo: BRAND.contactEmail, subject: `We got your ${BRAND.division} caller request`, text: `Hi ${name.split(' ')[0]},\n\nThanks for signing up to call for ${BRAND.division}. Your account is waiting for an owner to approve it. We will email you as soon as it is ready, and then you can sign in here:\n\n${siteUrl(env, req)}/team/\n\nQuestions? Just reply to this email.\n\n${BRAND.division}\n${BRAND.company}` });
    alertLater(env, ctx, `🙋 New caller signed up: ${firstName(name)}${source ? ` (from "${source}")` : ''}, waiting for approval on the Team page\n${siteUrl(env, req)}/team/#/team`);
    const both = Promise.all([notify, ack]);
    if (ctx?.waitUntil) ctx.waitUntil(both); else await both;
  }
  return json({ ok: true, message: REQUESTED });
}

export async function verify(req, env) {
  const url = new URL(req.url);
  const token = url.searchParams.get('token') || '';
  const back = (q) => new Response(null, { status: 303, headers: { location: `/team/?${q}` } });
  if (!token || token.length > 100) return back('verify=bad');
  const row = await env.DB.prepare('SELECT * FROM signup_tokens WHERE token_hash = ? AND expires > ?').bind(await sha256(token), Date.now()).first();
  if (!row) return back('verify=bad');
  const key = founderKey(row.email);
  if (!key) return back('verify=bad');
  // create only: an account that already exists keeps its password (see the note at the top)
  const res = await env.DB.batch([
    env.DB.prepare(`INSERT INTO users (email, name, role, pass_hash, salt, payout_key, active, created_at) VALUES (?, ?, 'admin', ?, ?, ?, 1, ?)
      ON CONFLICT(email) DO NOTHING`).bind(row.email, row.name, row.pass_hash, row.salt, key, Date.now()),
    env.DB.prepare('DELETE FROM signup_tokens WHERE email = ?').bind(row.email),
  ]);
  return back(res[0]?.meta?.changes ? 'verify=ok' : 'verify=bad');
}
