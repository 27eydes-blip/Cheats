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
export const TIER_R = [0, 9, 13, 17, 22, 27];
/** Number of ordinary houses per tier. */
const HOUSES = [0, 5, 9, 14, 21, 30];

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

  /** Is the ground cell inside the city ellipse? */
  inside(x: number, y: number, f = 1): boolean {
    const dx = (x - this.ax) / (this.R * 1.1 * f);
    const dy = (y - this.ay) / (this.R * 0.8 * f);
    return dx * dx + dy * dy <= 1;
  }

  free(x0: number, y0: number, x1: number, y1: number): boolean {
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++) {
        if (x < 0 || y < 0 || x >= this.r.w || y >= this.r.h) return false;
        if (this.occ[y * this.r.w + x]) return false;
      }
    return true;
  }
  take(x0: number, y0: number, x1: number, y1: number) {
    for (let y = Math.round(y0); y <= y1; y++)
      for (let x = Math.round(x0); x <= x1; x++) if (x >= 0 && y >= 0 && x < this.r.w && y < this.r.h) this.occ[y * this.r.w + x] = 1;
  }
  nearStreet(x0: number, y0: number, x1: number, y1: number, m: number): boolean {
    for (let y = y0 - m; y <= y1 + m; y++)
      for (let x = x0 - m; x <= x1 + m; x++) if (x >= 0 && y >= 0 && x < this.r.w && y < this.r.h && this.street[y * this.r.w + x]) return true;
    return false;
  }

  // ------------------------------------------------------------------ ground & streets
  ground(f: number, tone = GL) {
    const { r, P, R, ax, ay, rnd } = this;
    const rx = R * f + 2;
    const ry = R * 0.74 * f + 2;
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

  /** Paved plaza (ring pattern) reserved from building. */
  plaza(cx: number, cy: number, rad: number) {
    const { r, P } = this;
    for (let y = Math.floor(cy - rad * 0.75) - 1; y <= cy + rad * 0.75 + 1; y++)
      for (let x = Math.floor(cx - rad) - 1; x <= cx + rad + 1; x++) {
        if (x < 0 || y < 0 || x >= r.w || y >= r.h) continue;
        const dx = (x - cx) / rad;
        const dy = (y - cy) / (rad * 0.75);
        const d = Math.sqrt(dx * dx + dy * dy);
        if (d > 1) continue;
        const ring = Math.floor(d * rad * 0.8) % 2 === 0;
        r.set(x, y, this.withA(ring ? P[GL] : P[GD], STREET_A + 5), K.Street);
        this.occ[y * r.w + x] = 1;
        this.street[y * r.w + x] = 1;
      }
    this.art.streets.push({ x: Math.round(cx - rad), y: Math.round(cy - rad * 0.75), w: Math.round(rad * 2), h: Math.round(rad * 1.5) });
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
        const hh = b.roof === "spire" ? Math.max(4, w + 2) : w;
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

  // ------------------------------------------------------------------ layout
  /** Try to place a building of the given size near (x, y); returns it or null. */
  place(b: Omit<Bld, "x" | "y">, x: number, y: number, needStreet = true, inside = 1.0): Bld | null {
    const bx = Math.round(x - b.w / 2);
    const by = Math.round(y);
    if (!this.inside(bx, by, inside) || !this.inside(bx + b.w - 1, by - b.d + 1, inside)) return null;
    // Houses may share side walls (terraces) but keep a free row in front for the door and shadow.
    const side = b.roof === "tent" || this.style === "greenfolk" ? 1 : 0;
    if (!this.free(bx - side, by - b.d + 1, bx + b.w - 1 + side, by + 1)) return null;
    if (needStreet && !this.nearStreet(bx, by - b.d + 1, bx + b.w - 1, by, 3)) return null;
    this.take(bx - side, by - b.d + 1, bx + b.w - 1 + side, by + 1);
    const out = { ...b, x: bx, y: by };
    this.blds.push(out);
    this.art.districts[b.district] = (this.art.districts[b.district] ?? 0) + 1;
    return out;
  }

  /** District of a ground point: docks face the water, the market rings the plaza, the temple quarter is opposite the water. */
  district(x: number, y: number): string {
    const dx = x - this.ax;
    const dy = (y - this.ay) / 0.74;
    const d = Math.hypot(dx, dy) / this.R;
    if (d < 0.38) return "market";
    const a = Math.atan2(dy, dx) - [0, Math.PI / 2, Math.PI, -Math.PI / 2][this.dir];
    const s = Math.cos(a);
    if (s > 0.72 && this.coastal) return "docks";
    if (s < -0.6) return "temple";
    if (Math.sin(a) > 0.5) return "craft";
    return "residential";
  }

  house(x: number, y: number, district: string, inside = 1): Bld | null {
    const { sd, rnd, tier } = this;
    const roofs = sd.roofs[tier - 1];
    let roof = roofs[Math.floor(rnd() * roofs.length)];
    if (roof === "tower" && rnd() < 0.6) roof = roofs[0];
    const hp = sd.house;
    const big = district === "market" || district === "temple" ? 1 : 0;
    const w = hp.w[0] + Math.floor(rnd() * (hp.w[1] - hp.w[0] + 1)) + (roof === "dome" ? 1 : 0);
    const d = hp.d[0] + Math.floor(rnd() * (hp.d[1] - hp.d[0] + 1));
    let h = hp.h[0] + Math.floor(rnd() * (hp.h[1] - hp.h[0] + 1)) + Math.floor(tier / 4) + big;
    if (this.style === "ashborn") h += tier * 2 - Math.floor(Math.hypot(x - this.ax, y - this.ay) / 3);
    if (roof === "tower") h += 4;
    const b: Omit<Bld, "x" | "y"> = {
      w: roof === "tower" ? 4 : w, d, h: Math.max(3, h), roof, ramp: rnd() < 0.3 ? 1 : 0, mirror: rnd() < 0.5, district,
      light: this.style === "dunewalkers" ? tier >= 3 && rnd() < 0.8 : rnd() < 0.2,
      chimney: (district === "craft" || rnd() < 0.25) && (roof === "gable" || roof === "hip"),
      windcatcher: this.style === "dunewalkers" && roof === "flat" && tier >= 2 && rnd() < 0.45,
      garden: this.style === "dunewalkers" && tier >= 3 && rnd() < 0.5,
      arch: this.style === "dunewalkers",
      wallTone: this.style === "dunewalkers" && tier >= 2 && roof !== "tent" ? (rnd() < 0.18 ? 1 : rnd() < 0.2 ? 2 : 0) : this.style === "tidewrights" ? (rnd() < 0.5 ? 2 : 0) : 0,
      awning: (this.style === "dunewalkers" || this.style === "tidewrights") && tier >= 2 && (district === "market" || rnd() < 0.3),
      shutters: (this.style === "dunewalkers" && tier >= 3) || this.style === "tidewrights",
    };
    return this.place(b, x, y, this.style !== "greenfolk" && roof !== "tent", inside);
  }

  fillHouses(n: number, inside = 1) {
    const { rnd, R, ax, ay } = this;
    let placed = 0;
    for (let k = 0; k < n * 40 && placed < n; k++) {
      const a = rnd() * Math.PI * 2;
      const d = Math.sqrt(rnd()) * R * 1.1 * inside;
      const x = ax + Math.cos(a) * d;
      const y = ay + Math.sin(a) * d * 0.8;
      if (this.house(x, y, this.district(x, y), inside)) placed++;
    }
  }

  // ------------------------------------------------------------------ specials (style-flavoured)
  special(kind: string, x: number, y: number): boolean {
    const { tier, style, P } = this;
    const dunes = style === "dunewalkers";
    const ash = style === "ashborn";
    const sz = tier >= 5 ? 1 : 0;
    let b: Bld | null = null;
    switch (kind) {
      case "temple":
        b = this.place({ w: 9 + sz * 2, d: 5, h: 5 + sz, roof: dunes ? "dome" : ash ? "spire" : style === "greenfolk" ? "cone" : "hip", ramp: 1, mirror: false, district: "temple", columns: !ash, light: true }, x, y, false);
        if (b && !this.lod) {
          this.art.lights.push({ x: b.x + (b.w >> 1), y: b.y - 2, c: style === "greenfolk" ? "#7affc8" : "#ffe27a", r: 3 });
          const bb = b;
          this.post.push(() => { for (let xx = bb.x; xx < bb.x + bb.w; xx++) this.r.set(xx, bb.y + 1, P[WL], K.Detail); }); // steps
        }
        break;
      case "hall":
        b = this.place({ w: 11 + sz * 4, d: 5 + sz, h: 5 + sz, roof: dunes ? "dome" : ash ? "flat" : "gable", ramp: dunes ? 1 : 0, mirror: false, district: "market", columns: true, light: true }, x, y, false);
        if (b) this.flag(b.x + b.w - 1, b.y - b.h - b.d, 6, true);
        break;
      case "library":
        b = this.place({ w: 8, d: 4, h: 5, roof: dunes ? "dome" : ash ? "flat" : "hip", ramp: 1, mirror: true, district: "temple", light: true }, x, y, false);
        break;
      case "forge":
        b = this.place({ w: 6, d: 4, h: 4, roof: dunes || ash ? "flat" : "gable", ramp: 0, mirror: false, district: "craft" }, x, y, false);
        if (b && !this.lod) {
          const bb = b;
          this.post.push(() => {
            // Big chimney and a glowing hearth.
            const cx = bb.x + bb.w - 2;
            this.r.rect(cx, bb.y - bb.h - bb.d - 4, 2, 5, P[WD], K.Wall);
            this.r.set(cx, bb.y - bb.h - bb.d - 4, P[WM], K.Wall);
            this.r.set(bb.x + 1, bb.y, S.fire[0], K.Detail);
            this.r.set(bb.x + 1, bb.y - 1, S.fire[1], K.Detail);
          });
          this.art.smoke.push({ x: bb.x + bb.w - 1, y: bb.y - bb.h - bb.d - 5 });
          this.art.lights.push({ x: bb.x + 1, y: bb.y - 1, c: "#ff8a2a", r: 3 });
        }
        break;
      case "observatory": {
        b = this.place({ w: 5, d: 4, h: 9 + sz * 2, roof: "flat", ramp: 1, mirror: false, district: "temple", light: true }, x, y, false);
        if (b && !this.lod) {
          const bb = b;
          this.post.push(() => {
            this.dome(bb.x + 2, bb.y - bb.h - 1, 2.5);
            this.r.set(bb.x + 3, bb.y - bb.h - 3, P[WIN], K.Detail); // slit
          });
          this.art.lights.push({ x: bb.x + 2, y: bb.y - bb.h - 3, c: "#a8d8ff", r: 2 });
        }
        break;
      }
      case "market": {
        // Stalls with striped awnings around the plaza edge.
        const n = 2 + Math.min(4, tier);
        let ok = false;
        for (let k = 0; k < n; k++) {
          const a = (k / n) * Math.PI * 2 + 0.4;
          const sx = Math.round(x + Math.cos(a) * (6 + tier));
          const sy = Math.round(y + Math.sin(a) * (5 + tier) * 0.7);
          if (!this.free(sx - 1, sy - 2, sx + 4, sy + 1)) continue;
          this.take(sx - 1, sy - 2, sx + 4, sy + 1);
          ok = true;
          if (this.lod) continue;
          this.post.push(() => {
            for (let xx = 0; xx < 4; xx++) {
              this.r.set(sx + xx, sy - 2, xx % 2 ? P[AC] : P[AC2], K.Roof);
              this.r.set(sx + xx, sy - 1, xx % 2 ? P[RD] : P[WL], K.Roof);
            }
            this.r.set(sx, sy, P[WD], K.Detail);
            this.r.set(sx + 3, sy, P[WD], K.Detail);
            this.r.set(sx + 1, sy, S.crop[1], K.Detail);
            this.r.set(sx + 2, sy, S.flower[0], K.Detail);
            this.shade(sx + 4, sy);
          });
          this.art.lights.push({ x: sx + 1, y: sy - 1, c: "#ffc060", r: 2 });
        }
        if (ok) this.art.specials.push("market");
        return ok;
      }
      case "harbor": {
        if (!this.coastal) return false;
        const { vx, vy } = this;
        const len = Math.round(this.R * 0.9);
        const px = Math.round(this.ax + vx * this.R * 0.55);
        const py = Math.round(this.ay + vy * this.R * 0.45);
        for (let k = 0; k < len; k++) {
          const xx = px + vx * k;
          const yy = py + vy * k;
          for (let j = -1; j <= 1; j++) this.r.set(xx + (vx ? 0 : j), yy + (vy ? 0 : j), j === 1 ? P[WD] : P[TRIM], K.Detail);
          if (k % 4 === 0) this.r.set(xx + (vy ? 2 : 0), yy + (vx ? 2 : 0), P[OUT], K.Detail);
        }
        this.take(Math.min(px, px + vx * len) - 2, Math.min(py, py + vy * len) - 2, Math.max(px, px + vx * len) + 2, Math.max(py, py + vy * len) + 2);
        const boats = Math.min(4, 1 + tier);
        for (let s = 0; s < boats; s++) {
          const k = len - 2 - s * 5;
          if (k < 2) break;
          const side = s % 2 ? -1 : 1;
          this.art.boats.push({ x: px + vx * k + (vx ? 0 : side * 5), y: py + vy * k + (vx ? side * 4 : 0), s: tier >= 4 && s === 0 ? 2 : 1 });
        }
        this.art.specials.push("harbor");
        return true;
      }
    }
    if (b) this.art.specials.push(kind);
    return !!b;
  }
  /** Detail drawn after the buildings (steps, chimneys, stalls). */
  readonly post: (() => void)[] = [];

  placeSpecials() {
    const list = this.sd.specials[this.tier - 1];
    for (const kind of list) {
      if (kind === "market") {
        this.special("market", this.ax, this.ay + 1);
        continue;
      }
      if (kind === "harbor") {
        this.special("harbor", 0, 0);
        continue;
      }
      // Preferred spot: in the matching district, as close to the centre as fits.
      const want = kind === "forge" ? "craft" : kind === "hall" ? "market" : "temple";
      let done = false;
      for (let k = 0; k < 400 && !done; k++) {
        const a = this.rnd() * Math.PI * 2;
        const d = (0.2 + (k / 400) * 0.75) * this.R;
        const x = this.ax + Math.cos(a) * d;
        const y = this.ay + Math.sin(a) * d * 0.74;
        if (k < 250 && want !== "market" && this.district(x, y) !== want) continue;
        done = this.special(kind, x, y);
      }
    }
  }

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
      x0 = Math.min(x0, p.x - 5);
      x1 = Math.max(x1, p.x + 5);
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

// ---------------------------------------------------------------- styles
function layoutStonekin(g: Gen) {
  const { ax, ay, R, tier } = g;
  g.ground(1);
  // Grid: a main cross; parallel streets in bigger towns, with small plazas at crossings.
  g.road(ax - R, ay, ax + R, ay, 2, true);
  g.road(ax, ay - Math.round(R * 0.7), ax, ay + Math.round(R * 0.74), 2, true);
  if (tier >= 3) {
    const o = Math.round(R * 0.5);
    g.road(ax - R + 2, ay - Math.round(o * 0.8), ax + R - 2, ay - Math.round(o * 0.8), 2);
    g.road(ax - o, ay - Math.round(R * 0.6), ax - o, ay + Math.round(R * 0.6), 2);
    g.road(ax + o, ay - Math.round(R * 0.6), ax + o, ay + Math.round(R * 0.6), 2);
    if (tier >= 4) {
      g.plaza(ax - o, ay, 2.5);
      g.plaza(ax + o, ay, 2.5);
    }
  }
  g.plaza(ax, ay, 3 + Math.floor(tier / 2));
  g.flag(ax, ay, 7, true);
  // Keep on the north side.
  const kx = ax - 4;
  const ky = ay - Math.round(R * 0.36);
  if (g.free(kx - 1, ky - 6, kx + 8, ky + 1)) {
    g.take(kx - 1, ky - 6, kx + 8, ky + 1);
    g.blds.push({ x: kx, y: ky, w: 8, d: 5, h: 6 + tier, roof: "tower", ramp: 0, mirror: false, district: "temple", light: true });
    g.flag(kx + 4, ky - 6 - tier - 5, 5, true);
  }
  g.placeSpecials();
  g.fillHouses(HOUSES[tier], 0.92);
  for (let x = ax - R + 4; x <= ax + R - 4; x += 6) g.lamp(x, ay - 2);
  if (tier >= 2) {
    // Crenellated wall with corner towers and a gate.
    const hw = R + 2;
    const hh = Math.round(R * 0.74) + 3;
    const wall = g.P[WM];
    const wl = g.P[WL];
    const r = g.r;
    g.post.push(() => {
      if (g.lod) {
        r.rect(ax - hw, ay - hh, hw * 2, 1, wall, K.Wall);
        r.rect(ax - hw, ay + hh, hw * 2, 2, wall, K.Wall);
        return;
      }
      for (let x = -hw; x <= hw; x++) {
        r.set(ax + x, ay - hh, wall, K.Wall);
        if (((x + hw) & 1) === 0) r.set(ax + x, ay - hh - 1, wl, K.Wall);
        if (Math.abs(x) <= 1) continue; // gate gap
        r.set(ax + x, ay + hh, wl, K.Wall);
        r.set(ax + x, ay + hh + 1, g.P[WD], K.Wall);
        if (((x + hw) & 1) === 0) r.set(ax + x, ay + hh - 1, wl, K.Wall);
      }
      for (let y = -hh; y <= hh + 1; y++) {
        r.set(ax - hw, ay + y, wl, K.Wall);
        r.set(ax + hw, ay + y, g.P[WD], K.Wall);
      }
      for (const sx of [-1, 1])
        for (const sy of [-1, 1]) {
          const tx = ax + sx * hw - 1;
          const ty = ay + sy * hh;
          const th = tier >= 4 ? 7 : 4;
          r.rect(tx, ty - th, 3, th + 1, g.P[WM], K.Wall);
          r.set(tx, ty - th, wl, K.Wall);
          r.set(tx + 2, ty - th, wl, K.Wall);
          r.set(tx + 2, ty - th + 1, g.P[WD], K.Wall);
          r.set(tx + 1, ty - th + 2, g.P[WIN], K.Wall);
        }
      // Gatehouse.
      r.rect(ax - 4, ay + hh - 4, 3, 6, wall, K.Wall);
      r.rect(ax + 2, ay + hh - 4, 3, 6, wall, K.Wall);
      r.rect(ax - 4, ay + hh - 5, 9, 2, wl, K.Wall);
    });
    for (const sx of [-1, 1])
      for (const sy of [-1, 1]) {
        const th = tier >= 4 ? 7 : 4;
        g.art.lights.push({ x: ax + sx * hw, y: ay + sy * hh - th + 2, c: "#ffb050", r: 2 });
        if (tier >= 4 && sy < 0) g.art.flags.push({ x: ax + sx * hw, y: ay + sy * hh - th - 1, big: false });
      }
    g.art.lights.push({ x: ax - 3, y: ay + hh - 2, c: "#ff9a3a", r: 2.5 });
    g.art.lights.push({ x: ax + 3, y: ay + hh - 2, c: "#ff9a3a", r: 2.5 });
  }
  if (tier >= 2) {
    g.field(ax + R + 5, ay - 4, 7, 6);
    if (tier >= 3) g.field(ax - R - 12, ay + 2, 7, 5);
  }
  for (let k = 0; k < 2 + tier; k++) {
    const a = (k / (2 + tier)) * Math.PI * 2 + 0.3;
    g.trees.push({ x: Math.round(ax + Math.cos(a) * (R + 8)), y: Math.round(ay + Math.sin(a) * (R + 6) * 0.74), s: 2 });
  }
  g.art.avenue = { x0: ax - R + 2, y0: ay, x1: ax + R - 2, y1: ay };
}

function layoutTidewrights(g: Gen) {
  const { ax, ay, R, tier, vx, vy } = g;
  g.coastal = true;
  g.ground(0.95);
  // Main street across the town (parallel to the shore), a quay street by the water, and a lane between.
  const px = -vy;
  const py = vx;
  g.road(ax - px * R, ay - py * R * 0.74, ax + px * R, ay + py * R * 0.74, 2, true);
  const qx = ax + vx * R * 0.45;
  const qy = ay + vy * R * 0.35;
  g.road(qx - px * R * 0.8, qy - py * R * 0.6, qx + px * R * 0.8, qy + py * R * 0.6, 2);
  g.road(ax, ay, qx, qy, 2);
  g.plaza(ax, ay, 3 + Math.floor(tier / 2));
  g.flag(ax + 1, ay, 6, true);
  g.placeSpecials();
  g.fillHouses(HOUSES[tier]);
  for (let k = -2; k <= 2; k++) g.lamp(qx + px * k * 6, qy + py * k * 5 - 2);
  // Lighthouse at the end of the harbour pier.
  const len = Math.round(R * 0.9);
  const lx = Math.round(ax + vx * (R * 0.55 + len + 1));
  const ly = Math.round(ay + vy * (R * 0.45 + len + 1));
  const tall = 9 + tier * 2;
  g.post.push(() => {
    for (let y = 0; y < tall; y++) {
      const band = (y >> 2) & 1;
      for (let x = -1; x <= 1; x++) g.r.set(lx + x, ly - y, x > 0 ? (band ? g.P[BD] : g.P[WM]) : band ? g.P[BM] : g.P[WL], K.Wall);
    }
    g.r.rect(lx - 1, ly - tall - 1, 3, 2, g.P[AC], K.Detail);
    g.r.set(lx, ly - tall - 2, g.P[OUT], K.Detail);
  });
  if (!g.lod) g.art.lights.push({ x: lx, y: ly - tall, c: "#fff3a8", r: 5 });
  for (let k = 0; k < 1 + tier; k++) {
    const a = Math.PI + (k / (1 + tier) - 0.5) * 2.2 + Math.atan2(vy, vx);
    g.trees.push({ x: Math.round(ax + Math.cos(a) * (R + 5)), y: Math.round(ay + Math.sin(a) * (R + 4) * 0.74), s: 2 });
  }
  if (tier >= 3) g.field(ax - vx * (R + 8) - 3, ay - vy * (R + 5) - 2, 7, 5);
  g.art.avenue = { x0: ax - px * R * 0.8, y0: ay - py * R * 0.6, x1: ax + px * R * 0.8, y1: ay + py * R * 0.6 };
}

function layoutGreenfolk(g: Gen) {
  const { ax, ay, R, tier, rnd } = g;
  // Forest floor: no paving, a clearing with the shrine, winding paths.
  for (let k = 0; k < 3 + tier; k++) {
    const a = (k / (3 + tier)) * Math.PI * 2 + rnd() * 0.4;
    const ex = ax + Math.cos(a) * R;
    const ey = ay + Math.sin(a) * R * 0.74;
    const mx = (ax + ex) / 2 + Math.sin(a) * 3;
    const my = (ay + ey) / 2 - Math.cos(a) * 2;
    g.road(ax, ay, mx, my, 1);
    g.road(mx, my, ex, ey, 1);
  }
  g.plaza(ax, ay, 3);
  // Shrine: white standing stone with a green-gold glow.
  g.post.push(() => {
    if (g.lod) return;
    g.r.rect(ax - 1, ay - 5, 3, 6, g.P[AC2], K.Wall);
    g.r.set(ax, ay - 6, g.P[AC2], K.Wall);
    g.r.set(ax + 1, ay - 4, g.P[WL], K.Wall);
    g.r.set(ax, ay - 3, g.P[TRIM], K.Detail);
  });
  if (!g.lod) g.art.lights.push({ x: ax, y: ay - 3, c: "#7affc8", r: 4 });
  g.take(ax - 2, ay - 2, ax + 2, ay + 1);
  g.placeSpecials();
  // Great trees, each with a hut at its foot.
  const n = [0, 4, 6, 8, 11, 14][tier];
  const pts: { x: number; y: number }[] = [];
  for (let k = 0; k < n * 30 && pts.length < n; k++) {
    const a = rnd() * Math.PI * 2;
    const d = (0.35 + Math.sqrt(rnd()) * 0.65) * R;
    const x = Math.round(ax + Math.cos(a) * d);
    const y = Math.round(ay + Math.sin(a) * d * 0.74);
    if (pts.some((p) => Math.hypot(p.x - x, (p.y - y) / 0.74) < 9)) continue;
    const s = 4 + (tier >= 4 ? 1 : 0) + (rnd() < 0.3 ? 1 : 0);
    if (!g.free(x - 2, y - 1, x + 2, y + 1)) continue;
    pts.push({ x, y });
    g.trees.push({ x, y: y - 2, s });
    g.take(x - 2, y - 3, x + 2, y);
    g.house(x + (rnd() < 0.5 ? -4 : 5), y + 3, g.district(x, y), 1.5);
  }
  g.fillHouses(Math.floor(HOUSES[tier] / 3), 1.3);
  // Rope bridges with lanterns between neighbouring trees (drawn after, so they hang in front).
  if (!g.lod)
    for (let i = 0; i < pts.length; i++) {
      let best = -1;
      let bd = Infinity;
      for (let j = i + 1; j < pts.length; j++) {
        const d = Math.hypot(pts[i].x - pts[j].x, pts[i].y - pts[j].y);
        if (d < bd) {
          bd = d;
          best = j;
        }
      }
      if (best < 0 || bd > R) continue;
      const p = pts[i];
      const q = pts[best];
      g.post.push(() => {
        const steps = Math.ceil(bd);
        for (let k = 0; k <= steps; k++) {
          const t = k / steps;
          g.r.set(p.x + (q.x - p.x) * t, p.y - 6 + (q.y - p.y) * t + Math.sin(t * Math.PI) * 2, g.P[WL], K.Detail);
        }
      });
      g.art.lights.push({ x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 - 4, c: "#ffe27a", r: 2 });
    }
  if (tier >= 2) g.field(ax - 4, ay + Math.round(R * 0.74) + 4, 8, 4);
  g.art.avenue = null;
}

function layoutDunewalkers(g: Gen) {
  const { ax, ay, R, tier, rnd } = g;
  g.ground(tier === 1 ? 0.85 : 1, GL);
  const oy = ay - Math.round(R * 0.08);
  if (tier >= 5) {
    // Capitol on the north side, reflecting pool in front, parade avenue south through the square.
    const cw = 19;
    const cy = ay - Math.round(R * 0.4);
    g.road(ax, cy + 2, ax, ay + Math.round(R * 0.74), 3, true);
    g.art.avenue = { x0: ax, y0: cy + 6, x1: ax, y1: ay + Math.round(R * 0.74) };
    g.take(ax - cw / 2 - 2, cy - 7, ax + cw / 2 + 2, cy + 2);
    g.blds.push({ x: ax - Math.floor(cw / 2), y: cy, w: cw, d: 6, h: 7, roof: "dome", ramp: 1, mirror: false, district: "market", columns: true, light: true });
    g.art.specials.push("capitol");
    g.pool(ax, cy + 5, 6, 1.4);
    g.flag(ax - Math.floor(cw / 2), cy - 13, 6, true);
    g.flag(ax + Math.floor(cw / 2), cy - 13, 6, true);
    g.art.bunting.push({ x0: ax - Math.floor(cw / 2), y0: cy - 19, x1: ax + Math.floor(cw / 2), y1: cy - 19 });
    // Avenue palms and lamps.
    for (let y = cy + 10; y < ay + R * 0.74 - 1; y += 7) {
      if (Math.abs(y - (ay + 2)) < 4) continue;
      g.art.palms.push({ x: ax - 4, y, h: 7 });
      g.art.palms.push({ x: ax + 4, y, h: 7 });
      g.take(ax - 5, y - 1, ax - 3, y + 1);
      g.take(ax + 3, y - 1, ax + 5, y + 1);
    }
    // Monuments: obelisks either side of the square.
    for (const sx of [-1, 1]) {
      const mx = ax + sx * 8;
      const my = ay + 2;
      g.take(mx - 1, my - 1, mx + 2, my + 1);
      g.post.push(() => {
        g.r.rect(mx, my - 7, 2, 7, g.P[WL], K.Wall);
        g.r.set(mx + 1, my - 6, g.P[WM], K.Wall);
        g.r.rect(mx + 1, my - 5, 1, 5, g.P[WM], K.Wall);
        g.r.set(mx, my - 8, g.P[TRIM], K.Detail);
        g.r.set(mx + 1, my - 8, g.P[TRIM], K.Detail);
        g.r.rect(mx - 1, my, 4, 1, g.P[WD], K.Wall);
      });
    }
  }
  // The square (with flagpole) and the oasis pool.
  g.plaza(ax, ay + 2, 3 + Math.floor(tier / 2));
  if (tier < 5) g.flag(ax + 4, ay + 2, 6 + tier, true);
  else g.flag(ax, ay + 5, 10, true);
  if (tier < 5) {
    g.pool(ax, oy - 1, 2.5 + tier * 0.7, 1.3 + tier * 0.3);
    if (tier >= 3) g.art.bunting.push({ x0: ax - 7, y0: ay - 7, x1: ax + 7, y1: ay - 7 });
  }
  if (tier < 5) {
    const pr = 3 + tier * 0.8;
    const palms = 2 + Math.floor(tier / 2);
    for (let k = 0; k < palms; k++) {
      const a = (k / palms) * Math.PI * 2 + 0.5;
      const x = Math.round(ax + Math.cos(a) * (pr + 2));
      const y = Math.round(oy + Math.sin(a) * (pr + 1) * 0.6);
      g.art.palms.push({ x, y, h: 6 + ((k * 5) % 3) });
      g.take(x - 1, y - 1, x + 1, y + 1);
    }
  }
  // Radial streets from the square; a ring road from tier 3.
  const spokes = tier >= 4 ? 6 : 4;
  for (let k = 0; k < spokes; k++) {
    const a = (k / spokes) * Math.PI * 2 + Math.PI / spokes;
    g.road(ax + Math.cos(a) * 4, ay + 2 + Math.sin(a) * 3, ax + Math.cos(a) * R, ay + Math.sin(a) * R * 0.74, 2);
  }
  if (tier >= 3) {
    const rr = R * 0.66;
    let px = ax + rr;
    let py = ay;
    for (let k = 1; k <= 32; k++) {
      const a = (k / 32) * Math.PI * 2;
      const nx = ax + Math.cos(a) * rr;
      const ny = ay + Math.sin(a) * rr * 0.74;
      g.road(px, py, nx, ny, 1);
      px = nx;
      py = ny;
    }
  }
  g.placeSpecials();
  // Tier 1: a loose ring of tents. Later: blocks, with a fringe of tents (caravanserai) outside.
  g.fillHouses(HOUSES[tier], tier <= 2 ? 1.3 : 1.05);
  if (tier >= 2 && tier <= 4) {
    for (let k = 0; k < tier + 1; k++) {
      const a = (k / (tier + 1)) * Math.PI * 2 + 0.2;
      const x = ax + Math.cos(a) * (R + 3);
      const y = ay + Math.sin(a) * (R + 2) * 0.74;
      g.place({ w: 5, d: 2, h: 3, roof: "tent", ramp: 0, mirror: false, district: "residential" }, x, y, false, 1.3);
    }
  }
  // Caravan yard with camels and horses (drawn live).
  const cx = Math.round(ax + R + 4);
  const cy = Math.round(ay + R * 0.35);
  g.art.beasts.push({ x: cx, y: cy, key: "camel" });
  if (tier >= 2) g.art.beasts.push({ x: cx + 7, y: cy + 3, key: tier >= 3 ? "horse" : "camel" });
  if (tier >= 4) g.art.beasts.push({ x: cx - 1, y: cy + 7, key: "camel" });
  // Lamps on the spokes.
  if (tier >= 3)
    for (let k = 0; k < spokes; k++) {
      const a = (k / spokes) * Math.PI * 2 + Math.PI / spokes;
      g.lamp(ax + Math.cos(a) * R * 0.5 + 2, ay + Math.sin(a) * R * 0.37 - 1);
    }
  // Irrigated fields and date palms at the edge.
  if (tier >= 2) g.field(ax - R - 10, ay + 3, 7, 5);
  if (tier >= 4) g.field(ax + R + 2, ay - 9, 7, 5);
  for (let k = 0; k < tier - 1; k++) {
    const a = rnd() * Math.PI * 2;
    g.art.palms.push({ x: Math.round(ax + Math.cos(a) * (R + 4)), y: Math.round(ay + Math.sin(a) * (R + 3) * 0.74), h: 6 });
  }
  if (!g.art.avenue) g.art.avenue = { x0: ax - R * 0.7, y0: ay + 2, x1: ax + R * 0.7, y1: ay + 2 };
}

function layoutAshborn(g: Gen) {
  const { ax, ay, R, tier, rnd } = g;
  // Cracked dark ground with glowing vents.
  g.ground(0.8, GD);
  for (let k = 0; k < 2 + tier; k++) {
    const x = Math.round(ax + (rnd() - 0.5) * R * 1.4);
    const y = Math.round(ay + 2 + (rnd() - 0.5) * R * 0.6);
    g.post.push(() => {
      g.r.set(x - 1, y, S.fire[0], K.Detail);
      g.r.set(x, y, S.fire[1], K.Detail);
      g.r.set(x + 1, y, S.fire[0], K.Detail);
    });
    g.art.lights.push({ x, y, c: "#ff7a2a", r: 3 });
    g.art.smoke.push({ x, y: y - 1 });
  }
  // Narrow alleys.
  g.road(ax - R, ay + 3, ax + R, ay + 3, 1);
  if (tier >= 3) g.road(ax - Math.round(R * 0.5), ay - 6, ax - Math.round(R * 0.5), ay + 8, 1);
  g.take(ax - 3, ay - 2, ax + 3, ay + 2);
  g.placeSpecials();
  g.fillHouses(HOUSES[tier], 0.8);
  // The obsidian spire: the tallest thing in the city.
  const sh = 20 + tier * 5;
  g.post.push(() => {
    for (let y = 0; y < sh; y++) {
      const half = y < sh * 0.5 ? 2 : y < sh * 0.85 ? 1 : 0;
      for (let x = -half; x <= half; x++) g.r.set(ax + x, ay - y, x === 0 && y % 5 === 2 ? g.P[RL] : x < 0 ? g.P[WM] : x > 0 ? g.P[WIN] : g.P[RD], K.Wall);
    }
    if (g.lod) return;
    g.r.set(ax, ay - sh, S.fire[1], K.Detail);
    g.r.set(ax, ay - sh - 1, S.fire[0], K.Detail);
  });
  if (!g.lod) g.art.lights.push({ x: ax, y: ay - sh, c: "#ff5a1f", r: 5 });
  g.flag(ax + 4, ay + 1, 8, true);
  g.art.avenue = { x0: ax - R, y0: ay + 3, x1: ax + R, y1: ay + 3 };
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
  for (let k = 0; k < 30 && !g.blds.length; k++) g.house(18, 38, ["residential", "craft", "market", "temple"][seed % 4], 3);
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
