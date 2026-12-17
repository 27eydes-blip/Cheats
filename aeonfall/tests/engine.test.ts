import { ENT_STRIDE } from "../src/sim/constants";
import { describe, expect, it } from "vitest";
import { Engine } from "../src/sim/engine";
import { Ground, isWater } from "../src/sim/constants";
import type { Command } from "../src/sim/protocol";

function landTile(e: Engine): [number, number] {
  const w = e.world;
  for (let y = w.h >> 1; y < w.h; y++)
    for (let x = w.w >> 1; x < w.w; x++) {
      const g = w.ground[y * w.w + x];
      if (!isWater(g) && g !== Ground.Lava && g < Ground.Hills) return [x + 0.5, y + 0.5];
    }
  throw new Error("no land");
}

describe("Engine", () => {
  it("raise brush lifts terrain and undo restores it exactly", () => {
    const e = Engine.create(128, 11);
    const before = e.world.height.slice();
    const groundBefore = e.world.ground.slice();
    const [x, y] = landTile(e);
    e.push({ c: "strokeBegin" });
    for (let k = 0; k < 5; k++) e.push({ c: "brush", power: "raise", x, y, radius: 3, shape: "circle" });
    e.push({ c: "strokeEnd" });
    e.step();
    const i = Math.floor(y) * e.world.w + Math.floor(x);
    expect(e.world.height[i]).toBeGreaterThan(before[i]);
    expect(e.undo.stack.length).toBe(1);
    e.push({ c: "undo" });
    e.step();
    expect(Buffer.from(e.world.height.buffer).equals(Buffer.from(before.buffer))).toBe(true);
    expect(Buffer.from(e.world.ground).equals(Buffer.from(groundBefore))).toBe(true);
    expect(e.undo.stack.length).toBe(0);
  });

  it("marks touched tiles dirty for the renderer", () => {
    // No peoples: a road built on the same tick would also (rightly) be dirty.
    const e = Engine.create(64, 3, undefined, undefined, false);
    e.world.clearDirty();
    e.push({ c: "brush", power: "sand", x: 32.5, y: 32.5, radius: 2, shape: "square" });
    e.step();
    const d = e.world.drainDirty();
    expect(d.idx.length).toBe(25);
    expect([...d.ground].every((g) => g === Ground.Sand)).toBe(true);
    expect(e.world.pendingDirty).toBe(0);
  });

  it("spawns creatures, and undo removes them", () => {
    const e = Engine.create(128, 5, undefined, undefined, false);
    const n0 = e.ents.count;
    const [x, y] = landTile(e);
    e.push({ c: "spawn", species: 0, x, y, count: 3 });
    e.step();
    expect(e.ents.count).toBeGreaterThan(n0);
    e.push({ c: "undo" });
    e.step();
    expect(e.ents.count).toBe(n0);
  });

  it("lava kills creatures standing on it", () => {
    const e = Engine.create(128, 5, undefined, undefined, false);
    const [x, y] = landTile(e);
    const id = e.ents.spawn(0, x, y);
    expect(id).toBeGreaterThanOrEqual(0);
    e.push({ c: "brush", power: "lava", x, y, radius: 4, shape: "circle" });
    for (let k = 0; k < 3; k++) e.step();
    expect(e.ents.alive[id]).toBe(0);
  });

  it("replays identically from the same seed and command log", () => {
    const run = () => {
      const e = Engine.create(128, 2024);
      const cmds: Command[] = [
        { c: "brush", power: "raise", x: 60.5, y: 60.5, radius: 4, shape: "spray" },
        { c: "spawn", species: 1, x: 64.5, y: 64.5, count: 5 },
        { c: "brush", power: "forest", x: 70.5, y: 70.5, radius: 6, shape: "circle" },
      ];
      for (let t = 0; t < 600; t++) {
        if (t % 200 === 0) e.push(cmds[(t / 200) % cmds.length]);
        e.step();
      }
      return e;
    };
    const a = run();
    const b = run();
    expect(Buffer.from(a.ents.x.buffer).equals(Buffer.from(b.ents.x.buffer))).toBe(true);
    expect(Buffer.from(a.world.height.buffer).equals(Buffer.from(b.world.height.buffer))).toBe(true);
    expect(Buffer.from(a.world.feature).equals(Buffer.from(b.world.feature))).toBe(true);
  });

  it("packs entities for rendering", () => {
    const e = Engine.create(64, 9);
    e.step();
    const out = e.ents.pack();
    expect(out.length).toBe(e.ents.count * ENT_STRIDE);
    // The last field is the slot id, so the UI can follow one creature or person.
    for (let o = 0; o < out.length; o += ENT_STRIDE) expect(e.ents.alive[out[o + ENT_STRIDE - 1]]).toBe(1);
  });
});
