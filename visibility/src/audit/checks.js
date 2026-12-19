// The audit checks. Every function takes the site snapshot gathered by audit/index.js and returns
// one finding: { id, cat, title, status: pass|warn|fail|skip, found, why, fix, weight, effort }.
// Rules: report only what we observed. When a check could not run, status is "skip" and `found`
// says why. Nothing here guesses or invents a number.

import * as H from './html.js';
import { parseRobots, isAllowed, AI_BOTS } from './robots.js';
import { flatten, typesOf, isLocalType, text, addressOf, first } from './schema.js';
import { normPhone, fmtPhone, phonesInText, phonesInTelLinks, streetsInText, normStreet, zipsInText, specifics, fluff, normName, slug, industryTerms } from './extract.js';

const F = (id, cat, weight, effort, title) => (status, found, why, fix) => ({ id, cat, weight, effort, title, status, found, why, fix });
const list = (a, n = 6) => (a.length > n ? a.slice(0, n).join(', ') + ` and ${a.length - n} more` : a.join(', '));
const plural = (n, w, ws = w + 's') => `${n} ${n === 1 ? w : ws}`;
const cap = (s) => String(s).replace(/^./, (c) => c.toUpperCase());
const pathOf = (u) => { try { return new URL(u).pathname; } catch { return ''; } };

// shared derived data, computed once per snapshot
export function derive(snap) {
  if (snap._d) return snap._d;
  const pages = snap.pages || [];
  const home = pages[0] || { url: snap.home?.url, html: snap.home?.html || '' };
  const homeHost = (() => { try { return new URL(home.url).hostname.replace(/^www\./, ''); } catch { return ''; } })();
  const scope = snap.scope || '/';
  const internal = (u) => u && /^https?:$/.test(u.protocol) && u.hostname.replace(/^www\./, '') === homeHost && u.pathname.startsWith(scope);
  const allLinks = pages.flatMap((p) => H.links(p.html, p.url));
  const blocks = pages.flatMap((p) => H.jsonLd(p.html).map((b) => ({ ...b, page: p.url })));
  const nodes = flatten(blocks);
  const texts = pages.map((p) => H.visibleText(p.html));
  const allText = texts.join(' \n ');
  const internalUrls = new Set();
  for (const l of allLinks) if (internal(l.url)) internalUrls.add(l.url.origin + l.url.pathname.replace(/\/*$/, '/'));
  for (const u of snap.sitemap?.urls || []) { try { const x = new URL(u); if (internal(x)) internalUrls.add(x.origin + x.pathname.replace(/\/*$/, '/')); } catch { /* skip */ } }
  const d = { pages, home, homeHost, scope, internal, allLinks, blocks, nodes, texts, allText, internalUrls: [...internalUrls], homeText: texts[0] || '' };
  snap._d = d;
  return d;
}

// ---------- 1. Crawlability ----------

export function checkHttps(snap) {
  const f = F('crawl-https', 'crawl', 3, 'quick', 'Secure HTTPS connection');
  const url = snap.home?.url || '';
  if (!url) return f('skip', 'We could not load the homepage, so HTTPS could not be checked.', '', '');
  if (url.startsWith('https:')) {
    if (snap.httpToHttps === false) return f('warn', 'The site works over HTTPS, but the plain http:// address does not redirect to it.', 'Some links and directories still use http://. Without a redirect, visitors and crawlers can land on the insecure version.', 'Add a permanent (301) redirect from http:// to https:// at your host or CDN.');
    return f('pass', `The site loads over HTTPS (${new URL(url).host}).`, 'Browsers flag insecure sites, and search engines prefer secure pages.', 'Nothing to fix.');
  }
  return f('fail', 'The homepage loads over plain http://, not HTTPS.', 'Browsers show “Not secure”, which costs trust, and search engines and AI tools favour secure sources.', 'Install a free TLS certificate (most hosts offer one) and redirect every http:// address to https://.');
}

export function checkRobots(snap) {
  const f = F('crawl-ai-bots', 'crawl', 6, 'quick', 'AI crawlers allowed in robots.txt');
  const r = snap.robots;
  if (!r || r.error) return f('skip', `We could not read robots.txt${r?.error ? ` (${r.error})` : ''}.`, '', '');
  if (r.status === 404 || r.status === 410) return f('pass', 'There is no robots.txt file, so all crawlers are allowed by default.', 'AI assistants can only describe pages their crawlers are allowed to read.', 'Optional: add a robots.txt that lists your sitemap.');
  if (r.status >= 500) return f('warn', `robots.txt returned a server error (HTTP ${r.status}).`, 'Google treats a robots.txt server error as “do not crawl anything” until it recovers.', 'Fix the server error so robots.txt returns 200 (or 404 if you do not want one).');
  if (r.status >= 400) return f('pass', `robots.txt returned HTTP ${r.status}, which crawlers treat as “no rules”.`, 'AI assistants can only describe pages their crawlers are allowed to read.', 'Optional: serve a robots.txt that lists your sitemap.');
  const parsed = parseRobots(r.text);
  const blocked = AI_BOTS.filter((b) => !isAllowed(parsed, b.token, '/').allowed);
  const searchFacing = ['OAI-SearchBot', 'ChatGPT-User', 'PerplexityBot', 'Googlebot', 'Bingbot'];
  const hard = blocked.filter((b) => searchFacing.includes(b.token));
  const names = (a) => list(a.map((b) => b.token));
  if (!blocked.length) return f('pass', `robots.txt allows all ${AI_BOTS.length} crawlers we check (${names(AI_BOTS)}).`, 'AI assistants can only describe pages their crawlers are allowed to read.', 'Nothing to fix.');
  const detail = blocked.map((b) => `${b.token}: ${b.why}`).join(' ');
  if (hard.length) return f('fail', `robots.txt blocks ${names(hard)}${blocked.length > hard.length ? `, and also ${names(blocked.filter((b) => !hard.includes(b)))}` : ''} from your whole site.`, `These crawlers decide whether you can be found and cited in search and AI answers. ${detail}`, `Remove the “Disallow: /” rule for ${names(hard)} in robots.txt (or the matching setting in your host’s “block AI bots” option).`);
  return f('warn', `robots.txt blocks ${names(blocked)} from your whole site.`, `${detail} Blocking training crawlers is a legitimate business choice, but it can mean these tools know less about you.`, `If you want to be described by these assistants, remove the “Disallow: /” rule for ${names(blocked)}.`);
}

export function checkBotAccess(snap) {
  const f = F('crawl-firewall', 'crawl', 3, 'quick', 'Firewall lets AI crawlers in');
  const a = snap.botAccess;
  if (!a || !a.length) return f('skip', 'This check did not run.', '', '');
  const denied = a.filter((x) => x.status === 401 || x.status === 403 || x.status === 429 || x.status === 503);
  if (!denied.length) return f('pass', `Your homepage answered normally when we identified as ${list(a.map((x) => x.token))}.`, 'Some hosts and CDNs block AI crawlers at the firewall, separately from robots.txt.', 'Nothing to fix.');
  return f('warn', `Your server refused requests that identified as ${list(denied.map((x) => `${x.token} (HTTP ${x.status})`))}, while a normal browser request worked.`, 'A firewall or “bot fight” setting may be blocking AI crawlers even if robots.txt allows them. (Real crawlers come from their own IP addresses, so confirm in your host’s firewall logs.)', 'In your CDN or host settings (for example Cloudflare “Block AI bots” or a security plugin), allow the AI crawlers you want to reach you.');
}

export function checkSitemap(snap) {
  const f = F('crawl-sitemap', 'crawl', 4, 'quick', 'XML sitemap');
  const s = snap.sitemap;
  if (!s) return f('skip', 'This check did not run.', '', '');
  if (s.ok) return f('pass', `Found a sitemap at ${s.url} listing ${plural(s.count, 'address', 'addresses')}${s.index ? ' (a sitemap index)' : ''}.`, 'A sitemap tells crawlers every page you want found, including ones not linked from your menu.', s.inRobots ? 'Nothing to fix.' : 'Also add a “Sitemap:” line to robots.txt so every crawler finds it.');
  return f('fail', `No valid XML sitemap found (we tried ${list(s.tried || [])}).`, 'Without a sitemap, crawlers only find pages they stumble on through links, and may miss your service and area pages.', 'Create /sitemap.xml (most website builders and SEO plugins do this with one setting), then list it in robots.txt and Google Search Console.');
}

export function checkIndexable(snap) {
  const f = F('crawl-indexable', 'crawl', 4, 'quick', 'Homepage can be indexed');
  const html = snap.home?.html || '';
  const metaRobots = (H.meta(html, 'robots') || '').toLowerCase();
  const xRobots = (snap.home?.headers?.['x-robots-tag'] || '').toLowerCase();
  if (metaRobots.includes('noindex') || xRobots.includes('noindex')) {
    return f('fail', `Your homepage tells search engines not to index it (${metaRobots.includes('noindex') ? `meta robots “${metaRobots}”` : `X-Robots-Tag “${xRobots}”`}).`, 'A “noindex” page is dropped from Google and from the AI answers built on search results.', 'Remove “noindex” from the homepage (often a leftover “discourage search engines” setting from when the site was built).');
  }
  const canon = H.canonical(html);
  if (canon) {
    try {
      const c = new URL(canon, snap.home.url);
      if (c.hostname.replace(/^www\./, '') !== new URL(snap.home.url).hostname.replace(/^www\./, '')) {
        return f('warn', `The homepage’s canonical tag points to a different site: ${c.host}.`, 'A canonical tag tells search engines which address is the real one. Pointing it elsewhere can hand your ranking to another domain.', `Set the canonical tag to your own address (${new URL(snap.home.url).origin}/).`);
      }
    } catch { /* invalid canonical: ignore */ }
  }
  return f('pass', 'Your homepage allows indexing (no “noindex” found).', 'A page has to be indexed before search engines or AI answers can use it.', 'Nothing to fix.');
}

export function checkMobile(snap) {
  const f = F('crawl-mobile', 'crawl', 3, 'quick', 'Mobile-friendly setup');
  const vp = H.meta(snap.home?.html || '', 'viewport');
  if (vp === null) return f('fail', 'The homepage has no mobile viewport tag.', 'Without it, phones show a shrunken desktop page. Most local searches happen on phones, and Google indexes the mobile version of your site.', 'Add <meta name="viewport" content="width=device-width, initial-scale=1"> to every page, and check the layout on a phone.');
  const v = vp.toLowerCase();
  if (!v.includes('width=device-width')) return f('warn', `The viewport tag is “${vp}”, which does not use the device width.`, 'Phones may render the page at a fixed desktop width.', 'Use content="width=device-width, initial-scale=1".');
  if (/user-scalable\s*=\s*(no|0)|maximum-scale\s*=\s*1(\.0)?\b/.test(v)) return f('warn', 'The viewport tag stops visitors from zooming in.', 'Blocking zoom makes the site hard to read for people with low vision and is flagged by accessibility checks.', 'Remove user-scalable=no and maximum-scale=1 from the viewport tag.');
  return f('pass', 'The homepage has a proper mobile viewport tag. (This is a basic check, not a full test on a real phone.)', 'Google indexes the mobile version of your site.', 'Nothing to fix.');
}

export function checkSpeed(snap) {
  const f = F('crawl-speed', 'crawl', 2, 'project', 'Server response time');
  const ms = snap.home?.ms, kb = Math.round((snap.home?.bytes || 0) / 1024);
  if (!Number.isFinite(ms)) return f('skip', 'We could not time the homepage.', '', '');
  const note = `Your homepage HTML (${kb} KB) arrived in ${(ms / 1000).toFixed(2)} s from our server. This measures the server, not full page load in a browser.`;
  const why = 'Slow servers get crawled less often and lose impatient visitors.';
  if (ms <= 1200 && kb <= 600) return f('pass', note, why, 'Nothing to fix.');
  if (ms <= 3000) return f('warn', note, why, kb > 600 ? 'The HTML itself is large: remove inline page-builder bloat and unused scripts.' : 'Turn on page caching at your host or a CDN, and review slow plugins.');
  return f('fail', note, why, 'Enable caching and a CDN, upgrade from bargain shared hosting, and remove slow plugins. We can measure full page speed with Google PageSpeed on the call.');
}

export function checkPageSpeed(snap) {
  const f = F('crawl-pagespeed', 'crawl', 3, 'project', 'Google PageSpeed (mobile)');
  const p = snap.pagespeed;
  if (!p) return f('skip', 'Not run: Google PageSpeed is not configured on this server.', '', '');
  if (p.error) return f('skip', `Google PageSpeed did not return a result (${p.error}).`, '', '');
  const found = `Google PageSpeed mobile performance score: ${p.score}/100${p.lcpMs ? `, largest content shown after ${(p.lcpMs / 1000).toFixed(1)} s` : ''}.`;
  const why = 'Google uses page experience as a ranking signal, and slow mobile pages lose visitors.';
  if (p.score >= 90) return f('pass', found, why, 'Nothing to fix.');
  if (p.score >= 50) return f('warn', found, why, 'Compress and resize images, defer non-essential scripts, and enable caching.');
  return f('fail', found, why, 'Compress and resize images, remove unused plugins and scripts, enable caching and a CDN.');
}

// ---------- 2. Structured data ----------

export function checkSchemaValid(snap) {
  const f = F('schema-valid', 'schema', 3, 'quick', 'Structured data present and readable');
  const { blocks, nodes } = derive(snap);
  const bad = blocks.filter((b) => !b.ok || b.repaired);
  if (!blocks.length) {
    const micro = derive(snap).pages.flatMap((p) => H.microdataTypes(p.html));
    if (micro.length) return f('warn', `No JSON-LD found, but the pages use older microdata markup (${list([...new Set(micro)])}).`, 'Google recommends JSON-LD; it is easier to keep correct and complete.', 'Move the markup to a JSON-LD block in the page head.');
    return f('fail', `No structured data (JSON-LD) found on the ${plural(derive(snap).pages.length, 'page')} we checked.`, 'Structured data states your business facts (name, address, phone, hours, services) in a format machines read without guessing.', 'Add a JSON-LD block with LocalBusiness markup (we do this as part of every package).');
  }
  const types = [...new Set(nodes.flatMap(typesOf))];
  if (bad.length) {
    const where = list([...new Set(bad.map((b) => pathOf(b.page) || '/'))], 3);
    const good = blocks.length - bad.length;
    const kind = bad.some((b) => b.repaired) ? 'a syntax error (for example a line break inside a text value or a trailing comma)' : 'a syntax error';
    return f(good ? 'warn' : 'fail', `${plural(bad.length, 'structured data block')} on ${where} ${bad.length === 1 ? 'has' : 'have'} ${kind}: ${bad[0].error}.${good ? ` The other ${plural(good, 'block')} read fine${types.length ? ` (${list(types)})` : ''}.` : ''}`, 'Strict readers skip a block with a syntax error, so the facts in it may never be used.', `Fix the JSON on ${where} (often a line break inside a description, a trailing comma or an unescaped quote), then test the page with Google’s Rich Results Test.`);
  }
  return f('pass', `Found ${plural(blocks.length, 'readable JSON-LD block')} with these types: ${list(types) || 'none'}.`, 'Readable structured data lets machines read your facts without guessing.', 'Nothing to fix.');
}

export function checkLocalBusiness(snap) {
  const f = F('schema-localbusiness', 'schema', 6, 'quick', 'LocalBusiness markup');
  const { nodes } = derive(snap);
  const lb = nodes.find((n) => typesOf(n).some(isLocalType));
  const org = nodes.find((n) => typesOf(n).some((t) => t === 'Organization' || t === 'Corporation'));
  if (!lb) return f('fail', `No LocalBusiness markup (or a type of it such as Plumber, Dentist or Restaurant) was found on the ${plural(derive(snap).pages.length, 'page')} we read${org ? '. There is Organization markup, which names the company but not where it is or how to reach it' : ''}.`, 'This is the markup that tells Google and AI tools what kind of business you are, where you are, and how to reach you.', 'Add LocalBusiness JSON-LD (use the most specific type) with name, address, telephone, url, opening hours, area served and sameAs links to your profiles.');
  const a = addressOf(lb);
  const missing = [];
  if (!text(lb.name)) missing.push('name');
  if (!(a && (a.street || a.city)) && !lb.areaServed) missing.push('address or areaServed');
  if (!text(lb.telephone)) missing.push('telephone');
  const nice = ['url', 'openingHoursSpecification', 'image', 'sameAs', 'geo', 'priceRange'].filter((k) => !lb[k] && !(k === 'openingHoursSpecification' && lb.openingHours));
  const type = typesOf(lb).join('/');
  const broken = derive(snap).blocks.some((b) => b.repaired && flatten([b]).includes(lb));
  if (broken) return f('warn', `Found ${type} markup for “${text(lb.name) || 'your business'}”, but it sits in a block with a syntax error, so strict readers skip it.${missing.length ? ` It is also missing ${list(missing)}.` : ''}`, 'This is the markup that tells Google and AI tools what kind of business you are, where you are, and how to reach you. It only helps if it can be read.', `Fix the syntax error in that block (see “Structured data present and readable”)${missing.length ? `, and add ${list(missing)}` : ''}.`);
  if (missing.length) return f('warn', `Found ${type} markup, but it is missing ${list(missing)}.`, 'Incomplete markup leaves machines guessing about the facts that matter most for local searches.', `Add ${list(missing)}${nice.length ? `, and ideally ${list(nice)}` : ''}.`);
  if (nice.length > 2) return f('warn', `Found ${type} markup with name, address and phone, but without ${list(nice)}.`, 'Hours, photos and profile links help assistants answer “are they open now?” and confirm you are the same business everywhere.', `Add ${list(nice)}.`);
  return f('pass', `Found complete ${type} markup for “${text(lb.name)}”.`, 'This tells machines exactly who you are, where, and how to reach you.', 'Nothing to fix. Keep it in sync when hours or phone numbers change.');
}

export function checkOrganization(snap) {
  const f = F('schema-organization', 'schema', 2, 'quick', 'Organization markup (logo and profiles)');
  const { nodes } = derive(snap);
  const org = nodes.find((n) => typesOf(n).some((t) => t === 'Organization' || t === 'Corporation' || isLocalType(t)));
  if (!org) return f('fail', 'No Organization markup was found.', 'Organization markup links your logo, website and official profiles together as one business.', 'Add Organization (or LocalBusiness) JSON-LD with name, url, logo and sameAs links to your Google, Facebook, Yelp and industry profiles.');
  const missing = ['url', 'logo', 'sameAs'].filter((k) => !org[k] && !(k === 'logo' && org.image));
  if (missing.length) return f('warn', `Organization details are missing ${list(missing)}.`, 'sameAs links tell machines which profiles across the web are yours, which builds a consistent picture of your business.', `Add ${list(missing)} to your Organization or LocalBusiness markup.`);
  return f('pass', `Organization details include url, logo and ${plural([].concat(org.sameAs).length, 'profile link')}.`, 'This ties your profiles across the web to one business.', 'Nothing to fix.');
}

export function checkFaqSchema(snap) {
  const f = F('schema-faq', 'schema', 4, 'quick', 'FAQPage markup');
  const { nodes } = derive(snap);
  const faq = nodes.filter((n) => typesOf(n).includes('FAQPage'));
  const qs = nodes.filter((n) => typesOf(n).includes('Question'));
  const valid = qs.filter((q) => text(q.name) && first(q.acceptedAnswer) && text(first(q.acceptedAnswer).text));
  if (faq.length && valid.length) return f('pass', `Found FAQPage markup with ${plural(valid.length, 'answered question')}.`, 'Question-and-answer markup states your answers in exactly the shape AI assistants use. (Google now shows FAQ rich results only for a few site types, but the markup still helps machines read your answers.)', 'Nothing to fix. Add questions as customers ask new ones.');
  if (faq.length) return f('warn', 'Found FAQPage markup, but its questions are missing answer text.', 'Questions without acceptedAnswer text are ignored.', 'Give every Question an acceptedAnswer with the full answer text, matching what is visible on the page.');
  return f('warn', 'No FAQPage markup found.', 'Customers ask assistants questions (“how much does a water heater cost in Tulsa?”). A visible FAQ with matching markup gives them your answer to quote.', 'Write 8 to 15 real customer questions with short, specific answers on a visible FAQ page, then add FAQPage JSON-LD that matches it word for word.');
}

export function checkServiceSchema(snap) {
  const f = F('schema-service', 'schema', 3, 'quick', 'Service markup');
  const { nodes } = derive(snap);
  const svc = nodes.filter((n) => typesOf(n).some((t) => t === 'Service' || t === 'OfferCatalog' || t === 'Offer'));
  const viaBiz = nodes.some((n) => n.hasOfferCatalog || n.makesOffer);
  if (svc.length || viaBiz) {
    const names = svc.map((s) => text(s.name) || text(s.serviceType) || text(s.itemOffered)).filter(Boolean);
    return f('pass', `Found service markup${names.length ? ` (${list([...new Set(names)])})` : ''}.`, 'Service markup lists exactly what you offer, so assistants can match you to specific requests.', 'Nothing to fix.');
  }
  return f('warn', 'No Service markup found.', 'When someone asks for a specific job (“emergency drain cleaning”), markup naming that service makes the match explicit.', 'Add Service JSON-LD on each service page with name, serviceType, provider (your business) and areaServed.');
}

export function checkReviewSchema(snap) {
  const f = F('schema-review', 'schema', 2, 'quick', 'Review and rating markup');
  const { nodes } = derive(snap);
  const agg = nodes.find((n) => typesOf(n).includes('AggregateRating') || n.aggregateRating);
  const reviews = nodes.filter((n) => typesOf(n).includes('Review'));
  if (agg) {
    const r = typesOf(agg).includes('AggregateRating') ? agg : first(agg.aggregateRating);
    const v = Number(text(r.ratingValue)), c = Number(text(r.reviewCount) || text(r.ratingCount));
    if (!Number.isFinite(v) || !Number.isFinite(c) || !c) return f('warn', 'Found rating markup, but it is missing a valid ratingValue or reviewCount.', 'Incomplete rating markup is ignored.', 'Include ratingValue and reviewCount, and only show reviews customers actually wrote.');
    return f('pass', `Found rating markup: ${v} from ${plural(c, 'review')} (as stated on your own site).`, 'Ratings in markup help machines summarise your reputation. Google does not show stars for reviews a business publishes about itself, so your Google reviews still matter most.', 'Nothing to fix. Keep the numbers current.');
  }
  if (reviews.length) return f('pass', `Found ${plural(reviews.length, 'Review')} in markup.`, 'Review markup helps machines read testimonials.', 'Nothing to fix.');
  return f('warn', 'No review or rating markup found.', 'Marked-up testimonials help machines summarise your reputation (your Google reviews still matter most).', 'Mark up genuine customer testimonials with Review markup, with the author’s name and date.');
}

// ---------- 3. Content ----------

// "Acme Plumbing is a plumber serving Tulsa and nearby towns." (no "a dentist company", no "a HVAC")
export function exampleLine(input = {}) {
  const name = input.name || 'Your business';
  const words = String(input.industry || '').trim().split(/\s+/).filter(Boolean).map((w) => (/^[A-Z]{2,}$/.test(w) ? w : w.toLowerCase()));
  if (/^services?$/i.test(words[words.length - 1] || '')) words.pop();
  const last = (words[words.length - 1] || '').toLowerCase();
  const sing = (w) => (/ss$/.test(w) ? w : w.replace(/s$/, ''));
  const noun = /^(company|business|firm|practice|shop|office|clinic|agency|salon|studio|contractor|store|center|spa|gym|restaurant|bakery|cafe|dealer|dealership)s?$/.test(last)
    || /(er|or|ist|ian|ey|ant|ent)s?$/.test(last);
  if (words.length && noun) words[words.length - 1] = sing(words[words.length - 1]);
  const what = !words.length ? 'local business' : noun ? words.join(' ') : `${words.join(' ')} company`;
  const article = /^(hvac|[aeiou]|hour|honest)/i.test(what) && !/^(uni|use|one|euro)/i.test(what) ? 'an' : 'a';
  return `${name} is ${article} ${what} serving ${input.city || 'your city'} and nearby towns.`;
}

export function checkTitleMeta(snap) {
  const f = F('content-title', 'content', 3, 'quick', 'Page title and description');
  const html = snap.home?.html || '';
  const t = H.title(html), d = H.meta(html, 'description') || '';
  const terms = industryTerms(snap.input?.industry);
  const city = (snap.input?.city || '').toLowerCase();
  const tl = t.toLowerCase();
  const says = [];
  if (city && tl.includes(city)) says.push('your city');
  if (terms.some((w) => tl.includes(w))) says.push('what you do');
  if (!t) return f('fail', 'The homepage has no title tag.', 'The title is the first line search engines and AI tools read about the page.', `Add a title like “${cap(snap.input?.industry || 'Your service')} in ${snap.input?.city || 'Your City'} | ${snap.input?.name || 'Your Business'}”.`);
  const found = `Title: “${t.slice(0, 90)}”. ${d ? `Description: “${d.slice(0, 120)}${d.length > 120 ? '…' : ''}”.` : 'No meta description.'}`;
  if (says.length === 2 && d.length >= 50) return f('pass', found, 'A clear title and description tell machines what you do and where, in one line.', 'Nothing to fix.');
  const fixes = [];
  if (says.length < 2) fixes.push(`put ${says.includes('your city') ? 'what you do' : says.length ? 'your city' : 'what you do and your city'} in the title`);
  if (d.length < 50) fixes.push('write a one-sentence meta description (about 150 characters) saying what you do, where, and why to call');
  return f('warn', found, 'A clear title and description tell machines what you do and where, in one line.', fixes.join('; ').replace(/^./, (c) => c.toUpperCase()) + '.');
}

export function checkAnswerFirst(snap) {
  const f = F('content-answer-first', 'content', 5, 'quick', 'Answers who, what and where in the first lines');
  const html = snap.home?.html || '';
  const h1 = H.headings(html).find((h) => h.level === 1);
  const paras = H.paragraphs(H.mainOf(html)).filter((p) => p.split(/\s+/).length >= 8);
  const opening = ((h1 ? h1.text + ' ' : '') + (paras[0] || '') + ' ' + (paras[1] || '')).toLowerCase();
  if (!h1 && !paras.length) return f('fail', 'We found no main heading and no paragraph text on the homepage. The content may be loaded only by JavaScript, which many AI crawlers do not run.', 'AI assistants quote clear opening sentences. If the text is not in the HTML, they have nothing to quote.', 'Make sure your main heading and first paragraph are in the page HTML (server-rendered), saying what you do and where.');
  const city = (snap.input?.city || '').toLowerCase();
  const terms = industryTerms(snap.input?.industry);
  const hasCity = city && opening.includes(city);
  const hasWhat = terms.some((w) => opening.includes(w));
  const quote = `Main heading: “${h1 ? h1.text.slice(0, 80) : 'none'}”. First paragraph: “${(paras[0] || 'none').slice(0, 140)}${paras[0] && paras[0].length > 140 ? '…' : ''}”.`;
  const why = 'AI assistants lift short, direct statements. An opening like “We are a licensed plumber serving Tulsa since 2009” is easy to quote; a slogan is not.';
  const fix = `Open the homepage with one plain sentence: who you are, what you do, and where. For example: “${exampleLine(snap.input)}”`;
  if (hasCity && hasWhat) return f('pass', quote, why, 'Nothing to fix.');
  if (hasCity || hasWhat) return f('warn', quote + ` It mentions ${hasCity ? 'your city' : 'your service'} but not ${hasCity ? 'your service' : 'your city'}.`, why, fix);
  return f('fail', quote + ' It does not say what you do or where.', why, fix);
}

export function checkQuestions(snap) {
  const f = F('content-questions', 'content', 4, 'project', 'Content that answers real customer questions');
  const { pages, nodes } = derive(snap);
  const qHeads = new Set(pages.flatMap((p) => H.headings(p.html)).filter((h) => /\?\s*$/.test(h.text)).map((h) => h.text.toLowerCase()));
  for (const q of nodes.filter((n) => typesOf(n).includes('Question'))) if (text(q.name)) qHeads.add(text(q.name).toLowerCase());
  const n = qHeads.size;
  const why = 'People ask assistants full questions. Pages that ask and answer those same questions are the easiest for them to use as a source.';
  const sample = [...qHeads].slice(0, 3).map((q) => `“${q}”`).join(', ');
  if (n >= 5) return f('pass', `Found ${n} questions answered across the pages we checked, such as ${sample}.`, why, 'Nothing to fix. Keep adding questions customers ask on the phone.');
  if (n >= 1) return f('warn', `Found only ${plural(n, 'question')} answered (${sample}).`, why, 'Write down the 10 questions customers ask most on the phone (price ranges, timing, areas, guarantees) and answer each in 2 to 4 sentences on a FAQ page or on the matching service page.');
  return f('fail', 'Found no question-and-answer content on the pages we checked.', why, 'Write down the 10 questions customers ask most on the phone (price ranges, timing, areas, guarantees) and answer each in 2 to 4 sentences on a FAQ page.');
}

const SERVICE_PATH = /\/(services?|what-we-do|our-work|treatments?|procedures?|practice-areas?|solutions|repairs?|installations?|menu)(\/|$)/i;
const NOT_SERVICE = /\/(about|about-us|contact|contact-us|blog|news|privacy|privacy-policy|terms|careers|jobs|reviews?|testimonials?|faqs?|gallery|team|our-team|login|cart|shop|tag|category|author|wp-|feed|locations?|service-areas?|areas?-we-serve|cities|financing|coupons?|specials?|request-appointment|appointments?|schedule|book|get-a-quote|quote|estimate|sitemap|search|thank-you|accessibility)(\/|$)/i;
// words that show up in service page addresses across trades and practices ("/drain-sewer/", "/teeth-whitening/")
const SERVICE_WORDS = /(repair|replace|install|clean|inspect|maint|emergency|drain|sewer|leak|water-heater|furnace|boiler|heat|cool|air-cond|\bac\b|hvac|duct|roof|gutter|siding|window|door|paint|floor|remodel|kitchen|bath|basement|deck|fence|concrete|paving|landscap|lawn|tree|pest|termite|mold|restoration|plumb|electric|wiring|panel|generator|solar|lock|garage|appliance|pool|septic|well-|pump|moving|storage|towing|brake|tire|oil-change|transmission|engine|diagnostic|detail|collision|dent|implant|whitening|veneer|crown|orthodont|invisalign|braces|extraction|root-canal|cleaning|exam|cosmetic|pediatric|family|botox|filler|laser|facial|massage|chiropract|therapy|rehab|injury|divorce|custody|criminal|dui|estate|probate|bankruptcy|immigration|tax|bookkeep|account|payroll|insurance|mortgage|grooming|boarding|vaccin|haircut|color|balayage|nails?|wax|catering|wedding|residential|commercial)/i;

export function servicePages(snap) {
  const { internalUrls, allLinks, internal, scope } = derive(snap);
  const rel = (p) => (scope !== '/' && p.startsWith(scope) ? '/' + p.slice(scope.length) : p);
  const terms = industryTerms(snap.input?.industry);
  const found = new Set();
  const consider = (u, linkText = '') => {
    const p = rel(pathOf(u));
    if (p === '/' || NOT_SERVICE.test(p)) return;
    const segs = p.split('/').filter(Boolean);
    const last = (segs[segs.length - 1] || '').toLowerCase();
    if (SERVICE_PATH.test(p) && p.replace(SERVICE_PATH, '/').replace(/\/+$/, '').length > 1) found.add(u); // /services/drain-cleaning, not /services/
    else if (terms.some((w) => p.toLowerCase().includes(w))) found.add(u);
    else if (segs.length <= 2 && !/^\d+$/.test(last) && SERVICE_WORDS.test(last)) found.add(u); // /drain-sewer/, /teeth-whitening/
    else if (linkText && terms.some((w) => linkText.toLowerCase().includes(w))) found.add(u);
  };
  for (const u of internalUrls) consider(u);
  for (const l of allLinks) if (internal(l.url)) consider(l.url.origin + l.url.pathname.replace(/\/+$/, '/'), l.text);
  return [...found];
}

export function checkServicePages(snap) {
  const f = F('content-service-pages', 'content', 5, 'project', 'A page for each service');
  const sp = servicePages(snap);
  const why = 'One page per service gives assistants a specific source for each kind of job. One page listing everything is rarely quoted for any of them.';
  const fix = 'Give each main service its own page: what it is, who it is for, typical price range, how long it takes, the areas you cover, and 3 to 5 questions customers ask about it.';
  const shown = sp.slice(0, 4).map(pathOf).join(', ');
  if (sp.length >= 3) return f('pass', `Found ${sp.length} pages that look like individual service pages (${shown}${sp.length > 4 ? ', …' : ''}). Estimated from your links and sitemap.`, why, 'Nothing to fix. Make sure each one opens with a direct answer.');
  if (sp.length) return f('warn', `Found only ${plural(sp.length, 'page')} that ${sp.length === 1 ? 'looks' : 'look'} like a service page (${shown}). Estimated from your links and sitemap.`, why, fix);
  return f('fail', 'Found no individual service pages in your links or sitemap.', why, fix);
}

const AREA_PATH = /\/(service-areas?|areas?-we-serve|areas?-served|locations?|our-locations|offices?|cities|communities|where-we-work)(\/|$)/;

export function areaPagesOf(snap) {
  const d = derive(snap);
  if (d.area) return d.area;
  const { internalUrls, allLinks, internal } = d;
  const cs = slug(snap.input?.city || '');
  const out = new Set();
  for (const u of internalUrls) {
    const p = pathOf(u).toLowerCase();
    if (AREA_PATH.test(p) || (cs && cs.length > 2 && p.includes(cs))) out.add(u);
  }
  for (const l of allLinks) if (internal(l.url) && /areas? (we )?serve|service areas?|locations|our offices/i.test(l.text) && l.url.pathname.length > 1) out.add(l.url.origin + l.url.pathname.replace(/\/*$/, '/'));
  d.area = [...out];
  return d.area;
}

// several real locations: two or more location pages below a /locations/-style folder
const multiLocation = (snap) => areaPagesOf(snap).filter((u) => /\/(locations?|offices?|our-locations)\/[^/]+/.test(pathOf(u))).length >= 2;

export function checkServiceArea(snap) {
  const f = F('content-service-area', 'content', 4, 'project', 'Service-area pages');
  const { allText } = derive(snap);
  const city = snap.input?.city || '';
  const areaPages = new Set(areaPagesOf(snap));
  const mentionsCity = city && allText.toLowerCase().includes(city.toLowerCase());
  const why = 'When someone asks for “a roofer in Broken Arrow”, assistants look for pages that clearly connect you to that town.';
  const fix = `Create a page for each town you really serve (start with ${city || 'your main city'}), with local details: neighbourhoods, typical jobs there, travel times, and a review from a customer in that town. Avoid copy-pasted pages with only the town name changed.`;
  if (areaPages.size) return f('pass', `Found ${plural(areaPages.size, 'service-area or location page')} (${[...areaPages].slice(0, 3).map(pathOf).join(', ')}).`, why, 'Nothing to fix. Make sure each area page has unique local detail.');
  if (mentionsCity) return f('warn', `Your site mentions ${city}, but we found no dedicated service-area pages.`, why, fix);
  return f('fail', city ? `We did not find “${city}” anywhere on the pages we checked.` : 'No city was entered, and we found no service-area pages.', why, fix);
}

export function checkSpecifics(snap) {
  const f = F('content-specifics', 'content', 4, 'quick', 'Specific details instead of fluff');
  const { allText } = derive(snap);
  const s = specifics(allText), fl = fluff(allText);
  const why = 'Assistants prefer sources with checkable facts (prices, years, numbers, hours, licence numbers). Phrases like “top-notch service” give them nothing to quote.';
  const found = `Found ${plural(s.length, 'specific detail')}${s.length ? ` (${list(s.slice(0, 5).map((x) => `“${x}”`), 5)})` : ''} and ${plural(fl.length, 'generic marketing phrase')}${fl.length ? ` (${list(fl.map((x) => `“${x}”`), 4)})` : ''}.`;
  const fix = 'Replace generic claims with facts: year founded, number of jobs done, price ranges, response times, warranty length, licence numbers, hours.';
  if (s.length >= 6 && fl.length <= 2) return f('pass', found, why, 'Nothing to fix.');
  if (s.length >= 2) return f('warn', found, why, fix);
  return f('fail', found, why, fix);
}

export function checkDepth(snap) {
  const f = F('content-depth', 'content', 3, 'project', 'Enough readable text on the homepage');
  const n = H.words(derive(snap).homeText).length;
  const why = 'Pages with very little text give assistants little to understand or quote. Text that only appears after JavaScript runs is invisible to many AI crawlers.';
  if (n >= 400) return f('pass', `The homepage has about ${n} words of readable text in its HTML.`, why, 'Nothing to fix.');
  if (n >= 150) return f('warn', `The homepage has about ${n} words of readable text in its HTML.`, why, 'Expand the homepage to 400+ useful words: what you do, where, how it works, prices or ranges, and proof (reviews, years, licences).');
  return f('fail', `The homepage has only about ${n} words of readable text in its HTML. If your page looks fuller in a browser, the text is probably loaded by JavaScript.`, why, 'Make sure the main text is in the HTML the server sends (most builders have a server-rendering or SEO setting), then expand it to 400+ useful words.');
}

// ---------- 4. Business info consistency (NAP) ----------

export function napFacts(snap) {
  const { pages, allLinks, nodes, texts } = derive(snap);
  const phones = new Map(); // digits -> count of pages
  pages.forEach((p, i) => {
    const set = new Set([...phonesInText(texts[i]), ...phonesInTelLinks(H.links(p.html, p.url))]);
    for (const d of set) phones.set(d, (phones.get(d) || 0) + 1);
  });
  const footers = pages.map((p) => H.footerText(p.html));
  const footerPhones = new Set(footers.flatMap(phonesInText));
  const streets = new Set(texts.flatMap(streetsInText));
  const zips = new Set(texts.flatMap(zipsInText));
  const lb = nodes.find((n) => typesOf(n).some(isLocalType)) || nodes.find((n) => n.telephone || n.address);
  const schemaPhone = lb ? normPhone(text(lb.telephone)) : null;
  const schemaAddr = lb ? addressOf(lb) : null;
  return { phones, footerPhones, streets, zips, lb, schemaPhone, schemaAddr, telLinks: phonesInTelLinks(allLinks) };
}

export function checkPhone(snap) {
  const f = F('nap-phone', 'nap', 4, 'quick', 'One consistent phone number');
  const { phones } = napFacts(snap);
  const pageCount = derive(snap).pages.length;
  const sorted = [...phones.entries()].sort((a, b) => b[1] - a[1]);
  const why = 'Assistants cross-check your phone number across your site, Google and directories. Mismatches make them less sure the listings are the same business.';
  if (!sorted.length) return f('fail', `We found no phone number in the text of the ${plural(pageCount, 'page')} we checked.`, 'Customers asking an assistant “who can I call?” need a number it can read. Numbers inside images or only in JavaScript cannot be read.', 'Put your main phone number as text (and a tap-to-call tel: link) in the header or footer of every page.');
  const shown = sorted.slice(0, 4).map(([d, c]) => `${fmtPhone(d)} on ${plural(c, 'page')}`).join('; ');
  if (sorted.length === 1) return f('pass', `One phone number used across the site: ${shown}.`, why, 'Nothing to fix. Use this exact number on Google and every directory.');
  if (multiLocation(snap) && sorted.length <= Math.max(2, areaPagesOf(snap).length)) return f('pass', `Found ${sorted.length} phone numbers (${shown}), which fits a business with several locations.`, why, 'Nothing to fix. Make sure each location’s number matches its own Google listing.');
  return f('warn', `Found ${sorted.length} different phone numbers: ${shown}.`, why + ' Several numbers can be fine (separate lines or locations), but tracking numbers and old numbers cause mismatches.', 'Choose one main number for the business, show it the same way on every page, and use the same one on Google and directories. Keep call-tracking numbers off the footer and markup.');
}

export function checkNapSchemaMatch(snap) {
  const f = F('nap-schema-match', 'nap', 3, 'quick', 'Markup matches what the page says');
  const { phones, lb, schemaPhone, schemaAddr, streets, zips } = napFacts(snap);
  if (!lb) return f('skip', 'Could not run: there is no business markup to compare with the page text.', '', '');
  const problems = [];
  if (schemaPhone && phones.size && !phones.has(schemaPhone)) problems.push(`the markup phone ${fmtPhone(schemaPhone)} does not appear in the page text (the pages show ${list([...phones.keys()].map(fmtPhone), 3)})`);
  if (schemaAddr && schemaAddr.street && streets.size && !streets.has(normStreet(schemaAddr.street).replace(/\s(ste|suite|unit|#).*$/, '')) && ![...streets].some((s) => normStreet(schemaAddr.street).startsWith(s))) problems.push(`the markup street address “${schemaAddr.street}” differs from the page text (${list([...streets], 2)})`);
  if (schemaAddr && schemaAddr.zip && zips.size && !zips.has(schemaAddr.zip.slice(0, 5))) problems.push(`the markup ZIP ${schemaAddr.zip} differs from the page text (${list([...zips], 3)})`);
  const why = 'When your markup and your visible page disagree, machines cannot tell which is right and may trust neither.';
  if (problems.length) return f('fail', `Mismatch: ${problems.join('; ')}.`, why, 'Update the markup (or the page) so the name, address and phone are identical, character for character.');
  if (!schemaPhone && !(schemaAddr && schemaAddr.street)) return f('skip', 'Could not run: the markup has no phone or address to compare.', '', '');
  return f('pass', `The phone${schemaAddr?.street ? ' and address' : ''} in your markup match the visible page.`, why, 'Nothing to fix.');
}

export function checkName(snap) {
  const f = F('nap-name', 'nap', 3, 'quick', 'Business name used consistently');
  const name = normName(snap.input?.name);
  if (!name) return f('skip', 'Could not run: no business name was entered.', '', '');
  const html = snap.home?.html || '';
  const places = { title: H.title(html), 'main heading': (H.headings(html).find((h) => h.level === 1) || {}).text || '', footer: H.footerText(html) };
  const { lb } = napFacts(snap);
  if (lb && text(lb.name)) places.markup = text(lb.name);
  const hit = Object.entries(places).filter(([, v]) => normName(v).includes(name)).map(([k]) => k);
  const miss = Object.keys(places).filter((k) => !hit.includes(k));
  const schemaName = lb ? text(lb.name) : '';
  const why = 'Assistants match your business across the web by name. Variations (“Joe’s Plumbing” vs “Joe Smith Plumbing Co.”) split your reputation.';
  if (schemaName && !normName(schemaName).includes(name) && !name.includes(normName(schemaName))) return f('warn', `Your markup names the business “${schemaName}”, but you entered “${snap.input.name}”.`, why, 'Use one exact business name (the one on your Google Business Profile) in the markup, title, footer and every directory.');
  if (hit.length >= 2) return f('pass', `“${snap.input.name}” appears in the ${list(hit)}.`, why, 'Nothing to fix.');
  if (hit.length === 1) return f('warn', `“${snap.input.name}” appears in the ${hit[0]}, but not in the ${list(miss)}.`, why, `Use the exact business name in the ${list(miss)} as well.`);
  return f('fail', `We did not find “${snap.input.name}” in the homepage title, main heading, footer or markup.`, why, 'Use the exact business name from your Google Business Profile in the page title, footer and markup.');
}

export function checkAddress(snap) {
  const f = F('nap-address', 'nap', 2, 'quick', 'Address or service area stated clearly');
  const { streets, zips, schemaAddr } = napFacts(snap);
  const { allText } = derive(snap);
  const why = 'An address (or for businesses that travel to customers, a clear list of areas served) is how assistants decide you are local to the person asking.';
  if (streets.size === 1) return f('pass', `One street address appears on the site: ${[...streets][0]}.`, why, 'Nothing to fix. Make sure it matches Google exactly.');
  if (streets.size > 1 && multiLocation(snap)) return f('pass', `Found ${streets.size} street addresses (${list([...streets], 3)}), and the site has a page for each location.`, why, 'Nothing to fix. Keep each location’s address identical to its Google listing.');
  if (streets.size > 1) return f('warn', `Found ${streets.size} different street addresses: ${list([...streets], 3)}.`, why + ' Several addresses are fine for several locations, but old addresses cause mismatches.', 'Remove old addresses, and give each real location its own page with its own address and phone.');
  if (schemaAddr?.street) return f('warn', `Your markup has an address (${schemaAddr.street}), but it is not shown as text on the pages we checked.`, why, 'Show the address as text in the footer or contact page, matching the markup exactly.');
  if (multiLocation(snap)) return f('warn', `The site has ${plural(areaPagesOf(snap).length, 'location page')}, but no street address appeared on the ${plural(derive(snap).pages.length, 'page')} we read.`, why, 'Show each location’s full address as text on its location page and in the footer, matching Google exactly.');
  if (/\b(serving|serves|service areas?|areas we serve|we serve|proudly serv\w+|locations in|offices? in)\b/i.test(allText) || zips.size || areaPagesOf(snap).length) return f('pass', 'No street address shown, but the site states the area you serve.', why, 'Fine for businesses that travel to customers. List the specific towns you serve.');
  return f('fail', 'We found no street address and no stated service area.', why, 'Show your address in the footer, or if you travel to customers, list the towns you serve.');
}

export function checkGbp(snap) {
  const f = F('nap-google', 'nap', 3, 'quick', 'Matches your Google Business Profile');
  const p = snap.places;
  if (!p) return f('skip', `Could not run automatically: comparing with Google needs the Google Places API, which is not set up on this server.${snap.input?.gbpUrl ? ' We saved your profile link and will compare it by hand before the meeting.' : ''}`, '', '');
  if (p.error) return f('skip', `Could not run: Google did not return your listing (${p.error}).`, '', '');
  if (!p.match) return f('warn', `We could not find a Google Business Profile for “${snap.input.name}” in ${snap.input.city}.`, 'Google Business Profile is the main source for local answers in Google, AI Overviews and Gemini, and feeds many other tools.', 'Claim and verify your Google Business Profile, with the same name, address and phone as your website.');
  const m = p.match;
  const { phones, schemaPhone, streets } = napFacts(snap);
  const gPhone = normPhone(m.phone);
  const issues = [];
  if (gPhone && phones.size && !phones.has(gPhone)) issues.push(`Google lists ${fmtPhone(gPhone)}, your site shows ${list([...phones.keys()].map(fmtPhone), 3)}`);
  if (gPhone && schemaPhone && gPhone !== schemaPhone && !issues.length) issues.push(`Google lists ${fmtPhone(gPhone)}, your markup says ${fmtPhone(schemaPhone)}`);
  const gStreet = m.address ? streetsInText(m.address)[0] : null;
  if (gStreet && streets.size && !streets.has(gStreet)) issues.push(`Google’s address (${m.address}) differs from your site (${list([...streets], 2)})`);
  const host = derive(snap).homeHost;
  if (m.website) { try { if (new URL(m.website).hostname.replace(/^www\./, '') !== host) issues.push(`Google links to ${new URL(m.website).hostname}, not ${host}`); } catch { /* skip */ } } else issues.push('your Google listing has no website link');
  if (normName(m.name) && !normName(m.name).includes(normName(snap.input.name)) && !normName(snap.input.name).includes(normName(m.name))) issues.push(`Google names the business “${m.name}”`);
  const why = 'Google Business Profile feeds Google Maps, AI Overviews and Gemini, and other assistants cross-check it. It should match your site exactly.';
  if (issues.length) return f('fail', `Your Google listing “${m.name}” does not fully match your site: ${issues.join('; ')}.`, why, 'Make the name, address, phone and website identical on Google and your site.');
  return f('pass', `Your Google listing “${m.name}” matches your site’s phone${gStreet ? ', address' : ''} and website.`, why, 'Nothing to fix.');
}

// ---------- 5. Trust signals ----------

const PROFILE_HOSTS = { 'google.com/maps': 'Google Maps', 'maps.google': 'Google Maps', 'g.page': 'Google Business Profile', 'goo.gl/maps': 'Google Maps', 'maps.app.goo.gl': 'Google Maps', 'facebook.com': 'Facebook', 'instagram.com': 'Instagram', 'linkedin.com': 'LinkedIn', 'yelp.com': 'Yelp', 'bbb.org': 'BBB', 'nextdoor.com': 'Nextdoor', 'angi.com': 'Angi', 'angieslist.com': 'Angi', 'homeadvisor.com': 'HomeAdvisor', 'houzz.com': 'Houzz', 'thumbtack.com': 'Thumbtack', 'healthgrades.com': 'Healthgrades', 'zocdoc.com': 'Zocdoc', 'avvo.com': 'Avvo', 'tripadvisor.com': 'Tripadvisor', 'youtube.com': 'YouTube', 'x.com': 'X', 'twitter.com': 'X', 'tiktok.com': 'TikTok', 'apple.com/maps': 'Apple Maps', 'maps.apple.com': 'Apple Maps', 'bing.com/maps': 'Bing Places', 'porch.com': 'Porch', 'chamberofcommerce.com': 'Chamber of Commerce', 'opentable.com': 'OpenTable', 'realtor.com': 'Realtor.com', 'zillow.com': 'Zillow', 'vitals.com': 'Vitals', 'martindale.com': 'Martindale', 'justia.com': 'Justia' };

export function checkReviews(snap) {
  const f = F('trust-reviews', 'trust', 4, 'project', 'Google reviews');
  const p = snap.places;
  const why = 'Review count and rating are among the strongest signals for which local businesses get recommended, by people and by AI tools.';
  if (p && p.match && Number.isFinite(p.match.rating) && Number.isFinite(p.match.count)) {
    const { rating, count } = p.match;
    const found = `Google shows ${rating.toFixed(1)} stars from ${plural(count, 'review')}.`;
    if (count >= 50 && rating >= 4.5) return f('pass', found, why, 'Keep a steady flow: ask every happy customer, and reply to every review.');
    if (count >= 10 && rating >= 4.0) return f('warn', found, why, 'Set up a simple review request (text with a direct link) after every job. Aim for steady new reviews each month, and reply to all of them.');
    return f('fail', found, why, 'Start a review request routine after every job (a text with a direct link), and reply to every review, good or bad. Never buy or gate reviews.');
  }
  const { nodes } = derive(snap);
  const agg = nodes.find((n) => typesOf(n).includes('AggregateRating') || n.aggregateRating);
  const self = agg ? ' Your site states its own rating in markup, but we only report ratings we can verify on Google.' : '';
  if (p && p.match) return f('skip', `Could not run: your Google listing shows no rating yet.${self}`, '', '');
  if (p && p.error) return f('skip', `Could not run: Google did not return your listing (${p.error}).${self}`, '', '');
  if (p) return f('skip', `Could not run: we found no Google Business Profile for “${snap.input?.name || 'this business'}”${snap.input?.city ? ` in ${snap.input.city}` : ''}, so there are no Google reviews to read yet.${self}`, '', '');
  return f('skip', `Could not run automatically: reading Google reviews needs the Google Places API, which is not set up on this server.${self} We will review them with you on the call.`, '', '');
}

export function checkAbout(snap) {
  const f = F('trust-about', 'trust', 2, 'quick', 'About page');
  const { allLinks, internal, internalUrls } = derive(snap);
  const ABOUT = /\/(about|about-us|our-story|who-we-are|company|our-company|history|our-history|why-choose-us|why-us)(\/|$)/i;
  const cands = [
    ...allLinks.filter((l) => internal(l.url) && (ABOUT.test(l.url.pathname) || /^(about( us)?|our story|who we are|our history|why choose us)$/i.test(l.text.trim()))).map((l) => l.url.pathname),
    ...internalUrls.map(pathOf).filter((p) => ABOUT.test(p)),
  ].sort((x, y) => x.split('/').length - y.split('/').length || x.length - y.length);
  const why = 'An About page answers “who is behind this business?”, which helps people and machines judge whether you are real and established.';
  if (cands.length) return f('pass', `Found an About page (${cands[0]}).`, why, 'Nothing to fix. Make sure it says when you started, who runs it, and where.');
  const team = internalUrls.map(pathOf).find((p) => /\/(team|our-team|meet-|staff|our-people)/i.test(p));
  if (team) return f('warn', `We found no About page, but there is a team page (${team}).`, why, 'Add a short About page (or expand the team page): when you started, who owns the business, licences, the areas you serve, and what makes you different.');
  return f('fail', 'We found no About page.', why, 'Add an About page: the owner’s name and photo, the year you started, licences, the areas you serve, and what makes you different, with specifics.');
}

export function checkTeam(snap) {
  const f = F('trust-team', 'trust', 2, 'quick', 'Real people named');
  const { allText, nodes, internalUrls } = derive(snap);
  const person = nodes.some((n) => typesOf(n).includes('Person'));
  const teamPage = internalUrls.some((u) => /\/(team|our-team|staff|meet-|people|leadership|doctors?|attorneys?|providers?)/i.test(pathOf(u)));
  const owner = /\b(owner|founder|co-founder|president|ceo|operated by|family[- ]owned|meet (the|our) team|our team|our staff|our technicians|our doctors|dr\.\s+[A-Z])/i.test(allText);
  const why = 'Named people (owner, technicians, doctors) are evidence of a real, accountable business, the kind of experience signal Google’s quality guidelines describe.';
  if (person || teamPage) return f('pass', `Found ${person ? 'Person markup' : 'a team page'} naming the people behind the business.`, why, 'Nothing to fix.');
  if (owner) return f('warn', 'The site mentions the owner or team, but has no team page or Person markup.', why, 'Add a short team section or page: names, roles, photos, years of experience and certifications.');
  return f('fail', 'We found no mention of the owner or team.', why, 'Add a short team section or page: names, roles, photos, years of experience and certifications.');
}

export function checkLicenses(snap) {
  const f = F('trust-licenses', 'trust', 2, 'quick', 'Licences, insurance and certifications');
  const { allText } = derive(snap);
  const hits = [...new Set((allText.match(/\b(licen[cs]ed|insured|bonded|certified|accredited|board[- ]certified|license\s*(?:#|no\.?|number)|lic\.?\s*#|bbb accredited|epa certified|nate certified|dds|dmd|esq\.?|cpa|master (?:plumber|electrician))\b/gi) || []).map((x) => x.toLowerCase()))];
  const why = 'Licences and insurance are what customers check before hiring, and stating them (with numbers) is verifiable proof assistants can repeat.';
  if (hits.length >= 2) return f('pass', `The site mentions: ${list(hits)}.`, why, 'Nothing to fix. Include licence numbers where your trade has them.');
  if (hits.length === 1) return f('warn', `The site mentions only “${hits[0]}”.`, why, 'List every licence (with number), insurance, bond and certification, on the About page and in the footer.');
  return f('fail', 'We found no mention of licences, insurance or certifications.', why, 'If your trade is licensed, show the licence number. Mention insurance, bonding and certifications on the About page and in the footer.');
}

const CONTACT_PATH = /\/(contact|contact-us|request-appointment|appointments?|book(-online|-now|-an-appointment)?|booking|schedule(-online|-service|-an-appointment)?|get-a-quote|free-quote|quote|free-estimate|estimate)(\/|$)/i;
const CONTACT_TEXT = /^(contact( us)?|get in touch|book( now| online| an appointment)?|request an? (appointment|quote|estimate)|schedule( now| online| service| an appointment)?|get a (free )?(quote|estimate)|free (quote|estimate))$/i;

export function checkContact(snap) {
  const f = F('trust-contact', 'trust', 2, 'quick', 'Easy to contact');
  const { allLinks, internal, pages, phones, telLinks } = { ...derive(snap), ...napFacts(snap) };
  const email = allLinks.some((l) => /^mailto:/i.test(l.href));
  const form = pages.some((p) => (p.html.match(/<form\b[^>]*>/gi) || []).some((t) => !/search/i.test(t)));
  const contactPage = allLinks.some((l) => internal(l.url) && (CONTACT_PATH.test(l.url.pathname) || CONTACT_TEXT.test(l.text.trim())));
  const tel = telLinks.length > 0;
  const have = [phones.size && 'a phone number', tel && 'tap-to-call links', email && 'an email link', form && 'a form', contactPage && 'a contact or booking page'].filter(Boolean);
  const why = 'If people (and assistants) cannot quickly find how to reach you, the recommendation goes to someone they can reach.';
  const missing = ['a phone number shown as text', 'tap-to-call (tel:) links', 'a contact or booking page'].filter((x, i) => ![phones.size, tel, contactPage || form || email][i]);
  if (!missing.length) return f('pass', `Found ${list(have)}.`, why, 'Nothing to fix.');
  return f(have.length ? 'warn' : 'fail', `Found ${have.length ? list(have) : 'no contact options'} on the ${plural(pages.length, 'page')} we read. Missing: ${list(missing)}.`, why, `Add ${list(missing)}${missing.includes('a phone number shown as text') ? ' in the header or footer of every page' : ''}.`);
}

export function checkProfiles(snap) {
  const f = F('trust-profiles', 'trust', 3, 'project', 'Links to your profiles across the web');
  const { allLinks, nodes } = derive(snap);
  const urls = [...allLinks.map((l) => l.href), ...nodes.flatMap((n) => [].concat(n.sameAs || []).map(String))];
  const found = new Set();
  for (const u of urls) for (const [k, v] of Object.entries(PROFILE_HOSTS)) if (u.toLowerCase().includes(k)) found.add(v);
  const why = 'AI tools build their picture of a business from many trusted sites. Linking your official profiles (and keeping them identical) helps them connect the dots.';
  if (found.size >= 3) return f('pass', `Your site links to ${list([...found])}.`, why, 'Nothing to fix. Make sure name, address and phone match on each one.');
  if (found.size) return f('warn', `Your site links only to ${list([...found])}.`, why, 'Link your Google Business Profile and main directory profiles (for your industry) from the footer, and add them to your markup’s sameAs list.');
  return f('fail', 'Your site links to none of your profiles on Google, Facebook, Yelp, BBB or industry directories.', why, 'Link your Google Business Profile and main directory profiles from the footer, and list them in your markup’s sameAs.');
}

export const ALL_CHECKS = [
  checkHttps, checkRobots, checkBotAccess, checkSitemap, checkIndexable, checkMobile, checkSpeed, checkPageSpeed,
  checkSchemaValid, checkLocalBusiness, checkOrganization, checkFaqSchema, checkServiceSchema, checkReviewSchema,
  checkTitleMeta, checkAnswerFirst, checkQuestions, checkServicePages, checkServiceArea, checkSpecifics, checkDepth,
  checkPhone, checkNapSchemaMatch, checkName, checkAddress, checkGbp,
  checkReviews, checkAbout, checkTeam, checkLicenses, checkContact, checkProfiles,
];

export function runChecks(snap) {
  return ALL_CHECKS.map((c) => {
    try { return c(snap); } catch (e) {
      return { id: c.name, cat: 'crawl', weight: 0, effort: 'quick', title: c.name, status: 'skip', found: `This check hit an internal error and did not run (${String(e.message || e).slice(0, 80)}).`, why: '', fix: '' };
    }
  });
}
