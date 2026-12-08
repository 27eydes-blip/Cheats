import { describe, expect, it } from 'vitest';
import { FixedStepLoop } from '../../src/core/loop';

describe('fixed-step loop', () => {
  for (const hz of [30, 60, 90, 120, 144]) {
    it(`runs 60 sim ticks per second on a ${hz} Hz display`, () => {
      const loop = new FixedStepLoop();
      let ticks = 0;
      let minA = 1;
      let maxA = 0;
      for (let f = 0; f < hz * 10; f++) {
        const a = loop.advance(1 / hz, () => ticks++);
        minA = Math.min(minA, a);
        maxA = Math.max(maxA, a);
      }
      expect(Math.abs(ticks - 600)).toBeLessThanOrEqual(1);
      expect(minA).toBeGreaterThanOrEqual(0);
      expect(maxA).toBeLessThan(1);
    });
  }

  it('caps catch-up after a stall', () => {
    const loop = new FixedStepLoop();
    let ticks = 0;
    loop.advance(5, () => ticks++);
    expect(ticks).toBe(15);
  });
});
