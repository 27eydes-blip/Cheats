/**
 * How peoples read the land: resource nodes, seasonal yields, where folk can walk and how fast.
 * This is where rivers, coasts, snow, floods, ice and droughts change what a people can do.
 */
import { HOMELAND, PEOPLES, People, extra, seafaring } from "../../content/peoples";
import { Feature, Ground, SEA_LEVEL, isWater } from "../constants";
import { Cover, yearFraction } from "../seasons";
import type { World } from "../world";
import { NR, Res } from "./types";

export const enum Node {
  None = 0,
  Ore = 1,
  Timber = 2,
  Fish = 3,
  Soil = 4,
  Herbs = 5,
  Vent = 6,
}
export const NODE_NAMES = ["", "Ore", "Timber", "Fish", "Fertile soil", "Herbs", "Fire vent"] as const;

/** The resource node on a tile, derived from ground, feature and water. */
export function nodeAt(world: World, i: number): Node {
  const f = world.feature[i];
  const g = world.ground[i];
  if (f === Feature.Ore) return Node.Ore;
  if (f === Feature.Vent) return Node.Vent;
  if (f === Feature.Herbs) return Node.Herbs;
  if (f === Feature.Tree) return Node.Timber;
  if (g === Ground.Shallow || (world.river[i] >= 1 && !isWater(g))) return Node.Fish;
  if (f === Feature.None || f === Feature.Flowers) {
    // Volcanic ash is famously fertile.
    if (g === Ground.Grass || g === Ground.Soil || g === Ground.Autumn || g === Ground.Ash) return Node.Soil;
    if ((g === Ground.Savanna || g === Ground.Jungle || g === Ground.Swamp) && world.moisture[i] > 0.3) return Node.Soil;
  }
  return Node.None;
}

/** Farming multiplier for the time of year and the tile's seasonal cover. */
export function farmSeason(f: number, cover: number, people: number): number {
  let s = f < 0.25 ? 1 : f < 0.5 ? 1.1 : f < 0.75 ? 1.4 : 0.15; // spring, summer, harvest, winter
  if (cover === Cover.Snow) s *= people === People.Vorsk ? 0.5 : 0.1; // hardy northern rye under the snow
  else if (cover === Cover.Flood) s *= seafaring(people) ? 0.6 : 0;
  else if (cover === Cover.Dry) s *= people === People.Dunewalkers ? 0.9 : 0.4;
  return s;
}

/** Does this people fell trees for timber? (The Greenfolk take only deadwood.) */
export function fellsTrees(people: number): boolean {
  return people !== People.Greenfolk;
}

/**
 * Add one tile's yield (per city update) for a people into `out` (length NR).
 * Rivers and coasts give fish, snow and winter starve fields, floods drown them (except for
 * Tidewrights), ice stops fishing, drought browns pasture (Dunewalkers shrug it off).
 */
export function tileYield(world: World, i: number, people: number, f: number, out: Float32Array): Node {
  const P = PEOPLES[people];
  const S = P.skills;
  const g = world.ground[i];
  const cover = world.cover[i];
  const home = HOMELAND[people][g] ? 1.25 : 1;
  const node = nodeAt(world, i);
  switch (node) {
    case Node.Soil:
      out[Res.Food] += 0.05 * S.farming * farmSeason(f, cover, people) * home;
      break;
    case Node.Fish: {
      if (cover === Cover.Ice) break;
      const fishing = extra(P, "fishing") * (0.6 + 0.4 * S.sailing);
      const big = world.river[i] >= 2 || g === Ground.Shallow ? 1.3 : 1;
      out[Res.Food] += 0.035 * fishing * big * (f >= 0.75 ? 0.6 : 1);
      break;
    }
    case Node.Timber:
      if (fellsTrees(people)) out[Res.Timber] += 0.03 * home;
      out[Res.Herbs] += 0.004 * S.herbalism;
      out[Res.Food] += 0.006 * S.herbalism * (f >= 0.75 ? 0.3 : 1) * (cover === Cover.Snow ? 0.3 : 1);
      if (!fellsTrees(people)) out[Res.Timber] += 0.008; // deadwood
      break;
    case Node.Ore:
      out[Res.Ore] += 0.05 * S.mining;
      break;
    case Node.Herbs:
      out[Res.Herbs] += 0.04 * S.herbalism * (cover === Cover.Dry ? 0.4 : 1);
      out[Res.Food] += 0.008 * S.herbalism;
      break;
    case Node.Vent:
      out[Res.Mana] += 0.05 * S.magic;
      break;
  }
  // Every people knows how to live off its own homeland (terraces, goats, foraging, herding).
  if (node === Node.None && home > 1 && g > Ground.Shallow) {
    out[Res.Food] += 0.012 * (f >= 0.75 ? 0.5 : 1) * (cover === Cover.Snow ? extra(P, "coldSurvival") * 0.4 : 1);
  }
  // Herding on open dry land: the Dunewalkers' livelihood.
  if (node === Node.None && (g === Ground.Desert || g === Ground.Savanna || g === Ground.Sand) && !world.river[i]) {
    out[Res.Food] += 0.004 * extra(P, "survival") * (cover === Cover.Dry ? 0.8 : 1);
  }
  // A river through the desert is an oasis.
  if (g === Ground.Desert && world.riverDist[i] <= 2) out[Res.Food] += 0.02 * extra(P, "survival");
  return node;
}

/** Sum of tile yields in a disk; returns tile counts too (for UI and tests). */
export function areaYield(world: World, people: number, cx: number, cy: number, r: number, tick: number, out: Float32Array) {
  out.fill(0);
  const f = yearFraction(tick);
  let snow = 0;
  let flood = 0;
  let ice = 0;
  let homeland = 0;
  let tiles = 0;
  let forest = 0;
  const x0 = Math.max(0, Math.floor(cx - r));
  const x1 = Math.min(world.w - 1, Math.floor(cx + r));
  const y0 = Math.max(0, Math.floor(cy - r));
  const y1 = Math.min(world.h - 1, Math.floor(cy + r));
  const r2 = r * r;
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const dx = x + 0.5 - cx;
      const dy = y + 0.5 - cy;
      if (dx * dx + dy * dy > r2) continue;
      const i = y * world.w + x;
      tiles++;
      tileYield(world, i, people, f, out);
      const c = world.cover[i];
      if (c === Cover.Snow) snow++;
      else if (c === Cover.Flood) flood++;
      else if (c === Cover.Ice) ice++;
      if (HOMELAND[people][world.ground[i]]) homeland++;
      if (world.feature[i] === Feature.Tree) forest++;
    }
  }
  return { tiles, snow, flood, ice, homeland, forest };
}

/** Can a folk of this people stand here? Water, magma and summits stop most; Tidewrights wade. */
export function folkPassable(world: World, _people: number, x: number, y: number): boolean {
  return walkable(world, x, y);
}

/**
 * Land a walker may stand on: inside the world, not sea or lake water, lava or a peak, and not a
 * deep river unless it is frozen or bridged. Every people walks on land only (boats are the only
 * thing on water).
 */
export function walkable(world: World, x: number, y: number): boolean {
  if (!(x >= 0 && y >= 0 && x < world.w && y < world.h)) return false;
  const i = Math.floor(y) * world.w + Math.floor(x);
  const g = world.ground[i];
  if (g <= Ground.Shallow || g === Ground.Lava || g === Ground.Peak) return false;
  if (world.river[i] <= 1) return true;
  return world.cover[i] === Cover.Ice || world.road[i] === 2;
}

/** Centre of the nearest walkable tile within `maxR` tiles of (x, y), or null. */
export function nearestLand(world: World, x: number, y: number, maxR = 12): { x: number; y: number } | null {
  const tx = Math.floor(x);
  const ty = Math.floor(y);
  let best: { x: number; y: number } | null = null;
  let bd = Infinity;
  for (let r = 0; r <= maxR; r++) {
    for (let dy = -r; dy <= r; dy++)
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const cx = tx + dx + 0.5;
        const cy = ty + dy + 0.5;
        if (!walkable(world, cx, cy)) continue;
        const d = (cx - x) ** 2 + (cy - y) ** 2;
        if (d < bd) {
          bd = d;
          best = { x: cx, y: cy };
        }
      }
    if (best) return best;
  }
  return null;
}

/** Walking speed multiplier on a tile: terrain, roads, snow, floods — each people differently. */
export function moveMul(world: World, people: number, x: number, y: number): number {
  const i = Math.floor(y) * world.w + Math.floor(x);
  const g = world.ground[i];
  let m = 1;
  switch (g) {
    case Ground.Hills:
      m = people === People.Stonekin || people === People.Cloudsworn ? 1 : 0.8;
      break;
    case Ground.Mountain:
      m = people === People.Stonekin || people === People.Ashborn || people === People.Cloudsworn ? 0.85 : 0.5;
      break;
    case Ground.Jungle:
      m = people === People.Greenfolk ? 1 : 0.7;
      break;
    case Ground.Swamp:
      m = seafaring(people) ? 0.95 : 0.6;
      break;
    case Ground.Desert:
    case Ground.Sand:
      m = people === People.Dunewalkers ? 1.35 : 0.85;
      break;
    case Ground.Shallow:
      m = 0.7;
      break;
  }
  if (world.feature[i] === Feature.Tree) m *= people === People.Greenfolk ? 1.15 : 0.8;
  if (world.road[i]) m *= 1.4;
  const c = world.cover[i];
  if (c === Cover.Snow) {
    m *= people === People.Vorsk ? 1.05 : people === People.Dunewalkers ? 0.4 : people === People.Ashborn ? 0.45 : people === People.Stonekin ? 0.8 : 0.6;
  } else if (c === Cover.Flood) {
    m *= seafaring(people) ? 1 : 0.4;
  } else if (c === Cover.Ice) {
    m *= 0.7;
  }
  return m;
}

/** Tiles that flood in spring: lowlands right beside a river. */
export function isFloodplain(world: World, i: number): boolean {
  return world.riverDist[i] <= 2 && world.height[i] < SEA_LEVEL + 0.05;
}

/** Distance to the nearest sea-water tile within r (Infinity if none) and its direction. */
export function coastNear(world: World, cx: number, cy: number, r: number): { d: number; dir: number; idx: number } {
  let best = Infinity;
  let bi = -1;
  let dir = 0;
  for (let y = Math.max(0, cy - r); y <= Math.min(world.h - 1, cy + r); y++) {
    for (let x = Math.max(0, cx - r); x <= Math.min(world.w - 1, cx + r); x++) {
      const g = world.ground[y * world.w + x];
      if (g > Ground.Shallow) continue;
      const d = Math.hypot(x - cx, y - cy);
      if (d < best) {
        best = d;
        bi = y * world.w + x;
        const dx = x - cx;
        const dy = y - cy;
        dir = Math.abs(dx) >= Math.abs(dy) ? (dx >= 0 ? 0 : 2) : dy >= 0 ? 1 : 3;
      }
    }
  }
  return { d: best, dir, idx: bi };
}

export const RES_ZERO = () => new Float32Array(NR);
export const ROLE_NAMES = ["", "Citizen", "Settler", "Soldier", "Raider", "Caravan", "Ship"] as const;
