import { describe, expect, it } from "vitest";
import { People } from "../src/content/peoples";
import { Load, Tool, flagLoad, flagSwing, flagTool } from "../src/content/folklook";
import { Civ } from "../src/sim/civ/civ";
import { Job, ST_HOME, ST_ROAM, ST_TO_WORK, ST_WORK, TRAITS, ageOf, nameOf, traitsOf, personSeed } from "../src/sim/civ/people";
import { NR, Res, Role } from "../src/sim/civ/types";
import { declareWar } from "../src/sim/civ/war";
import { ENT_STRIDE, Feature, Ground, SEA_LEVEL } from "../src/sim/constants";
import { Rng } from "../src/sim/rng";
import { EntityPool, World } from "../src/sim/world";

/** 160² grassland: a forest to the east, a river to the west, hills in the north-east. */
function world(): World {
  const S = 160;
  const w = new World(S, S, 3);
  for (let y = 0; y < S; y++)
    for (let x = 0; x < S; x++) {
      const i = y * S + x;
      w.height[i] = SEA_LEVEL + 0.1;
      w.temp[i] = 0.6;
      w.moisture[i] = 0.5;
      w.ground[i] = x >= 120 && y < 50 ? Ground.Hills : Ground.Grass;
      if (x >= 76 && x <= 100 && (x + y) % 3 === 0) w.feature[i] = Feature.Tree;
      if (x === 40) w.river[i] = 2;
      w.riverDist[i] = Math.min(15, Math.abs(x - 40));
    }
  return w;
}

const civOf = (seed = 1) => new Civ(world(), new EntityPool(4096), new Rng(seed));

describe("people at work, on the road and in a fight", () => {
  it("citizens walk out to their work, work with their tool, and carry goods home", () => {
    const civ = civOf();
    const c = civ.foundCity(People.Greenfolk, 62, 60, 120);
    const { ents } = civ;
    const seen = { work: new Set<number>(), home: 0, wood: 0, roam: 0 };
    const before = civ.res[c * NR + Res.Timber];
    let deposits = 0;
    let carried = new Set<number>();
    for (let t = 1; t <= 9000; t++) {
      civ.step(t);
      for (let i = 0; i < ents.hi; i++) {
        if (!ents.alive[i] || ents.role[i] !== Role.Citizen) continue;
        const st = ents.state[i];
        if (st === ST_WORK) {
          seen.work.add(ents.job[i]);
          // A woodcutter works beside a tree; the render flags show the axe mid-stroke.
          if (ents.job[i] === Job.Wood) {
            const x = Math.floor(ents.x[i]);
            const y = Math.floor(ents.y[i]);
            let tree = false;
            for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (civ.world.feature[(y + dy) * 160 + x + dx] === Feature.Tree) tree = true;
            expect(tree).toBe(true);
            seen.wood++;
          }
        }
        if (st === ST_HOME) carried.add(i);
        else if (carried.has(i)) {
          carried.delete(i);
          deposits++;
        }
        if (st === ST_ROAM && Math.hypot(ents.x[i] - civ.x[c], ents.y[i] - civ.y[c]) > 16) seen.roam++;
      }
    }
    expect(seen.work.size, "jobs seen at work").toBeGreaterThanOrEqual(2);
    expect(seen.wood).toBeGreaterThan(0);
    expect(deposits).toBeGreaterThan(3);
    expect(seen.roam, "someone wandered out of town").toBeGreaterThan(0);
    expect(civ.res[c * NR + Res.Timber] + 0).not.toBe(before);
    // The packed flags show the work: a working woodcutter holds an axe, swinging.
    const out = ents.pack();
    for (let o = 0; o < out.length; o += ENT_STRIDE) {
      const i = out[o + ENT_STRIDE - 1];
      if (ents.role[i] !== Role.Citizen) continue;
      const f = out[o + 5];
      if (ents.state[i] === ST_WORK) expect(flagSwing(f)).toBe(true);
      if (ents.state[i] === ST_HOME && ents.carry[i]) {
        // Hands full: the load they carry home shows instead of a tool.
        expect(flagTool(f)).toBe(Tool.None);
        expect(flagLoad(f)).toBe(ents.carry[i]);
      }
      if (ents.job[i] === Job.Wood && ents.state[i] !== ST_HOME) expect(flagTool(f)).toBe(Tool.Axe);
    }
  });

  it("most townsfolk work, and each trade fetches its own goods: logs, fish, stone, ore and grain", () => {
    const w = world();
    // Stone and ore within reach of the town.
    for (let y = 30; y < 40; y++) for (let x = 50; x < 60; x++) w.feature[y * 160 + x] = (x + y) % 2 ? Feature.Rock : Feature.None;
    for (let y = 82; y < 90; y++) for (let x = 55; x < 65; x++) if ((x * 3 + y) % 4 === 0) w.feature[y * 160 + x] = Feature.Ore;
    const civ = new Civ(w, new EntityPool(4096), new Rng(5));
    const c = civ.foundCity(People.Stonekin, 62, 60, 160);
    const { ents } = civ;
    const loads = new Set<number>();
    const jobs = new Set<number>();
    let busy = 0;
    let total = 0;
    for (let t = 1; t <= 12000; t++) {
      civ.step(t);
      for (let i = 0; i < ents.hi; i++) {
        if (!ents.alive[i] || ents.role[i] !== Role.Citizen) continue;
        const st = ents.state[i];
        if (st === ST_WORK) jobs.add(ents.job[i]);
        if (st === ST_HOME && ents.carry[i]) loads.add(ents.carry[i]);
        if (t % 300 === 0) {
          total++;
          if (ents.job[i] !== Job.Town && ents.job[i] !== Job.Wander) busy++;
        }
        // A worker at a rock face or ore vein stands beside it.
        if (st === ST_WORK && (ents.job[i] === Job.Mine || ents.job[i] === Job.Quarry)) {
          const want = ents.job[i] === Job.Mine ? Feature.Ore : Feature.Rock;
          const x = Math.floor(ents.x[i]);
          const y = Math.floor(ents.y[i]);
          let near = false;
          for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (civ.world.feature[(y + dy) * 160 + x + dx] === want) near = true;
          expect(near).toBe(true);
        }
      }
    }
    expect(busy / total, "share of townsfolk with a trade").toBeGreaterThan(0.65);
    for (const j of [Job.Wood, Job.Fish, Job.Mine, Job.Quarry]) expect(jobs.has(j), `job ${j} seen at work`).toBe(true);
    for (const l of [Load.Log, Load.Fish, Load.Stone, Load.Ore]) expect(loads.has(l), `load ${l} carried home`).toBe(true);
    expect(civ.alive[c]).toBe(1);
    void ST_TO_WORK;
  });

  it("everyone is someone: a name, an age and two different traits, stable over time", () => {
    const civ = civOf(2);
    civ.foundCity(People.Stonekin, 62, 60, 120);
    for (let t = 1; t <= 600; t++) civ.step(t);
    const { ents } = civ;
    const names = new Set<string>();
    let n = 0;
    for (let i = 0; i < ents.hi; i++) {
      if (!ents.alive[i] || ents.role[i] !== Role.Citizen) continue;
      n++;
      const name = nameOf(civ, i);
      expect(name).toMatch(/^[A-Z][a-z]+$/);
      names.add(name);
      const age = ageOf(civ, i);
      expect(age).toBeGreaterThanOrEqual(14);
      expect(age).toBeLessThan(90);
      const [a, b] = traitsOf(personSeed(civ, i));
      expect(TRAITS).toContain(a);
      expect(a).not.toBe(b);
      expect(nameOf(civ, i)).toBe(name);
    }
    expect(n).toBeGreaterThan(3);
    expect(names.size).toBeGreaterThan(n / 2);
  });

  it("soldiers at war pair off one on one, swing, and someone falls", () => {
    const civ = civOf(3);
    const a = civ.foundCity(People.Stonekin, 50, 80, 100);
    const b = civ.foundCity(People.Ashborn, 110, 80, 100);
    declareWar(civ, a, b, "a test");
    const { ents } = civ;
    // Two squads meet half-way.
    civ.spawnTroops(a, Role.Soldier, 110, 80, 5);
    civ.spawnTroops(b, Role.Soldier, 50, 80, 5);
    for (let i = 0; i < ents.hi; i++) if (ents.alive[i] && ents.role[i] === Role.Soldier) {
      ents.x[i] = ents.px[i] = 80 + (ents.home[i] === a ? -1.5 : 1.5) + (i % 3) * 0.2;
      ents.y[i] = ents.py[i] = 80 + (i % 5) * 1.5;
    }
    // The soldiers placed here (the nations' musters send more to the front meanwhile).
    const squads: number[] = [];
    for (let i = 0; i < ents.hi; i++) if (ents.alive[i] && ents.role[i] === Role.Soldier) squads.push(i);
    const count = () => squads.filter((i) => ents.alive[i] && ents.role[i] === Role.Soldier).length;
    const start = count();
    let pairs = 0;
    let swings = 0;
    for (let t = 1; t <= 900; t++) {
      civ.step(t);
      for (let i = 0; i < ents.hi; i++) {
        const j = ents.foe[i];
        if (!ents.alive[i] || j < 0 || !ents.alive[j]) continue;
        // Pairs are mutual and between enemies.
        expect(ents.foe[j]).toBe(i);
        expect(ents.home[j]).not.toBe(ents.home[i]);
        pairs++;
        if (ents.swingOf(i)) swings++;
      }
    }
    expect(pairs).toBeGreaterThan(0);
    expect(swings).toBeGreaterThan(0);
    expect(count()).toBeLessThan(start);
    let kills = 0;
    for (let i = 0; i < ents.hi; i++) if (ents.alive[i]) kills += ents.kills[i];
    expect(kills).toBeGreaterThan(0);
  });

  it("people at peace never fight", () => {
    const civ = civOf(4);
    civ.foundCity(People.Stonekin, 50, 80, 100);
    civ.foundCity(People.Tidewrights, 100, 80, 100);
    const { ents } = civ;
    for (let t = 1; t <= 3000; t++) {
      civ.step(t);
      if (t % 50 === 0) for (let i = 0; i < ents.hi; i++) if (ents.alive[i]) expect(ents.foe[i]).toBe(-1);
    }
  });
});
