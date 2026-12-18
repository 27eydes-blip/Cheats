// Builds the sample report shown at /sample-report.
//
// The business is MADE UP. Its website below is fake and lives only in this file, on an
// example.com address (reserved, so it can never be a real business's site). The real audit
// engine (src/audit) reads that fake site, so the sample shows exactly what the free check
// finds and how the real report presents it. Google's two lookups (Places and PageSpeed) are
// answered with made-up numbers too.
//
// Run from visibility/:  node scripts/sample-report.mjs
// It writes src/sample-result.js. Run it again after changing the checks, then commit the file.

import { writeFileSync } from 'node:fs';
import { runAudit } from '../src/audit/index.js';

export const SAMPLE_HOST = 'brightwaterhvac.example.com';
export const SAMPLE_INPUT = { name: 'Brightwater Heating & Cooling', city: 'Lansing', state: 'MI', industry: 'HVAC', url: SAMPLE_HOST };
// a fixed date, so the file only changes when the checks change
const CHECKED_AT = '2026-12-15T15:00:00.000Z';

const site = `https://${SAMPLE_HOST}`;
// the kind of structured data a website builder adds by default: a type and a name, little else
const ld = { '@context': 'https://schema.org', '@type': 'LocalBusiness', name: 'Brightwater Heating & Cooling', url: site + '/', telephone: '(517) 555-0143' };
const nav = '<nav><a href="/">Home</a> <a href="/services/">Services</a> <a href="/services/furnace-repair/">Furnace repair</a> <a href="/services/ac-installation/">AC installation</a> <a href="/about/">About us</a> <a href="/contact/">Contact</a></nav>';
const footer = `<footer><p>Brightwater Heating &amp; Cooling · Lansing, MI · <a href="tel:+15175550186">(517) 555-0186</a></p>
<p><a href="https://www.facebook.com/brightwaterhvac">Facebook</a></p><p>© 2026 Brightwater Heating &amp; Cooling</p></footer>`;
const page = (title, body, desc = '') => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>${desc ? `<meta name="description" content="${desc}">` : ''}
<script type="application/ld+json">${JSON.stringify(ld)}</script></head><body>${nav}<main>${body}</main>${footer}</body></html>`;
const filler = 'Our technicians take pride in quality work and great customer service. We treat every home like our own and always clean up after the job. ';

const PAGES = {
  '/': page('Home | Brightwater Heating & Cooling', `<h1>Welcome to Brightwater</h1>
<p>Your comfort is our number one priority. We offer top quality heating and cooling services at great prices.</p>
<p>${filler.repeat(3)}</p><h2>Our services</h2><p>Furnace repair, AC installation, maintenance plans and more.</p>
<p><a href="/contact/">Contact us today</a> for a free estimate!</p>`, 'Brightwater Heating & Cooling. Quality heating and cooling services.'),
  '/services/': page('Services | Brightwater Heating & Cooling', `<h1>Services</h1><p>We do furnace repair, furnace installation, AC repair, AC installation, ductwork and maintenance plans.</p><p>${filler}</p>`),
  '/services/furnace-repair/': page('Furnace Repair | Brightwater Heating & Cooling', `<h1>Furnace repair</h1><p>Is your furnace not keeping up? Give us a call and we will get it running again.</p><p>${filler}</p>`),
  '/services/ac-installation/': page('AC Installation | Brightwater Heating & Cooling', `<h1>AC installation</h1><p>Beat the heat with a new air conditioner from Brightwater.</p><p>${filler}</p>`),
  '/about/': page('About Us | Brightwater Heating & Cooling', `<h1>About us</h1><p>Brightwater is a family owned company serving the Lansing area. We are licensed and insured.</p><p>${filler.repeat(2)}</p>`),
  '/contact/': page('Contact | Brightwater Heating & Cooling', '<h1>Contact us</h1><p>Call (517) 555-0186 or fill out the form below.</p><form action="/contact/"><input name="name"><input name="phone"><textarea name="message"></textarea></form>'),
};
// a leftover rule from an old security plugin: it shuts out ChatGPT's crawler
const ROBOTS = `User-agent: GPTBot\nDisallow: /\n\nUser-agent: *\nDisallow: /wp-admin/\n\nSitemap: ${site}/sitemap.xml\n`;
const SITEMAP = `<?xml version="1.0"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${Object.keys(PAGES).map((p) => `<url><loc>${site}${p}</loc></url>`).join('')}</urlset>`;
// made-up Google answers: a listing with good reviews (the site never mentions them) and a slow phone score
const PLACES = { places: [{ displayName: { text: 'Brightwater Heating & Cooling' }, formattedAddress: '2200 E Example Ave, Lansing, MI 48912, USA', nationalPhoneNumber: '(517) 555-0186', rating: 4.7, userRatingCount: 64, websiteUri: site + '/', googleMapsUri: 'https://maps.google.com/?cid=0' }] };
const PSI = { lighthouseResult: { categories: { performance: { score: 0.46 } }, audits: { 'largest-contentful-paint': { numericValue: 5200 } } } };

const html = (body, status = 200) => new Response(body, { status, headers: { 'content-type': 'text/html; charset=utf-8' } });
export const sampleDeps = {
  env: { GOOGLE_PLACES_API_KEY: 'sample', PAGESPEED_API_KEY: 'sample' },
  resolve: async (h) => { if (h === SAMPLE_HOST) return ['93.184.215.14']; throw new Error('NXDOMAIN'); },
  fetch: async (url) => {
    const u = new URL(typeof url === 'string' ? url : url.url);
    if (u.hostname === 'places.googleapis.com') return Response.json(PLACES);
    if (u.hostname === 'www.googleapis.com') return Response.json(PSI);
    if (u.hostname !== SAMPLE_HOST) throw new TypeError('fetch failed');
    if (u.protocol === 'http:') return new Response('', { status: 301, headers: { location: `${site}${u.pathname}` } });
    if (u.pathname === '/robots.txt') return new Response(ROBOTS, { headers: { 'content-type': 'text/plain' } });
    if (u.pathname === '/sitemap.xml') return new Response(SITEMAP, { headers: { 'content-type': 'application/xml' } });
    // the homepage answers in about half a second, like a typical small-business host
    if (u.pathname === '/') await new Promise((r) => setTimeout(r, 480));
    if (PAGES[u.pathname]) return html(PAGES[u.pathname]);
    return html('<h1>Page not found</h1>', 404);
  },
};

export async function buildSampleResult() {
  const r = await runAudit(SAMPLE_INPUT, sampleDeps);
  if (!r.ok) throw new Error('sample audit failed: ' + JSON.stringify(r));
  r.checkedAt = CHECKED_AT;
  return r;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const r = await buildSampleResult();
  const out = `// Made by scripts/sample-report.mjs: do not edit by hand. Run that script again instead.
// The report at /sample-report. The business is MADE UP; the real audit engine read a fake website.
export default ${JSON.stringify(r, null, 1)};
`;
  writeFileSync(new URL('../src/sample-result.js', import.meta.url), out);
  const c = { pass: 0, warn: 0, fail: 0, skip: 0 };
  for (const f of r.findings) c[f.status]++;
  console.log(`score ${r.score}`, c, r.pagesChecked.length, 'pages');
  for (const f of r.findings) console.log(f.status.padEnd(5), f.id.padEnd(22), f.found.slice(0, 110));
}
