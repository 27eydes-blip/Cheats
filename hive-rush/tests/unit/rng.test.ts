import { describe, expect, it } from 'vitest';
import { hash01, hash2, Rng } from '../../src/core/rng';

describe('sfc32 Rng', () => {
  it('is deterministic for a seed and differs across seeds', () => {
    const a = new Rng(42);
    const b = new Rng(42);
    const c = new Rng(43);
    const sa = Array.from({ length: 50 }, () => a.nextU32());
    const sb = Array.from({ length: 50 }, () => b.nextU32());
    const sc = Array.from({ length: 50 }, () => c.nextU32());
    expect(sa).toEqual(sb);
    expect(sa).not.toEqual(sc);
  });

  it('keeps a stable sequence (cross-version replay guard)', () => {
    const r = new Rng(0x48495645);
    const first = [r.nextU32(), r.nextU32(), r.nextU32()];
    // if this changes, every saved ghost and daily seed changes with it
    expect(first).toMatchInlineSnapshot(`
      [
        3572744562,
        2518642644,
        3724349106,
      ]
    `);
  });

  it('round-trips state', () => {
    const r = new Rng('daily-2026-12-08');
    for (let i = 0; i < 10; i++) r.nextU32();
    const st = r.state();
    const x = [r.nextU32(), r.nextU32()];
    r.setState(st);
    expect([r.nextU32(), r.nextU32()]).toEqual(x);
  });

  it('floats are uniform-ish in [0, 1)', () => {
    const r = new Rng(7);
    const bins = new Array(10).fill(0);
    for (let i = 0; i < 100000; i++) {
      const f = r.float();
      expect(f).toBeGreaterThanOrEqual(0);
      expect(f).toBeLessThan(1);
      bins[Math.floor(f * 10)]++;
    }
    for (const b of bins) expect(Math.abs(b - 10000)).toBeLessThan(500);
  });

  it('hashes are stateless and spread', () => {
    expect(hash2(3, 4)).toBe(hash2(3, 4));
    expect(hash2(3, 4)).not.toBe(hash2(4, 3));
    let sum = 0;
    for (let i = 0; i < 10000; i++) sum += hash01(i, 17);
    expect(sum / 10000).toBeGreaterThan(0.48);
    expect(sum / 10000).toBeLessThan(0.52);
  });
});
