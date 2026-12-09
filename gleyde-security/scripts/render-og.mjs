/* Renders the social-share (Open Graph) image for every page, 1200x630 JPEG, into
   public/assets/og/. Hand-built HTML + SVG, self-hosted fonts, nothing fetched.
     node scripts/render-og.mjs
   Needs Playwright's Chromium (already used by the browser tests). */
import { createRequire } from "node:module";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { sealFull, sealSmall, goldGradient, iconSvg } from "./seal.mjs";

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

/* The Seal, full engraving, as the picture on every card (scripts/seal.mjs). */
const DOOR = `<svg class="door" viewBox="0 0 120 120" aria-hidden="true"><defs>${goldGradient("og-g")}</defs>${sealFull({ ink: "url(#og-g)", line: 0.55 })}</svg>`;
const SMALL = `<svg width="44" height="44" viewBox="0 0 120 120"><defs>${goldGradient("og-s")}</defs>${sealSmall({ ink: "url(#og-s)" })}</svg>`;

const page = ([eyebrow, head, note]) => `<!doctype html><html><head><meta charset="utf-8"><style>
@font-face{font-family:S;src:url(${font("gleyde-serif-500-v2.woff2")})}
@font-face{font-family:S;font-style:italic;src:url(${font("gleyde-serif-500-italic-v2.woff2")})}
@font-face{font-family:I;src:url(${font("gleyde-sans-var.woff2")});font-weight:100 900}
*{margin:0;box-sizing:border-box}
body{width:1200px;height:630px;overflow:hidden;background:#0b0b0c;color:#f2ede4;font-family:I;position:relative}
body:before{content:"";position:absolute;inset:0;background:radial-gradient(700px 520px at 88% 50%,rgba(201,168,106,.18),transparent 70%),radial-gradient(900px 500px at 0% 100%,rgba(201,168,106,.06),transparent 70%)}
.door{position:absolute;width:520px;height:520px;right:-30px;top:55px;filter:drop-shadow(0 30px 50px rgba(0,0,0,.7))}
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
<div class="b">${SMALL}<div>GLEYDE<small>CYBERSECURITY</small></div></div>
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

/* Icons: the SVG favicon, plus PNGs for iPhone home screens and the web app manifest. */
const IMG = join(ROOT, "public/assets/img");
writeFileSync(join(IMG, "favicon.svg"), iconSvg() + "\n");
for (const [name, size] of [["apple-touch-icon.png", 180], ["icon-512.png", 512]]) {
  await tab.setViewportSize({ width: size, height: size });
  await tab.setContent(`<body style="margin:0">${iconSvg({ rounded: false }).replace("<svg ", `<svg width="${size}" height="${size}" `)}</body>`);
  writeFileSync(join(IMG, name), await tab.screenshot({ type: "png" }));
}
await browser.close();
console.log(`Rendered ${Object.keys(CARDS).length} images to public/assets/og/ and the icons to public/assets/img/`);
