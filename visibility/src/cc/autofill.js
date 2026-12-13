// Automatic leads (see LEAD_AUTOFILL in config.js).
//   POST /api/leads-sync   the monthly GitHub job sends businesses here (GitHub OIDC sign-in, or Bearer LEADS_SYNC_TOKEN)
//   topUp(env)             gives each caller up to perCaller new businesses from their niche's pool
// The pool never hands out a number on the do-not-call list or one that is already a lead.

import { json, readJson, HttpError, str } from '../http.js';
import { normPhone, fmtPhone } from '../audit/extract.js';
import { timezoneForState } from '../compliance.js';
import { LEAD_AUTOFILL } from '../config.js';
import { completeLead } from './constants.js';

const MAX_BATCH = 1000;
const nicheKey = (v) => String(v || '').trim().toLowerCase();
export const autofillNiche = (name) => LEAD_AUTOFILL.niches.find((n) => nicheKey(n.name) === nicheKey(name)) || null;

export async function ensurePool(env) {
  await env.DB.prepare(`CREATE TABLE IF NOT EXISTS lead_pool (ext_id TEXT PRIMARY KEY, source TEXT NOT NULL, niche TEXT NOT NULL, category TEXT,
    business TEXT NOT NULL, phone_norm TEXT NOT NULL, website TEXT, city TEXT, state TEXT, confidence REAL, seen_at INTEGER NOT NULL, used_at INTEGER, lead_id INTEGER)`).run();
  await env.DB.prepare('CREATE INDEX IF NOT EXISTS lead_pool_niche ON lead_pool(niche, used_at)').run();
  await env.DB.prepare('CREATE INDEX IF NOT EXISTS lead_pool_phone ON lead_pool(phone_norm)').run();
}

async function sha(s) { return new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))); }
async function sameSecret(got, want) {
  const [a, b] = [await sha(got), await sha(want)];
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

// GitHub Actions sign-in (OIDC): the monthly job proves it is this repo's visibility-leads workflow on
// main, so no shared secret has to be stored anywhere. See LEAD_AUTOFILL.github in config.js.
const GH_ISSUER = 'https://token.actions.githubusercontent.com';
let jwks = null; // { keys, at }
const b64u = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));
async function githubKeys(fetchFn, refresh) {
  if (!jwks || refresh || Date.now() - jwks.at > 3600e3) {
    const r = await fetchFn(`${GH_ISSUER}/.well-known/jwks`);
    if (!r.ok) throw new HttpError(502, 'Could not load GitHub sign-in keys.');
    jwks = { keys: (await r.json()).keys || [], at: Date.now() };
  }
  return jwks.keys;
}
export async function githubJobOk(token, fetchFn = fetch, at = Date.now()) {
  const parts = token.split('.');
  if (parts.length !== 3) return false;
  let head, claims;
  try { head = JSON.parse(new TextDecoder().decode(b64u(parts[0]))); claims = JSON.parse(new TextDecoder().decode(b64u(parts[1]))); } catch { return false; }
  if (head.alg !== 'RS256' || !head.kid) return false;
  let jwk = (await githubKeys(fetchFn)).find((k) => k.kid === head.kid);
  if (!jwk) jwk = (await githubKeys(fetchFn, true)).find((k) => k.kid === head.kid);
  if (!jwk) return false;
  const key = await crypto.subtle.importKey('jwk', { kty: jwk.kty, n: jwk.n, e: jwk.e }, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64u(parts[2]), new TextEncoder().encode(`${parts[0]}.${parts[1]}`));
  const g = LEAD_AUTOFILL.github;
  const now = Math.floor(at / 1000);
  return ok && claims.iss === GH_ISSUER && claims.aud === g.audience && claims.repository === g.repository
    && claims.ref === 'refs/heads/main' && claims.workflow_ref === `${g.repository}/${g.workflow}@refs/heads/main`
    && Number(claims.exp) > now && Number(claims.nbf ?? claims.iat) <= now + 60;
}

// either the GitHub job's sign-in or, for a manual run, the LEADS_SYNC_TOKEN Worker secret
async function tokenOk(req, env, deps = {}) {
  const got = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '').trim();
  if (!got) return false;
  if (got.split('.').length === 3 && got.length > 100) return githubJobOk(got, deps.fetch || fetch);
  return Boolean(env.LEADS_SYNC_TOKEN && env.LEADS_SYNC_TOKEN.length >= 32 && (await sameSecret(got, env.LEADS_SYNC_TOKEN)));
}

// one business from the GitHub job -> a pool row, or null when it is unusable
export function poolRow(x, t) {
  const niche = autofillNiche(x?.niche);
  const phone = normPhone(x?.phone);
  const business = str(x?.business, 160).trim();
  const id = str(x?.id, 80).trim();
  if (!niche || !phone || !business || !id) return null;
  let website = str(x?.website, 300).trim() || null;
  if (website && !/^https?:\/\//i.test(website)) website = null;
  return {
    ext_id: `overture:${id}`, niche: niche.name, category: str(x.category, 80) || null, business, phone_norm: phone, website,
    city: str(x.city, 80).trim() || null, state: str(x.state, 2).toUpperCase() || LEAD_AUTOFILL.area.state,
    confidence: Number.isFinite(Number(x.confidence)) ? Number(x.confidence) : null, seen_at: t,
  };
}

export async function handleSync(req, env, deps) {
  if (req.method !== 'POST') throw new HttpError(405, 'POST only.');
  if (!(await tokenOk(req, env, deps))) throw new HttpError(401, 'Not signed in as the leads job.');
  await ensurePool(env);
  const b = await readJson(req, 4_000_000);
  const t = Date.now();
  // finish: forget unused businesses the latest pull no longer lists (closed or moved), then top up
  if (b.done) {
    const since = Number(b.startedAt);
    if (!Number.isFinite(since) || since > t || t - since > 86400e3) throw new HttpError(400, 'startedAt must be when this sync began.');
    const r = await env.DB.prepare('DELETE FROM lead_pool WHERE used_at IS NULL AND seen_at < ?').bind(since).run();
    const topped = await topUp(env);
    return json({ ok: true, removed: r.meta?.changes || 0, ...topped });
  }
  const list = Array.isArray(b.businesses) ? b.businesses : null;
  if (!list || list.length > MAX_BATCH) throw new HttpError(400, `Send businesses: an array of at most ${MAX_BATCH}.`);
  const rows = list.map((x) => poolRow(x, t)).filter(Boolean);
  if (rows.length) {
    await env.DB.batch(rows.map((r) => env.DB.prepare(`INSERT INTO lead_pool (ext_id, source, niche, category, business, phone_norm, website, city, state, confidence, seen_at)
      VALUES (?, 'overture', ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(ext_id) DO UPDATE SET niche = excluded.niche, category = excluded.category,
      business = excluded.business, phone_norm = excluded.phone_norm, website = excluded.website, city = excluded.city, state = excluded.state,
      confidence = excluded.confidence, seen_at = excluded.seen_at`)
      .bind(r.ext_id, r.niche, r.category, r.business, r.phone_norm, r.website, r.city, r.state, r.confidence, r.seen_at)));
  }
  return json({ ok: true, received: list.length, saved: rows.length, skipped: list.length - rows.length });
}

// Fill each active caller's list up to perCaller "New" leads from their niche. userId: just that caller.
export async function topUp(env, userId = null) {
  await ensurePool(env);
  const callers = (await env.DB.prepare(`SELECT u.id, n.niche FROM users u JOIN caller_niches n ON n.user_id = u.id
    WHERE u.active = 1 AND u.role IN ('caller', 'admin')${userId ? ' AND u.id = ?' : ''}`).bind(...(userId ? [userId] : [])).all()).results;
  let added = 0;
  const perCaller = {};
  for (const c of callers) {
    const niche = autofillNiche(c.niche);
    if (!niche) continue;
    const have = (await env.DB.prepare(`SELECT COUNT(*) n FROM leads WHERE assigned_to = ? AND status = 'New' AND ${completeLead()}`).bind(c.id).first('n')) || 0;
    const need = LEAD_AUTOFILL.perCaller - have;
    if (need <= 0) continue;
    // best listings first; skip do-not-call numbers and numbers already in the leads (any status, any caller)
    // only complete businesses: website and city too (name, phone, state and niche are always set)
    const picks = (await env.DB.prepare(`SELECT p.* FROM lead_pool p WHERE p.niche = ? AND p.used_at IS NULL
      AND trim(coalesce(p.website, '')) <> '' AND trim(coalesce(p.city, '')) <> '' AND length(trim(coalesce(p.state, ''))) = 2
      AND NOT EXISTS (SELECT 1 FROM dnc d WHERE d.phone_norm = p.phone_norm)
      AND NOT EXISTS (SELECT 1 FROM leads l WHERE l.phone_norm = p.phone_norm)
      ORDER BY coalesce(p.confidence, 0) DESC, p.ext_id LIMIT ?`).bind(niche.name, need * 2).all()).results;
    const seen = new Set();
    const chosen = [];
    for (const p of picks) { if (seen.has(p.phone_norm)) continue; seen.add(p.phone_norm); chosen.push(p); if (chosen.length >= need) break; }
    if (!chosen.length) continue;
    const t = Date.now();
    const stmts = [];
    for (const p of chosen) {
      stmts.push(env.DB.prepare(`INSERT INTO leads (created_at, updated_at, source, business, phone, phone_norm, website, city, state, timezone, industry, status, assigned_to)
        VALUES (?, ?, 'auto', ?, ?, ?, ?, ?, ?, ?, ?, 'New', ?)`).bind(t, t, p.business, fmtPhone(p.phone_norm), p.phone_norm, p.website, p.city, p.state, timezoneForState(p.state), niche.name, c.id));
      stmts.push(env.DB.prepare('UPDATE lead_pool SET used_at = ?, lead_id = (SELECT max(id) FROM leads WHERE phone_norm = ?) WHERE ext_id = ?').bind(t, p.phone_norm, p.ext_id));
    }
    // numbers that came twice in the pool are marked used too, so they are never offered again
    stmts.push(env.DB.prepare('UPDATE lead_pool SET used_at = ? WHERE used_at IS NULL AND phone_norm IN (SELECT phone_norm FROM leads)').bind(t));
    await env.DB.batch(stmts);
    added += chosen.length;
    perCaller[c.id] = chosen.length;
  }
  return { added, perCaller };
}

// admin view: niches, how many businesses wait in each pool, and who owns each
export async function poolSummary(env) {
  await ensurePool(env);
  const counts = Object.fromEntries((await env.DB.prepare('SELECT niche, COUNT(*) n FROM lead_pool WHERE used_at IS NULL GROUP BY niche').all()).results.map((r) => [r.niche, r.n]));
  const last = await env.DB.prepare('SELECT max(seen_at) t FROM lead_pool').first('t');
  return {
    area: LEAD_AUTOFILL.area.name, perCaller: LEAD_AUTOFILL.perCaller, credit: LEAD_AUTOFILL.credit, lastSync: last || null,
    niches: LEAD_AUTOFILL.niches.map((n) => ({ name: n.name, waiting: counts[n.name] || 0 })),
  };
}

// owners' view of the pool: businesses loaded but not given to any caller yet (100 per page)
function poolWhere(niche, q) {
  const where = ['p.used_at IS NULL'], args = [];
  const n = str(niche || '', 80).trim().toLowerCase();
  if (n) { where.push('lower(p.niche) = ?'); args.push(n); }
  const t = str(q || '', 80).toLowerCase().replace(/[%_]/g, '');
  if (t) { where.push('(lower(p.business) LIKE ? OR lower(p.city) LIKE ? OR p.phone_norm LIKE ?)'); args.push(`%${t}%`, `%${t}%`, `%${t.replace(/\D/g, '') || '~'}%`); }
  return { sql: where.join(' AND '), args };
}
export async function poolCount(env, niche) {
  await ensurePool(env);
  const w = poolWhere(niche, '');
  return (await env.DB.prepare(`SELECT COUNT(*) n FROM lead_pool p WHERE ${w.sql}`).bind(...w.args).first('n')) || 0;
}
export async function poolList(env, { niche, q, page = 0 }) {
  await ensurePool(env);
  const w = poolWhere(niche, q);
  const total = (await env.DB.prepare(`SELECT COUNT(*) n FROM lead_pool p WHERE ${w.sql}`).bind(...w.args).first('n')) || 0;
  const rows = (await env.DB.prepare(`SELECT p.ext_id, p.business, p.phone_norm, p.website, p.city, p.state, p.niche, (d.phone_norm IS NOT NULL) AS dnc
    FROM lead_pool p LEFT JOIN dnc d ON d.phone_norm = p.phone_norm WHERE ${w.sql} ORDER BY p.niche, coalesce(p.confidence, 0) DESC, p.ext_id LIMIT 100 OFFSET ?`)
    .bind(...w.args, Math.max(0, page) * 100).all()).results;
  return { total, page: Math.max(0, page), businesses: rows.map((r) => ({ id: r.ext_id, business: r.business, phone: fmtPhone(r.phone_norm), website: r.website, city: r.city, state: r.state, niche: r.niche, dnc: Boolean(r.dnc) })) };
}
