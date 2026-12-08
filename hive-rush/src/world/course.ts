// The course: a seeded description of the hive as a function of distance along it.
// Pure and deterministic (see test/course.test.ts): same seed => same bends, narrows and cells.

import { hash01 } from '../core/rng';
import { COURSE_LENGTH, ZONES, ZONE_BLEND, type ZoneDef } from './zones';

export interface ZoneSample {
  /** zone whose palette dominates before the blend */
  zone: number;
  /** 0..1 weight of zone+1 (only non-zero within ZONE_BLEND/2 of a boundary) */
  blend: number;
}

const smooth = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

/** Wrap distance into the course (the attract-mode flythrough loops). */
export function wrapDistance(d: number): number {
  const L = COURSE_LENGTH;
  return ((d % L) + L) % L;
}

export function zoneIndexAt(d: number): number {
  const w = wrapDistance(d);
  for (let i = ZONES.length - 1; i >= 0; i--) if (w >= ZONES[i].start) return i;
  return 0;
}

/**
 * Which zone a point belongs to and how far it has blended into the next one.
 * Blending is centred on each boundary: 20 m before it the next zone starts showing through,
 * 20 m after it the old zone is gone. Zone 5 -> wraps to zone 0 for the looping flythrough.
 */
export function zoneAt(d: number, out: ZoneSample = { zone: 0, blend: 0 }): ZoneSample {
  const w = wrapDistance(d);
  const i = zoneIndexAt(w);
  const z = ZONES[i];
  const half = ZONE_BLEND / 2;
  if (w >= z.end - half) {
    out.zone = i;
    out.blend = smooth((w - (z.end - half)) / ZONE_BLEND);
  } else if (w < z.start + half && !(i === 0 && d < half)) {
    out.zone = (i + ZONES.length - 1) % ZONES.length;
    out.blend = smooth((w - (z.start - half)) / ZONE_BLEND);
  } else {
    out.zone = i;
    out.blend = 0;
  }
  return out;
}

/** Blend any numeric zone parameter at distance d. */
export function zoneParam(d: number, key: keyof ZoneDef, tmp: ZoneSample = { zone: 0, blend: 0 }): number {
  zoneAt(d, tmp);
  const a = ZONES[tmp.zone][key] as number;
  if (tmp.blend <= 0) return a;
  const b = ZONES[(tmp.zone + 1) % ZONES.length][key] as number;
  return a + (b - a) * tmp.blend;
}

export class Course {
  readonly seed: number;
  private tmp: ZoneSample = { zone: 0, blend: 0 };
  constructor(seed: number) {
    this.seed = seed >>> 0;
  }

  /** Smooth seeded value noise in [-1, 1] with knots every `step` metres. */
  private noise(d: number, step: number, channel: number): number {
    const x = d / step;
    const i = Math.floor(x);
    const f = x - i;
    const a = hash01(i, channel, 11, this.seed) * 2 - 1;
    const b = hash01(i + 1, channel, 11, this.seed) * 2 - 1;
    const t = f * f * (3 - 2 * f);
    return a + (b - a) * t;
  }

  /**
   * Curvature of the tunnel at distance d, in 1/m, as [x, y].
   * The renderer integrates it twice per depth sample to bend the tube (see DESIGN.md).
   */
  curvature(d: number, out: Float64Array | number[]): void {
    const w = wrapDistance(d);
    const amp = zoneParam(w, 'curve', this.tmp);
    // stretches of straight tunnel between bends so the course breathes
    const gate = smooth((this.noise(w, 90, 7) + 0.15) * 2.2);
    // the start line is straight
    const start = smooth((w - 20) / 60);
    const k = amp * gate * start;
    out[0] = k * this.noise(w, 55, 1);
    out[1] = k * 0.75 * this.noise(w, 70, 2);
  }

  /** Tunnel radius scale at distance d: zone base times narrow sections in the Pollen Stores. */
  radiusScale(d: number): number {
    const w = wrapDistance(d);
    let r = zoneParam(w, 'radius', this.tmp);
    // narrow sections: 30 m pinches in zone 3 (Pollen Stores) chosen by hash per 60 m block
    const zi = zoneIndexAt(w);
    if (zi === 3) {
      const block = Math.floor(w / 60);
      if (hash01(block, 3, 21, this.seed) < 0.55) {
        const local = w - block * 60;
        const p = Math.sin(Math.PI * Math.min(1, Math.max(0, (local - 10) / 40)));
        r *= 1 - 0.24 * p * p;
      }
    }
    return r;
  }

  zone(d: number): ZoneSample {
    return zoneAt(d, { zone: 0, blend: 0 });
  }
}
