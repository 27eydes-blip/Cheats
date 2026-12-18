/**
 * Movement for folk and vehicles: citizens potter around their city, settlers trek to their site,
 * soldiers and raiders march, caravans follow roads and ships follow sea lanes. Terrain, roads,
 * snow and floods change their speed (land.ts moveMul).
 */
import { SPECIES, SHIP_SPECIES, peopleOfSpecies } from "../../content/species";
import { Ground } from "../constants";
import { Cover } from "../seasons";
import type { Civ } from "./civ";
import { moveMul, nearestLand, walkable } from "./land";
import { Role } from "./types";
import { Job, ST_HOME, ST_INDOORS, ST_REST, ST_ROAM, ST_STROLL, ST_TO_WORK, ST_WORK, ageOf, walkerCap, personSeed, seekFights, stepCitizen, stepFight } from "./people";
import { stepGuard, stepRuler } from "./court";
import { seaLane, stepSoldierAtWar } from "./battle";
import { warOf } from "./war";
import type { World } from "../world";

const TURNS = [0, 0.7, -0.7, 1.4, -1.4, 2.1, -2.1];
const STRAIGHT = [0];
/** navOn value: no way closer to this target; hold still until the target changes. */
export const NAV_HOLD = 2;

function peopleOf(sp: number): number {
  return peopleOfSpecies(sp);
}

/** Ticks without getting any closer before a walker looks for a way around. */
export const STUCK_TICKS = 30;
/** How far (tiles) a walker searches for a way around an obstacle. */
const DETOUR_R = 40;
const DW = DETOUR_R * 2 + 1;
const bfsPrev = new Int32Array(DW * DW);
const bfsQ = new Int32Array(DW * DW);

/**
 * Breadth-first search over walkable tiles around (x, y) toward (tx, ty). Returns a waypoint a few
 * tiles along the way (toward the target, or toward the reachable tile nearest it), or null when
 * no reachable tile is closer to the target than where the walker stands.
 */
export function detour(world: World, x: number, y: number, tx: number, ty: number): { x: number; y: number; reach: boolean; gx: number; gy: number } | null {
  const x0 = Math.floor(x) - DETOUR_R;
  const y0 = Math.floor(y) - DETOUR_R;
  bfsPrev.fill(-2);
  const s = DETOUR_R * DW + DETOUR_R;
  bfsPrev[s] = -1;
  let head = 0;
  let tail = 0;
  bfsQ[tail++] = s;
  const gx = Math.floor(tx);
  const gy = Math.floor(ty);
  let best = s;
  let bestD = Math.hypot(gx - Math.floor(x), gy - Math.floor(y));
  while (head < tail) {
    const k = bfsQ[head++];
    const kx = k % DW;
    const ky = (k / DW) | 0;
    const d = Math.hypot(x0 + kx - gx, y0 + ky - gy);
    if (d < bestD - 0.01) {
      bestD = d;
      best = k;
      if (d < 0.5) break;
    }
    for (let dir = 0; dir < 4; dir++) {
      const nx = kx + (dir === 0 ? 1 : dir === 1 ? -1 : 0);
      const ny = ky + (dir === 2 ? 1 : dir === 3 ? -1 : 0);
      if (nx < 0 || ny < 0 || nx >= DW || ny >= DW) continue;
      const n = ny * DW + nx;
      if (bfsPrev[n] !== -2) continue;
      if (!walkable(world, x0 + nx + 0.5, y0 + ny + 0.5)) continue;
      bfsPrev[n] = k;
      bfsQ[tail++] = n;
    }
  }
  if (best === s) return null;
  // Walk back from the goal to list the path, walker end last.
  const path: number[] = [];
  for (let k = best; k !== -1 && k !== s; k = bfsPrev[k]) path.push(k);
  // The furthest of the next 12 path tiles the walker can walk to in a straight line.
  let w = path[path.length - 1];
  for (let k = path.length - 2; k >= Math.max(0, path.length - 12); k--) {
    const c = path[k];
    if (!clearLine(world, x, y, x0 + (c % DW) + 0.5, y0 + ((c / DW) | 0) + 0.5, 20)) break;
    w = c;
  }
  return { x: x0 + (w % DW) + 0.5, y: y0 + ((w / DW) | 0) + 0.5, reach: bestD < 0.5, gx: x0 + (best % DW) + 0.5, gy: y0 + ((best / DW) | 0) + 0.5 };
}

/** Is the straight way from (x, y) toward (tx, ty) dry land for the next `max` tiles? */
function clearLine(world: World, x: number, y: number, tx: number, ty: number, max: number): boolean {
  const d = Math.hypot(tx - x, ty - y);
  const n = Math.ceil(Math.min(d, max) / 0.5);
  for (let k = 1; k <= n; k++) {
    const f = (k * 0.5) / Math.max(d, 1e-6);
    if (!walkable(world, x + (tx - x) * f, y + (ty - y) * f)) return false;
  }
  return true;
}

function setDetour(civ: Civ, i: number, x: number, y: number): void {
  civ.navDx[i] = x;
  civ.navDy[i] = y;
  civ.navOn[i] = 1;
  civ.navStuck[i] = 0;
  civ.navBest[i] = Math.hypot(x - civ.ents.x[i], y - civ.ents.y[i]);
}

/** One step toward (tx, ty) by greedy steering; returns the remaining distance. */
function stepToward(civ: Civ, i: number, tx: number, ty: number, people: number, speedBase: number): number {
  const { ents, world } = civ;
  const x = ents.x[i];
  const y = ents.y[i];
  const dx = tx - x;
  const dy = ty - y;
  const d = Math.hypot(dx, dy);
  if (d < 0.05) return d;
  const sp = Math.min(d, speedBase * moveMul(world, people, x, y));
  const a0 = Math.atan2(dy, dx);
  // Check the target tile before every step: walkers only ever step onto land. Within a tile
  // of the goal only the straight step counts: sidestepping there just shuffles back and forth.
  // Turning round an obstacle, keep to the side nearest the last heading, so a walker slides
  // along a shore or wall instead of zig-zagging.
  const turns = d < 1 ? STRAIGHT : TURNS;
  const hx = ents.vx[i];
  const hy = ents.vy[i];
  // A sidestep that doubles back on the last step is never taken: in a pocket that only made
  // the walker ping-pong. It waits instead, and the stuck logic finds a way round or a new errand.
  const heading = hx * hx + hy * hy > 0.25;
  const back = (a: number) => heading && Math.cos(a) * hx + Math.sin(a) * hy < -0.3;
  for (let k = 0; k < turns.length; k++) {
    let a = a0 + turns[k];
    let nx = Math.fround(x + Math.cos(a) * sp);
    let ny = Math.fround(y + Math.sin(a) * sp);
    let ok = walkable(world, nx, ny) && (turns[k] === 0 || !back(a));
    if (turns[k] !== 0) {
      // The pair (+t, -t): try the one closer to the last heading first.
      const b = a0 - turns[k];
      const bx = Math.fround(x + Math.cos(b) * sp);
      const by = Math.fround(y + Math.sin(b) * sp);
      const okB = walkable(world, bx, by) && !back(b);
      if (okB && (!ok || Math.cos(b) * hx + Math.sin(b) * hy > Math.cos(a) * hx + Math.sin(a) * hy)) {
        a = b;
        nx = bx;
        ny = by;
        ok = true;
      }
      k++; // the pair is done
    }
    if (ok) {
      ents.x[i] = nx;
      ents.y[i] = ny;
      ents.vx[i] = Math.cos(a);
      ents.vy[i] = Math.sin(a);
      // Citizens keep their own day plan (people.ts); others are simply on the move.
      if (ents.role[i] !== Role.Citizen) ents.state[i] = ents.state[i] === 2 ? 2 : 0;
      return d - sp;
    }
  }
  return d;
}

/**
 * Step toward (tx, ty), steering around obstacles. Returns remaining distance.
 * A walker that stops getting closer (a lake or cliff in the way, a dead-end pocket) searches for
 * a way around and follows it; if there is none, a citizen gives up and picks something else to do.
 */
export function steer(civ: Civ, i: number, tx: number, ty: number, people: number, speedBase: number): number {
  const { ents } = civ;
  const x0 = ents.x[i];
  const y0 = ents.y[i];
  const d = navigate(civ, i, tx, ty, people, speedBase);
  // Backstop: a citizen on the move who has not stirred for three seconds gives up on this errand.
  if (ents.x[i] !== x0 || ents.y[i] !== y0 || d < 0.3) civ.navIdle[i] = 0;
  else if (++civ.navIdle[i] > STUCK_TICKS * 3) {
    civ.navIdle[i] = 0;
    if (civ.navOn[i] !== NAV_HOLD) civ.navOn[i] = 0;
    const st = ents.state[i];
    if (ents.role[i] === Role.Citizen && (st === ST_STROLL || st === ST_ROAM || st === ST_TO_WORK || st === ST_HOME)) {
      if (st === ST_HOME) return 0;
      ents.state[i] = ST_REST;
      ents.timer[i] = 20;
      return 1e9;
    }
  }
  return d;
}

function navigate(civ: Civ, i: number, tx: number, ty: number, people: number, speedBase: number): number {
  const { ents } = civ;
  const d = Math.hypot(tx - ents.x[i], ty - ents.y[i]);
  if (civ.navTx[i] !== Math.fround(tx) || civ.navTy[i] !== Math.fround(ty)) {
    // A new target: start afresh.
    civ.navTx[i] = tx;
    civ.navTy[i] = ty;
    civ.navBest[i] = d;
    civ.navStuck[i] = 0;
    civ.navOn[i] = 0;
  }
  if (civ.navOn[i] === NAV_HOLD) return d;
  if (civ.navOn[i]) {
    const left = stepToward(civ, i, civ.navDx[i], civ.navDy[i], people, speedBase);
    const toTarget = Math.hypot(tx - ents.x[i], ty - ents.y[i]);
    if (left < 0.4) {
      // At the waypoint: carry on round the obstacle until the way ahead is clear.
      civ.navStuck[i] = 0;
      civ.navOn[i] = 0;
      civ.navBest[i] = toTarget;
      if (!clearLine(civ.world, ents.x[i], ents.y[i], tx, ty, DETOUR_R * 1.5)) {
        const w = detour(civ.world, ents.x[i], ents.y[i], tx, ty);
        if (w && (w.reach || Math.hypot(w.gx - ents.x[i], w.gy - ents.y[i]) > 3)) setDetour(civ, i, w.x, w.y);
      }
    } else if (left < civ.navBest[i] - 0.02) {
      civ.navBest[i] = left;
      civ.navStuck[i] = 0;
    } else if (++civ.navStuck[i] > STUCK_TICKS) {
      civ.navOn[i] = 0;
      civ.navStuck[i] = 0;
      civ.navBest[i] = toTarget;
    }
    // Never reads as arrived while still on the way round (callers test < 0.25 … < 1.5).
    return Math.max(1.6, toTarget);
  }
  const left = stepToward(civ, i, tx, ty, people, speedBase);
  if (left < civ.navBest[i] - 0.02) {
    civ.navBest[i] = left;
    civ.navStuck[i] = 0;
    return left;
  }
  if (left < 0.05 || ++civ.navStuck[i] < STUCK_TICKS) return left;
  civ.navStuck[i] = 0;
  const w = detour(civ.world, ents.x[i], ents.y[i], tx, ty);
  // Only a shore or a cliff edge a few steps on and the target still out of reach: not worth it.
  if (w && (w.reach || Math.hypot(w.gx - ents.x[i], w.gy - ents.y[i]) > 3)) {
    setDetour(civ, i, w.x, w.y);
    return left;
  }
  // No way closer from here.
  const st = ents.state[i];
  if (ents.role[i] === Role.Citizen && (st === ST_STROLL || st === ST_ROAM || st === ST_TO_WORK || st === ST_HOME)) {
    if (st === ST_HOME) return 0; // close enough: drop the load here
    ents.state[i] = ST_REST;
    ents.timer[i] = 20;
    return 1e9;
  }
  // Nowhere closer to go: stand still until given a new target (stepping on would only
  // shuffle back and forth along the edge).
  civ.navBest[i] = left;
  civ.navOn[i] = NAV_HOLD;
  return left;
}

/** Advance along a path of tile indices; returns true at the end. `fwd` = direction. */
function followPath(civ: Civ, i: number, path: ArrayLike<number>, speed: number, fwd: boolean): boolean {
  const { ents, world } = civ;
  let k = ents.timer[i];
  if (k >= path.length) k = path.length - 1;
  const idx = path[fwd ? k : path.length - 1 - k];
  // Ships wait for the ice to break.
  if (world.cover[idx] === Cover.Ice) return false;
  const tx = (idx % world.w) + 0.5;
  const ty = Math.floor(idx / world.w) + 0.5;
  const dx = tx - ents.x[i];
  const dy = ty - ents.y[i];
  const d = Math.hypot(dx, dy);
  const onWater = ents.species[i] === SHIP_SPECIES;
  if (d <= speed) {
    if (!onWater && !walkable(world, tx, ty)) return false;
    ents.x[i] = tx;
    ents.y[i] = ty;
    if (k >= path.length - 1) return true;
    ents.timer[i] = k + 1;
  } else {
    const nx = Math.fround(ents.x[i] + (dx / d) * speed);
    const ny = Math.fround(ents.y[i] + (dy / d) * speed);
    // The path was flooded under it: wait on land until the water goes or the route is rebuilt.
    if (!onWater && !walkable(world, nx, ny)) return false;
    ents.x[i] = nx;
    ents.y[i] = ny;
    ents.vx[i] = dx / d;
    ents.vy[i] = dy / d;
  }
  return false;
}

/**
 * A troop ship (a Soldier with the ship species): carries ents.carry soldiers of town c from
 * its shore to the beach by the front (battle.ts seaLane), lands them there, and sails home.
 * ents.tx is the war's id, ents.ty the front town at launch; ents.timer is the step on the way.
 */
function stepTroopShip(civ: Civ, i: number, c: number, base: number): void {
  const { ents } = civ;
  const war = civ.wars.find((w) => w.id === ents.tx[i]);
  const lane = war && c >= 0 && civ.alive[c] ? seaLane(civ, war, c, ents.ty[i]) : null;
  if (!lane) {
    ents.kill(i); // the war is over (or the way is gone): the ship sails out of sight
    return;
  }
  if (ents.state[i] === 2) {
    if (followPath(civ, i, lane, base, false)) ents.kill(i); // home again
    return;
  }
  if (!followPath(civ, i, lane, base, true)) return;
  // At the beach: the soldiers wade ashore and march on the enemy.
  const land = nearestLand(civ.world, ents.x[i], ents.y[i], 3);
  if (land && ents.carry[i] > 0) civ.spawnTroops(c, Role.Soldier, war!.fx, war!.fy, ents.carry[i], 0, false, land);
  ents.carry[i] = 0;
  ents.state[i] = 2;
  ents.timer[i] = 0;
}

export function stepFolk(civ: Civ): void {
  const { ents, world, rng } = civ;
  // People on foot (not ships) pair off for fights.
  const folk: number[] = [];
  for (let i = 0; i < ents.hi; i++) if (ents.alive[i] && ents.role[i] >= Role.Citizen && ents.role[i] <= Role.Raider && ents.species[i] !== SHIP_SPECIES) folk.push(i);
  seekFights(civ, folk);
  const steerFn = (i: number, tx: number, ty: number, speed: number) => steer(civ, i, tx, ty, peopleOf(ents.species[i]), speed);
  // Each capital's ruler, for the guards to follow.
  const rulerOf = new Int32Array(civ.alive.length).fill(-1);
  for (const i of folk) if (ents.job[i] === Job.Ruler && ents.role[i] === Role.Citizen && ents.home[i] >= 0) rulerOf[ents.home[i]] = i;
  for (let i = 0; i < ents.hi; i++) {
    if (!ents.alive[i]) continue;
    const role = ents.role[i];
    if (!role) continue;
    ents.px[i] = ents.x[i];
    ents.py[i] = ents.y[i];
    ents.age[i] += 1;
    if (role === Role.Force) continue; // warships, aircraft and war machines: sim/civ/military.ts
    const sp = ents.species[i];
    const base = SPECIES[sp].speed;
    const tile = Math.floor(ents.y[i]) * world.w + Math.floor(ents.x[i]);
    if (world.ground[tile] === Ground.Lava) {
      ents.kill(i);
      continue;
    }
    const people = peopleOf(sp);
    // Anyone on foot who ends up on water (the land sank, a flood, a spawn) goes to the nearest land.
    if (sp !== SHIP_SPECIES && !walkable(world, ents.x[i], ents.y[i])) {
      const land = nearestLand(world, ents.x[i], ents.y[i]);
      if (!land) {
        ents.kill(i);
        continue;
      }
      ents.x[i] = ents.px[i] = land.x;
      ents.y[i] = ents.py[i] = land.y;
    }
    switch (role) {
      case Role.Citizen: {
        const c = ents.home[i];
        if (c < 0 || !civ.alive[c]) {
          ents.kill(i);
          break;
        }
        // The ruler and their guards: their own day (sim/civ/court.ts).
        const job = ents.job[i];
        if (job === Job.Ruler || job === Job.Guard) {
          if (stepFight(civ, i, base, steerFn)) break;
          if (job === Job.Ruler) stepRuler(civ, i, c, base, steerFn);
          else stepGuard(civ, i, c, base, steerFn, rulerOf[c]);
          break;
        }
        // On the way indoors (no longer shown): walk to the door, then step inside.
        if (ents.state[i] === ST_INDOORS) {
          if (steer(civ, i, ents.tx[i], ents.ty[i], people, base * 0.9) < 0.8 || --ents.timer[i] <= 0) ents.kill(i);
          break;
        }
        // More walkers than the town shows now: one goes home and inside (never vanishes in
        // the street). The town's headcount (pop) is unchanged.
        const want = walkerCap(civ, c);
        if (civ.citizens[c] > want + 2 && ents.age[i] % 97 === 0) {
          civ.citizens[c]--;
          goIndoors(civ, i, c);
          break;
        }
        // Old age: the walker goes home for good and a younger one will take their place.
        if (ents.age[i] % 97 === 0 && ageOf(civ, i) > 62 + (personSeed(civ, i) % 24)) {
          civ.citizens[c]--;
          goIndoors(civ, i, c);
          break;
        }
        if (stepFight(civ, i, base, steerFn)) break;
        stepCitizen(civ, i, c, base, steerFn);
        break;
      }
      case Role.Settler: {
        const band = civ.bandById(ents.home[i]);
        if (!band) {
          ents.kill(i);
          break;
        }
        const d = steer(civ, i, ents.tx[i], ents.ty[i], people, base);
        if (d < 1.2) civ.arriveBand(band, ents.x[i], ents.y[i]);
        else if (ents.age[i] % 600 === 599 && Math.hypot(ents.x[i] - ents.px[i], ents.y[i] - ents.py[i]) < 0.001) {
          // Stuck: try settling right here.
          band.x = ents.x[i];
          band.y = ents.y[i];
          civ.arriveBand(band, ents.x[i], ents.y[i]);
        }
        break;
      }
      case Role.Soldier:
      case Role.Raider: {
        const c = ents.home[i];
        if (sp !== SHIP_SPECIES && stepFight(civ, i, base, steerFn)) break;
        if (sp === SHIP_SPECIES) {
          stepTroopShip(civ, i, c, base);
          break;
        }
        if (ents.state[i] === 2) {
          // Home (or no way home from here): the march is over.
          if (c < 0 || !civ.alive[c] || steer(civ, i, ents.tx[i], ents.ty[i], people, base) < 1.5 || civ.navOn[i] === NAV_HOLD) ents.kill(i);
          break;
        }
        // At war: hunt the enemy, storm the town, or hold the field (sim/civ/battle.ts).
        if (role === Role.Soldier && civ.wars.length) {
          const war = warOf(civ, c);
          if (war) {
            stepSoldierAtWar(civ, i, war.w, war.side, base, (tx, ty, speed) => steer(civ, i, tx, ty, people, speed));
            if (ents.age[i] > 9000) ents.kill(i);
            break;
          }
        }
        const d = steer(civ, i, ents.tx[i], ents.ty[i], people, base * (role === Role.Raider ? 1.4 : 1));
        if (d < 1 || civ.navOn[i] === NAV_HOLD) {
          // Arrived (or as close as the land allows): mill about, on spots that can be stood on.
          for (let t = 0; t < 4; t++) {
            const nx = ents.x[i] + rng.range(-2, 2);
            const ny = ents.y[i] + rng.range(-2, 2);
            if (!walkable(world, nx, ny)) continue;
            ents.tx[i] = nx;
            ents.ty[i] = ny;
            break;
          }
        }
        if (ents.age[i] > 6000) ents.kill(i);
        break;
      }
      case Role.Caravan:
      case Role.Ship: {
        const r = civ.routeById(ents.home[i]);
        if (!r) {
          ents.kill(i);
          break;
        }
        const fwd = ents.state[i] === 0;
        const speed = base * (role === Role.Caravan ? moveMul(world, 0, ents.x[i], ents.y[i]) * 0.9 : 1);
        if (followPath(civ, i, r.path, speed, fwd)) {
          civ.exchange(r);
          ents.state[i] = fwd ? 3 : 0;
          ents.timer[i] = 0;
        }
        break;
      }
    }
  }
  if (civ.tick % 3 === 0) spreadOut(civ);
  // Every route has one carrier on it.
  for (const r of civ.routes) {
    if (r.carrier < 0 || !ents.alive[r.carrier] || ents.home[r.carrier] !== r.id || ents.role[r.carrier] < Role.Caravan) civ.spawnCarrier(r);
  }
}

/** Closest two standing people may be (tiles) before they step apart. */
const PERSONAL_SPACE = 1.1;

/**
 * People step apart so a crowd never piles onto one spot: those standing still (resting,
 * working) a little more, walkers a little less. Only citizens and settlers, only onto land.
 */
function spreadOut(civ: Civ): void {
  const { ents, world } = civ;
  // Bucket by 4-tile cells so each person only checks their neighbours.
  const cells = new Map<number, number[]>();
  for (let i = 0; i < ents.hi; i++) {
    if (!ents.alive[i] || (ents.role[i] !== Role.Citizen && ents.role[i] !== Role.Settler) || ents.foe[i] >= 0) continue;
    const key = (Math.floor(ents.y[i] / 4) << 12) | Math.floor(ents.x[i] / 4);
    let b = cells.get(key);
    if (!b) cells.set(key, (b = []));
    b.push(i);
  }
  const R2 = PERSONAL_SPACE * PERSONAL_SPACE;
  for (const [key, b] of cells) {
    const cx = key & 4095;
    const cy = key >> 12;
    for (const i of b) {
      // Someone at work holds their place by the tree, rock or water (others step around them).
      if (ents.state[i] === ST_WORK && ents.role[i] === Role.Citizen) continue;
      // Walkers are nudged aside more gently than those standing still.
      const walking = ents.x[i] !== ents.px[i] || ents.y[i] !== ents.py[i];
      let fx = 0;
      let fy = 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const o = cells.get(((cy + dy) << 12) | (cx + dx));
          if (!o) continue;
          for (const j of o) {
            if (j === i) continue;
            const ex = ents.x[i] - ents.x[j];
            const ey = ents.y[i] - ents.y[j];
            const d2 = ex * ex + ey * ey;
            if (d2 >= R2) continue;
            // Exactly on top of each other: part by slot order.
            if (d2 < 1e-6) {
              fx += i < j ? 0.5 : -0.5;
              continue;
            }
            const d = Math.sqrt(d2);
            fx += (ex / d) * (PERSONAL_SPACE - d);
            fy += (ey / d) * (PERSONAL_SPACE - d);
          }
        }
      }
      if (!fx && !fy) continue;
      if (walking) {
        // A walker is eased aside, never pushed back against their own step (a shove bigger
        // than a stride made people hop backwards every few ticks).
        const hx = ents.x[i] - ents.px[i];
        const hy = ents.y[i] - ents.py[i];
        const h = Math.hypot(hx, hy);
        const along = (fx * hx + fy * hy) / h;
        if (along < 0) {
          fx -= (along * hx) / h;
          fy -= (along * hy) / h;
        }
        if (!fx && !fy) continue;
      }
      const m = Math.hypot(fx, fy);
      const step = Math.min(walking ? 0.015 : 0.08, m * 0.5);
      const nx = Math.fround(ents.x[i] + (fx / m) * step);
      const ny = Math.fround(ents.y[i] + (fy / m) * step);
      if (walkable(world, nx, ny)) {
        ents.x[i] = nx;
        ents.y[i] = ny;
      }
    }
  }
}

/** Send a walker to a door in the inner town; they leave the map when they get there. */
function goIndoors(civ: Civ, i: number, c: number): void {
  const { ents } = civ;
  const R = Math.max(2, civ.radius(c) * 0.4);
  const h = personSeed(civ, i);
  ents.state[i] = ST_INDOORS;
  ents.foe[i] = -1;
  ents.carry[i] = 0;
  ents.tx[i] = civ.x[c] + (((h & 255) / 255) * 2 - 1) * R;
  ents.ty[i] = civ.y[c] + ((((h >>> 8) & 255) / 255) * 2 - 1) * R * 0.8;
  ents.timer[i] = 600;
}
