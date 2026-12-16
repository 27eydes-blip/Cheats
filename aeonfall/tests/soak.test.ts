import { describe, expect, it } from "vitest";
import { Engine } from "../src/sim/engine";
import type { BrushPower } from "../src/sim/protocol";
import { Rng } from "../src/sim/rng";

/**
 * Headless soak: 100k ticks with a few thousand creatures and random god-meddling.
 * Asserts no exceptions, no NaN/Infinity in any float layer, entities in bounds.
 */
describe("soak", () => {
  it("runs 100k ticks cleanly", () => {
    const e = Engine.create(128, 31337, undefined, 8192);
    e.scatter(3000);
    const r = new Rng(1);
    const powers: BrushPower[] = ["raise", "lower", "water", "sand", "grass", "snow", "lava", "forest", "clear"];
    const TICKS = 100_000;
    for (let t = 0; t < TICKS; t++) {
      if (t % 97 === 0) {
        const roll = r.next();
        if (roll < 0.7) {
          e.push({ c: "strokeBegin" });
          e.push({ c: "brush", power: r.pick(powers), x: r.range(0, 128), y: r.range(0, 128), radius: r.int(8), shape: r.pick(["circle", "square", "spray"] as const) });
          e.push({ c: "strokeEnd" });
        } else if (roll < 0.9) {
          e.push({ c: "spawn", species: r.int(4), x: r.range(0, 128), y: r.range(0, 128), count: 1 + r.int(5) });
        } else {
          e.push({ c: "undo" });
        }
      }
      e.step();
      if (t % 5000 === 0) e.world.drainDirty();
    }
    const { world, ents } = e;
    for (let i = 0; i < world.n; i++) {
      expect(Number.isFinite(world.height[i])).toBe(true);
      expect(world.height[i]).toBeGreaterThanOrEqual(0);
      expect(world.height[i]).toBeLessThanOrEqual(1);
    }
    let live = 0;
    for (let i = 0; i < ents.hi; i++) {
      if (!ents.alive[i]) continue;
      live++;
      expect(Number.isFinite(ents.x[i]) && Number.isFinite(ents.y[i])).toBe(true);
      expect(ents.x[i]).toBeGreaterThanOrEqual(0);
      expect(ents.x[i]).toBeLessThan(world.w);
      expect(ents.y[i]).toBeGreaterThanOrEqual(0);
      expect(ents.y[i]).toBeLessThan(world.h);
    }
    expect(live).toBe(ents.count);
    expect(ents.count).toBeLessThanOrEqual(ents.cap);
    expect(e.tick).toBe(TICKS);
  });
});
