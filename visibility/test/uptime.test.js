// The outside uptime check (scripts/uptime-check.mjs, run by .github/workflows/visibility-uptime.yml).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import worker from '../src/worker.js';
import { CHECKS, checkOne, runChecks, message, tellDiscord } from '../scripts/uptime-check.mjs';
import { looksLikeBot } from '../src/traffic.js';
import { makeD1 } from './d1shim.js';

const SITE = 'https://gleydemarketing.com';
const fast = { tries: 3, waitMs: 1, timeoutMs: 500 };
const page = (body, status = 200, headers = {}) => new Response(body, { status, headers });
const healthy = async (url) => (String(url).includes('/api/health') ? page('{"ok":true,"db":true}') : page('<!doctype html><html><title>Gleyde Marketing</title></html>'));

test('uptime check: up when every page answers as expected; one slow answer is not an alarm', async () => {
  const seen = [];
  let out = await runChecks(SITE, { ...fast, fetchImpl: async (url, init) => { seen.push([String(url), init.headers['user-agent']]); return healthy(url); } });
  assert.equal(out.up, true);
  assert.deepEqual(out.results.map((r) => r.name), CHECKS.map((c) => c.name));
  assert.deepEqual(seen.map((s) => s[0]), [SITE + '/', SITE + '/api/health?deep=1', SITE + '/team/']);
  assert.equal(looksLikeBot(seen[0][1]), true, 'the check is never counted as a visitor');
  assert.equal(message(SITE, out, 'success'), null, 'up and was up: nothing to say');
  assert.equal(message(SITE, out, ''), null);

  // the first try times out, the second works
  let n = 0;
  const flaky = await checkOne(SITE, CHECKS[0], { ...fast, fetchImpl: async (url) => { if (n++ === 0) { const e = new Error('slow'); e.name = 'TimeoutError'; throw e; } return healthy(url); } });
  assert.equal(flaky.up, true);
});

test('uptime check: down is told once, and "back up" once', async () => {
  // the database is down: the health address answers 503
  const dbDown = await runChecks(SITE, { ...fast, fetchImpl: async (url) => (String(url).includes('/api/health') ? page('{"ok":false,"db":false}', 503) : healthy(url)) });
  assert.equal(dbDown.up, false);
  assert.deepEqual(dbDown.results.filter((r) => !r.up).map((r) => [r.name, r.detail]), [['Server and database', 'HTTP 503']]);
  const first = message(SITE, dbDown, 'success');
  assert.match(first, /^🚨 gleydemarketing\.com is not answering properly/);
  assert.match(first, /• Server and database: HTTP 503/);
  assert.equal(message(SITE, dbDown, 'failure'), null, 'still down: no second message');

  // nothing answers at all
  const dead = await runChecks(SITE, { ...fast, fetchImpl: async () => { throw new TypeError('fetch failed'); } });
  assert.equal(dead.up, false);
  assert.ok(dead.results.every((r) => r.detail === 'could not connect'));
  // a page that loads but is not ours (a parked domain, an error page with 200)
  const wrong = await checkOne(SITE, CHECKS[0], { ...fast, fetchImpl: async () => page('<html>Domain for sale</html>') });
  assert.deepEqual([wrong.up, wrong.detail], [false, 'HTTP 200, but not the page we expect']);
  // Cloudflare challenging the checker is not an outage
  const challenged = await checkOne(SITE, CHECKS[0], { ...fast, fetchImpl: async () => page('<html>Just a moment...</html>', 403, { 'cf-mitigated': 'challenge' }) });
  assert.deepEqual([challenged.up, challenged.skipped], [true, true]);

  const up = await runChecks(SITE, { ...fast, fetchImpl: healthy });
  assert.equal(message(SITE, up, 'failure'), '✅ gleydemarketing.com is answering again.');
});

test('uptime check: Discord only through a real webhook address, and never throws', async () => {
  assert.deepEqual(await tellDiscord('', 'x'), { sent: false, why: 'no Discord webhook secret' });
  assert.deepEqual(await tellDiscord('https://evil.example/api/webhooks/1/x', 'x'), { sent: false, why: 'no Discord webhook secret' });
  assert.deepEqual(await tellDiscord('https://discord.com/api/webhooks/1/abc', null), { sent: false, why: 'nothing to say' });
  let body;
  assert.deepEqual(await tellDiscord('https://discord.com/api/webhooks/1/abc', 'down', async (_u, init) => { body = JSON.parse(init.body); return page(null, 204); }), { sent: true });
  assert.equal(body.content, 'down'); assert.deepEqual(body.allowed_mentions, { parse: [] });
  assert.equal((await tellDiscord('https://discord.com/api/webhooks/1/abc', 'down', async () => { throw new Error('x'); })).sent, false);
});

test('the health address: plain liveness, and ?deep=1 asks the database', async () => {
  const env = { DB: makeD1(), ASSETS: { fetch: async () => page('x') } };
  const ctx = { waitUntil: () => {} };
  const get = async (path, e = env) => { const r = await worker.fetch(new Request('https://visibility.test' + path), e, ctx); return [r.status, await r.json(), r.headers.get('cache-control')]; };
  assert.deepEqual(await get('/api/health'), [200, { ok: true }, 'no-store']);
  assert.deepEqual(await get('/api/health?deep=1'), [200, { ok: true, db: true }, 'no-store']);
  const broken = { ...env, DB: { prepare: () => { throw new Error('D1 is down'); } } };
  assert.deepEqual(await get('/api/health?deep=1', broken), [503, { ok: false, db: false }, 'no-store']);
  assert.deepEqual((await get('/api/health', broken)).slice(0, 2), [200, { ok: true }], 'the plain check never touches the database');
});

test('the uptime workflow runs the script on a schedule, on the main repository only', () => {
  const yml = readFileSync(new URL('../../.github/workflows/visibility-uptime.yml', import.meta.url), 'utf8');
  assert.match(yml, /cron: "7,22,37,52 \* \* \* \*"/);
  assert.match(yml, /node visibility\/scripts\/uptime-check\.mjs/);
  assert.match(yml, /if: github\.repository == '27eydes-blip\/Cheats'/);
  assert.match(yml, /DISCORD_OWNERS_WEBHOOK: \$\{\{ secrets\.DISCORD_OWNERS_WEBHOOK \}\}/);
  assert.doesNotMatch(yml, /discord\.com\/api\/webhooks/, 'the webhook address itself is never in the repository');
});
