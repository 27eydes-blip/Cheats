#!/usr/bin/env node
// Turns one action photo into fast, responsive web images, and makes the icons.
//
//   1. Put the photo at photos/hero.jpg (or .jpeg / .png / .webp / .heic)
//   2. npm install && npm run images
//
// Optional: photos/about.jpg for the About portrait, and photos/gallery-N.jpg listed in site.json "gallery".
// Writes public/images/<name>-<width>.{avif,webp,jpg} (never larger than the original),
// public/images/emmett-eyde-og.jpg (1200x630 for link previews) and the favicons.
// sharp drops all metadata by default, so GPS location and camera details in
// the original photo are NOT copied to the website.

import { existsSync, readFileSync, writeFileSync, mkdirSync, readdirSync, unlinkSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const site = JSON.parse(readFileSync(join(root, "data/site.json"), "utf8"));
const outDir = join(root, "public/images");
mkdirSync(outDir, { recursive: true });

const find = (name) => ["jpg", "jpeg", "png", "webp", "heic"].map((e) => join(root, `photos/${name}.${e}`)).find(existsSync);
const src = find("hero");
if (!src) {
  console.error("No photo found. Save the action photo as photos/hero.jpg and run again.");
  process.exit(1);
}

// Keeps each photo's own shape and never upscales: a small source gets one size, a big one gets 640/1024/1600.
const manifest = {};
async function responsive(key, file, baseName) {
  const img = sharp(file).rotate(); // apply EXIF orientation; metadata is dropped on output
  const { width, height } = await img.clone().toBuffer({ resolveWithObject: true }).then((r) => r.info);
  let widths = [640, 1024, 1600].filter((w) => w <= width);
  if (!widths.length || width > widths.at(-1)) widths.push(width);
  for (const w of widths) {
    const r = img.clone().resize({ width: w });
    const name = `${baseName}-${w}`;
    await r.clone().avif({ quality: 55, effort: 6 }).toFile(join(outDir, `${name}.avif`));
    await r.clone().webp({ quality: 78 }).toFile(join(outDir, `${name}.webp`));
    await r.clone().jpeg({ quality: 82, mozjpeg: true, progressive: true }).toFile(join(outDir, `${name}.jpg`));
  }
  manifest[key] = { base: baseName, widths, width, height };
  console.log(`  ${key}: ${file.replace(root + "/", "")} ${width}x${height} -> ${widths.join(", ")}w`);
}

// Remove images from an earlier run so stale sizes don't linger
for (const f of readdirSync(outDir)) if (/\.(avif|webp|jpg|png)$/.test(f) && f !== "emmett-eyde-og.jpg") unlinkSync(join(outDir, f));

// photos/hero-clean.jpg = the hero with the ball painted out (the page draws the ball on its own
// layer so it can fly to the hoop). Falls back to the original photo.
const clean = join(root, "photos/hero-clean.jpg");
await responsive("hero", existsSync(clean) ? clean : src, site.photo.base);
if (existsSync(clean)) {
  // The untouched photo (ball and all) for the image sitemap / Google Images.
  await sharp(src).rotate().jpeg({ quality: 82, mozjpeg: true, progressive: true }).toFile(join(outDir, `${site.photo.base}.jpg`));
  manifest.hero.original = `/images/${site.photo.base}.jpg`;
}

// Ball sprite cut from the original photo (photos/ball.png), for the shot animation.
const ball = join(root, "photos/ball.png");
if (existsSync(ball)) {
  await sharp(ball).webp({ quality: 90, alphaQuality: 100 }).toFile(join(outDir, "ball.webp"));
  manifest.ball = { file: "ball", cx: 902, cy: 358, d: 106 };
  console.log("  ball: sprite written");
}

// Optional cut-out of the players from the hero photo (same size, transparent background).
// The page lays it exactly over the hero so his name can sit behind him.
const cut = join(root, "photos/hero-cutout.png");
if (existsSync(cut)) {
  const img = sharp(cut);
  const { width, height } = await img.metadata();
  const widths = manifest.hero.widths;
  for (const w of widths) {
    const r = img.clone().resize({ width: w });
    await r.clone().avif({ quality: 60, effort: 6 }).toFile(join(outDir, `${site.photo.base}-cutout-${w}.avif`));
    await r.clone().webp({ quality: 82, alphaQuality: 90 }).toFile(join(outDir, `${site.photo.base}-cutout-${w}.webp`));
  }
  manifest.heroCutout = { base: `${site.photo.base}-cutout`, widths, width, height, alphaOnly: true };
  console.log(`  heroCutout: ${widths.join(", ")}w`);
}
const aboutSrc = find("about");
if (aboutSrc && site.aboutPhoto) await responsive("about", aboutSrc, site.aboutPhoto.base);
for (const g of site.gallery || []) {
  const f = find(g.photo);
  if (f) await responsive(g.photo, f, g.base);
  else console.warn(`  (skipped ${g.photo}: no photos/${g.photo}.jpg)`);
}
writeFileSync(join(root, "data/images.json"), `${JSON.stringify(manifest, null, 2)}\n`);

// Link-preview image (1200x630): photo on the right, name and line on the left.
const esc = (t) => String(t).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
const ogPhoto = await sharp(src).rotate().resize({ height: 630, width: 620, fit: "cover", position: sharp.strategy.attention }).toBuffer();
const ogText = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630">
  <defs><linearGradient id="g" x1="0" x2="1"><stop offset="0.48" stop-color="#0a0b0d"/><stop offset="0.62" stop-color="#0a0b0d" stop-opacity="0"/></linearGradient></defs>
  <rect width="1200" height="630" fill="url(#g)"/>
  <rect x="0" y="618" width="1200" height="12" fill="${site.colors.primary}"/>
  <text x="64" y="250" font-family="DejaVu Sans, Arial, sans-serif" font-weight="900" font-style="italic" font-size="96" fill="#f3f4f6">EMMETT</text>
  <text x="64" y="350" font-family="DejaVu Sans, Arial, sans-serif" font-weight="900" font-style="italic" font-size="96" fill="${site.colors.primary}">EYDE</text>
  <text x="68" y="420" font-family="DejaVu Sans, Arial, sans-serif" font-weight="700" font-size="30" fill="#f3f4f6">${esc(`${site.positionShort} | Class of ${site.classYear} | ${site.height} | #${site.jersey}`)}</text>
</svg>`);
await sharp({ create: { width: 1200, height: 630, channels: 3, background: "#0a0b0d" } })
  .composite([{ input: ogPhoto, left: 580, top: 0 }, { input: ogText, left: 0, top: 0 }])
  .jpeg({ quality: 84, mozjpeg: true })
  .toFile(join(outDir, "emmett-eyde-og.jpg"));

// Icons in the school's primary color
const c1 = site.colors.primary;
const icon = (size, radius) =>
  Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="${size}" height="${size}"><rect width="64" height="64" rx="${radius}" fill="#0a0b0d"/><text x="33" y="50" text-anchor="middle" font-family="Arial Narrow,Arial,sans-serif" font-weight="900" font-style="italic" font-size="50" fill="${c1}">${site.jersey}</text></svg>`,
  );
writeFileSync(join(root, "public/favicon.svg"), icon(64, 12).toString().replace(/ width="64" height="64"/, ""));
await sharp(icon(180, 0)).png().toFile(join(root, "public/apple-touch-icon.png"));
await sharp(icon(192, 0)).png().toFile(join(root, "public/icon-192.png"));
await sharp(icon(512, 0)).png().toFile(join(root, "public/icon-512.png"));
// favicon.ico: browsers accept a PNG inside; 32x32 is enough
await sharp(icon(32, 6)).png().toFile(join(root, "public/favicon.ico"));

console.log("✔ Images written, metadata stripped.");
