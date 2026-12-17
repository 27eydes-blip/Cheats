import { describe, expect, it } from "vitest";
import { People, placeName } from "../src/content/peoples";
import { BIRTH_WINDOW, BIRTHS_PER_WINDOW, Civ, RANK_BONUS } from "../src/sim/civ/civ";
import { ST_STROLL } from "../src/sim/civ/people";
import { STUCK_TICKS } from "../src/sim/civ/folk";
import { Role } from "../src/sim/civ/types";
import { DAY_TICKS } from "../src/sim/agents";
import { Feature, Ground, SEA_LEVEL } from "../src/sim/constants";
import { Rng } from "../src/sim/rng";
import { EntityPool, World } from "../src/sim/world";
import { CIVIC_KINDS, cityArt, townFill } from "../src/render/citygen";

/** 200² grassland with a river, trees and a lake. */
function world(river = true): World {
  const S = 200;
  const w = new World(S, S, 5);
  for (let y = 0; y < S; y++)
    for (let x = 0; x < S; x++) {
      const i = y * S + x;
      w.height[i] = SEA_LEVEL + 0.1;
      w.temp[i] = 0.6;
      w.moisture[i] = 0.55;
      w.ground[i] = Ground.Grass;
      if ((x * 7 + y * 3) % 11 === 0 && (x < 30 || x > 170)) w.feature[i] = Feature.Tree;
      if (river && x === 100) w.river[i] = 2;
      w.riverDist[i] = Math.min(15, Math.abs(x - 100));
    }
  return w;
}

const civOf = (w = world()) => new Civ(w, new EntityPool(4096), new Rng(3));

describe("births: a slow world-wide budget", () => {
  it("about 75 people are born across the whole world every 3 minutes, however many towns there are", () => {
    for (const n of [2, 5]) {
      const civ = civOf();
      for (let k = 0; k < n; k++) civ.foundCity([People.Greenfolk, People.Stonekin, People.Tidewrights, People.Dunewalkers, People.Ashborn][k], 40 + (k % 3) * 55, 40 + Math.floor(k / 3) * 90, 30);
      civ.step(1); // rank once
      const born0 = civ.born;
      for (let t = 2; t < BIRTH_WINDOW; t++) civ.step(t);
      const born = civ.born - born0;
      // No more than the budget, and nearly all of it while towns have food and room.
      expect(born, `${n} towns`).toBeLessThanOrEqual(BIRTHS_PER_WINDOW + 0.01);
      expect(born, `${n} towns`).toBeGreaterThan(BIRTHS_PER_WINDOW * 0.85);
    }
  });

  it("every 3 minutes the three best-ranked countries get +15, +10 and +9 extra births", () => {
    const civ = civOf();
    [People.Greenfolk, People.Stonekin, People.Tidewrights, People.Dunewalkers].forEach((p, k) => civ.foundCity(p, 40 + (k % 2) * 110, 40 + Math.floor(k / 2) * 110, 30 + k * 25));
    for (let t = 1; t < BIRTH_WINDOW; t++) civ.step(t);
    // Every town counts: settlers may have founded new ones for these nations meanwhile.
    const before = Array.from(civ.pop);
    const bornBefore = civ.born;
    civ.rankBonus();
    const top = civ.rankings.slice(0, 3);
    expect(civ.born - bornBefore).toBeCloseTo(RANK_BONUS.reduce((a, b) => a + b, 0), 3);
    top.forEach((row, i) => {
      const gained = row.cities.reduce((s, c) => s + civ.pop[c] - before[c], 0);
      expect(gained, row.name).toBeCloseTo(RANK_BONUS[i], 3);
    });
    expect(civ.chronicle.some((e) => e.kind === "rank" && e.text.includes("15 extra children"))).toBe(true);
  });

  it("rankings order countries by GDP, population and military", () => {
    const civ = civOf();
    const a = civ.foundCity(People.Greenfolk, 40, 40, 200);
    const b = civ.foundCity(People.Stonekin, 150, 150, 20);
    for (let t = 1; t <= 600; t++) civ.step(t);
    const r = civ.rankings;
    expect(r.length).toBe(2);
    expect(r[0].cities).toContain(a);
    expect(r[1].cities).toContain(b);
    for (const row of r) {
      expect(row.gdp).toBeGreaterThanOrEqual(0);
      expect(row.pop).toBeGreaterThan(0);
      expect(row.score).toBeGreaterThan(0);
      expect(row.score).toBeLessThanOrEqual(100);
    }
    expect(r[0].score).toBeGreaterThan(r[1].score);
    expect(civ.view().rankings.map((q) => q.rank)).toEqual([1, 2]);
  });

  it("days are long: two minutes or so of daylight and dark", () => {
    expect(DAY_TICKS / 30).toBeGreaterThanOrEqual(100);
  });
});

describe("people never stall", () => {
  it("a walker trapped behind a lake in a dead-end bay finds the way round", () => {
    const w = world(false);
    // A U-shaped lake 35 tiles across, opening west: the walker starts inside the U, its target lies east.
    for (let y = 82; y <= 118; y++)
      for (let x = 80; x <= 116; x++) {
        const wall = (x >= 112 && x <= 116) || (y >= 82 && y <= 85) || (y >= 115 && y <= 118);
        if (wall) w.ground[y * 200 + x] = Ground.Deep;
      }
    const civ = civOf(w);
    const c = civ.foundCity(People.Greenfolk, 30, 100, 20);
    const { ents } = civ;
    const id = ents.spawn(4, 108, 100);
    ents.role[id] = Role.Citizen;
    ents.home[id] = c;
    ents.state[id] = ST_STROLL;
    ents.timer[id] = 9000;
    ents.tx[id] = 140;
    ents.ty[id] = 100;
    let best = Infinity;
    let still = 0;
    let longest = 0;
    // The way round is about 100 tiles: some 4000 ticks at a stroll.
    for (let t = 1; t <= 7000 && ents.alive[id]; t++) {
      const x0 = ents.x[id];
      const y0 = ents.y[id];
      civ.step(t);
      if (ents.state[id] !== ST_STROLL) break;
      const moved = Math.hypot(ents.x[id] - x0, ents.y[id] - y0);
      still = moved < 0.002 ? still + 1 : 0;
      longest = Math.max(longest, still);
      best = Math.min(best, Math.hypot(ents.x[id] - 140, ents.y[id] - 100));
    }
    expect(best).toBeLessThan(1);
    expect(longest).toBeLessThanOrEqual(STUCK_TICKS + 2);
  });

  it("a citizen whose target cannot be reached gives up and does something else", () => {
    const w = world();
    // An island target: deep water all round (160, 100).
    for (let y = 80; y <= 120; y++) for (let x = 140; x <= 180; x++) if (Math.hypot(x - 160, y - 100) > 4 && Math.hypot(x - 160, y - 100) < 18) w.ground[y * 200 + x] = Ground.Deep;
    const civ = civOf(w);
    const c = civ.foundCity(People.Greenfolk, 30, 100, 20);
    const { ents } = civ;
    const id = ents.spawn(4, 136, 100); // 6 tiles from the shore
    ents.role[id] = Role.Citizen;
    ents.home[id] = c;
    ents.state[id] = ST_STROLL;
    ents.timer[id] = 3000;
    ents.tx[id] = 160;
    ents.ty[id] = 100;
    let gaveUp = -1;
    for (let t = 1; t <= 1200; t++) {
      civ.step(t);
      if (ents.state[id] !== ST_STROLL) {
        gaveUp = t;
        break;
      }
    }
    // About 250 ticks to walk to the shore, then it gives up within a couple of seconds.
    expect(gaveUp).toBeGreaterThan(0);
    expect(gaveUp).toBeLessThan(400);
  });
});

describe("the Outer Rim and growing towns", () => {
  it("Outer Rim towns are named after the Rim", () => {
    for (let s = 0; s < 60; s++) expect(placeName(People.Gloamkin, s * 7919 + 13)).toMatch(/rim|out/i);
  });

  it("towns fill in lot by lot as they grow within a tier", () => {
    expect(townFill(3, 40)).toBeCloseTo(0.7);
    expect(townFill(3, 99)).toBeCloseTo(1);
    for (let t = 1; t <= 5; t++) {
      let last = 0;
      for (let p = 0; p <= 400; p += 5) {
        const f = townFill(t, p);
        expect(f).toBeGreaterThanOrEqual(last);
        last = f;
      }
    }
    const solid = (a: ReturnType<typeof cityArt>) => a.px.reduce((n, v) => n + (v >>> 24 > 200 ? 1 : 0), 0);
    let half = 0;
    let full = 0;
    for (const st of ["stonekin", "greenfolk", "tidewrights"] as const)
      for (let v = 0; v < 6; v++) {
        half += solid(cityArt(st, 4, v, 1, { fill: 0.7 }));
        full += solid(cityArt(st, 4, v, 1, { fill: 1 }));
      }
    expect(full).toBeGreaterThan(half);
  });

  it("towns of one people get different civic buildings, not copies", () => {
    const sets = new Set<string>();
    const kinds = new Set<string>();
    for (let v = 0; v < 12; v++) {
      const a = cityArt("stonekin", 4, v, 1, { lod: true });
      const civic = a.specials.filter((k) => (CIVIC_KINDS as readonly string[]).includes(k));
      civic.forEach((k) => kinds.add(k));
      sets.add(civic.slice().sort().join(","));
    }
    expect(sets.size).toBeGreaterThanOrEqual(6);
    expect(kinds.size).toBeGreaterThanOrEqual(8);
  });
});
