/* Checks the Command Center's claims against the repo. Used by scripts/verify-claims.mjs and
   tests/command-claims.test.js. Node only (reads files and git); never shipped to the browser.

   Each system in public/command/js/content/systems.js carries `evidence`: claims that can be
   proven from code. An item is { claim, file, match, not?, ref? }:
     file   path from the repo root; a directory means "any file under it"
     match  a regular expression that must be found (or, with not: true, must NOT be found)
     ref    another branch: the file is read with `git show <ref>:<file>` (skipped if not fetched)
   Also checked: every path in `code` exists, and every setting name appears in the code. */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const SITE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const ROOT = path.resolve(SITE, "..");

const walk = (dir) => readdirSync(dir).flatMap((f) => {
  if (f === "node_modules" || f.startsWith(".")) return [];
  const p = path.join(dir, f);
  return statSync(p).isDirectory() ? walk(p) : [p];
});
const readLocal = (rel) => {
  const p = path.join(ROOT, rel);
  if (!existsSync(p)) return null;
  return statSync(p).isDirectory() ? walk(p).map((f) => readFileSync(f, "utf8")).join("\n") : readFileSync(p, "utf8");
};
const gitShow = (ref, rel) => {
  for (const r of [`origin/${ref}`, ref]) {
    try {
      return execFileSync("git", ["-C", ROOT, "show", `${r}:${rel}`], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
    } catch {
      /* try the next name */
    }
  }
  return undefined; // branch not fetched here
};

/* Every env.NAME read anywhere in the server code, workers and workflows. */
let codeText;
function allCode() {
  codeText ??= ["gleyde-security/lib", "gleyde-security/functions", "gleyde-security/workers", ".github/workflows", "gleyde-security/wrangler.toml"]
    .map(readLocal).filter(Boolean).join("\n");
  return codeText;
}

export function checkSystem(s) {
  const out = { id: s.id, passed: [], failed: [], skipped: [] };
  for (const e of s.evidence || []) {
    const text = e.ref ? gitShow(e.ref, e.file) : readLocal(e.file);
    if (text === undefined) {
      out.skipped.push(`${e.claim} (branch ${e.ref} not fetched)`);
      continue;
    }
    const found = text !== null && new RegExp(e.match, "i").test(text);
    const ok = e.not ? text !== null && !found : found;
    (ok ? out.passed : out.failed).push(ok ? e.claim : `${e.claim}: ${text === null ? `${e.file} is missing` : e.not ? `found /${e.match}/ in ${e.file}` : `/${e.match}/ not found in ${e.file}`}`);
  }
  for (const c of s.code || []) {
    const rel = c.replace(/\s*\(.*\)$/, "");
    if (!/^(gleyde-security\/|\.github\/)/.test(rel)) continue; // other branches and notes
    if (!existsSync(path.join(ROOT, rel))) out.failed.push(`Code path ${rel} is missing`);
  }
  for (const name of (s.settings || []).map((x) => x.match(/^[A-Z][A-Z0-9_]{2,}/)?.[0]).filter(Boolean)) {
    if (!allCode().includes(name)) out.failed.push(`Setting ${name} is not used anywhere in the code`);
  }
  return out;
}

export async function checkAll() {
  const { SYSTEMS } = await import(path.join(SITE, "public/command/js/content/systems.js"));
  return SYSTEMS.map(checkSystem);
}
