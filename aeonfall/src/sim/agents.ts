/**
 * Wildlife behaviour (deterministic, worker-side). Every animal follows its species data
 * (src/content/animals.json):
 *  - groups: herds, packs, flocks, schools and swarms follow a leader (ents.home = leader slot);
 *    when the leader flees, the whole group flees with it; when it hunts, the pack closes in;
 *  - predators get hungry, scan for prey they hunt and chase it; prey flee predators they see;
 *  - everyone (except the fireproof) keeps away from lava, fire vents and fire;
 *  - activity: diurnal animals sleep at night, nocturnal ones by day, crepuscular ones at noon;
 *  - seasons: migrants drift south in autumn and north in spring (migrating birds leave for the
 *    winter), hibernators sleep through Frostwane, others grow a winter coat (render only);
 *  - livestock (ents.home = owner city, anchor in tx/ty) stay near their city;
 *  - leaders breed in spring and summer up to the species' population cap; old animals die.
 * A uniform grid rebuilt every tick (O(n)) answers the neighbour queries.
 */
import {
  ANIMAL, type AnimalDef, HABITAT_PREF, HUNTED, IS_PREDATOR, MAX_SPECIES, PRED_OF,
} from "../content/animals";
import { SPECIES } from "../content/species";
import { TICKS_PER_SEASON, TICKS_PER_YEAR, seasonOf } from "./calendar";
import { Feature, Ground, isWater } from "./constants";
import type { Rng } from "./rng";
import { Cover } from "./seasons";
import type { EntityPool, World } from "./world";

/** Turns tried, in order, when an animal's way is blocked (alternating sides, about-turn last). */
const BOUNCE_TURNS = [0.8, -0.8, 1.6, -1.6, 2.4, -2.4, Math.PI];

export const enum AgentState {
  Wander = 0,
  Idle = 1,
  Flee = 2,
  Hunt = 3,
  Sleep = 4,
  /** Migrated away for the winter (not drawn, not simulated). */
  Away = 5,
}

/** Ticks per day (matches the sky's day length). */
export const DAY_TICKS = 3240;
/** Sun elevation in [-1, 1] (same curve as the renderer's sky). */
export function sunAt(tick: number): number {
  const f = ((tick + DAY_TICKS * 0.3) % DAY_TICKS) / DAY_TICKS;
  return -Math.cos(2 * Math.PI * f);
}

export function habitatOk(world: World, species: number, x: number, y: number): boolean {
  // Floor, not `| 0`: truncation would map -0.1 to tile 0 and let creatures leave the map.
  if (!(x >= 0 && y >= 0 && x < world.w && y < world.h)) return false;
  const i = Math.floor(y) * world.w + Math.floor(x);
  const g = world.ground[i];
  const a = ANIMAL[species];
  if (g === Ground.Lava) return !!a?.fireproof;
  const r = world.river[i];
  const move = a ? a.move : SPECIES[species].habitat === "water" ? "water" : "land";
  switch (move) {
    case "air":
      return true;
    case "water":
      return isWater(g) || r > 0;
    case "sea":
      return isWater(g);
    case "deep":
      return g <= Ground.Ocean;
    case "shore":
      return g === Ground.Shallow || r > 0 || !isWater(g);
    default:
      // Land animals ford small streams and cross frozen rivers, but not big rivers or lakes.
      if (isWater(g)) return false;
      return r <= 1 || world.cover[i] === Cover.Ice;
  }
}

/** Is this tile on fire, lava or a fire vent? */
function hot(world: World, x: number, y: number): boolean {
  if (x < 0 || y < 0 || x >= world.w || y >= world.h) return false;
  const i = (y | 0) * world.w + (x | 0);
  return world.ground[i] === Ground.Lava || world.feature[i] === Feature.Vent;
}

const CELL = 8;

export class Ecology {
  private readonly cols: number;
  private readonly rows: number;
  private readonly head: Int32Array;
  private readonly next: Int32Array;
  /** Live animals per species (rebuilt every tick). */
  readonly count = new Int32Array(MAX_SPECIES);
  /** Followers per leader slot (rebuilt every tick). */
  private readonly group: Int16Array;
  /** Statistics for tests and the UI. */
  stats = { kills: 0, births: 0, deaths: 0, fled: 0 };
  private readonly capScale: number;
  /** Fraction of the per-area seed density used (falls on maps past 256²). */
  private readonly seedScale: number;

  constructor(readonly world: World, readonly ents: EntityPool) {
    this.cols = Math.ceil(world.w / CELL);
    this.rows = Math.ceil(world.h / CELL);
    this.head = new Int32Array(this.cols * this.rows);
    this.next = new Int32Array(ents.cap);
    this.group = new Int16Array(ents.cap);
    // Caps grow with the map up to a 256² world, then stay put: a big world is not a zoo, and
    // thousands of animals crowded towns and fields (players asked for far fewer).
    const area = (world.w * world.h) / 65536;
    this.capScale = Math.max(0.25, Math.min(area, 1));
    this.seedScale = this.capScale / Math.max(0.25, area);
  }

  cap(a: AnimalDef): number {
    return Math.max(4, Math.round(a.cap * this.capScale));
  }

  private rebuild(): void {
    const { ents, head, next, group, count } = this;
    head.fill(-1);
    count.fill(0);
    for (let i = 0; i < ents.hi; i++) {
      group[i] = 0;
      if (!ents.alive[i] || ents.role[i]) continue;
      const sp = ents.species[i];
      count[sp]++;
      const c = Math.min(this.rows - 1, Math.floor(ents.y[i] / CELL)) * this.cols + Math.min(this.cols - 1, Math.floor(ents.x[i] / CELL));
      next[i] = head[c];
      head[c] = i;
    }
    for (let i = 0; i < ents.hi; i++) {
      if (!ents.alive[i] || ents.role[i]) continue;
      const l = ents.home[i];
      const a = ANIMAL[ents.species[i]];
      if (l >= 0 && a && a.cls !== "livestock") group[l]++;
    }
  }

  /** Nearest entity within r tiles for which `ok(slot)` holds (−1 if none). */
  nearest(x: number, y: number, r: number, ok: (j: number) => boolean): number {
    const { ents, head, next } = this;
    const c0 = Math.max(0, Math.floor((x - r) / CELL));
    const c1 = Math.min(this.cols - 1, Math.floor((x + r) / CELL));
    const r0 = Math.max(0, Math.floor((y - r) / CELL));
    const r1 = Math.min(this.rows - 1, Math.floor((y + r) / CELL));
    let best = -1;
    let bd = r * r;
    for (let cy = r0; cy <= r1; cy++) {
      for (let cx = c0; cx <= c1; cx++) {
        for (let j = head[cy * this.cols + cx]; j >= 0; j = next[j]) {
          const dx = ents.x[j] - x;
          const dy = ents.y[j] - y;
          const d = dx * dx + dy * dy;
          if (d < bd && ok(j)) {
            bd = d;
            best = j;
          }
        }
      }
    }
    return best;
  }

  /** Is a leader slot valid for follower `i`? */
  private leaderOk(i: number, l: number): boolean {
    const e = this.ents;
    return l >= 0 && l !== i && e.alive[l] === 1 && e.species[l] === e.species[i] && e.role[l] === 0 && e.home[l] < 0;
  }

  step(tick: number, rng: Rng): void {
    this.rebuild();
    const { world, ents } = this;
    const { x, y, px, py, vx, vy, alive, species, timer, state, age, energy, home } = ents;
    const season = seasonOf(tick);
    const sun = sunAt(tick);
    const night = sun < -0.15;
    const noon = sun > 0.75;
    for (let i = 0; i < ents.hi; i++) {
      if (!alive[i] || ents.role[i]) continue; // folk and vehicles are moved by the civ systems
      px[i] = x[i];
      py[i] = y[i];
      age[i] += 1;
      const sp = species[i];
      const a = ANIMAL[sp];
      if (!a) continue;
      const tx = x[i] | 0;
      const ty = y[i] | 0;
      const g = world.ground[ty * world.w + tx];
      if (g === Ground.Lava && !a.fireproof) {
        this.die(i);
        continue;
      }
      if (age[i] > a.life * TICKS_PER_YEAR) {
        this.die(i);
        continue;
      }
      const okHere = habitatOk(world, sp, x[i], y[i]);
      if (!okHere) {
        energy[i] -= 0.004;
      } else if (energy[i] < 1 && !IS_PREDATOR[sp]) {
        energy[i] = Math.min(1, energy[i] + 0.002);
      }
      if (IS_PREDATOR[sp]) energy[i] -= 0.00035; // hunger
      if (energy[i] <= 0) {
        this.die(i);
        continue;
      }
      const livestock = a.cls === "livestock";
      // ---- seasons and the daily rhythm
      const awayNow = a.winter === "migrate" && (a.move === "air" || a.move === "shore") && season === 3;
      if (awayNow) {
        state[i] = AgentState.Away;
        continue;
      }
      if (state[i] === AgentState.Away) state[i] = AgentState.Wander;
      const hibernating = a.winter === "hibernate" && season === 3;
      const sleepy = hibernating || (a.active === "day" && night) || (a.active === "night" && sun > 0.1) || (a.active === "dusk" && noon);
      // ---- threats: predators that hunt us, and fire (checked every 6 ticks, staggered)
      if ((tick + i) % 6 === 0 && state[i] !== AgentState.Hunt) {
        let fx = 0;
        let fy = 0;
        let threat = false;
        if (!a.fireproof) {
          for (let dy = -2; dy <= 2 && !threat; dy++) for (let dx = -2; dx <= 2; dx++) {
            if (hot(world, tx + dx, ty + dy)) {
              fx = tx + dx + 0.5;
              fy = ty + dy + 0.5;
              threat = true;
              break;
            }
          }
        }
        if (!threat && HUNTED[sp]) {
          const p = this.nearest(x[i], y[i], 5, (j) => PRED_OF[species[j] * MAX_SPECIES + sp] === 1 && state[j] !== AgentState.Sleep && state[j] !== AgentState.Away);
          if (p >= 0) {
            fx = x[p];
            fy = y[p];
            threat = true;
          }
        }
        if (threat) {
          if (state[i] !== AgentState.Flee) this.stats.fled++;
          const dx = x[i] - fx;
          const dy = y[i] - fy;
          const d = Math.hypot(dx, dy) || 1;
          // Already running and still heading away: keep that line (re-aiming straight away
          // from the threat every few ticks steered it back into whatever it had turned from).
          if (state[i] !== AgentState.Flee) {
            vx[i] = dx / d;
            vy[i] = dy / d;
          } else if (vx[i] * dx + vy[i] * dy < -0.2 * d) {
            // Running toward a second threat: caught between two, bolt sideways rather than
            // flipping back and forth between them.
            const side = vx[i] * dy - vy[i] * dx >= 0 ? 1 : -1;
            vx[i] = (-dy / d) * side;
            vy[i] = (dx / d) * side;
          }
          state[i] = AgentState.Flee;
          timer[i] = 40;
        }
      }
      // ---- followers of a herd, pack, flock, school or swarm
      let leader = livestock ? -1 : home[i];
      if (leader >= 0 && !this.leaderOk(i, leader)) {
        home[i] = -1;
        leader = -1;
      }
      if (state[i] !== AgentState.Flee) {
        if (sleepy && (leader < 0 || state[leader] === AgentState.Sleep || hibernating)) {
          state[i] = AgentState.Sleep;
          vx[i] = 0;
          vy[i] = 0;
          continue;
        }
        if (state[i] === AgentState.Sleep) state[i] = AgentState.Wander;
      }
      let speed = a.speed;
      if (leader >= 0) {
        const ls = state[leader];
        if (ls === AgentState.Flee && state[i] !== AgentState.Flee) {
          // The herd flees together.
          state[i] = AgentState.Flee;
          vx[i] = vx[leader];
          vy[i] = vy[leader];
          timer[i] = timer[leader];
          this.stats.fled++;
        }
        if (state[i] !== AgentState.Flee) {
          if (ls === AgentState.Hunt && IS_PREDATOR[sp]) {
            // The pack closes in on the leader's quarry.
            const q = ents.tx[leader] | 0;
            if (alive[q]) this.chase(i, q, speed, rng);
            else state[i] = AgentState.Wander;
            continue;
          }
          // Cohesion: hold a spot near the leader (tight for schools and flocks).
          const k = (Math.imul(i + 1, 2654435761) >>> 0) / 4294967296;
          const ring = a.group.kind === "school" || a.group.kind === "swarm" ? 0.9 : a.group.kind === "flock" ? 1.2 : 1.8;
          const ox = x[leader] + Math.cos(k * 6.283) * ring;
          const oy = y[leader] + Math.sin(k * 6.283) * ring;
          const dx = ox - x[i];
          const dy = oy - y[i];
          const d = Math.hypot(dx, dy);
          if (d > 0.6) {
            state[i] = AgentState.Wander;
            vx[i] = dx / d;
            vy[i] = dy / d;
            speed *= d > 4 ? 1.4 : 1.05;
          } else {
            state[i] = ls === AgentState.Wander ? AgentState.Wander : AgentState.Idle;
            vx[i] = vx[leader];
            vy[i] = vy[leader];
          }
          this.move(i, a, speed, rng);
          continue;
        }
      }
      // ---- fleeing
      if (state[i] === AgentState.Flee) {
        if (timer[i] > 0) timer[i]--;
        else state[i] = AgentState.Wander;
        this.move(i, a, speed * 1.5, rng);
        continue;
      }
      // ---- hunting (leaders and lone predators)
      if (IS_PREDATOR[sp]) {
        if (state[i] === AgentState.Hunt) {
          const q = ents.tx[i] | 0;
          if (!alive[q] || species[q] !== (ents.ty[i] | 0) || timer[i] === 0) {
            state[i] = AgentState.Wander;
            timer[i] = 30;
          } else {
            timer[i]--;
            this.chase(i, q, speed, rng);
            continue;
          }
        } else if (energy[i] < 0.75 && (tick + i) % 8 === 0) {
          const q = this.nearest(x[i], y[i], 9, (j) => PRED_OF[sp * MAX_SPECIES + species[j]] === 1 && state[j] !== AgentState.Away);
          if (q >= 0) {
            state[i] = AgentState.Hunt;
            ents.tx[i] = q;
            ents.ty[i] = species[q];
            timer[i] = 240;
            this.chase(i, q, speed, rng);
            continue;
          }
        }
      }
      // ---- breeding (spring and summer, leaders only, up to the population cap)
      if (!livestock && (season === 0 || season === 1) && (tick + i * 7) % TICKS_PER_SEASON === 0) {
        const fed = !IS_PREDATOR[sp] || energy[i] > 0.5;
        const room = this.count[sp] < this.cap(a) && this.group[i] + 1 < a.group.max;
        if (fed && room && rng.chance(IS_PREDATOR[sp] ? 0.15 : 0.3)) {
          const id = ents.spawn(sp, x[i] + rng.range(-0.8, 0.8), y[i] + rng.range(-0.8, 0.8));
          if (id >= 0) {
            if (!habitatOk(world, sp, x[id], y[id])) {
              x[id] = px[id] = x[i];
              y[id] = py[id] = y[i];
            }
            home[id] = i;
            energy[id] = 0.8;
            this.count[sp]++;
            this.group[i]++;
            this.stats.births++;
          }
        }
      }
      // ---- wandering
      if (timer[i] === 0) {
        timer[i] = 20 + rng.int(90);
        if (rng.chance(0.3)) {
          state[i] = AgentState.Idle;
          vx[i] = 0;
          vy[i] = 0;
        } else {
          state[i] = AgentState.Wander;
          let ang = rng.next() * Math.PI * 2;
          // Migrants drift south in Emberfall and back north in Bloomtide.
          if (a.winter === "migrate" && (season === 2 || season === 0)) ang = (season === 2 ? Math.PI / 2 : -Math.PI / 2) + rng.range(-0.7, 0.7);
          // Livestock head home when they stray too far from their city.
          if (livestock && home[i] >= 0) {
            const dx = ents.tx[i] - x[i];
            const dy = ents.ty[i] - y[i];
            if (dx * dx + dy * dy > 25) ang = Math.atan2(dy, dx) + rng.range(-0.3, 0.3);
          }
          // Wild animals prefer their home ground: turn back toward it.
          vx[i] = Math.cos(ang);
          vy[i] = Math.sin(ang);
        }
      } else {
        timer[i]--;
      }
      if (state[i] !== AgentState.Wander) continue;
      this.move(i, a, speed, rng);
    }
  }

  private die(i: number): void {
    this.ents.kill(i);
    this.stats.deaths++;
  }

  private chase(i: number, q: number, speed: number, rng: Rng): void {
    const e = this.ents;
    const dx = e.x[q] - e.x[i];
    const dy = e.y[q] - e.y[i];
    const d = Math.hypot(dx, dy) || 1;
    e.vx[i] = dx / d;
    e.vy[i] = dy / d;
    const a = ANIMAL[e.species[i]]!;
    if (d < 0.7) {
      if (rng.chance(0.3)) {
        this.ents.kill(q);
        this.stats.kills++;
        e.energy[i] = 1;
        e.state[i] = AgentState.Wander;
        e.timer[i] = 60;
        // The pack eats too.
        const l = e.home[i] >= 0 ? e.home[i] : i;
        if (l !== i) e.energy[l] = Math.max(e.energy[l], 0.9);
      }
      return;
    }
    this.move(i, a, speed * 1.35, rng);
  }

  /** One step along (vx, vy); bounce off bad ground and keep away from fire. */
  private move(i: number, a: AnimalDef, s: number, rng: Rng): void {
    const { world, ents } = this;
    const sp = ents.species[i];
    const nx = ents.x[i] + ents.vx[i] * s;
    const ny = ents.y[i] + ents.vy[i] * s;
    const hereOk = habitatOk(world, sp, ents.x[i], ents.y[i]);
    const burning = !a.fireproof && hot(world, nx, ny);
    if (!burning && (habitatOk(world, sp, nx, ny) || !hereOk) && nx >= 0 && ny >= 0 && nx < world.w && ny < world.h) {
      // Gently prefer home ground: a step that leaves preferred habitat is taken only sometimes.
      const ti = Math.floor(ny) * world.w + Math.floor(nx);
      const pref = HABITAT_PREF[sp * 32 + world.ground[ti]] || (world.river[ti] > 0 && HABITAT_PREF[sp * 32 + 31]);
      const curI = Math.floor(ents.y[i]) * world.w + Math.floor(ents.x[i]);
      const curPref = HABITAT_PREF[sp * 32 + world.ground[curI]];
      if (pref || !curPref || ents.state[i] === AgentState.Flee || ents.state[i] === AgentState.Hunt || rng.chance(0.15)) {
        ents.x[i] = nx;
        ents.y[i] = ny;
        return;
      }
    }
    // Blocked: turn toward open ground (a few tries around the way back), or stand a moment.
    // A plain about-turn could be blocked too, and the animal then flipped every tick.
    // Slide along the obstacle: small turns first (to a random side), an about-turn last.
    const head = Math.atan2(ents.vy[i], ents.vx[i]);
    const flip = rng.chance(0.5) ? 1 : -1;
    for (let t = 0; t < 7; t++) {
      const ang = head + flip * BOUNCE_TURNS[t];
      const cx = ents.x[i] + Math.cos(ang) * s * 4;
      const cy = ents.y[i] + Math.sin(ang) * s * 4;
      if (cx < 0 || cy < 0 || cx >= world.w || cy >= world.h || !habitatOk(world, sp, cx, cy)) continue;
      if (!a.fireproof && hot(world, cx, cy)) continue;
      const ci = Math.floor(cy) * world.w + Math.floor(cx);
      if (hereOk && !HABITAT_PREF[sp * 32 + world.ground[ci]] && HABITAT_PREF[sp * 32 + world.ground[Math.floor(ents.y[i]) * world.w + Math.floor(ents.x[i])]]) continue;
      ents.vx[i] = Math.cos(ang);
      ents.vy[i] = Math.sin(ang);
      ents.timer[i] = 10 + rng.int(30);
      return;
    }
    ents.state[i] = AgentState.Idle;
    ents.vx[i] = 0;
    ents.vy[i] = 0;
    ents.timer[i] = 15 + rng.int(30);
  }

  /** Seed a fresh world with wild groups suited to each place (deterministic). */
  populate(rng: Rng, density = 1): number {
    const { world, ents } = this;
    let made = 0;
    for (let sp = 0; sp < MAX_SPECIES; sp++) {
      const a = ANIMAL[sp];
      if (!a || a.density <= 0) continue;
      // Suitable tiles for this species.
      let tiles = 0;
      for (let i = 0; i < world.n; i++) if (HABITAT_PREF[sp * 32 + world.ground[i]] || (world.river[i] > 0 && HABITAT_PREF[sp * 32 + 31])) tiles++;
      const groups = Math.round((a.density * tiles * density * this.seedScale) / 10000);
      for (let k = 0, tries = 0; k < groups && tries < groups * 40; tries++) {
        const i = rng.int(world.n);
        if (!(HABITAT_PREF[sp * 32 + world.ground[i]] || (world.river[i] > 0 && HABITAT_PREF[sp * 32 + 31]))) continue;
        const cx = (i % world.w) + 0.5;
        const cy = Math.floor(i / world.w) + 0.5;
        if (!habitatOk(world, sp, cx, cy)) continue;
        k++;
        const n = a.group.min + rng.int(a.group.max - a.group.min + 1);
        let leader = -1;
        for (let j = 0; j < n; j++) {
          const sx = j ? cx + rng.range(-1.5, 1.5) : cx;
          const sy = j ? cy + rng.range(-1.5, 1.5) : cy;
          if (!habitatOk(world, sp, sx, sy)) continue;
          const id = ents.spawn(sp, sx, sy);
          if (id < 0) return made;
          ents.age[id] = rng.int(Math.max(1, Math.floor(a.life * TICKS_PER_YEAR * 0.5)));
          if (leader < 0) leader = id;
          else ents.home[id] = leader;
          made++;
        }
      }
    }
    return made;
  }
}

/** Spawn a group around (x, y): the first animal leads, the rest follow. Returns slots. */
export function spawnGroup(world: World, ents: EntityPool, rng: Rng, sp: number, x: number, y: number, count: number): number[] {
  const out: number[] = [];
  const a = ANIMAL[sp];
  for (let k = 0; k < count * 4 && out.length < count; k++) {
    const sx = x + rng.range(-1.5, 1.5);
    const sy = y + rng.range(-1.5, 1.5);
    if (!habitatOk(world, sp, sx, sy)) continue;
    const id = ents.spawn(sp, sx, sy);
    if (id < 0) break;
    if (out.length && a && a.cls !== "livestock" && a.group.kind !== "solitary") ents.home[id] = out[0];
    out.push(id);
  }
  return out;
}

/** Legacy entry point (tests): one tick of wildlife without a persistent grid. */
export function stepAgents(world: World, ents: EntityPool, rng: Rng, tick = 0): void {
  new Ecology(world, ents).step(tick, rng);
}
