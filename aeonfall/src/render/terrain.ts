import { Feature, Ground, SEA_LEVEL } from "../sim/constants";
import { RIVER_LAKE } from "../sim/hydrology";
import { Cover } from "../sim/seasons";
import { hash2 } from "../sim/rng";
import { GROUND_RGB, type RGB, hex, u32 } from "./palette";

export const TILE_PX = 4;
export const CHUNK_TILES = 32;
export const CHUNK_PX = CHUNK_TILES * TILE_PX;

const WATER_SHALLOW = hex("#4fa8e0");
const WATER_DEEP = hex("#0e1d4e");
const FOAM = u32(214, 240, 255);
const FOAM2 = u32(150, 210, 245);

type Mask = readonly string[];
const M_TREE: Mask = [".XX.", "XHXX", "XXXX", ".T.."];
const M_PINE: Mask = [".X..", ".HX.", "XXXX", ".T.."];
const M_ACACIA: Mask = ["XHXX", ".XX.", ".T..", ".T.."];
const M_BUSH: Mask = ["....", ".HX.", "XXXX", "...."];
const M_ROCK: Mask = ["....", ".HX.", "XXXD", "...."];
const M_CACTUS: Mask = [".X..", "XX.X", ".XXX", ".X.."];
const M_REEDS: Mask = ["X..X", "X.X.", "XXX.", "...."];
const M_BARE: Mask = ["T.T.", ".T.T", ".TT.", ".T.."];

const ROAD = u32(176, 140, 92);
const ROAD2 = u32(166, 130, 84);
const ROAD_DK = u32(128, 98, 62);
const ROAD_SNOW = u32(200, 190, 176);
const ROAD_BRIDGE = u32(150, 104, 58);
const ROAD_BRIDGE_DK = u32(96, 64, 36);
const RIVER_RGB: readonly RGB[] = [hex("#3c8fd0"), hex("#4a9ad8"), hex("#3a88cc"), hex("#2f78bf"), hex("#3a82c6")];
const ICE_RGB = GROUND_RGB[Ground.Ice];
const STRAW = hex("#c9b46a");
const FLOOD = hex("#4f8ccc");

interface FeatureColors { main: RGB; hi: RGB; trunk: RGB; dark?: RGB }
const C_TREE: Record<string, FeatureColors> = {
  green: { main: hex("#2b7a2e"), hi: hex("#58b84a"), trunk: hex("#5a3a20") },
  jungle: { main: hex("#17602a"), hi: hex("#2f9a3e"), trunk: hex("#4a2f1a") },
  amber: { main: hex("#d0702a"), hi: hex("#f0a040"), trunk: hex("#5a3a20") },
  crimson: { main: hex("#b8402e"), hi: hex("#e06a40"), trunk: hex("#5a3a20") },
  gold: { main: hex("#d8a832"), hi: hex("#f4d060"), trunk: hex("#5a3a20") },
  pine: { main: hex("#1d5444"), hi: hex("#2f7a5e"), trunk: hex("#3a2a1a") },
  snowpine: { main: hex("#2a5a4a"), hi: hex("#f0f6ff"), trunk: hex("#3a2a1a") },
  mire: { main: hex("#6a3a9a"), hi: hex("#9a6ad0"), trunk: hex("#3a2440") },
  acacia: { main: hex("#7a8a2a"), hi: hex("#a8b440"), trunk: hex("#5a3a20") },
};
const C_ROCK: FeatureColors = { main: hex("#7a7480"), hi: hex("#aaa4b0"), trunk: hex("#000000"), dark: hex("#4a4450") };
const C_ORE: FeatureColors = { main: hex("#6a6470"), hi: hex("#f2c94c"), trunk: hex("#000000"), dark: hex("#5fd3e8") };
const C_BUSH: FeatureColors = { main: hex("#3a8a32"), hi: hex("#6cc446"), trunk: hex("#000000") };
const C_CACTUS: FeatureColors = { main: hex("#3f8a4a"), hi: hex("#6ab86a"), trunk: hex("#000000") };
const C_REEDS: FeatureColors = { main: hex("#8aa04a"), hi: hex("#b8c86a"), trunk: hex("#000000") };
const SNOW_HI = hex("#f6fbff");
const C_BARE: FeatureColors = { main: hex("#6a4a2e"), hi: hex("#8a6a48"), trunk: hex("#5a3a20") };
const FLOWER_COLORS = [hex("#f4f0e6"), hex("#f2c94c"), hex("#e07ad0"), hex("#e85a5a"), hex("#9ac8ff")];

const AUTUMN_TREES: readonly FeatureColors[] = [C_TREE.amber, C_TREE.crimson, C_TREE.gold];

function treeColors(g: number, h: number): FeatureColors {
  switch (g) {
    case Ground.Jungle: return C_TREE.jungle;
    case Ground.Autumn: return h < 0.4 ? C_TREE.amber : h < 0.7 ? C_TREE.crimson : C_TREE.gold;
    case Ground.Taiga: return C_TREE.pine;
    case Ground.Snow:
    case Ground.Tundra: return C_TREE.snowpine;
    case Ground.Swamp: return C_TREE.mire;
    case Ground.Savanna: return C_TREE.acacia;
    default: return C_TREE.green;
  }
}

function treeMask(g: number): Mask {
  switch (g) {
    case Ground.Taiga:
    case Ground.Snow:
    case Ground.Tundra: return M_PINE;
    case Ground.Savanna: return M_ACACIA;
    default: return M_TREE;
  }
}

const clamp255 = (v: number) => (v < 0 ? 0 : v > 255 ? 255 : v | 0);

/**
 * Paints tiles into chunk pixel buffers. Holds the main-thread mirror of tile layers that the
 * worker keeps current through diffs.
 */
export class TerrainPainter {
  constructor(
    readonly w: number,
    readonly h: number,
    readonly seed: number,
    readonly height: Float32Array,
    readonly ground: Uint8Array,
    readonly feature: Uint8Array,
    readonly river: Uint8Array,
    readonly cover: Uint8Array,
    readonly road: Uint8Array = new Uint8Array(w * h),
  ) {}

  private roadAt(x: number, y: number): boolean {
    return x >= 0 && y >= 0 && x < this.w && y < this.h && this.road[y * this.w + x] !== 0;
  }

  /** Dirt road (or plank bridge) linking to neighbouring road tiles. */
  private paintRoad(buf: Uint32Array, stride: number, ox: number, oy: number, x: number, y: number, bridge: boolean, snowy: boolean) {
    const n = hash2(x, y, this.seed ^ 0x40ad);
    const c0 = bridge ? ROAD_BRIDGE : snowy ? ROAD_SNOW : n < 0.5 ? ROAD : ROAD2;
    const c1 = bridge ? ROAD_BRIDGE_DK : ROAD_DK;
    const put = (px: number, py: number, c: number) => {
      buf[(oy + py) * stride + ox + px] = c;
    };
    put(1, 1, c0);
    put(2, 1, c0);
    put(1, 2, c0);
    put(2, 2, c1);
    let any = false;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if ((!dx && !dy) || !this.roadAt(x + dx, y + dy)) continue;
        // Diagonals only when no orthogonal link already covers the corner.
        if (dx && dy && (this.roadAt(x + dx, y) || this.roadAt(x, y + dy))) continue;
        any = true;
        const px = dx < 0 ? 0 : dx > 0 ? 3 : 1;
        const py = dy < 0 ? 0 : dy > 0 ? 3 : 1;
        put(px, py, c0);
        if (!dx) put(px + 1, py, c1);
        if (!dy) put(px, py + 1, c1);
      }
    }
    if (!any) put(1, 1, c1);
  }

  /** Sea / lake / river: anything that isn't shore for foam purposes. */
  isWaterAt(x: number, y: number): boolean {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return true;
    const i = y * this.w + x;
    return this.ground[i] <= Ground.Shallow || this.ground[i] === Ground.Ice || this.river[i] !== 0;
  }

  private riverAt(x: number, y: number): boolean {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return false;
    const i = y * this.w + x;
    return this.river[i] !== 0 || this.ground[i] <= Ground.Shallow;
  }

  /** Paint one tile into `buf` (row stride `stride` px) at pixel offset (ox, oy). */
  paintTile(buf: Uint32Array, stride: number, ox: number, oy: number, x: number, y: number): void {
    const { w, height, ground, feature, river, cover } = this;
    const i = y * w + x;
    const g = ground[i];
    const hgt = height[i];
    const c = cover[i];
    const r = river[i];
    if (g <= Ground.Shallow || g === Ground.Ice) {
      this.paintWater(buf, stride, ox, oy, x, y, c === Cover.Ice ? Ground.Ice : g, hgt);
      return;
    }
    this.paintLand(buf, stride, ox, oy, x, y, c === Cover.Snow ? Ground.Snow : g, c);
    const rd = this.road[i];
    if (r >= 2) {
      this.paintRiverFull(buf, stride, ox, oy, x, y, r, c === Cover.Ice);
      if (rd) this.paintRoad(buf, stride, ox, oy, x, y, true, false);
      return;
    }
    if (r === 1) this.paintStream(buf, stride, ox, oy, x, y, c === Cover.Ice);
    if (rd) {
      this.paintRoad(buf, stride, ox, oy, x, y, false, c === Cover.Snow);
      return;
    }
    const f = feature[i];
    if (f !== Feature.None && r === 0) this.paintFeature(buf, stride, ox, oy, x, y, f, g, c);
  }

  private paintLand(buf: Uint32Array, stride: number, ox: number, oy: number, x: number, y: number, g: number, c: number) {
    const { w, height, seed } = this;
    const i = y * w + x;
    const hgt = height[i];
    // Hill shading: light from the north-west.
    const hl = x > 0 ? height[i - 1] : hgt;
    const hu = y > 0 ? height[i - w] : hgt;
    const hr = x < w - 1 ? height[i + 1] : hgt;
    const hd = y < this.h - 1 ? height[i + w] : hgt;
    let shade = 1 + ((hl + hu) - (hr + hd)) * 4.5;
    shade = Math.max(0.72, Math.min(1.25, shade));
    const s = shade * (1 + Math.max(0, hgt - SEA_LEVEL) * 0.25);
    const cols = GROUND_RGB[g];
    const blend = c === Cover.Dry ? STRAW : c === Cover.Flood ? FLOOD : null;
    const k = c === Cover.Dry ? 0.5 : 0.8;
    for (let py = 0; py < 4; py++) {
      for (let px = 0; px < 4; px++) {
        const rr = hash2(x * 4 + px, y * 4 + py, seed);
        const col = rr < 0.14 ? cols[1] : rr > 0.86 ? cols[2] : cols[0];
        let cr = col[0];
        let cg = col[1];
        let cb = col[2];
        if (blend) {
          const kk = c === Cover.Flood && rr > 0.9 ? 0.45 : k;
          cr += (blend[0] - cr) * kk;
          cg += (blend[1] - cg) * kk;
          cb += (blend[2] - cb) * kk;
        }
        buf[(oy + py) * stride + ox + px] = u32(clamp255(cr * s), clamp255(cg * s), clamp255(cb * s));
      }
    }
  }

  private waterPixel(x: number, y: number, px: number, py: number, base: RGB, iced: boolean): number {
    const rr = hash2(x * 4 + px, y * 4 + py, this.seed ^ 0x51);
    if (iced) {
      const c = rr < 0.2 ? ICE_RGB[1] : rr > 0.85 ? ICE_RGB[2] : ICE_RGB[0];
      return u32(c[0], c[1], c[2]);
    }
    const d = (rr - 0.5) * 12;
    return u32(clamp255(base[0] + d), clamp255(base[1] + d), clamp255(base[2] + d * 1.2));
  }

  /** Wide rivers and lakes fill the whole tile. */
  private paintRiverFull(buf: Uint32Array, stride: number, ox: number, oy: number, x: number, y: number, r: number, iced: boolean) {
    const base = RIVER_RGB[r === RIVER_LAKE ? 4 : r];
    for (let py = 0; py < 4; py++)
      for (let px = 0; px < 4; px++) buf[(oy + py) * stride + ox + px] = this.waterPixel(x, y, px, py, base, iced);
  }

  /** Small streams: a 2-px channel that reaches toward connected water tiles. */
  private paintStream(buf: Uint32Array, stride: number, ox: number, oy: number, x: number, y: number, iced: boolean) {
    const base = RIVER_RGB[1];
    const set = (px: number, py: number) => {
      buf[(oy + py) * stride + ox + px] = this.waterPixel(x, y, px, py, base, iced);
    };
    for (let py = 1; py <= 2; py++) for (let px = 1; px <= 2; px++) set(px, py);
    const n = this.riverAt(x, y - 1);
    const sth = this.riverAt(x, y + 1);
    const wst = this.riverAt(x - 1, y);
    const est = this.riverAt(x + 1, y);
    if (n) { set(1, 0); set(2, 0); }
    if (sth) { set(1, 3); set(2, 3); }
    if (wst) { set(0, 1); set(0, 2); }
    if (est) { set(3, 1); set(3, 2); }
    // Diagonal links (drainage is 8-connected).
    if (!n && !wst && this.riverAt(x - 1, y - 1)) { set(0, 0); set(1, 0); set(0, 1); }
    if (!n && !est && this.riverAt(x + 1, y - 1)) { set(3, 0); set(2, 0); set(3, 1); }
    if (!sth && !wst && this.riverAt(x - 1, y + 1)) { set(0, 3); set(1, 3); set(0, 2); }
    if (!sth && !est && this.riverAt(x + 1, y + 1)) { set(3, 3); set(2, 3); set(3, 2); }
  }

  private paintWater(
    buf: Uint32Array, stride: number, ox: number, oy: number, x: number, y: number, g: number, hgt: number,
  ) {
    const { seed } = this;
    if (g === Ground.Ice) {
      const cols = GROUND_RGB[Ground.Ice];
      for (let py = 0; py < 4; py++)
        for (let px = 0; px < 4; px++) {
          const r = hash2(x * 4 + px, y * 4 + py, seed);
          const c = r < 0.2 ? cols[1] : r > 0.85 ? cols[2] : cols[0];
          buf[(oy + py) * stride + ox + px] = u32(c[0], c[1], c[2]);
        }
      return;
    }
    const depth = Math.min(1, Math.max(0, (SEA_LEVEL - hgt) / 0.32));
    const t = Math.sqrt(depth);
    const br = WATER_SHALLOW[0] + (WATER_DEEP[0] - WATER_SHALLOW[0]) * t;
    const bg = WATER_SHALLOW[1] + (WATER_DEEP[1] - WATER_SHALLOW[1]) * t;
    const bb = WATER_SHALLOW[2] + (WATER_DEEP[2] - WATER_SHALLOW[2]) * t;
    const landN = !this.isWaterAt(x, y - 1);
    const landS = !this.isWaterAt(x, y + 1);
    const landW = !this.isWaterAt(x - 1, y);
    const landE = !this.isWaterAt(x + 1, y);
    for (let py = 0; py < 4; py++) {
      for (let px = 0; px < 4; px++) {
        const r = hash2(x * 4 + px, y * 4 + py, seed ^ 0x5bd1);
        // Ordered dither between depth bands gives a soft pixel gradient.
        const d = (r - 0.5) * 10;
        let col = u32(clamp255(br + d), clamp255(bg + d), clamp255(bb + d * 1.2));
        if (r > 0.985 && depth < 0.7) col = u32(clamp255(br + 40), clamp255(bg + 45), clamp255(bb + 40));
        if ((landN && py === 0) || (landS && py === 3) || (landW && px === 0) || (landE && px === 3)) {
          col = r < 0.6 ? FOAM : FOAM2;
        } else if ((landN && py === 1) || (landS && py === 2) || (landW && px === 1) || (landE && px === 2)) {
          if (r < 0.3) col = FOAM2;
        }
        buf[(oy + py) * stride + ox + px] = col;
      }
    }
  }

  private paintFeature(
    buf: Uint32Array, stride: number, ox: number, oy: number, x: number, y: number, f: number, g: number, c: number,
  ) {
    const r = hash2(x, y, this.seed ^ 0x77);
    let mask: Mask;
    let cols: FeatureColors;
    switch (f) {
      case Feature.Tree:
        mask = c === Cover.Bare ? M_BARE : treeMask(g);
        cols = c === Cover.Bare ? C_BARE : c === Cover.Autumn ? AUTUMN_TREES[(r * 3) | 0] : treeColors(g, r);
        if (c === Cover.Snow) cols = { ...cols, hi: SNOW_HI };
        break;
      case Feature.Bush:
        mask = M_BUSH;
        cols = g === Ground.Swamp ? C_TREE.mire : C_BUSH;
        break;
      case Feature.Rock:
        mask = M_ROCK;
        cols = C_ROCK;
        break;
      case Feature.Ore:
        mask = M_ROCK;
        cols = C_ORE;
        break;
      case Feature.Cactus:
        mask = M_CACTUS;
        cols = C_CACTUS;
        break;
      case Feature.Reeds:
        mask = M_REEDS;
        cols = C_REEDS;
        break;
      case Feature.Herbs: {
        const leaf = u32(110, 200, 120);
        const bloom = u32(200, 240, 160);
        buf[(oy + 1) * stride + ox + 1] = leaf;
        buf[(oy + 2) * stride + ox + 1] = leaf;
        buf[(oy + 2) * stride + ox + 2] = u32(60, 150, 80);
        buf[(oy + 1) * stride + ox + 2] = bloom;
        return;
      }
      case Feature.Vent: {
        buf[(oy + 1) * stride + ox + 1] = u32(40, 32, 44);
        buf[(oy + 1) * stride + ox + 2] = u32(255, 120, 40);
        buf[(oy + 2) * stride + ox + 1] = u32(255, 210, 63);
        buf[(oy + 2) * stride + ox + 2] = u32(40, 32, 44);
        buf[oy * stride + ox + 2] = u32(150, 140, 150);
        return;
      }
      case Feature.Flowers: {
        const c = FLOWER_COLORS[(r * FLOWER_COLORS.length) | 0];
        const n = 2 + ((r * 97) | 0) % 2;
        for (let k = 0; k < n; k++) {
          const p = hash2(x * 7 + k, y * 13 - k, this.seed);
          const px = (p * 4) | 0;
          const py = ((p * 37) | 0) % 4;
          buf[(oy + py) * stride + ox + px] = u32(c[0], c[1], c[2]);
        }
        return;
      }
      default:
        return;
    }
    const main = u32(cols.main[0], cols.main[1], cols.main[2]);
    const hi = u32(cols.hi[0], cols.hi[1], cols.hi[2]);
    const trunk = u32(cols.trunk[0], cols.trunk[1], cols.trunk[2]);
    const dark = cols.dark ? u32(cols.dark[0], cols.dark[1], cols.dark[2]) : main;
    const flip = r > 0.5;
    const snowy = c === Cover.Snow;
    for (let py = 0; py < 4; py++) {
      const row = mask[py];
      for (let px = 0; px < 4; px++) {
        const ch = row[flip ? 3 - px : px];
        if (ch === ".") continue;
        // Snow settles on the top row of canopies and rocks.
        const top = snowy && py <= 1 && ch !== "T";
        buf[(oy + py) * stride + ox + px] = top && py === 0 ? hi : ch === "X" ? main : ch === "H" ? hi : ch === "T" ? trunk : dark;
      }
    }
  }
}

/** FX bits a chunk may need (decides whether to build animated layers for it). */
export const FX_WATER = 1;
export const FX_LAVA = 2;

const FOAM_A = u32(230, 246, 255, 235);
const FOAM_B = u32(190, 225, 250, 170);
const GLINT = u32(235, 245, 255, 200);
const GLINT_RIVER = u32(200, 235, 255, 170);
const LAVA_HOT = u32(255, 226, 90, 255);
const LAVA_WARM = u32(255, 150, 40, 230);

/**
 * Paint one tile's animation frame `k` (0/1) into an RGBA buffer of transparent pixels.
 * Frames are cross-faded by the renderer: foam laps the shore, glints twinkle, lava bubbles.
 */
export function paintFxTile(p: TerrainPainter, buf: Uint32Array, stride: number, ox: number, oy: number, x: number, y: number, k: number): number {
  const i = y * p.w + x;
  const g = p.ground[i];
  const c = p.cover[i];
  if (c === Cover.Ice || g === Ground.Ice) return 0;
  const seed = p.seed ^ (k ? 0x9e37 : 0x1234);
  if (g === Ground.Lava) {
    for (let py = 0; py < 4; py++)
      for (let px = 0; px < 4; px++) {
        const r = hash2(x * 4 + px, y * 4 + py, seed);
        if (r < 0.1) buf[(oy + py) * stride + ox + px] = LAVA_HOT;
        else if (r < 0.28) buf[(oy + py) * stride + ox + px] = LAVA_WARM;
      }
    return FX_LAVA;
  }
  const river = p.river[i];
  if (river && g > Ground.Shallow) {
    const r = hash2(x, y, seed);
    if (r < 0.22) buf[(oy + 1 + ((r * 20) | 0) % 2) * stride + ox + 1 + ((r * 50) | 0) % 2] = GLINT_RIVER;
    return FX_WATER;
  }
  if (g > Ground.Shallow) return 0;
  const landN = !p.isWaterAt(x, y - 1);
  const landS = !p.isWaterAt(x, y + 1);
  const landW = !p.isWaterAt(x - 1, y);
  const landE = !p.isWaterAt(x + 1, y);
  if (landN || landS || landW || landE) {
    // Frame 0: foam hugs the shore. Frame 1: the wave pulls back a pixel.
    const band = k === 0 ? 0 : 1;
    for (let py = 0; py < 4; py++)
      for (let px = 0; px < 4; px++) {
        const edge = (landN && py === band) || (landS && py === 3 - band) || (landW && px === band) || (landE && px === 3 - band);
        if (!edge) continue;
        const r = hash2(x * 4 + px, y * 4 + py, seed);
        if (r < 0.8) buf[(oy + py) * stride + ox + px] = r < 0.45 ? FOAM_A : FOAM_B;
      }
    return FX_WATER;
  }
  const r = hash2(x, y, seed);
  if (r < 0.05) {
    const px = ((r * 997) | 0) % 3;
    const py = ((r * 7919) | 0) % 4;
    buf[(oy + py) * stride + ox + px] = GLINT;
    buf[(oy + py) * stride + ox + px + 1] = GLINT;
  }
  return FX_WATER;
}
