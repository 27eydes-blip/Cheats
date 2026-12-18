import { describe, expect, it } from "vitest";
import { PEOPLES, People } from "../src/content/peoples";
import { Ground, SEA_LEVEL } from "../src/sim/constants";
import { Civ } from "../src/sim/civ/civ";
import { RIM_MIN, checkSite } from "../src/sim/civ/founding";
import { GLOAM_POP_MUL, WATCHED_UNREST, gloamSeason } from "../src/sim/civ/gloam";
import { addFactor, updateRelationsRow } from "../src/sim/civ/relations";
import { Factor, Role } from "../src/sim/civ/types";
import { declareWar, tryRaid } from "../src/sim/civ/war";
import { Rng } from "../src/sim/rng";
import { EntityPool, World } from "../src/sim/world";

/** A 256×256 grassland with fresh water everywhere (a river every few tiles). */
function grassWorld(): World {
  const S = 256;
  const w = new World(S, S, 3);
  for (let i = 0; i < S * S; i++) {
    const x = i % S;
    w.height[i] = SEA_LEVEL + 0.1;
    w.temp[i] = 0.6;
    w.moisture[i] = 0.5;
    w.ground[i] = Ground.Grass;
    w.riverDist[i] = Math.min(15, Math.abs((x % 24) - 12) > 10 ? 1 : 3);
  }
  return w;
}

function makeCiv(seed = 1): Civ {
  return new Civ(grassWorld(), new EntityPool(4096), new Rng(seed));
}

describe("the Gloamkin (rim nation)", () => {
  it("is the sixth people, with a tyrant cult leader and its own city style", () => {
    const g = PEOPLES[People.Gloamkin];
    expect(g.key).toBe("gloamkin");
    expect(g.cityStyle).toBe("gloamkin");
    expect(g.leaders.some((l) => /Eye/.test(l.title))).toBe(true);
  });

  it("settles only on the rim of the world", () => {
    const civ = makeCiv();
    const W = civ.world.w;
    const centre = checkSite(civ.world, [], People.Gloamkin, W / 2, W / 2);
    expect(centre.ok).toBe(false);
    expect(centre.reason).toMatch(/heart/);
    const rim = checkSite(civ.world, [], People.Gloamkin, 24, W / 2);
    expect(rim.ok).toBe(true);
    expect(Math.hypot(24 - W / 2, 0) / (W / 2)).toBeGreaterThan(RIM_MIN);
    // Other peoples don't care.
    expect(checkSite(civ.world, [], People.Stonekin, W / 2, W / 2).reason).not.toMatch(/heart/);
  });

  it("never declares war or raids first, even on a hated weak neighbour", () => {
    const civ = makeCiv();
    const g = civ.foundCity(People.Gloamkin, 30, 128, 120);
    const e = civ.foundCity(People.Tidewrights, 80, 128, 20);
    civ.army[g] = 40;
    civ.army[e] = 1;
    for (let k = 0; k < 6; k++) {
      addFactor(civ, g, e, Factor.History, -80, -80);
      addFactor(civ, g, e, Factor.Events, -80, -80);
    }
    for (let t = 0; t < 4000; t += 10) {
      civ.tick = t;
      updateRelationsRow(civ, g);
      civ.raidT[g] = 0;
      tryRaid(civ, g, true);
    }
    expect(civ.wars.filter((w) => w.a === g)).toEqual([]);
    expect(civ.raids.filter((r) => r.a === g)).toEqual([]);
  });

  it("its turrets shoot soldiers that march on it", () => {
    const civ = makeCiv();
    const g = civ.foundCity(People.Gloamkin, 30, 128, 60);
    const e = civ.foundCity(People.Stonekin, 90, 128, 120);
    civ.army[e] = 30;
    declareWar(civ, e, g, "a test");
    const marchers = () => {
      let n = 0;
      for (let i = 0; i < civ.ents.hi; i++) if (civ.ents.alive[i] && civ.ents.role[i] === Role.Soldier && civ.ents.home[i] === e) n++;
      return n;
    };
    expect(marchers()).toBeGreaterThan(0);
    let shots = 0;
    for (let t = 1; t < 4000 && civ.turretKills[g] === 0; t++) {
      civ.step(t);
      shots += civ.shots.length / 4;
      civ.shots.length = 0;
    }
    expect(shots).toBeGreaterThan(0);
    expect(civ.turretKills[g]).toBeGreaterThan(0);
  });

  it("answers a raid with war", () => {
    const civ = makeCiv();
    const g = civ.foundCity(People.Gloamkin, 30, 128, 60);
    const e = civ.foundCity(People.Dunewalkers, 80, 128, 60);
    civ.raids.push({ a: e, b: g, arrive: 0, size: 5, back: 0 });
    civ.tick = 15;
    civ.step(15);
    expect(civ.wars.some((w) => w.a === g && w.b === e)).toBe(true);
    expect(civ.chronicle.some((l) => /does not forgive/.test(l.text))).toBe(true);
  });

  it("smothers unrest and takes in castaways drifting from the unhappiest town", () => {
    const civ = makeCiv();
    const g = civ.foundCity(People.Gloamkin, 30, 128, 30);
    const e = civ.foundCity(People.Greenfolk, 128, 128, 100);
    expect(civ.maxPop(g)).toBeCloseTo(civ.maxPop(e) * GLOAM_POP_MUL / (PEOPLES[People.Greenfolk].extraSkills.settlement ?? 1) * (PEOPLES[People.Gloamkin].extraSkills.settlement ?? 1), 3);
    civ.unrest[g] = 0.9;
    civ.unrest[e] = 0.8;
    gloamSeason(civ);
    expect(civ.unrest[g]).toBeLessThanOrEqual(WATCHED_UNREST + 1e-6);
    // The unhappy town does not shrink (people are only lost in war); the rim still grows.
    expect(civ.pop[e]).toBe(100);
    expect(civ.pop[g]).toBeGreaterThan(30);
    expect(civ.castaways[g]).toBeGreaterThan(0);
  });
});
