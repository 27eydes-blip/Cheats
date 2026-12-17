import { describe, expect, it } from "vitest";
import { PEOPLES, People, seafaring } from "../src/content/peoples";
import { Civ } from "../src/sim/civ/civ";
import { growForces, wanted } from "../src/sim/civ/military";
import { RelTier, Res } from "../src/sim/civ/types";
import { defenseMul, tryRaid } from "../src/sim/civ/war";
import { maybeWar } from "../src/sim/civ/relations";
import { Ground } from "../src/sim/constants";
import { Rng } from "../src/sim/rng";
import { EntityPool, World } from "../src/sim/world";

/** A flat green world. */
function flatWorld(): World {
  const w = new World(128, 128, 1);
  w.ground.fill(Ground.Grass);
  w.height.fill(0.55);
  return w;
}

describe("great powers", () => {
  it("a well-run country builds a far bigger air force, and fields more planes", () => {
    const civ = new Civ(flatWorld(), new EntityPool(4096), new Rng(3));
    const a = civ.foundCity(People.Stonekin, 30, 30, 100);
    const b = civ.foundCity(People.Stonekin, 90, 90, 100);
    civ.era[a] = civ.era[b] = 2;
    civ.power[a] = 1;
    for (let k = 0; k < 400; k++) {
      growForces(civ, a, false);
      growForces(civ, b, false);
    }
    expect(civ.air[a]).toBeGreaterThan(civ.air[b] * 3);
    expect(wanted(civ, a, 1)).toBeGreaterThan(wanted(civ, b, 1));
    expect(wanted(civ, a, 1)).toBeGreaterThan(6);
  });

  it("rankings name a great power only when wealth, order, research and size line up", () => {
    const civ = new Civ(flatWorld(), new EntityPool(4096), new Rng(4));
    const a = civ.foundCity(People.Gildborn, 20, 20, 120);
    const a2 = civ.foundCity(People.Gildborn, 20, 70, 120);
    const a3 = civ.foundCity(People.Gildborn, 70, 20, 120);
    const f = civ.foundCity(People.Mirefolk, 100, 100, 120);
    civ.politics.join(civ.politics.polityOf(a)!, a2);
    civ.politics.join(civ.politics.polityOf(a)!, a3);
    for (const c of [a, a2, a3, f]) {
      civ.era[c] = 3;
      civ.unrest[c] = 0;
      for (let r = 0; r < 7; r++) civ.prod[c * 7 + r] = 1;
    }
    for (let k = 0; k < 6; k++) civ.rank();
    const row = (c: number) => civ.rankings.find((r) => r.cities.includes(c))!;
    expect(row(a).great).toBe(true);
    expect(row(f).great).toBe(false); // a poor town is not one, however big
    expect(civ.power[a2]).toBeGreaterThan(0.5);
  });
});

describe("the poor and the rich", () => {
  function twin(p: number, q: number) {
    const civ = new Civ(flatWorld(), new EntityPool(4096), new Rng(5));
    const a = civ.foundCity(p, 30, 60, 40);
    const b = civ.foundCity(q, 95, 60, 40);
    for (let k = 0; k < 120; k++) {
      for (const c of [a, b]) {
        civ.res[c * 7 + Res.Food] = 60;
        civ.updateCity(c);
      }
    }
    civ.rank();
    const gdp = (c: number) => civ.rankings.find((r) => r.cities.includes(c))!.gdp;
    return { civ, a, b, gdp };
  }

  it("Mirefolk are poor but thriving: more births and a happier town than the Greenfolk, for far less wealth", () => {
    const { civ, a, b, gdp } = twin(People.Mirefolk, People.Greenfolk);
    expect(PEOPLES[People.Mirefolk].key).toBe("mirefolk");
    expect(civ.birthW[a]).toBeGreaterThan(civ.birthW[b] * 1.5);
    expect(civ.happiness[a]).toBeGreaterThan(civ.happiness[b]);
    expect(gdp(a)).toBeLessThan(gdp(b) * 0.6);
    expect(civ.maxPop(a)).toBeGreaterThan(civ.maxPop(b));
  });

  it("Gildborn are super rich: GDP many times a same-sized town's, with fewer children", () => {
    const { civ, a, b, gdp } = twin(People.Gildborn, People.Stonekin);
    expect(gdp(a)).toBeGreaterThan(gdp(b) * 2);
    expect(civ.birthW[a]).toBeLessThan(civ.birthW[b]);
    expect(civ.res[a * 7 + Res.Goods]).toBeGreaterThan(civ.res[b * 7 + Res.Goods]);
  });
});

describe("scholars, sea raiders and sky monks", () => {
  it("Lumenari research more than twice as fast as Stonekin smiths", () => {
    const civ = new Civ(flatWorld(), new EntityPool(4096), new Rng(6));
    const l = civ.foundCity(People.Lumenari, 30, 30, 80);
    const s = civ.foundCity(People.Stonekin, 95, 95, 80);
    for (let k = 0; k < 50; k++) {
      growForces(civ, l, false);
      growForces(civ, s, false);
    }
    expect(civ.tech[l]).toBeGreaterThan(civ.tech[s] * 2);
  });

  it("Saltreavers are seafarers and raid weak neighbours", () => {
    expect(seafaring(People.Saltreavers)).toBe(true);
    expect(seafaring(People.Tidewrights)).toBe(true);
    expect(seafaring(People.Lumenari)).toBe(false);
    const civ = new Civ(flatWorld(), new EntityPool(4096), new Rng(7));
    const r = civ.foundCity(People.Saltreavers, 30, 60, 80);
    const v = civ.foundCity(People.Mirefolk, 70, 60, 20);
    civ.army[r] = 20;
    civ.army[v] = 1;
    civ.tick = 10_000;
    tryRaid(civ, r, false);
    expect(civ.raids.some((x) => x.a === r && x.b === v)).toBe(true);
  });

  it("Cloudsworn wards hold where others fall, and the monks never start a war", () => {
    const civ = new Civ(flatWorld(), new EntityPool(4096), new Rng(8));
    const m = civ.foundCity(People.Cloudsworn, 30, 30, 80);
    const s = civ.foundCity(People.Stonekin, 95, 95, 80);
    civ.tier[m] = civ.tier[s] = 3;
    expect(defenseMul(civ, m)).toBeGreaterThan(defenseMul(civ, s));
    // A blood feud with a far weaker neighbour, for years: raiders strike, the monks never do.
    const feud = (p: number) => {
      const c2 = new Civ(flatWorld(), new EntityPool(4096), new Rng(9));
      const a = c2.foundCity(p, 30, 60, 80);
      const b = c2.foundCity(People.Stonekin, 75, 60, 80);
      c2.army[a] = 60;
      c2.army[b] = 1;
      c2.tick = 20 * 1200;
      for (let k = 0; k < 600 && !c2.wars.length; k++) maybeWar(c2, a, b, RelTier.Feud, -100);
      return c2.wars.length;
    };
    expect(feud(People.Saltreavers)).toBe(1);
    expect(feud(People.Cloudsworn)).toBe(0);
  });
});
