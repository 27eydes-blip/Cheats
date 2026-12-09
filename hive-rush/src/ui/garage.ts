/**
 * The Garage: Zip turning on a pedestal under a spotlight in the skin's rarity colour, motes
 * rising round him, a carousel of every skin (locked ones dark, with how to unlock them), and
 * EQUIP / BUY / TEST FLIGHT. Equipping or unlocking gets its own moment: a flash, a ring of
 * sparks, Zip spins, rays behind him. Drawn into the UI layer over the dimmed title flythrough.
 */
import { lerpPacked, packHex } from '../render/color';
import { BLEND_ADD, BLEND_ALPHA, type DisplayList, type Sprite } from '../render/displaylist';
import { beeTurn, bee } from '../render/sprites';
import { hash01 } from '../core/rng';
import { priceOf, RARITY_COLOR, SKINS, skinLook, unlockText, type Skin } from '../skins';
import type { Profile } from '../meta/progress';
import { bakeText, type TextStyle } from './font';
import { CREDIT } from './title';
import { brackets, C, hudFrame, panel } from './theme';

const INK = packHex('#02060f');
const SHADOW = packHex('#000000');
const WHITE = packHex('#ffffff');
const CREAM = packHex('#eaf6ff');
const DIM = packHex('#8fb0c8');
const GOLD = packHex('#ffc21a');
const HONEY = [packHex('#fff6c8'), packHex('#ffe27a'), packHex('#ffc23a'), packHex('#ff9a0a')];
const GREEN = [packHex('#eaffd8'), packHex('#a6f58a'), packHex('#3fd65e')];

export type GarageAction = 'back' | 'equip' | 'buy' | 'test' | 'prev' | 'next' | 'select' | null;
interface Btn {
  id: GarageAction;
  x: number;
  y: number;
  w: number;
  h: number;
  arg?: number;
}

const ease = (t: number): number => 1 - Math.pow(1 - Math.max(0, Math.min(1, t)), 3);
const easeBack = (t: number): number => {
  const x = Math.max(0, Math.min(1, t));
  return 1 + 2.7 * Math.pow(x - 1, 3) + 1.7 * Math.pow(x - 1, 2);
};

export class Garage {
  open = false;
  /** carousel index (the skin being looked at) */
  sel = 0;
  /** eased carousel position (slides between skins) */
  private pos = 0;
  private t = 0;
  /** time of the last equip / unlock moment */
  private wowT = 9;
  private wowText = '';
  private openT = 0;
  private btns: Btn[] = [];
  private cache = new Map<string, Sprite>();
  /** "not enough pollen" shake */
  private nopeT = 9;

  show(p: Profile): void {
    this.open = true;
    this.openT = 0;
    this.wowT = 9;
    this.sel = Math.max(0, SKINS.findIndex((s) => s.id === p.equipped));
    this.pos = this.sel;
  }

  hide(): void {
    this.open = false;
  }

  get skin(): Skin {
    return SKINS[this.sel]!;
  }

  /** the celebration after equipping or unlocking */
  wow(text: string): void {
    this.wowT = 0;
    this.wowText = text;
  }

  nope(): void {
    this.nopeT = 0;
  }

  /** Which button is under (x, y). */
  hit(x: number, y: number): { id: GarageAction; arg?: number } {
    for (const b of this.btns) if (x >= b.x && y >= b.y && x < b.x + b.w && y < b.y + b.h) return { id: b.id, arg: b.arg };
    return { id: null };
  }

  private txt(str: string, style: TextStyle, key: string): Sprite {
    const k = `${str}|${key}|${style.scale ?? 1}`;
    let s = this.cache.get(k);
    if (!s) {
      s = bakeText(str, style);
      if (this.cache.size > 200) this.cache.clear();
      this.cache.set(k, s);
    }
    return s;
  }

  private label(str: string, scale: number, fill: number | number[], key: string): Sprite {
    return this.txt(str, { scale, fill, outline: INK, shadow: SHADOW, shadowOffset: Math.max(1, scale >> 1) }, key);
  }

  draw(ui: DisplayList, W: number, H: number, dt: number, p: Profile, safeTop = 0, safeBottom = 0): void {
    this.t += dt;
    this.openT += dt;
    this.wowT += dt;
    this.nopeT += dt;
    this.pos += (this.sel - this.pos) * (1 - Math.exp(-dt / 0.09));
    if (Math.abs(this.sel - this.pos) < 0.002) this.pos = this.sel;
    const s = this.skin;
    const owned = p.owned.includes(s.id);
    const rc = packHex(RARITY_COLOR[s.rarity]);
    const inK = ease(this.openT / 0.35);
    this.btns = [];

    // the showroom: dark, with a rarity-tinted floor glow
    ui.rect(0, 0, W, H, C.void, BLEND_ALPHA, Math.round(225 * inK));
    if (inK > 0.5) hudFrame(ui, W, H, this.t);
    const cx = Math.round(W / 2);
    const zy = Math.round(H * 0.36);
    const zs = Math.round(Math.min(W * 0.5, H * 0.24));
    const pedY = zy + Math.round(zs * 0.62);
    // spotlight: a cone from above in the rarity colour, gently breathing
    const br = 0.85 + 0.15 * Math.sin(this.t * 1.7);
    const xs = [cx - 6, cx + 6, cx + zs * 0.95, cx - zs * 0.95];
    const ys = [0, 0, pedY, pedY];
    ui.poly(xs, ys, 4, rc, rc, 0, BLEND_ADD, Math.round(34 * br * inK));
    const xs2 = [cx - 3, cx + 3, cx + zs * 0.55, cx - zs * 0.55];
    ui.poly(xs2, ys, 4, WHITE, WHITE, 0, BLEND_ADD, Math.round(18 * br * inK));
    ui.circle(cx, pedY, zs * 1.1, rc, BLEND_ADD, Math.round(26 * inK));
    // rays behind Zip during the equip/unlock moment
    if (this.wowT < 1.6) {
      const f = this.wowT < 0.2 ? this.wowT / 0.2 : Math.max(0, 1 - (this.wowT - 0.2) / 1.4);
      for (let i = 0; i < 14; i++) {
        const a = (i / 14) * Math.PI * 2 + this.t * 0.6;
        const rx = [cx, cx + Math.cos(a - 0.08) * W, cx + Math.cos(a + 0.08) * W];
        const ry = [zy, zy + Math.sin(a - 0.08) * W, zy + Math.sin(a + 0.08) * W];
        ui.poly(rx, ry, 3, rc, rc, 0, BLEND_ADD, Math.round(70 * f));
      }
      ui.circle(cx, zy, zs * (0.6 + this.wowT * 1.6), WHITE, BLEND_ADD, Math.round(120 * f));
    }
    // the pedestal: a honeycomb drum with a lit rim in the rarity colour
    const pw = Math.round(zs * 0.78);
    const ph = Math.max(4, Math.round(pw * 0.26));
    ui.circle(cx, pedY + ph + 6, pw * 1.05, SHADOW, BLEND_ALPHA, 160);
    ui.rect(cx - pw, pedY, pw * 2, ph + 6, C.glass2);
    ui.rect(cx - pw, pedY + ph + 2, pw * 2, 4, INK);
    for (let i = -3; i <= 3; i++) ui.rect(cx + Math.round((i * pw) / 3.5), pedY + 2, 1, ph + 2, C.edgeDim);
    ui.rect(cx - pw, pedY - 2, pw * 2, 3, rc);
    ui.rect(cx - pw + 2, pedY - 2, pw * 2 - 4, 1, lerpPacked(rc, WHITE, 0.6));
    ui.circle(cx, pedY - 1, pw * 0.9, rc, BLEND_ADD, 40);
    // motes rising through the light, in the rarity colour (fixed seeds: no popping)
    for (let i = 0; i < 18; i++) {
      const life = 2.4 + hash01(i, 3, 11) * 1.6;
      const ph0 = hash01(i, 5, 11) * life;
      const k = ((this.t + ph0) % life) / life;
      const mx = cx + (hash01(i, 7, 11) - 0.5) * pw * 2 + Math.sin(this.t * 1.3 + i) * 3;
      const my = pedY - k * zs * 1.6;
      const a = Math.round(200 * Math.sin(Math.PI * k) * inK);
      ui.rect(Math.round(mx), Math.round(my), 1, 2, i % 3 ? rc : WHITE, BLEND_ADD, a);
    }
    // Zip turning: a slow turntable spin, faster for a beat after equipping; the skin's idle on top
    const spin = this.wowT < 1.2 ? (1 - ease(this.wowT / 1.2)) * Math.PI * 4 : 0;
    const ang = this.t * 0.9 + spin;
    let bob = Math.sin(this.t * 2.2) * 2;
    let sx = 0;
    const idle = s.idle.style;
    if (idle === 'bounce') bob = -Math.abs(Math.sin(this.t * 3.4)) * 5;
    else if (idle === 'hover') sx = Math.sin(this.t * 7) * 1.2;
    else if (idle === 'float') bob = Math.sin(this.t * 1.2) * 4 - 2;
    else if (idle === 'regal') bob = Math.sin(this.t * 1.4) * 1.5;
    const spr = beeTurn((v) => skinLook(s, v), zs, Math.floor(this.t * 24) & 3, idle === 'spin' ? ang * 1.6 : ang, this.t);
    const zx = Math.round(cx - spr.w / 2 + sx);
    const zyy = Math.round(zy - spr.h / 2 + bob - (1 - easeBack(this.openT / 0.5)) * 30);
    if (s.palette.glow) ui.circle(cx, zy, zs * (0.55 + 0.05 * Math.sin(this.t * 3)), packHex(s.palette.glow), BLEND_ADD, idle === 'pulse' ? Math.round(40 + 30 * Math.sin(this.t * 4)) : 36);
    if (idle === 'smolder') {
      for (let i = 0; i < 6; i++) {
        const k = ((this.t * 0.6 + i / 6) % 1);
        ui.circle(cx + Math.sin(i * 2.1 + this.t) * zs * 0.3, zy - zs * 0.3 - k * zs * 0.7, 2 + k * 4, packHex('#3a2a2a'), BLEND_ALPHA, Math.round(90 * Math.sin(Math.PI * k)));
      }
    }
    ui.sprite(spr, zx, zyy);
    // locked: a silhouette veil over him, and a padlock on the pedestal
    if (!owned) this.lock(ui, cx, pedY + Math.round(ph / 2) + 1);

    // header
    let y = 6 + safeTop;
    const head = this.label('GARAGE', 2, HONEY, 'h');
    ui.sprite(head, 8, y);
    const wal = this.label(`${p.pollen}`, 1, GOLD, 'w');
    const wx = W - 8 - wal.w;
    const nope = this.nopeT < 0.4 ? Math.round(Math.sin(this.nopeT * 60) * 3 * (1 - this.nopeT / 0.4)) : 0;
    panel(ui, wx - 12 + nope, y, wal.w + 16, wal.h + 6, C.edge, 190, 2);
    ui.circle(wx - 6 + nope, y + 3 + wal.h / 2, 3, GOLD);
    ui.circle(wx - 7 + nope, y + 2 + wal.h / 2, 1, WHITE);
    ui.sprite(wal, wx + nope, y + 3);
    // BACK (top left under the title) as a pill
    const bk = this.label('< BACK', 1, CREAM, 'b');
    const by = y + head.h + 4;
    panel(ui, 6, by - 3, bk.w + 8, bk.h + 6, C.edge, 190, 2);
    ui.sprite(bk, 10, by);
    this.btns.push({ id: 'back', x: 0, y: by - 8, w: bk.w + 24, h: bk.h + 16 });

    // name, rarity tag, blurb
    y = pedY + ph + 14;
    const nm = this.label(s.name, 3, [WHITE, ...[rc, lerpPacked(rc, INK, 0.25)]], `n${s.rarity}`);
    ui.sprite(nm, Math.round((W - nm.w) / 2), y);
    y += nm.h + 3;
    const tag = this.label(s.rarity.toUpperCase(), 1, WHITE, 'r');
    const tw = tag.w + 10;
    ui.rect(Math.round((W - tw) / 2), y - 1, tw, tag.h + 3, rc);
    ui.rect(Math.round((W - tw) / 2), y - 1, tw, 1, lerpPacked(rc, WHITE, 0.5));
    ui.sprite(tag, Math.round((W - tag.w) / 2), y);
    y += tag.h + 6;
    const bl = this.txt(s.blurb, { fill: DIM, shadow: SHADOW }, 'bl');
    if (bl.w <= W - 8) ui.sprite(bl, Math.round((W - bl.w) / 2), y);
    else {
      // two lines
      const words = s.blurb.split(' ');
      const half = Math.ceil(words.length / 2);
      const a = this.txt(words.slice(0, half).join(' '), { fill: DIM, shadow: SHADOW }, 'bl');
      const b = this.txt(words.slice(half).join(' '), { fill: DIM, shadow: SHADOW }, 'bl');
      ui.sprite(a, Math.round((W - a.w) / 2), y);
      y += a.h + 1;
      ui.sprite(b, Math.round((W - b.w) / 2), y);
    }
    y += bl.h + 8;

    // carousel: every skin as a small bee, sliding; arrows either side
    const cw = Math.max(20, Math.round(W * 0.15));
    const cy = y + Math.round(cw / 2);
    for (let i = 0; i < SKINS.length; i++) {
      const d = i - this.pos;
      if (Math.abs(d) > 3.2) continue;
      const k = SKINS[i]!;
      const x = cx + d * (cw + 4);
      const big = i === this.sel ? 1 : 0.8;
      const sp = bee(skinLook(k, 'face'), Math.round(cw * big), 1, 'smile');
      const al = Math.round(255 * Math.max(0, 1 - Math.max(0, Math.abs(d) - 2.2)));
      const kc = packHex(RARITY_COLOR[k.rarity]);
      ui.rect(Math.round(x - cw / 2), cy - Math.round(cw / 2) - 2, cw, cw + 4, i === this.sel ? kc : SHADOW, BLEND_ALPHA, i === this.sel ? 90 : Math.round(al * 0.5));
      ui.rect(Math.round(x - cw / 2), cy + Math.round(cw / 2) + 1, cw, 2, kc, BLEND_ALPHA, al);
      if (al > 128) ui.sprite(sp, Math.round(x - sp.w / 2), Math.round(cy - sp.h / 2));
      if (!p.owned.includes(k.id) && al > 128) {
        ui.rect(Math.round(x - cw / 2), cy - Math.round(cw / 2) - 2, cw, cw + 4, SHADOW, BLEND_ALPHA, 120);
        this.lock(ui, Math.round(x + cw / 2 - 5), cy + Math.round(cw / 2) - 6, 0.7);
      }
      if (p.equipped === k.id && al > 128) ui.circle(Math.round(x - cw / 2 + 4), cy - Math.round(cw / 2) + 2, 2.5, GREEN[2]!);
      this.btns.push({ id: 'select', x: Math.round(x - cw / 2), y: cy - Math.round(cw / 2) - 4, w: cw, h: cw + 8, arg: i });
    }
    const la = this.label('<', 2, CREAM, 'a');
    const ra = this.label('>', 2, CREAM, 'a');
    ui.sprite(la, 3, cy - Math.round(la.h / 2));
    ui.sprite(ra, W - 3 - ra.w, cy - Math.round(ra.h / 2));
    this.btns.unshift({ id: 'prev', x: 0, y: cy - cw, w: 22, h: cw * 2 }, { id: 'next', x: W - 22, y: cy - cw, w: 22, h: cw * 2 });
    y = cy + Math.round(cw / 2) + 10;

    // how to get it (locked) or the action buttons
    const bw = Math.round(W * 0.42);
    const bh = 18;
    const gap = 6;
    const bx0 = Math.round((W - bw * 2 - gap) / 2);
    const yb = Math.min(y + 12, H - safeBottom - bh - 22);
    if (!owned) {
      const how = this.label(unlockText(s), 1, CREAM, 'u');
      ui.sprite(how, Math.round((W - how.w) / 2), yb - how.h - 4);
    }
    const price = priceOf(s);
    let main: { text: string; fill: number[]; face: number; id: GarageAction };
    if (owned) main = p.equipped === s.id ? { text: 'EQUIPPED', fill: GREEN, face: C.ok, id: null } : { text: 'EQUIP', fill: [WHITE, ...HONEY], face: C.honey, id: 'equip' };
    else if (price > 0) main = { text: `BUY ${price}`, fill: [WHITE, ...HONEY], face: p.pollen >= price ? C.honey : C.muted, id: 'buy' };
    else main = { text: 'LOCKED', fill: [CREAM, DIM], face: C.muted, id: null };
    this.button(ui, bx0, yb, bw, bh, main.text, main.fill, main.face, main.id);
    this.button(ui, bx0 + bw + gap, yb, bw, bh, 'TEST FLIGHT', [WHITE, CREAM], C.edge, 'test');

    // the credit stays on every menu screen
    const cr = this.txt(CREDIT, { fill: CREAM, shadow: SHADOW }, 'cr');
    if (cr.w <= W) ui.sprite(cr, Math.round((W - cr.w) / 2), H - 9 - safeBottom);
    // the equip/unlock banner
    if (this.wowT < 1.8 && this.wowText) {
      const k = easeBack(this.wowT / 0.3);
      const out = this.wowT > 1.4 ? (this.wowT - 1.4) / 0.4 : 0;
      const b = this.label(this.wowText, 2, [WHITE, ...HONEY], 'wow');
      const wy = Math.round(zy - zs * 0.9 - (1 - k) * 16);
      if (out < 1) {
        panel(ui, Math.round((W - b.w) / 2) - 7, wy - 4, b.w + 14, b.h + 8, C.edge, Math.round(200 * (1 - out)), 2);
        ui.sprite(b, Math.round((W - b.w) / 2), wy);
      }
      // a ring of sparks from the pedestal
      const r = zs * (0.3 + ease(this.wowT / 0.8) * 1.2);
      for (let i = 0; i < 24; i++) {
        const a = (i / 24) * Math.PI * 2;
        ui.rect(Math.round(cx + Math.cos(a) * r), Math.round(zy + Math.sin(a) * r * 0.7), 2, 2, i & 1 ? WHITE : rc, BLEND_ADD, Math.round(230 * Math.max(0, 1 - this.wowT / 0.9)));
      }
    }
  }

  private button(ui: DisplayList, x: number, y: number, w: number, h: number, text: string, fill: number[], face: number, id: GarageAction): void {
    ui.rect(x, y, w, h, lerpPacked(face, INK, 0.55), BLEND_ALPHA, 235);
    ui.rect(x, y, w, Math.round(h / 2), lerpPacked(face, INK, 0.35), BLEND_ALPHA, 235);
    ui.rect(x, y, w, 1, lerpPacked(face, WHITE, 0.5));
    ui.rect(x, y + h - 1, w, 1, face);
    ui.rect(x, y, 1, h, face);
    ui.rect(x + w - 1, y, 1, h, face);
    brackets(ui, x - 2, y - 2, w + 4, h + 4, lerpPacked(face, WHITE, 0.4), 3);
    const l = this.label(text, 1, fill, `bt${text}`);
    ui.sprite(l, Math.round(x + (w - l.w) / 2), Math.round(y + (h - l.h) / 2));
    if (id) this.btns.push({ id, x: x - 3, y: y - 4, w: w + 6, h: h + 10 });
  }

  private lock(ui: DisplayList, x: number, y: number, s = 1): void {
    const w = Math.round(9 * s);
    const h = Math.round(7 * s);
    const sh = Math.round(4 * s);
    ui.rect(x - (w >> 1) + 1, y - sh - 1, w - 2, sh + 2, INK);
    ui.rect(x - (w >> 1) + 2, y - sh, w - 4, sh, packHex('#c8c8d8'));
    ui.rect(x - (w >> 1) + 3, y - sh + 1, w - 6, sh, INK);
    ui.rect(x - (w >> 1) - 1, y - 1, w + 2, h + 2, INK);
    ui.rect(x - (w >> 1), y, w, h, GOLD);
    ui.rect(x - (w >> 1), y, w, 1, packHex('#fff6c8'));
    ui.rect(x, y + 2, 1, Math.max(1, h - 4), INK);
  }
}
