import { beforeAll, describe, expect, it } from "vitest";
import { ERA_TECH } from "../src/content/eras";
import { WARMACHINE_SPECIES, WARPLANE_SPECIES, WARSHIP_SPECIES } from "../src/content/species";
import { decodeSnapshot, encodeSnapshot } from "../src/save/snapshot";
import { CLIMATE_TICKS, SEASON_TICKS, TICKS_PER_SEASON, seasonOf } from "../src/sim/calendar";
import { isWater } from "../src/sim/constants";
import { AIR_LEN, AIR_WID, FORT_LEN, FORT_WID, landRect, navyLocal, PIER } from "../src/sim/civ/bases";
import { forceAttack, forceDefense, militaryOf, St } from "../src/sim/civ/military";
import { Job } from "../src/sim/civ/people";
import { MAX_CITIES, Role } from "../src/sim/civ/types";
import { Engine } from "../src/sim/engine";

/** A world whose countries were pushed into the Modern Age with a war chest for every branch. */
let e: Engine;
const onLand: number[] = [];
const planeAlt: number[] = [];
/** War machines out on exercise (not at war, not parked) found inside a town. */
const tankInTown: string[] = [];
/** Most fishers any one town had. */
let maxFishers = 0;
beforeAll(() => {
  e = Engine.create(512, 7);
  for (let t = 0; t < 6000; t++) e.step();
  const civ = e.civ;
  for (let c = 0; c < MAX_CITIES; c++) {
    if (!civ.alive[c]) continue;
    civ.tech[c] = ERA_TECH[3] + 100;
    civ.navy[c] = civ.pop[c] * 0.3;
    civ.air[c] = civ.pop[c] * 0.2;
    civ.armor[c] = civ.pop[c] * 0.3;
  }
  for (let t = 0; t < 4800; t++) {
    e.step();
    if (t % 30 !== 0) continue;
    const en = e.ents;
    for (let i = 0; i < en.hi; i++) {
      if (!en.alive[i] || en.role[i] !== Role.Force) continue;
      const tile = Math.floor(en.y[i]) * e.world.w + Math.floor(en.x[i]);
      if (en.species[i] === WARSHIP_SPECIES && !isWater(e.world.ground[tile])) onLand.push(i);
      if (en.species[i] === WARPLANE_SPECIES) planeAlt.push(en.kills[i]);
      if (en.species[i] === WARMACHINE_SPECIES && en.state[i] !== St.Sortie && en.state[i] !== St.Parked) {
        for (let c = 0; c < MAX_CITIES; c++) {
          if (civ.alive[c] && Math.hypot(civ.x[c] - en.x[i], civ.y[c] - en.y[i]) < 12) tankInTown.push(`${civ.name(c)} t=${e.tick}`);
        }
      }
    }
    const fishers = new Map<number, number>();
    for (let i = 0; i < en.hi; i++) {
      if (en.alive[i] && en.role[i] === Role.Citizen && en.job[i] === Job.Fish) fishers.set(en.home[i], (fishers.get(en.home[i]) ?? 0) + 1);
    }
    for (const n of fishers.values()) maxFishers = Math.max(maxFishers, n);
  }
}, 300_000);

function units(sp: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < e.ents.hi; i++) if (e.ents.alive[i] && e.ents.role[i] === Role.Force && e.ents.species[i] === sp) out.push(i);
  return out;
}

describe("seasons", () => {
  it("a weather season lasts 100 s at ×1, ten times the history clock's", () => {
    expect(SEASON_TICKS).toBe(3000);
    expect(SEASON_TICKS).toBeGreaterThanOrEqual(TICKS_PER_SEASON * 10);
    expect(seasonOf(0)).toBe(0);
    expect(seasonOf(SEASON_TICKS - 1)).toBe(0);
    expect(seasonOf(SEASON_TICKS)).toBe(1);
    expect(seasonOf(CLIMATE_TICKS - 1)).toBe(3);
    expect(seasonOf(CLIMATE_TICKS)).toBe(0);
    expect(seasonOf(-1)).toBe(3);
  });
});

describe("military", () => {
  it("research carries countries into the Modern Age", () => {
    const civ = e.civ;
    for (let c = 0; c < MAX_CITIES; c++) if (civ.alive[c] && civ.tech[c] >= ERA_TECH[3]) expect(civ.era[c]).toBe(3);
    expect(civ.chronicle.some((ev) => ev.kind === "era")).toBe(true);
  });

  it("fields warships, warplanes and war machines", () => {
    expect(units(WARSHIP_SPECIES).length).toBeGreaterThan(0);
    expect(units(WARPLANE_SPECIES).length).toBeGreaterThan(0);
    expect(units(WARMACHINE_SPECIES).length).toBeGreaterThan(0);
  });

  it("warships never sail onto land, and planes climb to cruising height and come back down", () => {
    expect(onLand).toEqual([]);
    expect(planeAlt).toContain(0);
    expect(planeAlt).toContain(3);
  });

  it("war machines on exercise keep out of towns, and towns keep a few fishers, not a crowd", () => {
    expect(tankInTown.slice(0, 5)).toEqual([]);
    expect(maxFishers).toBeGreaterThan(0);
    expect(maxFishers).toBeLessThanOrEqual(3);
  });

  it("every branch adds to a city's war strength", () => {
    const civ = e.civ;
    const c = [...Array(MAX_CITIES).keys()].find((k) => civ.alive[k] && civ.navy[k] + civ.air[k] + civ.armor[k] > 1)!;
    expect(c).toBeDefined();
    expect(forceAttack(civ, c, c)).toBeGreaterThan(0);
    expect(forceDefense(civ, c)).toBeGreaterThan(0);
    expect(militaryOf(civ, c)).toBeGreaterThan(civ.army[c]);
  });

  it("builds airfields and forts on dry land outside every town, and naval bases on the coast", () => {
    const civ = e.civ;
    const W = e.world.w;
    let air = 0;
    let fort = 0;
    let navy = 0;
    const rects: [number, number, number, number][] = [];
    for (let c = 0; c < MAX_CITIES; c++) {
      if (!civ.alive[c]) continue;
      if (civ.airBase[c] >= 0) {
        air++;
        rects.push(landRect(civ.airBase[c] % W, Math.floor(civ.airBase[c] / W), civ.baseDir[c] & 1, AIR_LEN, AIR_WID));
      }
      if (civ.armyBase[c] >= 0) {
        fort++;
        rects.push(landRect(civ.armyBase[c] % W, Math.floor(civ.armyBase[c] / W), 0, FORT_LEN, FORT_WID));
      }
      if (civ.navyBase[c] >= 0) {
        navy++;
        const ax = civ.navyBase[c] % W;
        const ay = Math.floor(civ.navyBase[c] / W);
        expect(isWater(e.world.ground[ay * W + ax])).toBe(false);
        const [px, py] = navyLocal(ax, ay, (civ.baseDir[c] >> 1) & 3, PIER, 0);
        expect(isWater(e.world.ground[Math.floor(py) * W + Math.floor(px)])).toBe(true);
      }
    }
    expect(air).toBeGreaterThan(0);
    expect(fort).toBeGreaterThan(0);
    expect(navy).toBeGreaterThan(0);
    for (const [x0, y0, x1, y1] of rects) {
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) expect(isWater(e.world.ground[y * W + x])).toBe(false);
      // No town centre is inside or close to a land base.
      for (let o = 0; o < MAX_CITIES; o++) {
        if (!civ.alive[o]) continue;
        const nx = Math.max(x0, Math.min(x1, civ.x[o]));
        const ny = Math.max(y0, Math.min(y1, civ.y[o]));
        expect(Math.hypot(nx - civ.x[o], ny - civ.y[o])).toBeGreaterThan(10);
      }
    }
    // Land bases never overlap.
    for (let a = 0; a < rects.length; a++) {
      for (let b = a + 1; b < rects.length; b++) {
        const [p, q] = [rects[a], rects[b]];
        expect(p[0] < q[2] && p[2] > q[0] && p[1] < q[3] && p[3] > q[1]).toBe(false);
      }
    }
  });

  it("parked planes and tanks stand on their own base", () => {
    const civ = e.civ;
    const W = e.world.w;
    const en = e.ents;
    let checked = 0;
    for (const sp of [WARPLANE_SPECIES, WARMACHINE_SPECIES]) {
      for (const i of units(sp)) {
        if (en.state[i] !== St.Parked) continue;
        const c = en.home[i];
        const base = sp === WARPLANE_SPECIES ? civ.airBase[c] : civ.armyBase[c];
        if (base < 0) continue;
        const [x0, y0, x1, y1] =
          sp === WARPLANE_SPECIES
            ? landRect(base % W, Math.floor(base / W), civ.baseDir[c] & 1, AIR_LEN, AIR_WID)
            : landRect(base % W, Math.floor(base / W), 0, FORT_LEN, FORT_WID);
        expect(en.x[i]).toBeGreaterThanOrEqual(x0);
        expect(en.x[i]).toBeLessThanOrEqual(x1);
        expect(en.y[i]).toBeGreaterThanOrEqual(y0);
        expect(en.y[i]).toBeLessThanOrEqual(y1);
        if (sp === WARPLANE_SPECIES) expect(en.kills[i]).toBe(0);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(0);
  });

  it("bases, eras and branch strengths survive a save", () => {
    const civ = e.civ;
    const back = decodeSnapshot(encodeSnapshot(e)).civ;
    expect(Array.from(back.airBase)).toEqual(Array.from(civ.airBase));
    expect(Array.from(back.armyBase)).toEqual(Array.from(civ.armyBase));
    expect(Array.from(back.navyBase)).toEqual(Array.from(civ.navyBase));
    expect(Array.from(back.baseDir)).toEqual(Array.from(civ.baseDir));
    expect(Array.from(back.era)).toEqual(Array.from(civ.era));
    expect(Array.from(back.navy)).toEqual(Array.from(civ.navy));
  });
});
