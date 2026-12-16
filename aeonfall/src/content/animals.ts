/**
 * Animal species (data in animals.json): class, size, diet, habitat, group behaviour, activity,
 * predator/prey relations, winter strategy, colour variants, sound and lore. This module turns
 * the data into fast lookup tables for the simulation (indexed by species id).
 */
import data from "./animals.json";

export type AnimalClass = "herbivore" | "predator" | "bird" | "fish" | "insect" | "livestock" | "fantasy";
export type SizeClass = "tiny" | "small" | "medium" | "large" | "huge";
export type MoveKind = "land" | "water" | "sea" | "deep" | "air" | "shore";
export type GroupKind = "herd" | "pack" | "flock" | "school" | "swarm" | "solitary";
export type Activity = "day" | "night" | "dusk" | "any";
export type Winter = "migrate" | "hibernate" | "coat" | "none";

export interface AnimalVariant {
  name: string;
  body: string;
  belly: string;
  accent: string;
  head?: string;
  pattern?: "stripes" | "spots" | "patches";
  rare?: boolean;
}
export interface AnimalSound {
  wave: OscillatorType;
  f: number;
  slide: number;
  dur: number;
  vol: number;
  rep?: number;
  gap?: number;
  vib?: number;
  noise?: number;
}
export interface AnimalDef {
  id: number;
  key: string;
  name: string;
  cls: AnimalClass;
  size: SizeClass;
  speed: number;
  move: MoveKind;
  habitat: string[];
  diet: string;
  prey?: string[];
  group: { kind: GroupKind; min: number; max: number };
  active: Activity;
  winter: Winter;
  /** Lifespan in years. */
  life: number;
  /** Population cap on a 256² world (scaled by land area). */
  cap: number;
  /** Groups seeded per 10,000 suitable tiles at world creation (0 = only kept by peoples). */
  density: number;
  keptBy?: string[];
  fireproof?: boolean;
  glow?: boolean;
  body: Record<string, number | string | boolean>;
  variants: AnimalVariant[];
  sound: AnimalSound;
  lore: string;
}

export const ANIMAL_CLASSES = data.classes as Record<AnimalClass, { name: string; color: string }>;
export const ANIMAL_LIST = data.animals as unknown as AnimalDef[];
export const MAX_SPECIES = 64;
/** Species id → animal definition (undefined for folk and vehicles). */
export const ANIMAL: (AnimalDef | undefined)[] = [];
for (const a of ANIMAL_LIST) ANIMAL[a.id] = a;
export const ANIMAL_BY_KEY = new Map(ANIMAL_LIST.map((a) => [a.key, a]));
export const isAnimal = (sp: number) => ANIMAL[sp] !== undefined;

/** Ground-name keys in Ground enum order (habitat lists use these). */
export const GROUND_KEYS = ["deep", "ocean", "shallow", "sand", "grass", "jungle", "savanna", "desert", "swamp", "autumn", "taiga", "tundra", "snow", "hills", "mountain", "peak", "lava", "soil", "ash", "ice", "obsidian"];

/** predOf[pred * MAX_SPECIES + prey] = 1 when `pred` hunts `prey`. */
export const PRED_OF = new Uint8Array(MAX_SPECIES * MAX_SPECIES);
/** Species that hunt nothing but are hunted by something. */
export const HUNTED = new Uint8Array(MAX_SPECIES);
export const IS_PREDATOR = new Uint8Array(MAX_SPECIES);
for (const a of ANIMAL_LIST) {
  for (const k of a.prey ?? []) {
    const b = ANIMAL_BY_KEY.get(k);
    if (!b) throw new Error(`animals.json: ${a.key} hunts unknown species ${k}`);
    PRED_OF[a.id * MAX_SPECIES + b.id] = 1;
    HUNTED[b.id] = 1;
    IS_PREDATOR[a.id] = 1;
  }
}
/** Preferred habitat (where they spawn and linger): habitatPref[sp * 32 + ground], bit 32 = rivers. */
export const HABITAT_PREF = new Uint8Array(MAX_SPECIES * 32);
for (const a of ANIMAL_LIST) {
  for (const k of a.habitat) {
    const g = k === "river" ? 31 : GROUND_KEYS.indexOf(k);
    if (g < 0) throw new Error(`animals.json: ${a.key} has unknown habitat ${k}`);
    HABITAT_PREF[a.id * 32 + g] = 1;
  }
}

/** Predators of a species (for the Codex). */
export function predatorsOf(key: string): AnimalDef[] {
  const b = ANIMAL_BY_KEY.get(key);
  if (!b) return [];
  return ANIMAL_LIST.filter((a) => PRED_OF[a.id * MAX_SPECIES + b.id]);
}

/** Variant index for an entity slot: stable for the slot's lifetime; the last variant is rare (~4 %). */
export function variantOf(slot: number, sp: number): number {
  const a = ANIMAL[sp];
  if (!a) return 0;
  const h = (Math.imul(slot + 1, 2654435761) ^ Math.imul(sp + 7, 40503)) >>> 0;
  const r = h % 100;
  const n = a.variants.length;
  if (a.variants[n - 1].rare) return r < 4 ? n - 1 : r % (n - 1);
  return r % n;
}

export const SIZE_PX: Record<SizeClass, number> = { tiny: 7, small: 9, medium: 11, large: 14, huge: 18 };
