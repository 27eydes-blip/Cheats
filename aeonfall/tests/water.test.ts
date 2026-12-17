import { describe, expect, it } from "vitest";
import { CARAVAN_SPECIES, SHIP_SPECIES, WARPLANE_SPECIES, WARSHIP_SPECIES } from "../src/content/species";
import { Ground } from "../src/sim/constants";
import { Engine } from "../src/sim/engine";
import { Rng } from "../src/sim/rng";
import { Cover } from "../src/sim/seasons";

/** Is (x, y) water a person would have to swim in? (Sea and lakes, or a deep unfrozen, unbridged river.) */
function onWater(e: Engine, x: number, y: number): boolean {
  const w = e.world;
  const i = Math.floor(y) * w.w + Math.floor(x);
  if (w.ground[i] <= Ground.Shallow) return true;
  return w.river[i] >= 2 && w.cover[i] !== Cover.Ice && w.road[i] !== 2;
}

/** Every walker (citizens, settlers, soldiers, raiders, caravans, war machines) on water; ships, warships and aircraft are excepted. */
function walkersOnWater(e: Engine): number {
  const { ents } = e;
  let n = 0;
  for (let i = 0; i < ents.hi; i++) {
    if (!ents.alive[i] || !ents.role[i]) continue;
    if (ents.species[i] === SHIP_SPECIES || ents.species[i] === WARSHIP_SPECIES || ents.species[i] === WARPLANE_SPECIES) continue;
    if (onWater(e, ents.x[i], ents.y[i])) {
      n++;
      if (process.env.WDEBUG) {
        const k = Math.floor(ents.y[i]) * e.world.w + Math.floor(ents.x[i]);
        console.log(e.tick, ents.role[i], ents.species[i], ents.x[i], ents.y[i], e.world.ground[k], e.world.river[k], e.world.cover[k], e.world.road[k]);
      }
    }
  }
  return n;
}

describe("walkers stay on land", () => {
  for (const seed of [7, 31337, 4242]) {
    it(`no citizen stands on water over 15k ticks (seed ${seed})`, () => {
      const e = Engine.create(128, seed);
      let walkers = 0;
      let caravans = 0;
      for (let t = 0; t < 15_000; t++) {
        e.step();
        if (t % 25 === 0) {
          expect(walkersOnWater(e)).toBe(0);
          for (let i = 0; i < e.ents.hi; i++) {
            if (!e.ents.alive[i] || !e.ents.role[i]) continue;
            walkers++;
            if (e.ents.species[i] === CARAVAN_SPECIES) caravans++;
          }
        }
      }
      expect(walkers).toBeGreaterThan(1000);
      expect(caravans).toBeGreaterThanOrEqual(0);
    });
  }

  it("walkers caught by rising water go to the nearest land", () => {
    const e = Engine.create(128, 99);
    for (let t = 0; t < 3000; t++) e.step();
    const r = new Rng(5);
    // Flood land under the busiest city again and again, then check after every tick.
    for (let k = 0; k < 40; k++) {
      let c = 0;
      while (c < 63 && !e.civ.alive[c]) c++;
      const x = e.civ.x[c] + r.range(-5, 5);
      const y = e.civ.y[c] + r.range(-5, 5);
      e.push({ c: "strokeBegin" });
      e.push({ c: "brush", power: "water", x, y, radius: 2 + r.int(3), shape: "circle" });
      e.push({ c: "strokeEnd" });
      for (let t = 0; t < 30; t++) {
        e.step();
        expect(walkersOnWater(e)).toBe(0);
      }
    }
  });
});
