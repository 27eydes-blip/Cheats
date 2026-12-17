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
}

export interface ArtOpts {
  /** 0 Bloomtide (spring), 1 Highsun, 2 Emberfall (autumn), 3 Frostwane (winter). */
  season?: number;
  /** 0 new, 1 weathered, 2 old (patched roofs, cracked walls, gardens in gaps). */
  wear?: number;
  /** Cluster LOD: blocks only, no detail. */
  lod?: boolean;
  /** Palm sway frame (0 or 1). */
  frame?: number;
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
export const TIER_R = [0, 12, 15, 19, 23, 26];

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
  readonly blds: Bld[] = [];
  readonly trees: { x: number; y: number; s: number }[] = [];
  coastal = false;
  frame = 0;
  /** Width of the town's main avenue (px). */
  avenueW = 2;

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
    this.art = {
      w, h, px: this.r.px, ax, ay, lights: [], smoke: [], flags: [], boats: [], crops: [], palms: [], laundry: [],
      fountains: [], bunting: [], avenue: null, streets: [], beasts: [], specials: [], districts: {}, px2: null,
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
    const rx = R * 1.1 * f + 3;
    const ry = (R * 0.9 + 4) * f + 3;
    for (let y = Math.floor(ay - ry - 1); y <= ay + ry + 1; y++)
      for (let x = Math.floor(ax - rx - 1); x <= ax + rx + 1; x++) {
        const dx = (x - ax) / rx;
        const dy = (y - ay) / ry;
        const d = dx * dx + dy * dy;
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
    if (r.k(x, y) > K.Street || r.k(x, y - 2) > K.Street) return;
    r.set(x, y, P[OUT], K.Detail);
    r.set(x, y - 1, P[OUT], K.Detail);
    r.set(x, y - 2, P[TRIM], K.Detail);
    this.art.lights.push({ x, y: y - 2, c: "#ffe2a0", r: 2.5 });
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
    if (b.columns) {
      // Colonnade: lit columns with shaded gaps, under a pale lintel.
      for (let xx = x + 1; xx < x + w - 1; xx++) for (let yy = top + 1; yy < y; yy++) r.set(xx, yy, (xx - x) % 2 ? P[WL] : P[WIN], K.Wall);
      r.rect(x, top, w, 1, P[WL], K.Wall);
      for (let xx = x + 2; xx < x + w - 1; xx += 4) this.art.lights.push({ x: xx, y: top + 2, c: "#ffd27a", r: 1.5 });
    } else {
      // Windows.
      const rows = h >= 7 ? Math.floor((h - 2) / 3) : h >= 3 ? 1 : 0;
      const dx = this.doorX(b);
      for (let k = 0; k < rows; k++) {
        const wy = top + 1 + k * 3;
        if (wy >= y - 1 && h < 5) continue;
        for (let xx = x + 1; xx < x + w - 1; xx += 2) {
          if (Math.abs(xx - dx) <= 1 && wy >= y - 2) continue;
          r.set(xx, wy, P[WIN], K.Wall);
          if (b.shutters && xx + 1 < x + w - 1 && r.k(xx + 1, wy) === K.Wall) r.set(xx + 1, wy, b.ramp ? P[RM] : P[BM], K.Wall);
          if (((xx * 31 + wy * 17) >>> 0) % 3 !== 0) this.art.lights.push({ x: xx, y: wy, c: this.style === "ashborn" ? "#ff8a3a" : "#ffd27a", r: 1.5 });
        }
      }
      // Door (arched in the south).
      r.set(dx, y, P[WIN], K.Wall);
      r.set(dx, y - 1, P[WIN], K.Wall);
      if (b.arch && w >= 6) {
        r.set(dx + 1, y, P[WIN], K.Wall);
        r.set(dx + 1, y - 1, P[WIN], K.Wall);
      }
      if (b.awning && h >= 3) {
        for (let k = -1; k <= (b.arch && w >= 6 ? 2 : 1); k++) r.set(dx + k, y - 2, (dx + k) % 2 ? P[AC] : P[AC2], K.Detail);
        this.shade(dx + 2 + (b.arch && w >= 6 ? 1 : 0), y - 1);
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
          if (b.garden && w >= 5 && d >= 3) {
            for (let xx = x + 1; xx < x + w - 1; xx++) if ((xx + ry0) % 2 === 0) r.set(xx, ry0 + 1, S.leaf[2], K.Leaf);
            r.set(x + 1, ry0, S.leaf[1], K.Leaf);
            r.set(x + w - 2, ry0 + 1, S.flower[0], K.Leaf);
          }
        }
        if (b.windcatcher) {
          const wx = b.mirror ? x + 1 : x + w - 3;
          r.rect(wx, ry0 - 4, 2, 4, wm, K.Wall);
          r.set(wx, ry0 - 4, wl, K.Wall);
          r.set(wx, ry0 - 3, P[WIN], K.Wall);
          r.set(wx + 1, ry0 - 5, wd, K.Wall);
          r.set(wx, ry0 - 5, wl, K.Wall);
        }
        break;
      }
      case "dome": {
        for (let yy = ry0; yy <= ry1; yy++) for (let xx = x; xx < x + w; xx++) r.set(xx, yy, yy === ry1 ? wd : yy === ry0 ? wl : wm, K.Roof);
        this.dome(x + (w - 1) / 2, ry0 + Math.floor(d / 2), w > 12 ? 6 : Math.max(2, (w - 1) / 2 - (w > 6 ? 1 : 0)));
        if (w > 12) {
          // Grand hall: corner pavilions with small domes.
          for (const px of [x + 1, x + w - 3]) {
            r.rect(px, ry0 - 2, 3, 3, wl, K.Wall);
            r.set(px + 2, ry0 - 1, wm, K.Wall);
            this.dome(px + 1, ry0 - 2, 1.6);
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
          const cx = b.mirror ? x + 1 : x + w - 2;
          r.rect(cx, ry0 - 3, 1, 3, wd, K.Wall);
          r.set(cx, ry0 - 3, wm, K.Wall);
          this.art.smoke.push({ x: cx, y: ry0 - 4 });
        }
        break;
      }
      case "cone": {
        const cx = x + (w - 1) / 2;
        const hh = d + 2;
        for (let j = 0; j <= hh; j++) {
          const half = ((w + 1) / 2) * (j / hh);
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
        const hh = b.roof === "spire" ? Math.min(9, Math.max(4, w + 2)) : Math.min(7, w);
        for (let j = 0; j <= hh; j++) {
          const half = ((w + 0.5) / 2) * (j / hh);
          for (let xx = Math.round(cx - half); xx <= Math.round(cx + half); xx++) r.set(xx, ry1 - hh + j + 1, xx <= cx - half / 3 ? rl : xx > cx + half / 3 ? rd : rm, K.Roof);
        }
        if (this.style === "ashborn") {
          r.set(Math.round(cx), ry1 - hh, P[AC], K.Detail);
          this.art.lights.push({ x: Math.round(cx), y: ry1 - hh, c: "#ff5a1f", r: 2 });
        }
        break;
      }
    }
    // Wear: cracks and patched roofs.
    if (this.wear >= 1) {
      const n = this.wear * 3;
      for (let k = 0; k < n; k++) {
        const xx = x + Math.floor(this.rnd() * w);
        const yy = top + Math.floor(this.rnd() * h);
        if (r.k(xx, yy) === K.Wall) r.set(xx, yy, wd, K.Wall);
        const ry = ry0 + Math.floor(this.rnd() * d);
        if (this.wear >= 2 && r.k(xx, ry) === K.Roof) r.set(xx, ry, b.ramp ? P[RM] : P[BM], K.Roof);
      }
      if (this.wear >= 2 && this.rnd() < 0.6) {
        r.set(x, y - 1, S.leaf[1], K.Leaf); // ivy
        r.set(x, y - 2, S.leaf[2], K.Leaf);
      }
    }
  }

  doorX(b: Bld) {
    return b.mirror ? b.x + b.w - 2 - (b.w >= 6 ? 1 : 0) : b.x + 1 + (b.w >= 6 ? 1 : 0);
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
    r.set(Math.round(cx), y, P[WIN], K.Wall);
    r.set(Math.round(cx), y - 1, P[WIN], K.Wall);
    r.set(Math.round(cx), y - hh - 1, P[TRIM], K.Detail);
    this.art.lights.push({ x: Math.round(cx), y: y - 1, c: "#ffb050", r: 1.5 });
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
    r.set(x, y, S.trunk, K.Detail);
    r.set(x, y - 1, S.trunk, K.Detail);
    for (let xx = x + 1; xx <= x + s; xx++) this.shade(xx, y + 1);
    const cy = y - 1 - s;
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
    }
  }

  /** Date palm: ringed, leaning trunk; drooping fronds; dates. Frame 1 sways the crown. */
  palm(x: number, y: number, h: number) {
    const { r } = this;
    if (this.lod) {
      r.rect(x - 2, y - h - 1, 5, 2, S.leaf[1], K.Leaf);
      return;
    }
    const sway = this.frame ? 1 : 0;
    const lean = ((x * 7 + y) & 1) ? 1 : -1;
    this.shade(x + 1, y + 1);
    this.shade(x + 2, y + 1);
    for (let k = 0; k <= h; k++) {
      const f = k / h;
      const ox = Math.round(lean * f * f * 1.4 + sway * f * f);
      r.set(x + ox, y - k, k % 2 ? S.trunk : S.bare, K.Detail);
    }
    const tx = x + Math.round(lean * 1.4 + sway);
    const ty = y - h;
    const L = this.season === 2 ? [S.crop[0], S.leaf[0], S.crop[1]] : S.leaf;
    const fr: [number, number][][] = [
      [[-1, 0], [-2, 0], [-3, 1], [-4, 2]],
      [[1, 0], [2, 0], [3, 1], [4, 2]],
      [[-1, -1], [-2, -1], [-3, -1]],
      [[1, -1], [2, -1], [3, -1]],
      [[0, -1], [0, -2]],
    ];
    fr.forEach((pts, i) =>
      pts.forEach(([dx, dy], j) => r.set(tx + dx + (j >= 2 ? sway : 0), ty + dy + (j >= 3 && sway && i < 2 ? -1 : 0), L[j === 0 ? 2 : i < 2 ? 0 : 1], K.Leaf)));
    r.set(tx, ty + 1, this.P[RM], K.Detail);
    r.set(tx + 1, ty + 1, this.P[RD], K.Detail);
    if (this.season === 0) r.set(tx - 1, ty + 1, S.flower[0], K.Detail);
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
      y0 = Math.min(y0, p.y - p.h - 4);
      x0 = Math.min(x0, p.x - 8);
      x1 = Math.max(x1, p.x + 8);
    }
    for (const f of art.flags) {
      y0 = Math.min(y0, f.y - 2);
      x1 = Math.max(x1, f.x + 6);
    }
    for (const b of [...art.boats, ...art.beasts]) {
      x0 = Math.min(x0, b.x - 8);
      x1 = Math.max(x1, b.x + 8);
      y0 = Math.min(y0, b.y - 10);
      y1 = Math.max(y1, b.y + 3);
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
    return {
      ...art, w, h, px, ax: art.ax - x0, ay: art.ay - y0,
      lights: mv(art.lights), smoke: mv(art.smoke), flags: mv(art.flags), boats: mv(art.boats), crops: mv(art.crops), palms: mv(art.palms),
      fountains: mv(art.fountains), beasts: mv(art.beasts), streets: mv(art.streets),
      laundry: art.laundry.map((l) => ({ x0: l.x0 - x0, x1: l.x1 - x0, y: l.y - y0 })),
      bunting: art.bunting.map((b) => ({ x0: b.x0 - x0, y0: b.y0 - y0, x1: b.x1 - x0, y1: b.y1 - y0 })),
      avenue: art.avenue && { x0: art.avenue.x0 - x0, y0: art.avenue.y0 - y0, x1: art.avenue.x1 - x0, y1: art.avenue.y1 - y0 },
    };
  }

  /** Laundry lines between neighbouring houses in the residential quarter. */
  addLaundry() {
    if (this.lod || this.style === "ashborn") return;
    const res = this.blds.filter((b) => (b.district === "residential" || b.district === "docks") && b.roof !== "tent");
    for (const a of res) {
      if (this.art.laundry.length >= 1 + this.tier) break;
      const b = res.find((q) => q !== a && Math.abs(q.y - a.y) <= 2 && q.x > a.x + a.w && q.x - (a.x + a.w) <= 7);
      if (b) this.art.laundry.push({ x0: a.x + a.w, x1: b.x - 1, y: Math.min(a.y - a.h, b.y - b.h) + 2 });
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
    this.ry = Math.round(R * 0.9) + 4;
    this.y0 = ay + Math.ceil(o.plazaH / 2) + 1;
    for (let k = -6; k <= 6; k++) {
      const y = this.y0 + k * o.rowH;
      if (Math.abs(y - 2 - ay) <= this.ry && this.halfW(y - 2) >= 6) this.lines.push(y);
    }
    for (const line of this.lines) {
      const band = { line, top: line - o.rowH + 2, front: line - 2 };
      if (this.halfW(band.front) >= 6) this.bands.push(band);
    }
    const pw = o.plazaW;
    this.plaza = { x0: ax - (pw >> 1), y0: this.y0 - 2 - o.plazaH, x1: ax - (pw >> 1) + pw - 1, y1: this.y0 - 2 };
  }

  halfW(y: number): number {
    const t = (y - this.g.ay) / this.ry;
    return Math.max(0, this.g.R * 1.1 * Math.sqrt(Math.max(0, 1 - t * t)));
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
      g.road(ax - hw, y, ax + hw, y, 2, y === this.y0);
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
            if (this.halfW(b.top) < sx + 4 || this.halfW(b.front) < sx + 4) continue;
            g.road(ax + s * sx, b.top - 1, ax + s * sx, b.line, 2);
            this.block(bi, ax + s * sx - 2, ax + s * sx + 1);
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
          const xc = leftSide ? cur - 4 : cur + 4;
          const spec = o.build?.(xc, b.front, room, b.front - b.top + 1, this.district(xc, b.front));
          if (!spec || spec.w > room) {
            if (o.filler && room >= 3) o.filler(leftSide ? cur - Math.min(room, 5) + 1 : cur, b.front, Math.min(room, 5));
            break;
          }
          const x = leftSide ? cur - spec.w + 1 : cur;
          g.blds.push({ ...spec, x, y: b.front });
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
  landmark(bi: number, x: number, spec: Omit<Bld, "x" | "y">): Bld | null {
    const b = this.bands[bi];
    if (!b) return null;
    const x0 = Math.round(x - spec.w / 2);
    const x1 = x0 + spec.w - 1;
    for (const [a, c] of this.blocked.get(bi) ?? []) if (!(x1 + 1 < a || x0 - 1 > c) && !(a >= x0 - 3 && c <= x1 + 3 && c - a <= 4)) return null;
    this.block(bi, x0 - 2, x1 + 2);
    const tall = spec.d + spec.h + 4 > this.o.rowH - 2;
    if (tall) this.block(bi - 1, x0 - 1, x1 + 1);
    const bld: Bld = { ...spec, x: x0, y: b.front };
    this.g.blds.push(bld);
    this.g.art.districts[spec.district] = (this.g.art.districts[spec.district] ?? 0) + 1;
    return bld;
  }

  /** A band and x for a special in the wanted direction (−1 west, +1 east, 0 either). */
  spot(side: number, w: number, preferNorth = false): { bi: number; x: number } | null {
    const order = this.bands.map((_, i) => i);
    if (preferNorth) order.sort((a, b) => this.bands[a].line - this.bands[b].line);
    else order.sort((a, b) => Math.abs(this.bands[a].line - this.y0) - Math.abs(this.bands[b].line - this.y0));
    for (const bi of order) {
      for (const [a, c] of this.intervals(bi)) {
        if (c - a + 1 < w + 2) continue;
        if (side < 0 && a > this.g.ax) continue;
        if (side > 0 && c < this.g.ax) continue;
        // Next to the avenue end of the interval.
        const x = side < 0 || c < this.g.ax ? c - Math.ceil(w / 2) - 1 : a + Math.floor(w / 2) + 1;
        return { bi, x };
      }
    }
    return null;
  }
}

/** Ordinary house spec for a lot (style kit; sizes from citystyles.json). */
function houseSpec(g: Gen, district: string, maxW: number, maxH: number): Omit<Bld, "x" | "y"> | null {
  const { sd, rnd, tier, style } = g;
  const roofs = sd.roofs[tier - 1];
  let roof = roofs[Math.floor(rnd() * roofs.length)];
  if (roof === "tower" && rnd() < 0.6) roof = roofs[0];
  const hp = sd.house;
  let w = hp.w[0] + Math.floor(rnd() * (hp.w[1] - hp.w[0] + 1));
  if (roof === "tent") w = 6 + Math.floor(rnd() * 4);
  if (roof === "tower") w = 5;
  if (w > maxW) w = maxW;
  if (w < 5) return null;
  const d = hp.d[0] + Math.floor(rnd() * (hp.d[1] - hp.d[0] + 1));
  let h = hp.h[0] + Math.floor(rnd() * (hp.h[1] - hp.h[0] + 1)) + (district === "market" && tier >= 3 ? 1 : 0);
  if (roof === "tent") h = 2 + Math.floor(rnd() * 3);
  if (roof === "tower") h += 2;
  // Keep the whole sprite (walls, roof, ridge, chimney) inside the lot.
  const ext = (rf: Roof) => (rf === "spire" ? Math.max(4, w) : rf === "cone" || rf === "tower" ? w : rf === "dome" ? Math.ceil(w / 2) : 2);
  while (h > 3 && d + h + ext(roof) > maxH) h--;
  if (d + h + ext(roof) > maxH && roof !== roofs[0]) {
    // Too tall for the lot: fall back to the style's plain roof.
    roof = roofs[0];
    if (w < hp.w[0]) w = Math.min(maxW, hp.w[0]);
  }
  while (h > 2 && d + h + ext(roof) > maxH) h--;
  if (d + h + ext(roof) > maxH) return null;
  const dunes = style === "dunewalkers";
  return {
    w, d, h, roof, ramp: rnd() < 0.3 ? 1 : 0, mirror: rnd() < 0.5, district,
    light: dunes ? tier >= 3 && rnd() < 0.8 : rnd() < 0.2,
    chimney: (district === "craft" || rnd() < 0.25) && (roof === "gable" || roof === "hip") && d + h + 4 <= maxH,
    windcatcher: dunes && roof === "flat" && tier >= 2 && rnd() < 0.4 && d + h + 6 <= maxH,
    garden: dunes && tier >= 3 && rnd() < 0.5,
    arch: dunes,
    wallTone: dunes && tier >= 2 && roof !== "tent" ? (rnd() < 0.2 ? 1 : rnd() < 0.2 ? 2 : 0) : style === "tidewrights" ? (rnd() < 0.5 ? 2 : 0) : 0,
    awning: (dunes || style === "tidewrights") && tier >= 2 && (district === "market" || rnd() < 0.25),
    shutters: (dunes && tier >= 3) || style === "tidewrights",
  };
}

/** Landmark specs per style (4–6 tiles wide; never taller than about 6 tiles). */
function landmarkSpec(g: Gen, kind: string): Omit<Bld, "x" | "y"> | null {
  const { style, tier } = g;
  const dunes = style === "dunewalkers";
  const ash = style === "ashborn";
  const big = tier >= 5 ? 2 : 0;
  switch (kind) {
    case "temple": return { w: 13 + big, d: 4, h: 5, roof: dunes ? "dome" : ash ? "spire" : style === "greenfolk" ? "cone" : "hip", ramp: 1, mirror: false, district: "temple", columns: !ash, light: true };
    case "hall": return { w: 15 + big, d: 4, h: 5, roof: dunes ? "dome" : ash ? "flat" : "gable", ramp: dunes ? 1 : 0, mirror: false, district: "market", columns: true, light: true };
    case "library": return { w: 11, d: 3, h: 5, roof: dunes ? "dome" : ash ? "flat" : "hip", ramp: 1, mirror: true, district: "temple", light: true };
    case "forge": return { w: 9, d: 3, h: 4, roof: dunes || ash ? "flat" : "gable", ramp: 0, mirror: false, district: "craft" };
    case "observatory": return { w: 7, d: 3, h: 9, roof: "flat", ramp: 1, mirror: false, district: "temple", light: true };
  }
  return null;
}

/** Decorate a placed landmark (steps, hearth, dome, lights, flags). */
function dressLandmark(g: Gen, kind: string, b: Bld) {
  const { P } = g;
  g.art.specials.push(kind);
  if (g.lod) return;
  switch (kind) {
    case "temple":
      g.art.lights.push({ x: b.x + (b.w >> 1), y: b.y - 2, c: g.style === "greenfolk" ? "#7affc8" : "#ffe27a", r: 2 });
      g.post.push(() => { for (let xx = b.x; xx < b.x + b.w; xx++) g.r.set(xx, b.y + 1, P[WL], K.Detail); });
      break;
    case "hall":
      g.flag(b.x + b.w - 1, b.y - b.h - b.d, 5, true);
      break;
    case "forge": {
      const cx = b.x + b.w - 2;
      g.post.push(() => {
        g.r.rect(cx, b.y - b.h - b.d - 3, 2, 4, P[WD], K.Wall);
        g.r.set(cx, b.y - b.h - b.d - 3, P[WM], K.Wall);
        g.r.set(b.x + 1, b.y, S.fire[0], K.Detail);
        g.r.set(b.x + 1, b.y - 1, S.fire[1], K.Detail);
      });
      g.art.smoke.push({ x: cx, y: b.y - b.h - b.d - 4 });
      g.art.lights.push({ x: b.x + 1, y: b.y - 1, c: "#ff8a2a", r: 2 });
      break;
    }
    case "observatory":
      g.post.push(() => {
        g.dome(b.x + 3, b.y - b.h - 1, 2.5);
        g.r.set(b.x + 4, b.y - b.h - 3, P[WIN], K.Detail);
      });
      g.art.lights.push({ x: b.x + 3, y: b.y - b.h - 3, c: "#a8d8ff", r: 1.5 });
      break;
  }
}

/** Specials of this tier (apart from market/harbor, which styles place themselves). */
function placeLandmarks(g: Gen, t: Town, skip: string[] = []) {
  const list = g.sd.specials[g.tier - 1].filter((k) => k !== "market" && k !== "harbor" && !skip.includes(k));
  const side: Record<string, number> = { forge: 1, library: -1, observatory: -1, temple: 0, hall: 0 };
  for (const kind of list) {
    const spec = landmarkSpec(g, kind);
    if (!spec) continue;
    const s = t.spot(side[kind] ?? 0, spec.w, kind === "temple" || kind === "observatory");
    if (!s) continue;
    const b = t.landmark(s.bi, s.x, spec);
    if (b) dressLandmark(g, kind, b);
  }
}

/** One market stall: a striped awning on two posts, goods on the counter. */
function stall(g: Gen, sx: number, sy: number) {
  g.take(sx - 1, sy - 2, sx + 4, sy);
  g.art.lights.push({ x: sx + 1, y: sy - 1, c: "#ffc060", r: 1.5 });
  if (g.lod) return;
  g.post.push(() => {
    for (let xx = 0; xx < 4; xx++) {
      g.r.set(sx + xx, sy - 2, xx % 2 ? g.P[AC] : g.P[AC2], K.Roof);
      g.r.set(sx + xx, sy - 1, xx % 2 ? g.P[RD] : g.P[WL], K.Roof);
    }
    g.r.set(sx, sy, g.P[WD], K.Detail);
    g.r.set(sx + 3, sy, g.P[WD], K.Detail);
    g.r.set(sx + 1, sy, S.crop[1], K.Detail);
    g.r.set(sx + 2, sy, S.flower[0], K.Detail);
  });
}

/** Market stalls along the plaza's south edge (the bazaar). */
function stalls(g: Gen, t: Town, n: number) {
  const p = t.plaza;
  const fit = Math.floor((p.x1 - p.x0 - 1) / 6);
  const m = Math.min(n, fit);
  // Centred row, leaving the middle open for the avenue.
  const x0 = Math.round(g.ax - (m * 6 - 2) / 2);
  for (let k = 0; k < m; k++) stall(g, x0 + k * 6, p.y1 - 1);
  if (m) g.art.specials.push("market");
}

/** Lamps at the avenue crossings and the plaza corners. */
function lamps(g: Gen, t: Town) {
  if (g.tier < 2) return;
  for (const y of t.lines) {
    g.lamp(g.ax - (g.avenueW >> 1) - 2, y - 2);
    g.lamp(g.ax + (g.avenueW >> 1) + 2, y - 2);
  }
  g.lamp(t.plaza.x0, t.plaza.y0);
  g.lamp(t.plaza.x1, t.plaza.y0);
}

/** A tree of the style's kind in a gap. */
function gapTree(g: Gen) {
  return (x: number, y: number, w: number) => {
    if (w < 3) return;
    const s = w >= 5 ? 2 : 1;
    g.trees.push({ x: x + (w >> 1), y, s });
    g.take(x, y - 2 * s - 1, x + w - 1, y);
  };
}

// ---------------------------------------------------------------- styles
function layoutStonekin(g: Gen) {
  const { ax, ay, R, tier } = g;
  g.ground(1.06);
  const t = new Town(g, { rowH: 12, plazaW: 7 + tier * 3, plazaH: 5 + Math.min(3, tier), gap: [2, 3], sideEvery: tier >= 4 ? 26 : 0, avenue: 3 });
  g.avenueW = 3;
  t.streets();
  // Keep (castle tower) north of the plaza from tier 2.
  const nb = t.bandAt(t.y0) - 1;
  if (nb >= 0) {
    const keep = t.landmark(nb, ax, { w: tier >= 2 ? 9 : 7, d: tier >= 2 ? 4 : 3, h: 5 + Math.min(3, tier - 1), roof: "tower", ramp: 0, mirror: false, district: "temple", light: true });
    if (keep) g.flag(keep.x + 4, keep.y - keep.h - keep.d - 1, 5, true);
  }
  g.flag(ax, t.plaza.y1 - 1, 6, true);
  placeLandmarks(g, t);
  if (g.sd.specials[tier - 1].includes("market")) stalls(g, t, 1 + tier);
  t.o.build = (_x, _f, maxW, maxH, d) => houseSpec(g, d, maxW, maxH);
  t.o.filler = (x, y, w) => { if (w >= 3 && g.rnd() < 0.35) gapTree(g)(x, y, w); };
  t.fill();
  lamps(g, t);
  if (tier >= 2) {
    // Crenellated wall around the grid, corner towers, a south gate on the avenue.
    const hw = Math.round(R * 1.08) + 3;
    const top = t.bands.length ? t.bands[0].top - 3 : ay - R;
    const bot = t.lines[t.lines.length - 1] + 3;
    const r = g.r;
    const wall = g.P[WM];
    const wl = g.P[WL];
    g.take(ax - hw - 1, top - 1, ax + hw + 1, top + 1);
    g.post.push(() => {
      for (let x = -hw; x <= hw; x++) {
        r.set(ax + x, top, wall, K.Wall);
        if (((x + hw) & 1) === 0) r.set(ax + x, top - 1, wl, K.Wall);
        if (Math.abs(x) <= 2) continue; // gate
        r.set(ax + x, bot, wl, K.Wall);
        r.set(ax + x, bot + 1, g.P[WD], K.Wall);
        if (((x + hw) & 1) === 0) r.set(ax + x, bot - 1, wl, K.Wall);
      }
      for (let y = top; y <= bot + 1; y++) {
        r.set(ax - hw, y, wl, K.Wall);
        r.set(ax + hw, y, g.P[WD], K.Wall);
      }
      const th = tier >= 4 ? 7 : 5;
      for (const [tx, ty] of [[ax - hw - 1, top], [ax + hw - 1, top], [ax - hw - 1, bot + 1], [ax + hw - 1, bot + 1]]) {
        r.rect(tx, ty - th, 3, th + 1, wall, K.Wall);
        r.set(tx, ty - th, wl, K.Wall);
        r.set(tx + 2, ty - th, wl, K.Wall);
        r.set(tx + 2, ty - th + 1, g.P[WD], K.Wall);
        r.set(tx + 1, ty - th + 2, g.P[WIN], K.Wall);
      }
      r.rect(ax - 4, bot - 4, 2, 6, wall, K.Wall);
      r.rect(ax + 3, bot - 4, 2, 6, wall, K.Wall);
      r.rect(ax - 4, bot - 5, 9, 2, wl, K.Wall);
    });
    g.art.lights.push({ x: ax - 3, y: bot - 3, c: "#ffb050", r: 1.5 });
    g.art.lights.push({ x: ax + 3, y: bot - 3, c: "#ffb050", r: 1.5 });
    if (tier >= 4) for (const sx of [-1, 1]) g.art.flags.push({ x: ax + sx * hw, y: top - 8, big: false });
  }
  g.art.avenue = { x0: ax, y0: t.y0, x1: ax, y1: t.lines[t.lines.length - 1] };
}

function layoutTidewrights(g: Gen) {
  const { ax, ay, R, tier, vx, vy } = g;
  g.coastal = true;
  g.ground(1.04);
  const t = new Town(g, { rowH: 12, plazaW: 5 + tier * 3, plazaH: 4 + Math.min(3, tier), gap: [2, 3], sideEvery: tier >= 4 ? 26 : 0, avenue: 2 });
  g.avenueW = 2;
  t.streets();
  g.flag(ax + 1, t.plaza.y1 - 1, 6, true);
  placeLandmarks(g, t);
  if (g.sd.specials[tier - 1].includes("market")) stalls(g, t, tier);
  t.o.build = (_x, _f, maxW, maxH, d) => houseSpec(g, d, maxW, maxH);
  t.o.filler = (x, y, w) => { if (w >= 4 && g.rnd() < 0.25) gapTree(g)(x, y, w); };
  t.fill();
  lamps(g, t);
  // Harbour: a pier out from the town edge toward the water, boats moored along it, and a
  // lighthouse at its end (never taller than about six tiles).
  const len = Math.round(R * 0.75);
  const px = Math.round(ax + vx * (R * 1.02));
  const py = Math.round(ay + vy * (R * 0.82));
  if (!g.lod) {
    for (let k = 0; k < len; k++) {
      const xx = px + vx * k;
      const yy = py + vy * k;
      for (let j = -1; j <= 1; j++) g.r.set(xx + (vx ? 0 : j), yy + (vy ? 0 : j), j === 1 ? g.P[WD] : g.P[TRIM], K.Detail);
    }
    const boats = Math.min(4, 1 + tier);
    for (let s = 0; s < boats; s++) {
      const k = len - 3 - s * 6;
      if (k < 2) break;
      const side = s % 2 ? -1 : 1;
      g.art.boats.push({ x: px + vx * k + (vx ? 0 : side * 5), y: py + vy * k + (vx ? side * 4 : 0), s: tier >= 4 && s === 0 ? 2 : 1 });
    }
  }
  g.art.specials.push("harbor");
  const lx = px + vx * (len + 1);
  const ly = py + vy * (len + 1);
  const tall = Math.min(22, 10 + tier * 2);
  g.post.push(() => {
    g.r.rect(lx - 2, ly - 1, 5, 2, g.P[WD], K.Wall);
    for (let y = 1; y < tall; y++) {
      const band = (y >> 2) & 1;
      for (let x = -1; x <= 1; x++) g.r.set(lx + x, ly - y, x > 0 ? (band ? g.P[BD] : g.P[WM]) : band ? g.P[BM] : g.P[WL], K.Wall);
    }
    g.r.rect(lx - 1, ly - tall - 1, 3, 2, g.P[AC], K.Detail);
    g.r.set(lx, ly - tall - 2, g.P[TRIM], K.Detail);
  });
  if (!g.lod) g.art.lights.push({ x: lx, y: ly - tall, c: "#fff3a8", r: 3 });
  g.art.avenue = { x0: ax - R * 0.8, y0: t.y0, x1: ax + R * 0.8, y1: t.y0 };
}

function layoutGreenfolk(g: Gen) {
  const { ax, ay, tier } = g;
  // Forest town: earth paths on the grid, a tree in most gaps, the shrine in a clearing.
  g.ground(1.04);
  const t = new Town(g, { rowH: 12, plazaW: 5 + tier * 3, plazaH: 4 + Math.min(3, tier), gap: [3, 5], sideEvery: 0, avenue: 2 });
  g.avenueW = 2;
  t.streets();
  g.post.push(() => {
    if (g.lod) return;
    g.r.rect(ax - 1, t.plaza.y1 - 5, 3, 5, g.P[AC2], K.Wall);
    g.r.set(ax, t.plaza.y1 - 6, g.P[AC2], K.Wall);
    g.r.set(ax + 1, t.plaza.y1 - 4, g.P[WL], K.Wall);
    g.r.set(ax, t.plaza.y1 - 3, g.P[TRIM], K.Detail);
  });
  if (!g.lod) g.art.lights.push({ x: ax, y: t.plaza.y1 - 3, c: "#7affc8", r: 2 });
  placeLandmarks(g, t);
  if (g.sd.specials[tier - 1].includes("market")) stalls(g, t, tier);
  t.o.build = (_x, _f, maxW, maxH, d) => houseSpec(g, d, maxW, maxH);
  t.o.filler = gapTree(g);
  t.fill();
  // A ring of great trees around the town.
  const n = 4 + tier * 2;
  for (let k = 0; k < n; k++) {
    const a = (k / n) * Math.PI * 2 + 0.2;
    g.trees.push({ x: Math.round(ax + Math.cos(a) * (g.R + 7)), y: Math.round(ay + Math.sin(a) * (g.R + 5) * 0.8), s: 3 });
  }
  g.art.avenue = null;
}

function layoutDunewalkers(g: Gen) {
  const { ax, ay, R, tier, rnd } = g;
  g.ground(1.05, GL);
  if (tier === 1) {
    // A camp: tents in a ring around the well and a small oasis pool with palms.
    // Two rows of tents either side of the well and its pool, palms by the water.
    g.pool(ax, ay, 4, 1.6);
    g.art.palms.push({ x: ax - 7, y: ay + 2, h: 5 }, { x: ax + 7, y: ay + 2, h: 5 });
    g.flag(ax - 21, ay + 9, 5, true);
    for (const [dx, dy] of [[-17, -8], [-8, -9], [2, -9], [11, -8], [-15, 9], [6, 9]]) {
      g.blds.push({ x: ax + dx, y: ay + dy, w: 7, d: 2, h: 3, roof: "tent", ramp: 0, mirror: false, district: "residential" });
      g.art.districts.residential = (g.art.districts.residential ?? 0) + 1;
    }
    stall(g, ax - 2, ay + 8);
    g.art.specials.push("market");
    g.art.beasts.push({ x: ax + R + 6, y: ay + 6, key: "camel" });
    g.art.avenue = { x0: ax - R * 0.7, y0: ay + 4, x1: ax + R * 0.7, y1: ay + 4 };
    return;
  }
  // The oasis is the plaza: a reflecting pool, palms at its corners, the bazaar along its south edge.
  const t = new Town(g, { rowH: 12, plazaW: 9 + tier * 4, plazaH: 5 + Math.min(4, tier), gap: [2, 3], sideEvery: tier >= 4 ? 26 : 0, avenue: tier >= 4 ? 3 : 2 });
  g.avenueW = tier >= 4 ? 3 : 2;
  t.streets();
  const p = t.plaza;
  const pcx = ax;
  const pcy = Math.round((p.y0 + p.y1) / 2) - 1;
  g.pool(pcx, pcy, Math.max(3, (p.x1 - p.x0) / 2 - 5), Math.max(1.4, (p.y1 - p.y0) / 2 - 2.2));
  for (const x of [p.x0 + 2, p.x1 - 2]) g.art.palms.push({ x, y: p.y1 - 1, h: Math.min(6, p.y1 - p.y0 - 2) });
  stalls(g, t, 1 + tier);
  // The capitol (tier 5) or the grand hall faces the oasis from the north, with flags.
  const nb = t.bandAt(t.y0) - 1;
  if (tier >= 5 && nb >= 0) {
    const cw = 23;
    const cap = t.landmark(nb, ax, { w: cw, d: 5, h: 6, roof: "dome", ramp: 1, mirror: false, district: "market", columns: true, light: true });
    if (cap) {
      g.art.specials.push("capitol");
      g.flag(cap.x, cap.y - cap.h - cap.d - 2, 5, true);
      g.flag(cap.x + cw - 1, cap.y - cap.h - cap.d - 2, 5, true);
      g.art.bunting.push({ x0: cap.x, y0: cap.y - cap.h - cap.d - 7, x1: cap.x + cw - 1, y1: cap.y - cap.h - cap.d - 7 });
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
        const x = ax + s * 4;
        t.block(bi, x - 1 - (s < 0 ? 4 : 0), x + 1 + (s > 0 ? 4 : 0));
        if (tier >= 5 && bi === t.bandAt(t.y0) + 1) {
          g.post.push(() => {
            g.r.rect(x, b.front - 6, 2, 7, g.P[WL], K.Wall);
            g.r.rect(x + 1, b.front - 5, 1, 6, g.P[WM], K.Wall);
            g.r.set(x, b.front - 7, g.P[TRIM], K.Detail);
          });
        } else g.art.palms.push({ x, y: b.front, h: 6 });
      }
    }
  }
  if (tier >= 3) g.art.bunting.push({ x0: p.x0, y0: p.y0 - 1, x1: p.x1, y1: p.y0 - 1 });
  g.flag(p.x1 - 3, p.y1, 7, true);
  t.o.build = (_x, _f, maxW, maxH, d) => houseSpec(g, d, maxW, maxH);
  t.o.filler = (x, y, w) => {
    if (w < 3) return;
    if (rnd() < 0.5) g.post.push(() => g.garden(x, y, Math.min(w, 3)));
  };
  t.fill();
  lamps(g, t);
  // Caravan yard with camels and horses (drawn live), irrigated fields and date palms outside.
  const cx = Math.round(ax + R + 2);
  const cy = Math.round(ay + R * 0.25);
  g.art.beasts.push({ x: cx, y: cy, key: "camel" });
  g.art.beasts.push({ x: cx + 6, y: cy + 5, key: tier >= 3 ? "horse" : "camel" });
  if (tier >= 4) g.art.beasts.push({ x: cx - 2, y: cy + 10, key: "camel" });
  g.field(ax - R - 6, ay + 4, 6, 4);
  for (let k = 0; k < tier; k++) {
    const a = 2.2 + k * 0.7;
    g.art.palms.push({ x: Math.round(ax + Math.cos(a) * (R * 1.1 + 7)), y: Math.round(ay + Math.sin(a) * (R * 0.9 + 6)), h: 6 });
  }
}

function layoutAshborn(g: Gen) {
  const { ax, tier, rnd } = g;
  g.ground(1.02, GD);
  const t = new Town(g, { rowH: 16, plazaW: 9 + tier * 2, plazaH: 7, gap: [2, 2], sideEvery: tier >= 4 ? 22 : 0, avenue: 2 });
  g.avenueW = 2;
  t.streets();
  // Glowing vents in the plaza.
  for (let k = 0; k < 1 + Math.min(3, tier); k++) {
    const x = Math.round(t.plaza.x0 + 2 + rnd() * (t.plaza.x1 - t.plaza.x0 - 4));
    const y = t.plaza.y1 - 1 - Math.floor(rnd() * 2);
    g.post.push(() => {
      g.r.set(x - 1, y, S.fire[0], K.Detail);
      g.r.set(x, y, S.fire[1], K.Detail);
      g.r.set(x + 1, y, S.fire[0], K.Detail);
    });
    g.art.lights.push({ x, y, c: "#ff7a2a", r: 2 });
    g.art.smoke.push({ x, y: y - 1 });
  }
  // The obsidian spire north of the plaza: the tallest thing in the city, about six tiles.
  const nb = t.bandAt(t.y0) - 1;
  if (nb >= 0) {
    const sp = t.landmark(nb, ax, { w: 5, d: 2, h: 4, roof: "flat", ramp: 0, mirror: false, district: "temple", light: true });
    if (sp) {
      const sh = Math.min(24, 12 + tier * 3);
      g.post.push(() => {
        for (let y = 0; y < sh; y++) {
          const half = y < sh * 0.5 ? 2 : y < sh * 0.85 ? 1 : 0;
          for (let x = -half; x <= half; x++) g.r.set(ax + x, sp.y - y, x === 0 && y % 5 === 2 ? g.P[RL] : x < 0 ? g.P[WM] : x > 0 ? g.P[WIN] : g.P[RD], K.Wall);
        }
        if (g.lod) return;
        g.r.set(ax, sp.y - sh, S.fire[1], K.Detail);
      });
      if (!g.lod) g.art.lights.push({ x: ax, y: sp.y - sh, c: "#ff5a1f", r: 2.5 });
    }
  }
  g.flag(t.plaza.x1 - 2, t.plaza.y1, 7, true);
  placeLandmarks(g, t);
  t.o.build = (_x, _f, maxW, maxH, d) => houseSpec(g, d, maxW, maxH);
  t.fill();
  lamps(g, t);
  g.art.avenue = { x0: ax - g.R * 0.8, y0: t.y0, x1: ax + g.R * 0.8, y1: t.y0 };
}

const LAYOUT: Record<CityStyle, (g: Gen) => void> = {
  stonekin: layoutStonekin, tidewrights: layoutTidewrights, greenfolk: layoutGreenfolk, dunewalkers: layoutDunewalkers, ashborn: layoutAshborn,
};

function makeGen(style: CityStyle, tier: number, variant: number, dir: number, opts: ArtOpts): Gen {
  const R = TIER_R[tier];
  const top = style === "ashborn" ? 34 + tier * 6 : 28;
  const side = style === "tidewrights" ? R * 2 + 10 : 16;
  const w = R * 2 + side * 2;
  const h = R * 2 + side * 2 + top;
  return new Gen(style, tier, R, rand(variant * 7919 + tier * 104729 + style.length * 31 + 1), dir, w, h, Math.floor(w / 2), top + side + R, opts);
}

/**
 * City sprite for a style and tier. `variant` reshuffles the layout (cities use id % 3),
 * `dir` is the direction of the nearest water (0 E, 1 S, 2 W, 3 N).
 */
export function cityArt(style: CityStyle, tier: number, variant = 0, dir = 0, opts: ArtOpts = {}): CityArt {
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
export function cityPlan(style: CityStyle, tier: number, variant = 0, dir = 0): { x: number; y: number; w: number; h: number }[] {
  const g = makeGen(style, Math.max(1, Math.min(5, tier)), variant, dir, { lod: true });
  LAYOUT[style](g);
  return g.blds.map((b) => ({ x: b.x, y: b.y - b.h - b.d + 1, w: b.w, h: b.h + b.d }));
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
    const s = 2 + (rnd() < 0.4 ? 1 : 0);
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
  return { ...art, lights: [], smoke: burned && overgrown < 0.15 ? art.smoke.slice(0, 2) : [], crops: [], laundry: [], bunting: [], avenue: null };
}

/**
 * One ordinary house of a style/tier, drawn alone (for the variant count test and the
 * showcase): the same kit and rules as in towns.
 */
export function houseArt(style: CityStyle, tier: number, seed: number): { w: number; h: number; px: Uint32Array } {
  const g = new Gen(style, tier, 14, rand(seed * 2654435761 + 7), 0, 36, 48, 18, 38, {});
  g.road(0, 40, 35, 40, 1);
  for (let k = 0; k < 30 && !g.blds.length; k++) {
    const spec = houseSpec(g, ["residential", "craft", "market", "temple"][seed % 4], 20, 14);
    if (spec) g.blds.push({ ...spec, x: 18 - (spec.w >> 1), y: 38 });
  }
  g.r.px.fill(0);
  g.r.kind.fill(0);
  if (g.blds.length) g.draw(g.blds[0]);
  g.outline();
  return { w: 36, h: 48, px: g.r.px.slice() };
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
};
