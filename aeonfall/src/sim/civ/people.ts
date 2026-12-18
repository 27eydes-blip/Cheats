/**
 * People as individuals: jobs you can watch, wandering and travel, one-on-one fights, and a
 * name, an age and two traits for everyone (all derived from the slot and the birth tick, so a
 * person needs no stored name).
 *
 * Citizen states (EntityPool.state): 0 strolling in town, 1 resting, 6 going to work, 7 working,
 * 8 carrying goods home, 9 out wandering or travelling. Anyone with a `foe` is fighting.
 */
import { LOAD_NAMES, Load } from "../../content/folklook";
import { PEOPLES, personName } from "../../content/peoples";
import { peopleOfSpecies } from "../../content/species";
import { DAY_TICKS } from "../agents";
import { TICKS_PER_YEAR } from "../calendar";
import { Feature, Ground } from "../constants";
import type { Civ } from "./civ";
import { TOWN_R } from "./founding";
import { walkable } from "./land";
import { NR, RelTier, Res, Role } from "./types";
import { countFallen, sideName, warBetween, warOf } from "./war";
import { govTitle } from "./gov";

/** A citizen's work. Woodcutters to miners match the tool they carry (content/folklook Tool). */
export const enum Job {
  Town = 0,
  Wood = 1,
  Mine = 2,
  Farm = 3,
  Fish = 4,
  Wander = 5,
  /** Cuts stone from rocks and hills (the miner digs ore). */
  Quarry = 6,
  /** The nation's ruler, in its capital (sim/civ/court.ts). */
  Ruler = 7,
  /** One of the ruler's guards. */
  Guard = 8,
}
export const JOB_NAMES = ["Townsfolk", "Woodcutter", "Miner", "Farmer", "Fisher", "Wanderer", "Quarrier", "Ruler", "Royal guard"] as const;
/** The load each job carries home (content/folklook Load), and what it adds to the stores. */
const JOB_LOAD = [Load.None, Load.Log, Load.Ore, Load.Sheaf, Load.Fish, Load.None, Load.Stone];
const LOAD_RES = [-1, Res.Timber, Res.Food, Res.Goods, Res.Ore, Res.Food];

export const ST_STROLL = 0, ST_REST = 1, ST_TO_WORK = 6, ST_WORK = 7, ST_HOME = 8, ST_ROAM = 9;
/** A ruler standing at the edge of the capital, rallying the troops in a war. */
export const ST_RALLY = 10;
/** A walker the town no longer shows: they walk home and go inside (then leave the map). */
export const ST_INDOORS = 11;

/**
 * How many townspeople a town shows walking about. Small towns show everyone (up to 6), so a
 * band that founds a town keeps every member in sight; bigger towns show about one in five,
 * up to 4 + 3 per tier.
 */
export function walkerCap(civ: Civ, c: number): number {
  const pop = civ.pop[c];
  return Math.max(1, Math.min(4 + civ.tier[c] * 3, Math.max(Math.min(Math.round(pop), 6), Math.round(pop / 5))));
}

export const TRAITS = ["brave", "strong", "quick", "lazy", "kind", "greedy", "curious", "stubborn", "clever", "cheerful", "timid", "tough"] as const;
export type Trait = (typeof TRAITS)[number];

const mixHash = (a: number, b: number) => {
  let h = Math.imul(a ^ 0x5bd1e995, 0x2c1b3c6d) ^ Math.imul(b + 0x9e3779b9, 0x297a2d39);
  h ^= h >>> 15;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  return h >>> 0;
};

/** A person's seed: their slot and birth tick. */
export function personSeed(civ: Civ, i: number): number {
  return mixHash(i, Math.round(civ.ents.born[i]));
}

/** Two different traits. */
export function traitsOf(seed: number): [Trait, Trait] {
  const a = seed % TRAITS.length;
  let b = (seed >>> 8) % (TRAITS.length - 1);
  if (b >= a) b++;
  return [TRAITS[a], TRAITS[b]];
}

export function hasTrait(civ: Civ, i: number, t: Trait): boolean {
  const [a, b] = traitsOf(personSeed(civ, i));
  return a === t || b === t;
}

export function ageOf(civ: Civ, i: number): number {
  return (civ.tick - civ.ents.born[i]) / TICKS_PER_YEAR;
}

export function nameOf(civ: Civ, i: number): string {
  const people = peopleOfSpecies(civ.ents.species[i]);
  return personName(Math.max(0, Math.min(PEOPLES.length - 1, people)), personSeed(civ, i));
}

/** A new person: their age, health, and (for citizens) their job. */
export function newPerson(civ: Civ, i: number, role: Role, c: number): void {
  const { ents, rng } = civ;
  const age = role === Role.Citizen ? 14 + rng.int(40) : role === Role.Settler ? 16 + rng.int(26) : 18 + rng.int(20);
  ents.born[i] = civ.tick - age * TICKS_PER_YEAR - rng.int(TICKS_PER_YEAR);
  ents.hp[i] = role === Role.Soldier ? 14 : role === Role.Raider ? 12 : 7;
  if (hasTrait(civ, i, "tough")) ents.hp[i] += 4;
  if (role === Role.Citizen) {
    ents.job[i] = pickJob(civ, c, i);
    ents.state[i] = ST_REST;
    ents.timer[i] = rng.int(90);
  }
}

/**
 * Most townsfolk work: what the town needs most, weighted by what its land offers (fishers only
 * where there is water, miners where there is ore). A few stay in town and a few wander.
 */
export function pickJob(civ: Civ, c: number, i: number): Job {
  const { rng } = civ;
  const roll = rng.next();
  if (roll < (hasTrait(civ, i, "curious") ? 0.15 : 0.06)) return Job.Wander;
  if (roll < 0.13) return Job.Town;
  const k = c * NR;
  const need = (r: Res) => 1 / (1 + Math.max(0, civ.res[k + r]) / 20);
  const land = landOf(civ, c);
  const opts: [Job, number][] = [
    [Job.Farm, need(Res.Food) * 1.1],
    [Job.Wood, (need(Res.Timber) + 0.3) * (land.trees.length ? 1 : 0)],
    [Job.Mine, (need(Res.Ore) + 0.3) * (land.ore.length ? 1 : 0)],
    [Job.Quarry, (need(Res.Goods) * 0.6 + 0.25) * (land.rock.length ? 1 : 0)],
    // A few fishers a town at most, so the banks never fill with a crowd.
    [Job.Fish, (need(Res.Food) + 0.3) * (land.water.length && countJob(civ, c, Job.Fish, i) < fisherCap(land) ? 1.2 : 0)],
  ];
  let sum = 0;
  for (const [, w] of opts) sum += w;
  let r = rng.next() * sum;
  for (const [j, w] of opts) if ((r -= w) <= 0) return j;
  return Job.Farm;
}

/** Fishers a town keeps: 1 on a small pond, up to 3 on a long shore. */
function fisherCap(land: LandAround): number {
  return Math.min(3, 1 + (land.water.length >> 5));
}

/** Townsfolk of city c (other than i) with `job`. */
function countJob(civ: Civ, c: number, job: Job, i: number): number {
  const { ents } = civ;
  let n = 0;
  for (let k = 0; k < ents.hi; k++) if (k !== i && ents.alive[k] && ents.role[k] === Role.Citizen && ents.home[k] === c && ents.job[k] === job) n++;
  return n;
}

/** Whether another fisher already works within FISH_GAP tiles of (x, y). */
const FISH_GAP = 2.5;
function fisherNear(civ: Civ, x: number, y: number, i: number): boolean {
  const { ents } = civ;
  for (let k = 0; k < ents.hi; k++) {
    if (k === i || !ents.alive[k] || ents.role[k] !== Role.Citizen || ents.job[k] !== Job.Fish) continue;
    if (Math.abs(ents.tx[k] - x) < FISH_GAP && Math.abs(ents.ty[k] - y) < FISH_GAP) return true;
  }
  return false;
}

/** Work spots around a town: tiles with trees, ore, rock and shoreline (indices), in scan order. */
type LandAround = { trees: number[]; ore: number[]; rock: number[]; water: number[] };
/** Cached per world, town, tier and year (the land changes slowly; a year-old list is fine). */
const landCaches = new WeakMap<Civ, Map<string, LandAround>>();
function landOf(civ: Civ, c: number): LandAround {
  let landCache = landCaches.get(civ);
  if (!landCache) landCaches.set(civ, (landCache = new Map()));
  const key = `${c}:${civ.x[c]}:${civ.y[c]}:${civ.tier[c]}:${Math.floor(civ.tick / TICKS_PER_YEAR)}`;
  let v = landCache.get(key);
  if (v) return v;
  const { world } = civ;
  const w = world.w;
  const R0 = TOWN_R[Math.max(1, Math.min(8, civ.tier[c]))] + 1;
  const R = R0 + WORK_REACH - 1;
  v = { trees: [], ore: [], rock: [], water: [] };
  for (let y = Math.max(2, Math.floor(civ.y[c] - R)); y <= Math.min(world.h - 3, civ.y[c] + R); y++) {
    for (let x = Math.max(2, Math.floor(civ.x[c] - R)); x <= Math.min(w - 3, civ.x[c] + R); x++) {
      const d2 = (x + 0.5 - civ.x[c]) ** 2 + (y + 0.5 - civ.y[c]) ** 2;
      if (d2 > R * R || d2 < R0 * R0) continue;
      const i = y * w + x;
      const f = world.feature[i];
      const g = world.ground[i];
      if (f === Feature.Tree) v.trees.push(i);
      else if (f === Feature.Ore || (g === Ground.Mountain && f === Feature.Rock)) v.ore.push(i);
      else if (f === Feature.Rock || ((g === Ground.Hills || g === Ground.Mountain) && f === Feature.None)) v.rock.push(i);
      if (g > Ground.Shallow && world.river[i] < 2 && f === Feature.None) {
        for (const j of [i + 1, i - 1, i + w, i - w]) {
          if (world.ground[j] <= Ground.Shallow || world.river[j] >= 2) {
            v.water.push(i);
            break;
          }
        }
      }
    }
  }
  if (landCache.size > 512) landCache.clear();
  landCache.set(key, v);
  return v;
}

/** How far past the town's edge workers go for wood, stone, ore and fish (tiles). */
const WORK_REACH = 18;

/** A spot that suits a job near city c: where the worker stands, or null. */
function findSite(civ: Civ, c: number, job: Job, who = -1): { x: number; y: number } | null {
  const { world, rng } = civ;
  const w = world.w;
  if (job === Job.Farm) {
    const R = TOWN_R[Math.max(1, Math.min(8, civ.tier[c]))];
    for (let k = 0; k < 16; k++) {
      const a = rng.next() * Math.PI * 2;
      const d = R * 0.7 + rng.next() * 7;
      const x = Math.floor(civ.x[c] + Math.cos(a) * d);
      const y = Math.floor(civ.y[c] + Math.sin(a) * d);
      if (x < 2 || y < 2 || x >= w - 2 || y >= world.h - 2) continue;
      const i = y * w + x;
      const g = world.ground[i];
      if ((g === Ground.Grass || g === Ground.Soil || g === Ground.Savanna || g === Ground.Autumn) && world.feature[i] !== Feature.Tree && walkable(world, x + 0.5, y + 0.5)) {
        return { x: x + 0.5, y: y + 0.5 };
      }
    }
    return null;
  }
  const L = landOf(civ, c);
  const list = job === Job.Wood ? L.trees : job === Job.Mine ? L.ore : job === Job.Quarry ? L.rock : job === Job.Fish ? L.water : [];
  for (let k = 0; k < 6 && list.length; k++) {
    const i = list[rng.int(list.length)];
    const x = i % w;
    const y = Math.floor(i / w);
    if (job === Job.Fish) {
      // On the bank, a little back from the edge, facing the water.
      if (!walkable(world, x + 0.5, y + 0.5)) continue;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const j = i + dy * w + dx;
        if (world.ground[j] <= Ground.Shallow || world.river[j] >= 2) {
          const sx = x + 0.5 - dx * 0.3;
          const sy = y + 0.5 - dy * 0.3;
          // Keep a stretch of bank each: no lines of anglers shoulder to shoulder.
          if (fisherNear(civ, sx, sy, who)) break;
          return { x: sx, y: sy };
        }
      }
      continue;
    }
    // Still there? (felled, built over or burned since the list was made.)
    const f = world.feature[i];
    if (job === Job.Wood && f !== Feature.Tree) continue;
    if (job === Job.Mine && f !== Feature.Ore && f !== Feature.Rock) continue;
    // Quarries on bare hills stand on the tile; others stand beside the tree or rock face.
    if (job === Job.Quarry && f === Feature.None) {
      if (walkable(world, x + 0.5, y + 0.5)) return { x: x + 0.5, y: y + 0.5 };
      continue;
    }
    for (const [dx, dy] of [[-1, 0], [1, 0], [0, 1], [0, -1]]) {
      if (walkable(world, x + dx + 0.5, y + dy + 0.5)) return { x: x + dx + 0.5 + dx * 0.2, y: y + dy + 0.5 };
    }
  }
  return null;
}

/** A place to wander to: open country, or now and then the nearest other town. */
function roamTarget(civ: Civ, c: number): { x: number; y: number } {
  const { rng, world } = civ;
  if (rng.chance(0.35)) {
    let best = -1;
    let bd = 80 * 80;
    for (let o = 0; o < civ.alive.length; o++) {
      if (o === c || !civ.alive[o]) continue;
      const d = (civ.x[o] - civ.x[c]) ** 2 + (civ.y[o] - civ.y[c]) ** 2;
      if (d < bd && civ.tierBetween(c, o) >= RelTier.Neutral && !warBetween(civ, c, o)) {
        bd = d;
        best = o;
      }
    }
    if (best >= 0) return { x: civ.x[best] + rng.range(-3, 3), y: civ.y[best] + rng.range(-3, 3) };
  }
  for (let k = 0; k < 8; k++) {
    const a = rng.next() * Math.PI * 2;
    const d = 16 + rng.next() * 22;
    const x = Math.max(2, Math.min(world.w - 3, civ.x[c] + Math.cos(a) * d));
    const y = Math.max(2, Math.min(world.h - 3, civ.y[c] + Math.sin(a) * d));
    if (walkable(world, x, y)) return { x, y };
  }
  return { x: civ.x[c], y: civ.y[c] };
}

type Steer = (i: number, tx: number, ty: number, speed: number) => number;

/** One tick of a citizen's day. */
/**
 * Trees were cleared in the tile box [x0, x1) × [y0, y1) (felled, burned, or built over):
 * woodcutters working there with no tree left beside them stop and find other work.
 */
export function releaseWoodcutters(civ: Civ, x0: number, y0: number, x1: number, y1: number): void {
  const { ents } = civ;
  for (let i = 0; i < ents.hi; i++) {
    if (!ents.alive[i] || ents.role[i] !== Role.Citizen || ents.state[i] !== ST_WORK || ents.job[i] !== Job.Wood) continue;
    const x = ents.x[i];
    const y = ents.y[i];
    if (x < x0 - 2 || x > x1 + 2 || y < y0 - 2 || y > y1 + 2 || treeBeside(civ, x, y)) continue;
    ents.state[i] = ST_REST;
    ents.timer[i] = 30;
  }
}

/** Whether a tree stands on or next to the tile at (x, y). */
function treeBeside(civ: Civ, x: number, y: number): boolean {
  const { world } = civ;
  const tx = Math.floor(x);
  const ty = Math.floor(y);
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const xx = tx + dx;
      const yy = ty + dy;
      if (xx >= 0 && yy >= 0 && xx < world.w && yy < world.h && world.feature[yy * world.w + xx] === Feature.Tree) return true;
    }
  }
  return false;
}

export function stepCitizen(civ: Civ, i: number, c: number, base: number, steer: Steer): void {
  const { ents, rng } = civ;
  const R = TOWN_R[Math.max(1, Math.min(8, civ.tier[c]))];
  const job = ents.job[i] as Job;
  const speed = base * 0.6 * (hasTrait(civ, i, "quick") ? 1.2 : 1);
  const st = ents.state[i];
  if (ents.timer[i] > 0) ents.timer[i]--;
  switch (st) {
    case ST_REST: {
      if (ents.timer[i] > 0) return;
      // Night: nobody sets out; they stay in town.
      const night = isNight(civ.tick);
      if (job === Job.Wander && !night && rng.chance(0.6)) {
        const t = roamTarget(civ, c);
        ents.tx[i] = t.x;
        ents.ty[i] = t.y;
        ents.state[i] = ST_ROAM;
        ents.timer[i] = 1100;
        return;
      }
      if (((job >= Job.Wood && job <= Job.Fish) || job === Job.Quarry) && !night && rng.chance(0.9)) {
        // Too many fishers already (an old save, or the shore shrank): take up other work.
        if (job === Job.Fish && countJob(civ, c, Job.Fish, i) >= fisherCap(landOf(civ, c))) {
          ents.job[i] = pickJob(civ, c, i);
          return;
        }
        const s = findSite(civ, c, job, i);
        if (s) {
          ents.tx[i] = s.x;
          ents.ty[i] = s.y;
          ents.state[i] = ST_TO_WORK;
          ents.timer[i] = 1500;
          return;
        }
        // Nothing of the kind nearby any more (felled, flooded, built over, or every stretch of
        // bank taken; a town with too many fishers sends the extra ones to other work).
        ents.job[i] = pickJob(civ, c, i);
      }
      // Somewhere else in town: a random point, inward when they have strayed.
      const far = Math.hypot(ents.x[i] - civ.x[c], ents.y[i] - civ.y[c]) > R;
      const k = far ? 0.5 : 0.95;
      ents.tx[i] = civ.x[c] + rng.range(-R, R) * k;
      ents.ty[i] = civ.y[c] + rng.range(-R, R) * k * 0.8;
      ents.state[i] = ST_STROLL;
      ents.timer[i] = 600;
      return;
    }
    case ST_STROLL:
    case ST_ROAM: {
      if (steer(i, ents.tx[i], ents.ty[i], speed) < 0.3 || ents.timer[i] === 0) {
        // Arrived: a wanderer far from home turns back after a rest.
        ents.state[i] = ST_REST;
        ents.timer[i] = (st === ST_ROAM ? 120 : 40) + rng.int(hasTrait(civ, i, "lazy") ? 420 : 200);
        if (st === ST_ROAM) {
          ents.tx[i] = civ.x[c];
          ents.ty[i] = civ.y[c];
        }
      }
      return;
    }
    case ST_TO_WORK: {
      if (steer(i, ents.tx[i], ents.ty[i], speed) < 0.25) {
        // The tree went while they walked there (felled by a neighbour, burned, built over).
        if (job === Job.Wood && !treeBeside(civ, ents.x[i], ents.y[i])) {
          ents.state[i] = ST_REST;
          ents.timer[i] = 30;
          return;
        }
        ents.state[i] = ST_WORK;
        ents.timer[i] = 240 + rng.int(hasTrait(civ, i, "lazy") ? 120 : 300);
        ents.vx[i] = rng.chance(0.5) ? 0.001 : -0.001;
        ents.vy[i] = 0;
      } else if (ents.timer[i] === 0) ents.state[i] = ST_REST;
      return;
    }
    case ST_WORK: {
      // The tree was cleared from under the axe (a base or a road went in): find other work.
      if (job === Job.Wood && !treeBeside(civ, ents.x[i], ents.y[i])) {
        ents.state[i] = ST_REST;
        ents.timer[i] = 30;
        return;
      }
      // Face the tree, rock or water while working (a tiny velocity keeps the facing).
      if (ents.timer[i] > 0) return;
      ents.carry[i] = JOB_LOAD[job];
      ents.state[i] = ST_HOME;
      // Each carrier has their own door: anywhere in the inner town, not all on the plaza.
      ents.tx[i] = civ.x[c] + rng.range(-R, R) * 0.55;
      ents.ty[i] = civ.y[c] + rng.range(-R, R) * 0.45;
      ents.timer[i] = 1800;
      return;
    }
    case ST_HOME: {
      if (steer(i, ents.tx[i], ents.ty[i], speed * 0.9) < 0.6 || ents.timer[i] === 0) {
        if (ents.carry[i] && ents.timer[i] > 0) {
          // Goods into the town's stores: a small, visible part of what the town makes.
          const amt = hasTrait(civ, i, "strong") ? 1.2 : 0.8;
          const r = LOAD_RES[ents.carry[i]];
          if (r >= 0) civ.res[c * NR + r] += amt;
        }
        ents.carry[i] = 0;
        ents.state[i] = ST_REST;
        ents.timer[i] = 60 + rng.int(240);
      }
      return;
    }
    default:
      ents.state[i] = ST_REST;
  }
}

/** Night by the same sun as the sky (render/sky.ts sunElevation). */
export function isNight(tick: number): boolean {
  const f = ((tick + DAY_TICKS * 0.3) % DAY_TICKS) / DAY_TICKS;
  return -Math.cos(2 * Math.PI * f) < -0.25;
}

/** Is j an enemy that i (armed) would fight? */
function hostile(civ: Civ, i: number, j: number): boolean {
  const { ents } = civ;
  const a = ents.home[i];
  const b = ents.home[j];
  if (a < 0 || b < 0 || a === b || !civ.alive[a] || !civ.alive[b]) return false;
  const rj = ents.role[j];
  if (rj < Role.Citizen || rj > Role.Raider) return false;
  if (warBetween(civ, a, b)) return rj !== Role.Settler;
  // Raiders fall on anyone of a town they do not count as friends; defenders answer them.
  if (ents.role[i] === Role.Raider) return rj !== Role.Settler && civ.tierBetween(a, b) <= RelTier.Neutral;
  if (ents.role[j] === Role.Raider) return civ.tierBetween(a, b) <= RelTier.Neutral;
  return false;
}

/** Armed people look for an enemy close by and pair off with them. */
export function seekFights(civ: Civ, folk: number[]): void {
  const { ents } = civ;
  for (const i of folk) {
    const r = ents.role[i];
    if ((r !== Role.Soldier && r !== Role.Raider) || ents.foe[i] >= 0 || (i + civ.tick) % 6 !== 0) continue;
    let best = -1;
    let bd = 3.2 * 3.2;
    for (const j of folk) {
      if (j === i || ents.foe[j] >= 0) continue;
      const dx = ents.x[j] - ents.x[i];
      const dy = ents.y[j] - ents.y[i];
      const d = dx * dx + dy * dy;
      if (d < bd && hostile(civ, i, j)) {
        bd = d;
        best = j;
      }
    }
    if (best >= 0) {
      ents.foe[i] = best;
      ents.foe[best] = i;
    }
  }
}

/** Fighting reach: they stand this far apart (tiles), close enough for blows to land. */
const REACH = 1.6;

/**
 * One tick of a fight for i (called for both fighters). Returns false when i is not fighting
 * any more (the foe fell, fled or vanished), so the caller goes on with i's usual business.
 */
export function stepFight(civ: Civ, i: number, base: number, steer: Steer): boolean {
  const { ents, rng } = civ;
  const j = ents.foe[i];
  if (j < 0) return false;
  if (!ents.alive[j] || ents.foe[j] !== i) {
    ents.foe[i] = -1;
    return false;
  }
  const dx = ents.x[j] - ents.x[i];
  const dy = ents.y[j] - ents.y[i];
  const d = Math.hypot(dx, dy);
  if (d > 6) {
    // Lost each other.
    ents.foe[i] = ents.foe[j] = -1;
    return false;
  }
  // Timid citizens run for it when hurt.
  if (ents.role[i] === Role.Citizen && ents.hp[i] <= 2 && hasTrait(civ, i, "timid")) {
    ents.foe[i] = ents.foe[j] = -1;
    return false;
  }
  if (d > REACH + 0.3) {
    // Close in, side by side (east–west), so the blows read. If that spot is water or a wall,
    // take the other side; if neither can be stood on, fight from close by rather than
    // shuffling back and forth at the edge.
    let side = dx >= 0 ? -1 : 1;
    if (!walkable(civ.world, ents.x[j] + side * REACH, ents.y[j])) side = -side;
    const free = walkable(civ.world, ents.x[j] + side * REACH, ents.y[j]);
    if (free || d > REACH + 1.4) {
      steer(i, ents.x[j] + side * REACH, ents.y[j], base * 1.1);
      return true;
    }
  }
  // Face the foe; blows every 12–19 ticks.
  ents.vx[i] = dx >= 0 ? 0.001 : -0.001;
  ents.vy[i] = 0;
  if ((civ.tick + i * 7) % (12 + (i % 8)) !== 0) return true;
  const people = Math.max(0, peopleOfSpecies(ents.species[i]));
  const atk = PEOPLES[people]?.war.attack ?? 1;
  const armed = ents.role[i] === Role.Soldier || ents.role[i] === Role.Raider;
  let hit = (armed ? 0.55 : 0.3) * Math.min(1.5, atk);
  if (hasTrait(civ, i, "brave")) hit += 0.08;
  if (!rng.chance(hit)) return true;
  const dmg = 1 + rng.int(armed ? 3 : 2) + (hasTrait(civ, i, "strong") ? 1 : 0);
  ents.hp[j] = Math.max(0, ents.hp[j] - dmg);
  if (ents.hp[j] > 0) return true;
  // The foe falls.
  ents.kills[i] = Math.min(255, ents.kills[i] + 1);
  ents.foe[i] = -1;
  const hj = ents.home[j];
  if (ents.role[j] === Role.Citizen && hj >= 0 && civ.alive[hj]) {
    civ.citizens[hj] = Math.max(0, civ.citizens[hj] - 1);
    civ.pop[hj] = Math.max(1, civ.pop[hj] - 1);
  }
  if (ents.kills[i] === 5 && ents.home[i] >= 0) {
    civ.log("hero", `${nameOf(civ, i)} of ${civ.name(ents.home[i])} has felled five foes.`, ents.home[i]);
  }
  if (ents.role[j] === Role.Soldier && hj >= 0) countFallen(civ, hj);
  ents.kill(j);
  return true;
}

/** What the inspect panel shows about a person. */
export function personInfo(civ: Civ, i: number): NonNullable<import("./types").EntityInfo["person"]> {
  const { ents } = civ;
  const role = ents.role[i];
  const job = ents.job[i] as Job;
  const st = ents.state[i];
  const foe = ents.foe[i];
  let doing: string;
  if (foe >= 0 && ents.alive[foe]) doing = `fighting ${nameOf(civ, foe)}`;
  else if (role === Role.Soldier) doing = ents.state[i] === 2 ? "marching home" : "marching to war";
  else if (role === Role.Raider) doing = ents.state[i] === 2 ? "riding home with the loot" : "out raiding";
  else if (role === Role.Settler) doing = "looking for a place to settle";
  else if (st === ST_WORK) doing = ["", "chopping wood", "digging ore", "tending the fields", "fishing", "", "cutting stone"][job] ?? "working";
  else if (st === ST_TO_WORK) doing = ["", "off to the woods", "off to the mine", "off to the fields", "off to fish", "", "off to the quarry"][job] ?? "off to work";
  else if (st === ST_INDOORS) doing = "heading indoors";
  else if (st === ST_HOME) doing = `carrying ${LOAD_NAMES[ents.carry[i]] || "goods"} home`;
  else if (st === ST_ROAM) doing = "out wandering";
  else if (st === ST_REST) doing = "resting";
  else doing = "strolling through town";
  const carry = ents.carry[i];
  // The nation's ruler: who they are comes from the polity.
  const home = ents.home[i];
  const pol = role === Role.Citizen && home >= 0 ? civ.politics.polityOf(home) : undefined;
  if (pol && (job === Job.Ruler || job === Job.Guard)) {
    const war = warOf(civ, home);
    const foe = war ? sideName(civ, war.w, (3 - war.side) as 1 | 2) : "";
    if (job === Job.Ruler) {
      return {
        name: pol.leader.name,
        age: Math.floor(pol.leader.age),
        traits: traitsOf(personSeed(civ, i)),
        job: `${govTitle(pol)} of the ${PEOPLES[pol.people]?.name ?? pol.name}`,
        doing: foe ? (ents.state[i] === ST_RALLY ? `rallying the troops against ${foe}` : `going out to rally the troops against ${foe}`) : `holding court in ${civ.name(home)}`,
        kills: ents.kills[i],
        health: ents.hp[i],
        carrying: "",
        ruler: true,
      };
    }
    return {
      name: nameOf(civ, i), age: Math.floor(ageOf(civ, i)), traits: traitsOf(personSeed(civ, i)),
      job: `Royal guard of ${pol.leader.name}`, doing: foe ? "guarding the ruler in wartime" : "guarding the ruler",
      kills: ents.kills[i], health: ents.hp[i], carrying: "",
    };
  }
  return {
    name: nameOf(civ, i),
    age: Math.floor(ageOf(civ, i)),
    traits: traitsOf(personSeed(civ, i)),
    job: role === Role.Citizen ? JOB_NAMES[job] : ["", "Citizen", "Settler", "Soldier", "Raider"][role],
    doing,
    kills: ents.kills[i],
    health: ents.hp[i],
    carrying: carry ? LOAD_NAMES[carry] : "",
  };
}
