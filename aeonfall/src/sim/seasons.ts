import { CLIMATE_TICKS } from "./calendar";
import { Feature, Ground, SEA_LEVEL, isWater } from "./constants";
import { hash2 } from "./rng";
import type { World } from "./world";

/** Seasonal overlay on a tile. The base biome (World.ground) never changes with the seasons. */
export const enum Cover {
  None = 0,
  Snow = 1,
  Autumn = 2,
  Bare = 3,
  Dry = 4,
  Flood = 5,
  Ice = 6,
}

export const COVER_NAMES: readonly string[] = [
  "", "Snow-covered", "Autumn leaves", "Bare branches", "Parched", "Flooded", "Frozen over",
];

/** Fraction of the climate cycle in [0, 1). 0 = first day of Bloomtide (spring). */
export function yearFraction(tick: number): number {
  return (tick % CLIMATE_TICKS) / CLIMATE_TICKS;
}

/**
 * Temperature offset added to a tile's base climate. Warmest at mid-Highsun (f = 0.375),
 * coldest at mid-Frostwane (f = 0.875). Range ≈ [-0.15, +0.10].
 */
export function seasonalTempOffset(f: number): number {
  return 0.125 * Math.cos(2 * Math.PI * (f - 0.375)) - 0.025;
}

const SNOW_T = 0.22;
const ICE_T = 0.13;

/** Grounds whose trees are deciduous (turn in autumn, bare in winter). */
function deciduous(g: number): boolean {
  return g === Ground.Grass || g === Ground.Autumn || g === Ground.Hills || g === Ground.Savanna;
}

/**
 * Compute the seasonal cover of one tile at year fraction `f`. Each tile has its own jitter
 * (hash) so changes sweep across the land gradually instead of flipping all at once.
 */
export function coverFor(world: World, i: number, f: number, tOff: number): Cover {
  const g = world.ground[i];
  if (g === Ground.Lava) return Cover.None;
  const x = i % world.w;
  const y = (i / world.w) | 0;
  const j = hash2(x, y, world.seed ^ 0x5ea5);
  const t = world.temp[i] + tOff + (j - 0.5) * 0.05;
  const river = world.river[i];
  if (isWater(g) || river) {
    // Shallow coasts, rivers and lakes freeze; the open sea does not.
    const freezable = river || g === Ground.Shallow;
    return freezable && t < ICE_T ? Cover.Ice : Cover.None;
  }
  if (t < SNOW_T) return Cover.Snow;
  const feat = world.feature[i];
  // Spring floods: lowlands right beside rivers, early in Bloomtide.
  if (f > 0.02 && f < 0.16 && world.riverDist[i] <= 2 && world.height[i] < SEA_LEVEL + 0.05 && j < 0.85) {
    return Cover.Flood;
  }
  if (feat === Feature.Tree && deciduous(g)) {
    if (f >= 0.5 && f < 0.75) {
      const p = (f - 0.5) / 0.25;
      if (j < p * 1.6) return p > 0.85 && j < (p - 0.85) * 4 ? Cover.Bare : Cover.Autumn;
    } else if (f >= 0.75) {
      if (j < 0.75) return Cover.Bare;
    } else if (f < 0.1) {
      if (j < 0.75 * (1 - f / 0.1)) return Cover.Bare;
    }
  }
  // Summer droughts brown the drier grasslands, peaking mid-Highsun.
  if (f >= 0.25 && f < 0.5 && (g === Ground.Grass || g === Ground.Savanna) && world.moisture[i] < 0.38) {
    const peak = 1 - Math.abs(f - 0.375) / 0.125;
    if (j < peak * 0.9) return Cover.Dry;
  }
  return Cover.None;
}

/** Recompute cover for rows [y0, y1); marks changed tiles dirty. Returns tiles changed. */
export function updateCoverRows(world: World, tick: number, y0: number, y1: number): number {
  const f = yearFraction(tick);
  const tOff = seasonalTempOffset(f);
  const { w, cover } = world;
  let changed = 0;
  for (let y = y0; y < y1; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const c = coverFor(world, i, f, tOff);
      if (c !== cover[i]) {
        cover[i] = c;
        world.markDirty(i);
        changed++;
      }
    }
  }
  return changed;
}
