import { SPECIES } from "../content/species";
import type { Game } from "../game";
import { FEATURE_NAMES, GROUND_NAMES, SEA_LEVEL } from "../sim/constants";
import { COVER_NAMES } from "../sim/seasons";
import { h } from "./dom";

const RIVER_NAMES = ["", "Stream", "River", "Great river", "Lake"];

/** Divine Eye panel: what's on a tile, and any creature standing there. */
export class InspectPanel {
  readonly el = h("div", { class: "inspect px-panel", style: "display:none" });

  constructor(private readonly game: Game) {
    game.onChange(() => {
      if (game.activePower?.id !== "inspect") this.el.style.display = "none";
    });
  }

  show(tx: number, ty: number) {
    const r = this.game.renderer;
    if (!r) return;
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
    if (ent) {
      const sp = SPECIES[ent.species];
      parts.push(h("h3", { style: "margin-top:10px" }, sp.name), row("Diet", sp.diet), h("div", { class: "lore" }, sp.lore));
    }
    this.el.replaceChildren(...parts);
    this.el.style.display = "block";
  }
}
