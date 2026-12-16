import { POWERS, type PowerDef } from "./content/powers";
import { SPECIES } from "./content/species";
import { Camera } from "./render/camera";
import { Renderer } from "./render/renderer";
import { TILE_PX } from "./render/terrain";
import { ENT_STRIDE, SPEEDS } from "./sim/constants";
import type { BrushShape, Command, FrameStats, FromWorker } from "./sim/protocol";
import { hashSeed } from "./sim/rng";

export interface GameState {
  paused: boolean;
  speed: number;
  stats: FrameStats;
  fps: number;
  seed: string;
  size: number;
}

const CODEX_KEY = "aeonfall.codex";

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
  private readonly listeners = new Set<() => void>();
  readonly discoveryListeners = new Set<(speciesKey: string) => void>();

  activePower: PowerDef | null = null;
  brushSize = 2;
  brushShape: BrushShape = "circle";
  readonly discovered: Set<string>;
  state: GameState = {
    paused: false,
    speed: 1,
    fps: 0,
    seed: "",
    size: 256,
    stats: { tick: 0, entities: 0, tickMs: 0, ticksPerSec: 0, undoDepth: 0 },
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

  get dpr() {
    return Math.min(window.devicePixelRatio || 1, 3);
  }

  resize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.canvas.width = Math.round(w * this.dpr);
    this.canvas.height = Math.round(h * this.dpr);
    this.cam.setView(w, h);
    this.cam.clamp();
  }

  /** Spin up a worker, generate the world, and paint it. */
  async load(seed: string, size: number, onProgress: (f: number, label?: string) => void): Promise<void> {
    this.stop();
    this.state.seed = seed;
    this.state.size = size;
    this.worker = new Worker(new URL("./sim/worker.ts", import.meta.url), { type: "module" });
    const ready = await new Promise<Extract<FromWorker, { t: "ready" }>>((resolve, reject) => {
      this.worker!.onmessage = (ev: MessageEvent<FromWorker>) => {
        const m = ev.data;
        if (m.t === "progress") onProgress(m.fraction * 0.75, m.label);
        else if (m.t === "ready") resolve(m);
        else if (m.t === "error") reject(new Error(m.message));
      };
      this.worker!.onerror = (e) => reject(new Error(e.message));
      const bench = Number(new URLSearchParams(location.search).get("bench")) || undefined;
      this.worker!.postMessage({ t: "init", size, seed: hashSeed(seed), bench });
    });
    this.renderer = new Renderer(this.canvas, ready.w, ready.h, ready.seed, ready.height, ready.ground, ready.feature);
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
      if (m.diffIdx.length) this.renderer.applyDiff(m.diffIdx, m.diffGround, m.diffHeight, m.diffFeature);
      this.renderer.ents = m.ents;
      this.renderer.alpha = m.alpha;
      const changed = m.paused !== this.state.paused || m.speed !== this.state.speed ||
        m.stats.entities !== this.state.stats.entities || m.stats.undoDepth !== this.state.stats.undoDepth;
      this.state.paused = m.paused;
      this.state.speed = m.speed;
      const tickChanged = Math.floor(m.stats.tick / 30) !== Math.floor(this.state.stats.tick / 30);
      this.state.stats = m.stats;
      if (changed || tickChanged) this.emit();
    } else if (m.t === "error") {
      console.error("[sim]", m.message);
    }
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
    this.emit();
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
    this.renderer?.draw(this.cam, this.dpr, t);
    if (t - this.lastDiscoveryCheck > 500) {
      this.lastDiscoveryCheck = t;
      this.checkDiscoveries();
    }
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
  nearestEntity(tx: number, ty: number, maxDist = 2): { species: number; x: number; y: number } | null {
    const e = this.renderer?.ents;
    if (!e) return null;
    let best = -1;
    let bd = maxDist * maxDist;
    for (let o = 0; o < e.length; o += ENT_STRIDE) {
      const dx = e[o] - tx;
      const dy = e[o + 1] - ty;
      const d = dx * dx + dy * dy;
      if (d < bd) {
        bd = d;
        best = o;
      }
    }
    return best < 0 ? null : { species: e[best + 4], x: e[best], y: e[best + 1] };
  }
}
