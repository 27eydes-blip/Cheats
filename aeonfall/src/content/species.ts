/** Creature species. Data-driven: the sim reads movement/habitat, the UI reads names/lore. */
export interface SpeciesDef {
  id: number;
  key: string;
  name: string;
  /** Tiles per tick at speed ×1. */
  speed: number;
  habitat: "land" | "water";
  diet: "grazer" | "predator" | "omnivore" | "scavenger";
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
];
