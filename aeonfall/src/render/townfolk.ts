/**
 * Where a town's figures are drawn at sprite zooms (pure layout, no canvas, so it is testable).
 *
 * Everyone is the 4×6 citizen sprite (6×8 with its outline, see folkart.ts):
 * - soldiers and raiders walk at their sim positions, nudged apart by at most 2 px at draw time
 *   (the sim never sees it). One that still overlaps a figure in front of it is not drawn.
 * - in a festival, a parade marches back and forth on the plaza's parade line.
 * - the rest of the townsfolk stand and stroll on the town's crowd spots.
 * Parade and crowd together stay within the town's cap less the armed walkers in town, and keep
 * clear of the armed walkers and of each other.
 */
import { PARADE_STEP } from "./citygen";
import { FOLK_CX, FOLK_FEET, FOLK_W } from "./folkart";

/** One drawn figure: feet on world pixel (x, y). */
export interface TownFig {
  x: number;
  y: number;
  sp: number;
  left: boolean;
  /** Walk frame (0/1). */
  frame: number;
  armed: boolean;
  /** Index into the caller's entity list (armed walkers), or -1. */
  ent: number;
}

/** A walker the sim placed in town (world px, before rounding). */
export interface TownWalker {
  x: number;
  y: number;
  sp: number;
  left: boolean;
  moving: boolean;
  ent: number;
}

export interface TownSpec {
  id: number;
  /** World px of the city sprite's top-left. */
  ox: number;
  oy: number;
  cap: number;
  spots: { x: number; y: number }[];
  parade: { x0: number; x1: number; y: number } | null;
  /** Celebrating: the parade marches. */
  festival: boolean;
  /** Citizen species of the town's people (parade marchers). */
  sp: number;
  /** Building footprints in sprite px (see CityArt.footprints). */
  footprints: { x: number; y: number; w: number; h: number }[];
}

/**
 * Is a creature with feet on world px (x, y), `half` px either side, behind a building of the
 * town? Then it is not drawn: the town sprite is one layer, so it would otherwise walk across the
 * building's front. Render-only: the sim (and its paths to water and food) is unchanged.
 */
export function behindBuilding(T: Pick<TownSpec, "ox" | "oy" | "footprints">, x: number, y: number, half: number): boolean {
  const fx = Math.round(x) - T.ox;
  const fy = Math.round(y) - T.oy;
  for (const b of T.footprints) if (fy >= b.y && fy < b.y + b.h && fx + half >= b.x && fx - half < b.x + b.w) return true;
  return false;
}

/** Most a drawn walker is moved from its sim position (px). */
export const NUDGE_MAX = 2;
/** Figure box height with outline, shadow row excluded. */
const FIG_H = 8;

/** Left edge of a figure's sprite (outline included). */
export function figLeft(x: number, left: boolean): number {
  return x - (left ? FOLK_W - 1 - FOLK_CX : FOLK_CX);
}

/** How far two figures overlap: the smaller of the shared width and height (≤ 0: apart). */
export function figOverlap(a: { x: number; y: number; left: boolean }, b: { x: number; y: number; left: boolean }): number {
  const ax = figLeft(a.x, a.left), bx = figLeft(b.x, b.left);
  const w = Math.min(ax + FOLK_W, bx + FOLK_W) - Math.max(ax, bx);
  const at = a.y - FOLK_FEET, bt = b.y - FOLK_FEET;
  const h = Math.min(at + FIG_H, bt + FIG_H) - Math.max(at, bt);
  return Math.min(w, h);
}

/** Overlap that counts: more than one pixel each way. */
const clash = (a: { x: number; y: number; left: boolean }, b: { x: number; y: number; left: boolean }) => figOverlap(a, b) > 1;

/**
 * Spread walkers apart by up to NUDGE_MAX px each, then drop any that still overlap a figure
 * in front of them (the southern one is in front). Returns the drawn figures.
 */
export function separate(walkers: TownWalker[], frame: number): TownFig[] {
  const n = walkers.length;
  const ox = walkers.map((w) => Math.round(w.x));
  const oy = walkers.map((w) => Math.round(w.y));
  const x = ox.slice();
  const y = oy.slice();
  for (let it = 0; it < 4; it++) {
    let moved = false;
    for (let i = 0; i < n; i++)
      for (let j = i + 1; j < n; j++) {
        const dx = x[j] - x[i];
        const dy = y[j] - y[i];
        if (Math.abs(dx) >= FOLK_W || Math.abs(dy) >= FIG_H) continue;
        // Push apart sideways (people step aside rather than queue), splitting the push.
        const need = FOLK_W - Math.abs(dx);
        const dir = dx > 0 || (dx === 0 && walkers[j].ent > walkers[i].ent) ? 1 : -1;
        const half = Math.ceil(need / 2);
        const xi = Math.max(ox[i] - NUDGE_MAX, Math.min(ox[i] + NUDGE_MAX, x[i] - dir * half));
        const xj = Math.max(ox[j] - NUDGE_MAX, Math.min(ox[j] + NUDGE_MAX, x[j] + dir * half));
        if (xi !== x[i] || xj !== x[j]) moved = true;
        x[i] = xi;
        x[j] = xj;
      }
    if (!moved) break;
  }
  const order = walkers.map((_, i) => i).sort((a, b) => y[b] - y[a] || walkers[a].ent - walkers[b].ent);
  const out: TownFig[] = [];
  for (const i of order) {
    const f: TownFig = { x: x[i], y: y[i], sp: walkers[i].sp, left: walkers[i].left, frame: walkers[i].moving ? (frame + walkers[i].ent) & 1 : 0, armed: true, ent: walkers[i].ent };
    if (out.some((o) => clash(o, f))) continue;
    out.push(f);
  }
  return out;
}

/**
 * Lay out one town: armed walkers, then the parade, then the standing crowd.
 * `crowdSp` lists the species of the townsfolk in town (one entry each); `time` is real ms.
 */
export function layoutTown(T: TownSpec, crowdSp: number[], armed: TownWalker[], time: number, frameT: number): TownFig[] {
  const out = separate(armed, frameT);
  let budget = Math.max(0, Math.min(crowdSp.length, T.cap - out.length));
  const free = (f: { x: number; y: number; left: boolean }) => !out.some((o) => clash(o, f));
  // Festival parade: a column marching back and forth along the plaza's parade line.
  let band: { x0: number; x1: number; y0: number; y1: number } | null = null;
  const P = T.parade;
  if (T.festival && P && budget > 0) {
    const len = P.x1 - P.x0;
    const n = Math.min(budget, Math.floor(len / PARADE_STEP) + 1);
    const range = len - (n - 1) * PARADE_STEP;
    // Ping-pong at about 6 px a second.
    const period = Math.max(1, range) * 2 * 160;
    const ph = ((time + T.id * 977) % period) / period;
    const fwd = ph < 0.5;
    const s = Math.round((fwd ? ph * 2 : 2 - ph * 2) * range);
    const step = Math.floor(time / 180) & 1;
    band = { x0: T.ox + P.x0 - 4, x1: T.ox + P.x1 + 4, y0: T.oy + P.y - 8, y1: T.oy + P.y + 8 };
    for (let i = 0; i < n; i++) {
      const f: TownFig = { x: T.ox + P.x0 + s + i * PARADE_STEP, y: T.oy + P.y, sp: T.sp, left: !fwd, frame: (step + i) & 1, armed: false, ent: -1 };
      if (!free(f)) continue;
      out.push(f);
      budget--;
    }
  }
  // The standing crowd, nearest the centre first, each strolling ±2 px.
  for (let si = 0, j = 0; si < T.spots.length && budget > 0; si++) {
    const sx = T.ox + T.spots[si].x;
    const sy = T.oy + T.spots[si].y;
    // Clear of the parade's whole track, and of armed walkers wherever its stroll takes it.
    if (band && sx >= band.x0 - 3 && sx <= band.x1 + 3 && sy > band.y0 && sy < band.y1) continue;
    if (!free({ x: sx - 2, y: sy, left: true }) || !free({ x: sx + 2, y: sy, left: false }) || !free({ x: sx - 2, y: sy, left: false }) || !free({ x: sx + 2, y: sy, left: true })) continue;
    const ph = time * 0.0009 + j * 1.7 + T.id * 0.37;
    const idle = (j + T.id) % 3 === 0;
    const dx = idle ? 0 : Math.round(Math.sin(ph) * 2);
    const moving = !idle && Math.abs(Math.cos(ph)) > 0.25;
    const left = idle ? (j & 1) === 1 : Math.cos(ph) < 0;
    out.push({ x: sx + dx, y: sy, sp: crowdSp[j], left, frame: moving ? (frameT + j) & 1 : 0, armed: false, ent: -1 });
    j++;
    budget--;
  }
  return out;
}
