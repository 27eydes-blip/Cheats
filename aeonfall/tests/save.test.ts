import { describe, expect, it } from "vitest";
import { deflate, fromShareString, inflate, toShareString } from "../src/save/codec";
import { SNAPSHOT_VERSION, decodeSnapshot, encodeSnapshot, readHeader } from "../src/save/snapshot";
import { Engine } from "../src/sim/engine";
import type { Command } from "../src/sim/protocol";

const eq = (a: ArrayBufferView, b: ArrayBufferView) =>
  Buffer.from(a.buffer, a.byteOffset, a.byteLength).equals(Buffer.from(b.buffer, b.byteOffset, b.byteLength));

function meddle(e: Engine, t: number) {
  const cmds: Command[] = [
    { c: "brush", power: "raise", x: 60.5, y: 64.5, radius: 3, shape: "circle" },
    { c: "spawn", species: 0, x: 64.5, y: 64.5, count: 4 },
    { c: "brush", power: "water", x: 70.5, y: 60.5, radius: 2, shape: "square" },
  ];
  if (t % 150 === 0) e.push(cmds[(t / 150) % cmds.length]);
}

describe("snapshots", () => {
  it("round-trips every layer, entity and counter", () => {
    const a = Engine.create(128, 4242);
    a.label = "amber-isle-101";
    for (let t = 0; t < 400; t++) {
      meddle(a, t);
      a.step();
    }
    const bytes = encodeSnapshot(a);
    const h = readHeader(bytes);
    expect(h.v).toBe(SNAPSHOT_VERSION);
    expect(h.label).toBe("amber-isle-101");
    const b = decodeSnapshot(bytes);
    expect(b.tick).toBe(a.tick);
    expect(b.label).toBe(a.label);
    for (const k of ["height", "moisture", "temp", "ground", "feature", "river", "cover", "riverDist"] as const) {
      expect(eq(a.world[k], b.world[k]), k).toBe(true);
    }
    expect(b.ents.count).toBe(a.ents.count);
    expect(eq(a.ents.x.subarray(0, a.ents.hi), b.ents.x.subarray(0, b.ents.hi))).toBe(true);
    expect(b.rngAgents.getState()).toEqual(a.rngAgents.getState());
    expect(b.sched).toEqual(a.sched);
  });

  it("a restored world continues exactly like the original", () => {
    const a = Engine.create(128, 77);
    for (let t = 0; t < 300; t++) {
      meddle(a, t);
      a.step();
    }
    const b = decodeSnapshot(encodeSnapshot(a));
    for (let t = 300; t < 1500; t++) {
      meddle(a, t);
      meddle(b, t);
      a.step();
      b.step();
    }
    expect(eq(a.world.height, b.world.height)).toBe(true);
    expect(eq(a.world.river, b.world.river)).toBe(true);
    expect(eq(a.world.cover, b.world.cover)).toBe(true);
    expect(eq(a.ents.x, b.ents.x)).toBe(true);
    expect(eq(a.ents.y, b.ents.y)).toBe(true);
    expect(b.ents.count).toBe(a.ents.count);
  });

  it("peoples, cities, relations and roads survive a save and continue identically", () => {
    const a = Engine.create(128, 2024);
    for (let t = 0; t < 4000; t++) a.step();
    expect(a.civ.cityCount()).toBeGreaterThan(0);
    const b = decodeSnapshot(encodeSnapshot(a));
    expect(b.civ.cityCount()).toBe(a.civ.cityCount());
    expect(eq(a.civ.factors, b.civ.factors)).toBe(true);
    expect(eq(a.world.road, b.world.road)).toBe(true);
    expect(b.civ.routes.length).toBe(a.civ.routes.length);
    expect(b.civ.chronicle.length).toBe(a.civ.chronicle.length);
    for (let t = 0; t < 3000; t++) {
      a.step();
      b.step();
    }
    expect(eq(a.civ.pop, b.civ.pop)).toBe(true);
    expect(eq(a.civ.score, b.civ.score)).toBe(true);
    expect(eq(a.civ.res, b.civ.res)).toBe(true);
    expect(eq(a.world.road, b.world.road)).toBe(true);
    expect(eq(a.ents.x, b.ents.x)).toBe(true);
    expect(b.civ.chronicle.map((e) => e.text)).toEqual(a.civ.chronicle.map((e) => e.text));
  });

  it("compresses and survives a share string round trip", async () => {
    const a = Engine.create(128, 3);
    const raw = encodeSnapshot(a);
    const packed = await deflate(raw);
    expect(packed.length).toBeLessThan(raw.length);
    const str = toShareString(packed);
    expect(str.startsWith("AEON1:")).toBe(true);
    // Chat apps wrap long text: whitespace must be ignored.
    const wrapped = str.replace(/(.{80})/g, "$1\n");
    const back = await inflate(fromShareString(wrapped));
    expect(eq(back, raw)).toBe(true);
    expect(decodeSnapshot(back).world.seed).toBe(a.world.seed);
  });

  it("rejects things that are not worlds", () => {
    expect(() => fromShareString("hello")).toThrow(/AEON1/);
    expect(() => decodeSnapshot(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]))).toThrow(/snapshot/);
    const bytes = encodeSnapshot(Engine.create(64, 1));
    new DataView(bytes.buffer).setUint32(4, SNAPSHOT_VERSION + 1, true);
    expect(() => decodeSnapshot(bytes)).toThrow(/newer/);
  });
});
