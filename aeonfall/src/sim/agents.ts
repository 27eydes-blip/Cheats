import { SPECIES } from "../content/species";
import { Ground, isWater } from "./constants";
import type { Rng } from "./rng";
import { Cover } from "./seasons";
import type { EntityPool, World } from "./world";

export const enum AgentState {
  Wander = 0,
  Idle = 1,
}

export function habitatOk(world: World, species: number, x: number, y: number): boolean {
  // Floor, not `| 0`: truncation would map -0.1 to tile 0 and let creatures leave the map.
  if (!(x >= 0 && y >= 0 && x < world.w && y < world.h)) return false;
  const tx = Math.floor(x);
  const ty = Math.floor(y);
  const i = ty * world.w + tx;
  const g = world.ground[i];
  if (g === Ground.Lava) return false;
  const r = world.river[i];
  if (SPECIES[species].habitat === "water") return isWater(g) || r > 0;
  // Land creatures ford small streams and cross frozen rivers, but not big rivers or lakes.
  if (isWater(g)) return false;
  return r <= 1 || world.cover[i] === Cover.Ice;
}

/** Basic wandering movement. Later milestones replace this with needs-driven behaviour. */
export function stepAgents(world: World, ents: EntityPool, rng: Rng): void {
  const { x, y, px, py, vx, vy, alive, species, timer, state, age, energy } = ents;
  for (let i = 0; i < ents.hi; i++) {
    if (!alive[i] || ents.role[i]) continue; // folk and vehicles are moved by the civ systems
    px[i] = x[i];
    py[i] = y[i];
    age[i] += 1;
    const sp = species[i];
    const tx = x[i] | 0;
    const ty = y[i] | 0;
    const g = world.ground[ty * world.w + tx];
    if (g === Ground.Lava) {
      ents.kill(i);
      continue;
    }
    if (!habitatOk(world, sp, x[i], y[i])) {
      energy[i] -= 0.004;
      if (energy[i] <= 0) {
        ents.kill(i);
        continue;
      }
    } else if (energy[i] < 1) {
      energy[i] = Math.min(1, energy[i] + 0.002);
    }

    if (timer[i] === 0) {
      timer[i] = 20 + rng.int(90);
      if (rng.chance(0.3)) {
        state[i] = AgentState.Idle;
        vx[i] = 0;
        vy[i] = 0;
      } else {
        state[i] = AgentState.Wander;
        const a = rng.next() * Math.PI * 2;
        vx[i] = Math.cos(a);
        vy[i] = Math.sin(a);
      }
    } else {
      timer[i]--;
    }
    if (state[i] !== AgentState.Wander) continue;

    const s = SPECIES[sp].speed;
    const nx = x[i] + vx[i] * s;
    const ny = y[i] + vy[i] * s;
    // Allow moving if the target tile is good, or if we're already stranded (to escape).
    if (habitatOk(world, sp, nx, ny) || !habitatOk(world, sp, x[i], y[i])) {
      if (nx >= 0 && ny >= 0 && nx < world.w && ny < world.h) {
        x[i] = nx;
        y[i] = ny;
        continue;
      }
    }
    vx[i] = -vx[i];
    vy[i] = -vy[i];
    timer[i] = 10 + rng.int(30);
  }
}
