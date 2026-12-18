import { ERA_NAMES } from "../content/eras";
import { JET_NAMES } from "../render/warart";
import { synth } from "../audio/synth";
import { PEOPLES, VORSK_STATE } from "../content/peoples";
import type { Game } from "../game";
import type { RankRow } from "../sim/civ/types";
import { h } from "./dom";

/** Short numbers for a narrow panel: 950, 1.2k, 34k. */
function short(n: number): string {
  if (n < 1000) return String(Math.round(n));
  if (n < 10_000) return `${(n / 1000).toFixed(1)}k`;
  return `${Math.round(n / 1000)}k`;
}

/** "Republic of the Dunes" → "Dunes": the part that tells countries apart in a narrow column. */
/** Era badges: steam, engines, jets. */
const ERA_MARK = ["", "⚙", "✈", "★"];

function shortName(name: string): string {
  if (name === VORSK_STATE) return "PLA of the North";
  const m = name.match(/ of (?:the )?(.+)$/);
  return m ? m[1] : name;
}

const MEDALS = ["#f2c94c", "#c8c8d8", "#c8814a"];
const BONUS = [15, 10, 9];

/**
 * World rankings on the left: countries ordered by a blend of GDP, population and
 * military. The top three earn extra births every three minutes (see Civ.rankBonus).
 * Tap the header to fold it; tap a country to fly there.
 */
export class RankingsPanel {
  readonly el: HTMLElement;
  private readonly body: HTMLElement;
  private readonly foot: HTMLElement;
  private open = true;
  private sig = "";

  constructor(private readonly game: Game, private readonly goTo: (x: number, y: number) => void) {
    if (window.innerWidth < 560) this.open = false;
    this.body = h("div", { class: "ranks-body" });
    this.foot = h("div", { class: "ranks-foot" });
    const head = h("button", {
      class: "ranks-head", "aria-label": "World rankings",
      onclick: () => {
        synth.click();
        this.setOpen(!this.open);
      },
    }, h("span", {}, "🏆 Nations"), h("span", { class: "ranks-caret" }, ""));
    this.el = h("div", { class: "ranks px-panel" }, head, this.body, this.foot);
    this.setOpen(this.open);
    game.onChange(() => this.sync());
    this.sync();
  }

  get isOpen(): boolean {
    return this.open;
  }

  setOpen(v: boolean): void {
    this.open = v;
    this.el.classList.toggle("closed", !v);
    (this.el.querySelector(".ranks-caret") as HTMLElement).textContent = v ? "▾" : "▸";
    this.sig = "";
    this.sync();
  }

  private sync(): void {
    const rows: RankRow[] = this.game.civ?.rankings ?? [];
    const show = rows.slice(0, this.open ? 8 : 3);
    const sig = `${this.open}|${show.map((r) => `${r.key}:${r.name}:${r.gdp}:${r.pop}:${r.army}:${r.era ?? 0}:${r.great ? 1 : 0}`).join("|")}`;
    if (sig === this.sig) return;
    this.sig = sig;
    const colorOf = this.game.renderer?.territory.colorOf;
    this.body.replaceChildren();
    if (!show.length) {
      this.body.append(h("div", { class: "ranks-empty" }, "No nations yet. Place settlers."));
      this.foot.textContent = "";
      return;
    }
    // Column labels, folded or not: the folded panel shows population only (labelled, so a
    // swing in output is never mistaken for people dying).
    {
      this.body.append(h("div", { class: "ranks-row ranks-cols" },
        h("span", {}, "#"), h("span", {}, ""), h("span", { class: "nm" }, "Country"),
        h("span", { title: "GDP: yearly output" }, "GDP"), h("span", { title: "Population" }, this.open ? "Pop" : "People"), h("span", { title: "Military" }, "Mil")));
    }
    for (const r of show) {
      const i = r.rank - 1;
      const chip = h("span", { class: "chip" });
      chip.style.background = colorOf?.get(r.key) ?? PEOPLES[r.people]?.palette.banner[0] ?? "#888";
      const num = h("span", { class: "rk" }, String(r.rank));
      if (i < 3) num.style.color = MEDALS[i];
      const row = h("button", {
        class: `ranks-row${i < 3 ? " top" : ""}`,
        title: `${r.name} (${PEOPLES[r.people]?.name ?? ""}) — GDP ${r.gdp}/yr, ${r.pop} people, military ${r.army} (soldiers ${r.soldiers ?? 0}, navy ${r.navy ?? 0}, air force ${r.air ?? 0}, armour ${r.armor ?? 0}) in the ${ERA_NAMES[r.era ?? 0]}${(r.era ?? 0) >= 3 && JET_NAMES[r.people] ? `, flying ${JET_NAMES[r.people]} jets` : ""}${r.great ? ", a great power" : ""}, ${r.cities.length} ${r.cities.length === 1 ? "town" : "towns"}${i < 3 ? ` · +${BONUS[i]} births every 3 min` : ""}`,
        onclick: () => {
          const c = this.game.civ?.cities.find((q) => q.id === r.cities[0]);
          if (!c) return;
          synth.click();
          this.goTo(c.x, c.y);
        },
      }, num, chip, h("span", { class: "nm" },
          r.great ? h("span", { class: "great", title: "Great power: huge navy and air force" }, "\u2605") : null,
          shortName(r.name), (r.era ?? 0) > 0 ? h("span", { class: "era", title: ERA_NAMES[r.era] }, ERA_MARK[r.era]) : null),
        h("span", {}, short(r.gdp)), h("span", {}, short(r.pop)), h("span", {}, short(r.army)));
      this.body.append(row);
    }
    this.foot.textContent = this.open ? "Top 3 get +15 / +10 / +9 births every 3 min" : "";
    // Toasts drop below the panel so they never cover it.
    requestAnimationFrame(() => document.documentElement.style.setProperty("--ranks-h", `${this.el.offsetHeight + 6}px`));
  }
}
