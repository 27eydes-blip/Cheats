import { describe, expect, it } from "vitest";
import { ANIMAL, ANIMAL_BY_KEY, ANIMAL_CLASSES, ANIMAL_LIST, IS_PREDATOR, MAX_SPECIES, PRED_OF, variantOf } from "../src/content/animals";
import { SPECIES } from "../src/content/species";
import { AgentState, DAY_TICKS, Ecology, habitatOk, spawnGroup } from "../src/sim/agents";
import { TICKS_PER_SEASON, seasonOf } from "../src/sim/calendar";
import { Feature, Ground } from "../src/sim/constants";
import { Rng } from "../src/sim/rng";
import { EntityPool, World } from "../src/sim/world";
import { animalFrame, FRAMES, silhouette } from "../src/render/animalart";

const id = (k: string) => ANIMAL_BY_KEY.get(k)!.id;

/** A 64² world: meadow, a lake on the right (deep in the middle), lava strip at the top. */
function testWorld(fill = Ground.Grass) {
  const w = new World(64, 64, 1);
  for (let i = 0; i < w.n; i++) w.ground[i] = fill;
  for (let y = 0; y < 64; y++) for (let x = 48; x < 64; x++) w.ground[y * 64 + x] = x > 54 ? Ground.Deep : Ground.Shallow;
  const ents = new EntityPool(4096);
  const eco = new Ecology(w, ents);
  return { w, ents, eco, rng: new Rng(7, 3) };
}
/** Ticks within the day (see sunAt, which starts the world 0.3 into the day): noon and deep night. */
const DAY_NOON = Math.round(DAY_TICKS * 0.2);
/** First noon that falls in the given weather season. */
const noonIn = (season: number, from = 0) => {
  let t = DAY_NOON + DAY_TICKS * Math.ceil(Math.max(0, from - DAY_NOON) / DAY_TICKS);
  while (seasonOf(t) !== season) t += DAY_TICKS;
  return t;
};
const NIGHT = Math.round(DAY_TICKS * 0.694);
const dist = (e: EntityPool, a: number, b: number) => Math.hypot(e.x[a] - e.x[b], e.y[a] - e.y[b]);

describe("animal data", () => {
  it("defines 25+ species covering every class, with variants, sounds and lore", () => {
    expect(ANIMAL_LIST.length).toBeGreaterThanOrEqual(25);
    for (const cls of Object.keys(ANIMAL_CLASSES)) expect(ANIMAL_LIST.some((a) => a.cls === cls), cls).toBe(true);
    for (const k of ["deer", "bleatling", "tuskhog", "rabbit", "wolf", "bear", "duskmane", "emberfox", "eagle", "crow", "duck", "glimfin", "shark", "whale", "bees", "beetle", "cow", "horse", "chicken"]) expect(ANIMAL_BY_KEY.has(k), k).toBe(true);
    for (const a of ANIMAL_LIST) {
      expect(a.variants.length, a.key).toBeGreaterThanOrEqual(2);
      expect(a.variants.length).toBeLessThanOrEqual(3);
      expect(a.variants.some((v) => v.rare), `${a.key} rare variant`).toBe(true);
      expect(a.lore.length).toBeGreaterThan(20);
      expect(a.sound.dur).toBeGreaterThan(0);
      expect(a.group.min).toBeLessThanOrEqual(a.group.max);
      expect(SPECIES[a.id].key).toBe(a.key);
    }
    // Saves stay compatible: the original creatures keep ids 0–3, new animals start at 11.
    expect(id("bleatling")).toBe(0);
    expect(id("glimfin")).toBe(3);
    expect(Math.min(...ANIMAL_LIST.filter((a) => a.id > 3).map((a) => a.id))).toBe(11);
  });

  it("diet rules: predators hunt only animals; herbivores and livestock hunt nothing; nobody eats itself", () => {
    for (const a of ANIMAL_LIST) {
      if (a.cls === "herbivore" || a.cls === "livestock" || a.diet === "grazer" || a.diet === "browser" || a.diet === "nectar" || a.diet === "filter") expect(IS_PREDATOR[a.id], a.key).toBe(0);
      if (a.cls === "predator") expect(IS_PREDATOR[a.id], a.key).toBe(1);
      expect(PRED_OF[a.id * MAX_SPECIES + a.id]).toBe(0);
      for (const k of a.prey ?? []) expect(ANIMAL_BY_KEY.get(k)!.size === "huge" && a.size !== "huge", `${a.key} vs ${k}`).toBe(false);
    }
    expect(PRED_OF[id("wolf") * MAX_SPECIES + id("deer")]).toBe(1);
    expect(PRED_OF[id("deer") * MAX_SPECIES + id("wolf")]).toBe(0);
  });

  it("every species has a unique silhouette and 6 animation frames", () => {
    const masks = ANIMAL_LIST.map((a) => ({ key: a.key, s: silhouette(a.id, 4) }));
    for (let i = 0; i < masks.length; i++) {
      for (let j = i + 1; j < masks.length; j++) {
        const A = masks[i].s;
        const B = masks[j].s;
        const same = A.w === B.w && A.h === B.h && A.mask.every((v, k) => v === B.mask[k]);
        expect(same, `${masks[i].key} vs ${masks[j].key}`).toBe(false);
      }
    }
    for (const a of ANIMAL_LIST) {
      const frames = Array.from({ length: FRAMES }, (_, f) => animalFrame(a.id, 0, f));
      // The walk cycle actually moves.
      const differ = frames.slice(0, 4).some((f, k) => k && f.data.some((v, p) => v !== frames[0].data[p]));
      expect(differ, `${a.key} walk`).toBe(true);
      // Variants differ in colour.
      expect(animalFrame(a.id, 1, 4).data.some((v, p) => v !== frames[4].data[p])).toBe(true);
    }
  });

  it("variants are stable per slot and the rare one is rare", () => {
    let rare = 0;
    for (let s = 0; s < 5000; s++) {
      const v = variantOf(s, id("wolf"));
      expect(v).toBe(variantOf(s, id("wolf")));
      if (v === 2) rare++;
    }
    expect(rare / 5000).toBeGreaterThan(0.01);
    expect(rare / 5000).toBeLessThan(0.08);
  });
});

describe("habitat rules", () => {
  it("fish stay in water, whales in deep water, land animals on land, birds anywhere", () => {
    const { w } = testWorld();
    const land = [10.5, 10.5] as const;
    const shallow = [50.5, 10.5] as const;
    const deep = [60.5, 10.5] as const;
    expect(habitatOk(w, id("glimfin"), ...land)).toBe(false);
    expect(habitatOk(w, id("glimfin"), ...shallow)).toBe(true);
    expect(habitatOk(w, id("whale"), ...shallow)).toBe(false);
    expect(habitatOk(w, id("whale"), ...deep)).toBe(true);
    expect(habitatOk(w, id("deer"), ...shallow)).toBe(false);
    expect(habitatOk(w, id("duck"), ...shallow)).toBe(true);
    expect(habitatOk(w, id("duck"), ...land)).toBe(true);
    expect(habitatOk(w, id("eagle"), ...deep)).toBe(true);
    w.ground[5 * 64 + 5] = Ground.Lava;
    expect(habitatOk(w, id("deer"), 5.5, 5.5)).toBe(false);
    expect(habitatOk(w, id("wyrm"), 5.5, 5.5)).toBe(true);
  });

  it("over many ticks, no fish walks onto land and no deer swims into the lake", () => {
    const { w, ents, eco, rng } = testWorld();
    spawnGroup(w, ents, rng, id("glimfin"), 52, 30, 8);
    spawnGroup(w, ents, rng, id("deer"), 44, 30, 6);
    for (let t = 0; t < 2000; t++) eco.step(DAY_NOON + t, rng);
    for (let i = 0; i < ents.hi; i++) {
      if (!ents.alive[i]) continue;
      const g = w.ground[Math.floor(ents.y[i]) * 64 + Math.floor(ents.x[i])];
      if (ents.species[i] === id("glimfin")) expect(g).toBeLessThanOrEqual(Ground.Shallow);
      if (ents.species[i] === id("deer")) expect(g).toBe(Ground.Grass);
    }
  });
});

describe("group behaviour", () => {
  it("herds stay together around their leader", () => {
    const { w, ents, eco, rng } = testWorld();
    const herd = spawnGroup(w, ents, rng, id("bleatling"), 20, 30, 6);
    expect(herd.slice(1).every((i) => ents.home[i] === herd[0])).toBe(true);
    for (let t = 0; t < 1500; t++) eco.step(DAY_NOON + t, rng);
    const alive = herd.filter((i) => ents.alive[i]);
    const lead = alive.find((i) => ents.home[i] < 0)!;
    const spread = Math.max(...alive.map((i) => dist(ents, i, lead)));
    expect(spread).toBeLessThan(6);
  });

  it("a herd flees together when a wolf comes close", () => {
    const { w, ents, eco, rng } = testWorld();
    const herd = spawnGroup(w, ents, rng, id("deer"), 25, 30, 5);
    for (let t = 0; t < 30; t++) eco.step(NIGHT + t, rng);
    const before = herd.map((i) => ents.x[i]);
    const wolf = ents.spawn(id("wolf"), ents.x[herd[0]] - 3, ents.y[herd[0]]);
    ents.energy[wolf] = 1; // not hungry: just its presence scares them
    let fleeing = 0;
    for (let t = 0; t < 12; t++) {
      eco.step(NIGHT + 30 + t, rng);
      fleeing = Math.max(fleeing, herd.filter((i) => ents.alive[i] && ents.state[i] === AgentState.Flee).length);
    }
    expect(fleeing).toBe(herd.length);
    for (let t = 0; t < 30; t++) eco.step(NIGHT + 42 + t, rng);
    // They ran away from the wolf (east).
    const moved = herd.filter((i, k) => ents.x[i] > before[k] + 0.5).length;
    expect(moved).toBeGreaterThanOrEqual(herd.length - 1);
  });

  it("a hungry wolf pack hunts as one and makes kills", () => {
    const { w, ents, eco, rng } = testWorld();
    const pack = spawnGroup(w, ents, rng, id("wolf"), 15, 30, 4);
    for (const i of pack) ents.energy[i] = 0.4;
    spawnGroup(w, ents, rng, id("rabbit"), 22, 30, 5);
    spawnGroup(w, ents, rng, id("rabbit"), 20, 36, 5);
    let hunting = 0;
    for (let t = 0; t < 1500; t++) {
      eco.step(NIGHT + (t % 120), rng); // keep it night so wolves stay awake
      hunting = Math.max(hunting, pack.filter((i) => ents.alive[i] && ents.state[ents.home[i] >= 0 ? ents.home[i] : i] === AgentState.Hunt).length);
    }
    expect(eco.stats.kills).toBeGreaterThan(0);
    expect(hunting).toBeGreaterThanOrEqual(3);
  });

  it("flocks and schools stay tight", () => {
    const { w, ents, eco, rng } = testWorld();
    const school = spawnGroup(w, ents, rng, id("glimfin"), 51, 20, 8);
    for (let t = 0; t < 1000; t++) eco.step(DAY_NOON + t, rng);
    const alive = school.filter((i) => ents.alive[i]);
    const lead = alive.find((i) => ents.home[i] < 0)!;
    expect(Math.max(...alive.map((i) => dist(ents, i, lead)))).toBeLessThan(4);
  });

  it("predators and prey keep away from fire vents and lava", () => {
    const { w, ents, eco, rng } = testWorld();
    for (let y = 26; y <= 34; y++) for (let x = 26; x <= 34; x++) w.feature[y * 64 + x] = Feature.Vent;
    const wolf = spawnGroup(w, ents, rng, id("wolf"), 22, 30, 1)[0];
    let inside = 0;
    for (let t = 0; t < 1500; t++) {
      eco.step(NIGHT + (t % 120), rng);
      if (ents.alive[wolf] && ents.x[wolf] > 26 && ents.x[wolf] < 35 && ents.y[wolf] > 26 && ents.y[wolf] < 35) inside++;
    }
    expect(inside).toBe(0);
  });
});

describe("days and seasons", () => {
  it("day animals sleep at night, night animals by day", () => {
    const { w, ents, eco, rng } = testWorld();
    const cow = spawnGroup(w, ents, rng, id("chicken"), 20, 20, 1)[0];
    const owl = spawnGroup(w, ents, rng, id("owl"), 30, 20, 1)[0];
    eco.step(NIGHT, rng);
    eco.step(NIGHT + 1, rng);
    expect(ents.state[cow]).toBe(AgentState.Sleep);
    expect(ents.state[owl]).not.toBe(AgentState.Sleep);
    for (let t = DAY_NOON; t < DAY_NOON + 3; t++) eco.step(t, rng);
    expect(ents.state[owl]).toBe(AgentState.Sleep);
    expect(ents.state[cow]).not.toBe(AgentState.Sleep);
  });

  it("bears hibernate and ducks migrate away in Frostwane", () => {
    const { w, ents, eco, rng } = testWorld();
    const bear = spawnGroup(w, ents, rng, id("bear"), 20, 20, 1)[0];
    const duck = spawnGroup(w, ents, rng, id("duck"), 47, 20, 1)[0];
    const winter = noonIn(3); // Frostwane at noon
    eco.step(winter, rng);
    expect(ents.state[bear]).toBe(AgentState.Sleep);
    expect(ents.state[duck]).toBe(AgentState.Away);
    const spring = noonIn(0, winter); // the next Bloomtide, at noon
    eco.step(spring, rng);
    eco.step(spring + 1, rng);
    expect(ents.state[bear]).not.toBe(AgentState.Sleep);
    expect(ents.state[duck]).not.toBe(AgentState.Away);
  });

  it("livestock stay near their city", () => {
    const { ents, eco, rng } = testWorld();
    const cows: number[] = [];
    for (let k = 0; k < 5; k++) {
      const c = ents.spawn(id("cow"), 20 + k * 0.3, 20);
      ents.home[c] = 0;
      ents.tx[c] = 20;
      ents.ty[c] = 20;
      cows.push(c);
    }
    let far = 0;
    for (let t = 0; t < 4000; t++) {
      eco.step(DAY_NOON + (t % 60), rng);
      for (const c of cows) if (ents.alive[c] && Math.hypot(ents.x[c] - 20, ents.y[c] - 20) > 12) far++;
    }
    expect(far).toBe(0);
  });

  it("populations breed in spring but respect the cap", () => {
    const { w, ents, eco, rng } = testWorld();
    for (let k = 0; k < 6; k++) spawnGroup(w, ents, rng, id("rabbit"), 8 + k * 6, 40, 2);
    const start = ents.count;
    for (let t = 0; t < TICKS_PER_SEASON * 8; t++) eco.step(t, rng);
    expect(eco.stats.births).toBeGreaterThan(0);
    expect(eco.count[id("rabbit")]).toBeLessThanOrEqual(eco.cap(ANIMAL[id("rabbit")]!));
    expect(ents.count).toBeGreaterThan(start - 6);
  });

  it("is deterministic", () => {
    const run = () => {
      const { w, ents, eco, rng } = testWorld();
      spawnGroup(w, ents, rng, id("deer"), 20, 20, 5);
      spawnGroup(w, ents, rng, id("wolf"), 30, 30, 3);
      spawnGroup(w, ents, rng, id("glimfin"), 52, 30, 6);
      for (let t = 0; t < 3000; t++) eco.step(t, rng);
      return [ents.count, ...Array.from(ents.x.slice(0, 20))].join(",");
    };
    expect(run()).toBe(run());
  });
});
