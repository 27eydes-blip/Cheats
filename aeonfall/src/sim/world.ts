import { variantOf } from "../content/animals";
import { ENT_STRIDE } from "./constants";
import { type Load, type Tool, folkBits, lookOf, toolFor } from "../content/folklook";
import type { TileDiff } from "./protocol";

/** Tile layers as struct-of-arrays. See docs/DESIGN.md §4. */
export class World {
  readonly w: number;
  readonly h: number;
  readonly n: number;
  readonly seed: number;
  readonly height: Float32Array;
  readonly moisture: Float32Array;
  readonly temp: Float32Array;
  readonly ground: Uint8Array;
  readonly feature: Uint8Array;
  /** River class per tile: 0 none, 1–3 stream→great river, 4 lake. Derived by hydrology. */
  readonly river: Uint8Array;
  /** Seasonal overlay (Cover enum): snow, autumn leaves, flood, ice… Derived by seasons. */
  readonly cover: Uint8Array;
  /** Flow accumulation (rain units drained through the tile). */
  readonly flow: Float32Array;
  /** Distance (tiles, capped at 15) to the nearest river or lake tile. */
  readonly riverDist: Uint8Array;
  /** 0 none, 1 road, 2 bridge. Built by trade routes. */
  readonly road: Uint8Array;

  /** Dirty tracking: flag per tile + compact list of dirty indices since last drain. */
  private readonly dirtyFlag: Uint8Array;
  private dirtyList: Int32Array;
  private dirtyCount = 0;

  constructor(w: number, h: number, seed: number) {
    this.w = w;
    this.h = h;
    this.n = w * h;
    this.seed = seed;
    this.height = new Float32Array(this.n);
    this.moisture = new Float32Array(this.n);
    this.temp = new Float32Array(this.n);
    this.ground = new Uint8Array(this.n);
    this.feature = new Uint8Array(this.n);
    this.river = new Uint8Array(this.n);
    this.cover = new Uint8Array(this.n);
    this.flow = new Float32Array(this.n);
    this.riverDist = new Uint8Array(this.n).fill(15);
    this.road = new Uint8Array(this.n);
    this.dirtyFlag = new Uint8Array(this.n);
    this.dirtyList = new Int32Array(1024);
  }

  idx(x: number, y: number): number {
    return y * this.w + x;
  }

  inBounds(x: number, y: number): boolean {
    return x >= 0 && y >= 0 && x < this.w && y < this.h;
  }

  markDirty(i: number): void {
    if (this.dirtyFlag[i]) return;
    this.dirtyFlag[i] = 1;
    if (this.dirtyCount === this.dirtyList.length) {
      const next = new Int32Array(this.dirtyList.length * 2);
      next.set(this.dirtyList);
      this.dirtyList = next;
    }
    this.dirtyList[this.dirtyCount++] = i;
  }

  get pendingDirty(): number {
    return this.dirtyCount;
  }

  /** Collect and clear dirty tiles as transferable arrays. */
  drainDirty(): TileDiff {
    const c = this.dirtyCount;
    const idx = this.dirtyList.slice(0, c);
    const ground = new Uint8Array(c);
    const height = new Float32Array(c);
    const feature = new Uint8Array(c);
    const river = new Uint8Array(c);
    const cover = new Uint8Array(c);
    const road = new Uint8Array(c);
    for (let k = 0; k < c; k++) {
      const i = idx[k];
      ground[k] = this.ground[i];
      height[k] = this.height[i];
      feature[k] = this.feature[i];
      river[k] = this.river[i];
      cover[k] = this.cover[i];
      road[k] = this.road[i];
      this.dirtyFlag[i] = 0;
    }
    this.dirtyCount = 0;
    return { idx, ground, height, feature, river, cover, road };
  }

  clearDirty(): void {
    for (let k = 0; k < this.dirtyCount; k++) this.dirtyFlag[this.dirtyList[k]] = 0;
    this.dirtyCount = 0;
  }
}

/** Fixed-capacity entity pool, struct-of-arrays with a free list. */
export class EntityPool {
  readonly cap: number;
  readonly alive: Uint8Array;
  readonly species: Uint16Array;
  readonly x: Float32Array;
  readonly y: Float32Array;
  readonly px: Float32Array;
  readonly py: Float32Array;
  readonly vx: Float32Array;
  readonly vy: Float32Array;
  readonly age: Float32Array;
  readonly energy: Float32Array;
  readonly state: Uint8Array;
  readonly timer: Uint16Array;
  /** Folk: home city slot (-1 none). Caravans and ships: trade route slot. */
  readonly home: Int16Array;
  /** Role (civ Role enum); 0 = wildlife. */
  readonly role: Uint8Array;
  /** Travel target (tile coordinates). */
  readonly tx: Float32Array;
  readonly ty: Float32Array;
  /** People: job (Job enum), goods carried (resource + 1, 0 none), fight opponent slot (-1 none),
   * health, birth tick (for age), enemies felled. */
  readonly job: Uint8Array;
  readonly carry: Uint8Array;
  readonly foe: Int32Array;
  readonly hp: Uint8Array;
  readonly born: Float32Array;
  readonly kills: Uint8Array;
  private readonly free: Int32Array;
  private freeTop: number;
  /** Highest slot index + 1 that has ever been used (iteration bound). */
  hi = 0;
  count = 0;

  constructor(cap: number) {
    this.cap = cap;
    this.alive = new Uint8Array(cap);
    this.species = new Uint16Array(cap);
    this.x = new Float32Array(cap);
    this.y = new Float32Array(cap);
    this.px = new Float32Array(cap);
    this.py = new Float32Array(cap);
    this.vx = new Float32Array(cap);
    this.vy = new Float32Array(cap);
    this.age = new Float32Array(cap);
    this.energy = new Float32Array(cap);
    this.state = new Uint8Array(cap);
    this.timer = new Uint16Array(cap);
    this.home = new Int16Array(cap).fill(-1);
    this.role = new Uint8Array(cap);
    this.tx = new Float32Array(cap);
    this.ty = new Float32Array(cap);
    this.job = new Uint8Array(cap);
    this.carry = new Uint8Array(cap);
    this.foe = new Int32Array(cap).fill(-1);
    this.hp = new Uint8Array(cap);
    this.born = new Float32Array(cap);
    this.kills = new Uint8Array(cap);
    this.free = new Int32Array(cap);
    // Fill free list so that slot 0 is popped first (deterministic order).
    for (let i = 0; i < cap; i++) this.free[i] = cap - 1 - i;
    this.freeTop = cap;
  }

  /** Typed arrays that make up the pool's state (for snapshots), in a fixed order. */
  stateArrays() {
    return {
      alive: this.alive, species: this.species, x: this.x, y: this.y, px: this.px, py: this.py,
      vx: this.vx, vy: this.vy, age: this.age, energy: this.energy, state: this.state, timer: this.timer,
      home: this.home, role: this.role, tx: this.tx, ty: this.ty,
      job: this.job, carry: this.carry, foe: this.foe, hp: this.hp, born: this.born, kills: this.kills,
      free: this.free,
    };
  }

  get freeCount(): number {
    return this.freeTop;
  }

  /** Restore counters after the arrays have been filled from a snapshot. */
  restoreCounters(hi: number, count: number, freeTop: number): void {
    this.hi = hi;
    this.count = count;
    this.freeTop = freeTop;
  }

  spawn(species: number, x: number, y: number): number {
    if (this.freeTop === 0) return -1;
    const id = this.free[--this.freeTop];
    this.alive[id] = 1;
    this.species[id] = species;
    this.x[id] = this.px[id] = x;
    this.y[id] = this.py[id] = y;
    this.vx[id] = 0;
    this.vy[id] = 0;
    this.age[id] = 0;
    this.energy[id] = 1;
    this.state[id] = 0;
    this.timer[id] = 0;
    this.home[id] = -1;
    this.role[id] = 0;
    this.tx[id] = x;
    this.ty[id] = y;
    this.job[id] = 0;
    this.carry[id] = 0;
    this.foe[id] = -1;
    this.hp[id] = 10;
    this.born[id] = 0;
    this.kills[id] = 0;
    if (id + 1 > this.hi) this.hi = id + 1;
    this.count++;
    return id;
  }

  kill(id: number): void {
    if (!this.alive[id]) return;
    this.alive[id] = 0;
    this.free[this.freeTop++] = id;
    this.count--;
  }

  /** A person's look (skin, hair, headwear): stable for the life of the slot. */
  lookOf(i: number): number {
    return lookOf(i);
  }

  /** The tool a person holds: their job's tool (or a sack of goods) for citizens. */
  toolOf(i: number, role: number, look: number): number {
    // Citizens: hands full with the load on the way home, else the job's tool (quarriers use a pick).
    if (role === 1) return this.carry[i] ? 0 : this.job[i] <= 4 ? this.job[i] : this.job[i] === 6 ? 2 : this.job[i] === 8 ? 5 : 0;
    return toolFor(role, look);
  }

  /** Whether a person's tool is in use: working (citizen state 7) or fighting. */
  swingOf(i: number): boolean {
    return (this.role[i] === 1 && this.state[i] === 7) || (this.foe[i] >= 0 && this.alive[this.foe[i]] === 1 &&
      Math.abs(this.x[this.foe[i]] - this.x[i]) + Math.abs(this.y[this.foe[i]] - this.y[i]) < 2.4);
  }

  /** Pack live entities into a render buffer (ENT_STRIDE floats each). */
  pack(season = 0): Float32Array {
    const out = new Float32Array(this.count * ENT_STRIDE);
    let o = 0;
    for (let i = 0; i < this.hi; i++) {
      if (!this.alive[i]) continue;
      out[o++] = this.x[i];
      out[o++] = this.y[i];
      out[o++] = this.px[i];
      out[o++] = this.py[i];
      out[o++] = this.species[i];
      const flagsAt = o++;
      // bit 0 facing left, bit 1 still, bits 2-4 role. Animals: 5-6 colour variant, 7 asleep,
      // 8 winter coat, 9 away (migrated: not drawn), 10 alarmed (fleeing or hunting).
      // Folk: 5-10 look, 11-13 tool, 14 swing (content/folklook.ts).
      const st = this.state[i];
      const role = this.role[i];
      if (role === 7) {
        // Machines of war: bits 5-8 heading (16 points, 0 = east, clockwise), 9-10 era, 11 firing,
        // 12-21 home city (its country's colours), 22-23 altitude (aircraft: 0 on the ground … 3 cruising).
        const hd = Math.round((Math.atan2(this.vy[i], this.vx[i]) / (Math.PI * 2)) * 16) & 15;
        const still = this.x[i] === this.px[i] && this.y[i] === this.py[i];
        out[flagsAt] = (this.vx[i] < 0 ? 1 : 0) | (still ? 2 : 0) | (7 << 2) | (hd << 5) | ((this.carry[i] & 3) << 9) |
          (this.energy[i] > 0 ? 2048 : 0) | ((Math.max(0, this.home[i]) & 1023) << 12) | ((this.kills[i] & 3) << 22);
        out[o++] = i;
        continue;
      }
      const look = role ? this.lookOf(i) : 0;
      // Folk bits 18-20: the nation's ruler, a royal guard, the ruler rallying troops in a war.
      const court = role === 1 ? (this.job[i] === 7 ? (1 << 18) | (st === 10 ? 1 << 20 : 0) : this.job[i] === 8 ? 1 << 19 : 0) : 0;
      out[flagsAt] = court | (this.vx[i] < 0 ? 1 : 0) | (st === 1 || st === 4 || st === 10 || (this.vx[i] === 0 && this.vy[i] === 0) ? 2 : 0) | (role << 2) |
        (role ? folkBits(look, this.toolOf(i, role, look) as Tool, this.swingOf(i), role === 1 ? (this.carry[i] as Load) : 0) :
          (variantOf(i, this.species[i]) << 5) | (st === 4 ? 128 : 0) | (season === 3 ? 256 : 0) | (st === 5 ? 512 : 0) | (st === 2 || st === 3 ? 1024 : 0));
      out[o++] = i;
    }
    return out;
  }
}
