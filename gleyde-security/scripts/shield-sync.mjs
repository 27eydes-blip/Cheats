#!/usr/bin/env node
/* Rewrites every <!-- shield:NAME --> ... <!-- /shield:NAME --> region in the public pages from
   lib/shield.js, for the current SHIELD_STATUS. Run: npm run shield:sync   (add --check to only
   report differences and exit 1 if any page is out of sync). See lib/shield.js. */
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { COPY, SHIELD_STATUS } from "../lib/shield.js";

const PUB = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "public");
const REGION = /<!-- shield:([a-z0-9-]+) -->([\s\S]*?)<!-- \/shield:\1 -->/g;

export function syncHtml(html, status = SHIELD_STATUS) {
  return html.replace(REGION, (_m, name) => {
    const entry = COPY[name];
    if (!entry || typeof entry[status] !== "string") throw new Error(`lib/shield.js has no "${status}" copy for region "${name}"`);
    return `<!-- shield:${name} -->${entry[status]}<!-- /shield:${name} -->`;
  });
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const check = process.argv.includes("--check");
  let stale = 0;
  for (const f of readdirSync(PUB).filter((x) => x.endsWith(".html"))) {
    const file = path.join(PUB, f);
    const before = readFileSync(file, "utf8");
    const after = syncHtml(before);
    if (after === before) continue;
    stale++;
    if (check) console.log(`out of sync: public/${f}`);
    else { writeFileSync(file, after); console.log(`updated public/${f}`); }
  }
  console.log(`Shield status: ${SHIELD_STATUS}. ${stale ? `${stale} page(s) ${check ? "out of sync" : "updated"}.` : "All pages in sync."}`);
  if (check && stale) process.exit(1);
}
