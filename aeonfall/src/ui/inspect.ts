import { PEOPLES } from "../content/peoples";
import { SPECIES } from "../content/species";
import type { Game } from "../game";
import { NODE_NAMES } from "../sim/civ/land";
import { FEATURE_NAMES, Feature, GROUND_NAMES, SEA_LEVEL } from "../sim/constants";
import { COVER_NAMES } from "../sim/seasons";
import { CityPanel } from "./civpanel";
import { h, icon } from "./dom";
import { animalFacts, classBadge } from "./peoples";
import { ANIMAL } from "../content/animals";
import { synth } from "../audio/synth";
import { partyLabel } from "./govpanel";

const GROUP_LABEL: Record<string, string> = { herd: "Herd", pack: "Pack", flock: "Flock", school: "School", swarm: "Swarm" };
const RIVER_NAMES = ["", "Stream", "River", "Great river", "Lake"];
const ROLE_NAMES = ["", "Citizen", "Settler", "Soldier", "Raider", "Caravan", "Ship"];

/** Divine Eye panel: a city (if one is near), else what's on a tile and any creature there. */
export class InspectPanel {
  readonly el = h("div", { class: "inspect px-panel", style: "display:none" });
  readonly city: CityPanel;

  constructor(private readonly game: Game, onPeople: (p: number) => void) {
    this.city = new CityPanel(game, this.el, onPeople);
    game.onChange(() => {
      if (game.activePower?.id !== "inspect" && this.el.style.display !== "none") {
        this.el.style.display = "none";
        this.city.hide();
      }
    });
  }

  show(tx: number, ty: number) {
    const r = this.game.renderer;
    if (!r) return;
    const cityId = this.game.cityNear(tx, ty, 5);
    if (cityId >= 0) {
      void this.city.show(cityId);
      return;
    }
    this.city.hide();
    const p = r.painter;
    const x = Math.floor(tx);
    const y = Math.floor(ty);
    if (x < 0 || y < 0 || x >= p.w || y >= p.h) return;
    const i = y * p.w + x;
    const elev = Math.round((p.height[i] - SEA_LEVEL) * 4000);
    const ent = this.game.nearestEntity(tx, ty, 1.5);
    const row = (k: string, v: string) => h("div", { class: "row" }, h("span", {}, k), h("span", {}, v));
    const parts: Node[] = [
      h("h3", {}, GROUND_NAMES[p.ground[i]]),
      row("Tile", `${x}, ${y}`),
      row(elev >= 0 ? "Elevation" : "Depth", `${Math.abs(elev)} m`),
    ];
    if (p.river[i]) parts.push(row("Water", RIVER_NAMES[p.river[i]]));
    if (p.cover[i]) parts.push(row("Season", COVER_NAMES[p.cover[i]]));
    if (p.feature[i]) parts.push(row("Feature", FEATURE_NAMES[p.feature[i]]));
    if (p.road[i]) parts.push(row("Road", p.road[i] === 2 ? "Bridge" : "Road"));
    const node = nodeFor(p.feature[i], p.ground[i], p.river[i]);
    if (node) parts.push(row("Resource", node));
    if (ent) {
      const sp = SPECIES[ent.species];
      if (sp.kind === "folk" && sp.people !== undefined) {
        const P = PEOPLES[sp.people];
        const box = h("div", {});
        parts.push(h("h3", { style: "margin-top:10px" }, icon(`folk_${P.key}`, "icon big"), ` ${P.name}`), row("Doing", ROLE_NAMES[ent.role] ?? ""), box, h("div", { class: "lore" }, P.lore));
        // Home city and (in the Republic of the Dunes) party affiliation come from the simulation.
        void this.game.entityInfo(ent.x, ent.y, 0.6).then((info) => {
          if (!info) return;
          if (info.homeName) box.append(row("Home", info.homeName));
          if (info.party) {
            const l = partyLabel(info.party.key);
            box.append(h("div", { class: "row" }, h("span", {}, "Party"),
              h("span", {}, h("span", { class: "chip inline", style: `background:${info.party.color}` }), ` ${l.short}${info.party.key === "dunesrep" ? ` (${info.party.wing})` : ""}`)));
          }
        });
      } else if (ANIMAL[ent.species]) {
        const a = ANIMAL[ent.species]!;
        const box = h("div", {});
        parts.push(h("h3", { style: "margin-top:10px" }, icon(a.key, "icon"), ` ${a.name} `), classBadge(a), box,
          h("div", { class: "facts" }, ...animalFacts(a).map((t) => h("div", {}, t))), h("div", { class: "lore" }, a.lore));
        synth.animal(a.sound);
        void this.game.entityInfo(ent.x, ent.y, 0.6).then((info) => {
          const A = info?.animal;
          if (!A) return;
          const v = a.variants[A.variant] ?? a.variants[0];
          box.append(row("Doing", A.state), row("Coat", `${v.name}${v.rare ? " \u2605 rare" : ""}`),
            row("Age", `${A.age.toFixed(1)} of ~${a.life} years`), row("Condition", A.energy > 0.66 ? "Well fed" : A.energy > 0.33 ? "Peckish" : "Starving"));
          if (a.group.kind !== "solitary") box.append(row(GROUP_LABEL[a.group.kind] ?? "Group", `${A.group} nearby`));
          if (info!.homeName) box.append(row("Kept by", info!.homeName));
        });
      } else {
        parts.push(h("h3", { style: "margin-top:10px" }, sp.name), row("Diet", sp.diet), h("div", { class: "lore" }, sp.lore));
      }
    }
    this.el.replaceChildren(...parts);
    this.el.style.display = "block";
  }
}

/** Approximate resource node label from mirrored layers (the sim's nodeAt also uses moisture). */
function nodeFor(f: number, g: number, r: number): string {
  if (f === Feature.Ore) return NODE_NAMES[1];
  if (f === Feature.Tree) return NODE_NAMES[2];
  if (f === Feature.Herbs) return NODE_NAMES[5];
  if (f === Feature.Vent) return NODE_NAMES[6];
  if (g === 2 || r >= 1) return NODE_NAMES[3];
  if (g === 4 || g === 9 || g === 17 || g === 18) return NODE_NAMES[4];
  return "";
}
