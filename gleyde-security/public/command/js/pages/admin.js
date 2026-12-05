/* Admin-only pages: secrets status, settings, admin log, and the leads rollup.
   The server refuses these to team members (403); the browser also hides them. */
import { get } from "../api.js";
import { h, pageHead, section, status, notice, when, countUp, empty } from "../dom.js";
import { OUTCOME_LABELS } from "./labels.js";

export async function secrets() {
  const data = await get("admin/secrets");
  const systems = [...new Set(data.settings.map((s) => s.system))];
  const missing = data.settings.filter((s) => !s.set && !s.optional);
  return h("div", null,
    pageHead({ eyebrow: "Admin · Secrets status", title: "Secrets status", lede: "Whether each setting is present in this deployment: yes or no. Values are never shown, stored or sent to your browser." }),
    data.access.problems.length ? notice("bad", "Sign-in settings are incomplete.", data.access.problems.join(", ")) : null,
    data.devOnlySet.length ? notice("bad", "A development-only setting is set here.", `${data.devOnlySet.join(", ")} must never be set in production. Remove it.`) : null,
    missing.length ? notice("warn", `${missing.length} required setting(s) not set.`, missing.map((m) => m.name).join(", ")) : notice("info", "Every required setting is present.", ""),
    systems.map((sys) => section(sys, h("div", { class: "table-wrap" }, h("table", null,
      h("thead", null, h("tr", null, h("th", { scope: "col" }, "Name"), h("th", { scope: "col" }, "Type"), h("th", { scope: "col" }, "Set?"))),
      h("tbody", null, data.settings.filter((s) => s.system === sys).map((s) => h("tr", null,
        h("th", { scope: "row", class: "mono" }, s.name, s.optional ? h("span", { class: "dim" }, " (optional)") : null),
        h("td", { class: "mono dim" }, s.kind),
        h("td", null, status(s.set ? "ok" : s.optional ? "off" : "bad", s.set ? "Yes" : "No"))))))))),
    section("Change a secret",
      h("ul", { class: "bullets" },
        h("li", null, "Cloudflare → Workers & Pages → gleyde-security → Settings → Variables and Secrets. ", h("a", { href: "https://dash.cloudflare.com/", rel: "noopener noreferrer" }, "Open Cloudflare →")),
        h("li", null, "GitHub repo secrets (deploy workflow): Cheats → Settings → Secrets and variables → Actions. ", h("a", { href: "https://github.com/27eydes-blip/Cheats/settings/secrets/actions", rel: "noopener noreferrer" }, "Open GitHub →")),
        h("li", null, "Settings apply to new deployments only: redeploy after a change."),
        h("li", null, "Never paste a secret into chat, email, a task note or this site."))));
}

export async function settings() {
  const data = await get("admin/secrets");
  return h("div", null,
    pageHead({ eyebrow: "Admin · Settings", title: "Settings", lede: "Who gets in and who is an admin. These live in Cloudflare, not in the code, so you change them there." }),
    h("div", { class: "grid grid-3" },
      h("div", { class: "card" }, h("p", { class: "card-label" }, "Admins"), h("div", { class: "metric" }, countUp(data.access.admins)), h("p", { class: "metric-sub" }, "in CALLER_ADMIN_EMAILS")),
      h("div", { class: "card" }, h("p", { class: "card-label" }, "Team lock"), h("div", { class: "metric" }, data.access.teamLock ? "On" : "Off"),
        h("p", { class: "metric-sub" }, data.access.teamLock ? `${data.access.teamListed} in COMMAND_TEAM_EMAILS` : "Anyone the Access policy lets in is a team member")),
      h("div", { class: "card" }, h("p", { class: "card-label" }, "Sign-in"), h("p", null, status(data.access.problems.length ? "bad" : "ok", data.access.problems.length ? "Incomplete" : "Configured")))),
    section("Edit the admin list",
      h("ol", { class: "steps" },
        h("li", null, "Cloudflare → Workers & Pages → gleyde-security → Settings → Variables and Secrets → Production."),
        h("li", null, "Edit CALLER_ADMIN_EMAILS: comma-separated emails. It also controls the caller dashboard's admins."),
        h("li", null, "Make sure the same people are in the Command Center Access policy (Zero Trust → Access → Applications → Gleyde Command Center → Policies)."),
        h("li", null, "Redeploy. The change applies to new deployments."))),
    section("Add or remove a team member",
      h("ol", { class: "steps" },
        h("li", null, "Add or remove their email in the Access policy for the Command Center."),
        h("li", null, "If the team lock is on, also edit COMMAND_TEAM_EMAILS, then redeploy."),
        h("li", null, "To end someone's session now: Zero Trust → My Team → Users → Revoke session."),
        h("li", null, "Only the four team members belong here. Any other caller uses the caller dashboard only."))));
}

export async function log({ anchor }) {
  const data = await get("admin/log");
  return h("div", null,
    pageHead({ eyebrow: "Admin · Admin log", title: "Admin log", lede: "Every change and every refused attempt, under the signed-in person's own email. Newest first, last 100." }),
    data.log.length ? h("div", { class: "table-wrap" }, h("table", null,
      h("thead", null, h("tr", null, ["When", "Who", "Role", "Action", "Target", "Detail"].map((c) => h("th", { scope: "col" }, c)))),
      h("tbody", null, data.log.map((r) => h("tr", null,
        h("td", { class: "mono" }, when(r.at)), h("td", null, r.actor_email), h("td", { class: "mono" }, r.actor_role),
        h("th", { scope: "row", class: "mono" }, r.action), h("td", { class: "mono" }, r.target || "—"), h("td", null, r.detail || "—")))))) : empty("Nothing logged yet.", "Every change, and every refused attempt, will appear here under the person's own sign-in."));
}

export async function leads() {
  const data = await get("admin/leads");
  if (!data.connected) {
    return h("div", null, pageHead({ eyebrow: "Admin · Leads & calls", title: "Leads and calls", lede: "A read-only rollup of the caller dashboard." }),
      notice("warn", "The caller database isn't connected.", "Set up gleyde-caller and the CALLER_DB binding (Setup wizard, Databases)."));
  }
  return h("div", null,
    pageHead({ eyebrow: "Admin · Leads & calls", title: "Leads and calls", lede: "A read-only rollup of the caller dashboard. No phone numbers or caller emails are shown here. Viewing is logged." }),
    h("div", { class: "grid grid-3" },
      h("div", { class: "card" }, h("p", { class: "card-label" }, "Calls today"), h("div", { class: "metric" }, countUp(data.calls.today))),
      h("div", { class: "card" }, h("p", { class: "card-label" }, "Calls, last 7 days"), h("div", { class: "metric" }, countUp(data.calls.week))),
      h("div", { class: "card" }, h("p", { class: "card-label" }, "Follow-ups due"), h("div", { class: "metric" }, countUp(data.followupsDue)))),
    section("Open leads by outcome", h("ul", { class: "chips" }, data.byOutcome.map((o) => h("li", null, `${OUTCOME_LABELS[o.outcome] || o.outcome}: ${o.n}`)))),
    section("Recently updated", data.recent.length ? h("div", { class: "table-wrap" }, h("table", null,
      h("thead", null, h("tr", null, ["Business", "Website", "Outcome", "Caller", "Follow up", "Updated"].map((c) => h("th", { scope: "col" }, c)))),
      h("tbody", null, data.recent.map((l) => h("tr", null, h("th", { scope: "row" }, l.business), h("td", { class: "mono" }, l.website || "—"),
        h("td", null, OUTCOME_LABELS[l.outcome] || l.outcome), h("td", null, l.caller), h("td", { class: "mono" }, l.follow_up_on || "—"), h("td", null, when(l.updated_at))))))) : h("p", { class: "muted" }, "No leads yet.")),
    h("p", { class: "section" }, h("a", { href: "/caller/" }, "Open the caller dashboard →")));
}
