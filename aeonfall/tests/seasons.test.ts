import { describe, expect, it } from "vitest";
import { TICKS_PER_YEAR } from "../src/sim/calendar";
import { Ground, isWater } from "../src/sim/constants";
import { Engine } from "../src/sim/engine";
import { Cover, seasonalTempOffset, updateCoverRows, yearFraction } from "../src/sim/seasons";
import type { World } from "../src/sim/world";
import { generateWorld } from "../src/sim/worldgen";

const at = (f: number) => Math.round(f * TICKS_PER_YEAR);

function census(w: World, tick: number) {
  updateCoverRows(w, tick, 0, w.h);
  const n = new Array(7).fill(0);
  for (let i = 0; i < w.n; i++) n[w.cover[i]]++;
  return { snow: n[Cover.Snow], autumn: n[Cover.Autumn], bare: n[Cover.Bare], dry: n[Cover.Dry], flood: n[Cover.Flood], ice: n[Cover.Ice] };
}

describe("seasons", () => {
  it("is warmest mid-Highsun and coldest mid-Frostwane", () => {
    expect(seasonalTempOffset(0.375)).toBeCloseTo(0.1, 3);
    expect(seasonalTempOffset(0.875)).toBeCloseTo(-0.15, 3);
    for (let f = 0; f < 1; f += 0.01) {
      expect(seasonalTempOffset(f)).toBeLessThanOrEqual(0.1 + 1e-9);
      expect(seasonalTempOffset(f)).toBeGreaterThanOrEqual(-0.15 - 1e-9);
    }
    expect(yearFraction(TICKS_PER_YEAR + 300)).toBeCloseTo(0.25);
  });

  const w = generateWorld(192, 7);

  it("moves the snow line: far more snow in winter than in summer", () => {
    const summer = census(w, at(0.375));
    const winter = census(w, at(0.875));
    expect(winter.snow).toBeGreaterThan(summer.snow * 1.5 + 50);
  });

  it("turns deciduous trees in autumn and leaves them bare in winter", () => {
    const summer = census(w, at(0.375));
    const lateAutumn = census(w, at(0.7));
    const winter = census(w, at(0.9));
    expect(summer.autumn + summer.bare).toBe(0);
    expect(lateAutumn.autumn).toBeGreaterThan(50);
    expect(winter.bare).toBeGreaterThan(50);
  });

  it("floods river lowlands in early spring only", () => {
    const spring = census(w, at(0.08));
    const summer = census(w, at(0.375));
    expect(spring.flood).toBeGreaterThan(0);
    expect(summer.flood).toBe(0);
  });

  it("freezes rivers and shallows in winter but never the deep sea", () => {
    const winter = census(w, at(0.875));
    expect(winter.ice).toBeGreaterThan(0);
    updateCoverRows(w, at(0.875), 0, w.h);
    for (let i = 0; i < w.n; i++) {
      if (w.ground[i] === Ground.Deep || w.ground[i] === Ground.Ocean) expect(w.cover[i]).toBe(Cover.None);
      if (w.cover[i] === Cover.Snow) expect(isWater(w.ground[i])).toBe(false);
    }
  });

  it("only overlays: a full simulated year never changes the base biomes", () => {
    const e = Engine.create(128, 99);
    const ground0 = e.world.ground.slice();
    const seen = new Set<number>();
    for (let t = 0; t < TICKS_PER_YEAR; t++) {
      e.step();
      if (t % 100 === 0) for (let i = 0; i < e.world.n; i += 7) seen.add(e.world.cover[i]);
    }
    expect(Buffer.from(e.world.ground).equals(Buffer.from(ground0))).toBe(true);
    expect(seen.has(Cover.Snow)).toBe(true);
    expect(seen.has(Cover.Autumn) || seen.has(Cover.Bare)).toBe(true);
  });

  it("is deterministic for a given tick", () => {
    const a = generateWorld(128, 5);
    const b = generateWorld(128, 5);
    updateCoverRows(a, 777, 0, a.h);
    updateCoverRows(b, 777, 0, b.h);
    expect(Buffer.from(a.cover).equals(Buffer.from(b.cover))).toBe(true);
  });
});
