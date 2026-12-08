/**
 * The six hive zones, loaded from data/zones.json. Zones blend continuously over
 * `blendLength` metres around each boundary (no hard cuts). All lookups are pure functions of
 * track distance, so the world looks identical on every device for a given seed.
 */
import { SEGMENTS, TRACK_LENGTH } from './track';
export { TRACK_LENGTH } from './track';
import zonesData from '../data/zones.json';
import { expandRamp, lerpPacked, packHex } from '../render/color';

export const RAMP_STEPS = 8;
export const FOG_LEVELS = 16;

export const RAMP_NAMES = [
  'wax',
  'waxAlt',
  'cavity',
  'cap',
  'honey',
  'brood',
  'larva',
  'pollenA',
  'pollenB',
  'pollenC',
  'torn',
  'royal',
  'jelly',
] as const;
export type RampName = (typeof RAMP_NAMES)[number];
export const RAMP = Object.fromEntries(RAMP_NAMES.map((n, i) => [n, i])) as Record<RampName, number>;

export const CELL_TYPES = ['plain', 'capped', 'honey', 'brood', 'pollen', 'torn', 'royal'] as const;
export type CellTypeName = (typeof CELL_TYPES)[number];
export const CELL = Object.fromEntries(CELL_TYPES.map((n, i) => [n, i])) as Record<CellTypeName, number>;

const COLOR_KEYS = ['fog', 'fogFar', 'vpGlow', 'rays', 'motes', 'glow', 'drip'] as const;
type ColorKey = (typeof COLOR_KEYS)[number];

export interface ZoneDef {
  id: string;
  name: string;
  start: number;
  end: number;
  radiusScale: number;
  bendAmp: number;
  fogNear: number;
  fogFar: number;
  ambient: number;
  lamp: number;
  flicker: number;
  rayStrength: number;
  moteDensity: number;
  colors: Record<ColorKey, string>;
  cellWeights: Record<CellTypeName, number>;
  ramps: Record<RampName, string[]>;
}

export interface Zone extends ZoneDef {
  index: number;
  rampsPacked: Uint32Array[];
  packed: Record<ColorKey, number>;
  /** cumulative cell-type weights, normalised to 1 */
  cumWeights: Float32Array;
  /** 32 post-FX palette colours as floats 0..1 (rgb triplets) */
  palette: Float32Array;
}

interface ZonesFile {
  trackLength: number;
  blendLength: number;
  bend: { octavesX: number[][]; octavesY: number[][]; scale: number };
  zones: ZoneDef[];
}

const file = zonesData as unknown as ZonesFile;
export const BLEND_LENGTH = file.blendLength;
export const BEND = file.bend;

function buildPalette(ramps: Uint32Array[], packed: Record<ColorKey, number>): Float32Array {
  const cols: number[] = [];
  const take = (ramp: RampName, idx: number[]): void => {
    for (const i of idx) cols.push(ramps[RAMP[ramp]]![i]!);
  };
  take('wax', [0, 1, 2, 3, 4, 5, 6, 7]);
  take('honey', [1, 2, 3, 4, 5, 6, 7]);
  take('cavity', [0, 1, 3, 5]);
  take('cap', [3, 5, 7]);
  take('pollenA', [3, 5]);
  take('pollenC', [3, 5]);
  take('torn', [3, 5]);
  cols.push(packed.fog, packed.fogFar, packed.vpGlow);
  cols.push(0xffffffff);
  const out = new Float32Array(32 * 3);
  for (let i = 0; i < 32; i++) {
    const c = cols[i] ?? 0xff000000;
    out[i * 3] = (c & 255) / 255;
    out[i * 3 + 1] = ((c >>> 8) & 255) / 255;
    out[i * 3 + 2] = ((c >>> 16) & 255) / 255;
  }
  return out;
}

export const ZONES: Zone[] = file.zones.map((z, index) => {
  const rampsPacked = RAMP_NAMES.map((n) => expandRamp(z.ramps[n], RAMP_STEPS));
  const packed = Object.fromEntries(COLOR_KEYS.map((k) => [k, packHex(z.colors[k])])) as Record<ColorKey, number>;
  const cum = new Float32Array(CELL_TYPES.length);
  let total = 0;
  for (const t of CELL_TYPES) total += z.cellWeights[t];
  let acc = 0;
  CELL_TYPES.forEach((t, i) => {
    acc += z.cellWeights[t] / total;
    cum[i] = acc;
  });
  cum[CELL_TYPES.length - 1] = 1;
  return { ...z, index, rampsPacked, packed, cumWeights: cum, palette: buildPalette(rampsPacked, packed) };
});

export interface ZoneMix {
  /** zone in effect */
  a: number;
  /** zone being blended towards (== a when not blending) */
  b: number;
  /** blend weight of b, 0..1 */
  w: number;
}

const smooth = (t: number): number => t * t * (3 - 2 * t);

/** Runs of track with one zone (consecutive segments sharing a zone are merged). */
interface ZoneRun {
  start: number;
  end: number;
  zone: number;
}
export const ZONE_RUNS: ZoneRun[] = [];
for (const seg of SEGMENTS) {
  const zi = Math.max(0, file.zones.findIndex((z) => z.id === seg.zone));
  const last = ZONE_RUNS[ZONE_RUNS.length - 1];
  if (last && last.zone === zi) last.end = seg.end;
  else ZONE_RUNS.push({ start: seg.start, end: seg.end, zone: zi });
}

/** Zone blend at track distance s (wraps past the finish so the race loops). */
export function zoneMixAt(s: number, out: ZoneMix = { a: 0, b: 0, w: 0 }): ZoneMix {
  const L = TRACK_LENGTH;
  const sm = ((s % L) + L) % L;
  const half = BLEND_LENGTH / 2;
  let i = 0;
  while (i < ZONE_RUNS.length - 1 && sm >= ZONE_RUNS[i]!.end) i++;
  const z = ZONE_RUNS[i]!;
  const n = ZONE_RUNS.length;
  const prev = ZONE_RUNS[(i - 1 + n) % n]!;
  const next = ZONE_RUNS[(i + 1) % n]!;
  if (sm > z.end - half && next.zone !== z.zone) {
    out.a = z.zone;
    out.b = next.zone;
    out.w = smooth((sm - (z.end - half)) / BLEND_LENGTH);
  } else if (sm < z.start + half && prev.zone !== z.zone) {
    out.a = prev.zone;
    out.b = z.zone;
    out.w = smooth((sm - (z.start - half)) / BLEND_LENGTH);
  } else {
    out.a = z.zone;
    out.b = z.zone;
    out.w = 0;
  }
  if (out.w <= 0) out.b = out.a;
  if (out.w >= 1) {
    out.a = out.b;
    out.w = 0;
  }
  return out;
}

export type NumericZoneKey =
  | 'radiusScale'
  | 'bendAmp'
  | 'fogNear'
  | 'fogFar'
  | 'ambient'
  | 'lamp'
  | 'flicker'
  | 'rayStrength'
  | 'moteDensity';

export function zoneScalar(m: ZoneMix, key: NumericZoneKey): number {
  const a = ZONES[m.a]![key];
  return m.w === 0 ? a : a + (ZONES[m.b]![key] - a) * m.w;
}

export function zoneColor(m: ZoneMix, key: ColorKey): number {
  const a = ZONES[m.a]!.packed[key];
  return m.w === 0 ? a : lerpPacked(a, ZONES[m.b]!.packed[key], m.w);
}

/** Zone in effect at distance s. */
export function zoneIndexAt(s: number): number {
  const sm = ((s % TRACK_LENGTH) + TRACK_LENGTH) % TRACK_LENGTH;
  for (const r of ZONE_RUNS) if (sm < r.end) return r.zone;
  return ZONE_RUNS[ZONE_RUNS.length - 1]!.zone;
}

/**
 * Blended, pre-fogged ramp tables. Entry ((ramp * FOG_LEVELS + fog) * RAMP_STEPS + step) is the
 * colour of `ramp` at `step` mixed toward the fog colour for fog level `fog`. Built lazily per
 * (zone pair, quantised blend weight) and cached, so shading a cell is a table lookup.
 */
export class RampSet {
  readonly fogged: Uint32Array;
  readonly fogColor: Uint32Array;

  constructor(m: ZoneMix) {
    const za = ZONES[m.a]!;
    const zb = ZONES[m.b]!;
    const nR = RAMP_NAMES.length;
    this.fogged = new Uint32Array(nR * FOG_LEVELS * RAMP_STEPS);
    this.fogColor = new Uint32Array(FOG_LEVELS);
    const fogNear = lerpPacked(za.packed.fog, zb.packed.fog, m.w);
    const fogFar = lerpPacked(za.packed.fogFar, zb.packed.fogFar, m.w);
    for (let f = 0; f < FOG_LEVELS; f++) {
      const t = f / (FOG_LEVELS - 1);
      this.fogColor[f] = lerpPacked(fogNear, fogFar, t * t);
    }
    for (let r = 0; r < nR; r++) {
      const ra = za.rampsPacked[r]!;
      const rb = zb.rampsPacked[r]!;
      for (let i = 0; i < RAMP_STEPS; i++) {
        const base = lerpPacked(ra[i]!, rb[i]!, m.w);
        for (let f = 0; f < FOG_LEVELS; f++) {
          const t = f / (FOG_LEVELS - 1);
          this.fogged[(r * FOG_LEVELS + f) * RAMP_STEPS + i] = lerpPacked(base, this.fogColor[f]!, t);
        }
      }
    }
  }
}

const rampCache = new Map<number, RampSet>();
const BLEND_Q = 24;

export function rampSetFor(m: ZoneMix): RampSet {
  const wq = Math.round(m.w * BLEND_Q);
  const key = (m.a * 16 + m.b) * 64 + wq;
  let set = rampCache.get(key);
  if (!set) {
    set = new RampSet({ a: m.a, b: m.b, w: wq / BLEND_Q });
    rampCache.set(key, set);
  }
  return set;
}

/** Blended post-FX palette for a zone mix (32 rgb triplets). */
export function paletteFor(m: ZoneMix, out: Float32Array): Float32Array {
  const pa = ZONES[m.a]!.palette;
  const pb = ZONES[m.b]!.palette;
  for (let i = 0; i < out.length; i++) out[i] = pa[i]! + (pb[i]! - pa[i]!) * m.w;
  return out;
}
