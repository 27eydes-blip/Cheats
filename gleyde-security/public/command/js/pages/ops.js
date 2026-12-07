/* Floor 2: Operations. The systems map, one page per system, and the runbooks. All static. */
import { h, countUp, pageHead, section, status, notice } from "../dom.js";
import { SYSTEMS, STATUS_LABEL, STATUS_KIND } from "../content/systems.js";
import { RESULTS, VERIFIED_ON } from "../content/verification.js";
import { RUNBOOKS, STALE_DAYS, ageDays, isStale } from "../content/runbooks.js";

const KIND = STATUS_KIND;

export function verifiedTag(date) {
  const stale = isStale(date);
  return h("span", { class: `verified${stale ? " stale" : ""}` },
    h("span", { class: `dot ${stale ? "dot-warn" : "dot-ok"}`, "aria-hidden": "true" }),
    stale ? `Last verified ${date} · over ${STALE_DAYS} days old, re-check it` : `Last verified ${date}`);
}

/* "Verified against code on <date>": the recorded result of scripts/verify-claims.mjs. */
export function codeStamp(id) {
  const r = RESULTS[id];
  if (!r) return h("span", { class: "verified stale" }, h("span", { class: "dot dot-warn", "aria-hidden": "true" }), "Not checked against code yet · needs confirming");
  const bad = r.failed.length;
  return h("span", { class: `verified${bad ? " stale" : ""}` },
    h("span", { class: `dot ${bad ? "dot-bad" : "dot-ok"}`, "aria-hidden": "true" }),
    bad ? `${bad} claim(s) no longer match the code (checked ${VERIFIED_ON})` : `Verified against code on ${VERIFIED_ON} · ${r.passed.length} checks`);
}

function systemCard(s, level = "h3") {
  return h("a", { class: "card", href: `#/ops/${s.id}` },
    h("p", { class: "card-label" }, status(KIND[s.status], STATUS_LABEL[s.status])),
    h(level, { class: "card-title" }, s.name),
    h("p", { class: "small muted" }, s.what),
    h("p", { class: "card-foot" }, codeStamp(s.id)));
}

export function list() {
  const running = SYSTEMS.filter((s) => ["live", "partial", "locked"].includes(s.status));
  const notLive = SYSTEMS.filter((s) => ["built", "off"].includes(s.status));
  const planned = SYSTEMS.filter((s) => s.status === "planned");
  const stale = RUNBOOKS.filter((r) => isStale(r.lastVerified));
  const stat = (n, label) => h("div", { class: "g-stat" }, h("dt", null, label), h("dd", null, countUp(n)));
  return h("div", { class: "ops-floor" },
    pageHead({ eyebrow: "Floor 02 · Operations", title: "Systems map", lede: "Every system the company runs: what it does, how it works, where the code lives, what settings it needs (names only), how to check it, and how to fix it." }),
    h("section", { class: "g-card ops-summary", "aria-label": "Systems at a glance" },
      h("dl", { class: "g-hero-stats g-rise" },
        stat(running.length, "Running in production"),
        stat(notLive.length, "Built, not live yet"),
        stat(planned.length, "Planned, not built"),
        stat(RUNBOOKS.length - stale.length, `Runbooks up to date (of ${RUNBOOKS.length})`))),
    stale.length ? notice("warn", `${stale.length} runbook(s) are over ${STALE_DAYS} days old.`, "Re-check them against the real systems and update their dates.") : null,
    section("Running in production", h("div", { class: "grid grid-3" }, running.map((s) => systemCard(s)))),
    section("Built, not live yet", h("p", { class: "muted small" }, "The code exists and is tested, but it is not running for anyone yet."),
      h("div", { class: "grid grid-3" }, notLive.map((s) => systemCard(s)))),
    section("How to fix", h("ul", { class: "list" }, RUNBOOKS.map((r) => h("li", { id: `rb-${r.id}` },
      h("span", { class: `dot ${isStale(r.lastVerified) ? "dot-warn" : "dot-ok"}`, "aria-hidden": "true" }),
      h("div", { class: "grow" }, h("h3", null, h("a", { href: `#/runbook/${r.id}` }, r.title)), h("p", null, r.symptoms[0])),
      verifiedTag(r.lastVerified))))),
    section("Planned, not built",
      h("p", { class: "muted small" }, "These do not exist yet, and nobody should say they do."),
      h("div", { class: "grid grid-2" }, planned.map((s) => systemCard(s, "h3")))));
}

export function detail(id) {
  const s = SYSTEMS.find((x) => x.id === id);
  if (!s) return null;
  const books = RUNBOOKS.filter((r) => s.runbooks.includes(r.id));
  return h("div", null,
    pageHead({ eyebrow: "Floor 02 · Operations", title: s.name, lede: s.what }),
    h("div", { class: "grid grid-2" },
      h("div", { class: "card" }, h("p", { class: "card-label" }, "Status"), h("p", null, status(KIND[s.status], STATUS_LABEL[s.status])), h("p", { class: "small muted" }, s.statusNote)),
      h("div", { class: "card" }, h("p", { class: "card-label" }, "Freshness"), h("p", null, codeStamp(s.id)), h("p", null, verifiedTag(s.lastVerified)), h("p", { class: "small dim" }, "Code checks: node scripts/verify-claims.mjs. Production facts were read from Cloudflare (read-only) on the date shown in the status."))),
    RESULTS[s.id]?.failed.length ? notice("bad", "Some claims on this page no longer match the code.", RESULTS[s.id].failed.join(" · ")) : null,
    section("How it works",
      h("ol", { class: "flow", "aria-label": "Diagram: how a request flows" }, s.diagram.map((n) => h("li", null, h("span", { class: "node" }, n)))),
      h("ul", { class: "bullets", }, s.how.map((p) => h("li", null, p)))),
    h("div", { class: "grid grid-2 section" },
      h("div", { class: "card" }, h("h2", { class: "card-label" }, "Where the code lives"), h("ul", { class: "chips" }, s.code.map((c) => h("li", null, c)))),
      h("div", { class: "card" }, h("h2", { class: "card-label" }, "Settings and secrets (names only)"),
        s.settings.length ? h("ul", { class: "chips" }, s.settings.map((c) => h("li", null, c))) : h("p", { class: "small muted" }, "None."),
        h("p", { class: "small dim" }, "Values live in Cloudflare (Pages → Settings → Variables and Secrets). Never here."))),
    s.evidence?.length ? section("Proven from the code", h("ul", { class: "list" }, s.evidence.map((e) => {
      const failed = RESULTS[s.id]?.failed.some((f) => f.startsWith(e.claim));
      const skipped = RESULTS[s.id]?.skipped.some((f) => f.startsWith(e.claim));
      return h("li", null,
        h("span", { class: `dot ${failed ? "dot-bad" : skipped ? "dot-warn" : "dot-ok"}`, "aria-hidden": "true" }),
        h("div", { class: "grow" }, h("p", { class: "strong-line" }, e.claim), h("p", { class: "mono" }, `${e.ref ? `${e.ref}: ` : ""}${e.file}`)),
        h("span", { class: "small dim" }, failed ? "No longer matches" : skipped ? "Not checked here" : e.not ? "Confirmed absent" : "Matches"));
    }))) : null,
    section("How to check it's healthy", h("ol", { class: "steps" }, s.health.map((x) => h("li", null, x)))),
    books.length ? section("How to fix", h("ul", { class: "list" }, books.map((r) => h("li", null,
      h("div", { class: "grow" }, h("h3", null, h("a", { href: `#/runbook/${r.id}` }, r.title))), verifiedTag(r.lastVerified))))) : null,
    s.confirm.length ? section("Needs confirming", ...s.confirm.map((c) => notice("warn", null, c))) : null);
}

export function runbook(id) {
  const r = RUNBOOKS.find((x) => x.id === id);
  if (!r) return null;
  const sys = SYSTEMS.find((s) => s.id === r.system);
  const age = ageDays(r.lastVerified);
  return h("div", null,
    pageHead({ eyebrow: `Runbook · ${sys ? sys.name : "General"}`, title: r.title }),
    isStale(r.lastVerified) ? notice("warn", `Verified ${age} days ago.`, `Runbooks older than ${STALE_DAYS} days may be out of date. Check each step against the real system, then update lastVerified in content/runbooks.js.`) : null,
    h("p", null, verifiedTag(r.lastVerified)),
    section("You'll see", h("ul", { class: "bullets" }, r.symptoms.map((x) => h("li", null, x)))),
    section("Do this", h("ol", { class: "steps" }, r.steps.map((x) => h("li", null, x)))),
    h("div", { class: "grid grid-2 section" },
      h("div", { class: "card" }, h("h2", { class: "card-label" }, "Fixed when"), h("p", null, r.verify)),
      h("div", { class: "card" }, h("h2", { class: "card-label" }, "Still stuck"), h("p", null, r.escalate), h("p", null, h("a", { href: "/command/break-glass" }, "Break glass →")))),
    sys ? h("p", { class: "section" }, h("a", { href: `#/ops/${sys.id}` }, `← ${sys.name}`)) : null);
}
