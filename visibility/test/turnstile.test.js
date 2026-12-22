// The person check on the public forms (src/turnstile.js): off by default, strict when on, never blocks a
// real person because Cloudflare is down.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';
import { makeD1 } from './d1shim.js';

const BASE = 'https://visibility.test', ctx = { waitUntil: () => {} };
const call = (env, method, path, body) => worker.fetch(new Request(BASE + path, { method, headers: { origin: BASE, 'cf-connecting-ip': '203.0.113.9', ...(body ? { 'content-type': 'application/json' } : {}) }, body: body && JSON.stringify(body) }), env, ctx);
const msg = { name: 'Pat Example', email: 'pat@acme.test', message: 'Please call me about the Growth plan.' };
const page = { ASSETS: { fetch: async () => new Response('<!doctype html><title>x</title>', { headers: { 'content-type': 'text/html' } }) } };

test('person check: off without keys, and nothing outside is allowed on the page', async () => {
  const env = { DB: makeD1(), SITE_URL: BASE, ...page };
  assert.equal((await (await call(env, 'GET', '/api/form-check')).json()).siteKey, null);
  assert.equal((await call(env, 'POST', '/api/contact', msg)).status, 200);
  assert.doesNotMatch((await call(env, 'GET', '/')).headers.get('content-security-policy'), /challenges/);
});

test('person check: on with both keys: refuses no code and a bad code, takes a good one, and lets people in when Cloudflare is down', async (t) => {
  const env = { DB: makeD1(), SITE_URL: BASE, ...page, TURNSTILE_SITE_KEY: '0xSITE', TURNSTILE_SECRET_KEY: 'shh' };
  const real = globalThis.fetch; t.after(() => { globalThis.fetch = real; });
  let answer = () => Response.json({ success: false, 'error-codes': ['invalid-input-response'] }); const asked = [];
  globalThis.fetch = async (u, init) => { if (!String(u).startsWith('https://challenges.cloudflare.com/')) return new Response('{}'); asked.push(JSON.parse(init.body)); return answer(); };
  const d = await (await call(env, 'GET', '/api/form-check')).json();
  assert.equal(d.siteKey, '0xSITE'); assert.doesNotMatch(JSON.stringify(d), /shh/);
  const csp = (await call(env, 'GET', '/')).headers.get('content-security-policy');
  assert.match(csp, /script-src 'self' https:\/\/challenges\.cloudflare\.com;/); assert.match(csp, /frame-src https:\/\/challenges\.cloudflare\.com;/);
  assert.doesNotMatch((await call(env, 'GET', '/privacy/')).headers.get('content-security-policy'), /challenges/, 'only the page with the forms');

  for (const path of ['/api/contact', '/api/audit', '/api/book']) {
    const r = await call(env, 'POST', path, { ...msg, startsAt: 1, url: 'acme.test', city: 'Lansing', industry: 'Plumber' });
    assert.equal(r.status, 403, path); assert.match((await r.json()).error, /info@gleydetechnologies\.com/);
  }
  assert.equal(asked.length, 0, 'no code: Cloudflare is not even asked');
  assert.equal((await call(env, 'POST', '/api/contact', { ...msg, personToken: 'bad' })).status, 403);
  answer = () => Response.json({ success: true });
  assert.equal((await call(env, 'POST', '/api/contact', { ...msg, personToken: 'good' })).status, 200);
  assert.deepEqual(asked.at(-1), { secret: 'shh', response: 'good', remoteip: '203.0.113.9' });
  answer = () => new Response('down', { status: 503 });
  assert.equal((await call(env, 'POST', '/api/contact', { ...msg, personToken: 'good' })).status, 200);
  answer = () => Response.json({ success: false, 'error-codes': ['invalid-input-secret'] });
  assert.equal((await call(env, 'POST', '/api/contact', { ...msg, personToken: 'good' })).status, 200, 'our own setup mistake never blocks a visitor');
});
