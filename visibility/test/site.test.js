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

test('fact strip numbers are real: they match the code', () => {
  const facts = [...html.matchAll(/class="count" data-to="(\d+)">\d+<\/[^>]+>(?:<\/b>)?<span>([^<]+)</g)].map((m) => [Number(m[1]), m[2]]);
  const want = {
    'real checks per scan': ALL_CHECKS.length,
    'AI and search crawlers tested in robots.txt': AI_BOTS.length,
    'scored categories': Object.keys(CATEGORIES).length,
    'pages read, at most': LIMITS.maxPagesPerAudit,
    'minute walkthrough, free': MEETINGS.lengthMin,
    'for the check': 0,
  };
  assert.equal(facts.length, Object.keys(want).length);
  for (const [n, label] of facts) assert.equal(n, want[label], label);
  assert.match(html, new RegExp(`${ALL_CHECKS.length} real checks`));
});

test('the demo chat is labelled as an illustration, and there is no invented proof', () => {
  assert.match(html, /class="tag">Illustration</);
  assert.match(text, /Illustration of the kind of answer AI assistants give\. Not a real AI answer/);
  assert.doesNotMatch(html, /<blockquote|class="[^"]*(testimonial|logo-wall|client-logos|review-card)/i, 'no testimonial or logo markup');
  for (const bad of [/\b\d[\d,]*\+?\s+(businesses|clients|customers) (helped|served|trust)/i, /\b(we|i) guarantee|guaranteed (to rank|rankings|results|#1|page one)/i, /only \d+ (spots|slots) left/i, /offer ends/i, /★★★★★/]) {
    assert.doesNotMatch(text, bad);
  }
  assert.match(text, /Run it on your own site/);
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
  const visible = [...html.matchAll(/<details><summary>([^<]+)<\/summary>/g)].map((m) => m[1].replace(/&amp;/g, '&'));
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

test('every page script has no third-party URLs and never writes innerHTML', () => {
  const src = ['app.js', 'fx.js', 'nav.js', 'scan.js', 'ticker.js', 'quality.js', 'vitals.js', 'gem/client.js', 'gem/worker.js', 'gem/core.js'].map((f) => [f, new URL(f, web)]);
  const built = readdirSync(new URL('build/', pub)).filter((x) => x.endsWith('.js') && !x.startsWith('gem-worker')).map((f) => [f, new URL(`build/${f}`, pub)]);
  for (const [f, url] of [...src, ...built]) {
    const js = readFileSync(url, 'utf8');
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

test('the contact section shows both founders with working email links and a real, sized photo', () => {
  for (const [name, mail] of [['Sam Eyde III', 'sameyde@gleydetechnologies.com'], ['Tristan Kerr', 'tristankerr@gleydetechnologies.com']]) {
    assert.match(html, new RegExp(`<h3>${name}</h3>`));
    assert.match(html, new RegExp(`href="mailto:${mail.replace('.', '\\.')}"`));
  }
  const img = html.match(/<img class="avatar" src="\/([^"]+)" width="(\d+)" height="(\d+)" alt="([^"]+)"/);
  assert.ok(img, 'team photo has width, height and alt (no layout shift, screen-reader name)');
  assert.ok(readFileSync(new URL(img[1], pub)).length < 30000, 'team photo stays small');
});

test('the committed front-end build is current (node scripts/build.mjs)', () => {
  execFileSync(process.execPath, [new URL('../scripts/build.mjs', import.meta.url).pathname, '--check'], { stdio: 'pipe' });
});

test('the hero gem: a sized still image (no layout shift) that is preloaded, with a hashed, immutable name', () => {
  const img = html.match(/<img class="gem-still" src="(\/build\/gem-720-\w+\.webp)" srcset="[^"]+" sizes="[^"]+" width="720" height="864" alt=""/);
  assert.ok(img, 'gem still has width, height, srcset and an empty alt (it is decorative)');
  assert.match(html, new RegExp(`<link rel="preload" as="image" href="${img[1]}" media="\\(min-width: 980px\\)"`));
  assert.ok(readFileSync(new URL(img[1].slice(1), pub)).length < 40000, 'gem still stays small');
  assert.match(html, /<div class="gem-slot" aria-hidden="true">/);
});

test('the nav: real links to each section, a labelled menu button, and a skip link before it', () => {
  for (const id of ['how', 'fix', 'faq', 'contact', 'check']) {
    assert.match(html, new RegExp(`href="#${id}"`));
    assert.match(html, new RegExp(`id="${id}"`), `section #${id} exists`);
  }
  assert.match(html, /<button class="menu-btn" type="button" aria-expanded="false" aria-controls="menu" hidden><span class="sr-only">Menu<\/span>/);
  assert.ok(html.indexOf('class="skip"') < html.indexOf('id="topbar"'));
  assert.match(html, /<a class="brand" href="\/" aria-label="Gleyde AI Visibility, home">/);
});
