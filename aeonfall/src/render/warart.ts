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
  /** A long fiery exhaust and smoke trail behind the engines (the Vorsk Red Air). */
  exhaust?: boolean;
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

/**
 * The model of a unit. `people` (the owner's people id, or -1) picks the national design of a
 * jet fighter: every people flies its own (JET_NAMES).
 */
export function unitModel(kind: UnitKind, era: number, frame: number, team: RGB, people = -1): UnitModel {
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
    } else if (people >= 0 && people < JET_NAMES.length) {
      jetModel(base, people, team);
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

// ---------------------------------------------------------------- national jets

/** Each people's own jet fighter (era 3): name, shape, paint and insignia. Index = people id. */
export const JET_NAMES = [
  "Anvil", // Stonekin: a stubby, armoured straight-wing striker
  "Gull", // Tidewrights: a gull-winged sea jet on floats
  "Leafwing", // Greenfolk: a tailless leaf-shaped wing in forest green
  "Sirocco", // Dunewalkers: a long-winged desert ranger with drop tanks
  "Ember", // Ashborn: forward-swept wings, black with flames
  "Nightblade", // Outer Rim: a sawtooth flying wing, nearly black
  "Heron", // Mirefolk: long glider wings, engines slung beneath
  "Sovereign", // Gildborn: a cream and gold ogival delta
  "Prism", // Lumenari: a crescent wing with glowing strips and three engines
  "Cutlass", // Saltreavers: a dogtooth-winged raider
  "Lotus", // Cloudsworn: a twin-boom wide-wing with petal canards
  "Red Air", // Vorsk: a huge dark double delta with bear jaws and claw marks
  "Skydisc", // Xyl: a wingless silver saucer with a ring of lights
  "Wraith", // Coreborn: a pilotless glider-winged drone with a sensor nose
] as const;

type Emblem = "roundel" | "ring" | "diamond" | "triangle" | "leaf" | "flame" | "cross" | "snow" | "sun";
function emblem(e: Emblem, cx: number, cy: number, r: number, team: RGB): Prim[] {
  switch (e) {
    case "ring":
      return [ell(cx, cy, r, r, WHITE, Mat.Flat), ell(cx, cy, r * 0.7, r * 0.7, team, Mat.Flat), ell(cx, cy, r * 0.3, r * 0.3, WHITE, Mat.Flat)];
    case "diamond":
      return [poly([cx + r, cy, cx, cy - r, cx - r, cy, cx, cy + r], WHITE, Mat.Flat), poly([cx + r * 0.6, cy, cx, cy - r * 0.6, cx - r * 0.6, cy, cx, cy + r * 0.6], team, Mat.Flat)];
    case "triangle":
      return [poly([cx + r, cy, cx - r * 0.8, cy - r, cx - r * 0.8, cy + r], team, Mat.Flat), poly([cx + r * 0.3, cy, cx - r * 0.4, cy - r * 0.35, cx - r * 0.4, cy + r * 0.35], WHITE, Mat.Flat)];
    case "leaf":
      return [ell(cx, cy, r * 1.1, r * 0.6, team, Mat.Flat), seg(cx - r, cy, cx + r, cy, r * 0.12, WHITE, Mat.Flat)];
    case "flame":
      return [poly([cx + r * 1.2, cy, cx - r * 0.2, cy - r * 0.8, cx - r, cy - r * 0.3, cx - r * 0.6, cy, cx - r, cy + r * 0.3, cx - r * 0.2, cy + r * 0.8], team, Mat.Flat), ell(cx - r * 0.2, cy, r * 0.35, r * 0.25, rgb(0xffc040), Mat.Flat)];
    case "cross":
      return [ell(cx, cy, r, r, team, Mat.Flat), seg(cx - r * 0.7, cy - r * 0.7, cx + r * 0.7, cy + r * 0.7, r * 0.16, WHITE, Mat.Flat), seg(cx - r * 0.7, cy + r * 0.7, cx + r * 0.7, cy - r * 0.7, r * 0.16, WHITE, Mat.Flat)];
    case "snow": {
      const out: Prim[] = [ell(cx, cy, r, r, team, Mat.Flat)];
      for (let k = 0; k < 3; k++) {
        const a = (k * Math.PI) / 3;
        const dx = Math.cos(a) * r * 0.78;
        const dy = Math.sin(a) * r * 0.78;
        out.push(seg(cx - dx, cy - dy, cx + dx, cy + dy, r * 0.11, WHITE, Mat.Flat));
      }
      return out;
    }
    case "sun": {
      const out: Prim[] = [];
      for (let k = 0; k < 8; k++) {
        const a = (k * Math.PI) / 4;
        out.push(seg(cx, cy, cx + Math.cos(a) * r, cy + Math.sin(a) * r, r * 0.14, team, Mat.Flat));
      }
      out.push(ell(cx, cy, r * 0.55, r * 0.55, team, Mat.Flat), ell(cx, cy, r * 0.3, r * 0.3, WHITE, Mat.Flat));
      return out;
    }
    default:
      return roundel(cx, cy, r, team);
  }
}

/** A fuselage from nose to tail, rounded across its width. */
function fuselage(nose: number, tail: number, w: number, col: RGB): Prim {
  return poly(sym([nose, 0, nose - 1.6, -w * 0.55, nose - 3.6, -w, tail + 0.6, -w, tail, -w * 0.7]), col, Mat.Round, { my: 0, half: w });
}
/** Both wings (or tailplanes) from one half outline, root first, y ≤ 0. */
const wings = (half: number[], col: RGB, mat: Mat = Mat.Steel, extra: Partial<Prim> = {}) => poly(sym(half), col, mat, extra);
const pair = (f: (y: number) => Prim[]) => [...f(-1), ...f(1)];

/** Grow a model about its centre. */
function scaleModel(m: UnitModel, k: number): void {
  for (const p of m.prims) {
    if (p.pts) p.pts = p.pts.map((v) => v * k);
    for (const f of ["cx", "cy", "rx", "ry", "x0", "y0", "x1", "y1", "r", "my", "half"] as const) if (p[f] !== undefined) p[f] = p[f]! * k;
  }
  m.engines = m.engines.map(([x, y]) => [x * k, y * k]);
}

function jetModel(base: UnitModel, people: number, team: RGB): void {
  const P = base.prims;
  base.altitude = 16;
  base.jet = true;
  const glass = rgb(0x2a4a5e);
  const nozzle = rgb(0x1a1b1e);
  const nozzles = (pts: [number, number][], r = 0.5) => {
    for (const [x, y] of pts) P.push(ell(x, y, r, r, nozzle, Mat.Flat));
    base.engines = pts.map(([x, y]) => [x - 0.4, y] as [number, number]);
  };
  switch (people) {
    case 0: {
      // Anvil: thick straight wings with tip tanks, a stubby armoured body, twin engine pods.
      const skin = rgb(0x7c7670);
      P.push(wings([2.2, -1.2, 1.6, -7, -1.6, -7, -2.4, -1.2], skin));
      P.push(ell(0.2, -7, 1.8, 0.65, rgb(0x5e5954), Mat.Dome), ell(0.2, 7, 1.8, 0.65, rgb(0x5e5954), Mat.Dome));
      P.push(wings([-5, -1, -5.4, -3.8, -6.8, -3.8, -6.8, -1], skin));
      P.push(fuselage(6.6, -6.6, 1.5, rgb(0x8a847c)));
      P.push(...pair((s) => [ell(-4.2, s * 2.1, 2.4, 0.95, rgb(0x55504a), Mat.Dome)]));
      P.push(rect(3.4, -1.5, 4.4, 1.5, rgb(0x4e4a46), Mat.Steel)); // armour band
      P.push(ell(2.4, 0, 1.4, 0.65, glass, Mat.Glass));
      P.push(...emblem("diamond", -0.2, -4.4, 1.05, team), ...emblem("diamond", -0.2, 4.4, 1.05, team));
      nozzles([[-6.6, -2.1], [-6.6, 2.1]], 0.6);
      break;
    }
    case 1: {
      // Gull: cranked gull wings with floats, a boat-hulled body, a T-tail, one dorsal engine.
      const skin = rgb(0xe6ecf0);
      P.push(wings([1.8, -1.1, 1.3, -3.2, 0.7, -7.8, -1.1, -7.8, -1.2, -3.2, -2, -1.1], skin));
      P.push(seg(1.3, -3.2, 0.7, -7.6, 0.28, rgb(0x2c5a8c)), seg(1.3, 3.2, 0.7, 7.6, 0.28, rgb(0x2c5a8c)));
      P.push(ell(-0.2, -5, 2.3, 0.5, rgb(0xc8d0d6), Mat.Dome), ell(-0.2, 5, 2.3, 0.5, rgb(0xc8d0d6), Mat.Dome));
      P.push(fuselage(7.6, -7, 1.3, skin));
      P.push(rect(-7, -1.4, 7.6, -0.5, rgb(0x2c5a8c), Mat.Flat, { clip: P.length - 1 }), rect(-7, 0.5, 7.6, 1.4, rgb(0x2c5a8c), Mat.Flat, { clip: P.length - 1 }));
      P.push(wings([-5.8, -0.6, -6.8, -3.4, -7.6, -3.4, -7.4, -0.6], skin));
      P.push(ell(-3, 0, 2.6, 0.95, rgb(0xb8c2ca), Mat.Dome));
      P.push(ell(3.6, 0, 1.5, 0.55, glass, Mat.Glass));
      P.push(...emblem("ring", -0.2, -2.4, 0.8, team), ...emblem("ring", -0.2, 2.4, 0.8, team));
      nozzles([[-5.6, 0]], 0.6);
      break;
    }
    case 2: {
      // Leafwing: a tailless leaf of a wing with veins, a slim body, one engine.
      const skin = rgb(0x4f7a3a);
      P.push(wings([3.4, -1, 1.6, -4.2, -1, -7, -3.6, -6.4, -4.8, -3.2, -4.8, -1], skin));
      for (const s of [-1, 1]) P.push(seg(0.6, s * 1, -2.6, s * 6, 0.2, rgb(0x2f4f22), Mat.Flat), seg(-0.8, s * 3.4, 1, s * 4.6, 0.16, rgb(0x2f4f22), Mat.Flat), seg(-1.8, s * 5, -3.6, s * 5, 0.16, rgb(0x2f4f22), Mat.Flat));
      P.push(fuselage(6.8, -6.6, 1.1, rgb(0x5e8a44)));
      P.push(ell(3.2, 0, 1.5, 0.5, rgb(0x3a5a4a), Mat.Glass));
      P.push(...emblem("leaf", -1.4, -3.4, 1, team), ...emblem("leaf", -1.4, 3.4, 1, team));
      nozzles([[-6.8, 0]], 0.55);
      break;
    }
    case 3: {
      // Sirocco: long slender swept wings with drop tanks, sand paint with brown stripes.
      const skin = rgb(0xc8a46a);
      P.push(wings([1.6, -1.1, -2.6, -8.6, -3.8, -8.6, -3.4, -1.1], skin));
      P.push(seg(-1.6, -6.2, -2.6, -8.4, 0.35, rgb(0x7a5a32), Mat.Flat), seg(-1.6, 6.2, -2.6, 8.4, 0.35, rgb(0x7a5a32), Mat.Flat));
      P.push(ell(-0.6, -4.2, 1.7, 0.45, rgb(0xe0ccaa), Mat.Dome), ell(-0.6, 4.2, 1.7, 0.45, rgb(0xe0ccaa), Mat.Dome));
      P.push(wings([-5.6, -1, -7.2, -3.6, -8, -3.6, -7.4, -1], skin));
      P.push(fuselage(8.2, -7.4, 1.15, rgb(0xd2b078)));
      P.push(rect(0.4, -1.2, 1.2, 1.2, rgb(0x7a5a32), Mat.Flat, { clip: P.length - 1 }), rect(-3.4, -1.2, -2.6, 1.2, rgb(0x7a5a32), Mat.Flat, { clip: P.length - 1 }));
      P.push(ell(4.2, 0, 1.6, 0.5, glass, Mat.Glass));
      P.push(...emblem("sun", -2.4, -5.8, 1, team), ...emblem("sun", -2.4, 5.8, 1, team));
      nozzles([[-7.6, 0]], 0.55);
      break;
    }
    case 4: {
      // Ember: forward-swept wings and canards, black with flames, twin hot exhausts.
      const skin = rgb(0x2a2426);
      P.push(wings([-0.2, -1.1, 1.9, -7.2, 0.6, -7.4, -3.6, -1.1], skin));
      P.push(wings([0.6, -1.4, 1.5, -4.6, 0.8, -4.8, -1.4, -1.4], rgb(0xe0602a), Mat.Flat, { clip: P.length - 1 }));
      P.push(wings([4.6, -0.9, 3.8, -2.8, 3.1, -2.8, 3.2, -0.9], skin));
      P.push(wings([-5.4, -0.9, -7, -3, -7.6, -3, -7.2, -0.9], skin));
      P.push(fuselage(8.2, -7.2, 1.2, rgb(0x342c2e)));
      P.push(poly([6.4, 0, 3.4, -0.9, -2, -0.5, 3, 0, -2, 0.5, 3.4, 0.9], rgb(0xff8a2a), Mat.Flat, { clip: P.length - 1 }));
      P.push(ell(4.6, 0, 1.5, 0.5, rgb(0x5a2a1a), Mat.Glass));
      P.push(...emblem("flame", -2, -3.6, 0.9, team), ...emblem("flame", -2, 3.6, 0.9, team));
      nozzles([[-7.4, -0.6], [-7.4, 0.6]], 0.5);
      break;
    }
    case 5: {
      // Nightblade: a sawtooth flying wing, almost black, buried engines, no fins at all.
      const skin = rgb(0x1e1e26);
      P.push(poly(sym([7.4, 0, 4, -2.2, -2.8, -9.2, -4.4, -9.2, -3.2, -6.2, -5.6, -4.2, -4.4, -2.2, -6, -0.8]), skin, Mat.Steel));
      P.push(poly(sym([7.4, 0, 4, -2.2, -2.8, -9.2, -3.2, -9, 3.6, -1.9, 6.6, 0]), rgb(0x2e2e3a), Mat.Flat, { clip: 0 }));
      P.push(poly(sym([5.6, 0, 3, -1.2, -3.6, -1.6, -4.4, 0]), rgb(0x26262f), Mat.Round, { my: 0, half: 1.6 }));
      P.push(ell(3.4, 0, 1.4, 0.55, rgb(0x6a5a2a), Mat.Glass));
      P.push(...emblem("triangle", -2.4, -5, 0.8, team), ...emblem("triangle", -2.4, 5, 0.8, team));
      for (const s of [-1, 1]) P.push(rect(-5.2, s * 1.6 - 0.4, -4.4, s * 1.6 + 0.4, nozzle, Mat.Flat));
      base.engines = [[-5.4, -1.6], [-5.4, 1.6]];
      break;
    }
    case 6: {
      // Heron: long straight glider wings, a needle body, a V-tail, engines slung under the wings.
      const skin = rgb(0x6a6a3e);
      P.push(wings([1.1, -0.9, 0.7, -9.6, -0.6, -9.8, -1.1, -0.9], skin));
      for (const s of [-1, 1]) for (const [x, y] of [[0, 4.6], [-0.4, 7.2], [0.2, 8.6]] as const) P.push(ell(x, s * y, 0.6, 0.35, rgb(0x4a5a2c), Mat.Flat));
      P.push(seg(-6.8, 0, -8.4, -3, 0.42, skin, Mat.Steel), seg(-6.8, 0, -8.4, 3, 0.42, skin, Mat.Steel));
      P.push(fuselage(8.8, -8, 0.95, rgb(0x7a7646)));
      P.push(...pair((s) => [ell(-0.6, s * 2.9, 1.8, 0.62, rgb(0x5a5a36), Mat.Dome)]));
      P.push(ell(4.6, 0, 1.6, 0.45, glass, Mat.Glass));
      P.push(...emblem("ring", 0, -6, 0.75, team), ...emblem("ring", 0, 6, 0.75, team));
      nozzles([[-2.4, -2.9], [-2.4, 2.9]], 0.42);
      break;
    }
    case 7: {
      // Sovereign: a cream ogival delta with gold leading edges and canards, one great engine.
      const skin = rgb(0xece2c8);
      const gold = rgb(0xd4a83a);
      P.push(wings([4.2, -1, 0.4, -3.4, -3.4, -6.6, -6, -7, -6.6, -1], skin));
      P.push(seg(4.2, -1, 0.4, -3.4, 0.3, gold, Mat.Steel), seg(0.4, -3.4, -3.4, -6.6, 0.3, gold, Mat.Steel));
      P.push(seg(4.2, 1, 0.4, 3.4, 0.3, gold, Mat.Steel), seg(0.4, 3.4, -3.4, 6.6, 0.3, gold, Mat.Steel));
      P.push(wings([5.4, -0.9, 4.6, -2.6, 4, -2.6, 4.2, -0.9], gold));
      P.push(fuselage(8.8, -7.2, 1.2, rgb(0xf4ecd8)));
      P.push(rect(-7.2, -1.3, -5.6, 1.3, gold, Mat.Flat, { clip: P.length - 1 }));
      P.push(ell(4.4, 0, 1.6, 0.52, rgb(0x6a4a1a), Mat.Glass));
      P.push(...emblem("diamond", -3.2, -3.6, 1, team), ...emblem("diamond", -3.2, 3.6, 1, team));
      P.push(ell(-3.2, -3.6, 0.3, 0.3, gold, Mat.Dome), ell(-3.2, 3.6, 0.3, 0.3, gold, Mat.Dome));
      nozzles([[-7.4, 0]], 0.7);
      break;
    }
    case 8: {
      // Prism: a pearl crescent wing with glowing strips, twin canted fins, three engines.
      const skin = rgb(0xd8dce8);
      const glow = rgb(0x7ae8ff);
      P.push(wings([2.6, -1, -0.8, -5, -2, -8.2, -3, -8.2, -3.4, -5, -4.4, -1], skin));
      P.push(seg(1.4, -2, -1.6, -7.4, 0.22, glow, Mat.Flat), seg(1.4, 2, -1.6, 7.4, 0.22, glow, Mat.Flat));
      P.push(seg(-4, -1.3, -6.4, -2.4, 0.3, rgb(0xb8bccc), Mat.Steel), seg(-4, 1.3, -6.4, 2.4, 0.3, rgb(0xb8bccc), Mat.Steel));
      P.push(fuselage(8.4, -7, 1.25, rgb(0xe4e8f2)));
      P.push(seg(6.4, 0, -5.6, 0, 0.16, glow, Mat.Flat));
      P.push(rect(-6.8, -1.9, -4.4, -1, rgb(0xc8ccd8), Mat.Round, { my: -1.45, half: 0.45 }), rect(-6.8, 1, -4.4, 1.9, rgb(0xc8ccd8), Mat.Round, { my: 1.45, half: 0.45 }));
      P.push(ell(4.4, 0, 2, 0.6, rgb(0x3a7a9a), Mat.Glass));
      P.push(...emblem("diamond", -1.8, -4.2, 0.85, team), ...emblem("diamond", -1.8, 4.2, 0.85, team));
      nozzles([[-7.2, 0], [-6.9, -1.45], [-6.9, 1.45]], 0.45);
      break;
    }
    case 9: {
      // Cutlass: a slim raider with dogtooth wings, a very long nose, charcoal with red slashes.
      const skin = rgb(0x3a3436);
      P.push(wings([1.6, -1, -1.4, -4, -0.8, -4.4, -3.6, -7.4, -4.6, -7.4, -4.2, -1], skin));
      P.push(seg(-1.2, -4.4, -3.8, -7.2, 0.28, rgb(0xb02a26), Mat.Flat), seg(-1.2, 4.4, -3.8, 7.2, 0.28, rgb(0xb02a26), Mat.Flat));
      P.push(wings([-5.8, -0.8, -7.4, -3, -8, -3, -7.6, -0.8], skin));
      P.push(fuselage(9.6, -7.4, 1.05, rgb(0x46403f)));
      P.push(poly([9.6, 0, 8.2, -0.42, 8.2, 0.42], rgb(0xb02a26), Mat.Steel));
      P.push(ell(4.8, 0, 1.5, 0.48, glass, Mat.Glass));
      P.push(...emblem("cross", -2.2, -3, 0.85, team), ...emblem("cross", -2.2, 3, 0.85, team));
      nozzles([[-7.6, 0]], 0.5);
      break;
    }
    case 10: {
      // Lotus: a short pod between two booms, wide pale wings, petal canards, a pusher engine.
      const skin = rgb(0xc8bce0);
      P.push(wings([1.6, -0.8, 1.6, -8.4, 0, -8.8, -1.4, -8.4, -1.4, -0.8], skin));
      for (const s of [-1, 1]) P.push(seg(2.4, s * 3, -7.8, s * 3, 0.6, rgb(0xb4a8cc), Mat.Barrel));
      P.push(rect(-8.4, -3.2, -7.2, 3.2, skin, Mat.Steel));
      P.push(seg(-7.6, -3, -8.8, -3.8, 0.3, skin, Mat.Steel), seg(-7.6, 3, -8.8, 3.8, 0.3, skin, Mat.Steel));
      P.push(fuselage(5.6, -3.6, 1.3, rgb(0xddd2ee)));
      P.push(ell(3.6, -1.7, 1.3, 0.6, rgb(0xf0a8c8), Mat.Dome), ell(3.6, 1.7, 1.3, 0.6, rgb(0xf0a8c8), Mat.Dome));
      P.push(ell(2, 0, 1.6, 0.7, glass, Mat.Glass));
      P.push(...emblem("sun", 0.2, -6, 0.95, team), ...emblem("sun", 0.2, 6, 0.95, team));
      nozzles([[-3.8, 0]], 0.65);
      break;
    }
    case 12: {
      // Skydisc (Xyl): no wings at all. A silver saucer with a green glass dome, a ring of
      // glowing lights round its rim and a pale underglow; it needs no engine anyone can see.
      const metal = rgb(0xc8d0d8);
      P.push(ell(0, 0, 6.4, 6.4, rgb(0x8a949e), Mat.Dome));
      P.push(ell(0, 0, 5.6, 5.6, metal, Mat.Dome));
      P.push(ell(0, 0, 3.6, 3.6, rgb(0x9aa4ae), Mat.Flat));
      for (let k = 0; k < 10; k++) {
        const a = (k / 10) * Math.PI * 2;
        P.push(ell(Math.cos(a) * 4.7, Math.sin(a) * 4.7, 0.45, 0.45, k % 2 ? rgb(0x7cfcb0) : rgb(0xe070ff), Mat.Flat));
      }
      P.push(ell(0, 0, 2.4, 2.4, rgb(0x2aa8b0), Mat.Glass));
      P.push(ell(0.6, -0.5, 0.8, 0.6, rgb(0x7cfcb0), Mat.Flat));
      P.push(...emblem("ring", -3.3, 0, 0.8, team));
      base.engines = [[-1, 0]];
      break;
    }
    case 13: {
      // Wraith (Coreborn): a pilotless drone. Long thin glider wings, a V-tail, a bulbous sensor
      // nose with no canopy, pale grey with cyan running stripes and one rear pusher engine.
      const skin = rgb(0xd8dde2);
      P.push(wings([1.4, -0.7, 0.6, -9.2, -0.4, -9.4, -0.8, -0.7], skin));
      for (const sgn of [-1, 1]) P.push(seg(0.4, sgn * 1.2, -0.2, sgn * 9, 0.14, rgb(0x30e0ff), Mat.Flat));
      for (const sgn of [-1, 1]) P.push(poly([-5.4, sgn * 0.5, -7.6, sgn * 3.2, -8.2, sgn * 3.2, -7.2, sgn * 0.5], skin, Mat.Steel));
      P.push(fuselage(6.2, -7.4, 0.95, rgb(0xe8ecf0)));
      P.push(ell(5.4, 0, 1.4, 1.1, rgb(0xb8c0c8), Mat.Dome));
      P.push(ell(6.2, 0, 0.45, 0.45, rgb(0x1a2238), Mat.Glass));
      P.push(seg(4, 0, -6, 0, 0.16, rgb(0x30e0ff), Mat.Flat));
      P.push(...emblem("ring", -0.2, -5.6, 0.8, team), ...emblem("ring", -0.2, 5.6, 0.8, team));
      nozzles([[-7.6, 0]], 0.45);
      break;
    }
    case 11:
    default: {
      // Red Air (Vorsk): the biggest jet in the sky. A near-black double delta in splinter
      // camouflage, canards, a long nose painted with a bear's jaws, a blood-red canopy, red
      // claw marks across the wings, glowing red intakes, missiles and two glowing exhausts.
      const skin = rgb(0x30373c);
      const light = rgb(0x56606a);
      const dark = rgb(0x1a1e22);
      const red = rgb(0xa01e24);
      // Canted twin fins (under the wing edge, seen from above as dark blades).
      for (const s of [-1, 1]) P.push(poly([-3, s * 1.5, -8.2, s * 3.4, -9.2, s * 3.6, -7.2, s * 1.6], dark, Mat.Steel));
      P.push(wings([6.6, -1.6, 2.4, -3, -3.6, -9.4, -5.4, -9.8, -6.4, -8.4, -6, -1.8], skin));
      const wing = P.length - 1;
      // Splinter camouflage: hard-edged shards of light and dark grey.
      for (const s of [-1, 1]) {
        P.push(poly([1.4, s * 2.6, -1.6, s * 6.4, -3.2, s * 5.6, -0.6, s * 2.4], light, Mat.Flat, { clip: wing }));
        P.push(poly([-2.4, s * 3, -4.2, s * 8.4, -5.6, s * 8.2, -5.2, s * 3.6], dark, Mat.Flat, { clip: wing }));
        P.push(poly([-4.4, s * 2, -6.2, s * 3.2, -6.2, s * 2], light, Mat.Flat, { clip: wing }));
      }
      // Red leading edges near the tips, and three red claw marks torn across each wing.
      P.push(seg(-1.6, -7, -3.6, -9.4, 0.26, red, Mat.Flat), seg(-1.6, 7, -3.6, 9.4, 0.26, red, Mat.Flat));
      for (const s of [-1, 1]) for (let t = 0; t < 3; t++) P.push(seg(0.6 - t * 1.1, s * (2.6 + t * 0.2), -2.6 - t * 1.1, s * (5.6 + t * 0.5), 0.17, rgb(0xc0222a), Mat.Flat));
      // Missiles on pylons: white bodies, red tips, small fins.
      for (const s of [-1, 1]) {
        for (const [x0, x1, y] of [[-2.2, 2, 4.6], [-4.4, -1.2, 7]] as const) {
          P.push(seg(x0, s * y, x1, s * y, 0.32, rgb(0xe8e6e0), Mat.Barrel));
          P.push(ell(x1 + 0.1, s * y, 0.4, 0.28, red, Mat.Dome));
          P.push(seg(x0 + 0.2, s * y - 0.55, x0 + 0.2, s * y + 0.55, 0.12, rgb(0xb8b6b0), Mat.Flat));
        }
      }
      // Canards.
      P.push(wings([7.8, -1.2, 6.8, -3.6, 5.8, -3.8, 6, -1.2], skin));
      // Fuselage, intakes, tail stings.
      P.push(fuselage(11.2, -8.6, 1.9, rgb(0x4a535a)));
      const body = P.length - 1;
      P.push(seg(-6, 0, -9.8, 0, 0.3, dark, Mat.Barrel));
      for (const s of [-1, 1]) P.push(rect(1.4, s * 1.75, 4.6, s * 2.35, rgb(0x101214), Mat.Flat), rect(3.4, s * 1.9, 4.4, s * 2.2, rgb(0xff3020), Mat.Flat)); // intakes glow like eyes
      // The bear's jaws on the nose: a dark red mouth and white teeth on both sides.
      P.push(poly(sym([10.6, -0.5, 9.8, -1.2, 7.6, -1.9, 7, -1.9, 8.4, -0.9]), rgb(0x5a0e12), Mat.Flat, { clip: body }));
      for (const s of [-1, 1]) {
        for (let t = 0; t < 4; t++) {
          const x = 7.6 + t * 0.7;
          const y = s * (1.85 - t * 0.2);
          P.push(poly([x, y, x + 0.35, y - s * 0.55, x + 0.7, y - s * 0.05], WHITE, Mat.Flat, { clip: body }));
        }
      }
      P.push(seg(3, 0, -5.6, 0, 0.18, dark, Mat.Flat)); // spine
      P.push(ell(5.6, 0, 2.2, 0.8, rgb(0x6a1418), Mat.Glass)); // blood-red canopy
      P.push(...emblem("snow", -3.6, -5.2, 1.15, team), ...emblem("snow", -3.6, 5.2, 1.15, team));
      // Twin exhausts that glow.
      for (const s of [-1, 1]) P.push(ell(-8.6, s * 0.95, 0.85, 0.85, rgb(0x141416), Mat.Flat), ell(-8.6, s * 0.95, 0.48, 0.48, rgb(0xff5a20), Mat.Flat));
      base.engines = [[-9, -0.95], [-9, 0.95]];
      scaleModel(base, 1.25); // it dwarfs every other jet
      base.exhaust = true;
      break;
    }
  }
  let reach = 0;
  for (const p of P) {
    if (p.t === 0) {
      for (let i = 0; i < p.pts!.length; i += 2) reach = Math.max(reach, Math.hypot(p.pts![i], p.pts![i + 1]));
    } else {
      const [x0, y0, x1, y1] = bbox(p);
      for (const x of [x0, x1]) for (const y of [y0, y1]) reach = Math.max(reach, Math.hypot(x, y));
    }
  }
  base.reach = Math.ceil(reach);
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
