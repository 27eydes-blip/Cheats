#!/usr/bin/env node
// Builds the static site into dist/. No dependencies: `node build.mjs`.
// Reads data/*.json, pre-renders every section into HTML (so Google sees the
// stats and schedule without running JavaScript), and writes sitemap.xml,
// robots.txt and the JSON-LD structured data.

import { readFileSync, writeFileSync, mkdirSync, rmSync, cpSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";

const root = dirname(fileURLToPath(import.meta.url));
const out = join(root, "dist");
const read = (p) => readFileSync(join(root, p), "utf8");
// main.js gets a content hash in its name so browsers always load the current version
const mainJsCode = read("src/main.js");
const mainJs = `main.${createHash("sha256").update(mainJsCode).digest("hex").slice(0, 10)}.js`;
const json = (p) => JSON.parse(read(p));

const site = json("data/site.json");
const stats = json("data/stats.json");
const schedule = json("data/schedule.json");

// ---------- helpers ----------
const esc = (s) =>
  String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
const isPlaceholder = (s) => typeof s === "string" && /\[[A-Z0-9_ /]+\]/.test(s);
const filled = (s) => typeof s === "string" && s.trim() !== "" && !isPlaceholder(s);
// SITE_URL overrides site.json "url" (e.g. to build for a workers.dev address before the domain is set up)
const baseUrl = (process.env.SITE_URL || site.url).replace(/\/+$/, "");
const pageUrl = `${baseUrl}/`;
const today = new Date().toISOString().slice(0, 10);

// Safety guard: refuse to build if contact details slipped into public data.
const publicText = read("data/site.json") + read("data/stats.json") + read("data/schedule.json");
const leaks = [
  [/[\w.+-]+@[\w-]+\.[\w.-]+/, "an email address"],
  [/\(?\b\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}\b/, "a phone number"],
  [/\b\d{2,6}\s+\w+(\s\w+)?\s+(St|Street|Ave|Avenue|Rd|Road|Dr|Drive|Ln|Lane|Ct|Court|Blvd|Way)\b/i, "a street address"],
];
for (const [re, what] of leaks) {
  if (re.test(publicText)) {
    console.error(`\n✖ Build stopped: data/*.json looks like it contains ${what}. Everything in data/ is public. Remove it.\n`);
    process.exit(1);
  }
}

// Warn about placeholders left to fill in.
const todo = new Set(publicText.match(/\[[A-Z0-9_ /]+\]/g) || []);
if (todo.size) console.warn(`⚠ Placeholders still to fill in: ${[...todo].join(", ")}`);

// ---------- data ----------
const school = site.school;
const cityState = `${site.city}, ${site.state}`;
const tagline = `${site.positionShort} | Class of ${site.classYear} | ${site.height} | #${site.jersey}`;
const season = stats.seasons[0] || {};
const ppg = season.ppg != null ? Number(season.ppg).toFixed(1) : null;

const title = `Emmett Eyde | Point Guard, Class of ${site.classYear} | ${site.schoolShort} Basketball`;
const description =
  `Emmett Eyde is a ${site.height} freshman point guard (Class of ${site.classYear}) starting on varsity at ${school} in ${cityState}.` +
  (ppg ? ` ${ppg} PPG.` : "") +
  ` Stats, highlight film, schedule and contact.`;

const linkMeta = {
  instagram: { label: "Instagram", icon: '<path d="M12 7.3A4.7 4.7 0 1 0 12 16.7 4.7 4.7 0 0 0 12 7.3Zm0 7.7a3 3 0 1 1 0-6 3 3 0 0 1 0 6Zm6-7.9a1.1 1.1 0 1 1-2.2 0 1.1 1.1 0 0 1 2.2 0ZM21.5 8.2c-.1-1.5-.4-2.8-1.5-3.9s-2.4-1.4-3.9-1.5c-1.5-.1-6.1-.1-7.6 0-1.5.1-2.8.4-3.9 1.5S3.2 6.7 3.1 8.2c-.1 1.5-.1 6.1 0 7.6.1 1.5.4 2.8 1.5 3.9s2.4 1.4 3.9 1.5c1.5.1 6.1.1 7.6 0 1.5-.1 2.8-.4 3.9-1.5s1.4-2.4 1.5-3.9c.1-1.5.1-6.1 0-7.6Zm-2 9.2a3 3 0 0 1-1.7 1.7c-1.2.5-4 .4-5.3.4s-4.1.1-5.3-.4a3 3 0 0 1-1.7-1.7c-.5-1.2-.4-4-.4-5.3s-.1-4.1.4-5.3a3 3 0 0 1 1.7-1.7c1.2-.5 4-.4 5.3-.4s4.1-.1 5.3.4a3 3 0 0 1 1.7 1.7c.5 1.2.4 4 .4 5.3s.1 4.1-.4 5.3Z"/>' },
  youtube: { label: "YouTube", icon: '<path d="M22.5 7.2a2.8 2.8 0 0 0-2-2C18.8 4.8 12 4.8 12 4.8s-6.8 0-8.5.4a2.8 2.8 0 0 0-2 2C1.1 8.9 1.1 12 1.1 12s0 3.1.4 4.8a2.8 2.8 0 0 0 2 2c1.7.4 8.5.4 8.5.4s6.8 0 8.5-.4a2.8 2.8 0 0 0 2-2c.4-1.7.4-4.8.4-4.8s0-3.1-.4-4.8ZM9.8 15V9l5.7 3-5.7 3Z"/>' },
  hudl: { label: "Hudl", icon: '<path d="M4 4h4v6h8V4h4v16h-4v-6H8v6H4z"/>' },
  maxpreps: { label: "MaxPreps", icon: '<path d="M3 20V4h4l5 7 5-7h4v16h-4V11l-5 7-5-7v9z"/>' },
};
const links = Object.entries(site.links)
  .filter(([, url]) => filled(url))
  .map(([key, url]) => ({ key, url, ...(linkMeta[key] || { label: key, icon: "" }) }));

const film = site.film.filter((f) =>
  f.type === "video" ? filled(f.src) && existsSync(join(root, "public", f.src)) : f.type === "youtube" ? filled(f.id) : filled(f.url),
);

// Each self-hosted clip also gets its own watch page (/highlights/<slug>/): Google only shows a video
// in its video results when the video is the main thing on a page.
const slugify = (t) => t.toLowerCase().replace(/@/g, " at ").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
for (const f of film) if (f.type === "video") f.slug = slugify(f.title);

// Photos: responsive <picture> elements from data/images.json (written by `npm run images`)
const images = existsSync(join(root, "data/images.json")) ? json("data/images.json") : {};
const formats = [
  ["avif", "image/avif"],
  ["webp", "image/webp"],
];
const imgPath = (img, w, ext) => `/images/${img.base}-${w}.${ext}`;
const srcsetFor = (img, ext) => img.widths.map((w) => `${imgPath(img, w, ext)} ${w}w`).join(", ");
const largest = (img) => imgPath(img, img.widths.at(-1), "jpg");
function picture(key, { alt, sizes, eager = false, style = "" }) {
  const img = images[key];
  if (!img) return "";
  return `<picture>
${formats.map(([ext, type]) => `        <source type="${type}" srcset="${srcsetFor(img, ext)}" sizes="${sizes}">`).join("\n")}
        <img src="${largest(img)}" srcset="${srcsetFor(img, "jpg")}" sizes="${sizes}" width="${img.width}" height="${img.height}" alt="${esc(alt)}"${style ? ` style="${style}"` : ""} ${eager ? 'fetchpriority="high"' : 'loading="lazy"'} decoding="async">
      </picture>`;
}
const sizes = "(min-width: 600px) 100vw, 140vw";
const hero = images.hero;
// Link-preview image: the designed share card (scripts/share-card.html) if present, else the photo crop.
// The ?v= hash makes iMessage and social apps fetch a new card instead of a cached old one.
const ogFile = ["emmett-eyde-share.jpg", "emmett-eyde-og.jpg"].find((f) => existsSync(join(root, "public/images", f)));
const ogImage = ogFile
  ? `${baseUrl}/images/${ogFile}?v=${createHash("sha256").update(readFileSync(join(root, "public/images", ogFile))).digest("hex").slice(0, 8)}`
  : `${baseUrl}${largest(hero)}`;
const heroPicture = picture("hero", { alt: site.photo.alt, sizes, eager: true });
const cut = images.heroCutout;
const heroCutout = cut
  ? `<picture>
${formats.map(([ext, type]) => `          <source type="${type}" srcset="${srcsetFor(cut, ext)}" sizes="${sizes}">`).join("\n")}
          <img src="${imgPath(cut, cut.widths.at(-1), "webp")}" width="${cut.width}" height="${cut.height}" alt="" fetchpriority="high" decoding="async">
        </picture>`
  : "";
const aboutPicture = site.aboutPhoto
  ? picture("about", { alt: site.aboutPhoto.alt, sizes: "(min-width: 960px) 22rem, (min-width: 640px) 45vw, 100vw" })
  : "";
const gallery = (site.gallery || []).filter((g) => images[g.photo]);
// The contact form shows only once it can deliver: real Turnstile key (not Cloudflare's 1x000… test key)
// and "contactFormLive": true in data/site.json, set after the Worker secrets are added (see README).
const contactLive = site.contactFormLive === true && filled(site.turnstileSiteKey) && !/^[123]x0{10}/.test(site.turnstileSiteKey);
// "EE" monogram (same drawing as public/favicon.svg), shown in the top bar
const eeMark = `<svg class="ee" viewBox="3 12 54 40" aria-hidden="true"><g transform="translate(3.2 0) skewX(-10)"><path d="M30.5,13.0h-21v8h13v7.0h-9.62v8h9.62v7.0h-13v8h21z" fill="#f4f7fb"/><path d="M33.5,13.0h21v8h-13v7.0h9.62v8h-9.62v7.0h13v8h-21z" fill="#6CB8E6"/></g></svg>`;
const hasIntro = existsSync(join(root, "public/video/emmett-eyde-intro.mp4"));
// Videos are cached for 30 days, so each video URL carries a hash of the file: an edited clip
// gets a new URL and reaches visitors at once.
// Smaller WebP copy of a video poster for thumbnails, when one exists (public/video/<name>-<w>.webp)
const thumb = (poster, w = 640) => {
  const t = poster.replace(/\.jpg$/, `-${w}.webp`);
  return existsSync(join(root, "public", t)) ? t : poster;
};
const vHash = {};
const bust = (str) =>
  str.replace(/\/video\/([\w-]+\.mp4)(?!\?)/g, (m, f) => {
    if (!(f in vHash)) vHash[f] = createHash("sha256").update(readFileSync(join(root, "public/video", f))).digest("hex").slice(0, 8);
    return `${m}?v=${vHash[f]}`;
  });
// Instagram handle for the hero and top bar, e.g. "@emmett_eyde2"
const igUrl = filled(site.links?.instagram) ? site.links.instagram : "";
const igHandle = igUrl ? `@${igUrl.replace(/\/+$/, "").split("/").pop()}` : "";
const igIcon = `<svg viewBox="0 0 24 24" aria-hidden="true">${linkMeta.instagram.icon}</svg>`;

// One photo as a framed, tilted print inside a section (opens in the photo viewer)
const print = (key, tilt = "l") => {
  const g = (site.gallery || []).find((x) => x.photo === key);
  if (!g || !images[key]) return "";
  return `<figure class="shot print tilt-${tilt} rv" data-full="${largest(images[key])}">
            ${picture(key, { alt: g.alt, sizes: "(min-width: 960px) 20rem, 80vw", style: g.focus ? `object-position:${g.focus}` : "" })}
            <button class="shot-btn" type="button" aria-label="View larger photo: ${esc(g.alt)}"></button>
            ${g.credit ? `<figcaption>Photo: ${esc(g.credit)}</figcaption>` : ""}
          </figure>`;
};
const credits = [...new Set([site.photo.credit, ...gallery.map((g) => g.credit)].filter(Boolean))];

// ---------- sections ----------
const fmtStat = (v, pct) => (v == null || v === "" ? "—" : pct ? `${Number(v).toFixed(1)}%` : Number(v).toFixed(1));
const statCols = [
  ["gp", "GP", "Games played"],
  ["ppg", "PPG", "Points per game"],
  ["rpg", "RPG", "Rebounds per game"],
  ["apg", "APG", "Assists per game"],
  ["spg", "SPG", "Steals per game"],
  ["fgPct", "FG%", "Field goal percentage", true],
  ["threePct", "3P%", "Three-point percentage", true],
  ["ftPct", "FT%", "Free throw percentage", true],
];
const statsRows = stats.seasons
  .map(
    (s) => `<tr>
            <th scope="row"><span class="season">${esc(s.season)}</span><span class="level">${esc(s.level)} · ${esc(s.grade)}</span></th>
${statCols.map(([k, , , pct]) => `            <td${k === "ppg" ? ' class="hl"' : ""}>${k === "gp" && s.gp != null ? esc(s.gp) : fmtStat(s[k], pct)}</td>`).join("\n")}
          </tr>`,
  )
  .join("\n");
const keyStats = [
  ["ppg", "Points"],
  ["apg", "Assists"],
  ["rpg", "Rebounds"],
  ["spg", "Steals"],
]
  .filter(([k]) => season[k] != null)
  .map(([k, label]) => `<div class="kstat"><span class="kv" data-count="${fmtStat(season[k])}">${fmtStat(season[k])}</span><span class="kl">${label} per game</span></div>`)
  .join("");

const dayFmt = new Intl.DateTimeFormat("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
const games = [...schedule.games].sort((a, b) => a.date.localeCompare(b.date));
const wins = games.filter((g) => /^W/i.test(g.result || "")).length;
const losses = games.filter((g) => /^L/i.test(g.result || "")).length;
const record = wins + losses ? `${wins}-${losses}` : "";
const scheduleRows = games
  .map((g) => {
    const d = new Date(`${g.date}T12:00:00Z`);
    const res = (g.result || "").trim();
    const won = /^W/i.test(res);
    const status = res
      ? `<span class="res ${won ? "win" : "loss"}">${esc(res)}</span>`
      : g.date < today
        ? `<span class="res">Final</span>`
        : `<span class="res up">Upcoming</span>`;
    const logo = g.logo ? `<img class="logo" src="/images/logos/${esc(g.logo)}" alt="" width="40" height="40" loading="lazy" decoding="async">` : `<span class="logo blank" aria-hidden="true"></span>`;
    const pts = res && g.points != null ? `<span class="pts"><b>${esc(g.points)}</b> pts</span>` : "";
    return `<li class="game" data-date="${esc(g.date)}"${res ? ' data-final="1"' : ""}>
            <time datetime="${esc(g.date)}"><b>${d.toLocaleString("en-US", { day: "numeric", timeZone: "UTC" })}</b><span>${d.toLocaleString("en-US", { month: "short", timeZone: "UTC" })}<br>${d.toLocaleString("en-US", { weekday: "short", timeZone: "UTC" })}</span></time>
            ${logo}
            <span class="opp"><span class="ha">${g.home ? "vs" : "@"}</span> ${esc(g.opponent)}${g.league ? ` <span class="tag">League</span>` : ""}</span>
            <span class="out">${status}${pts}</span>
          </li>`;
  })
  .join("\n");

const filmCards = film.length
  ? film
      .map((f) => {
        if (f.type === "video") {
          return `<figure class="film-card">
            <a class="vid" href="/highlights/${f.slug}/" data-play-video="${esc(f.src)}" data-poster="${esc(f.poster || "")}" data-ratio="${esc(f.ratio || "16/9")}" aria-label="Play video: ${esc(f.title)}">
              ${f.poster ? `<img src="${esc(thumb(f.poster))}" alt="" width="640" height="360" loading="lazy" decoding="async">` : ""}
              <span class="play" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg></span>
            </a>
            <figcaption>${esc(f.title)}</figcaption>
          </figure>`;
        }
        if (f.type === "youtube") {
          const id = encodeURIComponent(f.id);
          return `<figure class="film-card">
            <a class="yt" href="https://www.youtube.com/watch?v=${id}" data-yt="${id}" aria-label="Play video: ${esc(f.title)}">
              <img src="https://i.ytimg.com/vi/${id}/hqdefault.jpg" alt="${esc(f.title)}" width="480" height="360" loading="lazy" decoding="async">
              <span class="play" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg></span>
            </a>
            <figcaption>${esc(f.title)}</figcaption>
          </figure>`;
        }
        return `<figure class="film-card">
            <div class="frame"><iframe src="${esc(f.url)}" title="${esc(f.title)}" loading="lazy" allow="fullscreen" allowfullscreen></iframe></div>
            <figcaption>${esc(f.title)}</figcaption>
          </figure>`;
      })
      .join("\n")
  : `<p class="muted">Highlight film is coming soon. ${links.find((l) => l.key === "hudl") ? `See <a href="${esc(site.links.hudl)}" rel="noopener">Emmett Eyde on Hudl</a>.` : ""}</p>`;

const monthFmt = new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
const press = (site.press || []).filter((p) => filled(p.source));
const pressItems = press
  .map((p) => {
    const by = `<cite><a href="${esc(p.url)}" rel="noopener" target="_blank">${esc(p.source)}</a>${p.handle ? ` <span class="muted">${esc(p.handle)}</span>` : ""}${p.date ? ` · <time datetime="${esc(p.date)}">${monthFmt.format(new Date(`${p.date}T12:00:00Z`))}</time>` : ""}</cite>`;
    if (p.quote)
      return `<figure class="quote">
            <blockquote cite="${esc(p.url)}"><p>${esc(p.quote)}</p></blockquote>
            <figcaption>${by}</figcaption>
          </figure>`;
    return `<figure class="feature">
            <p class="headline">“${esc(p.headline)}”</p>
            <figcaption>${by}${p.note ? `<span class="note">${esc(p.note)}</span>` : ""}</figcaption>
          </figure>`;
  })
  .join("\n");


const linkList = links
  .map(
    (l) => `<li><a class="social" href="${esc(l.url)}" rel="me noopener" target="_blank">
            <svg viewBox="0 0 24 24" aria-hidden="true">${l.icon}</svg>
            <span>Emmett Eyde on ${l.label}</span>
          </a></li>`,
  )
  .join("\n");

// ---------- structured data ----------
const personId = `${pageUrl}#emmett-eyde`;
const teamId = `${pageUrl}#team`;
const schoolId = `${pageUrl}#school`;
const graph = [
  { "@type": "WebSite", "@id": `${pageUrl}#website`, url: pageUrl, name: "Emmett Eyde", inLanguage: "en-US" },
  {
    "@type": "ProfilePage",
    "@id": `${pageUrl}#profile`,
    url: pageUrl,
    name: title,
    description,
    isPartOf: { "@id": `${pageUrl}#website` },
    mainEntity: { "@id": personId },
    primaryImageOfPage: { "@type": "ImageObject", url: ogImage },
    dateModified: stats.updated || today,
  },
  {
    "@type": "Person",
    "@id": personId,
    name: "Emmett Eyde",
    givenName: site.firstName,
    familyName: site.lastName,
    url: pageUrl,
    image: ogImage,
    description: `${site.height} point guard, Class of ${site.classYear}, varsity basketball starter at ${school}.`,
    height: { "@type": "QuantitativeValue", value: site.heightInches, unitCode: "INH" },
    affiliation: { "@id": schoolId },
    memberOf: { "@id": teamId },
    knowsAbout: "Basketball",
    ...(links.length ? { sameAs: links.map((l) => l.url) } : {}),
  },
  {
    "@type": "SportsTeam",
    "@id": teamId,
    name: `${school} Varsity Boys Basketball`,
    sport: "Basketball",
    athlete: { "@id": personId },
    parentOrganization: { "@id": schoolId },
  },
  {
    "@type": "HighSchool",
    "@id": schoolId,
    name: school,
    address: { "@type": "PostalAddress", addressLocality: site.city, addressRegion: site.state, addressCountry: "US" },
  },
  ...film
    .filter((f) => f.type === "video" && f.uploadDate)
    .map((f) => ({
      "@type": "VideoObject",
      name: f.title,
      description: f.description || f.title,
      thumbnailUrl: f.poster ? `${baseUrl}${f.poster}` : ogImage,
      uploadDate: f.uploadDate,
      contentUrl: `${baseUrl}${f.src}`,
      ...(f.duration ? { duration: f.duration } : {}),
      about: { "@id": personId },
    })),
  ...film
    .filter((f) => f.type === "youtube" && f.uploadDate)
    .map((f) => ({
      "@type": "VideoObject",
      name: f.title,
      description: f.description || f.title,
      thumbnailUrl: `https://i.ytimg.com/vi/${encodeURIComponent(f.id)}/hqdefault.jpg`,
      uploadDate: f.uploadDate,
      embedUrl: `https://www.youtube-nocookie.com/embed/${encodeURIComponent(f.id)}`,
      contentUrl: `https://www.youtube.com/watch?v=${encodeURIComponent(f.id)}`,
      about: { "@id": personId },
    })),
];
const jsonLd = JSON.stringify({ "@context": "https://schema.org", "@graph": graph }).replace(/</g, "\\u003c");

// ---------- CSS (inlined for a fast first paint) ----------
const css = read("src/styles.css")
  .replace("/*PRIMARY*/#F5B700", site.colors.primary)
  .replace("/*SECONDARY*/#1F5BFF", site.colors.secondary)
  .replace(/\/\*[\s\S]*?\*\//g, "")
  .replace(/\s*\n\s*/g, "")
  .replace(/\s*([{}:;,>])\s*/g, "$1")
  .replace(/;}/g, "}");

// ---------- page ----------
const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <title>${esc(title)}</title>
  <meta name="description" content="${esc(description)}">
  <link rel="canonical" href="${pageUrl}">
  <meta name="robots" content="index, follow, max-image-preview:large">
  <meta name="author" content="Emmett Eyde">
  <meta name="theme-color" content="#070b14">
  <meta property="og:type" content="profile">
  <meta property="og:site_name" content="Emmett Eyde">
  <meta property="og:title" content="${esc(`Emmett Eyde | ${tagline}`)}">
  <meta property="og:description" content="${esc(description)}">
  <meta property="og:url" content="${pageUrl}">
  <meta property="og:image" content="${ogImage}">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta property="og:image:alt" content="Emmett Eyde, Lansing Catholic point guard, Class of 2030">
  <meta property="og:locale" content="en_US">
  <meta property="profile:first_name" content="${esc(site.firstName)}">
  <meta property="profile:last_name" content="${esc(site.lastName)}">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="${esc(`Emmett Eyde | ${tagline}`)}">
  <meta name="twitter:description" content="${esc(description)}">
  <meta name="twitter:image" content="${ogImage}">
  <meta name="twitter:image:alt" content="Emmett Eyde, Lansing Catholic point guard, Class of 2030">
  <link rel="icon" href="/favicon.svg?v=ee1" type="image/svg+xml">
  <link rel="icon" href="/favicon.ico?v=ee1" sizes="32x32">
  <link rel="apple-touch-icon" href="/apple-touch-icon.png?v=ee1">
  <link rel="manifest" href="/site.webmanifest">
  <link rel="preload" href="/fonts/big-shoulders-display-900.woff2" as="font" type="font/woff2" crossorigin>
  <link rel="preload" href="/fonts/barlow-condensed-700.woff2" as="font" type="font/woff2" crossorigin>
  <link rel="preload" as="image" type="image/avif" imagesrcset="${srcsetFor(hero, "avif")}" imagesizes="${sizes}" fetchpriority="high">
  ${cut ? `<link rel="preload" as="image" type="image/avif" imagesrcset="${srcsetFor(cut, "avif")}" imagesizes="${sizes}">` : ""}
  <style>${css}</style>
  <script type="application/ld+json">${jsonLd}</script>
</head>
<body>
  ${hasIntro ? `<div class="intro" id="intro" role="region" aria-label="Intro video: Emmett Eyde in the ${esc(site.schoolShort)} starting lineup">
    <video class="intro-video" src="/video/emmett-eyde-intro.mp4" poster="/video/emmett-eyde-intro-poster.jpg" playsinline preload="auto" aria-hidden="true"></video>
    <div class="intro-cap" aria-hidden="true"><p>${esc(site.schoolShort)} · Starting lineup</p><b><span>Emmett</span> <span>Eyde</span></b></div>
    <button class="intro-sound" type="button"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 9v6h4l5 5V4L7 9H3zm13.5 3A4.5 4.5 0 0 0 14 8v8a4.5 4.5 0 0 0 2.5-4zM14 3.2v2.1a7 7 0 0 1 0 13.4v2.1a9 9 0 0 0 0-17.6z"/></svg><span>Play with sound</span></button>
    <div class="intro-bar" aria-hidden="true"><i></i></div>
  </div>` : ""}
  <a class="skip" href="#main">Skip to content</a>
  <header class="topbar">
    <a class="mark" href="#top" aria-label="Emmett Eyde, home">${eeMark}<span>Emmett Eyde</span></a>
    <nav aria-label="Sections">
      <a href="#about">About</a>${press.length ? `<a href="#scouting">Scouting</a>` : ""}<a href="#stats">Stats</a><a href="#film">Film</a><a href="#schedule">Schedule</a><a href="#contact">Contact</a>
    </nav>
    ${igUrl ? `<a class="ig-top" href="${esc(igUrl)}" target="_blank" rel="noopener me" aria-label="Emmett Eyde on Instagram (${esc(igHandle)})">${igIcon}</a>` : ""}
  </header>

  <main id="main">
    <section class="hero" id="top">
      <div class="hero-layer hero-bg">
      ${heroPicture}
      </div>
      <h1 class="hero-name"><span class="w1">Emmett</span> <span class="w2">Eyde</span></h1>
      ${heroCutout ? `<div class="hero-layer hero-cut" aria-hidden="true">
        ${heroCutout}
      </div>` : ""}
      ${images.ball ? `<div class="hero-layer hero-ball" aria-hidden="true"><img class="ball" src="/images/${images.ball.file}.webp" width="${images.ball.d}" height="${images.ball.d}" alt="" decoding="async"></div>` : ""}
      <div class="hero-bar">
        <div class="hero-id">
          <p class="eyebrow${site.schoolLogo ? " has-logo" : ""}">${site.schoolLogo ? `<img src="/images/logos/${esc(site.schoolLogo)}" alt="${esc(site.schoolShort)} Cougars logo" width="32" height="32">` : ""}${esc(site.schoolShort)} · Varsity Basketball</p>
          <p class="tagline">${esc(tagline)}</p>
          ${igUrl ? `<a class="ig" href="${esc(igUrl)}" target="_blank" rel="noopener me">${igIcon}<span>${esc(igHandle)}</span></a>` : ""}
        </div>
        <dl class="hero-stats">
          ${ppg ? `<div class="accent"><dt>PPG</dt><dd>${ppg}</dd></div>` : ""}
          <div><dt>Pos</dt><dd>${esc(site.positionShort)}</dd></div>
          <div><dt>Height</dt><dd>${esc(site.height)}</dd></div>
          <div><dt>Class</dt><dd>${site.classYear}</dd></div>
        </dl>
        <div class="ctas">
          ${hasIntro ? `<a class="btn" href="/video/emmett-eyde-intro.mp4" data-play-video="/video/emmett-eyde-intro.mp4" data-poster="/video/emmett-eyde-intro-poster.jpg" data-ratio="9/16">Watch intro <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14l11-7z"/></svg></a>` : `<a class="btn" href="${film.length ? "#film" : "#about"}">${film.length ? "Watch film" : "About Emmett"} <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14l11-7z"/></svg></a>`}
          <a class="btn ghost" href="#contact">Contact</a>
        </div>
      </div>
    </section>

    <div class="ticker" aria-hidden="true"><div class="track">${Array(2).fill(`<span>${["Emmett Eyde", "Point Guard", `Class of ${site.classYear}`, esc(site.schoolShort), `#${esc(site.jersey)}`, ppg ? `${ppg} PPG` : ""].filter(Boolean).map((t) => `${t}<i></i>`).join("")}</span>`).join("")}</div></div>

    <section id="about" class="band{{ALT}}">
      <div class="wrap two">
        <div>
          <h2 class="h rv"><span class="n">{{N}}</span>About Emmett</h2>
${aboutPicture ? `          <figure class="portrait rv">${aboutPicture}</figure>` : ""}
        </div>
        <div class="prose">
${site.bio.map((p) => `          <p>${esc(p)}</p>`).join("\n")}
          <dl class="facts">
            <div><dt>School</dt><dd>${esc(school)}</dd></div>
            <div><dt>Location</dt><dd>${esc(site.city)}, ${esc(site.stateFull)}</dd></div>
            <div><dt>Team</dt><dd>Varsity Boys Basketball</dd></div>
            <div><dt>Role</dt><dd>${esc(site.role)}</dd></div>
            <div><dt>Position</dt><dd>${esc(site.position)}</dd></div>
            <div><dt>Jersey</dt><dd>#${esc(site.jersey)}</dd></div>
${site.club && filled(site.club.team) ? `            <div><dt>Club team</dt><dd>${esc(site.club.team)}${site.club.jersey ? ` · #${esc(site.club.jersey)}` : ""}</dd></div>` : ""}
          </dl>
        </div>
      </div>
    </section>

${press.length ? `    <section id="scouting" class="band{{ALT}}">
      <div class="wrap split">
        <div>
          <h2 class="h rv"><span class="n">{{N}}</span>Scouting Report</h2>
          <div class="press">
            ${pressItems}
          </div>
        </div>
        ${print("gallery-2", "r")}
      </div>
    </section>

` : ""}    <section id="stats" class="band{{ALT}}">
      <div class="wrap">
        <h2 class="h rv"><span class="n">{{N}}</span>Emmett Eyde Stats</h2>
        <div class="split flip">
        <div>
        <div class="kstats rv">${keyStats}</div>
        <div class="table-scroll" tabindex="0" role="region" aria-label="Season averages">
          <table class="stats">
            <caption>Season averages${stats.updated ? ` · updated <time datetime="${esc(stats.updated)}">${dayFmt.format(new Date(`${stats.updated}T12:00:00Z`))}</time>` : ""}</caption>
            <thead><tr><th scope="col">Season</th>${statCols.map(([, abbr, full]) => `<th scope="col"><abbr title="${full}">${abbr}</abbr></th>`).join("")}</tr></thead>
            <tbody>
          ${statsRows}
            </tbody>
          </table>
        </div>
        ${links.find((l) => l.key === "maxpreps") ? `<p class="muted small">Full game-by-game stats on <a href="${esc(site.links.maxpreps)}" rel="noopener" target="_blank">MaxPreps</a>.</p>` : ""}
        </div>
        ${print("gallery-1", "l")}
        </div>
      </div>
    </section>

    <section id="film" class="band{{ALT}}">
      <div class="wrap">
        <h2 class="h rv"><span class="n">{{N}}</span>Highlight Film</h2>
        <div class="split">
          <div>
            ${hasIntro ? `<a class="intro-card rv" href="/highlights/emmett-eyde-lansing-catholic-starting-lineup-intro/" data-play-video="/video/emmett-eyde-intro.mp4" data-poster="/video/emmett-eyde-intro-poster.jpg" data-ratio="9/16">
              <img src="${thumb("/video/emmett-eyde-intro-poster.jpg", 300)}" alt="" width="300" height="533" loading="lazy" decoding="async">
              <span class="ic-play" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg></span>
              <span class="txt"><small>Watch with sound</small><b>Starting lineup intro</b><span>${esc(site.schoolShort)} · #${esc(site.jersey)}</span></span>
            </a>` : ""}
            <div class="film">
              ${filmCards}
            </div>
            ${film.some((f) => f.type === "video") ? `<p class="more-film rv"><a href="/highlights/">All Emmett Eyde highlights <span aria-hidden="true">→</span></a></p>` : ""}
          </div>
          ${print("gallery-5", "r")}
        </div>
      </div>
    </section>

    <section id="schedule" class="band{{ALT}}">
      <div class="wrap">
        <h2 class="h rv"><span class="n">{{N}}</span>${esc(schedule.season)} Schedule</h2>
        ${record ? `<p class="record rv">${site.schoolLogo ? `<img src="/images/logos/${esc(site.schoolLogo)}" alt="" width="48" height="48">` : ""}<span><b>${record}</b> ${esc(site.schoolShort)} record</span></p>` : ""}
        <div class="split flip">
          <ol class="games">
            ${scheduleRows}
          </ol>
          ${print("gallery-4", "l")}
        </div>
      </div>
    </section>

    <section id="contact" class="band{{ALT}}">
      <div class="wrap two">
        <div>
          <h2 class="h rv"><span class="n">{{N}}</span>Contact</h2>
          <p class="muted">Coaches, recruiters and media: ${contactLive ? "send a message and Emmett's family will get back to you." : "Emmett's family will answer messages sent through the form below."}</p>
        </div>
        ${contactLive ? `<form class="contact" id="contact-form" action="/api/contact" method="post" novalidate>
          <div class="row">
            <label>Your name<input name="name" autocomplete="name" required maxlength="100"></label>
            <label>Your email<input name="email" type="email" autocomplete="email" required maxlength="200"></label>
          </div>
          <div class="row">
            <label>I am a
              <select name="role" required>
                <option value="College coach">College coach</option>
                <option value="High school / AAU coach">High school / AAU coach</option>
                <option value="Recruiting service">Recruiting service</option>
                <option value="Media">Media</option>
                <option value="Other">Other</option>
              </select>
            </label>
            <label>School / organization<input name="organization" autocomplete="organization" maxlength="150"></label>
          </div>
          <label>Message<textarea name="message" rows="5" required minlength="10" maxlength="3000"></textarea></label>
          <label class="hp" aria-hidden="true">Website<input name="website" tabindex="-1" autocomplete="off"></label>
          <div id="turnstile" class="ts" data-sitekey="${esc(site.turnstileSiteKey)}"></div>
          <button class="btn" type="submit">Send message</button>
          <p class="status" role="status" aria-live="polite"></p>
          <noscript><p class="muted small">Please turn on JavaScript to send a message.</p></noscript>
        </form>` : `<div class="contact soon rv">
          <p class="soon-tag">Opening soon</p>
          <p>The message form for coaches, recruiters and media is being set up and will be live here shortly.</p>
        </div>`}
      </div>
    </section>

    <section id="links" class="band{{ALT}}">
      <div class="wrap">
        <div class="split">
          <div>
            <h2 class="h rv"><span class="n">{{N}}</span>Follow Emmett</h2>
            ${links.length ? `<ul class="socials">\n${linkList}\n        </ul>` : `<p class="muted">Profiles coming soon.</p>`}
          </div>
          ${print("gallery-3", "r")}
        </div>
      </div>
    </section>
  </main>

  <footer class="foot">
    <p><strong>Emmett Eyde</strong> · #${esc(site.jersey)} · ${esc(site.position)} · Class of ${site.classYear} · ${esc(school)}, ${esc(site.city)}, ${esc(site.state)}</p>
    <p class="small"><a href="/highlights/">Emmett Eyde highlights</a></p>
    <p class="muted small">© ${new Date().getFullYear()} Emmett Eyde. Official athlete profile.${credits.length ? ` Photos: ${credits.map(esc).join(", ")}.` : ""}</p>
  </footer>
  ${hasIntro || film.some((f) => f.type === "video") ? `<dialog class="lightbox" id="videoPlayer" aria-label="Video">
    <button class="lb-close" type="button" aria-label="Close video">×</button>
    <span class="spin" aria-hidden="true"></span>
    <video controls playsinline preload="none"></video>
  </dialog>` : ""}
  <dialog class="lightbox" id="lightbox" aria-label="Photo">
    <button class="lb-close" type="button" aria-label="Close photo">×</button>
    <img alt="">
  </dialog>
  <script src="/${mainJs}" defer></script>
</body>
</html>
`;

// Number sections 01, 02… and alternate their backgrounds in page order
let secN = 0;
let altN = 0;
const page = html
  .replace(/\{\{N\}\}/g, () => String(++secN).padStart(2, "0"))
  .replace(/class="band\{\{ALT\}\}"/g, () => (altN++ % 2 ? 'class="band alt"' : 'class="band"'));

// ---------- write ----------
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
cpSync(join(root, "public"), out, { recursive: true });
writeFileSync(join(out, mainJs), mainJsCode);
writeFileSync(join(out, "index.html"), bust(page));

// ---------- highlight watch pages ----------
const clips = [
  ...(hasIntro
    ? [{
        slug: "emmett-eyde-lansing-catholic-starting-lineup-intro",
        src: "/video/emmett-eyde-intro.mp4",
        poster: "/video/emmett-eyde-intro-poster.jpg",
        ratio: "720/1280",
        duration: "PT8S",
        uploadDate: film.find((f) => f.uploadDate)?.uploadDate || today,
        title: `Emmett Eyde ${site.schoolShort} starting lineup intro`,
        description: `Emmett Eyde (#${site.jersey}), ${site.height} freshman point guard, Class of ${site.classYear}, announced in the ${school} varsity starting lineup.`,
      }]
    : []),
  ...film.filter((f) => f.type === "video"),
];
const seconds = (d) => { const m = /PT(?:(\d+)M)?(?:(\d+)S)?/.exec(d || ""); return m ? Number(m[1] || 0) * 60 + Number(m[2] || 0) : 0; };
const highlightsUrl = `${baseUrl}/highlights/`;
const watchUrl = (c) => `${baseUrl}/highlights/${c.slug}/`;
const shell = (o) => bust(shellRaw(o));
const shellRaw = ({ title: t, desc, url, image, ogType, ld, body }) => `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <title>${esc(t)}</title>
  <meta name="description" content="${esc(desc)}">
  <link rel="canonical" href="${url}">
  <meta name="robots" content="index, follow, max-image-preview:large, max-video-preview:-1">
  <meta name="theme-color" content="#070b14">
  <meta property="og:type" content="${ogType}">
  <meta property="og:site_name" content="Emmett Eyde">
  <meta property="og:title" content="${esc(t)}">
  <meta property="og:description" content="${esc(desc)}">
  <meta property="og:url" content="${url}">
  <meta property="og:image" content="${image}">
  <meta name="twitter:card" content="summary_large_image">
  <link rel="icon" href="/favicon.svg?v=ee1" type="image/svg+xml">
  <link rel="icon" href="/favicon.ico?v=ee1" sizes="32x32">
  <link rel="apple-touch-icon" href="/apple-touch-icon.png?v=ee1">
  <style>@font-face{font-family:"Big Shoulders Display";src:url("/fonts/big-shoulders-display-900.woff2") format("woff2");font-weight:100 900;font-display:swap}@font-face{font-family:"Barlow Condensed";src:url("/fonts/barlow-condensed-700.woff2") format("woff2");font-weight:700;font-display:swap}@font-face{font-family:"Barlow";src:url("/fonts/barlow-400.woff2") format("woff2");font-weight:400;font-display:swap}
*{box-sizing:border-box}body{margin:0;background:#070b14;color:#f4f7fb;font:400 1.05rem/1.6 Barlow,system-ui,sans-serif}a{color:inherit}
.top{display:flex;align-items:center;justify-content:space-between;gap:1rem;padding:1rem clamp(1rem,4vw,2.5rem);border-bottom:1px solid #ffffff14}
.mark{display:flex;align-items:center;gap:.6rem;text-decoration:none;font:700 1.1rem "Barlow Condensed",sans-serif;text-transform:uppercase;letter-spacing:.06em}.mark .ee{display:block;height:2.1rem;width:auto}.mark span{white-space:nowrap}@media (max-width:540px){.mark span{display:none}}
.top nav a{font:700 .95rem "Barlow Condensed",sans-serif;text-transform:uppercase;letter-spacing:.08em;text-decoration:none;opacity:.8;margin-left:1.2rem}.top nav a:hover{opacity:1;color:${site.colors.primary}}
main{max-width:68rem;margin:0 auto;padding:clamp(1.5rem,4vw,3rem) clamp(1rem,4vw,2.5rem) 4rem}
.eyebrow{font:700 .9rem "Barlow Condensed",sans-serif;text-transform:uppercase;letter-spacing:.14em;color:${site.colors.primary};margin:0 0 .4rem}
h1{font:900 clamp(2.4rem,7vw,4.6rem)/.95 "Big Shoulders Display",sans-serif;text-transform:uppercase;margin:0 0 1.4rem;letter-spacing:.01em}
h2{font:900 clamp(1.6rem,4vw,2.4rem)/1 "Big Shoulders Display",sans-serif;text-transform:uppercase;margin:3rem 0 1.2rem}
.player{background:#000;margin:0 auto;max-height:80vh;box-shadow:0 30px 80px #0009}.player video{display:block;width:100%;height:100%;background:#000}
.desc{max-width:44rem;color:#c9d2e0}.facts{display:flex;flex-wrap:wrap;gap:.5rem 1.4rem;padding:0;margin:1rem 0;list-style:none;font:700 1rem "Barlow Condensed",sans-serif;text-transform:uppercase;letter-spacing:.08em}.facts li{opacity:.85}.facts b{color:${site.colors.primary}}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(15rem,1fr));gap:1.2rem;padding:0;list-style:none}.grid a{display:block;text-decoration:none}.grid img{display:block;width:100%;aspect-ratio:16/9;object-fit:cover;background:#000;transition:transform .4s}.grid a:hover img{transform:scale(1.03)}.grid span{display:block;margin-top:.5rem;font:700 1.05rem "Barlow Condensed",sans-serif;text-transform:uppercase;letter-spacing:.04em}.grid .tall img{object-position:50% 30%}
.btn{display:inline-block;margin-top:2.5rem;padding:.8rem 1.4rem;background:${site.colors.primary};color:#070b14;font:700 1rem "Barlow Condensed",sans-serif;text-transform:uppercase;letter-spacing:.1em;text-decoration:none}
footer{padding:2rem;text-align:center;font-size:.9rem;opacity:.6}
.pn{display:grid;grid-template-columns:1fr 1fr;gap:1rem;margin:2rem 0 0}.pn a{display:grid;gap:.3rem;padding:1rem 1.1rem;border:1px solid #ffffff1f;text-decoration:none;transition:border-color .2s,transform .2s}.pn a:hover{border-color:${site.colors.primary}}.pn a:active{transform:scale(.98)}.pn a[rel=next]{text-align:right}.pn small{font:700 .8rem "Barlow Condensed",sans-serif;text-transform:uppercase;letter-spacing:.14em;color:${site.colors.primary}}.pn span{font:700 1rem/1.2 "Barlow Condensed",sans-serif;text-transform:uppercase;letter-spacing:.03em}
a,button{-webkit-tap-highlight-color:transparent}.btn{transition:transform .15s}.btn:active,.grid a:active{transform:scale(.98)}</style>
  <script type="application/ld+json">${JSON.stringify({ "@context": "https://schema.org", "@graph": ld }).replace(/</g, "\\u003c")}</script>
</head>
<body>
  <header class="top">
    <a class="mark" href="/" aria-label="Emmett Eyde, home">${eeMark}<span>Emmett Eyde</span></a>
    <nav aria-label="Site"><a href="/">Profile</a><a href="/highlights/">Highlights</a><a href="/#stats">Stats</a></nav>
  </header>
  <main>
${body}
  </main>
  <footer>Emmett Eyde · ${esc(site.positionShort)} · Class of ${site.classYear} · ${esc(school)}</footer>
</body>
</html>
`;
const personRef = { "@type": "Person", "@id": personId, name: "Emmett Eyde", url: pageUrl };
const videoLd = (c) => ({
  "@type": "VideoObject",
  "@id": `${watchUrl(c)}#video`,
  name: c.title,
  description: c.description || c.title,
  thumbnailUrl: `${baseUrl}${c.poster}`,
  uploadDate: c.uploadDate,
  contentUrl: `${baseUrl}${c.src}`,
  ...(c.duration ? { duration: c.duration } : {}),
  about: { "@id": personId },
});
const crumbs = (items) => ({
  "@type": "BreadcrumbList",
  itemListElement: items.map(([name, item], i) => ({ "@type": "ListItem", position: i + 1, name, item })),
});
const tile = (c) => `<li${c.ratio === "720/1280" ? ' class="tall"' : ""}><a href="/highlights/${c.slug}/"><img src="${esc(thumb(c.poster))}" alt="${esc(c.title)}" loading="lazy" decoding="async" width="640" height="360"><span>${esc(c.title)}</span></a></li>`;

for (const c of clips) {
  const [w, h] = (c.ratio || "16/9").split("/").map(Number);
  const tall = h > w;
  const others = clips.filter((o) => o !== c);
  const dir = join(out, "highlights", c.slug);
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    join(dir, "index.html"),
    shell({
      title: `${c.title} | ${site.schoolShort} Basketball`,
      desc: c.description || c.title,
      url: watchUrl(c),
      image: `${baseUrl}${c.poster}`,
      ogType: "video.other",
      ld: [videoLd(c), personRef, crumbs([["Emmett Eyde", pageUrl], ["Highlights", highlightsUrl], [c.title, watchUrl(c)]])],
      body: `    <p class="eyebrow">Emmett Eyde · Highlights</p>
    <h1>${esc(c.title)}</h1>
    <div class="player" style="aspect-ratio:${w}/${h};${tall ? "max-width:min(26rem,100%)" : ""}">
      <video controls playsinline preload="metadata" poster="${esc(c.poster)}" src="${esc(c.src)}" width="${w}" height="${h}"></video>
    </div>
    <ul class="facts"><li><b>#${esc(site.jersey)}</b> ${esc(site.positionShort)}</li><li>Class of <b>${site.classYear}</b></li><li>${esc(site.height)}</li><li>${esc(school)}</li></ul>
    <p class="desc">${esc(c.description || c.title)}</p>
    ${clips.length > 1 ? (() => { const i = clips.indexOf(c); const prev = clips[(i - 1 + clips.length) % clips.length]; const next = clips[(i + 1) % clips.length];
      return `<nav class="pn" aria-label="More highlights"><a href="/highlights/${prev.slug}/" rel="prev"><small>← Previous</small><span>${esc(prev.title)}</span></a><a href="/highlights/${next.slug}/" rel="next"><small>Next highlight →</small><span>${esc(next.title)}</span></a></nav>`; })() : ""}
    ${others.length ? `<h2>More Emmett Eyde highlights</h2>
    <ul class="grid">${others.map(tile).join("")}</ul>` : ""}
    <a class="btn" href="/">Emmett Eyde's full profile</a>`,
    }),
  );
}
if (clips.length) {
  mkdirSync(join(out, "highlights"), { recursive: true });
  writeFileSync(
    join(out, "highlights", "index.html"),
    shell({
      title: `Emmett Eyde Highlights | ${site.schoolShort} Basketball`,
      desc: `Highlight videos of Emmett Eyde, ${site.height} freshman point guard (#${site.jersey}, Class of ${site.classYear}) at ${school}.`,
      url: highlightsUrl,
      image: ogImage,
      ogType: "website",
      ld: [
        { "@type": "CollectionPage", "@id": `${highlightsUrl}#page`, url: highlightsUrl, name: "Emmett Eyde Highlights", about: { "@id": personId },
          mainEntity: { "@type": "ItemList", itemListElement: clips.map((c, i) => ({ "@type": "ListItem", position: i + 1, url: watchUrl(c) })) } },
        personRef,
        crumbs([["Emmett Eyde", pageUrl], ["Highlights", highlightsUrl]]),
      ],
      body: `    <p class="eyebrow">${esc(school)} · Varsity Basketball</p>
    <h1>Emmett Eyde Highlights</h1>
    <p class="desc">Game film of Emmett Eyde, #${esc(site.jersey)}, ${esc(site.height)} freshman point guard (Class of ${site.classYear}) and varsity starter at ${esc(school)} in ${esc(cityState)}.</p>
    <ul class="grid">${clips.map(tile).join("")}</ul>
    <a class="btn" href="/">Emmett Eyde's full profile</a>`,
    }),
  );
}

writeFileSync(
  join(out, "404.html"),
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Page not found | Emmett Eyde</title><meta name="robots" content="noindex"><link rel="icon" href="/favicon.svg?v=ee1"><style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#070b14;color:#f4f7fb;font:600 1.1rem system-ui,sans-serif;text-align:center}a{color:${site.colors.primary}}</style></head><body><div><h1>Page not found</h1><p><a href="/">Go to Emmett Eyde's profile</a></p></div></body></html>`,
);

writeFileSync(
  join(out, "sitemap.xml"),
  `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1" xmlns:video="http://www.google.com/schemas/sitemap-video/1.1">
  <url>
    <loc>${pageUrl}</loc>
    <lastmod>${stats.updated || today}</lastmod>
    ${Object.values(images).filter((img) => img.widths && !img.alphaOnly).map((img) => `<image:image><image:loc>${baseUrl}${img.original || largest(img)}</image:loc></image:image>`).join("\n    ")}
  </url>
${clips.length ? `  <url>
    <loc>${highlightsUrl}</loc>
    <lastmod>${today}</lastmod>
  </url>
` : ""}${clips.map((c) => `  <url>
    <loc>${watchUrl(c)}</loc>
    <lastmod>${c.uploadDate}</lastmod>
    <video:video>
      <video:thumbnail_loc>${baseUrl}${c.poster}</video:thumbnail_loc>
      <video:title>${esc(c.title)}</video:title>
      <video:description>${esc(c.description || c.title)}</video:description>
      <video:content_loc>${baseUrl}${c.src}</video:content_loc>
      ${seconds(c.duration) ? `<video:duration>${seconds(c.duration)}</video:duration>` : ""}
      <video:publication_date>${c.uploadDate}</video:publication_date>
      <video:family_friendly>yes</video:family_friendly>
    </video:video>
  </url>
`).join("")}</urlset>
`,
);

writeFileSync(join(out, "robots.txt"), `User-agent: *\nAllow: /\nDisallow: /api/\n\nSitemap: ${baseUrl}/sitemap.xml\n`);

writeFileSync(
  join(out, "site.webmanifest"),
  JSON.stringify(
    {
      name: "Emmett Eyde",
      short_name: "Emmett Eyde",
      start_url: "/",
      display: "standalone",
      background_color: "#070b14",
      theme_color: "#070b14",
      icons: [
        { src: "/icon-192.png?v=ee1", sizes: "192x192", type: "image/png" },
        { src: "/icon-512.png?v=ee1", sizes: "512x512", type: "image/png" },
        { src: "/icon-maskable-512.png?v=ee1", sizes: "512x512", type: "image/png", purpose: "maskable" },
      ],
    },
    null,
    2,
  ),
);

const kb = (Buffer.byteLength(page) / 1024).toFixed(1);
console.log(`✔ Built dist/ (index.html ${kb} KB) for ${pageUrl}`);
