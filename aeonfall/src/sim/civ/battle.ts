/**
 * The fighting itself, between the armies of two nations at war (sim/civ/war.ts decides the
 * war; this makes it a battle you can watch):
 *
 * - Soldiers hunt: attackers charge the nearest enemy soldier they can reach on foot;
 *   defenders hold the field before the town under attack and charge whoever comes within
 *   HOLD_R of it. The armies close and pair off (people.ts seekFights / stepFight). With no
 *   defenders left in the field, the attackers storm the town under siege.
 * - Planes bomb, tanks shell and warships bombard enemy soldiers at the front. A hit can kill;
 *   the dead count among the war's fallen.
 * - Land areas: who can walk to whom. A town that cannot reach the front on foot sends its
 *   soldiers by troop ship: from its shore to a beach by the front, where they land and fight.
 */
import type { Civ } from "./civ";
import { walkable } from "./land";
import { seaCost } from "./path";
import { Role } from "./types";
import { SHIP_SPECIES } from "../../content/species";
import { TOWN_R } from "./founding";
import type { War } from "./war";
import { countFallen } from "./war";

// ---- Land areas ----------------------------------------------------------------------------

interface LandCache {
  tick: number;
  w: number;
  h: number;
  label: Int32Array;
}
const landCache = new WeakMap<Civ, LandCache>();
/** How long a land map is trusted (ticks); the land changes only through god powers. */
const LAND_TTL = 600;

/** Connected walkable land, one label per tile (-1 not walkable). Cached for LAND_TTL ticks. */
export function landLabels(civ: Civ): Int32Array {
  const { world } = civ;
  const hit = landCache.get(civ);
  if (hit && hit.w === world.w && hit.h === world.h && civ.tick >= hit.tick && civ.tick - hit.tick < LAND_TTL) return hit.label;
  const W = world.w;
  const H = world.h;
  const label = new Int32Array(W * H).fill(-2);
  const queue = new Int32Array(W * H);
  let next = 0;
  for (let s = 0; s < W * H; s++) {
    if (label[s] !== -2) continue;
    if (!walkable(world, (s % W) + 0.5, Math.floor(s / W) + 0.5)) {
      label[s] = -1;
      continue;
    }
    const id = next++;
    let qh = 0;
    let qt = 0;
    queue[qt++] = s;
    label[s] = id;
    while (qh < qt) {
      const t = queue[qh++];
      const x = t % W;
      const y = (t - x) / W;
      for (let k = 0; k < 4; k++) {
        const nx = x + (k === 0 ? 1 : k === 1 ? -1 : 0);
        const ny = y + (k === 2 ? 1 : k === 3 ? -1 : 0);
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const n = ny * W + nx;
        if (label[n] !== -2) continue;
        if (!walkable(world, nx + 0.5, ny + 0.5)) {
          label[n] = -1;
          continue;
        }
        label[n] = id;
        queue[qt++] = n;
      }
    }
  }
  landCache.set(civ, { tick: civ.tick, w: W, h: H, label });
  return label;
}

/** The land area at (x, y), or of the nearest walkable tile within r; -1 if none. */
export function landAt(civ: Civ, x: number, y: number, r = 0): number {
  const label = landLabels(civ);
  const W = civ.world.w;
  const H = civ.world.h;
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  for (let d = 0; d <= r; d++) {
    for (let dy = -d; dy <= d; dy++) {
      for (let dx = -d; dx <= d; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== d) continue;
        const tx = x0 + dx;
        const ty = y0 + dy;
        if (tx < 0 || ty < 0 || tx >= W || ty >= H) continue;
        const l = label[ty * W + tx];
        if (l >= 0) return l;
      }
    }
  }
  return -1;
}

/** The land a town stands on. */
export function townLand(civ: Civ, c: number): number {
  return landAt(civ, civ.x[c], civ.y[c], 5);
}

// ---- Sea lanes for troop ships -------------------------------------------------------------

/** Nearest water tile (ships can sail it) next to land area `land` (any land if -1), within maxR. */
export function shoreNear(civ: Civ, x: number, y: number, maxR: number, land: number): number {
  const { world } = civ;
  const W = world.w;
  const H = world.h;
  const label = landLabels(civ);
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  for (let d = 0; d <= maxR; d++) {
    let best = -1;
    let bd = Infinity;
    for (let dy = -d; dy <= d; dy++) {
      for (let dx = -d; dx <= d; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== d) continue;
        const tx = x0 + dx;
        const ty = y0 + dy;
        if (tx < 1 || ty < 1 || tx >= W - 1 || ty >= H - 1) continue;
        const t = ty * W + tx;
        if (!Number.isFinite(seaCost(world, t))) continue;
        const shore = [t + 1, t - 1, t + W, t - W].some((n) => (land >= 0 ? label[n] === land : label[n] >= 0));
        if (!shore) continue;
        const dd = dx * dx + dy * dy;
        if (dd < bd) {
          bd = dd;
          best = t;
        }
      }
    }
    if (best >= 0) return best;
  }
  return -1;
}

interface Lane {
  path: Int32Array | null;
  at: number;
}
const laneCache = new WeakMap<Civ, Map<string, Lane>>();

/**
 * The troop ships' way from town c to the beach by the front of war w (tile indices, water
 * all the way), or null if there is none. Cached per war, town and front.
 */
export function seaLane(civ: Civ, w: War, c: number, b = w.b): Int32Array | null {
  let m = laneCache.get(civ);
  if (!m) laneCache.set(civ, (m = new Map()));
  const key = `${w.id}:${c}:${b}`;
  const hit = m.get(key);
  if (hit && (hit.path || civ.tick - hit.at < 1200)) return hit.path;
  if (m.size > 300) m.clear();
  let path: Int32Array | null = null;
  const from = civ.harbor[c] >= 0 ? civ.harbor[c] : shoreNear(civ, civ.x[c], civ.y[c], 60, townLand(civ, c));
  const frontLand = landAt(civ, w.fx, w.fy, 3);
  const fx = b === w.b ? w.fx : civ.x[b];
  const fy = b === w.b ? w.fy : civ.y[b];
  const to = shoreNear(civ, fx, fy, 60, frontLand >= 0 ? frontLand : townLand(civ, b));
  if (from >= 0 && to >= 0) path = civ.pathfinder.find(from, to, (i) => seaCost(civ.world, i), 1, 60000);
  m.set(key, { path, at: civ.tick });
  return path;
}

// ---- Rosters --------------------------------------------------------------------------------

interface Rosters {
  tick: number;
  /** Per war id: [side A's soldiers in the field, side B's]. */
  byWar: Map<number, [number[], number[]]>;
}
const rosterCache = new WeakMap<Civ, Rosters>();

/** Soldiers on foot in the field for each war, by side (rebuilt once a tick). */
export function rosters(civ: Civ): Map<number, [number[], number[]]> {
  const hit = rosterCache.get(civ);
  if (hit && hit.tick === civ.tick) return hit.byWar;
  const byWar = new Map<number, [number[], number[]]>();
  if (civ.wars.length) {
    const sideOfCity = new Int8Array(civ.alive.length);
    const warOfCity = new Int32Array(civ.alive.length).fill(-1);
    for (const w of civ.wars) {
      byWar.set(w.id, [[], []]);
      for (let c = 0; c < civ.alive.length; c++) {
        if (!civ.alive[c]) continue;
        const pol = civ.politics.cityPol[c];
        const s = (w.pa >= 0 ? pol === w.pa : c === w.ca) ? 1 : (w.pb >= 0 ? pol === w.pb : c === w.cb) ? 2 : 0;
        if (s) {
          sideOfCity[c] = s;
          warOfCity[c] = w.id;
        }
      }
    }
    const { ents } = civ;
    for (let i = 0; i < ents.hi; i++) {
      if (!ents.alive[i] || ents.role[i] !== Role.Soldier || ents.species[i] === SHIP_SPECIES || ents.state[i] === 2) continue;
      const h = ents.home[i];
      if (h < 0 || h >= warOfCity.length || warOfCity[h] < 0) continue;
      byWar.get(warOfCity[h])![sideOfCity[h] - 1].push(i);
    }
  }
  rosterCache.set(civ, { tick: civ.tick, byWar });
  return byWar;
}

/** The enemies of `side` in war w. */
export function enemiesOf(civ: Civ, w: War, side: 1 | 2): number[] {
  const r = rosters(civ).get(w.id);
  return r ? r[side === 1 ? 1 : 0] : [];
}

/** Nearest of `list` to (x, y) within maxR, optionally only on land area `land`; -1 if none. */
export function nearestOf(civ: Civ, list: number[], x: number, y: number, maxR: number, land = -1): number {
  const { ents } = civ;
  let best = -1;
  let bd = maxR * maxR;
  for (const j of list) {
    if (!ents.alive[j]) continue;
    const dx = ents.x[j] - x;
    const dy = ents.y[j] - y;
    const d = dx * dx + dy * dy;
    if (d >= bd) continue;
    if (land >= 0 && landAt(civ, ents.x[j], ents.y[j]) !== land) continue;
    bd = d;
    best = j;
  }
  return best;
}

/**
 * Where a side's planes and guns aim: the enemy soldier nearest the front, else (attackers)
 * the town under siege, else the enemy's staging town.
 */
export function strikePoint(civ: Civ, w: War, side: 1 | 2): { x: number; y: number } {
  const { ents } = civ;
  const j = nearestOf(civ, enemiesOf(civ, w, side), w.fx, w.fy, 45);
  if (j >= 0) return { x: ents.x[j], y: ents.y[j] };
  const t = side === 1 ? w.b : w.a;
  return { x: civ.x[t], y: civ.y[t] };
}

/** Soldiers killed by bombs and shells so far (all wars; for measurements). */
export let strikeKills = 0;

/**
 * A bomb or shell lands at (x, y): each enemy soldier of `side`'s foes within r may fall
 * (chance p each, at most max). Returns how many fell.
 */
export function strike(civ: Civ, w: War, side: 1 | 2, x: number, y: number, r: number, p: number, max: number): number {
  const { ents, rng } = civ;
  let n = 0;
  for (const j of enemiesOf(civ, w, side)) {
    if (n >= max) break;
    if (!ents.alive[j]) continue;
    if (Math.hypot(ents.x[j] - x, ents.y[j] - y) > r || !rng.chance(p)) continue;
    const home = ents.home[j];
    const foe = ents.foe[j];
    if (foe >= 0 && ents.foe[foe] === j) ents.foe[foe] = -1;
    ents.kill(j);
    countFallen(civ, home);
    strikeKills++;
    n++;
  }
  return n;
}

// ---- Soldiers -------------------------------------------------------------------------------

/** How far from the field (tiles) defenders go out to meet the attackers. */
export const HOLD_R = 6;

type SteerTo = (tx: number, ty: number, speed: number) => number;

/**
 * One tick of a soldier on foot in a war (not fighting this tick): hunt the nearest enemy it
 * can walk to; with none about, attackers storm the town under siege and defenders hold the
 * field outside it.
 */
export function stepSoldierAtWar(civ: Civ, i: number, w: War, side: 1 | 2, base: number, steerTo: SteerTo): void {
  const { ents, rng } = civ;
  const x = ents.x[i];
  const y = ents.y[i];
  let charging = false;
  if ((i + civ.tick) % 8 === 0) {
    const me = landAt(civ, x, y, 2);
    // Attackers chase the enemy anywhere; defenders hold the field before the town under attack
    // and only take on those who come within reach of it.
    const foes = side === 1 ? enemiesOf(civ, w, side) : enemiesOf(civ, w, side).filter((f) => Math.hypot(ents.x[f] - w.fx, ents.y[f] - w.fy) < HOLD_R);
    const j = nearestOf(civ, foes, x, y, 45, me);
    if (j >= 0) {
      ents.tx[i] = ents.x[j];
      ents.ty[i] = ents.y[j];
      ents.timer[i] = 1; // charging
    } else if (me >= 0 && me !== landAt(civ, w.fx, w.fy, 3) && civ.navOn[i] === 2 /* NAV_HOLD: no way closer */) {
      // Stranded on other land with no one to fight here: home, and the next company sails.
      ents.state[i] = 2;
      ents.tx[i] = civ.x[ents.home[i]];
      ents.ty[i] = civ.y[ents.home[i]];
      return;
    } else {
      ents.timer[i] = 0;
      const b = w.b;
      const R = TOWN_R[Math.max(1, Math.min(8, civ.tier[b]))];
      const inField = Math.hypot(x - w.fx, y - w.fy) < 10 || Math.hypot(x - civ.x[b], y - civ.y[b]) < R + 2;
      const tInTown = Math.hypot(ents.tx[i] - civ.x[b], ents.ty[i] - civ.y[b]) < R * 0.7;
      if (side === 1 && inField && civ.tick >= w.arrive) {
        // No one left to stop them: into the streets of the town under siege.
        if (!tInTown || Math.hypot(ents.tx[i] - x, ents.ty[i] - y) < 1) {
          for (let k = 0; k < 6; k++) {
            const a = rng.next() * Math.PI * 2;
            const r = rng.next() * R * 0.6;
            const tx = civ.x[b] + Math.cos(a) * r;
            const ty = civ.y[b] + Math.sin(a) * r;
            if (!walkable(civ.world, tx, ty)) continue;
            ents.tx[i] = tx;
            ents.ty[i] = ty;
            break;
          }
        }
      } else if (Math.hypot(ents.tx[i] - w.fx, ents.ty[i] - w.fy) > 5 || Math.hypot(ents.tx[i] - x, ents.ty[i] - y) < 1) {
        // To the field (or about it, once there).
        for (let k = 0; k < 6; k++) {
          const tx = w.fx + rng.range(-3, 3);
          const ty = w.fy + rng.range(-3, 3);
          if (!walkable(civ.world, tx, ty)) continue;
          ents.tx[i] = tx;
          ents.ty[i] = ty;
          break;
        }
      }
    }
  }
  charging = ents.timer[i] === 1;
  steerTo(ents.tx[i], ents.ty[i], base * (charging ? 1.2 : 1));
}
