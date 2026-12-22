// EXAMPLE ONLY: the website of a made-up business ("Example Heating & Cooling", Lansing, MI) at four
// stages, from a weak start to a strong finish. scripts/example-shots.mjs feeds each stage to the real
// audit engine and takes the pictures shown in the home page's "What you see" section, so the reports in
// those pictures are what the check really makes for a site like this. Nothing here is a real business:
// the name says "Example", the address is example.com and the phone numbers are 555-01xx.
// (Dec 21 2026 gaps review: the example used to carry our own name with sample numbers.)
import { runAudit } from '../src/audit/index.js';

export const NAME = 'Example Heating & Cooling';
export const HOST = 'example.com';
export const CITY = 'Lansing', STATE = 'MI', NICHE = 'HVAC';
export const PHONE = '(517) 555-0186';
export const INPUT = { name: NAME, city: CITY, state: STATE, industry: NICHE, url: HOST };

const site = `https://${HOST}`;
const TEL = '+15175550186';
const OLD_PHONE = '(517) 555-0143'; // the out-of-date number the site showed before the fixes
const PROFILES = [['https://www.facebook.com/example', 'Facebook'], ['https://www.yelp.com/biz/example', 'Yelp'], ['https://www.bbb.org/us/mi/lansing/profile/example', 'BBB'], ['https://maps.google.com/?cid=0', 'Google']];
const TOWNS = ['Lansing', 'East Lansing', 'Okemos', 'DeWitt', 'Holt'];
const has = (s, k) => s.fixes.includes(k);
const esc = (t) => t.replace(/&/g, '&amp;');
const filler = 'Your comfort is our number one priority. We take pride in quality work and great customer care, and we treat every home like our own. ';
const opener = 'We are an HVAC company and your comfort is our number one priority. We offer top-notch heating and cooling at great prices.';

function build(s) {
  const ld = has(s, 'schema')
    ? { '@context': 'https://schema.org', '@type': 'HVACBusiness', name: NAME, url: site + '/', telephone: PHONE, logo: site + '/logo.png', image: site + '/van.jpg',
        address: { '@type': 'PostalAddress', addressLocality: CITY, addressRegion: STATE, addressCountry: 'US' },
        areaServed: TOWNS, openingHours: 'Mo-Fr 07:00-18:00', foundingDate: '2009', ...(has(s, 'profiles') ? { sameAs: PROFILES.map(([u]) => u) } : {}) }
    : null;
  const faqs = [
    ['How fast can you get to my house?', 'Most Lansing area calls get a technician the same day. In winter two trucks stay on call until 10 pm for homes with no heat.'],
    ['How much does a furnace repair cost?', 'Most furnace repairs cost $150 to $450. You get the price in writing before any work starts, and the $89 visit fee comes off the bill if you go ahead.'],
    ['Do you install new air conditioners?', 'Yes. A new central air conditioner usually takes one day to install, and every install comes with a 10-year parts warranty.'],
    ['Which towns do you cover?', `${TOWNS.slice(0, -1).join(', ')} and ${TOWNS.at(-1)}.`],
  ];
  const faqLd = { '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: faqs.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })) };
  const reviewLd = { '@context': 'https://schema.org', '@type': 'Review', itemReviewed: { '@type': 'HVACBusiness', name: NAME }, author: { '@type': 'Person', name: 'Example customer' }, datePublished: '2026-11-20', reviewRating: { '@type': 'Rating', ratingValue: 5 }, reviewBody: 'The furnace stopped on a Sunday night and it was running again by 9 am on Monday. Fair price, and everything was explained.' };
  const svc = has(s, 'services')
    ? [['/services/furnace-repair/', 'Furnace repair'], ['/services/furnace-installation/', 'Furnace installation'], ['/services/ac-repair/', 'AC repair'], ['/services/ac-installation/', 'AC installation'], ['/services/ductwork/', 'Ductwork'], ['/services/maintenance-plans/', 'Maintenance plans']]
    : [];
  const areas = has(s, 'services') ? [['/areas/lansing/', 'Lansing'], ['/areas/east-lansing/', 'East Lansing'], ['/areas/okemos/', 'Okemos']] : [];
  const nav = `<nav><a href="/">Home</a> ${svc.map(([p, t]) => `<a href="${p}">${t}</a>`).join(' ')} ${areas.map(([p, t]) => `<a href="${p}">${t}</a>`).join(' ')} ${has(s, 'about') ? '<a href="/about/">About us</a>' : ''} <a href="/contact/">Contact</a></nav>`;
  const footer = `<footer><p>${esc(NAME)} · ${CITY}, ${STATE} · ${has(s, 'nap') ? `<a href="tel:${TEL}">${PHONE}</a>` : OLD_PHONE}</p>${has(s, 'profiles') ? `<p>${PROFILES.map(([u, t]) => `<a href="${u}">${t}</a>`).join(' · ')}</p>` : ''}<p>© 2026 ${esc(NAME)}</p></footer>`;
  const page = (title, body, desc = '', extra = []) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>${desc ? `<meta name="description" content="${esc(desc)}">` : ''}
${[ld, ...extra].filter(Boolean).map((x) => `<script type="application/ld+json">${JSON.stringify(x)}</script>`).join('')}</head><body>${nav}<main>${body}</main>${footer}</body></html>`;
  const faqHtml = `<h2>Questions Lansing homeowners ask us</h2>${faqs.map(([q, a]) => `<h3>${q}</h3><p>${a}</p>`).join('')}`;
  const P = {};
  P['/'] = has(s, 'content')
    ? page(`HVAC Repair and Installation in ${CITY}, ${STATE} | ${NAME}`, `<h1>Furnace and AC repair in ${CITY}, ${STATE}</h1>
<p>${esc(NAME)} is an HVAC company in ${CITY}, ${STATE} that repairs and installs furnaces and air conditioners, serving homes in ${TOWNS.slice(0, -1).join(', ')} and ${TOWNS.at(-1)}.</p>
<h2>Why homeowners call us</h2><ul><li>In business since 2009, with more than 6,000 jobs done in the Lansing area</li><li>Same-day visits on most calls, open 7 am to 6 pm Monday to Friday</li><li>Prices in writing before work starts: most furnace repairs cost $150 to $450</li><li>A 10-year parts warranty on every new furnace and air conditioner</li><li>Licensed and insured in Michigan, with NATE certified technicians</li></ul>
<h2>What we do</h2><p>We repair and replace gas furnaces, heat pumps and central air conditioners, clean and seal ductwork, and run a maintenance plan with two tune-ups a year. Our technicians carry the parts for the most common repairs on the truck, so most jobs are finished on the first visit. We work on every major brand.</p>
<p>Before any work starts you get the price in writing. If something can wait, we say so. If a repair would cost more than half the price of a new unit, we tell you that too, and you decide.</p>
<h2>How a visit works</h2><p>Call or send the form and we give you a two-hour arrival window. The technician finds the fault, shows you what failed and writes down the price. Once you agree, the repair is done on the spot when the part is on the truck, or the next morning when it has to be ordered. You pay when the heat or the cooling is back on, and you get a written record of what was done for your files.</p>
<p>Maintenance plan members get a furnace tune-up every fall and an air conditioner tune-up every spring, a reminder when each one is due, and a place at the front of the line on the coldest and hottest days of the year.</p>
<h2>Where we work</h2><p>Our shop is in ${CITY}, and our trucks cover ${TOWNS.slice(0, -1).join(', ')} and ${TOWNS.at(-1)}. Most homes in those towns are less than 20 minutes from the shop, which is how we keep same-day visits on most calls, including the first cold week of the fall when every furnace in town is switched on at once.</p>
${faqHtml}<p><a href="/contact/">Book a visit</a> or call ${PHONE}.</p>`, `Furnace and AC repair and installation in ${CITY}, ${STATE}. Same-day visits, prices in writing, in business since 2009.`, [faqLd, ...(has(s, 'review') ? [reviewLd] : [])])
    : page('Home', `<h1>Welcome!</h1><p>${opener}</p><p>${filler.repeat(2)}</p><p><a href="/contact/">Contact us today!</a></p>`);
  for (const [p, t] of svc) P[p] = page(`${t} in ${CITY}, ${STATE} | ${NAME}`, `<h1>${t} in ${CITY}, ${STATE}</h1><p>${t} for homes in ${TOWNS.slice(0, 3).join(', ')} and nearby towns, from the HVAC technicians at ${esc(NAME)}. Most jobs take one visit, and you get the price in writing before we start.</p><h2>Typical cost</h2><p>The price depends on the equipment and the size of the home. We look at the job first and quote it in writing, with no charge for the quote on new installs.</p><h2>How it works</h2><p>Book a visit, get a two-hour arrival window, and a technician does the work and shows you what was done.</p>`, `${t} in ${CITY}, ${STATE} from ${NAME}.`, [{ '@context': 'https://schema.org', '@type': 'Service', serviceType: t, provider: { '@type': 'HVACBusiness', name: NAME }, areaServed: `${CITY}, ${STATE}` }]);
  for (const [p, t] of areas) P[p] = page(`HVAC service in ${t}, ${STATE} | ${NAME}`, `<h1>Furnace and AC service in ${t}, ${STATE}</h1><p>We have worked in ${t} homes since 2009. Our trucks are about 15 minutes away, and most ${t} calls get a technician the same day.</p><p>Common jobs in ${t}: furnace tune-ups before winter, AC repairs on older units, and new high-efficiency furnaces.</p>`, `Furnace and AC service in ${t}, ${STATE}.`);
  if (has(s, 'about')) P['/about/'] = page(`About us | ${NAME}`, `<h1>About ${esc(NAME)}</h1><p>${esc(NAME)} is a family-owned HVAC company that has worked in the Lansing area since 2009. We are licensed and insured in Michigan, and our technicians are NATE certified.</p><h2>Who you will meet</h2><p>Alex Example, the owner, has 22 years in the trade and still runs service calls. Sam Example books every visit and answers the phone.</p>`, `About ${NAME}.`, [{ '@context': 'https://schema.org', '@type': 'Person', name: 'Alex Example', jobTitle: 'Owner', worksFor: { '@type': 'HVACBusiness', name: NAME } }]);
  P['/contact/'] = page(`Contact | ${NAME}`, `<h1>Contact us</h1><p>${has(s, 'nap') ? `Call <a href="tel:${TEL}">${PHONE}</a> or send the form below.` : 'Send the form below.'}</p><form action="/contact/"><input name="name"><input name="phone"><textarea name="message"></textarea></form>`);
  const robots = has(s, 'robots') ? `User-agent: *\nAllow: /\n\nSitemap: ${site}/sitemap.xml\n` : 'User-agent: GPTBot\nDisallow: /\n\nUser-agent: ClaudeBot\nDisallow: /\n\nUser-agent: PerplexityBot\nDisallow: /\n\nUser-agent: *\nDisallow:\n';
  const sitemap = `<?xml version="1.0"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${Object.keys(P).map((p) => `<url><loc>${site}${p}</loc></url>`).join('')}</urlset>`;
  return { P, robots, sitemap: has(s, 'robots') ? sitemap : null };
}

// One stage through the real audit engine. Google's answers (the listing and PageSpeed) are stand-ins,
// because a made-up business has neither; everything else is read from the made-up pages above.
export async function auditStage(s) {
  const { P, robots, sitemap } = build(s);
  const PLACES = has(s, 'gbp') ? { places: [{ displayName: { text: NAME }, formattedAddress: `${CITY}, ${STATE}, USA`, nationalPhoneNumber: PHONE, rating: s.rating, userRatingCount: s.reviews, websiteUri: site + '/', googleMapsUri: 'https://maps.google.com/?cid=0' }] } : { places: [] };
  const PSI = { lighthouseResult: { categories: { performance: { score: s.psi / 100 } }, audits: { 'largest-contentful-paint': { numericValue: s.lcp } } } };
  const html = (body, status = 200) => new Response(body, { status, headers: { 'content-type': 'text/html; charset=utf-8' } });
  const deps = {
    env: { GOOGLE_PLACES_API_KEY: 'sample', PAGESPEED_API_KEY: 'sample' },
    resolve: async (h) => { if (h === HOST) return ['93.184.215.14']; throw new Error('NXDOMAIN'); },
    fetch: async (url) => {
      const u = new URL(typeof url === 'string' ? url : url.url);
      if (u.hostname === 'places.googleapis.com') return Response.json(PLACES);
      if (u.hostname === 'www.googleapis.com') return Response.json(PSI);
      if (u.hostname !== HOST) throw new TypeError('fetch failed');
      if (u.protocol === 'http:') return new Response('', { status: 301, headers: { location: `${site}${u.pathname}` } });
      if (u.pathname === '/robots.txt') return new Response(robots, { headers: { 'content-type': 'text/plain' } });
      if (u.pathname === '/sitemap.xml') return sitemap ? new Response(sitemap, { headers: { 'content-type': 'application/xml' } }) : html('<h1>Not found</h1>', 404);
      if (u.pathname === '/' && s.slow) await new Promise((r) => setTimeout(r, s.slow));
      if (P[u.pathname]) return html(P[u.pathname]);
      return html('<h1>Page not found</h1>', 404);
    },
  };
  const r = await runAudit(INPUT, deps);
  if (!r.ok) throw new Error(JSON.stringify(r));
  return r;
}

// what was fixed by each check, and the stand-in Google numbers for that month
const ALL = ['robots', 'nap', 'schema', 'gbp', 'profiles', 'content', 'services', 'about', 'review'];
export const STAGES = [
  { date: '2026-09-10T15:00:00Z', fixes: [], psi: 41, lcp: 5600, rating: 0, reviews: 0, slow: 1300 },
  { date: '2026-10-14T15:00:00Z', fixes: ['robots', 'nap', 'schema', 'gbp'], psi: 63, lcp: 3900, rating: 5, reviews: 4 },
  { date: '2026-11-13T15:00:00Z', fixes: ['robots', 'nap', 'schema', 'gbp', 'profiles', 'content'], psi: 82, lcp: 2700, rating: 4.9, reviews: 9 },
  { date: '2026-12-12T15:00:00Z', fixes: ALL, psi: 97, lcp: 1500, rating: 4.8, reviews: 31 },
];

// `node scripts/example-site.mjs` prints each stage's score; add `v` to list what is not passing
if (import.meta.url === `file://${process.argv[1]}`) {
  for (const s of STAGES) {
    const r = await auditStage(s);
    const c = { pass: 0, warn: 0, fail: 0, skip: 0 };
    for (const f of r.findings) c[f.status]++;
    console.log(s.date.slice(0, 10), 'score', r.score, JSON.stringify(c));
    if (process.argv[2] === 'v') for (const f of r.findings) if (f.status !== 'pass') console.log('  ', f.status, f.id, f.found.slice(0, 140));
  }
}
