/** Shared sim constants and enums. Pure data — safe to import from worker, main thread and tests. */

export const TICKS_PER_SECOND = 30;
export const SEA_LEVEL = 0.42;
export const SPEEDS = [1, 2, 5, 10, 25] as const;
export const UNDO_LIMIT = 64;
export const ENT_STRIDE = 7; // x, y, px, py, species, flags, slot id

/** Surface material of a tile. Order matters: values <= SHALLOW are water. */
export const enum Ground {
  Deep = 0,
  Ocean = 1,
  Shallow = 2,
  Sand = 3,
  Grass = 4,
  Jungle = 5,
  Savanna = 6,
  Desert = 7,
  Swamp = 8,
  Autumn = 9,
  Taiga = 10,
  Tundra = 11,
  Snow = 12,
  Hills = 13,
  Mountain = 14,
  Peak = 15,
  Lava = 16,
  Soil = 17,
  Ash = 18,
  Ice = 19,
  Obsidian = 20,
}
export const GROUND_COUNT = 21;

export const GROUND_NAMES: readonly string[] = [
  "Abyssal sea", "Open sea", "Shallows", "Sand", "Meadow", "Jungle", "Savanna", "Dunes",
  "Mire", "Amberwood", "Pinewild", "Tundra", "Snowfield", "Hills", "Crags", "Summit",
  "Magma", "Tilled soil", "Ashland", "Pack ice", "Obsidian",
];

export const isWater = (g: number) => g <= Ground.Shallow;
export const isLand = (g: number) => g > Ground.Shallow && g !== Ground.Lava;

/** Object standing on a tile. */
export const enum Feature {
  None = 0,
  Tree = 1,
  Bush = 2,
  Rock = 3,
  Ore = 4,
  Cactus = 5,
  Flowers = 6,
  Reeds = 7,
  /** Medicinal herbs (resource node). */
  Herbs = 8,
  /** Fire vent: volcanic fumarole, source of mana (resource node). */
  Vent = 9,
}

export const FEATURE_NAMES: readonly string[] = [
  "", "Tree", "Shrub", "Boulder", "Ore vein", "Cactus", "Wildflowers", "Reeds", "Herbs", "Fire vent",
];

export type WorldSize = 128 | 192 | 256 | 512 | 640 | 1024;
export const WORLD_SIZES: readonly WorldSize[] = [128, 192, 256, 512, 640, 1024];
/** The default map: 640 × 640 tiles (25% bigger than the old 512). */
export const DEFAULT_WORLD_SIZE: WorldSize = 640;
