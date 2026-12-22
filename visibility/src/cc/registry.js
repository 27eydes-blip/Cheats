// The National Do Not Call Registry check (Tristan, Dec 22 2026: "Protect the calling").
//
// An owner downloads the FTC's full list for up to five area codes (free) at telemarketing.donotcall.gov
// and picks the file on Owner > Do not call. The browser reads it and packs each area code into a small map:
// one bit for every possible number (10,000 numbers = 1,250 bytes per prefix, base64 here). The map answers
// "is this number on the registry?" exactly, for leads we have today and leads that arrive next month,
// without keeping a list of anyone's phone numbers.
//
//   registryBlocked(env, phones)   which of these numbers are on the registry
//   freshAreas(env)                area codes whose list was downloaded less than REGISTRY.goodForDays ago
//   savePart / finishArea          the upload, one area code at a time (owners only, see api.js)
//   blockNumber(env, ...)          a person asked not to be called: always wins over a registry entry
//
// A business number found on the registry goes into the same dnc table every other check already reads
// (source = 'registry'), so it is blocked everywhere at once. Loading a newer list takes those entries off
// again if the number has left the registry. A number someone asked us not to call never comes off this way.
//
// Calls to a business are outside the federal registry rules; this protects owners whose listed number is
// their own cell. It is not legal advice.

import { HttpError } from '../http.js';
import { REGISTRY } from '../config.js';

const DAY = 86400e3;
const int = (v) => (Number.isInteger(v) ? v : NaN);
export const REGISTRY_REASON = 'On the National Do Not Call Registry';
// numbers that belong to businesses only: nobody's personal phone is toll-free
export const TOLL_FREE = ['800', '833', '844', '855', '866', '877', '888'];
const PREFIX_BYTES = 1250; // 10,000 bits
const marks = (list) => list.map(() => '?').join(',');
const chunks = (list, n = 90) => Array.from({ length: Math.ceil(list.length / n) }, (_, i) => list.slice(i * n, i * n + n));

// migration 0033, also done here so it works before the migration is applied remotely. Looks first, so a
// page still opens on a day when the database takes no more writes.
const ready = new WeakSet();
export async function ensureRegistry(env) {
  if (ready.has(env.DB)) return;
  if (!(await env.DB.prepare('PRAGMA table_info(dnc)').all()).results.some((c) => c.name === 'source')) {
    try { await env.DB.prepare('ALTER TABLE dnc ADD COLUMN source TEXT').run(); } catch (e) { if (!/duplicate column/i.test(String(e?.message))) throw e; }
  }
  const have = new Set((await env.DB.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'dnc_registry%'").all()).results.map((r) => r.name));
  if (!have.has('dnc_registry')) await env.DB.prepare('CREATE TABLE IF NOT EXISTS dnc_registry (prefix TEXT PRIMARY KEY, bits TEXT NOT NULL, batch TEXT NOT NULL)').run();
  if (!have.has('dnc_registry_areas')) await env.DB.prepare('CREATE TABLE IF NOT EXISTS dnc_registry_areas (area_code TEXT PRIMARY KEY, numbers INTEGER NOT NULL, downloaded_at INTEGER NOT NULL, loaded_at INTEGER NOT NULL, loaded_by INTEGER)').run();
  ready.add(env.DB);
}

const unpack = (b64) => { const s = atob(b64); return s.length === PREFIX_BYTES ? s : null; };
const isSet = (bytes, n) => Boolean(bytes.charCodeAt(n >> 3) & (1 << (n & 7)));
const countBits = (bytes) => { let c = 0; for (let i = 0; i < bytes.length; i++) for (let v = bytes.charCodeAt(i); v; v &= v - 1) c++; return c; };

// the numbers in `phones` (10 digits each) that are on a loaded list
export async function registryBlocked(env, phones) {
  await ensureRegistry(env);
  const list = [...new Set(phones.filter((x) => /^\d{10}$/.test(x || '')))];
  const hits = new Set();
  for (const part of chunks([...new Set(list.map((x) => x.slice(0, 6)))])) {
    const maps = new Map((await env.DB.prepare(`SELECT prefix, bits FROM dnc_registry WHERE prefix IN (${marks(part)})`).bind(...part).all()).results.map((r) => [r.prefix, unpack(r.bits)]));
    for (const x of list) { const map = maps.get(x.slice(0, 6)); if (map && isSet(map, Number(x.slice(6)))) hits.add(x); }
  }
  return hits;
}

export async function areaRows(env, now = Date.now()) {
  await ensureRegistry(env);
  const { results } = await env.DB.prepare(`SELECT a.*, u.name AS loaded_by_name, (SELECT COUNT(*) FROM dnc d WHERE d.source = 'registry' AND substr(d.phone_norm, 1, 3) = a.area_code) AS blocked
    FROM dnc_registry_areas a LEFT JOIN users u ON u.id = a.loaded_by ORDER BY a.area_code`).all();
  return results.map((r) => ({ areaCode: r.area_code, numbers: r.numbers, blocked: r.blocked, downloadedAt: r.downloaded_at, loadedAt: r.loaded_at, loadedBy: r.loaded_by_name || null,
    goodUntil: r.downloaded_at + REGISTRY.goodForDays * DAY, fresh: r.downloaded_at + REGISTRY.goodForDays * DAY > now }));
}

// Area codes new leads may come from. Empty = no list is current (none loaded yet, or all of them are too
// old), and then leads are handed out the way they were before; old lists still block what they know.
export async function freshAreas(env, now = Date.now()) {
  await ensureRegistry(env);
  return (await env.DB.prepare('SELECT area_code FROM dnc_registry_areas WHERE downloaded_at > ?').bind(now - REGISTRY.goodForDays * DAY).all()).results.map((r) => r.area_code);
}

// for the owners' "Needs you" list: nothing loaded yet, or a list is about to be too old
export async function registryDue(env, now = Date.now()) {
  const rows = await areaRows(env, now);
  if (!rows.length) return { loaded: 0, due: true, goodUntil: null, expired: false };
  const first = Math.min(...rows.map((r) => r.goodUntil));
  return { loaded: rows.length, due: first - now < REGISTRY.remindDaysBefore * DAY, goodUntil: first, expired: first <= now };
}

// Block a number because a person asked. A registry entry for it becomes a real request, so loading a newer
// list can never take it off again. changes = 0 when it was already a request.
export const blockNumber = (env, phone, reason, userId, t) => env.DB.prepare(`INSERT INTO dnc (phone_norm, reason, added_by, created_at, source) VALUES (?, ?, ?, ?, NULL)
  ON CONFLICT(phone_norm) DO UPDATE SET reason = excluded.reason, added_by = excluded.added_by, created_at = excluded.created_at, source = NULL WHERE dnc.source = 'registry'`).bind(phone, reason, userId, t);

export const blockFromRegistry = (env, phones, t = Date.now()) => [...phones].map((x) => env.DB.prepare("INSERT OR IGNORE INTO dnc (phone_norm, reason, added_by, created_at, source) VALUES (?, ?, NULL, ?, 'registry')").bind(x, REGISTRY_REASON, t));

const readArea = (v) => { const a = String(v || ''); if (!/^[2-9]\d\d$/.test(a)) throw new HttpError(400, 'That is not a US area code.'); return a; };
const readBatch = (v) => { const b = String(v || ''); if (!/^[a-z0-9]{8,40}$/.test(b)) throw new HttpError(400, 'The upload is missing its number. Pick the file again.'); return b; };

// one piece of an area code: { areaCode, batch, prefixes: { '200': base64 of 1,250 bytes, ... } }
export async function savePart(env, b) {
  await ensureRegistry(env);
  const area = readArea(b.areaCode), batch = readBatch(b.batch);
  const list = Object.entries(b.prefixes && typeof b.prefixes === 'object' ? b.prefixes : {});
  if (!list.length || list.length > REGISTRY.prefixesPerPart) throw new HttpError(400, 'Nothing to save in this part of the file.');
  const stmts = list.map(([p, bits]) => {
    let ok = false;
    try { ok = /^\d{3}$/.test(p) && typeof bits === 'string' && bits.length < 1700 && Boolean(unpack(bits)); } catch { /* not base64 */ }
    if (!ok) throw new HttpError(400, 'Part of the file could not be read. Pick the file again.');
    return env.DB.prepare('INSERT INTO dnc_registry (prefix, bits, batch) VALUES (?, ?, ?) ON CONFLICT(prefix) DO UPDATE SET bits = excluded.bits, batch = excluded.batch').bind(area + p, bits, batch);
  });
  for (const part of chunks(stmts, 50)) await env.DB.batch(part);
  return { saved: list.length };
}

// The whole area code has arrived: check that nothing is missing, make it the current list, then block every
// uncalled or unanswered lead that is on it. { areaCode, batch, numbers, downloadedAt }
export async function finishArea(env, b, me, now = Date.now()) {
  await ensureRegistry(env);
  const area = readArea(b.areaCode), batch = readBatch(b.batch), numbers = int(b.numbers), at = int(b.downloadedAt);
  if (!(numbers >= REGISTRY.minNumbers)) throw new HttpError(400, `The list for ${area} has only ${numbers || 0} numbers, so it looks cut off or is a change list. Download the full list again.`);
  if (!Number.isFinite(at) || at > now + DAY || at < now - REGISTRY.goodForDays * DAY) throw new HttpError(400, `Pick the day you downloaded the list. It must be within the last ${REGISTRY.goodForDays} days.`);
  let got = 0;
  for (let lead = 0; lead <= 9; lead++) {
    for (const r of (await env.DB.prepare('SELECT bits FROM dnc_registry WHERE prefix >= ? AND prefix < ? AND batch = ?').bind(`${area}${lead}`, `${area}${lead}:`, batch).all()).results) got += countBits(unpack(r.bits) || '');
  }
  if (got !== numbers) throw new HttpError(409, `Only part of the ${area} list arrived (${got.toLocaleString('en-US')} of ${numbers.toLocaleString('en-US')} numbers). Pick the file again.`);
  await env.DB.batch([
    env.DB.prepare('DELETE FROM dnc_registry WHERE prefix >= ? AND prefix < ? AND batch <> ?').bind(area, `${area}:`, batch),
    env.DB.prepare('INSERT INTO dnc_registry_areas (area_code, numbers, downloaded_at, loaded_at, loaded_by) VALUES (?, ?, ?, ?, ?) ON CONFLICT(area_code) DO UPDATE SET numbers = excluded.numbers, downloaded_at = excluded.downloaded_at, loaded_at = excluded.loaded_at, loaded_by = excluded.loaded_by')
      .bind(area, numbers, Math.min(at, now), now, me.id),
  ]);
  // numbers that left the registry are free again (never one a person asked us not to call)
  const old = (await env.DB.prepare("SELECT phone_norm FROM dnc WHERE source = 'registry' AND phone_norm >= ? AND phone_norm < ?").bind(area, `${area}:`).all()).results.map((r) => r.phone_norm);
  const still = await registryBlocked(env, old);
  const freed = old.filter((x) => !still.has(x));
  for (const part of chunks(freed)) await env.DB.prepare(`DELETE FROM dnc WHERE source = 'registry' AND phone_norm IN (${marks(part)})`).bind(...part).run();
  // Leads we found ourselves and are still trying to reach. Someone who wrote to us, booked, asked for a
  // callback or is a client invited the call, so they stay.
  const leads = (await env.DB.prepare(`SELECT phone_norm FROM leads WHERE phone_norm >= ? AND phone_norm < ? AND status IN ('New', 'No Answer', 'Called') AND consent_at IS NULL AND coalesce(source, '') <> 'website'`).bind(area, `${area}:`).all()).results.map((r) => r.phone_norm);
  const hits = [...(await registryBlocked(env, leads))];
  for (const part of chunks(hits, 40)) {
    await env.DB.batch([...blockFromRegistry(env, part, now),
      env.DB.prepare(`UPDATE leads SET status = 'Do Not Call', locked_by = NULL, locked_until = NULL, updated_at = ? WHERE phone_norm IN (${marks(part)}) AND status IN ('New', 'No Answer', 'Called') AND consent_at IS NULL AND coalesce(source, '') <> 'website'`).bind(now, ...part)]);
  }
  return { areaCode: area, numbers, checked: leads.length, blocked: hits.length, freed: freed.length };
}
