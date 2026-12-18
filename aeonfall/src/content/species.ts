import { ANIMAL, ANIMAL_LIST } from "./animals";
/** Creature species. Data-driven: the sim reads movement/habitat, the UI reads names/lore. */
export interface SpeciesDef {
  id: number;
  key: string;
  name: string;
  /** Tiles per tick at speed ×1. */
  speed: number;
  habitat: "land" | "water" | "air";
  /** creature: wildlife. folk: a people (see peoples.json). vehicle: caravans and ships. */
  kind?: "creature" | "folk" | "vehicle";
  /** For folk: index into PEOPLES. */
  people?: number;
  diet: string;
  lore: string;
}

export const SPECIES: readonly SpeciesDef[] = [
  {
    id: 0, key: "bleatling", name: "Bleatling", speed: 0.035, habitat: "land", diet: "grazer",
    lore: "A round, cloud-wooled grazer that hums when content. Herds drift toward fresh meadows.",
  },
  {
    id: 1, key: "tuskhog", name: "Tuskhog", speed: 0.045, habitat: "land", diet: "omnivore",
    lore: "Bristled rooters that dig up tubers and, occasionally, ancient pottery.",
  },
  {
    id: 2, key: "emberfox", name: "Emberfox", speed: 0.06, habitat: "land", diet: "predator",
    lore: "A russet hunter whose tail-tip glows faintly at dusk. Prefers forest edges.",
  },
  {
    id: 3, key: "glimfin", name: "Glimfin", speed: 0.05, habitat: "water", diet: "grazer",
    lore: "Shoals of glimfin flash silver in the shallows; fishermen read omens in their turns.",
  },
  // Peoples (ids FOLK_SPECIES_BASE + people id). Lore lives in peoples.json.
  { id: 4, key: "stonekin", name: "Stonekin", speed: 0.04, habitat: "land", diet: "omnivore", kind: "folk", people: 0, lore: "" },
  { id: 5, key: "tidewrights", name: "Tidewrights", speed: 0.045, habitat: "land", diet: "omnivore", kind: "folk", people: 1, lore: "" },
  { id: 6, key: "greenfolk", name: "Greenfolk", speed: 0.045, habitat: "land", diet: "omnivore", kind: "folk", people: 2, lore: "" },
  { id: 7, key: "dunewalkers", name: "Dunewalkers", speed: 0.05, habitat: "land", diet: "omnivore", kind: "folk", people: 3, lore: "" },
  { id: 8, key: "ashborn", name: "Ashborn", speed: 0.042, habitat: "land", diet: "omnivore", kind: "folk", people: 4, lore: "" },
  { id: 9, key: "caravan", name: "Caravan", speed: 0.05, habitat: "land", diet: "omnivore", kind: "vehicle", lore: "Pack beasts and carts carrying a city's surplus to its trading partners." },
  { id: 10, key: "ship", name: "Trade ship", speed: 0.08, habitat: "water", diet: "omnivore", kind: "vehicle", lore: "A single-masted trader. In war it carries spears instead of salt." },
];

/** Peoples added after the wildlife take ids after the last animal (ids are saved; never renumber). */
export const LATE_FOLK: readonly { key: string; name: string; people: number; speed: number }[] = [
  { key: "gloamkin", name: "Outer Rim", people: 5, speed: 0.046 },
];

/** Wildlife beyond the first four (ids 11+) comes from animals.json. */
for (const a of ANIMAL_LIST) {
  if (a.id < 11) continue;
  (SPECIES as SpeciesDef[])[a.id] = {
    id: a.id, key: a.key, name: a.name, speed: a.speed, habitat: a.move === "air" ? "air" : a.move === "land" || a.move === "shore" ? "land" : "water", diet: a.diet, lore: a.lore,
  };
}
const lateBase = SPECIES.length;
LATE_FOLK.forEach((f, k) => {
  (SPECIES as SpeciesDef[])[lateBase + k] = { id: lateBase + k, key: f.key, name: f.name, speed: f.speed, habitat: "land", diet: "omnivore", kind: "folk", people: f.people, lore: "" };
});
/** Military machines, appended after the late peoples (ids are saved; never renumber). Their
 *  look changes with the owning country's era (sim/civ/military.ts, render/warart.ts). */
export const FORCE_UNITS: readonly SpeciesDef[] = [
  {
    id: 0, key: "warship", name: "Warship", speed: 0.06, habitat: "water", diet: "omnivore", kind: "vehicle",
    lore: "A nation's navy: oared war galleys, then towering ships of the line, iron-clad steamers and at last grey battleships whose turrets can reach a city from the bay.",
  },
  {
    id: 0, key: "warplane", name: "Warplane", speed: 0.16, habitat: "air", diet: "omnivore", kind: "vehicle",
    lore: "An air force: first gas-bag airships, then propeller fighters and finally swept-wing jets that cross a kingdom in a breath. In war they bomb the enemy's streets.",
  },
  {
    id: 0, key: "warmachine", name: "War machine", speed: 0.03, habitat: "land", diet: "omnivore", kind: "vehicle",
    lore: "The army's heavy arm: siege engines, horse-drawn cannon, steam tanks and finally main battle tanks that shell a city from the hills.",
  },
];
const forceBase = SPECIES.length;
FORCE_UNITS.forEach((f, k) => {
  (SPECIES as SpeciesDef[])[forceBase + k] = { ...f, id: forceBase + k };
});
/** Peoples added after the military machines (ids are saved; never renumber). */
export const LATER_FOLK: readonly { key: string; name: string; people: number; speed: number }[] = [
  { key: "mirefolk", name: "Mirefolk", people: 6, speed: 0.044 },
  { key: "gildborn", name: "Gildborn", people: 7, speed: 0.042 },
  { key: "lumenari", name: "Lumenari", people: 8, speed: 0.044 },
  { key: "saltreavers", name: "Saltreavers", people: 9, speed: 0.05 },
  { key: "cloudsworn", name: "Cloudsworn", people: 10, speed: 0.043 },
  { key: "vorsk", name: "Vorsk", people: 11, speed: 0.044 },
  { key: "xyl", name: "Xyl", people: 12, speed: 0.046 },
  { key: "coreborn", name: "Coreborn", people: 13, speed: 0.048 },
];
const laterBase = SPECIES.length;
LATER_FOLK.forEach((f, k) => {
  (SPECIES as SpeciesDef[])[laterBase + k] = { id: laterBase + k, key: f.key, name: f.name, speed: f.speed, habitat: "land", diet: "omnivore", kind: "folk", people: f.people, lore: "" };
});
export const WARSHIP_SPECIES = forceBase;
export const WARPLANE_SPECIES = forceBase + 1;
export const WARMACHINE_SPECIES = forceBase + 2;
for (let i = 0; i < SPECIES.length; i++) if (!SPECIES[i]) throw new Error(`species id ${i} missing`);

/** Folk species id of each people (0–4 are 4–8; later peoples come after the animals). */
export const FOLK_SPECIES: readonly number[] = (() => {
  const out: number[] = [];
  for (const s of SPECIES) if (s.kind === "folk" && s.people !== undefined) out[s.people] = s.id;
  return out;
})();
export const folkSpecies = (people: number): number => FOLK_SPECIES[people] ?? 4;
/** People of a folk species (-1 if not folk). */
export const peopleOfSpecies = (sp: number): number => SPECIES[sp]?.people ?? -1;

/** The original four wildlife species. */
export const CREATURE_COUNT = 4;
export const FOLK_SPECIES_BASE = 4;
export const CARAVAN_SPECIES = 9;
export const SHIP_SPECIES = 10;
export const isCreature = (sp: number) => ANIMAL[sp] !== undefined;
