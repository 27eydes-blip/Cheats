// A fake internet with two small business sites: one done right, one with the usual problems.

export const GOOD_HOST = 'acmeplumbing.example.com';
export const BAD_HOST = 'badplumb.example.com';

const goodLd = {
  '@context': 'https://schema.org',
  '@graph': [
    {
      '@type': 'Plumber', name: 'Acme Plumbing', url: `https://${GOOD_HOST}/`, telephone: '(918) 555-0142', image: `https://${GOOD_HOST}/logo.png`, logo: `https://${GOOD_HOST}/logo.png`,
      priceRange: '$$', address: { '@type': 'PostalAddress', streetAddress: '1200 Main Street', addressLocality: 'Tulsa', addressRegion: 'OK', postalCode: '74103' },
      geo: { '@type': 'GeoCoordinates', latitude: 36.15, longitude: -95.99 }, openingHours: 'Mo-Fr 07:00-18:00',
      sameAs: ['https://www.facebook.com/acmeplumbing', 'https://www.yelp.com/biz/acme-plumbing-tulsa', 'https://www.bbb.org/acme'],
      aggregateRating: { '@type': 'AggregateRating', ratingValue: 4.8, reviewCount: 212 },
      hasOfferCatalog: { '@type': 'OfferCatalog', name: 'Plumbing services', itemListElement: [{ '@type': 'Offer', itemOffered: { '@type': 'Service', name: 'Drain cleaning' } }] },
    },
  ],
};

const faqLd = {
  '@context': 'https://schema.org', '@type': 'FAQPage',
  mainEntity: ['How much does drain cleaning cost in Tulsa?', 'Do you offer same-day service?', 'Are you licensed and insured?', 'What areas do you serve?', 'Do you charge for estimates?']
    .map((q) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: 'Yes. Here is a specific answer with $129 and 2 hours.' } })),
};

const footer = `<footer><p>Acme Plumbing · 1200 Main St., Tulsa, OK 74103 · <a href="tel:+19185550142">(918) 555-0142</a> · <a href="mailto:hi@acme.example">hi@acme.example</a></p>
<p><a href="https://www.facebook.com/acmeplumbing">Facebook</a> <a href="https://www.yelp.com/biz/acme-plumbing-tulsa">Yelp</a> <a href="https://maps.app.goo.gl/abc">Google</a></p>
<p>Licensed and insured. License # PL-204811. Family owned since 2009.</p></footer>`;

const page = (title, body, extraHead = '') => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title><meta name="description" content="Acme Plumbing is a licensed plumber in Tulsa, OK. Same-day drain cleaning, water heaters and repairs since 2009. Call (918) 555-0142.">
<script type="application/ld+json">${JSON.stringify(goodLd)}</script>${extraHead}</head><body>
<nav><a href="/">Home</a> <a href="/services/drain-cleaning/">Drain cleaning</a> <a href="/services/water-heaters/">Water heaters</a> <a href="/services/leak-repair/">Leak repair</a>
<a href="/about/">About</a> <a href="/team/">Our team</a> <a href="/faq/">FAQ</a> <a href="/service-areas/broken-arrow/">Broken Arrow</a> <a href="/contact/">Contact</a></nav>
<main>${body}</main>${footer}</body></html>`;

const lorem = 'We clear kitchen, bathroom and main sewer lines, replace tank and tankless water heaters, and fix leaks behind walls with minimal damage. '.repeat(8);

export const GOOD_PAGES = {
  '/': page('Plumber in Tulsa, OK | Acme Plumbing', `<h1>Acme Plumbing: licensed plumber in Tulsa, OK</h1>
<p>Acme Plumbing is a licensed plumber serving Tulsa and Broken Arrow since 2009, with same-day drain cleaning from $129 and over 4,000 jobs done.</p>
<p>${lorem}</p><h2>How much does a plumber cost in Tulsa?</h2><p>Most repairs cost $150 to $450. We quote before we start. Open 7am to 6pm, 24/7 emergency line, 1-year warranty on labor.</p><form action="/contact"><input name="n"></form>`),
  '/services/drain-cleaning/': page('Drain cleaning in Tulsa | Acme Plumbing', '<h1>Drain cleaning</h1><p>Same-day drain cleaning in Tulsa from $129, typically done within 2 hours.</p>'),
  '/services/water-heaters/': page('Water heaters | Acme Plumbing', '<h1>Water heater installation</h1><p>Tank and tankless water heaters installed in one day with a 6-year warranty.</p>'),
  '/services/leak-repair/': page('Leak repair | Acme Plumbing', '<h1>Leak repair</h1><p>We find hidden leaks with thermal cameras and fix them with minimal drywall work.</p>'),
  '/about/': page('About | Acme Plumbing', '<h1>About Acme Plumbing</h1><p>Founded in 2009 by owner Dana Reyes, a master plumber. Licensed, bonded and insured.</p>'),
  '/team/': page('Team | Acme Plumbing', '<h1>Meet our team</h1><p>Our technicians are NATE certified with 10+ years each.</p>'),
  '/faq/': page('FAQ | Acme Plumbing', '<h1>Plumbing questions</h1><h2>Do you offer same-day service?</h2><p>Yes, for calls before 2pm.</p><h2>Are you licensed and insured?</h2><p>Yes, license # PL-204811.</p><h2>What areas do you serve?</h2><p>Tulsa, Broken Arrow, Jenks, Owasso and Bixby.</p><h2>Do you charge for estimates?</h2><p>No, estimates are free.</p>', `<script type="application/ld+json">${JSON.stringify(faqLd)}</script>`),
  '/service-areas/broken-arrow/': page('Plumber in Broken Arrow | Acme Plumbing', '<h1>Plumber in Broken Arrow, OK</h1><p>We serve Broken Arrow from our Tulsa shop, 20 minutes away.</p>'),
  '/contact/': page('Contact | Acme Plumbing', '<h1>Contact us</h1><p>Call (918) 555-0142, 7am to 6pm.</p>'),
};

export const GOOD_ROBOTS = `User-agent: *\nDisallow: /wp-admin/\nAllow: /wp-admin/admin-ajax.php\n\nSitemap: https://${GOOD_HOST}/sitemap.xml\n`;
export const GOOD_SITEMAP = `<?xml version="1.0"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${Object.keys(GOOD_PAGES).map((p) => `<url><loc>https://${GOOD_HOST}${p}</loc></url>`).join('')}</urlset>`;

export const BAD_HOME = `<!doctype html><html><head><title>Welcome</title>
<script type="application/ld+json">{ "@context": "https://schema.org", "@type": "LocalBusiness", "name": "Bad Plumb", }</script></head>
<body><div id="app"></div><h1>Welcome to our website</h1><p>We provide top-notch, world-class, best in class service that is second to none.</p>
<p>Call 918-555-0100 or 918-555-0199 today!</p><footer>Copyright Bad Plumb Co</footer></body></html>`;
export const BAD_ROBOTS = 'User-agent: GPTBot\nDisallow: /\n\nUser-agent: PerplexityBot\nDisallow: /\n\nUser-agent: *\nAllow: /\n';

export function fakeInternet({ goodDelay = 0 } = {}) {
  const calls = [];
  const html = (body, status = 200) => new Response(body, { status, headers: { 'content-type': 'text/html; charset=utf-8' } });
  return {
    calls,
    resolve: async (h) => {
      if (h === GOOD_HOST || h === BAD_HOST || h === 'www.' + GOOD_HOST) return ['93.184.215.14'];
      if (h === 'private.example.com') return ['10.1.2.3'];
      throw new Error('NXDOMAIN');
    },
    fetch: async (url, init = {}) => {
      calls.push({ url, ua: init.headers?.['user-agent'] });
      const u = new URL(url);
      if (goodDelay) await new Promise((r) => setTimeout(r, goodDelay));
      if (u.hostname === GOOD_HOST) {
        if (u.protocol === 'http:') return new Response('', { status: 301, headers: { location: `https://${GOOD_HOST}${u.pathname}` } });
        if (u.pathname === '/robots.txt') return new Response(GOOD_ROBOTS, { headers: { 'content-type': 'text/plain' } });
        if (u.pathname === '/sitemap.xml') return new Response(GOOD_SITEMAP, { headers: { 'content-type': 'application/xml' } });
        if (GOOD_PAGES[u.pathname]) return html(GOOD_PAGES[u.pathname]);
        return html('<h1>Not found</h1>', 404);
      }
      if (u.hostname === BAD_HOST) {
        if (/GPTBot|PerplexityBot/.test(init.headers?.['user-agent'] || '')) return html('blocked', 403);
        if (u.pathname === '/robots.txt') return new Response(BAD_ROBOTS, { headers: { 'content-type': 'text/plain' } });
        if (u.pathname === '/') return html(BAD_HOME);
        return html('nope', 404);
      }
      throw new TypeError('fetch failed');
    },
  };
}
