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

/* The team, as the owner set it (Sammy Eyde, Founder & CEO, 2026-12-05). The People page, the
   About page, the setup docs and Break glass must agree, and nobody else may be listed. */
export const TEAM = [
  { id: "sammy", name: "Sammy Eyde", role: "Founder & CEO", access: "admin" },
  { id: "tristan", name: "Tristan Kerr", role: "COO & CFO", access: "admin" },
  { id: "pierce", name: "Pierce Habayeb", role: "Caller", access: "team" },
  { id: "mateo", name: "Mateo Juncaj", role: "Caller", access: "team" },
];
export const NOT_TEAM = /\b(Abe|Juwon|Cuddyback|Shon)\b/i;
const TEAM_FILES = ["gleyde-security/public/command", "gleyde-security/docs/command", "gleyde-security/docs/caller", "gleyde-security/public/about.html", "gleyde-security/lib/command", "gleyde-security/tests"];

export async function checkTeam() {
  const out = { id: "team", passed: [], failed: [], skipped: [] };
  const check = (ok, claim, why) => (ok ? out.passed : out.failed).push(ok ? claim : `${claim}: ${why}`);
  const { PEOPLE } = await import(path.join(SITE, "public/command/js/content/people.js"));
  const got = PEOPLE.map((p) => ({ id: p.id, name: p.name, role: p.role, access: p.access }));
  check(JSON.stringify(got) === JSON.stringify(TEAM), "People page lists exactly the four team members, with their titles and access",
    `found ${got.map((p) => `${p.name} (${p.role}, ${p.access})`).join("; ")}`);
  check(/needs confirming[^"]*Habayeb/i.test(PEOPLE.find((p) => p.id === "pierce")?.note || ""), "Pierce's last name (Habayeb) is marked needs confirming", "no note");
  const about = readLocal("gleyde-security/public/about.html") || "";
  check(/class="role">COO &amp; CFO<\/p>\s*<h3>Tristan Kerr<\/h3>/.test(about), "About page: Tristan Kerr, COO & CFO", "title not found next to his name");
  check(!/Chief Technology Officer/i.test(about), "About page: no Chief Technology Officer title", "still there");
  const setup = readLocal("gleyde-security/docs/command/SETUP.md") || "";
  check(/Tristan Kerr, COO & CFO \| Admin/.test(setup), "SETUP.md: Tristan Kerr, COO & CFO, admin", "not in the people table");
  const glass = readLocal("gleyde-security/public/command/break-glass.html") || "";
  check(/Tristan Kerr<\/strong>, COO &amp; CFO/.test(glass), "Break glass: Tristan Kerr, COO & CFO", "title missing");
  const stray = TEAM_FILES.flatMap((rel) => {
    const p = path.join(ROOT, rel);
    if (!existsSync(p)) return [];
    const files = statSync(p).isDirectory() ? walk(p) : [p];
    return files.filter((f) => /\.(js|mjs|html|md|css)$/.test(f) && !f.endsWith(path.join("scripts", "claims.mjs")) && NOT_TEAM.test(readFileSync(f, "utf8"))).map((f) => path.relative(ROOT, f));
  });
  check(stray.length === 0, "Nobody outside the four is named in the team lists, access examples or tests", stray.join(", "));
  return out;
}

export async function checkAll() {
  const { SYSTEMS } = await import(path.join(SITE, "public/command/js/content/systems.js"));
  return [...SYSTEMS.map(checkSystem), await checkTeam()];
}
