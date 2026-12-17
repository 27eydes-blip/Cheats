/**
 * Military bases: an airfield (runway, apron, hangars), an army fort (walls, barracks, motor
 * pool) and a naval base (quay and pier on the open sea) outside each city that builds those
 * branches. Pure geometry shared by the sim (where units park, take off and moor) and the
 * renderer (where the base is drawn).
 *
 * Every base has an anchor tile (ax, ay) and a direction. Local coordinates (u, v) are in tiles:
 * u runs along the base (the runway, the pier out to sea), v across it.
 */
import { Feature, isWater } from "../constants";
import type { World } from "../world";

/** Airfield: runway rows v ∈ [0, 3), apron v ∈ [3, 6); hangars at the far end of the apron. */
export const AIR_LEN = 18;
export const AIR_WID = 6;
/** Fort footprint. */
export const FORT_LEN = 13;
export const FORT_WID = 9;
/** Naval base: quay on land u ∈ [-QUAY, 0), pier out to u = PIER. */
export const QUAY = 4;
export const PIER = 9;

/** Direction vectors for naval bases (toward the water): E, S, W, N. */
const DX = [1, 0, -1, 0];
const DY = [0, 1, 0, -1];

/** World tile position of local (u, v) for an airfield or fort (dir 0 along x, 1 along y). */
export function landLocal(ax: number, ay: number, dir: number, u: number, v: number): [number, number] {
  return dir ? [ax + v, ay + u] : [ax + u, ay + v];
}

/** World position of local (u, v) for a naval base whose pier points along `dir` (0–3). */
export function navyLocal(ax: number, ay: number, dir: number, u: number, v: number): [number, number] {
  return [ax + 0.5 + DX[dir] * u - DY[dir] * v, ay + 0.5 + DY[dir] * u + DX[dir] * v];
}

/** Local (u, v) of world position (x, y) for a naval base (inverse of navyLocal). */
export function navyUV(ax: number, ay: number, dir: number, x: number, y: number): [number, number] {
  const rx = x - ax - 0.5;
  const ry = y - ay - 0.5;
  return [DX[dir] * rx + DY[dir] * ry, -DY[dir] * rx + DX[dir] * ry];
}

/** Parking spot s of an airfield (world tiles, plane centre). */
export function airSlot(ax: number, ay: number, dir: number, s: number): [number, number] {
  return landLocal(ax, ay, dir, 2.6 + s * 3.8, 4.5);
}
/** Ends of the runway centreline. */
export function runwayEnds(ax: number, ay: number, dir: number): [[number, number], [number, number]] {
  return [landLocal(ax, ay, dir, 1, 1.5), landLocal(ax, ay, dir, AIR_LEN - 1, 1.5)];
}
/** Parking spot s of a fort's motor pool. */
export function fortSlot(ax: number, ay: number, s: number): [number, number] {
  return [ax + 2.4 + s * 3.6, ay + 6.6];
}
/** Mooring s beside the pier (alternating sides, then further out). */
export function moorSlot(ax: number, ay: number, dir: number, s: number): [number, number] {
  const side = s & 1 ? 1 : -1;
  return navyLocal(ax, ay, dir, 4.8 + (s >> 1) * 0.5, side * (2.3 + (s >> 1) * 2.4));
}
/** Heading (radians) along a land base's long axis / out along a pier. */
export const landHeading = (dir: number) => (dir ? Math.PI / 2 : 0);
export const navyHeading = (dir: number) => (dir * Math.PI) / 2;

/** Tiles a land base covers (for clearing trees and keeping bases apart). */
export function landRect(ax: number, ay: number, dir: number, len: number, wid: number): [number, number, number, number] {
  return dir ? [ax, ay, ax + wid, ay + len] : [ax, ay, ax + len, ay + wid];
}

/** Resource nodes towns work (boulders, ore, herbs, fire vents): never built over. */
export function isResource(f: number): boolean {
  return f === Feature.Rock || f === Feature.Ore || f === Feature.Herbs || f === Feature.Vent;
}

/** Whether every tile of a rectangle is dry, flat-enough land with no river and no resource node. */
export function landClear(world: World, x0: number, y0: number, x1: number, y1: number): boolean {
  if (x0 < 2 || y0 < 2 || x1 > world.w - 2 || y1 > world.h - 2) return false;
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const i = y * world.w + x;
      if (isWater(world.ground[i]) || world.river[i] > 0 || world.height[i] > 0.78 || isResource(world.feature[i])) return false;
    }
  }
  return true;
}

/** Whether a naval base fits at land tile (ax, ay) with its pier pointing `dir`. */
export function navyFits(world: World, ax: number, ay: number, dir: number): boolean {
  const at = (u: number, v: number) => {
    const [x, y] = navyLocal(ax, ay, dir, u, v);
    const tx = Math.floor(x);
    const ty = Math.floor(y);
    if (tx < 2 || ty < 2 || tx >= world.w - 2 || ty >= world.h - 2) return -1;
    return isWater(world.ground[ty * world.w + tx]) ? 1 : 0;
  };
  // Land under the quay, water along the pier and the moorings.
  // Coasts are ragged: most of the quay on land (the rest is built out over the shallows), the
  // anchor itself dry, and clear water from two tiles out along the pier and the moorings.
  let dry = 0;
  for (let u = -QUAY; u < 0; u++) for (let v = -2; v <= 2; v++) dry += at(u + 0.5, v) === 0 ? 1 : 0;
  if (dry < 14 || at(-0.5, 0) !== 0) return false;
  for (let u = 3; u <= PIER; u++) for (let v = -3; v <= 3; v++) if (at(u, v) !== 1) return false;
  for (let v = -1; v <= 1; v++) if (at(2, v) !== 1) return false;
  return true;
}
