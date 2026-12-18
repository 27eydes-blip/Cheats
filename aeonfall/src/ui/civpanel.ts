/**
 * City inspect panel: stats, resources, leader, wars, relations with coloured bars and a
 * "why" breakdown, pair history, and divine actions.
 */
import { synth } from "../audio/synth";
import { PEOPLES } from "../content/peoples";
import type { Game } from "../game";
import { calendar } from "../sim/calendar";
import {
  CityFlag, type CityInfo, type DivineAct, FACTOR_NAMES, REL_TIER_NAMES, RES_NAMES, type RelationInfo, TIER_NAMES,
} from "../sim/civ/types";
import { h, icon, toast } from "./dom";
import { govSection } from "./govpanel";

const FLAG_TEXT: [number, string][] = [
  [CityFlag.AtWar, "At war"], [CityFlag.Starving, "Starving"], [CityFlag.Flooded, "Flooded"], [CityFlag.Frozen, "Frozen in"],
  [CityFlag.Blessed, "Blessed"], [CityFlag.Cursed, "Cursed"], [CityFlag.Raided, "Recently raided"],
];

export function relColor(score: number): string {
  return score >= 60 ? "#5af06e" : score >= 20 ? "#9ad890" : score <= -60 ? "#ff3a3a" : score <= -20 ? "#f07a50" : "#b8b8c8";
}

function bar(v: number, min: number, max: number, color: string): HTMLElement {
  const f = (v - min) / (max - min);
  const el = h("div", { class: "bar" });
  const fill = h("div", { class: "fill" });
  if (min < 0) {
    // Centred bar for -100..100.
    const mid = -min / (max - min);
    fill.style.left = `${Math.min(mid, f) * 100}%`;
    fill.style.width = `${Math.abs(f - mid) * 100}%`;
    el.append(h("div", { class: "mid" }));
  } else {
    fill.style.width = `${Math.max(0, Math.min(1, f)) * 100}%`;
  }
  fill.style.background = color;
  el.append(fill);
  return el;
}

export class CityPanel {
  city = -1;
  private open = new Set<number>();
  private timer = 0;

  constructor(private readonly game: Game, private readonly el: HTMLElement, private readonly onPeople: (p: number) => void) {}

  async show(id: number) {
    this.city = id;
    this.el.classList.add("city");
    if (this.game.renderer) this.game.renderer.cities.selected = id;
    await this.refresh();
    clearInterval(this.timer);
    this.timer = window.setInterval(() => {
      if (this.city < 0 || this.el.style.display === "none") return;
      void this.refresh();
    }, 1500);
  }

  hide() {
    this.city = -1;
    this.el.classList.remove("city");
    clearInterval(this.timer);
    if (this.game.renderer) this.game.renderer.cities.selected = -1;
  }

  private async refresh() {
    const info = await this.game.cityInfo(this.city);
    if (!info) {
      this.el.replaceChildren(h("h3", {}, "Ruins"), h("p", { class: "muted" }, "Nothing remains of this city."));
      return;
    }
    const scroll = this.el.scrollTop;
    this.render(info);
    this.el.style.display = "block";
    this.el.scrollTop = scroll;
  }

  private act(act: DivineAct, a: number, b?: number) {
    synth.spawn();
    this.game.send({ c: "divine", act, a, b });
    toast({ gift: "Gifts sent", bless: "Blessed", curse: "Cursed", rumor: "A rumour is planted", marriage: "A marriage is arranged", incite: "War is incited", peace: "Peace is urged",
      inspire: "Reformers inspired", expose: "Corruption exposed", courts: "Courts strengthened", tempt: "A faction is tempted", avert: "Crisis averted", revolution: "Revolution incited" }[act], "gold");
    setTimeout(() => void this.refresh(), 250);
  }

  private render(c: CityInfo) {
    const P = PEOPLES[c.people];
    const R = PEOPLES[c.ruler];
    const row = (k: string, v: string | Node) => h("div", { class: "row" }, h("span", {}, k), typeof v === "string" ? h("span", {}, v) : v);
    const flags = FLAG_TEXT.filter(([f]) => c.flags & f).map(([, t]) => t);
    const head = h("div", { class: "city-head" },
      icon(`folk_${P.key}`, "icon"),
      h("div", {},
        h("h3", {}, c.name),
        h("div", { class: "muted small" }, `${TIER_NAMES[c.tier]} of the ${P.name}${c.ruler !== c.people ? `, ruled by the ${R.name}` : ""}`),
      ),
    );
    const peopleBtn = h("button", { class: "px-btn small", onclick: () => this.onPeople(c.people) }, `About the ${P.name}`);
    const divine = h("div", { class: "divine" },
      ...(["gift", "bless", "curse"] as const).map((a) => h("button", { class: "px-btn small", "data-act": a, onclick: () => this.act(a, c.id) }, a[0].toUpperCase() + a.slice(1))),
    );
    const resTable = h("table", { class: "res" },
      h("tr", {}, h("th", {}, ""), h("th", {}, "Stock"), h("th", {}, "/season")),
      ...RES_NAMES.map((n, r) => h("tr", {}, h("td", {}, n), h("td", {}, String(Math.round(c.res[r]))), h("td", {}, (c.prod[r] * 10).toFixed(1)))),
    );
    const year = calendar(c.founded).year;
    const parts: Node[] = [
      head,
      flags.length ? h("div", { class: "flags" }, ...flags.map((f) => h("span", { class: "flag" }, f))) : null,
      row("Population", `${c.pop} / ${c.maxPop}`),
      c.ruler === 5 ? row("Castaways", `${c.castaways} sheltered behind the walls`) : null,
      c.ruler === 5 ? row("The Watch", `${c.turretKills} intruders shot by the towers`) : null,
      row("Happiness", bar(c.happiness, 0, 1, c.happiness > 0.6 ? "#5af06e" : c.happiness > 0.4 ? "#f2c94c" : "#f05a3a")),
      row("Unrest", bar(c.unrest, 0, 1, "#f05a3a")),
      row("Army", `${c.army} · morale ${Math.round(c.morale * 100)}%`),
      row("Specialty", c.specialty),
      row("Needs", c.needs.length ? c.needs.join(", ") : "nothing"),
      row("Founded", `Year ${year}`),
      h("h4", {}, "Leader"),
      h("div", { class: "leader" }, `${c.leader.name}, ${c.leader.title} (age ${c.leader.age})`,
        h("div", { class: "muted small" }, `aggression ${pct(c.leader.aggression)} · generosity ${pct(c.leader.generosity)} · diplomacy ${pct(c.leader.diplomacy)}`)),
      ...(c.gov ? govSection(c.gov, c.id, (a, id) => this.act(a, id), () => void this.refresh()) : []),
      h("h4", {}, `Buildings ${c.buildings.built.length} / ${c.buildings.room}`),
      c.buildings.building
        ? row(`Building: ${c.buildings.building.name}`, bar(c.buildings.building.done, 0, 1, "#f2c94c"))
        : null,
      c.buildings.built.length
        ? h("div", { class: "buildings" }, ...c.buildings.built.map((b) => h("div", { class: "row small" }, h("span", {}, b.name), h("span", { class: "muted" }, b.does))))
        : h("div", { class: "muted small" }, "Nothing built yet: it saves timber and trade goods for its first project."),
      c.buildings.built.length >= c.buildings.room && c.tier < 8 ? h("div", { class: "muted small" }, "Out of room: it must grow to build more.") : null,
      h("h4", {}, "Stores"),
      resTable,
      h("h4", {}, "Divine actions"),
      divine,
    ].filter(Boolean) as Node[];
    if (c.wars.length) {
      parts.push(h("h4", {}, "Wars"), ...c.wars.map((w) => h("div", { class: "war" },
        `${w.attacker ? "Besieging" : "Besieged by"} ${w.name} — siege ${Math.round(w.siege * 100)}%, morale ${Math.round(w.morale * 100)}%`,
        h("div", { class: "muted small" }, `over ${w.reason}`))));
    }
    parts.push(h("h4", {}, "Relations"), h("div", { class: "muted small" }, "Tap a city to see why. Feud < −60 · rival < −20 · friendly > 20 · ally > 60"));
    for (const r of c.relations) parts.push(this.relRow(c, r));
    parts.push(h("div", { class: "buttons" }, peopleBtn));
    this.el.replaceChildren(...parts);
  }

  private relRow(c: CityInfo, r: RelationInfo): HTMLElement {
    const open = this.open.has(r.id);
    const head = h("button", {
      class: "rel-head", "data-city": r.id,
      onclick: () => {
        synth.click();
        if (open) this.open.delete(r.id);
        else this.open.add(r.id);
        void this.refresh();
      },
    },
    h("span", { class: "chip", style: `background:${PEOPLES[r.people].palette.banner[0]};border-color:${PEOPLES[r.people].palette.banner[1]}` }),
    h("span", { class: "rel-name" }, r.name),
    bar(r.score, -100, 100, relColor(r.score)),
    h("span", { class: "rel-tier", style: `color:${relColor(r.score)}` }, `${r.atWar ? "WAR · " : ""}${REL_TIER_NAMES[r.tier]} ${r.score > 0 ? "+" : ""}${r.score}`));
    const box = h("div", { class: `rel${open ? " open" : ""}` }, head);
    if (!open) return box;
    const table = h("table", { class: "why" },
      h("tr", {}, h("th", {}, "Why"), h("th", {}, `${c.name}→`), h("th", {}, `←${r.name}`)),
      ...FACTOR_NAMES.map((n, f) => {
        if (!r.toThem[f] && !r.fromThem[f]) return null;
        const cell = (v: number) => h("td", { style: `color:${v > 0 ? "#9ad890" : v < 0 ? "#f07a50" : "inherit"}` }, `${v > 0 ? "+" : ""}${v}`);
        return h("tr", {}, h("td", {}, n), cell(r.toThem[f]), cell(r.fromThem[f]));
      }),
    );
    box.append(
      table,
      ...r.reasons.map((t) => h("div", { class: "reason" }, `· ${t}`)),
      r.history.length ? h("div", { class: "hist" }, ...r.history.slice().reverse().map((e) => {
        const cal = calendar(e.tick);
        return h("div", {}, h("span", { class: "muted" }, `Y${cal.year} ${cal.seasonName.slice(0, 3)} `), e.text);
      })) : h("div", { class: "muted small" }, "No shared history yet."),
      h("div", { class: "divine" },
        ...([["rumor", "Plant rumour"], ["marriage", "Forge marriage"], ["incite", "Incite war"], ["peace", "Broker peace"]] as const).map(([a, label]) =>
          h("button", { class: "px-btn small", "data-act": a, onclick: () => this.act(a, c.id, r.id) }, label)),
      ),
    );
    return box;
  }
}

function pct(v: number): string {
  return `${Math.round(v * 100)}%`;
}
