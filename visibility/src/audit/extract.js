// Facts pulled from page text: phone numbers, street addresses, ZIP codes, specifics and fluff.

export const digitsOnly = (s) => String(s || '').replace(/\D/g, '');

// US/Canada numbers -> 10 digits. Returns null for anything else.
export function normPhone(s) {
  let d = digitsOnly(s);
  if (d.length === 11 && d[0] === '1') d = d.slice(1);
  if (d.length !== 10 || d[0] < '2' || d[3] < '2') return null;
  return d;
}

// A search box entry -> the digits to match against phone_norm.
// "phone" is true when it is only a phone number (no letters, 4+ digits), e.g. "(517) 555-1234" or "+1 517 555 1234".
// A leading country code 1 on an 11-digit number is dropped, because phone_norm is stored without it.
export function phoneQuery(s) {
  const text = String(s || '');
  let digits = digitsOnly(text);
  if (digits.length === 11 && digits[0] === '1') digits = digits.slice(1);
  return { digits, phone: digits.length >= 4 && !/[a-z]/i.test(text) };
}

export const fmtPhone = (d) => (d && d.length === 10 ? `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}` : d || '');

const PHONE_RE = /(?<![\d-])(?:\+?1[\s.-]?)?\(?([2-9]\d{2})\)?[\s.-]?([2-9]\d{2})[\s.-]?(\d{4})(?![\d-])/g;

export function phonesInText(text) {
  const out = [];
  for (const m of String(text).matchAll(PHONE_RE)) out.push(m[1] + m[2] + m[3]);
  return out;
}

export function phonesInTelLinks(links) {
  return links.filter((l) => /^tel:/i.test(l.href)).map((l) => normPhone(l.href.slice(4))).filter(Boolean);
}

const STREET_RE = /\b(\d{1,6})\s+((?:[NSEW]\.?\s+)?(?:[A-Z0-9][\w.'-]*\s+){0,4}?)(Street|St|Avenue|Ave|Road|Rd|Boulevard|Blvd|Drive|Dr|Lane|Ln|Way|Court|Ct|Parkway|Pkwy|Highway|Hwy|Place|Pl|Circle|Cir|Terrace|Ter|Trail|Trl|Square|Sq|Pike|Route|Rte)\b\.?/g;
const SUFFIX = { street: 'st', avenue: 'ave', road: 'rd', boulevard: 'blvd', drive: 'dr', lane: 'ln', court: 'ct', parkway: 'pkwy', highway: 'hwy', place: 'pl', circle: 'cir', terrace: 'ter', trail: 'trl', square: 'sq', route: 'rte' };

// "123 Main Street" and "123 Main St." -> "123 main st"
export function normStreet(s) {
  return String(s || '').toLowerCase().replace(/[.,#]/g, ' ').replace(/\b(street|avenue|road|boulevard|drive|lane|court|parkway|highway|place|circle|terrace|trail|square|route)\b/g, (w) => SUFFIX[w])
    .replace(/\b(north|south|east|west)\b/g, (w) => w[0]).replace(/\s+/g, ' ').trim();
}

export function streetsInText(text) {
  return [...String(text).matchAll(STREET_RE)].map((m) => normStreet(m[0]));
}

export function zipsInText(text) {
  return [...String(text).matchAll(/\b[A-Z]{2}\s*,?\s+(\d{5})(?:-\d{4})?\b/g)].map((m) => m[1]);
}

// concrete details AI answers can quote
const SPECIFIC_RES = [
  /\$\s?\d[\d,]*(?:\.\d\d)?/g, // prices
  /\b\d+(?:\.\d+)?\s?%/g, // percentages
  /\b(?:since|established|est\.?|founded(?: in)?)\s+(?:19|20)\d{2}\b/gi, // founding year
  /\b\d{1,3}\+?\s+(?:years?|yrs)\b/gi, // years of experience
  /\b\d[\d,]*\+?\s+(?:reviews?|customers?|clients?|jobs?|projects?|homes?|patients?|families|installs?|installations?|cars?|vehicles?)\b/gi,
  /\b(?:license|lic\.|licence)\s*(?:#|no\.?|number)?\s*:?\s*(?=[A-Z-]*\d)[A-Z0-9-]{4,}\b/gi, // license numbers (must contain a digit, so "licensed" is not one)
  /\b\d{1,2}(?::\d{2})?\s?(?:am|pm)\b/gi, // hours
  /\b(?:24\/7|same[- ]day|next[- ]day|within \d+ (?:hours?|minutes?|days?))\b/gi, // response promises
  /\b\d+(?:-|\s)(?:year|month|day)\s+(?:warranty|guarantee)\b/gi,
];

const FLUFF = ['best in class', 'best-in-class', 'top-notch', 'top notch', 'world-class', 'world class', 'second to none', 'unparalleled', 'one-stop shop', 'one stop shop',
  'cutting-edge', 'cutting edge', 'state-of-the-art', 'state of the art', 'unmatched', 'unrivaled', 'premier', 'leading provider', 'industry-leading', 'industry leading',
  'exceeding expectations', 'exceed your expectations', 'passion for excellence', 'commitment to excellence', 'quality you can trust', 'synergy', 'solutions provider',
  'we are the best', 'the best in town', 'nobody does it better'];

export function specifics(text) {
  const found = new Set();
  for (const re of SPECIFIC_RES) for (const m of String(text).matchAll(re)) found.add(m[0].toLowerCase().replace(/\s+/g, ' ').trim());
  return [...found];
}

export function fluff(text) {
  const t = String(text).toLowerCase();
  return FLUFF.filter((p) => t.includes(p)).filter((p, i, a) => !a.some((q, j) => j < i && q.replace(/-/g, ' ') === p.replace(/-/g, ' ')));
}

// "Joe's Plumbing & Heating, LLC" -> "joes plumbing and heating"
export function normName(s) {
  return String(s || '').toLowerCase().replace(/&/g, ' and ').replace(/['’]/g, '').replace(/[^a-z0-9 ]+/g, ' ')
    .replace(/\b(llc|l l c|inc|incorporated|co|corp|corporation|ltd|pllc|pc|the)\b/g, ' ').replace(/\s+/g, ' ').trim();
}

export const slug = (s) => normName(s).replace(/\s+/g, '-');

// tokens of an industry like "HVAC repair" -> ['hvac', 'repair', ...simple variants]
export function industryTerms(industry) {
  const base = String(industry || '').toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2 && !['and', 'the', 'for', 'services', 'service', 'company', 'business'].includes(w));
  const out = new Set();
  for (const w of base) {
    out.add(w);
    if (w.endsWith('ing')) out.add(w.slice(0, -3)); // plumbing -> plumb
    if (w.endsWith('ers')) out.add(w.slice(0, -1));
    if (w.endsWith('s')) out.add(w.slice(0, -1));
    if (w.endsWith('ist')) out.add(w.slice(0, -3)); // dentist -> dent
  }
  return [...out].filter((w) => w.length > 2);
}
