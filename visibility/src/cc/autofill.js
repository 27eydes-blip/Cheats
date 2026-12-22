// Automatic leads (see LEAD_AUTOFILL in config.js).
//   POST /api/leads-sync   the monthly GitHub job talks to the pool here (GitHub OIDC sign-in, or Bearer LEADS_SYNC_TOKEN):
//                          { list, after }     -> the pool's ids and fingerprints, a page at a time
//                          { businesses: [] }  -> add or update (only new or changed ones are sent)
//                          { remove: [] }      -> forget businesses the newest pull no longer lists (unused ones only)
//                          { done: true }      -> recount the pool and top up callers
//   topUp(env)             gives each caller up to perCaller new businesses from their niche's pool, nearest first
//   returnToPool(...)      uncalled automatic leads someone gave up go back to the pool for the next person
// The pool never hands out a number on the do-not-call list or one that is already a lead.

import { json, readJson, HttpError, str, isWriteLimit } from '../http.js';
import { normPhone, fmtPhone, phoneQuery } from '../audit/extract.js';
import { timezoneForState } from '../compliance.js';
import { LEAD_AUTOFILL, REGISTRY } from '../config.js';
import { completeLead } from './constants.js';
import { TOLL_FREE, blockFromRegistry, freshAreas, registryBlocked } from './registry.js';

const MAX_BATCH = 1000;
const LIST_PAGE = 10000;
const NEVER = 999999999; // rank of a business with no distance yet: handed out last
const nicheKey = (v) => String(v || '').trim().toLowerCase();
export const autofillNiche = (name) => LEAD_AUTOFILL.niches.find((n) => nicheKey(n.name) === nicheKey(name)) || null;
// a niche on hold (LEAD_AUTOFILL.niches: hold): nobody can pick it and none of its businesses are handed out
export const nicheHold = (name) => autofillNiche(name)?.hold || null;
// the states whose businesses reach a caller's list (LEAD_AUTOFILL.handOutStates); null = every state
const handOutStates = () => (Array.isArray(LEAD_AUTOFILL.handOutStates) && LEAD_AUTOFILL.handOutStates.length ? LEAD_AUTOFILL.handOutStates.map((x) => String(x).toUpperCase()) : null);

// once per database per Worker instance: the table, the nationwide columns (migration 0013) and indexes
const ready = new WeakSet();
export async function ensurePool(env) {
  if (ready.has(env.DB)) return;
  // Look first (reads), and only change what is missing. Reads keep working after the free plan's daily
  // write limit is used up, so the Leads and Call pages must not depend on a write just to open.
  const names = new Set((await env.DB.prepare("SELECT name FROM sqlite_master WHERE type IN ('table', 'index')").all()).results.map((r) => r.name));
  const cols = names.has('lead_pool') ? new Set((await env.DB.prepare('PRAGMA table_info(lead_pool)').all()).results.map((c) => c.name)) : new Set();
  const todo = [];
  if (!names.has('lead_pool')) todo.push(`CREATE TABLE IF NOT EXISTS lead_pool (ext_id TEXT PRIMARY KEY, source TEXT NOT NULL, niche TEXT NOT NULL, category TEXT,
    business TEXT NOT NULL, phone_norm TEXT NOT NULL, website TEXT, city TEXT, state TEXT, confidence REAL, seen_at INTEGER NOT NULL, used_at INTEGER, lead_id INTEGER)`);
  const fresh = !names.has('lead_pool');
  if (fresh || !cols.has('miles')) todo.push('ALTER TABLE lead_pool ADD COLUMN miles INTEGER');
  if (fresh || !cols.has('rank')) todo.push(`ALTER TABLE lead_pool ADD COLUMN rank INTEGER NOT NULL DEFAULT ${NEVER}`);
  if (fresh || !cols.has('h')) todo.push('ALTER TABLE lead_pool ADD COLUMN h TEXT');
  if (names.has('lead_pool_niche')) todo.push('DROP INDEX IF EXISTS lead_pool_niche');
  if (!names.has('lead_pool_open')) todo.push('CREATE INDEX IF NOT EXISTS lead_pool_open ON lead_pool(used_at, niche, rank)');
  if (!names.has('lead_pool_phone')) todo.push('CREATE INDEX IF NOT EXISTS lead_pool_phone ON lead_pool(phone_norm)');
  if (!names.has('leads_niche_city')) todo.push('CREATE INDEX IF NOT EXISTS leads_niche_city ON leads(industry, city)');
  // batches: how many "another 50 after 50 calls" batches a caller got that day (day = Eastern midnight, ms)
  if (!names.has('caller_refills')) todo.push('CREATE TABLE IF NOT EXISTS caller_refills (user_id INTEGER NOT NULL, day INTEGER NOT NULL, batches INTEGER NOT NULL, PRIMARY KEY (user_id, day))');
  if (!names.has('lead_pool_stats')) todo.push('CREATE TABLE IF NOT EXISTS lead_pool_stats (niche TEXT PRIMARY KEY, waiting INTEGER NOT NULL, updated_at INTEGER NOT NULL)');
  // n: businesses the job touched that UTC day; w: D1 rows it wrote doing so (LEAD_AUTOFILL.maxWritesPerDay)
  if (!names.has('lead_sync_days')) todo.push('CREATE TABLE IF NOT EXISTS lead_sync_days (day TEXT PRIMARY KEY, n INTEGER NOT NULL, w INTEGER NOT NULL DEFAULT 0)');
  else if (!(await env.DB.prepare('PRAGMA table_info(lead_sync_days)').all()).results.some((c) => c.name === 'w')) todo.push('ALTER TABLE lead_sync_days ADD COLUMN w INTEGER NOT NULL DEFAULT 0');
  try {
    for (const sql of todo) await env.DB.prepare(sql).run();
    // first run after the upgrade: count the pool once, from then on the counts are kept up to date
    if (!(await env.DB.prepare('SELECT 1 FROM lead_pool_stats LIMIT 1').first()) && (await env.DB.prepare('SELECT 1 FROM lead_pool LIMIT 1').first())) await recountPool(env, true);
  } catch (e) {
    if (!isWriteLimit(e)) throw e;
    // out of writes for today: carry on read-only and try again on a later request
    console.warn(JSON.stringify({ at: 'ensurePool', skipped: 'D1 daily write limit' }));
    return;
  }
  ready.add(env.DB);
}

// A top-up when someone opens Leads or Start calling is a bonus: if today's writes are used up, the page
// still opens with the leads they already have, and the top-up happens on a later visit.
export async function topUpIfPossible(env, userId) {
  try { return await topUp(env, userId); } catch (e) {
    if (!isWriteLimit(e)) throw e;
    console.warn(JSON.stringify({ at: 'topUp', skipped: 'D1 daily write limit' }));
    return { added: 0, perCaller: {}, skipped: true };
  }
}

// Workers Paid includes 50M D1 row writes a month for the whole account (the free plan allowed 100,000 a
// day); each business costs about 4 (the row and its indexes). The Worker keeps today's count of businesses (maxPerDay) and of the
// rows the job really wrote (maxWritesPerDay), so however often the job runs it leaves the rest of the
// day's writes to the team: logging calls, booking meetings, handing out leads.
const utcDay = (t = Date.now()) => new Date(t).toISOString().slice(0, 10);
const WRITES_PER_BUSINESS = 4; // a careful guess, used only to size a run before it starts
// how many businesses the pool holds: waiting ones are counted in lead_pool_stats, handed-out ones are few
// (an index range), so this reads a few hundred rows instead of the whole pool
async function poolTotal(env) {
  const waiting = (await env.DB.prepare('SELECT COALESCE(SUM(waiting), 0) n FROM lead_pool_stats').first('n')) || 0;
  const used = (await env.DB.prepare('SELECT COUNT(*) n FROM lead_pool WHERE used_at IS NOT NULL').first('n')) || 0;
  return waiting + used;
}
// the most the pool may hold today: poolCap, or that day's lower poolCapByDay
export function poolCapFor(day = utcDay()) {
  const cap = LEAD_AUTOFILL.poolCap || Infinity;
  const today = LEAD_AUTOFILL.poolCapByDay?.[day];
  return Number.isFinite(today) ? Math.min(cap, today) : cap;
}
// how many more businesses the pool may gain today (and the pool's size, and whether it is full for good)
async function poolRoom(env) {
  const total = await poolTotal(env);
  const cap = poolCapFor();
  return { total, room: Math.max(0, cap === Infinity ? 1e12 : cap - total), finished: !!LEAD_AUTOFILL.poolCap && total >= LEAD_AUTOFILL.poolCap };
}
async function quotaLeft(env) {
  const row = (await env.DB.prepare('SELECT n, w FROM lead_sync_days WHERE day = ?').bind(utcDay()).first()) || { n: 0, w: 0 };
  const byCount = (LEAD_AUTOFILL.maxPerDay || 1e9) - (row.n || 0);
  const byWrites = Math.floor(((LEAD_AUTOFILL.maxWritesPerDay || 1e12) - (row.w || 0)) / WRITES_PER_BUSINESS);
  return Math.max(0, Math.min(byCount, byWrites));
}
async function useQuota(env, n) {
  if (n > (await quotaLeft(env))) throw new HttpError(429, 'Today\'s sync limit is used up (LEAD_AUTOFILL.maxPerDay / maxWritesPerDay); the next run carries on.');
  await env.DB.batch([
    env.DB.prepare('INSERT INTO lead_sync_days (day, n) VALUES (?, ?) ON CONFLICT(day) DO UPDATE SET n = n + excluded.n').bind(utcDay(), n),
    env.DB.prepare('DELETE FROM lead_sync_days WHERE day < ?').bind(utcDay(Date.now() - 30 * 86400e3)),
  ]);
}
// after a batch: add the rows D1 says it wrote (or the guess, if it does not say)
async function countWrites(env, results, n) {
  const said = results.reduce((a, r) => a + (Number(r?.meta?.rows_written) || 0), 0);
  const w = said || n * WRITES_PER_BUSINESS;
  await env.DB.prepare('UPDATE lead_sync_days SET w = w + ? WHERE day = ?').bind(w, utcDay()).run();
}

// nearest ring first, then the best listing inside the ring (lower = handed out sooner)
export function poolRank(miles, confidence) {
  if (!Number.isFinite(miles) || miles < 0) return NEVER;
  const ring = Math.floor(miles / Math.max(1, LEAD_AUTOFILL.ringMiles || 10));
  const c = Number.isFinite(confidence) ? Math.max(0, Math.min(1, confidence)) : 0;
  return Math.min(NEVER, ring * 1000 + Math.round((1 - c) * 999));
}

// waiting businesses per niche, counted once (after a sync) and then kept current by the top-up
export async function recountPool(env, fromEnsure = false) {
  if (!fromEnsure) await ensurePool(env);
  const t = Date.now();
  await env.DB.batch([
    env.DB.prepare('DELETE FROM lead_pool_stats'),
    env.DB.prepare('INSERT INTO lead_pool_stats (niche, waiting, updated_at) SELECT niche, COUNT(*), ? FROM lead_pool WHERE used_at IS NULL GROUP BY niche').bind(t),
  ]);
}
async function waitingByNiche(env) {
  await ensurePool(env);
  return Object.fromEntries((await env.DB.prepare('SELECT niche, waiting FROM lead_pool_stats').all()).results.map((r) => [r.niche, r.waiting]));
}
// add (or, negative, take away) waiting businesses per niche: { Dentists: 12, Plumbers: -3 }
function statsDelta(env, deltas) {
  const t = Date.now();
  return Object.entries(deltas).filter(([, n]) => n).map(([niche, n]) => env.DB.prepare(`INSERT INTO lead_pool_stats (niche, waiting, updated_at) VALUES (?, max(0, ?), ?)
    ON CONFLICT(niche) DO UPDATE SET waiting = max(0, waiting + ?)`).bind(niche, n, t, n));
}
// ids (or phones) in chunks: D1 allows at most 100 bound values in one statement
const chunks = (list, n = 90) => Array.from({ length: Math.ceil(list.length / n) }, (_, i) => list.slice(i * n, i * n + n));
const marks = (list) => list.map(() => '?').join(',');
// same business, written two ways: case, spacing and punctuation ignored; websites without http, www or a trailing slash
const sameName = (v) => String(v || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const siteKey = (v) => String(v || '').toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/[?#].*$/, '').replace(/\/+$/, '');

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
  const miles = x?.miles == null || x.miles === '' ? NaN : Number(x.miles);
  const confidence = Number.isFinite(Number(x.confidence)) ? Number(x.confidence) : null;
  const state = str(x.state, 2).toUpperCase();
  if (!/^[A-Z]{2}$/.test(state)) return null;
  return {
    ext_id: `overture:${id}`, niche: niche.name, category: str(x.category, 80) || null, business, phone_norm: phone, website,
    city: str(x.city, 80).trim() || null, state, confidence, seen_at: t,
    miles: Number.isFinite(miles) && miles >= 0 ? Math.round(miles) : null, rank: poolRank(miles, confidence), h: str(x.h, 40).trim() || null,
  };
}

export async function handleSync(req, env, deps) {
  if (req.method !== 'POST') throw new HttpError(405, 'POST only.');
  if (!(await tokenOk(req, env, deps))) throw new HttpError(401, 'Not signed in as the leads job.');
  await ensurePool(env);
  const b = await readJson(req, 4_000_000);
  const t = Date.now();
  // what the pool holds now, so the job only sends what changed (ids after `after`, in id order)
  // how many more businesses the job may add, change or remove today (LEAD_AUTOFILL.maxPerDay, UTC day)
  if (b.quota) {
    const left = await quotaLeft(env);
    const { total, room, finished } = await poolRoom(env);
    return json({ ok: true, left: finished ? 0 : left, room: finished ? 0 : room, total, finished });
  }
  if (b.list) {
    const after = str(b.after || '', 100);
    const rows = (await env.DB.prepare('SELECT ext_id, h FROM lead_pool WHERE ext_id > ? ORDER BY ext_id LIMIT ?').bind(after, LIST_PAGE).raw());
    return json({ ok: true, rows, more: rows.length === LIST_PAGE });
  }
  // forget businesses the newest pull no longer lists (closed or moved); ones already handed out stay
  if (b.remove) {
    const ids = Array.isArray(b.remove) ? b.remove.map((x) => str(x, 100)).filter(Boolean) : null;
    if (!ids || ids.length > MAX_BATCH) throw new HttpError(400, `Send remove: an array of at most ${MAX_BATCH} ids.`);
    await useQuota(env, ids.length);
    const deltas = {};
    for (const part of chunks(ids)) {
      for (const r of (await env.DB.prepare(`SELECT niche, COUNT(*) n FROM lead_pool WHERE used_at IS NULL AND ext_id IN (${marks(part)}) GROUP BY niche`).bind(...part).all()).results) deltas[r.niche] = (deltas[r.niche] || 0) - r.n;
    }
    const stmts = chunks(ids).map((part) => env.DB.prepare(`DELETE FROM lead_pool WHERE used_at IS NULL AND ext_id IN (${marks(part)})`).bind(...part));
    const res = stmts.length ? await env.DB.batch([...stmts, ...statsDelta(env, deltas)]) : [];
    if (res.length) await countWrites(env, res, ids.length);
    return json({ ok: true, removed: res.slice(0, stmts.length).reduce((n, r) => n + (r.meta?.changes || 0), 0) });
  }
  // finish: top up every caller; recount: true (the monthly full run) also recounts the pool from scratch
  if (b.done) {
    if (b.recount) await recountPool(env);
    return json({ ok: true, ...(await topUp(env)) });
  }
  const list = Array.isArray(b.businesses) ? b.businesses : null;
  if (!list || list.length > MAX_BATCH) throw new HttpError(400, `Send businesses: an array of at most ${MAX_BATCH}.`);
  const { room, finished } = await poolRoom(env);
  if (finished) throw new HttpError(409, 'The pool is full (LEAD_AUTOFILL.poolCap): nothing more is added.');
  let rows = list.map((x) => poolRow(x, t)).filter(Boolean);
  let dbBytes = null;
  // which ones are new, so the waiting counts can be raised without counting the whole pool
  const known = new Set();
  for (const part of chunks(rows.map((r) => r.ext_id))) {
    for (const r of (await env.DB.prepare(`SELECT ext_id FROM lead_pool WHERE ext_id IN (${marks(part)})`).bind(...part).all()).results) known.add(r.ext_id);
  }
  // never past today's ceiling (poolCap / poolCapByDay): new ones beyond the room left are not saved
  let fresh = 0;
  rows = rows.filter((r) => known.has(r.ext_id) || ++fresh <= room);
  await useQuota(env, rows.length);
  if (rows.length) {
    const deltas = {};
    for (const r of rows) if (!known.has(r.ext_id)) deltas[r.niche] = (deltas[r.niche] || 0) + 1;
    const res = await env.DB.batch(rows.map((r) => env.DB.prepare(`INSERT INTO lead_pool (ext_id, source, niche, category, business, phone_norm, website, city, state, confidence, seen_at, miles, rank, h)
      VALUES (?, 'overture', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(ext_id) DO UPDATE SET niche = excluded.niche, category = excluded.category,
      business = excluded.business, phone_norm = excluded.phone_norm, website = excluded.website, city = excluded.city, state = excluded.state,
      confidence = excluded.confidence, seen_at = excluded.seen_at, miles = excluded.miles, rank = excluded.rank, h = excluded.h`)
      .bind(r.ext_id, r.niche, r.category, r.business, r.phone_norm, r.website, r.city, r.state, r.confidence, r.seen_at, r.miles, r.rank, r.h))
      .concat(statsDelta(env, deltas)));
    await countWrites(env, res, rows.length);
    // D1 reports the database size after each write; the job stops before the plan's size limit
    dbBytes = res.at(-1)?.meta?.size_after ?? null;
  }
  return json({ ok: true, received: list.length, saved: rows.length, skipped: list.length - rows.length, dbBytes, full: fresh > room });
}

// Fill each active caller's list up to perCaller "New" leads from their niche, never more (Tristan: 50 at
// a time). userId: just that caller.
export async function topUp(env, userId = null) {
  await ensurePool(env);
  const callers = (await env.DB.prepare(`SELECT u.id, n.niche FROM users u JOIN caller_niches n ON n.user_id = u.id
    WHERE u.active = 1 AND u.role IN ('caller', 'admin')${userId ? ' AND u.id = ?' : ''}`).bind(...(userId ? [userId] : [])).all()).results;
  let added = 0;
  const perCaller = {};
  // While a Do Not Call registry list is current, only area codes that can be checked are handed out
  // (and toll-free numbers, which are never someone's personal phone). See registry.js.
  const fresh = callers.length ? await freshAreas(env) : [];
  const areas = fresh.length && REGISTRY.onlyCheckedAreas ? [...fresh, ...TOLL_FREE] : null;
  for (const c of callers) {
    const niche = autofillNiche(c.niche);
    if (!niche || niche.hold) continue; // a niche on hold hands out nothing
    const have = (await env.DB.prepare(`SELECT COUNT(*) n FROM leads WHERE assigned_to = ? AND status = 'New' AND ${completeLead()}`).bind(c.id).first('n')) || 0;
    const need = LEAD_AUTOFILL.perCaller - have;
    if (need <= 0) continue;
    // nearest to home first (rank: ring of miles, then best listing), walking the lead_pool_open index so a
    // million-row pool costs only the rows looked at; skip do-not-call numbers and numbers already in the
    // leads (any status, any caller); only complete businesses: website and city too
    // and only businesses in the hand-out states (Michigan and its neighbours, until the other states' calling rules are checked)
    const states = handOutStates();
    const picks = (await env.DB.prepare(`SELECT p.* FROM lead_pool p WHERE p.used_at IS NULL AND p.niche = ?
      AND trim(coalesce(p.website, '')) <> '' AND trim(coalesce(p.city, '')) <> '' AND length(trim(coalesce(p.state, ''))) = 2
      ${states ? `AND upper(trim(p.state)) IN (${marks(states)})` : ''}
      ${areas ? `AND substr(p.phone_norm, 1, 3) IN (${marks(areas)})` : ''}
      AND NOT EXISTS (SELECT 1 FROM dnc d WHERE d.phone_norm = p.phone_norm)
      AND NOT EXISTS (SELECT 1 FROM leads l WHERE l.phone_norm = p.phone_norm)
      ORDER BY p.rank LIMIT ?`).bind(niche.name, ...(states || []), ...(areas || []), need * 3).all()).results;
    // on the national registry: never handed out, and on the do-not-call list from now on, so the query
    // above skips it next time. Old lists still block what they know.
    const listed = await registryBlocked(env, picks.map((p) => p.phone_norm));
    if (listed.size) for (const part of chunks([...listed], 50)) await env.DB.batch(blockFromRegistry(env, part));
    // one business, one caller: the pool is phone-deduped, but a business can be listed twice with two
    // numbers, so the same name or website in the same city and niche counts as the same business too
    const seen = new Set();
    const cities = [...new Set(picks.map((p) => p.city))];
    for (const part of chunks(cities)) {
      for (const l of (await env.DB.prepare(`SELECT business, website, city FROM leads WHERE industry = ? AND city IN (${marks(part)})`).bind(niche.name, ...part).all()).results) {
        seen.add(`n:${sameName(l.business)}|${sameName(l.city)}`);
        if (siteKey(l.website)) seen.add(`w:${siteKey(l.website)}|${sameName(l.city)}`);
      }
    }
    const chosen = [], copies = [];
    for (const p of picks) {
      if (listed.has(p.phone_norm)) continue;
      const keys = [`p:${p.phone_norm}`, `n:${sameName(p.business)}|${sameName(p.city)}`, ...(siteKey(p.website) ? [`w:${siteKey(p.website)}|${sameName(p.city)}`] : [])];
      if (keys.some((k) => seen.has(k))) { copies.push(p); continue; }
      keys.forEach((k) => seen.add(k));
      chosen.push(p);
      if (chosen.length >= need) break;
    }
    const t = Date.now();
    // a copy of a business someone already has is used up too, so it is never offered again
    if (copies.length) {
      const r = await env.DB.batch(chunks(copies.map((p) => p.ext_id)).map((part) => env.DB.prepare(`UPDATE lead_pool SET used_at = ? WHERE used_at IS NULL AND ext_id IN (${marks(part)})`).bind(t, ...part)));
      const n = r.reduce((a, x) => a + (x.meta?.changes || 0), 0);
      if (n) await env.DB.batch(statsDelta(env, { [niche.name]: -n }));
    }
    if (!chosen.length) continue;
    // Every check is repeated inside the write, which D1 runs as one transaction, one batch at a time.
    // So two callers in the same niche topping up at the same moment (or the morning job running while
    // someone opens Start calling) can both pick the same business, but only the first write gets it;
    // the second finds it taken and gives that caller nothing for it.
    const inserts = [], poolMarks = [];
    for (const p of chosen) {
      inserts.push(env.DB.prepare(`INSERT INTO leads (created_at, updated_at, source, business, phone, phone_norm, website, city, state, timezone, industry, status, assigned_to)
        SELECT ?, ?, 'auto', ?, ?, ?, ?, ?, ?, ?, ?, 'New', ?
        WHERE EXISTS (SELECT 1 FROM lead_pool WHERE ext_id = ? AND used_at IS NULL)
          AND NOT EXISTS (SELECT 1 FROM leads WHERE phone_norm = ?)
          AND NOT EXISTS (SELECT 1 FROM dnc WHERE phone_norm = ?)
          AND NOT EXISTS (SELECT 1 FROM leads WHERE industry = ? AND city = ? AND (lower(trim(business)) = lower(trim(?)) OR website = ?))`)
        .bind(t, t, p.business, fmtPhone(p.phone_norm), p.phone_norm, p.website, p.city, p.state, timezoneForState(p.state), niche.name, c.id,
          p.ext_id, p.phone_norm, p.phone_norm, niche.name, p.city, p.business, p.website));
      // used either way: handed out now, or already someone else's, so it is never offered again
      poolMarks.push(env.DB.prepare('UPDATE lead_pool SET used_at = ?, lead_id = (SELECT max(id) FROM leads WHERE phone_norm = ?) WHERE ext_id = ? AND used_at IS NULL').bind(t, p.phone_norm, p.ext_id));
    }
    // the same numbers elsewhere in the pool are marked used too, so they are never offered again
    const dupStmts = chunks(chosen.map((p) => p.phone_norm)).map((part) => env.DB.prepare(`UPDATE lead_pool SET used_at = ? WHERE used_at IS NULL AND phone_norm IN (${marks(part)})`).bind(t, ...part));
    const stmts = [];
    chosen.forEach((_, i) => stmts.push(inserts[i], poolMarks[i]));
    const res = await env.DB.batch([...stmts, ...dupStmts]);
    const got = res.filter((_, i) => i < stmts.length && i % 2 === 0).reduce((n, r) => n + (r.meta?.changes || 0), 0);
    const used = res.filter((_, i) => i >= stmts.length || i % 2 === 1).reduce((n, r) => n + (r.meta?.changes || 0), 0);
    if (used) await env.DB.batch(statsDelta(env, { [niche.name]: -used }));
    if (!got) continue;
    added += got;
    perCaller[c.id] = got;
  }
  return { added, perCaller };
}

// admin view: niches, how many businesses wait in each pool, and who owns each
export async function poolSummary(env) {
  const counts = await waitingByNiche(env);
  const last = await env.DB.prepare('SELECT min(updated_at) t FROM lead_pool_stats').first('t'); // the last full recount = the last sync
  return {
    area: LEAD_AUTOFILL.area.name, home: LEAD_AUTOFILL.area.home.name, perCaller: LEAD_AUTOFILL.perCaller, callersPerNiche: LEAD_AUTOFILL.callersPerNiche, credit: LEAD_AUTOFILL.credit, lastSync: last || null,
    handOutStates: handOutStates(),
    niches: LEAD_AUTOFILL.niches.map((n) => ({ name: n.name, waiting: counts[n.name] || 0, recommended: Boolean(n.recommended), hold: n.hold || null })),
  };
}

// owners' view of the pool: businesses loaded but not given to any caller yet (100 per page). Pool
// niches are always the LEAD_AUTOFILL names, so a niche filter matches exactly and uses the index.
const SEARCH_COUNT_CAP = 10000; // a text search counts at most this many (it has to read the rows)
function poolWhere(niche, q) {
  const where = ['p.used_at IS NULL'], args = [];
  if (str(niche || '', 80).trim()) { where.push('p.niche = ?'); args.push(autofillNiche(niche)?.name || '~none~'); }
  const t = str(q || '', 80).toLowerCase().replace(/[%_]/g, '');
  if (t) { where.push('(lower(p.business) LIKE ? OR lower(p.city) LIKE ? OR p.phone_norm LIKE ?)'); args.push(`%${t}%`, `%${t}%`, `%${phoneQuery(t).digits || '~'}%`); }
  return { sql: where.join(' AND '), args, search: Boolean(t) };
}
export async function poolCount(env, niche) {
  const counts = await waitingByNiche(env);
  if (!str(niche || '', 80).trim()) return Object.values(counts).reduce((a, b) => a + b, 0);
  return counts[autofillNiche(niche)?.name] || 0;
}
export async function poolList(env, { niche, q, page = 0 }) {
  await ensurePool(env);
  const w = poolWhere(niche, q);
  const total = w.search
    ? (await env.DB.prepare(`SELECT COUNT(*) n FROM (SELECT 1 FROM lead_pool p WHERE ${w.sql} LIMIT ${SEARCH_COUNT_CAP})`).bind(...w.args).first('n')) || 0
    : await poolCount(env, niche);
  const rows = (await env.DB.prepare(`SELECT p.ext_id, p.business, p.phone_norm, p.website, p.city, p.state, p.niche, p.miles, (d.phone_norm IS NOT NULL) AS dnc
    FROM lead_pool p LEFT JOIN dnc d ON d.phone_norm = p.phone_norm WHERE ${w.sql} ORDER BY p.niche, p.rank LIMIT 100 OFFSET ?`)
    .bind(...w.args, Math.max(0, page) * 100).all()).results;
  return {
    total, capped: w.search && total >= SEARCH_COUNT_CAP, page: Math.max(0, page),
    businesses: rows.map((r) => ({ id: r.ext_id, business: r.business, phone: fmtPhone(r.phone_norm), website: r.website, city: r.city, state: r.state, niche: r.niche, miles: r.miles, dnc: Boolean(r.dnc) })),
  };
}

// Leads a person gives up (switching niche, deactivated) that nobody has called, logged or booked yet:
// the lead rows go and their businesses go back into the pool, so they are handed out again nearest
// first to whoever tops up next, instead of sitting on a "no caller yet" pile. userId: only that
// person's; null: every such lead with no caller. keepNiche: leave leads in this niche alone.
export async function returnToPool(env, userId = null, keepNiche = null) {
  const who = userId == null ? 'l.assigned_to IS NULL' : 'l.assigned_to = ?';
  const rows = (await env.DB.prepare(`SELECT l.id, l.industry FROM leads l
    WHERE ${who} AND l.source = 'auto' AND l.status = 'New' AND l.call_count = 0 AND l.last_called_at IS NULL
      AND lower(trim(coalesce(l.industry, ''))) <> ?
      AND NOT EXISTS (SELECT 1 FROM calls c WHERE c.lead_id = l.id) AND NOT EXISTS (SELECT 1 FROM notes n WHERE n.lead_id = l.id)
      AND NOT EXISTS (SELECT 1 FROM meetings m WHERE m.lead_id = l.id) AND NOT EXISTS (SELECT 1 FROM deals d WHERE d.lead_id = l.id)
      AND NOT EXISTS (SELECT 1 FROM audits a WHERE a.lead_id = l.id)
      AND EXISTS (SELECT 1 FROM lead_pool p WHERE p.lead_id = l.id)`)
    .bind(...(userId == null ? [] : [userId]), keepNiche ? nicheKey(keepNiche) : '\u0000').all()).results;
  if (!rows.length) return 0;
  const mine = userId == null ? 'assigned_to IS NULL' : 'assigned_to = ?';
  const me = userId == null ? [] : [userId];
  let gone = 0;
  for (const part of chunks(rows.map((r) => r.id), 40)) {
    const pool = (await env.DB.prepare(`SELECT niche, COUNT(*) n FROM lead_pool WHERE lead_id IN (${marks(part)}) GROUP BY niche`).bind(...part).all()).results;
    // the same checks again inside the write (one transaction), so a lead called in the meantime stays
    const still = `SELECT id FROM leads WHERE id IN (${marks(part)}) AND status = 'New' AND call_count = 0 AND ${mine}`;
    const res = await env.DB.batch([
      env.DB.prepare(`UPDATE lead_pool SET used_at = NULL, lead_id = NULL WHERE lead_id IN (${still})`).bind(...part, ...me),
      env.DB.prepare(`DELETE FROM leads WHERE id IN (${still})`).bind(...part, ...me),
    ]);
    gone += res[1].meta?.changes || 0;
    if (res[0].meta?.changes === pool.reduce((a, r) => a + r.n, 0) && pool.length) await env.DB.batch(statsDelta(env, Object.fromEntries(pool.map((r) => [r.niche, r.n]))));
  }
  return gone;
}
