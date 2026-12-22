// 2-step sign-in for owners (Dec 21 2026 gaps review). On top of the password, sign-in asks for a 6-digit
// code from an authenticator app (TOTP, RFC 6238: HMAC-SHA1, a new code every 30 seconds). Ten one-time
// recovery codes cover a lost phone. Each owner turns it on for their own account under Password; nobody
// can turn it on or off for someone else, the other owner included.
//
// What is stored (users table, migration 0032): totp_secret (the key shared with the app), totp_pending
// (a key being set up, not yet confirmed with a first code), totp_last_step (the newest code used, so one
// code never works twice), totp_on_at, and recovery_codes (SHA-256 hashes, a JSON list). The key is shown
// once, at setup, to the signed-in owner; after that nothing here is sent to a browser, and the backup
// file leaves the secrets out (backup.js).
//
// Lost phone AND lost recovery codes: there is no way back in through the site, on purpose. An owner with
// the Cloudflare account clears the five columns for that account in the D1 console (README, Security).

import { json, readJson, HttpError, rateLimit, sha256 } from '../http.js';
import { TWO_STEP, LIMITS } from '../config.js';
import { hashPassword, safeEqual, sessionHash, signInCounters } from './auth.js';
import { alertLater, firstName } from '../discord.js';

// ---------- the key, as authenticator apps write it (base32) ----------
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export function base32Encode(bytes) {
  let bits = 0, value = 0, out = '';
  for (const b of bytes) {
    value = (value << 8) | b; bits += 8;
    while (bits >= 5) { out += B32[(value >>> (bits - 5)) & 31]; bits -= 5; }
    value &= (1 << bits) - 1;
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
}
export function base32Decode(s) {
  const text = String(s || '').toUpperCase().replace(/[\s=-]/g, '');
  if (!text || /[^A-Z2-7]/.test(text)) return null;
  const out = [];
  let bits = 0, value = 0;
  for (const ch of text) {
    value = (value << 5) | B32.indexOf(ch); bits += 5;
    if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8; value &= (1 << bits) - 1; }
  }
  return new Uint8Array(out);
}

// ---------- the codes ----------
export const STEP_SEC = 30;
export const stepAt = (ms) => Math.floor(ms / 1000 / STEP_SEC);

// the 6-digit code for one 30-second step
export async function totpCode(secretB32, step) {
  const key = await crypto.subtle.importKey('raw', base32Decode(secretB32), { name: 'HMAC', hash: 'SHA-1' }, false, ['sign']);
  const msg = new Uint8Array(8);
  for (let i = 7, x = step; i >= 0; i--) { msg[i] = x % 256; x = Math.floor(x / 256); }
  const h = new Uint8Array(await crypto.subtle.sign('HMAC', key, msg));
  const o = h[h.length - 1] & 15;
  const n = (((h[o] & 127) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3]) >>> 0;
  return String(n % 1e6).padStart(6, '0');
}

// Does this code belong to now, or to one step either side (a phone's clock is often a little off)?
// A step at or before lastStep counts as used: the same code never works twice.
// Returns { ok: true, step } or { ok: false, used? }.
export async function matchTotp(secretB32, code, now = Date.now(), lastStep = 0) {
  if (!/^\d{6}$/.test(String(code))) return { ok: false };
  const t = stepAt(now);
  let found = null;
  for (const s of [t - 1, t, t + 1]) { const right = safeEqual(await totpCode(secretB32, s), code); if (right && found == null) found = s; }
  if (found == null) return { ok: false };
  return found > (lastStep || 0) ? { ok: true, step: found } : { ok: false, used: true };
}

// the link (and QR code) an authenticator app reads at setup
export const otpauthUri = (email, secret) => `otpauth://totp/${encodeURIComponent(TWO_STEP.issuer)}:${encodeURIComponent(email)}?secret=${secret}&issuer=${encodeURIComponent(TWO_STEP.issuer)}`;

// Recovery codes: ten characters, written xxxxx-xxxxx, with no i, l, o, 0 or 1 (nothing to misread).
const RC_CHARS = 'abcdefghjkmnpqrstuvwxyz23456789';
export function newRecoveryCodes(n = TWO_STEP.recoveryCodes) {
  const out = [];
  while (out.length < n) {
    let s = '';
    // 248 = 31 * 8: bytes above it are thrown away, so every character is equally likely
    while (s.length < 10) for (const b of crypto.getRandomValues(new Uint8Array(16))) if (b < 248 && s.length < 10) s += RC_CHARS[b % 31];
    out.push(`${s.slice(0, 5)}-${s.slice(5)}`);
  }
  return out;
}
// what a person typed, without spaces, dashes or capitals
export const tidyCode = (v) => (typeof v === 'string' ? v.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 20) : '');
const recoveryHash = (userId, code) => sha256(`recovery|${userId}|${code}`);
const hashAll = (userId, codes) => Promise.all(codes.map((c) => recoveryHash(userId, tidyCode(c))));
const list = (jsonText) => { try { const a = JSON.parse(jsonText || '[]'); return Array.isArray(a) ? a.filter((x) => typeof x === 'string') : []; } catch { return []; } };

// what an owner may see about their own 2-step sign-in (never the key or the codes)
const publicState = (u) => ({ on: Boolean(u.totp_secret), since: u.totp_secret ? u.totp_on_at || null : null, codesLeft: u.totp_secret ? list(u.recovery_codes).length : 0 });

// Try a code on an account that has 2-step sign-in on, and record the use so it cannot be used again.
// Returns { ok: true, recovery?, recoveryLeft? } or { ok: false, used? }. `code` is already tidied.
async function useCode(env, u, code, { recoveryToo = true } = {}) {
  if (/^\d{6}$/.test(code)) {
    const m = await matchTotp(u.totp_secret, code, Date.now(), u.totp_last_step);
    if (!m.ok) return m;
    // two requests racing with the same code: only one of them moves the marker
    const r = await env.DB.prepare('UPDATE users SET totp_last_step = ? WHERE id = ? AND COALESCE(totp_last_step, 0) < ?').bind(m.step, u.id, m.step).run();
    return r.meta?.changes ? { ok: true } : { ok: false, used: true };
  }
  if (recoveryToo && /^[a-z0-9]{10}$/.test(code)) {
    const all = list(u.recovery_codes), h = await recoveryHash(u.id, code);
    let at = -1;
    all.forEach((x, i) => { if (safeEqual(x, h) && at < 0) at = i; });
    if (at < 0) return { ok: false };
    const left = all.filter((_, i) => i !== at);
    const r = await env.DB.prepare('UPDATE users SET recovery_codes = ? WHERE id = ? AND recovery_codes = ?').bind(JSON.stringify(left), u.id, u.recovery_codes).run();
    return r.meta?.changes ? { ok: true, recovery: true, recoveryLeft: left.length } : { ok: false, used: true };
  }
  return { ok: false };
}

const USED = 'That code was already used. Wait for the next one (the app shows a new code every 30 seconds).';
const waitText = (sec) => (sec > 5400 ? `${Math.ceil(sec / 3600)} hours` : `${Math.max(1, Math.ceil(sec / 60))} minutes`);

// ---------- sign-in ----------
// Called by login() once the password is right, for an account with 2-step sign-in on. Returns when the
// code is good; otherwise throws the answer for the sign-in page ({ twoStep: true } makes it show the code
// box). Wrong codes are counted per account, from every connection together: past the limit, sign-in with a
// code pauses and the owners get an alert, because whoever is trying already has the password.
//
// Every try takes its place in the count BEFORE the code is looked at, and gives it back only when the code
// is right. So a burst of requests sent at the same moment gets no more guesses than requests sent one by
// one: the database hands out each place once, and a place past the limit is refused unread.
export async function signInCode(env, ctx, u, rawCode, log) {
  const code = tidyCode(rawCode);
  if (!code) throw new HttpError(401, 'Enter the 6-digit code from your authenticator app.', { twoStep: true });
  const k = await signInCounters(u.email);
  let lastPlace = false; // this try is the last one allowed before a pause
  for (const [key, limit, windowSec] of [[k.code15, TWO_STEP.failsPer15Min, 900], [k.codeDay, TWO_STEP.failsPerDay, 86400]]) {
    const place = await rateLimit(env, key, limit, windowSec);
    if (!place.ok) {
      throw new HttpError(429, `Too many wrong codes. Try again in ${waitText(place.retryAfter)}. If that was not you, someone has your password: change it now with "Forgot password".`, { twoStep: true, retryAfter: place.retryAfter });
    }
    if (place.n === limit) lastPlace = true;
  }
  const r = await useCode(env, u, code);
  if (r.ok) {
    // a right code does not count: give the place back
    await env.DB.prepare('UPDATE rate_limits SET n = n - 1 WHERE k IN (?, ?) AND n > 0').bind(k.code15, k.codeDay).run();
    if (r.recovery) {
      if (log) await log(env, u.id, 'two_step_recovery_used', u.name, `${r.recoveryLeft} left`);
      alertLater(env, ctx, `🔐 ${firstName(u.name)} signed in to /team with a recovery code (${r.recoveryLeft} left).`);
    }
    return r;
  }
  if (lastPlace) {
    if (log) await log(env, u.id, 'two_step_paused', u.name, null);
    alertLater(env, ctx, [`🚨 Wrong 2-step sign-in codes for ${firstName(u.name)}'s /team account, so sign-in with a code is paused for a while.`,
      'Whoever tried had the right password. If that was not you, change your password now: "Forgot password" on the sign-in page.']);
  }
  throw new HttpError(401, r.used ? USED : 'That code is not right. Type the newest 6-digit code in your authenticator app, or one of your recovery codes.', { twoStep: true });
}

// ---------- the owner's own settings: /api/cc/me/two-step... ----------
async function passwordOrThrow(env, u, password) {
  // someone at an unlocked screen must not be able to guess the password without limit (shared with Change password)
  const lim = await rateLimit(env, `pwchange:${u.id}`, LIMITS.passwordChangesPerUserPerHour, 3600);
  if (!lim.ok) throw new HttpError(429, 'Too many tries. Wait an hour.', { retryAfter: lim.retryAfter });
  const h = await hashPassword(typeof password === 'string' ? password.slice(0, 200) : '', u.salt);
  if (!safeEqual(h.hash, u.pass_hash)) throw new HttpError(400, 'Your password is incorrect.');
}
// codes typed while signed in: a few at a time, and not many in a day (someone at an unlocked screen who
// also knows the password must not be able to guess the code to turn 2-step sign-in off)
async function tryOrThrow(env, u) {
  for (const [key, limit, windowSec] of [[`2fatry:${u.id}`, TWO_STEP.triesPerUserPer15Min, 900], [`2fatryday:${u.id}`, TWO_STEP.triesPerUserPerDay, 86400]]) {
    const lim = await rateLimit(env, key, limit, windowSec);
    if (!lim.ok) throw new HttpError(429, `Too many tries. Wait ${waitText(lim.retryAfter)}.`, { retryAfter: lim.retryAfter });
  }
}

export async function handleTwoStep(req, env, ctx, me, path, log) {
  // owners only for now: an owner's account opens the money, the client list and the backup
  if (me.role !== 'admin') throw new HttpError(403, '2-step sign-in is for owner accounts.');
  const u = await env.DB.prepare('SELECT id, name, email, pass_hash, salt, totp_secret, totp_pending, totp_last_step, totp_on_at, recovery_codes FROM users WHERE id = ?').bind(me.id).first();
  if (!u) throw new HttpError(401, 'Please sign in.');
  if (path === '/me/two-step' && req.method === 'GET') return json({ ok: true, twoStep: publicState(u) });
  if (req.method !== 'POST') throw new HttpError(404, 'Not found.');
  const b = await readJson(req);

  // step 1 of turning it on: the password, then a new key to put in the authenticator app
  if (path === '/me/two-step/start') {
    if (u.totp_secret) throw new HttpError(409, '2-step sign-in is already on for your account.');
    await passwordOrThrow(env, u, b.password);
    const key = base32Encode(crypto.getRandomValues(new Uint8Array(20)));
    await env.DB.prepare('UPDATE users SET totp_pending = ? WHERE id = ?').bind(key, u.id).run();
    return json({ ok: true, key, uri: otpauthUri(u.email, key), issuer: TWO_STEP.issuer, account: u.email });
  }

  // step 2: a first code from the app proves the key arrived. Only now is it on.
  if (path === '/me/two-step/confirm') {
    if (u.totp_secret) throw new HttpError(409, '2-step sign-in is already on for your account.');
    if (!u.totp_pending) throw new HttpError(400, 'Start again: press "Turn on 2-step sign-in" first.');
    await tryOrThrow(env, u);
    const hit = await matchTotp(u.totp_pending, tidyCode(b.code));
    if (!hit.ok) throw new HttpError(400, `That code is not right. Type the newest 6-digit code your app shows for ${TWO_STEP.issuer}.`);
    const codes = newRecoveryCodes(), now = Date.now();
    const r = await env.DB.prepare('UPDATE users SET totp_secret = totp_pending, totp_pending = NULL, totp_last_step = ?, totp_on_at = ?, recovery_codes = ? WHERE id = ? AND totp_pending = ? AND totp_secret IS NULL')
      .bind(hit.step, now, JSON.stringify(await hashAll(u.id, codes)), u.id, u.totp_pending).run();
    if (!r.meta?.changes) throw new HttpError(409, 'That did not save. Start again.');
    // every other browser signed in to this account is signed out; this one stays
    await env.DB.prepare('DELETE FROM sessions WHERE user_id = ? AND token_hash != ?').bind(u.id, (await sessionHash(req)) || '').run();
    await log('two_step_on', u.name, null);
    alertLater(env, ctx, `🔐 ${firstName(u.name)} turned on 2-step sign-in for their /team account.`);
    return json({ ok: true, recoveryCodes: codes, twoStep: { on: true, since: now, codesLeft: codes.length } });
  }

  if (!u.totp_secret) throw new HttpError(400, '2-step sign-in is not on for your account.');

  // a fresh set of recovery codes (the old ones stop working). Needs a code from the app itself.
  if (path === '/me/two-step/codes') {
    await tryOrThrow(env, u);
    const r = await useCode(env, u, tidyCode(b.code), { recoveryToo: false });
    if (!r.ok) throw new HttpError(400, r.used ? USED : 'That code is not right. Type the newest 6-digit code in your authenticator app.');
    const codes = newRecoveryCodes();
    await env.DB.prepare('UPDATE users SET recovery_codes = ? WHERE id = ?').bind(JSON.stringify(await hashAll(u.id, codes)), u.id).run();
    await log('two_step_codes', u.name, null);
    return json({ ok: true, recoveryCodes: codes, twoStep: { on: true, since: u.totp_on_at || null, codesLeft: codes.length } });
  }

  // turning it off takes the password and a code (from the app, or a recovery code)
  if (path === '/me/two-step/off') {
    await passwordOrThrow(env, u, b.password);
    await tryOrThrow(env, u);
    const r = await useCode(env, u, tidyCode(b.code));
    if (!r.ok) throw new HttpError(400, r.used ? USED : 'That code is not right. Type the newest 6-digit code in your authenticator app, or one of your recovery codes.');
    await env.DB.prepare('UPDATE users SET totp_secret = NULL, totp_pending = NULL, totp_last_step = NULL, totp_on_at = NULL, recovery_codes = NULL WHERE id = ?').bind(u.id).run();
    await log('two_step_off', u.name, null);
    alertLater(env, ctx, `🔓 ${firstName(u.name)} turned off 2-step sign-in for their /team account.`);
    return json({ ok: true, twoStep: { on: false, since: null, codesLeft: 0 } });
  }
  throw new HttpError(404, 'Not found.');
}
