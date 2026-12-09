/**
 * Race HUD, drawn into the ui display list at internal resolution: place, time, pollen counter,
 * progress bar with rival dots, the boost button and meter, countdown, event pops, juice
 * particles (pollen flying to the counter, near-miss sparkle, honey splatter, finish confetti),
 * the first-race hint and the results screen with numbers that roll up and REMATCH.
 * Run 2: rival intro cards over the countdown, slipstream streaks, the Flow ring round the
 * boost button, the Honey Surge banner, wasp warnings and the rival's post-race line.
 * Every animation is eased; nothing snaps linearly. Text is baked once per string and cached.
 */
import { lerpPacked, packHex } from '../render/color';
import { skin as skinById, type Skin } from '../skins';
import { xpToNext, type RaceOutcome } from '../meta/progress';
import { BLEND_ADD, BLEND_ALPHA, type DisplayList, type Sprite } from '../render/displaylist';
import { RIVAL_TRAILS } from '../render/sprites';
import type { Race } from '../sim/race';
import { RIVALS } from '../sim/race';
import { ROSTER } from '../sim/rivals';
import { comboMult, COMBO_WINDOW, PU_NAME } from '../sim/powerups';
import { itemIcon } from '../render/fx';
import { CREDIT } from './title';
import { bakeText, type TextStyle } from './font';

const INK = packHex('#1a0802');
const SHADOW = packHex('#0a0300');
const WHITE = packHex('#ffffff');
const CREAM = packHex('#fff2d0');
const HONEY = [packHex('#fff6c8'), packHex('#ffe27a'), packHex('#ffc23a'), packHex('#ff9a0a')];
const GOLD = packHex('#ffc21a');
const AMBER = packHex('#ff9a0a');
const RED = packHex('#ff3a2a');
const GREEN = [packHex('#eaffd8'), packHex('#a6f58a'), packHex('#3fd65e')];
const BLUE = packHex('#59c2ff');
const CYAN = [WHITE, packHex('#c8ecff'), BLUE];
const TRAILS = RIVAL_TRAILS.map(packHex);

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export const ordinal = (n: number): string => `${n}${n === 1 ? 'ST' : n === 2 ? 'ND' : n === 3 ? 'RD' : 'TH'}`;
export const fmtTime = (t: number): string => {
  const m = Math.floor(t / 60);
  const s = t - m * 60;
  return `${m}:${s < 10 ? '0' : ''}${s.toFixed(1)}`;
};

// easing
const clamp01 = (t: number): number => (t < 0 ? 0 : t > 1 ? 1 : t);
export const easeOutCubic = (t: number): number => 1 - Math.pow(1 - clamp01(t), 3);
export const easeInCubic = (t: number): number => Math.pow(clamp01(t), 3);
export const easeOutBack = (t: number): number => {
  const x = clamp01(t) - 1;
  return 1 + 2.70158 * x * x * x + 1.70158 * x * x;
};
const easeInOut = (t: number): number => {
  const x = clamp01(t);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
};

interface Particle {
  // 0 pollen to counter, 1 sparkle, 2 splat, 3 confetti, 4 shard/chip, 5 ember, 6 crown, 7 wisp, 8 glitch bar, 9 firework spark
  kind: 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;
  x: number;
  y: number;
  vx: number;
  vy: number;
  t: number;
  life: number;
  sx: number;
  sy: number;
  col: number;
  r: number;
}

export class RaceHud {
  private cache = new Map<string, Sprite>();
  /** hit areas in internal pixels, valid after draw() */
  boostBtn: { x: number; y: number; r: number } = { x: 0, y: 0, r: 0 };
  /** the item slot (bottom left): tap to use what you hold */
  itemBtn: { x: number; y: number; r: number } = { x: -99, y: -99, r: 0 };
  /** the slot's roulette after an item box, and the multiplier pop */
  private roulette = { t: 9, k: 0 };
  private multPop = { m: 1, t: 9 };
  private scoreN = -1;
  private scoreS = '0';
  private comboN = -1;
  private comboS = '0';
  rematchBtn: Rect = { x: -99, y: -99, w: 0, h: 0 };
  menuBtn: Rect = { x: -99, y: -99, w: 0, h: 0 };
  /** safe-area insets in internal px (notch, home bar) */
  safe = { top: 0, bottom: 0, left: 0, right: 0 };
  /** Zip's screen position (set by the scene each frame) */
  zipX = 0;
  zipY = 0;
  private pop = { text: '', t: 9, col: 0 };
  private nearPop = { t: 9, n: 0 };
  private plusPop = { t: 9 };
  private chainPop = { n: 0, t: 9 };
  private countPop = { n: -1, t: 9 };
  private counterPop = 9;
  private hitFlash = 0;
  private shortcutFlash = 0;
  private parts: Particle[] = [];
  private resultsT = 0;
  private warn = { t: 9, side: 1 };
  private quip: { who: number; text: string; respect: boolean } | null = null;
  private seed = 1;
  showHint = false;
  best = 0;
  newBest = false;
  /** counter position (where pollen particles fly to) */
  private cx = 0;
  private cy = 0;

  private rnd(): number {
    this.seed = (this.seed * 16807) % 2147483647;
    return this.seed / 2147483647;
  }

  private txt(str: string, style: TextStyle, key = ''): Sprite {
    const k = `${str}|${key}|${style.scale ?? 1}`;
    let s = this.cache.get(k);
    if (!s) {
      s = bakeText(str, style);
      if (this.cache.size > 400) this.cache.clear();
      this.cache.set(k, s);
    }
    return s;
  }

  /**
   * A changing number (the race clock, counters) drawn glyph by glyph from cached characters,
   * right-aligned at `right`. Baking the whole string made a new sprite every frame (the clock
   * changes every frame): garbage and paint work. Returns the drawn width.
   */
  private num(ui: DisplayList | null, str: string, right: number, y: number, scale = 1, fill: number | number[] = CREAM, key = 'c'): number {
    let w = 0;
    for (let i = 0; i < str.length; i++) w += this.adv(str[i]!, scale, fill, key);
    const z = this.label('0', scale, fill, key);
    const tail = z.w - this.adv('0', scale, fill, key);
    let x = right - w - tail;
    if (ui) for (let i = 0; i < str.length; i++) {
      const ch = str[i]!;
      ui.sprite(this.label(ch, scale, fill, key), x, y);
      x += this.adv(ch, scale, fill, key);
    }
    return w + tail;
  }

  private readonly advCache = new Map<string, number>();
  /** advance of one character in a label style: digits all share the width of '0' */
  private adv(ch: string, scale: number, fill: number | number[], key: string): number {
    const c = /[0-9]/.test(ch) ? '0' : ch;
    const k = `${c}|${key}|${scale}`;
    let a = this.advCache.get(k);
    if (a === undefined) {
      a = this.label(`${c}0`, scale, fill, key).w - this.label('0', scale, fill, key).w;
      this.advCache.set(k, a);
    }
    return a;
  }

  private label(str: string, scale = 1, fill: number | number[] = CREAM, key = 'c'): Sprite {
    return this.txt(str, { scale, fill, outline: INK, shadow: SHADOW, shadowOffset: Math.max(1, scale >> 1) }, key);
  }

  /** a line under the top bar (training drills, race day); `bannerLeft` > 0 shows a countdown */
  banner: string | null = null;
  /** race day: the bee flies itself (no controls, no results screen; the broadcast has them) */
  auto = false;
  bannerLeft = 0;

  reset(): void {
    this.parts.length = 0;
    this.pop.t = 9;
    this.nearPop.t = 9;
    this.plusPop.t = 9;
    this.chainPop.t = 9;
    this.countPop = { n: -1, t: 9 };
    this.resultsT = 0;
    this.rankShown = 0;
    this.rankUpAt = -9;
    this.outcome = null;
    this.warn.t = 9;
    this.quip = null;
    this.hitFlash = 0;
    this.shortcutFlash = 0;
    this.roulette.t = 9;
    this.multPop.t = 9;
  }

  /** Feed race events in (from the scene) for the pops and particles. */
  event(type: string, a: number): void {
    switch (type) {
      case 'count':
        this.countPop = { n: a, t: 0 };
        break;
      case 'go':
        this.countPop = { n: 0, t: 0 };
        break;
      case 'pollen':
        this.chainPop = { n: a, t: 0 };
        this.parts.push({ kind: 0, x: this.zipX, y: this.zipY, vx: (this.rnd() - 0.5) * 60, vy: -40 - this.rnd() * 40, t: 0, life: 0.42, sx: this.zipX, sy: this.zipY, col: GOLD, r: 2.6 });
        break;
      case 'ring':
        this.pop = { text: 'BOOST!', t: 0, col: 1 };
        break;
      case 'hit': {
        this.hitFlash = 1;
        this.pop = { text: 'BONK!', t: 0, col: 2 };
        this.hitFx();
        break;
      }
      case 'close':
        this.nearPop = { t: 0, n: this.nearPop.n + 1 };
        for (let i = 0; i < 10; i++) {
          const ang = this.rnd() * Math.PI * 2;
          const v = 50 + this.rnd() * 70;
          this.parts.push({ kind: 1, x: this.zipX, y: this.zipY, vx: Math.cos(ang) * v, vy: Math.sin(ang) * v, t: 0, life: 0.4 + this.rnd() * 0.2, sx: 0, sy: 0, col: this.rnd() < 0.5 ? WHITE : packHex('#fff07a'), r: 1.5 });
        }
        break;
      case 'shortcut':
        this.shortcutFlash = 1;
        this.pop = { text: 'SHORTCUT!', t: 0, col: 3 };
        break;
      case 'pass':
        this.plusPop = { t: 0 };
        break;
      case 'finish':
        this.resultsT = 0;
        this.quip = null;
        break;
      case 'draft':
        this.pop = { text: `DRAFTING ${ROSTER[a]?.name ?? ''}`, t: 0.15, col: 3 };
        break;
      case 'sling':
        this.pop = { text: 'SLINGSHOT!', t: 0, col: 3 };
        break;
      case 'flowFull':
        this.pop = { text: 'FULL FLOW!', t: 0, col: 1 };
        break;
      case 'surge':
        this.pop = { text: 'HONEY SURGE!', t: 0, col: 1 };
        this.shortcutFlash = 0.8;
        break;
      case 'phase':
        for (let i = 0; i < 8; i++) {
          const ang = this.rnd() * Math.PI * 2;
          const v = 40 + this.rnd() * 60;
          this.parts.push({ kind: 1, x: this.zipX, y: this.zipY, vx: Math.cos(ang) * v, vy: Math.sin(ang) * v, t: 0, life: 0.5, sx: 0, sy: 0, col: GOLD, r: 1.5 });
        }
        break;
      case 'warn':
        this.warn = { t: 0, side: a };
        break;
      case 'box':
        if (a > 0) this.roulette = { t: 0, k: a };
        break;
      case 'item':
        this.pop = { text: `${PU_NAME[a] ?? ''}!`, t: 0, col: a === 6 ? 1 : 3 };
        break;
      case 'zap':
        if (a >= 0) this.pop = { text: `ZAPPED ${ROSTER[a]?.name ?? ''}!`, t: 0, col: 0 };
        break;
      case 'block':
        if (a < 0) this.pop = { text: 'BLOCKED!', t: 0, col: 3 };
        break;
      case 'trick':
        if (a > 0) this.pop = { text: 'BARREL ROLL!', t: 0, col: 1 };
        break;
      case 'strip':
        this.pop = { text: 'WALL RIDE!', t: 0, col: 3 };
        break;
      case 'combo':
        this.multPop = { m: a, t: 0 };
        break;
      default:
        break;
    }
  }

  /** A new race: the rival intro cards play over the countdown. */
  intro(nemesis = -1): void {
    this.nemesis = nemesis;
    this.quip = null;
    this.warn.t = 9;
  }

  /** rival shown alone on a repeat race's intro (-1: the full roster) */
  nemesis = -1;

  /** Rival cards: each slides in with its colour, name and catchphrase, then all fly off at GO. */
  private cards(ui: DisplayList, W: number, H: number, race: Race): void {
    const e = race.introT;
    const gone = race.phase === 'racing' ? easeInCubic(race.t / 0.45) : 0;
    if (gone >= 1) return;
    const big = W < 260 ? 1 : 2;
    const ch = 8 * big + 12;
    const y0 = Math.round(H * 0.37);
    // repeat races: only the nemesis (who beat you last time) gets a card
    const only = this.nemesis;
    for (let i = 0; i < RIVALS; i++) {
      if (only >= 0 && i !== only) continue;
      const R = ROSTER[i]!;
      const slot = only >= 0 ? 0 : i;
      const k = easeOutBack((e - 0.1 - slot * 0.32) / 0.3);
      if (k <= 0) continue;
      const name = this.label(R.name, big, [WHITE, CREAM, packHex('#e8c48a')], 'n');
      const ph = this.txt(`"${R.phrase}"`, { fill: CREAM, shadow: SHADOW }, 'ph');
      const cw = Math.max(name.w, ph.w) + 14;
      const x = Math.round(this.safe.left + 4 - (1 - k) * (cw + 10) - gone * (cw + 20) * (1 + slot * 0.3));
      const y = y0 + slot * (ch + 3);
      ui.rect(x, y, cw, ch, SHADOW, BLEND_ALPHA, 170);
      ui.rect(x, y, 3, ch, TRAILS[i]!);
      ui.sprite(name, x + 7, y + 2);
      ui.sprite(ph, x + 7, y + 3 + name.h);
      if (only >= 0) {
        const tag = this.label('NEMESIS', 1, [packHex('#ff9a8a'), RED, RED], 'nm');
        ui.sprite(tag, x + cw - tag.w - 3, y - tag.h - 1);
      }
    }
  }

  /** Slipstream: white streaks rushing past toward the edges, thicker as the draft builds. */
  private streaks(ui: DisplayList, W: number, H: number, race: Race, time: number): void {
    const d = race.draft;
    if (d < 0.05) return;
    const cx = W / 2;
    const cy = H * 0.45;
    for (let i = 0; i < 14; i++) {
      const a = i * 2.39996 + Math.floor(time * 3 + i * 0.37) * 1.3;
      const ph = (time * 2.2 + i * 0.137) % 1;
      const r0 = (0.25 + ph * 0.75) * Math.max(W, H) * 0.6;
      const len = 10 + 26 * d * ph;
      const al = Math.round(170 * d * Math.sin(ph * Math.PI));
      const n = Math.ceil(len / 3);
      for (let j = 0; j < n; j++) {
        const rr = r0 + j * 3;
        ui.rect(Math.round(cx + Math.cos(a) * rr), Math.round(cy + Math.sin(a) * rr), 1, 1, WHITE, BLEND_ADD, al);
      }
    }
  }

  /** Wasp warning: a red chevron flashing on the side the buzz comes from. */
  private warning(ui: DisplayList, W: number, H: number, time: number): void {
    const w = this.warn;
    if (w.t > 1.4) return;
    if (Math.floor(time * 10) & 1) return;
    const x = w.side > 0 ? W - this.safe.right - 14 : this.safe.left + 14;
    const y = Math.round(H * 0.45);
    const d = w.side > 0 ? 1 : -1;
    ui.circle(x, y, 13, RED, BLEND_ADD, 70);
    ui.poly([x - 5 * d, x + 5 * d, x - 5 * d], [y - 8, y, y + 8], 3, RED);
    const ex = this.label('!', 2, [WHITE, packHex('#ff9a8a'), RED], 'p2');
    ui.sprite(ex, Math.round(x - 10 * d - ex.w / 2), y - Math.round(ex.h / 2));
  }

  /** The equipped skin's hit and finish effects (cosmetic only). */
  skin: Skin = skinById('honey');

  /** The skin's hit effect on the "lens" round Zip. */
  hitFx(): void {
    const [c0, c1] = this.skin.hit.colors.map(packHex) as [number, number];
    const st = this.skin.hit.style;
    const P = (kind: Particle['kind'], x: number, y: number, vx: number, vy: number, life: number, col: number, r: number): void => {
      this.parts.push({ kind, x, y, vx, vy, t: 0, life, sx: this.rnd() * 6, sy: 0, col, r });
    };
    if (st === 'splat' || st === 'lava') {
      for (let i = 0; i < 7; i++) {
        const ang = this.rnd() * Math.PI * 2;
        const d = 10 + this.rnd() * 40;
        const col = st === 'splat' ? (this.rnd() < 0.5 ? lerpPacked(c0, packHex('#3a1000'), 0.25) : c0) : this.rnd() < 0.5 ? c0 : packHex('#3a1008');
        P(2, this.zipX + Math.cos(ang) * d, this.zipY + Math.sin(ang) * d - 30, 0, 6 + this.rnd() * 10, 1.1 + this.rnd() * 0.5, col, 3 + this.rnd() * 6);
      }
      if (st === 'lava') for (let i = 0; i < 12; i++) P(5, this.zipX + (this.rnd() - 0.5) * 30, this.zipY, (this.rnd() - 0.5) * 40, -30 - this.rnd() * 60, 0.8 + this.rnd() * 0.5, this.rnd() < 0.5 ? c0 : c1, 1.2 + this.rnd());
    } else if (st === 'chips' || st === 'shards') {
      for (let i = 0; i < 14; i++) {
        const ang = this.rnd() * Math.PI * 2;
        const v = 60 + this.rnd() * 90;
        P(4, this.zipX, this.zipY, Math.cos(ang) * v, Math.sin(ang) * v - 30, 0.7 + this.rnd() * 0.4, i & 1 ? c0 : c1, st === 'chips' ? 2 : 3);
      }
    } else if (st === 'glitch') {
      for (let i = 0; i < 9; i++) P(8, this.zipX + (this.rnd() - 0.5) * 50, this.zipY + (this.rnd() - 0.5) * 60, 0, 0, 0.35 + this.rnd() * 0.3, i & 1 ? c0 : c1, 10 + this.rnd() * 26);
    } else {
      for (let i = 0; i < 10; i++) P(7, this.zipX + (this.rnd() - 0.5) * 30, this.zipY + (this.rnd() - 0.5) * 20, (this.rnd() - 0.5) * 20, -20 - this.rnd() * 30, 0.9 + this.rnd() * 0.5, i & 1 ? c0 : c1, 4 + this.rnd() * 5);
    }
  }

  /** The finish celebration: the skin's style (confetti, fireworks, wisps, embers, crowns). */
  confetti(W: number, H: number, n = 70): void {
    const cols = this.skin.finish.colors.map(packHex);
    const st = this.skin.finish.style;
    const P = (kind: Particle['kind'], x: number, y: number, vx: number, vy: number, life: number, col: number, r: number): void => {
      this.parts.push({ kind, x, y, vx, vy, t: 0, life, sx: this.rnd() * 6, sy: 0, col, r });
    };
    if (st === 'confetti' || st === 'crowns') {
      for (let i = 0; i < n; i++) P(3, W * (0.1 + this.rnd() * 0.8), H + 4, (this.rnd() - 0.5) * 120, -(200 + this.rnd() * 220), 2.4 + this.rnd(), cols[i % cols.length]!, 1 + this.rnd() * 1.5);
      if (st === 'crowns') for (let i = 0; i < 9; i++) P(6, W * (0.1 + this.rnd() * 0.8), -10 - this.rnd() * 80, (this.rnd() - 0.5) * 20, 30 + this.rnd() * 30, 3.2, cols[0]!, 4);
    } else if (st === 'fireworks') {
      // three bursts, staggered by a negative start time
      for (let b = 0; b < 4; b++) {
        const bx = W * (0.2 + 0.2 * b + (this.rnd() - 0.5) * 0.1);
        const by = H * (0.2 + this.rnd() * 0.2);
        for (let i = 0; i < 26; i++) {
          const ang = (i / 26) * Math.PI * 2;
          const v = 70 + this.rnd() * 30;
          this.parts.push({ kind: 9, x: bx, y: by, vx: Math.cos(ang) * v, vy: Math.sin(ang) * v, t: -b * 0.35, life: 1.3, sx: 0, sy: 0, col: cols[(b + (i & 1)) % cols.length]!, r: 1.5 });
        }
      }
    } else if (st === 'embers') {
      for (let i = 0; i < n; i++) P(5, W * this.rnd(), H + 4 + this.rnd() * 40, (this.rnd() - 0.5) * 30, -(60 + this.rnd() * 140), 2.6 + this.rnd(), cols[i % cols.length]!, 1 + this.rnd() * 1.6);
    } else {
      for (let i = 0; i < 30; i++) P(7, W * this.rnd(), H * (0.5 + this.rnd() * 0.5), (this.rnd() - 0.5) * 20, -(30 + this.rnd() * 50), 2.6 + this.rnd(), cols[i % cols.length]!, 5 + this.rnd() * 6);
    }
  }

  draw(ui: DisplayList, W: number, H: number, race: Race, dt: number, boostHeld: boolean, time: number): void {
    this.pop.t += dt;
    this.nearPop.t += dt;
    this.plusPop.t += dt;
    this.chainPop.t += dt;
    this.countPop.t += dt;
    this.warn.t += dt;
    this.counterPop += dt;
    this.hitFlash = Math.max(0, this.hitFlash - dt * 2.5);
    this.shortcutFlash = Math.max(0, this.shortcutFlash - dt * 2);
    const big = W < 260 ? 2 : 3;
    const sf = this.safe;

    if (this.hitFlash > 0) {
      const k = easeOutCubic(this.hitFlash);
      const a = Math.round(150 * k);
      const e = Math.round(8 + 10 * k);
      ui.rect(0, 0, W, e, RED, BLEND_ALPHA, a);
      ui.rect(0, H - e, W, e, RED, BLEND_ALPHA, a);
      ui.rect(0, 0, e, H, RED, BLEND_ALPHA, a);
      ui.rect(W - e, 0, e, H, RED, BLEND_ALPHA, a);
    }
    if (this.shortcutFlash > 0) ui.rect(0, 0, W, H, WHITE, BLEND_ADD, Math.round(220 * easeInCubic(this.shortcutFlash)));
    if (race.phase !== 'finished') this.streaks(ui, W, H, race, time);

    if (race.phase === 'finished') {
      this.resultsT += dt;
      this.particles(ui, dt, W, H);
      if (!this.auto) this.results(ui, W, H, race, time);
      return;
    }
    this.rematchBtn = { x: -99, y: -99, w: 0, h: 0 };
    this.menuBtn = { x: -99, y: -99, w: 0, h: 0 };

    // --- top bar: place (left), time + pollen (right), progress with rival dots ---------------
    const top = sf.top + 3;
    const pl = this.label(ordinal(race.place), big + 2, HONEY, 'h');
    const pp = this.plusPop.t;
    const pbump = pp < 0.25 ? Math.round(3 * (1 - easeOutCubic(pp / 0.25))) : 0;
    ui.rect(sf.left + 2, top - 1, pl.w + 20, pl.h + 3, SHADOW, BLEND_ALPHA, 120);
    ui.sprite(pl, sf.left + 4, top - pbump);
    const of = this.label(`/${RIVALS + 1}`, 1);
    ui.sprite(of, sf.left + 6 + pl.w, top + pl.h - of.h - 1);
    if (pp < 0.8) {
      const s = this.label('+1', big, GREEN, 'g');
      const k = easeOutBack(pp / 0.25);
      const fade = pp > 0.55 ? easeInCubic((pp - 0.55) / 0.25) : 0;
      ui.sprite(s, Math.round(sf.left + 8 + pl.w + of.w), Math.round(top + pl.h + 2 - 10 * k - 10 * fade));
    }
    const rx = W - sf.right - 4;
    // the backing is sized for the widest clock this race can show, so it never twitches
    const tmW = this.num(null, '0:00.0', 0, 0, big);
    const tmH = this.label('0', big).h;
    ui.rect(rx - tmW - 2, top - 1, tmW + 4, tmH + 18, SHADOW, BLEND_ALPHA, 120);
    this.num(ui, fmtTime(Math.max(0, race.t)), rx, top, big);
    // pollen counter pops when a particle lands
    const cpop = this.counterPop < 0.18 ? 1 : 0;
    const py = top + tmH + 2;
    const pcW = this.num(ui, `${race.pollen}`, rx, py - cpop * 2, 2 + cpop, cpop ? HONEY : CREAM, cpop ? 'h' : 'c');
    this.cx = rx - pcW - 6;
    this.cy = py + 5;
    const cr = 3.2 + cpop * 1.5;
    ui.circle(this.cx, this.cy, cr + 0.8, INK);
    ui.circle(this.cx, this.cy, cr, GOLD);
    if (cpop) ui.circle(this.cx, this.cy, 9, GOLD, BLEND_ADD, 90);
    this.progress(ui, W, Math.max(top + pl.h + 4, py + 16), race);

    if (this.banner) {
      // training drill / race day: the drill's name and goal, and the seconds left
      const by = Math.round(H * 0.17);
      const bl = this.label(this.banner, 1, HONEY, 'h');
      ui.rect(Math.round((W - bl.w) / 2) - 4, by - 2, bl.w + 8, bl.h + 4, SHADOW, BLEND_ALPHA, 130);
      ui.sprite(bl, Math.round((W - bl.w) / 2), by);
      if (this.bannerLeft > 0) {
        const left = Math.ceil(this.bannerLeft);
        const col = left <= 5 ? RED : CREAM;
        const nw = this.num(null, String(left), 0, 0, big + 1);
        this.num(ui, String(left), Math.round((W + nw) / 2), by + bl.h + 4, big + 1, col, left <= 5 ? 'r' : 'c');
      }
    }
    if (!this.auto) {
      this.boostButton(ui, W, H, race, boostHeld, time);
      this.itemButton(ui, W, H, race, dt, time);
    }
    if (!this.auto) this.comboMeter(ui, W, top + pl.h + 22, race, dt, big);
    this.particles(ui, dt, W, H);
    this.cards(ui, W, H, race);
    this.warning(ui, W, H, time);

    // --- countdown: each number drops in with an overshoot -----------------------------------
    const cp = this.countPop;
    const bt = cp.n === 0 ? 0.8 : race.beat;
    if (cp.n >= 0 && cp.t < bt) {
      const s = cp.n === 0 ? this.label('GO!', big + 4, GREEN, 'g') : this.label(`${cp.n}`, big + 5, HONEY, 'h');
      const k = easeOutBack(cp.t / (0.3 * Math.min(1, bt)));
      const out = cp.t > bt - 0.3 ? easeInCubic((cp.t - (bt - 0.3)) / 0.3) : 0;
      const y = Math.round(H * 0.3 - s.h / 2 - (1 - k) * 24 - out * 18);
      ui.sprite(s, Math.round((W - s.w) / 2), y);
    }
    // pollen chain
    const ch = this.chainPop;
    if (ch.n >= 3 && ch.t < 0.7) {
      const s = this.label(`X${ch.n}`, big, HONEY, 'h');
      const k = easeOutCubic(ch.t / 0.7);
      ui.sprite(s, Math.round(this.zipX + 16), Math.round(this.zipY - 20 - k * 16));
    }
    // CLOSE! right by Zip
    const np = this.nearPop;
    if (np.t < 0.6) {
      const s = this.label('CLOSE!', big, CYAN, 'cy');
      const k = easeOutBack(np.t / 0.18);
      ui.sprite(s, Math.round(this.zipX - s.w / 2), Math.round(this.zipY - 34 - k * 8 - easeInCubic((np.t - 0.4) / 0.2) * 10));
    }
    // event word
    const p = this.pop;
    if (p.t < 0.9 && p.text) {
      const fill = p.col === 2 ? [WHITE, packHex('#ff9a8a'), RED] : p.col === 1 ? HONEY : p.col === 3 ? CYAN : GREEN;
      const s = this.label(p.text, big + 1, fill, `p${p.col}`);
      const k = easeOutBack(p.t / 0.2);
      const out = p.t > 0.65 ? easeInCubic((p.t - 0.65) / 0.25) : 0;
      ui.sprite(s, Math.round((W - s.w) / 2), Math.round(H * 0.36 + (1 - k) * 14 - out * 26));
    }
    if (this.showHint && race.phase === 'racing') {
      if (race.t > 5) this.showHint = false;
      this.hint(ui, W, H, time);
    }
    if (this.coach && race.phase === 'racing') this.coachTips(ui, W, H, race, time);
  }

  /** Progress strip: the lap from start to finish, rivals as coloured dots, Zip as a gold bee-dot. */
  private progress(ui: DisplayList, W: number, y: number, race: Race): void {
    const x0 = this.safe.left + 6;
    const x1 = W - this.safe.right - 6;
    const L = race.finishS - race.start;
    const at = (s: number): number => x0 + (x1 - x0) * clamp01((s - race.start) / L);
    ui.rect(x0 - 1, y - 1, x1 - x0 + 2, 4, INK, BLEND_ALPHA, 200);
    ui.rect(x0, y, Math.round(at(race.zipS) - x0), 2, GOLD);
    // finish flag: chequers
    for (let i = 0; i < 3; i++) ui.rect(x1 - 1 + (i & 1), y - 3 + i * 2, 1, 2, i & 1 ? WHITE : INK);
    for (let i = 0; i < RIVALS; i++) {
      const rx = at(race.rivalS[i]!);
      ui.circle(rx, y + 1, 2.4, INK);
      ui.circle(rx, y + 1, 1.7, TRAILS[i % TRAILS.length]!);
    }
    const zx = at(race.zipS);
    ui.circle(zx, y + 1, 3.6, INK);
    ui.circle(zx, y + 1, 2.8, GOLD);
    ui.rect(Math.round(zx - 1), y, 2, 1, INK);
  }

  private particles(ui: DisplayList, dt: number, W: number, H: number): void {
    const ps = this.parts;
    let n = 0;
    for (let i = 0; i < ps.length; i++) {
      const p = ps[i]!;
      p.t += dt;
      if (p.t >= p.life) {
        if (p.kind === 0) this.counterPop = 0;
        continue;
      }
      ps[n++] = p;
      const f = p.t / p.life;
      switch (p.kind) {
        case 0: {
          // fly to the counter on an eased curve with a little sideways flick first
          const k = easeInOut(f);
          const bx = p.sx + p.vx * 0.3 * (1 - k);
          const by = p.sy + p.vy * 0.3 * Math.sin(k * Math.PI);
          const x = bx + (this.cx - bx) * k;
          const y = by + (this.cy - by) * k;
          ui.circle(x, y, p.r + 0.8, INK);
          ui.circle(x, y, p.r, GOLD);
          ui.circle(x, y, p.r * 2.4, GOLD, BLEND_ADD, 70);
          break;
        }
        case 1: {
          p.x += p.vx * dt;
          p.y += p.vy * dt;
          p.vx *= 0.9;
          p.vy *= 0.9;
          const a = Math.round(255 * (1 - easeInCubic(f)));
          ui.rect(Math.round(p.x) - 1, Math.round(p.y), 3, 1, p.col, BLEND_ADD, a);
          ui.rect(Math.round(p.x), Math.round(p.y) - 1, 1, 3, p.col, BLEND_ADD, a);
          break;
        }
        case 2: {
          // honey splat: slaps on big, then slides down and fades
          p.y += p.vy * dt;
          const a = Math.round(200 * (1 - easeInCubic(f)));
          const r = p.r * (0.6 + 0.4 * easeOutBack(Math.min(1, p.t / 0.12)));
          ui.circle(p.x, p.y, r + 1, INK, BLEND_ALPHA, a >> 1);
          ui.circle(p.x, p.y, r, p.col, BLEND_ALPHA, a);
          ui.circle(p.x - r * 0.3, p.y - r * 0.3, r * 0.3, WHITE, BLEND_ALPHA, a >> 1);
          ui.rect(Math.round(p.x - r * 0.25), Math.round(p.y), Math.max(1, Math.round(r * 0.5)), Math.round(r * 1.4 * f + 1), p.col, BLEND_ALPHA, a);
          break;
        }
        case 4: {
          // shard / chip: flies out, tumbles, falls
          p.vy += 200 * dt;
          p.x += p.vx * dt;
          p.y += p.vy * dt;
          p.sx += dt * 12;
          const a = Math.round(255 * (1 - easeInCubic(f)));
          const wd = Math.max(1, Math.round(Math.abs(Math.cos(p.sx)) * p.r));
          ui.rect(Math.round(p.x), Math.round(p.y), wd, Math.max(1, Math.round(p.r * 0.7)), p.col, BLEND_ALPHA, a);
          break;
        }
        case 5: {
          // ember: rises and flickers out
          p.x += (p.vx + Math.sin(p.sx + p.t * 4) * 12) * dt;
          p.y += p.vy * dt;
          const a = Math.round(230 * Math.min(1, p.t * 6) * (1 - f));
          ui.circle(p.x, p.y, p.r, p.col, BLEND_ADD, a);
          ui.circle(p.x, p.y, p.r * 2.5, p.col, BLEND_ADD, a >> 3);
          break;
        }
        case 6: {
          // a little gold crown drifting down
          p.y += p.vy * dt;
          p.x += Math.sin(p.sx + p.t * 2) * 10 * dt;
          const a = Math.round(255 * (1 - easeInCubic(f)));
          const x = Math.round(p.x);
          const y = Math.round(p.y);
          ui.rect(x - 4, y, 9, 3, p.col, BLEND_ALPHA, a);
          ui.rect(x - 4, y - 3, 1, 3, p.col, BLEND_ALPHA, a);
          ui.rect(x, y - 4, 1, 4, p.col, BLEND_ALPHA, a);
          ui.rect(x + 4, y - 3, 1, 3, p.col, BLEND_ALPHA, a);
          ui.rect(x, y + 1, 1, 1, packHex('#ff2a6a'), BLEND_ALPHA, a);
          break;
        }
        case 7: {
          // wisp: a soft glow that rises and swells as it fades
          p.x += (p.vx + Math.sin(p.sx + p.t * 3) * 14) * dt;
          p.y += p.vy * dt;
          const a = Math.round(120 * Math.sin(Math.PI * f));
          ui.circle(p.x, p.y, p.r * (0.7 + 0.6 * f), p.col, BLEND_ADD, a);
          break;
        }
        case 8: {
          // glitch bar: a scanline slice in two colours, offset (fades, never strobes)
          const a = Math.round(200 * (1 - f));
          const x = Math.round(p.x - p.r / 2);
          const y = Math.round(p.y);
          ui.rect(x, y, Math.round(p.r), 2, p.col, BLEND_ADD, a);
          ui.rect(x + 3, y + 2, Math.round(p.r * 0.6), 1, WHITE, BLEND_ADD, a >> 1);
          break;
        }
        case 9: {
          // firework spark: waits for its burst (t < 0), then flies out with drag and gravity
          if (p.t < 0) break;
          p.vx *= 0.96;
          p.vy = p.vy * 0.96 + 60 * dt;
          p.x += p.vx * dt;
          p.y += p.vy * dt;
          const a = Math.round(255 * (1 - easeInCubic(f)));
          ui.rect(Math.round(p.x), Math.round(p.y), 2, 2, p.col, BLEND_ADD, a);
          ui.circle(p.x, p.y, 3, p.col, BLEND_ADD, a >> 3);
          break;
        }
        default: {
          p.vy += 260 * dt;
          p.vx *= 0.985;
          p.x += p.vx * dt;
          p.y += p.vy * dt;
          p.sx += dt * 9;
          const wd = Math.max(1, Math.round(Math.abs(Math.cos(p.sx)) * 3));
          if (p.y < H + 6 && p.x > -6 && p.x < W + 6) ui.rect(Math.round(p.x), Math.round(p.y), wd, 2, p.col, BLEND_ALPHA, Math.round(255 * (1 - easeInCubic(f))));
          break;
        }
      }
    }
    ps.length = n;
  }

  private boostButton(ui: DisplayList, W: number, H: number, race: Race, held: boolean, time: number): void {
    const r = Math.round(Math.min(W, H) * 0.12);
    const cx = W - this.safe.right - r - 8;
    const cy = H - this.safe.bottom - r - 14;
    this.boostBtn = { x: cx, y: cy, r: r + 6 };
    const on = race.ctl.boosting;
    const m = race.meter;
    const press = held && on ? 1 : 0;
    ui.circle(cx, cy, r + 3, INK, BLEND_ALPHA, 200);
    const N = 20;
    for (let i = 0; i < N; i++) {
      const a = -Math.PI / 2 + (i / N) * Math.PI * 2;
      const lit = i / N < m;
      ui.circle(cx + Math.cos(a) * r, cy + Math.sin(a) * r, 2.2, lit ? (m > 0.25 ? GOLD : RED) : packHex('#4a2a10'));
    }
    const face = press ? packHex('#fff07a') : m > 0.05 ? AMBER : packHex('#6a4a2a');
    ui.circle(cx, cy + press, r - 4, face);
    ui.circle(cx, cy - 2 + press, r - 7, press ? WHITE : packHex('#ffc23a'), BLEND_ALPHA, 120);
    if (on) ui.circle(cx, cy, r * 1.6, packHex('#ffb020'), BLEND_ADD, Math.round(60 + 30 * Math.sin(time * 20)));
    const c = press ? packHex('#ff6a00') : INK;
    for (let k = 0; k < 2; k++) {
      const y0 = cy - 4 + k * 5 - 2 + press;
      ui.poly([cx - 6, cx, cx + 6, cx + 6, cx, cx - 6], [y0 + 4, y0 - 1, y0 + 4, y0 + 6, y0 + 1, y0 + 6], 6, c);
    }
    // the Flow ring: an outer band that fills cyan to gold; full, it pulses and says SURGE
    const fl = race.flow;
    const surging = race.surgeT > 0;
    const full = fl >= 1 && !surging;
    const NF = 28;
    const fr = r + 7;
    for (let i = 0; i < NF; i++) {
      const a = -Math.PI / 2 + (i / NF) * Math.PI * 2;
      const lit = i / NF < fl;
      const col = surging || full ? GOLD : i / NF < 0.6 ? BLUE : packHex('#a6f5ff');
      const x = cx + Math.cos(a) * fr;
      const y = cy + Math.sin(a) * fr;
      if (lit) ui.rect(Math.round(x) - 1, Math.round(y) - 1, 2, 2, col);
      else ui.rect(Math.round(x), Math.round(y), 1, 1, packHex('#4a2a10'));
    }
    if (full || surging) ui.circle(cx, cy, fr + 4 + Math.sin(time * 12) * 2, GOLD, BLEND_ADD, Math.round(50 + 40 * Math.sin(time * 12)));
    const lb = full ? this.label('SURGE!', 1, HONEY, 'h1') : surging ? this.label(`${Math.ceil(race.surgeT)}`, 1, HONEY, 'h1') : this.label('BOOST', 1);
    if (!full || Math.sin(time * 10) > -0.5) ui.sprite(lb, Math.round(cx - lb.w / 2), Math.round(cy + fr + 3));
  }

  /** The item slot, bottom left: the held item's icon (a roulette spin after a box); tap to use. */
  private itemButton(ui: DisplayList, W: number, H: number, race: Race, dt: number, time: number): void {
    const r = Math.round(Math.min(W, H) * 0.1);
    const cx = this.safe.left + r + 10;
    const cy = H - this.safe.bottom - r - 18;
    this.itemBtn = { x: cx, y: cy, r: r + 8 };
    const ro = this.roulette;
    ro.t += dt;
    const held = race.item;
    const spinning = ro.t < 0.55;
    ui.circle(cx, cy, r + 3, INK, BLEND_ALPHA, 200);
    ui.circle(cx, cy, r, held || spinning ? packHex('#5a2a08') : packHex('#2a1408'), BLEND_ALPHA, 230);
    if (held && !spinning) ui.circle(cx, cy, r * 1.5, GOLD, BLEND_ADD, Math.round(40 + 25 * Math.sin(time * 8)));
    if (spinning) {
      // cycles through the items, slowing, and lands on the one you got
      const k = Math.min(5, Math.floor(ro.t * 22 * (1 - ro.t)));
      const show = ro.t > 0.45 ? ro.k : 1 + ((k + ro.k) % 5);
      itemIcon(ui, show, cx, cy, r * 1.15);
    } else if (held) {
      const bump = ro.t < 0.75 ? 1 + 0.25 * Math.sin(((ro.t - 0.55) / 0.2) * Math.PI) : 1;
      itemIcon(ui, held, cx, cy, Math.round(r * 1.2 * bump));
      const lb = this.label(PU_NAME[held] ?? '', 1, CREAM);
      ui.sprite(lb, Math.max(2, Math.round(cx - lb.w / 2)), Math.round(cy + r + 6));
    } else {
      // empty: a dim honey cell outline
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
        ui.rect(Math.round(cx + Math.cos(a) * r * 0.5) - 1, Math.round(cy + Math.sin(a) * r * 0.5) - 1, 2, 2, packHex('#7a4a1a'));
      }
    }
  }

  /** The combo: the chain's multiplier as a big number under the place, a draining window bar
   *  and the score; a new multiplier pops in the middle of the screen. */
  private comboMeter(ui: DisplayList, W: number, y: number, race: Race, dt: number, big: number): void {
    const x = this.safe.left + 4;
    const m = comboMult(race.combo);
    const mp = this.multPop;
    mp.t += dt;
    if (race.combo > 0) {
      const fill = m >= 5 ? HONEY : m >= 3 ? GREEN : CREAM;
      const bump = mp.t < 0.3 ? 1 : 0;
      const ml = this.label(`X${m}`, big + bump + (m >= 3 ? 1 : 0), fill, m >= 5 ? 'h' : m >= 3 ? 'g' : 'c');
      ui.rect(x - 2, y - 1, Math.max(ml.w, 40) + 4, ml.h + 8, SHADOW, BLEND_ALPHA, 110);
      ui.sprite(ml, x, y);
      const left = 1 - Math.min(1, race.comboT / COMBO_WINDOW);
      const bw = Math.max(ml.w, 40);
      ui.rect(x, y + ml.h + 2, bw, 3, INK);
      ui.rect(x, y + ml.h + 2, Math.round(bw * left), 3, left < 0.3 ? RED : GOLD);
      if (race.combo !== this.comboN) {
        this.comboN = race.combo;
        this.comboS = `${race.combo}`;
      }
      this.num(ui, this.comboS, x + bw + 2 + this.num(null, this.comboS, 0, 0, 1), y + 2, 1);
    }
    // the score, centred at the top (the string only rebuilt when it changes: no per-frame garbage)
    if (race.score !== this.scoreN) {
      this.scoreN = race.score;
      this.scoreS = `${race.score}`;
    }
    const sw = this.num(null, this.scoreS, 0, 0, 2);
    this.num(ui, this.scoreS, Math.round((W + sw) / 2), this.safe.top + 4, 2, HONEY, 'h');
    if (mp.t < 1 && mp.m > 1) {
      const s = this.label(`X${mp.m} COMBO!`, big + 2, mp.m >= 5 ? HONEY : GREEN, mp.m >= 5 ? 'h' : 'g');
      const k = easeOutBack(mp.t / 0.22);
      const out = mp.t > 0.7 ? easeInCubic((mp.t - 0.7) / 0.3) : 0;
      ui.sprite(s, Math.round((W - s.w) / 2), Math.round(this.zipY - 70 - (1 - k) * 20 - out * 30));
    }
  }

  /** until a race has used an item and landed a roll */
  coach = false;

  /** Coach tips: the item slot says TAP when you first hold something; a flick for a roll. */
  private coachTips(ui: DisplayList, W: number, H: number, race: Race, time: number): void {
    if (race.item && race.itemsUsed === 0 && this.roulette.t > 0.6) {
      const s = this.label('TAP!', 2, HONEY, 'h');
      const b = this.itemBtn;
      const bob = Math.round(Math.sin(time * 8) * 2);
      ui.sprite(s, Math.round(b.x - s.w / 2), Math.round(b.y - b.r - s.h - 4 + bob));
    } else if (race.tricks === 0 && race.t > 8 && race.t % 14 < 3.5) {
      const s = this.label('FLICK SIDEWAYS TO ROLL', 1, CREAM);
      const y = Math.round(H * 0.7);
      ui.rect(0, y - 4, W, s.h + 18, SHADOW, BLEND_ALPHA, 110);
      ui.sprite(s, Math.round((W - s.w) / 2), y);
      const k = (time * 2.2) % 1;
      const fx = W * 0.3 + W * 0.4 * easeInCubic(k);
      ui.circle(fx, y + s.h + 7, 4, WHITE, BLEND_ALPHA, Math.round(220 * (1 - k)));
    }
  }

  private hint(ui: DisplayList, W: number, H: number, time: number): void {
    const a = this.label('DRAG TO STEER', 2);
    const b = this.label('HOLD TO BOOST', 1, HONEY, 'h1');
    const y = Math.round(H * 0.66);
    ui.rect(0, y - 6, W, a.h + 34, SHADOW, BLEND_ALPHA, 120);
    ui.sprite(a, Math.round((W - a.w) / 2), y);
    const fx = W / 2 + Math.sin(time * 3) * W * 0.22;
    const fy = y + a.h + 10;
    ui.rect(Math.round(W * 0.25), Math.round(fy), Math.round(W * 0.5), 1, CREAM, BLEND_ALPHA, 90);
    ui.circle(fx, fy, 5, WHITE, BLEND_ALPHA, 200);
    ui.circle(fx, fy, 8, WHITE, BLEND_ADD, 60);
    ui.sprite(b, Math.round(this.boostBtn.x - b.w - this.boostBtn.r - 2), Math.round(this.boostBtn.y - b.h / 2));
    const ax = this.boostBtn.x - this.boostBtn.r - 1;
    const ay = this.boostBtn.y;
    const pulse = Math.round(Math.sin(time * 8) * 1.5);
    ui.poly([ax - 4 + pulse, ax + pulse, ax - 4 + pulse], [ay - 3 + 7, ay + 7, ay + 3 + 7], 3, GOLD);
  }

  /** what the race paid (set by the scene at the finish); null in tests and replays */
  outcome: RaceOutcome | null = null;
  /** wallet before this race */
  walletBefore = 0;
  /** called once per rank gained, when its moment plays (the scene adds sound and haptics) */
  onRankUp: ((rank: number) => void) | null = null;
  private rankShown = 0;
  private rankUpAt = -9;
  private rewardsEnd = 2;

  /**
   * The progression panel on the results screen: race pollen lines tick in and the total rolls
   * up; missions completed today pay in; the Hive Rank bar fills, and each rank gained gets a
   * big moment (flash, rays, the reward). Returns the y below the panel.
   */
  private rewards(ui: DisplayList, W: number, y0: number, time: number, o: RaceOutcome): number {
    const T = this.resultsT;
    const t0 = 1.2;
    const step = 0.16;
    const lines: [string, number, number[]][] = o.pollenLines.map(([k, v]) => [k, v, CREAM as unknown as number[]]);
    for (const m of o.missions) lines.push([`DAILY: ${m.label}`, m.pollen, GREEN]);
    for (const l of o.levels) lines.push([`RANK ${l.rank} REWARD`, l.reward.pollen, HONEY]);
    const shown = Math.max(0, Math.min(lines.length, Math.floor((T - t0) / step) + 1));
    let y = y0;
    if (T < t0) return y;
    // the big number: race pollen rolling up as each line lands
    let sum = 0;
    for (let i = 0; i < shown; i++) sum += lines[i]![1];
    const tail = easeOutCubic((T - t0 - (shown - 1) * step) / step);
    const prev = sum - (shown > 0 ? lines[shown - 1]![1] : 0);
    const val = Math.round(prev + (sum - prev) * tail);
    const big = this.label(`+${val}`, 3, HONEY, 'pb');
    const bx = Math.round((W - big.w) / 2) + 6;
    pollenIcon(ui, bx - 9, y + big.h / 2, 4);
    ui.sprite(big, bx, y);
    const wal = this.label(`${this.walletBefore + val}`, 1, packHex('#e8c48a'), 'k');
    pollenIcon(ui, Math.round(W * 0.86) - wal.w - 6, y + big.h - 3, 2);
    ui.sprite(wal, Math.round(W * 0.86) - wal.w, y + big.h - wal.h);
    y += big.h + 4;
    // the lines: small, two per row when they fit
    const colW = Math.round(W * 0.36);
    for (let i = 0; i < shown; i++) {
      const [k, v, fill] = lines[i]!;
      const wide = k.length > 12;
      const kx = Math.round(W * 0.14);
      const ks = this.txt(k, { fill: Array.isArray(fill) ? fill[1]! : CREAM, shadow: SHADOW }, `rl${wide ? 'w' : ''}${Array.isArray(fill) && fill === GREEN ? 'g' : fill === HONEY ? 'h' : ''}`);
      const vs = this.txt(`+${v}`, { fill: GOLD, shadow: SHADOW }, 'rv');
      const a = easeOutCubic((T - t0 - i * step) / 0.2);
      const dx = Math.round((1 - a) * 8);
      if (wide || i === shown - 1 || lines[i + 1]![0].length > 12 || i % 2 === 1) {
        ui.sprite(ks, kx + dx, y);
        ui.sprite(vs, Math.round(W * 0.86) - vs.w + dx, y);
        y += ks.h + 2;
      } else {
        // pair two short lines on one row
        const [k2, v2] = lines[i + 1]!;
        const ks2 = this.txt(k2, { fill: CREAM, shadow: SHADOW }, 'rl');
        const vs2 = this.txt(`+${v2}`, { fill: GOLD, shadow: SHADOW }, 'rv');
        ui.sprite(ks, kx + dx, y);
        ui.sprite(vs, kx + colW - vs.w - 4 + dx, y);
        if (i + 1 < shown) {
          ui.sprite(ks2, kx + colW + 4, y);
          ui.sprite(vs2, Math.round(W * 0.86) - vs2.w, y);
        }
        y += ks.h + 2;
        i++;
      }
    }
    // Hive Rank: the bar fills from before to after, one rank at a time
    const tb = t0 + lines.length * step + 0.25;
    this.rewardsEnd = tb + 0.9 * (o.levels.length + 1);
    y += 4;
    if (T < tb) return y + 18;
    const ranks = o.rankAfter.rank - o.rankBefore.rank;
    const prog = Math.min(ranks + 1, (T - tb) / 0.9);
    const seg = Math.min(ranks, Math.floor(prog));
    const rank = o.rankBefore.rank + seg;
    // each rank gained: its moment
    if (seg > this.rankShown && rank > o.rankBefore.rank) {
      this.rankShown = seg;
      this.rankUpAt = T;
      this.onRankUp?.(rank);
      for (let i = 0; i < 24; i++) {
        const ang = (i / 24) * Math.PI * 2;
        this.parts.push({ kind: 1, x: W / 2, y: y + 6, vx: Math.cos(ang) * 110, vy: Math.sin(ang) * 70, t: 0, life: 0.7, sx: 0, sy: 0, col: i & 1 ? WHITE : GOLD, r: 1.5 });
      }
    }
    const into = seg === 0 ? o.rankBefore.into : 0;
    const need = rank >= 50 ? 1 : rank === o.rankAfter.rank ? o.rankAfter.need : xpToNext(rank);
    const end = rank === o.rankAfter.rank ? o.rankAfter.into : need;
    const f = easeInOut(Math.min(1, prog - seg));
    const fill = (into + (end - into) * f) / need;
    const lab = this.label(`HIVE RANK ${rank}`, 1, rank > o.rankBefore.rank ? HONEY : CREAM, rank > o.rankBefore.rank ? 'hr' : 'c');
    const xpS = this.txt(`+${o.xp} XP`, { fill: CYAN[1]!, shadow: SHADOW }, 'xp');
    const bx0 = Math.round(W * 0.14);
    const bw = Math.round(W * 0.72);
    ui.sprite(lab, bx0, y);
    ui.sprite(xpS, bx0 + bw - xpS.w, y + lab.h - xpS.h);
    y += lab.h + 2;
    ui.rect(bx0 - 1, y - 1, bw + 2, 7, INK);
    ui.rect(bx0, y, bw, 5, packHex('#3a1a08'));
    const fw = Math.round(bw * Math.max(0, Math.min(1, fill)));
    ui.rect(bx0, y, fw, 5, AMBER);
    ui.rect(bx0, y, fw, 2, packHex('#ffd24a'));
    if (fw > 0 && f < 1) ui.circle(bx0 + fw, y + 2, 4, WHITE, BLEND_ADD, 90);
    y += 9;
    // RANK UP: rays, the new number slammed in, the reward under it
    if (this.rankShown > 0 && T - this.rankUpAt < 1.6) {
      const k = T - this.rankUpAt;
      const pop = easeOutBack(Math.min(1, k / 0.3));
      const fade = k > 1.2 ? 1 - (k - 1.2) / 0.4 : 1;
      const cy = Math.round(this.H * 0.42);
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2 + time * 0.8;
        this.xsR[0] = W / 2;
        this.ysR[0] = cy;
        this.xsR[1] = W / 2 + Math.cos(a - 0.09) * W;
        this.ysR[1] = cy + Math.sin(a - 0.09) * W;
        this.xsR[2] = W / 2 + Math.cos(a + 0.09) * W;
        this.ysR[2] = cy + Math.sin(a + 0.09) * W;
        ui.poly(this.xsR, this.ysR, 3, GOLD, GOLD, 0, BLEND_ADD, Math.round(40 * fade * pop));
      }
      const rk = o.levels[this.rankShown - 1];
      const head = this.label('RANK UP!', 3, HONEY, 'ru');
      const num = this.label(`${rk ? rk.rank : rank}`, 5, [WHITE, ...HONEY], 'rn');
      if (fade > 0.05) {
        ui.rect(0, cy - 38, W, 80, SHADOW, BLEND_ALPHA, Math.round(228 * fade));
        ui.rect(0, cy - 39, W, 1, GOLD, BLEND_ALPHA, Math.round(200 * fade));
        ui.rect(0, cy + 42, W, 1, GOLD, BLEND_ALPHA, Math.round(200 * fade));
        ui.sprite(head, Math.round((W - head.w) / 2), Math.round(cy - 30 - (1 - pop) * 20));
        ui.sprite(num, Math.round((W - num.w) / 2), Math.round(cy - 30 + head.h + 2 + (1 - pop) * 10));
        if (rk) {
          const rw = rk.reward.skin ? this.label(`NEW SKIN: ${rk.reward.skin.toUpperCase()}`, 1, GREEN, 'rs') : this.label(`+${rk.reward.pollen} POLLEN`, 1, HONEY, 'rp');
          ui.sprite(rw, Math.round((W - rw.w) / 2), Math.round(cy + 26));
        }
      }
    }
    // skins won this race (first win / rank rewards): a ribbon under the bar
    if (o.skins.length && T > this.rewardsEnd - 0.3) {
      const sk = this.label(o.firstWin ? `FIRST WIN! ${o.skins[o.skins.length - 1]!.toUpperCase()} SKIN UNLOCKED` : `${o.skins.map((x) => x.toUpperCase()).join(', ')} UNLOCKED`, 1, GREEN, 'su');
      const pulse = Math.sin(time * 5) > -0.4;
      if (pulse) ui.sprite(sk, Math.round((W - sk.w) / 2), y);
      y += sk.h + 4;
    }
    return y;
  }
  private readonly xsR = [0, 0, 0];
  private readonly ysR = [0, 0, 0];
  private H = 0;

  private results(ui: DisplayList, W: number, H: number, race: Race, time: number): void {
    const T = this.resultsT;
    this.H = H;
    ui.rect(0, 0, W, H, SHADOW, BLEND_ALPHA, Math.round(150 * easeOutCubic(T / 0.4)));
    const big = W < 260 ? 3 : 4;
    const place = race.place;
    const fill = place === 1 ? HONEY : place <= 3 ? CYAN : [CREAM, packHex('#e8c48a')];
    const head = this.label(place === 1 ? '1ST!' : ordinal(place), big + 3, fill, `r${place}`);
    const hk = easeOutBack((T - 0.15) / 0.35);
    let y = Math.round(H * 0.15 + this.safe.top - (1 - hk) * 40);
    if (T > 0.15) {
      if (place === 1) ui.circle(W / 2, y + head.h / 2, head.w * 0.9 + Math.sin(time * 4) * 4, packHex('#ffb020'), BLEND_ADD, 70);
      ui.sprite(head, Math.round((W - head.w) / 2), y);
    }
    y = Math.round(H * 0.15 + this.safe.top) + head.h + 4;
    const sub = this.label(place === 1 ? 'FASTEST BEE IN THE HIVE' : place <= 3 ? 'ON THE PODIUM' : 'KEEP BUZZING', 1);
    if (T > 0.4) ui.sprite(sub, Math.round((W - sub.w) / 2), y);
    y += sub.h + 10;
    const o = this.outcome;
    // TIME rolls up, then the personal best line under it
    const roll = (t0: number, d = 0.7): number => easeOutCubic((T - t0) / d);
    const tk = roll(0.5);
    if (tk > 0) {
      const ks = this.label('TIME', 1, packHex('#e8c48a'), 'k');
      const vs = this.label(fmtTime(race.finishTime * tk), 2);
      const dx = Math.round((1 - tk) * 20);
      ui.sprite(ks, Math.round(W * 0.14) - dx, y + Math.round((vs.h - ks.h) / 2));
      ui.sprite(vs, Math.round(W * 0.86 - vs.w) + dx, y);
      y += vs.h + 3;
    }
    if (o && T > 1.0) {
      let line: Sprite;
      if (o.newBest && o.prevBest > 0) line = this.label('NEW BEST!', 1, HONEY, 'nb');
      else if (o.newBest) line = this.label('FIRST TIME ON THE BOARD', 1, packHex('#e8c48a'), 'k');
      else line = this.label(`${o.delta.toFixed(1)} S FROM YOUR BEST`, 1, packHex('#e8c48a'), 'k');
      const pulse = o.newBest && o.prevBest > 0 ? Math.round(Math.sin(time * 6) * 1.5) : 0;
      if (o.newBest && o.prevBest > 0) ui.circle(W / 2, y + line.h / 2, line.w * 0.7, packHex('#ffb020'), BLEND_ADD, Math.round(50 + 30 * Math.sin(time * 6)));
      ui.sprite(line, Math.round((W - line.w) / 2), y + pulse);
      y += line.h + 8;
    }
    if (o) y = this.rewards(ui, W, y, time, o);
    // the rival has a word: a taunt if they beat you, respect if you won (when there is room)
    if (!this.quip) this.quip = race.quip();
    const q = this.quip;
    const qT = this.rewardsEnd + 0.3;
    if (T > qT && y < H * 0.72 - this.safe.bottom - 26) {
      const k = easeOutBack((T - qT) / 0.35);
      const nm = this.label(ROSTER[q.who]!.name, 1, [WHITE, CREAM, packHex('#e8c48a')], 'n1');
      const tx = this.txt(`"${q.text}"`, { fill: q.respect ? packHex('#a6f58a') : packHex('#ffb0a0'), shadow: SHADOW }, q.respect ? 'qr' : 'qt');
      const bw = Math.max(nm.w, tx.w) + 16;
      const bx = Math.round((W - bw) / 2);
      const by = Math.round(y + 2 + (1 - k) * 10);
      ui.rect(bx, by, bw, nm.h + tx.h + 8, SHADOW, BLEND_ALPHA, 160);
      ui.rect(bx, by, 3, nm.h + tx.h + 8, TRAILS[q.who]!);
      ui.sprite(nm, bx + 8, by + 2);
      ui.sprite(tx, bx + 8, by + 4 + nm.h);
    }
    // REMATCH: a big honey button that rises in
    const lb = this.label('REMATCH', 2, WHITE, 'w');
    const bw = Math.max(lb.w + 28, Math.round(W * 0.66));
    const bh = lb.h + 14;
    const bx = Math.round((W - bw) / 2);
    const bk = easeOutBack((T - 0.3) / 0.4);
    const by = Math.round(H * 0.72 - this.safe.bottom + (1 - bk) * 60);
    const pulse = Math.sin(time * 3.2) > 0 ? 0 : 1;
    ui.circle(W / 2, by + bh / 2, bw * 0.6, packHex('#ffb020'), BLEND_ADD, 50);
    ui.rect(bx - 1, by - 1 + pulse, bw + 2, bh + 5, INK);
    ui.rect(bx, by + 3 + pulse, bw, bh + 1, packHex('#a84400'));
    ui.rect(bx, by + pulse, bw, bh, HONEY[3]!);
    ui.rect(bx, by + pulse, bw, Math.round(bh / 2), HONEY[2]!);
    ui.rect(bx + 2, by + 1 + pulse, bw - 4, 1, HONEY[0]!);
    ui.sprite(lb, Math.round(bx + (bw - lb.w) / 2), Math.round(by + (bh - lb.h) / 2) + pulse);
    // the button works as soon as it is on screen: a rematch never waits for the animation
    this.rematchBtn = { x: bx - 4, y: Math.round(H * 0.72 - this.safe.bottom) - 4, w: bw + 8, h: bh + 10 };
    const mn = this.label('MENU', 1);
    const my = Math.round(H * 0.72 - this.safe.bottom) + bh + 14;
    if (T > 0.6) ui.sprite(mn, Math.round((W - mn.w) / 2), my);
    this.menuBtn = { x: Math.round(W / 2 - 24), y: my - 6, w: 48, h: mn.h + 12 };
    const cr = this.txt(CREDIT, { fill: CREAM, shadow: SHADOW }, 'cr');
    if (cr.w <= W) ui.sprite(cr, Math.round((W - cr.w) / 2), H - 10 - this.safe.bottom);
  }
}

/** a short pollen icon: a gold bead with a highlight */
function pollenIcon(ui: DisplayList, x: number, y: number, r: number): void {
  ui.circle(x, y, r + 1, INK);
  ui.circle(x, y, r, GOLD);
  ui.circle(x - r * 0.35, y - r * 0.35, Math.max(0.8, r * 0.35), WHITE);
}

export const inRect = (r: Rect, x: number, y: number): boolean => x >= r.x && y >= r.y && x < r.x + r.w && y < r.y + r.h;
