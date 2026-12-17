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
import { ageOf, personSeed, seekFights, stepCitizen, stepFight } from "./people";

const TURNS = [0, 0.7, -0.7, 1.4, -1.4, 2.1, -2.1];

function peopleOf(sp: number): number {
  return peopleOfSpecies(sp);
}

/** Step toward (tx, ty), steering around obstacles. Returns remaining distance. */
function steer(civ: Civ, i: number, tx: number, ty: number, people: number, speedBase: number): number {
  const { ents, world } = civ;
  const x = ents.x[i];
  const y = ents.y[i];
  const dx = tx - x;
  const dy = ty - y;
  const d = Math.hypot(dx, dy);
  if (d < 0.05) return d;
  const sp = Math.min(d, speedBase * moveMul(world, people, x, y));
  const a0 = Math.atan2(dy, dx);
  // Check the target tile before every step: walkers only ever step onto land.
  for (const t of TURNS) {
    const a = a0 + t;
    // Rounded as stored (Float32Array), so the checked tile is the tile it lands on.
    const nx = Math.fround(x + Math.cos(a) * sp);
    const ny = Math.fround(y + Math.sin(a) * sp);
    if (walkable(world, nx, ny)) {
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

export function stepFolk(civ: Civ): void {
  const { ents, world, rng } = civ;
  // People on foot (not ships) pair off for fights.
  const folk: number[] = [];
  for (let i = 0; i < ents.hi; i++) if (ents.alive[i] && ents.role[i] >= Role.Citizen && ents.role[i] <= Role.Raider && ents.species[i] !== SHIP_SPECIES) folk.push(i);
  seekFights(civ, folk);
  const steerFn = (i: number, tx: number, ty: number, speed: number) => steer(civ, i, tx, ty, peopleOf(ents.species[i]), speed);
  for (let i = 0; i < ents.hi; i++) {
    if (!ents.alive[i]) continue;
    const role = ents.role[i];
    if (!role) continue;
    ents.px[i] = ents.x[i];
    ents.py[i] = ents.y[i];
    ents.age[i] += 1;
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
        // Too many citizens for the city's size now: let one go.
        const want = Math.max(1, Math.min(4 + civ.tier[c] * 3, Math.round(civ.pop[c] / 5)));
        if (civ.citizens[c] > want + 2 && ents.age[i] % 97 === 0) {
          civ.citizens[c]--;
          ents.kill(i);
          break;
        }
        // Old age: the walker is gone and a younger one will take their place.
        if (ents.age[i] % 97 === 0 && ageOf(civ, i) > 62 + (personSeed(civ, i) % 24)) {
          civ.citizens[c]--;
          ents.kill(i);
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
          const war = civ.wars.find((w) => w.id === ents.tx[i]);
          if (!war || ents.state[i] === 2) {
            ents.kill(i); // warships sail out of sight when the war ends
            break;
          }
          followPath(civ, i, war.path, base, true);
          break;
        }
        if (ents.state[i] === 2) {
          if (c < 0 || !civ.alive[c] || steer(civ, i, ents.tx[i], ents.ty[i], people, base) < 1.5) ents.kill(i);
          break;
        }
        const d = steer(civ, i, ents.tx[i], ents.ty[i], people, base * (role === Role.Raider ? 1.4 : 1));
        if (d < 1) {
          // Arrived: mill about the target.
          ents.tx[i] += rng.range(-2, 2);
          ents.ty[i] += rng.range(-2, 2);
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
      const m = Math.hypot(fx, fy);
      const step = Math.min(walking ? 0.05 : 0.08, m * 0.5);
      const nx = Math.fround(ents.x[i] + (fx / m) * step);
      const ny = Math.fround(ents.y[i] + (fy / m) * step);
      if (walkable(world, nx, ny)) {
        ents.x[i] = nx;
        ents.y[i] = ny;
      }
    }
  }
}
