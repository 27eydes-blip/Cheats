// Listings check (Owner > Clients > Listings): compare a directory listing (Bing, Apple Maps, Facebook,
// Yelp) with the client's correct name, address, phone and hours. Free: we read the listing page ourselves
// (through safeFetch), or an owner pastes the listing's text when the site will not show it to us.
// Honesty: a detail we could not find is "not found", never guessed as right or wrong.

import { normText } from './clients.js';

const DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
export const DAY_NAMES = { mon: 'Monday', tue: 'Tuesday', wed: 'Wednesday', thu: 'Thursday', fri: 'Friday', sat: 'Saturday', sun: 'Sunday' };
const DAY_RE_SRC = '(?:mon(?:day)?|tue(?:s|sday)?|wed(?:nesday)?|thu(?:r|rs|rsday)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?|(?:mo|tu|we|th|fr|sa|su)(?=[-,\\u2013]?\\s?(?:(?:mo|tu|we|th|fr|sa|su)\\b|\\d|$)))';
const dayKey = (s) => {
  const t = String(s).toLowerCase().slice(0, 2);
  return { mo: 'mon', tu: 'tue', we: 'wed', th: 'thu', fr: 'fri', sa: 'sat', su: 'sun' }[t] || null;
};

// ---------- hours ----------
// "8", "8:30", "8am", "08:00", "5 p.m.", "noon", "midnight" -> minutes after midnight (ampm decided later if missing)
function parseTime(s) {
  const t = String(s).toLowerCase().replace(/\./g, '').trim();
  if (t === 'noon') return { m: 720, ap: 'pm' };
  if (t === 'midnight') return { m: 0, ap: 'am', midnight: true };
  const m = /^(\d{1,2})(?::(\d{2}))?\s*(am|pm|a|p)?$/.exec(t);
  if (!m) return null;
  let h = Number(m[1]);
  const min = Number(m[2] || 0);
  if (h > 24 || min > 59) return null;
  const ap = m[3] ? (m[3][0] === 'a' ? 'am' : 'pm') : null;
  if (ap === 'pm' && h < 12) h += 12;
  if (ap === 'am' && h === 12) h = 0;
  return { m: h * 60 + min, ap, h24: !ap && (m[1].length === 2 && m[1][0] === '0' || h > 12) };
}
function timeRange(a, b) {
  const o = parseTime(a), c = parseTime(b);
  if (!o || !c) return null;
  let open = o.m, close = c.m;
  // "8-5" means 8 AM to 5 PM; "9am-5" means 9 AM to 5 PM
  if (!o.ap && !o.h24 && open < 7 * 60) open += 720;
  if (!c.ap && !c.h24 && close <= open) close += 720;
  if (c.midnight || close === 0) close = 1440;
  if (close <= open) close += 720;
  if (close > 1440 || open >= close) return null;
  return [open, close];
}
const TIME_SRC = '(?:noon|midnight|\\d{1,2}(?::\\d{2})?\\s*(?:a\\.?m\\.?|p\\.?m\\.?|a|p)?)';
const SEP_SRC = '\\s*(?:-|\\u2013|\\u2014|to|until|till)\\s*';
const RANGE_RE = new RegExp(`(${TIME_SRC})${SEP_SRC}(${TIME_SRC})`, 'i');

function expandDays(text) {
  // "Mon-Fri", "Monday through Friday", "Mon, Wed & Fri", "Mo-Fr", "Daily"
  const t = String(text).toLowerCase();
  if (/\b(daily|every ?day|7 days|seven days|all week)\b/.test(t)) return [...DAYS];
  if (/\bweekdays?\b/.test(t)) return DAYS.slice(0, 5);
  if (/\bweekends?\b/.test(t)) return ['sat', 'sun'];
  const out = new Set();
  const re = new RegExp(`\\b(${DAY_RE_SRC})\\b(?:\\s*(?:-|\\u2013|\\u2014|to|through|thru)\\s*\\b(${DAY_RE_SRC})\\b)?`, 'gi');
  let m;
  while ((m = re.exec(t))) {
    const a = dayKey(m[1]), b = m[2] ? dayKey(m[2]) : null;
    if (!a) continue;
    if (!b) { out.add(a); continue; }
    let i = DAYS.indexOf(a);
    for (let n = 0; n < 7; n++) { out.add(DAYS[i]); if (DAYS[i] === b) break; i = (i + 1) % 7; }
  }
  return [...out];
}

// Free text like "Mon-Fri 8am-5pm, Sat 9-1, Sun closed" or "Monday: 8:00 AM – 5:00 PM" (one per line),
// or schema.org "Mo-Fr 08:00-17:00". Returns { mon: [open, close] | 'closed', ... } for the days it found, or null.
export function parseHours(text) {
  const s = String(text || '').replace(/\u202f|\u00a0/g, ' ');
  if (!s.trim()) return null;
  const out = {};
  if (/\b(open )?24 ?(hours|hrs|\/ ?7)\b/i.test(s) && !RANGE_RE.test(s)) {
    for (const d of DAYS) out[d] = [0, 1440];
    return out;
  }
  // split into pieces that each start with day words
  const dayStart = new RegExp(`(?<![-\\u2013\\u2014]\\s*)(?<!\\b(?:to|through|thru)\\s+)(?=\\b(?:${DAY_RE_SRC}|daily|every ?day|weekdays?|weekends?)\\b)`, 'gi');
  const pieces = s.split(/[\n;|]+/).flatMap((line) => line.split(dayStart)).map((x) => x.trim().replace(/^[,\s]+|[,\s]+$/g, '')).filter(Boolean);
  let pending = []; // "Mon, Tue," before the time ("Mon, Tue, Wed 9-5")
  for (const piece of pieces) {
    const days = expandDays(piece);
    const r = RANGE_RE.exec(piece);
    const closed = /\bclosed\b/i.test(piece);
    const allDay = /\b(open )?24 hours\b/i.test(piece);
    if (!days.length) continue;
    if (!r && !closed && !allDay) { pending.push(...days); continue; }
    const value = closed ? 'closed' : allDay ? [0, 1440] : timeRange(r[1], r[2]);
    if (!value) { pending = []; continue; }
    for (const d of [...pending, ...days]) out[d] = value;
    pending = [];
  }
  return Object.keys(out).length ? out : null;
}

// schema.org openingHoursSpecification (one or a list) -> the same map
export function hoursFromSpec(spec) {
  const out = {};
  for (const sp of [].concat(spec || [])) {
    if (!sp || typeof sp !== 'object') continue;
    const days = [].concat(sp.dayOfWeek || []).map((d) => dayKey(String(d).replace(/^.*\//, ''))).filter(Boolean);
    const r = sp.opens && sp.closes ? timeRange(String(sp.opens).slice(0, 5), String(sp.closes).slice(0, 5)) : null;
    const closed = sp.opens && sp.closes && String(sp.opens).slice(0, 5) === '00:00' && String(sp.closes).slice(0, 5) === '00:00';
    for (const d of days) out[d] = closed ? 'closed' : r || out[d];
  }
  return Object.keys(out).length ? out : null;
}

const hhmm = (m) => { const h = Math.floor(m / 60) % 24, mm = m % 60; const ap = h < 12 ? 'am' : 'pm'; const h12 = h % 12 || 12; return mm ? `${h12}:${String(mm).padStart(2, '0')}${ap}` : `${h12}${ap}`; };
export const hoursText = (v) => (v === 'closed' ? 'closed' : !v ? 'not listed' : v[0] === 0 && v[1] === 1440 ? 'open 24 hours' : `${hhmm(v[0])}-${v[1] === 1440 ? '12am' : hhmm(v[1])}`);

// compare two hours maps; days missing on either side are left out. Returns { same: bool, diffs: [text] }
export function compareHours(want, got) {
  const diffs = [];
  for (const d of DAYS) {
    if (!(d in want) || !(d in got)) continue;
    const a = want[d], b = got[d];
    const same = a === b || (Array.isArray(a) && Array.isArray(b) && a[0] === b[0] && a[1] === b[1]);
    if (!same) diffs.push(`${DAY_NAMES[d]}: listing says ${hoursText(b)}, should be ${hoursText(a)}`);
  }
  // days the client is open but the listing does not mention, when the listing gives hours for other days
  const missing = DAYS.filter((d) => Array.isArray(want[d]) && !(d in got));
  if (Object.keys(got).length >= 3) for (const d of missing) diffs.push(`${DAY_NAMES[d]}: not on the listing, should be ${hoursText(want[d])}`);
  return { same: diffs.length === 0, diffs };
}

// ---------- phone and address ----------
export const phoneDigits = (s) => { const d = String(s || '').replace(/\D/g, ''); return d.length === 11 && d[0] === '1' ? d.slice(1) : d; };
const PHONE_RE = /(?:\+?1[\s.-]?)?\(?\b([2-9]\d{2})\)?[\s.-]?([2-9]\d{2})[\s.-]?(\d{4})\b/g;
export function phonesIn(text) {
  const out = new Set();
  for (const m of String(text || '').matchAll(PHONE_RE)) out.add(m[1] + m[2] + m[3]);
  return [...out];
}
const fmtPhone = (d) => (d.length === 10 ? `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}` : d);

const ABBR = { street: 'st', st: 'st', road: 'rd', rd: 'rd', avenue: 'ave', ave: 'ave', av: 'ave', drive: 'dr', dr: 'dr', boulevard: 'blvd', blvd: 'blvd', lane: 'ln', ln: 'ln',
  court: 'ct', ct: 'ct', place: 'pl', pl: 'pl', highway: 'hwy', hwy: 'hwy', parkway: 'pkwy', pkwy: 'pkwy', circle: 'cir', cir: 'cir', suite: 'ste', ste: 'ste', unit: 'ste', north: 'n', n: 'n',
  south: 's', s: 's', east: 'e', e: 'e', west: 'w', w: 'w', terrace: 'ter', ter: 'ter', way: 'way', trail: 'trl', trl: 'trl', square: 'sq', sq: 'sq' };
export function addrWords(s) {
  return normText(s).split(' ').filter(Boolean).map((w) => ABBR[w] || w);
}
// the parts that identify an address: street number, the main street word, the ZIP
export function addressKey(s) {
  const w = addrWords(s);
  const iNum = w.findIndex((x) => /^\d+[a-z]?$/.test(x));
  if (iNum < 0) return null;
  const num = w[iNum];
  const street = w.slice(iNum + 1).find((x) => !/^(n|s|e|w|ne|nw|se|sw)$/.test(x) && !/^\d+$/.test(x)) || null;
  const zip = [...w].reverse().find((x) => /^\d{5}$/.test(x)) || null;
  return { num, street, zip: zip && zip !== num ? zip : null };
}
function addressMatches(want, gotText) {
  const k = addressKey(want);
  if (!k) return null;
  const words = ` ${addrWords(gotText).join(' ')} `;
  if (!words.includes(` ${k.num} `) || (k.street && !words.includes(` ${k.street} `))) return false;
  if (k.zip && /\b\d{5}\b/.test(words) && !words.includes(` ${k.zip} `)) return false;
  return true;
}

// ---------- reading a listing page ----------
function decodeEntities(s) {
  return String(s).replace(/&(#\d+|#x[0-9a-f]+|amp|lt|gt|quot|apos|nbsp|#39);/gi, (m, x) => {
    const k = x.toLowerCase();
    if (k[0] === '#') { const n = k[1] === 'x' ? Number.parseInt(k.slice(2), 16) : Number(k.slice(1)); return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : ''; }
    return { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'" }[k] || m;
  });
}
export function pageText(html) {
  return decodeEntities(String(html || '').replace(/<(script|style|noscript|svg)[\s\S]*?<\/\1>/gi, ' ').replace(/<br\s*\/?>|<\/(p|div|li|tr|h\d|dd|dt|span)>/gi, '\n').replace(/<[^>]+>/g, ' '))
    .replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n').trim();
}
function metaContent(html, name) {
  const re = new RegExp(`<meta[^>]+(?:property|name)=["']${name}["'][^>]*>`, 'i');
  const tag = re.exec(html)?.[0];
  const m = tag && /content=["']([^"']*)["']/i.exec(tag);
  return m ? decodeEntities(m[1]).trim() : '';
}
function jsonLdNodes(html) {
  const out = [];
  for (const m of String(html || '').matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    let j;
    try { j = JSON.parse(m[1].trim()); } catch { continue; }
    const walk = (n) => { if (Array.isArray(n)) n.forEach(walk); else if (n && typeof n === 'object') { out.push(n); if (n['@graph']) walk(n['@graph']); } };
    walk(j);
  }
  return out;
}
const addrString = (a) => (typeof a === 'string' ? a : a && typeof a === 'object' ? [a.streetAddress, a.addressLocality, [a.addressRegion, a.postalCode].filter(Boolean).join(' ')].filter(Boolean).join(', ') : '');

// what a listing shows: { name, address, phones: [], hours (map) | null, hoursRaw, text, structured: bool }
export function readListing({ html, text }) {
  const out = { name: '', address: '', phones: [], hours: null, hoursRaw: '', structured: false };
  let body = text || '';
  if (html) {
    const biz = jsonLdNodes(html).find((n) => n.address || n.telephone || n.openingHours || n.openingHoursSpecification);
    if (biz) {
      out.structured = true;
      out.name = String(biz.name || '').trim();
      out.address = addrString(biz.address);
      if (biz.telephone) out.phones = phonesIn(String(biz.telephone));
      if (biz.openingHoursSpecification) out.hours = hoursFromSpec(biz.openingHoursSpecification);
      if (!out.hours && biz.openingHours) { out.hoursRaw = [].concat(biz.openingHours).join('; '); out.hours = parseHours(out.hoursRaw); }
    }
    if (!out.name) out.name = (metaContent(html, 'og:title') || /<title[^>]*>([^<]*)/i.exec(html)?.[1] || '').trim();
    const desc = metaContent(html, 'og:description') || metaContent(html, 'description');
    body = [desc, pageText(html)].filter(Boolean).join('\n');
  }
  out.text = body.slice(0, 60_000);
  if (!out.phones.length) out.phones = phonesIn(body);
  if (!out.hours) {
    // hours lines near the word "hours", or any lines with day names and times
    const lines = body.split('\n').filter((l) => new RegExp(`\\b${DAY_RE_SRC}\\b`, 'i').test(l) && (RANGE_RE.test(l) || /closed|24 hours/i.test(l)) && l.length < 200);
    if (lines.length) { out.hoursRaw = lines.slice(0, 14).join('\n'); out.hours = parseHours(out.hoursRaw); }
  }
  return out;
}

// compare a listing with the client's details. Each field: { status: 'match' | 'mismatch' | 'notfound' | 'unset', found, note }
export function compareListing(c, got) {
  const f = {};
  // name
  const coreWant = normText(c.business).replace(/\b(llc|inc|co|corp|company|ltd|pllc|pc|the)\b/g, ' ').replace(/\s+/g, ' ').trim();
  const nameIn = (s) => coreWant && ` ${normText(s)} `.includes(` ${coreWant} `);
  if (got.name && nameIn(got.name)) f.name = { status: 'match', found: got.name };
  else if (got.structured && got.name) f.name = { status: 'mismatch', found: got.name, note: `Listing name is "${got.name}", should be "${c.business}".` };
  else if (nameIn(got.text)) f.name = { status: 'match', found: c.business };
  else f.name = { status: 'notfound', found: got.name || '', note: got.name ? `The page title is "${got.name}"; we did not see "${c.business}".` : `We did not see "${c.business}" on the listing.` };
  // phone
  const want = phoneDigits(c.phone);
  if (!want) f.phone = { status: 'unset' };
  else if (got.phones.includes(want)) f.phone = { status: 'match', found: fmtPhone(want) };
  else if (got.phones.length) f.phone = { status: 'mismatch', found: got.phones.map(fmtPhone).join(', '), note: `Listing shows ${got.phones.slice(0, 3).map(fmtPhone).join(', ')}, should be ${fmtPhone(want)}.` };
  else f.phone = { status: 'notfound', note: 'No phone number on the listing.' };
  // address
  if (!c.address) f.address = { status: 'unset' };
  else if (!addressKey(c.address)) f.address = { status: 'unset', note: 'Their street address in Settings has no street number, so it cannot be compared.' };
  else if (got.address) {
    const ok = addressMatches(c.address, got.address);
    f.address = ok ? { status: 'match', found: got.address } : { status: 'mismatch', found: got.address, note: `Listing address is "${got.address}", should be "${c.address}".` };
  } else if (addressMatches(c.address, got.text)) f.address = { status: 'match', found: c.address };
  else f.address = { status: 'notfound', note: `We did not see "${c.address}" on the listing. Check it by eye: it may be written differently, or hidden for a service-area business.` };
  // hours
  const wantH = parseHours(c.hours);
  if (!c.hours) f.hours = { status: 'unset' };
  else if (!wantH) f.hours = { status: 'unset', note: 'Their hours in Settings could not be read. Write them like "Mon-Fri 8am-5pm, Sat 9am-1pm, Sun closed".' };
  else if (!got.hours) f.hours = { status: 'notfound', note: 'No opening hours found on the listing.' };
  else {
    const cmp = compareHours(wantH, got.hours);
    f.hours = cmp.same ? { status: 'match', found: got.hoursRaw || 'same hours' } : { status: 'mismatch', found: got.hoursRaw, note: cmp.diffs.join('; ') };
  }
  const st = Object.values(f).map((x) => x.status);
  const status = st.includes('mismatch') ? 'wrong' : st.every((x) => x === 'match' || x === 'unset') ? 'ok' : 'partial';
  return { status, fields: f };
}

// is this link on the directory's own site?
export function onSite(url, hosts) {
  let h;
  try { h = new URL(url).hostname.toLowerCase(); } catch { return false; }
  return hosts.some((x) => h === x || h.endsWith(`.${x}`));
}
