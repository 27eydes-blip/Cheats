import { Feature, Ground, SEA_LEVEL } from "../sim/constants";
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
const FLOWER_COLORS = [hex("#f4f0e6"), hex("#f2c94c"), hex("#e07ad0"), hex("#e85a5a"), hex("#9ac8ff")];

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
  ) {}

  private isWaterAt(x: number, y: number): boolean {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return true;
    return this.ground[y * this.w + x] <= Ground.Shallow;
  }

  /** Paint one tile into `buf` (row stride `stride` px) at pixel offset (ox, oy). */
  paintTile(buf: Uint32Array, stride: number, ox: number, oy: number, x: number, y: number): void {
    const { w, height, ground, feature, seed } = this;
    const i = y * w + x;
    const g = ground[i];
    const hgt = height[i];
    if (g <= Ground.Shallow || g === Ground.Ice) {
      this.paintWater(buf, stride, ox, oy, x, y, g, hgt);
    } else {
      // Hill shading: light from the north-west.
      const hl = x > 0 ? height[i - 1] : hgt;
      const hu = y > 0 ? height[i - w] : hgt;
      const hr = x < w - 1 ? height[i + 1] : hgt;
      const hd = y < this.h - 1 ? height[i + w] : hgt;
      let shade = 1 + ((hl + hu) - (hr + hd)) * 4.5;
      shade = Math.max(0.72, Math.min(1.25, shade));
      const elev = 1 + Math.max(0, hgt - SEA_LEVEL) * 0.25;
      const cols = GROUND_RGB[g];
      for (let py = 0; py < 4; py++) {
        for (let px = 0; px < 4; px++) {
          const r = hash2(x * 4 + px, y * 4 + py, seed);
          const c = r < 0.14 ? cols[1] : r > 0.86 ? cols[2] : cols[0];
          const s = shade * elev;
          buf[(oy + py) * stride + ox + px] = u32(clamp255(c[0] * s), clamp255(c[1] * s), clamp255(c[2] * s));
        }
      }
    }
    const f = feature[i];
    if (f !== Feature.None) this.paintFeature(buf, stride, ox, oy, x, y, f, g);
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
    buf: Uint32Array, stride: number, ox: number, oy: number, x: number, y: number, f: number, g: number,
  ) {
    const r = hash2(x, y, this.seed ^ 0x77);
    let mask: Mask;
    let cols: FeatureColors;
    switch (f) {
      case Feature.Tree:
        mask = treeMask(g);
        cols = treeColors(g, r);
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
    for (let py = 0; py < 4; py++) {
      const row = mask[py];
      for (let px = 0; px < 4; px++) {
        const ch = row[flip ? 3 - px : px];
        if (ch === ".") continue;
        buf[(oy + py) * stride + ox + px] = ch === "X" ? main : ch === "H" ? hi : ch === "T" ? trunk : dark;
      }
    }
  }
}
