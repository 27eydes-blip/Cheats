import { describe, expect, it } from 'vitest';
import { chooseResolution, SHORT_MAX, SHORT_MIN } from '../../src/core/display';

const devices: [string, number, number, number][] = [
  ['iPhone 12/13/14', 390, 844, 3],
  ['iPhone 15 Pro Max', 430, 932, 3],
  ['iPhone SE', 375, 667, 2],
  ['iPhone 12 landscape', 844, 390, 3],
  ['iPad Air', 820, 1180, 2],
  ['Pixel 7', 412, 915, 2.625],
  ['Galaxy A54', 412, 915, 2.625],
  ['Desktop 1080p', 1920, 1080, 1],
  ['Laptop', 1280, 800, 2],
];

describe('integer-scaled pixel canvas', () => {
  for (const [name, w, h, dpr] of devices) {
    it(name, () => {
      const r = chooseResolution(w, h, dpr);
      const short = Math.min(r.width, r.height);
      expect(Number.isInteger(r.scale)).toBe(true);
      expect(short).toBeGreaterThanOrEqual(SHORT_MIN);
      expect(short).toBeLessThanOrEqual(SHORT_MAX);
      // the canvas covers whole device pixels per game pixel and never exceeds the screen
      expect(r.width * r.scale).toBeLessThanOrEqual(Math.round(w * dpr));
      expect(r.height * r.scale).toBeLessThanOrEqual(Math.round(h * dpr));
      expect(r.cssWidth * dpr).toBeCloseTo(r.width * r.scale, 6);
      // at most one scale step of unused border
      expect(Math.round(Math.min(w, h) * dpr) - short * r.scale).toBeLessThan(r.scale);
    });
  }

  it('iPhone 12 portrait is 195 px wide at 6x', () => {
    const r = chooseResolution(390, 844, 3);
    expect([r.width, r.height, r.scale]).toEqual([195, 422, 6]);
  });

  it('the CSS size is a whole CSS pixel on integer dpr, so layout never stretches the canvas (Run 4)', () => {
    for (const dpr of [2, 3]) {
      for (let w = 300; w <= 1000; w += 7) {
        for (const h of [390, 664, 700.5, 786.67, 844, 932]) {
          const r = chooseResolution(w, h, dpr);
          expect(Number.isInteger(r.cssWidth) && Number.isInteger(r.cssHeight)).toBe(true);
          expect(r.cssWidth).toBeLessThanOrEqual(w);
          expect(r.cssHeight).toBeLessThanOrEqual(Math.ceil(h));
        }
      }
    }
    // landscape iPhone: 843.33 px before the fix
    const r = chooseResolution(844, 390, 3);
    expect(r.cssWidth * 3).toBe(r.width * r.scale);
  });
});
