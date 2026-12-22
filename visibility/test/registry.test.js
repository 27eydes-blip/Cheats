// The National Do Not Call Registry check (Dec 22 2026): the owner's browser packs the FTC's file, the Worker
// keeps one bit per number, and nothing on the registry reaches a caller.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';
import { hashPassword } from '../src/cc/auth.js';
import { topUp } from '../src/cc/autofill.js';
import { buildBackup } from '../src/cc/backup.js';
import { blockNumber, freshAreas, registryBlocked, registryDue } from '../src/cc/registry.js';
import { packRegistry, areaPrefixes } from '../public/cc/registry.js';
import { REGISTRY } from '../src/config.js';
import { makeD1, acceptTerms } from './d1shim.js';

const BASE = 'https://visibility.test', PW = 'correct horse battery staple', DAY = 86400e3;
const ctx = { waitUntil: () => {} };
const stream = (text, size = 4096) => new Blob([text]).stream().pipeThrough(new TransformStream({ transform(c, k) { for (let i = 0; i < c.length; i += size) k.enqueue(c.subarray(i, i + size)); } }));
// a full list for one area code: `extra` plus enough other numbers to pass for a real one
const fullList = (area, extra = []) => [...extra.map((n) => `${area},${n}`), ...Array.from({ length: REGISTRY.minNumbers }, (_, i) => `${area},9${String(i).padStart(6, '0')}`)].join('\r\n') + '\r\n';

async function setup() {
  const env = { DB: makeD1(), SITE_URL: BASE };
  const h = await hashPassword(PW);
  for (const [e, n, r] of [['sam@gleyde.test', 'Sam Eyde III', 'admin'], ['alex@gleyde.test', 'Alex Caller', 'caller']]) await env.DB.prepare('INSERT INTO users (email, name, role, pass_hash, salt, created_at) VALUES (?, ?, ?, ?, ?, ?)').bind(e, n, r, h.hash, h.salt, Date.now()).run();
  await acceptTerms(env);
  await env.DB.prepare("INSERT INTO caller_niches (user_id, niche) VALUES (2, 'Plumbers')").run();
  const cookies = {};
  for (const who of ['sam', 'alex']) {
    const r = await worker.fetch(new Request(BASE + '/api/cc/login', { method: 'POST', headers: { 'content-type': 'application/json', origin: BASE }, body: JSON.stringify({ email: `${who}@gleyde.test`, password: PW }) }), env, ctx);
    assert.equal(r.status, 200);
    cookies[who] = r.headers.get('set-cookie').split(';')[0];
  }
  const api = async (who, method, path, body) => {
    const res = await worker.fetch(new Request(BASE + '/api/cc' + path, { method, headers: { origin: BASE, cookie: cookies[who], ...(body ? { 'content-type': 'application/json' } : {}) }, body: body && JSON.stringify(body) }), env, ctx);
    return { status: res.status, body: await res.json() };
  };
  // what the owner's browser does with a file
  const load = async (text, { downloadedAt = Date.now(), drop = 0, who = 'sam' } = {}) => {
    const { areas } = await packRegistry(stream(text));
    let last;
    for (const [area, a] of areas) {
      const batch = Math.random().toString(16).slice(2).padEnd(12, '0'), all = Object.entries(areaPrefixes(a)).slice(drop);
      for (let i = 0; i < all.length; i += REGISTRY.prefixesPerPart) { const p = await api(who, 'POST', '/dnc/registry/part', { areaCode: String(area), batch, prefixes: Object.fromEntries(all.slice(i, i + REGISTRY.prefixesPerPart)) }); if (p.status !== 200) return p; }
      last = await api(who, 'POST', '/dnc/registry/finish', { areaCode: String(area), batch, numbers: a.numbers, downloadedAt });
    }
    return last;
  };
  const pool = (id, phone, rank = 1) => env.DB.prepare(`INSERT INTO lead_pool (ext_id, source, niche, business, phone_norm, website, city, state, seen_at, rank) VALUES (?, 'overture', 'Plumbers', ?, ?, ?, 'Detroit', 'MI', 1, ?)`).bind(id, `Shop ${id}`, phone, `https://${id}.example`, rank).run();
  const lead = (business, phone, status = 'New', more = {}) => env.DB.prepare(`INSERT INTO leads (created_at, updated_at, source, business, phone, phone_norm, website, city, state, timezone, industry, status, assigned_to, consent_at) VALUES (1, 1, ?, ?, ?, ?, 'https://x.example', 'Detroit', 'MI', 'America/New_York', 'Plumbers', ?, 2, ?)`).bind(more.source || 'auto', business, phone, phone, status, more.consent || null).run();
  const statusOf = (b) => env.DB.prepare('SELECT status FROM leads WHERE business = ?').bind(b).first('status');
  return { env, api, load, pool, lead, statusOf };
}

test('registry file: reads the FTC full list in any chunk size and refuses the wrong file with a clear reason', async () => {
  for (const size of [1, 7, 4096]) {
    const { areas, good, bad } = await packRegistry(stream('313,5551234\r\n313,5551234\n248-555-0000\n2485550001', size));
    assert.equal(good, 4); assert.equal(bad, 0);
    assert.equal(areas.get(313).numbers, 1, 'a repeated line counts once');
    assert.equal(areas.get(248).numbers, 2);
    const p = areaPrefixes(areas.get(248));
    assert.deepEqual(Object.keys(p), ['555']);
    assert.equal(atob(p['555']).length, 1250);
    assert.equal(atob(p['555']).charCodeAt(0), 3);
  }
  await assert.rejects(packRegistry(stream('PK\u0003\u0004zip')), /ZIP/);
  await assert.rejects(packRegistry(stream("<list type='full'>")), /XML/);
  await assert.rejects(packRegistry(stream('3135551234,2026-12-20T08:00:00,A\n3135551235,2026-12-20T08:00:00,D\n')), /change list/);
  await assert.rejects(packRegistry(stream('')), /empty/);
});

test('registry: owners load a list; open leads on it are blocked, invited ones stay, callers cannot touch it', async () => {
  const { env, api, load, lead, statusOf } = await setup();
  await lead('Own cell', '3135550001'); await lead('Shop line', '3135550002');
  await lead('Tried once', '3135550003', 'No Answer');
  await lead('Asked for a callback', '3135550004', 'Callback');
  await lead('Wrote to us', '3135550005', 'New', { source: 'website', consent: 5 });
  await lead('Client', '3135550006', 'Closed Won');
  await lead('Other area', '2485550001');
  assert.equal((await api('sam', 'GET', '/home')).body.actions.registry.due, true, 'owners are asked to load one');
  assert.equal((await api('alex', 'GET', '/dnc/registry')).status, 403);
  assert.equal((await load(fullList('313'), { who: 'alex' })).status, 403);

  const r = await load(fullList('313', ['5550001', '5550003', '5550004', '5550005', '5550006']));
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual([r.body.areaCode, r.body.checked, r.body.blocked], ['313', 3, 2]);
  assert.deepEqual(await Promise.all(['Own cell', 'Shop line', 'Tried once', 'Asked for a callback', 'Wrote to us', 'Client', 'Other area'].map(statusOf)),
    ['Do Not Call', 'New', 'Do Not Call', 'Callback', 'New', 'Closed Won', 'New']);
  const page = (await api('sam', 'GET', '/dnc/registry')).body;
  assert.equal(page.areas[0].numbers, REGISTRY.minNumbers + 5);
  assert.equal(page.areas[0].blocked, 2);
  assert.equal(page.areas[0].fresh, true);
  assert.equal((await api('sam', 'GET', '/dnc')).body.numbers.length, 0, 'the list of people who asked is kept apart');
  assert.equal((await api('sam', 'GET', '/home')).body.actions.registry.due, false);
  assert.match((await env.DB.prepare("SELECT detail FROM activity_log WHERE action = 'registry_loaded'").first('detail')), /2 of our 3 open leads blocked/);
  // the maps are not business records, so they are not in the backup
  const { backup } = await buildBackup(env, { name: 'Sam' });
  assert.ok(!backup.tables.dnc_registry && backup.leftOut.dnc_registry && backup.tables.dnc);
});

test('registry: new leads are checked before a caller sees them and come only from current area codes', async () => {
  const { env, load, pool } = await setup();
  await topUp(env); // makes the pool table
  await pool('a', '3135550001', 1); await pool('b', '3135550002', 2); await pool('c', '2485550003', 3); await pool('d', '8005550004', 4);
  await load(fullList('313', ['5550001']));
  await topUp(env);
  const got = (await env.DB.prepare("SELECT business FROM leads ORDER BY business").all()).results.map((r) => r.business);
  assert.deepEqual(got, ['Shop b', 'Shop d'], 'not the listed number, not the unchecked area code; toll-free is fine');
  assert.equal(await env.DB.prepare("SELECT source FROM dnc WHERE phone_norm = '3135550001'").first('source'), 'registry');
  // once every list is too old, leads flow as before, but known numbers stay blocked and owners are told
  await env.DB.prepare('UPDATE dnc_registry_areas SET downloaded_at = ?').bind(Date.now() - (REGISTRY.goodForDays + 1) * DAY).run();
  assert.deepEqual(await freshAreas(env), []);
  assert.equal((await registryDue(env)).expired, true);
  await pool('e', '3139000001', 5);
  await topUp(env);
  const later = (await env.DB.prepare("SELECT business FROM leads ORDER BY business").all()).results.map((r) => r.business);
  assert.deepEqual(later, ['Shop b', 'Shop c', 'Shop d']);
});

test('registry: a newer list frees numbers that left it, but never one a person asked us not to call', async () => {
  const { env, api, load, lead } = await setup();
  await lead('Left the registry', '3135550001'); await lead('Asked us too', '3135550002');
  await load(fullList('313', ['5550001', '5550002']));
  assert.equal((await api('alex', 'POST', '/dnc', { phone: '313-555-0002', reason: 'asked' })).status, 200);
  assert.equal((await api('alex', 'GET', '/dnc')).body.numbers.length, 1, 'now a real request');
  const r = await load(fullList('313'));
  assert.equal(r.body.freed, 1);
  assert.deepEqual((await env.DB.prepare('SELECT phone_norm, source FROM dnc').all()).results.map((x) => ({ ...x })), [{ phone_norm: '3135550002', source: null }]);
  assert.equal((await registryBlocked(env, ['3135550001', '3135550002'])).size, 0, 'the old map is gone');
  // the same person asking twice keeps the first record
  assert.equal((await blockNumber(env, '3135550002', 'again', 1, 9).run()).meta.changes, 0);
});

test('registry: a cut-off file, a short one, an old download date and bad pieces are refused', async () => {
  const { api, load, env } = await setup();
  const cut = await load(fullList('313', ['5550001']), { drop: 1 });
  assert.equal(cut.status, 409); assert.match(cut.body.error, /Only part/);
  assert.equal((await load('313,5550001\n')).status, 400);
  assert.equal((await load(fullList('313'), { downloadedAt: Date.now() - 40 * DAY })).status, 400);
  for (const body of [{ areaCode: '013', batch: 'abcdef012345', prefixes: { 555: 'x' } }, { areaCode: '313', batch: 'x', prefixes: { 555: 'x' } }, { areaCode: '313', batch: 'abcdef012345', prefixes: { 555: 'AAAA' } }, { areaCode: '313', batch: 'abcdef012345', prefixes: { '55%': btoa('\0'.repeat(1250)) } }, { areaCode: '313', batch: 'abcdef012345' }]) assert.equal((await api('sam', 'POST', '/dnc/registry/part', body)).status, 400, JSON.stringify(body).slice(0, 80));
  assert.deepEqual(await freshAreas(env), [], 'nothing counts as loaded');
});
