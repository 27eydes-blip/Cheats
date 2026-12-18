/**
 * The peoples, loaded from peoples.json. Pure data + small derived tables; safe to import from
 * the worker, the main thread and tests.
 */
import { GROUND_NAMES } from "../sim/constants";
import data from "./peoples.json";

export const VALUE_KEYS = ["pride", "curiosity", "piety", "greed", "honor", "secrecy", "freedom"] as const;
export const SKILL_KEYS = ["mining", "smithing", "farming", "sailing", "trade", "herbalism", "warfare", "magic"] as const;
export type ValueKey = (typeof VALUE_KEYS)[number];
export type SkillKey = (typeof SKILL_KEYS)[number];
export type WarStyle = "walls" | "naval" | "ambush" | "mounted" | "fire" | "engines" | "ward";
export type CityStyle = "stonekin" | "tidewrights" | "greenfolk" | "dunewalkers" | "ashborn" | "gloamkin" | "mirefolk" | "gildborn" | "lumenari" | "saltreavers" | "cloudsworn" | "vorsk" | "xyl" | "coreborn";

export interface Opinion {
  tag: string;
  weight: number;
  /** Phrase completing "they ___", used in the "why" breakdown. */
  why: string;
}

export interface LeaderArchetype {
  title: string;
  aggression: number;
  generosity: number;
  diplomacy: number;
}

export interface PeopleDef {
  id: number;
  key: string;
  name: string;
  lore: string;
  /** Ground enum names this people thrives on. */
  homeland: string[];
  values: Record<ValueKey, number>;
  skills: Record<SkillKey, number>;
  /** Further multipliers (defense, fishing, survival, coldSurvival, settlement, …); default 1. */
  extraSkills: Record<string, number>;
  war: { style: WarStyle; attack: number; defense: number };
  /** Tags this people embodies; other peoples' likes/dislikes refer to them. */
  traits: string[];
  likes: Opinion[];
  dislikes: Opinion[];
  weaknesses: string[];
  cityStyle: CityStyle;
  /**
   * Name parts. `start`/`mid`/`end` make names in the people's tongue; `words` and `suffix`
   * make plain compounds from what they care about (Anvilgard, Saltharbor, Mossglade…).
   * `named`: chosen names the people's first towns take, in order (name seeds 0, 1, 2…).
   */
  phonemes: { named?: string[]; start: string[]; mid: string[]; end: string[]; words?: string[]; suffix?: string[]; themed?: number };
  palette: { skin: string; cloth: string; accent: string; banner: [string, string]; folk: { hat: string; body: string } };
  leaders: LeaderArchetype[];
}

export const PEOPLES: readonly PeopleDef[] = (data as unknown as { peoples: PeopleDef[] }).peoples;
export const PEOPLE_COUNT = PEOPLES.length;

export const enum People {
  Stonekin = 0,
  Tidewrights = 1,
  Greenfolk = 2,
  Dunewalkers = 3,
  Ashborn = 4,
  Gloamkin = 5,
  Mirefolk = 6,
  Gildborn = 7,
  Lumenari = 8,
  Saltreavers = 9,
  Cloudsworn = 10,
  Vorsk = 11,
  Xyl = 12,
  Coreborn = 13,
}

/** Seafaring peoples (Tidewrights, Saltreavers): harbour towns, sea-borne wars. */
export function seafaring(people: number): boolean {
  return PEOPLES[people]?.war.style === "naval";
}

export function extra(p: PeopleDef, key: string): number {
  return p.extraSkills[key] ?? 1;
}

/** Problems with the content data (empty when valid). Run by tests and at startup in dev. */
export function validatePeoples(list: readonly PeopleDef[] = PEOPLES): string[] {
  const errs: string[] = [];
  const styles = new Set<string>();
  list.forEach((p, k) => {
    if (p.id !== k) errs.push(`${p.key}: id ${p.id} should be ${k}`);
    for (const v of VALUE_KEYS) {
      const x = p.values[v];
      if (!(x >= 0 && x <= 1)) errs.push(`${p.key}: value ${v}=${x} outside 0..1`);
    }
    for (const s of SKILL_KEYS) {
      const x = p.skills[s];
      if (!(x >= 0.3 && x <= 2)) errs.push(`${p.key}: skill ${s}=${x} outside 0.3..2`);
    }
    for (const [s, x] of Object.entries(p.extraSkills)) {
      if (!(x >= 0.3 && x <= 2)) errs.push(`${p.key}: extra skill ${s}=${x} outside 0.3..2`);
    }
    for (const g of p.homeland) if (!GROUND_KEYS.includes(g)) errs.push(`${p.key}: unknown homeland ${g}`);
    if (styles.has(p.cityStyle)) errs.push(`${p.key}: city style ${p.cityStyle} reused`);
    styles.add(p.cityStyle);
    if (!p.leaders.length) errs.push(`${p.key}: no leader archetypes`);
    if (!p.phonemes.start.length || !p.phonemes.end.length) errs.push(`${p.key}: phonemes missing`);
  });
  return errs;
}

/** Ground enum member names, in enum order (matches GROUND_NAMES indices). */
export const GROUND_KEYS = [
  "Deep", "Ocean", "Shallow", "Sand", "Grass", "Jungle", "Savanna", "Desert", "Swamp", "Autumn", "Taiga",
  "Tundra", "Snow", "Hills", "Mountain", "Peak", "Lava", "Soil", "Ash", "Ice", "Obsidian",
];
if (GROUND_KEYS.length !== GROUND_NAMES.length) throw new Error("GROUND_KEYS out of sync with Ground enum");

/** homelandOf[people][ground] = 1 when the ground is part of that people's homeland. */
export const HOMELAND: readonly Uint8Array[] = PEOPLES.map((p) => {
  const a = new Uint8Array(GROUND_KEYS.length);
  for (const g of p.homeland) a[GROUND_KEYS.indexOf(g)] = 1;
  return a;
});

/**
 * Static attitude of people a toward people b, from b's traits against a's likes/dislikes and the
 * distance between their values. Returns named parts so the UI can explain it.
 */
export function staticAttitude(a: number, b: number): { total: number; parts: { why: string; v: number }[] } {
  const A = PEOPLES[a];
  const B = PEOPLES[b];
  const parts: { why: string; v: number }[] = [];
  for (const l of A.likes) if (B.traits.includes(l.tag)) parts.push({ why: `${B.name} ${l.why}`, v: l.weight });
  for (const d of A.dislikes) if (B.traits.includes(d.tag)) parts.push({ why: `${B.name} ${d.why}`, v: -d.weight });
  let dist = 0;
  for (const k of VALUE_KEYS) dist += Math.abs(A.values[k] - B.values[k]);
  const affinity = Math.round((1.6 - dist) * 8);
  if (affinity !== 0) parts.push({ why: affinity > 0 ? "Kindred values" : "Clashing values", v: affinity });
  // Secretive peoples are distrusted by the open-handed.
  const distrust = Math.round(B.values.secrecy * (1 - A.values.secrecy) * 30);
  if (a !== b && distrust >= 5) parts.push({ why: `${B.name} keep too many secrets`, v: -distrust });
  return { total: parts.reduce((s, p) => s + p.v, 0), parts };
}

/** Deterministic place name from a people's phonemes and a 32-bit seed. */
export function placeName(people: number, seed: number): string {
  const ph = PEOPLES[people].phonemes;
  if (ph.named && seed < ph.named.length) return ph.named[seed];
  let s = seed >>> 0;
  const pick = <T>(a: T[]) => {
    s = (Math.imul(s ^ (s >>> 15), 0x2c1b3c6d) + 0x9e3779b9) >>> 0;
    return a[s % a.length];
  };
  // Most towns are named for what their people live by; the rest in their own tongue.
  pick([0]);
  const themed = ph.words?.length && ph.suffix?.length && (s >>> 7) % 100 < (ph.themed ?? 70);
  const name = themed ? pick(ph.words!) + pick(ph.suffix!) : pick(ph.start) + pick(ph.mid) + pick(ph.end);
  return name.charAt(0).toUpperCase() + name.slice(1).toLowerCase();
}

/** Personal name for a leader. */
export function personName(people: number, seed: number): string {
  const ph = PEOPLES[people].phonemes;
  let s = (seed ^ 0x51ed27) >>> 0;
  const pick = <T>(a: T[]) => {
    s = (Math.imul(s ^ (s >>> 13), 0x5bd1e995) + 0x6d2b79f5) >>> 0;
    return a[s % a.length];
  };
  if (people === People.Vorsk) return `${pick(VORSK_GIVEN)} ${pick(VORSK_FAMILY)}`;
  const n = pick(ph.start) + pick(ph.mid) + (s & 1 ? pick(ph.mid) : "") + pick(["a", "o", "en", "is", "ar", "e"]);
  return n.charAt(0).toUpperCase() + n.slice(1).toLowerCase();
}

/** The Vorsk name their children plainly, after the family. */
const VORSK_GIVEN = ["Arkady", "Yeven", "Dmitar", "Rodion", "Stanis", "Gavril", "Lev", "Oleg", "Mira", "Vesna", "Darya", "Ilyan", "Tomas", "Zoya", "Kiran", "Petar"];
const VORSK_FAMILY = ["Belkarov", "Strelin", "Morozan", "Kolvin", "Yarekov", "Ledanov", "Gorsky", "Vetrin"];
/** The name of the Vorsk state (the people stay the Vorsk). */
export const VORSK_STATE = "People's Liberation Army of the North";

/** The ruling bloodline of the Vorsk: every Chairman is born a Zarovin. */
export const VORSK_DYNASTY = "Zarovin";
/** Names the Zarovin give their sons, the heirs to the Chairmanship. */
const VORSK_HEIRS = ["Arkady", "Yeven", "Dmitar", "Rodion", "Stanis", "Gavril", "Lev", "Oleg", "Ilyan", "Petar", "Kiran", "Tomas"];

/**
 * A ruler's name. The Vorsk crown only the blood of the Zarovin, young (in their twenties when
 * they rise) and revered.
 */
export function rulerName(people: number, seed: number): string {
  if (people === People.Vorsk) return `${VORSK_HEIRS[(seed >>> 3) % VORSK_HEIRS.length]} ${VORSK_DYNASTY}`;
  return personName(people, seed);
}

/** Age a new ruler takes power at (the Vorsk heirs rise young). */
export function rulerAge(people: number, roll: number): number {
  return people === People.Vorsk ? 21 + (roll % 8) : 25 + (roll % 20);
}
