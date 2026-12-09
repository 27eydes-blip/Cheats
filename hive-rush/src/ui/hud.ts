/**
 * Race HUD, drawn into the ui display list at internal resolution: place, time, pollen, the boost
 * button with its meter, countdown, chain and event pops, the first-race hint and the results
 * screen with REMATCH. Text is baked once per string and cached.
 */
import { packHex } from '../render/color';
import { BLEND_ADD, BLEND_ALPHA, type DisplayList, type Sprite } from '../render/displaylist';
import type { Race } from '../sim/race';
import { RIVALS } from '../sim/race';
import { CREDIT } from './title';
import { bakeText, type TextStyle } from './font';

const INK = packHex('#1a0802');
const SHADOW = packHex('#0a0300');
const WHITE = packHex('#ffffff');
const CREAM = packHex('#fff2d0');
const HONEY = [packHex('#fff6c8'), packHex('#ffe27a'), packHex('#ffc23a'), packHex('#ff9a0a')];
const GOLD = packHex('#ffc21a');
const RED = packHex('#ff3a2a');
const GREEN = [packHex('#eaffd8'), packHex('#a6f58a'), packHex('#3fd65e')];
const BLUE = packHex('#59c2ff');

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

export class RaceHud {
  private cache = new Map<string, Sprite>();
  /** hit areas in internal pixels, valid after draw() */
  boostBtn: { x: number; y: number; r: number } = { x: 0, y: 0, r: 0 };
  rematchBtn: Rect = { x: -99, y: -99, w: 0, h: 0 };
  menuBtn: Rect = { x: -99, y: -99, w: 0, h: 0 };
  /** pops: short-lived words over the action */
  private pop = { text: '', t: 9, col: 0 };
  private chainPop = { n: 0, t: 9 };
  private countPop = { n: -1, t: 9 };
  private hitFlash = 0;
  private shortcutFlash = 0;
  showHint = false;
  private hintT = 0;
  best = 0;
  newBest = false;

  private txt(str: string, style: TextStyle, key = ''): Sprite {
    const k = `${str}|${key}|${style.scale ?? 1}`;
    let s = this.cache.get(k);
    if (!s) {
      s = bakeText(str, style);
      if (this.cache.size > 300) this.cache.clear();
      this.cache.set(k, s);
    }
    return s;
  }

  private label(str: string, scale = 1, fill: number | number[] = CREAM, key = 'c'): Sprite {
    return this.txt(str, { scale, fill, outline: INK, shadow: SHADOW, shadowOffset: Math.max(1, scale >> 1) }, key);
  }

  /** Feed race events in (from the scene) for the pops and flashes. */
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
        break;
      case 'ring':
        this.pop = { text: 'BOOST!', t: 0, col: 1 };
        break;
      case 'hit':
        this.hitFlash = 1;
        this.pop = { text: 'OUCH!', t: 0, col: 2 };
        break;
      case 'shortcut':
        this.shortcutFlash = 1;
        this.pop = { text: 'SHORTCUT!', t: 0, col: 3 };
        break;
      case 'pass':
        this.pop = { text: `${ordinal(a)}!`, t: 0, col: 0 };
        break;
      default:
        break;
    }
  }

  draw(ui: DisplayList, W: number, H: number, race: Race, dt: number, boostHeld: boolean, time: number): void {
    this.pop.t += dt;
    this.chainPop.t += dt;
    this.countPop.t += dt;
    this.hitFlash = Math.max(0, this.hitFlash - dt * 2.5);
    this.shortcutFlash = Math.max(0, this.shortcutFlash - dt * 2);
    const big = W < 260 ? 2 : 3;

    // hit: red pulse round the edges; shortcut: white flash
    if (this.hitFlash > 0) {
      const a = Math.round(150 * this.hitFlash);
      const e = Math.round(10 + 8 * this.hitFlash);
      ui.rect(0, 0, W, e, RED, BLEND_ALPHA, a);
      ui.rect(0, H - e, W, e, RED, BLEND_ALPHA, a);
      ui.rect(0, 0, e, H, RED, BLEND_ALPHA, a);
      ui.rect(W - e, 0, e, H, RED, BLEND_ALPHA, a);
    }
    if (this.shortcutFlash > 0) ui.rect(0, 0, W, H, WHITE, BLEND_ADD, Math.round(200 * this.shortcutFlash * this.shortcutFlash));

    if (race.phase === 'finished') {
      this.results(ui, W, H, race, time);
      return;
    }
    this.rematchBtn = { x: -99, y: -99, w: 0, h: 0 };
    this.menuBtn = { x: -99, y: -99, w: 0, h: 0 };

    // place, top left
    const pl = this.label(ordinal(race.place), big + 1, HONEY, 'h');
    ui.rect(2, 2, pl.w + 22, pl.h + 4, SHADOW, BLEND_ALPHA, 110);
    ui.sprite(pl, 4, 4);
    const of = this.label(`/${RIVALS + 1}`, 1);
    ui.sprite(of, 6 + pl.w, 4 + pl.h - of.h - 1);
    // time and pollen, top right
    const tm = this.label(fmtTime(Math.max(0, race.t)), big);
    ui.rect(W - tm.w - 6, 2, tm.w + 4, tm.h + 14, SHADOW, BLEND_ALPHA, 110);
    ui.sprite(tm, W - tm.w - 4, 4);
    const pc = this.label(`${race.pollen}`, 1, CREAM);
    const py = 6 + tm.h;
    ui.sprite(pc, W - pc.w - 4, py);
    ui.circle(W - pc.w - 9, py + 3.5, 3.2, INK);
    ui.circle(W - pc.w - 9, py + 3.5, 2.4, GOLD);
    // progress bar along the top edge
    const prog = Math.min(1, 1 - race.toGo / (race.finishS - race.start));
    ui.rect(0, 0, W, 2, SHADOW, BLEND_ALPHA, 140);
    ui.rect(0, 0, Math.round(W * prog), 2, GOLD);

    this.boostButton(ui, W, H, race, boostHeld, time);

    // countdown
    const cp = this.countPop;
    if (cp.n >= 0 && cp.t < (cp.n === 0 ? 0.8 : 1)) {
      const s = cp.n === 0 ? this.label('GO!', big + 4, GREEN, 'g') : this.label(`${cp.n}`, big + 5, HONEY, 'h');
      const k = Math.min(1, cp.t / 0.12);
      const y = Math.round(H * 0.3 - s.h / 2 - (1 - k) * 14);
      ui.sprite(s, Math.round((W - s.w) / 2), y);
    }
    // pollen chain
    const ch = this.chainPop;
    if (ch.n >= 3 && ch.t < 0.7) {
      const s = this.label(`X${ch.n}`, big, HONEY, 'h');
      ui.sprite(s, Math.round(W / 2 + 14), Math.round(H * 0.56 - ch.t * 16));
    }
    // event word
    const p = this.pop;
    if (p.t < 0.9 && p.text) {
      const fill = p.col === 2 ? [WHITE, packHex('#ff9a8a'), RED] : p.col === 1 ? HONEY : p.col === 3 ? [WHITE, packHex('#c8ecff'), BLUE] : GREEN;
      const s = this.label(p.text, big + 1, fill, `p${p.col}`);
      const k = Math.min(1, p.t / 0.1);
      ui.sprite(s, Math.round((W - s.w) / 2), Math.round(H * 0.24 + (1 - k) * 8 - Math.max(0, p.t - 0.6) * 30));
    }
    // first race: how to play
    if (this.showHint) {
      this.hintT += dt;
      if (race.t > 5) this.showHint = false;
      this.hint(ui, W, H, time);
    }
  }

  private boostButton(ui: DisplayList, W: number, H: number, race: Race, held: boolean, time: number): void {
    const r = Math.round(Math.min(W, H) * 0.12);
    const cx = W - r - 8;
    const cy = H - r - 14;
    this.boostBtn = { x: cx, y: cy, r: r + 6 };
    const on = race.ctl.boosting;
    const m = race.meter;
    ui.circle(cx, cy, r + 3, INK, BLEND_ALPHA, 200);
    // meter: lit segments round the rim
    const N = 20;
    for (let i = 0; i < N; i++) {
      const a = -Math.PI / 2 + (i / N) * Math.PI * 2;
      const lit = i / N < m;
      ui.circle(cx + Math.cos(a) * r, cy + Math.sin(a) * r, 2.2, lit ? (m > 0.25 ? GOLD : RED) : packHex('#4a2a10'));
    }
    const face = held && on ? packHex('#fff07a') : m > 0.05 ? packHex('#ff9a0a') : packHex('#6a4a2a');
    ui.circle(cx, cy, r - 4, face);
    ui.circle(cx, cy - 2, r - 7, held && on ? WHITE : packHex('#ffc23a'), BLEND_ALPHA, 120);
    if (on) ui.circle(cx, cy, r * 1.6, packHex('#ffb020'), BLEND_ADD, Math.round(60 + 30 * Math.sin(time * 20)));
    // chevrons
    const c = held && on ? packHex('#ff6a00') : INK;
    for (let k = 0; k < 2; k++) {
      const y0 = cy - 4 + k * 5 - 2;
      ui.poly([cx - 6, cx, cx + 6, cx + 6, cx, cx - 6], [y0 + 4, y0 - 1, y0 + 4, y0 + 6, y0 + 1, y0 + 6], 6, c);
    }
    const lb = this.label('BOOST', 1);
    ui.sprite(lb, Math.round(cx - lb.w / 2), Math.round(cy + r + 4));
  }

  private hint(ui: DisplayList, W: number, H: number, time: number): void {
    const a = this.label('DRAG TO STEER', 2);
    const b = this.label('HOLD TO BOOST', 1, HONEY, 'h1');
    const y = Math.round(H * 0.66);
    ui.rect(0, y - 6, W, a.h + b.h + 34, SHADOW, BLEND_ALPHA, 120);
    ui.sprite(a, Math.round((W - a.w) / 2), y);
    // a finger dot sliding left and right
    const fx = W / 2 + Math.sin(time * 3) * W * 0.22;
    const fy = y + a.h + 10;
    ui.rect(Math.round(W * 0.25), Math.round(fy), Math.round(W * 0.5), 1, CREAM, BLEND_ALPHA, 90);
    ui.circle(fx, fy, 5, WHITE, BLEND_ALPHA, 200);
    ui.circle(fx, fy, 8, WHITE, BLEND_ADD, 60);
    ui.sprite(b, Math.round(this.boostBtn.x - b.w - this.boostBtn.r - 2), Math.round(this.boostBtn.y - b.h / 2));
    // arrow toward the boost button
    const ax = this.boostBtn.x - this.boostBtn.r - 1;
    const ay = this.boostBtn.y;
    const pulse = Math.round(Math.sin(time * 8) * 1.5);
    ui.poly([ax - 4 + pulse, ax + pulse, ax - 4 + pulse], [ay - 3 + 7, ay + 7, ay + 3 + 7], 3, GOLD);
  }

  private results(ui: DisplayList, W: number, H: number, race: Race, time: number): void {
    ui.rect(0, 0, W, H, SHADOW, BLEND_ALPHA, 150);
    const big = W < 260 ? 3 : 4;
    const place = race.place;
    const fill = place === 1 ? HONEY : place <= 3 ? [WHITE, packHex('#c8ecff'), BLUE] : [CREAM, packHex('#e8c48a')];
    const head = this.label(place === 1 ? '1ST!' : ordinal(place), big + 3, fill, `r${place}`);
    let y = Math.round(H * 0.16);
    if (place === 1) ui.circle(W / 2, y + head.h / 2, head.w * 0.9 + Math.sin(time * 4) * 4, packHex('#ffb020'), BLEND_ADD, 70);
    ui.sprite(head, Math.round((W - head.w) / 2), y);
    y += head.h + 4;
    const sub = this.label(place === 1 ? 'FASTEST BEE IN THE HIVE' : place <= 3 ? 'ON THE PODIUM' : 'KEEP BUZZING', 1);
    ui.sprite(sub, Math.round((W - sub.w) / 2), y);
    y += sub.h + 14;
    const rows: [string, string][] = [
      ['TIME', fmtTime(race.finishTime)],
      ['BEST', this.best > 0 ? fmtTime(this.best) : '-'],
      ['POLLEN', `${race.pollen}`],
    ];
    if (race.shortcuts) rows.push(['SHORTCUTS', `${race.shortcuts}`]);
    for (const [k, v] of rows) {
      const ks = this.label(k, 1, packHex('#e8c48a'), 'k');
      const vs = this.label(v, 2);
      ui.sprite(ks, Math.round(W * 0.16), y + Math.round((vs.h - ks.h) / 2));
      ui.sprite(vs, Math.round(W * 0.84 - vs.w), y);
      y += vs.h + 6;
    }
    if (this.newBest) {
      const nb = this.label('NEW BEST!', 2, HONEY, 'h');
      if (Math.sin(time * 6) > -0.3) ui.sprite(nb, Math.round((W - nb.w) / 2), y + 2);
      y += nb.h + 6;
    }
    // REMATCH: a big honey button
    const lb = this.label('REMATCH', 2, WHITE, 'w');
    const bw = Math.max(lb.w + 28, Math.round(W * 0.66));
    const bh = lb.h + 14;
    const bx = Math.round((W - bw) / 2);
    const by = Math.round(H * 0.7);
    const pulse = Math.sin(time * 3.2) > 0 ? 0 : 1;
    ui.circle(W / 2, by + bh / 2, bw * 0.6, packHex('#ffb020'), BLEND_ADD, 50);
    ui.rect(bx - 1, by - 1 + pulse, bw + 2, bh + 5, INK);
    ui.rect(bx, by + 3 + pulse, bw, bh + 1, packHex('#a84400'));
    ui.rect(bx, by + pulse, bw, bh, HONEY[3]!);
    ui.rect(bx, by + pulse, bw, Math.round(bh / 2), HONEY[2]!);
    ui.rect(bx + 2, by + 1 + pulse, bw - 4, 1, HONEY[0]!);
    ui.sprite(lb, Math.round(bx + (bw - lb.w) / 2), Math.round(by + (bh - lb.h) / 2) + pulse);
    this.rematchBtn = { x: bx - 4, y: by - 4, w: bw + 8, h: bh + 10 };
    const mn = this.label('MENU', 1);
    const my = by + bh + 14;
    ui.sprite(mn, Math.round((W - mn.w) / 2), my);
    this.menuBtn = { x: Math.round(W / 2 - 24), y: my - 6, w: 48, h: mn.h + 12 };
    // the credit stays with the game
    const cr = this.txt(CREDIT, { fill: CREAM, shadow: SHADOW }, 'cr');
    if (cr.w <= W) ui.sprite(cr, Math.round((W - cr.w) / 2), H - 10);
  }
}

export const inRect = (r: Rect, x: number, y: number): boolean => x >= r.x && y >= r.y && x < r.x + r.w && y < r.y + r.h;
