#!/usr/bin/env node
// Turns one action photo into fast, responsive web images, and makes the icons.
//
//   1. Put the photo at photos/hero.jpg (or .jpeg / .png / .webp / .heic)
//   2. npm install && npm run images
//
// Writes public/images/emmett-eyde-point-guard-{640,1024,1600}.{avif,webp,jpg},
// public/images/emmett-eyde-og.jpg (1200x630 for link previews) and the favicons.
// sharp drops all metadata by default, so GPS location and camera details in
// the original photo are NOT copied to the website.

import { existsSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const site = JSON.parse(readFileSync(join(root, "data/site.json"), "utf8"));
const outDir = join(root, "public/images");
mkdirSync(outDir, { recursive: true });

const src = ["jpg", "jpeg", "png", "webp", "heic"].map((e) => join(root, `photos/hero.${e}`)).find(existsSync);
if (!src) {
  console.error("No photo found. Save the action photo as photos/hero.jpg and run again.");
  process.exit(1);
}

// Crops use sharp's "attention" strategy, which keeps the most detailed area (usually the player) in frame.
const base = sharp(src).rotate(); // apply EXIF orientation, then metadata is dropped on output
const meta = await base.metadata();
const ratio = site.photo.height / site.photo.width;

for (const w of [640, 1024, 1600]) {
  const h = Math.round(w * ratio);
  const img = base.clone().resize(w, h, { fit: "cover", position: sharp.strategy.attention, withoutEnlargement: false });
  const name = `${site.photo.base}-${w}`;
  await img.clone().avif({ quality: 50, effort: 6 }).toFile(join(outDir, `${name}.avif`));
  await img.clone().webp({ quality: 72 }).toFile(join(outDir, `${name}.webp`));
  await img.clone().jpeg({ quality: 78, mozjpeg: true, progressive: true }).toFile(join(outDir, `${name}.jpg`));
}
await base
  .clone()
  .resize(1200, 630, { fit: "cover", position: sharp.strategy.attention })
  .jpeg({ quality: 82, mozjpeg: true })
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

console.log(`✔ Images written from ${src.replace(root + "/", "")} (${meta.width}x${meta.height}), metadata stripped.`);
