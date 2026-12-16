import { Ground, SEA_LEVEL } from "./constants";

/** Map height/moisture/temperature to a ground material. Pure function — rules live here. */
export function classify(h: number, m: number, t: number): Ground {
  if (h < SEA_LEVEL) {
    const d = SEA_LEVEL - h;
    if (t < 0.1 && d < 0.06) return Ground.Ice;
    if (d > 0.16) return Ground.Deep;
    if (d > 0.05) return Ground.Ocean;
    return Ground.Shallow;
  }
  const e = h - SEA_LEVEL; // elevation above sea
  if (h > 0.86) return Ground.Peak;
  if (h > 0.76) return t < 0.25 ? Ground.Peak : Ground.Mountain;
  if (h > 0.68) return Ground.Hills;
  if (e < 0.014) return t < 0.18 ? Ground.Tundra : Ground.Sand;
  if (t < 0.16) return m > 0.45 ? Ground.Snow : Ground.Tundra;
  if (t < 0.32) return Ground.Taiga;
  if (t > 0.72) {
    if (m < 0.3) return Ground.Desert;
    if (m < 0.5) return Ground.Savanna;
    return Ground.Jungle;
  }
  if (m < 0.22) return Ground.Savanna;
  if (m > 0.74) return Ground.Swamp;
  if (t < 0.45 && m > 0.42) return Ground.Autumn;
  return Ground.Grass;
}
