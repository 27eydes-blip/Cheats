// Safety net from the Dec 21 2026 gaps review: the owners' backup file, and one Discord alert when the
// site breaks (not one per failed request).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';
import { hashPassword } from '../src/cc/auth.js';
import { BACKUP, buildBackup } from '../src/cc/backup.js';
import { problemAlert, resetProblemAlerts, safeWhere, PROBLEM_QUIET_MIN } from '../src/discord.js';
import { makeD1, acceptTerms } from './d1shim.js';

const BASE = 'https://visibility.test';
const PW = 'correct horse battery staple';
const mkEnv = () => ({ DB: makeD1(), SITE_URL: BASE, ASSETS: { fetch: async () => new Response('<!doctype html><title>page</title>', { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } }) } });

async function team(env) {
  const h = await hashPassword(PW);
  const add = (email, name, role) => env.DB.prepare('INSERT INTO users (email, name, role, pass_hash, salt, created_at) VALUES (?, ?, ?, ?, ?, ?)').bind(email, name, role, h.hash, h.salt, Date.now()).run();
  await add('sam@gleyde.test', 'Sam Eyde III', 'admin'); await add('alex@gleyde.test', 'Alex Caller', 'caller');
  await acceptTerms(env);
  const ctx = { waitUntil: () => {} };
  const cookies = {};
  for (const who of ['sam', 'alex']) {
    const r = await worker.fetch(new Request(BASE + '/api/cc/login', { method: 'POST', headers: { 'content-type': 'application/json', origin: BASE, 'cf-connecting-ip': '192.0.2.' + who.length }, body: JSON.stringify({ email: `${who}@gleyde.test`, password: PW }) }), env, ctx);
    assert.equal(r.status, 200);
    cookies[who] = r.headers.get('set-cookie').split(';')[0];
  }
  const get = async (who, path) => { const r = await worker.fetch(new Request(BASE + path, { headers: { origin: BASE, cookie: cookies[who] || '' } }), env, ctx); return { status: r.status, body: await r.json() }; };
  return { get, hash: h };
}

test('backup: owners download the business records; no passwords, sessions or lead pool; every download is logged', async () => {
  const env = mkEnv();
  const { get, hash } = await team(env);
  const t = Date.now();
  await env.DB.prepare("INSERT INTO leads (created_at, updated_at, source, business, phone, phone_norm, city, state, status, assigned_to) VALUES (?, ?, 'import', 'Acme Plumbing', '(517) 555-0142', '5175550142', 'Lansing', 'MI', 'New', 2)").bind(t, t).run();
  await env.DB.prepare("INSERT INTO lead_pool (business, phone_norm, city, state, industry) VALUES ('Pool Co', '5175550199', 'Lansing', 'MI', 'Plumbers')").run().catch(async () => {
    // the pool's columns differ by migration: any row will do, the table must simply be left out
    const cols = (await env.DB.prepare("SELECT name, \"notnull\" AS nn, dflt_value AS d FROM pragma_table_info('lead_pool')").all()).results.filter((c) => c.nn && c.d == null).map((c) => c.name);
    await env.DB.prepare(`INSERT INTO lead_pool (${cols.join(', ')}) VALUES (${cols.map(() => "'x'").join(', ')})`).run();
  });

  // before any download, the owners' Home says one is due; a caller's Home says nothing about it
  const { drive, ...before } = (await get('sam', '/api/cc/home')).body.actions.backup;
  assert.equal(drive.allowed, false);
  assert.deepEqual(before, { lastAt: null, due: true, everyDays: BACKUP.remindAfterDays });
  assert.ok(!/backup/i.test(JSON.stringify((await get('alex', '/api/cc/home')).body)));

  assert.equal((await get('alex', '/api/cc/backup')).status, 403, 'callers cannot download it');
  assert.equal((await get('nobody', '/api/cc/backup')).status, 401);

  const r = await get('sam', '/api/cc/backup');
  assert.equal(r.status, 200);
  assert.match(r.body.filename, /^gleyde-marketing-backup-\d{4}-\d{2}-\d{2}\.json$/);
  const b = r.body.backup;
  assert.equal(b.version, 1); assert.equal(b.madeBy, 'Sam Eyde III'); assert.match(b.madeAt, /^\d{4}-\d{2}-\d{2}T/);
  // the business records are there
  assert.equal(b.tables.leads.length, 1); assert.equal(b.tables.leads[0].business, 'Acme Plumbing'); assert.equal(b.counts.leads, 1);
  assert.deepEqual(b.tables.users.map((u) => u.email).sort(), ['alex@gleyde.test', 'sam@gleyde.test']);
  for (const tbl of ['calls', 'meetings', 'notes', 'dnc', 'audits', 'activity_log', 'contact_messages']) assert.ok(Array.isArray(b.tables[tbl]), `${tbl} is in the file`);
  // nothing that signs anyone in
  const text = JSON.stringify(r.body);
  assert.ok(!text.includes(hash.hash) && !text.includes(hash.salt), 'no password hash or salt');
  for (const u of b.tables.users) { assert.equal('pass_hash' in u, false); assert.equal('salt' in u, false); }
  for (const tbl of ['sessions', 'password_resets', 'signup_tokens', 'rate_limits', 'lead_pool']) {
    assert.equal(tbl in b.tables, false, `${tbl} is left out`);
    assert.equal(typeof b.leftOut[tbl], 'string', `${tbl}: the file says why`);
  }
  assert.ok(!text.includes('Pool Co'));
  assert.deepEqual(b.cutOff, []);
  // every table in the database is either in the file or named as left out (a new table is never silently skipped)
  const all = (await env.DB.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all()).results.map((x) => x.name).filter((n) => !/^(sqlite_|_cf_)/.test(n));
  for (const n of all) assert.ok(n in b.tables || n in b.leftOut, `${n} is accounted for`);

  // logged, and the Home reminder is satisfied
  const logged = (await env.DB.prepare("SELECT user_id, detail FROM activity_log WHERE action = 'backup_downloaded'").all()).results;
  assert.equal(logged.length, 1); assert.equal(logged[0].user_id, 1); assert.match(logged[0].detail, /^\d+ tables, [\d,]+ rows$/);
  const after = (await get('sam', '/api/cc/home')).body.actions.backup;
  assert.equal(after.due, false); assert.ok(after.lastAt >= t);
  // an old download is due again
  await env.DB.prepare("UPDATE activity_log SET created_at = ? WHERE action = 'backup_downloaded'").bind(t - (BACKUP.remindAfterDays + 1) * 86400e3).run();
  assert.equal((await get('sam', '/api/cc/home')).body.actions.backup.due, true);
});

test('backup: secret columns added later are dropped by name, and a runaway table is cut off and marked', async () => {
  const env = mkEnv();
  await env.DB.prepare('CREATE TABLE extra_things (id INTEGER PRIMARY KEY, label TEXT, totp_secret TEXT, recovery_codes TEXT, token_enc TEXT)').run();
  await env.DB.prepare("INSERT INTO extra_things (label, totp_secret, recovery_codes, token_enc) VALUES ('a', 'JBSWY3DPEHPK3PXP', '[\"x\"]', 'sealed')").run();
  const page = BACKUP.pageRows, max = BACKUP.maxRowsPerTable;
  BACKUP.pageRows = 2; BACKUP.maxRowsPerTable = 4;
  try {
    for (let i = 0; i < 9; i++) await env.DB.prepare('INSERT INTO notes (lead_id, user_id, body, created_at) VALUES (1, 1, ?, ?)').bind(`note ${i}`, i).run();
    const { backup } = await buildBackup(env, { name: 'Sam' }, Date.UTC(2026, 11, 21, 12));
    assert.deepEqual(backup.tables.extra_things, [{ id: 1, label: 'a' }]);
    assert.ok(!JSON.stringify(backup).includes('JBSWY3DPEHPK3PXP'));
    assert.equal(backup.tables.notes.length, 4);
    assert.deepEqual(backup.cutOff, ['notes']);
  } finally { BACKUP.pageRows = page; BACKUP.maxRowsPerTable = max; }
});

test('when the site breaks, the owners get one Discord alert, with no link tokens or contact details', async () => {
  resetProblemAlerts();
  const env = { ...mkEnv(), DISCORD_OWNERS_WEBHOOK: 'https://discord.com/api/webhooks/1/abc' };
  const posts = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    if (String(url).startsWith('https://discord.com/')) { posts.push(JSON.parse(init.body).content); return new Response(null, { status: 204 }); }
    return realFetch(url, init);
  };
  const quiet = console.error; console.error = () => {};
  const pending = [];
  const ctx = { waitUntil: (p) => pending.push(p) };
  // a database that fails on one table: reading a report link breaks on our side
  const real = env.DB;
  const breakOn = (re, message) => { env.DB = { prepare: (sql) => { if (re.test(sql)) throw new Error(message); return real.prepare(sql); }, batch: (...a) => real.batch(...a) }; };
  try {
    breakOn(/FROM audits/i, 'D1_ERROR: no such column: bob@shop.example.com 517-555-0142');
    const token = 'abcdefghijklmnopqrstuvwxyz012345';
    const r1 = await worker.fetch(new Request(`${BASE}/r/${token}`), env, ctx);
    assert.equal(r1.status, 500);
    assert.match(await r1.text(), /Something went wrong on our side/);
    await Promise.all(pending.splice(0));
    assert.equal(posts.length, 1);
    assert.match(posts[0], /^🚨 The website hit an error/);
    assert.match(posts[0], /Where: \/r\/\\\(link\\\)/, 'the report link itself is not posted');
    assert.ok(!posts[0].includes(token) && !/bob@|555-0142/.test(posts[0]), 'no token, email or phone number');
    assert.match(posts[0], new RegExp(`One alert at most every ${PROBLEM_QUIET_MIN} minutes`));

    // more failures in the quiet time: no more posts
    for (let i = 0; i < 3; i++) assert.equal((await worker.fetch(new Request(`${BASE}/r/${token}`), env, ctx)).status, 500);
    await Promise.all(pending.splice(0));
    assert.equal(posts.length, 1);
    // another copy of the Worker (fresh memory) is held back by the shared counter in the database
    resetProblemAlerts();
    assert.equal((await worker.fetch(new Request(`${BASE}/r/${token}`), env, ctx)).status, 500);
    await Promise.all(pending.splice(0));
    assert.equal(posts.length, 1);
    // after the quiet time it may post again
    resetProblemAlerts();
    await real.prepare("UPDATE rate_limits SET reset = 0 WHERE k LIKE 'all:problem:%'").run();
    assert.equal((await worker.fetch(new Request(`${BASE}/r/${token}`), env, ctx)).status, 500);
    await Promise.all(pending.splice(0));
    assert.equal(posts.length, 2);

    // the database's daily write limit is its own kind of alert, with its own quiet time
    breakOn(/FROM audits/i, "D1_ERROR: exceeded D1's free tier row write limit");
    const r2 = await worker.fetch(new Request(`${BASE}/r/${token}`), env, ctx);
    assert.equal(r2.status, 503);
    await Promise.all(pending.splice(0));
    assert.equal(posts.length, 3);
    assert.match(posts[2], /daily write limit/);

    // a mistake by the visitor (not found, bad input) is not an alert
    env.DB = real;
    assert.equal((await worker.fetch(new Request(`${BASE}/r/${'z'.repeat(32)}`), env, ctx)).status, 404);
    await Promise.all(pending.splice(0));
    assert.equal(posts.length, 3);

    // the database itself is down: the timer in memory still limits one copy to one alert
    resetProblemAlerts();
    const dead = { DISCORD_OWNERS_WEBHOOK: env.DISCORD_OWNERS_WEBHOOK, DB: { prepare: () => { throw new Error('D1 is down'); } } };
    assert.deepEqual(await problemAlert(dead, 'cron', { where: 'daily lead top-up', what: 'D1 is down' }), { sent: true });
    assert.equal(await problemAlert(dead, 'cron', { where: 'daily lead top-up', what: 'D1 is down' }), null);
    assert.equal(posts.length, 4);
    assert.match(posts[3], /A timed job/);
    // no webhook, or an unknown kind: nothing happens and nothing throws
    assert.equal(await problemAlert({ DB: real }, 'error', {}), null);
    assert.equal(await problemAlert(env, 'nonsense', {}), null);
  } finally { globalThis.fetch = realFetch; console.error = quiet; resetProblemAlerts(); }

  assert.equal(safeWhere('/m/abcdefghijklmnopqrstuvwx?x=1'), '/m/\\(link\\)');
  assert.equal(safeWhere('/api/cc/leads/42/call'), '/api/cc/leads/42/call');
});
