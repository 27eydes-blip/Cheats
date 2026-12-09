/**
 * The one scene for stages 1-2: attract-mode flythrough of the hive behind the title.
 *
 * Frame: fixed-step sim (60 Hz) -> interpolated View -> tunnel + atmosphere emit display lists
 * -> backend draws them into the low-res frame texture -> Phaser renders the texture through
 * the HivePostFX pipeline -> the canvas is CSS-upscaled by an exact integer.
 */
import Phaser from 'phaser';
import { availableSize, chooseResolution, isGpuFast, type Resolution } from '../core/display';
import { FixedStepLoop, FramePacer, SIM_DT } from '../core/loop';
import { loadSettings, readDevFlags, saveSettings, type DevFlags, type Settings } from '../core/settings';
import { AttractPilot } from '../sim/attract';
import type { RenderBackend } from '../render/backends/backend';
import { Canvas2DBackend } from '../render/backends/canvas2d';
import { GraphicsBackend } from '../render/backends/graphics';
import { SoftBackend } from '../render/backends/soft';
import { noise1 } from '../core/noise';
import { BLEND_ALPHA, DisplayList } from '../render/displaylist';
import { HivePostFX } from '../render/postfx';
import { HdTextLayer } from '../render/hdtext';
import { fovFor, type View } from '../render/tunnel';
import { World } from '../render/world';
import { beginSpriteFrame, pumpWarm, useLooks, warmCommonSprites } from '../render/sprites';
import { EXPRS } from '../sim/attract';
import { CURTAIN_U } from '../render/spaces';
import { CRUISE, BOOST, heroPoint, SEGMENTS, segmentAt } from '../world/track';
import { paletteFor, zoneMixAt, type ZoneMix } from '../world/zones';
import { FrameStats, PerfOverlay } from '../ui/perf';
import { TitleOverlay } from '../ui/title';
import { Race, RIVALS } from '../sim/race';
import { loadFeel, type Feel } from '../sim/feel';
import { RaceHud, inRect } from '../ui/hud';
import { mountFeelLab } from '../ui/feellab';
import { mountSettings, type SettingsPanel } from '../ui/settings';
import { Sfx } from '../audio/sfx';
import { haptics } from '../core/haptics';
import { SURGE_TIME } from '../sim/race';
import { Bot } from '../sim/bot';
import { LocalProfileStore } from '../meta/profile';
import { applyRace, dayKey, refreshDaily, TRACK_ID, type Profile } from '../meta/progress';
import { skin as skinById, priceOf, SKINS } from '../skins';
import { buySkin, equipSkin, rankOf } from '../meta/progress';
import { Garage } from '../ui/garage';
import { FrameTrace } from '../core/trace';
import { mountGlitchButton } from '../ui/debug';
import { mountDaily, mountRanks, type Sheet } from '../ui/meta';
import { CareerUI } from '../ui/career/shell';
import { DRILLS, drillStats, type DrillDef, type DrillStats } from '../career/drills';
import { GAME_INFO, type Game } from '../career/career';
import type { RaceDay } from '../career/raceday';
import { Broadcast } from '../ui/career/broadcast';
import { beeLook } from '../ui/career/kit';
import { resetField } from '../sim/rivals';

const HINT_KEY = 'hive-rush.hinted.v1';
/** set once a race has used an item and landed a roll: the coach tips stop */
const COACH_KEY = 'hive-rush.coached.v4';
const store = {
  get(k: string): string | null {
    try {
      return globalThis.localStorage?.getItem(k) ?? null;
    } catch {
      return null;
    }
  },
  set(k: string, v: string): void {
    try {
      globalThis.localStorage?.setItem(k, v);
    } catch {
      /* private mode */
    }
  },
};

const FRAME_KEY = 'hive-frame';
const UI_KEY = 'hive-ui';
const VEIL = 0xff0a0410;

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
  glitchCode?: () => string;
  hitches?: () => number;
  input?: () => { down: number; up: number; drag: number };
  quality(): number;
  /** internal-resolution frame as RGBA bytes (capture mode) */
  pixels(): Promise<{ w: number; h: number; data: number[] }>;
  setTitle(v: boolean): void;
  jump(s: number): void;
  view(): View;
  /** art-review stills: one per space kind */
  shots(): { name: string; s: number; title?: boolean }[];
  /** start a race now (as the PLAY button does) */
  startRace(): void;
  /** the title's menu pills (frame pixels) */
  menu(): { id: string; x: number; y: number; w: number; h: number }[];
  /** per-frame telemetry for the glitch tools: camera, Zip on screen, pacing, quality */
  tele(): { s: number; roll: number; swayX: number; swayY: number; zipX: number; zipY: number; alpha: number; ticks: number; quality: number; scale: number; fov: number };
  /** test hook: set the race's Flow (1 = a Surge is ready) */
  autopilot?: (skill: number, seed?: number) => void;
  openMenu?: (id: string) => void;
  garage?: (action: string, arg?: number) => void;
  profile?: () => unknown;
  setFlow(v: number): void;
  race(): { phase: string; place: number; t: number; pollen: number; s: number; meter: number; flow: number; surge: number; draft: number } | null;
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
  private lists = { main: new DisplayList(), decal: new DisplayList(1024, 8192), glow: new DisplayList(2048, 16384), fg: new DisplayList(256, 4096), ui: new DisplayList(512, 4096) };
  private worldLists = [this.lists.main, this.lists.decal, this.lists.glow, this.lists.fg];
  private uiLists = [this.lists.ui];
  private race: Race | null = null;
  private hud = new RaceHud();
  private sfx = new Sfx();
  private feel: Feel = loadFeel();
  private settingsPanel: SettingsPanel | null = null;
  private dailySheet: Sheet | null = null;
  private ranksSheet: Sheet | null = null;
  private readonly garage = new Garage();
  /** seconds left in a Garage test flight (0 = none) */
  private testT = 0;
  private steerId = -1;
  private boostId = -1;
  private lastPX = 0;
  private lastPY = 0;
  private swipeT = 0;
  private swipeX = 0;
  private keys = { l: false, r: false, u: false, d: false, boost: false };
  /** juice: real seconds of hit-stop (sim frozen) and of slow motion left, and the FOV punch */
  private hitStop = 0;
  private slowMo = 0;
  private fovPunch = 0;
  private bank = 0;
  /** eased Honey Surge look (0..1) and Flow (0..1) for the post-FX */
  private gold = 0;
  private flowLook = 0;
  private readonly rivalXY = { x: 0, y: 0 };
  private readonly tele = { s: 0, roll: 0, swayX: 0, swayY: 0, zipX: 0, zipY: 0, alpha: 0, ticks: 0, quality: 0, scale: 1, fov: 1 };
  private backend!: RenderBackend;
  private tex: Phaser.Textures.CanvasTexture | null = null;
  private image: Phaser.GameObjects.Image | null = null;
  /** HUD/title layer: its own transparent texture over the post-FX'd world, so chroma, bloom,
   * vignette and grading never touch text (soft backend on WebGL only) */
  private uiTex: Phaser.Textures.CanvasTexture | null = null;
  private uiBackend: SoftBackend | null = null;
  /** Round 42: text drawn by the GPU with a real font at the canvas's resolution */
  private hdText: HdTextLayer | null = null;
  private post: HivePostFX | null = null;
  private stats = new FrameStats();
  private perf!: PerfOverlay;
  private showTitle = true;
  private lastNow = 0;
  /** the last seconds of frames: #perf hitch counter and the #debug glitch code */
  readonly trace = new FrameTrace();
  /** last raw frame interval (ms) and the share of recent frames that missed the cadence */
  private lastRaw = 16.7;
  /** touches seen and drag distance handed to the race (the phone CI test's missed-touch check) */
  private readonly inputStats = { down: 0, up: 0, drag: 0 };
  private dropEma = 0;
  /** the tab was hidden: the next frame is a resume, not a hitch */
  private resumed = false;
  private readonly perfText = (): string =>
    `${this.res.width}x${this.res.height} x${this.res.scale}  ${this.backend.name}  q${this.quality} cells ${this.world.t.stats.cells} polys ${this.world.t.stats.polys} props ${this.world.stats.props}\n` +
    `${segmentAt(this.view.s).kind} s ${this.view.s.toFixed(0)} m  v ${this.view.speed.toFixed(1)}\n` +
    `hitches ${this.trace.hitches}${this.trace.lastHitchAt >= 0 ? ` (last ${((performance.now() - this.trace.lastHitchAt) / 1000).toFixed(1)} s ago)` : ''}`;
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
  /** the shake actually applied: eased toward `shake` over ~30 ms so a hit ramps in, not pops */
  private shakeAmp = 0;
  /** frames presented so far (the canvas is revealed after the second) */
  private presented = 0;
  /** races started this session: repeats get the quick intro and countdown */
  /** capture-mode autopilot (`__hive.autopilot(skill)`) for recorded footage */
  private bot: Bot | null = null;
  private readonly profileStore = new LocalProfileStore();
  /** the player's progress and cosmetics (meta/progress.ts) */
  profile: Profile = this.profileStore.load();

  /** Wear a skin everywhere Zip appears: the tunnel, the title, the HUD effects. */
  equip(id: string): void {
    const s = skinById(id);
    this.world.skin = s;
    this.hud.skin = s;
  }
  private racesRun = 0;
  /** the career shell (DOM), made on first use */
  career: CareerUI | null = null;
  /** race day in progress: the RaceDay, the callback, a replay's last tick, the camera shot */
  private day: { day: RaceDay; done: (d: RaceDay) => void; until: number; shot: number; shotT: number } | null = null;
  private bcast: Broadcast | null = null;
  private camShot = 0;
  /** a training drill in progress */
  private drill: { def: DrillDef; done: (s: DrillStats) => void } | null = null;
  /**
   * Scene-cut cover (0..1 of a dark veil over everything): the camera never hard-cuts on screen.
   * A dip fades out first and runs `dipAction` at full cover; then it fades back in.
   */
  private veil = 0;
  private dipAction: (() => void) | null = null;
  /** adaptive quality: 0 full, 1 shorter detail range, 2 reduced effects */
  private quality = 0;
  /** seconds the frame cost has been over budget / comfortably under it */
  private qualityOver = 0;
  private qualityCalm = 0;
  /** smoothed CPU ms per frame for the quality governor */
  private cpuEma = 0;
  /** detail range, eased between quality levels so a change is a slow fade, not a pop */
  private lodNear = 7.5;
  private readonly pace = new FramePacer();

  constructor() {
    super('hive');
  }

  create(): void {
    this.flags = readDevFlags();
    this.settings = loadSettings();
    this.applySettings();
    this.showTitle = !this.flags.noTitle;
    this.res = chooseResolution(availableSize().w, availableSize().h, window.devicePixelRatio || 1, !this.flags.pixel);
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
    // the container can change without a window resize (safe-area insets, the host iframe):
    // ResizeObserver runs after this frame's rAF, so redraw right away or the resized (cleared)
    // canvas would be painted blank for a frame
    const box = document.getElementById('game');
    if (box && typeof ResizeObserver !== 'undefined') {
      new ResizeObserver(() => {
        const a = availableSize();
        const r = chooseResolution(a.w, a.h, window.devicePixelRatio || 1, !this.flags.pixel);
        if (r.width === this.res.width && r.height === this.res.height && r.scale === this.res.scale && r.cssWidth === this.res.cssWidth) return;
        this.onResize();
        this.game.loop.tick();
      }).observe(box);
    }
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) this.resumed = true;
    });
    window.addEventListener('pageshow', () => (this.resumed = true));
    const debugHash = (): void => {
      if (location.hash.includes('debug') && !document.getElementById('glitch')) mountGlitchButton(() => this.glitchCode());
    };
    debugHash();
    window.addEventListener('hashchange', debugHash);
    this.input.keyboard?.on('keydown-P', () => this.perf.toggle());
    for (let i = 1; i <= 8; i++) this.input.keyboard?.on(`keydown-${'ZERO,ONE,TWO,THREE,FOUR,FIVE,SIX,SEVEN,EIGHT'.split(',')[i]}`, () => this.jumpToZone(i - 1));
    this.setupInput();
    if (this.flags.feel) mountFeelLab(this.feel);
    refreshDaily(this.profile, dayKey(new Date()));
    this.equip(this.profile.equipped);
    this.hud.onRankUp = () => {
      this.sfx.surge();
      haptics.success();
    };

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
      glitchCode: () => this.glitchCode(),
      hitches: () => this.trace.hitches,
      input: () => ({ ...this.inputStats }),
      quality: () => this.quality,
      pixels: () => this.readPixels(),
      setTitle: (v: boolean) => (this.showTitle = v),
      jump: (s: number) => this.jumpTo(s),
      view: () => ({ ...this.view }),
      startRace: () => this.startRace(),
      menu: () => this.title.menu.map((m) => ({ ...m })),
      tele: () => ({ ...this.tele }),
      openMenu: (id: string) => (id === 'career' ? this.openCareer() : this.openMenu(id)),
      garage: (action: string, arg?: number) => {
        if (action === 'select' && arg !== undefined) this.garage.sel = arg;
        else this.garageAction(-1, -1, action);
      },
      profile: () => JSON.parse(JSON.stringify(this.profile)),
      autopilot: (skill: number, seed = 1) => {
        this.bot = skill > 0 ? new Bot(skill, seed) : null;
      },
      setFlow: (v: number) => {
        if (this.race) this.race.flow = v;
      },
      race: () => {
        const r = this.race;
        return r ? { phase: r.phase, place: r.place, t: r.t, pollen: r.pollen, s: r.zipS, meter: r.meter, flow: r.flow, surge: r.surgeT, draft: r.draft } : null;
      },
      shots: () => [
        { name: 'title', s: SEGMENTS[1]!.start + CURTAIN_U - 24, title: true },
        ...SEGMENTS.filter((g) => g.open || g.index === 2).map((g) => ({ name: g.open ? g.kind : 'corridor', s: g.kind === 'chamber' ? g.start + CURTAIN_U - 16 : g.open ? heroPoint(g) : g.start + g.len * 0.5 })),
      ],
    };
    document.body.dataset.ready = '1';
    if (this.flags.race) this.startRace();
  }

  // -------------------------------------------------------------------------------------------
  // race flow and input

  private startRace(at = 0, seed = this.flags.seed): void {
    // the last race's nemesis: whoever finished just ahead of Zip (or right behind a winner)
    const last = this.race;
    const nemesis = this.racesRun > 0 && last ? last.quip().who : -1;
    // the classic five on the grid (a career race may have dressed it differently)
    resetField();
    useLooks(['VEX', 'TANK', 'JINX', 'RONIN', 'GLITCH']);
    this.hud.auto = false;
    this.world.zipLook = null;
    this.beginRace(new Race(seed, this.feel, at, this.racesRun > 0), nemesis);
  }

  private beginRace(r: Race, nemesis: number): void {
    this.racesRun++;
    this.race = r;
    this.pilot = r.pilot;
    this.showTitle = false;
    this.world.finishGate = true;
    this.world.taken = r.taken;
    this.world.fx = r;
    this.world.rivalDz = new Float32Array(RIVALS);
    this.world.rivalPos = new Float32Array(RIVALS * 2);
    this.hud.intro(nemesis);
    this.hud.showHint = store.get(HINT_KEY) === null;
    this.hud.coach = store.get(COACH_KEY) === null;
    this.hud.newBest = false;
    this.hud.reset();
    this.hud.safe = { top: 2, bottom: 2, left: 2, right: 2 };
    this.hitStop = 0;
    this.slowMo = 0;
    store.set(HINT_KEY, '1');
    this.steerId = -1;
    this.boostId = -1;
    this.loop = new FixedStepLoop();
    this.lastViewTime = 0;
    // the camera jumps to the start line: open on a dark veil that lifts, never a hard cut
    this.veil = 0.9;
  }

  /**
   * Race day: the bee races on its own (its jockey flies), the broadcast overlay shows the race,
   * coach calls freeze it until answered. `from` > 0 replays: fast-forward headless to that tick,
   * then show 6 s.
   */
  runCareerRace(day: RaceDay, done: (d: RaceDay) => void, from = -1): void {
    this.career?.hide();
    useLooks(day.plan.field.map((e) => e.name));
    if (from > 0) {
      while (day.tick < from && !day.done) day.step();
      day.race.events.length = 0;
    }
    this.beginRace(day.race, -1);
    this.hud.auto = true;
    this.world.zipLook = beeLook(day.bee, this.profile.equipped === 'honey' ? null : this.world.skin);
    this.hud.showHint = false;
    this.hud.coach = false;
    this.day = { day, done, until: from > 0 ? from + 400 : -1, shot: 0, shotT: 0 };
    this.bcast = new Broadcast(day, (id) => day.answer(id), () => day.cheer(), from > 0);
    if (from > 0) this.veil = 0.6;
  }

  private endCareerRace(): void {
    const d = this.day;
    if (!d) return;
    this.day = null;
    this.bcast?.destroy();
    this.bcast = null;
    this.hud.auto = false;
    this.world.zipLook = null;
    this.camShot = 0;
    this.race = null;
    this.toMenu();
    d.done(d.day);
  }

  /** broadcast camera: hard cuts between a few framings, and to the big moments */
  private broadcastCam(dt: number): void {
    const d = this.day;
    if (!d) return;
    const day = d.day;
    const r = day.race;
    d.shotT -= dt;
    const last = day.lines[day.lines.length - 1];
    const hot = last && last.t > r.t - 0.05 && (last.kind === 'ability' || last.kind === 'drama');
    if ((d.shotT <= 0 || (hot && d.shot !== 2)) && r.phase === 'racing') {
      // shot order comes from the race clock: the same race cuts the same way
      const k = Math.floor(r.t * 7.3) % 4;
      d.shot = hot ? 2 : r.progress > 0.9 ? 1 : [0, 1, 0, 3][k]!;
      d.shotT = hot ? 3 : 5 + (k & 1) * 3;
      this.bcast?.setShot(['CAM 1 · CHASE', 'CAM 2 · WIDE', 'CAM 3 · TIGHT', 'CAM 4 · LOW'][d.shot]!, d.shot === 1);
    }
    this.camShot = d.shot;
  }

  /** A training game: a short flight from a point on the track with a time limit. */
  runDrill(game: Game, seed: number, done: (s: DrillStats) => void): void {
    const def = DRILLS[game];
    this.career?.hide();
    this.startRace(def.start, seed);
    this.race!.skipIntro();
    this.hud.intro(-1);
    this.drill = { def, done };
    this.hud.banner = `${GAME_INFO[game].name} · ${def.goal}`;
    this.hud.bannerLeft = def.limit;
  }

  private endDrill(): void {
    const d = this.drill;
    const r = this.race;
    if (!d || !r) return;
    const st = drillStats(r, d.def);
    this.drill = null;
    this.hud.banner = null;
    this.toMenu();
    d.done(st);
  }

  private toMenu(): void {
    if (this.drill) return this.endDrill();
    this.race = null;
    this.world.finishGate = false;
    this.world.taken = null;
    this.world.fx = null;
    this.world.rivalDz = null;
    this.world.rivalPos = null;
    this.world.surge = 0;
    this.pilot = new AttractPilot(this.flags.seed, { cruise: CRUISE, boostSpeed: BOOST, start: TITLE_FROM });
    this.pilot.pace = TITLE_PACE;
    this.showTitle = true;
    this.loop = new FixedStepLoop();
    this.lastViewTime = 0;
    this.veil = 0.9;
  }

  /** Fade to dark, run `action` (a camera jump) under full cover, fade back in. */
  private dip(action: () => void): void {
    if (this.dipAction) return;
    this.dipAction = action;
  }

  private updateVeil(dt: number): void {
    if (this.dipAction) {
      this.veil = Math.min(1, this.veil + dt / 0.22);
      if (this.veil >= 1) {
        const a = this.dipAction;
        this.dipAction = null;
        a();
      }
    } else if (this.veil > 0) this.veil = Math.max(0, this.veil - dt / 0.35);
  }

  /** DOM pointer + keyboard. Drag anywhere steers (relative), the boost button is held. */
  private setupInput(): void {
    const canvas = this.game.canvas;
    canvas.style.touchAction = 'none';
    // touches are caught on the whole-screen container, not just the canvas: a thumb that lands
    // in the letterbox or the safe-area padding still steers (it used to be a lost touch)
    const pad = (document.getElementById('game') ?? canvas) as HTMLElement;
    pad.style.touchAction = 'none';
    // no rubber-banding, scrolling or pinch-zoom of the page (or the host page round an iframe);
    // sheets that scroll keep their own touchmove
    const scrollable = (t: EventTarget | null): boolean => t instanceof Element && !!t.closest('#daily, #ranks, #settings, #glitch-sheet, #career');
    document.addEventListener('touchmove', (e) => !scrollable(e.target) && e.cancelable && e.preventDefault(), { passive: false });
    for (const g of ['gesturestart', 'gesturechange', 'dblclick']) document.addEventListener(g, (e) => e.preventDefault(), { passive: false });
    const toFrame = (e: PointerEvent): { x: number; y: number } => {
      const r = canvas.getBoundingClientRect();
      return { x: ((e.clientX - r.left) / r.width) * this.res.width, y: ((e.clientY - r.top) / r.height) * this.res.height };
    };
    pad.addEventListener('pointerdown', (e) => {
      this.trace.pending |= 2;
      this.inputStats.down++;
      this.sfx.unlock();
      const p = toFrame(e);
      if (this.testT > 0) {
        this.endTestFlight();
        return;
      }
      if (this.day) {
        // race day: a tap during the intro cards skips them; the overlay has the buttons
        if (this.race?.phase === 'countdown') this.race.skipIntro();
        return;
      }
      if (this.garage.open) {
        this.garageAction(p.x, p.y);
        return;
      }
      if (this.showTitle && !this.race) {
        this.sfx.tap();
        // the menu row; anywhere else (PLAY included) goes straight into the countdown
        const m = this.title.menu.find((b) => inRect(b, p.x, p.y));
        if (m) this.openMenu(m.id);
        else this.openCareer();
        return;
      }
      const race = this.race;
      if (!race) {
        this.showTitle = true;
        return;
      }
      if (race.phase === 'finished') {
        if (inRect(this.hud.rematchBtn, p.x, p.y)) {
          this.sfx.tap();
          this.startRace();
        } else if (inRect(this.hud.menuBtn, p.x, p.y)) this.toMenu();
        return;
      }
      // a tap during the rival intro skips the cards straight to the countdown
      if (race.phase === 'countdown') race.skipIntro();
      const b = this.hud.boostBtn;
      const ib = this.hud.itemBtn;
      if (Math.hypot(p.x - b.x, p.y - b.y) < b.r * 1.25) {
        this.boostId = e.pointerId;
      } else if (race.phase === 'racing' && Math.hypot(p.x - ib.x, p.y - ib.y) < ib.r * 1.25) {
        // the item slot: fire what you hold (a tap on an empty slot does nothing)
        if (race.item) race.useItem = true;
      } else if (this.steerId === -1) {
        this.steerId = e.pointerId;
        this.lastPX = e.clientX;
        this.lastPY = e.clientY;
        this.swipeT = e.timeStamp;
        this.swipeX = e.clientX;
      }
      try {
        pad.setPointerCapture(e.pointerId);
      } catch {
        /* synthetic events */
      }
      e.preventDefault();
    });
    pad.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this.steerId || !this.race) return;
      // a fast sideways flick is a barrel roll: a quarter of the screen inside 150 ms
      if (e.timeStamp - this.swipeT > 150) {
        this.swipeT = e.timeStamp;
        this.swipeX = e.clientX;
      } else if (Math.abs(e.clientX - this.swipeX) > Math.max(70, window.innerWidth * 0.25)) {
        this.race.rollReq = e.clientX > this.swipeX ? 1 : -1;
        this.swipeT = e.timeStamp + 350;
        this.swipeX = e.clientX;
      }
      this.race.dragX += e.clientX - this.lastPX;
      this.inputStats.drag += Math.abs(e.clientX - this.lastPX);
      this.race.dragY += e.clientY - this.lastPY;
      this.lastPX = e.clientX;
      this.lastPY = e.clientY;
    });
    const up = (e: PointerEvent): void => {
      if (e.type === 'pointerup' || e.type === 'pointercancel') this.inputStats.up++;
      this.trace.pending |= 4;
      if (e.pointerId === this.steerId) this.steerId = -1;
      if (e.pointerId === this.boostId) this.boostId = -1;
    };
    pad.addEventListener('pointerup', up);
    pad.addEventListener('pointercancel', up);
    pad.addEventListener('lostpointercapture', up);
    pad.addEventListener('contextmenu', (e) => e.preventDefault());
    // iOS only lets audio start inside touchend / click: unlock (or resume) there too
    for (const ev of ['touchend', 'click']) window.addEventListener(ev, () => this.sfx.unlock(), { passive: true });
    const key = (down: boolean) => (e: KeyboardEvent): void => {
      if (this.settingsPanel?.open || this.dailySheet?.open || this.ranksSheet?.open || this.career?.open || this.day) return;
      const k = e.key.toLowerCase();
      if (down && (this.garage.open || this.testT > 0)) {
        if (this.testT > 0) this.endTestFlight();
        else if (k === 'escape' || k === 'backspace') this.closeGarage();
        else if (k === 'arrowleft' || k === 'a') this.garageSelect(this.garage.sel - 1);
        else if (k === 'arrowright' || k === 'd') this.garageSelect(this.garage.sel + 1);
        else if (k === 'enter' || k === ' ') this.garageAction(-1, -1, this.profile.owned.includes(this.garage.skin.id) ? 'equip' : 'buy');
        else if (k === 't') this.garageAction(-1, -1, 'test');
        e.preventDefault();
        return;
      }
      if (down && k === 'm') {
        this.settings.muted = !this.settings.muted;
        saveSettings(this.settings);
        this.applySettings();
        return;
      }
      if (k === 'arrowleft' || k === 'a') this.keys.l = down;
      else if (k === 'arrowright' || k === 'd') this.keys.r = down;
      else if (k === 'arrowup' || k === 'w') this.keys.u = down;
      else if (k === 'arrowdown' || k === 's') this.keys.d = down;
      else if (k === ' ' || k === 'shift') {
        this.keys.boost = down;
        if (down) {
          this.sfx.unlock();
          if (this.showTitle && !this.race) this.openCareer();
          else if (this.race?.phase === 'countdown' && !e.repeat) this.race.skipIntro();
          else if (this.race?.phase === 'finished' && k === ' ' && !e.repeat && this.race.t - this.race.finishTime > 1.2) this.startRace();
        }
      } else if (down && k === 'e') {
        if (this.race?.phase === 'racing' && this.race.item) this.race.useItem = true;
      } else if (down && k === 'r' && this.race?.phase === 'racing') {
        if (!e.repeat) this.race.rollReq = this.keys.l ? -1 : 1;
      } else if (down && (k === 'enter' || k === 'r')) {
        this.sfx.unlock();
        if (!this.race) this.openCareer();
        else if (this.race.phase === 'finished' && this.race.t - this.race.finishTime > 1.2) this.startRace();
      } else if (down && k === 'escape' && this.race) this.toMenu();
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', key(true));
    window.addEventListener('keyup', key(false));
  }

  /** Garage test flight: 10 s down the corridor in the skin, boosting every couple of seconds. */
  private testFlight(ui: DisplayList, dt: number): void {
    const before = this.testT;
    this.testT = Math.max(0.0001, this.testT - dt);
    // boost bursts at 8.5, 6, 3.5 and 1 s left so the trail and boost effect both show
    for (const at of [8.5, 6, 3.5, 1]) if (before > at && this.testT <= at) {
      this.world.boostFx = 0;
      this.sfx.whoomp();
    }
    const W = this.res.width;
    const s = this.world.skin;
    const top = this.hud.safe.top + 6;
    const lab = this.title.small(`TEST FLIGHT · ${s.name}`);
    ui.rect(0, top - 2, W, lab.h + 4, 0xff00030a, BLEND_ALPHA, 150);
    ui.sprite(lab, Math.round((W - lab.w) / 2), top);
    const n = this.title.small(`${Math.ceil(this.testT)}   TAP TO EXIT`);
    ui.sprite(n, Math.round((W - n.w) / 2), top + lab.h + 4);
    if (this.testT < 0.02) this.endTestFlight();
  }

  private closeGarage(): void {
    this.garage.hide();
    this.world.hideZip = false;
    this.sfx.tap();
  }

  private garageSelect(i: number): void {
    const n = SKINS.length;
    this.garage.sel = ((i % n) + n) % n;
    this.sfx.tap();
    haptics.tick();
  }

  private garageAction(x: number, y: number, forced?: string): void {
    const hit = forced ? { id: forced, arg: undefined } : this.garage.hit(x, y);
    const s = this.garage.skin;
    switch (hit.id) {
      case 'back':
        this.closeGarage();
        break;
      case 'prev':
        this.garageSelect(this.garage.sel - 1);
        break;
      case 'next':
        this.garageSelect(this.garage.sel + 1);
        break;
      case 'select':
        if (hit.arg !== undefined && hit.arg !== this.garage.sel) this.garageSelect(hit.arg);
        break;
      case 'equip':
        if (equipSkin(this.profile, s.id) && this.world.skin.id !== s.id) {
          this.profileStore.save(this.profile);
          this.equip(s.id);
          this.garage.wow('EQUIPPED!');
          this.sfx.surge();
          haptics.success();
        }
        break;
      case 'buy': {
        const price = priceOf(s);
        if (!this.profile.owned.includes(s.id) && price > 0 && buySkin(this.profile, s.id, price)) {
          this.profileStore.save(this.profile);
          this.garage.wow('UNLOCKED!');
          this.sfx.finish(1);
          haptics.success();
        } else if (!this.profile.owned.includes(s.id)) {
          this.garage.nope();
          this.sfx.hit(0.3);
          haptics.thud();
        }
        break;
      }
      case 'test':
        this.sfx.tap();
        this.dip(() => {
          this.garage.hide();
          this.world.hideZip = false;
          this.world.skin = s;
          this.hud.skin = s;
          this.showTitle = false;
          this.pilot = new AttractPilot(this.flags.seed, { cruise: CRUISE, boostSpeed: BOOST, start: (SEGMENTS[2]?.start ?? 300) + 6 });
          this.loop = new FixedStepLoop();
          this.lastViewTime = 0;
          this.testT = 10;
        });
        break;
      default:
        break;
    }
  }

  private endTestFlight(): void {
    if (this.dipAction) return;
    this.dip(() => {
      this.testT = 0;
      this.equip(this.profile.equipped);
      this.toMenu();
      this.garage.show(this.profile);
      this.garage.sel = Math.max(0, SKINS.findIndex((k) => k.id === this.world.skin.id));
      this.world.hideZip = true;
    });
  }

  /** The career: hatching, the Hive Home, training weeks and race day (a DOM shell). */
  openCareer(): void {
    this.career ??= new CareerUI({
      wallet: () => this.profile,
      saveWallet: () => this.profileStore.save(this.profile),
      unlockSkin: (id: string) => {
        if (this.profile.owned.includes(id)) return false;
        this.profile.owned.push(id);
        this.profileStore.save(this.profile);
        return true;
      },
      skin: () => (this.profile.equipped === 'honey' ? null : this.world.skin),
      runDrill: (g, seed, done) => this.runDrill(g, seed, done),
      runCareerRace: (d, done, from) => this.runCareerRace(d, done, from),
      freeRace: () => {
        this.career!.hide();
        this.startRace();
      },
      exit: () => {
        this.career!.hide();
        this.game.canvas.focus();
      },
      sfx: (k) => {
        this.sfx.unlock();
        if (k === 'tap') this.sfx.tap();
        else if (k === 'evolve') this.sfx.surge();
        else if (k === 'bad') this.sfx.hit(0.5);
        else this.sfx.finish(k === 'great' ? 1 : 3);
      },
    });
    this.career.show();
  }

  private openMenu(id: string): void {
    const focus = (): void => this.game.canvas.focus();
    if (id === 'garage') {
      this.garage.show(this.profile);
      this.world.hideZip = true;
      return;
    }
    if (id === 'daily') {
      refreshDaily(this.profile, dayKey(new Date()));
      this.dailySheet ??= mountDaily(() => this.profile, focus);
      this.dailySheet.show();
      return;
    }
    if (id === 'ranks') {
      this.ranksSheet ??= mountRanks(() => this.profile, focus);
      this.ranksSheet.show();
      return;
    }
    if (id !== 'settings') {
      this.title.comingSoon();
      return;
    }
    this.settingsPanel ??= mountSettings(this.settings, (s) => this.applySettings(s), () => this.game.canvas.focus());
    this.settingsPanel.show();
  }

  /** Feed input into the race and route its events to sound, HUD and camera. */
  private raceInput(): void {
    const r = this.race;
    if (!r || this.day) return;
    r.keyX = (this.keys.r ? 1 : 0) - (this.keys.l ? 1 : 0);
    r.keyY = (this.keys.d ? 1 : 0) - (this.keys.u ? 1 : 0);
    r.boostHeld = this.boostId !== -1 || this.keys.boost;
  }

  private raceEvents(): void {
    const r = this.race;
    if (!r) return;
    for (const ev of r.events) {
      this.hud.event(ev.type, ev.a);
      switch (ev.type) {
        case 'count':
          this.sfx.count(ev.a);
          break;
        case 'go':
          this.sfx.count(0);
          break;
        case 'pollen':
          this.sfx.pollen(ev.a);
          break;
        case 'ring':
          this.sfx.ring();
          break;
        case 'hit':
          this.sfx.hit();
          this.sfx.bonk();
          this.shake = 2.6;
          this.hitStop = 0.05;
          haptics.thud();
          break;
        case 'close':
          this.sfx.close();
          this.slowMo = Math.max(this.slowMo, 0.06);
          haptics.tick();
          break;
        case 'boost':
          this.world.boostFx = 0;
          this.sfx.whoomp();
          this.fovPunch = 1;
          haptics.bump();
          break;
        case 'shortcut':
          this.sfx.shortcut();
          break;
        case 'pass':
          this.sfx.overtake();
          haptics.tick();
          break;
        case 'passed':
          this.sfx.pass();
          break;
        case 'draft':
          haptics.tick();
          break;
        case 'sling':
          this.sfx.slingshot();
          this.fovPunch = Math.max(this.fovPunch, 0.8);
          haptics.bump();
          break;
        case 'bump':
          this.sfx.hit(0.45);
          this.shake = Math.max(this.shake, 1.4);
          haptics.bump();
          break;
        case 'warn':
          this.sfx.warn(ev.a);
          break;
        case 'unwind':
          this.sfx.unwind();
          break;
        case 'flowFull':
          this.sfx.shortcut();
          haptics.tick();
          break;
        case 'surge':
          this.sfx.surge();
          this.fovPunch = 1.4;
          this.shake = Math.max(this.shake, 1.2);
          haptics.success();
          break;
        case 'phase':
          this.sfx.close();
          break;
        case 'box':
          this.sfx.box(ev.a > 0);
          haptics.tick();
          break;
        case 'item':
          this.sfx.item(ev.a);
          haptics.bump();
          if (ev.a === 1 || ev.a === 5) this.fovPunch = Math.max(this.fovPunch, 1);
          break;
        case 'zap':
          if (ev.a >= 0) {
            this.sfx.zap();
            haptics.bump();
          }
          break;
        case 'block':
          if (ev.a < 0) {
            this.sfx.block();
            haptics.tick();
          }
          break;
        case 'spin':
          this.sfx.roll();
          break;
        case 'trick':
          if (ev.a > 0) {
            this.sfx.trick();
            this.fovPunch = Math.max(this.fovPunch, 0.7);
            haptics.tick();
          }
          break;
        case 'strip':
          this.sfx.slingshot();
          break;
        case 'combo':
          this.sfx.combo(ev.a);
          break;
        case 'queen':
          this.shake = Math.max(this.shake, 1.6);
          break;
        case 'finish': {
          if (this.drill) break;
          this.sfx.finish(ev.a);
          if (r.itemsUsed > 0 && r.tricks > 0) store.set(COACH_KEY, '1');
          this.hud.confetti(this.res.width, this.res.height);
          haptics.success();
          // every race pays: credit it to the profile and hand the outcome to the results screen
          const before = this.profile.pollen;
          const o = applyRace(this.profile, { place: r.place, field: RIVALS + 1, time: r.finishTime, pollen: r.pollen, overtakes: r.overtakes, closes: r.closes, surges: r.surges, shortcuts: r.shortcuts, hits: r.hits, draftTime: r.draftTime, score: r.score }, dayKey(new Date()));
          this.profileStore.save(this.profile);
          this.hud.walletBefore = before;
          this.hud.outcome = o;
          this.hud.newBest = o.newBest && o.prevBest > 0;
          this.hud.best = this.profile.bests[TRACK_ID] ?? 0;
          break;
        }
        default:
          break;
      }
    }
    r.events.length = 0;
  }

  private setupFrame(): void {
    const { width: W, height: H, out: k } = this.res;
    // the canvas is k times the raster; the camera zoom draws the frame and the HUD k times
    // larger (Round 41): the world through the smoothing post pass, the HUD crisp
    this.scale.resize(W * k, H * k);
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
        this.image.setPostPipeline(HivePostFX.KEY);
        const p = this.image.getPostPipeline(HivePostFX.KEY);
        this.post = (Array.isArray(p) ? p[0] : p) as HivePostFX;
        this.world.gpuFlash = true;
        if (this.backend instanceof SoftBackend) {
          this.uiTex = this.textures.createCanvas(UI_KEY, W, H);
          if (this.uiTex) {
            this.add.image(0, 0, UI_KEY).setOrigin(0, 0).setDepth(1);
            this.uiBackend = new SoftBackend(this.uiTex, true);
            this.hdText = new HdTextLayer(this);
          }
        }
      }
    } else {
      this.tex.setSize(W, H);
      this.backend.resize(W, H);
      this.uiTex?.setSize(W, H);
      this.uiBackend?.resize(W, H);
    }
    this.image?.setVisible(!useGraphics);
    // sampled bilinear: the post pass smooths edges and upscales from it (nearest with ?pixel)
    this.tex.setFilter(!this.flags.pixel ? Phaser.Textures.FilterMode.LINEAR : Phaser.Textures.FilterMode.NEAREST);
    // the HUD's shapes (rings, panels, pips) smooth too once the text is on the HD layer, which
    // keeps the letters sharp; nearest where the text is still bitmap (out = 1)
    this.uiTex?.setFilter(k > 1 && !this.flags.pixel ? Phaser.Textures.FilterMode.LINEAR : Phaser.Textures.FilterMode.NEAREST);
    this.cameras.main.setSize(W * k, H * k).setOrigin(0, 0).setZoom(k);
  }

  private applyCanvasSize(): void {
    const c = this.game.canvas;
    c.style.width = `${this.res.cssWidth}px`;
    c.style.height = `${this.res.cssHeight}px`;
    // the CSS part of the scale (scale / out): smooth over the GPU's 2-3x picture; on out = 1
    // (?pixel, or a GPU too slow for the big canvas) nearest, so the HUD text stays sharp
    c.style.imageRendering = this.res.out > 1 ? 'auto' : 'pixelated';
    // flex centring can leave the canvas on a half device pixel (an odd leftover, a fractional
    // safe area or iframe offset): every source pixel would then cover 5 or 7 device pixels in
    // turn and the picture crawls as the camera moves. Nudge the origin onto the grid.
    c.style.transform = '';
    const dpr = window.devicePixelRatio || 1;
    const r = c.getBoundingClientRect();
    const fx = Math.round(r.left * dpr) / dpr - r.left;
    const fy = Math.round(r.top * dpr) / dpr - r.top;
    if (Math.abs(fx) > 1e-3 || Math.abs(fy) > 1e-3) c.style.transform = `translate(${fx}px, ${fy}px)`;
    c.setAttribute('aria-label', `Hive Rush. ${'Gleyde Technologies, LLC · Created by Sam Eyde III'}`);
    if (window.__hive) window.__hive.res = this.res;
  }

  /** The #debug glitch report: last 5 s of frames, device, tier and game state. */
  glitchCode(): string {
    const c = this.game.canvas;
    const r = c.getBoundingClientRect();
    const race = this.race;
    return this.trace.code(
      { quality: this.quality, scene: this.garage.open ? 'garage' : race ? `race:${race.phase}` : 'title', s: Math.round(this.view.s), speed: Math.round(this.view.speed * 10) / 10 },
      {
        ua: navigator.userAgent,
        dpr: window.devicePixelRatio,
        scr: `${screen.width}x${screen.height}`,
        win: `${window.innerWidth}x${window.innerHeight}`,
        res: `${this.res.width}x${this.res.height}x${this.res.scale}`,
        css: `${r.width.toFixed(2)}x${r.height.toFixed(2)}@${r.left.toFixed(2)},${r.top.toFixed(2)}`,
        iframe: window.self !== window.top,
        hz: Math.round(1000 / this.trace.baseline),
        cores: navigator.hardwareConcurrency ?? 0,
        backend: this.backend.name,
        settings: { music: this.settings.music, sfx: this.settings.sfx, reduced: this.settings.reducedEffects },
      },
    );
  }

  private onResize(): void {
    this.trace.pending |= 1;
    const r = chooseResolution(availableSize().w, availableSize().h, window.devicePixelRatio || 1, !this.flags.pixel);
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
    if (this.race) return;
    this.pilot.pace += ((this.showTitle ? TITLE_PACE : 1) - this.pilot.pace) * k;
    // the hover loops back through a dip to dark, not a visible jump
    if (this.showTitle && this.pilot.cur.s > TITLE_TO - 4 && this.pilot.cur.s < TITLE_TO + 40) this.dip(() => this.jumpTo(TITLE_FROM));
  }

  override update(time: number): void {
    // pace from the rAF timestamp (vsync-aligned), not the moment update() happens to run
    const now = Number.isFinite(time) && time > 0 ? time : performance.now();
    let rawDt = this.lastNow ? (now - this.lastNow) / 1000 : 1 / 60;
    this.lastNow = now;
    this.lastRaw = rawDt * 1000;
    if (this.resumed) {
      // back from the background (or a frozen iframe): one ordinary frame, no catch-up jump
      this.resumed = false;
      this.trace.pending |= 8;
      rawDt = this.pace.interval;
    }
    const realDt = this.pace.step(rawDt);
    const t0 = performance.now();

    let dt = realDt;
    if (this.flags.capture) {
      dt = this.pendingAdvance;
      this.pendingAdvance = 0;
    }
    if (this.career?.open && !this.race) {
      // the career shell covers everything: the world does not need drawing
      this.stats.last.cpu = performance.now() - t0;
      this.perf.update(realDt, this.stats, this.perfText);
      return;
    }
    this.updateTitlePose(dt);
    this.raceInput();
    const race = this.race;
    // juice time: hit-stop freezes the sim for a beat, near misses and the last metres slow it
    let scale = 1;
    if (race) {
      if (this.hitStop > 0) {
        scale = 0;
        this.hitStop -= realDt;
      } else if (this.slowMo > 0) {
        scale = 0.3;
        this.slowMo -= realDt;
      }
      if (race.phase === 'racing' && race.toGo < 22) scale = Math.min(scale, 0.42 + 0.58 * (race.toGo / 22));
      // a coach's call freezes the race until it is answered
      if (this.day?.day.pending) scale = 0;
    }
    const ticks0 = this.loop.ticks;
    const alpha = this.loop.advance(dt * scale, () => {
      if (!race) return this.pilot.step();
      if (this.day) return this.day.day.step();
      if (this.bot && race.phase === 'racing') this.bot.drive(race);
      race.step();
    });
    this.tele.ticks = this.loop.ticks - ticks0;
    this.tele.alpha = alpha;
    this.tele.scale = scale;
    this.raceEvents();
    const cd = this.day;
    if (cd && race) {
      this.broadcastCam(dt);
      this.bcast?.update();
      const over = race.phase === 'finished' && race.t - race.finishTime > 3.2;
      if (over || (cd.until > 0 && (cd.day.tick >= cd.until || (race.phase === 'finished' && race.t - race.finishTime > 1.2)))) {
        this.endCareerRace();
        return;
      }
    }
    const dr = this.drill;
    if (dr && race) {
      this.hud.bannerLeft = race.phase === 'racing' ? Math.max(0.01, dr.def.limit - race.t) : dr.def.limit;
      if ((race.phase === 'racing' && race.t >= dr.def.limit) || race.phase === 'finished') {
        this.endDrill();
        return;
      }
    }
    this.shake = Math.max(0, this.shake - dt * 4);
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
    if (!this.flags.capture) beginSpriteFrame(1.2);
    L.fg.reset();
    this.world.frame(this.view, L, reduced, EXPRS[this.pilot.cur.expr] ?? 'smile');
    const seg = segmentAt(this.view.s + 2);
    if (this.garage.open) this.garage.draw(L.ui, this.res.width, this.res.height, vdt, this.profile, this.hud.safe.top, this.hud.safe.bottom);
    else if (this.testT > 0) this.testFlight(L.ui, vdt);
    else {
      const r = rankOf(this.profile.xp);
      this.title.badge = { rank: r.rank, pollen: this.profile.pollen, missions: this.profile.daily.missions.filter((m) => m.done).length };
      this.title.draw(L.ui, this.res.width, this.res.height, this.view.time, this.showTitle, seg.open ? seg.index : -1, vdt);
    }
    const tl = this.tele;
    tl.s = this.view.s;
    tl.roll = this.view.roll;
    tl.swayX = this.view.swayX;
    tl.swayY = this.view.swayY;
    tl.fov = this.view.fov;
    tl.zipX = this.world.zipScreenX;
    tl.zipY = this.world.zipScreenY;
    tl.quality = this.quality;
    this.hud.zipX = this.world.zipScreenX;
    this.hud.zipY = this.world.zipScreenY;
    if (this.race) this.hud.draw(L.ui, this.res.width, this.res.height, this.race, vdt, this.race.boostHeld, this.view.time);
    this.updateVeil(this.flags.capture ? vdt : realDt);
    if (this.veil > 0.004) {
      const e = this.veil * this.veil * (3 - 2 * this.veil);
      // over the world only: the title and HUD stay put while the camera cuts behind them
      L.fg.rect(0, 0, this.res.width, this.res.height, VEIL, BLEND_ALPHA, Math.round(255 * e));
    }
    this.audio(seg.kind);
    const t2 = performance.now();

    // --- draw -------------------------------------------------------------------------------
    if (this.uiBackend) {
      this.backend.draw(this.worldLists, this.world.clearColor(this.view.s));
      const hd = this.hdText;
      const useHd = !!hd && this.res.out > 1 && !this.flags.pixel;
      if (hd && useHd) {
        hd.setScale(this.res.out);
        hd.begin();
      }
      this.uiBackend.hd = useHd ? hd!.add : null;
      this.uiBackend.draw(this.uiLists, 0);
      if (hd) {
        if (useHd) hd.end();
        else if (hd.count) hd.hideAll();
      }
    } else {
      this.backend.draw([L.main, L.decal, L.glow, L.fg, L.ui], this.world.clearColor(this.view.s));
    }
    const t3 = performance.now();
    this.backend.present();
    this.uiBackend?.present();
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
    // show the canvas once two real frames have been presented (the first can still be an
    // empty texture on some GPUs); CSS fades it in
    if (++this.presented === 2) document.getElementById('game')?.classList.add('ready');
    this.trace.push(now, rawDt * 1000, realDt * 1000, last.cpu, this.tele.ticks, this.quality);
    this.perf.update(realDt, this.stats, this.perfText);
  }

  /** Per frame: the sound beds, the music's space variation and its Flow/Surge layers. */
  private audio(kind: string): void {
    const r = this.race;
    this.sfx.beds(this.view.speed, this.view.boost, this.pilot.cur.open, r?.draft ?? 0);
    this.sfx.space(this.showTitle && !r ? 'title' : kind);
    const phase = !r ? 'title' : r.phase;
    this.sfx.layers(r?.flow ?? 0, (r?.surgeT ?? 0) > 0, phase);
  }

  /** Settings that live outside the frame: the audio mix and haptics. */
  applySettings(s: Settings = this.settings): void {
    this.settings = s;
    this.sfx.setMix(s.music, s.sfx, s.muted);
    haptics.enabled = s.haptics;
  }

  /**
   * Adaptive quality: if the CPU frame cost stays high (slow phone), shorten the near-detail
   * range, then fall back to reduced effects; step back up when there is headroom again.
   * Off in capture mode so captures are reproducible.
   */
  /**
   * Adaptive quality with hysteresis: step down only after 1 s over budget, step up only
   * after 5 s comfortably under, and let the detail range glide to its new value (below).
   */
  private adaptQuality(dt: number): void {
    if (this.flags.quality !== null) {
      this.quality = this.flags.quality;
    } else if (!this.flags.capture) {
      const cpu = this.stats.last.cpu;
      this.cpuEma += (cpu - this.cpuEma) * Math.min(1, dt / 0.25);
      // dropped frames count too: a GPU-bound phone misses vsync while its CPU time looks fine.
      // Measured against the display's fast cadence (a steady 30 Hz iframe drops nothing; an
      // alternating 16/33 ms pattern drops half)
      const dropped = this.trace.n > 60 && this.lastRaw > this.trace.fast * 1.5 ? 1 : 0;
      this.dropEma += (dropped - this.dropEma) * Math.min(1, dt / 0.5);
      this.qualityOver = this.cpuEma > 10 || this.dropEma > 0.25 ? this.qualityOver + dt : 0;
      this.qualityCalm = this.cpuEma < 4.5 && this.dropEma < 0.05 ? this.qualityCalm + dt : 0;
      if (this.qualityOver > 1 && this.quality < 2) {
        this.quality++;
        this.qualityOver = 0;
        this.qualityCalm = 0;
        this.stats.reset();
      } else if (this.qualityCalm > 5 && this.quality > 0) {
        this.quality--;
        this.qualityOver = 0;
        this.qualityCalm = 0;
        this.stats.reset();
      }
    }
    const target = this.quality === 0 ? 7.5 : 5.5;
    // capture and pinned quality jump straight there (deterministic frames)
    if (this.flags.capture || this.flags.quality !== null) this.lodNear = target;
    else this.lodNear += (target - this.lodNear) * Math.min(1, dt / 0.8);
    this.world.t.lodNear = this.lodNear;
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
    const race = this.race;
    const dz = this.world.rivalDz;
    const rp = this.world.rivalPos;
    if (race && dz && rp)
      for (let i = 0; i < RIVALS; i++) {
        dz[i] = race.rivalAhead(i, alpha, v.s);
        race.rivalXY(i, alpha, this.rivalXY);
        rp[i * 2] = this.rivalXY.x;
        rp[i * 2 + 1] = this.rivalXY.y;
      }
    // FOV breathes with speed and boost, and widens in open spaces
    v.fov = fovFor(v.speed, v.boost, l(a.open, b.open));
    // boost kicks the FOV wide for a moment before the steady boost FOV takes over
    const fdt = Math.max(0, v.time - this.lastViewTime);
    this.fovPunch *= Math.exp(-fdt / 0.22);
    v.fov /= 1 + 0.13 * this.fovPunch;
    // race day's broadcast framings: wide, tight, low (a dutch tilt)
    if (this.day) {
      const sh = this.camShot;
      if (sh === 1) v.fov *= 0.8;
      else if (sh === 2) v.fov *= 1.22;
      else if (sh === 3) v.fov *= 0.92;
    }
    // Zip banks into his sideways motion (tube orbit or open-space drift), smoothed
    const open = l(a.open, b.open);
    // tube and open-flight lean blended by openness (a hard switch at 0.5 popped Zip's tilt)
    const lat = b.ovx * 0.11 * open + (b.thetaVel - (b.theta - b.roll) * 2) * 0.2 * (1 - open);
    this.bank += (Math.max(-1, Math.min(1, lat)) - this.bank) * (1 - Math.exp(-fdt / 0.07));
    this.world.bank = this.race ? this.bank : this.bank * 0.5;
    this.world.trailFire = v.boost;
    this.world.boostFx += fdt;
    if (this.testT > 0) this.world.trailFire = Math.max(v.boost, 1 - Math.min(1, this.world.boostFx / 1.2));
    // Flow lengthens Zip's trail and saturates the world; the Surge turns it gold
    const k = 1 - Math.exp(-fdt / 0.25);
    const surgeOn = race && race.surgeT > 0 ? Math.min(1, race.surgeT / 0.6, (SURGE_TIME - race.surgeT) / 0.25 + 0.2) : 0;
    this.gold += (surgeOn - this.gold) * k;
    this.flowLook += ((race?.flow ?? 0) - this.flowLook) * k;
    this.world.trailLen = this.testT > 0 ? 1 : 0.3 + 0.7 * this.flowLook;
    this.world.surge = this.gold;
    v.swayX = reducedMotion ? 0 : Math.sin(v.time * 0.9) * 0.6;
    v.swayY = reducedMotion ? 0 : Math.sin(v.time * 1.3 + 1) * 0.5 - (this.res.height > this.res.width ? this.res.height * 0.04 : 0);
    if (this.day && this.camShot === 3) {
      v.roll += 0.1;
      v.swayY += this.res.height * 0.05;
    } else if (this.day && this.camShot === 2) v.roll -= 0.05;
    // a fine buzz that grows with speed: still at cruise, rattling flat out on boost
    if (!reducedMotion) {
      this.shakeAmp += (this.shake - this.shakeAmp) * (1 - Math.exp(-fdt / 0.03));
      const amp = Math.min(1.1, Math.max(0, v.speed - 19) * 0.12) + v.boost * 0.45 + this.shakeAmp;
      // smooth noise at ~6 Hz: a rattle that glides, never a frame-to-frame jump
      v.swayX += noise1(v.time * 6, 1) * amp;
      v.swayY += noise1(v.time * 6, 2) * amp;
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
    // the low tier drops bloom (three of the four post passes)
    p.params.bloom = s.bloom && !reduced && this.quality < 2 ? 0.6 + this.view.boost * 0.3 : 0;
    // chromatic aberration is off for good (Run 4): sampled nearest from the low-res frame, its
    // fringes stepped a whole source pixel (6 device pixels on an iPhone) as boost rose and fell
    p.params.chroma = 0;
    p.params.shimmer = 0;
    p.params.vignette = s.vignette ? 1 : 0;
    // palette quantisation off: the world is authored in exact colours now, and a 32-colour zone
    // palette turned the sky and the meadow amber (ART_LOG round 01)
    p.params.quant = 0;
    // Round 41: the smooth, filmic presentation (?pixel keeps the classic look)
    // edge smoothing and speed blur read ~14 texels a pixel: only on a GPU that passed the
    // probe (software WebGL keeps the cheap grade, vignette and grain)
    const fast = isGpuFast();
    p.params.smooth = this.flags.pixel || !fast ? 0 : 1;
    p.params.grade = this.flags.pixel ? 0 : 1;
    p.params.grain = this.flags.pixel || reduced ? 0 : 0.022;
    // light shafts from the far end of the tunnel, stronger on boost (fast GPUs only)
    p.params.rays = this.flags.pixel || !fast || reduced || this.quality >= 2 ? 0 : 0.8 + this.view.boost * 0.6;
    // speed blur only in a race at speed, never on reduced effects or the low tier
    p.params.speed = this.flags.pixel || !fast || reduced || this.quality >= 2 || !this.race ? 0 : Math.min(1, Math.max(0, (this.view.speed - 16) / 14) * 0.6 + this.view.boost * 0.5);
    p.params.flash = this.world.flash;
    p.params.desat = reduced ? 0 : -0.45 * this.flowLook * (1 - this.gold);
    p.params.gold = reduced ? this.gold * 0.5 : this.gold * 0.85;
  }
}
