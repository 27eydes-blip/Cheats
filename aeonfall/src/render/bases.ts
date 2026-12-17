/**
 * Military base art: airfields, army forts and naval bases (geometry in sim/civ/bases.ts).
 * Drawn on the world's pixel grid (4 px a tile) under the units, like a city's ground.
 * Each base is painted in its own local frame (u along it, v across it) and turned into place;
 * the look follows the country's military era: grass strips and palisades in the Age of Sail
 * and Siege, asphalt runways, concrete walls and harbour cranes in the Modern Age.
 */
import type { CityView } from "../sim/civ/types";
import { AIR_LEN, AIR_WID, FORT_LEN, FORT_WID, PIER, QUAY } from "../sim/civ/bases";
import { TILE_PX } from "./terrain";

const T = TILE_PX;
const DX = [1, 0, -1, 0];
const DY = [0, 1, 0, -1];

type Ctx = CanvasRenderingContext2D;

/** Filled rectangle in local tiles (snapped to the pixel grid). */
function r(ctx: Ctx, u: number, v: number, w: number, h: number, col: string) {
  ctx.fillStyle = col;
  const x0 = Math.round(u * T);
  const y0 = Math.round(v * T);
  ctx.fillRect(x0, y0, Math.max(1, Math.round((u + w) * T) - x0), Math.max(1, Math.round((v + h) * T) - y0));
}
/** One pixel at local tile position. */
function px(ctx: Ctx, u: number, v: number, col: string) {
  ctx.fillStyle = col;
  ctx.fillRect(Math.round(u * T), Math.round(v * T), 1, 1);
}

/** A flagpole with the country's flag (pole foot at u, v). */
function flag(ctx: Ctx, u: number, v: number, team: string, time: number) {
  r(ctx, u, v - 2, 0.25, 2, "#2a2a2a");
  const wave = Math.floor(time / 300) & 1;
  r(ctx, u + 0.25, v - 2, 1.25, 0.75, team);
  r(ctx, u + 0.25, v - 1.25, 1.25, 0.25, "#1a1a1a");
  if (wave) px(ctx, u + 1.5, v - 1.75, team);
}

/** A building seen from above: walls, roof, light edge, dark edge. */
function block(ctx: Ctx, u: number, v: number, w: number, h: number, roof: string, edge: string, light: string) {
  r(ctx, u + 0.25, v + 0.25, w, h, "rgba(0,0,0,0.35)");
  r(ctx, u, v, w, h, edge);
  r(ctx, u + 0.25, v + 0.25, w - 0.5, h - 0.5, roof);
  r(ctx, u + 0.25, v + 0.25, w - 0.5, 0.25, light);
}

function airfield(ctx: Ctx, era: number, team: string, time: number) {
  const L = AIR_LEN;
  if (era <= 1) {
    // Mown grass strip with white corner markers; dirt apron; wooden shed.
    r(ctx, 0, 0.25, L, 2.5, "#6f8f4a");
    for (let u = 0; u < L; u += 2) r(ctx, u, 0.75, 1, 1.5, "#7c9c55");
    for (let u = 0.5; u < L; u += 3) {
      px(ctx, u, 0.25, "#f2f0e6");
      px(ctx, u, 2.5, "#f2f0e6");
    }
    r(ctx, 0, 3, L - 4, 3, "#9a8660");
    r(ctx, 0.5, 3.25, L - 5, 0.25, "#a8946c");
    block(ctx, L - 3.75, 3, 3.5, 2.75, "#7a5434", "#4a3220", "#94694a");
    for (let u = L - 3.25; u < L - 0.5; u += 0.75) r(ctx, u, 3.5, 0.25, 2, "#6a4a2e");
    if (era === 1) {
      // Mooring masts for airships at each stand.
      for (let s = 0; s < 3; s++) {
        const u = 2.6 + s * 3.8 + 2.4;
        r(ctx, u, 4.25, 0.5, 0.5, "#4a4a4e");
        px(ctx, u + 0.25, 4.25, "#d84a3a");
      }
    }
    // Windsock.
    r(ctx, 0.25, 3.25, 0.25, 0.25, "#333");
    r(ctx, 0.5, 3.25, 0.75, 0.25, (Math.floor(time / 500) & 1) ? "#ff7a1a" : "#f5f5f5");
    flag(ctx, 0.5, 5.75, team, time);
    return;
  }
  // Asphalt runway: edge lines, dashed centreline, threshold piano keys, touchdown marks.
  r(ctx, -0.5, 0, L + 1, 3, "#55585a");
  r(ctx, 0, 0.25, L, 2.5, "#2f3234");
  r(ctx, 0, 0.5, L, 0.25, "#d8dad6");
  r(ctx, 0, 2.25, L, 0.25, "#d8dad6");
  for (let u = 2.5; u < L - 2.5; u += 1.5) r(ctx, u, 1.5, 0.75, 0.25, "#eceee8");
  for (const u0 of [0.25, L - 1.25]) for (let v = 0.75; v < 2.25; v += 0.5) r(ctx, u0, v, 1, 0.25, "#eceee8");
  for (const u0 of [2.75, L - 4]) {
    r(ctx, u0, 1, 1.25, 0.25, "#eceee8");
    r(ctx, u0, 1.75, 1.25, 0.25, "#eceee8");
  }
  // Tyre marks.
  for (const u0 of [3, L - 5]) r(ctx, u0, 1.25, 2, 0.25, "#26282a");
  // Taxiway to the apron.
  r(ctx, 1, 2.75, 1.5, 0.5, "#3a3d3f");
  r(ctx, L - 5.5, 2.75, 1.5, 0.5, "#3a3d3f");
  // Concrete apron with yellow stand markings.
  r(ctx, 0, 3, L - 4, 3, "#8c8e8a");
  r(ctx, 0, 3, L - 4, 0.25, "#a2a4a0");
  for (let s = 0; s < 3; s++) {
    const u = 2.6 + s * 3.8;
    r(ctx, u - 1.75, 3.5, 0.25, 2, "#e0b830");
    r(ctx, u, 3.25, 0.25, 0.75, "#e0b830");
  }
  // Hangar: arched roof (ribbed), doors facing the apron.
  block(ctx, L - 4, 2.75, 3.75, 3.25, "#7d8790", "#3e454c", "#b8c2ca");
  for (let u = L - 3.5; u < L - 0.5; u += 0.75) r(ctx, u, 3, 0.25, 2.75, "#69737b");
  r(ctx, L - 4, 3.25, 0.25, 2.5, "#2c3136");
  // Control tower with tinted glass.
  r(ctx, L - 5.5, 5, 1.25, 1.25, "rgba(0,0,0,0.35)");
  r(ctx, L - 5.75, 4.75, 1.25, 1.25, "#c9cbc6");
  r(ctx, L - 5.5, 5, 0.75, 0.75, "#2e5d78");
  px(ctx, L - 5.5, 5, "#9fd6f0");
  // Beacon.
  if (Math.floor(time / 700) & 1) px(ctx, L - 5.25, 4.75, "#ff3a2a");
  flag(ctx, 0.25, 5.75, team, time);
}

function fort(ctx: Ctx, era: number, team: string, time: number) {
  const L = FORT_LEN;
  const W = FORT_WID;
  const ground = era === 0 ? "#8a7a55" : era === 1 ? "#8d8270" : "#6f7468";
  r(ctx, 0, 0, L, W, ground);
  // Motor pool: packed earth early, asphalt with bay lines later.
  r(ctx, 0.75, 5, L - 1.5, 3.25, era >= 2 ? "#3a3c3e" : "#7a6a48");
  for (let s = 0; s <= 3; s++) r(ctx, 0.6 + s * 3.6, 5.25, 0.25, 2.75, era >= 2 ? "#d8c040" : "#6a5a3a");
  // Walls.
  const wall = era === 0 ? "#6b4a2a" : era === 1 ? "#9a938a" : "#b4b4ac";
  const top = era === 0 ? "#86603a" : era === 1 ? "#b4ada2" : "#cfcfc8";
  r(ctx, 0, 0, L, 0.5, wall);
  r(ctx, 0, W - 0.5, L, 0.5, wall);
  r(ctx, 0, 0, 0.5, W, wall);
  r(ctx, L - 0.5, 0, 0.5, W, wall);
  r(ctx, 0, 0, L, 0.25, top);
  if (era === 0) for (let u = 0; u < L; u += 0.5) px(ctx, u, 0, "#4a321c");
  // Gate on the motor-pool side.
  r(ctx, L / 2 - 1, W - 0.5, 2, 0.5, era >= 2 ? "#3a3c3e" : "#7a6a48");
  // Corner towers.
  for (const [u, v] of [[0, 0], [L - 1.25, 0], [0, W - 1.25], [L - 1.25, W - 1.25]]) {
    block(ctx, u, v, 1.25, 1.25, era === 0 ? "#7a5634" : era === 1 ? "#8a8278" : "#9ea19a", "#3a3632", top);
    if (era >= 2) px(ctx, u + 0.5, v + 0.5, "#2e5d78");
  }
  // Quarters.
  if (era === 0) {
    for (let k = 0; k < 4; k++) {
      const u = 1.25 + k * 2.75;
      r(ctx, u + 0.25, 1.5, 2, 1.75, "rgba(0,0,0,0.3)");
      r(ctx, u, 1.25, 2, 1.75, "#d8ccaa");
      r(ctx, u, 2, 2, 0.25, "#a89c7c");
      r(ctx, u, 1.25, 2, 0.25, "#eee4c4");
    }
  } else {
    const roof = era === 1 ? "#8a3e2e" : "#4c5a3e";
    const light = era === 1 ? "#a85242" : "#62714f";
    block(ctx, 1, 1, 5, 2.5, roof, "#2e2a26", light);
    block(ctx, 7, 1, 5, 2.5, roof, "#2e2a26", light);
    for (let u = 1.5; u < 12; u += 1) if (u < 5.6 || u > 7.4) px(ctx, u, 2.25, era === 1 ? "#6a2e22" : "#3a4630");
    if (era >= 2) {
      // Sandbag line and an armoured vehicle shed.
      for (let u = 1; u < L - 1; u += 0.5) px(ctx, u, 4.25, "#a89870");
    }
  }
  flag(ctx, L / 2 - 0.25, 4.5, team, time);
}

function navalBase(ctx: Ctx, era: number, team: string, time: number) {
  // Quay on land: u ∈ [-QUAY, 0), v ∈ [-5, 5].
  const pad = era === 0 ? "#7d6648" : era === 1 ? "#8a8478" : "#9a9c98";
  r(ctx, -QUAY, -5, QUAY + 0.5, 10, pad);
  r(ctx, -0.25, -5, 0.75, 10, era === 0 ? "#5c4630" : "#6a6c68");
  // Pier: planks or concrete, with finger jetties toward the moorings.
  const deck = era === 0 ? "#8a6a44" : era === 1 ? "#7e7a70" : "#a4a6a0";
  const deckDark = era === 0 ? "#5e4428" : "#5a5c58";
  r(ctx, 0, -0.75, PIER + 0.25, 1.5, "rgba(0,20,40,0.35)");
  r(ctx, 0, -0.75, PIER, 1.5, deckDark);
  r(ctx, 0, -0.5, PIER, 1, deck);
  if (era === 0) for (let u = 0.5; u < PIER; u += 0.75) r(ctx, u, -0.5, 0.25, 1, "#7a5a36");
  else for (let u = 1; u < PIER; u += 2) px(ctx, u, 0, "#d8c040");
  // Short finger jetties: the ships berth alongside them (berths at |v| ≥ 2.3).
  for (const side of [-1, 1]) {
    for (const u of [2.5, 6.75]) {
      const v0 = side < 0 ? -1.75 : 0.75;
      r(ctx, u, v0, 0.75, 1, deckDark);
      r(ctx, u + 0.25, v0, 0.25, 1, deck);
    }
  }
  // Bollards.
  for (let u = 1; u < PIER; u += 2) {
    px(ctx, u, -0.75, "#222");
    px(ctx, u, 0.5, "#222");
  }
  // Buildings on the quay.
  if (era === 0) {
    block(ctx, -3.75, -4.5, 2.75, 2.5, "#7a5434", "#3e2a1a", "#94694a");
    for (let k = 0; k < 3; k++) r(ctx, -3.5 + k * 0.75, 2.5, 0.5, 0.5, "#6a4a2a"); // barrels
  } else {
    block(ctx, -3.75, -4.75, 3, 3.25, era === 1 ? "#8a3e2e" : "#5a6a74", "#2a2a2a", era === 1 ? "#a85242" : "#7a8a94");
    block(ctx, -3.75, 1.75, 3, 3, era === 1 ? "#7a6a5a" : "#6a7a62", "#2a2a2a", era === 1 ? "#9a8a7a" : "#82927a");
    // Stacked crates/containers.
    const cols = era >= 2 ? ["#b8442e", "#2e6aa8", "#d8a030", "#3e8a4a"] : ["#7a5a36", "#6a4a2a"];
    for (let k = 0; k < 4; k++) r(ctx, -0.75 - (k & 1) * 0.75, -1.5 + (k >> 1) * 0.75 - 0.25, 0.5, 0.5, cols[k % cols.length]);
  }
  if (era >= 2) {
    // Gantry crane over the pier root.
    r(ctx, 0.75, -1.75, 0.5, 3.5, "#2a2a2a");
    r(ctx, 0.5, -2, 0.5, 3.5, "#e0b020");
    r(ctx, 0.5, -2, 1.5, 0.5, "#e0b020");
    r(ctx, 0.5, 1.25, 1.5, 0.5, "#e0b020");
  }
  // Harbour light at the pier head.
  r(ctx, PIER - 0.5, -0.25, 0.5, 0.5, "#e8e8e0");
  if (Math.floor(time / 900) & 1) px(ctx, PIER - 0.25, 0, era >= 2 ? "#3aff6a" : "#ffd24a");
  flag(ctx, -2, 0.75, team, time);
}

export class BaseArt {
  /**
   * Draw every base in view. (ox, oy) is the screen position of world pixel 0, z screen px per
   * world px; `colour` maps a city id to its country's colour.
   */
  draw(ctx: Ctx, cities: readonly CityView[], mapW: number, ox: number, oy: number, z: number, vw: number, vh: number, time: number, colour: (c: CityView) => string) {
    for (const c of cities) {
      if (c.airBase < 0 && c.armyBase < 0 && c.navyBase < 0) continue;
      const team = colour(c);
      const era = c.era;
      const place = (tile: number, a: number, b: number, cc: number, d: number, e: number, f: number, paint: () => void, span: number) => {
        const x = (tile % mapW) * T + e;
        const y = Math.floor(tile / mapW) * T + f;
        const sx = ox + x * z;
        const sy = oy + y * z;
        const m = span * T * z;
        if (sx < -m || sy < -m || sx > vw + m || sy > vh + m) return;
        ctx.save();
        ctx.translate(sx, sy);
        ctx.transform(a, b, cc, d, 0, 0);
        ctx.scale(z, z);
        paint();
        ctx.restore();
      };
      const ad = c.baseDir & 1;
      // Land bases: dir 1 swaps the axes (u runs down the map).
      if (c.airBase >= 0) place(c.airBase, ad ? 0 : 1, ad ? 1 : 0, ad ? 1 : 0, ad ? 0 : 1, 0, 0, () => airfield(ctx, era, team, time), AIR_LEN + AIR_WID);
      if (c.armyBase >= 0) place(c.armyBase, 1, 0, 0, 1, 0, 0, () => fort(ctx, era, team, time), FORT_LEN + FORT_WID);
      if (c.navyBase >= 0) {
        const nd = (c.baseDir >> 1) & 3;
        place(c.navyBase, DX[nd], DY[nd], -DY[nd], DX[nd], T / 2, T / 2, () => navalBase(ctx, era, team, time), PIER + QUAY + 6);
      }
    }
  }
}
