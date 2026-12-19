import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runAudit, validateInput, cleanInput } from '../src/audit/index.js';
import { parseRobots, isAllowed } from '../src/audit/robots.js';
import * as C from '../src/audit/checks.js';
import { score, topProblems, quickWins, potential } from '../src/audit/score.js';
import { phonesInText, normPhone, phoneQuery, specifics, fluff, normName, normStreet, streetsInText } from '../src/audit/extract.js';
import { jsonLd, links, headings, visibleText, footerText } from '../src/audit/html.js';
import { fakeInternet, GOOD_HOST, BAD_HOST, BAD_HOME } from './fixtures.js';

const byId = (r) => Object.fromEntries(r.findings.map((f) => [f.id, f]));
const goodInput = { name: 'Acme Plumbing', city: 'Tulsa', industry: 'Plumbing', url: GOOD_HOST };
const badInput = { name: 'Bad Plumb', city: 'Tulsa', industry: 'Plumbing', url: `https://${BAD_HOST}/` };

test('robots.txt: specific group beats *, longest rule wins, Allow wins ties', () => {
  const p = parseRobots('User-agent: *\nDisallow: /\n\nUser-agent: GPTBot\nAllow: /\n\nUser-agent: X\nDisallow: /private\nAllow: /private/ok\nSitemap: https://a.example/s.xml');
  assert.equal(isAllowed(p, 'GPTBot').allowed, true);
  assert.equal(isAllowed(p, 'PerplexityBot').allowed, false);
  assert.equal(isAllowed(p, 'x', '/private/no').allowed, false);
  assert.equal(isAllowed(p, 'x', '/private/ok/1').allowed, true);
  assert.deepEqual(p.sitemaps, ['https://a.example/s.xml']);
  assert.equal(isAllowed(parseRobots('User-agent: *\nDisallow:'), 'GPTBot').allowed, true, 'empty Disallow allows');
  assert.equal(isAllowed(parseRobots('User-agent: a\nUser-agent: GPTBot\nDisallow: /'), 'GPTBot').allowed, false, 'grouped agents');
  assert.equal(isAllowed(parseRobots('User-agent: *\nDisallow: /*.pdf$'), 'GPTBot', '/a.pdf').allowed, false);
  assert.equal(isAllowed(parseRobots('User-agent: *\nDisallow: /*.pdf$'), 'GPTBot', '/a.pdf?x').allowed, true);
});

test('extractors: phones, streets, specifics, fluff, names', () => {
  assert.deepEqual(phonesInText('Call (918) 555-0142 or 918.555.0199, or +1 918 555 0100. Order #123456789012.'), ['9185550142', '9185550199', '9185550100']);
  assert.equal(normPhone('tel:+1-918-555-0142'), '9185550142');
  assert.equal(normPhone('555-0142'), null);
  assert.deepEqual(phoneQuery('+1 (517) 555-1234'), { digits: '5175551234', phone: true });
  assert.deepEqual(phoneQuery('555-1234'), { digits: '5551234', phone: true });
  assert.deepEqual(phoneQuery('Smile 2'), { digits: '2', phone: false });
  assert.deepEqual(phoneQuery('123'), { digits: '123', phone: false });
  assert.equal(normStreet('1200 Main Street'), normStreet('1200 Main St.'));
  assert.deepEqual(streetsInText('Visit us at 1200 Main St., Tulsa'), ['1200 main st']);
  assert.ok(specifics('Since 2009, over 4,000 jobs, from $129, 1-year warranty, open 7am').length >= 4);
  assert.deepEqual(fluff('Top-notch and world-class service, second to none'), ['top-notch', 'world-class', 'second to none']);
  assert.equal(normName("Joe's Plumbing & Heating, LLC"), 'joes plumbing and heating');
});

test('html helpers read JSON-LD (good and broken), links, headings, text and footer', () => {
  const html = '<head><script type="application/ld+json">{"@type":"Thing"}</script><script type=application/ld+json>{bad</script></head><body><h1>Hi &amp; bye</h1><script>var x="<h2>no</h2>"</script><a href="/a">A</a><footer>Foot 1</footer></body>';
  const ld = jsonLd(html);
  assert.equal(ld.length, 2);
  assert.ok(ld[0].ok && !ld[1].ok);
  assert.deepEqual(headings(html), [{ level: 1, text: 'Hi & bye' }]);
  assert.equal(links(html, 'https://x.example/')[0].url.href, 'https://x.example/a');
  assert.ok(!visibleText(html).includes('no'));
  assert.equal(footerText(html), 'Foot 1');
});

test('input validation', () => {
  const e = validateInput(cleanInput({ name: 'A', city: '', industry: 'x', url: 'http://127.0.0.1', gbpUrl: 'https://evil.example/' }));
  assert.deepEqual(Object.keys(e).sort(), ['city', 'gbpUrl', 'industry', 'name', 'url']);
  assert.deepEqual(validateInput(cleanInput({ ...goodInput, gbpUrl: 'https://maps.app.goo.gl/abc123' })), {});
  assert.equal(cleanInput({ name: '<script>alert(1)</script>' }).name, 'script alert(1) /script');
});

test('a well-built site scores high and passes the key checks', async () => {
  const net = fakeInternet();
  const r = await runAudit(goodInput, net);
  assert.ok(r.ok, r.error);
  const f = byId(r);
  for (const id of ['crawl-https', 'crawl-ai-bots', 'crawl-firewall', 'crawl-sitemap', 'crawl-indexable', 'crawl-mobile', 'schema-valid', 'schema-localbusiness',
    'schema-organization', 'schema-faq', 'schema-service', 'schema-review', 'content-title', 'content-answer-first', 'content-questions', 'content-service-pages',
    'content-service-area', 'content-specifics', 'nap-phone', 'nap-schema-match', 'nap-name', 'nap-address', 'trust-about', 'trust-team', 'trust-licenses',
    'trust-contact', 'trust-profiles']) assert.equal(f[id].status, 'pass', `${id}: ${f[id].found}`);
  assert.ok(r.score >= 90, `score ${r.score}`);
  // checks that need API keys say they did not run, and never invent data
  assert.equal(f['nap-google'].status, 'skip');
  assert.match(f['nap-google'].found, /Could not run/);
  assert.equal(f['trust-reviews'].status, 'skip');
  assert.equal(f['crawl-pagespeed'].status, 'skip');
  assert.ok(r.pagesChecked.length >= 5 && r.pagesChecked.length <= 8);
  // only the guarded fetcher touched the network: no private or foreign hosts
  assert.ok(net.calls.every((c) => new URL(c.url).hostname === GOOD_HOST));
});

test('a weak site gets specific, true failures', async () => {
  const r = await runAudit(badInput, fakeInternet());
  assert.ok(r.ok, r.error);
  const f = byId(r);
  assert.equal(f['crawl-ai-bots'].status, 'fail');
  assert.match(f['crawl-ai-bots'].found, /GPTBot/);
  assert.match(f['crawl-ai-bots'].found, /PerplexityBot/);
  assert.equal(f['crawl-firewall'].status, 'warn');
  assert.equal(f['crawl-sitemap'].status, 'fail');
  assert.equal(f['crawl-mobile'].status, 'fail');
  assert.equal(f['schema-valid'].status, 'fail', 'trailing comma JSON-LD');
  assert.equal(f['schema-localbusiness'].status, 'warn', 'the markup exists but sits in a broken block');
  assert.match(f['schema-localbusiness'].found, /syntax error/);
  assert.equal(f['content-answer-first'].status, 'fail');
  assert.equal(f['content-specifics'].status, 'fail');
  assert.match(f['content-specifics'].found, /top-notch/);
  assert.equal(f['nap-phone'].status, 'warn');
  assert.match(f['nap-phone'].found, /\(918\) 555-0100/);
  assert.equal(f['trust-about'].status, 'fail');
  assert.equal(f['nap-schema-match'].status, 'skip');
  assert.ok(r.score < 40, `score ${r.score}`);
  const top = topProblems(r.findings);
  assert.equal(top.length, 5);
  assert.ok(top.every((x) => x.status === 'fail'));
  assert.ok(quickWins(r.findings).every((x) => x.effort === 'quick'));
});

test('unreachable or private sites return an honest error, not a score', async () => {
  const net = fakeInternet();
  const a = await runAudit({ ...goodInput, url: 'https://nowhere.example.com/' }, net);
  assert.equal(a.ok, false);
  assert.match(a.error, /could not look up/i);
  const b = await runAudit({ ...goodInput, url: 'https://private.example.com/' }, net);
  assert.equal(b.ok, false);
  assert.match(b.error, /private/);
  const c = await runAudit({ ...goodInput, url: 'http://169.254.169.254/' }, net);
  assert.equal(c.ok, false);
  assert.ok(c.errors.url);
});

test('Places data is compared when present, and mismatches are reported', async () => {
  const net = fakeInternet();
  const { gather } = await import('../src/audit/index.js');
  const snap = await gather(cleanInput(goodInput), net);
  snap.places = { match: { name: 'Acme Plumbing', address: '1200 Main St, Tulsa, OK 74103', phone: '(918) 555-0199', rating: 4.9, count: 87, website: `https://${GOOD_HOST}/` } };
  delete snap._d;
  const g = C.checkGbp(snap);
  assert.equal(g.status, 'fail');
  assert.match(g.found, /555-0199/);
  assert.equal(C.checkReviews(snap).status, 'pass');
  snap.places.match.phone = '(918) 555-0142';
  assert.equal(C.checkGbp(snap).status, 'pass');
  snap.places = { match: null };
  assert.equal(C.checkGbp(snap).status, 'warn');
});

test('score ignores skipped checks and refuses to score when too little ran', () => {
  const mk = (cat, status, weight = 2) => ({ cat, status, weight });
  const s = score([mk('crawl', 'pass'), mk('crawl', 'fail'), mk('crawl', 'skip'), ...Array(8).fill(mk('schema', 'pass'))]);
  assert.equal(s.categories.crawl.score, 50);
  assert.equal(s.categories.schema.score, 100);
  assert.equal(s.categories.nap.score, null);
  assert.equal(s.overall, Math.round((25 * 50 + 20 * 100) / 45));
  assert.equal(score([mk('crawl', 'pass'), mk('crawl', 'skip')]).overall, null);
});

test('every check has the fields the UI and report need', async () => {
  const r = await runAudit(badInput, fakeInternet());
  for (const f of r.findings) {
    assert.ok(['pass', 'warn', 'fail', 'skip'].includes(f.status), f.id);
    assert.ok(f.title && f.found && f.cat, f.id);
    if (f.status !== 'skip') assert.ok(f.why && f.fix, f.id);
  }
  assert.equal(new Set(r.findings.map((f) => f.id)).size, r.findings.length, 'unique ids');
});

test('potential score: same scoring with the top problems fixed, per-fix gains, never below today', async () => {
  const r = await runAudit({ name: 'Bad Plumb', city: 'Tulsa', industry: 'Plumber', url: BAD_HOST }, fakeInternet());
  assert.ok(r.ok && r.score !== null);
  assert.ok(r.potential.score > r.score && r.potential.score <= 100);
  assert.equal(r.potential.fixes.length, 5);
  assert.deepEqual(r.potential.fixes.map((f) => f.id), topProblems(r.findings).map((f) => f.id));
  for (const f of r.potential.fixes) assert.ok(f.gain >= 0);
  // recomputing by hand gives the same number
  const ids = new Set(topProblems(r.findings).map((f) => f.id));
  assert.equal(r.potential.score, score(r.findings.map((f) => (ids.has(f.id) ? { ...f, status: 'pass' } : f))).overall);
  assert.equal(potential([{ id: 'x', cat: 'crawl', weight: 1, status: 'skip' }]), null);
});

test('a blank or bot-check homepage is not graded: honest "could not read" error, no score', async () => {
  const { unreadablePage } = await import('../src/audit/index.js');
  const u = 'https://www.shop.example/';
  // what some large sites send automated visitors: a 200 with an empty shell
  assert.ok(unreadablePage(200, '<!doctype html><html><head><script src="/a.js"></script></head><body><div id="app"></div></body></html>', u));
  assert.ok(unreadablePage(202, '', u));
  assert.ok(unreadablePage(200, '<html><head><title>Robot Check</title></head><body><form>Type the characters you see</form></body></html>', u));
  assert.ok(unreadablePage(200, '<html><head><title>Just a moment...</title></head><body>Checking your browser</body></html>', u));
  assert.match(unreadablePage(200, '', u), /www\.shop\.example did not show us its real homepage/);
  // real pages, even thin or JavaScript-built ones, are still graded
  assert.equal(unreadablePage(200, '<html><head><title>Acme Plumbing</title></head><body><div id="root"></div></body></html>', u), null);
  assert.equal(unreadablePage(200, '<html><body><h1>Bob’s Bakery</h1><p>' + 'Fresh bread every morning in Tulsa. '.repeat(6) + '</p></body></html>', u), null);
  assert.equal(unreadablePage(200, BAD_HOME, u), null, 'the poor-site fixture is still a real page');

  const host = 'blank.example.com';
  const net = {
    resolve: async (h) => { if (h === host) return ['93.184.215.14']; throw new Error('NXDOMAIN'); },
    fetch: async () => new Response('<html><head></head><body></body></html>', { headers: { 'content-type': 'text/html' } }),
  };
  const r = await runAudit({ ...goodInput, url: `https://${host}/` }, net);
  assert.equal(r.ok, false);
  assert.equal(r.score, undefined);
  assert.match(r.error, /did not show us its real homepage/);
});

test('pages marked noindex are not read: search and AI tools skip them, so the check does too', async () => {
  const net = fakeInternet();
  const base = net.fetch;
  net.fetch = async (url, init) => {
    const u = new URL(url);
    const r = await base(url, init);
    if (u.pathname === '/team/') return new Response(await r.text(), { status: 200, headers: { 'content-type': 'text/html', 'x-robots-tag': 'noindex' } });
    if (u.pathname === '/faq/') return new Response((await r.text()).replace('<head>', '<head><meta name="robots" content="noindex, nofollow">'), { status: 200, headers: { 'content-type': 'text/html' } });
    return r;
  };
  const r = await runAudit(goodInput, net);
  assert.ok(r.ok, r.error);
  assert.ok(net.calls.some((c) => c.url.includes('/team/')), 'the team page was fetched');
  assert.ok(!r.pagesChecked.some((p) => /\/(team|faq)\/$/.test(p)), `noindex pages left out: ${r.pagesChecked.join(', ')}`);
});
