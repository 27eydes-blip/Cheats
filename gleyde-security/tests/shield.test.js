/* Gleyde Shield honesty guard. Shield monitoring isn't built yet, so while SHIELD_STATUS is "soon"
   no page and no chat prompt may say or imply that monitoring is running. The pages must also
   match the flag in lib/shield.js exactly (run `npm run shield:sync` after flipping it). */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { COPY, PLANS, SHIELD_STATUS } from "../lib/shield.js";
import { SYSTEM_PROMPT } from "../lib/chat/prompt.js";
import { syncHtml } from "../scripts/shield-sync.mjs";

const PUB = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "public");
const PAGES = readdirSync(PUB).filter((f) => f.endsWith(".html"));
const read = (f) => readFileSync(path.join(PUB, f), "utf8");
const text = (html) =>
  html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&rsquo;/g, "’")
    .replace(/&amp;/g, "&")
    .replace(/&middot;/g, "\u00b7")
    .replace(/&[a-z]+;/g, " ")
    .replace(/\s+/g, " ");

/* Phrases that would claim monitoring is already happening. */
const LIVE_CLAIMS = [
  /sentinel/i,
  /monitoring (is|are) (now )?(active|running|live|on)/i,
  /\bwe (monitor|watch)\b/i,
  /keeps it that way/i,
  /alerts? you the moment/i,
  /watch(es|ing)? for changes/i,
  /\bmonitoring powered by\b/i,
  /\bbook an audit\b[^<]*<\/a>\s*<!-- \/shield:btn-/i,
];

test("the flag is a known value", () => {
  assert.ok(["soon", "live"].includes(SHIELD_STATUS));
});

test("every page is in sync with lib/shield.js (run npm run shield:sync)", () => {
  for (const f of PAGES) assert.equal(syncHtml(read(f)), read(f), `public/${f} is out of sync with SHIELD_STATUS`);
});

test("every marked region has copy for both states", () => {
  const names = new Set();
  for (const f of PAGES) for (const m of read(f).matchAll(/<!-- shield:([a-z0-9-]+) -->/g)) names.add(m[1]);
  assert.ok(names.size >= 10, "the Shield page, home panel and services flow are marked");
  for (const n of names) {
    assert.equal(typeof COPY[n]?.soon, "string", `${n}: soon copy`);
    assert.equal(typeof COPY[n]?.live, "string", `${n}: live copy`);
  }
});

test("Sentinel isn't mentioned anywhere, in either state", () => {
  for (const f of PAGES) assert.ok(!/sentinel/i.test(read(f)), f);
  for (const [n, c] of Object.entries(COPY)) assert.ok(!/sentinel/i.test(c.soon + c.live), n);
  assert.ok(!/sentinel/i.test(SYSTEM_PROMPT));
});

test("the plans on the page match the plan list (names, prices, features)", () => {
  const html = read("shield.html");
  for (const p of PLANS) {
    const art = html.match(new RegExp(`<article[^>]*id="plan-${p.id}"[\\s\\S]*?</article>`))?.[0];
    assert.ok(art, p.id);
    assert.match(art, new RegExp(`<span class="amt">${p.price}</span>`));
    const items = [...art.matchAll(/<li>([\s\S]*?)<\/li>/g)].map((m) => text(m[1]).trim());
    assert.deepEqual(items, p.features, `${p.name} features`);
  }
});

test("both states render cleanly (switching to live and back is lossless)", () => {
  for (const f of PAGES) {
    const html = read(f);
    assert.equal(syncHtml(syncHtml(html, SHIELD_STATUS === "soon" ? "live" : "soon"), SHIELD_STATUS), html, f);
  }
});

test('while "soon": no live-monitoring claims on any page or in the chat prompt', { skip: SHIELD_STATUS !== "soon" }, () => {
  for (const f of PAGES) for (const re of LIVE_CLAIMS) assert.ok(!re.test(read(f)), `public/${f} matches ${re}`);
  for (const re of LIVE_CLAIMS) assert.ok(!re.test(SYSTEM_PROMPT), `chat prompt matches ${re}`);
  assert.match(SYSTEM_PROMPT, /LAUNCHING SOON and is not running yet/);
  assert.match(SYSTEM_PROMPT, /Never say or imply that Shield, monitoring or alerts are active/);
});

test('while "soon": the Shield page says Launching soon, early-access pricing, and only offers the early-access list', { skip: SHIELD_STATUS !== "soon" }, () => {
  const html = read("shield.html");
  const main = html.slice(html.indexOf("<main"), html.indexOf("</main>"));
  const t = text(main);
  assert.match(t, /Launching soon/);
  assert.match(t, /It isn’t running yet/);
  assert.match(t, /Early-access pricing/);
  assert.match(html, /<title>Gleyde Shield \(Launching Soon\)/);
  const buttons = [...main.matchAll(/<a class="btn[^"]*"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g)].map((m) => [m[1], text(m[2]).trim()]);
  assert.ok(buttons.length >= 4);
  for (const [href, label] of buttons) {
    assert.equal(href, "/contact");
    assert.match(label, /^Join the early-access list/);
  }
  assert.ok(!/\b(buy|subscribe|sign up now|book an audit)\b/i.test(t), "no buy or book buttons for Shield");
});

test('while "soon": the home panel and services page say launching soon / early-access', { skip: SHIELD_STATUS !== "soon" }, () => {
  const home = text(read("index.html"));
  assert.match(home, /Gleyde Shield · Launching soon/);
  assert.match(home, /Join the early-access list/);
  assert.match(home, /early-access pricing/);
  const services = text(read("services.html"));
  assert.match(services, /Gleyde Shield Launching soon/);
  assert.match(services, /early-access pricing/i);
});
