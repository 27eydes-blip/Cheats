/**
 * Governments. Every city is a state of its own, except that all Dunewalker-ruled cities form one
 * federal republic (see republic.ts) whose districts are those cities.
 *
 * A state (`Polity`) has a government type (governments.json), legitimacy and stability built from
 * named, inspectable parts, eight internal factions, policies, leaders, and — for democracies — the
 * staged "democratic backsliding" pathway. It updates once a season (cheap: a few dozen states).
 *
 * The module talks to the world only through `PolEnv`, so the same code runs inside the engine
 * (civ.ts implements the env) and in a fast stand-alone driver for long statistical soaks.
 */
import govData from "../../content/governments.json";
import { PEOPLES, VORSK_STATE, rulerAge, rulerName } from "../../content/peoples";

/** People id of the Vorsk (content/peoples.ts People.Vorsk). */
const VORSK = 11;
import { TICKS_PER_SEASON, TICKS_PER_YEAR } from "../calendar";
import { Rng } from "../rng";
import { republicSeason, newRepublic, type RepState, republicDivine, onRepublicConquest } from "./republic";

// ---------------------------------------------------------------- content
export interface FactionDef {
  key: string;
  name: string;
  prefs: Record<string, number>;
  weight: Record<string, number>;
}
export interface GovType {
  key: string;
  name: string;
  democratic: boolean;
  federal?: boolean;
  chosen: string;
  termYears: number;
  termLimit: number;
  succession: string;
  power: string[];
  tax: number;
  conscription: number;
  law: string;
  courts: number;
  press: number;
  checks: string;
  baseLegit: number;
  influence: Record<string, number>;
}
interface GovData {
  factions: FactionDef[];
  types: GovType[];
  peopleTypes: Record<string, Record<string, number>>;
  titles: Record<string, string>;
  parties: Record<string, { key: string; name: string; color: string }[]>;
  movementWords: { first: string[]; second: string[]; banner: [string, string][]; symbol: string[] };
}
export const GOV = govData as unknown as GovData;
export const FACTIONS = GOV.factions;
export const NFAC = FACTIONS.length;
export const FAC = Object.fromEntries(FACTIONS.map((f, i) => [f.key, i])) as Record<string, number>;
export const GOV_TYPES: Record<string, GovType> = Object.fromEntries(GOV.types.map((t) => [t.key, t]));
export const POLICY_KEYS = ["tax", "military", "border", "rights", "religion", "trade", "regulation", "welfare", "federal"] as const;
export type PolicyKey = (typeof POLICY_KEYS)[number];
export type Policy = Record<PolicyKey, number>;

/** Stages of the democratic-collapse pathway. */
export const enum Stage {
  None = 0,
  Fringe = 1,
  Rising = 2,
  Office = 3,
  Emergency = 4,
  Consolidating = 5,
}
export const STAGE_NAMES = ["—", "Fringe movement", "Rising movement", "Movement in office", "Emergency rule", "Consolidating power"];

export interface Faction {
  wealth: number;
  loyalty: number;
  grievance: number;
  influence: number;
}

export interface Leader {
  name: string;
  seed: number;
  age: number;
  life: number;
  charisma: number;
  competence: number;
  since: number;
  terms: number;
  party?: string;
  wing?: string;
  movement?: boolean;
}

export interface Movement {
  name: string;
  symbol: string;
  banner: [string, string];
  leader: Leader;
  support: number;
  militia: number;
  stage: Stage;
  founded: number;
  elitePact: boolean;
  purged: { courts: boolean; press: boolean; parties: boolean };
  scapegoat: string;
  stageT: number;
}

export interface Polity {
  id: number;
  name: string;
  type: string;
  people: number;
  cities: number[];
  capital: number;
  founded: number;
  legitimacy: number;
  stability: number;
  legitParts: Record<string, number>;
  stabParts: Record<string, number>;
  factions: Faction[];
  policy: Policy;
  leader: Leader;
  /** Institutions (0..1). */
  courts: number;
  press: number;
  armyLoyalty: number;
  oppUnity: number;
  corruption: number;
  inequality: number;
  polarization: number;
  /** Prosperity (0..1), smoothed, and last year's value for crash detection. */
  prosperity: number;
  prosperityYearAgo: number;
  unemployment: number;
  crisis: number;
  /** Ticks of recent shocks (−1e9 = never). */
  crashT: number;
  crashSev: number;
  lostWarT: number;
  victoryT: number;
  plagueT: number;
  famine: number;
  /** Generic democracies: elections. */
  nextElection: number;
  rulingParty: number;
  parties: { key: string; name: string; color: string; share: number }[];
  movement: Movement | null;
  emergencyUntil: number;
  civilWar: { rebels: number; strength: number; until: number; cause: string } | null;
  backsliding: number;
  instability: number;
  warnedAt: number;
  reactions: { comply: number; resist: number; inform: number; flee: number; hide: number } | null;
  /** Ever a democracy that fell to a movement (for statistics). */
  fell: number;
  restored: number;
  regimeSince: number;
  history: { tick: number; text: string }[];
  rep: RepState | null;
  stats: { elections: number; incumbentLost: number; coups: number; revolutions: number; civilWars: number; reforms: number; successions: number };
}

/** What a polity needs from the world. Implemented by Civ and by the stand-alone soak driver. */
export interface PolEnv {
  readonly tick: number;
  alive(c: number): boolean;
  people(c: number): number;
  ruler(c: number): number;
  pop(c: number): number;
  maxPop(c: number): number;
  happiness(c: number): number;
  unrest(c: number): number;
  /** 0..1: food stores relative to need. */
  foodSecurity(c: number): number;
  /** 0..1: goods per head. */
  wealth(c: number): number;
  atWar(c: number): boolean;
  starving(c: number): boolean;
  blended(c: number): boolean;
  cityName(c: number): string;
  log(kind: string, text: string, a?: number, b?: number): void;
  /** Replace a city's ruler figure (archetype hint: 0 calm … 1 warlike). */
  newLeader?(c: number, warlike: number): void;
  leaderName?(c: number): string;
  /** People leave a city (refugees go elsewhere). */
  flee?(c: number, n: number): void;
  /** Plague deaths. */
  plague?(c: number, frac: number): void;
}

export interface GovMods {
  happy: number;
  unrestMul: number;
  armyMul: number;
  prodMul: number;
  goodsMul: number;
  aggression: number;
  tradeBias: number;
  /** Relation modifier toward every other city (foreign policy stance). */
  stance: number;
  /** Extra hostility toward one people (scapegoating), or -1. */
  scapegoat: number;
  stanceName: string;
}

const clamp = (v: number, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const NEVER = -1e9;
const yearsSince = (now: number, t: number) => (now - t) / TICKS_PER_YEAR;
/** Shock memory that fades over `years`. */
const recent = (now: number, t: number, years: number) => clamp(1 - yearsSince(now, t) / years);

export const DEMOCRATIC = (type: string) => GOV_TYPES[type]?.democratic === true;
export const AUTHORITARIAN = (type: string) => type === "autocracy" || type === "oneparty" || type === "junta";

export function govTitle(p: Polity): string {
  const own = (GOV as { peopleTitles?: Record<string, Record<string, string>> }).peopleTitles?.[PEOPLES[p.people]?.key]?.[p.type];
  return own ?? GOV.titles[p.type] ?? "Ruler";
}

// ---------------------------------------------------------------- legitimacy & stability math
/**
 * Target legitimacy from named parts (exported for tests). Legitimacy moves 15 % of the way to the
 * target each season.
 */
export function legitimacyParts(p: Polity, now: number): Record<string, number> {
  const T = GOV_TYPES[p.type];
  const auth = AUTHORITARIAN(p.type);
  const success = auth ? 1.6 : 1; // autocrats live and die by success
  const parts: Record<string, number> = {};
  parts["Form of government"] = T.baseLegit;
  parts["Prosperity"] = (p.prosperity - 0.5) * 40 * success;
  parts["Victories"] = 12 * recent(now, p.victoryT, 3) * success;
  parts["Lost war"] = -22 * recent(now, p.lostWarT, 4) * success;
  parts["Famine"] = -18 * p.famine * success;
  parts["Plague"] = -12 * recent(now, p.plagueT, 2);
  parts["Economic crash"] = -16 * p.crashSev * recent(now, p.crashT, 3);
  parts["Corruption"] = -25 * p.corruption;
  parts["Inequality"] = -14 * p.inequality;
  parts["Polarization"] = auth ? 0 : -14 * p.polarization;
  parts["Ruler's competence"] = (p.leader.competence - 0.5) * 12;
  let sup = 0;
  for (let f = 0; f < NFAC; f++) sup += p.factions[f].influence * p.factions[f].loyalty;
  parts["Faction support"] = (sup - 0.5) * 24;
  if (auth) parts["Propaganda"] = 10 * (1 - p.press);
  // The Vorsk revere the Zarovin bloodline: its heir rules with the respect of the whole north.
  if (p.people === VORSK) parts["Zarovin bloodline"] = 20;
  if (p.civilWar) parts["Civil war"] = -20;
  return parts;
}

export function stabilityParts(p: Polity, unrest: number): Record<string, number> {
  const parts: Record<string, number> = {};
  parts["Legitimacy"] = p.legitimacy * 0.45;
  parts["Calm streets"] = (1 - unrest) * 20;
  parts["Army loyalty"] = p.armyLoyalty * 16;
  let g = 0;
  for (let f = 0; f < NFAC; f++) g += p.factions[f].grievance * p.factions[f].influence;
  parts["Grievances"] = -g * 40;
  parts["Base"] = 22;
  if (AUTHORITARIAN(p.type)) parts["Secret police"] = 14 * (1 - p.press);
  if (p.movement && p.movement.stage >= Stage.Rising) parts["Street militias"] = -p.movement.militia * 25;
  if (p.civilWar) parts["Civil war"] = -30;
  if (p.rep?.contested) parts["Contested election"] = -15;
  return parts;
}

const sum = (o: Record<string, number>) => Object.values(o).reduce((a, b) => a + b, 0);

export function stepLegitimacy(p: Polity, now: number, unrest: number): void {
  p.legitParts = legitimacyParts(p, now);
  p.legitimacy = clamp(p.legitimacy + (clamp(sum(p.legitParts), 0, 100) - p.legitimacy) * 0.15, 0, 100);
  p.stabParts = stabilityParts(p, unrest);
  p.stability = clamp(p.stability + (clamp(sum(p.stabParts), 0, 100) - p.stability) * 0.2, 0, 100);
}

/** How well a policy set suits a faction (0..1). */
export function policyFit(f: FactionDef, pol: Policy): number {
  let d = 0;
  let w = 0;
  for (const k of Object.keys(f.prefs) as PolicyKey[]) {
    const wt = f.weight[k] ?? 0.5;
    d += Math.abs(pol[k] - f.prefs[k]) * wt;
    w += wt;
  }
  return 1 - d / Math.max(1e-6, w);
}

// ---------------------------------------------------------------- the politics system
export class Politics {
  polities: Polity[] = [];
  /** City → polity id (−1 none). */
  cityPol = new Int16Array(64).fill(-1);
  nextId = 1;
  version = 0;
  readonly rng: Rng;
  /** Divine overrides for tests/players: "miracle" makes counter-forces win for a while. */

  constructor(readonly env: PolEnv, seed: number) {
    this.rng = new Rng(seed, 7);
  }

  polityOf(c: number): Polity | undefined {
    const id = this.cityPol[c];
    return id < 0 ? undefined : this.byId(id);
  }

  byId(id: number): Polity | undefined {
    return this.polities.find((p) => p.id === id);
  }

  // -------------------------------------------------------------- membership
  pickType(people: number): string {
    const w = GOV.peopleTypes[PEOPLES[people].key];
    let r = this.rng.next();
    for (const [k, v] of Object.entries(w)) {
      r -= v;
      if (r <= 0) return k;
    }
    return Object.keys(w)[0];
  }

  /** A new city joins its people's nation; the first city of a people founds that nation. */
  onFound(c: number, type?: string): Polity {
    const ruler = this.env.ruler(c);
    const home = this.nationOf(ruler);
    if (home) {
      this.join(home, c);
      return home;
    }
    return this.create(type ?? this.pickType(ruler), ruler, c);
  }

  /** The one nation of a people (the largest state it rules, if several were ever made). */
  nationOf(people: number): Polity | undefined {
    let best: Polity | undefined;
    for (const p of this.polities) if (p.people === people && (!best || p.cities.length > best.cities.length)) best = p;
    return best;
  }

  /**
   * Every people is one nation under one name: towns of a people sit in its nation, and a
   * conquered town joins the nation of the people that now rules it. Mends older saves too.
   */
  unite(): void {
    for (let c = 0; c < this.cityPol.length; c++) {
      if (!this.env.alive(c)) continue;
      const ruler = this.env.ruler(c);
      const home = this.nationOf(ruler);
      if (!home) this.create(this.pickType(ruler), ruler, c);
      else if (this.cityPol[c] !== home.id) this.join(home, c);
    }
    for (const p of this.polities) p.name = this.stateName(p);
  }

  create(type: string, people: number, capital: number): Polity {
    const T = GOV_TYPES[type];
    const { env, rng } = this;
    const now = env.tick;
    const factions: Faction[] = FACTIONS.map((f) => ({
      wealth: f.key === "nobles" ? 0.8 : f.key === "merchants" ? 0.65 : f.key === "laborers" || f.key === "farmers" ? 0.3 : 0.45,
      loyalty: 0.6 + rng.range(-0.1, 0.1),
      grievance: 0.1,
      influence: T.influence[f.key] ?? 0.1,
    }));
    const policy = basePolicy(T, people);
    const parties = (GOV.parties[PEOPLES[people].key] ?? []).map((x, i) => ({ ...x, share: i === 0 ? 0.55 : 0.45 }));
    const p: Polity = {
      id: this.nextId++, name: "", type, people, cities: [capital], capital, founded: now,
      legitimacy: T.baseLegit, stability: 60, legitParts: {}, stabParts: {}, factions, policy,
      leader: this.newLeaderObj(people, now),
      courts: T.courts, press: T.press, armyLoyalty: 0.75, oppUnity: 0.4, corruption: 0.1, inequality: 0.3, polarization: 0.15,
      prosperity: 0.55, prosperityYearAgo: 0.55, unemployment: 0.1, crisis: 0, crashT: NEVER, crashSev: 0, lostWarT: NEVER, victoryT: NEVER,
      plagueT: NEVER, famine: 0, nextElection: now + (T.termYears || 4) * TICKS_PER_YEAR, rulingParty: 0, parties,
      movement: null, emergencyUntil: 0, civilWar: null, backsliding: 0, instability: 40, warnedAt: NEVER, reactions: null,
      fell: 0, restored: 0, regimeSince: now, history: [], rep: null,
      stats: { elections: 0, incumbentLost: 0, coups: 0, revolutions: 0, civilWars: 0, reforms: 0, successions: 0 },
    };
    p.leader.party = parties[0]?.key;
    if (T.federal) p.rep = newRepublic(this, p);
    this.polities.push(p);
    this.cityPol[capital] = p.id;
    p.name = this.stateName(p);
    this.version++;
    return p;
  }

  newLeaderObj(people: number, now: number, movement = false): Leader {
    const r = this.rng;
    const seed = r.nextU32();
    return {
      name: rulerName(people, seed), seed, age: people === VORSK ? rulerAge(people, r.int(8)) : 35 + r.int(20), life: 62 + r.int(25),
      // The Zarovin heirs are revered from the day they rise.
      charisma: movement ? 0.7 + r.next() * 0.3 : people === VORSK ? 0.85 + r.next() * 0.15 : r.next(), competence: 0.3 + r.next() * 0.6, since: now, terms: 1, movement,
    };
  }

  /**
   * A nation is named for its people: "Greenfolk", "Outer Rim", "Dunewalkers". The form of
   * government is shown beside it (govTitle, typeName), not in the name. The Vorsk alone name
   * their state: the People's Liberation Army of the North.
   */
  stateName(p: Polity): string {
    if (p.people === VORSK) return VORSK_STATE;
    return PEOPLES[p.people]?.name ?? this.env.cityName(p.capital);
  }

  join(p: Polity, c: number): void {
    this.leave(c);
    if (!p.cities.includes(c)) p.cities.push(c);
    this.cityPol[c] = p.id;
    this.version++;
  }

  leave(c: number): void {
    const p = this.polityOf(c);
    this.cityPol[c] = -1;
    if (!p) return;
    p.cities = p.cities.filter((x) => x !== c);
    if (!p.cities.length) {
      this.polities = this.polities.filter((q) => q !== p);
    } else if (p.capital === c) {
      p.capital = p.cities.reduce((a, b) => (this.env.pop(b) > this.env.pop(a) ? b : a), p.cities[0]);
    }
    this.version++;
  }

  onDestroy(c: number): void {
    this.leave(c);
  }

  /** City c was conquered by city `by`: it joins the victor's state (and the loser remembers). */
  onConquest(c: number, by: number): void {
    const loser = this.polityOf(c);
    const victor = this.polityOf(by);
    const now = this.env.tick;
    if (loser) {
      loser.lostWarT = now;
      for (const f of [FAC.army, FAC.nobles]) loser.factions[f].grievance = clamp(loser.factions[f].grievance + 0.3);
    }
    if (victor) victor.victoryT = now;
    if (victor && victor !== loser) {
      if (victor.rep) onRepublicConquest(this, victor, c);
      this.join(victor, c);
    }
  }

  /** A humiliating defeat (used by the stand-alone driver and by raids). */
  onDefeat(c: number): void {
    const p = this.polityOf(c);
    if (!p) return;
    p.lostWarT = this.env.tick;
    p.factions[FAC.army].grievance = clamp(p.factions[FAC.army].grievance + 0.2);
  }

  onWarEnd(a: number, b: number, how: string, winner: number): void {
    const now = this.env.tick;
    const pa = this.polityOf(a);
    const pb = this.polityOf(b);
    if (how === "exhaustion") {
      // An inconclusive war is remembered as a humiliation by the side that started it.
      if (pa) {
        pa.lostWarT = Math.max(pa.lostWarT, now - TICKS_PER_YEAR);
        pa.factions[FAC.army].grievance = clamp(pa.factions[FAC.army].grievance + 0.15);
      }
    } else if (winner >= 0) {
      const w = this.polityOf(winner);
      if (w) w.victoryT = now;
    }
    void pb;
  }

  // -------------------------------------------------------------- main loop
  step(tick: number): void {
    if (tick % TICKS_PER_SEASON === 0) this.unite();
    for (const p of [...this.polities]) {
      if ((tick + p.id * 37) % TICKS_PER_SEASON !== 0) continue;
      this.season(p);
    }
  }

  /** Everything that happens to a state in one season. */
  season(p: Polity): void {
    const { env, rng } = this;
    const now = env.tick;
    p.cities = p.cities.filter((c) => env.alive(c) && this.cityPol[c] === p.id);
    if (!p.cities.length) {
      this.polities = this.polities.filter((q) => q !== p);
      return;
    }
    if (!p.cities.includes(p.capital)) p.capital = p.cities[0];
    // ---- conditions across member cities
    let pop = 0;
    let hap = 0;
    let unrest = 0;
    let food = 0;
    let wealth = 0;
    let crowd = 0;
    let starving = 0;
    for (const c of p.cities) {
      const n = Math.max(1, env.pop(c));
      pop += n;
      hap += env.happiness(c) * n;
      unrest += env.unrest(c) * n;
      food += env.foodSecurity(c) * n;
      wealth += env.wealth(c) * n;
      crowd += clamp(env.pop(c) / Math.max(1, env.maxPop(c))) * n;
      if (env.starving(c)) starving += n;
    }
    hap /= pop;
    unrest /= pop;
    food /= pop;
    wealth /= pop;
    crowd /= pop;
    const starveShare = starving / pop;
    const crash = p.crashSev * recent(now, p.crashT, 3);
    const P = clamp(hap * 0.45 + food * 0.3 + wealth * 0.25 - crash * 0.3);
    p.prosperity = lerp(p.prosperity, P, 0.35);
    if (now % TICKS_PER_YEAR < TICKS_PER_SEASON) p.prosperityYearAgo = p.prosperity;
    p.unemployment = clamp((crowd - 0.55) * 1.4 + (1 - wealth) * 0.25 + crash * 0.5);
    p.famine = lerp(p.famine, starveShare, 0.5);

    // ---- random shocks: economic crashes and plagues
    const greedy = PEOPLES[p.people].values.greed;
    if (rng.chance(0.006 + 0.008 * greedy * p.policy.trade + 0.006 * p.corruption)) {
      p.crashT = now;
      p.crashSev = 0.5 + rng.next() * 0.5;
      this.say(p, "crash", `A market panic sweeps ${p.name}: caravans idle and storehouses close.`);
    }
    if (pop > 120 && rng.chance(0.004 * Math.min(3, pop / 300))) {
      p.plagueT = now;
      for (const c of p.cities) env.plague?.(c, 0.08 + rng.next() * 0.12);
      this.say(p, "plague", `Plague walks the streets of ${env.cityName(p.capital)}.`);
    }

    // ---- slow social variables
    const T = GOV_TYPES[p.type];
    const incumbency = yearsSince(now, p.leader.since);
    // Corruption grows the longer the same people hold power, unless courts and a free press check it.
    const holdYears = p.rep ? (p.rep.yearsInPower[p.rep.steward.party] ?? 0) : incumbency + (p.leader.terms - 1) * T.termYears;
    const corrTarget = clamp(0.04 + 0.014 * Math.min(25, holdYears) + 0.35 * (1 - p.courts) * (1 - p.press) + (AUTHORITARIAN(p.type) ? 0.25 : 0) + p.inequality * 0.15 - (p.courts + p.press) * 0.05);
    p.corruption = clamp(lerp(p.corruption, corrTarget, 0.08));
    p.inequality = clamp(lerp(p.inequality, 0.25 + 0.4 * (1 - p.policy.tax) * (1 - p.policy.welfare) + 0.2 * p.factions[FAC.nobles].influence + crash * 0.15, 0.08));
    const crisis = clamp(crash * 0.4 + recent(now, p.lostWarT, 4) * 0.35 + p.unemployment * 0.35 + starveShare * 0.4 + recent(now, p.plagueT, 2) * 0.15 + (1 - p.prosperity) * 0.2, 0, 1.5);
    p.crisis = crisis;
    p.polarization = clamp(p.polarization + 0.07 * (crisis - 0.3) + 0.03 * (p.inequality - 0.4) + (p.movement ? p.movement.support * 0.04 : 0) - 0.006);

    // ---- factions
    for (let f = 0; f < NFAC; f++) {
      const F = p.factions[f];
      const def = FACTIONS[f];
      let g = F.grievance * 0.9;
      if (def.key === "farmers") g += starveShare * 0.5 + p.policy.tax * 0.05;
      if (def.key === "laborers") g += p.unemployment * 0.15 + p.inequality * 0.05;
      if (def.key === "army") g += (1 - p.policy.military) * 0.05 + recent(now, p.lostWarT, 3) * 0.08;
      if (def.key === "clergy") g += Math.max(0, 0.5 - p.policy.religion) * 0.08;
      if (def.key === "merchants") g += crash * 0.12 + p.policy.border * 0.03;
      if (def.key === "scholars") g += (1 - p.press) * 0.06 + Math.max(0, 0.6 - p.policy.rights) * 0.1;
      if (def.key === "nobles") g += p.policy.tax * 0.04;
      if (def.key === "radicals") g += p.polarization * 0.12 + crisis * 0.05;
      F.grievance = clamp(g);
      const fit = policyFit(def, p.policy);
      F.loyalty = clamp(lerp(F.loyalty, fit * 0.8 + 0.2 - F.grievance * 0.6 + (p.legitimacy - 50) / 250, 0.25));
      F.wealth = clamp(lerp(F.wealth, F.wealth * (0.8 + P * 0.4) * (def.key === "nobles" || def.key === "merchants" ? 1 + p.inequality * 0.2 : 1 - p.inequality * 0.2), 0.2));
      // Influence follows the form of government, nudged by wealth.
      F.influence = lerp(F.influence, (T.influence[def.key] ?? 0.1) * (0.8 + F.wealth * 0.4), 0.2);
    }
    normalizeInfluence(p.factions);
    p.armyLoyalty = clamp(lerp(p.armyLoyalty, p.factions[FAC.army].loyalty * 0.7 + (p.courts * 0.2) + 0.1, 0.25));
    // A visible threat unites the opposition.
    const threat = p.movement ? p.movement.support + (p.movement.stage >= Stage.Office ? 0.3 : 0) : 0;
    p.oppUnity = clamp(lerp(p.oppUnity, 0.35 + threat * 0.6 - p.polarization * 0.3 + p.factions[FAC.scholars].influence, 0.15));

    // ---- legitimacy & stability
    stepLegitimacy(p, now, unrest);

    // ---- policies drift toward the rulers' platform
    if (!p.rep) this.setPolicies(p);

    // ---- leaders age (city-state leaders age in civ; the polity leader for federations here)
    p.leader.age += 0.25;
    if (p.people === VORSK && p.leader.age >= 30) {
      // The Zarovin custom: the north is led by the young. At thirty the Chairman yields to an heir.
      const old = p.leader.name;
      p.leader = { ...this.newLeaderObj(VORSK, now), party: p.leader.party, wing: p.leader.wing };
      this.say(p, "succession", `${old} yields the Iron Council to the young heir ${p.leader.name}, ${Math.floor(p.leader.age)}, as the Zarovin custom demands. The north cheers its new Chairman.`);
    }

    // ---- regime dynamics
    if (p.rep) republicSeason(this, p);
    else if (DEMOCRATIC(p.type) && now >= p.nextElection) this.election(p);
    if (DEMOCRATIC(p.type)) this.backsliding(p);
    else if (p.movement && p.type !== "oneparty") p.movement = null;
    this.coupsAndRevolutions(p);
    this.reforms(p);
    if (p.civilWar) this.stepCivilWar(p);
    if (p.type === "oneparty" || p.type === "autocracy") this.authoritarian(p);

    // ---- indicators
    p.instability = clamp(100 - p.stability, 0, 100);
    p.backsliding = DEMOCRATIC(p.type) ? backslidingIndex(p) : p.type === "oneparty" ? 100 : 0;
    if (DEMOCRATIC(p.type) && p.backsliding >= 50 && now - p.warnedAt > TICKS_PER_YEAR * 2) {
      p.warnedAt = now;
      this.say(p, "warning", `Warning: democracy in ${p.name} is backsliding (${Math.round(p.backsliding)}/100).`);
    }
    this.version++;
  }

  setPolicies(p: Polity): void {
    // Platform: influence-weighted preferences of the factions in power (the ruler's coalition).
    const target: Policy = { ...p.policy };
    const T = GOV_TYPES[p.type];
    for (const k of POLICY_KEYS) {
      let s = 0;
      let w = 0;
      for (let f = 0; f < NFAC; f++) {
        const def = FACTIONS[f];
        if (def.prefs[k] === undefined) continue;
        const inf = p.factions[f].influence * (DEMOCRATIC(p.type) ? 1 : 0.6 + p.factions[f].loyalty);
        s += def.prefs[k] * inf;
        w += inf;
      }
      if (w > 0) target[k] = s / w;
    }
    target.tax = lerp(target.tax, T.tax, 0.5);
    if (AUTHORITARIAN(p.type)) {
      target.rights = Math.min(target.rights, 0.2);
      target.military = Math.max(target.military, 0.8);
      target.border = Math.max(target.border, 0.75);
    }
    if (p.emergencyUntil > this.env.tick) target.rights = Math.min(target.rights, 0.3);
    for (const k of POLICY_KEYS) p.policy[k] = clamp(lerp(p.policy[k], target[k], 0.15));
  }

  // -------------------------------------------------------------- elections (non-federal democracies)
  /** Incumbent party's vote share (exported for tests). */
  incumbentShare(p: Polity): number {
    const fatigue = Math.min(0.15, (p.leader.terms - 1) * 0.04);
    return clamp(0.5 + (p.prosperity - 0.62) * 0.6 + (p.legitimacy - 50) / 220 - fatigue - p.corruption * 0.15 + (p.leader.charisma - 0.5) * 0.08 + this.rng.range(-0.07, 0.07), 0.05, 0.95);
  }

  election(p: Polity): void {
    const { env, rng } = this;
    const T = GOV_TYPES[p.type];
    p.nextElection = env.tick + T.termYears * TICKS_PER_YEAR;
    p.stats.elections++;
    const mv = p.movement;
    let inc = this.incumbentShare(p);
    let mvShare = 0;
    if (mv && mv.stage <= Stage.Rising) {
      mvShare = clamp(mv.support * (0.8 + mv.leader.charisma * 0.4) - (mv.purged.parties ? 0 : 0.02));
      inc *= 1 - mvShare;
    }
    const opp = 1 - inc - mvShare;
    const term = p.leader.terms;
    const limited = T.termLimit > 0 && term >= T.termLimit;
    const city = env.cityName(p.capital);
    const parties = p.parties;
    const incName = parties[p.rulingParty]?.name ?? "the government";
    const oppIdx = 1 - p.rulingParty;
    const oppName = parties[oppIdx]?.name ?? "the opposition";
    if (mv && mvShare > inc && mvShare > opp) {
      // The movement wins office legally.
      p.leader = { ...mv.leader, since: env.tick, terms: 1, movement: true };
      env.newLeader?.(p.capital, 0.9);
      mv.stage = Stage.Office;
      mv.stageT = env.tick;
      p.stats.incumbentLost++;
      this.say(p, "election", `The ${mv.name} won the election in ${city} with ${pct(mvShare)} of the vote. ${mv.leader.name} takes office.`);
      return;
    }
    if (opp > inc) {
      p.rulingParty = oppIdx;
      p.leader = this.newLeaderObj(p.people, env.tick);
      p.leader.party = parties[oppIdx]?.key;
      env.newLeader?.(p.capital, 0.3);
      p.stats.incumbentLost++;
      p.corruption *= 0.7;
      this.say(p, "election", `${cap(oppName)} won the election in ${city} (${pct(opp)} to ${pct(inc)}). Power passed peacefully.`);
    } else if (limited) {
      p.leader = this.newLeaderObj(p.people, env.tick);
      p.leader.party = parties[p.rulingParty]?.key;
      env.newLeader?.(p.capital, 0.35);
      this.say(p, "election", `${cap(incName)} held ${city} with ${pct(inc)}; a new ${govTitle(p)} replaces the term-limited ${govTitle(p).toLowerCase()}.`, true);
    } else {
      p.leader.terms++;
      this.say(p, "election", `${cap(incName)} won re-election in ${city} with ${pct(inc)}.`, true);
    }
    if (parties.length >= 2) {
      parties[p.rulingParty].share = Math.max(inc, opp);
      parties[1 - p.rulingParty].share = Math.min(inc, opp);
    }
    void rng;
  }

  // -------------------------------------------------------------- the democratic-collapse pathway
  backsliding(p: Polity): void {
    const { env, rng } = this;
    const now = env.tick;
    let mv = p.movement;
    const weak = p.legitimacy < 52 || p.stability < 52;
    // 1. Founding: needs a weak or divided democracy in deep crisis.
    if (!mv) {
      if (weak && p.crisis > 0.6 && p.polarization > 0.35 && rng.chance(0.12 * (p.crisis - 0.45))) {
        const W = GOV.movementWords;
        const leader = this.newLeaderObj(p.people, now, true);
        const scapegoats = scapegoatOptions(p.people);
        mv = p.movement = {
          name: `${rng.pick(W.first)} ${rng.pick(W.second)}`, symbol: rng.pick(W.symbol), banner: rng.pick(W.banner),
          leader, support: 0.04 + rng.next() * 0.04, militia: 0.02, stage: Stage.Fringe, founded: now, elitePact: false,
          purged: { courts: false, press: false, parties: false }, scapegoat: rng.pick(scapegoats), stageT: now,
        };
        this.say(p, "movement", `In ${env.cityName(p.capital)}, ${leader.name} founds the ${mv.name}, marching under ${mv.symbol} and promising order. They blame ${mv.scapegoat}.`);
      }
      return;
    }
    // Counter-forces (each 0..1).
    const recovery = clamp((p.prosperity - 0.5) * 3) * (p.crisis < 0.35 ? 1 : 0.4);
    const courts = p.courts;
    const army = p.armyLoyalty;
    const united = p.oppUnity;
    // 2. Growth: crisis, charisma and propaganda feed it; recovery, courts and unity starve it.
    const grow = 0.06 * (p.crisis - 0.4) + 0.03 * mv.leader.charisma * (1 - p.press * 0.5) + 0.02 * p.polarization
      - 0.05 * recovery - 0.015 * courts - 0.02 * united * (mv.stage >= Stage.Rising ? 1 : 0.3);
    mv.support = clamp(mv.support + grow + rng.range(-0.015, 0.015), 0, 0.75);
    mv.militia = clamp(lerp(mv.militia, mv.support * (1 - army * 0.5), 0.2));
    if (mv.stage <= Stage.Rising) {
      if (mv.support < 0.025 && yearsSince(now, mv.founded) > 2) {
        this.say(p, "movement", `The ${mv.name} has dwindled to nothing in ${p.name}.`);
        p.movement = null;
        return;
      }
      if (mv.stage === Stage.Fringe && mv.support > 0.15) {
        mv.stage = Stage.Rising;
        mv.stageT = now;
        this.say(p, "movement", `The ${mv.name} fills the squares of ${env.cityName(p.capital)}; its militias patrol the streets at night.`);
      }
      // 3. Elites miscalculate: they invite the movement into power to "tame" it.
      if (mv.stage === Stage.Rising && mv.support > 0.24) {
        const elites = (p.factions[FAC.nobles].loyalty + p.factions[FAC.merchants].loyalty + p.factions[FAC.army].loyalty) / 3;
        if (elites < 0.5 && rng.chance(0.12 * (0.6 - elites) * 4 * (1 - united * 0.7))) {
          mv.elitePact = true;
          mv.stage = Stage.Office;
          mv.stageT = now;
          p.leader = { ...mv.leader, since: now, terms: 1, movement: true };
          env.newLeader?.(p.capital, 0.9);
          if (p.rep) p.rep.stewardIsMovement = true;
          this.say(p, "movement", `Believing they can control the movement, the old elites of ${p.name} make ${mv.leader.name} of the ${mv.name} head of government.`);
        }
      }
      return;
    }
    // In office: losing support or a strong check can still bring them down.
    if (mv.support < 0.18 || (recovery > 0.6 && united > 0.6 && rng.chance(0.3))) {
      this.restoreDemocracy(p, "Lawmakers and courts remove the ${mv} from power; the constitution holds.");
      return;
    }
    if (mv.stage === Stage.Office) {
      // 4. The incident and emergency powers.
      if (rng.chance(0.22)) {
        const incident = rng.pick(["a fire at the assembly hall", "an attack on a border post", "a poisoned well", "riots blamed on " + mv.scapegoat]);
        const blocked = rng.chance(courts * 0.55) || rng.chance(army * 0.25);
        if (blocked) {
          this.say(p, "court", `After ${incident}, ${mv.leader.name} demands emergency powers — the courts of ${p.name} refuse.`);
          mv.support = clamp(mv.support - 0.04);
        } else {
          mv.stage = Stage.Emergency;
          mv.stageT = now;
          p.emergencyUntil = now + TICKS_PER_YEAR;
          this.say(p, "emergency", `After ${incident}, ${mv.leader.name} seizes emergency powers in ${p.name}. Rights are suspended "for now".`);
        }
      }
      return;
    }
    // 5. Consolidation: purge the courts, the press, then the other parties. Each can be resisted.
    mv.stage = Stage.Consolidating;
    p.emergencyUntil = now + TICKS_PER_YEAR;
    const steps: ("courts" | "press" | "parties")[] = ["courts", "press", "parties"];
    const next = steps.find((s) => !mv!.purged[s]);
    if (next && rng.chance(0.55)) {
      const resist = next === "courts" ? courts * 0.5 : next === "press" ? united * 0.4 + p.press * 0.15 : united * 0.45 + army * 0.2;
      if (rng.chance(resist)) {
        const how = next === "courts" ? "Judges refuse to resign" : next === "press" ? "Printers strike and scrolls circulate in secret" : "The opposition unites and calls a general strike";
        this.say(p, "resist", `${how} in ${p.name}; the ${mv.name}'s purge of the ${next} stalls.`);
        mv.support = clamp(mv.support - 0.05);
        if (next === "parties" && united > 0.75 && rng.chance(0.35)) {
          this.restoreDemocracy(p, "A general strike and the army's refusal to fire bring down the ${mv}.");
        }
        return;
      }
      mv.purged[next] = true;
      if (next === "courts") p.courts = 0.05;
      if (next === "press") p.press = 0.05;
      const what = next === "courts" ? "packs the courts with loyalists" : next === "press" ? "shuts the free presses" : "dissolves every other party";
      this.say(p, "purge", `The ${mv.name} ${what} in ${p.name}.`);
    }
    if (mv.purged.courts && mv.purged.press && mv.purged.parties) this.fallOfDemocracy(p);
  }

  fallOfDemocracy(p: Polity): void {
    const mv = p.movement!;
    const P = PEOPLES[p.people].values;
    // How citizens react depends on the culture's conscience and temperament.
    const resist = clamp(0.08 + P.freedom * 0.15 + P.honor * 0.1);
    const hide = clamp(0.03 + P.honor * 0.06);
    const flee = clamp(0.04 + P.freedom * 0.06);
    const inform = clamp(0.03 + (1 - P.honor) * 0.06 + P.secrecy * 0.04);
    const comply = clamp(1 - resist - hide - flee - inform);
    p.reactions = { comply, resist, inform, flee, hide };
    for (const c of p.cities) this.env.flee?.(c, Math.round(this.env.pop(c) * flee * 0.5));
    p.type = "oneparty";
    p.fell++;
    p.regimeSince = this.env.tick;
    p.emergencyUntil = 0;
    p.courts = 0.05;
    p.press = 0.05;
    p.legitimacy = Math.max(p.legitimacy, 45);
    p.name = this.stateName(p);
    if (p.rep) p.rep.suspended = true;
    this.say(p, "regime", `Democracy has fallen: ${p.name} is now a one-party state under ${mv.leader.name}. Most comply (${pct(comply)}); ${pct(resist)} resist, ${pct(hide)} hide the hunted, ${pct(flee)} flee, ${pct(inform)} inform.`);
  }

  restoreDemocracy(p: Polity, template: string): void {
    const mv = p.movement;
    const text = template.replace("${mv}", mv ? mv.name : "movement");
    p.movement = null;
    p.emergencyUntil = 0;
    p.courts = Math.max(p.courts, 0.55);
    p.press = Math.max(p.press, 0.55);
    if (p.type === "oneparty") {
      p.type = p.rep ? "constitutional" : this.democraticFor(p.people);
      p.restored++;
      p.regimeSince = this.env.tick;
      if (p.rep) p.rep.suspended = false;
    }
    p.leader = this.newLeaderObj(p.people, this.env.tick);
    p.leader.party = p.parties[1]?.key;
    this.env.newLeader?.(p.capital, 0.3);
    p.legitimacy = Math.max(p.legitimacy - 10, 30);
    p.name = this.stateName(p);
    if (p.rep) p.rep.stewardIsMovement = false;
    this.say(p, "reform", `${text} (${p.name})`);
  }

  democraticFor(people: number): string {
    const w = GOV.peopleTypes[PEOPLES[people].key];
    const dem = Object.keys(w).filter((k) => DEMOCRATIC(k));
    return dem[0] ?? "republic";
  }

  // -------------------------------------------------------------- coups, revolutions, civil wars, reforms
  coupsAndRevolutions(p: Polity): void {
    const { env, rng } = this;
    if (p.civilWar) return;
    const T = GOV_TYPES[p.type];
    const army = p.factions[FAC.army];
    // Coup: a disloyal, influential army in an unstable state.
    const coupP = (p.stability < 35 ? 0.06 : 0.004) * (1 - p.armyLoyalty) ** 2 * army.influence * 4 * (DEMOCRATIC(p.type) ? 0.25 * (1.2 - p.courts) : 1);
    if (rng.chance(coupP)) {
      p.stats.coups++;
      if (rng.chance(1 - p.armyLoyalty * 0.6)) {
        const old = T.name;
        this.changeType(p, "junta");
        p.legitimacy = 30;
        p.leader = this.newLeaderObj(p.people, env.tick);
        env.newLeader?.(p.capital, 1);
        p.armyLoyalty = 0.8;
        if (p.movement) p.movement = null;
        this.say(p, "coup", `Coup! Officers seize the palace of ${env.cityName(p.capital)}; the ${old.toLowerCase()} is overthrown and a junta rules ${p.name}.`);
      } else {
        p.armyLoyalty = clamp(p.armyLoyalty + 0.2);
        this.say(p, "coup", `A coup attempt in ${env.cityName(p.capital)} fails; the plotters are arrested.`);
      }
      return;
    }
    // Revolution: illegitimate rule, desperate commoners.
    const commoners = p.factions[FAC.laborers].grievance + p.factions[FAC.farmers].grievance + p.factions[FAC.radicals].grievance * 0.5;
    if (p.legitimacy < 24 && p.stability < 30 && commoners > 0.7 && rng.chance(0.12 * (commoners - 0.5))) {
      p.stats.revolutions++;
      const strength = commoners * 0.5 + (1 - p.armyLoyalty) * 0.5;
      if (rng.chance(strength)) {
        const scholars = p.factions[FAC.scholars].influence + p.factions[FAC.merchants].influence;
        const to = p.type === "oneparty" || AUTHORITARIAN(p.type) || scholars > 0.2 ? (p.rep ? "constitutional" : this.democraticFor(p.people)) : "autocracy";
        const old = GOV_TYPES[p.type].name;
        if (p.type === "oneparty") p.restored++;
        this.changeType(p, to);
        p.movement = null;
        p.legitimacy = 50;
        p.leader = this.newLeaderObj(p.people, env.tick);
        env.newLeader?.(p.capital, to === "autocracy" ? 0.9 : 0.4);
        for (const f of p.factions) f.grievance *= 0.4;
        if (p.rep) p.rep.suspended = false;
        this.say(p, "revolution", `Revolution in ${env.cityName(p.capital)}! The ${old.toLowerCase()} falls; ${p.name} is now a ${GOV_TYPES[to].name.toLowerCase()}.`);
      } else if (rng.chance(0.4)) {
        p.civilWar = { rebels: FAC.laborers, strength: strength, until: env.tick + TICKS_PER_YEAR * (1 + rng.int(3)), cause: "a failed revolution" };
        p.stats.civilWars++;
        this.say(p, "civilwar", `Civil war in ${p.name}: the rebels hold the outer districts after a failed revolution.`);
      } else {
        p.policy.rights = clamp(p.policy.rights - 0.2);
        p.legitimacy = clamp(p.legitimacy - 5, 0, 100);
        this.say(p, "revolution", `A rising in ${env.cityName(p.capital)} is crushed; the ${govTitle(p).toLowerCase()} tightens the regime's grip.`);
      }
      return;
    }
    // Civil war from a collapsing state with a strong disloyal faction.
    if (p.stability < 12 && rng.chance(0.08)) {
      let worst = 0;
      for (let f = 1; f < NFAC; f++) if (p.factions[f].influence * (1 - p.factions[f].loyalty) > p.factions[worst].influence * (1 - p.factions[worst].loyalty)) worst = f;
      p.civilWar = { rebels: worst, strength: p.factions[worst].influence * 2, until: env.tick + TICKS_PER_YEAR * (1 + rng.int(3)), cause: `the ${FACTIONS[worst].name.toLowerCase()}` };
      p.stats.civilWars++;
      this.say(p, "civilwar", `Civil war breaks out in ${p.name}, led by ${p.civilWar.cause}.`);
    }
  }

  stepCivilWar(p: Polity): void {
    const { env, rng } = this;
    const cw = p.civilWar!;
    for (const c of p.cities) env.plague?.(c, 0.015);
    if (env.tick < cw.until) return;
    p.civilWar = null;
    if (rng.chance(clamp(cw.strength * 0.6))) {
      const to = FACTIONS[cw.rebels].key === "army" ? "junta" : FACTIONS[cw.rebels].key === "clergy" ? "theocracy" : FACTIONS[cw.rebels].key === "nobles" ? "oligarchy" : FACTIONS[cw.rebels].key === "radicals" ? "autocracy" : (p.rep ? "constitutional" : this.democraticFor(p.people));
      this.changeType(p, to);
      p.leader = this.newLeaderObj(p.people, env.tick);
      env.newLeader?.(p.capital, 0.7);
      p.movement = null;
      this.say(p, "civilwar", `The civil war in ${p.name} ends: the rebels win and found a ${GOV_TYPES[to].name.toLowerCase()}.`);
    } else {
      this.say(p, "civilwar", `The civil war in ${p.name} ends: the government prevails.`);
      p.legitimacy = clamp(p.legitimacy + 8, 0, 100);
    }
    p.factions[cw.rebels].grievance *= 0.3;
  }

  reforms(p: Polity): void {
    const { rng, env } = this;
    if (p.civilWar || DEMOCRATIC(p.type)) return;
    const liberal = p.factions[FAC.scholars].influence + p.factions[FAC.merchants].influence;
    // Peaceful reform toward accountable government.
    const ch = (p.legitimacy > 55 && p.stability > 55 ? 0.006 : 0.002) * liberal * 4;
    if (rng.chance(ch)) {
      const to = p.type === "monarchy" ? "elective" : p.type === "tribal" ? (rng.chance(0.5) ? "assembly" : "monarchy") : p.type === "junta" || p.type === "autocracy" || p.type === "oneparty" ? (p.rep ? "constitutional" : this.democraticFor(p.people)) : p.type === "oligarchy" ? (rng.chance(0.5) ? "merchant" : "republic") : p.type === "elective" ? "republic" : p.type === "theocracy" ? "assembly" : null;
      if (!to) return;
      const old = GOV_TYPES[p.type].name;
      if (p.type === "oneparty") p.restored++;
      this.changeType(p, to);
      p.stats.reforms++;
      if (p.rep) p.rep.suspended = false;
      p.movement = null;
      this.say(p, "reform", `Reform in ${env.cityName(p.capital)}: the ${old.toLowerCase()} gives way to a ${GOV_TYPES[to].name.toLowerCase()}.`);
    }
  }

  /** Authoritarian states: secret police, censorship, propaganda, scapegoats, militarization. */
  authoritarian(p: Polity): void {
    p.courts = Math.min(p.courts, 0.15);
    p.press = Math.min(p.press, 0.12);
    p.policy.military = clamp(Math.max(p.policy.military, 0.8));
    p.policy.rights = Math.min(p.policy.rights, 0.2);
    // Fragile: collapse after failure, or a succession struggle (handled at the ruler's death).
    if (p.type === "oneparty" && p.movement) {
      p.movement.support = clamp(lerp(p.movement.support, 0.3 + p.prosperity * 0.3 - recent(this.env.tick, p.lostWarT, 3) * 0.3, 0.2));
    }
  }

  changeType(p: Polity, to: string): void {
    const T = GOV_TYPES[to];
    p.type = to;
    p.regimeSince = this.env.tick;
    p.courts = lerp(p.courts, T.courts, 0.7);
    p.press = lerp(p.press, T.press, 0.7);
    p.nextElection = this.env.tick + Math.max(1, T.termYears || 4) * TICKS_PER_YEAR;
    p.emergencyUntil = 0;
    if (T.federal && !p.rep) p.rep = newRepublic(this, p);
    p.name = this.stateName(p);
    this.version++;
  }

  // -------------------------------------------------------------- succession (called by civ when a ruler dies)
  /** The leader of city c died. Returns true if the polity handled it (civ then skips its own text). */
  onLeaderDied(c: number): boolean {
    const p = this.polityOf(c);
    if (!p || p.capital !== c || p.rep) return false;
    const { env, rng } = this;
    const T = GOV_TYPES[p.type];
    const dead = env.leaderName?.(c) ?? p.leader.name;
    p.stats.successions++;
    const crisisP = T.succession === "struggle" ? 0.45 : T.succession === "heir" ? 0.12 * (1 - p.stability / 100) * 2 : T.succession === "generals" ? 0.3 : 0.05;
    env.newLeader?.(c, AUTHORITARIAN(p.type) ? 0.8 : 0.4);
    p.leader = this.newLeaderObj(p.people, env.tick);
    const heir = env.leaderName?.(c) ?? p.leader.name;
    p.leader.name = heir;
    const how: Record<string, string> = {
      heir: `${heir} inherits the crown`, nobles: `the great houses elect ${heir}`, council: `the elders choose ${heir}`, priests: `the priests proclaim ${heir}`,
      generals: `the generals appoint ${heir}`, deputy: `${heir} steps up as ${govTitle(p).toLowerCase()}`, struggle: `${heir} wins the scramble for power`,
    };
    if (rng.chance(crisisP)) {
      p.stability = clamp(p.stability - 20, 0, 100);
      p.legitimacy = clamp(p.legitimacy - 10, 0, 100);
      if ((p.type === "oneparty" || p.type === "autocracy") && p.legitimacy < 40 && rng.chance(0.5)) {
        const to = p.rep ? "constitutional" : this.democraticFor(p.people);
        if (p.type === "oneparty") p.restored++;
        this.changeType(p, to);
        p.movement = null;
        this.say(p, "regime", `${dead} is dead and the regime dies too: ${p.name} becomes a ${GOV_TYPES[to].name.toLowerCase()}.`);
        return true;
      }
      if (rng.chance(0.35)) {
        p.civilWar = { rebels: FAC.nobles, strength: 0.6, until: env.tick + TICKS_PER_YEAR * (1 + rng.int(2)), cause: "a disputed succession" };
        p.stats.civilWars++;
        this.say(p, "civilwar", `${dead} has died. The succession is disputed and ${p.name} slides into civil war.`);
        return true;
      }
      this.say(p, "succession", `${dead} has died. After a bitter struggle, ${how[T.succession] ?? heir}.`);
      return true;
    }
    this.say(p, "succession", `${dead}, ${govTitle(p)} of ${env.cityName(c)}, has died; ${how[T.succession] ?? heir}.`);
    return true;
  }

  // -------------------------------------------------------------- modifiers for the economy and diplomacy
  modsFor(c: number): GovMods | null {
    const p = this.polityOf(c);
    if (!p) return null;
    // Computed fresh each call (cheap): caching tick-dependent values would break save/restore determinism.
    const pol = p.policy;
    const auth = AUTHORITARIAN(p.type);
    const crash = p.crashSev * recent(this.env.tick, p.crashT, 3);
    let stanceName = "neutral";
    let stance = 0;
    let aggression = 0;
    let tradeBias = (pol.trade - 0.5) * 0.6 - (pol.border - 0.5) * 0.4;
    if (p.rep) {
      stanceName = p.rep.stance;
    } else if (auth) stanceName = "hawkish";
    else if (pol.border > 0.7) stanceName = "isolationist";
    else if (pol.trade > 0.65 || pol.border < 0.3) stanceName = "trade";
    if (stanceName === "trade") { stance += 5; tradeBias += 0.3; }
    if (stanceName === "isolationist") { stance -= 4; tradeBias -= 0.3; aggression -= 0.2; }
    if (stanceName === "hawkish") { stance -= 6; aggression += 0.4; }
    if (p.type === "oneparty") aggression += 0.5;
    const m: GovMods = {
      happy: (pol.rights - 0.5) * 0.12 - (pol.tax - 0.4) * 0.12 + (pol.welfare - 0.3) * 0.06 - (p.civilWar ? 0.15 : 0) - crash * 0.12 - (auth ? 0.04 : 0),
      unrestMul: auth ? 0.45 : p.emergencyUntil > this.env.tick ? 0.7 : 1,
      armyMul: (0.7 + 0.6 * pol.military) * (0.8 + 0.4 * GOV_TYPES[p.type].conscription) * (p.civilWar ? 0.7 : 1),
      prodMul: (1 + (pol.trade - 0.5) * 0.12 - (pol.regulation - 0.4) * 0.08) * (1 - crash * 0.35) * (p.civilWar ? 0.7 : 1),
      goodsMul: 1 + (pol.trade - 0.5) * 0.4 - crash * 0.5,
      aggression,
      tradeBias,
      stance,
      scapegoat: p.movement && (p.type === "oneparty" || (p.movement.stage >= Stage.Office)) ? scapegoatPeople(p.movement.scapegoat) : -1,
      stanceName,
    };
    return m;
  }

  // -------------------------------------------------------------- divine actions
  divine(act: string, c: number): string | null {
    const p = this.polityOf(c);
    if (!p) return null;
    const { env } = this;
    const city = env.cityName(p.capital);
    switch (act) {
      case "inspire": {
        p.factions[FAC.scholars].influence += 0.08;
        p.factions[FAC.scholars].loyalty = clamp(p.factions[FAC.scholars].loyalty + 0.2);
        p.oppUnity = clamp(p.oppUnity + 0.3);
        if (p.movement) p.movement.support = clamp(p.movement.support - 0.08);
        if (!DEMOCRATIC(p.type) && this.rng.chance(0.35)) this.reformNow(p);
        normalizeInfluence(p.factions);
        this.say(p, "divine", `A divine spark inspires the reformers of ${city}.`);
        break;
      }
      case "expose": {
        p.corruption = clamp(p.corruption - 0.35);
        p.legitimacy = clamp(p.legitimacy - 6, 0, 100);
        p.courts = clamp(p.courts + 0.1);
        if (p.rep) p.rep.scandal = { who: p.rep.steward.name, severity: 0.7, t: env.tick, text: `Heavenly light exposes the dealings of ${p.rep.steward.name}.` };
        if (p.movement) p.movement.support = clamp(p.movement.support - 0.05);
        this.say(p, "divine", `The corruption of ${p.name} is laid bare for all to see.`);
        break;
      }
      case "courts":
        p.courts = clamp(p.courts + 0.35);
        if (p.movement) p.movement.purged.courts = false;
        this.say(p, "divine", `The judges of ${p.name} find new courage.`);
        break;
      case "tempt": {
        let worst = 0;
        for (let f = 1; f < NFAC; f++) if (p.factions[f].loyalty * p.factions[f].influence < p.factions[worst].loyalty * p.factions[worst].influence) worst = f;
        p.factions[worst].loyalty = clamp(p.factions[worst].loyalty - 0.35);
        p.factions[worst].grievance = clamp(p.factions[worst].grievance + 0.3);
        if (FACTIONS[worst].key === "army") p.armyLoyalty = clamp(p.armyLoyalty - 0.3);
        this.say(p, "divine", `Whispers tempt the ${FACTIONS[worst].name.toLowerCase()} of ${p.name} against their rulers.`);
        break;
      }
      case "avert":
        p.crashT = NEVER;
        p.lostWarT = NEVER;
        p.plagueT = NEVER;
        p.famine = 0;
        p.crisis = 0;
        p.prosperity = clamp(p.prosperity + 0.2);
        for (const f of p.factions) f.grievance *= 0.5;
        if (p.movement) p.movement.support = clamp(p.movement.support - 0.1);
        this.say(p, "divine", `A miracle averts the crisis in ${p.name}: granaries fill and markets reopen.`);
        break;
      case "revolution": {
        for (const k of ["laborers", "farmers", "radicals"]) p.factions[FAC[k]].grievance = 1;
        p.legitimacy = Math.min(p.legitimacy, 18);
        p.stability = Math.min(p.stability, 25);
        p.armyLoyalty = clamp(p.armyLoyalty - 0.3);
        this.say(p, "divine", `The gods stir the crowds of ${city} to revolution.`);
        this.coupsAndRevolutions(p);
        break;
      }
      default:
        if (p.rep) return republicDivine(this, p, act);
        return null;
    }
    this.version++;
    return act;
  }

  reformNow(p: Polity): void {
    const to = p.rep ? "constitutional" : this.democraticFor(p.people);
    const old = GOV_TYPES[p.type].name;
    if (p.type === "oneparty") p.restored++;
    this.changeType(p, to);
    p.movement = null;
    if (p.rep) p.rep.suspended = false;
    p.stats.reforms++;
    this.say(p, "reform", `Reform in ${this.env.cityName(p.capital)}: the ${old.toLowerCase()} gives way to a ${GOV_TYPES[to].name.toLowerCase()}.`);
  }

  // -------------------------------------------------------------- log
  /** Record in the state's own history; `quiet` lines stay out of the world chronicle. */
  say(p: Polity, kind: string, text: string, quiet = false): void {
    p.history.push({ tick: this.env.tick, text });
    if (p.history.length > 24) p.history.shift();
    if (!quiet) this.env.log(kind, text, p.capital);
  }

  // -------------------------------------------------------------- persistence
  toJSON() {
    return { polities: this.polities, cityPol: Array.from(this.cityPol), nextId: this.nextId, rng: this.rng.getState() };
  }

  restoreJSON(j: ReturnType<Politics["toJSON"]>): void {
    this.polities = j.polities;
    this.cityPol = Int16Array.from(j.cityPol);
    this.nextId = j.nextId;
    this.rng.setState(j.rng);
  }
}

// ---------------------------------------------------------------- helpers
function basePolicy(T: GovType, people: number): Policy {
  const V = PEOPLES[people].values;
  return {
    tax: T.tax, military: 0.35 + 0.3 * (1 - V.honor * 0.3) * (T.conscription), border: 0.5 - V.curiosity * 0.3 + V.secrecy * 0.2,
    rights: T.democratic ? 0.75 : 0.4 * V.freedom + 0.2, religion: V.piety, trade: 0.3 + V.greed * 0.5, regulation: 0.4, welfare: 0.3, federal: 0.4,
  };
}

function normalizeInfluence(fs: Faction[]): void {
  let s = 0;
  for (const f of fs) s += f.influence;
  if (s > 0) for (const f of fs) f.influence /= s;
}

/** Backsliding index 0..100 (exported for tests). */
export function backslidingIndex(p: Polity): number {
  const mv = p.movement;
  let b = (1 - p.courts) * 18 + (1 - p.press) * 14 + p.polarization * 14 + (1 - p.oppUnity) * 6 + p.corruption * 8;
  if (mv) {
    b += mv.support * 30 + mv.militia * 10 + (mv.elitePact ? 8 : 0);
    b += mv.stage >= Stage.Office ? 15 : 0;
    b += mv.stage >= Stage.Emergency ? 15 : 0;
    b += (mv.purged.courts ? 6 : 0) + (mv.purged.press ? 6 : 0) + (mv.purged.parties ? 6 : 0);
  }
  return clamp(b, 0, 100);
}

function scapegoatOptions(people: number): string[] {
  const others = PEOPLES.filter((q) => q.id !== people).map((q) => `the ${q.name}`);
  return [...others, "the city's foreign-born", "the scholars", "the old money-lenders"];
}

function scapegoatPeople(s: string): number {
  const q = PEOPLES.find((x) => s === `the ${x.name}`);
  return q ? q.id : -1;
}

export function pct(v: number): string {
  return `${Math.round(v * 100)}%`;
}

function cap(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}
