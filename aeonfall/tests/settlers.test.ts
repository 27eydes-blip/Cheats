import { describe, expect, it } from "vitest";
import { People } from "../src/content/peoples";
import { SEA_LEVEL } from "../src/sim/constants";
import { Engine } from "../src/sim/engine";
import { ST_INDOORS, walkerCap } from "../src/sim/civ/people";
import { Role } from "../src/sim/civ/types";

/** A small world with no peoples yet, and a dry spot near the middle. */
function setup() {
  const e = Engine.create(128, 11, undefined, undefined, false);
  const w = e.world;
  let x = 64, y = 64;
  for (let r = 0; r < 60 && w.height[(y | 0) * w.w + (x | 0)] <= SEA_LEVEL + 0.03; r++) {
    x = 64 + Math.cos(r) * r * 0.8;
    y = 64 + Math.sin(r) * r * 0.8;
  }
  return { e, x, y };
}

const towns = (e: Engine) => e.civ.alive.reduce((n, a) => n + a, 0);

/** Every removal of a townsperson that did not walk indoors first (fights aside). */
function watchStreetVanish(e: Engine): string[] {
  const out: string[] = [];
  const kill0 = e.ents.kill.bind(e.ents);
  (e.ents as unknown as { kill: (id: number) => void }).kill = (id: number) => {
    if (e.ents.alive[id] && e.ents.role[id] === Role.Citizen && e.ents.state[id] !== ST_INDOORS) {
      const st = new Error().stack ?? "";
      if (!/stepFight|battle/.test(st)) out.push(st.split("\n")[2]?.trim() ?? "?");
    }
    kill0(id);
  };
  return out;
}

describe("placed people", () => {
  it("small towns show every townsperson, up to six", () => {
    const { e } = setup();
    const civ = e.civ;
    const c = civ.foundCity(People.Stonekin, 64, 64, 5);
    expect(walkerCap(civ, c)).toBe(5);
    civ.pop[c] = 3;
    expect(walkerCap(civ, c)).toBe(3);
    civ.pop[c] = 200;
    civ.tier[c] = 4;
    expect(walkerCap(civ, c)).toBe(16);
  });

  it("a band that founds a town keeps all its members, and no one vanishes in the street", () => {
    const { e, x, y } = setup();
    const vanished = watchStreetVanish(e);
    e.push({ c: "settlers", people: People.Stonekin, x, y });
    e.step();
    const band = [...Array(e.ents.hi).keys()].filter((i) => e.ents.alive[i] && e.ents.role[i] === Role.Settler);
    expect(band.length).toBe(5);
    for (let t = 0; t < 2400 && towns(e) === 0; t++) e.step();
    expect(towns(e)).toBe(1);
    // A minute after founding, every member is still walking about the new town.
    for (let t = 0; t < 1800; t++) e.step();
    const alive = band.filter((i) => e.ents.alive[i] && e.ents.role[i] === Role.Citizen && e.ents.state[i] !== ST_INDOORS);
    expect(alive.length).toBe(5);
    expect(vanished).toEqual([]);
  });

  it("when a town shows too many walkers, the extra ones walk home and go inside", () => {
    const { e, x, y } = setup();
    const vanished = watchStreetVanish(e);
    const civ = e.civ;
    const c = civ.foundCity(People.Stonekin, x, y, 200);
    civ.tier[c] = 4;
    for (let k = 0; k < 20; k++) civ.spawnCitizen(c);
    civ.pop[c] = 20; // the town now shows only a handful
    let indoors = 0;
    for (let t = 0; t < 1200; t++) {
      e.step();
      for (let i = 0; i < e.ents.hi; i++) if (e.ents.alive[i] && e.ents.state[i] === ST_INDOORS && e.ents.role[i] === Role.Citizen) indoors++;
    }
    expect(indoors).toBeGreaterThan(0);
    expect(vanished).toEqual([]);
  });
});
