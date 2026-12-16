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

/** Wildlife beyond the first four (ids 11+) comes from animals.json. */
for (const a of ANIMAL_LIST) {
  if (a.id < 11) continue;
  (SPECIES as SpeciesDef[])[a.id] = {
    id: a.id, key: a.key, name: a.name, speed: a.speed, habitat: a.move === "air" ? "air" : a.move === "land" || a.move === "shore" ? "land" : "water", diet: a.diet, lore: a.lore,
  };
}
for (let i = 0; i < SPECIES.length; i++) if (!SPECIES[i]) throw new Error(`species id ${i} missing`);

/** The original four wildlife species. */
export const CREATURE_COUNT = 4;
export const FOLK_SPECIES_BASE = 4;
export const CARAVAN_SPECIES = 9;
export const SHIP_SPECIES = 10;
export const isCreature = (sp: number) => ANIMAL[sp] !== undefined;
