import { describe, expect, it } from "vitest";
import { decodeSnapshot, encodeSnapshot } from "../src/save/snapshot";
import { Feature, Ground } from "../src/sim/constants";
import { Engine } from "../src/sim/engine";
import type { ForceId } from "../src/sim/forces";

/** A tree-covered land tile far from the edges, to start a fire on. */
function forestTile(e: Engine): { x: number; y: number } {
  const w = e.world;
  for (let y = 20; y < w.h - 20; y++) {
    for (let x = 20; x < w.w - 20; x++) {
      let trees = 0;
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) if (w.feature[(y + dy) * w.w + x + dx] === Feature.Tree) trees++;
      if (trees >= 18 && e.forces.flammable(y * w.w + x) > 0.3) return { x: x + 0.5, y: y + 0.5 };
    }
  }
  throw new Error("no forest");
}

describe("forces", () => {
  it("fire spreads through a forest, burns out, and the ash grows back", () => {
    const e = Engine.create(128, 7, undefined, undefined, false);
    const { x, y } = forestTile(e);
    e.push({ c: "force", f: "fire", x, y, radius: 1 });
    let peak = 0;
    for (let t = 0; t < 900; t++) {
      e.step();
      peak = Math.max(peak, e.forces.fireCount);
    }
    expect(peak).toBeGreaterThan(20);
    for (let t = 0; t < 6000 && e.forces.fireCount; t++) e.step();
    expect(e.forces.fireCount).toBe(0);
    let ash = 0;
    for (let i = 0; i < e.world.n; i++) if (e.world.ground[i] === Ground.Ash) ash++;
    expect(ash).toBeGreaterThan(10);
    // Two years later the scars have grown back.
    for (let t = 0; t < 2700; t++) e.step();
    let left = 0;
    for (let i = 0; i < e.world.n; i++) if (e.world.ground[i] === Ground.Ash) left++;
    expect(left).toBeLessThan(ash);
  });

  it("rain puts fires out", () => {
    const e = Engine.create(128, 7, undefined, undefined, false);
    const { x, y } = forestTile(e);
    e.push({ c: "force", f: "fire", x, y, radius: 3 });
    for (let t = 0; t < 60; t++) e.step();
    expect(e.forces.fireCount).toBeGreaterThan(0);
    e.push({ c: "force", f: "rain", x, y, radius: 12 });
    for (let t = 0; t < 40; t++) e.step();
    expect(e.forces.fireCount).toBe(0);
  });

  it("a falling star leaves a crater and spares nothing under it", () => {
    const e = Engine.create(128, 31337);
    let c = 0;
    while (!e.civ.alive[c]) c++;
    const x = e.civ.x[c];
    const y = e.civ.y[c];
    const pop0 = e.civ.pop[c];
    const h0 = e.world.height[Math.floor(y) * 128 + Math.floor(x)];
    e.push({ c: "force", f: "meteor", x, y, radius: 2 });
    for (let t = 0; t < 60; t++) e.step();
    expect(e.world.height[Math.floor(y) * 128 + Math.floor(x)]).toBeLessThan(h0);
    for (let id = 0; id < e.ents.hi; id++) {
      if (e.ents.alive[id] && e.ents.born[id] < 45) expect(Math.hypot(e.ents.x[id] - x, e.ents.y[id] - y)).toBeGreaterThan(3);
    }
    expect(!e.civ.alive[c] || e.civ.pop[c] < pop0).toBe(true);
  });

  it("every force runs cleanly and is deterministic", () => {
    const all: ForceId[] = ["fire", "lightning", "bomb", "meteor", "acid", "quake", "tornado", "rain", "seeds", "blizzard", "volcano", "drought", "plague", "sinkhole", "ufo", "magnet", "bloom"];
    const run = () => {
      const e = Engine.create(128, 4242);
      for (let t = 0; t < 1500; t++) {
        if (t % 40 === 0) {
          const f = all[(t / 40) % all.length];
          e.push({ c: "force", f, x: 30 + ((t * 7) % 70), y: 30 + ((t * 13) % 70), radius: 3 });
        }
        e.step();
      }
      return e;
    };
    const a = run();
    const b = run();
    expect(a.ents.count).toBe(b.ents.count);
    expect(Buffer.from(a.world.height.buffer).equals(Buffer.from(b.world.height.buffer))).toBe(true);
    expect(a.forces.fireCount).toBe(b.forces.fireCount);
    for (let i = 0; i < a.world.n; i++) expect(Number.isFinite(a.world.height[i])).toBe(true);
    for (let id = 0; id < a.ents.hi; id++) {
      if (!a.ents.alive[id]) continue;
      expect(a.ents.x[id]).toBeGreaterThanOrEqual(0);
      expect(a.ents.x[id]).toBeLessThan(128);
    }
  });

  it("fires and storms survive a save and load", () => {
    const a = Engine.create(128, 7, undefined, undefined, false);
    const { x, y } = forestTile(a);
    a.push({ c: "force", f: "fire", x, y, radius: 2 });
    a.push({ c: "force", f: "tornado", x: 64, y: 64, radius: 2 });
    for (let t = 0; t < 120; t++) a.step();
    const b = decodeSnapshot(encodeSnapshot(a));
    expect(b.forces.fireCount).toBe(a.forces.fireCount);
    expect(b.forces.fxList()).toEqual(a.forces.fxList());
    for (let t = 0; t < 200; t++) {
      a.step();
      b.step();
    }
    expect(b.forces.fireCount).toBe(a.forces.fireCount);
    expect(b.ents.count).toBe(a.ents.count);
  });
});
