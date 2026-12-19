// Content helpers (Owner > Clients > Content): FAQ text and schema code for a client's own website, ready to
// copy. Made only from the details an owner entered: anything we do not know is left as a [bracketed] gap for
// the owner to fill, and a Q&A that still has a gap is left out of the schema code. No AI, nothing paid.

import { CLIENT_TOOLKIT } from '../config.js';
import { parseHours } from './listing-check.js';

const T = CLIENT_TOOLKIT;
const DAY_SCHEMA = { mon: 'Monday', tue: 'Tuesday', wed: 'Wednesday', thu: 'Thursday', fri: 'Friday', sat: 'Saturday', sun: 'Sunday' };
export const hasGap = (s) => /\[[^\]]*\]/.test(String(s || ''));

export function schemaType(niche) {
  const n = String(niche || '').toLowerCase();
  for (const [re, type] of T.schemaTypes) if (re.test(n)) return type;
  return 'LocalBusiness';
}

// "123 Main St, Suite 4, Tulsa, OK 74103" -> PostalAddress (best effort; city and state fall back to the client's)
export function postalAddress(c) {
  if (!c.address) return null;
  const parts = c.address.split(',').map((x) => x.trim()).filter(Boolean);
  let zip = null, region = c.state || null, city = c.city || null;
  const last = parts[parts.length - 1] || '';
  const m = /^([A-Za-z]{2})\s+(\d{5}(?:-\d{4})?)$/.exec(last) || /^(\d{5}(?:-\d{4})?)$/.exec(last);
  if (m) { parts.pop(); if (m[2]) { region = m[1].toUpperCase(); zip = m[2]; } else zip = m[1]; }
  else if (/^[A-Za-z]{2}$/.test(last)) { region = parts.pop().toUpperCase(); }
  if (parts.length > 1 && city && parts[parts.length - 1].toLowerCase() === city.toLowerCase()) parts.pop();
  else if (parts.length > 1 && !city) city = parts.pop();
  const out = { '@type': 'PostalAddress', streetAddress: parts.join(', ') };
  if (city) out.addressLocality = city;
  if (region) out.addressRegion = region;
  if (zip) out.postalCode = zip;
  out.addressCountry = 'US';
  return out;
}

const t24 = (m) => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
export function openingHoursSpec(hoursText) {
  const h = parseHours(hoursText);
  if (!h) return null;
  // group days that share the same hours
  const groups = new Map();
  for (const [d, v] of Object.entries(h)) {
    if (v === 'closed') continue;
    const key = `${v[0]}-${v[1]}`;
    if (!groups.has(key)) groups.set(key, { days: [], v });
    groups.get(key).days.push(DAY_SCHEMA[d]);
  }
  return [...groups.values()].map((g) => ({ '@type': 'OpeningHoursSpecification', dayOfWeek: g.days, opens: t24(g.v[0]), closes: g.v[1] === 1440 ? '23:59' : t24(g.v[1]) }));
}

const pretty = (h) => String(h || '').trim();
export function defaultFaqs(c) {
  const niche = (c.niche || 'service').toLowerCase();
  const where = [c.city, c.state].filter(Boolean).join(', ') || '[city]';
  const out = [
    { q: `What areas does ${c.business} serve?`, a: `${c.business} serves ${c.city || '[city]'} and nearby areas, including [nearby towns].` },
    { q: `What services does ${c.business} offer?`, a: `${c.business} is a ${niche} in ${where}. Our main services are [main services].` },
    { q: `What are ${c.business}'s hours?`, a: c.hours ? `We are open ${pretty(c.hours)}.` : 'We are open [hours].' },
    { q: `How do I contact ${c.business}?`, a: c.phone ? `Call us at ${c.phone}${c.website ? ` or visit ${c.website.replace(/^https?:\/\//, '').replace(/\/$/, '')}` : ''}.` : 'Call us at [phone].' },
    { q: `Where is ${c.business} located?`, a: c.address ? `We are at ${c.address}.` : `We are based in ${where}.` },
    { q: `How much does a ${niche} cost in ${c.city || '[city]'}?`, a: 'Prices depend on the job. [Typical price range or how quotes work, for example: we give a free quote before any work starts.]' },
    { q: `Is ${c.business} licensed and insured?`, a: '[Yes/No, with the license number if there is one.]' },
    { q: `How soon can ${c.business} help me?`, a: '[Typical wait, for example: same-day or next-day appointments for most jobs.]' },
  ];
  return out.slice(0, T.maxFaqs);
}

export function cleanFaqs(list) {
  if (!Array.isArray(list)) return null;
  return list.map((x) => ({ q: String(x?.q ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 300), a: String(x?.a ?? '').replace(/[\u0000-\u0009\u000b-\u001f]/g, ' ').trim().slice(0, 1500) }))
    .filter((x) => x.q && x.a).slice(0, T.maxFaqs);
}

// the two code blocks to paste into the site's <head>: the business, and the FAQ (only finished Q&As)
export function schemaBlocks(c, faqs) {
  const biz = { '@context': 'https://schema.org', '@type': schemaType(c.niche), name: c.business };
  if (c.website) { biz.url = c.website; biz['@id'] = `${c.website.replace(/\/?$/, '/')}#business`; }
  if (c.phone) biz.telephone = c.phone;
  const addr = postalAddress(c);
  if (addr) biz.address = addr;
  if (c.city) biz.areaServed = { '@type': 'City', name: [c.city, c.state].filter(Boolean).join(', ') };
  const hours = openingHoursSpec(c.hours);
  if (hours?.length) biz.openingHoursSpecification = hours;
  const sameAs = Object.values(c.listings || {}).map((l) => l?.url).filter((u) => typeof u === 'string' && /^https:\/\//.test(u));
  if (sameAs.length) biz.sameAs = [...new Set(sameAs)];
  const done = (faqs || []).filter((f) => !hasGap(f.q) && !hasGap(f.a));
  const faq = done.length ? { '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: done.map((f) => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a } })) } : null;
  // "</" inside JSON would end the script tag early
  const tag = (o) => `<script type="application/ld+json">\n${JSON.stringify(o, null, 2).replace(/<\//g, '<\\/')}\n</script>`;
  return {
    business: tag(biz),
    faq: faq ? tag(faq) : null,
    skipped: (faqs || []).length - done.length,
    missing: [!c.phone && 'phone', !c.address && 'street address', !c.website && 'website', c.hours && !hours ? 'hours (could not be read)' : !c.hours && 'hours'].filter(Boolean),
  };
}

const esc = (s) => String(s).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
// the visible FAQ section for the page itself (the schema code must match what the page shows)
export function faqHtml(faqs) {
  const items = (faqs || []).map((f) => `  <details>\n    <summary>${esc(f.q)}</summary>\n    <p>${esc(f.a)}</p>\n  </details>`).join('\n');
  return `<section class="faq">\n  <h2>Frequently asked questions</h2>\n${items}\n</section>`;
}
export const faqText = (faqs) => (faqs || []).map((f) => `${f.q}\n${f.a}`).join('\n\n');
