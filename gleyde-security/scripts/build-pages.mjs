#!/usr/bin/env node
/* Builds public/*.html from pages/*.html.

   Each file in pages/ starts with a JSON block in an HTML comment, then the page's <main>:

     <!--page
     { "out": "services.html", "path": "/services", "nav": "/services",
       "title": "…", "description": "…", "og": "services", "scripts": ["story.js"],
       "turnstile": false, "head": "<raw head lines, optional, replaces title/description>" }
     -->
     <main id="main"> … </main>

   The shared <head>, header and footer live in this file, so every page is identical where it
   should be. After writing, it refreshes the ?v= fingerprints on /assets links, applies the
   Gleyde Shield launch flag (lib/shield.js) and regenerates sitemap.xml.

   Run: npm run build:pages            (writes)
        npm run build:pages -- --check (fails if public/ is out of date) */
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { syncHtml } from "./shield-sync.mjs";
import { sealSmall } from "./seal.mjs";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const PAGES = path.join(ROOT, "pages");
const PUB = path.join(ROOT, "public");
const SITE = "https://gleyde.com";

const NAV = [
  ["/services", "Services"],
  ["/industries", "Who we help"],
  ["/shield", "Shield"],
  ["/how-it-works", "How It Works"],
  ["/about", "About"],
  ["/contact", "Contact"],
];

const esc = (s) => String(s).replace(/&(?![a-z#0-9]+;)/gi, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");

/* The Seal (scripts/seal.mjs): small version, classes drive the header draw-in. */
const MARK = `<svg class="mark seal" viewBox="0 0 120 120" aria-hidden="true" focusable="false">${sealSmall({ anim: true })}</svg>`;
const BRAND = `<a class="brand" href="/" aria-label="Gleyde Cybersecurity, home">${MARK}<span class="brand-text"><span class="brand-name">Gleyde</span><span class="brand-sub">Cybersecurity</span></span></a>`;

/* Structured data as microdata: the CSP lint forbids inline scripts, so no JSON-LD.
   FAQ blocks become FAQPage; the $1,000 offer becomes a Service with an Offer. */
function microdata(html) {
  html = html.replace(/<div class="faq([^"]*)">/g, '<div class="faq$1" itemscope itemtype="https://schema.org/FAQPage">');
  html = html.replace(/<details><summary>([\s\S]*?)<\/summary>([\s\S]*?)<\/details>/g, (all, q, a) =>
    `<details itemscope itemprop="mainEntity" itemtype="https://schema.org/Question"><summary itemprop="name">${q}</summary><div itemscope itemprop="acceptedAnswer" itemtype="https://schema.org/Answer"><div itemprop="text">${a}</div></div></details>`);
  html = html.replace('<div class="offer reveal">', `<div class="offer reveal" itemscope itemtype="https://schema.org/Service">
          <meta itemprop="serviceType" content="Website and email security audit and remediation">
          <span hidden itemprop="provider" itemscope itemtype="https://schema.org/ProfessionalService"><meta itemprop="name" content="Gleyde Cybersecurity"><link itemprop="url" href="/"></span>
          <span hidden itemprop="offers" itemscope itemtype="https://schema.org/Offer"><meta itemprop="price" content="1000"><meta itemprop="priceCurrency" content="USD"><link itemprop="url" href="/services"></span>`);
  html = html.replace('<h2 id="offer-title">', '<h2 id="offer-title" itemprop="name">');
  return html;
}

function header(current) {
  const items = NAV.map(([href, label]) => `        <li><a href="${href}"${href === current ? ' aria-current="page"' : ""}>${label}</a></li>`).join("\n");
  return `  <header class="site-header">
    <div class="scroll-progress" aria-hidden="true"></div>
    <nav class="wrap nav" aria-label="Main">
      ${BRAND}
      <button class="nav-toggle" type="button" aria-expanded="false" aria-controls="nav-menu" aria-label="Menu">
        <span></span><span></span>
      </button>
      <ul class="nav-menu" id="nav-menu">
${items}
        <li class="nav-cta"><a class="btn btn-line" href="/security-check"${current === "/security-check" ? ' aria-current="page"' : ""}>Free security check</a></li>
      </ul>
    </nav>
  </header>`;
}

const FOOTER = `  <footer class="site-footer">
    <div class="wrap">
      <div class="footer-top">
        <div class="footer-seal" aria-hidden="true"></div>
        <p class="footer-line">Found. Fixed. <em>Proven.</em></p>
        <a class="btn btn-gold" href="/contact">Book the $1,000 Audit &amp; Fix <span class="arrow" aria-hidden="true">&rarr;</span></a>
      </div>
      <div class="footer-grid">
        <div class="footer-brand" itemscope itemtype="https://schema.org/ProfessionalService">
          <meta itemprop="name" content="Gleyde Cybersecurity">
          <link itemprop="url" href="/">
          <link itemprop="image" href="/assets/og/home.jpg">
          ${BRAND}
          <p itemprop="description">Website and email security for small practices and firms: found, fixed and proven, for one flat price. A division of Gleyde Technologies, LLC.</p>
        </div>
        <nav aria-label="Services">
          <p class="footer-h">Services</p>
          <ul class="footer-links">
            <li><a href="/services">Full Audit &amp; Fix</a></li>
            <li><a href="/security-check">Free Security Check</a></li>
            <li><a href="/sample-report">Sample report</a></li>
            <li><a href="/shield">Gleyde Shield</a></li>
          </ul>
        </nav>
        <nav aria-label="Who we help">
          <p class="footer-h">Who we help</p>
          <ul class="footer-links">
            <li><a href="/dental">Dental practices</a></li>
            <li><a href="/medical">Medical clinics</a></li>
            <li><a href="/law">Law firms</a></li>
            <li><a href="/accounting">Accounting firms</a></li>
          </ul>
        </nav>
        <nav aria-label="Company">
          <p class="footer-h">Company</p>
          <ul class="footer-links">
            <li><a href="/how-it-works">How It Works</a></li>
            <li><a href="/about">About</a></li>
            <li><a href="/contact">Contact</a></li>
            <li><a href="/privacy">Privacy</a></li>
            <li><a href="/.well-known/security.txt">security.txt</a></li>
          </ul>
        </nav>
      </div>
      <div class="footer-bottom">
        <span>&copy; <span data-year>2026</span> Gleyde Technologies, LLC</span>
        <span>We only test systems we have written permission to test.</span>
        <span>No trackers, no ads, no outside scripts.</span>
      </div>
    </div>
  </footer>`;

function head(m) {
  const lines = [];
  if (m.head) lines.push(...m.head.split("\n").map((l) => "  " + l.trim()));
  else {
    lines.push(`  <title>${esc(m.title)}</title>`);
    lines.push(`  <meta name="description" content="${esc(m.description)}">`);
  }
  if (m.path) lines.push(`  <link rel="canonical" href="${SITE}${m.path === "/" ? "/" : m.path}">`);
  lines.push(`  <meta name="theme-color" content="#0b0b0c">`);
  lines.push(`  <meta property="og:type" content="website">`);
  lines.push(`  <meta property="og:site_name" content="Gleyde Cybersecurity">`);
  if (m.headOg) lines.push(...m.headOg.split("\n").map((l) => "  " + l.trim()));
  if (!m.head) {
    lines.push(`  <meta property="og:title" content="${esc(m.ogTitle || m.title)}">`);
    lines.push(`  <meta property="og:description" content="${esc(m.description)}">`);
  }
  if (m.path) lines.push(`  <meta property="og:url" content="${SITE}${m.path}">`);
  if (m.og) {
    lines.push(`  <meta property="og:image" content="${SITE}/assets/og/${m.og}.jpg">`);
    lines.push(`  <meta property="og:image:width" content="1200">`);
    lines.push(`  <meta property="og:image:height" content="630">`);
    lines.push(`  <meta name="twitter:card" content="summary_large_image">`);
  }
  lines.push(`  <link rel="icon" href="/assets/img/favicon.svg" type="image/svg+xml">`);
  lines.push(`  <link rel="apple-touch-icon" href="/assets/img/apple-touch-icon.png">`);
  lines.push(`  <link rel="manifest" href="/site.webmanifest">`);
  lines.push(`  <link rel="preload" href="/assets/fonts/gleyde-serif-500-v2.woff2" as="font" type="font/woff2" crossorigin>`);
  lines.push(`  <link rel="preload" href="/assets/fonts/gleyde-serif-500-italic-v2.woff2" as="font" type="font/woff2" crossorigin>`);
  lines.push(`  <link rel="preload" href="/assets/fonts/gleyde-sans-var.woff2" as="font" type="font/woff2" crossorigin>`);
  lines.push(`  <link rel="stylesheet" href="/assets/css/tokens.css">`);
  lines.push(`  <link rel="stylesheet" href="/assets/css/site.css">`);
  lines.push(`  <script src="/assets/js/site.js"></script>`);
  lines.push(`  <script src="/assets/js/chat.js" defer></script>`);
  for (const s of m.scripts || []) lines.push(`  <script src="/assets/js/${s}" defer></script>`);
  if (m.turnstile) lines.push(`  <script src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit&amp;onload=gleydeTurnstileReady" async defer></script>`);
  return lines.join("\n");
}

function fingerprint(html) {
  return html.replace(/((?:href|src)=)"(\/assets\/(?:css|js)\/[A-Za-z0-9_.-]+\.(?:css|js))(?:\?v=[0-9a-f]+)?"/g, (_, attr, p) => {
    const v = createHash("sha256").update(readFileSync(path.join(PUB, p))).digest("hex").slice(0, 10);
    return `${attr}"${p}?v=${v}"`;
  });
}

export function build() {
  const out = new Map();
  for (const f of readdirSync(PAGES).filter((x) => x.endsWith(".html")).sort()) {
    const src = readFileSync(path.join(PAGES, f), "utf8");
    const m0 = src.match(/^<!--page\s*([\s\S]*?)\n-->\s*/);
    if (!m0) throw new Error(`${f}: missing <!--page {...} --> header`);
    const m = JSON.parse(m0[1]);
    const main = src.slice(m0[0].length).trimEnd();
    const html = `<!doctype html>
<html lang="en" class="no-js">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
${head(m)}
</head>
<body${m.bodyClass ? ` class="${m.bodyClass}"` : ""}>
  <a class="skip-link" href="#main">Skip to content</a>
${header(m.nav)}

${main}

${FOOTER}
</body>
</html>
`;
    out.set(m.out, { html: syncHtml(fingerprint(microdata(html))), meta: m });
  }
  const urls = [...out.values()].filter((p) => p.meta.path && !p.meta.noindex).map((p) => p.meta.path);
  const sitemap = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map((u) => `  <url><loc>${SITE}${u}</loc></url>`).join("\n")}
</urlset>
`;
  return { pages: out, sitemap };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const check = process.argv.includes("--check");
  const { pages, sitemap } = build();
  let stale = 0;
  const write = (file, text) => {
    const p = path.join(PUB, file);
    let cur = "";
    try { cur = readFileSync(p, "utf8"); } catch {}
    if (cur === text) return;
    stale++;
    if (check) console.error(`out of date: public/${file}`);
    else { writeFileSync(p, text); console.log(`wrote public/${file}`); }
  };
  for (const [file, { html }] of pages) write(file, html);
  write("sitemap.xml", sitemap);
  if (check && stale) process.exit(1);
}
