// Command Center auth: PBKDF2-SHA256 passwords (100,000 iterations, the Workers maximum), random
// session tokens stored only as SHA-256 hashes, HttpOnly + Secure + SameSite=Strict cookies.

import { sha256, HttpError, readJson, json, enforce, str } from '../http.js';
import { LIMITS } from '../config.js';

export const PBKDF2_ITER = 100000;
const SESSION_MS = 12 * 3600 * 1000;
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
  return env.DB.prepare('SELECT u.id, u.email, u.name, u.role, u.daily_goal, u.payout_key, u.must_change_pw FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires > ? AND u.active = 1')
    .bind(await sha256(t), Date.now()).first();
}

export async function requireUser(req, env, role) {
  const u = await currentUser(req, env);
  if (!u) throw new HttpError(401, 'Please sign in.');
  if (role === 'admin' && u.role !== 'admin') throw new HttpError(403, 'Admins only.');
  return u;
}

export async function login(req, env) {
  await enforce(env, req, 'login', [[LIMITS.loginPerIpPer15Min, 900]]);
  const b = await readJson(req);
  const email = str(b.email, 200).toLowerCase();
  const password = typeof b.password === 'string' ? b.password.slice(0, 200) : '';
  const u = await env.DB.prepare('SELECT * FROM users WHERE email = ?').bind(email).first();
  // always hash, so the response time does not reveal whether the email exists
  const h = await hashPassword(password, u ? u.salt : DUMMY_SALT);
  if (!u || !safeEqual(h.hash, u.pass_hash)) throw new HttpError(401, 'Email or password is incorrect.');
  // Only someone who knows the password learns the account's state, so this does not reveal accounts.
  if (!u.active) throw new HttpError(403, u.deactivated_at
    ? 'This account has been deactivated. If you think that is a mistake, ask Sam or Tristan.'
    : 'Your account is waiting for approval. Sam or Tristan will activate it, and then you can sign in.', { state: u.deactivated_at ? 'deactivated' : 'pending' });
  const raw = crypto.getRandomValues(new Uint8Array(32));
  const token = [...raw].map((x) => x.toString(16).padStart(2, '0')).join('');
  const now = Date.now();
  await env.DB.prepare('DELETE FROM sessions WHERE expires < ?').bind(now).run();
  await env.DB.prepare('INSERT INTO sessions (token_hash, user_id, expires, created_at) VALUES (?, ?, ?, ?)').bind(await sha256(token), u.id, now + SESSION_MS, now).run();
  const secure = new URL(req.url).protocol === 'https:' ? '; Secure' : '';
  return json({ ok: true, user: { id: u.id, name: u.name, role: u.role } }, 200, {
    'set-cookie': `${cookieName(req)}=${token}; HttpOnly${secure}; SameSite=Strict; Path=/; Max-Age=${SESSION_MS / 1000}`,
  });
}

export async function logout(req, env) {
  const t = tokenFrom(req);
  if (t) await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(await sha256(t)).run();
  return json({ ok: true }, 200, { 'set-cookie': `${cookieName(req)}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0` });
}

export async function changePassword(req, env, user) {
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
  return json({ ok: true, signedOut: true });
}
