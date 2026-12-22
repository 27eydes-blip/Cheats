// The Worker end to end (routing, headers, validation, rate limits, D1 writes) on the node:sqlite D1 shim.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker, { route, selfAwareFetch } from '../src/worker.js';
import { makeD1, acceptTerms } from './d1shim.js';
import { fakeInternet, GOOD_HOST } from './fixtures.js';

const BASE = 'https://visibility.test';
export function mkEnv(extra = {}) {
  return { DB: makeD1(), SITE_URL: BASE, ASSETS: { fetch: async (r) => new Response(new URL(r.url).pathname === '/404.html' ? 'nf' : 'asset', { status: new URL(r.url).pathname.includes('missing') ? 404 : 200, headers: { 'content-type': 'text/html' } }) }, ...extra };
}
const ctx = { waitUntil: () => {} };
export const post = (path, body, headers = {}) => new Request(BASE + path, { method: 'POST', headers: { 'content-type': 'application/json', origin: BASE, 'cf-connecting-ip': '203.0.113.9', ...headers }, body: JSON.stringify(body) });

test('security headers on static and API responses', async () => {
  const env = mkEnv();
  for (const path of ['/', '/api/health', '/missing']) {
    const r = await worker.fetch(new Request(BASE + path), env, ctx);
    assert.match(r.headers.get('content-security-policy'), /default-src 'self'/);
    assert.match(r.headers.get('content-security-policy'), /frame-ancestors 'none'/);
    assert.match(r.headers.get('strict-transport-security'), /max-age=63072000/);
    assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(r.headers.get('referrer-policy'), 'strict-origin-when-cross-origin');
  }
  const nf = await worker.fetch(new Request(BASE + '/missing'), env, ctx);
  assert.equal(nf.status, 404);
  const api = await worker.fetch(new Request(BASE + '/api/health'), env, ctx);
  assert.equal(api.headers.get('x-robots-tag'), 'noindex, nofollow');
});

test('cross-site and non-JSON posts are refused', async () => {
  const env = mkEnv();
  const cross = await worker.fetch(post('/api/contact', { name: 'x' }, { origin: 'https://evil.example' }), env, ctx);
  assert.equal(cross.status, 403);
  const form = await worker.fetch(new Request(BASE + '/api/contact', { method: 'POST', headers: { origin: BASE, 'content-type': 'application/x-www-form-urlencoded' }, body: 'name=x' }), env, ctx);
  assert.equal(form.status, 415);
  const big = await worker.fetch(post('/api/contact', { message: 'x'.repeat(20000) }), env, ctx);
  assert.equal(big.status, 413);
});

test('contact form validates, stores, and rate limits', async () => {
  const env = mkEnv();
  const bad = await worker.fetch(post('/api/contact', { name: 'A', email: 'nope', message: 'hi' }), env, ctx);
  assert.equal(bad.status, 400);
  assert.deepEqual(Object.keys((await bad.json()).errors).sort(), ['email', 'message', 'name']);
  const msg = { name: 'Dana Reyes', email: 'dana@acme.example', message: 'Can you look at our site before Friday?' };
  for (let i = 0; i < 5; i++) assert.equal((await worker.fetch(post('/api/contact', msg), env, ctx)).status, 200);
  const limited = await worker.fetch(post('/api/contact', msg), env, ctx);
  assert.equal(limited.status, 429);
  assert.ok(Number(limited.headers.get('retry-after')) > 0);
  const n = await env.DB.prepare('SELECT COUNT(*) n FROM contact_messages').first('n');
  assert.equal(n, 5);
  const row = await env.DB.prepare('SELECT * FROM rate_limits LIMIT 1').first();
  assert.ok(!row.k.includes('203.0.113.9'), 'IP is hashed, never stored');
  // honeypot: looks fine, stores nothing
  const env2 = mkEnv();
  assert.equal((await worker.fetch(post('/api/contact', { ...msg, company_website: 'spam' }), env2, ctx)).status, 200);
  assert.equal(await env2.DB.prepare('SELECT COUNT(*) n FROM contact_messages').first('n'), 0);
});

test('audit: saves the run, creates a lead only with consent, returns a report token', async () => {
  const env = mkEnv();
  const net = fakeInternet();
  const r1 = await route(post('/api/audit', { name: 'Acme Plumbing', city: 'Tulsa', state: 'OK', industry: 'Plumbing', url: GOOD_HOST }), env, ctx, net);
  const b1 = await r1.json();
  assert.equal(r1.status, 200, JSON.stringify(b1));
  assert.ok(b1.ok && b1.token.length >= 30 && b1.reportUrl === `/r/${b1.token}`);
  assert.equal(b1.shortUrl, `/s/${b1.token.slice(0, 8)}`);
  const sh = await worker.fetch(new Request(BASE + b1.shortUrl), env, ctx);
  assert.equal(sh.status, 302);
  assert.equal(sh.headers.get('location'), b1.reportUrl);
  assert.equal(sh.headers.get('x-robots-tag'), 'noindex, nofollow');
  assert.equal((await worker.fetch(new Request(BASE + '/s/zzzzzzzz'), env, ctx)).status, 404);
  const book = await worker.fetch(new Request(BASE + '/book'), env, ctx);
  assert.equal(book.status, 301);
  assert.equal(book.headers.get('location'), '/#book');
  assert.equal(await env.DB.prepare('SELECT COUNT(*) n FROM leads').first('n'), 0, 'no consent, no lead');
  const a = await env.DB.prepare('SELECT * FROM audits WHERE token = ?').bind(b1.token).first();
  assert.equal(a.business_name, 'Acme Plumbing');
  assert.equal(a.score, b1.result.score);

  const missing = await route(post('/api/audit', { name: 'Acme Plumbing', city: 'Tulsa', industry: 'Plumbing', url: GOOD_HOST, consent: true }), env, ctx, net);
  assert.equal(missing.status, 400, 'consent needs a way to contact');

  const r2 = await route(post('/api/audit', { name: 'Acme Plumbing', city: 'Tulsa', state: 'OK', industry: 'Plumbing', url: GOOD_HOST, consent: true, contactName: 'Dana', email: 'dana@acme.example', phone: '918-555-0142' }), env, ctx, net);
  const b2 = await r2.json();
  assert.equal(r2.status, 200);
  const lead = await env.DB.prepare('SELECT * FROM leads').first();
  assert.equal(lead.source, 'website');
  assert.equal(lead.status, 'New');
  assert.equal(lead.phone_norm, '9185550142');
  assert.equal(lead.timezone, 'America/Chicago');
  assert.equal(lead.audit_token, b2.token);
  assert.ok(lead.consent_at);

  // with consent and an email, the business gets its results by email (report short link + booking link)
  const { resultsEmail } = await import('../src/public.js');
  const e = resultsEmail({ SITE_URL: 'https://gleydemarketing.com' }, new Request(BASE + '/api/audit'), b2.result, { name: 'Dana Reyes', email: 'dana@acme.example' }, b2.token);
  assert.equal(e.to, 'dana@acme.example');
  assert.match(e.subject, /^Your AI Visibility Check: Acme Plumbing$/);
  assert.ok(e.text.includes(`https://gleydemarketing.com/s/${b2.token.slice(0, 8)}`));
  assert.ok(e.text.includes('https://gleydemarketing.com/book'));
  assert.match(e.text, /^Hi Dana,/);
  assert.ok(e.text.includes('Gleyde Technologies, LLC'));
  // New Year rate countdown (Eastern calendar days), gone once the rate ends
  const at = (iso) => resultsEmail({ SITE_URL: 'https://gleydemarketing.com' }, new Request(BASE + '/api/audit'), b2.result, { name: 'Dana' }, b2.token, Date.parse(iso)).text;
  assert.match(at('2026-12-19T15:00:00Z'), /New Year rate: plans from \$500 a month if you sign by January 31, 2027 \(43 days left\), and you keep that rate for as long as you stay with us\./);
  assert.match(at('2027-01-30T17:00:00Z'), /\(1 day left\)/);
  assert.match(at('2027-02-01T04:30:00Z'), /\(last day today\)/, '11:30 PM Jan 31 in Michigan');
  assert.doesNotMatch(at('2027-02-01T05:00:00Z'), /New Year/, 'gone at midnight Feb 1 in Michigan');
});

test('audit: private targets are refused with a plain reason and nothing is fetched', async () => {
  const env = mkEnv();
  const net = fakeInternet();
  for (const url of ['http://127.0.0.1/', 'http://[::1]/', 'http://169.254.169.254/latest', 'localhost:8787', 'https://private.example.com/']) {
    const r = await route(post('/api/audit', { name: 'X Co', city: 'Tulsa', industry: 'Plumbing', url }, { 'cf-connecting-ip': '198.51.100.' + Math.floor(Math.random() * 200) }), env, ctx, net);
    assert.ok(r.status === 400 || r.status === 422, `${url} -> ${r.status}`);
    const b = await r.json();
    assert.match(JSON.stringify(b), /private|local|reserved|public domain/i, url);
  }
  assert.ok(net.calls.every((c) => !/127\.0\.0\.1|169\.254|\[::1\]|private\.example/.test(c.url)));
});

test('audit has no short-window limit, only the daily per-IP cap', async () => {
  const { LIMITS } = await import('../src/config.js');
  assert.equal(LIMITS.auditsPerIpPer10Min, undefined, 'the 10-minute audit limit was removed on purpose');
  const env = mkEnv();
  const net = fakeInternet();
  const body = { name: 'Acme Plumbing', city: 'Tulsa', industry: 'Plumbing', url: GOOD_HOST };
  const codes = [];
  for (let i = 0; i < LIMITS.auditsPerIpPerDay + 1; i++) {
    try { codes.push((await route(post('/api/audit', body, { 'cf-connecting-ip': '192.0.2.50' }), env, ctx, net)).status); } catch (e) { codes.push(e.status); }
  }
  assert.deepEqual(codes, [...Array(LIMITS.auditsPerIpPerDay).fill(200), 429]);
});


test('owners signed in to /team have no free check limit on the website', async () => {
  const { LIMITS } = await import('../src/config.js');
  const { hashPassword } = await import('../src/cc/auth.js');
  const env = mkEnv();
  const net = fakeInternet();
  const h = await hashPassword('correct horse battery staple');
  await env.DB.prepare("INSERT INTO users (email, name, role, pass_hash, salt, created_at, active) VALUES ('owner@example.com', 'Owner', 'admin', ?, ?, ?, 1)").bind(h.hash, h.salt, Date.now()).run();
  await env.DB.prepare("INSERT INTO users (email, name, role, pass_hash, salt, created_at, active) VALUES ('caller@example.com', 'Caller', 'caller', ?, ?, ?, 1)").bind(h.hash, h.salt, Date.now()).run();
  const signIn = async (email) => {
    const r = await route(post('/api/cc/login', { email, password: 'correct horse battery staple' }, { 'cf-connecting-ip': '192.0.2.77' }), env, ctx, net);
    assert.equal(r.status, 200);
    return r.headers.get('set-cookie').split(';')[0];
  };
  const body = { name: 'Acme Plumbing', city: 'Tulsa', industry: 'Plumbing', url: GOOD_HOST };
  const run = async (headers) => { try { return (await route(post('/api/audit', body, { 'cf-connecting-ip': '192.0.2.60', ...headers }), env, ctx, net)).status; } catch (e) { return e.status; } };
  const owner = await signIn('owner@example.com');
  for (let i = 0; i < LIMITS.auditsPerIpPerDay + 2; i++) assert.equal(await run({ cookie: owner }), 200, `owner check ${i + 1}`);
  const caller = await signIn('caller@example.com');
  const codes = [];
  for (let i = 0; i < LIMITS.auditsPerIpPerDay + 1; i++) codes.push(await run({ cookie: caller, 'cf-connecting-ip': '192.0.2.61' }));
  assert.deepEqual(codes, [...Array(LIMITS.auditsPerIpPerDay).fill(200), 429], 'callers get the visitor limit');
});

test('home page: pre-compressed Brotli for browsers that accept br, plain file otherwise', async () => {
  const { readFileSync } = await import('node:fs');
  const { brotliDecompressSync } = await import('node:zlib');
  const pub = new URL('../public/', import.meta.url);
  const env = mkEnv({ ASSETS: { fetch: async (r) => {
    const p = new URL(r.url).pathname;
    if (p === '/_br/index.html.br') return r.headers.get('if-none-match') === '"e1"' ? new Response(null, { status: 304, headers: { etag: '"e1"' } }) : new Response(readFileSync(new URL('_br/index.html.br', pub)), { headers: { 'content-type': 'application/octet-stream', etag: '"e1"' } });
    if (p === '/') return new Response(readFileSync(new URL('index.html', pub)), { headers: { 'content-type': 'text/html; charset=utf-8' } });
    return new Response('nf', { status: 404 });
  } } });
  const get = (headers, path = '/') => worker.fetch(new Request(BASE + path, { headers }), env, ctx);

  const br = await get({ 'accept-encoding': 'gzip, deflate, br, zstd' });
  assert.equal(br.status, 200);
  assert.equal(br.headers.get('content-encoding'), 'br');
  assert.equal(br.headers.get('content-type'), 'text/html; charset=utf-8');
  assert.match(br.headers.get('vary'), /accept-encoding/i);
  assert.match(br.headers.get('content-security-policy'), /default-src 'self'/, 'security headers still applied');
  assert.match(br.headers.get('cache-control'), /must-revalidate/);
  const html = brotliDecompressSync(Buffer.from(await br.arrayBuffer())).toString();
  assert.equal(html, readFileSync(new URL('index.html', pub), 'utf8'), 'the .br file is the current page');

  const notModified = await get({ 'accept-encoding': 'br', 'if-none-match': '"e1"' });
  assert.equal(notModified.status, 304);
  assert.equal(notModified.headers.get('content-encoding'), null);

  for (const ae of ['gzip', 'br;q=0, gzip', '']) {
    const plain = await get(ae ? { 'accept-encoding': ae } : {});
    assert.equal(plain.headers.get('content-encoding'), null, `no br for "${ae}"`);
    assert.match(await plain.text(), /<!DOCTYPE html>/i);
  }
  assert.equal((await get({ 'accept-encoding': 'br' }, '/_br/index.html.br')).status, 404, 'the compressed file is not served on its own');
});

test('the Worker module exports only functions and handlers (workerd refuses any other export)', async () => {
  const mod = await import('../src/worker.js');
  for (const [name, value] of Object.entries(mod)) assert.ok(typeof value === 'function' || (value && typeof value.fetch === 'function'), `export ${name} is not a handler`);
});

test('public booking: lists open times, books one, refuses a taken or made-up time', async () => {
  const env = mkEnv();
  const dflt = await (await worker.fetch(new Request(BASE + '/api/slots'), env, ctx)).json();
  assert.ok(dflt.slots.length > 50 && dflt.slots.length <= 15 * 8, 'no availability entered yet: the default weekday hours are offered');
  const local = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', weekday: 'short', hour: 'numeric', hourCycle: 'h23' });
  for (const s of dflt.slots) {
    const p = Object.fromEntries(local.formatToParts(new Date(s.start)).map((x) => [x.type, x.value]));
    assert.ok(!['Sat', 'Sun'].includes(p.weekday) && +p.hour >= 17 && +p.hour < 21, 'default hours are weekdays 5 to 9 pm Eastern');
  }
  await env.DB.prepare("INSERT INTO users (email, name, role, pass_hash, salt, created_at) VALUES ('sam@gleyde.test', 'Sam', 'admin', 'x', 'x', 0)").run();
  for (let d = 0; d < 7; d++) await env.DB.prepare('INSERT INTO availability (user_id, weekday, start_min, end_min) VALUES (1, ?, 0, 1440)').bind(d).run();
  const open = await (await worker.fetch(new Request(BASE + '/api/slots'), env, ctx)).json();
  assert.ok(open.slots.length > 100);
  assert.deepEqual(Object.keys(open.slots[0]).sort(), ['end', 'start'], 'no staff ids leak to the public');
  const who = { name: 'Dana Reyes', email: 'dana@acme.example', phone: '918-555-0142', business: 'Acme Plumbing', message: 'Looking forward to it.', timezone: 'America/Chicago' };
  const bad = await worker.fetch(post('/api/book', { name: 'D', email: 'nope' }), env, ctx);
  assert.deepEqual(Object.keys((await bad.json()).errors).sort(), ['email', 'name', 'slot']);
  assert.equal((await worker.fetch(post('/api/book', { ...who, startsAt: open.slots[0].start + 1 }), env, ctx)).status, 409);
  const ok = await worker.fetch(post('/api/book', { ...who, startsAt: open.slots[3].start }), env, ctx);
  const body = await ok.json();
  assert.equal(ok.status, 200);
  assert.match(body.videoLink, /^https:\/\/meet\.jit\.si\/GleydeMarketing-/);
  assert.match(body.ics, /BEGIN:VEVENT/);
  const unfolded = body.ics.replace(/\r\n /g, '');
  assert.match(unfolded, /ORGANIZER;CN=Gleyde Marketing:mailto:info@gleydetechnologies\.com/, 'info@ hosts website bookings');
  for (const a of ['info', 'tristankerr', 'sameyde']) assert.match(unfolded, new RegExp(`ROLE=CHAIR;[^\\r\\n]*:mailto:${a}@gleydetechnologies\\.com`), a);
  assert.match(unfolded, /CN=Dana Reyes;ROLE=REQ-PARTICIPANT;[^\r\n]*:mailto:dana@acme\.example/);
  assert.equal(body.emailed, false, 'no email provider in this test: the booking is still saved');
  const mt = await env.DB.prepare('SELECT m.*, l.status AS lead_status, l.source, l.business FROM meetings m JOIN leads l ON l.id = m.lead_id').first();
  assert.equal(mt.starts_at, open.slots[3].start);
  assert.equal(mt.booked_by, 0);
  assert.equal(mt.lead_status, 'Meeting Booked');
  assert.equal(mt.business, 'Acme Plumbing');
  const again = await worker.fetch(post('/api/book', { ...who, startsAt: open.slots[3].start }), env, ctx);
  assert.equal(again.status, 409);
  assert.equal((await again.json()).slotGone, true);
  const after = await (await worker.fetch(new Request(BASE + '/api/slots'), env, ctx)).json();
  assert.ok(!after.slots.some((s) => s.start === open.slots[3].start));
  // honeypot stores nothing
  await worker.fetch(post('/api/book', { ...who, startsAt: open.slots[5].start, company_website: 'spam' }), env, ctx);
  assert.equal(await env.DB.prepare('SELECT COUNT(*) n FROM meetings').first('n'), 1);
});

test('www moves to gleydemarketing.com; the old gleyde.com addresses are retired', async () => {
  const env = mkEnv();
  const www = await worker.fetch(new Request('https://www.gleydemarketing.com/r/abc?x=1'), env, ctx);
  assert.equal(www.status, 301);
  assert.equal(www.headers.get('location'), 'https://gleydemarketing.com/r/abc?x=1');
  const post = await worker.fetch(new Request('https://www.gleydemarketing.com/api/audit', { method: 'POST', body: '{}' }), env, ctx);
  assert.equal(post.status, 308);
  for (const host of ['marketing.gleyde.com', 'visibility.gleyde.com']) {
    for (const path of ['/', '/r/abc', '/team/', '/api/health']) {
      const r = await worker.fetch(new Request(`https://${host}${path}`), env, ctx);
      assert.equal(r.status, 404, `${host}${path}`);
      assert.equal(r.headers.get('location'), null);
    }
  }
  const home = await worker.fetch(new Request('https://gleydemarketing.com/'), env, ctx);
  assert.equal(home.status, 200);
});

test('the Command Center lives at /team/; the old /cc page is gone', async () => {
  const seen = [];
  const env = mkEnv({ ASSETS: { fetch: async (r) => { seen.push(new URL(r.url).pathname); return new Response('cc', { headers: { 'content-type': 'text/html' } }); } } });
  const team = await worker.fetch(new Request(BASE + '/team/'), env, ctx);
  assert.equal(team.status, 200);
  assert.deepEqual(seen, ['/cc/']);
  assert.equal(team.headers.get('x-robots-tag'), 'noindex, nofollow');
  const slash = await worker.fetch(new Request(BASE + '/team'), env, ctx);
  assert.equal(slash.status, 301);
  assert.equal(slash.headers.get('location'), '/team/');
  for (const path of ['/cc', '/cc/', '/cc/index.html']) {
    const r = await worker.fetch(new Request(BASE + path), env, ctx);
    assert.equal(r.status, 404, path);
  }
  const photo = await worker.fetch(new Request(BASE + '/team/sam-eyde.webp'), env, ctx);
  assert.equal(photo.status, 200);
});

test('owner Discord alerts: website bookings and public free checks, no contact details', async () => {
  const env = { ...mkEnv(), DISCORD_OWNERS_WEBHOOK: 'https://discord.com/api/webhooks/1/abc' };
  const posts = [];
  const net = fakeInternet();
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    if (String(url).startsWith('https://discord.com/')) { posts.push(JSON.parse(init.body).content); return new Response(null, { status: 204 }); }
    return realFetch(url, init);
  };
  const pending = [];
  const c = { waitUntil: (p) => pending.push(p) };
  try {
    const r = await route(post('/api/audit', { name: 'Acme Plumbing', city: 'Tulsa', state: 'OK', industry: 'Plumbing', url: GOOD_HOST, consent: true, contactName: 'Dana', email: 'dana@acme.example', phone: '918-555-0142' }, { 'cf-connecting-ip': '203.0.113.77' }), env, c, net);
    assert.equal(r.status, 200);
    await Promise.all(pending.splice(0));
    assert.match(posts.at(-1), /^📝 Someone ran the free check: \*\*Acme Plumbing\*\*, Tulsa, OK \(score \d+\), and asked for their results\nhttps:\/\/visibility\.test\/r\//);
    assert.doesNotMatch(posts.at(-1), /dana|555/i);

    const open = await (await worker.fetch(new Request(BASE + '/api/slots'), env, c)).json();
    const ok = await worker.fetch(post('/api/book', { name: 'Dana Reyes', email: 'dana@acme.example', phone: '918-555-0142', business: 'Acme Plumbing', startsAt: open.slots[0].start }, { 'cf-connecting-ip': '203.0.113.78' }), env, c);
    assert.equal(ok.status, 200);
    await Promise.all(pending.splice(0));
    assert.match(posts.at(-1), /^📅 New meeting booked: \*\*Acme Plumbing\*\*, .+, booked on the website$/);
    assert.doesNotMatch(posts.at(-1), /dana|555/i);
    assert.equal(posts.length, 2);
  } finally { globalThis.fetch = realFetch; }
});

test('/team API answers name the live deploy (x-team-build), so an open tab knows to refresh', async () => {
  const env = mkEnv({ CF_VERSION_METADATA: { id: 'v-123', tag: '', timestamp: '' } });
  const r = await worker.fetch(new Request(BASE + '/api/cc/me'), env, ctx);
  assert.equal(r.status, 401);
  assert.equal(r.headers.get('x-team-build'), 'v-123');
  const none = await worker.fetch(new Request(BASE + '/api/cc/me'), mkEnv(), ctx);
  assert.equal(none.headers.get('x-team-build'), null, 'no header without the binding (local dev)');
});

test('a check of our own site is answered by the Worker itself, not the network (Cloudflare gives 522)', async () => {
  const env = mkEnv();
  const outside = [];
  const f = selfAwareFetch(env, ctx, async (u) => { outside.push(String(u)); return new Response('outside'); });
  const own = await f('https://gleydemarketing.com/', { method: 'GET', redirect: 'manual' });
  assert.equal(own.status, 200);
  assert.equal(await own.text(), 'asset');
  assert.match(own.headers.get('content-security-policy'), /default-src 'self'/);
  const www = await f('https://www.gleydemarketing.com/about', { redirect: 'manual' });
  assert.equal(www.status, 301);
  assert.equal(www.headers.get('location'), 'https://gleydemarketing.com/about');
  assert.deepEqual(outside, []);
  assert.equal(await (await f('https://example.com/')).text(), 'outside');
  assert.deepEqual(outside, ['https://example.com/']);
});
