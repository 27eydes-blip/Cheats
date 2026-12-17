/**
 * Town occlusion at sprite zooms (pure, no canvas, so it is testable). The town sprite is one
 * layer, so a person or animal whose feet are on a building's footprint would walk across its
 * front: they are not drawn (people have gone indoors). Render-only: the sim is unchanged.
 */

export interface TownSpec {
  id: number;
  /** World px of the city sprite's top-left. */
  ox: number;
  oy: number;
  /** Building footprints in sprite px (see CityArt.footprints). */
  footprints: { x: number; y: number; w: number; h: number }[];
}

/** Is a figure with feet on world px (x, y), `half` px either side, behind a building of the town? */
export function behindBuilding(T: Pick<TownSpec, "ox" | "oy" | "footprints">, x: number, y: number, half: number): boolean {
  const fx = Math.round(x) - T.ox;
  const fy = Math.round(y) - T.oy;
  for (const b of T.footprints) if (fy >= b.y && fy < b.y + b.h && fx + half >= b.x && fx - half < b.x + b.w) return true;
  return false;
}
