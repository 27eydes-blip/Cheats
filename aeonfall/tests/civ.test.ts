import { describe, expect, it } from "vitest";
import { PEOPLES, People, staticAttitude, validatePeoples } from "../src/content/peoples";
import { Feature, Ground, SEA_LEVEL } from "../src/sim/constants";
import { Civ } from "../src/sim/civ/civ";
import { MIN_CITY_DIST, checkSite, searchSite } from "../src/sim/civ/founding";
import { farmSeason, moveMul, tileYield } from "../src/sim/civ/land";
import { DECAY, addFactor, commonCause, mainReason, updateRelationsRow } from "../src/sim/civ/relations";
import { Factor, MAX_CITIES, NF, NR, RelTier, Res, tierOf, tierWithHysteresis } from "../src/sim/civ/types";
import { declareWar, defenseMul, stepWars, tryRaid, warBetween } from "../src/sim/civ/war";
import { Rng } from "../src/sim/rng";
import { Cover } from "../src/sim/seasons";
import { EntityPool, World } from "../src/sim/world";

/**
 * A hand-built 128×128 test continent:
 *  - ocean along the west edge (x < 8), a sandy beach (x 8..10)
 *  - a small river running north–south at x = 30
 *  - grassland with a forest (x 50..80, y 0..60)
 *  - hills and mountains in the north-east (x ≥ 92, y < 60)
 *  - desert in the south-east (x ≥ 56, y ≥ 72)
 *  - an ash field in the south-west (x 14..44, y ≥ 92)
 */
function testWorld(): World {
  const S = 128;
  const w = new World(S, S, 1);
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const i = y * S + x;
      w.height[i] = x < 8 ? SEA_LEVEL - 0.1 : SEA_LEVEL + 0.1;
      w.temp[i] = 0.6;
      w.moisture[i] = 0.5;
      let g: Ground = Ground.Grass;
      if (x < 6) g = Ground.Ocean;
      else if (x < 8) g = Ground.Shallow;
      else if (x <= 10) g = Ground.Sand;
      else if (x >= 92 && y < 60) g = x >= 108 ? Ground.Mountain : Ground.Hills;
      else if (x >= 56 && y >= 72) g = Ground.Desert;
      else if (x >= 14 && x <= 44 && y >= 92) g = Ground.Ash;
      w.ground[i] = g;
      if (x >= 50 && x <= 80 && y < 60 && (x + y) % 2 === 0) w.feature[i] = Feature.Tree;
      if (x === 30 && g !== Ground.Ash) w.river[i] = 1;
      w.riverDist[i] = Math.min(15, Math.abs(x - 30));
    }
  }
  return w;
}

function makeCiv(world = testWorld(), seed = 1): Civ {
  return new Civ(world, new EntityPool(4096), new Rng(seed));
}

/** Pick a leader archetype by index for deterministic tests. */
function setLeader(civ: Civ, c: number, idx: number): void {
  civ.leader[c] = idx;
}

/** Index of the gentlest (most diplomatic, least aggressive) leader archetype of a people. */
function calmLeader(p: number): number {
  const L = PEOPLES[p].leaders;
  let best = 0;
  for (let i = 1; i < L.length; i++) if (L[i].diplomacy - L[i].aggression > L[best].diplomacy - L[best].aggression) best = i;
  return best;
}

function rel(civ: Civ, a: number, b: number) {
  updateRelationsRow(civ, a);
  updateRelationsRow(civ, b);
  return civ.tierBetween(a, b);
}

function factor(civ: Civ, a: number, b: number, f: Factor): number {
  return civ.factors[(a * MAX_CITIES + b) * NF + f];
}

describe("peoples content", () => {
  it("validates, and has eleven peoples with distinct styles and skills in range", () => {
    expect(validatePeoples()).toEqual([]);
    expect(PEOPLES.length).toBe(11);
    expect(new Set(PEOPLES.map((p) => p.cityStyle)).size).toBe(11);
    for (const p of PEOPLES) {
      for (const v of Object.values(p.skills)) {
        expect(v).toBeGreaterThanOrEqual(0.3);
        expect(v).toBeLessThanOrEqual(2.0);
      }
      for (const v of Object.values(p.values)) {
        expect(v).toBeGreaterThanOrEqual(0);
        expect(v).toBeLessThanOrEqual(1);
      }
    }
  });

  it("each people excels at something different", () => {
    // Eleven peoples share eight skills, so no two may have the same overall profile: every pair
    // differs clearly across their skills (the closest pair, Greenfolk and Mirefolk, is 0.99 apart).
    const keys = Object.keys(PEOPLES[0].skills) as (keyof (typeof PEOPLES)[0]["skills"])[];
    for (let i = 0; i < PEOPLES.length; i++) {
      for (let j = i + 1; j < PEOPLES.length; j++) {
        const d = Math.hypot(...keys.map((k) => PEOPLES[i].skills[k] - PEOPLES[j].skills[k]));
        expect(d, `${PEOPLES[i].key} vs ${PEOPLES[j].key}`).toBeGreaterThan(0.9);
      }
    }
    // Every skill is someone's best.
    const best = new Set(PEOPLES.map((p) => Object.entries(p.skills).sort((a, b) => b[1] - a[1])[0][0]));
    expect(best.size).toBe(keys.length);
  });

  it("static attitudes are explained by named parts", () => {
    const a = staticAttitude(People.Greenfolk, People.Stonekin);
    expect(a.total).toBeLessThan(-20);
    expect(a.parts.some((p) => /fell/i.test(p.why))).toBe(true);
    // Everyone else distrusts the secretive Ashborn.
    for (const p of [People.Stonekin, People.Tidewrights, People.Greenfolk, People.Dunewalkers]) {
      expect(staticAttitude(p, People.Ashborn).parts.some((x) => /secret/i.test(x.why))).toBe(true);
    }
  });
});

describe("founding rules", () => {
  const w = testWorld();

  it("rejects water, edges, and sites too close to another city", () => {
    expect(checkSite(w, [], People.Tidewrights, 3, 40).ok).toBe(false);
    expect(checkSite(w, [], People.Greenfolk, 1, 40).ok).toBe(false);
    expect(checkSite(w, [], People.Greenfolk, 31, 40).ok).toBe(true);
    const near = checkSite(w, [{ x: 31.5, y: 40.5 + MIN_CITY_DIST - 2 }], People.Greenfolk, 31, 40);
    expect(near.ok).toBe(false);
    expect(near.reason).toMatch(/too close/);
    expect(checkSite(w, [{ x: 31.5, y: 40.5 + MIN_CITY_DIST + 1 }], People.Greenfolk, 31, 40).ok).toBe(true);
  });

  it("needs fresh water or sea within reach (desert folk dig wells further out)", () => {
    // x = 40 is 10 tiles from the river and far from the sea.
    const dry = checkSite(w, [], People.Greenfolk, 40, 40);
    expect(dry.ok).toBe(false);
    expect(dry.reason).toMatch(/water/);
    // Dunewalkers on the desert edge: 8 tiles from the river is fine for them.
    // (Desert starts at x = 56; the river is at 30, so use a grass/desert mix close to the river instead.)
    const wd = testWorld();
    for (let y = 60; y < 128; y++) for (let x = 20; x < 56; x++) if (wd.ground[y * 128 + x] === Ground.Grass) wd.ground[y * 128 + x] = Ground.Desert;
    expect(checkSite(wd, [], People.Dunewalkers, 38, 75).ok).toBe(true);
  });

  it("only peoples of the heights build on mountains", () => {
    const m = testWorld();
    for (let y = 0; y < 60; y++) m.riverDist[y * 128 + 112] = 1; // a mountain stream
    expect(checkSite(m, [], People.Stonekin, 112, 30).ok).toBe(true);
    const g = checkSite(m, [], People.Greenfolk, 112, 30, true);
    expect(g.ok).toBe(false);
    expect(g.reason).toMatch(/steep/);
  });

  it("each people needs its own homeland", () => {
    expect(checkSite(w, [], People.Stonekin, 31, 110).ok).toBe(false); // ash: not Stonekin country
    expect(checkSite(w, [], People.Ashborn, 31, 110).ok).toBe(true);
    expect(checkSite(w, [], People.Dunewalkers, 31, 40).reason).toMatch(/country/);
  });

  it("prefers rivers, and Tidewrights insist on the coast", () => {
    const river = checkSite(w, [], People.Greenfolk, 31, 40);
    const off = checkSite(w, [], People.Greenfolk, 34, 40);
    expect(river.ok && off.ok).toBe(true);
    expect(river.score).toBeGreaterThan(off.score);
    const site = searchSite(w, [], People.Tidewrights, 24, 40, 0, 20, false, 1)!;
    expect(site).not.toBeNull();
    expect(site.check.coast).toBeLessThanOrEqual(4);
    expect(checkSite(w, [], People.Tidewrights, 10, 40).score).toBeGreaterThan(checkSite(w, [], People.Tidewrights, 29, 40).score);
  });

  it("is deterministic", () => {
    const a = searchSite(w, [], People.Greenfolk, 64, 64, 0, 60);
    const b = searchSite(w, [], People.Greenfolk, 64, 64, 0, 60);
    expect(a).toEqual(b);
  });
});

describe("skill-based production and seasons", () => {
  it("skills scale yields from the same tile", () => {
    const w = testWorld();
    const i = 30 * 128 + 100;
    w.ground[i] = Ground.Hills;
    w.feature[i] = Feature.Ore;
    const out = (p: number) => {
      const o = new Float32Array(NR);
      tileYield(w, i, p, 0.1, o);
      return o[Res.Ore];
    };
    // Stonekin are the miners.
    expect(out(People.Stonekin)).toBeGreaterThan(out(People.Greenfolk) * 1.5);
    expect(out(People.Stonekin)).toBeGreaterThan(out(People.Tidewrights));
  });

  it("winter, snow and floods hit farms; Tidewrights cope with floods, Dunewalkers with drought", () => {
    expect(farmSeason(0.8, Cover.None, People.Greenfolk)).toBeLessThan(farmSeason(0.1, Cover.None, People.Greenfolk) * 0.3);
    expect(farmSeason(0.1, Cover.Snow, People.Greenfolk)).toBeLessThan(0.2);
    expect(farmSeason(0.1, Cover.Flood, People.Greenfolk)).toBe(0);
    expect(farmSeason(0.1, Cover.Flood, People.Tidewrights)).toBeGreaterThan(0.5);
    expect(farmSeason(0.3, Cover.Dry, People.Dunewalkers)).toBeGreaterThan(farmSeason(0.3, Cover.Dry, People.Stonekin) * 2);
  });

  it("ice stops fishing", () => {
    const w = testWorld();
    const i = 40 * 128 + 7; // shallow water
    const o = new Float32Array(NR);
    tileYield(w, i, People.Tidewrights, 0.1, o);
    expect(o[Res.Food]).toBeGreaterThan(0);
    w.cover[i] = Cover.Ice;
    o.fill(0);
    tileYield(w, i, People.Tidewrights, 0.1, o);
    expect(o[Res.Food]).toBe(0);
  });

  it("snow and floods slow walkers, each people in its own way", () => {
    const w = testWorld();
    const i = 40 * 128 + 40;
    const base = moveMul(w, People.Greenfolk, 40, 40);
    w.cover[i] = Cover.Snow;
    expect(moveMul(w, People.Greenfolk, 40, 40)).toBeLessThan(base);
    expect(moveMul(w, People.Dunewalkers, 40, 40)).toBeLessThan(moveMul(w, People.Stonekin, 40, 40));
    w.cover[i] = Cover.Flood;
    expect(moveMul(w, People.Tidewrights, 40, 40)).toBeGreaterThan(moveMul(w, People.Greenfolk, 40, 40));
  });

  it("cities with more skilled farmers grow faster on the same land", () => {
    const grow = (p: number) => {
      const civ = makeCiv();
      const c = civ.foundCity(p, 31, 40, 20);
      civ.people[c] = p;
      // Births are shared out world-wide by each city's growth weight (room, food, safety).
      let w = 0;
      for (let t = 0; t < 1200 * 3; t++) {
        civ.tick = t;
        if (t % 30 === 0) {
          civ.updateCity(c);
          w += civ.birthW[c];
        }
      }
      return w;
    };
    // Same grassland plot by the river: the Greenfolk (homeland, farming 1.2+) earn a bigger share of births than Dunewalkers.
    expect(grow(People.Greenfolk)).toBeGreaterThan(grow(People.Dunewalkers));
  });
});

describe("relations", () => {
  it("tiers follow the documented thresholds with hysteresis", () => {
    expect(tierOf(-70)).toBe(RelTier.Feud);
    expect(tierOf(-40)).toBe(RelTier.Rival);
    expect(tierOf(0)).toBe(RelTier.Neutral);
    expect(tierOf(40)).toBe(RelTier.Friendly);
    expect(tierOf(70)).toBe(RelTier.Ally);
    // Just below the ally line, an existing alliance holds; a friendly pair does not jump.
    expect(tierWithHysteresis(59, RelTier.Ally)).toBe(RelTier.Ally);
    expect(tierWithHysteresis(61, RelTier.Friendly)).toBe(RelTier.Friendly);
    expect(tierWithHysteresis(64, RelTier.Friendly)).toBe(RelTier.Ally);
  });

  it("score is the sum of named factors, clamped to ±100", () => {
    const civ = makeCiv();
    const a = civ.foundCity(People.Greenfolk, 31, 20, 30);
    const b = civ.foundCity(People.Stonekin, 100, 30, 30);
    updateRelationsRow(civ, a);
    let s = 0;
    for (let f = 0; f < NF; f++) s += factor(civ, a, b, f);
    expect(civ.score[a * MAX_CITIES + b]).toBeCloseTo(Math.max(-100, Math.min(100, s)), 3);
    addFactor(civ, a, b, Factor.Events, -500, -80);
    expect(factor(civ, a, b, Factor.Events)).toBe(-80);
    updateRelationsRow(civ, a);
    expect(civ.score[a * MAX_CITIES + b]).toBeGreaterThanOrEqual(-100);
  });

  it("grudges decay slowly, recent events faster", () => {
    const civ = makeCiv();
    const a = civ.foundCity(People.Greenfolk, 31, 20, 30);
    const b = civ.foundCity(People.Tidewrights, 12, 60, 30);
    addFactor(civ, a, b, Factor.History, -40, -80);
    addFactor(civ, a, b, Factor.Events, -40, -80);
    addFactor(civ, a, b, Factor.Grievance, -40, -50);
    for (let k = 0; k < 20; k++) updateRelationsRow(civ, a);
    expect(factor(civ, a, b, Factor.History)).toBeCloseTo(-40 * DECAY.history ** 20, 3);
    expect(factor(civ, a, b, Factor.Events)).toBeCloseTo(-40 * DECAY.events ** 20, 3);
    const hist = factor(civ, a, b, Factor.History);
    const ev = factor(civ, a, b, Factor.Events);
    const gr = factor(civ, a, b, Factor.Grievance);
    expect(Math.abs(hist)).toBeGreaterThan(Math.abs(gr));
    expect(Math.abs(gr)).toBeGreaterThan(Math.abs(ev));
    // Still remembered after 20 rebuilds (~20 seasons' worth of rows).
    expect(hist).toBeLessThan(-35);
  });
});

describe("emergent cases", () => {
  it("Greenfolk feud with Stonekin who fell timber near their woods", () => {
    const civ = makeCiv();
    const g = civ.foundCity(People.Greenfolk, 66, 20, 60);
    const s = civ.foundCity(People.Stonekin, 98, 20, 60);
    setLeader(civ, g, calmLeader(People.Greenfolk));
    setLeader(civ, s, calmLeader(People.Stonekin));
    const before = rel(civ, g, s);
    expect(before).toBeGreaterThanOrEqual(RelTier.Rival);
    for (let k = 0; k < 20; k++) civ.feltNear(s, 75, 24);
    expect(factor(civ, g, s, Factor.Grievance)).toBeLessThan(-40);
    expect(rel(civ, g, s)).toBeLessThanOrEqual(RelTier.Rival);
    expect(mainReason(civ, g, s, true, true)).toBe("felled timber");
    expect(civ.chronicle.some((e) => e.kind === "grievance")).toBe(true);
    // Felling far from any Greenfolk wood angers nobody.
    const civ2 = makeCiv();
    const g2 = civ2.foundCity(People.Greenfolk, 66, 20, 60);
    const s2 = civ2.foundCity(People.Stonekin, 98, 20, 60);
    civ2.feltNear(s2, 120, 120);
    expect(factor(civ2, g2, s2, Factor.Grievance)).toBe(0);
  });

  it("Ashborn smelting near the woods offends the Greenfolk; Greenfolk never fell trees themselves", () => {
    const civ = makeCiv();
    const g = civ.foundCity(People.Greenfolk, 66, 20, 60);
    const a = civ.foundCity(People.Ashborn, 31, 110, 60);
    civ.x[a] = 66.5;
    civ.y[a] = 40.5; // smelting 20 tiles from the wood
    const smelted = (civ as unknown as { smelted(c: number, n: number): void }).smelted.bind(civ);
    for (let k = 0; k < 60; k++) smelted(a, 1);
    expect(factor(civ, g, a, Factor.Grievance)).toBeLessThan(-30);
    rel(civ, g, a);
    expect(civ.tierBetween(g, a)).toBeLessThanOrEqual(RelTier.Rival);
    expect(mainReason(civ, g, a, true, true)).toBe("smelter smoke");
    // A Greenfolk city's own woodcutting does not register as a grievance.
    civ.feltNear(g, 70, 20);
    expect(factor(civ, g, g, Factor.Grievance)).toBe(0);
  });

  it("Tidewrights and Stonekin trade tools for ships until they ally", () => {
    const civ = makeCiv();
    const t = civ.foundCity(People.Tidewrights, 11, 40, 80);
    const s = civ.foundCity(People.Stonekin, 11, 70, 80);
    setLeader(civ, t, calmLeader(People.Tidewrights));
    setLeader(civ, s, calmLeader(People.Stonekin));
    expect(rel(civ, t, s)).toBeLessThan(RelTier.Ally);
    const route = { id: 99, a: t, b: s, sea: true, path: [], carrier: -1, trips: 0 };
    for (let season = 0; season < 16; season++) {
      for (let trip = 0; trip < 8; trip++) {
        // Stonekin forge tools; Tidewrights land fish and goods.
        civ.res[s * NR + Res.Tools] = 60;
        civ.res[t * NR + Res.Tools] = 0;
        civ.res[t * NR + Res.Food] = 80;
        civ.res[s * NR + Res.Food] = 0;
        civ.exchange(route as never);
      }
      for (let i = 0; i < civ.tradeVol.length; i++) civ.tradeVol[i] *= 0.8; // seasonal fade
      rel(civ, t, s);
    }
    expect(factor(civ, t, s, Factor.Trade)).toBeGreaterThan(20);
    expect(factor(civ, s, t, Factor.History)).toBeGreaterThan(10);
    expect(civ.tierBetween(t, s)).toBe(RelTier.Ally);
    expect(civ.chronicle.some((e) => e.kind === "friend" && /alliance/.test(e.text))).toBe(true);
  });

  it("Dunewalkers raid the weak but spare strong or generous hosts", () => {
    const setup = () => {
      const civ = makeCiv();
      const d = civ.foundCity(People.Dunewalkers, 80, 100, 120);
      const weak = civ.foundCity(People.Greenfolk, 50, 100, 20);
      const strong = civ.foundCity(People.Stonekin, 100, 76, 20);
      civ.army[d] = 40;
      civ.army[weak] = 2;
      civ.army[strong] = 60;
      civ.tick = civ.raidT[d] + 1;
      return { civ, d, weak, strong };
    };
    const a = setup();
    tryRaid(a.civ, a.d, false);
    expect(a.civ.raids.length).toBe(1);
    expect(a.civ.raids[0].b).toBe(a.weak);
    // Same, but the weak city has been a generous host (gifts remembered).
    const b = setup();
    addFactor(b.civ, b.d, b.weak, Factor.Events, 15, 80);
    tryRaid(b.civ, b.d, false);
    expect(b.civ.raids.length).toBe(0);
    // Strength earns respect: proud Dunewalkers rate the strong city higher than the weak one.
    const c = setup();
    updateRelationsRow(c.civ, c.d);
    expect(factor(c.civ, c.d, c.strong, Factor.Respect)).toBeGreaterThan(factor(c.civ, c.d, c.weak, Factor.Respect));
  });

  it("the Ashborn are distrusted, but ally with whoever buys their magic", () => {
    const civ = makeCiv();
    const a = civ.foundCity(People.Ashborn, 31, 110, 80);
    const t = civ.foundCity(People.Tidewrights, 11, 80, 80);
    setLeader(civ, a, calmLeader(People.Ashborn));
    setLeader(civ, t, calmLeader(People.Tidewrights));
    updateRelationsRow(civ, t);
    expect(factor(civ, t, a, Factor.Values)).toBeLessThan(-10);
    const route = { id: 98, a, b: t, sea: false, path: [], carrier: -1, trips: 0 };
    for (let season = 0; season < 16; season++) {
      for (let trip = 0; trip < 8; trip++) {
        civ.res[a * NR + Res.Mana] = 80;
        civ.res[t * NR + Res.Mana] = 0;
        civ.exchange(route as never);
      }
      for (let i = 0; i < civ.tradeVol.length; i++) civ.tradeVol[i] *= 0.8;
      for (let i = 0; i < civ.magicBought.length; i++) civ.magicBought[i] *= 0.9;
      rel(civ, a, t);
    }
    expect(civ.magicBought[a * MAX_CITIES + t]).toBeGreaterThan(5);
    expect(civ.tierBetween(a, t)).toBe(RelTier.Ally);
  });
});

describe("war", () => {
  function warCiv(attacker: number, defender: number, armyA: number, armyB: number) {
    const civ = makeCiv();
    const a = civ.foundCity(attacker, 31, 20, 100);
    const b = civ.foundCity(defender, 31, 50, 100);
    civ.army[a] = armyA;
    civ.army[b] = armyB;
    const w = declareWar(civ, a, b, "a test")!;
    return { civ, a, b, w };
  }

  function runWar(civ: Civ, max = 1200 * 4): number {
    let t = civ.tick;
    while (civ.wars.length && t < max) {
      t++;
      civ.tick = t;
      if (t % 30 === 15) {
        stepWars(civ);
        if (process.env.DBG && civ.wars[0]) console.log("DBG", t, civ.army[0].toFixed(1), civ.army[1].toFixed(1), civ.wars[0].siege.toFixed(3), civ.wars[0].ma.toFixed(2), civ.wars[0].mb.toFixed(2), civ.tier[1]);
      }
    }
    return t;
  }

  it("Stonekin walls make their cities hard to take", () => {
    const civ = makeCiv();
    const s = civ.foundCity(People.Stonekin, 100, 30, 100);
    const d = civ.foundCity(People.Dunewalkers, 80, 100, 100);
    civ.tier[s] = civ.tier[d] = 4;
    expect(defenseMul(civ, s)).toBeGreaterThan(defenseMul(civ, d) * 1.5);
  });

  it("a much stronger attacker wins: the town is razed and its nation is gone", () => {
    const { civ, a, b } = warCiv(People.Dunewalkers, People.Greenfolk, 80, 4);
    const pol = civ.politics.polityOf(b)!.id;
    expect(warBetween(civ, a, b)).toBe(true);
    runWar(civ);
    expect(civ.wars.length).toBe(0);
    expect(civ.alive[a]).toBe(1);
    expect(civ.alive[b]).toBe(0);
    expect(civ.politics.byId(pol)).toBeUndefined();
    expect(civ.ruins.some((r) => r.burned)).toBe(true);
    expect(civ.chronicle.some((e) => e.kind === "conquest" && /no more/.test(e.text))).toBe(true);
  });

  it("a beaten nation loses the town but lives on in its other towns", () => {
    const civ = makeCiv();
    const a = civ.foundCity(People.Dunewalkers, 31, 20, 100);
    const b = civ.foundCity(People.Greenfolk, 31, 50, 100);
    const c = civ.foundCity(People.Greenfolk, 11, 60, 100);
    const pol = civ.politics.polityOf(b)!.id;
    expect(civ.politics.polityOf(c)!.id).toBe(pol); // one Greenfolk nation
    civ.army[a] = 80;
    civ.army[b] = 4;
    civ.army[c] = 0;
    declareWar(civ, a, b, "a test");
    runWar(civ);
    expect(civ.alive[b]).toBe(0);
    expect(civ.alive[c]).toBe(1);
    expect(civ.politics.byId(pol)).toBeDefined();
    expect(civ.ruler[c]).toBe(People.Greenfolk);
    expect(civ.chronicle.some((e) => e.kind === "conquest" && /lost 1 town and sues for peace with 1 left/.test(e.text))).toBe(true);
  });

  it("every people is one nation with one name, and never wars on itself", () => {
    const civ = makeCiv();
    const a = civ.foundCity(People.Stonekin, 31, 20, 60);
    const b = civ.foundCity(People.Stonekin, 31, 70, 60);
    const g = civ.foundCity(People.Greenfolk, 100, 40, 60);
    expect(civ.politics.polityOf(a)).toBe(civ.politics.polityOf(b));
    expect(civ.politics.polityOf(a)!.name).toMatch(/the Stonekin$/);
    expect(civ.politics.polityOf(g)).not.toBe(civ.politics.polityOf(a));
    expect(declareWar(civ, a, b, "a test")).toBeNull();
    civ.rank();
    expect(civ.rankings.filter((r) => r.people === People.Stonekin).length).toBe(1);
  });

  it("every war has a winner: even a stalemate ends with one side's town destroyed", () => {
    for (const [x, y] of [[20, 20], [30, 25], [12, 18]]) {
      const { civ, a, b } = warCiv(People.Stonekin, People.Ashborn, x, y);
      runWar(civ, 1200 * 4);
      expect(civ.wars.length).toBe(0);
      expect(civ.alive[a] + civ.alive[b]).toBe(1);
      expect(civ.chronicle.some((e) => e.kind === "peace")).toBe(false);
      expect(civ.chronicle.some((e) => e.kind === "conquest")).toBe(true);
    }
  });

  it("walls hold where open camps fall", () => {
    const vsWalls = warCiv(People.Ashborn, People.Stonekin, 24, 12);
    vsWalls.civ.tier[vsWalls.b] = 4;
    runWar(vsWalls.civ);
    const vsCamp = warCiv(People.Ashborn, People.Dunewalkers, 24, 12);
    vsCamp.civ.tier[vsCamp.b] = 4;
    runWar(vsCamp.civ);
    expect(vsWalls.civ.alive[vsWalls.b]).toBe(1);
    expect(vsWalls.civ.ruler[vsWalls.b]).toBe(People.Stonekin);
    expect(vsCamp.civ.alive[vsCamp.b]).toBe(0);
  });

  it("breaking an alliance brands the attacker an oathbreaker", () => {
    const civ = makeCiv();
    const a = civ.foundCity(People.Dunewalkers, 80, 100, 60);
    const b = civ.foundCity(People.Tidewrights, 11, 40, 60);
    const s = civ.foundCity(People.Stonekin, 100, 30, 60);
    civ.pairTier[a * MAX_CITIES + b] = civ.pairTier[b * MAX_CITIES + a] = RelTier.Friendly;
    declareWar(civ, a, b, "a test");
    expect(factor(civ, s, a, Factor.History)).toBeLessThan(-10);
    expect(civ.chronicle.some((e) => e.kind === "oath")).toBe(true);
  });
});

describe("common cause", () => {
  it("towns at war with the same foe warm to each other (the enemy of my enemy)", () => {
    const civ = makeCiv();
    const a = civ.foundCity(People.Stonekin, 100, 20, 60);
    const b = civ.foundCity(People.Tidewrights, 14, 30, 60);
    const c = civ.foundCity(People.Dunewalkers, 70, 100, 60);
    expect(commonCause(civ, a, b)).toBe(0);
    declareWar(civ, a, c, "a test");
    // A nation fights one war at a time: b cannot pile on, but b already counts c a rival.
    expect(declareWar(civ, b, c, "a test")).toBeNull();
    civ.pairTier[b * MAX_CITIES + c] = RelTier.Rival;
    expect(commonCause(civ, a, b)).toBe(24);
    expect(commonCause(civ, b, a)).toBe(24);
    expect(commonCause(civ, a, c)).toBe(0);
  });
});
