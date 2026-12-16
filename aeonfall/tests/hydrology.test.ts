import { describe, expect, it } from "vitest";
import { Ground, SEA_LEVEL, isWater } from "../src/sim/constants";
import { Engine, HYDRO_DEBOUNCE_TICKS } from "../src/sim/engine";
import { Hydrology, RIVER_BED_FLOOR, RIVER_LAKE, erodeRows, thermalErode } from "../src/sim/hydrology";
import { World } from "../src/sim/world";
import { generateWorld } from "../src/sim/worldgen";

/** 64×64 test land: sea along the left edge, ground rising to the right, a V-valley along y = 32. */
function valleyWorld(withPit = false): World {
  const w = new World(64, 64, 1);
  for (let y = 0; y < 64; y++)
    for (let x = 0; x < 64; x++) {
      const i = y * 64 + x;
      const valley = Math.abs(y - 32) * 0.006;
      w.height[i] = x < 4 ? 0.3 : SEA_LEVEL + 0.01 + x * 0.004 + valley;
      w.moisture[i] = 0.5;
      w.ground[i] = x < 4 ? Ground.Ocean : Ground.Grass;
    }
  if (withPit) {
    // A bowl on the upper slope (centre 48,12): must fill into a lake and spill over.
    for (let y = 8; y <= 16; y++)
      for (let x = 44; x <= 52; x++) w.height[y * 64 + x] -= 0.15 - Math.hypot(x - 48, y - 12) * 0.012;
  }
  return w;
}

function isSinkTile(w: World, i: number) {
  return isWater(w.ground[i]) || w.height[i] < SEA_LEVEL;
}

describe("hydrology", () => {
  it("drains every land tile to a sink without cycles", () => {
    const w = valleyWorld(true);
    const hy = new Hydrology(w);
    hy.computeFlow();
    for (let i = 0; i < w.n; i++) {
      let c = i;
      let steps = 0;
      while (hy.receiver[c] >= 0 && steps <= w.n) {
        c = hy.receiver[c];
        steps++;
      }
      expect(steps).toBeLessThanOrEqual(w.n);
      const x = c % w.w;
      const y = Math.floor(c / w.w);
      expect(isSinkTile(w, c) || x === 0 || y === 0 || x === w.w - 1 || y === w.h - 1).toBe(true);
    }
  });

  it("conserves water: everything that rains reaches a sink", () => {
    const w = valleyWorld(true);
    const hy = new Hydrology(w);
    hy.computeFlow();
    let rain = 0;
    let atSinks = 0;
    for (let i = 0; i < w.n; i++) {
      if (!isSinkTile(w, i) && hy.receiver[i] >= 0) rain += 0.25 + w.moisture[i];
      if (hy.receiver[i] < 0) atSinks += w.flow[i];
    }
    // Border land tiles are their own sinks and keep their own rain.
    let borderRain = 0;
    for (let i = 0; i < w.n; i++) if (hy.receiver[i] < 0 && !isSinkTile(w, i)) borderRain += 0.25 + w.moisture[i];
    expect(atSinks).toBeCloseTo(rain + borderRain, 1);
  });

  it("accumulates downstream and turns the valley floor into a river", () => {
    const w = valleyWorld();
    const hy = new Hydrology(w);
    hy.riverThreshold = 20;
    hy.update();
    for (let i = 0; i < w.n; i++) {
      const r = hy.receiver[i];
      if (r >= 0 && !isSinkTile(w, r)) expect(w.flow[r]).toBeGreaterThanOrEqual(w.flow[i]);
    }
    const valley = (x: number) => w.river[32 * 64 + x];
    expect(valley(10)).toBeGreaterThan(0);
    expect(valley(10)).toBeGreaterThanOrEqual(valley(50)); // grows toward the mouth
    expect(w.river[5 * 64 + 40]).toBe(0); // hillside, not a river
    expect(w.riverDist[32 * 64 + 10]).toBe(0);
    expect(w.riverDist[31 * 64 + 10]).toBeLessThanOrEqual(1);
  });

  it("fills depressions into lakes", () => {
    const w = valleyWorld(true);
    const hy = new Hydrology(w);
    hy.update();
    expect(w.river[12 * 64 + 48]).toBe(RIVER_LAKE);
    expect(hy.filled[12 * 64 + 48]).toBeGreaterThan(w.height[12 * 64 + 48]);
  });

  it("is deterministic", () => {
    const a = valleyWorld(true);
    const b = valleyWorld(true);
    new Hydrology(a).update();
    new Hydrology(b).update();
    expect(Buffer.from(a.river).equals(Buffer.from(b.river))).toBe(true);
    expect(Buffer.from(a.flow.buffer).equals(Buffer.from(b.flow.buffer))).toBe(true);
  });

  it("generated worlds have rivers that flow into water", () => {
    for (const seed of [1, 7, 42]) {
      const w = generateWorld(128, seed);
      const hy = new Hydrology(w);
      hy.computeFlow();
      let rivers = 0;
      for (let i = 0; i < w.n; i++) {
        const r = w.river[i];
        if (r === 0 || r === RIVER_LAKE) continue;
        rivers++;
        expect(isWater(w.ground[i])).toBe(false);
        const down = hy.receiver[i];
        // Downstream of a river is more river, a lake, or open water.
        expect(down < 0 || w.river[down] > 0 || isSinkTile(w, down)).toBe(true);
      }
      expect(rivers).toBeGreaterThan(20);
    }
  });

  it("re-derives rivers after terrain edits (debounced)", () => {
    const e = Engine.create(128, 7);
    const before = e.world.river.slice();
    let target = -1;
    for (let i = 0; i < e.world.n && target < 0; i++) if (e.world.river[i] === 2 || e.world.river[i] === 3) target = i;
    expect(target).toBeGreaterThanOrEqual(0);
    const x = (target % 128) + 0.5;
    const y = Math.floor(target / 128) + 0.5;
    e.push({ c: "strokeBegin" });
    for (let k = 0; k < 30; k++) e.push({ c: "brush", power: "raise", x, y, radius: 4, shape: "circle" });
    e.push({ c: "strokeEnd" });
    e.step();
    expect(e.sched.hydroDirty).toBe(true);
    for (let k = 0; k < HYDRO_DEBOUNCE_TICKS + 1; k++) e.step();
    expect(e.sched.hydroDirty).toBe(false);
    expect(Buffer.from(e.world.river).equals(Buffer.from(before))).toBe(false);
  });
});

describe("erosion", () => {
  it("thermal erosion conserves material and lowers the steepest slope", () => {
    const w = new World(16, 16, 1);
    w.height.fill(0.5);
    w.height[8 * 16 + 8] = 0.9; // a spike
    const sum0 = w.height.reduce((a, b) => a + b, 0);
    thermalErode(w, 5);
    const sum1 = w.height.reduce((a, b) => a + b, 0);
    expect(sum1).toBeCloseTo(sum0, 4);
    expect(w.height[8 * 16 + 8]).toBeLessThan(0.9);
  });

  it("river beds deepen but never drop below the bed floor", () => {
    const w = new World(8, 8, 1);
    w.height.fill(SEA_LEVEL + 0.01);
    w.river[3 * 8 + 3] = 3;
    for (let k = 0; k < 5000; k++) erodeRows(w, 0, 8, 0.0001);
    expect(w.height[3 * 8 + 3]).toBeCloseTo(RIVER_BED_FLOOR, 6);
    expect(w.height[0]).toBeCloseTo(SEA_LEVEL + 0.01, 6);
  });
});
