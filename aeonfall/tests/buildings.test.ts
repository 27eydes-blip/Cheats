import { describe, expect, it } from "vitest";
import { People } from "../src/content/peoples";
import { cityArt, TIER_R } from "../src/render/citygen";
import { BUILDINGS, BUILDING_INDEX, MAX_BUILDINGS, NO_PROJECT, buildingCount, builtKeys, effects, nextBuilding, stepBuild } from "../src/sim/civ/buildings";
import { BASE_MAX_POP, Civ, GREAT_CITY_POP, METROPOLIS_POP } from "../src/sim/civ/civ";
import { TOWN_R } from "../src/sim/civ/founding";
import { NR, Res, TIER_NAMES } from "../src/sim/civ/types";
import { Feature, Ground, SEA_LEVEL } from "../src/sim/constants";
import { Rng } from "../src/sim/rng";
import { EntityPool, World } from "../src/sim/world";

function grassWorld(): World {
  const S = 128;
  const w = new World(S, S, 1);
  for (let i = 0; i < S * S; i++) {
    const x = i % S;
    w.height[i] = x < 8 ? SEA_LEVEL - 0.1 : SEA_LEVEL + 0.1;
    w.temp[i] = 0.6;
    w.moisture[i] = 0.5;
    w.ground[i] = x < 6 ? Ground.Ocean : x < 8 ? Ground.Shallow : Ground.Grass;
    w.riverDist[i] = 15;
    // Woods for timber, kept off the town sites.
    const y = Math.floor(i / S);
    if (x > 12 && (x + y) % 3 === 0 && Math.abs(x - 60) > 10) w.feature[i] = Feature.Tree;
  }
  return w;
}

const makeCiv = () => new Civ(grassWorld(), new EntityPool(4096), new Rng(3));

describe("town buildings", () => {
  it("every building has its own key, a known tier and art", () => {
    expect(BUILDINGS.length).toBeGreaterThanOrEqual(24);
    expect(BUILDINGS.length).toBeLessThanOrEqual(32);
    expect(new Set(BUILDINGS.map((b) => b.key)).size).toBe(BUILDINGS.length);
    for (const b of BUILDINGS) {
      expect(b.tier).toBeGreaterThanOrEqual(1);
      expect(b.tier).toBeLessThanOrEqual(7);
      expect(Object.keys(b.effect).length, b.key).toBeGreaterThan(0);
    }
    // A metropolis that has built everything draws each of them (if it has room) as a special.
    const all = BUILDINGS.filter((b) => !b.coast).map((b) => b.key);
    const seen = new Set<string>();
    for (let v = 0; v < 6; v++) {
      for (let k = 0; k < all.length; k += 4) {
        const a = cityArt("stonekin", 7, v, 0, { built: all.slice(k, k + 4) });
        for (const s of a.specials) seen.add(s);
      }
    }
    for (const key of all) expect(seen.has(key), key).toBe(true);
  });

  it("a town pays for a project, builds it over time and gets its effect", () => {
    const civ = makeCiv();
    const c = civ.foundCity(People.Greenfolk, 60, 60, 30);
    civ.pop[c] = 30;
    civ.updateTier(c);
    const k = c * NR;
    civ.res[k + Res.Timber] = 4;
    civ.res[k + Res.Goods] = 0;
    stepBuild(civ, c, false);
    expect(civ.buildKind[c], "too poor to start").toBe(NO_PROJECT);
    civ.res[k + Res.Timber] = 60;
    const want = nextBuilding(civ, c);
    expect(want).toBeGreaterThanOrEqual(0);
    stepBuild(civ, c, false);
    expect(civ.buildKind[c]).toBe(want + 1);
    expect(civ.res[k + Res.Timber]).toBeCloseTo(60 - BUILDINGS[want].cost, 3);
    let steps = 0;
    while (civ.buildKind[c] !== NO_PROJECT && steps < 400) {
      stepBuild(civ, c, false);
      steps++;
    }
    expect(civ.built[c] & (1 << want)).not.toBe(0);
    expect(steps).toBeGreaterThan(5);
    expect(civ.chronicle.some((e) => e.text.includes(BUILDINGS[want].name))).toBe(true);
    // The mill grinds more flour.
    civ.built[c] = 1 << BUILDING_INDEX.mill;
    expect(effects(civ, c).food).toBeGreaterThan(0);
  });

  it("war slows the work", () => {
    const run = (war: boolean) => {
      const civ = makeCiv();
      const c = civ.foundCity(People.Stonekin, 60, 60, 30);
      civ.updateTier(c);
      civ.res[c * NR + Res.Timber] = 60;
      stepBuild(civ, c, war);
      let n = 0;
      while (civ.buildKind[c] !== NO_PROJECT && n < 2000) {
        stepBuild(civ, c, war);
        n++;
      }
      return n;
    };
    expect(run(true)).toBeGreaterThan(run(false) * 2);
  });

  it("small towns run out of room: they must grow to build more", () => {
    const civ = makeCiv();
    const c = civ.foundCity(People.Greenfolk, 60, 60, 10);
    civ.updateTier(c);
    expect(civ.tier[c]).toBe(1);
    for (let n = 0; n < 4000; n++) {
      civ.res[c * NR + Res.Timber] = 200;
      stepBuild(civ, c, false);
    }
    expect(buildingCount(civ.built[c])).toBe(MAX_BUILDINGS[1]);
    for (const key of builtKeys(civ.built[c])) expect(BUILDINGS[BUILDING_INDEX[key]].tier).toBe(1);
    civ.pop[c] = 120;
    civ.updateTier(c);
    for (let n = 0; n < 8000; n++) {
      civ.res[c * NR + Res.Timber] = 200;
      stepBuild(civ, c, false);
    }
    expect(buildingCount(civ.built[c])).toBe(MAX_BUILDINGS[civ.tier[c]]);
    expect(MAX_BUILDINGS[civ.tier[c]]).toBeGreaterThan(MAX_BUILDINGS[1]);
  });

  it("towns build on their own as the world runs", () => {
    const civ = makeCiv();
    const a = civ.foundCity(People.Stonekin, 60, 40, 60);
    const b = civ.foundCity(People.Greenfolk, 60, 100, 60);
    // This bare test land grows little timber (no woodcutters walk it), so the stores are topped up.
    for (let t = 0; t < 1200 * 4; t++) {
      if (t % 300 === 0) for (const c of [a, b]) civ.res[c * NR + Res.Timber] = Math.max(civ.res[c * NR + Res.Timber], 60);
      civ.step(t);
    }
    expect(buildingCount(civ.built[a]) + buildingCount(civ.built[b])).toBeGreaterThan(2);
  });
});

describe("bigger towns", () => {
  it("towns can grow to three times the old 420 cap", () => {
    expect(BASE_MAX_POP).toBe(420 * 3);
    const civ = makeCiv();
    const c = civ.foundCity(People.Stonekin, 60, 60, 30);
    expect(civ.maxPop(c)).toBeGreaterThanOrEqual(1000);
  });

  it("great cities and metropolises are new tiers with wider streets", () => {
    const civ = makeCiv();
    const a = civ.foundCity(People.Stonekin, 60, 30, 30);
    const b = civ.foundCity(People.Stonekin, 60, 90, 30);
    civ.pop[a] = GREAT_CITY_POP + 10;
    civ.pop[b] = METROPOLIS_POP + 10;
    civ.updateTier(a);
    civ.updateTier(b);
    expect(TIER_NAMES[civ.tier[a]]).toBe("Great City");
    expect(TIER_NAMES[civ.tier[b]]).toBe("Metropolis");
    expect(TOWN_R[7]).toBeGreaterThan(TOWN_R[6]);
    expect(TOWN_R[6]).toBeGreaterThan(TOWN_R[5]);
    expect(TIER_R[7]).toBeGreaterThan(TIER_R[5]);
    const area = (t: number) => {
      const s = cityArt("tidewrights", t, 2, 1);
      let n = 0;
      for (const p of s.px) if (p >>> 24 >= 128) n++;
      return n;
    };
    expect(area(6)).toBeGreaterThan(area(5));
    expect(area(7)).toBeGreaterThan(area(6));
  });
});
