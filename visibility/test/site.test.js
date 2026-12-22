// The landing page's claims must stay true: every number in the fact strip comes from the code,
// the demo chat is labelled as an illustration, there are no invented-proof patterns, and the
// page keeps the CSP-safe, accessible basics.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { ALL_CHECKS } from '../src/audit/checks.js';
import { AI_BOTS } from '../src/audit/robots.js';
import { CATEGORIES, grade } from '../src/audit/score.js';
import { LIMITS, MEETINGS } from '../src/config.js';
import { CSP } from '../src/http.js';

const pub = new URL('../public/', import.meta.url);
const web = new URL('../web/', import.meta.url);
const html = readFileSync(new URL('index.html', pub), 'utf8');
const text = html.replace(/<script[\s\S]*?<\/script>/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

test('the number of checks named on the page is real: it matches the code', () => {
  assert.match(html, new RegExp(`${ALL_CHECKS.length} individual checks`));
  assert.doesNotMatch(html, /fact-strip/);
});

test('the demo chat is labelled as an illustration, and there is no invented proof', () => {
  assert.match(html, /class="tag">Illustration</);
  assert.match(text, /Illustration only\. Not a real AI answer\./);
  assert.doesNotMatch(html, /<blockquote|class="[^"]*(testimonial|logo-wall|client-logos|review-card)/i, 'no testimonial or logo markup');
  for (const bad of [/\b\d[\d,]*\+?\s+(businesses|clients|customers) (helped|served|trust)/i, /\b(we|i) guarantee|guaranteed (to rank|rankings|results|#1|page one)/i, /only \d+ (spots|slots) left/i, /offer ends/i, /★★★★★/]) {
    assert.doesNotMatch(text, bad);
  }
});

test('no inline styles or scripts in any public page (the CSP forbids them)', () => {
  const pages = ['index.html', '404.html', 'privacy/index.html', 'cc/index.html'];
  for (const p of pages) {
    const h = readFileSync(new URL(p, pub), 'utf8');
    assert.doesNotMatch(h, /\sstyle=/, `${p} has a style attribute`);
    // the one exception: the home page's inlined critical CSS, allowed by its exact hash in the CSP
    for (const m of h.matchAll(/<style>([\s\S]*?)<\/style>/g)) {
      assert.equal(p, 'index.html', `${p} has a style element`);
      const hash = `'sha256-${createHash('sha256').update(m[1]).digest('base64')}'`;
      assert.ok(CSP.includes(`style-src 'self' ${hash}`), 'the inline critical CSS hash is in the CSP');
    }
    assert.doesNotMatch(h.replace(/<style>[\s\S]*?<\/style>/g, ''), /<style[\s>]/, `${p} has a style element with attributes`);
    assert.doesNotMatch(h, /<script(?![^>]*\bsrc=)(?![^>]*application\/ld\+json)[^>]*>/, `${p} has an inline script`);
    assert.doesNotMatch(h, /\son[a-z]+=/i, `${p} has an inline event handler`);
  }
});

test('FAQ structured data matches the visible questions', () => {
  const ld = JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
  const faq = ld['@graph'].find((n) => n['@type'] === 'FAQPage');
  const visible = [...html.matchAll(/<details[^>]*><summary>([^<]+)<\/summary>/g)].map((m) => m[1].replace(/&amp;/g, '&'));
  assert.deepEqual(faq.mainEntity.map((q) => q.name), visible);
});

test('motion safety: reduced-motion rules exist and no animation cycles faster than 3 per second', () => {
  const css = ['critical.css', 'site.css'].map((f) => readFileSync(new URL(f, web), 'utf8')).join('\n');
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)/);
  // every infinite animation runs on a cycle of 1 second or longer
  for (const m of css.matchAll(/animation:\s*([^;]+);/g)) {
    for (const part of m[1].split(',')) {
      if (!/infinite/.test(part)) continue;
      const dur = part.match(/(\d*\.?\d+)(ms|s)\b/);
      assert.ok(dur, part);
      const ms = dur[2] === 'ms' ? Number(dur[1]) : Number(dur[1]) * 1000;
      assert.ok(ms >= 1000, `cycle too fast: ${part.trim()}`);
    }
  }
});

test('gentle motion: light enough for an old laptop (opacity and transform only, plays once)', () => {
  const site = readFileSync(new URL('site.css', web), 'utf8');
  const crit = readFileSync(new URL('critical.css', web), 'utf8');
  const blocks = [site.slice(site.indexOf('gentle motion (2026-12-12)')), crit.slice(crit.indexOf('gentle motion (2026-12-12)'))];
  for (const b of blocks) {
    assert.ok(b.length > 200 && b.startsWith('gentle motion'), 'the gentle motion rules are present');
    assert.doesNotMatch(b, /infinite/, 'nothing loops');
    for (const m of b.matchAll(/transition:\s*([^;]+);/g)) {
      if (m[1].trim() === 'none !important') continue;
      for (const part of m[1].split(/,(?![^(]*\))/)) assert.match(part.trim(), /^(opacity|transform)\b/, `only opacity and transform may move: ${part.trim()}`);
    }
    for (const m of b.matchAll(/@keyframes \w+ \{([\s\S]*?\})\s*\}/g)) {
      for (const d of m[1].matchAll(/([a-z-]+)\s*:/g)) assert.ok(['opacity', 'transform'].includes(d[1]), `keyframes animate ${d[1]}`);
    }
  }
  // the page still reads without JavaScript: content is hidden only under html.fx, which app.js adds
  for (const m of site.matchAll(/^([^{}\n]*\[data-reveal\][^{}\n]*)\{[^}]*(opacity: 0|scaleX\(0\))/gm)) assert.match(m[1], /^\.fx /, m[1]);
  // each section brings its cards in on scroll
  for (const [name, n] of [['how-steps', 3], ['bento', 6], ['proof-list', 4], ['plans', 3], ['faq-list', 5]]) {
    const at = html.indexOf(`class="${name}"`);
    assert.ok(at > 0, name);
    const end = html.indexOf(name === 'faq-list' ? '</section>' : name === 'plans' ? 'plans-note' : '</ul>', at);
    const stop = name === 'how-steps' ? html.indexOf('</ol>', at) : end;
    assert.ok((html.slice(at, stop).match(/data-reveal/g) || []).length >= n, `${name} cards reveal on scroll`);
  }
});

test('page scripts have no third-party URLs (except the switched-off person check) and never write innerHTML', () => {
  const src = ['app.js', 'fx.js', 'nav.js', 'scan.js', 'ticker.js', 'quality.js', 'vitals.js', 'person-check.js', 'gem/client.js', 'gem/worker.js', 'gem/core.js'].map((f) => [f, new URL(f, web)]);
  const built = readdirSync(new URL('build/', pub)).filter((x) => x.endsWith('.js') && !x.startsWith('gem-worker')).map((f) => [f, new URL(`build/${f}`, pub)]);
  for (const [f, url] of [...src, ...built]) {
    let js = readFileSync(url, 'utf8');
    // the one exception: Cloudflare Turnstile, which loads only when its keys are set (src/turnstile.js)
    if (/^person-check[.-]/.test(f)) js = js.replace('https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit', '');
    assert.doesNotMatch(js, /https?:\/\/(?!www\.w3\.org)[a-z0-9-]+\.[a-z]/i, `${f} references an outside URL`);
    assert.doesNotMatch(js, /\.innerHTML\s*=/, `${f} writes innerHTML`);
  }
});

test('the report grades and the scan tiers use the same names and cut-offs', () => {
  const src = readFileSync(new URL('scan.js', web), 'utf8');
  const tiers = [...src.matchAll(/\{ min: (\d+), name: '([^']+)'/g)].map((m) => [Number(m[1]), m[2]]);
  assert.equal(tiers.length, 4);
  for (const [min, name] of tiers) {
    assert.equal(grade(min).label, name, `score ${min}`);
    if (min > 0) assert.notEqual(grade(min - 1).label, name, `score ${min - 1}`);
  }
  assert.equal(grade(null).label, 'Not scored');
});

test('founders are kept off the public page for now: no photos, no personal emails, "our team" copy', () => {
  // Tristan and Sam (2026-12-17): no "call with the founders" framing and no founder photos for now
  assert.doesNotMatch(html, /class="avatar|\/team\/sam-eyde|<li class="person"/);
  assert.doesNotMatch(html, /mailto:(sameyde|tristankerr)@/);
  assert.doesNotMatch(html, /Sam and Tristan|Sam Eyde III and Tristan Kerr/);
  assert.match(html, /<h1 id="hero-title">When AI picks the best, <span class="shine">does it say your name\?<\/span><\/h1>/);
  assert.match(html, /Our team will go through your report with you/);
  // Dec 21 2026 (gaps review): no claim the playbooks do not back. A person checks everything; AI tools help draft.
  assert.doesNotMatch(html, /trained professionals|People, not AI|by hand/i);
  assert.match(html, /A person checks and approves every page and every change\. Nothing is published automatically\./);
  assert.match(html, /href="mailto:info@gleydetechnologies\.com"/);
});

test('the committed front-end build is current (node scripts/build.mjs)', () => {
  execFileSync(process.execPath, [new URL('../scripts/build.mjs', import.meta.url).pathname, '--check'], { stdio: 'pipe' });
});

test('calm design: no hero gem, grid, ticker, or pointer-following buttons', () => {
  const markup = html.replace(/<style>[\s\S]*?<\/style>/g, '');
  assert.doesNotMatch(markup, /gem-slot|gem-still|grid-lines|class="marquee"|data-magnetic|data-tilt/);
});

test('the nav: real links to each section, a labelled menu button, and a skip link before it', () => {
  for (const id of ['how', 'fix', 'faq', 'book', 'check', 'plans']) {
    assert.match(html, new RegExp(`href="#${id}"`));
    assert.match(html, new RegExp(`id="${id}"`), `section #${id} exists`);
  }
  assert.match(html, /<button class="menu-btn" type="button" aria-expanded="false" aria-controls="menu" hidden><span class="sr-only">Menu<\/span>/);
  assert.ok(html.indexOf('class="skip"') < html.indexOf('id="topbar"'));
  assert.match(html, /<a class="brand" href="\/" aria-label="Gleyde Marketing, home">/);
});

test('getting around: the footer links to every section, and phones get two equal buttons and a plan picker', () => {
  const footer = html.slice(html.indexOf('<footer class="site-footer">'), html.indexOf('</footer>'));
  for (const id of ['how', 'fix', 'check', 'plans', 'book', 'faq']) assert.match(footer, new RegExp(`href="#${id}"`), `footer links to #${id}`);
  assert.match(footer, /href="\/privacy\/"/);
  assert.match(footer, /href="#main">Back to top</);
  const bar = html.match(/<div class="mobile-bar away" id="mobile-bar">(.*?)<\/div>/)[1];
  assert.match(bar, /href="#check"/);
  assert.match(bar, /href="#book"/);
  const site = readFileSync(new URL('site.css', web), 'utf8');
  assert.match(site, /\.plans\.tabbed > \.plan:not\(\.on\) \{ display: none; \}/, 'one plan at a time on small screens');
  // the plan buttons are built by app.js, so without JavaScript every plan still shows
  assert.doesNotMatch(html, /plan-tabs/);
  // the top bar never slides away
  assert.doesNotMatch(readFileSync(new URL('nav.js', web), 'utf8'), /classList\.toggle\('away'/);
});

test('the plans on the home page match the packages in config.js', async () => {
  const { PACKAGES } = await import('../src/config.js');
  const usd = (n) => '$' + n.toLocaleString('en-US');
  const cards = [...html.matchAll(/<li class="plan[^"]*" data-plan="([a-z]+)"[\s\S]*?<h3>([^<]+)<\/h3>[\s\S]*?class="plan-price" data-promo-was>(?:<span class="plan-reg" data-promo>[^<]*<\/span> )?<b>([^<]+)<\/b>[\s\S]*?class="plan-setup">plus <b>([^<]+)<\/b>/g)].map((m) => m.slice(1, 5));
  assert.deepEqual(cards, PACKAGES.map((p) => [p.id, p.name, usd(p.monthly), usd(p.setup)]));
  assert.match(text, /No minimum term/);
  // New Year rate: the rate first, then the regular price with a plain label; the end date matches config.js
  const { NEW_YEAR_RATE } = await import('../src/config.js');
  const rates = [...html.matchAll(/<li class="plan[^"]*" data-plan="([a-z]+)"[\s\S]*?class="plan-price ny" data-promo><b>([^<]+)<\/b>[\s\S]*?class="plan-price" data-promo-was>/g)].map((m) => [m[1], m[2]]);
  assert.deepEqual(rates, PACKAGES.map((p) => [p.id, usd(NEW_YEAR_RATE.monthly[p.id])]));
  // no fake former prices (Tristan): the regular price is never struck through. It is labelled as the price
  // from the day after the offer ends, and the label goes away with the offer (data-promo)
  const fromDay = new Date(NEW_YEAR_RATE.endsAt).toLocaleDateString('en-US', { timeZone: 'America/Detroit', month: 'long', day: 'numeric' });
  assert.equal((html.match(new RegExp(`<span class="plan-reg" data-promo>Regular price from ${fromDay}:</span>`, 'g')) || []).length, PACKAGES.length);
  const site = readFileSync(new URL('site.css', web), 'utf8');
  assert.doesNotMatch(site, /line-through/, 'no struck-through price anywhere');
  assert.equal(Date.parse(/data-promo-ends="([^"]+)"/.exec(html)[1]), NEW_YEAR_RATE.endsAt);
  // the saving shown on each card is the real difference
  const saves = [...html.matchAll(/class="plan-save" data-promo>You save <b>\$([\d,]+)<\/b> a month \((\d+)% off\)/g)].map((m) => [Number(m[2]), m[1]]);
  assert.deepEqual(saves, PACKAGES.map((p) => [Math.round(100 * (1 - NEW_YEAR_RATE.monthly[p.id] / p.monthly)), (p.monthly - NEW_YEAR_RATE.monthly[p.id]).toLocaleString('en-US')]));
  assert.match(text, /sign by January 31, 2027/i);
  assert.doesNotMatch(text, /founding/i, 'never called a founding rate');
});

// Plan scope lives in one place: PACKAGES in src/config.js. The plan cards list exactly those lines, and
// Schedule A of the client agreement has one line for each of them (in its own formal wording).
test('plan scope in one place: the plan cards and Schedule A follow config.js', async () => {
  const { PACKAGES, AGREEMENT } = await import('../src/config.js');
  const plain = (h) => h.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/\u2019/g, "'").trim();
  // the cards sit under "Then, every month", so two lines word the month differently from config.js
  const low = (t) => (t.charAt(0).toLowerCase() + t.slice(1)).replace(/ every month$/, '').replace(/^a monthly call /, 'a call ');
  const agreement = readFileSync(new URL('agreement/index.html', pub), 'utf8');
  const schedule = agreement.slice(agreement.indexOf('Schedule A: Services by plan'));
  for (const p of PACKAGES) {
    const card = html.slice(html.indexOf(`data-plan="${p.id}"`), html.indexOf('</li>\n        <li class="plan', html.indexOf(`data-plan="${p.id}"`)) > 0 ? html.indexOf('</li>\n        <li class="plan', html.indexOf(`data-plan="${p.id}"`)) : html.indexOf('</ul>\n      <p class="plans-note"'));
    const shown = [...card.matchAll(/<li><b class="step-n" aria-hidden="true">\d+<\/b><span>([\s\S]*?)<\/span><\/li>/g)].map((m) => low(plain(m[1])));
    const own = p.includes.filter((x) => !/^Everything in /.test(x)).map((x) => low(x.replace(/^(At setup|Every month): /, '').replace(/\u2019/g, "'")));
    assert.deepEqual(shown, own, `${p.name}: the plan card lists what config.js lists`);
    // Schedule A: the same number of setup and monthly lines for this plan
    const at = schedule.indexOf(`<h3>${p.name}:`);
    assert.ok(at > 0, `${p.name} is in Schedule A`);
    const next = schedule.indexOf('<h3>', at + 4);
    const part = schedule.slice(at, next > 0 ? next : undefined);
    assert.equal((part.match(/<li>/g) || []).length, own.length, `${p.name}: Schedule A has one line per plan card line`);
  }
  // facts that changed: Google retired profile Q&A, so no plan promises it; every plan has the AI answer check
  assert.doesNotMatch(agreement, /questions and answers/);
  assert.match(schedule, /what ChatGPT and Google AI features say in answer to three questions your customers ask/);
  assert.match(agreement, new RegExp(`Version ${Number(/-v(\d+)$/.exec(AGREEMENT.version)[1])}, `), 'the page shows the version in config.js');
});

test('the logo (answer bubble) shows on every page, with favicons, app icons and a share image', () => {
  const pages = ['index.html', '404.html', 'privacy/index.html', 'cc/index.html'];
  for (const p of pages) {
    const page = readFileSync(new URL(p, pub), 'utf8');
    assert.match(page, /src="\/brand\/(logo|mark)\.svg"/, `${p} shows the logo`);
    assert.match(page, /<link rel="icon" href="\/favicon\.ico"/, `${p} links favicon.ico`);
    assert.match(page, /<link rel="icon" href="\/favicon\.svg" type="image\/svg\+xml">/, `${p} links favicon.svg`);
  }
  assert.match(html, /<a class="brand" href="\/" aria-label="Gleyde Marketing, home">\s*<img class="brand-logo" src="\/brand\/logo\.svg"/);
  assert.match(html, /<meta property="og:image" content="https:\/\/gleydemarketing\.com\/brand\/og\.png">/);
  assert.match(html, /"logo": "https:\/\/gleydemarketing\.com\/brand\/icon-512\.png"/);
  for (const f of ['favicon.svg', 'favicon.ico', 'apple-touch-icon.png', 'site.webmanifest', 'brand/logo.svg', 'brand/logo-dark.svg', 'brand/logo-white.svg', 'brand/mark.svg', 'brand/icon-192.png', 'brand/icon-512.png', 'brand/og.png']) {
    assert.ok(readFileSync(new URL(f, pub)).length > 100, `${f} exists`);
  }
  const manifest = JSON.parse(readFileSync(new URL('site.webmanifest', pub), 'utf8'));
  for (const i of manifest.icons) assert.ok(readFileSync(new URL('.' + i.src, pub)).length > 100, `${i.src} exists`);
  assert.match(readFileSync(new URL('favicon.svg', pub), 'utf8'), /#1f6feb/, 'favicon is the blue bubble');
});

test('the free check section links to our own report', () => {
  const check = html.slice(html.indexOf('id="check"'), html.indexOf('id="plans"'));
  assert.match(check, /<a class="sample-cta" href="\/sample-report"/);
  assert.match(check, /our own website/);
});

// Dec 21 2026 gaps review: the "What you see" example used to carry our own name with sample numbers, a few
// lines above a link to our real report with a different score. It now shows a made-up business. The
// pictures come from scripts/example-shots.mjs, and the website scores in them are what the real check
// gives the made-up site in scripts/example-site.mjs.
const webpSize = (buf) => {
  const kind = buf.toString('latin1', 12, 16);
  if (kind === 'VP8 ') return [buf.readUInt16LE(26) & 0x3fff, buf.readUInt16LE(28) & 0x3fff];
  if (kind === 'VP8L') { const b = buf.readUInt32LE(21); return [(b & 0x3fff) + 1, ((b >> 14) & 0x3fff) + 1]; }
  if (kind === 'VP8X') return [buf.readUIntLE(24, 3) + 1, buf.readUIntLE(27, 3) + 1];
  throw new Error(`not a WebP picture: ${kind}`);
};
test('the home page example is a made-up business, and its numbers are what the real check gives it', async () => {
  const ex = html.slice(html.indexOf('id="example"'), html.indexOf('id="check"'));
  const said = ex.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  assert.match(said, /This example uses a made-up business with sample numbers/);
  assert.match(said, /Example: a made-up business with sample numbers, September to December\. These are not real results\./);
  assert.doesNotMatch(ex, /our own name|naming us|Gleyde Marketing/, 'the example never carries our own name');
  // every picture is there, at the size the page says (so nothing jumps while it loads), and described as an example
  const imgs = [...ex.matchAll(/<img src="\/examples\/([\w-]+\.webp)" width="(\d+)" height="(\d+)"[^>]*alt="([^"]+)"/g)];
  assert.deepEqual(imgs.map((m) => m[1]).sort(), ['example-after.webp', 'example-before.webp', 'example-progress.webp', 'example-report.webp']);
  for (const [, file, w, h, alt] of imgs) {
    assert.deepEqual(webpSize(readFileSync(new URL(`examples/${file}`, pub))), [Number(w), Number(h)], `${file} is ${w} by ${h}`);
    assert.match(alt, /example/i, `${file} is described as an example`);
  }
  // the scores on the page are the ones the real check gives the made-up site at its first and last stage
  const { auditStage, STAGES, NAME } = await import('../scripts/example-site.mjs');
  assert.match(NAME, /^Example /, 'the made-up business is named as an example');
  const first = await auditStage(STAGES[0]), last = await auditStage(STAGES.at(-1)); // the first stage answers slowly on purpose (about 1.3 s)
  const count = (label) => { const m = ex.match(new RegExp(`<span class="sc-k">${label}</span><span class="sc-v"><b data-count-from="(\\d+)" data-count-to="(\\d+)">(\\d+)</b>`)); assert.ok(m, `${label} tile`); return m.slice(1).map(Number); };
  const hint = 'Run node scripts/example-shots.mjs and update the numbers in public/index.html (#example).';
  assert.deepEqual(count('Website score'), [first.score, last.score, last.score], hint);
  assert.deepEqual(count('Speed on phones'), [STAGES[0].psi, STAGES.at(-1).psi, STAGES.at(-1).psi], hint);
  assert.match(ex, new RegExp(`Before<small>September · ${first.score}</small>`), hint);
  assert.match(ex, new RegExp(`After<small>December · ${last.score}</small>`), hint);
  assert.match(ex, new RegExp(`${last.score} out of 100, rated ${grade(last.score).label}`), hint);
  assert.match(ex, new RegExp(`${first.score} out of 100, rated ${grade(first.score).label}`), hint);
  assert.equal(last.findings.filter((f) => f.status === 'warn' || f.status === 'fail').length, 2, 'the picture says 2 problems are left');
});

// Tristan (Dec 19 2026): "confirm or submit buttons on everything that does something". On /team, a
// button, tick box or drop-down that saves the moment it is pressed asks first in the #ask box (cc.js
// ask()). The browser's own confirm() pop-up is not used any more: it looks different on every phone.
test('/team: one-tap actions ask first, and nothing uses the browser confirm() pop-up', () => {
  const dir = new URL('cc/', pub);
  const files = readdirSync(dir).filter((f) => f.endsWith('.js'));
  const src = Object.fromEntries(files.map((f) => [f, readFileSync(new URL(f, dir), 'utf8')]));
  for (const [f, s] of Object.entries(src)) assert.doesNotMatch(s, /(^|[^.\w])confirm\(/m, `${f} uses the browser confirm()`);
  assert.match(readFileSync(new URL('cc/index.html', pub), 'utf8'), /<dialog id="ask" aria-labelledby="ask-title">/);
  // every tick box that calls the server straight from onchange goes through askTick
  for (const [f, s] of Object.entries(src)) {
    for (const m of s.matchAll(/onchange: ([^\n]{0,80})/g)) {
      if (/api\(|act\(|call\(/.test(m[1])) assert.match(m[1], /askTick/, `${f}: a box saves on change without asking: ${m[1]}`);
    }
  }
  const cc = src['cc.js'];
  for (const what of ['Sign out?', 'Mark this meeting held?', 'Cancel this meeting?', 'Disconnect Google?', 'Remove from do-not-call?', 'Delete this draw?', 'Make a Stripe payment link?', 'Mark paid to caller?', 'Undo this payout?']) {
    assert.ok(cc.includes(what), `cc.js asks "${what}"`);
  }
  assert.match(cc, /askChange\(goal,/, 'the daily goal asks before it saves');
  assert.match(cc, /askChange\(niche,/, 'a niche change on Team asks before it saves');
  assert.match(cc, /no\.focus\(\)/, 'Cancel has the focus');
  for (const what of ['Run a website check?', 'Delete this task?', 'Turn client login off?', 'Start over from the drafts?']) assert.ok(src['clients.js'].includes(what), `clients.js asks "${what}"`);
  for (const what of ['Mark this done?', 'Remove this step?']) assert.ok(src['future.js'].includes(what), `future.js asks "${what}"`);
  for (const what of ['Mark this deadline done?', 'tax payment?']) assert.ok(src['tax.js'].includes(what), `tax.js asks "${what}"`);
});

test('About and service pages: generated, current, safe for the CSP, FAQ markup matches, linked and in the sitemap', async () => {
  const { ALL_PAGES, SERVICES } = await import('../scripts/pages.mjs');
  const sitemap = readFileSync(new URL('sitemap.xml', pub), 'utf8');
  const llms = readFileSync(new URL('llms.txt', pub), 'utf8');
  const strip = (h) => h.replace(/<!--build:fullcss-->[\s\S]*?<!--\/build:fullcss-->/, '');
  assert.ok(SERVICES.length >= 3, 'at least three service pages');
  for (const p of ALL_PAGES()) {
    const file = readFileSync(new URL('.' + p.path + 'index.html', pub), 'utf8');
    assert.equal(strip(file), strip(p.html), `${p.path} is out of date: run node scripts/pages.mjs && npm run build`);
    assert.doesNotMatch(file, /\sstyle=|<style|\son[a-z]+=/i, `${p.path}: no inline style or handlers`);
    assert.doesNotMatch(file, /<script(?![^>]*application\/ld\+json)[^>]*>/, `${p.path}: no inline script`);
    assert.match(file, /<link rel="stylesheet" href="\/build\/site-[A-Za-z0-9]+\.css">/);
    assert.match(file, /East Lansing, Michigan/, `${p.path} says where we are`);
    assert.match(file, /src="\/brand\/logo\.svg"/);
    assert.ok(sitemap.includes(`https://gleydemarketing.com${p.path}<`), `${p.path} in the sitemap`);
    assert.ok(llms.includes(`https://gleydemarketing.com${p.path})`), `${p.path} in llms.txt`);
    // the only price is the New Year rate note (data-promo, removed by the Worker once the rate ends)
    assert.match(file, /<p class="promo-note" data-promo><b>New Year rate:<\/b> sign by January 31, 2027 and pay from \$500 a month/, `${p.path}: New Year rate note`);
    const rest = file.replace(/<p class="promo-note" data-promo>[\s\S]*?<\/p>/, '');
    assert.doesNotMatch(rest, /\$\d|\b(we|i) guarantee|guaranteed (to rank|rankings|results|#1|page one)/i, `${p.path}: no prices or promises`);
    const ld = JSON.parse(file.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
    const faq = ld['@graph'].find((n) => n['@type'] === 'FAQPage');
    if (faq) {
      const visible = [...file.matchAll(/<h3>([^<]+)<\/h3>/g)].map((m) => m[1].replace(/&amp;/g, '&').replace(/&quot;/g, '"'));
      assert.deepEqual(faq.mainEntity.map((q) => q.name), visible, `${p.path}: FAQ markup matches the visible questions`);
    }
  }
  for (const s of SERVICES) assert.match(html, new RegExp(`href="/services/${s.slug}/"`), `home page links to ${s.slug}`);
  const footer = html.slice(html.indexOf('<footer class="site-footer">'), html.indexOf('</footer>'));
  assert.match(footer, /href="\/about\/"/);
  assert.match(footer, /href="\/services\/"/);
  // every official profile is linked in the footer and listed in the markup
  const { PROFILES } = await import('../scripts/pages.mjs');
  const ld = JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
  const org = ld['@graph'].find((n) => n['@id'] === 'https://gleydemarketing.com/#org');
  assert.deepEqual(org.sameAs, PROFILES.map(([, u]) => u));
  for (const [, u] of PROFILES) assert.ok(footer.includes(`href="${u}"`), `home footer links ${u}`);
});

test('the home page says where we are, in the opening and in LocalBusiness markup', () => {
  const ld = JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
  const org = ld['@graph'].find((n) => [].concat(n['@type']).includes('ProfessionalService'));
  assert.ok(org, 'LocalBusiness (ProfessionalService) markup');
  assert.equal(org.name, 'Gleyde Marketing');
  assert.equal(org.legalName, 'Gleyde Technologies, LLC');
  assert.equal(org.address.addressLocality, 'East Lansing');
  assert.equal(org.address.streetAddress, undefined, 'no street address until we have a real office');
  assert.match(html.match(/<p class="lead">([\s\S]*?)<\/p>/)[1], /East Lansing, Michigan/);
  assert.match(html.match(/<title>([^<]+)<\/title>/)[1], /East Lansing/);
});

test('one look everywhere: extra pages share the top links and Book a meeting; FAQ and llms.txt prices match the plans', async () => {
  const { PACKAGES, NEW_YEAR_RATE } = await import('../src/config.js');
  const { ALL_PAGES, TOP_LINKS } = await import('../scripts/pages.mjs');
  const pages = [...ALL_PAGES().map((p) => [p.path, p.html]), ['/privacy/', readFileSync(new URL('privacy/index.html', pub), 'utf8')], ['/404', readFileSync(new URL('404.html', pub), 'utf8')]];
  for (const [path, page] of pages) {
    const nav = page.match(/<nav class="nav-links" aria-label="Main">([\s\S]*?)<\/nav>/);
    assert.ok(nav, `${path}: has the main links`);
    for (const [href] of TOP_LINKS) assert.ok(nav[1].includes(`href="${href}"`), `${path}: links ${href}`);
    assert.match(page, /<a class="nav-cta" href="\/#book">/, `${path}: Book a meeting at the top`);
    assert.doesNotMatch(page, /ornament|nav-ring|cta-shine/, `${path}: no old glow or diamond`);
  }
  const money = (n) => `$${n.toLocaleString('en-US')}`;
  const faq = html.slice(html.indexOf('<summary>How much does it cost?'), html.indexOf('</details>', html.indexOf('<summary>How much does it cost?')));
  const llms = readFileSync(new URL('llms.txt', pub), 'utf8');
  for (const p of PACKAGES) {
    assert.ok(faq.includes(`<b>${money(p.setup)}</b>`), `FAQ setup ${p.setup}`);
    assert.ok(faq.includes(`<b>${money(p.monthly)}</b>`), `FAQ ${p.name} ${p.monthly}`);
    assert.ok(faq.includes(`<b>${money(NEW_YEAR_RATE.monthly[p.id])}</b>`), `FAQ ${p.name} New Year rate`);
    assert.ok(llms.includes(`${p.name} ${money(p.monthly)} a month`), `llms.txt ${p.name}`);
  }
  assert.match(faq, /<span data-promo>[^<]*Sign by January 31, 2027/, 'the New Year sentence disappears with the offer');
  assert.doesNotMatch(html + llms, /founding rate/i);
});

test('the New Year rate deadline shows on every public page and in the booking section (Tristan, Dec 21 2026)', async () => {
  const { PACKAGES, NEW_YEAR_RATE } = await import('../src/config.js');
  const from = `$${Math.min(...PACKAGES.map((p) => NEW_YEAR_RATE.monthly[p.id])).toLocaleString('en-US')}`;
  assert.equal(NEW_YEAR_RATE.endsLabel, 'January 31, 2027');
  const hero = html.slice(html.indexOf('<section class="hero"'), html.indexOf('</section>', html.indexOf('<section class="hero"')));
  assert.match(hero, new RegExp(`<p class="hero-promo" data-promo><a href="#plans"><b>New Year rate:</b> sign by January 31, 2027 and pay from \\${from} a month`));
  const book = html.slice(html.indexOf('<section id="book"'), html.indexOf('</section>', html.indexOf('<section id="book"')));
  assert.match(book, /data-promo><b>New Year rate:<\/b> businesses that sign by January 31, 2027 pay from \$500 a month/);
  for (const p of ['privacy/index.html', '404.html', 'about/index.html', 'services/index.html']) {
    const page = readFileSync(new URL(p, pub), 'utf8');
    assert.match(page, new RegExp(`<p class="promo-note" data-promo><b>New Year rate:</b> sign by January 31, 2027 and pay from \\${from} a month`), `${p} shows the deadline`);
  }
  // every New Year line on the public pages carries data-promo (so it is removed after Jan 31), except the
  // agreement, whose terms say what applies to clients who accepted by then
  for (const p of ['index.html', 'privacy/index.html', '404.html', 'about/index.html']) {
    const page = readFileSync(new URL(p, pub), 'utf8').replace(/<script[\s\S]*?<\/script>/g, '');
    const lines = page.split('\n').filter((l) => /New Year rate/.test(l));
    assert.ok(lines.length > 0);
    for (const l of lines) assert.match(l, /data-promo/, `${p}: ${l.slice(0, 80)}`);
  }
});

test('the privacy notice says what the site really does (Dec 21 2026 gaps review)', async () => {
  const { TRAFFIC, REMINDERS } = await import('../src/config.js');
  const page = readFileSync(new URL('privacy/index.html', pub), 'utf8');
  const text = page.slice(page.indexOf('<main'), page.indexOf('</main>')).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  assert.match(text, /Last updated December 22, 2026/);
  // every way the site takes in information has its own part
  for (const h of ['The free AI Visibility Check', 'Booking a meeting', 'The contact form', 'Calls and emails to businesses', 'Clients', 'People who work with us',
    'Counting visits', 'Cookies and your browser', 'What we do not do', 'Services we use', 'How long we keep it', 'Seeing or deleting your information, and calls'])
    assert.ok(page.includes(`<h2>${h}</h2>`), `has "${h}"`);
  // the check keeps the one-way code with each check (src/public.js saves audits.ip_hash), not "for a short time"
  assert.match(text, /one-way code made from your IP address[^.]*with each check\. We do not store the IP address itself\./);
  assert.doesNotMatch(text, /for a short time/);
  // visitor counting: described only as it is built (src/traffic.js), and only while it is switched on
  assert.equal(TRAFFIC.on, true, 'if counting is switched off for good, take "Counting visits" out of the notice');
  assert.match(text, /with no cookies and no outside analytics service/);
  assert.match(text, /one-way code from the date, the IP address and the browser type\. The code changes every day, cannot be turned back into an IP address, and is deleted the next day/);
  assert.match(text, new RegExp(`the daily page counts after about ${Math.round(TRAFFIC.keepDays / 30.44)} months`));
  // bookings, reminders, clients and the services named are the ones the code uses
  assert.ok(REMINDERS.dayBeforeHours === 24 && REMINDERS.hourBeforeMinutes === 60);
  assert.match(text, /reminders before the call \(normally the day before and an hour before\)/);
  for (const s of ['Cloudflare', 'Resend', 'Google Calendar', 'Google Meet', 'Stripe', 'Discord', 'Overture Maps', 'do-not-call list'])
    assert.ok(text.includes(s), `names ${s}`);
  assert.match(text, /We put no cookies of our own in a visitor’s browser\. Cloudflare, which protects the site, may set a security cookie of its own/);
  assert.match(text, /We do not sell or rent your information/);
  // nothing the business does not do: no phone number, no promise of a reply time, no street address
  assert.doesNotMatch(text, /within \d+ (days|hours)|\(\d{3}\) \d{3}|Coolidge/);
  assert.match(page, /<meta name="description" content="What Gleyde Marketing collects through the free check, meeting bookings, calls and client work, why, and how to ask us to delete it\.">/);
});
