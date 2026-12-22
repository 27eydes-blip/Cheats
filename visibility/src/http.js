// HTTP helpers: security headers on every response, JSON in/out, rate limits, tokens, escaping.
import { STYLE_HASHES } from './csp-hashes.js';

export const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  // 'self' plus the one inlined critical stylesheet on the home page (hash written by scripts/build.mjs)
  `style-src 'self' ${STYLE_HASHES.join(' ')}`,
  "img-src 'self' data:",
  "font-src 'self'",
  "connect-src 'self'",
  "frame-src 'none'",
  "frame-ancestors 'none'",
  "base-uri 'none'",
  "form-action 'self'",
  "object-src 'none'",
  "manifest-src 'self'",
  'upgrade-insecure-requests',
].join('; ');

export const SECURITY_HEADERS = {
  'content-security-policy': CSP,
  'strict-transport-security': 'max-age=63072000; includeSubDomains; preload',
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'x-frame-options': 'DENY',
  'permissions-policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()',
  'cross-origin-opener-policy': 'same-origin',
  'cross-origin-resource-policy': 'same-origin',
};

// only while Turnstile is switched on (src/turnstile.js): its script and its small frame
export const CSP_TURNSTILE = CSP.replace("script-src 'self'", "script-src 'self' https://challenges.cloudflare.com").replace("frame-src 'none'", 'frame-src https://challenges.cloudflare.com');

export function withSecurity(res, { noindex = false, noStore = false, https = true, turnstile = false } = {}) {
  // A body that already carries content-encoding (the pre-compressed home page) is sent as is:
  // with the default "automatic", the Workers runtime would compress it a second time.
  const r = res.headers.has('content-encoding')
    ? new Response(res.body, { status: res.status, statusText: res.statusText, headers: res.headers, encodeBody: 'manual' })
    : new Response(res.body, res);
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) r.headers.set(k, v);
  // local http dev only: upgrading would break same-origin requests to http://127.0.0.1
  const csp = turnstile ? CSP_TURNSTILE : CSP;
  if (turnstile) r.headers.set('content-security-policy', csp);
  if (!https) r.headers.set('content-security-policy', csp.replace('; upgrade-insecure-requests', ''));
  if (noindex) r.headers.set('x-robots-tag', 'noindex, nofollow');
  if (noStore) r.headers.set('cache-control', 'no-store');
  return r;
}

export const json = (data, status = 200, headers = {}) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers } });
export const html = (body, status = 200, headers = {}) => new Response(body, { status, headers: { 'content-type': 'text/html; charset=utf-8', ...headers } });
export const err = (status, message, extra = {}) => json({ ok: false, error: message, ...extra }, status);

export class HttpError extends Error {
  constructor(status, message, extra) { super(message); this.status = status; this.extra = extra; }
}

// Cloudflare's free plan allows 100,000 D1 row writes a day (all databases together). Past that, every
// write fails until midnight UTC (7 PM Eastern in winter, 8 PM in summer) while reads keep working.
export const isWriteLimit = (e) => /row write limit|exceeded D1's free tier/i.test(String((e && e.message) || e || ''));
export const WRITE_LIMIT_MESSAGE = 'The team database has used up today\'s free daily saves, so this change could not be saved. '
  + 'Everything saved earlier is safe. Saving works again at midnight UTC (7 PM Eastern).';

// JSON body with a size cap and a content-type check (a cross-site form cannot send application/json)
export async function readJson(req, maxBytes = 16_384) {
  if (!(req.headers.get('content-type') || '').toLowerCase().startsWith('application/json')) throw new HttpError(415, 'Send JSON.');
  const len = Number(req.headers.get('content-length') || 0);
  if (len > maxBytes) throw new HttpError(413, 'Request too large.');
  const text = await readText(req, maxBytes);
  try {
    const v = JSON.parse(text);
    if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error();
    return v;
  } catch { throw new HttpError(400, 'Invalid JSON.'); }
}

// The body as text, read a piece at a time and dropped as soon as it passes maxBytes, so a sender
// that leaves out content-length cannot make the Worker hold a huge body in memory.
async function readText(req, maxBytes) {
  if (!req.body) return '';
  const reader = req.body.getReader();
  const dec = new TextDecoder();
  let text = '', bytes = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    bytes += value.byteLength;
    if (bytes > maxBytes) {
      try { await reader.cancel(); } catch { /* ignore */ }
      throw new HttpError(413, 'Request too large.');
    }
    text += dec.decode(value, { stream: true });
  }
  return text + dec.decode();
}

// state-changing requests must come from our own pages
export function sameOrigin(req) {
  const origin = req.headers.get('origin');
  if (!origin) return req.headers.get('sec-fetch-site') !== 'cross-site';
  return origin === new URL(req.url).origin;
}

export const escapeHtml = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const enc = new TextEncoder();
export const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
export const sha256 = async (s) => hex(await crypto.subtle.digest('SHA-256', enc.encode(s)));

// 32 random bytes, URL-safe: unguessable report links and session tokens
export function randomToken(bytes = 24) {
  const b = crypto.getRandomValues(new Uint8Array(bytes));
  return btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export const clientIp = (req) => req.headers.get('cf-connecting-ip') || req.headers.get('x-real-ip') || '0.0.0.0';
export const ipHash = async (req, env) => (await sha256((env.IP_HASH_SALT || 'gleyde-visibility') + '|' + clientIp(req))).slice(0, 32);

// fixed window counter in D1. Returns { ok, retryAfter, n }: n is this call's own place in the count
// (the database hands out each number once, so exactly one caller sees n equal to the limit).
export async function rateLimit(env, key, limit, windowSec) {
  if (!env.DB) return { ok: true };
  const now = Math.floor(Date.now() / 1000);
  const row = await env.DB.prepare(
    `INSERT INTO rate_limits (k, n, reset) VALUES (?1, 1, ?2)
     ON CONFLICT(k) DO UPDATE SET n = CASE WHEN reset <= ?3 THEN 1 ELSE n + 1 END, reset = CASE WHEN reset <= ?3 THEN ?2 ELSE reset END
     RETURNING n, reset`,
  ).bind(key, now + windowSec, now).first();
  if (row && row.n > limit) return { ok: false, retryAfter: Math.max(1, row.reset - now), n: row.n };
  return { ok: true, n: row ? row.n : 0 };
}

export async function enforce(env, req, purpose, rules) {
  const h = await ipHash(req, env);
  for (const [limit, windowSec] of rules) {
    const r = await rateLimit(env, `${purpose}:${windowSec}:${h}`, limit, windowSec);
    if (!r.ok) throw new HttpError(429, `Too many requests. Please try again in ${r.retryAfter > 120 ? Math.ceil(r.retryAfter / 60) + ' minutes' : r.retryAfter + ' seconds'}.`, { retryAfter: r.retryAfter });
  }
  return h;
}

// A site-wide limit (not per connection) on things strangers can trigger that cost us something:
// each sends email from our domain, and the email plan has a small daily allowance that password
// reset and booking emails need too. Someone switching connections cannot get past this one.
export async function enforceSiteWide(env, purpose, limit, windowSec, message) {
  const r = await rateLimit(env, `all:${purpose}:${windowSec}`, limit, windowSec);
  if (!r.ok) throw new HttpError(429, message || 'We are getting a lot of requests right now. Please try again later.', { retryAfter: r.retryAfter });
}

// True when text typed into a name box carries a link or an address. Names go into emails we send
// ("Hi <name>,"), so a "name" like "Claim your prize at evil.example" would turn our confirmation
// emails into somebody else's advert, sent from our domain.
export const looksLikeLink = (s) => /:\/\/|www\.|[@<>]|[a-z0-9-]\.[a-z]{2,}(?:[\/\s]|$)/i.test(String(s || ''));

// A website address typed by a person, kept only when it is a plain http(s) link (never javascript:,
// data: and the like, which would run or open something when the link is clicked). Returns '' when empty,
// null when it is not acceptable.
export function webUrl(v, max = 300) {
  let s = str(v, max);
  if (!s) return '';
  if (/^[a-z][a-z0-9+.-]*:(?!\d)/i.test(s) && !/^https?:\/\//i.test(s)) return null; // some other scheme
  if (!/^https?:\/\//i.test(s)) s = 'https://' + s;
  try {
    const u = new URL(s);
    if ((u.protocol !== 'http:' && u.protocol !== 'https:') || u.username || u.password || !u.hostname.includes('.')) return null;
    return s;
  } catch { return null; }
}

export const str = (v, max) => (typeof v === 'string' ? v.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim().slice(0, max) : '');
export const EMAIL_RE = /^[^\s@<>()",;:]{1,64}@[a-z0-9.-]{1,253}\.[a-z]{2,24}$/i;

// Cache lifetimes for static files. /build/ names carry a content hash, so a changed file always
// has a new name and the old one can be cached for a year. HTML is revalidated on every visit
// (a cheap 304 when nothing changed), so a deploy shows up at once.
export function cacheControl(path) {
  if (path.startsWith('/build/')) return 'public, max-age=31536000, immutable';
  if (path.startsWith('/fonts/')) return 'public, max-age=2592000';
  // /cc/ files have fixed names, so revalidate them like HTML: a deploy that changes the API and
  // the page together must never pair a day-old cached cc.js with the new API (Dec 18 2026).
  if (path.startsWith('/cc/') || path.startsWith('/portal/')) return 'public, max-age=0, must-revalidate';
  if (path.endsWith('/') || path.endsWith('.html') || !/\.[a-z0-9]+$/i.test(path)) return 'public, max-age=0, must-revalidate';
  return 'public, max-age=86400';
}
