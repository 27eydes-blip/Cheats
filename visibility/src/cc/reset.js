// Forgot password for the Command Center.
// - POST /forgot always gives the same answer, so it never says whether an email has an account.
//   An active account gets an emailed link that works once, for 1 hour. The token is stored only as a
//   SHA-256 hash.
// - POST /reset sets the new password from that link, signs the person out everywhere, clears any
//   "change your temporary password" flag and uses up every reset link for the account. It does not
//   touch 2-step sign-in: an owner who has it on still needs a code to sign in with the new password.

import { json, readJson, HttpError, str, EMAIL_RE, enforce, sha256, randomToken } from '../http.js';
import { hashPassword, passwordProblem, clearSignInPauses } from './auth.js';
import { sendEmail, emailConfigured } from '../email.js';
import { LIMITS } from '../config.js';
import { siteUrl } from '../public.js';

export const RESET_MS = 3600e3;
const SENT = 'If that email has an active account, a link to set a new password is on its way. It works once, for 1 hour. Check your spam folder too.';

export async function forgot(req, env, ctx, logActivity) {
  await enforce(env, req, 'forgot', [[LIMITS.forgotPerIpPerHour, 3600]]);
  const b = await readJson(req);
  const email = str(b.email, 200).toLowerCase();
  if (!EMAIL_RE.test(email)) throw new HttpError(400, 'Enter a valid email.');
  if (!emailConfigured(env)) throw new HttpError(503, 'Password reset emails are not set up yet. Ask Sam or Tristan for help.');
  const u = await env.DB.prepare('SELECT id, name, email FROM users WHERE email = ? AND active = 1').bind(email).first();
  if (u) {
    const token = randomToken(24);
    const t = Date.now();
    await env.DB.batch([
      env.DB.prepare('DELETE FROM password_resets WHERE user_id = ? OR expires < ?').bind(u.id, t),
      env.DB.prepare('INSERT INTO password_resets (token_hash, user_id, expires, created_at) VALUES (?, ?, ?, ?)').bind(await sha256(token), u.id, t + RESET_MS, t),
    ]);
    const link = `${siteUrl(env, req)}/team/?reset=${encodeURIComponent(token)}`;
    const send = sendEmail(env, { to: u.email, ownersDirect: true, subject: 'Set a new Command Center password', text: `Hi ${u.name.split(' ')[0]},\n\nSomeone (hopefully you) asked to reset your Command Center password. Open this link within 1 hour to choose a new one:\n\n${link}\n\nIf you did not ask for this, ignore this email. Your password stays the same.` });
    if (ctx?.waitUntil) ctx.waitUntil(send); else await send;
    await logActivity(env, u.id, 'password_reset_requested', u.name, null);
  }
  return json({ ok: true, message: SENT });
}

export async function resetPassword(req, env, logActivity) {
  await enforce(env, req, 'reset', [[LIMITS.resetPerIpPerHour, 3600]]);
  const b = await readJson(req);
  const token = typeof b.token === 'string' ? b.token : '';
  if (!token || token.length > 100) throw new HttpError(400, 'This reset link is not valid. Ask for a new one.');
  if (b.confirm !== undefined && b.confirm !== b.password) throw new HttpError(400, 'The two passwords do not match.');
  const prob = passwordProblem(b.password);
  if (prob) throw new HttpError(400, prob);
  const row = await env.DB.prepare('SELECT r.user_id, u.name, u.email FROM password_resets r JOIN users u ON u.id = r.user_id WHERE r.token_hash = ? AND r.expires > ? AND u.active = 1')
    .bind(await sha256(token), Date.now()).first();
  if (!row) throw new HttpError(400, 'This reset link has expired or was already used. Ask for a new one.');
  const h = await hashPassword(b.password);
  await env.DB.batch([
    env.DB.prepare('UPDATE users SET pass_hash = ?, salt = ?, must_change_pw = 0 WHERE id = ?').bind(h.hash, h.salt, row.user_id),
    env.DB.prepare('DELETE FROM password_resets WHERE user_id = ?').bind(row.user_id),
    env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(row.user_id),
  ]);
  // a pause after wrong passwords ends here: the old password is gone. So does a pause after wrong 2-step
  // codes, once a day (auth.js says why not every time)
  await clearSignInPauses(env, row.email, { byEmailLink: true });
  await logActivity(env, row.user_id, 'password_reset', row.name, null);
  return json({ ok: true, message: 'Your password is changed. Sign in with your new password.' });
}
