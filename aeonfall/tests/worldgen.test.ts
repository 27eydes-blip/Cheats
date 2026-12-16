import { describe, expect, it } from "vitest";
import { GROUND_COUNT, isWater } from "../src/sim/constants";
import { generateWorld } from "../src/sim/worldgen";

describe("worldgen", () => {
  it("is reproducible from a seed", () => {
    const a = generateWorld(128, 42);
    const b = generateWorld(128, 42);
    expect(Buffer.from(a.height.buffer).equals(Buffer.from(b.height.buffer))).toBe(true);
    expect(Buffer.from(a.ground).equals(Buffer.from(b.ground))).toBe(true);
    expect(Buffer.from(a.feature).equals(Buffer.from(b.feature))).toBe(true);
  });

  it("different seeds give different worlds", () => {
    const a = generateWorld(128, 1);
    const b = generateWorld(128, 2);
    expect(Buffer.from(a.ground).equals(Buffer.from(b.ground))).toBe(false);
  });

  it("makes an island: ocean border, sensible land share, valid layers", () => {
    for (const seed of [1, 2, 3, 77, 1234]) {
      const w = generateWorld(256, seed);
      let land = 0;
      for (let i = 0; i < w.n; i++) {
        expect(Number.isFinite(w.height[i])).toBe(true);
        expect(w.ground[i]).toBeLessThan(GROUND_COUNT);
        if (!isWater(w.ground[i])) land++;
      }
      const share = land / w.n;
      expect(share).toBeGreaterThan(0.12);
      expect(share).toBeLessThan(0.75);
      for (let x = 0; x < w.w; x++) {
        expect(isWater(w.ground[x])).toBe(true);
        expect(isWater(w.ground[(w.h - 1) * w.w + x])).toBe(true);
      }
    }
  });

  it("reports progress up to 1", () => {
    const seen: number[] = [];
    generateWorld(64, 5, (f) => seen.push(f));
    expect(seen.at(-1)).toBe(1);
  });
});
