import { describe, expect, it } from "vitest";
import { PEOPLES, People } from "../src/content/peoples";
import { Civ } from "../src/sim/civ/civ";
import { growForces, wanted } from "../src/sim/civ/military";
import { Res } from "../src/sim/civ/types";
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
