/** Military eras (sim/civ/military.ts): names, research thresholds and unit models. */
export const ERA_NAMES = ["Age of Sail and Siege", "Age of Steam", "Age of Engines", "Modern Age"] as const;
/** Research a country needs for each era. */
export const ERA_TECH = [0, 700, 2000, 4500] as const;
/** Model names per era, for the inspector and the encyclopedia. */
export const UNIT_NAMES: Record<"warship" | "warplane" | "warmachine", readonly string[]> = {
  warship: ["War galley", "Ship of the line", "Ironclad", "Battleship"],
  warplane: ["Scout balloon", "Airship", "Propeller fighter", "Jet fighter"],
  warmachine: ["Siege engine", "Field cannon", "Steam tank", "Battle tank"],
};

