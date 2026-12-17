import { describe, expect, it } from "vitest";
import { PEOPLES } from "../src/content/peoples";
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
        } else if (roll < 0.82) {
          e.push({ c: "spawn", species: r.int(4), x: r.range(0, 128), y: r.range(0, 128), count: 1 + r.int(5) });
        } else if (roll < 0.86) {
          e.push({ c: "settlers", people: r.int(5), x: r.range(0, 128), y: r.range(0, 128) });
        } else if (roll < 0.9) {
          const acts = ["gift", "bless", "curse", "rumor", "marriage", "incite", "peace"] as const;
          e.push({ c: "divine", act: r.pick(acts), a: r.int(64), b: r.int(64) });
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
    // Peoples & cities: every number finite, and history kept being written.
    const civ = e.civ;
    for (const [k, arr] of Object.entries(civ.arrays())) {
      for (let i = 0; i < arr.length; i++) {
        if (!Number.isFinite(arr[i])) throw new Error(`civ.${k}[${i}] = ${arr[i]}`);
      }
    }
    for (let c = 0; c < 64; c++) {
      if (!civ.alive[c]) continue;
      expect(civ.pop[c]).toBeGreaterThan(0);
      expect(civ.happiness[c]).toBeGreaterThanOrEqual(0);
      expect(civ.happiness[c]).toBeLessThanOrEqual(1);
      expect(civ.score[c * 64 + ((c + 1) % 64)]).toBeGreaterThanOrEqual(-100);
    }
    expect(civ.chronicle.length).toBeGreaterThan(100);
    expect(ents.count).toBeLessThanOrEqual(ents.cap);
    expect(e.tick).toBe(TICKS);
  });

  it("across 10 seeds, peoples form at least one alliance and fight at least one war", { timeout: 2_400_000 }, () => {
    let alliances = 0;
    let wars = 0;
    const peoplesSeen = new Set<number>();
    for (let seed = 1; seed <= 10; seed++) {
      // The game's own 512-tile worlds: cities stand 40 tiles apart, so smaller maps hold
      // too few of them for alliances between peoples to be a fair expectation.
      // Births are a slow world-wide budget (75 people per 3 minutes), so peoples need about
      // half an hour of game time to spread out and meet.
      const e = Engine.create(512, seed * 7919);
      const civ = e.civ;
      let warsSeen = 0;
      for (let t = 0; t < 36_000; t++) {
        e.step();
        if (t % 300 === 0) {
          warsSeen = Math.max(warsSeen, civ.wars.length);
          for (let a = 0; a < 64; a++) {
            if (!civ.alive[a]) continue;
            peoplesSeen.add(civ.people[a]);
            for (let b = a + 1; b < 64; b++) {
              if (civ.alive[b] && civ.people[a] !== civ.people[b] && civ.tierBetween(a, b) === 2) alliances++;
            }
          }
        }
      }
      wars += civ.chronicle.filter((ev) => ev.kind === "war").length + warsSeen;
    }
    expect(peoplesSeen.size).toBe(PEOPLES.length);
    expect(alliances).toBeGreaterThan(0);
    expect(wars).toBeGreaterThan(0);
  });
});
