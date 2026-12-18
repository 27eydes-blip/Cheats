import { describe, expect, it } from "vitest";
import { People } from "../src/content/peoples";
import { Civ } from "../src/sim/civ/civ";
import { gloamSeason } from "../src/sim/civ/gloam";
import { CAP, GREAT, MIL_SCALE } from "../src/sim/civ/military";
import { NR, Res } from "../src/sim/civ/types";
import { FIELD_MAX } from "../src/sim/civ/war";
import { Ground, SEA_LEVEL } from "../src/sim/constants";
import { Engine } from "../src/sim/engine";
import { Rng } from "../src/sim/rng";
import { EntityPool, World } from "../src/sim/world";

/** Flat, temperate land with a river. */
function plainWorld(): World {
  const S = 128;
  const w = new World(S, S, 1);
  for (let i = 0; i < S * S; i++) {
    w.height[i] = SEA_LEVEL + 0.1;
    w.temp[i] = 0.5;
    w.moisture[i] = 0.5;
    w.ground[i] = Ground.Grass;
    const x = i % S;
    if (x === 60) w.river[i] = 1;
    w.riverDist[i] = Math.min(15, Math.abs(x - 60));
  }
  return w;
}
const makeCiv = () => new Civ(plainWorld(), new EntityPool(4096), new Rng(3));

describe("people only die in war", () => {
  it("a starving town stops growing but loses no one", () => {
    const civ = makeCiv();
    const c = civ.foundCity(People.Stonekin, 30, 30, 120);
    for (let k = 0; k < 40; k++) {
      civ.res[c * NR + Res.Food] = 0;
      civ.tick += 30;
      const before = civ.pop[c];
      civ.updateCity(c);
      expect(civ.pop[c]).toBeGreaterThanOrEqual(before);
    }
    expect(civ.pop[c]).toBeGreaterThanOrEqual(120);
  });

  it("plague, would-be refugees and the rim's castaways take no one from a town", () => {
    const civ = makeCiv();
    const a = civ.foundCity(People.Greenfolk, 30, 30, 100);
    civ.foundCity(People.Gloamkin, 100, 100, 30);
    const env = (civ.politics as unknown as { env: { plague?: (c: number, f: number) => void; flee?: (c: number, n: number) => void } }).env;
    const h = civ.happiness[a];
    env.plague?.(a, 0.2);
    expect(civ.pop[a]).toBe(100);
    expect(civ.happiness[a]).toBeLessThan(h);
    env.flee?.(a, 30);
    expect(civ.pop[a]).toBe(100);
    civ.unrest[a] = 0.9;
    gloamSeason(civ);
    expect(civ.pop[a]).toBe(100);
  });

  it("over 15 years of a whole world, every loss of people is a war loss", () => {
    const e = Engine.create(256, 4);
    const civ = e.civ as unknown as { pop: Float32Array; alive: Uint8Array };
    const real = civ.pop;
    const causes = new Set<string>();
    civ.pop = new Proxy(real, {
      set(t, k, v) {
        if (typeof k === "string" && /^\d+$/.test(k)) {
          const i = +k;
          if (v < t[i] - 1e-6 && civ.alive[i]) causes.add((new Error().stack ?? "").split("\n")[2]?.trim().split(" ")[1] ?? "?");
        }
        (t as unknown as Record<string, number>)[k as string] = v;
        return true;
      },
      get(t, k) {
        const v = (t as unknown as Record<string | symbol, unknown>)[k];
        return typeof v === "function" ? (v as (...a: unknown[]) => unknown).bind(t) : v;
      },
    });
    for (let t = 0; t < 1200 * 15; t++) e.step();
    // War: battles, fights, conquest, prisoners. Settlers leaving found a new town of the same
    // nation (they are not lost); foundCity resets a reused slot.
    const allowed = new Set(["stepWars", "stepFight", "conquer", "cruelToPrisoners", "Civ.updateCity", "Civ.foundCity", "takeLosses"]);
    expect([...causes].filter((c) => !allowed.has(c))).toEqual([]);
  }, 300_000);
});

describe("unlimited civilians", () => {
  it("a town far past its comfortable size keeps growing, and is fed", () => {
    const civ = makeCiv();
    const c = civ.foundCity(People.Stonekin, 30, 30, 100);
    civ.pop[c] = civ.maxPop(c) * 3;
    expect(civ.intensity(c)).toBeCloseTo(3);
    const before = civ.pop[c];
    civ.birthW[c] = 1;
    for (let k = 0; k < 50; k++) civ.births();
    expect(civ.pop[c]).toBeGreaterThan(before);
    // It works its land three times as hard, so its food keeps pace with its people.
    civ.res[c * NR + Res.Food] = civ.pop[c];
    civ.tick = 600;
    civ.updateCity(c);
    expect(civ.prod[c * NR + Res.Food]).toBeGreaterThan(0);
    expect(civ.pop[c]).toBeGreaterThanOrEqual(before);
  });
});

describe("bigger militaries", () => {
  it("field twice the strength and more units", () => {
    expect(MIL_SCALE).toBe(2);
    expect(CAP.ship).toBeGreaterThanOrEqual(7);
    expect(CAP.plane).toBeGreaterThanOrEqual(6);
    expect(CAP.tank).toBeGreaterThanOrEqual(6);
    expect(GREAT.plane).toBeGreaterThanOrEqual(16);
    expect(FIELD_MAX).toBeGreaterThanOrEqual(24);
    const civ = makeCiv();
    const c = civ.foundCity(People.Stonekin, 30, 30, 100);
    expect(civ.army[c]).toBeCloseTo(100 * 0.1 * MIL_SCALE);
  });
});
