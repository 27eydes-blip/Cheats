#!/usr/bin/env node
// Deploys dist/ as a Cloudflare Worker: uploads every file to the SITE KV namespace,
// then publishes worker/index.js. Run `npm run build` first (or use `npm run deploy:worker`).
// Needs CLOUDFLARE_API_TOKEN (or `npx wrangler login`) and CLOUDFLARE_ACCOUNT_ID.
import { readFileSync, readdirSync, statSync, writeFileSync, mkdtempSync } from "node:fs";
import { join, dirname, relative } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dist = join(root, "dist");
const toml = readFileSync(join(root, "worker/wrangler.toml"), "utf8");
const nsId = toml.match(/binding = "SITE"\s*\nid = "([^"]+)"/)?.[1];
if (!nsId) throw new Error("No SITE KV namespace id in worker/wrangler.toml");

// Every deploy gets its own key prefix; the Worker reads only the current one (var BUILD).
const build = Date.now().toString(36);
const walk = (d) => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : [join(d, f)]));
const entries = walk(dist)
  .filter((f) => !f.endsWith("_headers"))
  .map((f) => ({ key: `/${build}/${relative(dist, f)}`, value: readFileSync(f).toString("base64"), base64: true }));

// KV bulk writes take at most 100 MB per request; split well under that.
const tmp = mkdtempSync(join(tmpdir(), "kv-"));
const wrangler = (args) => execFileSync("npx", ["-y", "wrangler@4", ...args], { cwd: root, stdio: "inherit" });
for (let i = 0, n = 0; i < entries.length; n++) {
  const batch = [];
  let size = 0;
  while (i < entries.length && size < 40e6 && batch.length < 1000) { size += entries[i].value.length; batch.push(entries[i++]); }
  const file = join(tmp, `batch-${n}.json`);
  writeFileSync(file, JSON.stringify(batch));
  wrangler(["kv", "bulk", "put", file, "--namespace-id", nsId, "--remote"]);
}
console.log(`✔ Uploaded ${entries.length} files to KV`);
wrangler(["deploy", "-c", "worker/wrangler.toml", "--var", `BUILD:${build}`]);

// Remove files from earlier deploys
const list = JSON.parse(execFileSync("npx", ["-y", "wrangler@4", "kv", "key", "list", "--namespace-id", nsId, "--remote"], { cwd: root, encoding: "utf8" }));
const stale = list.map((k) => k.name).filter((n) => !n.startsWith(`/${build}/`));
if (stale.length) {
  const file = join(tmp, "stale.json");
  writeFileSync(file, JSON.stringify(stale));
  wrangler(["kv", "bulk", "delete", file, "--namespace-id", nsId, "--remote", "--force"]);
}
console.log(`✔ Live: build ${build}${stale.length ? `, removed ${stale.length} old files` : ""}`);
