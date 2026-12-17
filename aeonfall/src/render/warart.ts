/**
 * Warships, aircraft and war machines, drawn from small top-down 3D models.
 *
 * Each model is a stack of shapes (hull, decks, turrets, wings, tracks…) with a material. They
 * are rasterised at any of 16 headings with 3×3 supersampling at two image pixels per world
 * pixel, lit from the upper left (rounded hulls, domes and barrels catch the light; steel has a
 * glint), textured (deck planks, steel panels, track treads, sail cloth), outlined and given a
 * drop shadow. Country colours go on sails, flags, roundels and stripes. The look follows the
 * owner's era (sim/civ/military.ts): galleys to battleships, balloons to jets, siege engines to
 * battle tanks. Pure (no DOM): returns ABGR pixels for the renderer to bake.
 */

export type UnitKind = 0 | 1 | 2; // warship, warplane, war machine

/** Image pixels per world (logical) pixel. */
export const WAR_SCALE = 3;
const SS = 2; // supersamples per image pixel per axis

type RGB = readonly [number, number, number];
const enum Mat {
  Flat,
  Round, // rounded across the model's width (hulls, fuselages)
  Dome, // rounded both ways (turrets, envelopes, domes)
  Barrel, // rounded across a segment (guns, masts, oars)
  Wood, // deck planking
  Steel, // panelled steel deck, with a glint
  Glass,
  Sail,
  Tread, // moving track links
}

interface Prim {
  /** 0 polygon, 1 ellipse, 2 thick segment. */
  t: 0 | 1 | 2;
  pts?: number[];
  cx?: number;
  cy?: number;
  rx?: number;
  ry?: number;
  x0?: number;
  y0?: number;
  x1?: number;
  y1?: number;
  r?: number;
  col: RGB;
  mat: Mat;
  /** For Round: the centreline (y) and half-width it is rounded over. */
  my?: number;
  half?: number;
  /** Draw only where this earlier shape is (bands painted on an envelope), lit like it. */
  clip?: number;
}

export interface UnitModel {
  prims: Prim[];
  /** Furthest extent from the centre (world px). */
  reach: number;
  /** Shadow: "drop" under the hull, "air" a separate ground shadow, "none". */
  shadow: "drop" | "air" | "none";
  /** Where the main gun's muzzle is (world px, model space: x forward). */
  muzzle: [number, number];
  /** Funnels that smoke (model space). */
  funnels: [number, number][];
  /** Engine exhausts / propeller hubs (model space). */
  engines: [number, number][];
  /** Stern (wake start) and length (for the wake), ships only. */
  length: number;
  /** Height above the ground for aircraft (world px). */
  altitude: number;
  /** Jet (afterburner) or propeller. */
  jet: boolean;
  prop: boolean;
}

// ---------------------------------------------------------------- shape helpers

const rgb = (hex: number): RGB => [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255];
const poly = (pts: number[], col: RGB, mat: Mat, extra: Partial<Prim> = {}): Prim => ({ t: 0, pts, col, mat, ...extra });
const ell = (cx: number, cy: number, rx: number, ry: number, col: RGB, mat: Mat, extra: Partial<Prim> = {}): Prim => ({ t: 1, cx, cy, rx, ry, col, mat, ...extra });
const seg = (x0: number, y0: number, x1: number, y1: number, r: number, col: RGB, mat: Mat = Mat.Barrel): Prim => ({ t: 2, x0, y0, x1, y1, r, col, mat });
const rect = (x0: number, y0: number, x1: number, y1: number, col: RGB, mat: Mat, extra: Partial<Prim> = {}): Prim =>
  poly([x0, y0, x1, y0, x1, y1, x0, y1], col, mat, extra);
/** Mirror a half outline (y ≤ 0, bow to stern) into a closed symmetric polygon. */
function sym(half: number[]): number[] {
  const out = half.slice();
  for (let k = half.length - 2; k >= 0; k -= 2) out.push(half[k], -half[k + 1]);
  return out;
}
/** A ship's hull: square-ish stern, straight sides, a curved bow to a point. */
function hullPts(L: number, W: number, bow: number, stern = 1): number[] {
  const h = W / 2;
  const half: number[] = [L / 2, 0];
  for (let k = 1; k <= 6; k++) {
    const u = k / 6;
    half.push(L / 2 - bow * u * u, -h * Math.sin((u * Math.PI) / 2));
  }
  half.push(-L / 2 + stern, -h, -L / 2, -h * 0.7);
  return sym(half);
}
function roundel(cx: number, cy: number, r: number, team: RGB): Prim[] {
  return [ell(cx, cy, r, r, team, Mat.Flat), ell(cx, cy, r * 0.62, r * 0.62, WHITE, Mat.Flat), ell(cx, cy, r * 0.28, r * 0.28, team, Mat.Flat)];
}

const WHITE = rgb(0xf2efe6);
const DARK = rgb(0x24242a);

// ---------------------------------------------------------------- models

export function unitModel(kind: UnitKind, era: number, frame: number, team: RGB): UnitModel {
  const base: UnitModel = { prims: [], reach: 10, shadow: "drop", muzzle: [0, 0], funnels: [], engines: [], length: 0, altitude: 0, jet: false, prop: false };
  const P = base.prims;
  if (kind === 0) {
    base.shadow = "none";
    if (era === 0) {
      // War galley: a long oared hull with a bronze ram and one square sail in the country's colours.
      const L = 18;
      base.length = L;
      base.reach = 13;
      const sweep = frame ? 1.3 : -0.9;
      for (let k = 0; k < 7; k++) {
        const x = -5.5 + k * 1.6;
        P.push(seg(x, -2, x - sweep, -5.4, 0.26, rgb(0x8a6236)), seg(x, 2, x - sweep, 5.4, 0.26, rgb(0x8a6236)));
      }
      P.push(poly(hullPts(L, 4.8, 5), rgb(0x5e3a20), Mat.Round, { my: 0, half: 2.4 }));
      P.push(poly(hullPts(L - 2.4, 3.2, 4), rgb(0xa8763f), Mat.Wood));
      P.push(poly([L / 2 + 1.6, 0, L / 2 - 0.6, -0.8, L / 2 - 0.6, 0.8], rgb(0xc08a3a), Mat.Steel));
      P.push(rect(-L / 2 + 0.2, -1.9, -L / 2 + 3, 1.9, rgb(0x6e4526), Mat.Round, { my: 0, half: 1.9 }));
      P.push(ell(1, 0, 0.55, 0.55, rgb(0x5a3a1e), Mat.Dome));
      // Sail: billowing forward, striped in the country's colour.
      const sail = [2.4, -4.4, 3.2, -2, 3.5, 0, 3.2, 2, 2.4, 4.4, 1.6, 4.4, 2.2, 0, 1.6, -4.4];
      P.push(poly(sail, team, Mat.Sail));
      P.push(poly([2.9, -1, 3.45, -0.6, 3.45, 0.6, 2.9, 1, 2.6, 0], WHITE, Mat.Sail, { clip: P.length - 1 }));
      base.muzzle = [L / 2, 0];
    } else if (era === 1) {
      // Ship of the line: a tall dark hull with an ochre gun deck, three masts of white canvas.
      const L = 24;
      base.length = L;
      base.reach = 17;
      P.push(poly(hullPts(L, 7, 6, 1.4), rgb(0x3e2616), Mat.Round, { my: 0, half: 3.5 }));
      P.push(poly(hullPts(L - 1, 6.2, 5.6, 1.2), rgb(0xc89a46), Mat.Round, { my: 0, half: 3.1 }));
      P.push(poly(hullPts(L - 2.4, 5, 4.6, 1), rgb(0xa27142), Mat.Wood));
      for (let k = 0; k < 8; k++) {
        const x = -8 + k * 2.1;
        P.push(rect(x, -3.15, x + 0.7, -2.6, DARK, Mat.Flat), rect(x, 2.6, x + 0.7, 3.15, DARK, Mat.Flat));
      }
      P.push(seg(L / 2 - 1, 0, L / 2 + 4, 0, 0.3, rgb(0x5a3a1e)));
      P.push(rect(-L / 2 + 0.3, -2.8, -L / 2 + 4, 2.8, rgb(0x6a4024), Mat.Round, { my: 0, half: 2.8 }));
      for (const [mx, span] of [[6, 5.2], [0, 6.2], [-6, 5.4]] as const) {
        P.push(poly([mx + 0.6, -span, mx + 1.6, -span * 0.5, mx + 1.9, 0, mx + 1.6, span * 0.5, mx + 0.6, span, mx - 0.4, span, mx + 0.4, 0, mx - 0.4, -span], rgb(0xefe7d2), Mat.Sail));
        P.push(ell(mx, 0, 0.5, 0.5, rgb(0x4a2e18), Mat.Dome));
      }
      P.push(poly([-L / 2 - 0.2, -0.3, -L / 2 - 3.4, -1.1, -L / 2 - 3, 0.3, -L / 2 - 3.4, 1.1, -L / 2 - 0.2, 0.3], team, Mat.Sail));
      base.muzzle = [0, 3.2];
    } else if (era === 2) {
      // Ironclad: a low iron hull, a sloped casemate, black funnels banded in the country's colour.
      const L = 24;
      base.length = L;
      base.reach = 15;
      P.push(poly(hullPts(L, 6.6, 6, 1.2), rgb(0x30353a), Mat.Round, { my: 0, half: 3.3 }));
      P.push(poly(hullPts(L - 1.6, 5.4, 5.2, 1), rgb(0x5c6064), Mat.Steel));
      P.push(poly([L / 2 + 1.2, 0, L / 2 - 1, -0.9, L / 2 - 1, 0.9], rgb(0x272b2f), Mat.Steel));
      P.push(poly([6, -1.6, 4.6, -2.7, -6, -2.7, -7, -1.6, -7, 1.6, -6, 2.7, 4.6, 2.7, 6, 1.6], rgb(0x2b2f33), Mat.Round, { my: 0, half: 2.7 }));
      for (let k = 0; k < 5; k++) {
        const x = -5 + k * 2.4;
        P.push(rect(x, -2.75, x + 0.8, -2.35, rgb(0x0e0f12), Mat.Flat), rect(x, 2.35, x + 0.8, 2.75, rgb(0x0e0f12), Mat.Flat));
      }
      P.push(ell(8.2, 0, 1.6, 1.6, rgb(0x3e4348), Mat.Dome));
      P.push(seg(8.2, -0.4, 12, -0.4, 0.32, rgb(0x1e2124)), seg(8.2, 0.4, 12, 0.4, 0.32, rgb(0x1e2124)));
      for (const fx of [1.4, -2.4]) P.push(ell(fx, 0, 1.15, 1.15, team, Mat.Dome), ell(fx, 0, 0.75, 0.75, rgb(0x121214), Mat.Flat));
      P.push(seg(-8.6, 0, -L / 2 - 0.6, 0, 0.2, rgb(0x6a6a6a)));
      P.push(rect(-L / 2 - 0.6, -0.1, -L / 2 - 2.8, 1.4, team, Mat.Sail));
      base.funnels = [[1.4, 0], [-2.4, 0]];
      base.muzzle = [12, 0];
    } else {
      // Battleship: a long grey hull, three twin-gun turrets, a stepped superstructure, a roundel aft.
      const L = 34;
      base.length = L;
      base.reach = 21;
      const hull = rgb(0x606a72);
      const deck = rgb(0x8c949a);
      const turret = rgb(0x8a959e);
      const gun = rgb(0x23272c);
      P.push(poly(hullPts(L, 7.4, 9, 1.6), hull, Mat.Round, { my: 0, half: 3.7 }));
      P.push(poly(hullPts(L - 1.4, 6.4, 8.4, 1.4), deck, Mat.Steel));
      P.push(poly(hullPts(L - 5, 4.6, 6, 1.2).map((v, k) => (k % 2 ? v : v + 2.4)), rgb(0xa98d68), Mat.Wood)); // teak foredeck
      P.push(rect(-6.2, -2.5, 4.4, 2.5, rgb(0x99a2a8), Mat.Round, { my: 0, half: 2.5 }));
      P.push(rect(-4.4, -1.8, 3.4, 1.8, rgb(0xb0b8bd), Mat.Round, { my: 0, half: 1.8 }));
      P.push(rect(1.2, -1.2, 3.2, 1.2, rgb(0xc6cdd1), Mat.Round, { my: 0, half: 1.2 }));
      P.push(rect(1.9, -0.9, 2.7, 0.9, rgb(0x2a3a4a), Mat.Glass));
      P.push(ell(-1.4, 0, 1.5, 1.15, rgb(0x3a3d40), Mat.Dome), ell(-1.4, 0, 1, 0.7, rgb(0x141416), Mat.Flat));
      for (const by of [-3.1, 3.1]) P.push(rect(-4.2, by - 0.45, -1.8, by + 0.45, rgb(0xe8e2d0), Mat.Round, { my: by, half: 0.45 }));
      for (const [tx, dir] of [[11.5, 1], [7.4, 1], [-10, -1]] as const) {
        P.push(seg(tx, -0.55, tx + dir * 6.6, -0.55, 0.38, gun), seg(tx, 0.55, tx + dir * 6.6, 0.55, 0.38, gun));
        P.push(poly([tx + dir * 2.2, -1.1, tx + dir * 1.6, -1.9, tx - dir * 2, -1.9, tx - dir * 2.3, 0, tx - dir * 2, 1.9, tx + dir * 1.6, 1.9, tx + dir * 2.2, 1.1], turret, Mat.Dome, { my: 0, half: 1.9 }));
        P.push(ell(tx - dir * 0.6, 0, 1.2, 1.2, turret, Mat.Dome));
      }
      for (const [sx, sy] of [[-6.4, -2.6], [-6.4, 2.6], [5.2, -2.4], [5.2, 2.4]] as const) P.push(ell(sx, sy, 0.6, 0.6, turret, Mat.Dome), seg(sx, sy, sx + 1.6, sy, 0.16, gun));
      P.push(...roundel(-14, 0, 1.4, team));
      base.funnels = [[-1.4, 0]];
      base.muzzle = [18, 0];
    }
    return base;
  }
  if (kind === 1) {
    base.shadow = "air";
    if (era === 0) {
      // Scout balloon: a striped silk sphere over a wicker basket.
      base.reach = 6;
      base.altitude = 9;
      P.push(ell(0, 0, 3.4, 3.4, rgb(0xe8dcc0), Mat.Dome));
      for (let k = 0; k < 4; k++) {
        const a = (k * Math.PI) / 2;
        P.push(poly([0, 0, Math.cos(a - 0.3) * 3.6, Math.sin(a - 0.3) * 3.6, Math.cos(a + 0.3) * 3.6, Math.sin(a + 0.3) * 3.6], team, Mat.Dome, { clip: 0 }));
      }
      P.push(ell(0, 0, 0.7, 0.7, rgb(0x8a6236), Mat.Flat, { clip: 0 }));
    } else if (era === 1) {
      // Airship: a silver cigar with a coloured band, tail fins and a gondola with lit windows.
      base.reach = 13;
      base.altitude = 11;
      base.prop = true;
      P.push(poly([-10.8, -0.3, -12.6, -4.6, -10.4, -4.6, -8, -0.3], team, Mat.Flat), poly([-10.8, 0.3, -12.6, 4.6, -10.4, 4.6, -8, 0.3], team, Mat.Flat));
      P.push(ell(0, 0, 11, 3.3, rgb(0xc2c7cc), Mat.Dome));
      P.push(rect(3.4, -4, 5, 4, team, Mat.Dome, { clip: P.length - 1 }));
      P.push(rect(-6, -4, -5.2, 4, rgb(0x8a9096), Mat.Dome, { clip: P.length - 2 }));
      P.push(rect(-2.2, -0.75, 3.2, 0.75, rgb(0x4a4a52), Mat.Round, { my: 0, half: 0.75 }));
      for (let k = 0; k < 4; k++) P.push(rect(-1.6 + k * 1.3, -0.25, -1.1 + k * 1.3, 0.25, rgb(0xffd870), Mat.Flat));
      for (const ey of [-3.9, 3.9]) P.push(ell(-3.5, ey, 1.1, 0.55, rgb(0x5a5f66), Mat.Dome));
      base.engines = [[-4.6, -3.9], [-4.6, 3.9]];
    } else if (era === 2) {
      // Propeller fighter: olive drab, roundels on the wings, a bubble canopy, a spinner in the country's colour.
      base.reach = 9;
      base.altitude = 13;
      base.prop = true;
      const skin = rgb(0x5b6b3c);
      P.push(poly([-4.4, -0.5, -5.2, -3.4, -6.2, -3.4, -6, -0.5, -6, 0.5, -6.2, 3.4, -5.2, 3.4, -4.4, 0.5], skin, Mat.Steel));
      P.push(poly([2, -1, 1.4, -6.8, 0.4, -7.4, -0.6, -7.2, -1.2, -1, -1.2, 1, -0.6, 7.2, 0.4, 7.4, 1.4, 6.8, 2, 1], skin, Mat.Steel));
      P.push(poly([5.6, 0, 5, -1.1, 0, -1.25, -5.6, -0.55, -6.3, 0, -5.6, 0.55, 0, 1.25, 5, 1.1], rgb(0x66764a), Mat.Round, { my: 0, half: 1.25 }));
      P.push(ell(1.3, 0, 1.3, 0.62, rgb(0x2c4a66), Mat.Glass));
      P.push(seg(-4.6, 0, -6.4, 0, 0.22, rgb(0x46542e)));
      P.push(...roundel(0.4, -4.6, 1.05, team), ...roundel(0.4, 4.6, 1.05, team));
      P.push(ell(5.7, 0, 0.55, 0.55, team, Mat.Dome));
      base.engines = [[6.1, 0]];
    } else {
      // Jet fighter: swept wings, twin fins, a long pointed nose, afterburners.
      base.reach = 10;
      base.altitude = 16;
      base.jet = true;
      const skin = rgb(0x9aa3ab);
      P.push(poly([1.8, -1.1, -3.6, -6.8, -5.2, -6.8, -4, -1.1, -4, 1.1, -5.2, 6.8, -3.6, 6.8, 1.8, 1.1], skin, Mat.Steel));
      P.push(poly([-4.6, -0.9, -6.9, -3.6, -7.6, -3.6, -7, -0.9, -7, 0.9, -7.6, 3.6, -6.9, 3.6, -4.6, 0.9], skin, Mat.Steel));
      P.push(poly([8.4, 0, 6.6, -0.6, 3, -1.1, -6.8, -1.2, -7.4, -0.9, -7.4, 0.9, -6.8, 1.2, 3, 1.1, 6.6, 0.6], rgb(0xaab3ba), Mat.Round, { my: 0, half: 1.2 }));
      P.push(poly([8.4, 0, 7.2, -0.42, 7.2, 0.42], rgb(0x2e3236), Mat.Steel));
      P.push(ell(4.2, 0, 1.7, 0.55, rgb(0x2a4a5e), Mat.Glass));
      P.push(rect(0.6, -1.45, 2.4, -1, rgb(0x3a3f44), Mat.Flat), rect(0.6, 1, 2.4, 1.45, rgb(0x3a3f44), Mat.Flat));
      P.push(seg(-4.4, -1, -7, -1.2, 0.2, rgb(0x6c757c)), seg(-4.4, 1, -7, 1.2, 0.2, rgb(0x6c757c)));
      P.push(ell(-7.4, -0.55, 0.5, 0.5, rgb(0x1a1b1e), Mat.Flat), ell(-7.4, 0.55, 0.5, 0.5, rgb(0x1a1b1e), Mat.Flat));
      P.push(...roundel(-2.8, -4.2, 0.95, team), ...roundel(-2.8, 4.2, 0.95, team));
      base.engines = [[-7.8, -0.55], [-7.8, 0.55]];
    }
    return base;
  }
  // War machines.
  if (era === 0) {
    // Siege engine: a wheeled timber frame with a throwing arm and a stone counterweight.
    base.reach = 7;
    const wood = rgb(0x7a5230);
    for (const [wx, wy] of [[2.2, -2.9], [2.2, 2.9], [-2.2, -2.9], [-2.2, 2.9]] as const) P.push(rect(wx - 1, wy - 0.45, wx + 1, wy + 0.45, rgb(0x3e2a18), Mat.Tread));
    P.push(rect(-3.2, -2.4, 3.2, -1.6, wood, Mat.Wood), rect(-3.2, 1.6, 3.2, 2.4, wood, Mat.Wood));
    for (const bx of [-2.6, 0, 2.6]) P.push(rect(bx - 0.4, -2.4, bx + 0.4, 2.4, rgb(0x8a6238), Mat.Wood));
    P.push(seg(-2.4, 0, 4.4, 0, 0.42, rgb(0xa47848)));
    P.push(ell(4.6, 0, 0.8, 0.8, rgb(0x5a3e24), Mat.Dome));
    P.push(rect(-3.4, -1.2, -1.6, 1.2, rgb(0x8a8a86), Mat.Dome, { my: 0, half: 1.2 }));
    P.push(poly([-3.2, -2.4, -5, -3.1, -4.6, -2.4], team, Mat.Sail));
    base.muzzle = [4.6, 0];
  } else if (era === 1) {
    // Field cannon: a long iron barrel on a two-wheeled carriage, its trail on the ground behind.
    base.reach = 7;
    P.push(poly([-0.8, -1.1, -5.4, -0.5, -5.4, 0.5, -0.8, 1.1], rgb(0x6a4a2c), Mat.Wood));
    P.push(rect(-1.7, -2.6, 0.7, -1.9, rgb(0x4a321c), Mat.Tread), rect(-1.7, 1.9, 0.7, 2.6, rgb(0x4a321c), Mat.Tread));
    P.push(seg(-0.5, -1.9, -0.5, 1.9, 0.25, rgb(0x2e2e30)));
    P.push(seg(-2.2, 0, 5.2, 0, 0.62, rgb(0x2f3236)));
    P.push(ell(5.2, 0, 0.72, 0.72, rgb(0x3a3d42), Mat.Dome), ell(-2.2, 0, 0.8, 0.8, rgb(0x3a3d42), Mat.Dome));
    P.push(rect(-5.6, -1.4, -4.4, -0.6, team, Mat.Sail));
    base.muzzle = [5.8, 0];
  } else if (era === 2) {
    // Steam tank: a riveted rhomboid hull on full-length tracks, side guns and a smoking stack.
    base.reach = 8;
    const hull = rgb(0x6b6a44);
    P.push(rect(-5.6, -4.3, 5.6, -3, rgb(0x2e2b26), Mat.Tread), rect(-5.6, 3, 5.6, 4.3, rgb(0x2e2b26), Mat.Tread));
    P.push(seg(0.4, -3.3, 0.4, -5.6, 0.32, rgb(0x2a2a2c)), seg(0.4, 3.3, 0.4, 5.6, 0.32, rgb(0x2a2a2c)));
    P.push(ell(0.4, -3.4, 0.9, 0.9, hull, Mat.Dome), ell(0.4, 3.4, 0.9, 0.9, hull, Mat.Dome));
    P.push(poly([5.2, -2, 4, -3.1, -5, -3.1, -5.4, -2, -5.4, 2, -5, 3.1, 4, 3.1, 5.2, 2], hull, Mat.Round, { my: 0, half: 3.1 }));
    P.push(rect(-3.2, -1.6, 2.4, 1.6, rgb(0x7a7950), Mat.Steel));
    P.push(seg(2.4, 0, 6.2, 0, 0.45, rgb(0x2f3133)));
    P.push(ell(-2.6, 0, 0.85, 0.85, rgb(0x1e1e20), Mat.Dome), ell(1, 0, 0.7, 0.7, rgb(0x8a8960), Mat.Dome));
    P.push(rect(-5.2, -0.5, -4.2, 0.5, team, Mat.Flat));
    base.funnels = [[-2.6, 0]];
    base.muzzle = [6.4, 0];
  } else {
    // Battle tank: a low sloped hull, wide tracks, a faceted turret with a long gun.
    base.reach = 11;
    const hull = rgb(0x6c7350);
    const top = rgb(0x7c845c);
    P.push(rect(-6, -4.4, 6, -3, rgb(0x262624), Mat.Tread), rect(-6, 3, 6, 4.4, rgb(0x262624), Mat.Tread));
    P.push(poly([6.2, -2.2, 5, -3.2, -5.8, -3.2, -6.2, -2.6, -6.2, 2.6, -5.8, 3.2, 5, 3.2, 6.2, 2.2], hull, Mat.Round, { my: 0, half: 3.2 }));
    P.push(rect(-5.8, -2.8, -4, 2.8, rgb(0x5a6044), Mat.Steel));
    P.push(seg(2.4, 0, 10.4, 0, 0.42, rgb(0x4e5440)));
    P.push(ell(6.8, 0, 0.62, 0.62, rgb(0x5a6048), Mat.Dome), rect(10, -0.62, 10.9, 0.62, rgb(0x3a3e32), Mat.Steel));
    P.push(poly([3, -1.4, 1, -2.5, -2.8, -2.6, -3.6, -1.5, -3.6, 1.5, -2.8, 2.6, 1, 2.5, 3, 1.4], top, Mat.Round, { my: 0, half: 2.6 }));
    P.push(ell(-1.4, -1.1, 0.8, 0.8, rgb(0x8a9268), Mat.Dome), ell(-1.4, 1.2, 0.5, 0.5, rgb(0x5a6044), Mat.Dome));
    P.push(rect(-3.6, -0.6, -2.8, 0.6, team, Mat.Flat));
    base.muzzle = [11, 0];
  }
  return base;
}

// ---------------------------------------------------------------- rasteriser

const LX = -0.45;
const LY = -0.55;
const LZ = 0.7;
const LN = Math.hypot(LX, LY, LZ);

function inside(p: Prim, x: number, y: number): boolean {
  if (p.t === 1) {
    const u = (x - p.cx!) / p.rx!;
    const v = (y - p.cy!) / p.ry!;
    return u * u + v * v <= 1;
  }
  if (p.t === 2) {
    const dx = p.x1! - p.x0!;
    const dy = p.y1! - p.y0!;
    const l2 = dx * dx + dy * dy || 1e-9;
    const t = Math.max(0, Math.min(1, ((x - p.x0!) * dx + (y - p.y0!) * dy) / l2));
    const ex = x - (p.x0! + dx * t);
    const ey = y - (p.y0! + dy * t);
    return ex * ex + ey * ey <= p.r! * p.r!;
  }
  const pts = p.pts!;
  let c = false;
  for (let i = 0, j = pts.length - 2; i < pts.length; j = i, i += 2) {
    const yi = pts[i + 1];
    const yj = pts[j + 1];
    if (yi > y !== yj > y && x < ((pts[j] - pts[i]) * (y - yi)) / (yj - yi) + pts[i]) c = !c;
  }
  return c;
}

/** Model-space bounding box [x0, y0, x1, y1] of a shape. */
function bbox(p: Prim): [number, number, number, number] {
  if (p.t === 1) return [p.cx! - p.rx!, p.cy! - p.ry!, p.cx! + p.rx!, p.cy! + p.ry!];
  if (p.t === 2) return [Math.min(p.x0!, p.x1!) - p.r!, Math.min(p.y0!, p.y1!) - p.r!, Math.max(p.x0!, p.x1!) + p.r!, Math.max(p.y0!, p.y1!) + p.r!];
  const b: [number, number, number, number] = [1e9, 1e9, -1e9, -1e9];
  const pts = p.pts!;
  for (let i = 0; i < pts.length; i += 2) {
    b[0] = Math.min(b[0], pts[i]);
    b[1] = Math.min(b[1], pts[i + 1]);
    b[2] = Math.max(b[2], pts[i]);
    b[3] = Math.max(b[3], pts[i + 1]);
  }
  return b;
}

/** Surface normal of a shape at a model point (model space, z up). */
function normal(p: Prim, x: number, y: number): [number, number, number] {
  switch (p.mat) {
    case Mat.Round: {
      const v = Math.max(-0.92, Math.min(0.92, (y - (p.my ?? 0)) / (p.half ?? 1)));
      return [0, v, Math.sqrt(1 - v * v)];
    }
    case Mat.Dome: {
      if (p.t === 1) {
        const u = (x - p.cx!) / p.rx!;
        const v = (y - p.cy!) / p.ry!;
        const r2 = Math.min(0.9, u * u + v * v);
        return [u * 0.95, v * 0.95, Math.sqrt(1 - r2)];
      }
      const v = Math.max(-0.9, Math.min(0.9, (y - (p.my ?? 0)) / (p.half ?? 1)));
      return [0, v, Math.sqrt(1 - v * v)];
    }
    case Mat.Barrel: {
      if (p.t !== 2) return [0, 0, 1];
      const dx = p.x1! - p.x0!;
      const dy = p.y1! - p.y0!;
      const l = Math.hypot(dx, dy) || 1;
      const nx = -dy / l;
      const ny = dx / l;
      const v = Math.max(-0.95, Math.min(0.95, ((x - p.x0!) * nx + (y - p.y0!) * ny) / p.r!));
      return [nx * v, ny * v, Math.sqrt(1 - v * v)];
    }
    default:
      return [0, 0, 1];
  }
}

const hash = (a: number, b: number) => {
  let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 0x632be5ab, 0xc2b2ae35);
  h ^= h >>> 13;
  return ((Math.imul(h, 0x27d4eb2f) >>> 0) % 1000) / 1000;
};

/** Lit colour of shape `k` at a model point, for heading (cos, sin) and animation frame. */
function shade(prims: Prim[], k: number, x: number, y: number, c: number, s: number, frame: number): [number, number, number] {
  const p = prims[k];
  const lp = p.clip !== undefined ? prims[p.clip] : p;
  const [nx, ny, nz] = normal(lp, x, y);
  // Model to screen: rotate the normal by the heading.
  const sx = nx * c - ny * s;
  const sy = nx * s + ny * c;
  const d = Math.max(0, (sx * LX + sy * LY + nz * LZ) / LN);
  let b = 0.42 + 0.78 * d;
  let spec = 0;
  switch (p.mat) {
    case Mat.Wood: {
      const plank = Math.floor((y + 50) / 0.9);
      b *= 0.9 + 0.16 * hash(plank, Math.floor((x + 50) / 6 + plank * 0.37));
      if ((y + 50) % 0.9 < 0.12) b *= 0.72;
      break;
    }
    case Mat.Steel:
      if ((x + 50) % 3.2 < 0.16 || (y + 50) % 2.6 < 0.12) b *= 0.86;
      spec = Math.pow(d, 18) * 0.5;
      break;
    case Mat.Round:
    case Mat.Dome:
    case Mat.Barrel:
      spec = Math.pow(d, 22) * 0.45;
      break;
    case Mat.Glass:
      spec = Math.pow(d, 6) * 0.8;
      b *= 0.9;
      break;
    case Mat.Sail:
      b *= 0.9 + 0.1 * Math.sin(y * 2.4);
      break;
    case Mat.Tread:
      b *= (Math.floor((x + 50 + frame * 0.45) / 0.9) & 1) ? 0.62 : 1;
      break;
  }
  return [Math.min(255, p.col[0] * b + 255 * spec), Math.min(255, p.col[1] * b + 255 * spec), Math.min(255, p.col[2] * b + 255 * spec)];
}

export interface UnitArt {
  w: number;
  h: number;
  /** ABGR pixels, w × h. */
  px: Uint32Array;
  /** Ground shadow (aircraft), same size. */
  shadow: Uint32Array | null;
}

/** Rasterise a model at a heading (radians, 0 = east, clockwise on screen). */
export function rasterUnit(m: UnitModel, heading: number, frame: number): UnitArt {
  const boxes = m.prims.map(bbox);
  const R = Math.ceil(m.reach) + 2;
  const w = R * 2 * WAR_SCALE;
  const h = w;
  const n = w * h;
  const c = Math.cos(heading);
  const s = Math.sin(heading);
  const prims = m.prims;
  const cr = new Float32Array(n);
  const cg = new Float32Array(n);
  const cb = new Float32Array(n);
  const al = new Float32Array(n);
  const inv = 1 / (SS * SS);
  for (let py = 0; py < h; py++) {
    for (let px = 0; px < w; px++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          // Screen point (world px, centred), then back into model space.
          const X = (px + (sx + 0.5) / SS) / WAR_SCALE - R;
          const Y = (py + (sy + 0.5) / SS) / WAR_SCALE - R;
          const mx = X * c + Y * s;
          const my = -X * s + Y * c;
          for (let k = prims.length - 1; k >= 0; k--) {
            const bx = boxes[k];
            if (mx < bx[0] || mx > bx[2] || my < bx[1] || my > bx[3]) continue;
            const p = prims[k];
            if (!inside(p, mx, my) || (p.clip !== undefined && !inside(prims[p.clip], mx, my))) continue;
            const col = shade(prims, k, mx, my, c, s, frame);
            r += col[0];
            g += col[1];
            b += col[2];
            a++;
            break;
          }
        }
      }
      const i = py * w + px;
      if (a) {
        cr[i] = r / a;
        cg[i] = g / a;
        cb[i] = b / a;
      }
      al[i] = a * inv;
    }
  }
  const out = new Uint32Array(n);
  // Drop shadow down and to the right (land machines; ships sit low in the water).
  const sh = m.shadow === "drop" ? Math.round(1.2 * WAR_SCALE) : m.shadow === "none" ? 1 : 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      let a = al[i];
      let r = cr[i], g = cg[i], b = cb[i];
      // Outline: a dark rim just outside the silhouette.
      if (a < 0.5) {
        let edge = 0;
        if (x > 0) edge = Math.max(edge, al[i - 1]);
        if (x < w - 1) edge = Math.max(edge, al[i + 1]);
        if (y > 0) edge = Math.max(edge, al[i - w]);
        if (y < h - 1) edge = Math.max(edge, al[i + w]);
        if (edge > 0.55) {
          const o = (edge - a) * 0.85;
          r = r * a + 22 * o;
          g = g * a + 18 * o;
          b = b * a + 28 * o;
          const na = a + o * (1 - a);
          if (na > 0) {
            r /= na;
            g /= na;
            b /= na;
          }
          a = na;
        }
      }
      if (sh && a < 0.98) {
        const sx = x - sh;
        const sy = y - sh;
        const sa = sx >= 0 && sy >= 0 ? al[sy * w + sx] * (m.shadow === "none" ? 0.25 : 0.38) : 0;
        if (sa > 0) {
          const na = a + sa * (1 - a);
          r = (r * a + 8 * sa * (1 - a)) / na;
          g = (g * a + 10 * sa * (1 - a)) / na;
          b = (b * a + 18 * sa * (1 - a)) / na;
          a = na;
        }
      }
      if (a <= 0.02) continue;
      out[i] = ((Math.round(a * 255) << 24) | (Math.round(b) << 16) | (Math.round(g) << 8) | Math.round(r)) >>> 0;
    }
  }
  let shadow: Uint32Array | null = null;
  if (m.shadow === "air") {
    shadow = new Uint32Array(n);
    for (let i = 0; i < n; i++) if (al[i] > 0.3) shadow[i] = ((Math.round(al[i] * 0.3 * 255) << 24) | (30 << 16) | (14 << 8) | 10) >>> 0;
  }
  return { w, h, px: out, shadow };
}

/** Heading (radians) of one of 16 compass points. */
export const headingOf = (k: number) => (k / 16) * Math.PI * 2;

/** Rotate a model-space point into world px offsets for a heading. */
export function rotate(x: number, y: number, heading: number): [number, number] {
  const c = Math.cos(heading);
  const s = Math.sin(heading);
  return [x * c - y * s, x * s + y * c];
}

/** Animation frames each kind uses (oars, tracks). */
export function framesOf(kind: UnitKind, era: number): number {
  return (kind === 0 && era === 0) || kind === 2 ? 2 : 1;
}

export const hexRgb = (hex: string): RGB => {
  const v = parseInt(hex.replace("#", "").slice(0, 6), 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
};
