/**
 * The one scene for stages 1-2: attract-mode flythrough of the hive behind the title.
 *
 * Frame: fixed-step sim (60 Hz) -> interpolated View -> tunnel + atmosphere emit display lists
 * -> backend draws them into the low-res frame texture -> Phaser renders the texture through
 * the HivePostFX pipeline -> the canvas is CSS-upscaled by an exact integer.
 */
import Phaser from 'phaser';
import { availableSize, chooseResolution, type Resolution } from '../core/display';
import { FixedStepLoop, SIM_DT } from '../core/loop';
import { loadSettings, readDevFlags, type DevFlags, type Settings } from '../core/settings';
import { AttractPilot } from '../sim/attract';
import type { RenderBackend } from '../render/backends/backend';
import { Canvas2DBackend } from '../render/backends/canvas2d';
import { GraphicsBackend } from '../render/backends/graphics';
import { SoftBackend } from '../render/backends/soft';
import { DisplayList } from '../render/displaylist';
import { HivePostFX } from '../render/postfx';
import { fovFor, type View } from '../render/tunnel';
import { World } from '../render/world';
import { beginSpriteFrame, pumpWarm, warmCommonSprites } from '../render/sprites';
import { EXPRS } from '../sim/attract';
import { CURTAIN_U } from '../render/spaces';
import { CRUISE, BOOST, heroPoint, SEGMENTS, segmentAt } from '../world/track';
import { paletteFor, zoneMixAt, type ZoneMix } from '../world/zones';
import { FrameStats, PerfOverlay } from '../ui/perf';
import { TitleOverlay } from '../ui/title';

const FRAME_KEY = 'hive-frame';

export interface HiveDebug {
  ready: boolean;
  frames: number;
  res: Resolution | null;
  backend: string;
  /** 'webgl' (post-FX on) or 'canvas' (fallback, no post-FX) */
  renderer: string;
  /** capture mode: advance the clock by dt seconds and resolve after the frame is drawn */
  frame(dt: number): Promise<void>;
  stats(): ReturnType<FrameStats['summary']> & { last: FrameStats['last']; phases: ReturnType<FrameStats['phaseSummary']>; cells: number; polys: number; ticks: number };
  resetStats(): void;
  quality(): number;
  /** internal-resolution frame as RGBA bytes (capture mode) */
  pixels(): Promise<{ w: number; h: number; data: number[] }>;
  setTitle(v: boolean): void;
  jump(s: number): void;
  view(): View;
  /** art-review stills: one per space kind */
  shots(): { name: string; s: number; title?: boolean }[];
}

declare global {
  interface Window {
    __hive?: HiveDebug;
  }
}

const CHAMBER = SEGMENTS[1]!;
const TITLE_FROM = CHAMBER.start + 16;
const TITLE_TO = CHAMBER.start + CHAMBER.len - 45;
const TITLE_PACE = 0.22;

export class HiveScene extends Phaser.Scene {
  private res!: Resolution;
  private flags!: DevFlags;
  private settings!: Settings;
  private loop = new FixedStepLoop();
  private pilot!: AttractPilot;
  private world = new World();
  private title = new TitleOverlay();
  private lists = { main: new DisplayList(), decal: new DisplayList(1024, 8192), glow: new DisplayList(2048, 16384), fg: new DisplayList(256, 4096), ui: new DisplayList(64, 256) };
  private backend!: RenderBackend;
  private tex: Phaser.Textures.CanvasTexture | null = null;
  private image: Phaser.GameObjects.Image | null = null;
  private post: HivePostFX | null = null;
  private stats = new FrameStats();
  private perf!: PerfOverlay;
  private showTitle = true;
  private lastNow = 0;
  private pendingAdvance = 0;
  private frameWaiters: (() => void)[] = [];
  private renderStart = 0;
  private framesDrawn = 0;
  private view: View = { s: 0, roll: 0, lampX: 0, lampY: 0, lampZ: 1.3, speed: 0, fov: 1, time: 0, swayX: 0, swayY: 0, boost: 0, camX: 0, camY: 0 };
  private readonly mix: ZoneMix = { a: 0, b: 0, w: 0 };
  private readonly palette = new Float32Array(96);
  private lastViewTime = 0;
  /** extra camera shake (px) from hits, decaying */
  private shake = 0;
  /** adaptive quality: 0 full, 1 shorter detail range, 2 reduced effects */
  private quality = 0;
  private qualityTimer = 0;
  private qualityCalm = 0;

  constructor() {
    super('hive');
  }

  create(): void {
    this.flags = readDevFlags();
    this.settings = loadSettings();
    this.showTitle = !this.flags.noTitle;
    this.res = chooseResolution(availableSize().w, availableSize().h, window.devicePixelRatio || 1);
    this.pilot = new AttractPilot(this.flags.seed, {
      cruise: this.flags.speed ?? CRUISE,
      boostSpeed: (this.flags.speed ?? CRUISE) + (BOOST - CRUISE),
      // the title hovers in the Great Chamber, not in a corridor
      start: this.flags.at || (this.showTitle ? TITLE_FROM : 0),
    });
    if (this.showTitle) {
      this.pilot.pace = TITLE_PACE;
      this.world.title = 1;
    }
    this.perf = new PerfOverlay(this.flags.perf);
    this.setupFrame();
    this.applyCanvasSize();
    warmCommonSprites(this.world.zipPx(), this.showTitle ? Math.round(this.world.zipPx() * 1.5) : 0);

    window.addEventListener('resize', () => this.onResize());
    this.input.keyboard?.on('keydown-P', () => this.perf.toggle());
    this.input.keyboard?.on('keydown-SPACE', () => (this.showTitle = !this.showTitle));
    for (let i = 1; i <= 8; i++) this.input.keyboard?.on(`keydown-${'ZERO,ONE,TWO,THREE,FOUR,FIVE,SIX,SEVEN,EIGHT'.split(',')[i]}`, () => this.jumpToZone(i - 1));
    this.input.on('pointerdown', () => (this.showTitle = !this.showTitle));

    this.game.events.on(Phaser.Core.Events.PRE_RENDER, () => (this.renderStart = performance.now()));
    this.game.events.on(Phaser.Core.Events.POST_RENDER, () => {
      this.stats.last.render = performance.now() - this.renderStart;
      this.stats.last.post = this.post?.lastMs ?? 0;
      this.framesDrawn++;
      const w = this.frameWaiters;
      this.frameWaiters = [];
      for (const f of w) f();
    });

    window.__hive = {
      ready: true,
      frames: 0,
      res: this.res,
      backend: this.backend.name,
      renderer: this.renderer.type === Phaser.WEBGL ? 'webgl' : 'canvas',
      frame: (dt: number) =>
        new Promise<void>((resolve) => {
          this.pendingAdvance += dt;
          this.frameWaiters.push(resolve);
        }),
      stats: () => ({
        ...this.stats.summary(),
        last: { ...this.stats.last },
        phases: this.stats.phaseSummary(),
        cells: this.world.t.stats.cells,
        polys: this.world.t.stats.polys,
        ticks: this.loop.ticks,
      }),
      resetStats: () => this.stats.reset(),
      quality: () => this.quality,
      pixels: () => this.readPixels(),
      setTitle: (v: boolean) => (this.showTitle = v),
      jump: (s: number) => this.jumpTo(s),
      view: () => ({ ...this.view }),
      shots: () => [
        { name: 'title', s: SEGMENTS[1]!.start + CURTAIN_U - 24, title: true },
        ...SEGMENTS.filter((g) => g.open || g.index === 2).map((g) => ({ name: g.open ? g.kind : 'corridor', s: g.kind === 'chamber' ? g.start + CURTAIN_U - 16 : g.open ? heroPoint(g) : g.start + g.len * 0.5 })),
      ],
    };
    document.body.dataset.ready = '1';
  }

  private setupFrame(): void {
    const { width: W, height: H } = this.res;
    this.scale.resize(W, H);
    this.world.resize(W, H);
    const useGraphics = this.flags.backend === 'graphics';
    if (!this.tex) {
      this.tex = this.textures.createCanvas(FRAME_KEY, W, H);
      if (!this.tex) throw new Error('could not create frame texture');
      this.image = this.add.image(0, 0, FRAME_KEY).setOrigin(0, 0).setDepth(0);
      if (useGraphics) {
        this.backend = new GraphicsBackend(this, 1);
      } else if (this.flags.backend === 'canvas') {
        this.backend = new Canvas2DBackend(this.tex);
      } else {
        this.backend = new SoftBackend(this.tex);
      }
      if (this.renderer.type === Phaser.WEBGL && !this.flags.noPost) {
        const r = this.renderer as Phaser.Renderer.WebGL.WebGLRenderer;
        if (!r.pipelines.postPipelineClasses.has(HivePostFX.KEY)) r.pipelines.addPostPipeline(HivePostFX.KEY, HivePostFX);
        this.cameras.main.setPostPipeline(HivePostFX.KEY);
        const p = this.cameras.main.getPostPipeline(HivePostFX.KEY);
        this.post = (Array.isArray(p) ? p[0] : p) as HivePostFX;
        this.world.gpuFlash = true;
      }
    } else {
      this.tex.setSize(W, H);
      this.backend.resize(W, H);
    }
    this.image?.setVisible(!useGraphics);
    this.cameras.main.setSize(W, H);
  }

  private applyCanvasSize(): void {
    const c = this.game.canvas;
    c.style.width = `${this.res.cssWidth}px`;
    c.style.height = `${this.res.cssHeight}px`;
    c.setAttribute('aria-label', `Hive Rush. ${'Gleyde Technologies, LLC · Created by Sam Eyde III'}`);
    if (window.__hive) window.__hive.res = this.res;
  }

  private onResize(): void {
    const r = chooseResolution(availableSize().w, availableSize().h, window.devicePixelRatio || 1);
    if (r.width === this.res.width && r.height === this.res.height && r.scale === this.res.scale) {
      this.res = r;
      this.applyCanvasSize();
      return;
    }
    this.res = r;
    this.setupFrame();
    this.applyCanvasSize();
  }

  /** Read back the presented canvas (post-FX included) at internal resolution. */
  private readPixels(): Promise<{ w: number; h: number; data: number[] }> {
    return new Promise((resolve) => {
      const src = this.game.canvas;
      const c = document.createElement('canvas');
      c.width = src.width;
      c.height = src.height;
      const ctx = c.getContext('2d')!;
      ctx.drawImage(src, 0, 0);
      const d = ctx.getImageData(0, 0, c.width, c.height);
      resolve({ w: c.width, h: c.height, data: Array.from(d.data) });
    });
  }

  private jumpTo(s: number): void {
    const p = this.pilot;
    p.cur.s = s;
    p.prev.s = s;
  }

  private jumpToZone(i: number): void {
    const open = SEGMENTS.filter((g) => g.open);
    const g = open[i % open.length]!;
    this.jumpTo(g.start - 25);
  }

  /** Ease the title pose in or out; on the title, loop the hover through the Great Chamber. */
  private updateTitlePose(dt: number): void {
    const on = this.showTitle ? 1 : 0;
    const k = 1 - Math.exp(-dt / 0.3);
    this.world.title += (on - this.world.title) * k;
    if (Math.abs(on - this.world.title) < 0.002) this.world.title = on;
    this.pilot.pace += ((this.showTitle ? TITLE_PACE : 1) - this.pilot.pace) * k;
    if (this.showTitle && this.pilot.cur.s > TITLE_TO && this.pilot.cur.s < TITLE_TO + 40) this.jumpTo(TITLE_FROM);
  }

  override update(): void {
    const now = performance.now();
    const realDt = this.lastNow ? (now - this.lastNow) / 1000 : 1 / 60;
    this.lastNow = now;
    const t0 = performance.now();

    let dt = realDt;
    if (this.flags.capture) {
      dt = this.pendingAdvance;
      this.pendingAdvance = 0;
    }
    this.updateTitlePose(dt);
    const alpha = this.loop.advance(dt, () => this.pilot.step());
    const t1 = performance.now();
    this.buildView(alpha);
    const vdt = Math.max(0, this.view.time - this.lastViewTime);
    this.lastViewTime = this.view.time;

    // --- emit -------------------------------------------------------------------------------
    const L = this.lists;
    L.main.reset();
    L.decal.reset();
    L.glow.reset();
    L.ui.reset();
    this.adaptQuality(realDt);
    const reduced = this.settings.reducedEffects || this.quality >= 2;
    this.world.t.lodNear = this.quality === 0 ? 7.5 : 5.5;
    if (!this.flags.capture) beginSpriteFrame(1.2);
    L.fg.reset();
    this.world.frame(this.view, L, reduced, EXPRS[this.pilot.cur.expr] ?? 'smile');
    const seg = segmentAt(this.view.s + 2);
    this.title.draw(L.ui, this.res.width, this.res.height, this.view.time, this.showTitle, seg.open ? seg.index : -1, vdt);
    const t2 = performance.now();

    // --- draw -------------------------------------------------------------------------------
    this.backend.draw([L.main, L.decal, L.glow, L.fg, L.ui], this.world.clearColor(this.view.s));
    const t3 = performance.now();
    this.backend.present();
    const t4 = performance.now();

    this.updatePost();
    // spare time on light frames pre-paints sprites the race will need
    if (!this.flags.capture && !location.search.includes("nowarm") && performance.now() - t0 < 7) pumpWarm(this.showTitle ? 4 : 2);

    const last = this.stats.last;
    last.sim = t1 - t0;
    last.build = t2 - t1;
    last.raster = t3 - t2;
    last.upload = t4 - t3;
    last.cpu = t4 - t0 + last.render;
    last.frame = realDt * 1000;
    this.stats.push(realDt * 1000, last.cpu);
    if (window.__hive) window.__hive.frames++;
    this.perf.update(realDt, this.stats, `${this.res.width}x${this.res.height} x${this.res.scale}  ${this.backend.name}  q${this.quality} cells ${this.world.t.stats.cells} polys ${this.world.t.stats.polys} props ${this.world.stats.props}\n${segmentAt(this.view.s).kind} s ${this.view.s.toFixed(0)} m  v ${this.view.speed.toFixed(1)}`);
  }

  /**
   * Adaptive quality: if the CPU frame cost stays high (slow phone), shorten the near-detail
   * range, then fall back to reduced effects; step back up when there is headroom again.
   * Off in capture mode so captures are reproducible.
   */
  private adaptQuality(dt: number): void {
    if (this.flags.quality !== null) {
      this.quality = this.flags.quality;
      return;
    }
    if (this.flags.capture) return;
    this.qualityTimer += dt;
    if (this.qualityTimer < 1.5) return;
    this.qualityTimer = 0;
    const cpu = this.stats.summary().cpuP50;
    if (cpu > 10 && this.quality < 2) {
      this.quality++;
      this.qualityCalm = 0;
      this.stats.reset();
    } else if (cpu < 4.5 && this.quality > 0) {
      if (++this.qualityCalm >= 4) {
        this.quality--;
        this.qualityCalm = 0;
        this.stats.reset();
      }
    } else {
      this.qualityCalm = 0;
    }
  }

  private buildView(alpha: number): void {
    const a = this.pilot.prev;
    const b = this.pilot.cur;
    const l = (x: number, y: number): number => x + (y - x) * alpha;
    const v = this.view;
    v.s = l(a.s, b.s);
    v.time = (b.tick - 1 + alpha) * SIM_DT;
    v.speed = l(a.speed, b.speed);
    v.boost = l(a.boost, b.boost);
    const reducedMotion = this.settings.reducedMotion;
    // roll is wrapped to (-pi, pi]: interpolate along the short way round
    let dr = b.viewRoll - a.viewRoll;
    dr -= Math.PI * 2 * Math.round(dr / (Math.PI * 2));
    v.roll = a.viewRoll + dr * alpha + (reducedMotion ? 0 : Math.sin(v.time * 0.7) * 0.015);
    v.lampX = l(a.x, b.x);
    v.lampY = l(a.y, b.y);
    v.lampZ = 1.3;
    v.camX = l(a.camX, b.camX);
    v.camY = l(a.camY, b.camY);
    // FOV breathes with speed and boost, and widens in open spaces
    v.fov = fovFor(v.speed, v.boost, l(a.open, b.open));
    v.swayX = reducedMotion ? 0 : Math.sin(v.time * 0.9) * 0.6;
    v.swayY = reducedMotion ? 0 : Math.sin(v.time * 1.3 + 1) * 0.5 - (this.res.height > this.res.width ? this.res.height * 0.04 : 0);
    // a fine buzz that grows with speed: still at cruise, rattling flat out on boost
    if (!reducedMotion) {
      const amp = Math.min(1.1, Math.max(0, v.speed - 19) * 0.12) + v.boost * 0.45 + this.shake;
      v.swayX += (Math.sin(v.time * 71) + Math.sin(v.time * 43.7)) * 0.5 * amp;
      v.swayY += (Math.cos(v.time * 59) + Math.sin(v.time * 37.3)) * 0.5 * amp;
    }
  }

  private updatePost(): void {
    const p = this.post;
    if (!p) return;
    const s = this.settings;
    const reduced = s.reducedEffects;
    zoneMixAt(this.view.s + 6, this.mix);
    paletteFor(this.mix, this.palette);
    p.params.palette = this.palette;
    p.params.time = this.view.time;
    p.params.bloom = s.bloom && !reduced ? 0.6 + this.view.boost * 0.3 : 0;
    p.params.chroma = s.chroma ? this.view.boost * 0.045 : 0;
    p.params.shimmer = 0;
    p.params.vignette = s.vignette ? 1 : 0;
    // palette quantisation off: the world is authored in exact colours now, and a 32-colour zone
    // palette turned the sky and the meadow amber (ART_LOG round 01)
    p.params.quant = 0;
    p.params.grain = 0;
    p.params.flash = this.world.flash;
  }
}
