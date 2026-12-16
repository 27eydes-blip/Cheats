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
}

export const TIER_NAMES = ["", "Hamlet", "Village", "Town", "City", "Capital"] as const;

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

export type DivineAct = "gift" | "bless" | "curse" | "rumor" | "marriage" | "incite" | "peace";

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
}

export interface CivView {
  version: number;
  cities: CityView[];
  /** Pair scores (rounded, symmetric), MAX_CITIES × MAX_CITIES. */
  pairs: Int8Array;
  wars: { a: number; b: number }[];
  routes: { a: number; b: number; sea: boolean }[];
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
}
