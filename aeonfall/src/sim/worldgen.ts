import { classify } from "./biome";
import { Feature, Ground, SEA_LEVEL } from "./constants";
import { fbm, ridged } from "./noise";
import { Hydrology, RIVER_LAKE, carveRivers, thermalErode } from "./hydrology";
import { Rng } from "./rng";
import { updateCoverRows } from "./seasons";
import { World } from "./world";

export type ProgressFn = (fraction: number, label: string) => void;

const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Deterministically generate a world from a seed. Same seed + size → identical arrays. */
export function generateWorld(size: number, seed: number, progress?: ProgressFn): World {
  const world = new World(size, size, seed);
  const rng = new Rng(seed);
  const sHeight = rng.nextU32();
  const sCont = rng.nextU32();
  const sRidge = rng.nextU32();
  const sMoist = rng.nextU32();
  const sTemp = rng.nextU32();
  const sForest = rng.nextU32();
  const { w, h, height, moisture, temp } = world;
  // Feature scale is tied to a 256-tile reference so bigger worlds get more (not bigger) islands.
  const scale = size / 256;

  for (let y = 0; y < h; y++) {
    if ((y & 31) === 0) progress?.((y / h) * 0.6, "Raising continents");
    for (let x = 0; x < w; x++) {
      const nx = (x / w) * 2 - 1;
      const ny = (y / h) * 2 - 1;
      const sq = Math.pow(Math.pow(Math.abs(nx), 4) + Math.pow(Math.abs(ny), 4), 0.25);
      const d = 0.6 * sq + 0.4 * Math.hypot(nx, ny);
      const fx = x / 256;
      const fy = y / 256;
      const base = fbm(fx * 4, fy * 4, sHeight, 6);
      const cont = fbm(fx * 1.4 / scale, fy * 1.4 / scale, sCont, 3);
      let e = 0.47 + 0.2 * base + 0.2 * cont - 0.5 * smoothstep(0.55, 1.05, d);
      const r = ridged(fx * 3, fy * 3, sRidge, 4);
      e += r * smoothstep(0.5, 0.66, e) * 0.3;
      const i = y * w + x;
      height[i] = Math.min(1, Math.max(0, e));
    }
  }

  raiseCornerIslands(world, sHeight);

  progress?.(0.65, "Stirring the winds");
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const fx = x / 256;
      const fy = y / 256;
      const above = Math.max(0, height[i] - SEA_LEVEL);
      const lat = y / (h - 1);
      temp[i] = clamp01(0.16 + 0.68 * lat + 0.34 * fbm(fx * 2.2, fy * 2.2, sTemp, 3) - above * 0.7);
      moisture[i] = clamp01(0.5 + 0.7 * fbm(fx * 3, fy * 3, sMoist, 4) - above * 0.2);
    }
  }

  progress?.(0.7, "Weathering the mountains");
  // Ground must be known before hydrology so the sea counts as a drainage sink.
  world.ground.set(classifyAll(world));
  thermalErode(world, 3);

  progress?.(0.76, "Carving rivers");
  const hydro = new Hydrology(world);
  hydro.update();
  carveRivers(world, 0.006);
  world.ground.set(classifyAll(world));
  hydro.update();
  // River valleys are wetter: greener banks, marshes at the mouths.
  for (let i = 0; i < world.n; i++) {
    const d = world.riverDist[i];
    if (d < 4) moisture[i] = clamp01(moisture[i] + (4 - d) * 0.05);
  }

  progress?.(0.85, "Painting biomes");
  world.ground.set(classifyAll(world));

  progress?.(0.9, "Planting the first forests");
  const fr = rng.fork("features");
  const { ground, feature } = world;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const grove = fbm((x / 256) * 9, (y / 256) * 9, sForest, 3);
      const f = rollFeature(ground[i], grove, moisture[i], fr);
      const r = world.river[i];
      // Nothing grows in a channel; reeds line the slow rivers and lake shores.
      feature[i] = r ? (r === RIVER_LAKE || f !== Feature.Reeds ? Feature.None : f) : f;
    }
  }
  progress?.(0.95, "Waking the fire vents");
  raiseVolcanoes(world, rng.fork("volcano"));
  updateCoverRows(world, 0, 0, h);
  world.clearDirty();
  progress?.(1, "World ready");
  return world;
}

/** Where the four corner islands stand: centres as a fraction of the world size, and their radius. */
export const CORNER_AT = 0.1;
export const CORNER_R = 0.055;

/** Centres of the four corner islands (tile coordinates), NW, NE, SW, SE. */
export function cornerIslands(w: number, h: number): { x: number; y: number; r: number }[] {
  const r = Math.max(6, Math.round(Math.min(w, h) * CORNER_R));
  const out: { x: number; y: number; r: number }[] = [];
  for (const fy of [CORNER_AT, 1 - CORNER_AT]) for (const fx of [CORNER_AT, 1 - CORNER_AT]) out.push({ x: Math.round(w * fx), y: Math.round(h * fy), r });
  return out;
}

/**
 * Every world has a lonely island in each corner, cut off from the mainland by open sea (the
 * home of the Xyl, who keep to themselves). A rounded hill of land with a ragged coast, and a
 * ring of deep water around it.
 */
function raiseCornerIslands(world: World, seed: number): void {
  const { w, h, height } = world;
  for (const c of cornerIslands(w, h)) {
    const ring = c.r * 1.9;
    const x0 = Math.max(0, Math.floor(c.x - ring));
    const x1 = Math.min(w - 1, Math.ceil(c.x + ring));
    const y0 = Math.max(0, Math.floor(c.y - ring));
    const y1 = Math.min(h - 1, Math.ceil(c.y + ring));
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const i = y * w + x;
        const n = fbm(x / 24, y / 24, seed ^ 0x5bd1, 3);
        const t = Math.hypot(x - c.x, y - c.y) / c.r + n * 0.35;
        if (t < 1) height[i] = Math.max(height[i], SEA_LEVEL + 0.03 + 0.13 * (1 - t * t));
        else if (t < 1.9) height[i] = Math.min(height[i], SEA_LEVEL - 0.04 - 0.08 * Math.min(1, (t - 1) * 1.5));
      }
    }
  }
}

/**
 * Volcanic hotspots: a magma vent ringed by obsidian inside an ashland with fire vents. Heights are
 * untouched, so rivers stay valid. Every world gets at least one (the Ashborn homeland).
 */
export function raiseVolcanoes(world: World, rng: Rng): { x: number; y: number }[] {
  const { w, h, height, ground, feature, river } = world;
  const count = Math.max(1, Math.round((world.n / 65536) * 1.5));
  const spots: { x: number; y: number }[] = [];
  const margin = 10;
  for (let v = 0; v < count; v++) {
    let best = -1;
    let bx = 0;
    let by = 0;
    for (let k = 0; k < 600; k++) {
      const x = margin + rng.int(w - margin * 2);
      const y = margin + rng.int(h - margin * 2);
      const i = y * w + x;
      if (height[i] < SEA_LEVEL + 0.06) continue;
      if (spots.some((s) => Math.hypot(s.x - x, s.y - y) < w / 3)) continue;
      // Prefer high, dry-ish ground away from the poles.
      const sc = height[i] + world.temp[i] * 0.3 - (river[i] ? 1 : 0);
      if (sc > best) {
        best = sc;
        bx = x;
        by = y;
      }
    }
    if (best < 0) continue;
    spots.push({ x: bx, y: by });
    const R = 7 + rng.int(4);
    const seed = rng.nextU32();
    for (let y = by - R - 2; y <= by + R + 2; y++) {
      for (let x = bx - R - 2; x <= bx + R + 2; x++) {
        if (x < 0 || y < 0 || x >= w || y >= h) continue;
        const i = y * w + x;
        if (ground[i] <= Ground.Shallow || river[i] === RIVER_LAKE) continue;
        const d = Math.hypot(x - bx, y - by);
        const edge = R * (0.75 + 0.5 * fbm(x * 0.15, y * 0.15, seed, 2));
        if (d < 1.6) {
          ground[i] = Ground.Lava;
          feature[i] = Feature.None;
          river[i] = 0;
        } else if (d < 2.8) {
          ground[i] = Ground.Obsidian;
          feature[i] = Feature.None;
        } else if (d < edge) {
          ground[i] = Ground.Ash;
          const p = rng.next();
          feature[i] = p < 0.09 ? Feature.Vent : p < 0.15 ? Feature.Rock : p < 0.17 ? Feature.Ore : Feature.None;
        }
      }
    }
  }
  return spots;
}

function clamp01(v: number) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

export function classifyAll(world: World): Uint8Array {
  const out = new Uint8Array(world.n);
  for (let i = 0; i < world.n; i++) out[i] = classify(world.height[i], world.moisture[i], world.temp[i]);
  return out;
}

/** Choose what (if anything) grows or lies on a freshly generated tile. */
export function rollFeature(g: number, grove: number, m: number, rng: Rng): Feature {
  const p = rng.next();
  const forest = grove > 0.08;
  switch (g) {
    case Ground.Grass:
      if (p < (forest ? 0.55 : 0.03)) return Feature.Tree;
      if (p < (forest ? 0.6 : 0.07)) return Feature.Flowers;
      if (forest && p < 0.62) return Feature.Herbs;
      if (p < (forest ? 0.65 : 0.09)) return Feature.Bush;
      return Feature.None;
    case Ground.Jungle:
      return p < 0.6 ? Feature.Tree : p < 0.68 ? Feature.Bush : p < 0.74 ? Feature.Herbs : Feature.None;
    case Ground.Autumn:
      return p < (forest ? 0.6 : 0.2) ? Feature.Tree : p < 0.25 ? Feature.Bush : p < 0.27 ? Feature.Herbs : Feature.None;
    case Ground.Taiga:
      return p < (forest ? 0.6 : 0.25) ? Feature.Tree : p < 0.28 ? Feature.Rock : Feature.None;
    case Ground.Swamp:
      return p < 0.3 ? Feature.Tree : p < 0.42 ? Feature.Reeds : p < 0.47 ? Feature.Herbs : Feature.None;
    case Ground.Savanna:
      return p < 0.04 ? Feature.Tree : p < 0.1 ? Feature.Bush : Feature.None;
    case Ground.Desert:
      return p < 0.025 ? Feature.Cactus : p < 0.035 ? Feature.Rock : Feature.None;
    case Ground.Tundra:
    case Ground.Snow:
      return p < 0.02 ? Feature.Rock : p < 0.03 + m * 0.02 ? Feature.Tree : Feature.None;
    case Ground.Hills:
      return p < 0.1 ? Feature.Rock : p < 0.14 ? Feature.Ore : p < 0.22 ? Feature.Tree : Feature.None;
    case Ground.Mountain:
      return p < 0.12 ? Feature.Rock : p < 0.17 ? Feature.Ore : Feature.None;
    case Ground.Sand:
      return p < 0.01 ? Feature.Rock : Feature.None;
    case Ground.Shallow:
      return p < 0.01 ? Feature.Reeds : Feature.None;
    default:
      return Feature.None;
  }
}
