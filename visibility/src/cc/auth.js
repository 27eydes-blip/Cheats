// Command Center auth: PBKDF2-SHA256 passwords (100,000 iterations, the Workers maximum), random
// session tokens stored only as SHA-256 hashes, HttpOnly + Secure + SameSite=Strict cookies.

import { sha256, HttpError, readJson, json, enforce, str, rateLimit } from '../http.js';
import { LIMITS, SESSIONS, TWO_STEP } from '../config.js';

export const PBKDF2_ITER = 100000;
const SESSION_MS = SESSIONS.hours * 3600e3;
const KEEP_MS = SESSIONS.keepSignedInDays * 86400e3;
const RENEW_AFTER_MS = 86400e3; // renew a kept sign-in at most once a day (keeps D1 writes tiny)
const enc = new TextEncoder();
const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

export async function hashPassword(password, saltB64) {
  const salt = saltB64 ? unb64(saltB64) : crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: PBKDF2_ITER }, key, 256);
  return { hash: b64(bits), salt: b64(salt) };
}

export function safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

export function passwordProblem(pw) {
  if (typeof pw !== 'string' || pw.length < 12) return 'Use at least 12 characters.';
  if (pw.length > 200) return 'That password is too long.';
  if (/^(.)\1+$/.test(pw)) return 'That password is too simple.';
  return null;
}

const cookieName = (req) => (new URL(req.url).protocol === 'https:' ? '__Host-gcc' : 'gcc');
const DUMMY_SALT = 'AAAAAAAAAAAAAAAAAAAAAA==';

function tokenFrom(req) {
  const c = req.headers.get('cookie') || '';
  const name = cookieName(req);
  for (const part of c.split(/;\s*/)) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i) === name) return part.slice(i + 1);
  }
  return null;
}

export async function currentUser(req, env) {
  const t = tokenFrom(req);
  if (!t || t.length > 100) return null;
  return env.DB.prepare('SELECT u.id, u.email, u.name, u.role, u.daily_goal, u.payout_key, u.must_change_pw, s.remember AS session_keep, s.expires AS session_expires FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires > ? AND u.active = 1')
    .bind(await sha256(t), Date.now()).first();
}

export async function requireUser(req, env, role) {
  const u = await currentUser(req, env);
  if (!u) throw new HttpError(401, 'Please sign in.');
  if (role === 'admin' && u.role !== 'admin') throw new HttpError(403, 'Admins only.');
  return u;
}

// The per-account counters that pause sign-in, counted from every connection together: wrong passwords,
// and wrong 2-step codes (twostep.js). Named by a hash of the address, never the address itself.
export async function signInCounters(email) {
  const a = await sha256('acct|' + String(email || '').toLowerCase());
  return { password: `loginfail:${a}`, code15: `2fafail:${a}`, codeDay: `2faday:${a}`, cleared: `2faclear:${a}` };
}
// A new password ends those pauses: whoever was guessing with the old one has nothing left to guess with,
// and the owner of the account can sign in at once. byEmailLink (the "Forgot password" link) ends a pause
// after wrong 2-step codes only TWO_STEP.pauseClearsByEmailPerDay times a day, because someone who reads
// the owner's email could otherwise reset the password again and again to keep guessing codes.
export async function clearSignInPauses(env, email, { byEmailLink = false } = {}) {
  const k = await signInCounters(email);
  await env.DB.prepare('DELETE FROM rate_limits WHERE k = ?').bind(k.password).run();
  if (byEmailLink) {
    const nowSec = Math.floor(Date.now() / 1000);
    const counting = await env.DB.prepare('SELECT COUNT(*) AS n FROM rate_limits WHERE k IN (?, ?) AND reset > ? AND n > 0').bind(k.code15, k.codeDay, nowSec).first('n');
    if (!counting) return; // no wrong codes on the count, so today's allowance is not used up
    if (!(await rateLimit(env, k.cleared, TWO_STEP.pauseClearsByEmailPerDay, 86400)).ok) return;
  }
  await env.DB.prepare('DELETE FROM rate_limits WHERE k IN (?, ?)').bind(k.code15, k.codeDay).run();
}
// the stored name of this browser's sign-in (its hash), or null
export async function sessionHash(req) {
  const t = tokenFrom(req);
  return t && t.length <= 100 ? sha256(t) : null;
}

// checkCode: signInCode from twostep.js, handed in by the router (twostep.js builds on this file, so this
// file cannot import it). Without it, an account with 2-step sign-in on cannot sign in at all.
export async function login(req, env, ctx, { checkCode, log } = {}) {
  await enforce(env, req, 'login', [[LIMITS.loginPerIpPer15Min, 900]]);
  const b = await readJson(req);
  const email = str(b.email, 200).toLowerCase();
  const password = typeof b.password === 'string' ? b.password.slice(0, 200) : '';
  // Wrong passwords are also counted per account (whatever connection they come from). Past the limit,
  // sign-in to that address pauses, with the same wording whether or not the address has an account.
  // Every try takes its place in the count BEFORE the password is looked at and gives it back when the
  // password is right, so a burst of tries sent at the same moment gets no more guesses than tries sent
  // one by one (the database hands out each place once).
  const failKey = (await signInCounters(email)).password;
  const place = await rateLimit(env, failKey, LIMITS.loginFailsPerAccountPer15Min, 900);
  if (!place.ok) {
    throw new HttpError(429, `Too many wrong passwords for this account. Try again in ${Math.ceil(place.retryAfter / 60)} minutes, or use "Forgot password".`, { retryAfter: place.retryAfter });
  }
  const u = await env.DB.prepare('SELECT * FROM users WHERE email = ?').bind(email).first();
  // always hash, so the response time does not reveal whether the email exists
  const h = await hashPassword(password, u ? u.salt : DUMMY_SALT);
  if (!u || !safeEqual(h.hash, u.pass_hash)) throw new HttpError(401, 'Email or password is incorrect.');
  // the password is right, so this try does not count
  await env.DB.prepare('UPDATE rate_limits SET n = n - 1 WHERE k = ? AND n > 0').bind(failKey).run();
  // Only someone who knows the password learns the account's state, so this does not reveal accounts.
  if (!u.active) throw new HttpError(403, u.deactivated_at
    ? 'This account has been deactivated. If you think that is a mistake, ask Sam or Tristan.'
    : 'Your account is waiting for approval. Sam or Tristan will activate it, and then you can sign in.', { state: u.deactivated_at ? 'deactivated' : 'pending' });
  // 2-step sign-in: with it on, the right password alone signs nobody in. The code is asked for only after
  // the password is right, so the sign-in page never tells a stranger which accounts have it on.
  let recoveryLeft;
  if (u.totp_secret) {
    if (typeof checkCode !== 'function') throw new HttpError(500, 'Sign-in is not available right now.');
    ({ recoveryLeft } = await checkCode(env, ctx, u, b.code, log));
  }
  const raw = crypto.getRandomValues(new Uint8Array(32));
  const token = [...raw].map((x) => x.toString(16).padStart(2, '0')).join('');
  const keep = b.remember === true;
  const now = Date.now();
  await env.DB.prepare('DELETE FROM sessions WHERE expires < ?').bind(now).run();
  await env.DB.prepare('INSERT INTO sessions (token_hash, user_id, expires, created_at, remember) VALUES (?, ?, ?, ?, ?)').bind(await sha256(token), u.id, now + (keep ? KEEP_MS : SESSION_MS), now, keep ? 1 : 0).run();
  // recoveryLeft: they got in with a one-time recovery code, and this many are left
  return json({ ok: true, user: { id: u.id, name: u.name, role: u.role }, ...(recoveryLeft != null ? { recoveryLeft } : {}) }, 200, { 'set-cookie': sessionCookie(req, token, keep) });
}

// "Keep me signed in": a cookie that outlives the browser (Max-Age). Otherwise a browser-session cookie with
// no Max-Age, which the browser drops when it closes; the server still ends it after SESSION_MS.
function sessionCookie(req, token, keep) {
  const secure = new URL(req.url).protocol === 'https:' ? '; Secure' : '';
  return `${cookieName(req)}=${token}; HttpOnly${secure}; SameSite=Strict; Path=/${keep ? `; Max-Age=${KEEP_MS / 1000}` : ''}`;
}

// Called when /team opens (GET /me). A kept sign-in gets a fresh keepSignedInDays, at most once a day, so
// anyone who opens /team at least once a month stays signed in. Returns the headers to send, if any.
export async function renewSession(req, env, user) {
  if (!user?.session_keep) return {};
  const now = Date.now();
  if (user.session_expires - now > KEEP_MS - RENEW_AFTER_MS) return {};
  const t = tokenFrom(req);
  if (!t) return {};
  await env.DB.prepare('UPDATE sessions SET expires = ? WHERE token_hash = ?').bind(now + KEEP_MS, await sha256(t)).run();
  return { 'set-cookie': sessionCookie(req, t, true) };
}

export async function logout(req, env) {
  const t = tokenFrom(req);
  if (t) await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(await sha256(t)).run();
  // Secure on https too: browsers ignore a __Host- cookie without it, which would leave a kept cookie behind
  const secure = new URL(req.url).protocol === 'https:' ? '; Secure' : '';
  return json({ ok: true }, 200, { 'set-cookie': `${cookieName(req)}=; HttpOnly${secure}; SameSite=Strict; Path=/; Max-Age=0` });
}

export async function changePassword(req, env, user) {
  // someone at an unlocked screen must not be able to guess the current password without limit
  const lim = await rateLimit(env, `pwchange:${user.id}`, LIMITS.passwordChangesPerUserPerHour, 3600);
  if (!lim.ok) throw new HttpError(429, 'Too many tries. Wait an hour, or sign out and use "Forgot password".', { retryAfter: lim.retryAfter });
  const b = await readJson(req);
  const row = await env.DB.prepare('SELECT pass_hash, salt FROM users WHERE id = ?').bind(user.id).first();
  const cur = await hashPassword(typeof b.current === 'string' ? b.current : '', row.salt);
  if (!safeEqual(cur.hash, row.pass_hash)) throw new HttpError(400, 'Your current password is incorrect.');
  if (b.confirm !== undefined && b.confirm !== b.next) throw new HttpError(400, 'The two new passwords do not match.');
  const p = passwordProblem(b.next);
  if (p) throw new HttpError(400, p);
  const h = await hashPassword(b.next);
  if (safeEqual((await hashPassword(b.next, row.salt)).hash, row.pass_hash)) throw new HttpError(400, 'Choose a new password, not the one you have now.');
  await env.DB.prepare('UPDATE users SET pass_hash = ?, salt = ?, must_change_pw = 0 WHERE id = ?').bind(h.hash, h.salt, user.id).run();
  await env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(user.id).run();
  await clearSignInPauses(env, user.email);
  return json({ ok: true, signedOut: true });
}
