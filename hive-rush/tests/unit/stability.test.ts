/**
 * Run 3 glitch-hunt guards: draw order is stable, pacing is smooth, shake is continuous and
 * nothing projects through the lens.
 */
import { describe, expect, it } from 'vitest';
import { FramePacer } from '../../src/core/loop';
import { noise1 } from '../../src/core/noise';
import { clipNear, NEAR_Z } from '../../src/render/clip';
import { Props, type PropFn } from '../../src/render/world';

describe('prop sort order', () => {
  const order = (p: Props): number[] => {
    const seen: number[] = [];
    const rec: PropFn = (_w, d, o) => seen.push(d[o]!);
    // re-point every queued prop at the recorder and drain them all
    for (let i = 0; i < p.n; i++) p.fn[i] = rec;
    p.flush(null as never, 0);
    return seen;
  };
  const fill = (zs: number[][]): Props => {
    const p = new Props();
    let id = 0;
    for (let seg = 0; seg < zs.length; seg++) {
      p.seg = seg;
      for (const z of zs[seg]!) {
        const o = p.push(z, () => undefined);
        p.d[o] = id++;
      }
    }
    p.sort();
    return p;
  };

  it('draws farther segments first, then far to near, ties in push order', () => {
    const p = fill([[5, 1.5, 5], [9, 9, 2]]);
    // segment 1 (farther): 9 (id3), 9 (id4), 2 (id5); then segment 0: 5 (id0), 5 (id2), 1 (id1)
    expect(order(p)).toEqual([3, 4, 5, 0, 2, 1]);
  });

  it('gives the same order every frame for the same props (no z-fighting flicker)', () => {
    const zs = [Array.from({ length: 200 }, (_, i) => Math.round(Math.sin(i) * 4) + 10)];
    const a = order(fill(zs));
    for (let k = 0; k < 20; k++) expect(order(fill(zs))).toEqual(a);
  });

  it('a prop never draws with a nearer segment because of its depth', () => {
    // a prop of the far segment at a depth smaller than every near-segment prop
    const p = fill([[13, 14], [10.5]]);
    expect(order(p)[0]).toBe(2);
  });
});

describe('frame pacer', () => {
  it('hands out an even interval from jittery 60 Hz timestamps, and keeps wall time', () => {
    const p = new FramePacer();
    let wall = 0;
    let given = 0;
    const out: number[] = [];
    for (let i = 0; i < 600; i++) {
      const raw = 1 / 60 + (i % 2 ? 0.0012 : -0.0012) + (i % 7 === 0 ? 0.0008 : 0);
      wall += raw;
      const d = p.step(raw);
      given += d;
      if (i > 60) out.push(d);
    }
    const spread = Math.max(...out) - Math.min(...out);
    expect(spread).toBeLessThan(0.0005);
    expect(Math.abs(given - wall)).toBeLessThan(0.02);
  });

  it('learns a 120 Hz display within a few frames and passes real hitches through, clamped', () => {
    const p = new FramePacer();
    for (let i = 0; i < 30; i++) p.step(1 / 120);
    expect(p.interval).toBeCloseTo(1 / 120, 3);
    expect(p.step(0.05)).toBeCloseTo(0.05, 5);
    // a long stall hands out at most four frames (Run 4: six catch-up ticks read as a jump)
    expect(p.step(2)).toBeCloseTo(1 / 15, 9);
  });
});

describe('camera shake noise', () => {
  it('is continuous: no frame-to-frame jump at 60 fps even at 7 Hz', () => {
    let prev = noise1(0, 3);
    let worst = 0;
    for (let i = 1; i < 6000; i++) {
      const v = noise1((i / 60) * 7, 3);
      worst = Math.max(worst, Math.abs(v - prev));
      expect(Math.abs(v)).toBeLessThanOrEqual(1);
      prev = v;
    }
    // the quintic fade's steepest slope is 1.875 x a lattice step (<= 2) x 7/60 = 0.4375 per
    // frame; a random value per frame would jump by up to 2
    expect(worst).toBeLessThan(0.44);
  });
});

describe('near-plane clip', () => {
  it('cuts a quad crossing the lens at NEAR_Z and keeps everything in front', () => {
    const src = new Float64Array([-1, 0, -2, 1, 0, -2, 1, 0, 5, -1, 0, 5]);
    const dst = new Float64Array(24);
    const n = clipNear(src, 4, dst);
    expect(n).toBe(4);
    for (let i = 0; i < n; i++) expect(dst[i * 3 + 2]!).toBeGreaterThanOrEqual(NEAR_Z - 1e-9);
  });
  it('drops a quad wholly behind the lens', () => {
    const src = new Float64Array([-1, 0, -2, 1, 0, -2, 1, 0, 0.1, -1, 0, 0.1]);
    expect(clipNear(src, 4, new Float64Array(24))).toBe(0);
  });
});
