import { PEOPLES } from "../content/peoples";
import { CREATURE_COUNT } from "../content/species";
import { Civ } from "./civ/civ";
import { Ecology, habitatOk, spawnGroup } from "./agents";
import { isAnimal } from "../content/animals";
import { applyBrush } from "./brush";
import { Forces } from "./forces";
import { TICKS_PER_SEASON } from "./calendar";
import { TICKS_PER_SECOND } from "./constants";
import { Hydrology, erodeRows } from "./hydrology";
import { updateCoverRows } from "./seasons";
import type { Command, FrameStats } from "./protocol";
import { Rng } from "./rng";
import { UndoJournal } from "./undo";
import { EntityPool, type World } from "./world";
import { generateWorld, type ProgressFn } from "./worldgen";

export const DEFAULT_ENTITY_CAP = 32768;
/** Ticks after the last terrain edit before rivers are re-derived (debounces brush strokes). */
export const HYDRO_DEBOUNCE_TICKS = 20;
/** Bigger worlds only re-derive rivers after edits: a full pass costs too much to repeat. */
export const PERIODIC_HYDRO_MAX_TILES = 256 * 256;
/** Every tile's seasonal cover is refreshed once per this many ticks. */
export const COVER_SWEEP_TICKS = 30;
/** Height a class-1 river bed loses per season (bigger rivers cut proportionally faster). */
export const RIVER_EROSION_PER_SEASON = 0.00004;

/**
 * The deterministic simulation core. No DOM, no worker APIs — tests drive it directly.
 * Commands queued with push() are applied at the start of the next step().
 */
export class Engine {
  readonly world: World;
  readonly ents: EntityPool;
  readonly undo: UndoJournal;
  tick = 0;
  /** Human-readable seed text ("amber-isle-101"); the numeric seed is its hash. */
  label = "";
  speed = 1;
  paused = false;
  lastTickMs = 0;
  /** Every applied command with the tick it was applied on (replay / share). */
  readonly log: { tick: number; cmd: Command }[] = [];
  private readonly queue: Command[] = [];
  readonly rngBrush: Rng;
  readonly rngAgents: Rng;
  readonly eco: Ecology;
  readonly rngSpawn: Rng;
  readonly hydro: Hydrology;
  readonly rngCiv: Rng;
  readonly civ: Civ;
  readonly rngForces: Rng;
  /** Fire, storms, strikes and other god-made events. */
  readonly forces: Forces;
  /** World-system scheduling state (saved in snapshots so a loaded world continues exactly). */
  sched = { hydroDirty: false, lastEditTick: 0, lastHydroTick: 0, coverRow: 0, erodeRow: 0 };

  constructor(world: World, entityCap = DEFAULT_ENTITY_CAP) {
    this.world = world;
    this.ents = new EntityPool(entityCap);
    this.undo = new UndoJournal(world);
    const root = new Rng(world.seed, 1);
    this.rngBrush = root.fork("brush");
    this.rngAgents = root.fork("agents");
    this.rngSpawn = root.fork("spawn");
    this.hydro = new Hydrology(world);
    this.rngCiv = root.fork("civ");
    this.civ = new Civ(world, this.ents, this.rngCiv);
    this.eco = new Ecology(world, this.ents);
    this.rngForces = root.fork("forces");
    this.forces = new Forces(world, this.ents, this.civ);
  }

  static create(size: number, seed: number, progress?: ProgressFn, entityCap?: number, peoples = true): Engine {
    const e = new Engine(generateWorld(size, seed, progress), entityCap);
    e.populate();
    if (peoples) {
      progress?.(0.98, "Waking the first peoples");
      e.civ.seedPeoples();
    }
    return e;
  }

  /** Seed the fresh world with wildlife suited to each place. Deterministic per seed. */
  populate(density = 1): void {
    this.eco.populate(this.rngSpawn, density);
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
    this.stepWorld();
    this.eco.step(this.tick, this.rngAgents);
    this.civ.step(this.tick);
    const s = this.civ.shots;
    for (let k = 0; k + 3 < s.length; k += 4) this.forces.bolt(s[k], s[k + 1], s[k + 2], s[k + 3]);
    s.length = 0;
    const b = this.civ.booms;
    for (let k = 0; k + 4 < b.length; k += 5) this.forces.warBlast(b[k], b[k + 1], b[k + 2], b[k + 3], b[k + 4]);
    b.length = 0;
    this.forces.step(this.tick, this.rngForces);
    if (this.forces.terrainEdited) {
      this.forces.terrainEdited = false;
      this.markTerrainEdit();
    }
    this.tick++;
    this.lastTickMs = now() - t0;
  }

  /** Climate & land systems: hydrology refresh, seasonal cover sweep, slow river erosion. */
  private stepWorld(): void {
    const { world, sched, tick } = this;
    if (sched.hydroDirty && tick - sched.lastEditTick >= HYDRO_DEBOUNCE_TICKS) {
      this.hydro.update();
      sched.hydroDirty = false;
      sched.lastHydroTick = tick;
    } else if (world.n <= PERIODIC_HYDRO_MAX_TILES && tick - sched.lastHydroTick >= TICKS_PER_SEASON) {
      // Erosion slowly reshapes valleys, so rivers are re-derived once a season.
      this.hydro.update();
      sched.lastHydroTick = tick;
    }
    const coverRows = Math.ceil(world.h / COVER_SWEEP_TICKS);
    const c0 = sched.coverRow;
    const c1 = Math.min(world.h, c0 + coverRows);
    updateCoverRows(world, tick, c0, c1);
    sched.coverRow = c1 >= world.h ? 0 : c1;
    const erodeRows_ = Math.ceil(world.h / TICKS_PER_SEASON);
    const e0 = sched.erodeRow;
    const e1 = Math.min(world.h, e0 + erodeRows_);
    erodeRows(world, e0, e1, RIVER_EROSION_PER_SEASON);
    sched.erodeRow = e1 >= world.h ? 0 : e1;
  }

  private markTerrainEdit(): void {
    this.sched.hydroDirty = true;
    this.sched.lastEditTick = this.tick;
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
        if (cmd.power !== "forest" && cmd.power !== "clear") this.markTerrainEdit();
        if (auto) this.undo.end();
        break;
      }
      case "spawn":
        this.spawn(cmd.species, cmd.x, cmd.y, cmd.count);
        break;
      case "settlers": {
        if (!PEOPLES[cmd.people]) break;
        const auto = !this.undo.isOpen;
        if (auto) this.undo.begin();
        for (const id of this.civ.spawnBand(cmd.people, cmd.x, cmd.y)) this.undo.noteSpawn(id);
        if (auto) this.undo.end();
        break;
      }
      case "force":
        this.civ.tick = this.tick;
        this.forces.cast(cmd.f, cmd.x, cmd.y, cmd.radius, this.rngForces, this.tick);
        if (this.forces.terrainEdited) {
          this.forces.terrainEdited = false;
          this.markTerrainEdit();
        }
        break;
      case "divine":
        this.civ.tick = this.tick;
        this.civ.divine(cmd.act, cmd.a, cmd.b ?? -1);
        break;
      case "undo": {
        const spawned = this.undo.undo();
        if (spawned) this.markTerrainEdit();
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
      const sp = r.int(CREATURE_COUNT);
      const x = r.range(0, world.w);
      const y = r.range(0, world.h);
      if (!habitatOk(world, sp, x, y)) continue;
      if (this.ents.spawn(sp, x, y) < 0) break;
      made++;
    }
    return made;
  }

  spawn(species: number, x: number, y: number, count: number): number {
    if (!isAnimal(species)) return 0;
    const auto = !this.undo.isOpen;
    if (auto) this.undo.begin();
    const ids = spawnGroup(this.world, this.ents, this.rngSpawn, species, x, y, count);
    for (const id of ids) this.undo.noteSpawn(id);
    if (auto) this.undo.end();
    return ids.length;
  }

  stats(ticksPerSec: number): FrameStats {
    return {
      tick: this.tick,
      entities: this.ents.count,
      tickMs: this.lastTickMs,
      ticksPerSec,
      undoDepth: this.undo.stack.length,
      cities: this.civ.cityCount(),
      folk: this.folkCount(),
    };
  }

  /** Folk (citizens, settlers, soldiers…) among the entities. */
  folkCount(): number {
    const { ents } = this;
    let n = 0;
    for (let i = 0; i < ents.hi; i++) if (ents.alive[i] && ents.role[i] && ents.role[i] < 5) n++;
    return n;
  }

  get tickMs(): number {
    return 1000 / (TICKS_PER_SECOND * this.speed);
  }
}

function now(): number {
  return typeof performance !== "undefined" ? performance.now() : Date.now();
}
