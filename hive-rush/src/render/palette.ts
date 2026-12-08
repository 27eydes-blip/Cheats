// Quantized palette ramps.
// Every ramp has 8 shades (index = ramp * 8 + shade). Shade 0 is the zone's fog color, so
// anything that loses light (distance, vignette, shadow) sinks into the same warm dark fog.
// Ramps 0..15 = bank 0, 16..31 = bank 1 (two zones live at once for cross-fades),
// 32..63 = fixed ramps for sprites and effects that don't change per zone.

import { RAMPS_PER_BANK, ZONES, type Tri } from '../world/zones';

export const SHADES = 8;
export const BANK_SIZE = RAMPS_PER_BANK * SHADES; // 128 entries
export const FIXED_BASE = 2 * RAMPS_PER_BANK; // first fixed ramp id
export const LUT_SIZE = 64 * SHADES;

export type RGB = [number, number, number];

export function hexToRgb(h: string): RGB {
  const n = parseInt(h.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function packRGBA(r: number, g: number, b: number): number {
  // ImageData is RGBA in memory; on little-endian (every target device) a Uint32 is ABGR.
  return ((255 << 24) | (Math.round(b) << 16) | (Math.round(g) << 8) | Math.round(r)) >>> 0;
}

const lerp3 = (a: RGB, b: RGB, t: number): RGB => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];

/** Expand [lo, mid, hi] to 8 shades starting at the fog color. */
export function buildRamp(fog: RGB, tri: RGB[]): RGB[] {
  const [lo, mid, hi] = tri;
  return [
    fog,
    lerp3(fog, lo, 0.55),
    lo,
    lerp3(lo, mid, 0.4),
    lerp3(lo, mid, 0.75),
    mid,
    lerp3(mid, hi, 0.5),
    hi,
  ];
}

/** Pre-built 128-entry RGBA tables, one per zone. */
export const ZONE_TABLES: Uint32Array[] = ZONES.map((z) => {
  const fog = hexToRgb(z.fog);
  const glow = hexToRgb(z.glow);
  const t = new Uint32Array(BANK_SIZE);
  z.ramps.forEach((tri: Tri, r) => {
    let shades: RGB[];
    if (r === 0) {
      // Void: deep fog -> fog -> the warm far-end glow
      const deep = lerp3(fog, [0, 0, 0], 0.45);
      shades = [deep, lerp3(deep, fog, 0.5), fog, lerp3(fog, glow, 0.12), lerp3(fog, glow, 0.25), lerp3(fog, glow, 0.42), lerp3(fog, glow, 0.62), lerp3(fog, glow, 0.85)];
    } else {
      shades = buildRamp(fog, tri.map(hexToRgb));
    }
    for (let s = 0; s < SHADES; s++) t[r * SHADES + s] = packRGBA(...shades[s]);
  });
  return t;
});

/** Fixed ramps (ids >= FIXED_BASE), used by sprites in later stages. */
export const Fixed = {
  White: FIXED_BASE,
  Gold: FIXED_BASE + 1,
  Ink: FIXED_BASE + 2,
  BeeYellow: FIXED_BASE + 3,
  BeeBlack: FIXED_BASE + 4,
  Wing: FIXED_BASE + 5,
  Red: FIXED_BASE + 6,
  Pink: FIXED_BASE + 7,
} as const;
const FIXED_TRIS: string[][] = [
  ['#5a5050', '#c8c0b8', '#ffffff'],
  ['#6a3000', '#ffb020', '#fff6a0'],
  ['#050203', '#120806', '#24140c'],
  ['#6a3c00', '#ffc018', '#fff28a'],
  ['#0a0604', '#20140c', '#3a2a1c'],
  ['#506070', '#b0d8f0', '#ffffff'],
  ['#4a0606', '#e02010', '#ff9070'],
  ['#6a2a40', '#ff90c0', '#fff0f8'],
];
export const FIXED_TABLE = new Uint32Array((64 - FIXED_BASE) * SHADES);
FIXED_TRIS.forEach((tri, i) => {
  const lo = hexToRgb(tri[0]);
  const shades = buildRamp(lerp3(lo, [0, 0, 0], 0.6), tri.map(hexToRgb));
  for (let s = 0; s < SHADES; s++) FIXED_TABLE[i * SHADES + s] = packRGBA(...shades[s]);
});
