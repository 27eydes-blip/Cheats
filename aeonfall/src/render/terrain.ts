import { Feature, Ground, SEA_LEVEL } from "../sim/constants";
import { Cover } from "../sim/seasons";
import { hash2 } from "../sim/rng";
import { GROUND_RGB, type RGB, hex, u32 } from "./palette";

export const TILE_PX = 4;
export const CHUNK_TILES = 32;
export const CHUNK_PX = CHUNK_TILES * TILE_PX;

/** Sea ramp, shallow → abyss (dithered between neighbours by depth). */
const SEA: readonly number[] = ["#4c97d2", "#3d84c2", "#2f6aaa", "#244f8c", "#1c3a71", "#172e5f"].map((c) => {
  const [r, g, b] = hex(c);
  return u32(r, g, b);
});
const FOAM = u32(214, 236, 246);
const LAKE: readonly number[] = ["#4c97d2", "#3d84c2", "#3577b6"].map((c) => {
  const [r, g, b] = hex(c);
  return u32(r, g, b);
});
const BEACH = GROUND_RGB[Ground.Sand];

/** 4×4 ordered-dither thresholds in (0, 1). */
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + 0.5) / 16);
export const bayer = (tx: number, ty: number) => BAYER[((ty & 3) << 2) | (tx & 3)];
const smooth = (t: number) => t * t * (3 - 2 * t);

type Mask = readonly string[];
const M_TREE: Mask = [".HH.", "HXXD", "XXDD", ".T.."];
const M_PINE: Mask = [".H..", ".XD.", "HXDD", ".T.."];
const M_ACACIA: Mask = ["HHXD", ".XD.", ".T..", ".T.."];
const M_BUSH: Mask = ["....", ".HX.", ".XD.", "...."];
const M_ROCK: Mask = ["....", ".HX.", ".XD.", "...."];
const M_CACTUS: Mask = [".H..", "HX.X", ".XD.", ".X.."];
const M_REEDS: Mask = ["....", "H.X.", "XX..", "...."];
const M_BARE: Mask = ["T.T.", ".T.T", ".TT.", ".T.."];

const ROAD = u32(176, 140, 92);
const ROAD2 = u32(166, 130, 84);
const ROAD_DK = u32(128, 98, 62);
const ROAD_SNOW = u32(200, 190, 176);
const ROAD_BRIDGE = u32(150, 104, 58);
const ROAD_BRIDGE_DK = u32(96, 64, 36);
const ICE_RGB = GROUND_RGB[Ground.Ice];
const STRAW = hex("#c9b46a");
const FLOOD = hex("#4f8ccc");

interface FeatureColors { main: RGB; hi: RGB; trunk: RGB; dark?: RGB }
const C_TREE: Record<string, FeatureColors> = {
  green: { main: hex("#3d7a39"), hi: hex("#559146"), trunk: hex("#5a4030"), dark: hex("#2e6131") },
  jungle: { main: hex("#25693a"), hi: hex("#357d44"), trunk: hex("#4a3524"), dark: hex("#1b5530") },
  amber: { main: hex("#c0783a"), hi: hex("#d8964a"), trunk: hex("#5a4030"), dark: hex("#985c2e") },
  crimson: { main: hex("#ad4a36"), hi: hex("#c86446"), trunk: hex("#5a4030"), dark: hex("#86372c") },
  gold: { main: hex("#c89a3a"), hi: hex("#deb452"), trunk: hex("#5a4030"), dark: hex("#a07a30") },
  pine: { main: hex("#2e5e4c"), hi: hex("#3f725a"), trunk: hex("#3e3024"), dark: hex("#234c3e") },
  snowpine: { main: hex("#33604f"), hi: hex("#eef4fa"), trunk: hex("#3e3024"), dark: hex("#264c40") },
  mire: { main: hex("#5e4a7a"), hi: hex("#78608f"), trunk: hex("#3a2c40"), dark: hex("#4a3a62") },
  acacia: { main: hex("#7a8636"), hi: hex("#96a04a"), trunk: hex("#5a4030"), dark: hex("#5f6a2c") },
};
const C_ROCK: FeatureColors = { main: hex("#7f7884"), hi: hex("#a29ca8"), trunk: hex("#000000"), dark: hex("#5c5662") };
const C_ORE: FeatureColors = { main: hex("#6f6976"), hi: hex("#e8c25a"), trunk: hex("#000000"), dark: hex("#4fb8cc") };
const C_BUSH: FeatureColors = { main: hex("#4d8a3e"), hi: hex("#62a04c"), trunk: hex("#000000"), dark: hex("#3d7434") };
const C_CACTUS: FeatureColors = { main: hex("#4a8a4e"), hi: hex("#66a466"), trunk: hex("#000000"), dark: hex("#386e3c") };
const C_REEDS: FeatureColors = { main: hex("#8a9a4e"), hi: hex("#a8b466"), trunk: hex("#000000"), dark: hex("#6e7c3e") };
const SNOW_HI = hex("#f2f6fb");
const C_BARE: FeatureColors = { main: hex("#6a4e36"), hi: hex("#82664a"), trunk: hex("#5a4030"), dark: hex("#56402c") };
const FLOWER_COLORS = [hex("#f0ece0"), hex("#eec85a"), hex("#d888c8"), hex("#de6a5e"), hex("#a0c8f0")];

const AUTUMN_TREES: readonly FeatureColors[] = [C_TREE.amber, C_TREE.crimson, C_TREE.gold];
/** Scratch lists of tree anchors near the tile being painted. */
const TREE_AX = new Int32Array(25);
const TREE_AY = new Int32Array(25);
const TREE_NONE = 0;
const TREE_SHADOW = 1;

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
  ) {
    this.anchors = new Int8Array(w * h).fill(-1);
    this.water = new Int8Array(w * h).fill(-1);
  }

  /** Cached treeAnchor per tile (-1 = not yet known); see invalidate. */
  private readonly anchors: Int8Array;
  /** Cached waterClass per tile (-1 = not yet known); it reads the tile and its neighbours. */
  private readonly water: Int8Array;

  /** A tile's layers changed: forget cached tree anchors around it (they read the 3×3 block). */
  invalidate(x: number, y: number) {
    for (let yy = Math.max(0, y - 1); yy <= Math.min(this.h - 1, y + 1); yy++)
      for (let xx = Math.max(0, x - 1); xx <= Math.min(this.w - 1, x + 1); xx++) {
        this.anchors[yy * this.w + xx] = -1;
        this.water[yy * this.w + xx] = -1;
      }
  }

  /**
   * The tiles whose pixels a change on tile (x, y) can alter, as [x0, y0, x1, y1] (inclusive).
   * - Ground, cover, roads and features: the 3×3 block (biome borders blend by sampling the
   *   neighbouring tiles, and coasts and shading read them too).
   * - Height and rivers: two tiles out (a neighbour's hill light reads the heights around it;
   *   a river joins diagonal steps through the tiles beside it).
   * - A whole tree reaches two tiles aside, three up and one down (its anchor sits below).
   * Call before writing the new values, with `tree` true if the tile holds a tree before or after.
   */
  touched(x: number, y: number, tree: boolean, far = false): [number, number, number, number] {
    const ex = far ? 2 : 1;
    const ax = tree ? Math.max(3, ex) : ex;
    const up = tree ? Math.max(4, ex) : ex;
    const down = tree ? Math.max(2, ex) : ex;
    return [Math.max(0, x - ax), Math.max(0, y - up), Math.min(this.w - 1, x + ax), Math.min(this.h - 1, y + down)];
  }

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

  /** Water for shoreline purposes: sea, ice, lakes and wide rivers (out of map = sea). */
  waterClass(x: number, y: number): boolean {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return true;
    const i = y * this.w + x;
    const c = this.water[i];
    if (c >= 0) return c === 1;
    const g = this.ground[i];
    const v = g <= Ground.Shallow || g === Ground.Ice || this.river[i] >= 2 || this.riverBridge(x, y);
    this.water[i] = v ? 1 : 0;
    return v;
  }

  private wide(x: number, y: number): boolean {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return false;
    return this.river[y * this.w + x] >= 2;
  }

  /**
   * Drainage is 8-connected, so a wide river can step diagonally between two tiles that only
   * touch at a corner; drawn as is, that reads as a string of beads. One corner tile of each
   * such step is drawn as water to join them.
   */
  riverBridge(x: number, y: number): boolean {
    if (!this.wide(x, y + 1)) return false;
    if (this.wide(x - 1, y) && !this.wide(x - 1, y + 1)) return true;
    return this.wide(x + 1, y) && !this.wide(x + 1, y + 1);
  }

  /** Inland river water (wide river or a bridge between steps), drawn in lake colours. */
  private inlandRiver(x: number, y: number): boolean {
    const i = y * this.w + x;
    return this.ground[i] > Ground.Shallow && (this.river[i] >= 2 || this.riverBridge(x, y));
  }

  /** Hill light for a tile: light comes from the north-west. */
  private tileShade(x: number, y: number): number {
    const { w, h, height, ground } = this;
    const xc = Math.min(w - 1, Math.max(0, x));
    const yc = Math.min(h - 1, Math.max(0, y));
    const i = yc * w + xc;
    const hg = height[i];
    const hl = xc > 0 ? height[i - 1] : hg;
    const hu = yc > 0 ? height[i - w] : hg;
    const hr = xc < w - 1 ? height[i + 1] : hg;
    const hd = yc < h - 1 ? height[i + w] : hg;
    const g = ground[i];
    const k = g === Ground.Mountain || g === Ground.Peak || g === Ground.Hills ? 14 : 8;
    return Math.max(-1.2, Math.min(1.2, (hl + hu - hr - hd) * k));
  }

  /** Smooth value noise over logical pixels (soft tone patches, no speckle). */
  private vnoise(tx: number, ty: number): number {
    const S = 14;
    const gx = Math.floor(tx / S);
    const gy = Math.floor(ty / S);
    const fx = smooth(tx / S - gx);
    const fy = smooth(ty / S - gy);
    const sd = this.seed ^ 0x6e01;
    const a = hash2(gx, gy, sd);
    const b = hash2(gx + 1, gy, sd);
    const c = hash2(gx, gy + 1, sd);
    const d = hash2(gx + 1, gy + 1, sd);
    return (a + (b - a) * fx) * (1 - fy) + (c + (d - c) * fx) * fy - 0.5;
  }

  /**
   * Sub-tile sample for logical pixel (px, py) of tile (x, y): the four nearest tile centres and
   * their bilinear weights. Shorelines and biome edges are cut at pixel resolution from these, so
   * coasts curve instead of stepping in 4-px blocks.
   */
  private corners(x: number, y: number, px: number, py: number, out: Float64Array) {
    const u = (px + 0.5) / TILE_PX - 0.5;
    const v = (py + 0.5) / TILE_PX - 0.5;
    const x0 = u < 0 ? x - 1 : x;
    const y0 = v < 0 ? y - 1 : y;
    const a = u < 0 ? u + 1 : u;
    const b = v < 0 ? v + 1 : v;
    out[0] = x0; out[1] = y0; out[2] = a; out[3] = b;
  }

  /** Land weight (0 = open water, 1 = solid land) at a logical pixel. */
  landWeight(x: number, y: number, px: number, py: number): number {
    const c = this.cw4;
    this.corners(x, y, px, py, c);
    const x0 = c[0], y0 = c[1], a = c[2], b = c[3];
    const l00 = this.waterClass(x0, y0) ? 0 : 1;
    const l10 = this.waterClass(x0 + 1, y0) ? 0 : 1;
    const l01 = this.waterClass(x0, y0 + 1) ? 0 : 1;
    const l11 = this.waterClass(x0 + 1, y0 + 1) ? 0 : 1;
    return (l00 * (1 - a) + l10 * a) * (1 - b) + (l01 * (1 - a) + l11 * a) * b;
  }
  private readonly cw4 = new Float64Array(4);

  /** Paint one tile into `buf` (row stride `stride` px) at pixel offset (ox, oy). */
  paintTile(buf: Uint32Array, stride: number, ox: number, oy: number, x: number, y: number): void {
    const { w, ground, feature, river, cover, height } = this;
    const i = y * w + x;
    const selfWater = this.waterClass(x, y);
    // Uniform neighbourhood: no shoreline crosses this tile.
    let uniform = true;
    for (let dy = -1; dy <= 1 && uniform; dy++) for (let dx = -1; dx <= 1; dx++) if (this.waterClass(x + dx, y + dy) !== selfWater) { uniform = false; break; }
    const c = this.cw4;
    const sh = [this.tileShade(x - 1, y - 1), this.tileShade(x, y - 1), this.tileShade(x + 1, y - 1), this.tileShade(x - 1, y), this.tileShade(x, y), this.tileShade(x + 1, y), this.tileShade(x - 1, y + 1), this.tileShade(x, y + 1), this.tileShade(x + 1, y + 1)];
    const wts = [0, 0, 0, 0];
    const cx = [0, 0, 0, 0];
    const cy = [0, 0, 0, 0];
    for (let py = 0; py < TILE_PX; py++) {
      for (let px = 0; px < TILE_PX; px++) {
        const tx = x * TILE_PX + px;
        const ty = y * TILE_PX + py;
        const th = bayer(tx, ty);
        this.corners(x, y, px, py, c);
        const x0 = c[0], y0 = c[1], a = c[2], b = c[3];
        cx[0] = x0; cy[0] = y0; wts[0] = (1 - a) * (1 - b);
        cx[1] = x0 + 1; cy[1] = y0; wts[1] = a * (1 - b);
        cx[2] = x0; cy[2] = y0 + 1; wts[2] = (1 - a) * b;
        cx[3] = x0 + 1; cy[3] = y0 + 1; wts[3] = a * b;
        let L = 0;
        for (let k = 0; k < 4; k++) if (!this.waterClass(cx[k], cy[k])) L += wts[k];
        const land = uniform ? !selfWater : L >= 0.5;
        // Pick the source tile among the corners of the same class, dithered by weight: biome
        // borders blend over a couple of pixels instead of a hard tile edge.
        let tot = 0;
        for (let k = 0; k < 4; k++) if (this.waterClass(cx[k], cy[k]) !== land) tot += wts[k];
        let pick = -1;
        let acc = 0;
        for (let k = 0; k < 4; k++) {
          if (this.waterClass(cx[k], cy[k]) === land) continue;
          acc += wts[k] / tot;
          if (th <= acc) { pick = k; break; }
        }
        let sx = x, sy = y;
        if (pick >= 0) {
          sx = Math.min(this.w - 1, Math.max(0, cx[pick]));
          sy = Math.min(this.h - 1, Math.max(0, cy[pick]));
          if (this.waterClass(sx, sy) === land) { sx = x; sy = y; }
        }
        const si = sy * w + sx;
        let col: number;
        if (land) {
          // Shading: bilinear hill light + soft patches, quantised to three tones by dither.
          const gx = px < 2 ? 0 : 1;
          const gy = py < 2 ? 0 : 1;
          const s00 = sh[gy * 3 + gx], s10 = sh[gy * 3 + gx + 1], s01 = sh[(gy + 1) * 3 + gx], s11 = sh[(gy + 1) * 3 + gx + 1];
          const s = (s00 * (1 - a) + s10 * a) * (1 - b) + (s01 * (1 - a) + s11 * a) * b;
          const t = s + this.vnoise(tx, ty) * 1.1 + (th - 0.5) * 0.7;
          const tone = t > 0.42 ? 1 : t < -0.42 ? 2 : 0;
          const cv = cover[si];
          let g = cv === Cover.Snow ? Ground.Snow : ground[si];
          if (g <= Ground.Shallow || g === Ground.Ice) g = Ground.Sand;
          let rgb = GROUND_RGB[g][tone];
          // A sand rim where land meets water (not on snow, rock or lava).
          if (!uniform && L < 0.68 && g !== Ground.Snow && g !== Ground.Peak && g !== Ground.Mountain && g !== Ground.Lava && g !== Ground.Obsidian && g !== Ground.Ash)
            rgb = BEACH[L < 0.58 ? 1 : 0];
          let r = rgb[0], gg = rgb[1], bb = rgb[2];
          if (cv === Cover.Dry) {
            r += (STRAW[0] - r) * 0.45; gg += (STRAW[1] - gg) * 0.45; bb += (STRAW[2] - bb) * 0.45;
          } else if (cv === Cover.Flood && th < 0.55) {
            r = FLOOD[0]; gg = FLOOD[1]; bb = FLOOD[2];
          }
          col = u32(r | 0, gg | 0, bb | 0);
        } else {
          const g = ground[si];
          const iced = g === Ground.Ice || cover[si] === Cover.Ice;
          if (iced) {
            const ic = GROUND_RGB[Ground.Ice][th < 0.2 ? 2 : th > 0.85 ? 1 : 0];
            col = u32(ic[0], ic[1], ic[2]);
          } else if (this.inlandRiver(sx, sy)) {
            col = LAKE[!uniform && L > 0.25 ? 0 : th < 0.3 ? 2 : 1];
          } else {
            const depth = Math.min(1, Math.max(0, (SEA_LEVEL - height[si]) / 0.32));
            const d = Math.sqrt(depth) * 4.6 + (th - 0.5) * 0.9;
            col = SEA[Math.max(0, Math.min(5, Math.round(d)))];
          }
          // Foam: one clean line hugging the coast, then a lighter shallow band.
          if (!uniform && !iced) {
            if (L >= 0.38) col = FOAM;
            else if (L >= 0.22) col = this.inlandRiver(sx, sy) ? LAKE[0] : SEA[0];
          }
        }
        buf[(oy + py) * stride + ox + px] = col;
      }
    }
    if (selfWater) return;
    const g = ground[i];
    const cv = cover[i];
    const r = river[i];
    const rd = this.road[i];
    if (r === 1) this.paintStream(buf, stride, ox, oy, x, y, cv === Cover.Ice);
    if (rd) {
      this.paintRoad(buf, stride, ox, oy, x, y, r >= 1, cv === Cover.Snow);
      this.paintTrees(buf, stride, ox, oy, x, y);
      return;
    }
    const f = feature[i];
    // Features stay off tiles the coastline cuts into (trees are drawn whole by paintTrees).
    if (f !== Feature.None && f !== Feature.Tree && r === 0 && uniform) this.paintFeature(buf, stride, ox, oy, x, y, f, cv === Cover.Snow ? Ground.Snow : g, cv);
    this.paintTrees(buf, stride, ox, oy, x, y);
  }

  private treeTile(x: number, y: number): boolean {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return false;
    const i = y * this.w + x;
    return this.feature[i] === Feature.Tree && this.river[i] === 0 && this.road[i] === 0 && !this.waterClass(x, y);
  }

  /**
   * Does a whole tree stand on tile (x, y)? About a third of forest tiles anchor one (so the
   * 9–13 px canopies close up into a wood), and a tree tile with no anchoring neighbour always does.
   */
  private treeAnchor(x: number, y: number): boolean {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return false;
    const i = y * this.w + x;
    let a = this.anchors[i];
    if (a < 0) a = this.anchors[i] = this.findAnchor(x, y) ? 1 : 0;
    return a === 1;
  }

  private findAnchor(x: number, y: number): boolean {
    if (!this.treeTile(x, y)) return false;
    const pick = (xx: number, yy: number) => hash2(xx, yy, this.seed ^ 0x7ee5) < 0.3;
    if (pick(x, y)) return true;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if ((dx || dy) && this.treeTile(x + dx, y + dy) && pick(x + dx, y + dy)) return false;
    return true;
  }

  /**
   * Paint the parts of whole trees (10–16 px tall) that fall on tile (x, y): trees are anchored on
   * tiles up to two to the side and three below, and the front-most (southern) one wins.
   */
  private paintTrees(buf: Uint32Array, stride: number, ox: number, oy: number, x: number, y: number) {
    let n = 0;
    const ax = TREE_AX;
    const ay = TREE_AY;
    for (let dy = 3; dy >= 0; dy--)
      for (let dx = -2; dx <= 2; dx++) {
        if (!this.treeAnchor(x + dx, y + dy)) continue;
        ax[n] = x + dx;
        ay[n] = y + dy;
        n++;
      }
    if (!n) return;
    for (let py = 0; py < TILE_PX; py++)
      for (let px = 0; px < TILE_PX; px++) {
        const wx = x * TILE_PX + px;
        const wy = y * TILE_PX + py;
        // Anchors are listed south first: the first that covers the pixel is in front.
        for (let k = 0; k < n; k++) {
          const c = this.treePixel(ax[k], ay[k], wx, wy);
          if (c === TREE_NONE) continue;
          if (c === TREE_SHADOW) {
            const o = (oy + py) * stride + ox + px;
            const v = buf[o];
            buf[o] = u32(((v & 255) * 0.72) | 0, (((v >> 8) & 255) * 0.72) | 0, (((v >> 16) & 255) * 0.72) | 0);
          } else buf[(oy + py) * stride + ox + px] = c;
          break;
        }
      }
  }

  /** Colour of the tree anchored on tile (tx, ty) at world pixel (wx, wy), or TREE_NONE / TREE_SHADOW. */
  private treePixel(tx: number, ty: number, wx: number, wy: number): number {
    const i = ty * this.w + tx;
    const r = hash2(tx, ty, this.seed ^ 0x77);
    const g = this.ground[i];
    const cv = this.cover[i];
    const bx = tx * TILE_PX + 1 + ((r * 31) | 0) % 2;
    const by = ty * TILE_PX + 3;
    const s = 4 + (((r * 977) | 0) % 3); // canopy radius 4–6 → 11–16 px tall
    const trunkH = s >= 6 ? 3 : 2;
    const ry = by - trunkH;
    const dxp = wx - bx;
    if (wy > by + 1 || wy < ry - 2 * s - 1 || dxp < -s - 1 || dxp > s + 2) return TREE_NONE;
    const bare = cv === Cover.Bare;
    const snowy = cv === Cover.Snow;
    const cols = bare ? C_BARE : cv === Cover.Autumn ? AUTUMN_TREES[(r * 3) | 0] : treeColors(g, r);
    const kind = bare ? 3 : g === Ground.Taiga || g === Ground.Snow || g === Ground.Tundra ? 1 : g === Ground.Savanna ? 2 : 0;
    // Shadow: a short band at the foot, cast to the right.
    if (wy === by + 1) return dxp >= -1 && dxp <= s ? TREE_SHADOW : TREE_NONE;
    const trunk = u32(cols.trunk[0], cols.trunk[1], cols.trunk[2]);
    // Trunk.
    if (wy > ry && wy <= by) return dxp === 0 || (s >= 6 && dxp === 1) ? trunk : wy === by && dxp === 1 ? TREE_SHADOW : TREE_NONE;
    const main = u32(cols.main[0], cols.main[1], cols.main[2]);
    const hi = u32(cols.hi[0], cols.hi[1], cols.hi[2]);
    const dark = cols.dark ? u32(cols.dark[0], cols.dark[1], cols.dark[2]) : main;
    const snow = u32(SNOW_HI[0], SNOW_HI[1], SNOW_HI[2]);
    const top = ry - 2 * s;
    const fy = wy - top; // 0 at the crown
    if (kind === 3) {
      // Bare branches.
      const yy = ry - wy;
      if (dxp === 0 && yy <= 2 * s - 2) return trunk;
      if (yy > 1 && Math.abs(dxp) === Math.floor((yy - 1) / 2) && Math.abs(dxp) <= s - 1 && (yy & 1)) return trunk;
      return TREE_NONE;
    }
    let inside: boolean;
    let l: number; // light: >0.5 lit, < -0.4 shade
    if (kind === 1) {
      // Pine: a stepped cone.
      const half = Math.floor(((fy + 1) * (s + 0.5)) / (2 * s + 1)) + (fy % 3 === 2 ? 1 : 0);
      inside = fy >= 0 && fy <= 2 * s && Math.abs(dxp) <= half;
      l = -dxp / (half + 1) - 0.2;
      if (inside && snowy && (fy % 3 === 0 || fy === 0) && dxp <= 0) return snow;
    } else if (kind === 2) {
      // Acacia: a flat, wide crown on a long trunk.
      const cy = top + s;
      inside = wy >= cy - 1 && wy <= cy + 1 && Math.abs(dxp) <= s + 1 - (wy === cy - 1 ? 1 : 0);
      if (!inside && dxp === 0 && wy > cy + 1) return trunk;
      l = wy === cy - 1 ? 0.8 : wy === cy + 1 ? -0.6 : -dxp / (s + 1);
    } else {
      // Broadleaf: a round, lumpy crown lit from the top-left.
      const cx = 0.5;
      const cy = top + s;
      const ndx = (dxp - cx) / (s + 0.6);
      const ndy = (wy - cy) / (s + 0.6);
      const d2 = ndx * ndx + ndy * ndy;
      const lump = ((wx * 5 + wy * 3) % 7 === 0 ? 0.12 : 0);
      inside = d2 <= 1 - lump;
      l = -ndx - ndy + ((wx * 5 + wy * 3) % 7 === 0 ? -0.6 : 0);
      if (inside && snowy && ndy < -0.35) return snow;
    }
    if (!inside) return TREE_NONE;
    return l > 0.55 ? hi : l > -0.45 ? main : dark;
  }

  /** Small streams: a 2-px channel that reaches toward connected water tiles. */
  private paintStream(buf: Uint32Array, stride: number, ox: number, oy: number, x: number, y: number, iced: boolean) {
    const set = (px: number, py: number) => {
      const th = bayer(x * 4 + px, y * 4 + py);
      buf[(oy + py) * stride + ox + px] = iced ? u32(ICE_RGB[0][0], ICE_RGB[0][1], ICE_RGB[0][2]) : LAKE[th < 0.25 ? 2 : 1];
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
        buf[(oy + 2) * stride + ox + 1] = u32(96, 160, 84);
        buf[(oy + 1) * stride + ox + 1] = u32(150, 196, 120);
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
        // A single bloom per tile, placed by hash: a soft sprinkle, not noise.
        if (c === Cover.Snow || c === Cover.Bare) return;
        const fc = FLOWER_COLORS[(r * FLOWER_COLORS.length) | 0];
        const px = 1 + (((r * 97) | 0) % 2);
        const py = 1 + (((r * 389) | 0) % 2);
        buf[(oy + py) * stride + ox + px] = u32(fc[0], fc[1], fc[2]);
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

const FOAM_A = u32(232, 246, 252, 235);
const GLINT = u32(214, 236, 250, 190);
const LAVA_HOT = u32(255, 226, 90, 255);
const LAVA_WARM = u32(255, 150, 40, 230);

/**
 * Paint one tile's animation frame `k` (0/1) into an RGBA buffer of transparent pixels.
 * Foam laps the shoreline (one pixel out, then one pixel further), glints twinkle, lava bubbles.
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
        if (r < 0.08) buf[(oy + py) * stride + ox + px] = LAVA_HOT;
        else if (r < 0.22) buf[(oy + py) * stride + ox + px] = LAVA_WARM;
      }
    return FX_LAVA;
  }
  const water = p.waterClass(x, y);
  const river = p.river[i];
  if (!water && !river) {
    // Land tiles on the coast still carry the outer foam band.
    let coast = false;
    for (let dy = -1; dy <= 1 && !coast; dy++) for (let dx = -1; dx <= 1; dx++) if (p.waterClass(x + dx, y + dy)) { coast = true; break; }
    if (!coast) return 0;
  }
  let any = false;
  let shore = false;
  for (let dy = -1; dy <= 1 && !shore; dy++) for (let dx = -1; dx <= 1; dx++) if (p.waterClass(x + dx, y + dy) !== water) { shore = true; break; }
  if (shore) {
    for (let py = 0; py < 4; py++)
      for (let px = 0; px < 4; px++) {
        const L = p.landWeight(x, y, px, py);
        // Frame 0: foam one pixel out from the beach. Frame 1: the wave pulls back.
        const band = k === 0 ? L >= 0.26 && L < 0.38 : L >= 0.14 && L < 0.26;
        if (band && bayer(x * 4 + px + k, y * 4 + py) < 0.75) {
          buf[(oy + py) * stride + ox + px] = FOAM_A;
          any = true;
        }
      }
    return any ? FX_WATER : 0;
  }
  if (!water) return 0;
  const r = hash2(x, y, seed);
  if (r < 0.035) {
    const px = ((r * 997) | 0) % 3;
    const py = ((r * 7919) | 0) % 4;
    buf[(oy + py) * stride + ox + px] = GLINT;
    if (r < 0.015) buf[(oy + py) * stride + ox + px + 1] = GLINT;
  }
  return FX_WATER;
}
