#!/usr/bin/env node
// Deploys dist/ as a Cloudflare Worker: uploads the site files to the R2 bucket named in
// worker/wrangler.toml, then publishes worker/index.js. Run `npm run build` first (or use `npm run deploy:worker`).
// Needs CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID.
//
// Files are stored by content hash (f/<sha256>.<ext>), so a file that has not changed is not uploaded
// again. The Worker gets the path → object map as worker/manifest.json, bundled into the script,
// so each deploy switches every file at once and no cache can serve a mix of old and new.
import { readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join, dirname, relative, extname } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dist = join(root, "dist");
const toml = readFileSync(join(root, "worker/wrangler.toml"), "utf8");
const bucket = toml.match(/binding = "SITE"\s*\nbucket_name = "([^"]+)"/)?.[1];
if (!bucket) throw new Error("No SITE R2 bucket in worker/wrangler.toml");
const account = process.env.CLOUDFLARE_ACCOUNT_ID;
const token = process.env.CLOUDFLARE_API_TOKEN;
if (!account || !token) throw new Error("Set CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN");
const api = `https://api.cloudflare.com/client/v4/accounts/${account}/r2/buckets/${bucket}/objects`;

// curl rather than fetch: curl follows HTTPS_PROXY and the system CA settings.
const curl = (args) => {
  const out = execFileSync("curl", ["-sS", "--retry", "4", "-H", `Authorization: Bearer ${token}`, ...args], { encoding: "utf8", maxBuffer: 64e6 });
  const res = JSON.parse(out);
  if (!res.success) throw new Error(`R2 API: ${JSON.stringify(res.errors)}`);
  return res;
};
const listAll = () => {
  const keys = [];
  let cursor = "";
  do {
    const res = curl([`${api}?per_page=1000${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`]);
    keys.push(...res.result.map((o) => o.key));
    cursor = res.result_info?.is_truncated ? res.result_info.cursor : "";
  } while (cursor);
  return keys;
};

const walk = (d) => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : [join(d, f)]));
const files = walk(dist).filter((f) => !f.endsWith("_headers"));
const manifest = {};
for (const f of files) {
  const hash = createHash("sha256").update(readFileSync(f)).digest("hex").slice(0, 32);
  manifest[`/${relative(dist, f).split("\\").join("/")}`] = `f/${hash}${extname(f)}`;
}

const have = new Set(listAll());
const wanted = new Set(Object.values(manifest));
let uploaded = 0;
for (const [path, key] of Object.entries(manifest)) {
  if (have.has(key)) continue;
  curl(["-X", "PUT", `${api}/${key}`, "--data-binary", `@${join(dist, path)}`, "-H", "Content-Type: application/octet-stream"]);
  have.add(key);
  uploaded++;
  console.log(`  ↑ ${path}`);
}
console.log(`✔ Uploaded ${uploaded} new files (${Object.keys(manifest).length - uploaded} unchanged)`);

writeFileSync(join(root, "worker/manifest.json"), JSON.stringify(manifest));
execFileSync("npx", ["-y", "wrangler@4", "deploy", "-c", "worker/wrangler.toml"], { cwd: root, stdio: "inherit" });

// Remove objects no longer used by the live build
const stale = [...have].filter((k) => !wanted.has(k));
for (const k of stale) curl(["-X", "DELETE", `${api}/${encodeURIComponent(k).replace(/%2F/g, "/")}`]);
console.log(`✔ Live${stale.length ? `, removed ${stale.length} old files` : ""}`);
