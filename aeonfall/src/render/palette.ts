/** AEON-32: the game's original palette. Pixel art in code references these letters. */
export const PAL: Record<string, string> = {
  k: "#0d0b14", K: "#2a2438", g: "#5a5468", G: "#9a94a8", w: "#f4f0e6",
  r: "#c83a3a", R: "#7a1f2b", o: "#e8792e", y: "#f2c94c", Y: "#fff3a8",
  l: "#7ccf4a", e: "#3f9a3a", E: "#1f5a32", c: "#5fd3e8", b: "#3a7bd5",
  B: "#1e3f8a", p: "#9a5ad6", P: "#5a2f8a", m: "#e07ad0", n: "#8a5a34",
  N: "#4f321f", s: "#e6c98a", S: "#b08d57", t: "#c8e0f0", v: "#6ec8a0",
  V: "#2f7a6a", a: "#ffb0a0", A: "#d08060", h: "#ff5a1f", H: "#ffd23f",
  x: "#1a1424", z: "#3b3350",
};

export type RGB = [number, number, number];

export function hex(c: string): RGB {
  const v = parseInt(c.slice(1), 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
}

/** Pack RGB into a little-endian RGBA u32 for ImageData Uint32Array views. */
export function u32(r: number, g: number, b: number, a = 255): number {
  return ((a << 24) | (b << 16) | (g << 8) | r) >>> 0;
}

/**
 * Shared terrain palette: per ground [mid, light, dark], three close tones so the land reads
 * calm under the buildings (which use brighter walls, saturated roofs and tinted outlines).
 */
export const GROUND_RGB: readonly (readonly [RGB, RGB, RGB])[] = [
  [hex("#1b3166"), hex("#1f3870"), hex("#172a5a")], // Deep
  [hex("#24518f"), hex("#295a99"), hex("#204882")], // Ocean
  [hex("#3a7fbf"), hex("#4589c6"), hex("#3374b2")], // Shallow
  [hex("#e0c990"), hex("#e9d5a0"), hex("#d0b780")], // Sand
  [hex("#6a9f4e"), hex("#78ab57"), hex("#5d9045")], // Grass
  [hex("#3f8547"), hex("#4a9150"), hex("#36773e")], // Jungle
  [hex("#aea55a"), hex("#bab166"), hex("#9e964e")], // Savanna
  [hex("#d9b77a"), hex("#e2c389"), hex("#c9a76c")], // Desert
  [hex("#5c7254"), hex("#667d5d"), hex("#52664b")], // Swamp
  [hex("#b98c4e"), hex("#c49859"), hex("#a97e45")], // Autumn
  [hex("#4c7a5f"), hex("#56866a"), hex("#436d54")], // Taiga
  [hex("#a7b5a6"), hex("#b4c1b2"), hex("#98a697")], // Tundra
  [hex("#e4ecf4"), hex("#f2f6fb"), hex("#d2dce8")], // Snow
  [hex("#8f8162"), hex("#9b8d6d"), hex("#807356")], // Hills
  [hex("#77707c"), hex("#88818c"), hex("#655f6b")], // Mountain
  [hex("#e9eff6"), hex("#f8fbfe"), hex("#d6dfea")], // Peak
  [hex("#e8501e"), hex("#ff8a2a"), hex("#c03a14")], // Lava
  [hex("#7f5b3b"), hex("#8b6644"), hex("#704f33")], // Soil
  [hex("#4d474c"), hex("#57515a"), hex("#433e44")], // Ash
  [hex("#cfe6f2"), hex("#def0f8"), hex("#bcd8e8")], // Ice
  [hex("#2c2438"), hex("#3a3048"), hex("#221c2c")], // Obsidian
];

export const SKY_BG = "#1a3468";
