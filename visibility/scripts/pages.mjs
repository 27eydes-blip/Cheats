// Writes the About page and the service pages (public/about/, public/services/) from the text below.
// Run `node scripts/pages.mjs`, then `npm run build` (which puts the current CSS link in each page).
// Rules for this text: say only what is true, never promise rankings or AI mentions, no prices here
// (prices live in src/config.js and show on the home page), and keep each page's FAQ markup equal
// to its visible questions (the generator does that for you). The one exception is the New Year rate
// note at the top of every page (PROMO_NOTE): built from src/config.js, and removed by the Worker
// (src/worker.js) once the rate ends.

import { writeFileSync, mkdirSync, readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { NEW_YEAR_RATE, PACKAGES } from '../src/config.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SITE = 'https://gleydemarketing.com';
const ORG = `${SITE}/#org`;

export const CITY = 'East Lansing';
// New Year rate note (Tristan, 2026-12-21: show the Jan 31 deadline everywhere). data-promo: gone after the end.
const NY_FROM = Math.min(...PACKAGES.map((p) => NEW_YEAR_RATE.monthly[p.id]).filter(Number.isFinite));
export const PROMO_NOTE = `<p class="promo-note" data-promo><b>${NEW_YEAR_RATE.name}:</b> sign by ${NEW_YEAR_RATE.endsLabel} and pay from $${NY_FROM.toLocaleString('en-US')} a month, kept for as long as you stay. <a href="/#plans">See the plans</a></p>`;
// our official profiles: shown in every footer and in the home page markup (sameAs)
export const PROFILES = [
  ['YouTube', 'https://www.youtube.com/@gleydemarketing'],
  ['X', 'https://x.com/gleydemarketing'],
  ['Instagram', 'https://www.instagram.com/gleydemarketing/'],
];

export const BASED = 'Based in East Lansing, Michigan. We work with local businesses across the United States, online.';

export const SERVICES = [
  {
    slug: 'ai-visibility-check',
    name: 'Free AI Visibility Check',
    short: 'Free AI Visibility Check',
    type: 'Website audit for AI search',
    title: 'Free AI Visibility Check for local businesses',
    lead: 'The AI Visibility Check is a free, automated audit of a local business website. It reads your pages the way search and AI crawlers do, runs 32 checks, and gives you a score out of 100 with a plain-English list of what to fix.',
    body: [
      'You enter your business name, city, industry and website. In about a minute our server reads your homepage and up to a few more pages: your about, contact, service and location pages. Nothing is installed on your site and you do not need to give us a password.',
      'The 32 checks fall into five groups: whether crawlers can reach your site (robots.txt, sitemap, HTTPS, speed), structured data (LocalBusiness, Service, FAQ and review markup), content (answer-first openings, one page per service, real questions answered), business info consistency (one name, address and phone everywhere, matching your Google Business Profile) and trust signals (about page, named people, reviews, profile links).',
      'Every result says what we found on your site, why it matters and how to fix it. When a check cannot run, the report says so instead of guessing.',
    ],
    faq: [
      ['Does the check cost anything?', 'No. The check is free and there is no obligation. If you tick the box to be contacted, our team may call or email you once to offer a 15-minute walkthrough of your results.'],
      ['Does a high score mean AI tools will recommend me?', 'No. The score measures how ready your website is to be read and trusted. AI answers also depend on your reviews, your competitors and the question asked, so nobody can promise a mention.'],
      ['What happens after the check?', 'You get a report link you can keep and share. If you want help, book a free 15-minute walkthrough and our team goes through the report with you.'],
    ],
    plans: 'Free for everyone. Every plan starts with a full audit reviewed by a person.',
  },
  {
    slug: 'website-content',
    name: 'Website content for AI search',
    short: 'Website content',
    type: 'Website content writing and fixes',
    title: 'Website content that answers your customers',
    lead: 'We write and fix the pages on your website so search engines and AI assistants can read them, understand what you do and where, and quote you. A person on our team checks and approves every page before it goes live.',
    body: [
      'AI assistants lift short, direct statements. A homepage that opens with a slogan gives them nothing to quote. We rewrite the opening of each page to say who you are, what you do and where, in one plain sentence, then back it with facts: years in business, licences, service areas, typical prices or time frames.',
      'We give each main service its own page, and we answer the questions your customers actually ask on the phone. We also fix the technical basics that stop crawlers from reading a site: robots.txt rules that block AI crawlers, missing sitemaps, text that only appears after JavaScript runs, and pages marked “noindex” by mistake.',
    ],
    faq: [
      ['Do you use AI to write the pages?', 'We use AI tools to help with research and first drafts, working only from the facts you give us about your business. A person on our team edits and approves every page, and you approve the wording before it goes live. Nothing is published automatically.'],
      ['Do I have to change website builders?', 'No. We work in the site you already have, such as WordPress, Wix, Squarespace or a custom site. If we cannot edit something ourselves, we tell you or your web person exactly what to change.'],
      ['How many pages do you write?', 'At setup we fix the pages you already have. On the Growth and Domination plans we add new FAQ and service pages every month for the questions people ask.'],
    ],
    plans: 'Website fixes are part of every plan. New pages every month come with Growth and Domination.',
  },
  {
    slug: 'structured-data',
    name: 'Structured data (schema markup)',
    short: 'Structured data',
    type: 'Structured data (schema.org JSON-LD) setup',
    title: 'Structured data for local businesses',
    lead: 'Structured data is a short block of code on your pages that states your business facts (name, address, phone, hours, services, profiles) in the schema.org format that Google and AI tools read without guessing. We write it, test it and keep it matching your site.',
    body: [
      'Most local business websites have no structured data, or have markup a plugin added years ago that no longer matches the page. We add LocalBusiness markup (or the more specific type for your trade, such as Plumber or Dentist), Service markup for each service page, FAQ markup that matches your visible questions word for word, and links to your official profiles.',
      'We test every block with Google’s tools before it goes live, and we re-check it every month, because markup that disagrees with the visible page can be ignored.',
    ],
    faq: [
      ['Will I see the structured data on my site?', 'No. It sits in the page code. Visitors see the same page; search engines and AI tools get a clear, machine-readable copy of your facts.'],
      ['Can structured data get me star ratings in Google?', 'Google does not show stars for reviews a business publishes about itself, and we never add ratings that are not real. Your Google reviews are what counts there.'],
      ['Which plans include it?', 'Every plan. We set it up at the start and keep it current every month.'],
    ],
    plans: 'Included in every plan.',
  },
  {
    slug: 'google-business-profile',
    name: 'Google Business Profile management',
    short: 'Google Business Profile',
    type: 'Google Business Profile optimization and upkeep',
    title: 'Google Business Profile cleanup and upkeep',
    lead: 'Your Google Business Profile feeds Google Maps, AI Overviews and Gemini, and other assistants cross-check it. We clean it up so it matches your website exactly, and keep it current every month.',
    body: [
      'At setup we go through every field: primary and secondary categories, services, hours (including holiday hours), service area, description, attributes and photos. Google\u2019s AI "Ask" button answers questions from these details and your reviews, so we leave none blank. We make your name, address and phone match your website character for character.',
      'Every month we keep hours, services and photos current, add posts, and fix anything that changed. Google lets anyone suggest edits to a profile, so we also watch for changes you did not make.',
    ],
    faq: [
      ['Do you need my Google password?', 'No. You add our team as a manager of your profile in Google, and you can remove us at any time. You stay the owner.'],
      ['I do not have a Google Business Profile yet. Can you help?', 'Yes. We help you create and verify it. Google decides how verification works for each business, which can take from a few days to a few weeks.'],
      ['Can you remove bad reviews?', 'Only reviews that break Google’s rules can be reported for removal, and Google makes that decision. We reply to every review, good or bad, in your voice.'],
    ],
    plans: 'Cleanup at setup and monthly upkeep are part of every plan.',
  },
  {
    slug: 'reviews',
    name: 'Review requests and replies',
    short: 'Reviews',
    type: 'Customer review request system and review replies',
    title: 'A steady flow of real reviews',
    lead: 'Review count and rating are among the strongest signals for which local businesses people and AI tools recommend. We set up a simple way to ask every customer for a review, within each platform’s rules, and we reply to every review.',
    body: [
      'We set up a short text or email with a direct link to your Google review page, sent after each job or visit. We ask every customer, not only the happy ones, because filtering who gets asked (“review gating”) breaks Google’s rules.',
      'We reply to every review in your voice and flag any review that needs you personally. We never write fake reviews, buy reviews or offer anything in exchange for one.',
    ],
    faq: [
      ['How many reviews will I get?', 'It depends on how many customers you serve and how many of them leave one. We cannot promise a number. We report each month how many requests went out and how many reviews came in.'],
      ['Can I offer a discount for a review?', 'No. Google does not allow rewards in exchange for reviews, so we never set that up.'],
      ['Which plans include it?', 'Review requests and replies come with Growth and Domination.'],
    ],
    plans: 'Included in Growth and Domination.',
  },
  {
    slug: 'business-listings',
    name: 'Business listings consistency',
    short: 'Business listings',
    type: 'Business listing (citation) cleanup',
    title: 'The same name, address and phone everywhere',
    lead: 'AI assistants cross-check your business details across your website, Google, Apple Maps, Bing, Yelp and industry directories. When the details disagree, they are less sure the listings are the same business. We make them match.',
    body: [
      'We find the listings that already exist for your business, including old ones with a past address or phone number, and correct them so the name, address, phone and website are identical everywhere. We start with the sources AI tools and maps rely on most: Google, Apple Business (Apple Maps), Bing Places, Yelp, Facebook and the main directories for your industry.',
      'Listings drift: directories copy each other, and old data comes back. On Growth and Domination we watch them every month and correct them when they change.',
    ],
    faq: [
      ['Do you submit me to hundreds of directories?', 'No. We focus on the listings people and AI tools actually use, and on removing wrong details. Hundreds of low-quality directory entries do not help.'],
      ['What if I moved or changed my phone number?', 'That is exactly when this matters most. We update every listing we can reach and tell you which ones need you to sign in.'],
      ['Which plans include it?', 'Growth and Domination.'],
    ],
    plans: 'Included in Growth and Domination.',
  },
];

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const ld = (obj) => `<script type="application/ld+json">\n${JSON.stringify(obj, null, 2)}\n</script>`;

// keep the CSS link the build wrote last time, so a fresh page is already current
const cssBlock = (() => {
  const priv = readFileSync(join(ROOT, 'public/privacy/index.html'), 'utf8');
  return priv.match(/<!--build:fullcss-->[\s\S]*?<!--\/build:fullcss-->/)[0];
})();

const footer = () => `<footer class="site-footer"><div class="wrap">
  <img class="footer-logo" src="/brand/logo.svg" width="341" height="64" alt="Gleyde Marketing" loading="lazy">
  <nav aria-label="Footer"><a href="/">Home</a><a href="/about/">About</a><a href="/services/">Services</a><a href="/#check">Free check</a><a href="/#plans">Plans</a><a href="/#book">Book a meeting</a><a href="/privacy/">Privacy</a></nav>
  <p class="footer-social">Find us on ${PROFILES.map(([n, u]) => `<a href="${esc(u)}" rel="me noopener">${esc(n)}</a>`).join(' · ')}</p>
  <p class="footer-mail"><a href="mailto:info@gleydetechnologies.com">info@gleydetechnologies.com</a></p>
  <p class="footer-legal">${esc(BASED)}<br>© 2026 Gleyde Technologies, LLC. Gleyde Marketing is a division of Gleyde Technologies, LLC.</p>
</div></footer>`;

// the same top links on every extra page; the current page is marked for screen readers too
export const TOP_LINKS = [['/#how', 'How it works'], ['/services/', 'Services'], ['/#plans', 'Plans'], ['/about/', 'About'], ['/#faq', 'FAQ']];
const topNav = (path) => `<nav class="nav-links" aria-label="Main">${TOP_LINKS.map(([h, t]) => (path.startsWith(h) && h.endsWith('/') && h !== '/' ? `<a class="on" href="${h}" aria-current="page">${t}</a>` : `<a href="${h}">${t}</a>`)).join('')}</nav>`;

// questions open and close like the home page FAQ (no JavaScript needed); the h3 keeps the markup test simple
const qa = (faq) => `  <div class="qa-list">\n${faq.map(([q, a]) => `  <details class="qa"><summary><h3>${esc(q)}</h3></summary><p>${esc(a)}</p></details>`).join('\n')}\n  </div>`;

function shell({ path, title, description, body, data }) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<link rel="canonical" href="${SITE}${path}">
<meta property="og:type" content="website">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="${SITE}${path}">
<meta property="og:image" content="${SITE}/brand/og.png">
<link rel="icon" href="/favicon.ico" sizes="48x48">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="manifest" href="/site.webmanifest">
${cssBlock}
${ld(data)}
</head>
<body class="plain">
<a class="skip" href="#main">Skip to content</a>
<header class="topbar" id="topbar">
  <div class="nav-pill">
    <span class="nav-glass" aria-hidden="true"></span>
    <a class="brand" href="/" aria-label="Gleyde Marketing, home">
      <img class="brand-logo" src="/brand/logo.svg" width="341" height="64" alt="">
    </a>
    ${topNav(path)}
    <a class="nav-cta" href="/#book"><span class="cta-label">Book a meeting</span></a>
  </div>
</header>
<main id="main" class="wrap prose page">
${PROMO_NOTE}
${body}
</main>
${footer()}
</body>
</html>
`;
}

const crumbs = (items) => ({ '@type': 'BreadcrumbList', itemListElement: items.map(([name, path], i) => ({ '@type': 'ListItem', position: i + 1, name, item: SITE + path })) });
const faqLd = (path, faq) => ({ '@type': 'FAQPage', '@id': `${SITE}${path}#faq`, mainEntity: faq.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })) });
const cta = `<p class="page-cta"><a class="btn" href="/#book">Book a free 15-minute call</a> <a class="btn-ghost" href="/#check">Run the free check</a></p>`;

export function servicePage(s) {
  const path = `/services/${s.slug}/`;
  const others = SERVICES.filter((x) => x !== s).map((x) => `<li><a href="/services/${x.slug}/">${esc(x.short)}</a></li>`).join('');
  const body = `  <p class="eyebrow"><a href="/services/">Services</a></p>
  <h1>${esc(s.title)}</h1>
  <p class="lead">${esc(s.lead)}</p>
${s.body.map((p) => `  <p>${esc(p)}</p>`).join('\n')}
  <p><b>Which plans:</b> ${esc(s.plans)} <a href="/#plans">See the plans</a>.</p>
  <h2>Questions people ask</h2>
${qa(s.faq)}
  <h2>Who does the work</h2>
  <p>Gleyde Marketing is a small team based in East Lansing, Michigan. Our team does this work for local businesses across the United States, online, and a person checks and approves every change. We never promise rankings or that any AI tool will name your business. <a href="/about/">About us</a>.</p>
  ${cta}
  <h2>Our other services</h2>
  <ul class="link-list">${others}</ul>`;
  const data = {
    '@context': 'https://schema.org',
    '@graph': [
      { '@type': 'Service', '@id': `${SITE}${path}#service`, name: s.name, serviceType: s.type, description: s.lead, url: SITE + path, provider: { '@id': ORG }, areaServed: { '@type': 'Country', name: 'United States' } },
      faqLd(path, s.faq),
      crumbs([['Home', '/'], ['Services', '/services/'], [s.short, path]]),
    ],
  };
  return { path, html: shell({ path, title: `${s.title} | Gleyde Marketing, ${CITY}, MI`, description: s.lead.split('. ')[0] + '.', body, data }) };
}

export function servicesHub() {
  const path = '/services/';
  const body = `  <p class="eyebrow">Gleyde Marketing</p>
  <h1>Our services</h1>
  <p class="lead">Gleyde Marketing is an AI search marketing team based in East Lansing, Michigan. We help local businesses across the United States get found and trusted by search engines and AI assistants such as ChatGPT, Gemini and Google’s AI Overviews. Our team does the work, and a person checks and approves every page and every change.</p>
  <ul class="service-list">
${SERVICES.map((s) => `    <li><h2><a href="/services/${s.slug}/">${esc(s.short)}</a></h2><p>${esc(s.lead.split('. ')[0])}.</p></li>`).join('\n')}
  </ul>
  ${cta}`;
  const data = {
    '@context': 'https://schema.org',
    '@graph': [
      { '@type': 'OfferCatalog', '@id': `${SITE}/services/#catalog`, name: 'Gleyde Marketing services', itemListElement: SERVICES.map((s) => ({ '@type': 'Offer', itemOffered: { '@id': `${SITE}/services/${s.slug}/#service`, '@type': 'Service', name: s.name } })) },
      crumbs([['Home', '/'], ['Services', '/services/']]),
    ],
  };
  return { path, html: shell({ path, title: `Services | Gleyde Marketing, ${CITY}, MI`, description: 'AI search marketing services for local businesses: a free AI Visibility Check, website content, structured data, Google Business Profile, reviews and business listings.', body, data }) };
}

export const ABOUT_FAQ = [
  ['Where is Gleyde Marketing based?', 'In East Lansing, Michigan. We work with local businesses anywhere in the United States, entirely online: video calls for meetings and remote work on your website and listings.'],
  ['Who does the work?', 'Our team. We use software tools, including AI, to help with research, checks and first drafts. A person on our team checks and approves every page, listing change and review reply, and nothing is published automatically.'],
  ['Do you guarantee results?', 'No. Nobody can honestly guarantee rankings or that an AI tool will name a business. We fix what is in your control and report every month on what we changed and what we see.'],
];

export function aboutPage() {
  const path = '/about/';
  const body = `  <p class="eyebrow">About us</p>
  <h1>About Gleyde Marketing</h1>
  <p class="lead">Gleyde Marketing is an AI search marketing team based in East Lansing, Michigan. We help local businesses (plumbers, dentists, roofers, salons and many more) get found, understood and trusted when customers ask ChatGPT, Gemini or Google’s AI for a recommendation.</p>
  <p>We started in 2026 because more and more people ask an AI assistant who to call, and most local business websites were never built to be read by one. The fixes are mostly well-known basics, done thoroughly: clear pages for each service, structured data, a complete Google Business Profile, real reviews, and the same name, address and phone everywhere.</p>
  <h2>Who we are</h2>
  <p>Gleyde Marketing is a division of Gleyde Technologies, LLC, a Michigan company. It was co-founded by Sam Eyde III and Tristan Kerr, who run it together. Our team does the work, and a person checks every change and every report before you see it.</p>
  <h2>How we work</h2>
  <p>Every client starts with our free AI Visibility Check, a 32-point audit of their website, and a 15-minute video walkthrough of the results with our team. If you sign up, we fix the problems on a monthly plan and send a plain-English report each month of what we changed and what we see in AI answers. There is no minimum term.</p>
  <p>We follow Google’s published guidance. We never use fake reviews, spam or secret tricks, and we never promise rankings.</p>
  <h2>Questions people ask</h2>
${qa(ABOUT_FAQ)}
  <h2>What we do</h2>
  <ul class="link-list">${SERVICES.map((s) => `<li><a href="/services/${s.slug}/">${esc(s.short)}</a></li>`).join('')}</ul>
  ${cta}`;
  const data = {
    '@context': 'https://schema.org',
    '@graph': [
      { '@type': 'AboutPage', '@id': `${SITE}${path}#page`, url: SITE + path, name: 'About Gleyde Marketing', about: { '@id': ORG } },
      faqLd(path, ABOUT_FAQ),
      crumbs([['Home', '/'], ['About', path]]),
    ],
  };
  return { path, html: shell({ path, title: `About us | Gleyde Marketing, ${CITY}, MI`, description: 'Gleyde Marketing is an AI search marketing team based in East Lansing, Michigan, helping local businesses across the US get found by AI assistants.', body, data }) };
}

export const ALL_PAGES = () => [aboutPage(), servicesHub(), ...SERVICES.map(servicePage)];

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  for (const p of ALL_PAGES()) {
    const file = join(ROOT, 'public', p.path, 'index.html');
    if (!existsSync(dirname(file))) mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, p.html);
    console.log('wrote', p.path);
  }
}
