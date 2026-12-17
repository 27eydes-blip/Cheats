import { describe, expect, it } from "vitest";
import { People } from "../src/content/peoples";
import { isWater } from "../src/sim/constants";
import { MAX_CITIES, Role } from "../src/sim/civ/types";
import { Engine } from "../src/sim/engine";
import { BAND_GIVE_UP } from "../src/sim/civ/civ";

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
    const ids: number[] = [];
    // Bands far from any town (where the map has filled up), one of every people.
    for (let k = 0; k < 4000 && placed < 6; k++) {
      const x = 20 + ((k * 197) % (W - 40));
      const y = 20 + ((k * 331) % (W - 40));
      if (isWater(e.world.ground[y * W + x]) || civ.nearestCity(x, y, 30) >= 0) continue;
      const band = civ.spawnBand(placed % 6, x + 0.5, y + 0.5);
      if (band.length) placed++;
      ids.push(...band);
    }
    expect(placed).toBeGreaterThan(0);
    const placedAt = civ.tick;
    for (let t = 0; t < 4800; t++) e.step();
    // Every placed band has settled; a voyager seen on the road again has since left with a new
    // band of emigrants from its adopted town.
    for (const i of ids) {
      if (!e.ents.alive[i] || e.ents.role[i] !== Role.Settler) continue;
      expect(civ.bandById(e.ents.home[i])!.start).toBeGreaterThan(placedAt);
    }
    expect(civ.bands.every((b) => civ.tick - b.start <= BAND_GIVE_UP + 30)).toBe(true);
  });
});
