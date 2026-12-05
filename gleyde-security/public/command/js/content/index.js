/* Search index over the static content (works with no database). Tasks and clients are
   searched on the server and merged in by the palette. */
import { FLOORS, EXTRA, ADMIN_PAGES } from "../floors.js";
import { SYSTEMS } from "./systems.js";
import { RUNBOOKS } from "./runbooks.js";
import { RISKS } from "./risks.js";
import { CHECKLIST } from "./checklist.js";
import { PEOPLE } from "./people.js";
import { VAULT } from "./knowledge.js";

export function buildIndex(isAdmin) {
  const out = [];
  for (const f of FLOORS) out.push({ kind: `Floor ${f.num}`, title: f.name, href: f.href, text: f.blurb });
  for (const e of EXTRA) out.push({ kind: "Page", title: e.name, href: e.href, text: "" });
  if (isAdmin) for (const a of ADMIN_PAGES) out.push({ kind: "Admin", title: a.name, href: a.href, text: "" });
  for (const s of SYSTEMS) out.push({ kind: "System", title: s.name, href: `#/ops/${s.id}`, text: [s.what, ...s.how, ...s.settings, ...s.code].join(" ") });
  for (const r of RUNBOOKS) out.push({ kind: "Runbook", title: r.title, href: `#/runbook/${r.id}`, text: [...r.symptoms, ...r.steps].join(" ") });
  for (const r of RISKS) out.push({ kind: "Risk", title: r.title, href: `#/risks#${r.id}`, text: `${r.detail} ${r.fix}` });
  for (const c of CHECKLIST) out.push({ kind: "Checklist", title: c.title, href: `#/checklist#${c.id}`, text: `${c.why} ${c.do.join(" ")} ${c.verify.join(" ")}` });
  for (const p of PEOPLE) out.push({ kind: "Person", title: p.name, href: "#/people", text: p.role });
  for (const v of VAULT) out.push({ kind: "Vault", title: v.title, href: "#/vault", text: v.detail });
  return out;
}

/* Simple ranked match: every word must appear; title hits rank first. */
export function searchIndex(index, query, limit = 12) {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return index.filter((e) => e.kind.startsWith("Floor") || e.kind === "Page").slice(0, limit + 2);
  const scored = [];
  for (const e of index) {
    const title = e.title.toLowerCase();
    const body = `${title} ${e.text.toLowerCase()} ${e.kind.toLowerCase()}`;
    if (!words.every((w) => body.includes(w))) continue;
    const score = words.reduce((s, w) => s + (title.startsWith(w) ? 6 : title.includes(w) ? 3 : 1), 0);
    scored.push([score, e]);
  }
  return scored.sort((a, b) => b[0] - a[0]).slice(0, limit).map(([, e]) => e);
}
