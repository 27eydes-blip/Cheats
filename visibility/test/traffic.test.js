// Visitor counting for the public pages (src/traffic.js): our own count, no cookies, owners only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';
import { hashPassword } from '../src/cc/auth.js';
import { looksLikeBot, pageOf, sourceOf, countView, trafficSummary, cleanTraffic } from '../src/traffic.js';
import { TRAFFIC } from '../src/config.js';
import { makeD1, acceptTerms } from './d1shim.js';

const BASE = 'https://visibility.test';
const PW = 'correct horse battery staple';
const CHROME = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';
const mkEnv = () => ({ DB: makeD1(), SITE_URL: BASE, ASSETS: { fetch: async (r) => new Response('<!doctype html><title>page</title>', { status: new URL(r.url).pathname.includes('missing') ? 404 : 200, headers: { 'content-type': 'text/html; charset=utf-8' } }) } });
// waits for the counting the Worker does after it has answered
const visit = async (env, path, { ua = CHROME, ip = '203.0.113.5', referer, cookie, method = 'GET', headers = {} } = {}) => {
  const jobs = [];
  const h = { 'user-agent': ua, 'cf-connecting-ip': ip, ...headers };
  if (referer) h.referer = referer;
  if (cookie) h.cookie = cookie;
  const res = await worker.fetch(new Request(BASE + path, { method, headers: h }), env, { waitUntil: (p) => jobs.push(p) });
  await Promise.all(jobs);
  return res;
};
const rows = (env) => env.DB.prepare('SELECT day, path, source, views, visitors FROM site_views ORDER BY path, source').all().then((r) => r.results);

test('bots, pages and sources are told apart', () => {
  for (const ua of ['', 'curl/8.5.0', 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)', 'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; GPTBot/1.2; +https://openai.com/gptbot)',
    'Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)', 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/131.0.0.0 Safari/537.36', 'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)',
    'Mozilla/5.0 (compatible; ClaudeBot/1.0; +claudebot@anthropic.com)', 'python-requests/2.32.3', 'Mozilla/5.0 (compatible; PerplexityBot/1.0; +https://perplexity.ai/perplexitybot)', 'Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)'])
    assert.equal(looksLikeBot(ua), true, ua);
  for (const ua of [CHROME, IPHONE, 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:133.0) Gecko/20100101 Firefox/133.0',
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/22B83 Instagram 359.0.0.37.89 (iPhone15,2; iOS 18_1; en_US; en; scale=3.00; 1179x2556; 665981211)',
    'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.0.0 Mobile DuckDuckGo/5 Safari/537.36'])
    assert.equal(looksLikeBot(ua), false, ua);

  assert.equal(pageOf('/'), '/');
  assert.equal(pageOf('/about/'), '/about/');
  assert.equal(pageOf('/services/'), '/services/');
  assert.equal(pageOf('/sample-report'), '/sample-report');
  assert.equal(pageOf('/r/abcdefghijklmnopqrstuvwxyz012345'), '/r/', 'reports are counted together, never one by one');
  for (const p of ['/r/abcdefghijklmnopqrstuvwxyz012345.pdf', '/team/', '/client/', '/cc/cc.js', '/api/health', '/build/app-ABC.js', '/m/abcdefghijklmnopqrstuvwxyz', '/cr/abcdefghijklmnopqrstuvwxyz', '/favicon.ico', '/robots.txt', '/tax/', '/About/', '/a b/'])
    assert.equal(pageOf(p), null, p);

  const src = (path, referer) => sourceOf(new Request(BASE + path, { headers: referer ? { referer } : {} }), new URL(BASE + path));
  assert.equal(src('/'), '(direct)');
  assert.equal(src('/', 'https://www.google.com/'), 'google.com');
  assert.equal(src('/', 'https://chatgpt.com/c/123'), 'chatgpt.com');
  assert.equal(src('/about/', BASE + '/'), '(on the site)');
  assert.equal(src('/', 'not a url'), '(direct)');
  assert.equal(src('/?utm_source=Instagram%20Bio<script>', 'https://l.instagram.com/'), 'tag:instagrambioscript', 'a link tag wins, cleaned');
  assert.equal(src('/?src=sef'), 'tag:sef');
});

test('a person is counted once a day; views add up; bots, prefetches, signed-in team members and private pages are not counted', async () => {
  const env = mkEnv();
  assert.equal(TRAFFIC.on, true);
  assert.equal((await visit(env, '/', { referer: 'https://www.google.com/search?q=gleyde' })).status, 200);
  await visit(env, '/about/', { referer: BASE + '/' });
  await visit(env, '/', { referer: 'https://www.google.com/' });
  await visit(env, '/', { ua: IPHONE, ip: '203.0.113.77' }); // someone else, typed the address
  let r = await rows(env);
  assert.deepEqual(r.map((x) => [x.path, x.source, x.views, x.visitors]), [
    ['/', '(direct)', 1, 1],
    ['/', 'google.com', 2, 1],
    ['/about/', '(on the site)', 1, 0],
  ]);
  assert.match(r[0].day, /^\d{4}-\d{2}-\d{2}$/);
  // what is stored about a visitor: a hash and a count, nothing else
  const v = (await env.DB.prepare('SELECT * FROM site_visitors ORDER BY views DESC').all()).results;
  assert.equal(v.length, 2);
  assert.deepEqual(Object.keys(v[0]).sort(), ['day', 'hash', 'views']);
  assert.match(v[0].hash, /^[0-9a-f]{24}$/);
  assert.ok(!JSON.stringify(v).includes('203.0.113'), 'no IP address');
  assert.equal(v[0].views, 3);

  // none of these are counted
  const before = JSON.stringify(await rows(env));
  await visit(env, '/', { ua: 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)' });
  await visit(env, '/', { ua: '' });
  await visit(env, '/', { headers: { 'sec-purpose': 'prefetch;prerender' } });
  await visit(env, '/', { cookie: '__Host-gcc=abc; other=1' }); // signed in to /team on this browser
  await visit(env, '/team/');
  await visit(env, '/api/health');
  await visit(env, '/missing-page/'); // 404
  await visit(env, '/', { method: 'HEAD' });
  await visit(env, '/build/app-ABC.js');
  assert.equal(JSON.stringify(await rows(env)), before);
  assert.equal(await env.DB.prepare('SELECT COUNT(*) n FROM site_visitors').first('n'), 2);

  // a report opened from a link is counted under /r/, without its token
  const token = 'abcdefghijklmnopqrstuvwxyz012345';
  await env.DB.prepare("INSERT INTO audits (token, created_at, source, business_name, city, industry, website, result_json) VALUES (?, 0, 'public', 'Acme', 'Tulsa', 'Plumber', 'https://acme.example', ?)").bind(token, JSON.stringify({ findings: [], score: 50, business: { name: 'Acme' } })).run();
  const rep = await visit(env, `/r/${token}`, { ip: '203.0.113.99' });
  if (rep.status === 200) {
    r = await rows(env);
    assert.ok(r.some((x) => x.path === '/r/' && x.views === 1));
    assert.ok(!JSON.stringify(r).includes(token));
  }

  // one connection hammering the site stops being counted
  const cap = TRAFFIC.maxViewsPerVisitorPerDay;
  TRAFFIC.maxViewsPerVisitorPerDay = 5;
  try {
    for (let i = 0; i < 9; i++) await visit(env, '/services/', { ip: '198.51.100.200' });
    assert.equal((await rows(env)).find((x) => x.path === '/services/').views, 5);
  } finally { TRAFFIC.maxViewsPerVisitorPerDay = cap; }

  // a flood from many connections: this copy of the Worker stops counting for the day, and writes nothing more
  const dayCap = TRAFFIC.maxCountedPerDay;
  {
    const flood = mkEnv();
    TRAFFIC.maxCountedPerDay = 3;
    try {
      for (let i = 0; i < 8; i++) await visit(flood, '/', { ip: `198.51.100.${i + 1}` });
      assert.deepEqual((await rows(flood)).map((x) => [x.path, x.views, x.visitors]), [['/', 3, 3]]);
      assert.equal((await flood.DB.prepare('SELECT COUNT(*) AS n FROM site_visitors').first('n')), 3);
    } finally { TRAFFIC.maxCountedPerDay = dayCap; }
  }

  // switched off in config.js: nothing is counted
  TRAFFIC.on = false;
  try {
    const off = JSON.stringify(await rows(env));
    await visit(env, '/', { ip: '203.0.113.150' });
    assert.equal(JSON.stringify(await rows(env)), off);
  } finally { TRAFFIC.on = true; }
});

test('counting never breaks a page', async () => {
  const env = mkEnv();
  const real = env.DB;
  // a database that refuses every write
  env.DB = { prepare: (sql) => { if (/INSERT|CREATE/i.test(sql)) throw new Error('D1_ERROR: no writes today'); return real.prepare(sql); }, batch: (...a) => real.batch(...a) };
  const quiet = console.log; console.log = () => {};
  try {
    const res = await visit(env, '/');
    assert.equal(res.status, 200);
    assert.equal(await countView(new Request(BASE + '/', { headers: { 'user-agent': CHROME } }), env, 200), false);
  } finally { console.log = quiet; }
});

test('owners see the numbers; callers and visitors do not; the daily cleanup forgets the visitor hashes', async () => {
  const env = mkEnv();
  const h = await hashPassword(PW);
  const add = (email, name, role) => env.DB.prepare('INSERT INTO users (email, name, role, pass_hash, salt, created_at) VALUES (?, ?, ?, ?, ?, ?)').bind(email, name, role, h.hash, h.salt, Date.now()).run();
  await add('sam@gleyde.test', 'Sam Eyde III', 'admin'); await add('alex@gleyde.test', 'Alex Caller', 'caller');
  await acceptTerms(env);
  const ctx = { waitUntil: () => {} };
  const cookies = {};
  for (const who of ['sam', 'alex']) {
    const r = await worker.fetch(new Request(BASE + '/api/cc/login', { method: 'POST', headers: { 'content-type': 'application/json', origin: BASE, 'cf-connecting-ip': '192.0.2.' + who.length }, body: JSON.stringify({ email: `${who}@gleyde.test`, password: PW }) }), env, ctx);
    cookies[who] = r.headers.get('set-cookie').split(';')[0];
  }
  const get = async (who, path) => { const r = await worker.fetch(new Request(BASE + path, { headers: { origin: BASE, cookie: cookies[who] || '' } }), env, ctx); return { status: r.status, body: await r.json() }; };

  const now = Date.UTC(2027, 0, 15, 17); // Friday January 15, noon Eastern
  const day = (n) => new Date(now - n * 86400e3).toISOString().slice(0, 10);
  const put = (d, path, source, views, visitors) => env.DB.prepare('INSERT INTO site_views (day, path, source, views, visitors) VALUES (?, ?, ?, ?, ?)').bind(d, path, source, views, visitors).run();
  await trafficSummary(env, 30, now); // makes the tables
  await put(day(0), '/', 'google.com', 6, 4); await put(day(0), '/', '(direct)', 3, 2); await put(day(0), '/about/', '(on the site)', 4, 0);
  await put(day(3), '/', 'chatgpt.com', 2, 2); await put(day(3), '/r/', '(direct)', 5, 1);
  await put(day(20), '/', 'tag:sef', 10, 9);
  await put(day(45), '/', 'old.example', 99, 99); // outside 30 days
  const t = now - 2 * 86400e3;
  await env.DB.prepare("INSERT INTO audits (token, created_at, source, business_name, city, industry, website, result_json) VALUES ('tok1', ?, 'public', 'A', 'B', 'C', 'https://a.example', '{}'), ('tok2', ?, 'caller', 'A', 'B', 'C', 'https://a.example', '{}')").bind(t, t).run();

  const s = await trafficSummary(env, 30, now);
  assert.deepEqual(s.total, { views: 30, visitors: 18 });
  assert.deepEqual(s.week, { views: 20, visitors: 9 });
  assert.deepEqual(s.pages.map((p) => [p.path, p.views]), [['/', 21], ['/r/', 5], ['/about/', 4]]);
  assert.deepEqual(s.sources.map((x) => [x.source, x.views, x.visitors]), [['tag:sef', 10, 9], ['(direct)', 8, 3], ['google.com', 6, 4], ['chatgpt.com', 2, 2]], 'most pages opened first; moving around inside the site is not a source');
  assert.equal(s.byDay.length, 3);
  assert.equal(s.next.checks, 1, 'free checks run on the website (not the ones run from /team)');
  assert.equal(s.next.bookings, 0); assert.equal(s.next.messages, 0); assert.equal(s.next.leftDetails, 0);
  assert.equal(s.since, day(45), 'the first day anything was counted');
  assert.equal((await trafficSummary(env, 7, now)).total.views, 20);
  assert.equal((await trafficSummary(env, 9999, now)).days, 90, 'at most 90 days at a time');

  // the API: owners only
  const own = await get('sam', '/api/cc/traffic?days=30');
  assert.equal(own.status, 200); assert.equal(own.body.on, true); assert.ok(Array.isArray(own.body.byDay));
  assert.equal((await get('alex', '/api/cc/traffic')).status, 403);
  assert.equal((await get('nobody', '/api/cc/traffic')).status, 401);
  assert.ok(!/traffic|visitors/i.test(JSON.stringify((await get('alex', '/api/cc/home')).body)), 'nothing about visitors on a caller\'s Home');

  // cleanup: every earlier day's visitor hashes go, today's stay; counts older than keepDays go
  await env.DB.prepare('INSERT INTO site_visitors (day, hash, views) VALUES (?, ?, 1), (?, ?, 2)').bind(day(1), 'a'.repeat(24), day(0), 'b'.repeat(24)).run();
  await put(day(TRAFFIC.keepDays + 5), '/', '(direct)', 1, 1);
  const c = await cleanTraffic(env, now);
  assert.deepEqual(c, { visitors: 1, days: 1 });
  assert.deepEqual((await env.DB.prepare('SELECT day FROM site_visitors').all()).results.map((x) => x.day), [day(0)]);
  assert.equal(await env.DB.prepare('SELECT COUNT(*) n FROM site_views').first('n'), 7, 'the daily counts are kept');
});
