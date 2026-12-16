import { describe, expect, it } from "vitest";
import { Rng, hash2, hashSeed } from "../src/sim/rng";

describe("Rng", () => {
  it("is deterministic per seed", () => {
    const a = new Rng(1234);
    const b = new Rng(1234);
    for (let i = 0; i < 1000; i++) expect(a.nextU32()).toBe(b.nextU32());
  });

  it("differs across seeds and streams", () => {
    expect(new Rng(1).nextU32()).not.toBe(new Rng(2).nextU32());
    expect(new Rng(1, 0).nextU32()).not.toBe(new Rng(1, 1).nextU32());
  });

  it("stays in range and is roughly uniform", () => {
    const r = new Rng(99);
    const buckets = new Array(10).fill(0);
    for (let i = 0; i < 100_000; i++) {
      const v = r.next();
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
      buckets[Math.floor(v * 10)]++;
    }
    for (const b of buckets) expect(Math.abs(b - 10_000)).toBeLessThan(500);
  });

  it("forks reproducibly and save/restores state", () => {
    const a = new Rng(7).fork("agents");
    const b = new Rng(7).fork("agents");
    expect(a.next()).toBe(b.next());
    const s = a.getState();
    const x = a.next();
    a.setState(s);
    expect(a.next()).toBe(x);
  });

  it("hashes stably", () => {
    expect(hashSeed("amber-isle-101")).toBe(hashSeed("amber-isle-101"));
    expect(hash2(3, 4, 5)).toBe(hash2(3, 4, 5));
    expect(hash2(3, 4, 5)).not.toBe(hash2(4, 3, 5));
  });
});
