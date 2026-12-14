// Cases taken from real sites where the free check used to report things that were not true.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runAudit, scopeOf } from '../src/audit/index.js';
import { exampleLine } from '../src/audit/checks.js';
import { specifics } from '../src/audit/extract.js';
import { jsonLd } from '../src/audit/html.js';

const byId = (r) => Object.fromEntries(r.findings.map((f) => [f.id, f]));

// a tiny fake internet for one host: { '/path/': html }
function site(host, pages, { robots = 'User-agent: *\nAllow: /\n', sitemap = null } = {}) {
  const calls = [];
  return {
    calls,
    resolve: async (h) => { if (h === host) return ['93.184.215.14']; throw new Error('NXDOMAIN'); },
    fetch: async (url) => {
      const u = new URL(url);
      calls.push(u.pathname);
      if (u.protocol === 'http:') return new Response('', { status: 301, headers: { location: `https://${host}${u.pathname}` } });
      if (u.pathname === '/robots.txt') return new Response(robots, { headers: { 'content-type': 'text/plain' } });
      if (u.pathname === '/sitemap.xml' && sitemap) return new Response(sitemap, { headers: { 'content-type': 'application/xml' } });
      const key = u.pathname.endsWith('/') ? u.pathname : u.pathname + '/';
      if (pages[key]) return new Response(pages[key], { headers: { 'content-type': 'text/html' } });
      return new Response('<title>Not found</title><h1>Not found</h1>', { status: 404, headers: { 'content-type': 'text/html' } });
    },
  };
}
const page = (title, body, head = '') => `<!doctype html><html><head><title>${title}</title><meta name="viewport" content="width=device-width, initial-scale=1">${head}</head><body>${body}</body></html>`;
const ld = (o) => `<script type="application/ld+json">${typeof o === 'string' ? o : JSON.stringify(o)}</script>`;

test('a multi-location practice: reads contact and location pages, so phones and addresses are found', async () => {
  const host = 'smiles.example.com';
  const nav = `<nav>${['general-dentistry', 'cosmetic-dentistry', 'restorative-dentistry', 'dental-implants', 'teeth-whitening', 'root-canals', 'extractions', 'checkups']
    .map((s) => `<a href="/services/${s}/">${s}</a>`).join(' ')} <a href="/about-us/">About</a> <a href="/locations/">Locations</a> <a href="/request-appointment/">Request an appointment</a> <a href="/faq/">FAQ</a> <a href="/our-team/">Our team</a> <a href="/reviews/">Reviews</a></nav>`;
  const lorem = 'We care for patients of all ages with cleanings, fillings, crowns and implants. '.repeat(30);
  const pages = {
    '/': page('Dentists in Tulsa and Broken Arrow | Smiles Dental', `${nav}<main><h1>Family dentistry in Oklahoma</h1><p>${lorem}</p></main><footer>Smiles Dental</footer>`),
    '/about-us/': page('About | Smiles Dental', `${nav}<h1>About</h1><p>Founded in 2001 by Dr. Lee.</p>`),
    '/locations/': page('Locations | Smiles Dental', `${nav}<a href="/locations/south-tulsa/">South Tulsa</a> <a href="/locations/broken-arrow/">Broken Arrow</a>`),
    '/locations/south-tulsa/': page('South Tulsa | Smiles Dental', `${nav}<h1>South Tulsa office</h1><p>8100 S Yale Ave, Tulsa, OK 74136. Call <a href="tel:9185550111">(918) 555-0111</a>.</p>`),
    '/locations/broken-arrow/': page('Broken Arrow | Smiles Dental', `${nav}<h1>Broken Arrow office</h1><p>2100 W Kenosha St, Broken Arrow, OK 74012. Call <a href="tel:9185550122">(918) 555-0122</a>.</p>`),
    '/faq/': page('FAQ', `${nav}<h2>Do you take insurance?</h2>`), '/our-team/': page('Team', `${nav}<h1>Our team</h1>`), '/reviews/': page('Reviews', `${nav}<h1>Reviews</h1>`),
    '/request-appointment/': page('Request an appointment', `${nav}<form action="/x"><input type="email" name="e"><textarea></textarea></form>`),
  };
  for (const s of ['general-dentistry', 'cosmetic-dentistry', 'restorative-dentistry', 'dental-implants', 'teeth-whitening', 'root-canals', 'extractions', 'checkups']) pages[`/services/${s}/`] = page(s, `${nav}<h1>${s}</h1>`);
  const sitemap = `<urlset>${Object.keys(pages).map((p) => `<url><loc>https://${host}${p}</loc></url>`).join('')}</urlset>`;
  const net = site(host, pages, { sitemap });
  const r = await runAudit({ name: 'Smiles Dental', city: 'Tulsa', state: 'OK', industry: 'dentist', url: `https://${host}/` }, net);
  assert.ok(r.ok, r.error);
  const read = r.pagesChecked.map((u) => new URL(u).pathname);
  for (const p of ['/request-appointment/', '/about-us/']) assert.ok(read.includes(p), `reads ${p}: ${read}`);
  assert.ok(read.some((p) => /^\/locations\/[^/]+\/$/.test(p)), `reads one location's own page, not only the list: ${read}`);
  assert.ok(read.filter((p) => p.startsWith('/services/')).length <= 3, 'does not spend every page on services');
  const f = byId(r);
  assert.notEqual(f['nap-phone'].status, 'fail', f['nap-phone'].found);
  assert.notEqual(f['nap-address'].status, 'fail', f['nap-address'].found);
  assert.notEqual(f['trust-contact'].status, 'fail', f['trust-contact'].found);
});

test('a franchise location at brand.com/detroit/ is checked on its own pages, not every other location', async () => {
  const host = 'brand.example.com';
  const loc = (city, phone) => page(`Plumber in ${city} | Brand Plumbing of ${city}`, `<a href="/${city}/about-us/">About</a> <a href="/${city}/contact/">Contact</a> <a href="/${city}/drain-cleaning/">Drain cleaning</a>
    <h1>${city} plumber</h1><p>Brand Plumbing of ${city} is a licensed plumber in ${city}. Call <a href="tel:${phone}">${phone}</a>.</p>`);
  const pages = {
    '/': page('Brand Plumbing', '<a href="/detroit/">Detroit</a> <a href="/yakima/">Yakima</a><h1>Find a location</h1>'),
    '/detroit/': loc('detroit', '313-555-0100'), '/detroit/about-us/': loc('detroit', '313-555-0100'), '/detroit/contact/': loc('detroit', '313-555-0100'), '/detroit/drain-cleaning/': loc('detroit', '313-555-0100'),
    '/yakima/': loc('yakima', '509-555-0100'), '/yakima/contact/': loc('yakima', '509-555-0100'), '/about/contact-us/': page('Contact', '<p>Corporate line 888-555-0100</p>'),
  };
  const sitemap = `<urlset>${Object.keys(pages).map((p) => `<url><loc>https://${host}${p}</loc></url>`).join('')}</urlset>`;
  const r = await runAudit({ name: 'Brand Plumbing of Detroit', city: 'Detroit', industry: 'plumber', url: `https://${host}/detroit/` }, site(host, pages, { sitemap }));
  assert.ok(r.ok, r.error);
  assert.ok(r.pagesChecked.every((u) => new URL(u).pathname.startsWith('/detroit/')), r.pagesChecked.join(' '));
  const f = byId(r);
  assert.equal(f['nap-phone'].status, 'pass', f['nap-phone'].found);
  assert.equal(scopeOf(new URL('https://x.example/detroit/index.html')), '/detroit/');
  assert.equal(scopeOf(new URL('https://x.example/')), '/');
});

test('a business block with a line break inside a text value is reported as broken, not as missing', async () => {
  const host = 'leaky.example.com';
  const broken = '{"@context":"https://schema.org","@type":"Plumber","name":"Leaky Pipes","telephone":"(918) 555-0142","description":"Line one\nline two","address":{"@type":"PostalAddress","streetAddress":"10 Main St","addressLocality":"Tulsa"}}';
  assert.equal(jsonLd(ld(broken))[0].repaired, true);
  const pages = {
    '/': page('Plumber in Tulsa | Leaky Pipes', '<h1>Leaky Pipes: plumber in Tulsa</h1><p>Leaky Pipes is a plumber in Tulsa. Call (918) 555-0142. 10 Main St, Tulsa, OK 74103.</p><a href="/drain-sewer/">Drain and sewer</a> <a href="/water-heaters/">Water heaters</a> <a href="/leak-detection/">Leak detection</a>',
      ld(broken) + ld({ '@context': 'https://schema.org', '@type': 'WebSite', name: 'Leaky Pipes' })),
    '/drain-sewer/': page('Drain', '<h1>Drain</h1>'), '/water-heaters/': page('Heaters', '<h1>Heaters</h1>'), '/leak-detection/': page('Leaks', '<h1>Leaks</h1>'),
  };
  const r = await runAudit({ name: 'Leaky Pipes', city: 'Tulsa', industry: 'plumber', url: `https://${host}/` }, site(host, pages));
  assert.ok(r.ok, r.error);
  const f = byId(r);
  assert.equal(f['schema-valid'].status, 'warn', f['schema-valid'].found);
  assert.match(f['schema-valid'].found, /on \/ has a syntax error/);
  assert.equal(f['schema-localbusiness'].status, 'warn');
  assert.match(f['schema-localbusiness'].found, /Found Plumber markup/);
  assert.equal(f['nap-schema-match'].status, 'pass', 'the facts in the block are still compared');
  assert.equal(f['content-service-pages'].status, 'pass', `top-level service pages count: ${f['content-service-pages'].found}`);
});

test('wording: licence numbers need a digit, example sentences read naturally', () => {
  assert.deepEqual(specifics('Licensed and insured, licensing done right'), []);
  assert.deepEqual(specifics('License # PL-204811'), ['license # pl-204811']);
  assert.equal(exampleLine({ name: 'Acme', city: 'Tulsa', industry: 'dentist' }), 'Acme is a dentist serving Tulsa and nearby towns.');
  assert.equal(exampleLine({ name: 'Acme', city: 'Tulsa', industry: 'HVAC' }), 'Acme is an HVAC company serving Tulsa and nearby towns.');
  assert.equal(exampleLine({ name: 'Acme', city: 'Tulsa', industry: 'landscaping services' }), 'Acme is a landscaping company serving Tulsa and nearby towns.');
});

test('Google Places lookups stop at the daily limit, so the free tier is never exceeded', async () => {
  const { placesAllowed } = await import('../src/audit/index.js');
  const { LIMITS } = await import('../src/config.js');
  const db = (n) => ({ prepare: () => ({ bind: () => ({ first: async () => ({ n }) }) }) });
  assert.equal(await placesAllowed({ DB: db(LIMITS.placesLookupsPerDay - 1) }), true);
  assert.equal(await placesAllowed({ DB: db(LIMITS.placesLookupsPerDay) }), false);
  assert.equal(await placesAllowed({ DB: { prepare: () => { throw new Error('down'); } } }), false);
  assert.ok(LIMITS.placesLookupsPerDay * 31 < 1000);
});
