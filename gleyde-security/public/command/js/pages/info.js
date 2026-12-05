/* Floors 3, 4, 6, 7, 8, 11 and People: mostly static content, plus server-side GitHub and
   Cloudflare reads for "What changed" and Deploy. */
import { get } from "../api.js";
import { h, pageHead, section, status, notice, when } from "../dom.js";
import { LIVE, MERGE_ORDER, NEVER_DEPLOY, SAFE_DEPLOY, REPOS, VERIFIED as DEPLOY_VERIFIED } from "../content/deploy.js";
import { RISKS, VERIFIED as RISKS_VERIFIED } from "../content/risks.js";
import { LAB, VAULT, LIBRARY, VERIFIED as KNOW_VERIFIED } from "../content/knowledge.js";
import { PEOPLE } from "../content/people.js";
import { verifiedTag } from "./ops.js";

const ciKind = (c) => (c === "success" ? "ok" : c === "failure" ? "bad" : c ? "warn" : "off");

export async function signals() {
  let data = null;
  let err = null;
  try {
    data = await get("feed");
  } catch (e) {
    err = e;
  }
  const events = [
    ...(data?.commits || []).map((c) => ({ at: c.at, kind: "commit", title: c.message, meta: `${c.sha} · ${c.branch} · ${c.author}` })),
    ...(data?.deploys || []).map((d) => ({ at: d.at, kind: "deploy", title: `${d.environment} deploy · ${d.message || d.commit}`, meta: `${d.commit} · ${d.branch || "?"} · ${d.status}`, level: d.status === "success" ? "ok" : "bad" })),
    ...(data?.ci || []).map((r) => ({ at: r.at, kind: "ci", title: `CI ${r.conclusion || r.status} on ${r.branch}`, meta: `${r.commit} · ${r.event}`, level: ciKind(r.conclusion), url: r.url })),
  ].sort((a, b) => String(b.at).localeCompare(String(a.at)));
  return h("div", null,
    pageHead({ eyebrow: "Floor 03 · What changed", title: "What changed", lede: "Commits to the site, Cloudflare deploys and CI runs, newest first. Read on the server; no token ever reaches your browser." }),
    err ? notice("warn", "Feed unavailable.", err.message) : null,
    data && !data.githubToken ? notice("info", "GitHub without a token.", "Works for a public repo. For a private repo, set COMMAND_GITHUB_TOKEN (read-only)." ) : null,
    data && !data.cfConnected ? notice("info", "Cloudflare deploys not connected.", "Set COMMAND_CF_API_TOKEN (Pages: Read) and COMMAND_CF_ACCOUNT_ID to list deploys here.") : null,
    h("h2", { class: "sr-only" }, "Recent changes"),
    events.length
      ? h("ol", { class: "list section", "aria-label": "Recent changes" }, events.slice(0, 40).map((e) => h("li", null,
        h("span", { class: `dot dot-${e.level || "off"}`, "aria-hidden": "true" }),
        h("div", { class: "grow" }, h("h3", null, e.url ? h("a", { href: e.url, rel: "noopener noreferrer" }, e.title) : e.title), h("p", { class: "mono" }, e.meta)),
        h("span", { class: "chips" }, h("span", { class: "small dim mono" }, `${e.kind} · ${when(e.at)}`)))))
      : h("p", { class: "muted section" }, "Nothing to show yet."));
}

export async function deploy() {
  let data = null;
  try {
    data = await get("deploy");
  } catch {
    data = null;
  }
  const live = data?.cf?.live;
  return h("div", null,
    pageHead({ eyebrow: "Floor 04 · Deploy", title: "Deploy", lede: "What's live, the safe order to merge, and the branches you must never deploy from. Read server-side only." }),
    h("p", null, verifiedTag(DEPLOY_VERIFIED)),
    notice("bad", "Never deploy from claude/gleyde-cybersecurity-site-cv4rjj.", "It is still a push trigger for the production workflow and has no caller dashboard. A push there replaces the live site with an old one."),
    h("div", { class: "grid grid-3 section" },
      h("div", { class: "card" }, h("p", { class: "card-label" }, "Live now"), h("div", { class: "metric mono" }, live?.commit || LIVE.commit),
        h("p", { class: "metric-sub" }, live ? `${live.branch} · ${when(live.at)}` : `${LIVE.branch} · ${LIVE.at}`),
        h("p", { class: "small dim" }, live ? "From Cloudflare, just now." : LIVE.how)),
      h("div", { class: "card" }, h("p", { class: "card-label" }, "Behind"), h("p", { class: "small" }, LIVE.behind)),
      h("div", { class: "card" }, h("p", { class: "card-label" }, "Last CI run"),
        data?.ci?.[0] ? h("p", null, status(ciKind(data.ci[0].conclusion), `${data.ci[0].conclusion || data.ci[0].status} · ${data.ci[0].branch}`)) : h("p", { class: "small muted" }, "No CI data."),
        h("p", { class: "small dim" }, "Workflow: .github/workflows/gleyde-security.yml"))),
    data?.branches?.length ? section("Tracked branches", h("div", { class: "table-wrap" }, h("table", null,
      h("thead", null, h("tr", null, h("th", { scope: "col" }, "Branch"), h("th", { scope: "col" }, "Head"), h("th", { scope: "col" }, "Last site change"))),
      h("tbody", null, data.branches.map((b) => h("tr", null, h("th", { scope: "row", class: "mono" }, b.branch), h("td", { class: "mono" }, b.head || b.error || "—"), h("td", null, when(b.at)))))))) : null,
    section("Safe merge order", h("ol", { class: "steps" }, MERGE_ORDER.map((m) => h("li", null, h("strong", null, m.step), " ", h("code", null, m.branch), h("p", { class: "small muted" }, m.action))))),
    section("Never deploy from", h("ul", { class: "list" }, NEVER_DEPLOY.map((n) => h("li", null, h("span", { class: "dot dot-bad", "aria-hidden": "true" }), h("div", { class: "grow" }, h("h3", { class: "mono" }, n.branch), h("p", null, n.why)))))),
    section("A safe deploy, step by step", h("ol", { class: "steps" }, SAFE_DEPLOY.map((s) => h("li", null, s)))),
    section("Repositories", h("ul", { class: "list" }, REPOS.map((r) => h("li", null, h("div", { class: "grow" }, h("h3", { class: "mono" }, r.name), h("p", null, r.note)))))),
    h("p", { class: "section small" }, h("a", { href: "https://github.com/27eydes-blip/Cheats/actions", rel: "noopener noreferrer" }, "GitHub Actions →"), "  ", h("a", { href: "https://dash.cloudflare.com/", rel: "noopener noreferrer" }, "Cloudflare dashboard →")));
}

export function lab() {
  return h("div", null,
    pageHead({ eyebrow: "Floor 06 · Security lab", title: "Security lab", lede: LAB.intro }),
    h("p", null, verifiedTag(KNOW_VERIFIED)),
    section("How the score works",
      h("p", { class: "muted" }, LAB.scoring.how),
      h("ul", { class: "chips" }, LAB.scoring.grades.map(([g, r]) => h("li", null, `${g}: ${r}`))),
      h("div", { class: "grid grid-2 section" }, LAB.scoring.checks.map(([group, rows]) => h("div", { class: "table-wrap" }, h("table", null,
        h("caption", { class: "sr-only" }, group),
        h("thead", null, h("tr", null, h("th", { scope: "col" }, group), h("th", { scope: "col" }, "Max points"))),
        h("tbody", null, rows.map(([n, p]) => h("tr", null, h("th", { scope: "row" }, n), h("td", { class: "mono" }, p === 0 ? "info" : String(p))))))))),
      h("p", { class: "small dim" }, LAB.scoring.note)),
    section("Email security check", h("ul", { class: "bullets" }, LAB.email.map((e) => h("li", null, e)))),
    section("Audit method", notice("warn", "No active testing without a signed authorization.", "The Sales floor blocks Active testing until an admin records the signed agreement and Exhibit A."), h("ol", { class: "list section" }, LAB.audit.map((a) => h("li", null, h("div", { class: "grow" }, a))))));
}

export function vault() {
  return h("div", null,
    pageHead({ eyebrow: "Floor 07 · Vault", title: "Vault", lede: "Legal documents and their status. Everything here is a draft that needs an attorney before it's used with a client." }),
    notice("bad", "Draft. Needs attorney review.", "No guarantees of security. Cyber and E&O insurance are not in place yet."),
    h("p", { class: "section" }, verifiedTag(KNOW_VERIFIED)),
    h("h2", { class: "sr-only" }, "Documents"),
    h("ul", { class: "list section" }, VAULT.map((v) => h("li", null,
      h("span", { class: `dot ${/NOT|Needs|Draft/.test(v.status) ? "dot-warn" : "dot-off"}`, "aria-hidden": "true" }),
      h("div", { class: "grow" }, h("h3", null, v.title), h("p", null, h("strong", null, v.status), " ", v.detail), v.file ? h("p", { class: "mono" }, v.file) : null)))));
}

export async function library() {
  let script = null;
  try {
    script = (await get("library/script")).script;
  } catch {
    script = null;
  }
  return h("div", null,
    pageHead({ eyebrow: "Floor 08 · Library", title: "Library", lede: "The call script, training notes, pricing and brand assets." }),
    h("p", null, verifiedTag(KNOW_VERIFIED)),
    section("Cold-call script",
      h("p", { class: "small dim" }, "Read live from the caller dashboard's own file (public/caller/js/script-data.js), so there's one copy. [name] is the caller's first name."),
      script ? h("ol", { class: "steps" }, script.map((s) => h("li", null, h("strong", null, s.label), h("p", null, `“${s.say}”`), s.then ? h("p", { class: "small muted" }, s.then) : null)))
        : notice("warn", "Script unavailable.", "Open it in the repo: public/caller/js/script-data.js.")),
    section("Call training notes", h("ul", { class: "bullets" }, LIBRARY.training.map((t) => h("li", null, t)))),
    section("Pricing sheet",
      h("div", { class: "table-wrap" }, h("table", null,
        h("thead", null, h("tr", null, h("th", { scope: "col" }, "Service"), h("th", { scope: "col" }, "Price"), h("th", { scope: "col" }, "Notes"))),
        h("tbody", null, LIBRARY.pricing.map((p) => h("tr", null, h("th", { scope: "row" }, p.name), h("td", { class: "mono" }, p.price), h("td", null, p.detail)))))),
      notice("warn", null, LIBRARY.pricingNote)),
    section("Brand assets", h("ul", { class: "list" }, LIBRARY.brand.map((b) => h("li", null, h("div", { class: "grow" }, h("h3", null, b.name), h("p", null, b.detail)))))));
}

export function risks() {
  const order = { high: 0, medium: 1, low: 2 };
  const kind = { high: "bad", medium: "warn", low: "off" };
  return h("div", null,
    pageHead({ eyebrow: "Floor 11 · Risks & fixes", title: "Risks and fixes", lede: "Known problems, how bad each one is, and the fix." }),
    h("p", null, verifiedTag(RISKS_VERIFIED)),
    h("h2", { class: "sr-only" }, "Risks, most severe first"),
    h("ul", { class: "list section" }, [...RISKS].sort((a, b) => order[a.severity] - order[b.severity]).map((r) => h("li", { id: r.id },
      h("span", { class: `dot dot-${kind[r.severity]}`, "aria-hidden": "true" }),
      h("div", { class: "grow" }, h("h3", null, r.title), h("p", null, r.detail), h("p", null, h("strong", null, "Fix: "), r.fix)),
      h("span", { class: "status" }, `${r.severity[0].toUpperCase()}${r.severity.slice(1)}`)))));
}

export function people() {
  const word = { admin: "Command Center admin", team: "Command Center team member", none: "No Command Center access" };
  return h("div", null,
    pageHead({ eyebrow: "Building · People", title: "People", lede: "Who's who at Gleyde Technologies. The four people on the Command Center and the caller dashboard. Anything marked \"needs confirming\" is not settled. Any other caller uses the caller dashboard only and never sees this building." }),
    h("div", { class: "grid grid-3" }, PEOPLE.map((p) => h("article", { class: "card" },
      h("div", { class: "me" }, h("span", { class: "avatar", "aria-hidden": "true" }, p.initials), h("h2", { class: "card-label" }, p.name)),
      h("p", { class: "section small" }, p.role),
      h("p", null, status(p.access === "admin" ? "ok" : p.access === "team" ? "ok" : "off", word[p.access])),
      p.note ? h("p", { class: "small dim" }, p.note) : null))),
    section("How access works", h("ul", { class: "bullets" },
      h("li", null, "The Cloudflare Access policy for the Command Center is the allowlist. Emails are never written in the code."),
      h("li", null, "Admins are whoever is listed in the CALLER_ADMIN_EMAILS setting."),
      h("li", null, "Optional second lock: COMMAND_TEAM_EMAILS lists the team members allowed besides admins."),
      h("li", null, "Team members can't open admin pages: leads, settings, secrets status, admin log."))));
}
