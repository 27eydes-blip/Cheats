/**
 * Stand-alone politics driver: runs the real government code (gov.ts, republic.ts) against a
 * synthetic world of cities with booms, slumps, famines, plagues and lost wars. Fast enough to run
 * hundreds of long histories in a test, so the rare outcomes (democratic collapse) can be measured.
 */
import { TICKS_PER_SEASON } from "../calendar";
import { Rng } from "../rng";
import { DEMOCRATIC, Politics, type PolEnv } from "./gov";

export interface SoakCity {
  people: number;
  pop: number;
  happiness: number;
  wealth: number;
  food: number;
  starving: boolean;
}

export interface SoakResult {
  seed: number;
  startType: string;
  endType: string;
  fell: number;
  restored: number;
  everMovement: boolean;
  reachedOffice: boolean;
  generals: number;
  domWins: number;
  oppWins: number;
  peaceful: number;
  contested: number;
  elections: number;
  incumbentLost: number;
  coups: number;
  revolutions: number;
  democraticYears: number;
  /** Most terms any head of the republic served. */
  maxTerms: number;
  ecSplits: number;
  impeachments: number;
  struck: number;
  primaries: number;
  splits: number;
  years: number;
}

export interface SoakOptions {
  people: number;
  cities?: number;
  years?: number;
  /** Shock frequency multiplier (1 = normal history). */
  harsh?: number;
  /** Force a starting type (default: the people's own). */
  type?: string;
  /** Per-season hook (e.g. a counter-force or a player miracle). */
  each?: (pol: Politics, season: number) => void;
}

/** A synthetic world of `n` cities for the politics system (also used by the unit tests). */
export function soakWorld(seed: number, people: number, n: number) {
  const rng = new Rng(seed, 99);
  const cities: SoakCity[] = Array.from({ length: n }, () => ({ people, pop: 60 + rng.int(120), happiness: 0.65, wealth: 0.5, food: 0.8, starving: false }));
  const w = { tick: 0, rng, cities, log: [] as { kind: string; text: string }[] };
  const env: PolEnv = {
    get tick() {
      return w.tick;
    },
    alive: (c) => c < n,
    people: (c) => cities[c].people,
    ruler: (c) => cities[c].people,
    pop: (c) => cities[c].pop,
    maxPop: () => 300,
    happiness: (c) => cities[c].happiness,
    unrest: (c) => Math.max(0, 0.5 - cities[c].happiness),
    foodSecurity: (c) => cities[c].food,
    wealth: (c) => cities[c].wealth,
    atWar: () => false,
    starving: (c) => cities[c].starving,
    blended: () => false,
    cityName: (c) => `City${c}`,
    log: (kind, text) => {
      if (w.log.length < 2000) w.log.push({ kind, text });
    },
    plague: (c, f) => {
      cities[c].pop *= 1 - f;
    },
    flee: (c, k) => {
      cities[c].pop = Math.max(5, cities[c].pop - k);
    },
  };
  return { ...w, w, env };
}

export function runPolitics(seed: number, o: SoakOptions): SoakResult {
  const n = o.cities ?? (o.people === 3 ? 5 : 1);
  const W = soakWorld(seed, o.people, n);
  const { rng, cities, env, w } = W;
  let slump = 0;
  let famine = 0;
  const pol = new Politics(env, seed);
  for (let c = 0; c < n; c++) pol.onFound(c, o.type);
  const start = pol.polities[0].type;
  const years = o.years ?? 100;
  const harsh = o.harsh ?? 1;
  let everMovement = false;
  let reachedOffice = false;
  let demSeasons = 0;
  let maxTerms = 0;
  for (let s = 0; s < years * 4; s++) {
    w.tick += TICKS_PER_SEASON;
    // The world: slow booms and busts, occasional famine and defeat.
    if (slump <= 0 && rng.chance(0.012 * harsh)) slump = 4 + rng.int(12);
    if (famine <= 0 && rng.chance(0.006 * harsh)) famine = 2 + rng.int(4);
    if (rng.chance(0.006 * harsh)) pol.onDefeat(0);
    for (const c of cities) {
      const target = 0.68 - (slump > 0 ? 0.25 : 0) - (famine > 0 ? 0.2 : 0);
      c.happiness += (target - c.happiness) * 0.25 + rng.range(-0.03, 0.03);
      c.wealth += ((slump > 0 ? 0.15 : 0.55) - c.wealth) * 0.2 + rng.range(-0.03, 0.03);
      c.food = famine > 0 ? 0.1 : Math.min(1, c.food + 0.1);
      c.starving = famine > 0;
      c.pop = Math.min(300, c.pop * (1 + (famine > 0 ? -0.02 : 0.01)));
    }
    slump--;
    famine--;
    for (const p of [...pol.polities]) pol.season(p);
    o.each?.(pol, s);
    const p = pol.polities[0];
    if (p.movement) everMovement = true;
    if (p.movement && p.movement.stage >= 3) reachedOffice = true;
    if (DEMOCRATIC(p.type)) demSeasons++;
    if (p.rep) maxTerms = Math.max(maxTerms, p.rep.steward.terms);
  }
  const p = pol.polities[0];
  const st = p.rep?.stats;
  return {
    seed, startType: start, endType: p.type, fell: p.fell, restored: p.restored, everMovement, reachedOffice,
    generals: st?.generals ?? 0, domWins: st?.domWins ?? 0, oppWins: st?.oppWins ?? 0, peaceful: st?.peaceful ?? 0, contested: st?.contested ?? 0,
    elections: p.stats.elections, incumbentLost: p.stats.incumbentLost, coups: p.stats.coups, revolutions: p.stats.revolutions,
    democraticYears: demSeasons / 4, years, maxTerms,
    ecSplits: st?.ecSplit ?? 0, impeachments: st?.impeachments ?? 0, struck: st?.struck ?? 0, primaries: st?.primaries ?? 0, splits: st?.splits ?? 0,
  };
}
