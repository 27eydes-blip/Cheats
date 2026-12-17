import { describe, expect, it } from "vitest";
import { People } from "../src/content/peoples";
import { Civ } from "../src/sim/civ/civ";
import { GUARDS, findCourt, tendCourts } from "../src/sim/civ/court";
import { Job, ST_RALLY, personInfo } from "../src/sim/civ/people";
import { MAX_CITIES, Role } from "../src/sim/civ/types";
import { declareWar, sideOf, sideTowns, stepWars, warOf } from "../src/sim/civ/war";
import { ENT_STRIDE, Ground, SEA_LEVEL } from "../src/sim/constants";
import { Rng } from "../src/sim/rng";
import { EntityPool, World } from "../src/sim/world";
import { landAt, strike, strikeKills, townLand } from "../src/sim/civ/battle";
import { SHIP_SPECIES } from "../src/content/species";

/** 200² open grassland. */
function world(): World {
  const S = 200;
  const w = new World(S, S, 5);
  for (let i = 0; i < S * S; i++) {
    w.height[i] = SEA_LEVEL + 0.1;
    w.temp[i] = 0.6;
    w.moisture[i] = 0.5;
    w.ground[i] = Ground.Grass;
    w.riverDist[i] = 15;
  }
  return w;
}

/** Two nations of two towns each, facing each other across the plain. */
function twoNations() {
  const civ = new Civ(world(), new EntityPool(8192), new Rng(11));
  const a1 = civ.foundCity(People.Stonekin, 40, 60, 120);
  const a2 = civ.foundCity(People.Stonekin, 40, 140, 120);
  const b1 = civ.foundCity(People.Ashborn, 150, 60, 120);
  const b2 = civ.foundCity(People.Ashborn, 150, 140, 120);
  for (const c of [a1, a2, b1, b2]) civ.army[c] = 6;
  return { civ, a1, a2, b1, b2 };
}

function soldiersByHome(civ: Civ): Map<number, number> {
  const m = new Map<number, number>();
  const { ents } = civ;
  for (let i = 0; i < ents.hi; i++) if (ents.alive[i] && ents.role[i] === Role.Soldier) m.set(ents.home[i], (m.get(ents.home[i]) ?? 0) + 1);
  return m;
}

describe("wars between whole nations", () => {
  it("every town of both nations is on a side, and each nation fights one war at a time", () => {
    const { civ, a1, a2, b1, b2 } = twoNations();
    const w = declareWar(civ, a1, b1, "a test")!;
    expect(w).toBeTruthy();
    expect(sideOf(civ, w, a1)).toBe(1);
    expect(sideOf(civ, w, a2)).toBe(1);
    expect(sideOf(civ, w, b1)).toBe(2);
    expect(sideOf(civ, w, b2)).toBe(2);
    expect(sideTowns(civ, w, 1).sort()).toEqual([a1, a2].sort());
    expect(warOf(civ, a2)?.w).toBe(w);
    // Not a second war between the same nations from other towns, nor a third nation joining.
    expect(declareWar(civ, a2, b2, "again")).toBeNull();
    const d = civ.foundCity(People.Greenfolk, 100, 185, 100);
    expect(declareWar(civ, d, b2, "opportunism")).toBeNull();
    expect(declareWar(civ, a2, d, "opportunism")).toBeNull();
    expect(civ.chronicle.some((e) => e.kind === "war" && /^WAR! .* called to arms/.test(e.text))).toBe(true);
  });

  it("every town sends its soldiers to one front, and they fight there", () => {
    const { civ, a1, a2, b1, b2 } = twoNations();
    const w = declareWar(civ, a1, b1, "a test")!;
    let t = 0;
    for (; t < 30 * 20; t++) {
      civ.tick = t;
      if (t % 30 === 15) stepWars(civ);
    }
    const by = soldiersByHome(civ);
    for (const c of [a1, a2, b1, b2]) expect(by.get(c) ?? 0, `soldiers from town ${c}`).toBeGreaterThan(2);
    // All march on the same battlefield.
    const { ents } = civ;
    for (let i = 0; i < ents.hi; i++) {
      if (!ents.alive[i] || ents.role[i] !== Role.Soldier) continue;
      expect(Math.hypot(ents.tx[i] - w.fx, ents.ty[i] - w.fy)).toBeLessThan(6);
    }
    // The battlefield lies just outside the town under attack.
    expect(Math.hypot(w.fx - civ.x[w.b], w.fy - civ.y[w.b])).toBeLessThan(25);
  });

  it("when the town under attack falls, the armies march on the nation's next town", () => {
    const { civ, a1, b1, b2 } = twoNations();
    const w = declareWar(civ, a1, b1, "a test")!;
    civ.army[b1] = 0.6;
    civ.army[b2] = 0.6;
    for (const c of sideTowns(civ, w, 1)) civ.army[c] = 60;
    let t = 0;
    while (civ.alive[b1] && civ.wars.length && t < 1200 * 5) {
      t++;
      civ.tick = t;
      if (t % 30 === 15) stepWars(civ);
    }
    expect(civ.alive[b1]).toBe(0);
    expect(w.lostB).toBe(1);
    const fell = civ.chronicle.find((e) => e.kind === "conquest" && /has fallen/.test(e.text));
    if (civ.wars.length) {
      // Still at war: the front moved to the other town.
      expect(w.b).toBe(b2);
      expect(fell?.text).toMatch(/march on/);
    } else {
      expect(civ.chronicle.some((e) => e.kind === "conquest" && /won the war/.test(e.text))).toBe(true);
    }
  });
});

describe("the ruler and the royal guard", () => {
  it("each nation's capital has its ruler and two guards, no one else does, drawn apart from the crowd", () => {
    const { civ, a1, a2, b1, b2 } = twoNations();
    tendCourts(civ);
    const court = findCourt(civ);
    const caps = civ.politics.polities.filter((p) => p.cities.length).map((p) => p.capital);
    expect(caps.length).toBe(2);
    for (const c of [a1, a2, b1, b2]) {
      if (caps.includes(c)) {
        expect(court.ruler[c]).toBeGreaterThanOrEqual(0);
        expect([...court.guards[c]].filter((g) => g >= 0).length).toBe(GUARDS);
      } else {
        expect(court.ruler[c]).toBe(-1);
      }
    }
    // A second check adds no one.
    const count = () => {
      let n = 0;
      for (let i = 0; i < civ.ents.hi; i++) if (civ.ents.alive[i] && (civ.ents.job[i] === Job.Ruler || civ.ents.job[i] === Job.Guard)) n++;
      return n;
    };
    const n = count();
    expect(n).toBe(2 * (1 + GUARDS));
    tendCourts(civ);
    expect(count()).toBe(n);
    // The packed render flags mark the ruler (bit 18) and the guards (bit 19).
    const out = civ.ents.pack();
    let rulers = 0;
    let guards = 0;
    for (let o = 0; o < out.length; o += ENT_STRIDE) {
      const f = out[o + 5];
      if (f & (1 << 18)) rulers++;
      if (f & (1 << 19)) guards++;
    }
    expect(rulers).toBe(2);
    expect(guards).toBe(2 * GUARDS);
    // Inspecting the ruler shows the nation's leader.
    const r = court.ruler[caps[0]];
    const info = personInfo(civ, r);
    expect(info?.ruler).toBe(true);
    expect(info?.name).toBe(civ.politics.polityOf(caps[0])!.leader.name);
  });

  it("at war the ruler goes to the edge of town and rallies the troops under a war banner", () => {
    const { civ, a1, b1 } = twoNations();
    const cap = civ.politics.polityOf(a1)!.capital;
    declareWar(civ, a1, b1, "a test");
    let rallied = false;
    for (let t = 1; t <= 3000 && !rallied; t++) {
      civ.step(t);
      const r = findCourt(civ).ruler[cap];
      if (r >= 0 && civ.ents.state[r] === ST_RALLY) {
        rallied = true;
        const out = civ.ents.pack();
        for (let o = 0; o < out.length; o += ENT_STRIDE) if (out[o + ENT_STRIDE - 1] === r) expect(out[o + 5] & (1 << 20)).toBeTruthy();
        // Out at the edge of town, toward the front.
        const w = civ.wars[0];
        expect(Math.hypot(civ.ents.x[r] - w.fx, civ.ents.y[r] - w.fy)).toBeLessThan(Math.hypot(civ.x[cap] - w.fx, civ.y[cap] - w.fy));
      }
    }
    expect(rallied).toBe(true);
    void MAX_CITIES;
  });
});

/** Two islands with open sea between them (x 85..115). */
function islands(): World {
  const w = world();
  for (let y = 0; y < 200; y++)
    for (let x = 85; x <= 115; x++) {
      const i = y * 200 + x;
      w.height[i] = SEA_LEVEL - 0.2;
      w.ground[i] = x < 90 || x > 110 ? Ground.Shallow : Ground.Ocean;
    }
  return w;
}

describe("the battle", () => {
  it("the armies close on each other and fight hand to hand", () => {
    const { civ, a1, b1 } = twoNations();
    const w = declareWar(civ, a1, b1, "a test")!;
    const strikesBefore = strikeKills;
    let melee = 0;
    for (let t = 1; t <= 4500 && civ.wars.includes(w); t++) {
      civ.step(t);
      const { ents } = civ;
      if (t % 30 === 0) for (let i = 0; i < ents.hi; i++) if (ents.alive[i] && ents.role[i] === Role.Soldier && ents.foe[i] >= 0) melee++;
    }
    expect(melee, "soldier-ticks spent in a fight").toBeGreaterThan(5);
    expect(w.deadA + w.deadB - (strikeKills - strikesBefore), "fallen in hand-to-hand fighting").toBeGreaterThan(0);
  });

  it("a bomb or shell that lands among enemy soldiers can kill them, and they count as fallen", () => {
    const { civ, a1, b1 } = twoNations();
    const w = declareWar(civ, a1, b1, "a test")!;
    civ.tick = 1;
    const { ents } = civ;
    const foes = [];
    for (let i = 0; i < ents.hi; i++) if (ents.alive[i] && ents.role[i] === Role.Soldier && sideOf(civ, w, ents.home[i]) === 2) foes.push(i);
    expect(foes.length).toBeGreaterThan(0);
    const j = foes[0];
    const before = w.deadB;
    expect(strike(civ, w, 1, ents.x[j], ents.y[j], 1, 1, 1)).toBe(1);
    expect(w.deadB).toBe(before + 1);
    // Never one's own side.
    expect(strike(civ, w, 2, ents.x[foes[1] ?? j], ents.y[foes[1] ?? j], 1, 1, 5)).toBe(0);
  });

  it("across the sea, troop ships carry the soldiers over and land them by the front", () => {
    const civ = new Civ(islands(), new EntityPool(8192), new Rng(5));
    const a = civ.foundCity(People.Stonekin, 45, 100, 120);
    const b = civ.foundCity(People.Ashborn, 155, 100, 120);
    civ.army[a] = 6;
    civ.army[b] = 6;
    expect(townLand(civ, a)).not.toBe(townLand(civ, b));
    const w = declareWar(civ, a, b, "a test")!;
    const { ents } = civ;
    let shipped = 0;
    let landed = false;
    for (let t = 1; t <= 4000 && !landed && civ.wars.includes(w); t++) {
      civ.step(t);
      for (let i = 0; i < ents.hi; i++) {
        if (!ents.alive[i] || ents.role[i] !== Role.Soldier || ents.home[i] !== a) continue;
        if (ents.species[i] === SHIP_SPECIES) shipped = Math.max(shipped, ents.carry[i]);
        else if (landAt(civ, ents.x[i], ents.y[i], 2) === townLand(civ, b)) landed = true;
      }
    }
    expect(shipped, "soldiers aboard a troop ship").toBeGreaterThan(0);
    expect(landed, "Stonekin soldiers ashore on the Ashborn island").toBe(true);
    // Nobody stands stranded on the near shore.
    let stranded = 0;
    for (let i = 0; i < ents.hi; i++) if (ents.alive[i] && ents.role[i] === Role.Soldier && ents.home[i] === a && ents.species[i] !== SHIP_SPECIES && ents.state[i] !== 2 && landAt(civ, ents.x[i], ents.y[i], 2) === townLand(civ, a)) stranded++;
    expect(stranded).toBe(0);
  });
});

describe("the pathfinder", () => {
  it("answers 'no path' for an end off the map (a lost harbor, a town on the map's edge) instead of hanging", () => {
    const civ = new Civ(world(), new EntityPool(64), new Rng(1));
    const n = 200 * 200;
    expect(civ.pathfinder.find(-1, 500, () => 1, 1)).toBeNull();
    expect(civ.pathfinder.find(500, n + 30, () => 1, 1)).toBeNull();
    expect(civ.pathfinder.find(500, 900, () => 1, 1)?.length).toBeGreaterThan(1);
  });
});
