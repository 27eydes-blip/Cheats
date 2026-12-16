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

/** Per-ground [base, light, dark] colors, indexed by Ground enum. */
export const GROUND_RGB: readonly (readonly [RGB, RGB, RGB])[] = [
  [hex("#14275e"), hex("#172c66"), hex("#112256")], // Deep
  [hex("#1d4a9a"), hex("#2152a6"), hex("#1a438e")], // Ocean
  [hex("#3c8fd0"), hex("#4a9cd8"), hex("#3584c4")], // Shallow
  [hex("#e9d39a"), hex("#f2dea8"), hex("#d9c086")], // Sand
  [hex("#5cb43c"), hex("#6cc446"), hex("#4ea333")], // Grass
  [hex("#2f8a3a"), hex("#379a42"), hex("#267a32")], // Jungle
  [hex("#b9b452"), hex("#c8c25e"), hex("#a6a046")], // Savanna
  [hex("#e3b86a"), hex("#ecc47a"), hex("#d4a85c")], // Desert
  [hex("#4f6b4a"), hex("#5a7a52"), hex("#445e40")], // Swamp
  [hex("#c98a3a"), hex("#d89a44"), hex("#b97a32")], // Autumn
  [hex("#3f7a5a"), hex("#4a8866"), hex("#356c4e")], // Taiga
  [hex("#a8b8a8"), hex("#b8c6b6"), hex("#98a898")], // Tundra
  [hex("#e8f0f8"), hex("#f6fbff"), hex("#d4e0ec")], // Snow
  [hex("#8a7a5a"), hex("#9a8a66"), hex("#7a6a4e")], // Hills
  [hex("#6a6470"), hex("#7a747e"), hex("#5a5462")], // Mountain
  [hex("#eef4fa"), hex("#ffffff"), hex("#d8e2ee")], // Peak
  [hex("#e8501e"), hex("#ff8a2a"), hex("#c03a14")], // Lava
  [hex("#7a5232"), hex("#8a5e3a"), hex("#6a462a")], // Soil
  [hex("#4a4448"), hex("#58525a"), hex("#3c3840")], // Ash
  [hex("#cfe8f4"), hex("#e2f2fa"), hex("#b8d8ea")], // Ice
  [hex("#2a2236"), hex("#3a3048"), hex("#1e1828")], // Obsidian
];

export const SKY_BG = "#0e1d4e";
