/* Floor 1: Lobby. Company status at a glance, and the building itself. */
import { get } from "../api.js";
import { h, clear, countUp, dot, status, when, notice } from "../dom.js";
import { FLOORS } from "../floors.js";
import { SYSTEMS } from "../content/systems.js";
import { RISKS } from "../content/risks.js";
import { CHECKLIST, oldestOpen } from "../content/checklist.js";
import { LIVE, VERIFIED as DEPLOY_VERIFIED } from "../content/deploy.js";
import { OWNERS } from "../content/people.js";
import { parallax, ring } from "/assets/js/glass.js";

const WORDS = { ok: "Healthy", warn: "Needs attention", bad: "Problem", off: "No data" };

/* One health level per floor, from live data where we have it, else the content files. */
export function floorHealth(data) {
  const sys = SYSTEMS.filter((s) => s.status !== "planned");
  const high = RISKS.filter((r) => r.severity === "high").length;
  const open = setupOf(data).oldest?.open ?? 0;
  const ci = data?.ci?.conclusion;
  const site = data?.site?.state || (data?.site ? (data.site.ok ? "up" : "down") : null);
  return {
    lobby: site === "up" ? "ok" : site === "down" ? "bad" : site === "unreachable" ? "warn" : "off",
    ops: sys.some((s) => s.status !== "live") ? "warn" : "ok",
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

export function building(health, siteState, why = {}) {
  const litFor = { ok: 4, warn: 2, bad: 1, off: 0 };
  const sky = siteState === "up" ? status("ok", "gleyde.com up") : siteState === "down" ? status("bad", "gleyde.com down") : status("off", siteState === "unreachable" ? "gleyde.com: can't reach" : "gleyde.com: not checked");
  return h("figure", { class: "tower", "aria-labelledby": "tower-cap" },
    h("div", { class: "tower-sky" }, h("span", { id: "tower-cap" }, "Gleyde HQ · every floor"), sky),
    h("div", { class: "antenna", "aria-hidden": "true" }, h("span")),
    h("ol", { class: "storeys", reversed: true },
      [...FLOORS].reverse().map((f) => {
        const lv = health[f.id] || "off";
        return h("li", { class: `storey storey-${lv}` }, h("a", { href: f.href, "aria-label": `${f.name}, floor ${f.num}: ${WORDS[lv]}${why[f.id] ? `, ${why[f.id]}` : ""}` },
          h("span", { class: "floor-num", "aria-hidden": "true" }, String(f.num).padStart(2, "0")),
          h("span", { class: "storey-name" }, f.name, why[f.id] ? h("span", { class: "storey-why", "aria-hidden": "true" }, why[f.id]) : null),
          h("span", { class: "status", "aria-hidden": "true" }, windows(4, litFor[lv]), dot(lv))));
      })),
    h("figcaption", { class: "ground" }, h("span", null, "Ground · Cloudflare Pages"), h("span", null, "gleyde-security")));
}

/* Why each floor has its level, in a few words (shown beside the tower). */
export function floorWhy(data) {
  const sys = SYSTEMS.filter((s) => s.status !== "planned");
  const notLive = sys.filter((s) => s.status !== "live").length;
  const setup = setupOf(data);
  const ci = data?.ci;
  const site = data?.site?.state;
  return {
    lobby: site === "up" ? "Site up" : site === "down" ? "Site down" : site === "unreachable" ? "Can't reach" : "Not checked",
    ops: notLive ? `${notLive} not fully live` : "All live",
    signals: ci?.conclusion ? `CI ${ci.conclusion}` : data?.ciError ? "GitHub unreachable" : "No CI data",
    deploy: LIVE.behind ? "Production behind" : "Up to date",
    sales: data?.db ? "Pipeline on" : "Needs database",
    lab: "Scoring matches code",
    vault: "Drafts need attorney",
    library: "Current",
    tasks: !data?.db ? "Needs database" : data.tasks?.overdue ? `${data.tasks.overdue} overdue` : "On track",
    checklist: setup.oldest ? `${setup.oldest.open} steps left` : "All done",
    risks: `${RISKS.filter((r) => r.severity === "high").length} high`,
  };
}

/* Setup progress from the server, or (no data) every step open. */
function setupOf(data) {
  if (data?.setup) return data.setup;
  const o = oldestOpen(new Set());
  return { source: "list", total: CHECKLIST.filter((c) => !c.optional).length, oldest: o };
}

function card(label, ...body) {
  return h("article", { class: "card" }, h("p", { class: "card-label" }, label), ...body);
}

const SITE_WORDS = { up: "Up", down: "Down", unreachable: "Can't reach" };

/* The five live tiles. Every one has a "can't reach" or "not connected" state instead of an error. */
function tiles(data, err) {
  const site = data?.site;
  const siteState = site?.state || (site ? (site.ok ? "up" : "down") : null);
  const live = data?.deploy?.live;
  const ci = data?.ci;
  const setup = setupOf(data);
  const o = setup.oldest;
  const cfOn = data?.deploy?.connected;
  const cfErr = cfOn && !live;
  return [
    card("gleyde.com",
      h("div", { class: "metric" }, siteState ? SITE_WORDS[siteState] : "—"),
      h("p", { class: "metric-sub" }, !site ? status("off", err ? "Can't reach the Command Center API" : "Not checked")
        : siteState === "up" ? status("ok", `HTTP ${site.status} · ${site.ms} ms`)
          : siteState === "down" ? status("bad", `HTTP ${site.status}`)
            : status("warn", site.error === "timeout" ? "No answer in 4 s from here" : "Couldn't connect from here")),
      site?.checkedAt ? h("p", { class: "small dim" }, `Checked ${when(site.checkedAt)}`) : null),
    card("Live branch",
      h("div", { class: "metric mono" }, live?.commit || LIVE.commit),
      h("p", { class: "metric-sub" }, live ? (live.branch || "branch not reported") : LIVE.branch),
      h("p", { class: "small dim" }, live ? "Read from Cloudflare just now." : cfErr ? `Cloudflare can't be reached; showing what was read by hand on ${DEPLOY_VERIFIED}.` : `Read by hand on ${DEPLOY_VERIFIED}. Cloudflare status not connected (optional setup step).`)),
    card("Last deploy",
      h("div", { class: "metric metric-sm" }, live ? when(live.at) : LIVE.at.slice(0, 10)),
      h("p", { class: "metric-sub" }, live ? status(live.dirty ? "warn" : "ok", live.dirty ? "Uploaded with uncommitted changes" : (live.message || "Production")) : status("warn", "Direct upload, uncommitted changes")),
      h("p", { class: "small dim" }, live ? `${live.at}` : `${LIVE.at} · read by hand`)),
    card("CI · Gleyde Security",
      h("div", { class: "metric" }, ci ? (ci.conclusion || ci.status || "—") : "—"),
      h("p", { class: "metric-sub" }, ci ? status(ci.conclusion === "success" ? "ok" : ci.conclusion === "failure" ? "bad" : "warn", `${ci.branch} · ${ci.commit} · ${when(ci.at)}`)
        : status("off", data?.ciError ? "Can't reach GitHub right now" : err ? "Not checked" : "No runs found")),
      ci?.url ? h("p", { class: "small" }, h("a", { href: ci.url, rel: "noopener noreferrer" }, "Open the run →")) : null),
    h("a", { class: "card", href: o ? `#/checklist#${o.id}` : "#/checklist" },
      h("p", { class: "card-label" }, "Oldest setup step"),
      h("div", { class: "metric" }, o ? `${o.days} d` : "None"),
      h("p", { class: "metric-sub" }, o ? status(o.days > 7 ? "bad" : o.days > 2 ? "warn" : "ok", o.title) : status("ok", "Every required step is ticked")),
      h("p", { class: "small dim" }, o ? `${o.open} of ${setup.total} open · listed since ${o.since}${setup.source === "list" ? " · no ticks without the database" : ""}` : "")),
  ];
}

const REFRESH_MS = 2 * 60 * 1000;

export async function render({ state }) {
  let data = null;
  let err = null;
  try {
    data = await get("lobby");
  } catch (e) {
    err = e;
  }
  const health = floorHealth(data);
  const site = data?.site;
  const setup = setupOf(data);
  const open = setup.oldest?.open ?? 0;
  const ownerName = (id) => OWNERS.find((o) => o.id === id)?.name || "Unassigned";
  const hour = new Date().getHours();
  const greet = hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
  const highRisks = RISKS.filter((r) => r.severity === "high").length;

  const live = h("div", { class: "grid grid-5 live-tiles" }, tiles(data, err));
  const stamp = h("span", { class: "small dim", "aria-live": "polite" }, data ? `Updated ${new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}` : "");
  const refreshBtn = h("button", { class: "btn btn-ghost btn-sm", type: "button" }, "Refresh");
  const tower = h("div", null, building(health, site?.state || (site ? (site.ok ? "up" : "down") : null), floorWhy(data)));
  async function refresh(manual) {
    if (!live.isConnected) return stop();
    refreshBtn.disabled = true;
    try {
      data = await get("lobby");
      err = null;
    } catch (e) {
      err = e;
    }
    refreshBtn.disabled = false;
    if (!live.isConnected) return stop();
    clear(live).append(...tiles(data, err));
    clear(tower).append(building(floorHealth(data), data?.site?.state || null, floorWhy(data)));
    stamp.textContent = err ? `Couldn't refresh: ${err.message}` : manual ? `Updated just now` : `Updated ${new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`;
  }
  refreshBtn.addEventListener("click", () => refresh(true));
  // Auto-refresh while this page is open and visible; stops when you leave the Lobby.
  const timer = setInterval(() => {
    if (document.visibilityState === "visible") refresh(false);
  }, REFRESH_MS);
  function stop() {
    clearInterval(timer);
  }
  window.addEventListener("hashchange", stop, { once: true });

  const followupsDue = data?.db ? (data.followups?.length ?? 0) + (data.callerFollowups ?? 0) : null;
  const heroStat = (value, label) => h("div", { class: "g-stat" }, h("dt", null, label), h("dd", null, value === null ? "—" : countUp(value)));
  const hero = h("section", { class: "g-hero lobby-hero", "aria-labelledby": "page-title" },
    h("div", { class: "hero-top" },
      h("div", null,
        h("p", { class: "eyebrow" }, "Floor 01 · Lobby"),
        h("h1", { tabindex: "-1", id: "page-title" }, `${greet}, ${state.me.name}.`),
        h("p", { class: "lede" }, "Everything the company runs, at a glance. Green, amber and red appear only as small status dots: if one isn't green, the floor tells you why.")),
      h("div", { class: "page-actions" }, stamp, refreshBtn)),
    h("dl", { class: "g-hero-stats g-rise" },
      heroStat(followupsDue, "Follow-ups due today"),
      heroStat(data?.tasks ? data.tasks.open : null, data?.tasks ? `Open tasks · ${data.tasks.overdue} overdue` : "Open tasks"),
      heroStat(highRisks, "High-severity risks")),
    h("div", { class: "g-hero-actions" },
      h("a", { class: "btn btn-primary", href: "#/tasks" }, "Open today's tasks"),
      h("span", { class: "small dim" }, data?.db ? "Follow-ups include the caller dashboard's lead follow-ups." : "Follow-ups and tasks need the Command Center database.")));
  parallax(hero);

  const done = setup.total - open;
  const ringSvg = progressRing(done / setup.total, `${done} of ${setup.total} required steps done`);

  return h("div", { class: "lobby" },
    hero,
    err ? notice("warn", "Live status unavailable.", `${err.message} The tiles below show what was last read by hand.`) : null,
    h("section", { "aria-labelledby": "live-title" }, h("h2", { id: "live-title", class: "sr-only" }, "Live status"), live,
      h("p", { class: "small dim live-note" }, "Read server-side every 2 minutes at most, with a 4-second timeout. No token ever reaches this page.")),

    h("section", { class: "section hq", "aria-labelledby": "hq-title" },
      h("div", null, h("h2", { id: "hq-title", class: "sr-only" }, "Headquarters: every floor's health"), tower),
      h("div", { class: "grid" },
        h("div", { class: "grid grid-2" },
          card("Today's follow-ups",
            data?.followups?.length
              ? h("ul", { class: "bullets small" }, data.followups.map((f) => h("li", null, h("a", { href: `#/sales#client-${f.id}` }, f.business), ` · ${ownerName(f.owner)} · ${f.follow_up_on}`)))
              : h("p", { class: "muted small" }, data?.db ? "Nothing due today. Nice." : "Needs the Command Center database (Setup wizard, Databases)."),
            data?.callerFollowups !== undefined && data?.callerFollowups !== null ? h("p", { class: "small dim" }, `Caller dashboard: ${data.callerFollowups} lead follow-ups due.`) : null),
          card("Who's online",
            data?.online?.length
              ? h("ul", { class: "chips" }, data.online.map((p) => h("li", null, h("span", { class: "dot dot-ok", "aria-hidden": "true" }), " ", p.name)))
              : h("p", { class: "muted small" }, data?.db ? "Just you." : "Needs the database."),
            h("p", { class: "small dim" }, "Anyone who opened the Command Center in the last 5 minutes."))),
        h("a", { class: "card setup-card", href: "#/checklist" }, h("p", { class: "card-label" }, dot(open ? "warn" : "ok"), "Setup wizard"),
          h("div", { class: "g-meter" }, ringSvg,
            h("div", { class: "metric" }, countUp(done), h("span", { class: "dim" }, ` / ${setup.total}`))),
          h("div", { class: "meter", role: "img", "aria-label": `${done} of ${setup.total} required steps done` }, meterFill(done / setup.total))),
        notice("warn", "Production is behind.", `${LIVE.behind} See the Deploy floor for the safe order.`),
        notice("info", "Shield and Sentinel are not live.", "Never tell anyone monitoring is running."))));
}

/* Progress ring (shared glass component). Decorative: the meter beside it carries the label. */
function progressRing(frac, label) {
  const NS = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("class", "g-ring");
  svg.setAttribute("viewBox", "0 0 36 36");
  svg.setAttribute("aria-hidden", "true");
  svg.dataset.label = label;
  for (const cls of ["g-ring-track", "g-ring-bar"]) {
    const c = document.createElementNS(NS, "circle");
    c.setAttribute("class", cls);
    c.setAttribute("cx", "18");
    c.setAttribute("cy", "18");
    c.setAttribute("r", "15.9");
    if (cls === "g-ring-bar") c.setAttribute("pathLength", "100");
    svg.append(c);
  }
  ring(svg, Math.round(frac * 100));
  return svg;
}

function meterFill(frac) {
  const span = h("span");
  requestAnimationFrame(() => span.style.setProperty("width", `${Math.round(frac * 100)}%`));
  return span;
}
