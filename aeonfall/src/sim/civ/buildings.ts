/**
 * Town buildings: what each town has built, what it is building now, and what the buildings do.
 *
 * A town works on one project at a time. It picks the next building its size allows and its
 * people favour, pays for it in timber (goods stand in at two for one), and builds it over
 * months or years; war slows the work. Each finished building helps the town in its own way
 * (food, trade, research, soldiers, walls, happiness, room to grow), and the renderer draws it
 * in the town (render/citygen.ts, the same keys).
 *
 * Pure bookkeeping on Civ arrays (`built` bitmask, `buildKind`, `buildDone`): no RNG, so adding
 * buildings never changes the random stream of anything else.
 */
import type { Civ } from "./civ";
import { extra, PEOPLES, type SkillKey } from "../../content/peoples";
import { NR, Res } from "./types";

export interface Effect {
  /** Extra food made (share). */
  food?: number;
  /** Extra of everything made (share). */
  prod?: number;
  /** Extra trade goods (share). */
  goods?: number;
  /** Faster research (share). */
  research?: number;
  /** Bigger standing army (share). */
  army?: number;
  /** Walls and towers: flat strength added in war. */
  defense?: number;
  /** Happier townsfolk (added to the happiness target). */
  happy?: number;
  /** More children (share of the town's birth weight). */
  growth?: number;
  /** Bigger stores (share). */
  store?: number;
}

export interface BuildingDef {
  key: string;
  name: string;
  /** Smallest town tier that may build it. */
  tier: number;
  /** Materials: timber, or goods at two for one. */
  cost: number;
  /** Only by the sea. */
  coast?: boolean;
  /** People skills that make a town want it sooner. */
  likes: SkillKey[];
  effect: Effect;
  /** One line for the town panel. */
  does: string;
}

/** Every building a town can raise, smallest first. At most 32 (one bit each). */
export const BUILDINGS: BuildingDef[] = [
  { key: "granary", name: "Granary", tier: 1, cost: 12, likes: ["farming"], effect: { store: 0.5, food: 0.04 }, does: "Bigger food stores" },
  { key: "well", name: "Town Well", tier: 1, cost: 8, likes: ["farming"], effect: { growth: 0.08, happy: 0.01 }, does: "Clean water: more children" },
  { key: "mill", name: "Mill", tier: 2, cost: 18, likes: ["farming"], effect: { food: 0.1 }, does: "+10% food" },
  { key: "shrine", name: "Shrine", tier: 2, cost: 16, likes: ["magic"], effect: { happy: 0.03 }, does: "Calmer, happier folk" },
  { key: "tavern", name: "Tavern", tier: 2, cost: 18, likes: ["trade"], effect: { happy: 0.03, goods: 0.05 }, does: "Happier folk, a little trade" },
  { key: "watchtower", name: "Watchtower", tier: 2, cost: 20, likes: ["warfare"], effect: { defense: 3 }, does: "Harder to take by surprise" },
  { key: "bakery", name: "Bakery", tier: 2, cost: 18, likes: ["farming"], effect: { food: 0.05, happy: 0.01 }, does: "+5% food, happier folk" },
  { key: "workshop", name: "Workshop", tier: 2, cost: 22, likes: ["smithing"], effect: { prod: 0.06 }, does: "+6% of everything made" },
  { key: "warehouse", name: "Warehouse", tier: 3, cost: 28, coast: true, likes: ["trade", "sailing"], effect: { store: 0.5, goods: 0.1 }, does: "Bigger stores, +10% trade" },
  { key: "barracks", name: "Barracks", tier: 3, cost: 32, likes: ["warfare"], effect: { army: 0.15 }, does: "+15% soldiers" },
  { key: "school", name: "School", tier: 3, cost: 30, likes: ["magic", "smithing"], effect: { research: 0.15 }, does: "+15% research" },
  { key: "bathhouse", name: "Bathhouse", tier: 3, cost: 30, likes: ["farming", "trade"], effect: { growth: 0.1, happy: 0.02 }, does: "Healthier, more children" },
  { key: "stable", name: "Stables", tier: 3, cost: 26, likes: ["warfare", "farming"], effect: { army: 0.06, prod: 0.03 }, does: "Horses for carts and riders" },
  { key: "brewery", name: "Brewery", tier: 3, cost: 26, likes: ["farming", "trade"], effect: { goods: 0.08, happy: 0.02 }, does: "Ale to sell, happier folk" },
  { key: "clocktower", name: "Clock Tower", tier: 3, cost: 36, likes: ["smithing"], effect: { prod: 0.05 }, does: "+5% of everything made" },
  { key: "lighthouse", name: "Lighthouse", tier: 3, cost: 34, coast: true, likes: ["sailing"], effect: { goods: 0.1, food: 0.04 }, does: "Safe harbour: trade and fishing" },
  { key: "guildhall", name: "Guild Hall", tier: 4, cost: 48, likes: ["trade", "smithing"], effect: { goods: 0.2 }, does: "+20% trade" },
  { key: "hospital", name: "Hospital", tier: 4, cost: 50, likes: ["magic", "farming"], effect: { growth: 0.2 }, does: "+20% children" },
  { key: "theater", name: "Theatre", tier: 4, cost: 46, likes: ["trade", "magic"], effect: { happy: 0.05 }, does: "Much happier folk" },
  { key: "courthouse", name: "Courthouse", tier: 4, cost: 44, likes: ["trade"], effect: { happy: 0.02, prod: 0.03 }, does: "Order and fair dealing" },
  { key: "cistern", name: "Cistern", tier: 4, cost: 40, likes: ["farming"], effect: { food: 0.06, growth: 0.06 }, does: "Water through the dry months" },
  { key: "arena", name: "Arena", tier: 5, cost: 70, likes: ["warfare"], effect: { happy: 0.04, army: 0.08 }, does: "Games and drilled fighters" },
  { key: "bank", name: "Bank", tier: 5, cost: 72, likes: ["trade"], effect: { goods: 0.3 }, does: "+30% trade" },
  { key: "university", name: "University", tier: 5, cost: 80, likes: ["magic", "smithing"], effect: { research: 0.35 }, does: "+35% research" },
  { key: "citadel", name: "Citadel", tier: 6, cost: 110, likes: ["warfare", "smithing"], effect: { defense: 12, army: 0.1 }, does: "A great fortress" },
  { key: "monument", name: "Grand Monument", tier: 6, cost: 100, likes: ["magic", "trade"], effect: { happy: 0.06 }, does: "The pride of the nation" },
  { key: "aqueduct", name: "Aqueduct", tier: 7, cost: 130, likes: ["farming", "smithing"], effect: { growth: 0.25, food: 0.08 }, does: "Water for a metropolis" },
  { key: "palace", name: "Grand Palace", tier: 7, cost: 150, likes: ["trade", "magic"], effect: { happy: 0.05, goods: 0.15, prod: 0.05 }, does: "The seat of a great power" },
];

export const BUILDING_INDEX: Record<string, number> = Object.fromEntries(BUILDINGS.map((b, i) => [b.key, i]));

/** How many buildings a town of each tier may hold (it must grow to build more). */
export const MAX_BUILDINGS = [0, 2, 5, 9, 14, 19, 24, 28, 28];

/** Projects per year: a one-cost-unit job takes this share of a year at full strength. */
const STEPS_PER_YEAR = 40; // CITY_PERIOD 30 ticks in a 1200-tick year

/** `buildKind` holds the building index + 1; 0 means no project (and old saves read as none). */
export const NO_PROJECT = 0;

export function hasBuilding(civ: Civ, c: number, key: string): boolean {
  return (civ.built[c] & (1 << BUILDING_INDEX[key])) !== 0;
}

export function buildingCount(mask: number): number {
  let n = 0;
  for (let m = mask >>> 0; m; m &= m - 1) n++;
  return n;
}

/** Keys of the buildings in a mask, in list order. */
export function builtKeys(mask: number): string[] {
  const out: string[] = [];
  for (let i = 0; i < BUILDINGS.length; i++) if (mask & (1 << i)) out.push(BUILDINGS[i].key);
  return out;
}

/** Sum of the effects of a town's finished buildings. */
export function effects(civ: Civ, c: number): Required<Effect> {
  const e: Required<Effect> = { food: 0, prod: 0, goods: 0, research: 0, army: 0, defense: 0, happy: 0, growth: 0, store: 0 };
  const m = civ.built[c];
  if (!m) return e;
  for (let i = 0; i < BUILDINGS.length; i++) {
    if (!(m & (1 << i))) continue;
    const f = BUILDINGS[i].effect;
    for (const k in f) e[k as keyof Effect] += f[k as keyof Effect]!;
  }
  return e;
}

/** The next building town c wants, or -1. Deterministic: size first, then what its people like. */
export function nextBuilding(civ: Civ, c: number): number {
  const tier = civ.tier[c];
  if (buildingCount(civ.built[c]) >= MAX_BUILDINGS[Math.min(8, tier)]) return -1;
  const S = PEOPLES[civ.people[c]].skills;
  const coastal = civ.harbor[c] >= 0;
  let best = -1;
  let bestScore = -Infinity;
  for (let i = 0; i < BUILDINGS.length; i++) {
    const b = BUILDINGS[i];
    if (civ.built[c] & (1 << i) || b.tier > tier || (b.coast && !coastal)) continue;
    let like = 0;
    for (const s of b.likes) like += S[s] ?? 1;
    // Cheap, basic buildings come first; a people's favourites jump the queue.
    const score = like / b.likes.length * 30 - b.tier * 12 - b.cost * 0.1 + ((c * 7 + i * 13) % 5);
    if (score > bestScore) {
      bestScore = score;
      best = i;
    }
  }
  return best;
}

/** One city step of building work for town c (called from Civ.updateCity). */
export function stepBuild(civ: Civ, c: number, atWar: boolean): void {
  const k = c * NR;
  const res = civ.res;
  if (civ.buildKind[c] === NO_PROJECT) {
    const i = nextBuilding(civ, c);
    if (i < 0) return;
    const b = BUILDINGS[i];
    // Pay up front: timber first, then goods at two for one. Keep a little back for the town.
    const timber = Math.max(0, res[k + Res.Timber] - 4);
    const goods = Math.max(0, res[k + Res.Goods] - 10);
    if (timber + goods * 0.5 < b.cost) return;
    const t = Math.min(timber, b.cost);
    res[k + Res.Timber] -= t;
    res[k + Res.Goods] -= (b.cost - t) * 2;
    civ.buildKind[c] = i + 1;
    civ.buildDone[c] = 0;
    return;
  }
  const b = BUILDINGS[civ.buildKind[c] - 1];
  if (!b) {
    civ.buildKind[c] = NO_PROJECT;
    return;
  }
  // Bigger buildings take longer; more hands go faster. Tools help, war slows it.
  const years = 0.3 + b.cost / 60;
  const hands = 0.6 + 0.4 * Math.min(1, civ.pop[c] / 60);
  const tools = 1 + 0.2 * Math.min(1, res[k + Res.Tools] / 10);
  civ.buildDone[c] += (hands * tools * (atWar ? 0.4 : 1) * extra(PEOPLES[civ.people[c]], "build")) / (years * STEPS_PER_YEAR);
  if (civ.buildDone[c] >= 1) {
    civ.built[c] |= 1 << (civ.buildKind[c] - 1);
    civ.buildKind[c] = NO_PROJECT;
    civ.buildDone[c] = 0;
    civ.log(b.tier >= 5 ? "wonder" : "build", `${civ.name(c)} finished ${/^[AEIOU]/.test(b.name) ? "an" : "a"} ${b.name}.`, c);
  }
}

/** A new or rebuilt town starts with nothing built. */
export function clearBuildings(civ: Civ, c: number): void {
  civ.built[c] = 0;
  civ.buildKind[c] = NO_PROJECT;
  civ.buildDone[c] = 0;
}

/** For the town panel. */
export function buildingInfo(civ: Civ, c: number) {
  const project = civ.buildKind[c] !== NO_PROJECT ? BUILDINGS[civ.buildKind[c] - 1] : undefined;
  return {
    built: builtKeys(civ.built[c]).map((key) => ({ key, name: BUILDINGS[BUILDING_INDEX[key]].name, does: BUILDINGS[BUILDING_INDEX[key]].does })),
    building: project ? { key: project.key, name: project.name, done: Math.min(1, civ.buildDone[c]) } : null,
    room: MAX_BUILDINGS[Math.min(8, civ.tier[c])],
  };
}

/** Sanity: one bit per building. */
if (BUILDINGS.length > 32) throw new Error("too many building kinds");
