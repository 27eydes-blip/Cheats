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
  updateCoverRows(world, 0, 0, h);
  world.clearDirty();
  progress?.(1, "World ready");
  return world;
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
      if (p < (forest ? 0.65 : 0.09)) return Feature.Bush;
      return Feature.None;
    case Ground.Jungle:
      return p < 0.6 ? Feature.Tree : p < 0.7 ? Feature.Bush : Feature.None;
    case Ground.Autumn:
      return p < (forest ? 0.6 : 0.2) ? Feature.Tree : p < 0.25 ? Feature.Bush : Feature.None;
    case Ground.Taiga:
      return p < (forest ? 0.6 : 0.25) ? Feature.Tree : p < 0.28 ? Feature.Rock : Feature.None;
    case Ground.Swamp:
      return p < 0.3 ? Feature.Tree : p < 0.42 ? Feature.Reeds : Feature.None;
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
