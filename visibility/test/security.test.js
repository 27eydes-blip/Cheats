// Security hardening (Dec 19 2026): the holes found in the security review stay closed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';
import { hashPassword } from '../src/cc/auth.js';
import { looksLikeLink, webUrl, sha256 } from '../src/http.js';
import { BRAND, LIMITS, CALLER_TERMS } from '../src/config.js';
import { makeD1, acceptTerms } from './d1shim.js';
import { fakeInternet, GOOD_HOST } from './fixtures.js';

const BASE = 'https://visibility.test';
const ctx = { waitUntil: () => {} };
const mkEnv = () => ({ DB: makeD1(), SITE_URL: BASE, ASSETS: { fetch: async () => new Response('asset', { headers: { 'content-type': 'text/html' } }) } });
const post = (path, body, headers = {}) => new Request(BASE + path, { method: 'POST', headers: { 'content-type': 'application/json', origin: BASE, 'cf-connecting-ip': '203.0.113.9', ...headers }, body: JSON.stringify(body) });
const PW = 'correct horse battery staple';
const json = (path, body, ip = '198.51.100.20', method = 'POST', cookie) => new Request(BASE + path, { method, headers: { 'content-type': 'application/json', origin: BASE, 'cf-connecting-ip': ip, ...(cookie ? { cookie } : {}) }, body: JSON.stringify(body) });

async function team() {
  const env = { DB: makeD1(), SITE_URL: BASE };
  const h = await hashPassword(PW);
  const add = (email, name, role) => env.DB.prepare('INSERT INTO users (email, name, role, pass_hash, salt, created_at) VALUES (?, ?, ?, ?, ?, ?)').bind(email, name, role, h.hash, h.salt, Date.now()).run();
  await add(BRAND.presenterEmails[1], 'Tristan Kerr', 'admin');
  await add('alex@gleyde.test', 'Alex Caller', 'caller');
  await acceptTerms(env);
  const login = async (email, password = PW, ip = '198.51.100.21') => worker.fetch(json('/api/cc/login', { email, password }, ip), env, ctx);
  const cookieFor = async (email) => (await login(email)).headers.get('set-cookie').split(';')[0];
  return { env, login, cookieFor };
}

test('create account can never take over an owner account that already exists', async () => {
  const { env, login } = await team();
  const founder = BRAND.presenterEmails[1];
  const sent = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (_u, init) => { sent.push(JSON.parse(init.body)); return new Response('{}', { status: 200 }); };
  const env2 = { ...env, RESEND_API_KEY: 'test', EMAIL_FROM: 'team@example.org' };
  try {
    // a stranger types the owner's address with a password of their own
    const r = await worker.fetch(json('/api/cc/signup', { name: 'Not Tristan', email: founder, password: 'the attackers password 1' }), env2, ctx);
    assert.equal(r.status, 200, 'same answer as for a new owner, so it does not say the account exists');
    assert.match((await r.json()).message, /confirmation link/);
  } finally { globalThis.fetch = realFetch; }
  assert.equal(await env.DB.prepare('SELECT COUNT(*) n FROM signup_tokens').first('n'), 0, 'no confirmation link is made');
  assert.equal(sent.length, 1);
  assert.match(sent[0].subject, /already have/);
  assert.doesNotMatch(sent[0].text, /api\/cc\/verify/, 'the email has nothing to click that changes the account');

  // even a confirmation link that somehow exists (an old one) does not change an existing account
  const other = await hashPassword('the attackers password 1');
  await env.DB.prepare('INSERT INTO signup_tokens (token_hash, email, name, pass_hash, salt, expires, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)').bind(await sha256('old-link-token'), founder, 'X', other.hash, other.salt, Date.now() + 3600e3, Date.now()).run();
  const v = await worker.fetch(new Request(BASE + '/api/cc/verify?token=old-link-token'), env, ctx);
  assert.match(v.headers.get('location'), /verify=bad/);
  assert.equal((await login(founder, 'the attackers password 1')).status, 401, 'the attacker password does not work');
  assert.equal((await login(founder)).status, 200, 'the owner password still works');
});

test('sign in: wrong passwords for one account pause it, from any number of connections', async () => {
  const { login } = await team();
  for (let i = 0; i < LIMITS.loginFailsPerAccountPer15Min; i++) assert.equal((await login('alex@gleyde.test', 'wrong password ' + i, '203.0.113.' + i)).status, 401);
  const paused = await login('alex@gleyde.test', PW, '203.0.113.250');
  assert.equal(paused.status, 429, 'even the right password waits');
  assert.match((await paused.json()).error, /Forgot password/);
  assert.equal((await login(BRAND.presenterEmails[1], PW, '203.0.113.251')).status, 200, 'other accounts are not affected');
  // an address with no account pauses the same way, so the answer does not reveal accounts
  for (let i = 0; i < LIMITS.loginFailsPerAccountPer15Min; i++) await login('nobody@example.org', 'x', '203.0.113.' + i);
  assert.equal((await login('nobody@example.org', 'x', '203.0.113.252')).status, 429);
});

test('sign in: tries from one connection are limited, whatever account they name', async () => {
  const { login } = await team();
  for (let i = 0; i < LIMITS.loginPerIpPer15Min; i++) assert.equal((await login(`nobody${i}@example.org`, 'x', '203.0.113.40')).status, 401);
  const stopped = await login('alex@gleyde.test', PW, '203.0.113.40');
  assert.equal(stopped.status, 429, 'even the right password for a real account waits');
  assert.match((await stopped.json()).error, /Too many requests/);
  assert.equal((await login('alex@gleyde.test', PW, '203.0.113.41')).status, 200, 'another connection is not affected');
});

test('change password: guesses at the current password are limited', async () => {
  const { env, cookieFor } = await team();
  const cookie = await cookieFor('alex@gleyde.test');
  let last;
  for (let i = 0; i <= LIMITS.passwordChangesPerUserPerHour; i++) last = await worker.fetch(json('/api/cc/password', { current: 'guess ' + i, next: 'a brand new long one', confirm: 'a brand new long one' }, '198.51.100.30', 'POST', cookie), env, ctx);
  assert.equal(last.status, 429);
});

test('lead links: only ordinary web addresses are saved', async () => {
  const { env, cookieFor } = await team();
  await env.DB.prepare("INSERT INTO leads (created_at, updated_at, source, business, phone, phone_norm, status, assigned_to) VALUES (1, 1, 'import', 'Acme', '9185550142', '9185550142', 'New', 2)").run();
  const cookie = await cookieFor('alex@gleyde.test');
  const patch = (body) => worker.fetch(json('/api/cc/leads/1', body, '198.51.100.31', 'PATCH', cookie), env, ctx);
  for (const bad of ['javascript:alert(document.cookie)', 'data:text/html,<script>1</script>', 'vbscript:x', 'file:///etc/passwd']) assert.equal((await patch({ website: bad })).status, 400, bad);
  assert.equal((await patch({ website: 'acme.example.com' })).status, 200);
  assert.equal(await env.DB.prepare('SELECT website FROM leads WHERE id = 1').first('website'), 'https://acme.example.com');
  assert.equal((await patch({ email: 'not an email' })).status, 400);
  assert.equal(webUrl('http://user:pw@acme.example.com'), null);
  assert.equal(webUrl(''), '');
});

test('names that are really links are refused or dropped', () => {
  for (const ok of ['Dana Reyes', 'J.R. Smith', 'St. John', "Mary-Ann O'Neil", 'Dr. Lee Jr.', 'D. Smith']) assert.equal(looksLikeLink(ok), false, ok);
  for (const bad of ['Visit evil.example now', 'http://x.example', 'me@x.example', 'www.x.example', 'Win at prizes.co']) assert.equal(looksLikeLink(bad), true, bad);
});

test('website booking: a link in the name is refused, and a client or do-not-call lead is never reopened', async () => {
  const env = mkEnv();
  await env.DB.prepare("INSERT INTO users (email, name, role, pass_hash, salt, created_at) VALUES ('sam@gleyde.test', 'Sam', 'admin', 'x', 'x', 0)").run();
  for (let d = 0; d < 7; d++) await env.DB.prepare('INSERT INTO availability (user_id, weekday, start_min, end_min) VALUES (1, ?, 0, 1440)').bind(d).run();
  await env.DB.prepare("INSERT INTO leads (created_at, updated_at, source, business, phone, phone_norm, status) VALUES (1, 1, 'import', 'Our Client', '9185550142', '9185550142', 'Closed Won')").run();
  await env.DB.prepare("INSERT INTO leads (created_at, updated_at, source, business, phone, phone_norm, status) VALUES (1, 1, 'import', 'Asked Us To Stop', '9185550143', '9185550143', 'Do Not Call')").run();
  const open = await (await worker.fetch(new Request(BASE + '/api/slots'), env, ctx)).json();
  const spam = await worker.fetch(post('/api/book', { name: 'Free money at evil.example', email: 'victim@example.org', startsAt: open.slots[2].start }), env, ctx);
  assert.equal(spam.status, 400);
  assert.ok((await spam.json()).errors.name);
  assert.equal((await worker.fetch(post('/api/book', { name: 'Some One', email: 'a@example.org', phone: '918-555-0142', startsAt: open.slots[2].start }), env, ctx)).status, 200);
  assert.equal((await worker.fetch(post('/api/book', { name: 'Some One', email: 'b@example.org', phone: '918-555-0143', startsAt: open.slots[4].start }), env, ctx)).status, 200);
  assert.deepEqual((await env.DB.prepare('SELECT status FROM leads ORDER BY id').all()).results.map((r) => r.status), ['Closed Won', 'Do Not Call']);
});

test('free check: a stranger cannot replace the contact saved on a lead, or land on another business', async () => {
  const env = mkEnv();
  const net = fakeInternet();
  await env.DB.prepare("INSERT INTO leads (created_at, updated_at, source, business, owner, email, website, status) VALUES (1, 1, 'import', 'Acme Plumbing', 'Dana Reyes', 'dana@acme.example', ?, 'Callback')").bind(`https://${GOOD_HOST}`).run();
  // a different business whose address merely contains the checked one
  await env.DB.prepare("INSERT INTO leads (created_at, updated_at, source, business, website, status) VALUES (1, 1, 'import', 'Other Co', ?, 'New')").bind(`https://not${GOOD_HOST}`).run();
  const r = await worker.fetch(post('/api/audit', { name: 'Acme Plumbing', city: 'Tulsa', state: 'OK', industry: 'Plumbing', url: GOOD_HOST, consent: true, contactName: 'Mallory', email: 'mallory@evil.example' }), env, ctx, net);
  assert.equal(r.status, 200);
  const acme = await env.DB.prepare('SELECT owner, email, consent_at FROM leads WHERE id = 1').first();
  assert.equal(acme.email, 'dana@acme.example');
  assert.equal(acme.owner, 'Dana Reyes');
  assert.ok(acme.consent_at);
  const other = await env.DB.prepare('SELECT email, consent_at FROM leads WHERE id = 2').first();
  assert.equal(other.email, null);
  assert.equal(other.consent_at, null);
});

test('plain http on the real address goes to https; oversized bodies are refused without content-length', async () => {
  const env = mkEnv();
  const r = await worker.fetch(new Request('http://gleydemarketing.com/team/?x=1'), env, ctx);
  assert.equal(r.status, 301);
  assert.equal(r.headers.get('location'), 'https://gleydemarketing.com/team/?x=1');
  const big = new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode('{"name":"' + 'a'.repeat(40000) + '"}')); c.close(); } });
  const res = await worker.fetch(new Request(BASE + '/api/contact', { method: 'POST', headers: { 'content-type': 'application/json', origin: BASE }, body: big, duplex: 'half' }), env, ctx);
  assert.equal(res.status, 413);
});

test('site-wide daily cap on sign-ups (each one sends email from our domain)', async () => {
  const env = { DB: makeD1(), SITE_URL: BASE };
  let last;
  for (let i = 0; i <= LIMITS.signupsPerDay; i++) last = await worker.fetch(json('/api/cc/signup', { name: 'Person ' + String.fromCharCode(97 + (i % 26)), email: `p${i}@example.org`, password: 'a long enough password', agree: true, termsVersion: CALLER_TERMS.version }, `203.0.113.${i}`), env, ctx);
  assert.equal(last.status, 429);
  assert.equal(await env.DB.prepare('SELECT COUNT(*) n FROM users').first('n'), LIMITS.signupsPerDay);
});
