/* Renders the social-share (Open Graph) image for every page, 1200x630 JPEG, into
   public/assets/og/. Hand-built HTML + SVG, self-hosted fonts, nothing fetched.
     node scripts/render-og.mjs
   Needs Playwright's Chromium (already used by the browser tests). */
import { createRequire } from "node:module";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const FONTS = join(ROOT, "public/assets/fonts");
const font = (f) => `data:font/woff2;base64,${readFileSync(join(FONTS, f)).toString("base64")}`;

/* key: [eyebrow, headline (*word* = italic brass), footer note] */
const CARDS = {
  home: ["Website & email security", "Found. Fixed. *Proven.*", "One flat price: $1,000"],
  services: ["Full Audit & Fix", "$1,000. *Flat.*", "Audit, fixes and a re-test, agreed in writing"],
  "security-check": ["Free tool", "Grade your website *in a minute.*", "Public information only"],
  "how-it-works": ["How it works", "Consult. Scope. Audit. *Fix.*", "You approve every step"],
  about: ["About Gleyde", "Small team. *Signed scope.*", "A division of Gleyde Technologies, LLC"],
  contact: ["Contact", "Book the *Audit & Fix.*", "$1,000 flat, per website"],
  privacy: ["Privacy", "No trackers. *No ads.*", "What we collect, why, and for how long"],
  shield: ["Gleyde Shield", "Launching *soon.*", "Monthly website security, early access"],
  industries: ["Who we help", "Offices people trust *with private details.*", "Dental · Medical · Law · Accounting"],
  dental: ["For dental practices", "Patient trust, *locked in.*", "Website & email security, $1,000 flat"],
  medical: ["For medical clinics", "Your portal, *your email, secured.*", "Website & email security, $1,000 flat"],
  law: ["For law firms", "Client confidences, *kept.*", "Website & email security, $1,000 flat"],
  accounting: ["For accounting firms", "Client files, *closed tight.*", "Website & email security, $1,000 flat"],
  "sample-report": ["Sample report", "What *proof* looks like.", "Fictional business, real format"],
};

const bolts = Array.from({ length: 12 }, (_, i) => {
  const a = (i / 12) * Math.PI * 2;
  const x = 300 + Math.cos(a) * 214, y = 300 + Math.sin(a) * 214;
  return `<rect x="${x - 15}" y="${y - 7}" width="30" height="14" rx="3" transform="rotate(${(a * 180) / Math.PI} ${x} ${y})" fill="url(#steel)" stroke="#000" stroke-opacity=".5"/>`;
}).join("");
const ticks = Array.from({ length: 120 }, (_, i) => {
  const a = (i / 120) * Math.PI * 2, r1 = 268, r2 = i % 10 ? 276 : 286;
  return `<line x1="${300 + Math.cos(a) * r1}" y1="${300 + Math.sin(a) * r1}" x2="${300 + Math.cos(a) * r2}" y2="${300 + Math.sin(a) * r2}" stroke="#c9a86a" stroke-opacity="${i % 10 ? 0.25 : 0.6}"/>`;
}).join("");
const DOOR = `<svg class="door" viewBox="0 0 600 600" aria-hidden="true">
  <defs>
    <radialGradient id="steel" cx="35%" cy="30%"><stop offset="0" stop-color="#3a3833"/><stop offset=".6" stop-color="#1c1b18"/><stop offset="1" stop-color="#0d0d0c"/></radialGradient>
    <radialGradient id="face" cx="40%" cy="32%"><stop offset="0" stop-color="#2a2925"/><stop offset="1" stop-color="#0f0f0e"/></radialGradient>
    <linearGradient id="brass" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#e7cf98"/><stop offset=".5" stop-color="#b8924f"/><stop offset="1" stop-color="#6e5428"/></linearGradient>
  </defs>
  ${ticks}
  <circle cx="300" cy="300" r="258" fill="url(#steel)" stroke="#c9a86a" stroke-opacity=".35"/>
  ${bolts}
  <circle cx="300" cy="300" r="196" fill="url(#face)" stroke="#000" stroke-opacity=".6" stroke-width="3"/>
  <circle cx="300" cy="300" r="182" fill="none" stroke="#c9a86a" stroke-opacity=".18"/>
  <circle cx="300" cy="300" r="150" fill="none" stroke="#fff" stroke-opacity=".04" stroke-width="18"/>
  <circle cx="300" cy="300" r="92" fill="url(#brass)"/>
  <circle cx="300" cy="300" r="70" fill="#14130f" stroke="#e7cf98" stroke-opacity=".5"/>
  <g stroke="url(#brass)" stroke-width="16" stroke-linecap="round"><line x1="300" y1="160" x2="300" y2="230"/><line x1="300" y1="370" x2="300" y2="440"/><line x1="160" y1="300" x2="230" y2="300"/><line x1="370" y1="300" x2="440" y2="300"/></g>
  <circle cx="300" cy="300" r="26" fill="url(#brass)"/>
</svg>`;

const page = ([eyebrow, head, note]) => `<!doctype html><html><head><meta charset="utf-8"><style>
@font-face{font-family:S;src:url(${font("gleyde-serif-500-v2.woff2")})}
@font-face{font-family:S;font-style:italic;src:url(${font("gleyde-serif-500-italic-v2.woff2")})}
@font-face{font-family:I;src:url(${font("gleyde-sans-var.woff2")});font-weight:100 900}
*{margin:0;box-sizing:border-box}
body{width:1200px;height:630px;overflow:hidden;background:#0b0b0c;color:#f2ede4;font-family:I;position:relative}
body:before{content:"";position:absolute;inset:0;background:radial-gradient(700px 520px at 88% 50%,rgba(201,168,106,.18),transparent 70%),radial-gradient(900px 500px at 0% 100%,rgba(201,168,106,.06),transparent 70%)}
.door{position:absolute;width:640px;height:640px;right:-150px;top:-5px;filter:drop-shadow(0 40px 60px rgba(0,0,0,.8))}
.c{position:absolute;left:76px;top:64px;bottom:60px;width:640px;display:flex;flex-direction:column}
.b{display:flex;align-items:center;gap:16px;font-family:S;font-size:30px;letter-spacing:.32em}
.b small{display:block;font-family:I;font-size:12px;letter-spacing:.42em;color:#a39d92;margin-top:2px}
.e{margin-top:auto;font-size:18px;letter-spacing:.3em;text-transform:uppercase;color:#d8bd85;display:flex;align-items:center;gap:16px}
.e:before{content:"";width:44px;height:1px;background:#c9a86a}
h1{font-family:S;font-weight:500;font-size:84px;line-height:.98;margin:22px 0 30px;letter-spacing:-.01em}
h1 em{color:#d8bd85}
.n{font-size:22px;color:#a39d92;padding-top:22px;border-top:1px solid rgba(242,237,228,.12);display:flex;justify-content:space-between}
.n b{font-weight:500;color:#f2ede4}
</style></head><body>${DOOR}<div class="c">
<div class="b"><svg width="40" height="40" viewBox="0 0 40 40"><rect x="8" y="8" width="24" height="24" transform="rotate(45 20 20)" fill="none" stroke="#c9a86a" stroke-width="2"/><rect x="15" y="15" width="10" height="10" transform="rotate(45 20 20)" fill="#c9a86a"/></svg><div>GLEYDE<small>CYBERSECURITY</small></div></div>
<p class="e">${eyebrow.replace(/&/g, "&amp;")}</p>
<h1>${head.replace(/&/g, "&amp;").replace(/\*(.+?)\*/g, "<em>$1</em>")}</h1>
<p class="n"><span>${note.replace(/&/g, "&amp;")}</span><b>gleyde.com</b></p>
</div></body></html>`;

const out = join(ROOT, "public/assets/og");
mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
const tab = await browser.newPage({ viewport: { width: 1200, height: 630 } });
for (const [key, card] of Object.entries(CARDS)) {
  await tab.setContent(page(card), { waitUntil: "load" });
  await tab.evaluate(() => document.fonts.ready);
  writeFileSync(join(out, `${key}.jpg`), await tab.screenshot({ type: "jpeg", quality: 84 }));
}
await browser.close();
console.log(`Rendered ${Object.keys(CARDS).length} images to public/assets/og/`);
