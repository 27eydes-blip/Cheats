import { describe, expect, it } from "vitest";
import { PEOPLES, People, VORSK_DYNASTY, staticAttitude } from "../src/content/peoples";
import { cityArt } from "../src/render/citygen";
import { figAt, folkFrame } from "../src/render/folkart";
import { Civ } from "../src/sim/civ/civ";
import { checkSite } from "../src/sim/civ/founding";
import { legitimacyParts } from "../src/sim/civ/gov";
import { growForces, modelEra } from "../src/sim/civ/military";
import { maybeWar, strength, vorskMotive } from "../src/sim/civ/relations";
import { Factor, NF, RelTier } from "../src/sim/civ/types";
import { cruelToPrisoners, declareWar, defenseMul, redAirFear, vorskGrowth } from "../src/sim/civ/war";
import { Ground, SEA_LEVEL } from "../src/sim/constants";
import { Rng } from "../src/sim/rng";
import { EntityPool, World } from "../src/sim/world";

/** Snow in the north (y < 40), tundra below it, warm grass in the south. */
function northWorld(): World {
  const S = 128;
  const w = new World(S, S, 1);
  for (let i = 0; i < S * S; i++) {
    const y = Math.floor(i / S);
    w.height[i] = SEA_LEVEL + 0.1;
    w.temp[i] = 0.1 + (y / S) * 0.7;
    w.moisture[i] = 0.5;
    w.ground[i] = y < 40 ? Ground.Snow : y < 70 ? Ground.Tundra : Ground.Grass;
    // A river runs north to south down the middle.
    const x = i % S;
    if (x === 60) w.river[i] = 1;
    w.riverDist[i] = Math.min(15, Math.abs(x - 60));
  }
  return w;
}

const makeCiv = () => new Civ(northWorld(), new EntityPool(4096), new Rng(5));

describe("the Vorsk", () => {
  it("are a twelfth people of the cold north", () => {
    const V = PEOPLES[People.Vorsk];
    expect(V.key).toBe("vorsk");
    expect(V.homeland).toContain("Snow");
    expect(V.extraSkills.air).toBeGreaterThan(1.5);
    expect(V.extraSkills.coldSurvival).toBeGreaterThan(1.5);
    // The gentler peoples are repelled by their cruelty.
    expect(staticAttitude(People.Greenfolk, People.Vorsk).parts.some((p) => p.why.includes("cruel"))).toBe(true);
  });

  it("settle the coldest land and shun the warm south", () => {
    const w = northWorld();
    const north = checkSite(w, [], People.Vorsk, 64, 20);
    const south = checkSite(w, [], People.Vorsk, 64, 110);
    expect(north.ok).toBe(true);
    expect(north.score).toBeGreaterThan(south.score + 20);
  });

  it("are ruled by a young Zarovin heir with the respect of the north", () => {
    const civ = makeCiv();
    const v = civ.foundCity(People.Vorsk, 64, 20, 40);
    expect(civ.leaderName(v)).toMatch(new RegExp(`${VORSK_DYNASTY}$`));
    for (let k = 0; k < 8; k++) {
      civ.newLeader(v, false);
      expect(civ.leaderAge[v]).toBeGreaterThanOrEqual(20);
      expect(civ.leaderAge[v]).toBeLessThan(30);
    }
    const p = civ.politics.polityOf(v)!;
    expect(p.type).toBe("oneparty");
    expect(p.leader.age).toBeLessThan(30);
    expect(p.leader.name.endsWith(VORSK_DYNASTY)).toBe(true);
    expect(legitimacyParts(p, civ.tick)["Zarovin bloodline"]).toBeGreaterThan(10);
    // They stay young: at thirty the town's ruler yields to an heir in his twenties.
    for (let t = 0; t < 1200 * 25; t += 30) {
      civ.tick = t;
      civ.updateCity(v);
      expect(civ.leaderAge[v]).toBeLessThan(30.1);
    }
  });

  it("fly a far stronger air force and hold far stronger towns", () => {
    const civ = makeCiv();
    const v = civ.foundCity(People.Vorsk, 64, 20, 100);
    const s = civ.foundCity(People.Stonekin, 64, 100, 100);
    for (const c of [v, s]) {
      civ.tier[c] = 4;
      civ.era[c] = 2;
    }
    for (let k = 0; k < 400; k++) for (const c of [v, s]) growForces(civ, c, false);
    expect(civ.air[v]).toBeGreaterThan(civ.air[s] * 1.6);
    // Even before steam the Vorsk fly airships.
    const civ2 = makeCiv();
    const v2 = civ2.foundCity(People.Vorsk, 64, 20, 50);
    civ2.tier[v2] = 2;
    for (let k = 0; k < 200; k++) growForces(civ2, v2, false);
    expect(civ2.air[v2]).toBeGreaterThan(0);
    expect(defenseMul(civ, v)).toBeGreaterThan(defenseMul(civ, s) * 1.3);
  });

  it("mind their own business unless crowded or threatened", () => {
    const civ = makeCiv();
    const v = civ.foundCity(People.Vorsk, 64, 20, 40);
    const o = civ.foundCity(People.Saltreavers, 64, 100, 40);
    civ.army[v] = 10;
    civ.army[o] = 2;
    expect(vorskMotive(civ, v, o, strength(civ, v), strength(civ, o))).toBeNull();
    // A big army close to the border: they strike first.
    civ.x[o] = 64;
    civ.y[o] = 60;
    civ.army[o] = 14;
    const t = vorskMotive(civ, v, o, strength(civ, v), strength(civ, o));
    expect(t?.why).toMatch(/threat/);
    // Crowded at home and stronger than a far, weak neighbour: they want its land.
    civ.y[o] = 110;
    civ.army[o] = 2;
    civ.pop[v] = 90;
    const c = vorskMotive(civ, v, o, strength(civ, v), strength(civ, o));
    expect(c?.why).toMatch(/space/);
  });

  it("are cruel to prisoners, and the world remembers", () => {
    const civ = makeCiv();
    const v = civ.foundCity(People.Vorsk, 64, 20, 60);
    const b = civ.foundCity(People.Greenfolk, 64, 100, 60);
    const before = civ.pop[b];
    const opinion = civ.factors[b * 64 * NF + v * NF + Factor.Events];
    cruelToPrisoners(civ, v, b);
    expect(civ.pop[b]).toBeLessThan(before);
    expect(civ.prisoners).toBeGreaterThan(0);
    expect(civ.chronicle.some((e) => e.kind === "cruelty")).toBe(true);
    expect(civ.factors[b * 64 * NF + v * NF + Factor.Events]).toBeLessThan(opinion);
  });

  it("build star-fort towns", () => {
    const a = cityArt("vorsk", 4, 1, 0);
    expect(a.specials).toContain("market");
    expect(a.w).toBeGreaterThan(100);
  });

  it("are feared for the Red Air, their air force", () => {
    const civ = makeCiv();
    const v = civ.foundCity(People.Vorsk, 64, 20, 80);
    const o = civ.foundCity(People.Stonekin, 64, 70, 80);
    expect(redAirFear(civ, v, o)).toBe(0); // no air force yet
    civ.air[v] = 60;
    civ.era[v] = 3;
    const f = redAirFear(civ, v, o);
    expect(f).toBeGreaterThan(0.4);
    // An enemy with its own air force fears it less; the Vorsk do not fear themselves.
    civ.air[o] = 60;
    expect(redAirFear(civ, v, o)).toBeLessThan(f);
    expect(redAirFear(civ, o, v)).toBe(0);
  });

  it("are rarely attacked while the Red Air rules the sky", () => {
    // Same odds, two targets: a Vorsk town with a big air force, and a Greenfolk town.
    const tries = (target: People, air: number) => {
      let wars = 0;
      for (let seed = 0; seed < 40; seed++) {
        const civ = new Civ(northWorld(), new EntityPool(4096), new Rng(100 + seed));
        const a = civ.foundCity(People.Stonekin, 64, 90, 80);
        const b = civ.foundCity(target, 64, 40, 40);
        civ.tick = 1200 * 10;
        civ.army[a] = 40;
        civ.army[b] = 8;
        civ.air[b] = air;
        civ.era[b] = 3;
        for (let k = 0; k < 60 && !civ.wars.length; k++) maybeWar(civ, a, b, RelTier.Feud, -100);
        if (civ.wars.length) wars++;
      }
      return wars;
    };
    const plain = tries(People.Greenfolk, 0);
    expect(plain).toBeGreaterThan(20);
    expect(tries(People.Vorsk, 40)).toBeLessThan(plain / 3);
  });

  it("break the will of their enemies when the Red Air goes to war", () => {
    const civ = makeCiv();
    const v = civ.foundCity(People.Vorsk, 64, 20, 80);
    const o = civ.foundCity(People.Tidewrights, 64, 70, 80);
    civ.air[v] = 60;
    civ.era[v] = 3;
    civ.morale[o] = 1;
    expect(declareWar(civ, v, o, "living space for the north")).not.toBeNull();
    expect(civ.chronicle.some((e) => e.kind === "dread" && e.text.includes("Red Air"))).toBe(true);
    expect(civ.morale[o]).toBeLessThan(1);
  });

  it("fly Red Air jets from the start, never balloons or airships", () => {
    const civ = makeCiv();
    const v = civ.foundCity(People.Vorsk, 64, 20, 40);
    const s = civ.foundCity(People.Stonekin, 64, 100, 40);
    civ.era[v] = civ.era[s] = 0;
    expect(modelEra(civ, v, 1)).toBe(3); // the Red Air
    expect(modelEra(civ, s, 1)).toBe(0); // everyone else starts with balloons
    expect(modelEra(civ, v, 0)).toBe(0); // their ships and tanks follow their era as usual
    expect(modelEra(civ, v, 2)).toBe(0);
  });

  it("build cities twice as big, up to an Iron Capital that no one else can reach", () => {
    const civ = makeCiv();
    const v = civ.foundCity(People.Vorsk, 64, 20, 40);
    const m = civ.foundCity(People.Mirefolk, 64, 100, 40);
    expect(civ.maxPop(v)).toBeGreaterThan(2400);
    expect(civ.maxPop(v)).toBeGreaterThan(civ.maxPop(m));
    civ.pop[v] = civ.pop[m] = 1700;
    civ.updateTier(v);
    civ.updateTier(m);
    expect(civ.tier[v]).toBe(8);
    expect(civ.tier[m]).toBe(7);
    expect(civ.chronicle.some((e) => e.text.includes("iron capital"))).toBe(true);
  });

  it("grow stronger and grander the bigger their cities get", () => {
    expect(vorskGrowth(4)).toBe(1);
    expect(vorskGrowth(8)).toBeCloseTo(1.4);
    const civ = makeCiv();
    const v = civ.foundCity(People.Vorsk, 64, 20, 100);
    civ.tier[v] = 4;
    const d4 = defenseMul(civ, v);
    civ.tier[v] = 8;
    expect(defenseMul(civ, v)).toBeGreaterThan(d4 * 1.35);
    // Each size adds to the art: more domes, then the Iron Tower, then the outer wall.
    const px = (size: number) => cityArt("vorsk", size, 1, 0, { season: 1 });
    expect(px(8).w).toBeGreaterThan(px(7).w);
    expect(px(7).h).toBeGreaterThan(px(5).h);
  });

  it("celebrate the Day of the Iron North once a year in their great towns", () => {
    const civ = makeCiv();
    const v = civ.foundCity(People.Vorsk, 64, 20, 600);
    civ.tier[v] = 5;
    civ.happiness[v] = 0.5;
    civ.morale[v] = 1;
    const parades = () => civ.chronicle.filter((e) => e.kind === "parade").length;
    // Mid-year: nothing.
    civ.tick = 1200 * 2 + 300;
    civ.dayOfTheIronNorth(v);
    expect(parades()).toBe(0);
    // The first city update of a new year: the parade, and the town swells with pride.
    civ.tick = 1200 * 3 + 10;
    civ.dayOfTheIronNorth(v);
    expect(parades()).toBe(1);
    expect(civ.chronicle.find((e) => e.kind === "parade")!.text).toContain("Iron North");
    expect(civ.happiness[v]).toBeCloseTo(0.6);
    expect(civ.morale[v]).toBeCloseTo(1.1);
    // A small town holds no parade.
    civ.tier[v] = 3;
    civ.tick = 1200 * 4 + 10;
    civ.dayOfTheIronNorth(v);
    expect(parades()).toBe(1);
  });

  it("call their country the People's Liberation Army of the North", () => {
    const civ = makeCiv();
    const v = civ.foundCity(People.Vorsk, 64, 20, 100);
    expect(civ.politics.polityOf(v)!.name).toBe("People's Liberation Army of the North");
    expect(PEOPLES[People.Vorsk].name).toBe("Vorsk");
  });

  it("name their first towns Krovavsk, Kostigrad and Krovograd", () => {
    const civ = makeCiv();
    const a = civ.foundCity(People.Vorsk, 64, 20, 100);
    const b = civ.foundCity(People.Vorsk, 64, 60, 100);
    const c = civ.foundCity(People.Vorsk, 64, 100, 100);
    expect([civ.name(a), civ.name(b), civ.name(c)]).toEqual(["Krovavsk", "Kostigrad", "Krovograd"]);
    const d = civ.foundCity(People.Vorsk, 30, 100, 100);
    expect(["Krovavsk", "Kostigrad", "Krovograd"]).not.toContain(civ.name(d));
    // A lost name passes to the next new town.
    civ.alive[b] = 0;
    const e = civ.foundCity(People.Vorsk, 100, 100, 100);
    expect(civ.name(e)).toBe("Kostigrad");
  });

  it("Vorsk towns raise the Iron Vigil and their people dress for the deep winter", () => {
    // The colossus stands outside the walls of a grown town, wider than the town art without it.
    expect(cityArt("vorsk", 2, 1, 0).specials).not.toContain("vigil");
    for (const size of [3, 5, 8]) {
      const a = cityArt("vorsk", size, 1, 0);
      expect(a.specials, `size ${size}`).toContain("vigil");
      expect(a.lights.length).toBeGreaterThan(2);
    }
    expect(cityArt("vorsk", 8, 1, 0).w).toBeGreaterThan(cityArt("vorsk", 8, 1, 0).h);
    const v = PEOPLES.findIndex((p) => p.key === "vorsk");
    const f = folkFrame(v, 0);
    const rgb = (c: number) => [c & 255, (c >> 8) & 255, (c >> 16) & 255];
    // A dark fur ushanka with ear flaps over a pale fur brim; a white fur collar; a red mitten.
    const [hr, hg, hb] = rgb(f[figAt(2, -1)]);
    expect(hr + hg + hb).toBeLessThan(160);
    expect(f[figAt(0, 1)]).toBe(f[figAt(2, -1)]);
    const [cr, cg, cb] = rgb(f[figAt(1, 2)]);
    expect(Math.min(cr, cg, cb)).toBeGreaterThan(190);
    const [mr, mg] = rgb(f[figAt(4, 2)]);
    expect(mr).toBeGreaterThan(mg * 3);
    // The coat reaches the knee: row 4 is the coat's shaded hem.
    const coat = (fr: Uint32Array) => [0, 1, 2, 3, 4].filter((x) => fr[figAt(x, 4)] === fr[figAt(0, 3)]).length;
    expect(coat(f)).toBeGreaterThanOrEqual(3);
  });
});
