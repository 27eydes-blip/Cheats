import { SPECIES } from "../content/species";
import { habitatOk, stepAgents } from "./agents";
import { applyBrush } from "./brush";
import { Feature, Ground, TICKS_PER_SECOND } from "./constants";
import type { Command, FrameStats } from "./protocol";
import { Rng } from "./rng";
import { UndoJournal } from "./undo";
import { EntityPool, type World } from "./world";
import { generateWorld, type ProgressFn } from "./worldgen";

export const DEFAULT_ENTITY_CAP = 32768;

/**
 * The deterministic simulation core. No DOM, no worker APIs — tests drive it directly.
 * Commands queued with push() are applied at the start of the next step().
 */
export class Engine {
  readonly world: World;
  readonly ents: EntityPool;
  readonly undo: UndoJournal;
  tick = 0;
  speed = 1;
  paused = false;
  lastTickMs = 0;
  /** Every applied command with the tick it was applied on (replay / share). */
  readonly log: { tick: number; cmd: Command }[] = [];
  private readonly queue: Command[] = [];
  private readonly rngBrush: Rng;
  private readonly rngAgents: Rng;
  private readonly rngSpawn: Rng;

  constructor(world: World, entityCap = DEFAULT_ENTITY_CAP) {
    this.world = world;
    this.ents = new EntityPool(entityCap);
    this.undo = new UndoJournal(world);
    const root = new Rng(world.seed, 1);
    this.rngBrush = root.fork("brush");
    this.rngAgents = root.fork("agents");
    this.rngSpawn = root.fork("spawn");
  }

  static create(size: number, seed: number, progress?: ProgressFn, entityCap?: number): Engine {
    const e = new Engine(generateWorld(size, seed, progress), entityCap);
    e.populate();
    return e;
  }

  /** Seed the fresh world with wildlife suited to each place. Deterministic per seed. */
  populate(density = 1): void {
    const { world } = this;
    const r = this.rngSpawn;
    const herds = Math.round((world.n / 900) * density);
    for (let k = 0; k < herds; k++) {
      const x = r.int(world.w) + 0.5;
      const y = r.int(world.h) + 0.5;
      const i = (y | 0) * world.w + (x | 0);
      const g = world.ground[i];
      let sp: number;
      if (g === Ground.Shallow || g === Ground.Ocean) sp = 3;
      else if (g === Ground.Deep || g === Ground.Lava || g >= Ground.Mountain) continue;
      else if (world.feature[i] === Feature.Tree && r.chance(0.25)) sp = 2;
      else sp = r.chance(0.6) ? 0 : 1;
      const n = sp === 2 ? 1 + r.int(2) : 2 + r.int(4);
      for (let j = 0; j < n; j++) {
        const sx = x + r.range(-2, 2);
        const sy = y + r.range(-2, 2);
        if (habitatOk(world, sp, sx, sy)) this.ents.spawn(sp, sx, sy);
      }
    }
  }

  push(cmd: Command): void {
    // Time controls take effect immediately; they are not part of the world's history.
    if (cmd.c === "setSpeed") {
      this.speed = cmd.speed;
      return;
    }
    if (cmd.c === "setPaused") {
      this.paused = cmd.paused;
      return;
    }
    this.queue.push(cmd);
  }

  /** Apply queued commands without advancing time (so edits show while paused). */
  applyCommands(): void {
    for (let k = 0; k < this.queue.length; k++) this.apply(this.queue[k]);
    this.queue.length = 0;
  }

  step(): void {
    const t0 = now();
    this.applyCommands();
    stepAgents(this.world, this.ents, this.rngAgents);
    this.tick++;
    this.lastTickMs = now() - t0;
  }

  private apply(cmd: Command): void {
    this.log.push({ tick: this.tick, cmd });
    switch (cmd.c) {
      case "strokeBegin":
        this.undo.begin();
        break;
      case "strokeEnd":
        this.undo.end();
        break;
      case "brush": {
        const auto = !this.undo.isOpen;
        if (auto) this.undo.begin();
        applyBrush(this.world, this.undo, this.rngBrush, cmd.power, cmd.x, cmd.y, cmd.radius, cmd.shape);
        if (auto) this.undo.end();
        break;
      }
      case "spawn":
        this.spawn(cmd.species, cmd.x, cmd.y, cmd.count);
        break;
      case "undo": {
        const spawned = this.undo.undo();
        if (spawned) for (const id of spawned) this.ents.kill(id);
        break;
      }
      default:
        break;
    }
  }

  /** Scatter `count` creatures over suitable tiles (benchmarks / stress tests). */
  scatter(count: number): number {
    const { world } = this;
    const r = this.rngSpawn;
    let made = 0;
    for (let k = 0; k < count * 20 && made < count; k++) {
      const sp = r.int(SPECIES.length);
      const x = r.range(0, world.w);
      const y = r.range(0, world.h);
      if (!habitatOk(world, sp, x, y)) continue;
      if (this.ents.spawn(sp, x, y) < 0) break;
      made++;
    }
    return made;
  }

  spawn(species: number, x: number, y: number, count: number): number {
    if (!SPECIES[species]) return 0;
    const auto = !this.undo.isOpen;
    if (auto) this.undo.begin();
    let made = 0;
    for (let k = 0; k < count * 4 && made < count; k++) {
      const sx = x + this.rngSpawn.range(-1.5, 1.5);
      const sy = y + this.rngSpawn.range(-1.5, 1.5);
      if (!habitatOk(this.world, species, sx, sy)) continue;
      const id = this.ents.spawn(species, sx, sy);
      if (id < 0) break;
      this.undo.noteSpawn(id);
      made++;
    }
    if (auto) this.undo.end();
    return made;
  }

  stats(ticksPerSec: number): FrameStats {
    return {
      tick: this.tick,
      entities: this.ents.count,
      tickMs: this.lastTickMs,
      ticksPerSec,
      undoDepth: this.undo.stack.length,
    };
  }

  get tickMs(): number {
    return 1000 / (TICKS_PER_SECOND * this.speed);
  }
}

function now(): number {
  return typeof performance !== "undefined" ? performance.now() : Date.now();
}
