/** Shared civ enums and constants. Pure data. */

export const MAX_CITIES = 64;

/** Stored resources per city. */
export const enum Res {
  Food = 0,
  Timber = 1,
  Ore = 2,
  Tools = 3,
  Herbs = 4,
  Mana = 5,
  Goods = 6,
}
export const NR = 7;
export const RES_NAMES = ["Food", "Timber", "Ore", "Tools", "Herbs", "Mana", "Goods"] as const;

/** What a folk or vehicle entity is doing (EntityPool.role). 0 = wildlife. */
export const enum Role {
  None = 0,
  Citizen = 1,
  Settler = 2,
  Soldier = 3,
  Raider = 4,
  Caravan = 5,
  Ship = 6,
  /** A warship, warplane or war machine (sim/civ/military.ts). */
  Force = 7,
}

export const TIER_NAMES = ["", "Hamlet", "Village", "Town", "City", "Capital", "Great City", "Metropolis", "Iron Capital"] as const;

/** Named factors of one city's attitude toward another. */
export const enum Factor {
  Values = 0,
  Trade = 1,
  Borders = 2,
  Culture = 3,
  History = 4,
  Leader = 5,
  Events = 6,
  Grievance = 7,
  Respect = 8,
}
export const NF = 9;
export const FACTOR_NAMES = [
  "Values & customs", "Trade", "Borders & resources", "Shared culture", "Past wars & aid", "Leaders",
  "Recent events", "Grievances", "Respect for strength",
] as const;

export const enum RelTier {
  Feud = -2,
  Rival = -1,
  Neutral = 0,
  Friendly = 1,
  Ally = 2,
}
export const REL_TIER_NAMES: Record<number, string> = { [-2]: "Feud", [-1]: "Rival", 0: "Neutral", 1: "Friendly", 2: "Ally" };

/** Score → tier with the thresholds from the design (feud < -60 … ally > 60). */
export function tierOf(score: number): RelTier {
  if (score < -60) return RelTier.Feud;
  if (score < -20) return RelTier.Rival;
  if (score > 60) return RelTier.Ally;
  if (score > 20) return RelTier.Friendly;
  return RelTier.Neutral;
}

/** Like tierOf, but a pair must cross a threshold by `margin` to leave its current tier. */
export function tierWithHysteresis(score: number, current: RelTier, margin = 3): RelTier {
  const t = tierOf(score);
  if (t === current) return t;
  const up = t > current;
  const shifted = tierOf(score + (up ? -margin : margin));
  return shifted === current ? current : t;
}

export type DivineAct = "gift" | "bless" | "curse" | "rumor" | "marriage" | "incite" | "peace"
  | "inspire" | "expose" | "courts" | "tempt" | "avert" | "revolution";
export const GOV_ACTS: readonly DivineAct[] = ["inspire", "expose", "courts", "tempt", "avert", "revolution"];

/** City flags sent to the UI. */
export const enum CityFlag {
  AtWar = 1,
  Starving = 2,
  Flooded = 4,
  Blessed = 8,
  Cursed = 16,
  Frozen = 32,
  Coastal = 64,
  Raided = 128,
}

export interface CityView {
  id: number;
  name: string;
  /** Finished buildings (bitmask over sim/civ/buildings.ts BUILDINGS). */
  built: number;
  people: number;
  ruler: number;
  x: number;
  y: number;
  pop: number;
  tier: number;
  happiness: number;
  food: number;
  army: number;
  flags: number;
  /** Direction of the nearest water (0 E, 1 S, 2 W, 3 N) — harbours face it. */
  dir: number;
  /** Polity id (−1 none). */
  /** Military era and bases (anchor tiles, -1 if none; sim/civ/bases.ts). */
  era: number;
  airBase: number;
  armyBase: number;
  navyBase: number;
  baseDir: number;
  pol: number;
  /** Years since founding (for wear, gardens and ruins). */
  age: number;
}

/** Compact government summary for the renderer and HUD. */
export interface PolityView {
  id: number;
  name: string;
  type: string;
  typeName: string;
  people: number;
  cities: number[];
  capital: number;
  legitimacy: number;
  stability: number;
  backsliding: number;
  stage: number;
  democratic: boolean;
  festival: boolean;
  leader: string;
  title: string;
  partyColor: string;
  movement: { name: string; banner: [string, string] } | null;
  civilWar: boolean;
  election: { year: number; winner: string; color: string; differs: boolean } | null;
}

export interface CivView {
  version: number;
  cities: CityView[];
  polities: PolityView[];
  /** Pair scores (rounded, symmetric), MAX_CITIES × MAX_CITIES. */
  pairs: Int8Array;
  wars: WarView[];
  routes: { a: number; b: number; sea: boolean }[];
  /** Fallen cities (years since they fell). */
  ruins: RuinView[];
  /** Countries ranked by GDP, population and military, best first. */
  rankings: RankRow[];
  /** People born since the world began. */
  born: number;
}

/** One country in the world rankings: a state (key 1000 + polity id) or a free city (key = city id). */
export interface RankRow {
  key: number;
  name: string;
  /** Ruling people of its first city. */
  people: number;
  cities: number[];
  pop: number;
  /** Yearly output, valued (food 1, herbs 1.5, tools and mana 2). */
  gdp: number;
  /** Military strength: foot soldiers plus the weighted navy, air force and armour. */
  army: number;
  /** Strength of each branch (already counted in army). */
  soldiers: number;
  navy: number;
  air: number;
  armor: number;
  /** Military era 0–3 (sim/civ/military.ts ERA_NAMES). */
  era: number;
  /** 0–100: average of GDP, population and army against the leader in each. */
  score: number;
  /** 0–100: how well run for war it is (civ.power); great powers build huge fleets and air forces. */
  power: number;
  great: boolean;
  rank: number;
}

export interface RuinView {
  x: number;
  y: number;
  people: number;
  tier: number;
  burned: boolean;
  age: number;
  v: number;
}

export interface CivEvent {
  tick: number;
  kind: string;
  text: string;
  a?: number;
  b?: number;
  x?: number;
  y?: number;
}

export interface RelationInfo {
  id: number;
  name: string;
  people: number;
  score: number;
  tier: number;
  atWar: boolean;
  /** This city's view of them, by factor. */
  toThem: number[];
  /** Their view of this city, by factor. */
  fromThem: number[];
  /** Explanations behind the "values & customs" factor (both directions). */
  reasons: string[];
  history: { tick: number; text: string }[];
}

export interface CityInfo {
  id: number;
  name: string;
  people: number;
  ruler: number;
  blended: boolean;
  tier: number;
  pop: number;
  maxPop: number;
  /** Castaways taken in and turret kills (Gloamkin towns; 0 elsewhere). */
  castaways: number;
  turretKills: number;
  happiness: number;
  unrest: number;
  res: number[];
  prod: number[];
  army: number;
  morale: number;
  specialty: string;
  founded: number;
  flags: number;
  needs: string[];
  leader: { title: string; name: string; age: number; aggression: number; generosity: number; diplomacy: number };
  relations: RelationInfo[];
  wars: { with: number; name: string; attacker: boolean; siege: number; morale: number; reason: string }[];
  gov: GovInfo | null;
  /** Finished buildings, the project under way, and how many the town has room for. */
  buildings: { built: { key: string; name: string; does: string }[]; building: { key: string; name: string; done: number } | null; room: number };
}

/** Everything the government panel shows. */
export interface GovInfo {
  id: number;
  name: string;
  type: string;
  typeName: string;
  chosen: string;
  succession: string;
  power: string[];
  law: string;
  checks: string;
  termYears: number;
  termLimit: number;
  democratic: boolean;
  legitimacy: number;
  stability: number;
  legitParts: [string, number][];
  stabParts: [string, number][];
  instability: number;
  backsliding: number;
  stage: number;
  stageName: string;
  courts: number;
  press: number;
  armyLoyalty: number;
  oppUnity: number;
  corruption: number;
  inequality: number;
  polarization: number;
  prosperity: number;
  unemployment: number;
  crisis: number;
  policy: Record<string, number>;
  factions: { key: string; name: string; wealth: number; loyalty: number; grievance: number; influence: number }[];
  leader: { title: string; name: string; age: number; charisma: number; competence: number; terms: number; party: string; partyColor: string; wing: string };
  movement: { name: string; symbol: string; banner: [string, string]; leader: string; support: number; militia: number; stage: number; scapegoat: string; elitePact: boolean; purged: string[] } | null;
  civilWar: string | null;
  reactions: Record<string, number> | null;
  cities: { id: number; name: string; governor?: string; party?: string; partyColor?: string }[];
  history: { tick: number; text: string }[];
  stance: string;
  nextElectionYear: number;
  parties: { key: string; name: string; short: string; color: string; share: number; house: number; senate: number }[];
  republic: {
    head: string; house: string; senate: string; court: string;
    vice: string; anger: number; wings: [string, number][];
    articles: string[]; rights: string[]; amendments: string[];
    campaign: { phase: string; candidates: { name: string; wing: string; party: string; incumbent: boolean; movement: boolean }[]; nominee: string; opp: string } | null;
    results: { year: number; kind: string; winner: string; winnerName: string; popularWinner: string; popular: [string, number][]; electoral: [string, number][]; turnout: number; differs: boolean; byDistrict: { city: number; name: string; winner: string; share: number }[] }[];
    scandal: string | null;
    stats: Record<string, number>;
  } | null;
}

/** The nearest person or animal to a tile (Divine Eye). */
export interface EntityInfo {
  id: number;
  species: number;
  role: number;
  home: number;
  homeName: string;
  /** Citizens of the Republic of the Dunes: party affiliation (data keys; names are relabelled in the UI). */
  party?: { key: string; name: string; short: string; color: string; wing: string };
  /** People: who they are and what they are doing. */
  person?: { name: string; age: number; traits: string[]; job: string; doing: string; kills: number; health: number; carrying: string; ruler?: boolean };
  /** Animals: what it is doing, its colour variant and condition. */
  animal?: { state: string; variant: number; energy: number; age: number; kept: boolean; group: number };
}

/** A nation-against-nation war as the UI and renderer see it. */
export interface WarView {
  /** The front: the attackers' staging town and the town under attack. */
  a: number;
  b: number;
  id: number;
  /** Where the armies meet (tiles). */
  fx: number;
  fy: number;
  naval: boolean;
  started: number;
  arrive: number;
  nameA: string;
  nameB: string;
  /** War will (0..1) of each side, and siege progress on the front town. */
  ma: number;
  mb: number;
  siege: number;
  lostA: number;
  lostB: number;
  deadA: number;
  deadB: number;
  reason: string;
  townsA: number[];
  townsB: number[];
}
