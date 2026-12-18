/**
 * Where a people may found a city, and how much they like a site. Pure functions over the world
 * and the list of existing city positions — unit-tested directly.
 */
import { HOMELAND, PEOPLES, People, extra, seafaring } from "../../content/peoples";
import { Feature, Ground } from "../constants";
import type { World } from "../world";
import { cornerIslands } from "../worldgen";
import { Node, coastNear, isFloodplain, nodeAt } from "./land";

/** No two cities closer than this (tiles). */
export const MIN_CITY_DIST = 40;
/** How far a town's streets reach from its centre, in tiles, per tier (its sprite radius / 4). */
export const TOWN_R = [0, 8, 9.5, 11, 12.5, 14, 16, 18, 21];
/** Settler search distances were tuned for 16-tile spacing; they scale with it. */
export const SITE_SCALE = MIN_CITY_DIST / 16;
/**
 * Reach of trade, raids and war (tuned for 16–22-tile spacing) grows with the spacing, but more
 * gently: neighbours 40–60 tiles apart still trade and fight, far corners of the map don't.
 */
export const DIST_SCALE = 1.6;
/** Fraction of homeland tiles needed around a site (unless the band is desperate). */
export const FIT_MIN = 0.2;
/** Water must be this close: a river/lake or the sea. */
export const WATER_MAX = 4;
const SITE_R = 4;
/** Cold-season temperature drop (matches seasonalTempOffset's minimum). */
const WINTER_DROP = 0.15;

export interface SiteCheck {
  ok: boolean;
  reason: string;
  score: number;
  fit: number;
  river: number;
  coast: number;
  parts: Record<string, number>;
}

export interface CityPos {
  x: number;
  y: number;
  /** Set for a military base: its footprint (tiles), which a new town keeps BASE_CLEAR from. */
  rect?: readonly [number, number, number, number];
}

/** How far a new town's centre stays from a military base (its buildings must not cover it). */
export const BASE_CLEAR = 18;

/** Whether a town centred at (x, y) keeps its distance from a town or military base. */
export function clearOf(o: CityPos, x: number, y: number): boolean {
  if (!o.rect) return Math.hypot(o.x - x, o.y - y) >= MIN_CITY_DIST;
  const [x0, y0, x1, y1] = o.rect;
  return Math.hypot(Math.max(x0, Math.min(x1, x)) - x, Math.max(y0, Math.min(y1, y)) - y) >= BASE_CLEAR;
}

/**
 * Which corner island (tile (x, y)) stands on, or -1. The Xyl found towns only there, and
 * nobody else may build on them.
 */
export function cornerIsland(world: World, x: number, y: number): number {
  const list = cornerIslands(world.w, world.h);
  for (let k = 0; k < list.length; k++) if (Math.hypot(x - list[k].x, y - list[k].y) <= list[k].r * 1.3) return k;
  return -1;
}

/** Gloamkin towns only stand this far out (fraction of the half-width from the world's centre). */
export const RIM_MIN = 0.58;

/** Evaluate founding a city of `people` at tile (x, y). */
export function checkSite(
  world: World, cities: readonly CityPos[], people: number, x: number, y: number, desperate = false,
): SiteCheck {
  const bad = (reason: string): SiteCheck => ({ ok: false, reason, score: -999, fit: 0, river: 99, coast: 99, parts: {} });
  x = Math.floor(x);
  y = Math.floor(y);
  if (x < 2 || y < 2 || x >= world.w - 2 || y >= world.h - 2) return bad("too close to the world's edge");
  const i = y * world.w + x;
  const g = world.ground[i];
  if (g <= Ground.Shallow || g === Ground.Ice) return bad("cannot build on water");
  if (g === Ground.Lava || g === Ground.Peak) return bad("nothing can be built here");
  if (world.river[i] >= 2) return bad("in the middle of a river");
  if (g === Ground.Mountain && people !== People.Stonekin && people !== People.Ashborn && people !== People.Cloudsworn) return bad("too steep for this people");
  for (const c of cities) {
    if (!clearOf(c, x + 0.5, y + 0.5)) return bad(c.rect ? "too close to a military base" : "too close to another city");
  }
  const P = PEOPLES[people];
  if (!desperate) {
    // Cheap pre-check: some homeland on a 3×3 sample before the full survey.
    let any = 0;
    for (let k = -3; k <= 3; k += 3) {
      for (let l = -3; l <= 3; l += 3) any += HOMELAND[people][world.ground[(y + k) * world.w + x + l]];
    }
    if (!any) return bad(`not ${P.name} country`);
  }
  // Biome fit and resource nodes around the site.
  let tiles = 0;
  let home = 0;
  let nodes = 0;
  let forest = 0;
  for (let yy = y - SITE_R - 1; yy <= y + SITE_R + 1; yy++) {
    for (let xx = x - SITE_R - 1; xx <= x + SITE_R + 1; xx++) {
      const d2 = (xx - x) * (xx - x) + (yy - y) * (yy - y);
      if (d2 > (SITE_R + 1) * (SITE_R + 1)) continue;
      const j = yy * world.w + xx;
      if (d2 <= SITE_R * SITE_R) {
        tiles++;
        if (HOMELAND[people][world.ground[j]]) home++;
      }
      const n = nodeAt(world, j);
      if (world.feature[j] === Feature.Tree) forest++;
      switch (n) {
        case Node.Ore: nodes += 1.2 * P.skills.mining; break;
        case Node.Vent: nodes += 1.5 * P.skills.magic; break;
        case Node.Herbs: nodes += 0.8 * P.skills.herbalism; break;
        case Node.Fish: nodes += 0.35 * extra(P, "fishing"); break;
        case Node.Soil: nodes += 0.25 * P.skills.farming; break;
        case Node.Timber: nodes += 0.12; break;
        default: break;
      }
    }
  }
  const fit = home / tiles;
  if (fit < FIT_MIN && !desperate) return bad(`not ${P.name} country`);
  const river = world.riverDist[i];
  const coast = coastNear(world, x, y, 6).d;
  const wellDigger = people === People.Dunewalkers;
  const waterOk = river <= WATER_MAX || coast <= WATER_MAX || (wellDigger && river <= 9) || desperate;
  if (!waterOk) return bad("no fresh water or sea nearby");

  const parts: Record<string, number> = {};
  parts.homeland = fit * 30;
  // Rivers and coasts are the best places to live (oases even more so for desert folk).
  const riverBonus = river <= 1 ? 22 : river <= 3 ? 18 : river <= 6 ? 8 : 0;
  parts.river = riverBonus * (wellDigger ? 1.6 : 1);
  const coastBonus = coast <= 2 ? 18 : coast <= 4 ? 12 : 0;
  parts.coast = coastBonus * (seafaring(people) ? 1.9 : people === People.Stonekin ? 0.6 : 1);
  if (seafaring(people) && coast > 4) parts.coast = -20; // harbour folk need the sea
  parts.resources = Math.min(30, nodes * 1.1);
  if (people === People.Greenfolk) parts.forest = Math.min(15, forest * 0.4);
  // Spring floods: only the Tidewrights don't mind wet feet.
  if (isFloodplain(world, i)) parts.flood = seafaring(people) ? -3 : -15;
  // Winter cold: the Ashborn and Dunewalkers suffer most.
  const winterT = world.temp[i] - WINTER_DROP;
  if (winterT < 0.22) {
    const cold = extra(P, "coldSurvival");
    parts.cold = -12 / cold - (people === People.Dunewalkers ? 8 : 0);
  }
  if (people === People.Vorsk) {
    // The Vorsk love the cold: the colder (and the further north) the better; warm land repels them.
    parts.cold = (0.45 - world.temp[i]) * 60 + (1 - y / world.h) * 10;
  }
  const isle = cornerIsland(world, x, y);
  if (people === People.Xyl) {
    // The star visitors keep to their lonely corner islands, whatever the land is like.
    if (isle < 0) return bad("the Xyl live only on the corner islands");
    parts.isle = 30;
    if (parts.cold !== undefined) parts.cold = 0;
  } else if (isle >= 0) return bad("the island of the Xyl");
  if (people === People.Gloamkin) {
    // The rim folk live far from the world's heart.
    const rr = Math.hypot(x - world.w / 2, y - world.h / 2) / (Math.min(world.w, world.h) / 2);
    if (rr < RIM_MIN && !desperate) return bad("too near the heart of the world");
    parts.rim = Math.min(25, (rr - RIM_MIN) * 60);
  }
  if (g === Ground.Mountain || g === Ground.Hills) parts.slope = people === People.Stonekin || people === People.Cloudsworn ? 6 : -4;
  const score = Object.values(parts).reduce((a, b) => a + b, 0);
  return { ok: true, reason: "", score, fit, river, coast, parts };
}

/**
 * Best valid site within [rMin, rMax] tiles of (cx, cy), scanning a grid (deterministic).
 * Returns null when nothing qualifies.
 */
export function searchSite(
  world: World, cities: readonly CityPos[], people: number, cx: number, cy: number, rMin: number, rMax: number,
  desperate = false, step = 2,
): { x: number; y: number; check: SiteCheck } | null {
  let best: { x: number; y: number; check: SiteCheck } | null = null;
  const x0 = Math.max(2, Math.floor(cx - rMax));
  const x1 = Math.min(world.w - 3, Math.floor(cx + rMax));
  const y0 = Math.max(2, Math.floor(cy - rMax));
  const y1 = Math.min(world.h - 3, Math.floor(cy + rMax));
  for (let y = y0; y <= y1; y += step) {
    for (let x = x0; x <= x1; x += step) {
      const d = Math.hypot(x - cx, y - cy);
      if (d > rMax || d < rMin) continue;
      const c = checkSite(world, cities, people, x, y, desperate);
      if (!c.ok) continue;
      // Slight preference for nearer sites so bands don't trek across the world.
      const s = c.score - d * 0.15;
      if (!best || s > best.check.score - Math.hypot(best.x - cx, best.y - cy) * 0.15) best = { x: x + 0.5, y: y + 0.5, check: c };
    }
  }
  return best;
}
