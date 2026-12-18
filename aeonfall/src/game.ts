import { POWERS, type PowerDef } from "./content/powers";
import { SPECIES } from "./content/species";
import { Camera } from "./render/camera";
import { type RenderOptions, Renderer } from "./render/renderer";
import { TILE_PX } from "./render/terrain";
import { DEFAULT_WORLD_SIZE, ENT_STRIDE, SPEEDS } from "./sim/constants";
import type { BrushShape, Command, FrameStats, FromWorker } from "./sim/protocol";
import type { CityInfo, CivEvent, CivView, EntityInfo } from "./sim/civ/types";
import { hashSeed } from "./sim/rng";
import { synth } from "./audio/synth";
import { toast } from "./ui/dom";

export interface GameState {
  paused: boolean;
  speed: number;
  stats: FrameStats;
  fps: number;
  seed: string;
  size: number;
}

const CODEX_KEY = "aeonfall.codex";
const OPTIONS_KEY = "aeonfall.render";

/** Where a world comes from: a seed to generate, or saved snapshot bytes to restore. */
export interface WorldSource {
  seed: string;
  size: number;
  data?: Uint8Array;
}

function loadOptions(): RenderOptions {
  const reduce = typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;
  const base: RenderOptions = { dayNight: !reduce, clouds: true, animateWater: !reduce };
  try {
    return { ...base, ...JSON.parse(localStorage.getItem(OPTIONS_KEY) ?? "{}") };
  } catch {
    return base;
  }
}

/** Owns the worker, renderer, camera and the per-frame loop. UI modules observe it. */
export class Game {
  readonly cam = new Camera();
  renderer: Renderer | null = null;
  private worker: Worker | null = null;
  private waitingFrame = false;
  private raf = 0;
  private lastT = 0;
  private fpsAcc = 0;
  private fpsFrames = 0;
  private lastDiscoveryCheck = 0;
  private snapshotSeq = 0;
  private readonly pendingSnapshots = new Map<number, (r: { data: Uint8Array; tick: number }) => void>();
  readonly renderOptions: RenderOptions = loadOptions();
  private readonly listeners = new Set<() => void>();
  readonly discoveryListeners = new Set<(speciesKey: string) => void>();
  readonly eventListeners = new Set<(ev: CivEvent) => void>();
  /** Latest city state from the worker. */
  civ: CivView | null = null;
  /** Everything the chronicle has said since the world loaded (newest last). */
  readonly chronicle: CivEvent[] = [];
  private infoSeq = 0;
  private readonly pendingInfo = new Map<number, (i: CityInfo | null) => void>();
  private readonly pendingEnt = new Map<number, (i: EntityInfo | null) => void>();

  activePower: PowerDef | null = null;
  /** Extra ticks added to the visual clock only (screenshots / testing the day cycle). */
  debugTimeOffset = 0;
  brushSize = 2;
  brushShape: BrushShape = "circle";
  readonly discovered: Set<string>;
  state: GameState = {
    paused: false,
    speed: 1,
    fps: 0,
    seed: "",
    size: DEFAULT_WORLD_SIZE,
    stats: { tick: 0, entities: 0, tickMs: 0, ticksPerSec: 0, undoDepth: 0, cities: 0, folk: 0 },
  };

  constructor(readonly canvas: HTMLCanvasElement) {
    let saved: string[] = [];
    try {
      saved = JSON.parse(localStorage.getItem(CODEX_KEY) ?? "[]");
    } catch {
      saved = [];
    }
    this.discovered = new Set(saved);
    // Non-discoverable species are known from the start.
    for (const p of POWERS) if (p.kind === "spawn" && !p.discoverable) this.discovered.add(SPECIES[p.species].key);
    window.addEventListener("resize", () => this.resize());
    this.resize();
  }

  onChange(fn: () => void) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit() {
    for (const fn of this.listeners) fn();
  }

  get seedLabel(): string {
    return this.state.seed.replace(/[^a-z0-9-]+/gi, "_").slice(0, 40) || "world";
  }

  /**
   * Render the current view at `scale`× the screen resolution and return a PNG data URL
   * (photo mode). The canvas is resized for one frame and restored synchronously.
   */
  /**
   * The low-res world canvas behind the main one (close zoom). The GPU scales it up with crisp
   * edges, so high-DPI phones no longer rasterise the whole world at device resolution.
   */
  private worldLayerEl(): HTMLCanvasElement | null {
    if (this.layerEl) return this.layerEl;
    const parent = this.canvas.parentElement;
    if (!parent || typeof document === "undefined") return null;
    const el = document.createElement("canvas");
    el.id = "world-layer";
    el.setAttribute("aria-hidden", "true");
    el.style.display = "none";
    parent.insertBefore(el, this.canvas);
    this.layerEl = el;
    return el;
  }
  private layerEl: HTMLCanvasElement | null = null;

  renderPhoto(scale = 2): string | null {
    const r = this.renderer;
    if (!r) return null;
    r.single = true;
    const w = this.canvas.width;
    const h = this.canvas.height;
    this.canvas.width = w * scale;
    this.canvas.height = h * scale;
    const hid = r.hideCursor;
    r.hideCursor = true;
    const ticks = this.state.stats.tick + this.debugTimeOffset;
    r.draw(this.cam, this.dpr * scale, performance.now(), ticks, this.state.speed);
    const url = this.canvas.toDataURL("image/png");
    this.canvas.width = w;
    this.canvas.height = h;
    r.hideCursor = hid;
    r.single = false;
    r.draw(this.cam, this.dpr, performance.now(), ticks, this.state.speed);
    return url;
  }

  get dpr() {
    return Math.min(window.devicePixelRatio || 1, 3);
  }

  resize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.canvas.width = Math.round(w * this.dpr);
    this.canvas.height = Math.round(h * this.dpr);
    this.cam.dpr = this.dpr;
    this.cam.setView(w, h);
    this.cam.clamp();
  }

  /**
   * Spin up a worker and either generate a world from a seed or restore a saved one,
   * then paint it.
   */
  async load(source: WorldSource, onProgress: (f: number, label?: string) => void): Promise<void> {
    this.stop();
    this.state.seed = source.seed;
    this.state.size = source.size;
    this.worker = new Worker(new URL("./sim/worker.ts", import.meta.url), { type: "module" });
    const ready = await new Promise<Extract<FromWorker, { t: "ready" }>>((resolve, reject) => {
      this.worker!.onmessage = (ev: MessageEvent<FromWorker>) => {
        const m = ev.data;
        if (m.t === "progress") onProgress(m.fraction * 0.75, m.label);
        else if (m.t === "ready") resolve(m);
        else if (m.t === "error") reject(new Error(m.message));
      };
      this.worker!.onerror = (e) => reject(new Error(e.message));
      if (source.data) {
        const buf = source.data.slice().buffer;
        this.worker!.postMessage({ t: "load", data: buf }, [buf]);
      } else {
        const bench = Number(new URLSearchParams(location.search).get("bench")) || undefined;
        this.worker!.postMessage({ t: "init", size: source.size, seed: hashSeed(source.seed), label: source.seed, bench });
      }
    });
    this.renderer = new Renderer(
      this.canvas, ready.w, ready.h, ready.seed, ready.height, ready.ground, ready.feature, ready.river, ready.cover, ready.road,
    );
    this.renderer.worldLayer = this.worldLayerEl();
    this.civ = ready.civ;
    this.renderer.cities.view = ready.civ;
    this.renderer.cities.showRelations = this.renderOptions.relations ?? false;
    this.renderer.cities.showPolitics = this.renderOptions.politics ?? false;
    this.chronicle.length = 0;
    this.renderer.options = this.renderOptions;
    this.state.size = ready.w;
    if (ready.label) this.state.seed = ready.label;
    this.state.stats = { ...this.state.stats, tick: ready.tick };
    this.renderer.paintAll((f) => onProgress(0.75 + f * 0.25, "Painting the world"));
    this.cam.setWorld(this.renderer.worldPxW, this.renderer.worldPxH);
    this.cam.fit();
    this.worker.onmessage = (ev: MessageEvent<FromWorker>) => this.onMessage(ev.data);
    this.state.paused = false;
    this.state.speed = 1;
    this.waitingFrame = false;
    this.start();
  }

  private onMessage(m: FromWorker) {
    if (m.t === "frame" && this.renderer) {
      this.waitingFrame = false;
      if (m.diff.idx.length) this.renderer.applyDiff(m.diff);
      if (m.fires) this.renderer.fires = m.fires;
      this.renderer.fx = m.fx;
      this.renderer.ents = m.ents;
      if (m.civ) {
        this.civ = m.civ;
        this.renderer.cities.view = m.civ;
      }
      for (const ev of m.events) {
        this.chronicle.push(ev);
        for (const fn of this.eventListeners) fn(ev);
      }
      if (this.chronicle.length > 600) this.chronicle.splice(0, this.chronicle.length - 600);
      this.renderer.alpha = m.alpha;
      const changed = m.paused !== this.state.paused || m.speed !== this.state.speed ||
        m.stats.entities !== this.state.stats.entities || m.stats.undoDepth !== this.state.stats.undoDepth || !!m.civ;
      this.state.paused = m.paused;
      this.state.speed = m.speed;
      const tickChanged = Math.floor(m.stats.tick / 30) !== Math.floor(this.state.stats.tick / 30);
      this.state.stats = m.stats;
      if (changed || tickChanged) this.emit();
    } else if (m.t === "cityInfo") {
      const p = this.pendingInfo.get(m.req);
      this.pendingInfo.delete(m.req);
      p?.(m.info);
    } else if (m.t === "entityInfo") {
      const p = this.pendingEnt.get(m.req);
      this.pendingEnt.delete(m.req);
      p?.(m.info);
    } else if (m.t === "snapshot") {
      const p = this.pendingSnapshots.get(m.id);
      this.pendingSnapshots.delete(m.id);
      p?.({ data: new Uint8Array(m.data), tick: m.tick });
    } else if (m.t === "error") {
      console.error("[sim]", m.message);
    }
  }

  /** Detailed data for one city (relations, factors, history). */
  cityInfo(id: number): Promise<CityInfo | null> {
    if (!this.worker) return Promise.resolve(null);
    const req = ++this.infoSeq;
    return new Promise((resolve) => {
      this.pendingInfo.set(req, resolve);
      this.worker!.postMessage({ t: "cityInfo", id, req });
    });
  }

  /** The nearest person or animal, with home city and party (from the worker). */
  entityInfo(x: number, y: number, r = 1.5): Promise<EntityInfo | null> {
    if (!this.worker) return Promise.resolve(null);
    const req = ++this.infoSeq;
    return new Promise((resolve) => {
      this.pendingEnt.set(req, resolve);
      this.worker!.postMessage({ t: "entityInfo", x, y, r, req });
    });
  }

  /** Nearest city to a tile position within `maxDist` tiles. */
  cityNear(tx: number, ty: number, maxDist = 6): number {
    let best = -1;
    let bd = maxDist;
    for (const c of this.civ?.cities ?? []) {
      const d = Math.hypot(c.x - tx, c.y - ty);
      if (d < bd) {
        bd = d;
        best = c.id;
      }
    }
    return best;
  }

  /** Ask the worker for a compressed snapshot of the world as it is right now. */
  snapshot(): Promise<{ data: Uint8Array; tick: number }> {
    if (!this.worker) return Promise.reject(new Error("No world loaded"));
    const id = ++this.snapshotSeq;
    return new Promise((resolve) => {
      this.pendingSnapshots.set(id, resolve);
      this.worker!.postMessage({ t: "snapshot", id });
    });
  }

  setRenderOption<K extends keyof RenderOptions>(k: K, v: RenderOptions[K]) {
    this.renderOptions[k] = v;
    if (k === "relations" && this.renderer) this.renderer.cities.showRelations = !!v;
    if (k === "politics" && this.renderer) this.renderer.cities.showPolitics = !!v;
    localStorage.setItem(OPTIONS_KEY, JSON.stringify(this.renderOptions));
    this.emit();
  }

  send(cmd: Command) {
    this.worker?.postMessage({ t: "cmd", cmd });
  }

  togglePause() {
    this.state.paused = !this.state.paused;
    this.send({ c: "setPaused", paused: this.state.paused });
    this.emit();
  }

  cycleSpeed() {
    const i = SPEEDS.indexOf(this.state.speed as (typeof SPEEDS)[number]);
    this.state.speed = SPEEDS[(i + 1) % SPEEDS.length];
    this.send({ c: "setSpeed", speed: this.state.speed });
    this.emit();
  }

  undo() {
    this.send({ c: "undo" });
  }

  selectPower(p: PowerDef | null) {
    this.activePower = p;
    this.pairFirst = -1;
    this.emit();
  }

  /** First city picked for a two-city divine act (-1 = none yet). */
  pairFirst = -1;

  /** A divine act on the city at a tile; two-city acts wait for the second tap. */
  divineAt(p: PowerDef, tx: number, ty: number) {
    if (p.kind !== "divine") return;
    const c = this.cityNear(tx, ty, 14);
    const name = (id: number) => this.civ?.cities.find((q) => q.id === id)?.name ?? "the town";
    if (c < 0) {
      synth.deny();
      toast(p.pair && this.pairFirst >= 0 ? `Now tap a second town for ${p.name}.` : `Tap a town to use ${p.name}.`);
      return;
    }
    if (p.pair) {
      if (this.pairFirst < 0 || this.pairFirst === c) {
        this.pairFirst = c;
        synth.click();
        toast(`${p.name}: ${name(c)} chosen. Now tap the other town.`, "gold");
        return;
      }
      this.send({ c: "divine", act: p.act, a: this.pairFirst, b: c });
      toast(`${p.name}: ${name(this.pairFirst)} and ${name(c)}.`, "good");
      this.pairFirst = -1;
    } else {
      this.send({ c: "divine", act: p.act, a: c });
      toast(`${p.name} on ${name(c)}.`, "good");
    }
    synth.force(p.act);
  }

  setBrush(size?: number, shape?: BrushShape) {
    if (size !== undefined) this.brushSize = Math.max(0, Math.min(24, size));
    if (shape) this.brushShape = shape;
    this.emit();
  }

  private start() {
    this.lastT = performance.now();
    const loop = (t: number) => {
      this.raf = requestAnimationFrame(loop);
      this.tick(t);
    };
    this.raf = requestAnimationFrame(loop);
  }

  stop() {
    cancelAnimationFrame(this.raf);
    this.worker?.terminate();
    this.worker = null;
    this.renderer = null;
  }

  private tick(t: number) {
    const dt = t - this.lastT;
    this.lastT = t;
    this.fpsAcc += dt;
    this.fpsFrames++;
    if (this.fpsAcc >= 500) {
      this.state.fps = Math.round((this.fpsFrames * 1000) / this.fpsAcc);
      this.fpsAcc = 0;
      this.fpsFrames = 0;
      this.emit();
    }
    if (!this.waitingFrame && this.worker) {
      this.waitingFrame = true;
      this.worker.postMessage({ t: "pull" });
    }
    this.cam.update(dt);
    if (this.cam.following >= 0) this.trackFollowed();
    if (this.renderer) {
      const ticks = this.state.stats.tick + (this.state.paused ? 0 : this.renderer.alpha) + this.debugTimeOffset;
      this.renderer.draw(this.cam, this.dpr, t, ticks, this.state.speed);
    }
    if (t - this.lastDiscoveryCheck > 500) {
      this.lastDiscoveryCheck = t;
      this.checkDiscoveries();
    }
  }

  /** Keep the followed creature or person centred; stop when they are gone. */
  private trackFollowed() {
    const e = this.renderer?.ents;
    if (!e) return;
    const id = this.cam.following;
    const a = this.renderer!.alpha;
    for (let o = 0; o < e.length; o += ENT_STRIDE) {
      if (e[o + ENT_STRIDE - 1] !== id) continue;
      if (e[o + 4] !== this.followSpecies) break;
      // Centre on the figure (feet minus half its height), smoothly.
      const x = (e[o + 2] + (e[o] - e[o + 2]) * a) * TILE_PX;
      const y = (e[o + 3] + (e[o + 1] - e[o + 3]) * a) * TILE_PX - 5;
      this.cam.x += (x - this.cam.x) * 0.25;
      this.cam.y += (y - this.cam.y) * 0.25;
      return;
    }
    this.cam.following = -1;
    this.emit();
  }

  private followSpecies = -1;

  /** Follow a creature or person by slot id (the camera zooms in to watch them). */
  follow(id: number, species: number) {
    this.cam.following = id;
    this.followSpecies = species;
    if (this.cam.zoom < 3) this.cam.zoom = 3;
    this.emit();
  }

  /** Witnessing a creature on screen adds it to the codex and unlocks its spawn power. */
  private checkDiscoveries() {
    const r = this.renderer;
    if (!r || this.cam.zoom < 1) return;
    const [x0, y0] = this.cam.screenToWorld(0, 0);
    const [x1, y1] = this.cam.screenToWorld(this.cam.viewW, this.cam.viewH);
    const e = r.ents;
    for (let o = 0; o < e.length; o += ENT_STRIDE) {
      const key = SPECIES[e[o + 4]]?.key;
      if (!key || this.discovered.has(key)) continue;
      if (e[o + 5] & 512 && !((e[o + 5] >> 2) & 7)) continue; // migrated away for the winter: not visible
      const x = e[o] * TILE_PX;
      const y = e[o + 1] * TILE_PX;
      if (x >= x0 && x <= x1 && y >= y0 && y <= y1) {
        this.discovered.add(key);
        localStorage.setItem(CODEX_KEY, JSON.stringify([...this.discovered]));
        for (const fn of this.discoveryListeners) fn(key);
        this.emit();
      }
    }
  }

  /** Nearest creature to a tile position within `maxDist` tiles, from the latest frame. */
  nearestEntity(tx: number, ty: number, maxDist = 2, folkOnly = false): { species: number; x: number; y: number; role: number; id: number } | null {
    const e = this.renderer?.ents;
    if (!e) return null;
    let best = -1;
    let bd = maxDist * maxDist;
    for (let o = 0; o < e.length; o += ENT_STRIDE) {
      const role = (e[o + 5] >> 2) & 7;
      if (folkOnly && (role < 1 || role > 4)) continue;
      // People are tall: a tap on the body (up to 2 tiles above the feet) counts.
      const dx = e[o] - tx;
      const fy = e[o + 1];
      const dy = !folkOnly ? fy - ty : ty > fy ? ty - fy : ty < fy - 2.5 ? fy - 2.5 - ty : 0;
      const d = dx * dx + dy * dy;
      if (d < bd) {
        bd = d;
        best = o;
      }
    }
    return best < 0 ? null : { species: e[best + 4], x: e[best], y: e[best + 1], role: (e[best + 5] >> 2) & 7, id: e[best + ENT_STRIDE - 1] };
  }
}
