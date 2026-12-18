/**
 * Procedural city sprites: one style per people, five tiers, built from a shared building kit.
 * Pure (no DOM): returns RGBA pixels plus anchors for the animated details the renderer adds
 * (flags, smoke, boats, crops, palms, laundry, fountains, lanterns, festival bunting).
 *
 * Look rules (all styles):
 *  - 16 palette colours per style (src/content/citystyles.json) plus shared water/foliage/snow tones.
 *  - One light direction (top-left): lit roof slopes and left wall edges, shaded right edges,
 *    and a ground shadow cast to the bottom-right.
 *  - A soft outline in the style's darkest tint (not black).
 *  - 2–3 tone ramps for walls and roofs; two roof ramps per style for colour jitter.
 *
 * Layout: streets by style pattern (grid, radial, shore, paths, cluster), a central plaza and,
 * in big cities, secondary plazas at crossings. Districts (market, craft, temple, residential,
 * docks) by sector. Special buildings (temple, hall, market, library, harbor, forge,
 * observatory) by tier. Season, wear and ruin variants are baked; animation is drawn on top.
 *
 * Style signatures:
 *  - Stonekin: walled grid town with gabled slate roofs, corner towers and a keep.
 *  - Tidewrights: shore town along a pier with a lighthouse and moored boats.
 *  - Greenfolk: no walls; houses under great trees, rope bridges and a glowing shrine.
 *  - Dunewalkers: an oasis republic. Tents, then mud brick, sandstone, domes, and finally a
 *    capitol with a colonnade, a teal dome, a reflecting pool and a parade avenue.
 *  - Ashborn: tight basalt towers around a black obsidian spire, with glowing vents.
 */
import data from "../content/citystyles.json";
import type { CityStyle } from "../content/peoples";

export interface CityArt {
  w: number;
  h: number;
  /** RGBA packed little-endian (ImageData Uint32 view order). */
  px: Uint32Array;
  /** Pixel the city's centre tile maps to. */
  ax: number;
  ay: number;
  /** Night lights (sprite px) and their colours. */
  lights: { x: number; y: number; c: string; r: number }[];
  /** Chimney / vent tops that emit smoke. */
  smoke: { x: number; y: number }[];
  /** Flag-pole tops (cloth drawn live in the ruler's colours). */
  flags: { x: number; y: number; big: boolean }[];
  /** Moored boats (drawn live, rocking). */
  boats: { x: number; y: number; s: number }[];
  /** Crop fields (swaying rows drawn live). */
  crops: { x: number; y: number; w: number; h: number }[];
  /** Palms (drawn live, swaying). */
  palms: { x: number; y: number; h: number }[];
  /** Laundry lines. */
  laundry: { x0: number; x1: number; y: number }[];
  /** Fountains and pools that sparkle. */
  fountains: { x: number; y: number; r: number }[];
  /** Festival bunting runs (pole to pole). */
  bunting: { x0: number; y0: number; x1: number; y1: number }[];
  /** Parade route (tier-5 avenue, or the main street). */
  avenue: { x0: number; y0: number; x1: number; y1: number } | null;
  /** Street rectangles (for flood water). */
  streets: { x: number; y: number; w: number; h: number }[];
  /** Tethered beasts by the caravan yard (species key). */
  beasts: { x: number; y: number; key: string }[];
  /** Second frame (palms swayed), or null when nothing sways. */
  px2: Uint32Array | null;
  /** Specials placed in this sprite. */
  specials: string[];
  /** District of every placed house (for tests and the showcase). */
  districts: Record<string, number>;
  /**
   * Where townsfolk are drawn: feet points on open street or plaza paving (two paved rows under
   * the feet, clear of buildings and stalls), nearest the centre first, at least CROWD_GAP px
   * apart so no two citizens overlap. At most CROWD_MAX.
   */
  crowd: { x: number; y: number }[];
  /**
   * Festival parade line on the plaza: feet y and the x range of feet points where a whole figure
   * (7 px wide, 7 rows tall) stands on paving, or null when the plaza has no such run.
   */
  parade: { x0: number; x1: number; y: number } | null;
  /** Ground each building stands on (front wall and roof depth rows), for draw-time occlusion. */
  footprints: { x: number; y: number; w: number; h: number }[];
}

/** Most citizens drawn in one town (tier 5), and per tier. */
export const CROWD_MAX = 16;
export const CROWD_CAP = [0, 4, 6, 9, 12, 16];
/** Spacing between drawn citizens (px): a 6-px figure plus a 2-px stroll each way. */
export const CROWD_GAP = 11;
/** Distance between marchers in a parade (px): a 6-px figure and a 1-px gap. */
export const PARADE_STEP = 7;

export interface ArtOpts {
  /** 0 Bloomtide (spring), 1 Highsun, 2 Emberfall (autumn), 3 Frostwane (winter). */
  season?: number;
  /** 0 new, 1 weathered, 2 old (patched roofs, cracked walls, gardens in gaps). */
  wear?: number;
  /** Cluster LOD: blocks only, no detail. */
  lod?: boolean;
  /** Palm sway frame (0 or 1). */
  frame?: number;
  /**
   * How built-up the town is within its tier (0..1, default 1): lots beyond this share stand as
   * building sites (timber frames) and fill in as the population grows.
   */
  fill?: number;
  /**
   * The buildings this town has finished (sim/civ/buildings.ts keys, in build order). When given,
   * the town draws these instead of a seeded handful.
   */
  built?: string[];
  /** Size tier when it is past the capital (6 great city, 7 metropolis): a wider footprint. */
  size?: number;
}

/** Fill share for a town of `pop` people at `tier`: 0.7 when it has just reached the tier, 1 near the next. */
export function townFill(tier: number, pop: number): number {
  const lo = [0, 0, 15, 40, 100, 150, 450, 850, 1500][Math.max(1, Math.min(8, tier))];
  const hi = [0, 15, 40, 100, 150, 450, 850, 1500, 2640][Math.max(1, Math.min(8, tier))];
  const stage = Math.max(0, Math.min(3, Math.floor(((pop - lo) / Math.max(1, hi - lo)) * 4)));
  return 0.7 + stage * 0.1;
}

type Roof = "gable" | "hip" | "flat" | "dome" | "tent" | "thatch" | "cone" | "tower" | "spire";
interface StyleData {
  palette: string[];
  roofs: Roof[][];
  streets: string;
  specials: string[][];
  house: { w: [number, number]; d: [number, number]; h: [number, number] };
}

const hexU32 = (h: string, a = 255): number => {
  const v = parseInt(h.slice(1), 16);
  return ((a << 24) | ((v & 255) << 16) | (((v >> 8) & 255) << 8) | ((v >> 16) & 255)) >>> 0;
};

export const STYLE_DATA = data.styles as unknown as Record<CityStyle, StyleData>;
const SH = data.shared;
/** Shared tones (not counted in a style's 16). */
export const SHARED_TONES: string[] = Object.values(SH).flat();
const S = {
  water: SH.water.map((c) => hexU32(c)),
  leaf: SH.leaf.map((c) => hexU32(c)),
  autumn: SH.autumn.map((c) => hexU32(c)),
  snow: SH.snow.map((c) => hexU32(c)),
  glow: hexU32(SH.glow[0]),
  fire: SH.fire.map((c) => hexU32(c)),
  crop: SH.crop.map((c) => hexU32(c)),
  flower: SH.flower.map((c) => hexU32(c)),
  trunk: hexU32(SH.trunk[0]),
  scorch: SH.scorch.map((c) => hexU32(c)),
  bare: hexU32(SH.bare[0]),
};

/** Alpha of ground and street paving: blends with the terrain and stays out of the silhouette. */
const GROUND_A = 110;
/** Street width (px). */
const STREET_W = 4;
const STREET_A = 120;

const enum K { Empty = 0, Ground = 1, Street = 2, Wall = 3, Roof = 4, Leaf = 5, Water = 6, Detail = 7 }

class Raster {
  readonly px: Uint32Array;
  readonly kind: Uint8Array;
  constructor(readonly w: number, readonly h: number) {
    this.px = new Uint32Array(w * h);
    this.kind = new Uint8Array(w * h);
  }
  set(x: number, y: number, c: number, k: K) {
    x = Math.round(x);
    y = Math.round(y);
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return;
    this.px[y * this.w + x] = c;
    this.kind[y * this.w + x] = k;
  }
  k(x: number, y: number): number {
    x = Math.round(x);
    y = Math.round(y);
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return 255;
    return this.kind[y * this.w + x];
  }
  rect(x: number, y: number, w: number, h: number, c: number, k: K) {
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) this.set(x + i, y + j, c, k);
  }
  line(x0: number, y0: number, x1: number, y1: number, c: number, k: K) {
    const n = Math.max(1, Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0))));
    for (let s = 0; s <= n; s++) this.set(x0 + ((x1 - x0) * s) / n, y0 + ((y1 - y0) * s) / n, c, k);
  }
}

/** Small deterministic PRNG for layout jitter. */
function rand(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s >>>= 0;
    s ^= s >> 17;
    s ^= s << 5;
    s >>>= 0;
    return s / 4294967296;
  };
}

/** Footprint radius (sprite px, 4 px per tile) per tier. */
export const TIER_R = [0, 32, 38, 44, 50, 56, 64, 72, 84];

/** Ordinary houses: 20–27 px wide, up to 24 px tall in all (an 8×10 person reaches the eaves). */
export const HOUSE_W: [number, number] = [20, 27];
export const HOUSE_MAX_H = 24;

/** Dome radius for a building of width w (small on houses, big on grand halls). */
function domeR(w: number): number {
  return w >= 36 ? Math.min(9, Math.round(w / 4)) : w >= 26 ? 6 : Math.max(3, Math.round((w - 1) / 2) - 3);
}

/**
 * Ashborn spire houses are towers, not pyramids: a flat roof band, then a straight 5-px shaft
 * ASH_SHAFT rows tall, a small ASH_CAP-row cap, a needle and an ember (landmarks keep the spire).
 */
const ASH_SHAFT = 5;
const ASH_CAP = 3;
const ASH_TOWER_MAX_W = 33;

/** How many rows a pointed roof rises from its eave. */
function roofRise(roof: Roof, w: number, d: number): number {
  if (roof === "spire") return Math.min(10, Math.ceil(w * 0.6));
  if (roof === "tower") return Math.min(8, Math.ceil(w * 0.5));
  if (roof === "cone") return d + 4;
  return 0;
}

/** Rows a roof adds above the walls and the d roof rows (for lot-height checks). */
function roofExtra(roof: Roof, w: number, d: number, style: CityStyle): number {
  switch (roof) {
    case "dome": {
      const rx = domeR(w);
      return Math.max(0, Math.ceil(Math.max(2, rx * 0.95)) + 2 - Math.floor(d / 2)) + (w >= 36 ? 4 : 0);
    }
    case "cone": return roofRise(roof, w, d) + 1 - d;
    case "spire": return style === "ashborn" && w < ASH_TOWER_MAX_W ? ASH_SHAFT + ASH_CAP + 2 : roofRise(roof, w, d) - d + (style === "ashborn" ? 3 : 1);
    case "tower": return style === "stonekin" ? 1 : roofRise(roof, w, d) - d + 1;
    case "tent": return 2;
    default: return 1;
  }
}

// Palette slots.
const OUT = 0, GD = 1, GL = 2, WD = 3, WM = 4, WL = 5, RD = 6, RM = 7, RL = 8, BD = 9, BM = 10, BL = 11, AC = 12, AC2 = 13, TRIM = 14, WIN = 15;

interface Bld {
  x: number;
  /** Ground row of the front wall. */
  y: number;
  w: number;
  d: number;
  h: number;
  roof: Roof;
  /** 0 roof ramp A, 1 roof ramp B. */
  ramp: number;
  mirror: boolean;
  /** Light sandstone walls. */
  light?: boolean;
  district: string;
  chimney?: boolean;
  windcatcher?: boolean;
  garden?: boolean;
  columns?: boolean;
  arch?: boolean;
  /** 0 style walls, 1 terracotta (roof ramp), 2 whitewash. */
  wallTone?: number;
  /** Striped awning over the door. */
  awning?: boolean;
  /** Coloured shutters beside the windows. */
  shutters?: boolean;
  /** Placed as a landmark (keep, temple, hall, capitol, spire base…), not an ordinary house. */
  landmark?: boolean;
  /** Full height when something taller stands on it (the Ashborn spire). */
  rise?: number;
  /** Half-timbered walls (dark posts and a beam). */
  timber?: boolean;
  /** A hanging trade sign beside the door. */
  sign?: boolean;
  /** Flower boxes under the windows. */
  flowers?: boolean;
  /** A woodpile or crates against the wall. */
  pile?: boolean;
  /** A dormer window in a pitched roof. */
  dormer?: boolean;
  /** A dovecote or bell box on the ridge. */
  dovecote?: boolean;
  /** A glass skyscraper (Coreborn). */
  sky?: boolean;
}

/** Everything one city drawing needs. */
class Gen {
  readonly r: Raster;
  readonly P: number[];
  readonly art: CityArt;
  readonly sd: StyleData;
  /** Ground occupancy for layout (1 = taken). */
  readonly occ: Uint8Array;
  /** Streets for the "near a street" test. */
  readonly street: Uint8Array;
  readonly season: number;
  readonly wear: number;
  readonly lod: boolean;
  /** The town plan's central plaza (set by Town). */
  plazaBox: { x0: number; y0: number; x1: number; y1: number } | null = null;
  readonly blds: Bld[] = [];
  readonly trees: { x: number; y: number; s: number }[] = [];
  coastal = false;
  frame = 0;
  /** Width of the town's main avenue (px). */
  avenueW = 2;
  /** Built-up share of ordinary lots (ArtOpts.fill). */
  readonly fill: number;
  /** The town's finished buildings (ArtOpts.built), or null for a seeded handful. */
  readonly built: string[] | null;

  /** A building site: corner posts, a beam and a ladder, where a house will stand once the town grows. */
  site(x: number, y: number, w: number, hgt: number) {
    if (this.lod) return;
    const { r, P } = this;
    const hh = Math.max(4, Math.min(8, hgt - 2));
    for (const px of [x + 1, x + w - 2]) for (let k = 0; k < hh; k++) r.set(px, y - k, P[RD], K.Detail);
    for (let xx = x + 1; xx < x + w - 1; xx++) r.set(xx, y - hh + 1, P[RM], K.Detail);
    for (let k = 0; k < hh - 1; k += 2) r.set(x + 3, y - k, P[RL], K.Detail);
    for (let xx = x; xx < x + w; xx += 2) r.set(xx, y + 1, P[RL], K.Detail);
  }

  /** The town's real size tier (1–8): past 5 the art keeps tier 5's style on a wider footprint. */
  readonly size: number;
  constructor(readonly style: CityStyle, readonly tier: number, readonly R: number, readonly rnd: () => number,
    readonly dir: number, w: number, h: number, readonly ax: number, readonly ay: number, o: ArtOpts) {
    this.r = new Raster(w, h);
    this.sd = STYLE_DATA[style];
    this.P = this.sd.palette.map((c) => hexU32(c));
    this.occ = new Uint8Array(w * h);
    this.street = new Uint8Array(w * h);
    this.season = o.season ?? 1;
    this.wear = o.wear ?? 0;
    this.lod = !!o.lod;
    this.fill = o.fill ?? 1;
    this.built = o.built ?? null;
    this.size = Math.max(tier, Math.min(8, o.size ?? tier));
    this.art = {
      w, h, px: this.r.px, ax, ay, lights: [], smoke: [], flags: [], boats: [], crops: [], palms: [], laundry: [],
      fountains: [], bunting: [], avenue: null, streets: [], beasts: [], specials: [], districts: {}, px2: null, crowd: [], parade: null, footprints: [],
    };
    this.frame = o.frame ?? 0;
  }

  get vx() { return [1, 0, -1, 0][this.dir]; }
  get vy() { return [0, 1, 0, -1][this.dir]; }

  withA(c: number, a: number) { return ((c & 0xffffff) | (a << 24)) >>> 0; }

  take(x0: number, y0: number, x1: number, y1: number) {
    for (let y = Math.round(y0); y <= y1; y++)
      for (let x = Math.round(x0); x <= x1; x++) if (x >= 0 && y >= 0 && x < this.r.w && y < this.r.h) this.occ[y * this.r.w + x] = 1;
  }
  // ------------------------------------------------------------------ ground & streets
  ground(f: number, tone = GL) {
    const { r, P, R, ax, ay, rnd } = this;
    const rx = R * 1.05 * f + 3;
    const ry = (R + 2) * f + 3;
    for (let y = Math.floor(ay - ry - 1); y <= ay + ry + 1; y++)
      for (let x = Math.floor(ax - rx - 1); x <= ax + rx + 1; x++) {
        const dx = (x - ax) / rx;
        const dy = (y - ay) / ry;
        // A rounded square (superellipse): towns are laid out on a street grid.
        const d = Math.sqrt(dx ** 4 + dy ** 4);
        if (d > 1) continue;
        // Soft, ragged edge.
        if (d > 0.78 && rnd() < (d - 0.78) * 4) continue;
        const c = (x * 7 + y * 13) % 11 === 0 || (d > 0.7 && rnd() < 0.3) ? P[tone === GL ? GD : GL] : P[tone];
        r.set(x, y, this.withA(c, GROUND_A), K.Ground);
      }
  }

  /** A street segment `wd` px wide (paving; reserved from building). */
  road(x0: number, y0: number, x1: number, y1: number, wd: number, main = false) {
    const { r, P } = this;
    const n = Math.max(1, Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0))));
    for (let s = 0; s <= n; s++) {
      const x = Math.round(x0 + ((x1 - x0) * s) / n);
      const y = Math.round(y0 + ((y1 - y0) * s) / n);
      for (let j = 0; j < wd; j++)
        for (let i = 0; i < wd; i++) {
          const xx = x + i - (wd >> 1);
          const yy = y + j - (wd >> 1);
          if (xx < 0 || yy < 0 || xx >= r.w || yy >= r.h) continue;
          const c = main && (i + j + s) % 5 === 0 ? P[GL] : P[GD];
          r.set(xx, yy, this.withA(c, STREET_A), K.Street);
          this.street[yy * r.w + xx] = 1;
          this.occ[yy * r.w + xx] = 1;
        }
    }
    const xs = Math.round(Math.min(x0, x1)) - (wd >> 1);
    const ys = Math.round(Math.min(y0, y1)) - (wd >> 1);
    this.art.streets.push({ x: xs, y: ys, w: Math.round(Math.abs(x1 - x0)) + wd, h: Math.round(Math.abs(y1 - y0)) + wd });
  }

  /** Paved rectangular plaza (checker paving, a pale kerb) reserved from building. */
  plazaRect(x0: number, y0: number, x1: number, y1: number) {
    const { r, P } = this;
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++) {
        if (x < 0 || y < 0 || x >= r.w || y >= r.h) continue;
        const edge = x === x0 || x === x1 || y === y0 || y === y1;
        const c = edge ? P[WL] : ((x >> 1) + (y >> 1)) % 2 ? P[GL] : P[GD];
        r.set(x, y, this.withA(c, edge ? 200 : STREET_A + 10), K.Street);
        this.occ[y * r.w + x] = 1;
        this.street[y * r.w + x] = 1;
      }
    this.art.streets.push({ x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 });
  }

  lamp(x: number, y: number) {
    if (this.lod) return;
    const { r, P } = this;
    x = Math.round(x);
    y = Math.round(y);
    if (r.k(x, y) > K.Street || r.k(x, y - 4) > K.Street) return;
    for (let k = 0; k < 4; k++) r.set(x, y - k, P[OUT], K.Detail);
    r.set(x - 1, y - 4, P[OUT], K.Detail);
    r.set(x + 1, y - 4, P[OUT], K.Detail);
    r.set(x, y - 4, P[TRIM], K.Detail);
    r.set(x, y - 5, P[OUT], K.Detail);
    this.art.lights.push({ x, y: y - 4, c: "#ffe2a0", r: 2.5 });
  }

  // ------------------------------------------------------------------ buildings
  draw(b: Bld) {
    const { r, P } = this;
    const { x, y, w, d, h } = b;
    const top = y - h + 1; // first wall row
    const ry0 = top - d; // first roof row
    const ry1 = top - 1; // eave row
    const [wd, wm, wl] = b.wallTone === 2 ? [P[WM], P[AC2], P[AC2]] : b.wallTone === 1 ? [P[RD], P[RM], P[RL]] : b.light ? [P[WM], P[WL], P[WL]] : [P[WD], P[WM], P[WL]];
    const [rd, rm, rl] = b.ramp ? [P[BD], P[BM], P[BL]] : [P[RD], P[RM], P[RL]];
    if (this.lod) {
      if (b.roof === "tent") {
        for (let j = 0; j < d + h; j++) {
          const inset = Math.floor((d + h - j) / 3);
          r.rect(x + inset, ry0 + j, Math.max(1, w - inset * 2), 1, P[AC], K.Roof);
        }
        return;
      }
      r.rect(x, top, w, h, wd, K.Wall);
      r.rect(x, ry0, w, d, b.roof === "flat" && this.style === "dunewalkers" ? wl : rm, K.Roof);
      return;
    }
    if (this.style === "xyl") return xylPod(this, b);
    if (this.style === "coreborn") return glassBlock(this, b);
    // Ground shadow (bottom-right).
    for (let yy = ry0 + 2; yy <= y + 1; yy++) this.shade(x + w, yy);
    for (let xx = x + 1; xx <= x + w; xx++) this.shade(xx, y + 1);
    if (b.roof === "tent") {
      this.tent(x, y, w, d + h);
      return;
    }
    // Walls.
    for (let yy = top; yy <= y; yy++)
      for (let xx = x; xx < x + w; xx++) {
        const c = yy === y ? wd : xx === x ? wl : xx === x + w - 1 ? wd : wm;
        r.set(xx, yy, c, K.Wall);
      }
    if (b.timber && h >= 5) {
      // Half-timbering: dark posts between the window bays and a beam under the eaves.
      for (let xx = x + 4; xx < x + w - 2; xx += 4) for (let yy = top; yy < y; yy++) r.set(xx, yy, P[RD], K.Wall);
      for (let xx = x; xx < x + w; xx++) r.set(xx, top, P[RD], K.Wall);
    }
    const dx = this.doorX(b);
    const doorH = Math.max(2, Math.min(4, h - 2));
    if (b.columns) {
      // Colonnade: lit 1-px columns with shaded gaps, under a pale lintel and over a plinth.
      for (let xx = x + 1; xx < x + w - 1; xx++) for (let yy = top + 2; yy < y; yy++) r.set(xx, yy, (xx - x) % 3 === 1 ? P[WL] : P[WIN], K.Wall);
      r.rect(x, top, w, 2, P[WL], K.Wall);
      for (let xx = x + 1; xx < x + w; xx += 3) r.set(xx, top + 1, wm, K.Wall);
      r.rect(x, y, w, 1, wm, K.Wall);
      for (let xx = x + 3; xx < x + w - 1; xx += 6) this.art.lights.push({ x: xx, y: top + 3, c: "#ffd27a", r: 1.5 });
    } else {
      // 2×2 windows every 4 px, a pale sill under each; rows every 4 px.
      const rows = h >= 5 ? Math.max(1, Math.floor((h - 1) / 4)) : h >= 4 ? 1 : 0;
      for (let k = 0; k < rows; k++) {
        const wy = top + 1 + k * 4;
        if (wy + 2 > y) continue;
        for (let xx = x + 2; xx + 1 < x + w - 1; xx += 4) {
          if (xx + 1 >= dx - 1 && xx <= dx + 2 && wy + 1 >= y - doorH) continue;
          r.rect(xx, wy, 2, 2, P[WIN], K.Wall);
          if (wy + 2 < y) { r.set(xx, wy + 2, wl, K.Wall); r.set(xx + 1, wy + 2, wl, K.Wall); }
          if (b.flowers && wy + 2 < y) { r.set(xx, wy + 2, S.flower[(xx >> 2) % S.flower.length], K.Detail); r.set(xx + 1, wy + 2, S.leaf[2], K.Detail); }
          if (b.shutters) {
            const sc = b.ramp ? P[RM] : P[BM];
            for (const sx of [xx - 1, xx + 2]) if (sx > x && sx < x + w - 1) { r.set(sx, wy, sc, K.Wall); r.set(sx, wy + 1, sc, K.Wall); }
          }
          if (((xx * 31 + wy * 17) >>> 0) % 3 !== 0) this.art.lights.push({ x: xx, y: wy, c: this.style === "ashborn" ? "#ff8a3a" : "#ffd27a", r: 1.5 });
        }
      }
      // Door: 2 px wide; arched (a pale lintel) in the south.
      r.rect(dx, y - doorH + 1, 2, doorH, P[WIN], K.Wall);
      if (b.arch) {
        r.set(dx - 1, y - doorH, wl, K.Wall);
        r.set(dx + 2, y - doorH, wl, K.Wall);
        r.set(dx, y - doorH, wl, K.Wall);
        r.set(dx + 1, y - doorH, wl, K.Wall);
        r.set(dx, y - doorH + 1, wm, K.Wall);
      }
      if (b.sign && h >= 5) {
        // Trade sign on an iron bracket, on the side away from the house corner.
        const sx = b.mirror ? dx - 3 : dx + 3;
        const sy = y - doorH - 1;
        r.set(sx, sy, P[OUT], K.Detail);
        r.set(sx + (b.mirror ? -1 : 1), sy, P[OUT], K.Detail);
        const bx = b.mirror ? sx - 2 : sx + 1;
        r.rect(bx, sy + 1, 2, 2, P[AC], K.Detail);
        r.set(bx + ((x + y) & 1), sy + 1, P[TRIM], K.Detail);
      }
      if (b.pile && w >= 10) {
        // Woodpile (log ends) or crates against the wall, away from the door.
        const px0 = b.mirror ? x + 1 : x + w - 4;
        const logs = ((x * 7 + y) & 1) === 0;
        for (let k = 0; k < 3; k++) for (let j = 0; j < 2; j++) r.set(px0 + k, y - j, logs ? ((k + j) % 2 ? P[RL] : P[RM]) : j === 1 ? P[RL] : P[RD], K.Detail);
      }
      if (b.awning && h >= 4) {
        const ay = y - doorH - (b.arch ? 2 : 1);
        for (let k = -2; k <= 3; k++) r.set(dx + k, ay, (dx + k) % 2 ? P[AC] : P[AC2], K.Detail);
        for (let k = -1; k <= 2; k++) r.set(dx + k, ay + 1, (dx + k) % 2 ? P[AC2] : P[AC], K.Detail);
      }
    }
    // Roofs.
    switch (b.roof) {
      case "flat": {
        const adobe = this.style === "dunewalkers";
        const [fd, fm, fl] = adobe ? [wd, wm, wl] : [rd, rm, rl];
        for (let yy = ry0; yy <= ry1; yy++)
          for (let xx = x; xx < x + w; xx++) r.set(xx, yy, yy === ry1 ? fd : yy === ry0 || xx === x ? fl : fm, K.Roof);
        if (adobe) {
          // Parapet rim and roof-beam ends.
          for (let xx = x; xx < x + w; xx++) r.set(xx, ry0 - 1, wl, K.Roof);
          if (!b.light) for (let xx = x + 1; xx < x + w; xx += 3) r.set(xx, top, P[GD], K.Wall);
          if (b.garden && w >= 8 && d >= 3) {
            for (let xx = x + 1; xx < x + w - 1; xx++) if ((xx + ry0) % 2 === 0) r.set(xx, ry0 + 1, S.leaf[2], K.Leaf);
            r.set(x + 1, ry0, S.leaf[1], K.Leaf);
            r.set(x + w - 2, ry0 + 1, S.flower[0], K.Leaf);
          }
        }
        if (b.windcatcher) {
          const wx = b.mirror ? x + 2 : x + w - 5;
          r.rect(wx, ry0 - 5, 3, 5, wm, K.Wall);
          r.rect(wx, ry0 - 5, 1, 5, wl, K.Wall);
          r.set(wx + 1, ry0 - 4, P[WIN], K.Wall);
          r.set(wx + 1, ry0 - 3, P[WIN], K.Wall);
          r.rect(wx, ry0 - 6, 3, 1, wl, K.Wall);
        }
        break;
      }
      case "dome": {
        for (let yy = ry0; yy <= ry1; yy++) for (let xx = x; xx < x + w; xx++) r.set(xx, yy, yy === ry1 ? wd : yy === ry0 ? wl : wm, K.Roof);
        const grand = w >= 36;
        this.dome(x + (w - 1) / 2, ry0 + Math.floor(d / 2), domeR(w));
        if (grand) {
          // Grand hall: corner pavilions with small domes.
          for (const px of [x + 1, x + w - 6]) {
            r.rect(px, ry0 - 4, 5, 5, wl, K.Wall);
            r.rect(px + 4, ry0 - 3, 1, 4, wm, K.Wall);
            r.set(px + 2, ry0 - 2, P[WIN], K.Wall);
            this.dome(px + 2, ry0 - 4, 2.4);
          }
        }
        break;
      }
      case "gable":
      case "hip":
      case "thatch": {
        const ridge = ry0 + Math.floor((d - 1) / 2);
        const th = b.roof === "thatch";
        for (let yy = ry0; yy <= ry1; yy++)
          for (let xx = x - (th ? 1 : 0); xx < x + w + (th ? 1 : 0); xx++) {
            if (b.roof === "hip" && (xx === x || xx === x + w - 1) && (yy === ry0 || yy === ry1)) continue;
            if (th && (xx < x || xx >= x + w) && (yy < ry1 || (xx + yy) % 2)) continue;
            let c = yy <= ridge ? rl : rm;
            if (yy === ry1) c = rd;
            else if (yy > ridge && (xx * 3 + yy) % 4 === 0) c = rd;
            if (th && yy <= ridge && (xx + yy * 2) % 5 === 0) c = rm;
            r.set(xx, yy, c, K.Roof);
          }
        // A ridge line one row up gives the roof some height.
        for (let xx = x + 1; xx < x + w - 1; xx++) r.set(xx, ry0 - 1, rl, K.Roof);
        if (b.chimney) {
          const cx = b.mirror ? x + 2 : x + w - 4;
          r.rect(cx, ry0 - 3, 2, 3, wd, K.Wall);
          r.set(cx, ry0 - 3, wm, K.Wall);
          r.set(cx + 1, ry0 - 3, wm, K.Wall);
          this.art.smoke.push({ x: cx, y: ry0 - 4 });
        }
        if (b.dormer && d >= 4 && w >= 10) {
          // A little gabled window set into the roof slope.
          const ox = x + (b.mirror ? w - 7 : 4);
          r.rect(ox, ridge + 1, 3, 2, rl, K.Roof);
          r.set(ox + 1, ridge + 2, P[WIN], K.Roof);
          r.set(ox + 1, ridge, rl, K.Roof);
          if (((ox * 13) >>> 0) % 2) this.art.lights.push({ x: ox + 1, y: ridge + 2, c: "#ffd27a", r: 1 });
        }
        if (b.dovecote && w >= 8) {
          // Dovecote / bell box on the ridge.
          const ox = x + (w >> 1) - 1;
          r.rect(ox, ry0 - 3, 3, 2, wm, K.Wall);
          r.set(ox + 1, ry0 - 2, P[WIN], K.Wall);
          for (let k = -1; k <= 3; k++) r.set(ox + k, ry0 - 4, k === -1 || k === 3 ? rd : rl, K.Roof);
        }
        break;
      }
      case "cone": {
        const cx = x + (w - 1) / 2;
        const hh = roofRise(b.roof, w, d);
        for (let j = 0; j <= hh; j++) {
          const half = ((w + 1) / 2) * Math.min(1, (j + 1) / hh);
          for (let xx = Math.round(cx - half); xx <= Math.round(cx + half); xx++) r.set(xx, ry1 - hh + j, xx < cx - half / 3 ? rl : xx > cx + half / 2 ? rd : rm, K.Roof);
        }
        break;
      }
      case "tower":
      case "spire": {
        const cx = x + (w - 1) / 2;
        if (this.style === "stonekin" && b.roof === "tower") {
          // Crenellated top.
          r.rect(x, ry0, w, d, P[WL], K.Roof);
          r.rect(x + 1, ry0 + 1, w - 2, d - 2, P[WM], K.Roof);
          for (let xx = x; xx < x + w; xx += 2) r.set(xx, ry0 - 1, P[WL], K.Roof);
          break;
        }
        if (this.style === "ashborn" && b.roof === "spire" && w < ASH_TOWER_MAX_W) {
          // Flat basalt roof band with a lit rim.
          for (let yy = ry0; yy <= ry1; yy++)
            for (let xx = x; xx < x + w; xx++) r.set(xx, yy, yy === ry1 ? rd : yy === ry0 || xx === x ? rl : rm, K.Roof);
          // The shaft: 5 px, straight, lit from the left, with a glowing slit.
          const sx = Math.round(cx) - 2;
          const st = ry0 - ASH_SHAFT;
          for (let yy = st; yy < ry0; yy++)
            for (let i = 0; i < 5; i++) r.set(sx + i, yy, i === 0 ? wl : i === 4 ? wd : wm, K.Wall);
          r.set(sx + 2, st + 1, P[AC], K.Detail);
          r.set(sx + 2, st + 2, P[AC], K.Detail);
          // A small cap: a 7-px overhang, then 5 and 3 px.
          for (let i = -1; i <= 5; i++) r.set(sx + i, st - 1, i <= 0 ? rl : i >= 4 ? rd : rm, K.Roof);
          for (let i = 0; i <= 4; i++) r.set(sx + i, st - 2, i === 0 ? rl : i === 4 ? rd : rm, K.Roof);
          for (let i = 1; i <= 3; i++) r.set(sx + i, st - 3, i === 1 ? rl : i === 3 ? rd : rm, K.Roof);
          // Needle and ember.
          r.set(sx + 2, st - 4, P[RD], K.Roof);
          r.set(sx + 2, st - 5, P[AC], K.Detail);
          this.art.lights.push({ x: sx + 2, y: st - 5, c: "#ff5a1f", r: 2 });
          this.art.lights.push({ x: sx + 2, y: st + 1, c: "#ff7a2a", r: 1.5 });
          break;
        }
        const hh = roofRise(b.roof, w, d);
        for (let j = 0; j <= hh; j++) {
          const half = ((w + 0.5) / 2) * (j / hh);
          for (let xx = Math.round(cx - half); xx <= Math.round(cx + half); xx++) r.set(xx, ry1 - hh + j + 1, xx <= cx - half / 3 ? rl : xx > cx + half / 3 ? rd : rm, K.Roof);
        }
        if (this.style === "ashborn") {
          // A needle and an ember on top.
          r.set(Math.round(cx), ry1 - hh, P[RD], K.Roof);
          r.set(Math.round(cx), ry1 - hh - 1, P[RD], K.Roof);
          r.set(Math.round(cx), ry1 - hh - 2, P[AC], K.Detail);
          this.art.lights.push({ x: Math.round(cx), y: ry1 - hh - 2, c: "#ff5a1f", r: 2 });
        }
        break;
      }
    }
    // Wear: cracks and patched roofs.
    if (this.wear >= 1) {
      const n = this.wear * 6;
      for (let k = 0; k < n; k++) {
        const xx = x + Math.floor(this.rnd() * w);
        const yy = top + Math.floor(this.rnd() * h);
        if (r.k(xx, yy) === K.Wall) r.set(xx, yy, wd, K.Wall);
        const ry = ry0 + Math.floor(this.rnd() * d);
        if (this.wear >= 2 && r.k(xx, ry) === K.Roof) r.set(xx, ry, b.ramp ? P[RM] : P[BM], K.Roof);
      }
      if (this.wear >= 2 && this.rnd() < 0.6) {
        for (let k = 1; k <= 4; k++) r.set(x + (k & 1), y - k, S.leaf[1 + (k & 1)], K.Leaf); // ivy
      }
    }
  }

  doorX(b: Bld) {
    return b.mirror ? b.x + b.w - 5 : b.x + 3;
  }

  shade(x: number, y: number) {
    const k = this.r.k(x, y);
    if (k === K.Ground || k === K.Street) this.r.set(x, y, this.withA(this.P[OUT], 150), k);
    else if (k === K.Empty) this.r.set(x, y, this.withA(this.P[OUT], 70), K.Ground);
  }

  dome(cx: number, base: number, rx: number) {
    const { r, P } = this;
    const ry = Math.max(2, rx * 0.95);
    for (let yy = Math.floor(base - ry); yy <= base; yy++)
      for (let xx = Math.floor(cx - rx); xx <= Math.ceil(cx + rx); xx++) {
        const nx = (xx - cx) / (rx + 0.5);
        const ny = (yy - base) / (ry + 0.5);
        if (nx * nx + ny * ny > 1) continue;
        const nz = Math.sqrt(Math.max(0, 1 - nx * nx - ny * ny));
        const l = (-nx - ny + nz) / 1.73;
        r.set(xx, yy, l > 0.72 ? P[BL] : l > 0.32 ? P[BM] : P[BD], K.Roof);
      }
    // Drum trim and a gold finial.
    for (let xx = Math.ceil(cx - rx); xx <= Math.floor(cx + rx); xx++) r.set(xx, base, P[TRIM], K.Detail);
    r.set(Math.round(cx), Math.floor(base - ry) - 1, P[TRIM], K.Detail);
    r.set(Math.round(cx), Math.floor(base - ry) - 2, P[TRIM], K.Detail);
  }

  tent(x: number, y: number, w: number, hh: number) {
    const { r, P } = this;
    const cx = x + (w - 1) / 2;
    for (let j = 0; j <= hh; j++) {
      const half = ((w + 1) / 2) * (j / hh);
      for (let xx = Math.round(cx - half); xx <= Math.round(cx + half); xx++) {
        const stripe = Math.floor((xx - (cx - half)) / 2) % 2 === 0;
        const shaded = xx > cx + half * 0.35;
        const c = stripe ? (shaded ? P[RD] : P[AC]) : shaded ? P[WD] : P[AC2];
        r.set(xx, y - hh + j, c, K.Roof);
      }
    }
    const dc = Math.round(cx);
    for (let k = 0; k < 3; k++) for (let j = -1; j <= 0; j++) if (k < 2 || j === 0) r.set(dc + j + (k === 2 ? 0 : 0), y - k, P[WIN], K.Wall);
    r.set(dc, y - hh - 1, P[TRIM], K.Detail);
    r.set(dc, y - hh - 2, P[TRIM], K.Detail);
    this.art.lights.push({ x: dc, y: y - 1, c: "#ffb050", r: 1.5 });
  }

  // ------------------------------------------------------------------ nature
  tree(x: number, y: number, s: number) {
    if (this.lod) {
      this.r.rect(x - s, y - s * 2, s * 2, s * 2 - 1, S.leaf[1], K.Leaf);
      return;
    }
    const { r } = this;
    const winter = this.season === 3 && this.style !== "dunewalkers";
    const tones = this.season === 2 ? S.autumn : S.leaf;
    const tk = s >= 4 ? 3 : 2;
    for (let k = 0; k < tk; k++) {
      r.set(x, y - k, S.trunk, K.Detail);
      if (s >= 5) r.set(x + 1, y - k, S.bare, K.Detail);
    }
    for (let xx = x - 1; xx <= x + s; xx++) this.shade(xx, y + 1);
    const cy = y - tk + 1 - s;
    if (winter) {
      // Bare branches with snow on top.
      r.line(x, y - 1, x, cy - s + 1, S.bare, K.Detail);
      r.line(x, cy, x - s + 1, cy - s + 1, S.bare, K.Detail);
      r.line(x, cy + 1, x + s - 1, cy - s + 2, S.bare, K.Detail);
      r.set(x - s + 1, cy - s, S.snow[0], K.Detail);
      r.set(x + s - 1, cy - s + 1, S.snow[0], K.Detail);
      r.set(x, cy - s, S.snow[0], K.Detail);
      return;
    }
    for (let yy = cy - s; yy <= cy + s; yy++)
      for (let xx = x - s; xx <= x + s; xx++) {
        const dx = (xx - x) / (s + 0.5);
        const dy = (yy - cy) / (s + 0.5);
        if (dx * dx + dy * dy > 1) continue;
        const l = -dx - dy + ((xx * 5 + yy * 3) % 7 === 0 ? -0.6 : 0);
        r.set(xx, yy, l > 0.55 ? tones[2] : l > -0.45 ? tones[1] : tones[0], K.Leaf);
      }
    if (this.season === 0 && s >= 2) {
      r.set(x - 1, cy - 1, S.flower[0], K.Detail);
      r.set(x + 1, cy + 1, S.flower[1], K.Detail);
      if (s >= 4) { r.set(x + 2, cy - 2, S.flower[0], K.Detail); r.set(x - 2, cy + 2, S.flower[1], K.Detail); }
    }
  }

  /** Date palm: ringed, leaning trunk; drooping fronds; dates. Frame 1 sways the crown. */
  palm(x: number, y: number, h: number) {
    const { r } = this;
    if (this.lod) {
      r.rect(x - 4, y - h - 1, 9, 3, S.leaf[1], K.Leaf);
      return;
    }
    const sway = this.frame ? 1 : 0;
    const lean = ((x * 7 + y) & 1) ? 1 : -1;
    for (let k = 1; k <= 4; k++) this.shade(x + k, y + 1);
    for (let k = 0; k <= h; k++) {
      const f = k / h;
      const ox = Math.round(lean * f * f * 2 + sway * f * f);
      r.set(x + ox, y - k, k % 2 ? S.trunk : S.bare, K.Detail);
    }
    const tx = x + Math.round(lean * 2 + sway);
    const ty = y - h;
    const L = this.season === 2 ? [S.crop[0], S.leaf[0], S.crop[1]] : S.leaf;
    // Seven drooping fronds (the outer ones sway).
    const fr: [number, number][][] = [
      [[-1, 0], [-2, 0], [-3, 0], [-4, 1], [-5, 1], [-6, 2], [-6, 3]],
      [[1, 0], [2, 0], [3, 0], [4, 1], [5, 1], [6, 2], [6, 3]],
      [[-1, -1], [-2, -1], [-3, -2], [-4, -2], [-5, -2]],
      [[1, -1], [2, -1], [3, -2], [4, -2], [5, -2]],
      [[0, -1], [0, -2], [-1, -3]],
      [[-1, 1], [-2, 2], [-3, 3]],
      [[1, 1], [2, 2], [3, 3]],
    ];
    fr.forEach((pts, i) =>
      pts.forEach(([dx, dy], j) => r.set(tx + dx + (j >= 3 ? sway : 0), ty + dy + (j >= 5 && sway && i < 2 ? -1 : 0), L[j === 0 ? 2 : i < 2 || i > 4 ? 0 : 1], K.Leaf)));
    r.set(tx, ty + 1, this.P[RM], K.Detail);
    r.set(tx + 1, ty + 1, this.P[RD], K.Detail);
    r.set(tx - 1, ty + 1, this.P[RD], K.Detail);
    if (this.season === 0) r.set(tx - 1, ty + 2, S.flower[0], K.Detail);
  }

  /** Low garden bed (flowers in spring, green in summer, gold in autumn, white in winter). */
  garden(x: number, y: number, w: number) {
    const { r } = this;
    for (let xx = x; xx < x + w; xx++) {
      const c = this.season === 3 ? S.snow[xx & 1] : this.season === 2 ? S.autumn[1 + (xx & 1)] : (xx & 1) && this.season === 0 ? S.flower[(xx >> 1) & 1] : S.leaf[1 + (xx & 1)];
      r.set(xx, y, c, K.Leaf);
      if ((xx & 1) === 0) r.set(xx, y - 1, this.season === 3 ? S.snow[0] : S.leaf[2], K.Leaf);
    }
  }

  field(x: number, y: number, w: number, h: number) {
    const { r } = this;
    x = Math.round(x);
    y = Math.round(y);
    for (let yy = y; yy < y + h; yy++)
      for (let xx = x; xx < x + w; xx++) {
        const row = (yy - y) % 2 === 0;
        const c = this.season === 3 ? S.snow[row ? 0 : 1] : this.season === 2 ? (row ? S.crop[0] : this.P[GD]) : this.season === 0 ? (row ? S.leaf[2] : this.P[GD]) : row ? S.crop[1] : S.crop[0];
        r.set(xx, yy, this.withA(c, row ? 200 : 120), K.Ground);
      }
    this.take(x, y, x + w - 1, y + h - 1);
    if (this.season !== 3) this.art.crops.push({ x, y, w, h });
  }

  pool(cx: number, cy: number, rx: number, ry: number, rim = true) {
    const { r, P } = this;
    for (let y = Math.floor(cy - ry) - 1; y <= cy + ry + 1; y++)
      for (let x = Math.floor(cx - rx) - 1; x <= cx + rx + 1; x++) {
        const dx = (x - cx) / rx;
        const dy = (y - cy) / ry;
        const d = dx * dx + dy * dy;
        if (d <= 1) r.set(x, y, this.season === 3 && this.style !== "dunewalkers" ? S.snow[1] : d < 0.35 ? S.water[0] : y < cy && x < cx ? S.water[2] : S.water[1], K.Water);
        else if (rim && d <= 1.7) r.set(x, y, P[WL], K.Detail);
      }
    this.take(Math.floor(cx - rx - 1), Math.floor(cy - ry - 1), Math.ceil(cx + rx + 1), Math.ceil(cy + ry + 1));
    this.art.fountains.push({ x: cx, y: cy, r: rx });
  }

  flag(x: number, y: number, hgt: number, big = false) {
    if (this.lod) return;
    this.r.line(x, y, x, y - hgt, this.P[OUT], K.Detail);
    this.r.set(x, y - hgt - 1, this.P[TRIM], K.Detail);
    this.art.flags.push({ x, y: y - hgt, big });
  }

  /** Detail drawn after the buildings (steps, chimneys, stalls). */
  readonly post: (() => void)[] = [];

  // ------------------------------------------------------------------ finish
  /** Draw everything placed, back to front. */
  render() {
    const items: { y: number; f: () => void }[] = [];
    for (const b of this.blds) items.push({ y: b.y, f: () => this.draw(b) });
    for (const t of this.trees) items.push({ y: t.y, f: () => this.tree(t.x, t.y, t.s) });
    for (const p of this.art.palms) items.push({ y: p.y, f: () => this.palm(p.x, p.y, p.h) });
    items.sort((a, b) => a.y - b.y);
    for (const it of items) it.f();
    for (const f of this.post) f();
  }

  /** Winter: snow on roofs and open ground (deserts only frost a little). */
  snow() {
    if (this.season !== 3 || this.lod) return;
    const { r, P } = this;
    const frost = this.style === "dunewalkers";
    const hot = this.style === "ashborn";
    const lt = new Set([P[RL], P[RM], P[BL], P[BM], P[WL]]);
    for (let y = 0; y < r.h; y++)
      for (let x = 0; x < r.w; x++) {
        const i = y * r.w + x;
        const k = r.kind[i];
        if (k === K.Roof) {
          const above = y > 0 ? r.kind[i - r.w] : K.Empty;
          if (frost && (above === K.Roof || (x + y) % 2)) continue;
          if (lt.has(r.px[i]) || above !== K.Roof) r.px[i] = (x + y) % 5 === 0 ? S.snow[1] : S.snow[0];
        } else if (k === K.Ground && !hot && !frost) {
          r.px[i] = this.withA((x * 3 + y) % 4 === 0 ? S.snow[1] : S.snow[0], 150);
        }
      }
  }

  /** Soft outline: the style's darkest tint around every structure. */
  outline() {
    const { r, P } = this;
    const src = r.kind.slice();
    const isS = (x: number, y: number) => x >= 0 && y >= 0 && x < r.w && y < r.h && src[y * r.w + x] >= K.Wall;
    for (let y = 0; y < r.h; y++)
      for (let x = 0; x < r.w; x++) {
        const k = src[y * r.w + x];
        if (k >= K.Wall) continue;
        if (isS(x - 1, y) || isS(x + 1, y) || isS(x, y - 1) || isS(x, y + 1)) {
          r.px[y * r.w + x] = P[OUT];
          r.kind[y * r.w + x] = K.Detail;
        }
      }
  }

  /** Crop to the drawn pixels (anchors shift with the crop). */
  crop(): CityArt {
    const { r, art } = this;
    let x0 = r.w, y0 = r.h, x1 = -1, y1 = -1;
    for (let y = 0; y < r.h; y++)
      for (let x = 0; x < r.w; x++)
        if (r.px[y * r.w + x] >>> 24) {
          if (x < x0) x0 = x;
          if (x > x1) x1 = x;
          if (y < y0) y0 = y;
          if (y > y1) y1 = y;
        }
    // Keep room for palms, flags, boats and beasts drawn live.
    for (const p of art.palms) {
      y0 = Math.min(y0, p.y - p.h - 5);
      x0 = Math.min(x0, p.x - 10);
      x1 = Math.max(x1, p.x + 12);
    }
    for (const f of art.flags) {
      y0 = Math.min(y0, f.y - 2);
      x1 = Math.max(x1, f.x + 10);
    }
    for (const b of [...art.boats, ...art.beasts]) {
      x0 = Math.min(x0, b.x - 10);
      x1 = Math.max(x1, b.x + 10);
      y0 = Math.min(y0, b.y - 16);
      y1 = Math.max(y1, b.y + 4);
    }
    x0 = Math.max(0, x0 - 1);
    y0 = Math.max(0, y0);
    x1 = Math.min(r.w - 1, x1 + 1);
    y1 = Math.min(r.h - 1, y1 + 1);
    const w = x1 - x0 + 1;
    const h = y1 - y0 + 1;
    const px = new Uint32Array(w * h);
    for (let y = 0; y < h; y++) px.set(r.px.subarray((y + y0) * r.w + x0, (y + y0) * r.w + x0 + w), y * w);
    const mv = <T extends { x: number; y: number }>(a: T[]) => a.map((p) => ({ ...p, x: p.x - x0, y: p.y - y0 }));
    art.crowd = this.lod ? [] : this.crowdSpots();
    const pl = this.lod ? null : this.paradeLine();
    return {
      ...art, w, h, px, ax: art.ax - x0, ay: art.ay - y0,
      lights: mv(art.lights), smoke: mv(art.smoke), flags: mv(art.flags), boats: mv(art.boats), crops: mv(art.crops), palms: mv(art.palms),
      fountains: mv(art.fountains), beasts: mv(art.beasts), streets: mv(art.streets), crowd: mv(art.crowd),
      parade: pl && { x0: pl.x0 - x0, x1: pl.x1 - x0, y: pl.y - y0 },
      footprints: this.blds.map((b) => ({ x: b.x - x0, y: b.y - b.h - b.d + 1 - y0, w: b.w, h: b.h + b.d })),
      laundry: art.laundry.map((l) => ({ x0: l.x0 - x0, x1: l.x1 - x0, y: l.y - y0 })),
      bunting: art.bunting.map((b) => ({ x0: b.x0 - x0, y0: b.y0 - y0, x1: b.x1 - x0, y1: b.y1 - y0 })),
      avenue: art.avenue && { x0: art.avenue.x0 - x0, y0: art.avenue.y0 - y0, x1: art.avenue.x1 - x0, y1: art.avenue.y1 - y0 },
    };
  }

  /** The plaza's parade line (see CityArt.parade), in raster coordinates. */
  paradeLine(): { x0: number; x1: number; y: number } | null {
    const p = this.plazaBox;
    if (!p) return null;
    const { r } = this;
    // Feet on two paved rows; the body may pass in front of ground, paving and small props
    // (lamps, flag poles), never in front of a building, stall, tree or water.
    const ok = (x: number, y: number) => {
      for (let i = -3; i <= 3; i++) {
        if (r.k(x + i, y) !== K.Street || r.k(x + i, y - 1) !== K.Street) return false;
        for (let yy = y - 6; yy <= y - 2; yy++) {
          const k = r.k(x + i, yy);
          if (k === K.Wall || k === K.Roof || k === K.Leaf || k === K.Water) return false;
        }
      }
      return true;
    };
    // Rows on the plaza first; a plaza filled by a pool or a bazaar (the oasis) uses the paving
    // just above or below it, the edge of the same square.
    let best: { x0: number; x1: number; y: number } | null = null;
    let bestScore = -1;
    for (let y = p.y1 + 4; y >= p.y0 - 6; y--) {
      const on = y >= p.y0 + 1 && y <= p.y1;
      let run = -1;
      for (let x = p.x0 - 3; x <= p.x1 + 4; x++) {
        if (x <= p.x1 + 3 && ok(x, y)) {
          if (run < 0) run = x;
          continue;
        }
        if (run >= 0) {
          // A run that holds two marchers (8 px) on the plaza itself beats a longer one beside it.
          const len = x - run;
          const score = Math.min(len, 34) + (on && len >= 8 ? 8 : 0);
          if (score > bestScore) { bestScore = score; best = { x0: run, x1: x - 1, y }; }
          run = -1;
        }
      }
    }
    // Two marchers or none: a lone figure is just a passer-by.
    return best && best.x1 - best.x0 + 1 >= PARADE_STEP + 1 ? best : null;
  }

  /** Standing spots for townsfolk (see CityArt.crowd), in raster coordinates. */
  crowdSpots(): { x: number; y: number }[] {
    const { r, ax, ay } = this;
    const out: { x: number; y: number }[] = [];
    const pick = (ok: (x: number, y: number) => boolean, want: number) => {
      const cand: { x: number; y: number; d: number }[] = [];
      for (let y = 7; y < r.h; y++) for (let x = 3; x < r.w - 4; x++) if (ok(x, y)) cand.push({ x, y, d: Math.hypot(x - ax, (y - ay) * 1.3) + ((x * 7 + y * 13) % 5) });
      cand.sort((a, b) => a.d - b.d);
      for (const c of cand) {
        if (out.length >= want) break;
        if (out.every((o) => Math.abs(o.x - c.x) >= CROWD_GAP || Math.abs(o.y - c.y) >= 9)) out.push({ x: c.x, y: c.y });
      }
    };
    // Streets and plazas first: the figure's four columns (and the stroll either side) on two paved rows.
    const paved = (x: number, y: number) => r.k(x, y) === K.Street;
    pick((x, y) => {
      for (let i = -2; i <= 3; i++) if (!paved(x + i, y) || !paved(x + i, y - 1)) return false;
      return true;
    }, CROWD_MAX);
    // A town with too little street (a tent camp) uses open ground clear of every building.
    if (out.length < CROWD_CAP[this.tier])
      pick((x, y) => {
        for (let yy = y - 7; yy <= y; yy++) for (let i = -3; i <= 4; i++) { const k = r.k(x + i, yy); if (k !== K.Ground && k !== K.Street) return false; }
        return true;
      }, CROWD_CAP[this.tier]);
    return out;
  }

  /** Laundry lines between neighbouring houses in the residential quarter. */
  addLaundry() {
    if (this.lod || this.style === "ashborn") return;
    const res = this.blds.filter((b) => (b.district === "residential" || b.district === "docks") && b.roof !== "tent");
    for (const a of res) {
      if (this.art.laundry.length >= 1 + this.tier) break;
      const b = res.find((q) => q !== a && Math.abs(q.y - a.y) <= 2 && q.x > a.x + a.w && q.x - (a.x + a.w) <= 12);
      if (b) this.art.laundry.push({ x0: a.x + a.w, x1: b.x - 1, y: Math.max(a.y - a.h, b.y - b.h) + 2 });
    }
  }
}

// ---------------------------------------------------------------- town plan (shared grid)
/**
 * Every style is laid out on the same plan: east–west streets every `rowH` px, a north–south
 * avenue, a central plaza just north of the main street, and one building per lot with a gap of
 * at least two pixels between neighbours. Buildings front onto the street south of their lot and
 * never reach the lot above, so no two sprites overlap. Districts come from the lot's position.
 */
interface GridOpts {
  /** Street pitch (lot depth + 2-px street). */
  rowH: number;
  plazaW: number;
  plazaH: number;
  /** Gap between neighbouring buildings (px). */
  gap: [number, number];
  /** Side streets every this many px from the avenue (0 = none). */
  sideEvery: number;
  /** Avenue width (px). */
  avenue: number;
  /** Something to put in wide gaps (trees, palms, gardens). */
  filler?: (x: number, y: number, w: number) => void;
  /** Called for each lot to make its building (null = leave empty). */
  build?: (x: number, front: number, maxW: number, maxH: number, district: string) => Omit<Bld, "x" | "y"> | null;
}

interface Band {
  /** Street line the band fronts onto (buildings' front row = line − 2). */
  line: number;
  top: number;
  front: number;
}

class Town {
  readonly lines: number[] = [];
  readonly bands: Band[] = [];
  readonly y0: number;
  readonly plaza: { x0: number; y0: number; x1: number; y1: number };
  /** Reserved x-ranges per band index (landmarks, plaza, streets). */
  private readonly blocked = new Map<number, [number, number][]>();
  private readonly ry: number;

  constructor(readonly g: Gen, readonly o: GridOpts) {
    const { ax, ay, R } = g;
    this.ry = R + 2;
    this.y0 = ay + Math.ceil(o.plazaH / 2) + 1;
    for (let k = -6; k <= 6; k++) {
      const y = this.y0 + k * o.rowH;
      if (Math.abs(y - 2 - ay) <= this.ry && this.halfW(y - 2) >= 9) this.lines.push(y);
    }
    for (const line of this.lines) {
      const band = { line, top: line - o.rowH + 2, front: line - 2 };
      if (this.halfW(band.front) >= 9) this.bands.push(band);
    }
    const pw = o.plazaW;
    this.plaza = { x0: ax - (pw >> 1), y0: this.y0 - 2 - o.plazaH, x1: ax - (pw >> 1) + pw - 1, y1: this.y0 - 2 };
    g.plazaBox = this.plaza;
  }

  halfW(y: number): number {
    const t = (y - this.g.ay) / this.ry;
    return Math.max(0, this.g.R * 1.02 * Math.pow(Math.max(0, 1 - t ** 4), 0.25));
  }

  bandAt(line: number): number {
    return this.bands.findIndex((b) => b.line === line);
  }

  block(bi: number, x0: number, x1: number) {
    if (bi < 0) return;
    const l = this.blocked.get(bi) ?? [];
    l.push([x0, x1]);
    this.blocked.set(bi, l);
  }

  /** Streets, avenue, side streets and the paved plaza. */
  streets() {
    const { g, o, lines } = this;
    const { ax } = g;
    for (const y of lines) {
      const hw = Math.round(this.halfW(y)) + 1;
      g.road(ax - hw, y, ax + hw, y, STREET_W, y === this.y0);
    }
    const top = lines[0];
    const bot = lines[lines.length - 1];
    // The avenue runs north and south from the plaza (the plaza itself stays open).
    if (bot > this.y0) g.road(ax, this.y0, ax, bot, o.avenue, true);
    if (top < this.plaza.y0) g.road(ax, top - o.rowH + 3, ax, this.plaza.y0 - 2, o.avenue, true);
    else if (this.bands.length) g.road(ax, top - o.rowH + 3, ax, top, o.avenue, true);
    const half = (o.avenue >> 1) + 1;
    for (let bi = 0; bi < this.bands.length; bi++) this.block(bi, ax - half, ax + half);
    if (o.sideEvery > 0)
      for (let sx = o.sideEvery; sx < g.R - 4; sx += o.sideEvery)
        for (const s of [-1, 1])
          for (let bi = 0; bi < this.bands.length; bi++) {
            const b = this.bands[bi];
            if (this.halfW(b.top) < sx + 8 || this.halfW(b.front) < sx + 8) continue;
            g.road(ax + s * sx, b.top - 1, ax + s * sx, b.line, STREET_W);
            this.block(bi, ax + s * sx - 2, ax + s * sx + 2);
          }
    const p = this.plaza;
    g.plazaRect(p.x0, p.y0, p.x1, p.y1);
    const pb = this.bandAt(this.y0);
    this.block(pb, p.x0 - 1, p.x1 + 1);
  }

  /** District of a lot centred at (x, front). */
  district(x: number, front: number): string {
    const { g } = this;
    const dx = x - g.ax;
    const dy = front - g.ay;
    if (g.coastal && dx * g.vx + dy * g.vy > g.R * 0.35) return "docks";
    if (Math.abs(dx) < g.R * 0.42 && Math.abs(front - (this.y0 - 2)) <= this.o.rowH) return "market";
    if (front < this.plaza.y0 - 2) return "temple";
    if (dx > g.R * 0.3) return "craft";
    return "residential";
  }

  /** Free x-intervals of a band inside the town ellipse. */
  intervals(bi: number): [number, number][] {
    const b = this.bands[bi];
    const hw = Math.floor(this.halfW(b.front));
    let out: [number, number][] = [[this.g.ax - hw, this.g.ax + hw]];
    for (const [x0, x1] of this.blocked.get(bi) ?? []) {
      const next: [number, number][] = [];
      for (const [a, c] of out) {
        if (x1 < a || x0 > c) next.push([a, c]);
        else {
          if (x0 - 1 >= a) next.push([a, x0 - 1]);
          if (x1 + 1 <= c) next.push([x1 + 1, c]);
        }
      }
      out = next;
    }
    return out.filter(([a, c]) => c - a + 1 >= 5);
  }

  /** Fill every band's free intervals with buildings, inner end first. */
  fill() {
    const { g, o } = this;
    for (let bi = 0; bi < this.bands.length; bi++) {
      const b = this.bands[bi];
      for (const [a, c] of this.intervals(bi)) {
        // Walk away from the avenue so the centre fills first.
        const leftSide = c < g.ax;
        let cur = leftSide ? c : a;
        for (let guard = 0; guard < 40; guard++) {
          const room = leftSide ? cur - a + 1 : c - cur + 1;
          if (room < 5) break;
          const xc = leftSide ? cur - 8 : cur + 8;
          const spec = room >= HOUSE_W[0] ? o.build?.(xc, b.front, room, b.front - b.top + 1, this.district(xc, b.front)) : null;
          if (!spec || spec.w > room) {
            if (o.filler && room >= 3) o.filler(leftSide ? cur - Math.min(room, 13) + 1 : cur, b.front, Math.min(room, 13));
            break;
          }
          const x = leftSide ? cur - spec.w + 1 : cur;
          // Not yet built (the town is still growing into its size): a building site holds the lot.
          // A fixed hash of the lot, so the same lots fill first and nothing else moves as it grows.
          let lh = Math.imul((x * 73856093) ^ (b.front * 19349663), 0x9e3779b1);
          lh = Math.imul(lh ^ (lh >>> 16), 0x85ebca6b);
          lh ^= lh >>> 13;
          const lotHash = ((lh >>> 0) % 1000) / 1000;
          if (g.fill < 1 && lotHash >= g.fill) {
            g.take(x, b.top, x + spec.w - 1, b.front);
            const sx = x;
            const sw = spec.w;
            const sh = b.front - b.top + 1;
            g.post.push(() => g.site(sx, b.front, sw, sh));
          } else g.blds.push({ ...spec, x, y: b.front });
          g.art.districts[spec.district] = (g.art.districts[spec.district] ?? 0) + 1;
          g.take(x, b.top, x + spec.w - 1, b.front);
          const gap = o.gap[0] + Math.floor(g.rnd() * (o.gap[1] - o.gap[0] + 1));
          const gx = leftSide ? x - gap : x + spec.w;
          if (gap >= 3 && o.filler) o.filler(gx, b.front, gap);
          cur = leftSide ? x - gap - 1 : x + spec.w + gap;
        }
      }
    }
  }

  /**
   * Reserve a landmark centred on x in band `bi` (it may rise into the band above, which is
   * kept clear over the same span) and add it to the town.
   */
  landmark(bi: number, x: number, spec: Omit<Bld, "x" | "y">, height = bldHeight(spec, this.g.style)): Bld | null {
    const b = this.bands[bi];
    if (!b || !this.fits(bi, x, spec.w, height)) return null;
    const x0 = Math.round(x - spec.w / 2);
    const x1 = x0 + spec.w - 1;
    this.block(bi, x0 - 2, x1 + 2);
    // Rising above its lot: keep the bands above clear over the same span.
    for (let k = 1; k <= this.above(bi, height); k++) this.block(bi - k, x0 - 1, x1 + 1);
    const bld: Bld = { ...spec, x: x0, y: b.front, landmark: true, rise: height };
    this.g.blds.push(bld);
    this.g.art.districts[spec.district] = (this.g.art.districts[spec.district] ?? 0) + 1;
    return bld;
  }

  /** How many bands above band `bi` a building `height` px tall reaches into. */
  private above(bi: number, height: number): number {
    const b = this.bands[bi];
    const lotH = b.front - b.top + 1;
    let k = 0;
    while (height > lotH + k * this.o.rowH) k++;
    return k;
  }

  /**
   * Can a landmark `w` wide and `height` tall stand centred on x in band `bi`? Its own band and
   * every band it rises into must be free over its span (a street or the avenue may pass under it).
   */
  fits(bi: number, x: number, w: number, height: number): boolean {
    const x0 = Math.round(x - w / 2);
    const x1 = x0 + w - 1;
    const hw = Math.floor(this.halfW(this.bands[bi].front));
    if (x0 < this.g.ax - hw || x1 > this.g.ax + hw) return false;
    const n = this.above(bi, height);
    for (let k = 0; k <= n; k++) {
      if (k > 0 && bi - k < 0) break;
      for (const [a, c] of this.blocked.get(bi - k) ?? []) {
        if (x1 + 1 < a || x0 - 1 > c) continue;
        // Streets and the avenue (narrow blocks) may run under a landmark's span.
        if (a >= x0 - 3 && c <= x1 + 3 && c - a <= 8) continue;
        return false;
      }
    }
    return true;
  }

  /** A band and x for a special in the wanted direction (−1 west, +1 east, 0 either). */
  spot(side: number, w: number, preferNorth = false, height = 0): { bi: number; x: number } | null {
    const order = this.bands.map((_, i) => i);
    if (preferNorth) order.sort((a, b) => this.bands[a].line - this.bands[b].line);
    else order.sort((a, b) => Math.abs(this.bands[a].line - this.y0) - Math.abs(this.bands[b].line - this.y0));
    for (const bi of order) {
      for (const [a, c] of this.intervals(bi)) {
        if (c - a + 1 < w + 2) continue;
        if (side < 0 && a > this.g.ax) continue;
        if (side > 0 && c < this.g.ax) continue;
        // Next to the avenue end of the interval, else anywhere along it that fits.
        const near = side < 0 || c < this.g.ax;
        const first = near ? c - Math.ceil(w / 2) - 1 : a + Math.floor(w / 2) + 1;
        for (let k = 0; k <= c - a - w; k += 2) {
          const x = near ? first - k : first + k;
          if (this.fits(bi, x, w, height)) return { bi, x };
        }
      }
    }
    return null;
  }
}

/** Ordinary house spec for a lot (style kit; sizes from citystyles.json). */
function houseSpec(g: Gen, district: string, maxW: number, maxH: number): Omit<Bld, "x" | "y"> | null {
  const { sd, rnd, tier, style } = g;
  maxH = Math.min(maxH, HOUSE_MAX_H);
  const roofs = sd.roofs[tier - 1];
  let roof = roofs[Math.floor(rnd() * roofs.length)];
  const hp = sd.house;
  let w = hp.w[0] + Math.floor(rnd() * (hp.w[1] - hp.w[0] + 1));
  // Not every house is the same size: some long halls and row houses, some small cottages.
  const shape = rnd();
  if (tier >= 2 && shape < 0.14) w = Math.min(HOUSE_W[1], hp.w[1] + 3 + Math.floor(rnd() * 6));
  else if (shape > 0.88) w = hp.w[0];
  if (roof === "tent") w = 20 + Math.floor(rnd() * 6);
  if (w > maxW) w = maxW;
  if (w < HOUSE_W[0]) return null;
  const d = hp.d[0] + Math.floor(rnd() * (hp.d[1] - hp.d[0] + 1));
  let h = hp.h[0] + Math.floor(rnd() * (hp.h[1] - hp.h[0] + 1)) + (district === "market" && tier >= 3 ? 1 : 0);
  // Two-storey town houses in bigger towns.
  if (tier >= 3 && rnd() < 0.18) h += 4;
  if (roof === "tent") h = 6 + Math.floor(rnd() * 3);
  // Keep the whole sprite (walls, roof, ridge) inside the lot and within house height.
  const tall = (rf: Roof) => d + h + roofExtra(rf, w, d, style);
  while (h > 4 && tall(roof) > maxH) h--;
  if (tall(roof) > maxH && roof !== roofs[0]) roof = roofs[0];
  while (h > 3 && tall(roof) > maxH) h--;
  if (tall(roof) > maxH) return null;
  const dunes = style === "dunewalkers";
  const pitched = roof === "gable" || roof === "hip" || roof === "thatch";
  const plain = style === "ashborn" || style === "gloamkin" || style === "mirefolk";
  const gild = style === "gildborn";
  const trade = district === "craft" || district === "market" || district === "docks";
  return {
    w, d, h, roof, ramp: rnd() < 0.3 ? 1 : 0, mirror: rnd() < 0.5, district,
    // Hamlets stay plain; trade signs, timbering and flower boxes come with a growing town.
    timber: tier >= 2 && pitched && !dunes && !plain && rnd() < 0.3,
    sign: tier >= 2 && h >= 5 && rnd() < (trade ? 0.55 : 0.08),
    flowers: tier >= 2 && !plain && rnd() < 0.22,
    pile: rnd() < (district === "craft" ? 0.45 : 0.15),
    dormer: tier >= 2 && pitched && roof !== "thatch" && d >= 4 && rnd() < 0.3,
    dovecote: tier >= 3 && pitched && tall(roof) + 4 <= maxH && rnd() < 0.1,
    light: dunes || gild ? tier >= 2 && rnd() < 0.8 : rnd() < 0.2,
    chimney: (district === "craft" || rnd() < 0.25) && (roof === "gable" || roof === "hip") && tall(roof) + 3 <= maxH,
    windcatcher: dunes && roof === "flat" && tier >= 2 && rnd() < 0.4 && tall(roof) + 6 <= maxH,
    garden: (dunes || gild) && tier >= 2 && rnd() < 0.5,
    arch: dunes,
    wallTone: dunes && tier >= 2 && roof !== "tent" ? (rnd() < 0.2 ? 1 : rnd() < 0.2 ? 2 : 0) : style === "tidewrights" ? (rnd() < 0.5 ? 2 : 0) : 0,
    awning: (dunes || gild || style === "tidewrights") && tier >= 2 && (district === "market" || rnd() < 0.25),
    shutters: (dunes && tier >= 3) || style === "tidewrights" || gild,
  };
}

/** Landmark specs per style (28–44 px; a big landmark is two to three houses wide). */
function landmarkSpec(g: Gen, kind: string): Omit<Bld, "x" | "y"> | null {
  const { style, tier } = g;
  const dunes = style === "dunewalkers";
  const ash = style === "ashborn";
  const gild = style === "gildborn";
  const big = tier >= 5 ? 4 : 0;
  if (gild && kind !== "forge" && kind !== "observatory") {
    // Gildborn civic buildings: wide marble halls under golden domes.
    const w = (kind === "hall" ? 34 : 30) + big;
    return { w, d: 7, h: kind === "library" ? 11 : 10, roof: "dome", ramp: 1, mirror: false, district: kind === "hall" ? "market" : "temple", columns: true, light: true };
  }
  switch (kind) {
    case "temple": return { w: 28 + big, d: 7, h: 9, roof: dunes ? "dome" : ash ? "spire" : style === "greenfolk" ? "cone" : "hip", ramp: 1, mirror: false, district: "temple", columns: !ash, light: true };
    case "hall": return { w: 32 + big, d: 7, h: 9, roof: dunes ? "dome" : ash ? "flat" : "gable", ramp: dunes ? 1 : 0, mirror: false, district: "market", columns: true, light: true };
    case "library": return { w: 28, d: 6, h: 10, roof: dunes ? "dome" : ash ? "flat" : "hip", ramp: 1, mirror: true, district: "temple", light: true };
    case "forge": return { w: 28, d: 6, h: 9, roof: dunes || ash ? "flat" : "gable", ramp: 0, mirror: false, district: "craft" };
    case "observatory": return { w: 14, d: 4, h: 20, roof: "flat", ramp: 1, mirror: false, district: "temple", light: true };
  }
  return null;
}

/** Pixel height of a building above its front row (walls, roof rows and roof). */
function bldHeight(b: Omit<Bld, "x" | "y">, style: CityStyle): number {
  return b.rise ?? b.d + b.h + roofExtra(b.roof, b.w, b.d, style);
}

/** Decorate a placed landmark (steps, hearth, dome, lights, flags). */
function dressLandmark(g: Gen, kind: string, b: Bld) {
  const { P } = g;
  g.art.specials.push(kind);
  if (g.lod) return;
  switch (kind) {
    case "temple":
      g.art.lights.push({ x: b.x + (b.w >> 1), y: b.y - 2, c: g.style === "greenfolk" ? "#7affc8" : "#ffe27a", r: 2 });
      // Steps: two pale rows, the lower one wider.
      g.post.push(() => {
        for (let xx = b.x + 2; xx < b.x + b.w - 2; xx++) g.r.set(xx, b.y + 1, P[WL], K.Detail);
        for (let xx = b.x; xx < b.x + b.w; xx++) g.r.set(xx, b.y + 2, P[WM], K.Detail);
      });
      break;
    case "hall":
      g.flag(b.x + b.w - 2, b.y - b.h - b.d - 1, 8, true);
      break;
    case "forge": {
      const cx = b.x + b.w - 5;
      g.post.push(() => {
        g.r.rect(cx, b.y - b.h - b.d - 5, 3, 6, P[WD], K.Wall);
        g.r.rect(cx, b.y - b.h - b.d - 5, 3, 1, P[WM], K.Wall);
        // Open forge mouth and an anvil.
        g.r.rect(b.x + b.w - 8, b.y - 3, 4, 4, P[WIN], K.Wall);
        g.r.rect(b.x + b.w - 7, b.y - 1, 2, 2, S.fire[0], K.Detail);
        g.r.set(b.x + b.w - 7, b.y - 2, S.fire[1], K.Detail);
      });
      g.art.smoke.push({ x: cx + 1, y: b.y - b.h - b.d - 6 });
      g.art.lights.push({ x: b.x + b.w - 6, y: b.y - 1, c: "#ff8a2a", r: 2 });
      break;
    }
    case "observatory":
      g.post.push(() => {
        const cx = b.x + (b.w - 1) / 2;
        g.dome(cx, b.y - b.h - b.d, 5.5);
        // The telescope slot.
        g.r.set(Math.round(cx) + 1, b.y - b.h - b.d - 3, P[WIN], K.Detail);
        g.r.set(Math.round(cx) + 2, b.y - b.h - b.d - 4, P[WIN], K.Detail);
      });
      g.art.lights.push({ x: b.x + (b.w >> 1), y: b.y - b.h - b.d - 3, c: "#a8d8ff", r: 1.5 });
      break;
  }
}

/**
 * Civic buildings beyond a style's own landmarks. Each town draws its own handful from this pool
 * (seeded by the city), so no two towns of a people have the same set.
 */
export const CIVIC_KINDS = ["granary", "barracks", "tavern", "bathhouse", "watchtower", "warehouse", "clocktower", "school", "mill", "guildhall", "bakery", "shrine"] as const;

/** A style's version of a pitched roof (flat in the desert, spires among the Ashborn…). */
function civicRoof(g: Gen, want: Roof): Roof {
  const roofs = g.sd.roofs[g.tier - 1];
  if (want === "gable" || want === "hip") {
    if (roofs.includes(want)) return want;
    return roofs.find((r) => r !== "tent") ?? "flat";
  }
  return want;
}

function civicSpec(g: Gen, kind: string): Omit<Bld, "x" | "y"> | null {
  const gable = civicRoof(g, "gable");
  const hip = civicRoof(g, "hip");
  const dunes = g.style === "dunewalkers";
  switch (kind) {
    case "granary": return { w: 12, d: 4, h: 11, roof: "cone", ramp: 1, mirror: false, district: "craft", light: true };
    case "barracks": return { w: 26, d: 6, h: 6, roof: gable, ramp: 0, mirror: false, district: "craft", shutters: true };
    case "tavern": return { w: 20, d: 6, h: 8, roof: gable, ramp: 1, mirror: g.rnd() < 0.5, district: "market", chimney: gable === "gable" || gable === "hip", sign: true, light: true, timber: !dunes && g.style !== "ashborn" };
    case "bathhouse": return { w: 22, d: 6, h: 6, roof: dunes ? "dome" : "flat", ramp: 0, mirror: false, district: "temple", columns: true, light: true };
    case "watchtower": return { w: 8, d: 3, h: 16, roof: "tower", ramp: 0, mirror: false, district: "craft" };
    case "warehouse": return { w: 24, d: 6, h: 7, roof: hip, ramp: 1, mirror: false, district: "docks", pile: true };
    case "clocktower": return { w: 10, d: 4, h: 18, roof: "spire", ramp: 0, mirror: false, district: "market", light: true };
    case "school": return { w: 20, d: 6, h: 8, roof: hip, ramp: 0, mirror: false, district: "temple", dovecote: hip === "gable" || hip === "hip", flowers: true };
    case "mill": return { w: 10, d: 4, h: 11, roof: "cone", ramp: 0, mirror: false, district: "craft" };
    case "guildhall": return { w: 24, d: 7, h: 10, roof: hip, ramp: 1, mirror: false, district: "market", columns: true, light: true };
    case "bakery": return { w: 20, d: 5, h: 7, roof: gable, ramp: 1, mirror: g.rnd() < 0.5, district: "market", chimney: gable === "gable" || gable === "hip", sign: true, flowers: true };
    case "shrine": return { w: 12, d: 4, h: 11, roof: "cone", ramp: 1, mirror: false, district: "temple", light: true };
    // Buildings towns raise as they grow (sim/civ/buildings.ts).
    case "well": return { w: 6, d: 3, h: 4, roof: "cone", ramp: 0, mirror: false, district: "market", light: true };
    case "workshop": return { w: 18, d: 5, h: 7, roof: gable, ramp: 1, mirror: g.rnd() < 0.5, district: "craft", chimney: gable === "gable" || gable === "hip", pile: true };
    case "stable": return { w: 22, d: 5, h: 6, roof: gable, ramp: 0, mirror: false, district: "craft", timber: !dunes && g.style !== "ashborn" };
    case "brewery": return { w: 18, d: 5, h: 8, roof: hip, ramp: 1, mirror: false, district: "market", chimney: hip === "gable" || hip === "hip", sign: true };
    case "lighthouse": return { w: 8, d: 3, h: 22, roof: "tower", ramp: 0, mirror: false, district: "docks", light: true };
    case "hospital": return { w: 24, d: 6, h: 9, roof: hip, ramp: 0, mirror: false, district: "temple", light: true, shutters: true, flowers: true };
    case "theater": return { w: 24, d: 7, h: 10, roof: "dome", ramp: 0, mirror: false, district: "market", columns: true, light: true };
    case "courthouse": return { w: 22, d: 6, h: 10, roof: hip, ramp: 1, mirror: false, district: "temple", columns: true, light: true };
    case "cistern": return { w: 14, d: 5, h: 5, roof: "dome", ramp: 0, mirror: false, district: "craft", light: true };
    case "arena": return { w: 30, d: 8, h: 8, roof: "flat", ramp: 0, mirror: false, district: "craft", arch: true, light: true };
    case "bank": return { w: 20, d: 6, h: 11, roof: "flat", ramp: 0, mirror: false, district: "market", columns: true, light: true };
    case "university": return { w: 28, d: 7, h: 11, roof: hip, ramp: 1, mirror: false, district: "temple", columns: true, dovecote: hip === "gable" || hip === "hip", light: true };
    case "citadel": return { w: 30, d: 7, h: 14, roof: "tower", ramp: 0, mirror: false, district: "craft", shutters: true };
    case "monument": return { w: 10, d: 4, h: 20, roof: "spire", ramp: 1, mirror: false, district: "temple", light: true };
    case "aqueduct": return { w: 34, d: 3, h: 10, roof: "flat", ramp: 0, mirror: false, district: "craft", arch: true, light: true };
    case "palace": return { w: 34, d: 8, h: 14, roof: "dome", ramp: 1, mirror: false, district: "temple", columns: true, light: true };
  }
  return null;
}

/** Details that make each civic building read as what it is. */
function dressCivic(g: Gen, kind: string, b: Bld) {
  const { P } = g;
  g.art.specials.push(kind);
  if (g.lod || g.style === "xyl" || g.style === "coreborn") return;
  const top = b.y - b.h + 1;
  const roofTop = top - b.d;
  const cx = b.x + (b.w >> 1);
  switch (kind) {
    case "granary":
      g.post.push(() => {
        // Hoops around the silo and a hatch.
        for (const yy of [top + 2, top + 5]) for (let xx = b.x; xx < b.x + b.w; xx++) g.r.set(xx, yy, P[RD], K.Detail);
        g.r.rect(cx - 1, top + 3, 2, 2, P[WIN], K.Detail);
      });
      break;
    case "barracks":
      g.flag(b.x + 2, roofTop - 1, 7, false);
      g.post.push(() => {
        // Shields along the wall.
        for (let xx = b.x + 3; xx < b.x + b.w - 3; xx += 5) {
          g.r.rect(xx, top + 1, 2, 2, P[AC], K.Detail);
          g.r.set(xx, top + 1, P[TRIM], K.Detail);
        }
      });
      break;
    case "tavern":
      g.art.lights.push({ x: cx, y: b.y - 2, c: "#ffb85a", r: 2.5 });
      g.post.push(() => {
        // A lantern by the door and benches outside.
        g.r.set(b.x + 1, b.y - 4, S.fire[1], K.Detail);
        for (let xx = b.x + 1; xx < b.x + 6; xx++) g.r.set(xx, b.y + 1, P[RD], K.Detail);
      });
      break;
    case "bathhouse":
      g.art.smoke.push({ x: b.x + 4, y: roofTop - 2 });
      g.art.smoke.push({ x: b.x + b.w - 5, y: roofTop - 2 });
      g.post.push(() => {
        for (let xx = b.x + 2; xx < b.x + b.w - 2; xx++) g.r.set(xx, b.y + 1, S.water[2] ?? S.water[0], K.Detail);
      });
      break;
    case "watchtower":
      g.flag(cx, roofTop - 6, 5, false);
      g.art.lights.push({ x: cx, y: top + 2, c: "#ffd27a", r: 1.5 });
      break;
    case "warehouse":
      g.post.push(() => {
        // Wide double doors.
        g.r.rect(cx - 3, b.y - 4, 6, 5, P[WIN], K.Detail);
        g.r.set(cx, b.y - 4, P[RD], K.Detail);
        g.r.set(cx, b.y - 2, P[RD], K.Detail);
      });
      break;
    case "clocktower":
      g.post.push(() => {
        // Clock face with hands.
        const fy = top + 2;
        g.r.rect(cx - 2, fy, 4, 4, P[WL], K.Detail);
        g.r.set(cx - 1, fy + 1, P[OUT], K.Detail);
        g.r.set(cx - 1, fy + 2, P[OUT], K.Detail);
        g.r.set(cx, fy + 2, P[OUT], K.Detail);
      });
      g.art.lights.push({ x: cx, y: top + 3, c: "#fff2c0", r: 1.5 });
      break;
    case "school":
      g.post.push(() => {
        // A little yard fence.
        for (let xx = b.x; xx < b.x + b.w; xx += 2) g.r.set(xx, b.y + 1, P[WL], K.Detail);
      });
      break;
    case "mill":
      g.post.push(() => {
        // Windmill sails: an X of pale cloth on a hub.
        const hx = cx;
        const hy = roofTop - 1;
        for (let k = -5; k <= 5; k++) {
          if (k === 0) continue;
          g.r.set(hx + k, hy + k, P[WL], K.Detail);
          g.r.set(hx + k, hy - k, P[WL], K.Detail);
        }
        g.r.set(hx, hy, P[RD], K.Detail);
      });
      break;
    case "guildhall":
      g.flag(b.x + b.w - 2, roofTop - 2, 8, true);
      g.post.push(() => {
        // Banners between the columns.
        for (const xx of [b.x + 4, b.x + b.w - 6]) g.r.rect(xx, top + 2, 2, 4, P[AC], K.Detail);
      });
      break;
    case "bakery":
      g.art.lights.push({ x: b.x + 3, y: b.y - 2, c: "#ff9a3a", r: 2 });
      break;
    case "shrine":
      g.art.lights.push({ x: cx, y: b.y - 3, c: g.style === "greenfolk" ? "#7affc8" : "#ffe27a", r: 2 });
      g.post.push(() => {
        g.r.set(cx - 3, b.y + 1, S.flower[0], K.Detail);
        g.r.set(cx + 3, b.y + 1, S.flower[1 % S.flower.length], K.Detail);
      });
      break;
    case "well":
      g.post.push(() => {
        // Stone rim, water inside, a rope down.
        g.r.rect(b.x - 1, b.y, b.w + 2, 2, P[WL], K.Detail);
        g.r.rect(b.x + 1, b.y, b.w - 2, 1, S.water[0], K.Detail);
        g.r.set(cx, top + 1, P[RD], K.Detail);
      });
      break;
    case "workshop":
      g.art.smoke.push({ x: b.x + 3, y: roofTop - 2 });
      g.art.lights.push({ x: cx, y: b.y - 2, c: "#ff8a3a", r: 2 });
      g.post.push(() => {
        // An anvil by the door with a spark above it.
        g.r.rect(b.x + b.w + 1, b.y - 1, 3, 1, P[OUT], K.Detail);
        g.r.set(b.x + b.w + 2, b.y, P[OUT], K.Detail);
        g.r.set(b.x + b.w + 2, b.y - 3, S.fire[1], K.Detail);
      });
      break;
    case "stable":
      g.art.beasts.push({ x: b.x + b.w + 5, y: b.y + 2, key: g.style === "dunewalkers" ? "camel" : "horse" });
      g.post.push(() => {
        // Stall doors and a paddock rail.
        for (let xx = b.x + 3; xx < b.x + b.w - 3; xx += 6) g.r.rect(xx, b.y - 3, 3, 4, P[WIN], K.Detail);
        for (let xx = b.x; xx < b.x + b.w; xx++) g.r.set(xx, b.y + 2, P[RD], K.Detail);
      });
      break;
    case "brewery":
      g.post.push(() => {
        // Barrels stacked outside.
        for (const [xx, yy] of [[b.x + b.w + 1, b.y], [b.x + b.w + 4, b.y], [b.x + b.w + 2, b.y - 3]]) {
          g.r.rect(xx, yy - 2, 3, 3, P[RM], K.Detail);
          g.r.set(xx + 1, yy - 1, P[RD], K.Detail);
        }
      });
      break;
    case "lighthouse":
      g.art.lights.push({ x: cx, y: roofTop - 2, c: "#fff6c0", r: 4 });
      g.post.push(() => {
        // Painted bands up the tower and a lamp room.
        for (let yy = top + 3; yy < b.y - 1; yy += 6) for (let xx = b.x; xx < b.x + b.w; xx++) g.r.set(xx, yy, P[AC], K.Detail);
        g.r.rect(cx - 1, top, 2, 2, S.fire[1], K.Detail);
      });
      break;
    case "hospital":
      g.flag(b.x + b.w - 2, roofTop - 1, 6, false);
      g.post.push(() => {
        // A herb garden along the front.
        for (let xx = b.x + 2; xx < b.x + b.w - 2; xx += 3) g.r.set(xx, b.y + 1, S.leaf[0], K.Detail);
      });
      break;
    case "theater":
      g.art.lights.push({ x: cx, y: b.y - 3, c: "#ffcf6a", r: 3 });
      g.flag(b.x + 1, roofTop, 6, false);
      g.flag(b.x + b.w - 2, roofTop, 6, false);
      g.post.push(() => {
        // Banners between the columns.
        for (const xx of [b.x + 5, b.x + b.w - 7]) g.r.rect(xx, top + 2, 2, 5, P[AC2], K.Detail);
      });
      break;
    case "courthouse":
      g.post.push(() => {
        // Wide steps across the front.
        for (let k = 0; k < 2; k++) for (let xx = b.x + 2 - k; xx < b.x + b.w - 2 + k; xx++) g.r.set(xx, b.y + 1 + k, P[WL], K.Detail);
      });
      break;
    case "cistern":
      g.post.push(() => {
        // A channel of water leading away.
        for (let xx = b.x + b.w; xx < b.x + b.w + 6; xx++) g.r.set(xx, b.y, S.water[1 % S.water.length], K.Detail);
      });
      break;
    case "arena":
      g.flag(b.x + 2, roofTop, 8, true);
      g.flag(b.x + b.w - 3, roofTop, 8, true);
      g.post.push(() => {
        // A ring of arches on two levels and sand inside.
        for (let xx = b.x + 2; xx < b.x + b.w - 2; xx += 4) {
          g.r.rect(xx, b.y - 3, 2, 3, P[OUT], K.Detail);
          g.r.rect(xx, top + 1, 2, 2, P[WIN], K.Detail);
        }
        for (let xx = b.x + 3; xx < b.x + b.w - 3; xx++) g.r.set(xx, roofTop + 1, P[GL], K.Detail);
      });
      break;
    case "bank":
      g.post.push(() => {
        // A gilded frieze and a coin sign.
        for (let xx = b.x; xx < b.x + b.w; xx++) g.r.set(xx, top, P[TRIM], K.Detail);
        g.r.rect(cx - 1, top + 2, 3, 3, P[AC], K.Detail);
        g.r.set(cx, top + 3, P[TRIM], K.Detail);
      });
      break;
    case "university":
      g.flag(cx, roofTop - 3, 8, true);
      g.post.push(() => {
        // Tall windows lit for late study.
        for (let xx = b.x + 3; xx < b.x + b.w - 3; xx += 5) g.r.rect(xx, top + 2, 2, 4, P[WIN], K.Detail);
      });
      g.art.lights.push({ x: cx, y: top + 4, c: "#ffe6a0", r: 3 });
      break;
    case "citadel":
      g.flag(b.x + 2, roofTop - 2, 10, true);
      g.flag(b.x + b.w - 3, roofTop - 2, 10, true);
      g.post.push(() => {
        // Battlements and a great gate.
        for (let xx = b.x; xx < b.x + b.w; xx += 3) g.r.rect(xx, top - 2, 2, 2, P[WD], K.Detail);
        g.r.rect(cx - 3, b.y - 6, 6, 7, P[OUT], K.Detail);
        g.r.rect(cx - 2, b.y - 5, 4, 6, P[RD], K.Detail);
      });
      g.art.lights.push({ x: cx, y: b.y - 3, c: "#ffb050", r: 2.5 });
      break;
    case "monument":
      g.art.lights.push({ x: cx, y: roofTop - 3, c: "#fff2a0", r: 3 });
      g.post.push(() => {
        // A gold cap and a plinth.
        g.r.rect(cx - 1, roofTop - 3, 2, 2, P[TRIM], K.Detail);
        g.r.rect(b.x - 2, b.y, b.w + 4, 2, P[WL], K.Detail);
      });
      break;
    case "aqueduct":
      g.post.push(() => {
        // Arches below, a water channel on top.
        for (let xx = b.x + 2; xx < b.x + b.w - 2; xx += 5) g.r.rect(xx, b.y - 5, 3, 6, P[OUT], K.Detail);
        for (let xx = b.x; xx < b.x + b.w; xx++) g.r.set(xx, top, S.water[0], K.Detail);
      });
      break;
    case "palace":
      g.flag(b.x + 2, roofTop - 2, 12, true);
      g.flag(b.x + b.w - 3, roofTop - 2, 12, true);
      g.art.lights.push({ x: cx, y: b.y - 4, c: "#ffd27a", r: 4 });
      g.post.push(() => {
        // A gold frieze, tall doors and a forecourt.
        for (let xx = b.x; xx < b.x + b.w; xx++) g.r.set(xx, top, P[TRIM], K.Detail);
        g.r.rect(cx - 2, b.y - 7, 4, 8, P[AC], K.Detail);
        for (let xx = b.x + 4; xx < b.x + b.w - 4; xx++) g.r.set(xx, b.y + 2, P[WL], K.Detail);
      });
      break;
  }
}

/** This town's own civic buildings: more of them as it grows, drawn from CIVIC_KINDS. */
function placeCivic(g: Gen, t: Town) {
  if (g.built) return placeBuilt(g, t, g.built);
  // Up to three, so homes still make up most of the town (the desert towns pack in fewer).
  const n = Math.max(0, Math.min(3, g.tier - 1) - (g.style === "dunewalkers" ? 1 : 0));
  if (!n) return;
  const pool: string[] = [...CIVIC_KINDS];
  if (!g.coastal) pool.splice(pool.indexOf("warehouse"), 1);
  for (let k = 0; k < n && pool.length; k++) {
    const kind = pool.splice(Math.floor(g.rnd() * pool.length), 1)[0];
    const spec = civicSpec(g, kind);
    if (!spec) continue;
    const s = t.spot(g.rnd() < 0.5 ? -1 : 1, spec.w, kind === "clocktower" || kind === "watchtower", bldHeight(spec, g.style));
    if (!s) continue;
    const b = t.landmark(s.bi, s.x, spec);
    if (b) dressCivic(g, kind, b);
  }
}

/** Most buildings drawn per footprint radius (sprite px): homes still fill most of the town. */
function builtRoom(R: number): number {
  return R <= 32 ? 1 : R <= 38 ? 2 : R <= 44 ? 4 : R <= 50 ? 5 : R <= 56 ? 7 : R <= 64 ? 10 : 13;
}

/**
 * The town's own finished buildings (sim/civ/buildings.ts), grandest first so the great ones
 * always find room; small ones fill in where there is space left.
 */
function placeBuilt(g: Gen, t: Town, built: string[]) {
  const list = [...built].reverse();
  let placed = 0;
  const room = builtRoom(g.R);
  for (const kind of list) {
    if (placed >= room) break;
    if ((kind === "warehouse" || kind === "lighthouse") && !g.coastal) continue;
    const spec = civicSpec(g, kind);
    if (!spec) continue;
    const tall = spec.h >= 14 || kind === "clocktower" || kind === "watchtower";
    const s = t.spot(g.rnd() < 0.5 ? -1 : 1, spec.w, tall, bldHeight(spec, g.style));
    if (!s) continue;
    const b = t.landmark(s.bi, s.x, spec);
    if (!b) continue;
    dressCivic(g, kind, b);
    placed++;
  }
}

/** Specials of this tier (apart from market/harbor, which styles place themselves). */
function placeLandmarks(g: Gen, t: Town, skip: string[] = []) {
  const list = g.sd.specials[g.tier - 1].filter((k) => k !== "market" && k !== "harbor" && !skip.includes(k));
  const side: Record<string, number> = { forge: 1, library: -1, observatory: -1, temple: 0, hall: 0 };
  for (const kind of list) {
    const spec = landmarkSpec(g, kind);
    if (!spec) continue;
    const s = t.spot(side[kind] ?? 0, spec.w, kind === "temple" || kind === "observatory", bldHeight(spec, g.style));
    if (!s) continue;
    const b = t.landmark(s.bi, s.x, spec);
    if (b) dressLandmark(g, kind, b);
  }  placeCivic(g, t);
}

/** One market stall (8 px): a striped awning on two posts, goods on the counter. */
function stall(g: Gen, sx: number, sy: number) {
  g.take(sx - 1, sy - 5, sx + 8, sy + 1);
  g.art.lights.push({ x: sx + 3, y: sy - 2, c: "#ffc060", r: 1.5 });
  if (g.lod) return;
  g.post.push(() => {
    const { r, P } = g;
    // Awning: two striped rows, the front one scalloped.
    for (let xx = -1; xx < 8; xx++) r.set(sx + xx, sy - 5, ((xx + 8) >> 1) % 2 ? P[AC] : P[AC2], K.Roof);
    for (let xx = 0; xx < 7; xx++) r.set(sx + xx, sy - 4, ((xx + 8) >> 1) % 2 ? P[AC] : P[AC2], K.Roof);
    for (let xx = 0; xx < 7; xx += 2) r.set(sx + xx, sy - 3, ((xx + 8) >> 1) % 2 ? P[AC] : P[AC2], K.Roof);
    // Posts and counter with goods.
    for (let yy = sy - 3; yy <= sy; yy++) { r.set(sx, yy, P[WD], K.Detail); r.set(sx + 6, yy, P[WD], K.Detail); }
    for (let xx = sx; xx <= sx + 6; xx++) r.set(xx, sy - 1, P[WM], K.Detail);
    const goods = [S.crop[1], S.flower[0], S.leaf[2], P[AC], S.crop[0]];
    for (let xx = 1; xx < 6; xx++) r.set(sx + xx, sy - 2, goods[(xx + sx) % goods.length], K.Detail);
    r.rect(sx + 1, sy, 5, 1, P[WD], K.Detail);
  });
}

/** Market stalls along the plaza's south edge (the bazaar). */
function stalls(g: Gen, t: Town, n: number, gap = 0) {
  const p = t.plaza;
  if (gap > 0) {
    // Two rows either side of an open middle (a monument stands there).
    const side = Math.floor((p.x1 - p.x0 + 1 - gap) / 2 / 9);
    const m = Math.min(n >> 1 || 1, side);
    for (let k = 0; k < m; k++) {
      stall(g, g.ax - (gap >> 1) - 7 - k * 10, p.y1 - 1);
      stall(g, g.ax + (gap >> 1) + k * 10, p.y1 - 1);
    }
    if (m) g.art.specials.push("market");
    return;
  }
  const fit = Math.floor((p.x1 - p.x0 - 2) / 10);
  const m = Math.min(n, fit);
  // Centred row, leaving the middle open for the avenue.
  const x0 = Math.round(g.ax - (m * 10 - 2) / 2);
  for (let k = 0; k < m; k++) stall(g, x0 + k * 10, p.y1 - 1);
  if (m) g.art.specials.push("market");
}

/** Lamps at the avenue crossings and the plaza corners. */
function lamps(g: Gen, t: Town) {
  if (g.tier < 2) return;
  for (const y of t.lines) {
    g.lamp(g.ax - (g.avenueW >> 1) - 3, y - 2);
    g.lamp(g.ax + (g.avenueW >> 1) + 3, y - 2);
  }
  g.lamp(t.plaza.x0, t.plaza.y0);
  g.lamp(t.plaza.x1, t.plaza.y0);
}

/** A tree in a gap: 10–18 px tall, canopy as wide as the gap allows. */
function gapTree(g: Gen) {
  return (x: number, y: number, w: number) => {
    if (w < 9) return;
    const s = w >= 13 ? 6 : w >= 11 ? 5 : 4;
    g.trees.push({ x: x + (w >> 1), y, s });
    g.take(x, y - 2 * s - 3, x + w - 1, y);
  };
}

// ---------------------------------------------------------------- styles
function layoutStonekin(g: Gen) {
  const { ax, ay, R, tier } = g;
  g.ground(1.06);
  const av = tier >= 3 ? 4 : 3;
  const t = new Town(g, { rowH: 28, plazaW: 13 + tier * 6, plazaH: 13 + Math.min(3, tier), gap: [3, 5], sideEvery: tier >= 4 ? 60 : 0, avenue: av });
  g.avenueW = av;
  t.streets();
  // The keep (a crenellated stone tower) north of the plaza.
  const nb = t.bandAt(t.y0) - 1;
  if (nb >= 0) {
    const keep = t.landmark(nb, ax, { w: 20 + 2 * Math.min(4, tier), d: 6, h: 12 + 2 * Math.min(2, tier - 1), roof: "tower", ramp: 0, mirror: false, district: "temple", light: true });
    if (keep) g.flag(keep.x + (keep.w >> 1), keep.y - keep.h - keep.d - 1, 8, true);
  }
  g.flag(ax + 4, t.plaza.y1 - 1, 9, true);
  placeLandmarks(g, t);
  if (g.sd.specials[tier - 1].includes("market")) stalls(g, t, 1 + tier);
  t.o.build = (_x, _f, maxW, maxH, d) => houseSpec(g, d, maxW, maxH);
  t.o.filler = (x, y, w) => { if (g.rnd() < 0.2) gapTree(g)(x, y, w); };
  t.fill();
  lamps(g, t);
  if (tier >= 2) {
    // Crenellated wall around the grid, corner towers, a gatehouse on the avenue.
    const hw = Math.round(R * 1.05) + 5;
    const top = t.bands.length ? t.bands[0].top - 4 : ay - R;
    const bot = t.lines[t.lines.length - 1] + 4;
    const r = g.r;
    const wall = g.P[WM];
    const wl = g.P[WL];
    const wd = g.P[WD];
    g.take(ax - hw - 1, top - 2, ax + hw + 1, top + 1);
    g.post.push(() => {
      for (let x = -hw; x <= hw; x++) {
        r.set(ax + x, top, wall, K.Wall);
        r.set(ax + x, top + 1, wd, K.Wall);
        if (((x + hw) % 3) !== 2) r.set(ax + x, top - 1, wl, K.Wall);
        if (Math.abs(x) <= 4) continue; // gate
        r.set(ax + x, bot - 1, wl, K.Wall);
        r.set(ax + x, bot, wall, K.Wall);
        r.set(ax + x, bot + 1, wd, K.Wall);
        if (((x + hw) % 3) !== 2) r.set(ax + x, bot - 2, wl, K.Wall);
      }
      for (let y = top; y <= bot + 1; y++) {
        r.set(ax - hw, y, wl, K.Wall);
        r.set(ax - hw + 1, y, wall, K.Wall);
        r.set(ax + hw - 1, y, wall, K.Wall);
        r.set(ax + hw, y, wd, K.Wall);
      }
      const th = tier >= 4 ? 13 : 10;
      for (const [tx, ty] of [[ax - hw - 2, top + 1], [ax + hw - 3, top + 1], [ax - hw - 2, bot + 1], [ax + hw - 3, bot + 1]]) {
        r.rect(tx, ty - th, 6, th + 1, wall, K.Wall);
        r.rect(tx, ty - th, 1, th + 1, wl, K.Wall);
        r.rect(tx + 5, ty - th, 1, th + 1, wd, K.Wall);
        for (let k = 0; k < 6; k += 2) r.set(tx + k, ty - th - 1, wl, K.Wall);
        r.rect(tx + 2, ty - th + 3, 2, 2, g.P[WIN], K.Wall);
      }
      // Gatehouse: two towers and an arch over the avenue.
      for (const gx of [ax - 7, ax + 4]) {
        r.rect(gx, bot - 9, 4, 11, wall, K.Wall);
        r.rect(gx, bot - 9, 1, 11, wl, K.Wall);
        r.set(gx + 1, bot - 10, wl, K.Wall);
        r.set(gx + 3, bot - 10, wl, K.Wall);
      }
      r.rect(ax - 7, bot - 9, 15, 3, wl, K.Wall);
      r.rect(ax - 3, bot - 6, 7, 1, wd, K.Wall);
    });
    g.art.lights.push({ x: ax - 6, y: bot - 5, c: "#ffb050", r: 1.5 });
    g.art.lights.push({ x: ax + 5, y: bot - 5, c: "#ffb050", r: 1.5 });
    if (tier >= 4) for (const sx of [-1, 1]) g.art.flags.push({ x: ax + sx * (hw - 1), y: top - 16, big: false });
  }
  g.art.avenue = { x0: ax, y0: t.y0, x1: ax, y1: t.lines[t.lines.length - 1] };
}

function layoutTidewrights(g: Gen) {
  const { ax, ay, R, tier, vx, vy } = g;
  g.coastal = true;
  g.ground(1.04);
  const t = new Town(g, { rowH: 28, plazaW: 12 + tier * 5, plazaH: 12 + Math.min(3, tier), gap: [3, 5], sideEvery: tier >= 4 ? 60 : 0, avenue: 3 });
  g.avenueW = 3;
  t.streets();
  g.flag(ax + 3, t.plaza.y1 - 1, 9, true);
  placeLandmarks(g, t);
  if (g.sd.specials[tier - 1].includes("market")) stalls(g, t, tier, tier >= 2 ? 20 : 0);
  t.o.build = (_x, _f, maxW, maxH, d) => houseSpec(g, d, maxW, maxH);
  t.o.filler = (x, y, w) => { if (g.rnd() < 0.5) gapTree(g)(x, y, w); };
  t.fill();
  lamps(g, t);
  // Harbour: a plank pier from the town edge toward the water, boats moored along it, and a
  // lighthouse at its end (28–40 px).
  const len = Math.round(R * 0.85);
  const px = Math.round(ax + vx * (R * 1.06));
  const py = Math.round(ay + vy * (R * 0.9));
  if (!g.lod) {
    for (let k = 0; k < len; k++) {
      const xx = px + vx * k;
      const yy = py + vy * k;
      for (let j = -2; j <= 2; j++) {
        const c = j === 2 ? g.P[WD] : j === -2 ? g.P[WL] : (k + j) % 4 === 0 ? g.P[WD] : g.P[TRIM];
        g.r.set(xx + (vx ? 0 : j), yy + (vy ? 0 : j), c, K.Detail);
      }
      if (k % 6 === 3) for (const j of [-3, 3]) g.r.set(xx + (vx ? 0 : j), yy + (vy ? 0 : j), g.P[WD], K.Detail);
    }
    const boats = Math.min(4, 1 + tier);
    for (let s = 0; s < boats; s++) {
      const k = len - 6 - s * 13;
      if (k < 4) break;
      const side = s % 2 ? -1 : 1;
      g.art.boats.push({ x: px + vx * k + (vx ? 0 : side * 11), y: py + vy * k + (vx ? side * 9 : 0), s: tier >= 4 && s === 0 ? 2 : 1 });
    }
  }
  g.art.specials.push("harbor");
  const lx = px + vx * (len + 2);
  const ly = py + vy * (len + 2);
  const tall = Math.min(40, 24 + tier * 3);
  g.post.push(() => {
    g.r.rect(lx - 4, ly - 2, 9, 3, g.P[WD], K.Wall);
    g.r.rect(lx - 4, ly - 2, 9, 1, g.P[WM], K.Wall);
    for (let y = 2; y < tall; y++) {
      const band = (y >> 2) & 1;
      const half = y < tall * 0.5 ? 2 : 1;
      for (let x = -half; x <= half; x++) g.r.set(lx + x, ly - y, x > 0 ? (band ? g.P[BD] : g.P[WM]) : band ? g.P[BM] : g.P[WL], K.Wall);
    }
    g.r.rect(lx - 2, ly - tall - 2, 5, 3, g.P[AC], K.Detail);
    g.r.set(lx, ly - tall - 1, g.P[AC2], K.Detail);
    g.r.rect(lx - 3, ly - tall + 1, 7, 1, g.P[OUT], K.Detail);
    g.r.rect(lx - 1, ly - tall - 3, 3, 1, g.P[BD], K.Detail);
    g.r.set(lx, ly - tall - 4, g.P[TRIM], K.Detail);
  });
  if (!g.lod) g.art.lights.push({ x: lx, y: ly - tall - 1, c: "#fff3a8", r: 3 });
  g.art.avenue = { x0: ax - R * 0.8, y0: t.y0, x1: ax + R * 0.8, y1: t.y0 };
}

function layoutGreenfolk(g: Gen) {
  const { ax, ay, tier } = g;
  // Forest town: earth paths on the grid, a tree in most gaps, the shrine in a clearing.
  g.ground(1.04);
  const t = new Town(g, { rowH: 28, plazaW: 12 + tier * 5, plazaH: 12 + Math.min(3, tier), gap: [5, 13], sideEvery: 0, avenue: 3 });
  g.avenueW = 3;
  t.streets();
  const sy = t.plaza.y1 - 1;
  // The standing stone stands at the clearing's west end, so the green stays open for gatherings.
  const sx = t.plaza.x0 + 4;
  g.post.push(() => {
    if (g.lod) return;
    // A standing stone with a glowing rune, on a mossy base.
    g.r.rect(sx - 2, sy - 9, 5, 10, g.P[AC2], K.Wall);
    g.r.rect(sx - 2, sy - 9, 1, 10, g.P[WL], K.Wall);
    g.r.rect(sx - 1, sy - 11, 3, 2, g.P[AC2], K.Wall);
    g.r.set(sx, sy - 12, g.P[AC2], K.Wall);
    g.r.set(sx, sy - 6, g.P[TRIM], K.Detail);
    g.r.set(sx, sy - 5, g.P[TRIM], K.Detail);
    g.r.rect(sx - 4, sy + 1, 9, 1, S.leaf[1], K.Leaf);
  });
  if (!g.lod) g.art.lights.push({ x: sx, y: sy - 5, c: "#7affc8", r: 2 });
  // A leaf banner on the clearing's edge.
  g.flag(t.plaza.x1 - 3, t.plaza.y1, 9, tier >= 3);
  placeLandmarks(g, t);
  if (g.sd.specials[tier - 1].includes("market")) stalls(g, t, tier, tier >= 2 ? 20 : 0);
  t.o.build = (_x, _f, maxW, maxH, d) => houseSpec(g, d, maxW, maxH);
  t.o.filler = gapTree(g);
  t.fill();
  // A ring of great trees around the town.
  const n = 5 + tier * 2;
  for (let k = 0; k < n; k++) {
    const a = (k / n) * Math.PI * 2 + 0.2;
    g.trees.push({ x: Math.round(ax + Math.cos(a) * (g.R * 1.05 + 10)), y: Math.round(ay + Math.sin(a) * (g.R * 0.9 + 10)), s: 6 + (k % 3 === 0 ? 1 : 0) });
  }
  g.art.avenue = null;
}

function layoutDunewalkers(g: Gen) {
  const { ax, ay, R, tier, rnd } = g;
  if (tier === 1) {
    // A camp: two rows of striped tents around the well and a small oasis pool with palms.
    g.ground(1.0, GL);
    g.pool(ax, ay + 2, 5.5, 2.2);
    g.art.palms.push({ x: ax - 9, y: ay + 3, h: 11 }, { x: ax + 9, y: ay + 3, h: 11 });
    g.flag(ax - 27, ay + 15, 8, true);
    for (const [dx, dy, w] of [[-25, -6, 14], [-7, -7, 14], [11, -6, 14], [-22, 16, 15], [7, 16, 14]]) {
      g.blds.push({ x: ax + dx, y: ay + dy, w, d: 4, h: 5, roof: "tent", ramp: 0, mirror: false, district: "residential" });
      g.art.districts.residential = (g.art.districts.residential ?? 0) + 1;
    }
    stall(g, ax - 4, ay + 13);
    g.art.specials.push("market");
    g.art.beasts.push({ x: ax + R + 14, y: ay + 8, key: "camel" });
    g.art.avenue = { x0: ax - R * 0.7, y0: ay + 6, x1: ax + R * 0.7, y1: ay + 6 };
    return;
  }
  g.ground(1.05, GL);
  // The oasis is the plaza: a reflecting pool, palms at its corners, the bazaar along its south edge.
  const av = tier >= 4 ? 4 : 3;
  const t = new Town(g, { rowH: 28, plazaW: 14 + tier * 7, plazaH: 14 + Math.min(4, tier), gap: [3, 5], sideEvery: tier >= 4 ? 60 : 0, avenue: av });
  g.avenueW = av;
  t.streets();
  const p = t.plaza;
  const pcx = ax;
  const pcy = Math.round((p.y0 + p.y1) / 2) - 2;
  g.pool(pcx, pcy, Math.max(5, (p.x1 - p.x0) / 2 - 9), Math.max(2, (p.y1 - p.y0) / 2 - 3.5));
  for (const x of [p.x0 + 4, p.x1 - 4]) g.art.palms.push({ x, y: p.y1 - 2, h: Math.min(12, p.y1 - p.y0 - 1) });
  stalls(g, t, 1 + tier);
  // The capitol (tier 5) faces the oasis from the north: a colonnade, a teal dome and flags.
  const nb = t.bandAt(t.y0) - 1;
  if (tier >= 5 && nb >= 0) {
    const cw = 44;
    const cap = t.landmark(nb, ax, { w: cw, d: 8, h: 11, roof: "dome", ramp: 1, mirror: false, district: "market", columns: true, light: true });
    if (cap) {
      g.art.specials.push("capitol");
      const ty = cap.y - cap.h - cap.d - 4;
      g.flag(cap.x, ty, 8, true);
      g.flag(cap.x + cw - 1, ty, 8, true);
      g.art.bunting.push({ x0: cap.x, y0: ty - 8, x1: cap.x + cw - 1, y1: ty - 8 });
    }
  }
  placeLandmarks(g, t, tier >= 5 ? ["hall"] : []);
  // Parade avenue: palms and obelisks either side, south of the main street.
  const bot = t.lines[t.lines.length - 1];
  g.art.avenue = { x0: ax, y0: t.y0, x1: ax, y1: bot };
  if (tier >= 4) {
    for (let bi = t.bandAt(t.y0) + 1; bi < t.bands.length; bi++) {
      const b = t.bands[bi];
      for (const s of [-1, 1]) {
        const x = ax + s * 6;
        t.block(bi, x - 3, x + 3);
        if (tier >= 5 && bi === t.bandAt(t.y0) + 1) {
          g.post.push(() => {
            g.r.rect(x - 1, b.front - 11, 3, 12, g.P[WL], K.Wall);
            g.r.rect(x + 1, b.front - 10, 1, 11, g.P[WM], K.Wall);
            g.r.rect(x - 2, b.front, 5, 1, g.P[WD], K.Wall);
            g.r.set(x, b.front - 12, g.P[TRIM], K.Detail);
            g.r.set(x, b.front - 13, g.P[TRIM], K.Detail);
          });
        } else g.art.palms.push({ x, y: b.front, h: 11 });
      }
    }
  }
  if (tier >= 3) g.art.bunting.push({ x0: p.x0, y0: p.y0 - 1, x1: p.x1, y1: p.y0 - 1 });
  g.flag(p.x1 - 5, p.y1, 10, true);
  t.o.build = (_x, _f, maxW, maxH, d) => houseSpec(g, d, maxW, maxH);
  t.o.filler = (x, y, w) => {
    if (w < 3) return;
    if (w >= 9 && rnd() < 0.35) gapTree(g)(x, y, w);
    else if (rnd() < 0.6) g.post.push(() => g.garden(x, y, Math.min(w, 5)));
  };
  t.fill();
  lamps(g, t);
  // Caravan yard with camels and horses (drawn live), irrigated fields and date palms outside.
  const cx = Math.round(ax + R * 1.05 + 6);
  const cy = Math.round(ay + R * 0.3);
  g.art.beasts.push({ x: cx, y: cy, key: "camel" });
  g.art.beasts.push({ x: cx + 4, y: cy + 10, key: tier >= 3 ? "horse" : "camel" });
  if (tier >= 4) g.art.beasts.push({ x: cx - 4, y: cy + 20, key: "camel" });
  g.field(ax - R * 1.05 - 14, ay + 6, 10, 6);
  for (let k = 0; k < tier; k++) {
    const a = 2.2 + k * 0.7;
    g.art.palms.push({ x: Math.round(ax + Math.cos(a) * (R * 1.05 + 12)), y: Math.round(ay + Math.sin(a) * (R * 0.9 + 10)), h: 11 + (k % 2) * 2 });
  }
}

function layoutAshborn(g: Gen) {
  const { ax, tier, rnd } = g;
  g.ground(1.02, GD);
  const t = new Town(g, { rowH: 28, plazaW: 12 + tier * 5, plazaH: 14, gap: [3, 4], sideEvery: tier >= 4 ? 56 : 0, avenue: 3 });
  g.avenueW = 3;
  t.streets();
  // Glowing vents in the plaza.
  for (let k = 0; k < 1 + Math.min(3, tier); k++) {
    const x = Math.round(t.plaza.x0 + 3 + rnd() * (t.plaza.x1 - t.plaza.x0 - 6));
    const y = t.plaza.y1 - 2 - Math.floor(rnd() * 3);
    g.post.push(() => {
      g.r.rect(x - 2, y, 5, 1, S.fire[0], K.Detail);
      g.r.rect(x - 1, y, 3, 1, S.fire[1], K.Detail);
      g.r.set(x, y - 1, S.fire[1], K.Detail);
      g.r.rect(x - 2, y + 1, 5, 1, g.P[OUT], K.Detail);
    });
    g.art.lights.push({ x, y, c: "#ff7a2a", r: 2 });
    g.art.smoke.push({ x, y: y - 2 });
  }
  // The obsidian spire north of the plaza: the tallest thing in the city (28–44 px).
  const nb = t.bandAt(t.y0) - 1;
  const sh = Math.min(42, 22 + tier * 4);
  if (nb >= 0) {
    const sp = t.landmark(nb, ax, { w: 12, d: 3, h: 6, roof: "flat", ramp: 0, mirror: false, district: "temple", light: true }, sh + 2);
    if (sp) {
      const cx = sp.x + 6;
      g.post.push(() => {
        for (let y = 0; y < sh; y++) {
          const half = y < sh * 0.4 ? 3 : y < sh * 0.7 ? 2 : y < sh * 0.9 ? 1 : 0;
          for (let x = -half; x <= half; x++) g.r.set(cx + x, sp.y - sp.h - 1 - y + (y < sp.h ? 0 : 0), x === 0 && y % 6 === 3 ? g.P[RL] : x < 0 ? g.P[WM] : x > 0 ? g.P[WIN] : g.P[RD], K.Wall);
        }
        if (g.lod) return;
        g.r.set(cx, sp.y - sp.h - 1 - sh, S.fire[1], K.Detail);
      });
      if (!g.lod) g.art.lights.push({ x: cx, y: sp.y - sp.h - 1 - sh, c: "#ff5a1f", r: 2.5 });
    }
  }
  g.flag(t.plaza.x1 - 3, t.plaza.y1, 10, true);
  placeLandmarks(g, t);
  t.o.build = (_x, _f, maxW, maxH, d) => houseSpec(g, d, maxW, maxH);
  t.fill();
  lamps(g, t);
  g.art.avenue = { x0: ax - g.R * 0.8, y0: t.y0, x1: ax + g.R * 0.8, y1: t.y0 };
}

/**
 * Gloamkin: a black-walled watch-city on the world's rim. A curtain wall ringed with
 * watchtowers (each with a red lens), the Eye Spire north of the plaza, and a camp of
 * castaways' shacks crowding the walls outside.
 */
function layoutGloamkin(g: Gen) {
  const { ax, ay, R, tier, rnd } = g;
  g.ground(1.04, GD);
  const t = new Town(g, { rowH: 26, plazaW: 12 + tier * 5, plazaH: 13, gap: [2, 4], sideEvery: tier >= 4 ? 56 : 0, avenue: 3 });
  g.avenueW = 3;
  t.streets();
  const r = g.r;
  // The Eye Spire: a stepped obsidian needle with a glowing red eye near the top.
  const nb = t.bandAt(t.y0) - 1;
  const sh = Math.min(44, 20 + tier * 5);
  if (nb >= 0) {
    const sp = t.landmark(nb, ax, { w: 12, d: 3, h: 7, roof: "flat", ramp: 0, mirror: false, district: "temple", light: true }, sh + 6);
    if (sp) {
      const cx = sp.x + 6;
      const base = sp.y - sp.h - 1;
      const eyeY = base - sh + 5;
      g.post.push(() => {
        for (let y = 0; y < sh; y++) {
          const half = y < sh * 0.35 ? 3 : y < sh * 0.65 ? 2 : y < sh * 0.92 ? 1 : 0;
          for (let x = -half; x <= half; x++) r.set(cx + x, base - y, x < 0 ? g.P[WM] : x > 0 ? g.P[OUT] : g.P[WD], K.Wall);
          if (y % 7 === 4 && half >= 1) r.set(cx, base - y, g.P[RL], K.Wall);
        }
        // The eye: a violet almond with a red iris.
        if (g.lod) { r.set(cx, eyeY, g.P[AC], K.Detail); return; }
        for (let x = -3; x <= 3; x++) {
          const hh = Math.abs(x) <= 1 ? 1 : 0;
          for (let y = -hh; y <= hh; y++) r.set(cx + x, eyeY + y, g.P[AC2], K.Detail);
        }
        r.set(cx, eyeY, g.P[AC], K.Detail);
        r.set(cx - 1, eyeY, g.P[WIN], K.Detail);
        r.set(cx + 1, eyeY, g.P[WIN], K.Detail);
        r.set(cx, eyeY - 2, g.P[RL], K.Detail);
      });
      if (!g.lod) {
        g.art.lights.push({ x: cx, y: eyeY, c: "#ff1a3a", r: 4 });
        g.art.lights.push({ x: cx, y: eyeY - 3, c: "#a070ff", r: 2.5 });
      }
    }
  }
  placeLandmarks(g, t);
  t.o.build = (_x, _f, maxW, maxH, d) => houseSpec(g, d, maxW, maxH);
  t.fill();
  lamps(g, t);
  // Curtain wall all round (even hamlets get a palisade), watchtowers every ~14 px.
  const hw = Math.round(R * 1.05) + 5;
  const top = t.bands.length ? t.bands[0].top - 4 : ay - R;
  const bot = t.lines[t.lines.length - 1] + 4;
  const wall = g.P[WM], wl = g.P[WL], wd = g.P[WD], dark = g.P[OUT];
  const towers: [number, number][] = [];
  const step = tier >= 3 ? 12 : 16;
  for (let x = -hw; x <= hw; x += step) { towers.push([ax + x, top + 1]); if (Math.abs(x) > 6) towers.push([ax + x, bot + 1]); }
  for (let y = top + step; y < bot - 4; y += step) { towers.push([ax - hw, y]); towers.push([ax + hw, y]); }
  towers.push([ax + hw, top + 1], [ax + hw, bot + 1]);
  g.take(ax - hw - 1, top - 2, ax + hw + 1, top + 1);
  g.post.push(() => {
    for (let x = -hw; x <= hw; x++) {
      r.set(ax + x, top, wall, K.Wall);
      r.set(ax + x, top + 1, dark, K.Wall);
      if (((x + hw) & 1) === 0) r.set(ax + x, top - 1, wd, K.Wall);
      if (Math.abs(x) <= 3) continue; // the gate
      r.set(ax + x, bot - 1, wl, K.Wall);
      r.set(ax + x, bot, wall, K.Wall);
      r.set(ax + x, bot + 1, dark, K.Wall);
      if (((x + hw) & 1) === 0) r.set(ax + x, bot - 2, wd, K.Wall);
    }
    for (let y = top; y <= bot + 1; y++) {
      r.set(ax - hw, y, wd, K.Wall);
      r.set(ax - hw + 1, y, wall, K.Wall);
      r.set(ax + hw - 1, y, wall, K.Wall);
      r.set(ax + hw, y, dark, K.Wall);
    }
    const th = tier >= 4 ? 11 : 8;
    for (const [tx, ty] of towers) {
      // Slim tower: a dark shaft, a wider lantern room, a pointed cap and a red lens.
      r.rect(tx - 1, ty - th, 3, th + 1, wall, K.Wall);
      r.rect(tx + 1, ty - th, 1, th + 1, dark, K.Wall);
      r.rect(tx - 2, ty - th - 3, 5, 3, wd, K.Wall);
      r.set(tx, ty - th - 2, g.P[AC], K.Detail);
      r.set(tx - 2, ty - th - 4, g.P[RM], K.Roof);
      r.rect(tx - 1, ty - th - 5, 3, 2, g.P[RM], K.Roof);
      r.set(tx, ty - th - 6, g.P[RL], K.Roof);
    }
    // Gate: two dark pylons and a lintel with an eye sigil.
    for (const gx of [ax - 6, ax + 4]) {
      r.rect(gx, bot - 10, 3, 12, wall, K.Wall);
      r.rect(gx + 2, bot - 10, 1, 12, dark, K.Wall);
    }
    r.rect(ax - 6, bot - 11, 13, 2, wd, K.Wall);
    r.set(ax, bot - 10, g.P[AC], K.Detail);
  });
  if (!g.lod) {
    const th = tier >= 4 ? 11 : 8;
    for (const [tx, ty] of towers) g.art.lights.push({ x: tx, y: ty - th - 2, c: "#ff2040", r: 1.5 });
  }
  // The castaways' camp: patched shacks and lean-tos crowding outside the walls.
  const camp = (x0: number, x1: number, y0: number, y1: number, n: number) => {
    for (let k = 0; k < n; k++) {
      const x = Math.round(x0 + rnd() * (x1 - x0));
      const y = Math.round(y0 + rnd() * (y1 - y0));
      const w = 4 + Math.floor(rnd() * 3);
      // Patched, faded cloth and boards (lighter than the black town, so the camp reads).
      const walls = [g.P[WL], g.P[TRIM], g.P[RL]];
      const roofs = [g.P[BL], g.P[RM], g.P[TRIM], g.P[AC2]];
      const a = walls[Math.floor(rnd() * walls.length)];
      const b = roofs[Math.floor(rnd() * roofs.length)];
      const lean = rnd() < 0.5;
      g.post.push(() => {
        if (lean) {
          // Lean-to: a sloped sheet over a pole.
          for (let j = 0; j < w; j++) r.rect(x + j, y - Math.floor((w - j) * 0.7), 1, Math.floor((w - j) * 0.7) + 1, (j & 1) ? a : b, K.Roof);
          r.set(x, y - Math.floor(w * 0.7) - 1, dark, K.Detail);
        } else {
          // Shack: patched walls, a slanted roof, a dark doorway.
          r.rect(x, y - 3, w, 4, a, K.Wall);
          r.rect(x + w - 1, y - 3, 1, 4, dark, K.Wall);
          r.rect(x - 1, y - 5, w + 1, 2, b, K.Roof);
          r.set(x + 1, y - 1, dark, K.Wall);
          r.set(x + 1, y, dark, K.Wall);
        }
      });
      if (!g.lod && rnd() < 0.35) {
        g.art.lights.push({ x: x + 2, y: y + 1, c: "#ff9a40", r: 1.5 });
        if (rnd() < 0.5) g.art.smoke.push({ x: x + 2, y: y - 4 });
      }
    }
  };
  const n = 3 + tier * 3;
  camp(ax - hw - 26, ax - hw - 7, top + 6, bot + 2, n >> 1);
  camp(ax + hw + 6, ax + hw + 22, top + 6, bot + 2, n >> 1);
  camp(ax - hw + 2, ax + hw - 8, bot + 9, bot + 20, n);
  g.flag(t.plaza.x1 - 3, t.plaza.y1, 10, true);
  g.art.avenue = { x0: ax, y0: t.y0, x1: ax, y1: t.lines[t.lines.length - 1] };
}

/**
 * Mirefolk: a crowded marsh village. Small thatched huts packed tight along boardwalks, reed beds
 * in every gap, and still pools all round where the eel traps are set.
 */
function layoutMirefolk(g: Gen) {
  const { ax, ay, R, tier, rnd } = g;
  g.ground(1.0);
  const t = new Town(g, { rowH: 24, plazaW: 10 + tier * 4, plazaH: 10 + Math.min(3, tier), gap: [1, 3], sideEvery: 0, avenue: 2 });
  g.avenueW = 2;
  t.streets();
  g.flag(t.plaza.x0 + 3, t.plaza.y1 - 1, 7, false);
  placeLandmarks(g, t);
  if (g.sd.specials[tier - 1].includes("market")) stalls(g, t, tier + 1);
  t.o.build = (_x, _f, maxW, maxH, d) => houseSpec(g, d, maxW, maxH);
  t.o.filler = reeds(g);
  t.fill();
  // Marsh pools ringing the village, each with reeds on its rim.
  const n = 3 + tier;
  for (let k = 0; k < n; k++) {
    const a = (k / n) * Math.PI * 2 + 0.4 + rnd() * 0.3;
    const px = Math.round(ax + Math.cos(a) * (R * 1.05 + 7));
    const py = Math.round(ay + Math.sin(a) * (R * 0.85 + 6));
    const rx = 4 + rnd() * 3;
    g.pool(px, py, rx, 1.8 + rnd(), false);
    if (!g.lod) {
      g.post.push(() => {
        for (let j = -1; j <= 1; j += 2) {
          const x = Math.round(px + j * (rx + 1));
          for (let h = 0; h < 4; h++) g.r.set(x, py - h, h === 3 ? g.P[AC2] : g.P[AC], K.Leaf);
        }
      });
    }
  }
  g.art.avenue = null;
}

/** Reeds and cattails filling a gap between huts. */
function reeds(g: Gen) {
  return (x: number, y: number, w: number) => {
    if (w < 3 || g.lod) return;
    g.take(x, y - 6, x + w - 1, y);
    g.post.push(() => {
      for (let xx = x + 1; xx < x + w - 1; xx += 2) {
        const h = 3 + ((xx * 7 + y) % 3);
        for (let k = 0; k < h; k++) g.r.set(xx, y - k, k === h - 1 && (xx & 2) ? g.P[AC2] : g.P[k < 2 ? BD : AC], K.Leaf);
      }
    });
  };
}

/**
 * Gildborn: a city of merchant princes. Marble houses with gilded roofs on a wide grid, a
 * colonnaded plaza with a golden obelisk and fountain, lamps on every avenue.
 */
function layoutGildborn(g: Gen) {
  const { ax, tier } = g;
  g.ground(1.04);
  const t = new Town(g, { rowH: 30, plazaW: 16 + tier * 6, plazaH: 13 + Math.min(3, tier), gap: [4, 7], sideEvery: tier >= 3 ? 70 : 0, avenue: 4 });
  g.avenueW = 4;
  t.streets();
  const p = t.plaza;
  const cx = Math.round((p.x0 + p.x1) / 2);
  const cy = Math.round((p.y0 + p.y1) / 2);
  if (tier >= 2) g.pool(cx + 6, cy + 1, 4, 1.6);
  const ox = cx - 5;
  const oy = p.y1 - 2;
  const tall = 10 + tier * 2;
  g.post.push(() => {
    if (g.lod) return;
    // A golden obelisk on a marble plinth.
    g.r.rect(ox - 2, oy - 1, 5, 2, g.P[WM], K.Wall);
    for (let y = 1; y < tall; y++) {
      const half = y < tall - 3 ? 1 : 0;
      for (let x = -half; x <= half; x++) g.r.set(ox + x, oy - y, x > 0 ? g.P[RD] : x < 0 ? g.P[RL] : g.P[RM], K.Wall);
    }
    g.r.set(ox, oy - tall, g.P[AC], K.Detail);
  });
  if (!g.lod) g.art.lights.push({ x: ox, y: oy - tall, c: "#ffe27a", r: 2 });
  g.flag(p.x1 - 3, p.y1, 11, true);
  g.flag(p.x0 + 2, p.y1, 11, true);
  placeLandmarks(g, t);
  if (g.sd.specials[tier - 1].includes("market")) stalls(g, t, tier, tier >= 2 ? 20 : 0);
  t.o.build = (_x, _f, maxW, maxH, d) => houseSpec(g, d, maxW, maxH);
  t.o.filler = (x, y, w) => { if (g.rnd() < 0.6) gapTree(g)(x, y, w); };
  t.fill();
  lamps(g, t);
  g.art.avenue = { x0: ax, y0: t.y0, x1: ax, y1: t.lines[t.lines.length - 1] };
}

/**
 * Lumenari: a college town on a neat grid. Libraries under domes, gabled workshops, lamps on
 * every street, and at the heart a tall brass lens tower whose lamp shines across the land.
 */
function layoutLumenari(g: Gen) {
  const { ax, tier } = g;
  g.ground(1.04);
  const t = new Town(g, { rowH: 28, plazaW: 16 + tier * 3, plazaH: 13, gap: [3, 6], sideEvery: tier >= 4 ? 64 : 0, avenue: 3 });
  g.avenueW = 3;
  t.streets();
  const p = t.plaza;
  const ox = Math.round((p.x0 + p.x1) / 2) - 4;
  const oy = p.y1 - 2;
  const tall = 16 + tier * 3;
  g.post.push(() => {
    if (g.lod) return;
    // The lens tower: a stone shaft banded with brass, a lamp room and a glowing lens.
    g.r.rect(ox - 3, oy - 2, 7, 3, g.P[WD], K.Wall);
    for (let y = 2; y < tall; y++) {
      const brass = y % 6 === 0;
      for (let x = -1; x <= 1; x++) g.r.set(ox + x, oy - y, brass ? g.P[TRIM] : x > 0 ? g.P[WD] : x < 0 ? g.P[WL] : g.P[WM], K.Wall);
    }
    g.r.rect(ox - 2, oy - tall - 2, 5, 3, g.P[RM], K.Wall);
    g.r.rect(ox - 1, oy - tall - 1, 3, 1, g.P[AC], K.Detail);
    g.r.set(ox, oy - tall - 3, g.P[TRIM], K.Detail);
  });
  if (!g.lod) g.art.lights.push({ x: ox, y: oy - tall - 1, c: "#7ad8ff", r: 4 });
  g.flag(p.x1 - 3, p.y1, 10, true);
  placeLandmarks(g, t);
  if (g.sd.specials[tier - 1].includes("market")) stalls(g, t, tier, tier >= 2 ? 20 : 0);
  t.o.build = (_x, _f, maxW, maxH, d) => houseSpec(g, d, maxW, maxH);
  t.o.filler = (x, y, w) => { if (g.rnd() < 0.4) gapTree(g)(x, y, w); };
  t.fill();
  lamps(g, t);
  g.art.avenue = { x0: ax, y0: t.y0, x1: ax, y1: t.lines[t.lines.length - 1] };
}

/**
 * Saltreavers: a raiders' harbour. Tarred longhouses by the water, a pier crowded with
 * longships, a beacon at its end, and a stake palisade on the landward side.
 */
function layoutSaltreavers(g: Gen) {
  layoutTidewrights(g);
  const { ax, ay, R, vx, vy } = g;
  if (g.lod) return;
  // Palisade: sharpened stakes round the town, open toward the sea.
  g.post.push(() => {
    const n = 40;
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2;
      const dx = Math.cos(a);
      const dy = Math.sin(a);
      if (dx * vx + dy * vy > 0.35) continue; // the harbour side stays open
      const x = Math.round(ax + dx * (R * 1.08 + 4));
      const y = Math.round(ay + dy * (R * 0.92 + 4));
      for (let h = 0; h < 5; h++) g.r.set(x, y - h, h === 4 ? g.P[WL] : h > 2 ? g.P[WM] : g.P[WD], K.Wall);
    }
  });
}

/**
 * Cloudsworn: a temple town high on the mountain. Steep conical roofs on white walls, prayer
 * flags strung across the paths, and a many-tiered pagoda with a golden bell at its heart.
 */
function layoutCloudsworn(g: Gen) {
  const { tier } = g;
  g.ground(1.0);
  const t = new Town(g, { rowH: 26, plazaW: 14 + tier * 4, plazaH: 12 + Math.min(3, tier), gap: [4, 8], sideEvery: 0, avenue: 2 });
  g.avenueW = 2;
  t.streets();
  const p = t.plaza;
  const cx = Math.round((p.x0 + p.x1) / 2);
  const cy = p.y1 - 2;
  const levels = 2 + Math.min(3, tier);
  g.post.push(() => {
    if (g.lod) return;
    // The pagoda: white walls under red eaves, narrowing as it rises, a golden finial on top.
    let y = cy;
    for (let k = 0; k < levels; k++) {
      const w = 15 - k * 3;
      g.r.rect(cx - (w >> 1), y - 4, w, 4, g.P[WL], K.Wall);
      g.r.rect(cx - (w >> 1), y - 4, 1, 4, g.P[WM], K.Wall);
      g.r.set(cx, y - 2, g.P[WIN], K.Detail);
      g.r.rect(cx - (w >> 1) - 2, y - 6, w + 4, 2, g.P[RM], K.Roof);
      g.r.rect(cx - (w >> 1) - 2, y - 5, w + 4, 1, g.P[RD], K.Roof);
      g.r.set(cx - (w >> 1) - 3, y - 7, g.P[RL], K.Roof);
      g.r.set(cx + (w >> 1) + 3, y - 7, g.P[RL], K.Roof);
      y -= 6;
    }
    g.r.rect(cx, y - 4, 1, 4, g.P[AC], K.Detail);
    g.r.rect(cx - 1, y - 2, 3, 1, g.P[AC], K.Detail);
    // Prayer flags strung from the pagoda to the corners of the square.
    const cols = [g.P[AC], g.P[BM], g.P[RM], g.P[WL], g.P[AC2]];
    for (const [ex, ey] of [[p.x0 + 1, p.y0 + 1], [p.x1 - 1, p.y0 + 1]]) {
      const sx = cx;
      const sy = cy - 10;
      const n = Math.max(4, Math.round(Math.hypot(ex - sx, ey - sy)));
      for (let k = 1; k < n; k++) {
        const f = k / n;
        const x = Math.round(sx + (ex - sx) * f);
        const yy = Math.round(sy + (ey - sy) * f + Math.sin(f * Math.PI) * 3);
        g.r.set(x, yy, k % 2 ? cols[(k >> 1) % cols.length] : g.P[OUT], K.Detail);
      }
    }
  });
  if (!g.lod) g.art.lights.push({ x: cx, y: cy - levels * 6 - 2, c: "#ffd27a", r: 3 });
  placeLandmarks(g, t);
  if (g.sd.specials[tier - 1].includes("market")) stalls(g, t, tier, tier >= 2 ? 20 : 0);
  t.o.build = (_x, _f, maxW, maxH, d) => houseSpec(g, d, maxW, maxH);
  t.o.filler = () => {};
  t.fill();
  g.art.avenue = null;
}


// ---------------------------------------------------------------- Vorsk: onion domes and tent roofs

/** Dome tones (dark, mid, light), all from the Vorsk palette or the shared tones. */
type Tones = [number, number, number];
function domeTones(g: Gen): Tones[] {
  return [
    [hexU32(SH.crop[0]), g.P[AC], hexU32(SH.glow[0])], // gold
    [hexU32(SH.water[0]), hexU32(SH.water[1]), hexU32(SH.water[2])], // blue
    [hexU32(SH.leaf[0]), hexU32(SH.leaf[1]), hexU32(SH.leaf[2])], // green
    [g.P[RD], g.P[RM], g.P[RL]], // red
  ];
}

/**
 * An onion dome on a little drum: the bulb swells out past the drum, then draws in to a point
 * with a gold spike. (cx, base): the foot of the drum. Returns the y of the spike's tip.
 */
function onionDome(g: Gen, cx: number, base: number, w: number, tone: Tones, stripes = false): number {
  const r = g.r;
  const drumW = Math.max(3, Math.round(w * 0.55)) | 1;
  const drumH = w >= 7 ? 3 : 2;
  r.rect(cx - (drumW >> 1), base - drumH, drumW, drumH, g.P[WL], K.Wall);
  r.rect(cx + (drumW >> 1), base - drumH, 1, drumH, g.P[WD], K.Wall);
  if (drumW >= 5) r.rect(cx, base - drumH + 1, 1, drumH - 1, g.P[OUT], K.Wall);
  const y0 = base - drumH;
  const H = Math.round(w * 1.3);
  for (let j = 0; j < H; j++) {
    const t = j / (H - 1);
    const sh = t < 0.35 ? 0.6 + 0.4 * Math.sin((t / 0.35) * Math.PI / 2) : Math.pow(Math.cos(((t - 0.35) / 0.65) * Math.PI / 2), 1.5);
    const hw = (w / 2) * sh;
    const y = y0 - 1 - j;
    for (let x = Math.round(cx - hw); x <= Math.round(cx + hw); x++) {
      const u = (x - cx) / Math.max(0.5, hw);
      let c = u < -0.35 ? tone[2] : u > 0.4 ? tone[0] : tone[1];
      if (stripes && ((x - cx + j * 2 + 64) >> 1) % 2 === 0) c = u > 0.4 ? g.P[GL] : g.P[TRIM];
      r.set(x, y, c, K.Detail);
    }
  }
  const tip = y0 - H;
  // Glint on the shoulder, then the gold spike and its ball.
  r.set(Math.round(cx - w * 0.22), y0 - Math.round(H * 0.45), hexU32(SH.snow[0]), K.Detail);
  r.rect(cx, tip - 3, 1, 4, g.P[AC], K.Detail);
  r.set(cx, tip - 1, hexU32(SH.glow[0]), K.Detail);
  r.set(cx - 1, tip - 2, g.P[AC], K.Detail);
  r.set(cx + 1, tip - 2, g.P[AC], K.Detail);
  return tip - 4;
}

/** A tall pointed tent roof in dark green with a gold spike, over a tower top at y. */
function tentRoof(g: Gen, cx: number, y: number, hw: number): number {
  const r = g.r;
  const H = hw * 2 + 3;
  const dark = hexU32(SH.leaf[0]);
  const mid = hexU32(SH.leaf[1]);
  for (let k = 0; k < H; k++) {
    const h2 = Math.round((hw + 1) * (1 - k / H));
    for (let x = cx - h2; x <= cx + h2; x++) r.set(x, y - k, x < cx ? mid : x > cx ? dark : (k & 1 ? mid : dark), K.Roof);
    if (k % 4 === 2 && h2 >= 2) r.set(cx - h2 + 1, y - k, g.P[AC], K.Detail); // gilt ribs
  }
  r.rect(cx, y - H - 3, 1, 4, g.P[AC], K.Detail);
  r.set(cx, y - H - 4, hexU32(SH.glow[0]), K.Detail);
  return y - H - 4;
}

/** The Vorsk emblem, a small gold snowflake (3×3), centred on (x, y). */
function flake(g: Gen, x: number, y: number) {
  const c = g.P[AC];
  for (const [dx, dy] of [[0, 0], [-1, -1], [1, -1], [-1, 1], [1, 1], [0, -1], [0, 1]]) g.r.set(x + dx, y + dy, c, K.Detail);
}

/**
 * The Iron Vigil: a colossal monument outside every Vorsk town, growing with the city. A giant
 * soldier in a greatcoat and fur hat raises a great red banner bearing the snowflake of the north
 * and rests a sword point-down; the stepped granite plinth has a red band and a gold plaque, with
 * an eternal flame burning at each corner. Original design. (x, base): the foot of the plinth;
 * `H`: the height from the foot to the top of the banner pole.
 */
export function ironVigil(g: Gen, x: number, base: number, H: number) {
  const r = g.r;
  const P = g.P;
  const ink = P[OUT];
  const iron = P[WD];
  const ironL = P[WM];
  const ironH = P[WL];
  const red = P[RM];
  const redD = P[RD];
  const redL = P[RL];
  const gold = P[AC];
  const pale = P[TRIM];
  // The stepped plinth: two granite steps and a tall die with a red band and a gold plaque.
  const pw = Math.round(H * 0.34) | 1;
  const ph = Math.round(H * 0.2);
  r.rect(x - (pw >> 1) - 5, base - 3, pw + 10, 3, ironL, K.Wall);
  r.rect(x - (pw >> 1) - 5, base - 3, pw + 10, 1, ironH, K.Wall);
  r.rect(x - (pw >> 1) - 3, base - 6, pw + 6, 3, ironH, K.Wall);
  const dTop = base - 6 - ph;
  r.rect(x - (pw >> 1), dTop, pw, ph, ironL, K.Wall);
  r.rect(x - (pw >> 1), dTop, 2, ph, ironH, K.Wall);
  r.rect(x + (pw >> 1) - 1, dTop, 2, ph, iron, K.Wall);
  r.rect(x - (pw >> 1), dTop + 3, pw, 3, redD, K.Wall);
  r.rect(x - (pw >> 1), dTop + 4, pw, 1, red, K.Wall);
  const py = dTop + Math.round(ph * 0.55);
  r.rect(x - 5, py, 11, 4, gold, K.Detail);
  for (let k = -3; k <= 3; k += 2) r.set(x + k, py + 1, P[AC2], K.Detail), r.set(x + k + 1, py + 2, P[AC2], K.Detail);
  r.rect(x - (pw >> 1) - 1, dTop - 2, pw + 2, 2, ironH, K.Wall); // cornice
  // The figure, F tall from the boots to the crown of the fur hat. Lit from the left.
  const F = Math.round(H * 0.58);
  const u = F / 40; // proportions are drawn for a 40-px figure and scaled
  const S = (v: number) => Math.max(1, Math.round(v * u));
  const feet = dTop - 3;
  const top = feet - F;
  // Fur hat: a crown and a wide turned-up brim, ear flaps down.
  r.rect(x - S(3), top, S(6) + 1, S(3), iron, K.Detail);
  r.rect(x - S(4), top + S(3), S(8) + 1, S(2), ironH, K.Detail);
  r.rect(x - S(4), top + S(5), S(1), S(3), iron, K.Detail);
  r.rect(x + S(4), top + S(5), S(1), S(3), iron, K.Detail);
  // Face, set back under the brim, and the jaw.
  r.rect(x - S(2), top + S(5), S(4) + 1, S(4), ironL, K.Detail);
  r.rect(x - S(2), top + S(5), S(1), S(4), ironH, K.Detail);
  r.rect(x - S(1), top + S(9), S(2) + 1, S(1), ironL, K.Detail); // neck
  // Shoulders, broad, with the white-fur collar of the greatcoat.
  const sh = top + S(10);
  const sw = S(7);
  r.rect(x - sw, sh, sw * 2 + 1, S(2), iron, K.Detail);
  r.rect(x - S(3), sh, S(6) + 1, S(1), ironH, K.Detail);
  // The greatcoat: chest to waist, then a flared skirt to the shins, split at the front.
  const waist = sh + S(12);
  const hem = feet - S(5);
  for (let y = sh + S(2); y <= hem; y++) {
    const w = y < waist ? sw - Math.round(((y - sh) / Math.max(1, waist - sh)) * S(1.5)) : Math.round(sw - S(1.5) + ((y - waist) / Math.max(1, hem - waist)) * S(4));
    r.rect(x - w, y, w * 2 + 1, 1, iron, K.Detail);
    r.rect(x - w, y, S(2), 1, ironH, K.Detail);
    r.rect(x - w + S(2), y, S(1), 1, ironL, K.Detail);
  }
  r.rect(x - sw + S(1), waist, sw * 2 - S(1), S(1), ink, K.Detail); // belt
  r.rect(x - S(1), waist, S(2), S(1), gold, K.Detail); // buckle
  for (let y = waist + S(1); y <= hem; y++) r.set(x + S(1), y, ink, K.Detail); // the coat's split
  for (let k = 0; k < 3; k++) r.set(x - S(1), sh + S(3) + k * S(3), gold, K.Detail); // buttons
  // Legs striding beneath the hem, heavy boots.
  r.rect(x - S(4), hem + 1, S(3), feet - hem - 1, iron, K.Detail);
  r.rect(x + S(2), hem + 1, S(3), feet - hem - 1, ironL, K.Detail);
  r.rect(x - S(5), feet - S(2), S(4), S(2) + 1, ink, K.Detail);
  r.rect(x + S(2), feet - S(2), S(4), S(2) + 1, ink, K.Detail);
  // The left arm down and out, the hand on a long sword resting point-down.
  const lx = x - sw;
  for (let k = 0; k <= S(11); k++) r.rect(lx - Math.round(k * 0.35) - S(1), sh + S(1) + k, S(2), 1, iron, K.Detail);
  const hx0 = lx - Math.round(S(11) * 0.35) - S(1);
  const hy0 = sh + S(12);
  r.rect(hx0 - S(2), hy0, S(4), S(1), gold, K.Detail); // the guard
  r.rect(hx0 - S(1) + 1, hy0 - S(2), 1, S(2), gold, K.Detail); // the grip
  r.rect(hx0 - S(1) + 1, hy0 + 1, 1, feet - hy0, ironH, K.Detail); // the blade
  // The right arm raised high and clear of the body, gripping the banner pole.
  const ax0 = x + sw;
  const hx = ax0 + S(5);
  const hy = top - S(2);
  const n = sh - hy;
  for (let k = 0; k <= n; k++) {
    const xx = Math.round(ax0 + ((hx - ax0) * k) / n);
    r.rect(xx - S(1), sh + S(1) - k, S(2) + 1, 1, k % 3 ? iron : ironL, K.Detail);
  }
  r.rect(hx - S(1), hy - S(1), S(3), S(2), ironL, K.Detail); // the fist
  // The pole, from the waist up past the fist; the flag streams from its top.
  const poleTop = base - H;
  r.rect(hx + S(1), poleTop, S(1), waist - poleTop, ink, K.Detail);
  r.rect(hx + S(1) - 1, poleTop - S(2), S(1) + 2, S(2), gold, K.Detail);
  const fw = Math.max(14, Math.round(H * 0.32));
  const fh = Math.max(8, Math.round(H * 0.17));
  const fx0 = hx + S(2) + 1;
  for (let k = 0; k < fw; k++) {
    const wv = Math.round(Math.sin((k / fw) * Math.PI * 1.7) * Math.max(1.5, fh * 0.14));
    const len = k > fw - 4 ? fh - ((k * 5) % 4) : fh;
    r.rect(fx0 + k, poleTop + wv, 1, len, k % 5 === 4 ? redD : red, K.Detail);
    r.set(fx0 + k, poleTop + wv, redL, K.Detail);
    r.set(fx0 + k, poleTop + wv + len - 1, redD, K.Detail);
  }
  // The snowflake of the north on the flag.
  const cx = fx0 + Math.round(fw * 0.42);
  const cy = poleTop + Math.round(fh / 2);
  const arm = Math.max(2, Math.round(fh * 0.3));
  for (let k = -arm; k <= arm; k++) {
    r.set(cx + k, cy, pale, K.Detail);
    r.set(cx, cy + k, pale, K.Detail);
    if (Math.abs(k) <= arm - 1) r.set(cx + k, cy + k, pale, K.Detail), r.set(cx + k, cy - k, pale, K.Detail);
  }
  // Eternal flames in iron bowls at the plinth's front corners.
  for (const ex of [x - (pw >> 1) - 6, x + (pw >> 1) + 6]) {
    r.rect(ex - 3, base - 4, 7, 4, ink, K.Wall);
    r.rect(ex - 2, base - 8, 5, 4, hexU32(SH.fire[0]), K.Detail);
    r.rect(ex - 1, base - 10, 3, 2, hexU32(SH.fire[0]), K.Detail);
    r.set(ex, base - 11, hexU32(SH.fire[1]), K.Detail);
    r.rect(ex - 1, base - 7, 3, 2, hexU32(SH.fire[1]), K.Detail);
  }
}

/**
 * The heroes' square: a bronze-dark statue of the ruler in a long coat and fur hat, one arm
 * raised over the city, on a stepped plinth with a gold plaque, an eternal flame either side.
 * (x, base): the foot of the plinth.
 */
function rulerStatue(g: Gen, x: number, base: number) {
  const r = g.r;
  const dark = g.P[OUT];
  const body = g.P[WD];
  const lit = g.P[WM];
  // Stepped plinth.
  r.rect(x - 5, base - 2, 11, 2, g.P[WL], K.Wall);
  r.rect(x - 4, base - 7, 9, 5, g.P[WM], K.Wall);
  r.rect(x - 4, base - 7, 1, 5, g.P[WL], K.Wall);
  r.rect(x + 4, base - 7, 1, 5, g.P[WD], K.Wall);
  r.rect(x - 1, base - 5, 3, 1, g.P[AC], K.Detail); // gold plaque
  // The figure: a long flared coat, shoulders, a fur hat, the right arm raised high.
  const f = base - 7;
  r.rect(x - 2, f - 4, 5, 4, body, K.Detail);
  r.rect(x - 3, f - 2, 7, 2, body, K.Detail);
  r.rect(x - 2, f - 9, 5, 5, body, K.Detail);
  r.rect(x - 2, f - 9, 1, 9, lit, K.Detail);
  r.rect(x - 1, f - 12, 3, 3, lit, K.Detail); // head
  r.rect(x - 2, f - 13, 5, 2, dark, K.Detail); // fur hat
  for (let k = 0; k < 6; k++) r.set(x + 3 + (k >> 1), f - 9 - k, body, K.Detail); // raised arm
  r.set(x + 6, f - 15, lit, K.Detail);
  r.rect(x - 3, f - 8, 1, 5, body, K.Detail); // the other arm at his side
  r.rect(x - 2, f - 6, 5, 1, g.P[RM], K.Detail); // a red sash
  // Eternal flames in dark bowls.
  for (const fx of [x - 7, x + 7]) {
    r.rect(fx - 2, base - 2, 5, 2, dark, K.Wall);
    r.rect(fx - 1, base - 4, 3, 2, hexU32(SH.fire[0]), K.Detail);
    r.set(fx, base - 5, hexU32(SH.fire[1]), K.Detail);
    r.set(fx, base - 4, hexU32(SH.fire[1]), K.Detail);
  }
}

/** A white-walled chapel with a red roof band and one onion dome, standing in a gap of a row. */
function vorskChapel(g: Gen) {
  return (x: number, y: number, w: number): boolean => {
    if (w < 8) return false;
    const cw = w >= 11 ? 9 : 7;
    const x0 = x + ((w - cw) >> 1);
    const bh = 8;
    const tone = domeTones(g)[Math.floor(g.rnd() * 4)];
    const stripes = g.rnd() < 0.3;
    const dw = cw >= 9 ? 7 : 5;
    const top = y - bh - 2 - Math.round(dw * 1.3) - 8;
    g.take(x0 - 1, top, x0 + cw, y);
    g.post.push(() => {
      const r = g.r;
      r.rect(x0, y - bh, cw, bh + 1, g.P[TRIM], K.Wall);
      r.rect(x0 + cw - 2, y - bh, 2, bh + 1, g.P[GL], K.Wall);
      r.rect(x0 - 1, y - bh - 2, cw + 2, 2, g.P[RM], K.Roof);
      r.rect(x0 - 1, y - bh - 1, cw + 2, 1, g.P[RD], K.Roof);
      r.rect(x0 + (cw >> 1) - 1, y - 3, 3, 4, g.P[RD], K.Wall); // door
      for (const wx of [x0 + 1, x0 + cw - 2]) r.rect(wx, y - bh + 2, 1, 2, g.P[WIN], K.Wall); // narrow windows
      onionDome(g, x0 + (cw >> 1), y - bh - 2, dw, tone, stripes);
    });
    return true;
  };
}

/**
 * Vorsk: a fortress town of the frozen north. Grey stone blocks under dark red roofs on a strict
 * grid, the Council Hall with its tall radio mast at the head of the square, and an eight-sided
 * star fort around it all: thick walls and a bastion tower at every corner.
 */
function layoutVorsk(g: Gen) {
  const { ax, ay, R, tier } = g;
  g.ground(1.02);
  const av = 4;
  const t = new Town(g, { rowH: 28, plazaW: 14 + tier * 6, plazaH: 13 + Math.min(3, tier), gap: [3, 4], sideEvery: tier >= 4 ? 56 : 0, avenue: av });
  g.avenueW = av;
  t.streets();
  // The Council Hall north of the square, with a radio mast and a red lamp on top.
  const nb = t.bandAt(t.y0) - 1;
  if (nb >= 0) {
    const hall = t.landmark(nb, ax, { w: 22 + 2 * Math.min(4, tier), d: 7, h: 12 + 2 * Math.min(3, tier - 1), roof: "flat", ramp: 0, mirror: false, district: "temple", light: true, columns: true });
    if (hall) {
      const top = hall.y - hall.h - hall.d;
      const mx = hall.x + (hall.w >> 1);
      const mh = 8 + tier * 2;
      const tones = domeTones(g);
      const size = g.size;
      const bigW = 9 + 2 * Math.min(2, tier >> 1);
      // A metropolis raises the Iron Tower on its hall: stepped tiers of lit offices, a small
      // gold dome and a long spire. An Iron Capital adds another tier.
      const steps: [number, number][] = size >= 8 ? [[25, 12], [21, 11], [17, 10], [13, 9], [9, 8], [5, 6]] : size >= 7 ? [[21, 11], [17, 10], [13, 9], [9, 8], [5, 6]] : [];
      const stepH = steps.reduce((a, [, h]) => a + h, 0);
      const crownW = steps.length ? 7 : bigW;
      const spire = steps.length ? mh + 6 : mh;
      const lampY = top - stepH - 3 - Math.round(crownW * 1.3) - 5 - spire;
      g.post.push(() => {
        if (g.lod) return;
        const r = g.r;
        // Onion domes on the roof: coloured ones at the ends, more of them as the city grows.
        const sideW = hall.w >= 26 ? 7 : 5;
        onionDome(g, hall.x + 4, top, sideW, tones[1]);
        onionDome(g, hall.x + hall.w - 5, top, sideW, tones[2], true);
        if (hall.w >= 28 || size >= 6) {
          onionDome(g, hall.x + 9, top, 5, tones[3]);
          onionDome(g, hall.x + hall.w - 10, top, 5, tones[1], true);
        }
        let tip: number;
        if (steps.length) {
          let y = top;
          for (const [w, h] of steps) {
            const x0 = mx - (w >> 1);
            r.rect(x0, y - h, w, h, g.P[WM], K.Wall);
            r.rect(x0, y - h, 1, h, g.P[WL], K.Wall);
            r.rect(x0 + w - 1, y - h, 1, h, g.P[WD], K.Wall);
            r.rect(x0 - 1, y - h, w + 2, 1, g.P[WL], K.Wall); // cornice
            for (let wy = y - h + 2; wy < y - 1; wy += 2) for (let wx = x0 + 2; wx < x0 + w - 2; wx += 2) r.set(wx, wy, g.P[WIN], K.Wall);
            r.set(x0 - 1, y - h - 1, g.P[AC], K.Detail);
            r.set(x0 + w, y - h - 1, g.P[AC], K.Detail);
            y -= h;
          }
          // A red banner down the tower's face.
          r.rect(mx - 1, top - stepH + 3, 3, Math.min(14, stepH - 6), g.P[RM], K.Detail);
          tip = onionDome(g, mx, y, crownW, tones[0]);
        } else tip = onionDome(g, mx, top, bigW, tones[0]);
        // From its tip a tall gold spire, a red lamp at the top.
        r.line(mx, tip, mx, tip - spire, g.P[AC], K.Detail);
        for (let k = 3; k < spire; k += 4) r.set(mx - 1, tip - k, g.P[AC], K.Detail), r.set(mx + 1, tip - k, g.P[AC], K.Detail);
        r.set(mx, tip - spire - 1, g.P[RL], K.Detail);
        // A long red banner down the front of the hall.
        r.rect(mx - 2, hall.y - hall.h + 2, 5, Math.max(6, hall.h - 4), g.P[RM], K.Detail);
        r.rect(mx + 2, hall.y - hall.h + 2, 1, Math.max(6, hall.h - 4), g.P[RD], K.Detail);
        flake(g, mx, hall.y - hall.h + 5);
        // A long red slogan banner across the front, its words in pale letters.
        const sy = hall.y - hall.h + 1;
        r.rect(hall.x + 2, sy - 2, hall.w - 4, 3, g.P[RM], K.Detail);
        r.rect(hall.x + 2, sy, hall.w - 4, 1, g.P[RD], K.Detail);
        for (let x = hall.x + 4; x < hall.x + hall.w - 4; x++) if ((x - hall.x) % 6 !== 5 && Math.abs(x - mx) > 3) r.set(x, sy - 1, g.P[TRIM], K.Detail);
        flake(g, mx, sy - 1);
      });
      if (!g.lod) g.art.lights.push({ x: mx, y: lampY, c: "#ff3a2a", r: steps.length ? 3 : 2 });
      g.flag(hall.x + 2, top, 8, true);
      g.flag(hall.x + hall.w - 3, top, 8, true);
    }
  }
  placeLandmarks(g, t);
  if (g.sd.specials[tier - 1].includes("market")) stalls(g, t, tier, tier >= 2 ? 20 : 0);
  t.o.build = (_x, _f, maxW, maxH, d) => houseSpec(g, d, maxW, maxH);
  const chapel = vorskChapel(g);
  t.o.filler = (x, y, w) => {
    if (g.rnd() < 0.45 && chapel(x, y, w)) return;
    if (g.rnd() < 0.25) gapTree(g)(x, y, w);
  };
  t.fill();
  lamps(g, t);
  // The heroes' square: the ruler's statue and eternal flames on the plaza, red banners on
  // poles all down the parade avenue to the gate.
  if (tier >= 2 && !g.lod) {
    const p = t.plaza;
    // The statue stands at the south edge of the square, between the two rows of stalls,
    // facing down the avenue.
    const sb = p.y1;
    g.post.push(() => rulerStatue(g, ax, sb));
    g.art.lights.push({ x: ax - 7, y: sb - 4, c: "#ff8a30", r: 1.5 }, { x: ax + 7, y: sb - 4, c: "#ff8a30", r: 1.5 });
    const y1 = t.lines[t.lines.length - 1] - 4;
    g.post.push(() => {
      // A pair of slim banner poles at every street crossing below the square (not one
      // continuous column): pole, gold finial, a short red pennant hanging outward.
      for (const y of t.lines) {
        if (y <= p.y1 + 6 || y > y1) continue;
        for (const px of [ax - (av >> 1) - 5, ax + (av >> 1) + 5]) {
          g.r.rect(px, y - 8, 1, 7, g.P[OUT], K.Detail);
          g.r.set(px, y - 9, g.P[AC], K.Detail);
          const bx = px < ax ? px - 2 : px + 1;
          g.r.rect(bx, y - 7, 2, 4, g.P[RM], K.Detail);
          g.r.set(bx + (px < ax ? 0 : 1), y - 3, g.P[RL], K.Detail);
        }
      }
    });
  }
  if (tier >= 1) {
    // The star fort: an eight-sided wall of dark iron-grey concrete, five pixels thick with iron
    // spikes along the top and a blood-red band, a great bastion at every corner and a guard
    // tower halfway along each side. Corners sit on an ellipse wide enough that the cut corners
    // clear the outermost houses.
    const rx = Math.round(R * 1.12 / Math.cos(Math.PI / 8)) + 8;
    const top0 = t.bands.length ? t.bands[0].top - 5 : ay - R;
    const bot0 = t.lines[t.lines.length - 1] + 5;
    const cy = (top0 + bot0) / 2;
    const ry = ((bot0 - top0) / 2) / Math.cos(Math.PI / 8) + 6;
    const bot = Math.round(cy + ry * Math.sin((2.5 * Math.PI) / 4));
    const pts: [number, number][] = [];
    for (let k = 0; k < 8; k++) {
      const a = (k + 0.5) * Math.PI / 4;
      pts.push([Math.round(ax + Math.cos(a) * rx), Math.round(cy + Math.sin(a) * ry)]);
    }
    const wall = g.P[WM];
    const wl = g.P[WL];
    const wd = g.P[WD];
    const ink = g.P[OUT];
    const red = g.P[RM];
    const redD = g.P[RD];
    const redL = g.P[RL];
    const pale = g.P[TRIM];
    const r = g.r;
    const th = 13 + Math.min(4, tier) * 3; // bastion height
    const southH = 10 + Math.min(3, tier); // bastions and gate towers in front of the town
    // Smokestacks of the war works just outside the north wall.
    const stackAt = g.size >= 7 ? [0.3, 0.6] : g.size >= 6 ? [0.45, 0.75] : [0.45];
    const stacks: [number, number][] = [];
    for (const [x, y] of [pts[5], pts[6]]) for (const f of stackAt) stacks.push([Math.round(x + (ax - x) * f), Math.round(y - 4)]);
    const stackH = 16 + tier * 3;
    /** A red banner with a pale bar, hanging from (x, y). */
    const banner = (x: number, y: number, w: number, h: number) => {
      r.rect(x, y, w, h, red, K.Detail);
      r.rect(x + w - 1, y, 1, h, redD, K.Detail);
      r.rect(x, y + 1, w, 1, pale, K.Detail);
      if (w >= 5 && h >= 7) flake(g, x + (w >> 1), y + 4); // the gold snowflake of the north
      for (let k = 0; k < w; k += 2) r.set(x + k, y + h, red, K.Detail); // swallow-tail fringe
    };
    /** A squat guard tower with a spiked parapet and a red lamp. */
    const tower = (tx: number, ty: number, hw: number, h: number, tent = hw) => {
      r.rect(tx - hw - 1, ty - 1, hw * 2 + 3, 4, wd, K.Wall); // sloped footing
      r.rect(tx - hw, ty - h, hw * 2 + 1, h + 2, wall, K.Wall);
      r.rect(tx - hw, ty - h, 1, h + 2, wl, K.Wall);
      r.rect(tx + hw, ty - h, 1, h + 2, wd, K.Wall);
      r.rect(tx - hw - 1, ty - h - 2, hw * 2 + 3, 2, wl, K.Wall); // overhanging parapet
      r.rect(tx - hw, ty - h + 1, hw * 2 + 1, 1, redD, K.Wall);
      // A tall green tent roof with a gold spike, like the old kremlins of the north.
      tentRoof(g, tx, ty - h - 3, tent);
      // Arrow slits lit a dull red.
      for (let k = 4; k < h - 2; k += 5) r.rect(tx - 1, ty - h + k, 1, 2, redL, K.Wall), r.rect(tx + 1, ty - h + k, 1, 2, redL, K.Wall);
    };
    g.post.push(() => {
      // Barbed wire around it all, on iron posts.
      const outer = g.size >= 8;
      const wx = rx + (outer ? 17 : 9);
      const wy = ry + (outer ? 15 : 8);
      if (outer) {
        // An Iron Capital stands inside a second, outer wall with its own towers.
        const ox = rx + 9;
        const oy = ry + 8;
        const n0 = Math.round(2 * Math.PI * Math.max(ox, oy));
        for (let s = 0; s < n0; s++) {
          const a = (s / n0) * Math.PI * 2;
          const x = Math.round(ax + Math.cos(a) * ox);
          const y = Math.round(cy + Math.sin(a) * oy);
          if (y > cy && Math.abs(x - ax) <= 6) continue;
          if (s % 5 < 3) r.set(x, y - 3, wl, K.Wall);
          r.set(x, y - 2, wall, K.Wall);
          r.set(x, y - 1, redD, K.Wall);
          r.set(x, y, wd, K.Wall);
        }
        for (let k = 0; k < 16; k++) {
          const a = ((k + 0.25) / 16) * Math.PI * 2;
          const x = Math.round(ax + Math.cos(a) * ox);
          const y = Math.round(cy + Math.sin(a) * oy);
          if (y > cy && Math.abs(x - ax) <= 12) continue;
          if (y < cy - oy * 0.7 && Math.abs(x - ax) < rx * 0.6) continue; // the war works stand there
          tower(x, y, 2, 7, 2);
        }
      }
      const n = Math.round(2 * Math.PI * Math.max(wx, wy));
      for (let s = 0; s < n; s++) {
        const a = (s / n) * Math.PI * 2;
        const x = Math.round(ax + Math.cos(a) * wx);
        const y = Math.round(cy + Math.sin(a) * wy);
        if (y > cy && Math.abs(x - ax) <= 7) continue;
        r.set(x, y, s % 2 ? wd : ink, K.Detail);
        if (s % 3 === 0) r.set(x + (s % 6 ? 1 : -1), y - 1, ink, K.Detail); // barbs
        if (s % 9 === 0) r.rect(x, y - 3, 1, 4, ink, K.Detail); // posts
      }
      // The smokestacks: tall dark chimneys with red bands.
      for (const [sx, sy] of stacks) {
        r.rect(sx - 2, sy - stackH, 4, stackH + 2, wd, K.Wall);
        r.rect(sx - 2, sy - stackH, 1, stackH + 2, wall, K.Wall);
        for (const k of [3, 7]) r.rect(sx - 2, sy - stackH + k, 4, 1, red, K.Wall);
        r.rect(sx - 3, sy - stackH - 1, 6, 1, ink, K.Wall);
      }
      // The curtain wall.
      for (let k = 0; k < 8; k++) {
        const [x0, y0] = pts[k];
        const [x1, y1] = pts[(k + 1) % 8];
        const n2 = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0));
        for (let s = 0; s <= n2; s++) {
          const x = Math.round(x0 + ((x1 - x0) * s) / n2);
          const y = Math.round(y0 + ((y1 - y0) * s) / n2);
          // Leave a gate where the avenue leaves the town to the south.
          if (y > cy && Math.abs(x - ax) <= 4) continue;
          // Swallowtail merlons: forked teeth along the top.
          const m5 = s % 5;
          if (m5 < 3) r.set(x, y - 4, wl, K.Wall);
          if (m5 === 0 || m5 === 2) r.set(x, y - 5, ink, K.Wall);
          r.set(x, y - 3, s % 4 === 1 ? wall : wl, K.Wall);
          r.set(x, y - 2, wall, K.Wall);
          r.set(x, y - 1, redD, K.Wall); // the blood-red band
          r.set(x, y, wall, K.Wall);
          r.set(x, y + 1, wd, K.Wall);
          r.set(x, y + 2, ink, K.Wall);
        }
        // A guard tower halfway along every side but the gate's.
        const mx = Math.round((x0 + x1) / 2);
        const my = Math.round((y0 + y1) / 2);
        if (!(my > cy && Math.abs(mx - ax) <= 12)) tower(mx, my, 2, 9 + Math.min(3, tier));
      }
      // The bastions, each flying a long red banner.
      // (Those on the south side stand lower, so the town behind them shows.)
      for (const [tx, ty] of pts) {
        const h = ty > cy ? southH : th;
        tower(tx, ty, 5, h, ty > cy ? 3 : 5);
        banner(tx - 2, ty - h + 3, 5, Math.min(8, h - 6));
      }
      // The gatehouse: two towers, banners, an iron portcullis half raised.
      const gh = southH + 2;
      for (const gx of [ax - 9, ax + 9]) {
        tower(gx, bot, 3, gh, 2);
        banner(gx - 2, bot - gh + 3, 5, 6);
      }
      r.rect(ax - 6, bot - 12, 13, 4, wall, K.Wall);
      r.rect(ax - 6, bot - 12, 13, 1, wl, K.Wall);
      r.rect(ax - 6, bot - 9, 13, 1, redD, K.Wall);
      for (let k = -4; k <= 4; k += 2) r.rect(ax + k, bot - 8, 1, 4, ink, K.Wall);
      r.rect(ax - 4, bot - 5, 9, 1, ink, K.Wall);
      // A clock face over the gate.
      r.rect(ax - 1, bot - 15, 3, 3, pale, K.Detail);
      r.set(ax, bot - 14, ink, K.Detail);
      r.set(ax + 1, bot - 14, ink, K.Detail);
    });
    g.take(ax - rx - 5, Math.round(cy - ry) - 2, ax + rx + 5, Math.round(cy - ry) + 1);
    if (tier >= 3) {
      // The Iron Vigil stands outside the east wall, beyond the wire, facing the town. It grows
      // with the city: about 32 px over a town, 64 px over an Iron Capital.
      const H = 40 + Math.min(8, g.size) * 10 + (g.size >= 8 ? 20 : 0);
      const vx = Math.round(ax + rx + (g.size >= 8 ? 17 : 9) + 14 + H * 0.2);
      const vb = Math.round(cy + ry * 0.6);
      g.post.push(() => ironVigil(g, vx, vb, H));
      g.art.specials.push("vigil");
      if (!g.lod) {
        const pw = Math.round(H * 0.34) | 1;
        g.art.lights.push(
          { x: vx - (pw >> 1) - 6, y: vb - 9, c: "#ff8a30", r: 2.5 },
          { x: vx + (pw >> 1) + 6, y: vb - 9, c: "#ff8a30", r: 2.5 },
          { x: vx, y: vb - Math.round(H * 0.55), c: "#e8f2ff", r: 5 },
        );
      }
    }
    if (!g.lod) {
      // Red warning lamps on every bastion, searchlights on the gatehouse.
      for (const [tx, ty] of pts) g.art.lights.push({ x: tx, y: ty - (ty > cy ? southH + 9 : th + 13) - 7, c: "#ff2a1a", r: 2 });
      for (const gx of [ax - 9, ax + 9]) g.art.lights.push({ x: gx, y: bot - southH - 6, c: "#e8f2ff", r: 3.5 });
      for (const [sx, sy] of stacks) g.art.smoke.push({ x: sx, y: sy - stackH - 2 });
    }
  }
  g.art.avenue = { x0: ax, y0: t.y0, x1: ax, y1: t.lines[t.lines.length - 1] };
}

// ---------------------------------------------------------------- Xyl: pod towns of the star visitors

/** Half-width of an egg-shaped pod at height fraction t (0 base, 1 tip). */
function eggHalf(rx: number, t: number): number {
  if (t < 0.35) return rx * (0.78 + 0.22 * Math.sin((t / 0.35) * (Math.PI / 2)));
  const u = (t - 0.35) / 0.65;
  return rx * Math.sqrt(Math.max(0, 1 - u * u));
}

/** One egg pod: a green shell, a violet cap above a silver ring, round glowing windows, an oval door. */
function onePod(g: Gen, cx: number, base: number, rx: number, H: number, antenna: boolean) {
  const { r, P } = g;
  for (let j = 0; j < H; j++) {
    const t = j / Math.max(1, H - 1);
    const hw = eggHalf(rx, t);
    const y = base - j;
    const cap = t > 0.62;
    for (let x = Math.round(cx - hw); x <= Math.round(cx + hw); x++) {
      const u = (x - cx) / Math.max(0.6, hw);
      const c = cap ? (u < -0.3 ? P[RL] : u > 0.35 ? P[RD] : P[RM]) : u < -0.3 ? P[WL] : u > 0.4 ? P[WD] : P[WM];
      r.set(x, y, c, cap ? K.Roof : K.Wall);
    }
    // The silver ring where the cap meets the shell.
    if (Math.abs(t - 0.62) < 0.5 / H + 0.001) for (let x = Math.round(cx - hw); x <= Math.round(cx + hw); x++) r.set(x, y, P[TRIM], K.Detail);
  }
  // Round windows glowing green, a dark oval door with a glowing frame.
  const wy = base - Math.round(H * 0.42);
  for (const s of [-1, 1]) {
    const wx = Math.round(cx + s * rx * 0.45);
    r.set(wx, wy, P[WIN], K.Detail);
    r.set(wx, wy - 1, P[AC], K.Detail);
  }
  const dw = rx >= 5 ? 1 : 0;
  r.rect(Math.round(cx) - dw, base - 2, dw * 2 + 1, 3, P[OUT], K.Detail);
  r.set(Math.round(cx), base - 3, P[AC], K.Detail);
  if (antenna) {
    const top = base - H;
    r.rect(Math.round(cx), top - 3, 1, 3, P[TRIM], K.Detail);
    r.set(Math.round(cx), top - 4, P[AC2], K.Detail);
  }
}

/**
 * A Xyl dwelling: one tall egg pod, or two side by side joined by a glowing tube. Every
 * building in a Xyl town is grown, not built: there are no walls, roofs or straight lines.
 */
function xylPod(g: Gen, b: Bld) {
  const { r, P } = g;
  const { x, y, w, d, h } = b;
  const H = h + d;
  for (let xx = x + 2; xx <= x + w; xx++) g.shade(xx, y + 1);
  const seed = (x * 31 + y * 17) & 7;
  if (w >= 22 && !b.landmark) {
    const rx = (w - 4) / 4;
    const lx = x + 1 + rx;
    const rxx = x + w - 2 - rx;
    r.rect(Math.round(lx), y - Math.round(H * 0.3), Math.round(rxx - lx), 2, P[BM], K.Wall);
    r.rect(Math.round(lx), y - Math.round(H * 0.3), Math.round(rxx - lx), 1, P[BL], K.Wall);
    onePod(g, lx, y, rx, H - 2 - (seed & 1) * 2, seed < 3);
    onePod(g, rxx, y, rx, H, seed >= 5);
  } else onePod(g, x + (w - 1) / 2, y, (w - 2) / 2, H + (b.landmark ? 4 : 0), seed < 4 || !!b.landmark);
  if (!g.lod && seed < 2) g.art.lights.push({ x: x + (w >> 1), y: y - H - 3, c: "#e070ff", r: 1.5 });
}

/** Glowing alien flora between the pods: a pale stalk under a violet cap with a green spark. */
function xylFlora(g: Gen) {
  return (x: number, y: number, w: number) => {
    if (g.lod || w < 3) return;
    const cx = x + (w >> 1);
    const hgt = 3 + Math.floor(g.rnd() * 4);
    g.take(cx - 2, y - hgt - 2, cx + 2, y);
    g.post.push(() => {
      g.r.rect(cx, y - hgt, 1, hgt + 1, g.P[GL], K.Leaf);
      g.r.rect(cx - 2, y - hgt - 1, 5, 1, g.P[RM], K.Leaf);
      g.r.rect(cx - 1, y - hgt - 2, 3, 1, g.P[RL], K.Leaf);
      g.r.set(cx, y - hgt, g.P[AC], K.Leaf);
    });
  };
}

/** The hive: a cluster of tall glass crystals growing from the heart of the town. */
function xylHive(g: Gen, cx: number, base: number) {
  const { r, P } = g;
  const tall = 18 + g.tier * 5 + (g.size - g.tier) * 4;
  const shards: [number, number, number][] = [[-7, 5, 0.6], [0, 8, 1], [7, 5, 0.7], [-3, 4, 0.45], [4, 4, 0.5]];
  for (const [dx, w, f] of shards) {
    const H = Math.round(tall * f);
    for (let k = 0; k < H; k++) {
      const hw = (w / 2) * Math.pow(1 - k / H, 0.7);
      for (let x = Math.round(cx + dx - hw); x <= Math.round(cx + dx + hw); x++) {
        const u = (x - cx - dx) / Math.max(0.6, hw);
        r.set(x, base - k, u < -0.25 ? P[BL] : u > 0.3 ? P[BD] : P[BM], K.Wall);
      }
      if (k % 3 === 1 && hw >= 1) r.set(Math.round(cx + dx), base - k, P[AC], K.Detail);
    }
  }
  r.rect(cx - 10, base, 21, 1, P[TRIM], K.Detail);
  g.art.lights.push({ x: cx, y: base - tall, c: "#7cfcb0", r: 5 });
  g.art.lights.push({ x: cx - 7, y: base - Math.round(tall * 0.6), c: "#7cfcb0", r: 2.5 });
  g.art.lights.push({ x: cx + 7, y: base - Math.round(tall * 0.7), c: "#e070ff", r: 2.5 });
}

/** The mothership: a silver disc hovering over the town, rim lights and a pale beam to the ground. */
function xylSaucer(g: Gen, cx: number, cy: number, ground: number) {
  const { r, P } = g;
  const rx = 14 + g.size * 2;
  // The beam first, so the disc sits on top of it.
  for (let y = cy + 3; y <= ground; y++) {
    const hw = 3 + ((y - cy) * rx) / (2.2 * Math.max(1, ground - cy));
    // Over open ground only: the pods and the hive stand clear in the light.
    for (let x = Math.round(cx - hw); x <= Math.round(cx + hw); x++) if (r.k(x, y) < K.Wall) r.set(x, y, g.withA(P[WIN], 70), K.Ground);
  }
  for (let y = -3; y <= 3; y++) {
    const hw = rx * Math.sqrt(Math.max(0, 1 - (y / 3.6) ** 2));
    for (let x = Math.round(cx - hw); x <= Math.round(cx + hw); x++) r.set(x, cy + y, y < 0 ? P[TRIM] : y === 0 ? P[WL] : P[BD], K.Wall);
  }
  // The glass dome on top with the pilots' glow inside.
  const drx = Math.round(rx * 0.38);
  for (let y = 1; y <= drx * 0.8; y++) {
    const hw = drx * Math.sqrt(Math.max(0, 1 - (y / (drx * 0.85)) ** 2));
    for (let x = Math.round(cx - hw); x <= Math.round(cx + hw); x++) r.set(x, cy - 3 - y, x < cx - hw * 0.3 ? P[BL] : P[BM], K.Roof);
  }
  r.set(cx, cy - 4, P[AC], K.Detail);
  for (let k = -rx + 2; k <= rx - 2; k += 3) {
    const c = (k / 3) & 1 ? P[AC] : P[AC2];
    r.set(Math.round(cx + k), cy, c, K.Detail);
  }
  g.art.lights.push({ x: cx, y: cy, c: "#7cfcb0", r: 6 }, { x: cx - rx + 3, y: cy, c: "#e070ff", r: 2 }, { x: cx + rx - 3, y: cy, c: "#e070ff", r: 2 });
}

/**
 * Xyl: a pod town of the star visitors on its lonely island. Egg-shaped dwellings grown in rings
 * round a hive of glowing crystals, alien flora between them, no straight streets but soft paths,
 * and over a grown town their silver mothership hangs in the sky.
 */
function layoutXyl(g: Gen) {
  const { tier } = g;
  g.ground(1.0);
  const t = new Town(g, { rowH: 24, plazaW: 18 + tier * 4, plazaH: 12 + Math.min(4, tier), gap: [3, 7], sideEvery: 0, avenue: 2 });
  g.avenueW = 2;
  t.streets();
  const p = t.plaza;
  const cx = Math.round((p.x0 + p.x1) / 2);
  const base = p.y1 - 2;
  g.art.specials.push("hive");
  g.post.push(() => { if (!g.lod) xylHive(g, cx, base); });
  g.flag(p.x1 - 2, p.y1, 9, true);
  if (tier >= 2 && !g.lod) {
    // A beacon needle on the town's edge, calling home.
    const bx = Math.round(g.ax + g.R * 0.72);
    const by = Math.round(g.ay + g.R * 0.25);
    g.take(bx - 2, by - 30, bx + 2, by);
    g.art.specials.push("beacon");
    g.post.push(() => {
      g.r.rect(bx, by - 26, 1, 27, g.P[TRIM], K.Detail);
      g.r.rect(bx - 1, by - 2, 3, 3, g.P[WD], K.Wall);
      g.r.rect(bx - 1, by - 28, 3, 3, g.P[AC2], K.Detail);
    });
    g.art.lights.push({ x: bx, y: by - 27, c: "#e070ff", r: 3 });
  }
  if (tier >= 3) {
    g.art.specials.push("saucer");
    const sy = p.y0 - 30 - g.size * 3;
    g.post.push(() => { if (!g.lod) xylSaucer(g, cx, sy, p.y0 + 2); });
  }
  placeCivic(g, t);
  t.o.build = (_x, _f, maxW, maxH, d) => houseSpec(g, d, maxW, maxH);
  t.o.filler = xylFlora(g);
  t.fill();
  g.art.avenue = null;
}

// ---------------------------------------------------------------- Coreborn: glass cities run by robots

/** Tallest skyscraper of a Coreborn town of this size (px above its lot's front row). */
export function skyMax(size: number): number {
  return 36 + Math.min(8, size) * 12;
}

/**
 * A Coreborn building: a glass block in a pale frame, its windows lit at random, a flat roof
 * with solar panels and a drone pad. Skyscrapers step in near the top and carry an antenna
 * with a red warning light and a cyan stripe down their face.
 */
function glassBlock(g: Gen, b: Bld) {
  const { r, P } = g;
  const { x, y, w, d, h } = b;
  const H = b.sky ? (b.rise ?? h + d) - 3 : h;
  const top = y - H + 1;
  for (let yy = top + 2; yy <= y + 1; yy++) g.shade(x + w, yy);
  for (let xx = x + 1; xx <= x + w; xx++) g.shade(xx, y + 1);
  const hash = (a: number, c: number) => ((Math.imul(a * 73856093 ^ c * 19349663, 0x9e3779b1) >>> 0) % 100);
  const step = b.sky ? Math.round(H * 0.72) : H + 1; // set-back height
  for (let yy = top; yy <= y; yy++) {
    const inset = b.sky && y - yy > step ? 2 : 0;
    for (let xx = x + inset; xx < x + w - inset; xx++) {
      const edgeL = xx === x + inset;
      const edgeR = xx === x + w - 1 - inset;
      const floor = (y - yy) % 3 === 0;
      const mull = (xx - x) % 3 === 0;
      let c = edgeL ? P[WL] : edgeR ? P[WD] : floor || mull ? P[WM] : hash(xx, yy >> 1) < (b.sky ? 34 : 26) ? P[WIN] : (xx - x) < w * 0.4 ? P[RL] : P[RM];
      if (b.sky && Math.abs(xx - (x + (w >> 1))) === 0 && !floor) c = P[AC];
      r.set(xx, yy, c, K.Wall);
    }
  }
  // Ground floor: a lit lobby door.
  const dx = x + (w >> 1) - 1;
  r.rect(dx, y - 2, 3, 3, P[AC], K.Detail);
  r.rect(dx + 1, y - 1, 1, 2, P[WIN], K.Detail);
  // The roof, seen from above: a pale slab with solar panels, a rooftop unit or a drone pad.
  const inset = b.sky ? 2 : 0;
  const rx0 = x + inset;
  const rw = w - inset * 2;
  const rd = Math.max(2, Math.min(d, 4));
  r.rect(rx0, top - rd, rw, rd, P[TRIM], K.Roof);
  r.rect(rx0, top - rd, rw, 1, P[WL], K.Roof);
  if (b.sky) {
    const ax = x + (w >> 1);
    r.rect(ax, top - rd - 7, 1, 7, P[TRIM], K.Detail);
    r.set(ax, top - rd - 8, P[AC2], K.Detail);
    if (!g.lod) g.art.lights.push({ x: ax, y: top - rd - 8, c: "#ff5a3a", r: 1.5 });
  } else if (hash(x, y) < 50) {
    for (let xx = rx0 + 1; xx < rx0 + rw - 1; xx += 3) r.rect(xx, top - rd + 1, 2, rd - 1, P[BM], K.Roof);
  } else {
    const px = rx0 + (rw >> 1);
    r.rect(px - 2, top - rd + 1, 5, rd - 1, P[BD], K.Roof);
    r.set(px, top - rd + 1, P[AC], K.Detail);
  }
}

/** The Core: a black glass pyramid with glowing seams, a floating ring and an eye of light. */
function coreTower(g: Gen, cx: number, base: number) {
  const { r, P } = g;
  const H = 24 + g.tier * 5 + (g.size - g.tier) * 5;
  const hw0 = 10 + g.tier;
  for (let k = 0; k < H; k++) {
    const hw = Math.max(1, Math.round(hw0 * (1 - k / H)));
    for (let x = cx - hw; x <= cx + hw; x++) {
      const seam = (k % 6 === 5) || x === cx;
      r.set(x, base - k, seam ? P[AC] : x < cx ? P[BM] : P[BD], K.Wall);
    }
  }
  // The floating ring and the eye.
  const ry = base - H - 6;
  for (let a = 0; a < 40; a++) {
    const t = (a / 40) * Math.PI * 2;
    r.set(Math.round(cx + Math.cos(t) * 7), Math.round(ry + Math.sin(t) * 2), Math.sin(t) < 0 ? P[AC] : P[WIN], K.Detail);
  }
  r.rect(cx - 1, ry - 1, 3, 3, P[WIN], K.Detail);
  r.set(cx, ry, P[AC], K.Detail);
  g.art.lights.push({ x: cx, y: ry, c: "#30e0ff", r: 6 }, { x: cx, y: base - (H >> 1), c: "#30e0ff", r: 3 });
}

/** A delivery drone over the streets: a pale body, two rotors and a cyan running light. */
function drone(g: Gen, x: number, y: number) {
  const { r, P } = g;
  r.rect(x - 1, y, 3, 1, P[TRIM], K.Detail);
  r.set(x - 2, y - 1, P[WM], K.Detail);
  r.set(x + 2, y - 1, P[WM], K.Detail);
  r.set(x, y + 1, P[AC], K.Detail);
}

/** A helper robot on the plaza: a pale box body, a cyan visor, two little legs. */
function robot(g: Gen, x: number, y: number) {
  const { r, P } = g;
  r.rect(x, y - 3, 2, 3, P[TRIM], K.Detail);
  r.set(x + 1, y - 3, P[AC], K.Detail);
  r.set(x, y, P[WD], K.Detail);
  r.set(x + 1, y, P[WD], K.Detail);
}

/**
 * Coreborn: a glass city run by machines. A wide street grid of glass blocks with solar roofs,
 * skyscrapers that climb higher with every size, a black pyramid Core on the central plaza,
 * robots at work on the square and delivery drones over the streets.
 */
function layoutCoreborn(g: Gen) {
  const { ax, tier, size } = g;
  g.ground(1.06);
  const t = new Town(g, { rowH: 28, plazaW: 20 + tier * 4, plazaH: 14, gap: [2, 4], sideEvery: tier >= 3 ? 44 : 0, avenue: 4 });
  g.avenueW = 4;
  t.streets();
  const p = t.plaza;
  const cx = Math.round((p.x0 + p.x1) / 2);
  const base = p.y1 - 2;
  g.art.specials.push("core");
  g.flag(p.x0 + 2, p.y1, 10, true);
  g.post.push(() => {
    if (g.lod) return;
    coreTower(g, cx, base);
    for (let k = 0; k < 2 + tier; k++) robot(g, p.x0 + 2 + Math.floor(g.rnd() * (p.x1 - p.x0 - 4)), p.y1 - 1 - Math.floor(g.rnd() * 3));
    for (let k = 0; k < 2 + size; k++) drone(g, Math.round(g.ax + (g.rnd() - 0.5) * g.R * 1.6), Math.round(g.ay + (g.rnd() - 0.7) * g.R * 1.4));
  });
  // Skyscrapers: more and taller as the city grows; the tallest stand nearest the Core.
  if (tier >= 2) {
    const n = tier >= 3 ? 2 + size : 2;
    const max = skyMax(size);
    let placed = 0;
    for (let k = 0; k < n * 3 && placed < n; k++) {
      const w = 12 + Math.floor(g.rnd() * 3) * 2;
      const H = Math.round(max * (0.5 + 0.5 * (1 - placed / n)) * (0.85 + g.rnd() * 0.15));
      const s = t.spot(k % 2 ? 1 : -1, w, true, H);
      if (!s) continue;
      // Offices, labs and homes: each tower is one of the city's districts.
      const district = ["market", "craft", "residential"][placed % 3];
      const spec: Omit<Bld, "x" | "y"> = { w, d: 4, h: H - 4, roof: "flat", ramp: 0, mirror: false, district, sky: true };
      if (t.landmark(s.bi, s.x, spec, H)) placed++;
    }
    if (placed) g.art.specials.push("towers");
  }
  placeCivic(g, t);
  if (g.sd.specials[tier - 1].includes("market")) stalls(g, t, tier, tier >= 2 ? 20 : 0);
  t.o.build = (_x, _f, maxW, maxH, d) => houseSpec(g, d, maxW, maxH);
  t.o.filler = (x, y, w) => { if (g.rnd() < 0.3) gapTree(g)(x, y, w); };
  t.fill();
  lamps(g, t);
  g.art.avenue = { x0: ax, y0: t.y0, x1: ax, y1: t.lines[t.lines.length - 1] };
}

const LAYOUT: Record<CityStyle, (g: Gen) => void> = {
  stonekin: layoutStonekin, tidewrights: layoutTidewrights, greenfolk: layoutGreenfolk, dunewalkers: layoutDunewalkers, ashborn: layoutAshborn, gloamkin: layoutGloamkin,
  mirefolk: layoutMirefolk, gildborn: layoutGildborn, lumenari: layoutLumenari, saltreavers: layoutSaltreavers, cloudsworn: layoutCloudsworn, vorsk: layoutVorsk,
  xyl: layoutXyl, coreborn: layoutCoreborn,
};

function makeGen(style: CityStyle, tier: number, variant: number, dir: number, opts: ArtOpts): Gen {
  // Great cities and metropolises keep their capital's look on a wider footprint.
  const R = TIER_R[Math.max(tier, Math.min(8, opts.size ?? tier))];
  const size = Math.max(tier, Math.min(8, opts.size ?? tier));
  const top = style === "ashborn" || style === "gloamkin" ? 40 + tier * 6 : style === "vorsk" ? 72 : style === "coreborn" ? 30 + skyMax(size) : style === "xyl" ? 72 : 44;
  const side = style === "tidewrights" || style === "saltreavers" ? R * 2 + 20 : style === "gloamkin" ? 40 : style === "vorsk" ? 54 + (tier >= 3 ? 70 + Math.min(8, opts.size ?? tier) * 14 : 0) : 30;
  const w = R * 2 + side * 2;
  const h = R * 2 + side * 2 + top;
  return new Gen(style, tier, R, rand(variant * 7919 + tier * 104729 + style.length * 31 + 1), dir, w, h, Math.floor(w / 2), top + side + R, opts);
}

/**
 * City sprite for a style and tier. `variant` reshuffles the layout (each city uses its own id),
 * `dir` is the direction of the nearest water (0 E, 1 S, 2 W, 3 N).
 */
export function cityArt(style: CityStyle, tier: number, variant = 0, dir = 0, opts: ArtOpts = {}): CityArt {
  if (tier > 5) opts = { ...opts, size: Math.min(8, tier) };
  tier = Math.max(1, Math.min(5, tier));
  const g = makeGen(style, tier, variant, dir, opts);
  LAYOUT[style](g);
  g.addLaundry();
  g.render();
  g.snow();
  if (!g.lod) g.outline();
  const art = g.crop();
  if (art.palms.length && !opts.lod && !opts.frame) {
    // Same layout and random stream, palms swayed: the crop box is the same size or the frame is dropped.
    const b = cityArt(style, tier, variant, dir, { ...opts, frame: 1 });
    if (b.w === art.w && b.h === art.h) art.px2 = b.px;
  }
  return art;
}

/** Building footprints of a city plan (wall-and-roof boxes, in sprite px) for the layout tests. */
export function cityPlan(style: CityStyle, tier: number, variant = 0, dir = 0): { x: number; y: number; w: number; h: number; tall: number; landmark: boolean }[] {
  const g = makeGen(style, Math.max(1, Math.min(5, tier)), variant, dir, { lod: true });
  LAYOUT[style](g);
  return g.blds.map((b) => ({ x: b.x, y: b.y - b.h - b.d + 1, w: b.w, h: b.h + b.d, tall: bldHeight(b, style), landmark: !!b.landmark }));
}

/**
 * A city that has fallen: broken wall stubs and rubble where the houses stood, scorched ground
 * if it burned, and gardens and trees taking it back as the years pass (`overgrown` 0..1).
 */
export function ruinArt(style: CityStyle, tier: number, variant = 0, burned = false, overgrown = 0): CityArt {
  tier = Math.max(1, Math.min(5, tier));
  const g = makeGen(style, tier, variant, 0, { season: 1 });
  // Lay the town out as it was, then draw only stubs.
  LAYOUT[style](g);
  const { r, P, rnd } = g;
  r.px.fill(0);
  r.kind.fill(0);
  g.ground(0.9, burned ? GD : GL);
  if (burned)
    for (let y = 0; y < r.h; y++)
      for (let x = 0; x < r.w; x++) if (r.kind[y * r.w + x] === K.Ground && rnd() < 0.75 - overgrown * 0.5) r.px[y * r.w + x] = g.withA(S.scorch[(x + y) & 1], 190);
  const items: { y: number; f: () => void }[] = [];
  for (const b of g.blds) {
    items.push({
      y: b.y, f: () => {
        if (b.roof === "tent") {
          for (let xx = b.x; xx < b.x + b.w; xx++) if (rnd() < 0.5) r.set(xx, b.y, burned ? S.scorch[0] : P[AC], K.Wall);
          return;
        }
        // Broken walls: jagged stubs, no roof.
        for (let xx = b.x; xx < b.x + b.w; xx++) {
          const edge = xx === b.x || xx === b.x + b.w - 1;
          const hh = edge ? 1 + Math.floor(rnd() * Math.min(4, b.h)) : rnd() < 0.35 ? 1 : 0;
          for (let j = 0; j < hh; j++) r.set(xx, b.y - j, burned && j === hh - 1 ? S.scorch[0] : xx === b.x ? P[WL] : P[WD], K.Wall);
          if (rnd() < 0.6) r.set(xx, b.y - b.d, P[WM], K.Wall);
        }
        for (let k = 0; k < 3; k++) r.set(b.x + 1 + Math.floor(rnd() * Math.max(1, b.w - 2)), b.y - 1 - Math.floor(rnd() * Math.max(1, b.d - 1)), rnd() < 0.5 ? P[WM] : P[RD], K.Detail);
        if (overgrown > 0.3 && rnd() < overgrown) g.garden(b.x + 1, b.y - 1, b.w - 2);
      },
    });
  }
  const trees = Math.floor(overgrown * (3 + tier * 2));
  for (let k = 0; k < trees; k++) {
    const a = rnd() * Math.PI * 2;
    const d = Math.sqrt(rnd()) * g.R;
    const tx = Math.round(g.ax + Math.cos(a) * d);
    const ty = Math.round(g.ay + Math.sin(a) * d * 0.74);
    const s = 4 + (rnd() < 0.4 ? 1 : 0);
    items.push({ y: ty, f: () => g.tree(tx, ty, s) });
  }
  items.sort((a, b) => a.y - b.y);
  for (const it of items) it.f();
  g.art.palms = style === "dunewalkers" ? g.art.palms.slice(0, 3) : [];
  g.art.flags = [];
  g.art.boats = [];
  g.art.beasts = [];
  g.outline();
  const art = g.crop();
  // Ruins keep no life: no lights, flags, boats or crops; fresh ashes still smoke.
  return { ...art, lights: [], smoke: burned && overgrown < 0.15 ? art.smoke.slice(0, 2) : [], crops: [], laundry: [], bunting: [], avenue: null, crowd: [], parade: null, footprints: [] };
}

/**
 * One ordinary house of a style/tier, drawn alone (for the variant count test and the
 * showcase): the same kit and rules as in towns.
 */
export function houseArt(style: CityStyle, tier: number, seed: number): { w: number; h: number; px: Uint32Array } {
  const W = 28;
  const H = 24;
  const g = new Gen(style, tier, 14, rand(seed * 2654435761 + 7), 0, W, H, W >> 1, H - 3, {});
  for (let k = 0; k < 30 && !g.blds.length; k++) {
    const spec = houseSpec(g, ["residential", "craft", "market", "temple"][seed % 4], HOUSE_W[1], 25);
    if (spec) g.blds.push({ ...spec, x: (W >> 1) - (spec.w >> 1), y: H - 3 });
  }
  g.r.px.fill(0);
  g.r.kind.fill(0);
  if (g.blds.length) g.draw(g.blds[0]);
  g.outline();
  return { w: W, h: H, px: g.r.px.slice() };
}

// ---------------------------------------------------------------- far-zoom icons
/** 11×11 icon shapes, one distinct silhouette per style. B = banner colour 1, b = banner colour 2, k = outline, w = light. */
export const CITY_ICONS: Record<CityStyle, string[]> = {
  stonekin: [ // castle with battlements and gate
    "...........",
    ".B.B...B.B.",
    ".BBB...BBB.",
    ".BBBB.BBBB.",
    ".BBBBBBBBB.",
    ".BBbBBBbBB.",
    ".BBBBBBBBB.",
    ".BBBBkBBBB.",
    ".BBBkkkBBB.",
    ".BBBkkkBBB.",
    "...........",
  ],
  tidewrights: [ // anchor
    ".....B.....",
    "....BbB....",
    ".....B.....",
    "..BBBBBBB..",
    ".....B.....",
    ".....B.....",
    "B....B....B",
    "BB...B...BB",
    ".BB..B..BB.",
    "..BBBBBBB..",
    "....BBB....",
  ],
  greenfolk: [ // round tree
    "...BBBBB...",
    "..BBBbBBB..",
    ".BBbBBBBBB.",
    ".BBBBBBbBB.",
    ".BBBBBBBBB.",
    "..BBBBBBB..",
    "...BBBBB...",
    ".....b.....",
    ".....b.....",
    "....bbb....",
    "...........",
  ],
  dunewalkers: [ // dome with a banner on its finial, over a colonnade
    ".....Bbb...",
    ".....Bb....",
    ".....B.....",
    "....bbb....",
    "..bbbbbbb..",
    ".bbbbbbbbb.",
    "BBBBBBBBBBB",
    "B.B.B.B.B.B",
    "B.B.B.B.B.B",
    "BBBBBBBBBBB",
    "...........",
  ],
  ashborn: [ // spire flanked by towers
    ".....b.....",
    ".....B.....",
    ".....B.....",
    "....BBB....",
    ".B..BbB..B.",
    ".B..BBB..B.",
    "BBB.BbB.BBB",
    "BbB.BBB.BbB",
    "BBB.BbB.BBB",
    "BBBBBBBBBBB",
    "...........",
  ],
  gloamkin: [ // the watching eye above a black tower
    "...........",
    "..BBBBBBB..",
    ".BBbbbbbBB.",
    "BBbbBBBbbBB",
    ".BBbbbbbBB.",
    "..BBBBBBB..",
    "....BBB....",
    "....BbB....",
    "....BBB....",
    "...BBBBB...",
    "...........",
  ],
  lumenari: [ // a lens tower with its beam
    "B....b....B",
    ".B..bbb..B.",
    "....bBb....",
    ".....B.....",
    "....BBB....",
    ".....B.....",
    ".....b.....",
    ".....B.....",
    "....BBB....",
    "...BBBBB...",
    "...........",
  ],
  saltreavers: [ // a longship under a square sail
    ".....B.....",
    "...bbbbb...",
    "...bBbBb...",
    "...bbbbb...",
    ".....B.....",
    "B....B....B",
    "BB.......BB",
    ".BBBBBBBBB.",
    "..BbBbBbB..",
    "...BBBBB...",
    "...........",
  ],
  vorsk: [ // a star fort with a mast at its heart
    ".....b.....",
    ".....b.....",
    "..B..B..B..",
    ".BBB.B.BBB.",
    "..B.BBB.B..",
    ".B..BBB..B.",
    "B...BBB...B",
    ".B.......B.",
    "..BBBBBBB..",
    "..B.....B..",
    "...........",
  ],
  cloudsworn: [ // a tiered pagoda
    ".....b.....",
    "....BBB....",
    "...BBBBB...",
    "....bbb....",
    "..BBBBBBB..",
    "...bbbbb...",
    ".BBBBBBBBB.",
    "..bbbbbbb..",
    "BBBBBBBBBBB",
    "..bbbBbbb..",
    "...........",
  ],
  mirefolk: [ // a stilt hut over reeds
    ".....B.....",
    "....BBB....",
    "...BBbBB...",
    "..BBBBBBB..",
    ".BBBBBBBBB.",
    "...bBBBb...",
    "...bBkBb...",
    "...b...b...",
    ".B.b.B.b.B.",
    "BBBBBBBBBBB",
    "...........",
  ],
  xyl: [ // two egg pods under a hovering disc
    "...BBBBB...",
    ".BBbbbbbBB.",
    "...........",
    ".....b.....",
    "..BB.b.BB..",
    ".BBBB.BBBB.",
    ".BbbB.BbbB.",
    ".BBBB.BBBB.",
    ".BBkB.BkBB.",
    "BBBBBBBBBBB",
    "...........",
  ],
  coreborn: [ // three glass towers, the tallest with an antenna
    ".....b.....",
    ".....B.....",
    "....BBB....",
    "....BbB....",
    ".BB.BBB....",
    ".Bb.BbB.BB.",
    ".BB.BBB.Bb.",
    ".Bb.BbB.BB.",
    ".BB.BBB.Bb.",
    "BBBBBBBBBBB",
    "...........",
  ],
  gildborn: [ // a golden dome between two towers
    ".....b.....",
    ".....B.....",
    "....BBB....",
    "...BBBBB...",
    ".B.BBBBB.B.",
    "BbB.....BbB",
    "BBBbBbBbBBB",
    "BBBbBbBbBBB",
    "BBBbBbBbBBB",
    "BBBBBBBBBBB",
    "...........",
  ],
};
