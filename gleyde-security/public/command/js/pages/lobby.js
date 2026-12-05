/* Floor 1: Lobby. Company status at a glance, and the building itself. */
import { get } from "../api.js";
import { h, countUp, dot, pageHead, status, when, notice } from "../dom.js";
import { FLOORS } from "../floors.js";
import { SYSTEMS } from "../content/systems.js";
import { RISKS } from "../content/risks.js";
import { CHECKLIST } from "../content/checklist.js";
import { LIVE } from "../content/deploy.js";
import { OWNERS } from "../content/people.js";

const WORDS = { ok: "Healthy", warn: "Needs attention", bad: "Problem", off: "No data" };

/* One health level per floor, from live data where we have it, else the content files. */
export function floorHealth(data, checklistDone = null) {
  const sys = SYSTEMS.filter((s) => s.status !== "planned");
  const high = RISKS.filter((r) => r.severity === "high").length;
  const open = checklistDone === null ? CHECKLIST.length : CHECKLIST.length - checklistDone;
  const ci = data?.ci?.conclusion;
  return {
    lobby: data?.site ? (data.site.ok ? "ok" : "bad") : "off",
    ops: sys.some((s) => s.status === "off" || s.status === "partial") ? "warn" : "ok",
    signals: ci === "success" ? "ok" : ci === "failure" ? "bad" : "off",
    deploy: LIVE.behind ? "warn" : "ok",
    sales: data?.db ? "ok" : "off",
    lab: "ok",
    vault: "warn",
    library: "ok",
    tasks: !data?.db ? "off" : data.tasks?.overdue ? "warn" : "ok",
    checklist: open > 0 ? "warn" : "ok",
    risks: high > 0 ? "bad" : "ok",
  };
}

function windows(n, lit) {
  return h("span", { class: "windows", "aria-hidden": "true" }, Array.from({ length: n }, (_, i) => h("i", { class: i < lit ? "lit" : null })));
}

export function building(health, siteOk) {
  const litFor = { ok: 4, warn: 2, bad: 1, off: 0 };
  return h("figure", { class: "tower", "aria-labelledby": "tower-cap" },
    h("div", { class: "tower-sky" }, h("span", { id: "tower-cap" }, "Gleyde HQ · live"), status(siteOk ? "ok" : "bad", siteOk ? "gleyde.com up" : "gleyde.com down")),
    h("div", { class: "antenna", "aria-hidden": "true" }, h("span")),
    h("ol", { class: "storeys", reversed: true },
      [...FLOORS].reverse().map((f) => {
        const lv = health[f.id] || "off";
        return h("li", { class: "storey" }, h("a", { href: f.href, "aria-label": `Floor ${f.num}, ${f.name}: ${WORDS[lv]}` },
          h("span", { class: "floor-num", "aria-hidden": "true" }, String(f.num).padStart(2, "0")),
          h("span", null, f.name),
          h("span", { class: "status", "aria-hidden": "true" }, windows(4, litFor[lv]), dot(lv))));
      })),
    h("figcaption", { class: "ground" }, h("span", null, "Ground · Cloudflare Pages"), h("span", null, "gleyde-security")));
}

function card(label, ...body) {
  return h("article", { class: "card" }, h("p", { class: "card-label" }, label), ...body);
}

export async function render({ state }) {
  let data = null;
  let err = null;
  try {
    data = await get("lobby");
  } catch (e) {
    err = e;
  }
  let checklistDone = null;
  if (state.db) {
    try {
      checklistDone = (await get("checklist")).state.filter((s) => s.done).length;
    } catch {
      checklistDone = null;
    }
  }
  const health = floorHealth(data, checklistDone);
  const site = data?.site;
  const live = data?.deploy?.live;
  const ci = data?.ci;
  const highRisks = RISKS.filter((r) => r.severity === "high").length;
  const open = checklistDone === null ? CHECKLIST.length : CHECKLIST.length - checklistDone;
  const ownerName = (id) => OWNERS.find((o) => o.id === id)?.name || "Unassigned";
  const hour = new Date().getHours();
  const greet = hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";

  return h("div", null,
    pageHead({ eyebrow: "Floor 01 · Lobby", title: `${greet}, ${state.me.name}.`, lede: "Everything the company runs, at a glance. Green, amber and red dots are the only colour in the building: if you see one that isn't green, the floor tells you why." }),
    err ? notice("warn", "Live status unavailable.", err.message) : null,
    h("div", { class: "grid grid-4" },
      card(h("span", null, "gleyde.com"), h("div", { class: "metric" }, site ? (site.ok ? "Up" : "Down") : "—"),
        h("p", { class: "metric-sub" }, site ? status(site.ok ? "ok" : "bad", site.ok ? `HTTP ${site.status} · ${site.ms} ms` : `${site.error || `HTTP ${site.status}`}`) : "Not checked")),
      card("Live branch", h("div", { class: "metric mono" }, live?.commit || LIVE.commit),
        h("p", { class: "metric-sub" }, live ? `${live.branch || "?"} · ${when(live.at)}` : `${LIVE.branch} · ${LIVE.at}`),
        h("p", { class: "small dim" }, data?.deploy?.connected ? "Read from Cloudflare just now." : "Last verified by hand. Add COMMAND_CF_API_TOKEN for live data.")),
      card("CI · Gleyde Security", h("div", { class: "metric" }, ci ? (ci.conclusion || ci.status || "—") : "—"),
        h("p", { class: "metric-sub" }, ci ? status(ci.conclusion === "success" ? "ok" : ci.conclusion === "failure" ? "bad" : "warn", `${ci.branch} · ${ci.commit} · ${when(ci.at)}`) : status("off", data?.ciError ? "GitHub unavailable" : "No runs found"))),
      card("Open tasks", h("div", { class: "metric" }, data?.tasks ? countUp(data.tasks.open) : "—"),
        h("p", { class: "metric-sub" }, data?.tasks ? `${data.tasks.dueToday} due today · ${data.tasks.overdue} overdue · ${data.tasks.blocked} blocked` : "Database not connected"))),

    h("section", { class: "section hq", "aria-labelledby": "hq-title" },
      h("div", null, h("h2", { id: "hq-title", class: "sr-only" }, "The building"), building(health, Boolean(site?.ok))),
      h("div", { class: "grid" },
        h("div", { class: "grid grid-2" },
          card("Today's follow-ups",
            data?.followups?.length
              ? h("ul", { class: "bullets small" }, data.followups.map((f) => h("li", null, h("a", { href: `#/sales#client-${f.id}` }, f.business), ` · ${ownerName(f.owner)} · ${f.follow_up_on}`)))
              : h("p", { class: "muted small" }, data?.db ? "Nothing due. " : "Database not connected. "),
            data?.callerFollowups !== undefined && data?.callerFollowups !== null ? h("p", { class: "small dim" }, `Caller dashboard: ${data.callerFollowups} lead follow-ups due.`) : null),
          card("Who's online",
            data?.online?.length
              ? h("ul", { class: "chips" }, data.online.map((p) => h("li", null, h("span", { class: "dot dot-ok", "aria-hidden": "true" }), " ", p.name)))
              : h("p", { class: "muted small" }, data?.db ? "Just you." : "Needs the database."),
            h("p", { class: "small dim" }, "Anyone who opened the Command Center in the last 5 minutes."))),
        h("div", { class: "grid grid-2" },
          h("a", { class: "card", href: "#/risks" }, h("p", { class: "card-label" }, dot(highRisks ? "bad" : "ok"), "Risks"),
            h("div", { class: "metric" }, countUp(highRisks)), h("p", { class: "metric-sub" }, "high-severity risks open")),
          h("a", { class: "card", href: "#/checklist" }, h("p", { class: "card-label" }, dot(open ? "warn" : "ok"), "Launch checklist"),
            h("div", { class: "metric" }, countUp(CHECKLIST.length - open), h("span", { class: "dim" }, ` / ${CHECKLIST.length}`)),
            h("div", { class: "meter", role: "img", "aria-label": `${CHECKLIST.length - open} of ${CHECKLIST.length} done` }, meterFill((CHECKLIST.length - open) / CHECKLIST.length)))),
        notice("warn", "Production is behind.", `${LIVE.behind} See the Deploy floor for the safe order.`),
        notice("info", "Shield and Sentinel are not live.", "Never tell anyone monitoring is running."))));
}

function meterFill(frac) {
  const span = h("span");
  requestAnimationFrame(() => span.style.setProperty("width", `${Math.round(frac * 100)}%`));
  return span;
}
