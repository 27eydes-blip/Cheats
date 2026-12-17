import { describe, expect, it } from "vitest";
import { People } from "../src/content/peoples";
import { isWater } from "../src/sim/constants";
import { MAX_CITIES, Role } from "../src/sim/civ/types";
import { Engine } from "../src/sim/engine";

function settlers(e: Engine): number {
  let n = 0;
  for (let i = 0; i < e.ents.hi; i++) if (e.ents.alive[i] && e.ents.role[i] === Role.Settler) n++;
  return n;
}

describe("voyagers", () => {
  it("set down in a nation, they join its nearest town and take up a trade", () => {
    const e = Engine.create(512, 7);
    for (let t = 0; t < 3000; t++) e.step();
    const civ = e.civ;
    const c = [...Array(MAX_CITIES).keys()].find((k) => civ.alive[k])!;
    const people = civ.people[c] === People.Tidewrights ? People.Stonekin : People.Tidewrights;
    const ids = civ.spawnBand(people, civ.x[c] + 6, civ.y[c] + 2);
    expect(ids.length).toBeGreaterThan(0);
    for (const i of ids) {
      expect(e.ents.role[i]).toBe(Role.Citizen);
      expect(e.ents.home[i]).toBe(c);
    }
    expect(civ.bands.length).toBe(0);
    // They live on as townsfolk: after a while most are at a trade, none have wandered off as settlers.
    for (let t = 0; t < 1200; t++) e.step();
    const alive = ids.filter((i) => e.ents.alive[i]);
    expect(alive.length).toBeGreaterThan(0);
    for (const i of alive) {
      expect(e.ents.role[i]).toBe(Role.Citizen);
      expect(e.ents.home[i]).toBe(c);
    }
  });

  it("in a crowded world, no band wanders for ever: each founds a town or joins one", () => {
    const e = Engine.create(512, 7);
    for (let t = 0; t < 30000; t++) e.step();
    const civ = e.civ;
    const W = e.world.w;
    let placed = 0;
    // Bands far from any town (where the map has filled up), one of every people.
    for (let k = 0; k < 4000 && placed < 6; k++) {
      const x = 20 + ((k * 197) % (W - 40));
      const y = 20 + ((k * 331) % (W - 40));
      if (isWater(e.world.ground[y * W + x]) || civ.nearestCity(x, y, 30) >= 0) continue;
      if (civ.spawnBand(placed % 6, x + 0.5, y + 0.5).length) placed++;
    }
    expect(placed).toBeGreaterThan(0);
    for (let t = 0; t < 4800; t++) e.step();
    expect(settlers(e)).toBe(0);
    expect(civ.bands.length).toBe(0);
  });
});
