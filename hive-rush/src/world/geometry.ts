/**
 * Tunnel geometry constants. See DESIGN.md "Projection".
 *
 * Cross-section: a regular hexagon, side length R (= circumradius), flat floor and ceiling.
 * Vertex k sits at angle k*60deg; wall w runs from vertex w to vertex w+1. The perimeter
 * parameter u runs 0..6R; wall w covers [wR, (w+1)R).
 *
 * Honeycomb: regular pointy (along depth) hexagons in wall space. 18 columns around the
 * perimeter (3 per wall), cell width W = R/3, circumradius CR = W/sqrt(3), row pitch 1.5 CR,
 * odd rows shifted half a column.
 */
export const R = 1.1;
export const APOTHEM = (R * Math.sqrt(3)) / 2;
export const COLS = 18;
export const CELL_W = R / 3;
export const CR = CELL_W / Math.sqrt(3);
export const ROW = 1.5 * CR;
export const PERIM = 6 * R;

/** hexagon vertices (7 entries, the last repeats the first) */
export const VX = new Float64Array(7);
export const VY = new Float64Array(7);
/** per-wall inward unit normal and unit tangent (direction of increasing u) */
export const NX = new Float64Array(6);
export const NY = new Float64Array(6);
export const TX = new Float64Array(6);
export const TY = new Float64Array(6);

for (let k = 0; k <= 6; k++) {
  const a = ((k % 6) * Math.PI) / 3;
  VX[k] = R * Math.cos(a);
  VY[k] = R * Math.sin(a);
}
for (let w = 0; w < 6; w++) {
  const mx = (VX[w]! + VX[w + 1]!) / 2;
  const my = (VY[w]! + VY[w + 1]!) / 2;
  const ml = Math.hypot(mx, my);
  NX[w] = -mx / ml;
  NY[w] = -my / ml;
  const tx = VX[w + 1]! - VX[w]!;
  const ty = VY[w + 1]! - VY[w]!;
  const tl = Math.hypot(tx, ty);
  TX[w] = tx / tl;
  TY[w] = ty / tl;
}

/** The ceiling wall (inward normal points down). */
export const CEILING_WALL = 1;
export const FLOOR_WALL = 4;

/** Point on the (unscaled) cross-section at perimeter position u, pushed `out` behind the wall. */
export function wallPoint(u: number, out: number, res: { x: number; y: number }): void {
  const uu = ((u % PERIM) + PERIM) % PERIM;
  const w = Math.min(5, Math.floor(uu / R));
  const t = (uu - w * R) / R;
  res.x = VX[w]! + (VX[w + 1]! - VX[w]!) * t - NX[w]! * out;
  res.y = VY[w]! + (VY[w + 1]! - VY[w]!) * t - NY[w]! * out;
}
