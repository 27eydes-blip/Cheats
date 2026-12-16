/**
 * Government UI: the summary section in the city panel, the full government modal (constitution,
 * legitimacy "why", factions, policies, parties, movement watch, history), the election-night view,
 * and display-only party renaming (the simulation keeps its own names, so saves stay deterministic).
 */
import { synth } from "../audio/synth";
import repData from "../content/republic.json";
import { calendar } from "../sim/calendar";
import type { DivineAct, GovInfo } from "../sim/civ/types";
import { h, toast } from "./dom";
import { closeModal, modal } from "./modals";

// ---------------------------------------------------------------- party names (settings)
interface PartyLabel {
  name: string;
  short: string;
}
const NAMES_KEY = "aeonfall.partyNames";
const DEFAULTS: Record<string, PartyLabel> = Object.fromEntries(
  (repData.parties as { key: string; name: string; short: string }[]).map((p) => [p.key, { name: p.name, short: p.short }]),
);
const PARTY_COLORS: Record<string, string> = Object.fromEntries((repData.parties as { key: string; color: string }[]).map((p) => [p.key, p.color]));

let custom: Record<string, PartyLabel> = (() => {
  try {
    return JSON.parse(localStorage.getItem(NAMES_KEY) ?? "{}");
  } catch {
    return {};
  }
})();

export function partyLabel(key: string): PartyLabel {
  return { ...(DEFAULTS[key] ?? { name: key, short: key }), ...(custom[key] ?? {}) };
}
export function partyColor(key: string): string {
  return PARTY_COLORS[key] ?? "#8a8a9a";
}

/** Replace the built-in party names in any text with the player's chosen ones. */
export function relabel(text: string): string {
  for (const [k, d] of Object.entries(DEFAULTS)) {
    const c = custom[k];
    if (!c) continue;
    if (c.name && c.name !== d.name) text = text.split(d.name).join(c.name);
    if (c.short && c.short !== d.short) text = text.split(d.short).join(c.short);
  }
  return text;
}

export function showPartyNames(onDone?: () => void) {
  const rows = Object.entries(DEFAULTS).map(([k, d]) => {
    const cur = partyLabel(k);
    const name = h("input", { class: "px-input", value: cur.name, maxlength: 48, "aria-label": `${d.name} full name` });
    const short = h("input", { class: "px-input", value: cur.short, maxlength: 28, "aria-label": `${d.name} short name` });
    return { k, d, name, short, el: h("div", { class: "party-edit" }, h("span", { class: "chip", style: `background:${partyColor(k)}` }), h("div", {}, name, short)) };
  });
  modal(
    h("h2", {}, "Party names"),
    h("p", { class: "muted small" }, "Rename the parties of the Republic of the Dunes. Display only: the chronicle, panels and banners use your names."),
    ...rows.map((r) => r.el),
    h("div", { class: "buttons" },
      h("button", { class: "px-btn", onclick: () => { custom = {}; localStorage.removeItem(NAMES_KEY); synth.click(); closeModal(); toast("Party names reset"); onDone?.(); } }, "Reset"),
      h("button", {
        class: "px-btn primary",
        onclick: () => {
          custom = {};
          for (const r of rows) {
            const name = r.name.value.trim() || r.d.name;
            const short = r.short.value.trim() || r.d.short;
            if (name !== r.d.name || short !== r.d.short) custom[r.k] = { name, short };
          }
          localStorage.setItem(NAMES_KEY, JSON.stringify(custom));
          synth.click();
          closeModal();
          toast("Party names saved", "gold");
          onDone?.();
        },
      }, "Save"),
    ),
  );
}

// ---------------------------------------------------------------- small widgets
const pct = (v: number) => `${Math.round(v * 100)}%`;
const signed = (v: number) => `${v > 0 ? "+" : ""}${Math.round(v)}`;

function meter(v: number, max: number, color: string, label?: string): HTMLElement {
  const el = h("div", { class: "bar" });
  const fill = h("div", { class: "fill" });
  fill.style.width = `${Math.max(0, Math.min(1, v / max)) * 100}%`;
  fill.style.background = color;
  el.append(fill);
  if (label) el.title = label;
  return el;
}
const good = (v: number) => (v >= 66 ? "#5af06e" : v >= 40 ? "#f2c94c" : "#f05a3a");
const bad = (v: number) => (v >= 66 ? "#ff3a3a" : v >= 40 ? "#f09a3a" : "#7ac0e0");

function row(k: string, v: string | Node) {
  return h("div", { class: "row" }, h("span", {}, k), typeof v === "string" ? h("span", {}, v) : v);
}

function whyTable(title: string, parts: [string, number][]): HTMLElement {
  return h("table", { class: "why" },
    h("tr", {}, h("th", {}, title), h("th", {}, "")),
    ...parts.filter(([, v]) => Math.abs(v) >= 0.5).map(([k, v]) => h("tr", {}, h("td", {}, k), h("td", { style: `color:${v > 0 ? "#9ad890" : "#f07a50"}` }, signed(v)))),
  );
}

/** Instability and backsliding gauges: the early-warning UI. */
function gauges(g: GovInfo): HTMLElement {
  const box = h("div", { class: "gauges" },
    h("div", { class: "gauge" }, h("span", {}, "Instability"), meter(g.instability, 100, bad(g.instability)), h("b", { style: `color:${bad(g.instability)}` }, String(g.instability))),
  );
  if (g.democratic || g.type === "oneparty") {
    box.append(h("div", { class: "gauge", title: "Democratic Backsliding: courts, press, polarization, and any movement against the constitution" },
      h("span", {}, "Backsliding"), meter(g.backsliding, 100, bad(g.backsliding)), h("b", { style: `color:${bad(g.backsliding)}` }, String(g.backsliding))));
  }
  return box;
}

function movementBox(g: GovInfo): HTMLElement | null {
  const m = g.movement;
  if (!m) return null;
  const stage = ["", "fringe", "rising", "in office", "emergency rule", "consolidating"][m.stage];
  return h("div", { class: `movement stage${m.stage}` },
    h("div", { class: "mv-head" },
      h("span", { class: "flagchip", style: `background:linear-gradient(90deg, ${m.banner[0]} 50%, ${m.banner[1]} 50%)` }),
      h("b", {}, m.name), h("span", { class: "muted small" }, ` — ${stage}`)),
    h("div", { class: "small" }, `Led by ${m.leader}; marching under ${m.symbol}. They blame ${m.scapegoat}.`),
    row("Support", meter(m.support, 0.75, "#f05a3a")),
    row("Street militia", meter(m.militia, 0.75, "#a03030")),
    m.elitePact ? h("div", { class: "small warn" }, "The old elites invited them in, thinking they could control them.") : null,
    m.purged.length ? h("div", { class: "small warn" }, `Purged: ${m.purged.join(", ")}.`) : null,
  );
}

// ---------------------------------------------------------------- city panel section
export function govSection(g: GovInfo, cityId: number, act: (a: DivineAct, c: number) => void, refresh: () => void): Node[] {
  const out: Node[] = [h("h4", {}, "Government")];
  out.push(
    h("div", { class: "gov-head" },
      h("b", {}, relabel(g.name)),
      h("div", { class: "muted small" }, `${g.typeName}${g.civilWar ? " · CIVIL WAR" : ""}${g.cities.length > 1 ? ` · ${g.cities.length} ${g.republic ? "districts" : "cities"}` : ""}`)),
    row(g.leader.title, h("span", {}, g.leader.name, g.leader.party ? h("span", { class: "chip inline", style: `background:${g.leader.partyColor}`, title: relabel(g.leader.party) }) : null)),
    row("Legitimacy", h("span", { class: "gv" }, meter(g.legitimacy, 100, good(g.legitimacy)), h("b", {}, String(g.legitimacy)))),
    row("Stability", h("span", { class: "gv" }, meter(g.stability, 100, good(g.stability)), h("b", {}, String(g.stability)))),
    gauges(g),
  );
  const mv = movementBox(g);
  if (mv) out.push(mv);
  if (g.republic?.campaign) out.push(h("div", { class: "small gold" }, `Campaign season: election in Year ${g.nextElectionYear}.`));
  out.push(
    h("div", { class: "divine" },
      h("button", { class: "px-btn small", onclick: () => { synth.click(); showGovernment(g, cityId, act, refresh); } }, "Government…"),
      g.republic?.results.length ? h("button", { class: "px-btn small", onclick: () => { synth.click(); showElectionNight(g); } }, "Election night") : null,
    ),
    h("div", { class: "divine gov-acts" },
      ...GOV_ACT_LABELS.map(([a, label, tip]) => h("button", { class: "px-btn small", "data-act": a, title: tip, onclick: () => act(a, cityId) }, label)),
    ),
  );
  return out;
}

const GOV_ACT_LABELS: [DivineAct, string, string][] = [
  ["inspire", "Inspire reformers", "Strengthen scholars and the opposition; may bring reform to autocracies"],
  ["expose", "Expose corruption", "Cut corruption; costs the rulers legitimacy; may spark a scandal"],
  ["courts", "Strengthen courts", "Judges find courage: a check on power"],
  ["tempt", "Tempt a faction", "Turn the least loyal faction against the rulers"],
  ["avert", "Avert crisis", "A miracle ends the slump, famine and plague"],
  ["revolution", "Incite revolution", "Stir the commoners to rise"],
];

const SUCCESSION: Record<string, string> = {
  council: "the council chooses a successor", heir: "the eldest heir inherits", nobles: "the great houses elect the next ruler", priests: "the priests name the next prophet",
  generals: "the generals appoint one of their own", deputy: "the deputy steps up until the next election", struggle: "whoever wins the struggle for power",
};
const POWER: Record<string, string> = {
  council: "the council", ruler: "the ruler", nobles: "the nobility", guilds: "the guilds", priests: "the priesthood", army: "the army", assembly: "the citizens' assembly",
  executive: "the Steward", legislature: "the two chambers", courts: "the High Court", movement: "the Movement",
};

// ---------------------------------------------------------------- full government modal
export function showGovernment(g: GovInfo, cityId: number, act: (a: DivineAct, c: number) => void, refresh: () => void) {
  const T = (s: string) => relabel(s);
  const sec = (title: string, ...kids: (Node | null)[]) => h("section", { class: "gov-sec" }, h("h3", {}, title), ...kids.filter(Boolean) as Node[]);
  const term = g.termYears ? `${g.termYears}-year terms${g.termLimit ? `, at most ${g.termLimit}` : ", no limit"}` : "for life or until removed";
  const constitution = sec("Constitution",
    row("How leaders are chosen", g.chosen),
    row("Term", term),
    row("Succession", SUCCESSION[g.succession] ?? g.succession),
    row("Who holds power", g.power.map((k) => POWER[k] ?? k).join(", ")),
    row("Law", g.law),
    row("Checks & balances", g.checks),
    row("Courts / Press", `${pct(g.courts)} independent · ${pct(g.press)} free`),
    row("Foreign stance", g.stance),
  );
  const health = sec("Health of the state",
    gauges(g),
    h("div", { class: "two" }, whyTable(`Legitimacy ${g.legitimacy}`, g.legitParts), whyTable(`Stability ${g.stability}`, g.stabParts)),
    h("div", { class: "grid3 small" },
      ...([["Prosperity", g.prosperity], ["Crisis", g.crisis], ["Unemployment", g.unemployment], ["Corruption", g.corruption], ["Inequality", g.inequality], ["Polarization", g.polarization], ["Army loyalty", g.armyLoyalty], ["Opposition unity", g.oppUnity]] as [string, number][])
        .map(([k, v]) => h("div", {}, h("span", { class: "muted" }, k), " ", h("b", {}, pct(v)))),
    ),
    movementBox(g),
    g.reactions ? h("div", { class: "small warn" }, `When democracy fell: ${Object.entries(g.reactions).map(([k, v]) => `${pct(v)} ${k}`).join(" · ")}.`) : null,
    g.civilWar ? h("div", { class: "small warn" }, `Civil war: ${g.civilWar}.`) : null,
  );
  const factions = sec("Factions",
    h("table", { class: "factions" },
      h("tr", {}, h("th", {}, ""), h("th", {}, "Influence"), h("th", {}, "Loyalty"), h("th", {}, "Grievance"), h("th", {}, "Wealth")),
      ...g.factions.slice().sort((a, b) => b.influence - a.influence).map((f) => h("tr", {},
        h("td", {}, f.name),
        h("td", {}, meter(f.influence, 0.5, "#c8a8ff")), h("td", {}, meter(f.loyalty, 1, "#5af06e")), h("td", {}, meter(f.grievance, 1, "#f05a3a")), h("td", {}, meter(f.wealth, 1, "#f2c94c")))),
    ),
  );
  const POLICY_NAMES: Record<string, [string, string]> = {
    tax: ["Low taxes", "High taxes"], military: ["Small army", "Big army"], border: ["Open borders", "Closed borders"], rights: ["Few rights", "Broad rights"],
    religion: ["Secular", "State faith"], trade: ["Protection", "Free trade"], regulation: ["Light rules", "Heavy rules"], welfare: ["Self-reliance", "Welfare"], federal: ["Local power", "Central power"],
  };
  const policies = sec("Policies",
    ...Object.entries(g.policy).map(([k, v]) => h("div", { class: "policy" },
      h("span", { class: "muted small" }, POLICY_NAMES[k]?.[0] ?? k), meter(v, 1, "#8ab8ff"), h("span", { class: "muted small" }, POLICY_NAMES[k]?.[1] ?? "")),
    ),
  );
  const parties = g.parties.length ? sec("Parties",
    h("table", { class: "factions" },
      h("tr", {}, h("th", {}, ""), h("th", {}, "Support"), ...(g.republic ? [h("th", {}, g.republic.house), h("th", {}, g.republic.senate)] : [])),
      ...g.parties.map((p) => h("tr", {},
        h("td", {}, h("span", { class: "chip inline", style: `background:${p.color}` }), " ", g.republic ? partyLabel(p.key).name : p.name),
        h("td", {}, pct(p.share)),
        ...(g.republic ? [h("td", {}, String(p.house)), h("td", {}, String(p.senate))] : []))),
    ),
    g.republic ? h("button", { class: "px-btn small", onclick: () => showPartyNames(() => showGovernment(g, cityId, act, refresh)) }, "Rename parties…") : null,
  ) : null;
  let republic: HTMLElement | null = null;
  const R = g.republic;
  if (R) {
    const last = R.results.find((r) => r.kind === "general");
    republic = sec(`${T(g.name)}: the Republic`,
      row(R.head, `${g.leader.name} (${T(g.leader.party)}, ${g.leader.wing}) · term ${g.leader.terms} of ${g.termLimit}`),
      row("Vice Steward", R.vice),
      row("Next general election", `Year ${g.nextElectionYear}`),
      row("Voter anger at the party in power", meter(R.anger, 1, "#f05a3a")),
      h("div", { class: "small" }, h("b", {}, `Wings of the ${partyLabel("dunesrep").short}: `), R.wings.map(([k, v]) => `${k} ${pct(v)}`).join(" · ")),
      R.scandal ? h("div", { class: "small warn" }, `Scandal: ${T(R.scandal)}`) : null,
      R.campaign ? h("div", { class: "small gold" }, `Campaign (${R.campaign.phase}): ${R.campaign.candidates.map((c) => `${c.name} [${T(c.party)} · ${c.wing}${c.incumbent ? " · incumbent" : ""}${c.movement ? " · movement" : ""}]`).join("; ")}`) : null,
      last ? h("div", { class: "small" }, `Last general election, Year ${last.year}: ${last.winnerName} won (${T(partyLabel(last.winner).short)})${last.differs ? " — without the popular vote" : ""}.`) : null,
      h("details", {}, h("summary", {}, "Constitution, rights and amendments"),
        h("ol", { class: "small" }, ...R.articles.map((a) => h("li", {}, a))),
        h("div", { class: "small" }, h("b", {}, "Bill of Rights: "), R.rights.join(" · ")),
        R.amendments.length ? h("ol", { class: "small" }, ...R.amendments.map((a) => h("li", {}, a))) : h("div", { class: "muted small" }, "No amendments yet."),
      ),
      h("div", { class: "grid3 small" }, ...Object.entries(R.stats).map(([k, v]) => h("div", {}, h("span", { class: "muted" }, k), " ", h("b", {}, String(v))))),
      R.results.length ? h("button", { class: "px-btn small", onclick: () => showElectionNight(g) }, "Election night…") : null,
    );
    const districts = sec("Districts",
      ...g.cities.map((c) => row(c.name, h("span", {}, c.governor ? `Governor ${c.governor} ` : "governor vacant until the midterms ", c.partyColor ? h("span", { class: "chip inline", style: `background:${c.partyColor}`, title: T(c.party ?? "") }) : null))),
    );
    republic.append(districts);
  }
  const history = sec("History",
    g.history.length ? h("div", { class: "hist" }, ...g.history.slice(0, 40).map((e) => {
      const c = calendar(e.tick);
      return h("div", {}, h("span", { class: "muted" }, `Y${c.year} ${c.seasonName.slice(0, 3)} `), T(e.text));
    })) : h("div", { class: "muted small" }, "Nothing yet."),
  );
  const acts = sec("Divine actions",
    h("div", { class: "divine" }, ...GOV_ACT_LABELS.map(([a, label, tip]) => h("button", {
      class: "px-btn small", title: tip, onclick: () => { act(a, cityId); closeModal(); refresh(); },
    }, label))),
  );
  modal(h("h2", {}, T(g.name)), h("div", { class: "muted small center" }, `${g.typeName} · ${g.leader.title} ${g.leader.name}`),
    constitution, health, republic ?? h("span"), parties ?? h("span"), factions, policies, acts, history).classList.add("wide", "gov");
}

// ---------------------------------------------------------------- election night
export function showElectionNight(g: GovInfo, index = 0) {
  const R = g.republic;
  if (!R || !R.results.length) return;
  const list = R.results;
  const r = list[Math.min(index, list.length - 1)];
  const general = r.kind === "general";
  const stacked = (entries: [string, number][], unit: string) => {
    const total = entries.reduce((s, [, v]) => s + v, 0) || 1;
    const sorted = entries.slice().sort((a, b) => b[1] - a[1]);
    return h("div", { class: "stack" }, ...sorted.map(([k, v]) => {
      const seg = h("div", { class: "seg", style: `width:${(v / total) * 100}%;background:${partyColor(k === "independent" ? "freewells" : k)}`, title: `${partyLabel(k).short}: ${v} ${unit}` });
      if (v / total > 0.12) seg.textContent = `${unit === "votes" ? pct(v / total) : v}`;
      return seg;
    }));
  };
  const legend = (entries: [string, number][]) => h("div", { class: "legend small" }, ...entries.slice().sort((a, b) => b[1] - a[1]).map(([k]) =>
    h("span", {}, h("span", { class: "chip inline", style: `background:${partyColor(k === "independent" ? "freewells" : k)}` }), ` ${k === "independent" ? "Independent" : partyLabel(k).short}`)));
  const winnerColor = partyColor(r.winner === "independent" ? "freewells" : r.winner);
  const totalEv = r.electoral.reduce((s, [, v]) => s + v, 0);
  const box = modal(
    h("div", { class: "election-night" },
      h("div", { class: "en-title" }, general ? "ELECTION NIGHT" : "MIDTERMS", h("span", {}, ` · Year ${r.year}`)),
      h("div", { class: "en-banner", style: `background:${winnerColor}` },
        general ? `${r.winnerName} wins!` : `${relabel(partyLabel(r.winner).name)} holds the ${R.house}`,
        h("div", { class: "small" }, general ? `${relabel(partyLabel(r.winner).name)} · next ${R.head}` : "")),
      r.differs && general ? h("div", { class: "en-split" }, `Electoral college and popular vote disagree: ${partyLabel(r.popularWinner).short} won more votes.`) : null,
      general ? h("div", { class: "en-row" }, h("b", {}, `Electoral votes (${Math.floor(totalEv / 2) + 1} to win)`), stacked(r.electoral, "EV")) : null,
      h("div", { class: "en-row" }, h("b", {}, "Popular vote"), stacked(r.popular, "votes")),
      legend(r.popular),
      h("div", { class: "muted small" }, `Turnout ${pct(r.turnout)}`),
      h("div", { class: "en-map" }, ...r.byDistrict.map((d) => h("div", {
        class: "en-district", style: `background:${partyColor(d.winner === "independent" ? "freewells" : d.winner)}`,
      }, h("b", {}, d.name), h("span", {}, `${partyLabel(d.winner).short} ${pct(d.share)}`)))),
      h("div", { class: "buttons" },
        index + 1 < list.length ? h("button", { class: "px-btn small", onclick: () => showElectionNight(g, index + 1) }, "◀ Earlier") : null,
        index > 0 ? h("button", { class: "px-btn small", onclick: () => showElectionNight(g, index - 1) }, "Later ▶") : null,
      ),
    ),
  );
  box.classList.add("wide");
}
