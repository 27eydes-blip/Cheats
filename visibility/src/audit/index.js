// Runs a full audit: fetch the site safely, take a snapshot, run the checks, score it.
// deps: { fetch, resolve, env } so tests can run it against a fake internet.

import { safeFetch, normalizeUrl, BlockedUrlError } from '../ssrf.js';
import { parseRobots } from './robots.js';
import * as H from './html.js';
import { runChecks } from './checks.js';
import { score, potential } from './score.js';
import { normName } from './extract.js';
import { LIMITS } from '../config.js';

const BOT_UAS = [
  { token: 'GPTBot', ua: 'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; GPTBot/1.2; +https://openai.com/gptbot)' },
  { token: 'PerplexityBot', ua: 'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; PerplexityBot/1.0; +https://perplexity.ai/perplexitybot)' },
  { token: 'ClaudeBot', ua: 'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; ClaudeBot/1.0; +claudebot@anthropic.com)' },
];

// Which inner pages to read. Each kind of page answers different checks (contact details, the
// About and team pages, FAQs, location pages with addresses and phones, service pages), so the
// audit reads the best page of each kind first and only then fills up with more of the same.
// Without this, a site with many service links got 7 service pages and no contact or location page,
// and then "failed" phone, address and contact checks it would pass.
const KINDS = [
  { kind: 'contact', re: /\/(contact|contact-us|request-appointment|appointments?|book-online|schedule-(service|online|appointment)|get-a-quote|free-estimate)(\/|$)/i, text: /^(contact( us)?|request an appointment|book (now|online)|get a (free )?(quote|estimate))$/i },
  { kind: 'about', re: /\/(about|about-us|our-story|who-we-are|our-company|why-choose-us)(\/|$)/i, text: /^(about( us)?|our story|who we are)$/i },
  { kind: 'location', re: /\/(locations?|offices?|our-locations)\/[^/]+|\/(service-areas?|areas?-we-serve|areas?-served|cities-we-serve)(\/|$)/i, text: /^(locations?|service areas?|areas (we )?serve(d)?)$/i },
  { kind: 'faq', re: /\/(faqs?|frequently-asked)/i, text: /^(faqs?|frequently asked questions)$/i },
  { kind: 'service', re: /\/(services?|what-we-do|treatments?|practice-areas?)(\/|$)/i, text: /^(our )?services$/i },
  { kind: 'team', re: /\/(team|our-team|staff|meet-|doctors?|attorneys?|providers?)(\/|$)?/i, text: /^(our )?(team|staff|doctors|attorneys)$|^meet /i },
  { kind: 'reviews', re: /\/(reviews?|testimonials?)(\/|$)/i, text: /^(reviews|testimonials)$/i },
];
const SKIP_PATH = /\/(blog|news|tag|category|author|page\/\d+|wp-|feed|cart|checkout|login|account|privacy|terms|cookie|accessibility|sitemap)(\/|$)/i;

// "/detroit/" when the address typed was https://brand.com/detroit/ (a franchise or one location of
// a chain): the audit then reads only that part of the site, not every other location's pages.
export function scopeOf(url) {
  const p = url.pathname.replace(/\/[^/]*\.[a-z0-9]{2,5}$/i, '/');
  const segs = p.split('/').filter(Boolean);
  return segs.length ? '/' + segs.join('/') + '/' : '/';
}

export function cleanInput(raw) {
  const s = (v, n) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n) : '');
  return { name: s(raw.name, 120), city: s(raw.city, 80), state: s(raw.state, 2).toUpperCase(), industry: s(raw.industry, 80), url: s(raw.url, 2048), gbpUrl: s(raw.gbpUrl, 500) };
}

export function validateInput(inp) {
  const errors = {};
  if (inp.name.length < 2) errors.name = 'Enter your business name.';
  if (inp.city.length < 2) errors.city = 'Enter the city you serve.';
  if (inp.industry.length < 2) errors.industry = 'Enter your industry, like “plumber” or “dentist”.';
  try { normalizeUrl(inp.url); } catch (e) { errors.url = e.message; }
  if (inp.gbpUrl && !/^https:\/\/(www\.)?(google\.[a-z.]+\/maps|maps\.google\.[a-z.]+|maps\.app\.goo\.gl|g\.page|goo\.gl\/maps|g\.co\/kgs|business\.google\.com|www\.google\.com\/search)/i.test(inp.gbpUrl)) {
    errors.gbpUrl = 'That does not look like a Google Business Profile or Google Maps link. Leave it empty if unsure.';
  }
  return errors;
}

const lowerHeaders = (h) => { const o = {}; h.forEach((v, k) => { o[k.toLowerCase()] = v; }); return o; };

async function pool(items, n, fn) {
  const out = new Array(items.length);
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (i < items.length) { const k = i++; out[k] = await fn(items[k]); } }));
  return out;
}

// Some sites answer automated visitors with a "success" that is not their real page: an empty
// shell, HTTP 202/204, or a bot-check page. Grading that would invent results (every content,
// contact and trust check would fail), so the audit stops and says it could not read the site.
// A real page almost always has a title or some text or links; a JavaScript-built page with a
// title still gets graded (its thin HTML is a real finding).
const BOT_CHECK = /^(robot check|just a moment\b|attention required|access denied|are you a (human|robot)|security check|verify(ing)? (you are|that you are) human|captcha|pardon our interruption|request blocked)/i;
export function unreadablePage(status, html, url) {
  const host = (() => { try { return new URL(url).host; } catch { return 'The site'; } })();
  const why = `${host} did not show us its real homepage, so we could not check it. Some sites send automated visitors a blank or "are you a robot?" page instead of the page people see. If AI crawlers get that page too, they cannot read the business either.`;
  if (status === 202 || status === 204) return why;
  const t = H.title(html || '');
  if (BOT_CHECK.test(t)) return why;
  if (!t && H.words(H.visibleText(html || '')).length < 25 && H.links(html || '', url).length < 3) return why;
  return null;
}

export async function gather(input, deps = {}) {
  const fx = { fetch: deps.fetch || fetch, resolve: deps.resolve, cache: new Map() };
  if (!fx.resolve) delete fx.resolve;
  const env = deps.env || {};
  const start = normalizeUrl(input.url);
  let homeRes;
  try {
    homeRes = await safeFetch(start, fx);
  } catch (e) {
    if (e instanceof BlockedUrlError) return { error: e.message, blocked: true };
    if (start.protocol === 'https:') { // some small sites still only answer on http
      try { const h = new URL(start.href); h.protocol = 'http:'; homeRes = await safeFetch(h, fx); } catch { /* fall through */ }
    }
    if (!homeRes) return { error: `We could not reach ${start.host}. It may be down, slow (over ${LIMITS.fetchTimeoutMs / 1000} s) or blocking automated visitors.` };
  }
  const ctype = homeRes.headers.get('content-type') || '';
  if (homeRes.status >= 400) {
    return { error: `${new URL(homeRes.url).host} answered our check with HTTP ${homeRes.status}, so we could not read the page.${homeRes.status === 403 || homeRes.status === 429 ? ' A firewall may be blocking automated visitors, which can also block AI crawlers.' : ''}` };
  }
  if (ctype && !/html|xml/i.test(ctype)) return { error: `The address returned ${ctype.split(';')[0]}, not a web page.` };

  const unreadable = unreadablePage(homeRes.status, homeRes.body, homeRes.url);
  if (unreadable) return { error: unreadable, unreadable: true };

  const home = { url: homeRes.url, status: homeRes.status, ms: homeRes.ms, bytes: homeRes.bytes, html: homeRes.body, headers: lowerHeaders(homeRes.headers) };
  const origin = new URL(home.url).origin;
  // scope comes from the address typed (a redirect from / to /en/ or /home/ must not narrow the audit)
  const typed = scopeOf(start);
  const scope = typed !== '/' && new URL(home.url).pathname.startsWith(typed) && !/^\/(home|index|en|en-us|default)\/$/i.test(typed) ? typed : '/';
  const small = { maxBytes: 200_000 };

  const robotsP = safeFetch(origin + '/robots.txt', fx, { ...small, accept: 'text/plain,*/*' })
    .then((r) => ({ status: r.status, text: r.status < 300 ? r.body : '' })).catch((e) => ({ error: e instanceof BlockedUrlError ? e.message : 'no response' }));
  const httpP = home.url.startsWith('https:')
    ? safeFetch('http://' + new URL(home.url).host + '/', fx, { maxBytes: 32_000 }).then((r) => r.url.startsWith('https:')).catch(() => null)
    : Promise.resolve(false);
  const botsP = Promise.all(BOT_UAS.map((b) => safeFetch(home.url, fx, { userAgent: b.ua, maxBytes: 32_000 })
    .then((r) => ({ token: b.token, status: r.status })).catch(() => ({ token: b.token, status: 0 }))))
    .then((list) => list.filter((x) => x.status)); // a timeout is not evidence of blocking
  const placesP = env.GOOGLE_PLACES_API_KEY ? placesAllowed(env).then((ok) => (ok ? places(input, home.url, env.GOOGLE_PLACES_API_KEY, fx.fetch) : { error: 'our daily limit of Google lookups was reached; it resets within 24 hours' })) : Promise.resolve(null);
  const psiP = env.PAGESPEED_API_KEY ? pagespeed(home.url, env.PAGESPEED_API_KEY, fx.fetch) : Promise.resolve(null);

  const robots = await robotsP;
  const sitemap = await findSitemap(origin, robots, fx);

  // inner pages: the most useful internal links, then sitemap entries
  const host = new URL(home.url).hostname.replace(/^www\./, '');
  const cand = new Map();
  const ind = String(input.industry || '').toLowerCase().split(/\W+/).filter((w) => w.length > 3);
  const consider = (u, text, fromHome) => {
    try {
      const x = new URL(u, home.url);
      if (!/^https?:$/.test(x.protocol) || x.hostname.replace(/^www\./, '') !== host || !x.pathname.startsWith(scope)) return;
      if (/\.(pdf|jpe?g|png|gif|webp|svg|zip|mp4|mp3|docx?|xlsx?)$/i.test(x.pathname) || SKIP_PATH.test(x.pathname)) return;
      x.hash = ''; x.search = '';
      const key = x.href.replace(/\/$/, '');
      if (key === home.url.replace(/\/$/, '') || key === origin) return;
      const t = String(text || '').trim();
      const kind = (KINDS.find((k) => k.re.test(x.pathname) || (t && k.text.test(t))) || {}).kind || (ind.some((w) => x.pathname.toLowerCase().includes(w)) ? 'service' : 'other');
      const depth = x.pathname.slice(scope.length - 1).split('/').filter(Boolean).length;
      // a single location's page (with its address and phone) beats the /locations/ list page
      const p = (fromHome ? 3 : 0) - depth + (kind === 'location' && /\/(locations?|offices?|our-locations)\/[^/]+/i.test(x.pathname) ? 6 : 0);
      const prev = cand.get(key);
      if (!prev) cand.set(key, { url: x.href, kind, p });
      else { prev.p = Math.max(prev.p, p); if (prev.kind === 'other') prev.kind = kind; }
    } catch { /* skip */ }
  };
  for (const l of H.links(home.html, home.url)) if (l.url) consider(l.url.href, l.text, true);
  for (const u of (sitemap.urls || []).slice(0, 300)) consider(u, '', false);
  const ranked = [...cand.values()].sort((a, b) => b.p - a.p);
  const want = LIMITS.maxPagesPerAudit - 1;
  const picks = [];
  for (const k of KINDS) { const c = ranked.find((x) => x.kind === k.kind); if (c) picks.push(c); }
  // then a few more service and location pages, then anything else linked from the homepage
  const more = (kind, n) => ranked.filter((x) => x.kind === kind && !picks.includes(x)).slice(0, n).forEach((x) => picks.push(x));
  more('service', 2); more('location', 1);
  for (const x of ranked) if (picks.length < want * 2 && !picks.includes(x) && x.kind !== 'reviews') picks.push(x);
  const chosen = picks.slice(0, want).map((c) => c.url);
  // pages marked noindex (meta robots or X-Robots-Tag) are left out: search engines and AI tools
  // do not use them, so their text (a sample report, a thank-you page) says nothing about the business
  const noindex = (r) => /noindex/i.test(r.headers.get('x-robots-tag') || '') || /noindex/i.test(H.meta(r.body || '', 'robots') || '');
  const inner = await pool(chosen, 4, (u) => safeFetch(u, fx, { maxBytes: 1_000_000 }).then((r) => (r.status === 200 && /html/i.test(r.headers.get('content-type') || 'text/html') && !noindex(r) ? { url: r.url, html: r.body } : null)).catch(() => null));
  const seen = new Set([home.url]);
  const pages = [{ url: home.url, html: home.html }];
  for (const p of inner) if (p && !seen.has(p.url)) { seen.add(p.url); pages.push(p); }

  const [httpToHttps, botAccess, placesRes, psi] = await Promise.all([httpP, botsP, placesP, psiP]);
  return { input, home, scope, httpToHttps, robots, sitemap, pages, botAccess, places: placesRes, pagespeed: psi };
}

async function findSitemap(origin, robots, fx) {
  const fromRobots = robots && !robots.error && robots.text ? parseRobots(robots.text).sitemaps : [];
  const tried = [];
  const cands = [...new Set([...fromRobots.slice(0, 2), origin + '/sitemap.xml', origin + '/sitemap_index.xml', origin + '/wp-sitemap.xml'])];
  for (const u of cands.slice(0, 4)) {
    tried.push(u.replace(origin, '') || u);
    try {
      const r = await safeFetch(u, fx, { maxBytes: 1_000_000, accept: 'application/xml,text/xml,*/*' });
      if (r.status !== 200 || !/<(urlset|sitemapindex)\b/i.test(r.body)) continue;
      const locs = [...r.body.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/gi)].map((m) => H.decodeEntities(m[1]));
      const index = /<sitemapindex\b/i.test(r.body);
      let urls = index ? [] : locs;
      if (index && locs[0]) {
        try {
          const c = await safeFetch(locs.find((l) => /page|post|service/i.test(l)) || locs[0], fx, { maxBytes: 1_000_000 });
          urls = [...c.body.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/gi)].map((m) => H.decodeEntities(m[1]));
        } catch { /* keep index only */ }
      }
      return { ok: true, url: r.url, count: locs.length, index, urls, inRobots: fromRobots.length > 0, tried };
    } catch { /* try next */ }
  }
  return { ok: false, tried, urls: [] };
}

// Every audit makes one Places lookup, so the audits saved in the last 24 hours are the count.
export async function placesAllowed(env, now = Date.now()) {
  if (!env.DB) return true;
  try {
    const r = await env.DB.prepare('SELECT COUNT(*) AS n FROM audits WHERE created_at > ?').bind(now - 86_400_000).first();
    return (r?.n ?? 0) < LIMITS.placesLookupsPerDay;
  } catch { return false; } // if we cannot count, do not spend
}

// Google Places API (New) text search. Only fixed Google endpoints, so no SSRF guard needed.
export async function places(input, siteUrl, key, fetchImpl = fetch) {
  try {
    const r = await fetchImpl('https://places.googleapis.com/v1/places:searchText', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-goog-api-key': key,
        'x-goog-fieldmask': 'places.displayName,places.formattedAddress,places.nationalPhoneNumber,places.rating,places.userRatingCount,places.websiteUri,places.googleMapsUri',
      },
      body: JSON.stringify({ textQuery: `${input.name} ${input.city}${input.state ? ' ' + input.state : ''}`, maxResultCount: 5 }),
      signal: AbortSignal.timeout(8000),
    });
    if (!r.ok) return { error: `Google answered HTTP ${r.status}` };
    const j = await r.json();
    const host = new URL(siteUrl).hostname.replace(/^www\./, '');
    const list = (j.places || []).map((p) => ({ name: p.displayName?.text || '', address: p.formattedAddress || '', phone: p.nationalPhoneNumber || '', rating: p.rating, count: p.userRatingCount ?? 0, website: p.websiteUri || '', mapsUri: p.googleMapsUri || '' }));
    const sameSite = (p) => { try { return new URL(p.website).hostname.replace(/^www\./, '') === host; } catch { return false; } };
    const want = normName(input.name);
    const match = list.find(sameSite) || list.find((p) => normName(p.name) === want) || list.find((p) => want && (normName(p.name).includes(want) || want.includes(normName(p.name))));
    if (match && !Number.isFinite(match.rating)) match.rating = undefined;
    return { match: match || null };
  } catch (e) {
    return { error: e.name === 'TimeoutError' ? 'timed out' : 'request failed' };
  }
}

export async function pagespeed(url, key, fetchImpl = fetch) {
  try {
    const r = await fetchImpl(`https://www.googleapis.com/pagespeedonline/v5/runPagespeed?url=${encodeURIComponent(url)}&strategy=mobile&category=performance&key=${encodeURIComponent(key)}`, { signal: AbortSignal.timeout(25000) });
    if (!r.ok) return { error: `HTTP ${r.status}` };
    const j = await r.json();
    const s = j.lighthouseResult?.categories?.performance?.score;
    if (typeof s !== 'number') return { error: 'no score returned' };
    return { score: Math.round(s * 100), lcpMs: j.lighthouseResult?.audits?.['largest-contentful-paint']?.numericValue || null };
  } catch (e) {
    return { error: e.name === 'TimeoutError' ? 'timed out after 25 s' : 'request failed' };
  }
}

export async function runAudit(rawInput, deps = {}) {
  const input = cleanInput(rawInput);
  const errors = validateInput(input);
  if (Object.keys(errors).length) return { ok: false, errors };
  const snap = await gather(input, deps);
  if (snap.error) return { ok: false, error: snap.error };
  const findings = runChecks(snap);
  const s = score(findings);
  return {
    ok: true,
    input,
    finalUrl: snap.home.url,
    checkedAt: new Date().toISOString(),
    pagesChecked: snap.pages.map((p) => p.url),
    score: s.overall,
    categories: s.categories,
    potential: potential(findings),
    findings,
  };
}
