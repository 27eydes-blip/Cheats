/**
 * Title screen overlay: the HIVE RUSH logo over the attract-mode flythrough, a pulsing prompt,
 * and the studio credit. The credit line must never be removed.
 */
import { packHex } from '../render/color';
import { BLEND_ADD, BLEND_ALPHA, type DisplayList, type Sprite } from '../render/displaylist';
import { SEGMENTS } from '../world/track';
import { bakeText, textWidth } from './font';

export const CREDIT = 'Gleyde Technologies, LLC · Created by Sam Eyde III';

const HONEY_RAMP = ['#fff6c8', '#ffe27a', '#ffc23a', '#ff9a0a', '#e06a00', '#a84400'].map(packHex);
const INK = packHex('#1a0802');
const SHADOW = packHex('#0a0300');
const CREAM = packHex('#fff2d0');
const DIM = packHex('#e8c48a');

export type MenuId = 'settings' | 'garage' | 'daily' | 'ranks';
const MENU: [MenuId, string][] = [
  ['settings', 'SETTINGS'],
  ['garage', 'GARAGE'],
  ['daily', 'DAILY'],
  ['ranks', 'RANKS'],
];

export class TitleOverlay {
  private logo: Sprite[] = [];
  private logoScale = 0;
  private credit: Sprite[] = [];
  private creditW = 0;
  private play: Sprite | null = null;
  /** drip anchors under the logo: x offset in the sprite and the row the honey leaves from */
  private drips: { x: number; y: number; h: number }[] = [];
  private tagline: Sprite | null = null;
  private zoneBanners: Sprite[] = [];
  private menuLabels: Sprite[] = [];
  private toastSprite: Sprite | null = null;
  private toastT = 9;
  /** hit areas, in frame pixels, refreshed each frame the title is drawn */
  playRect = { x: -99, y: -99, w: 0, h: 0 };
  menu: { id: MenuId; x: number; y: number; w: number; h: number }[] = [];
  private lastZone = -1;
  private bannerT = 99;

  private ensure(W: number, H: number): void {
    const portrait = H >= W;
    // two stacked words in portrait, one line in landscape; as big as fits
    const words = portrait ? ['HIVE', 'RUSH'] : ['HIVE RUSH'];
    let scale = 9;
    while (scale > 2 && words.some((w) => textWidth(w, scale, 1, true) * 1.25 + 8 > W * 0.92)) scale--;
    if (!portrait) scale = Math.min(scale, Math.floor(H / 22));
    if (scale !== this.logoScale || this.creditW !== W) {
      this.logoScale = scale;
      this.logo = words.map((w) =>
        bakeText(w, { big: true, slant: 0.28, scale, spacing: 1, fill: HONEY_RAMP, outline: INK, shadow: SHADOW, shadowOffset: Math.max(2, scale >> 1), highlight: packHex('#fffbe8') }),
      );
      const one = textWidth(CREDIT, 1, 1);
      const lines = one + 4 <= W ? [CREDIT] : CREDIT.split(' · ').map((s, i) => (i === 0 ? s + ' ·' : s));
      this.credit = lines.map((l) => bakeText(l, { fill: CREAM, shadow: SHADOW }));
      this.creditW = W;
      this.play = bakeText('PLAY', { big: true, scale: Math.max(2, Math.round(scale * 0.4)), spacing: 1, fill: [packHex('#ffffff'), packHex('#fff6c8'), packHex('#ffe27a')], outline: INK, shadow: packHex('#7a3000'), shadowOffset: 1 });
      // honey drips hang from the lowest pixels of the bottom word
      const last = this.logo[this.logo.length - 1]!;
      this.drips = [];
      const cols: { x: number; y: number }[] = [];
      for (let x = 2; x < last.w - 2; x++) {
        for (let y = last.h - 1; y > last.h / 2; y--) {
          const c = last.data[y * last.w + x]! >>> 0;
          if (c >>> 24 !== 0 && c !== (INK >>> 0) && c !== (SHADOW >>> 0)) {
            cols.push({ x, y });
            break;
          }
        }
      }
      const want = 7;
      for (let i = 0; i < want && cols.length; i++) {
        const c = cols[Math.floor(((i + 0.5) / want) * cols.length)]!;
        this.drips.push({ x: c.x, y: c.y, h: ((i * 0.618) % 1) });
      }
      this.menuLabels = MENU.map(([, t]) => bakeText(t, { fill: [packHex('#ffffff'), packHex('#fff6c8')], shadow: SHADOW }));
      this.toastSprite = bakeText('COMING SOON', { scale: 2, fill: HONEY_RAMP, outline: INK, shadow: SHADOW });
      this.tagline = bakeText('THE FASTEST BEE IN THE HIVE', { fill: DIM, shadow: SHADOW });
      this.zoneBanners = SEGMENTS.map((z) => bakeText(z.name ?? '', { scale: 2, fill: HONEY_RAMP, outline: INK, shadow: SHADOW }));
    }
  }

  /** Emit the title into `ui`. */
  draw(ui: DisplayList, W: number, H: number, time: number, showTitle: boolean, zone: number, dt: number): void {
    this.ensure(W, H);
    if (showTitle) {
      this.sunbeams(ui, W, H, time);
      const bob = Math.round(Math.sin(time * 1.6) * 1.5);
      let y = Math.round(H * (H >= W ? 0.1 : 0.08)) + bob;
      let lx = 0;
      let ly = 0;
      for (const s of this.logo) {
        lx = Math.round((W - s.w) / 2);
        ly = y;
        ui.sprite(s, lx, y);
        y += s.h - Math.max(1, this.logoScale >> 1);
      }
      this.honeyDrips(ui, lx, ly, time);
      if (this.tagline) {
        const tx = Math.round((W - this.tagline.w) / 2);
        ui.rect(tx - 3, y + 2, this.tagline.w + 6, this.tagline.h + 4, SHADOW, BLEND_ALPHA, 140);
        ui.sprite(this.tagline, tx, y + 4);
      }
      this.playButton(ui, W, H, time);
      this.drawBadge(ui, W);
      this.menuRow(ui, W, H);
      this.toast(ui, W, H, dt);
    } else {
      this.playRect = { x: -99, y: -99, w: 0, h: 0 };
      this.menu = [];
      // zone banner when the flythrough crosses into a new zone
      if (zone !== this.lastZone) {
        if (this.lastZone !== -1) this.bannerT = 0;
        this.lastZone = zone;
      }
      this.bannerT += dt;
      const b = this.zoneBanners[zone];
      if (b && this.bannerT < 2.6) {
        const t = this.bannerT;
        // slam in from above with an overshoot, hold, then slide out
        const inT = Math.min(1, t / 0.28);
        const ease = 1 + 2.2 * Math.pow(inT - 1, 3) + 1.2 * Math.pow(inT - 1, 2);
        const out = t > 2.2 ? (t - 2.2) / 0.4 : 0;
        const y = Math.round(H * 0.2 * ease - 30 * (1 - ease) - out * out * 60);
        ui.sprite(b, Math.round((W - b.w) / 2), y);
      }
    }
    // the credit is always on the title screen
    if (showTitle) {
      let cy = H - 4 - this.credit.length * 7;
      ui.rect(0, cy - 4, W, H - cy + 4, SHADOW, BLEND_ALPHA, 170);
      ui.rect(0, cy - 5, W, 1, SHADOW, BLEND_ALPHA, 90);
      for (const s of this.credit) {
        ui.sprite(s, Math.round((W - s.w) / 2), cy);
        cy += 7;
      }
    }
  }

  /** Sunlight through a crack in the chamber roof: a bright jagged split and beams fanning down. */
  private sunbeams(ui: DisplayList, W: number, H: number, time: number): void {
    const cx = W * 0.74;
    const sway = Math.sin(time * 0.4) * 0.04;
    const xs = [0, 0, 0, 0];
    const ys = [0, 0, 0, 0];
    const sun = packHex('#fff2b0');
    for (let i = 0; i < 4; i++) {
      const a0 = 1.95 + i * 0.16 + sway;
      const spread = 0.05 + (i & 1) * 0.03;
      const len = H * (0.85 + 0.1 * Math.sin(time * 0.7 + i));
      xs[0] = cx - 3 + i * 3;
      ys[0] = 0;
      xs[1] = cx + 3 + i * 3;
      ys[1] = 0;
      xs[2] = xs[1] + Math.cos(a0 - spread) * len;
      ys[2] = Math.sin(a0 - spread) * len;
      xs[3] = xs[0] + Math.cos(a0 + spread) * len;
      ys[3] = Math.sin(a0 + spread) * len;
      const flick = 0.75 + 0.25 * Math.sin(time * 1.3 + i * 2);
      ui.poly(xs, ys, 4, sun, sun, 0, BLEND_ADD, Math.round((i & 1 ? 34 : 52) * flick));
    }
    // the crack itself: a white-hot zigzag along the roof
    let px = cx - 16;
    let py = 1;
    for (let k = 0; k < 8; k++) {
      const nx = px + 4 + (k % 3);
      const ny = 1 + ((k * 7) % 3);
      ui.line(px, py, nx, ny, packHex('#ffffff'));
      ui.line(px, py + 1, nx, ny + 1, packHex('#ffe27a'));
      px = nx;
      py = ny;
    }
    ui.circle(cx, 0, 14, sun, BLEND_ADD, 70);
  }

  /** Honey dripping off the logo: each drop swells, stretches and falls, then the next one forms. */
  private honeyDrips(ui: DisplayList, lx: number, ly: number, time: number): void {
    const sc = Math.max(1, this.logoScale / 4);
    for (const d of this.drips) {
      const p = (time * 0.32 + d.h) % 1;
      const x = lx + d.x;
      const y0 = ly + d.y;
      const grow = p < 0.75 ? p / 0.75 : 1;
      const len = Math.round((3 + grow * 16) * sc);
      const r = Math.max(1.8, (1.4 + grow * 1.6) * sc);
      const fall = p > 0.75 ? (p - 0.75) / 0.25 : 0;
      const stem = Math.round(len * (1 - fall));
      const bulbY = y0 + len + fall * fall * 60 * sc;
      const sw = Math.max(2, Math.round(sc * 1.6));
      if (stem > 0) {
        ui.rect(x - (sw >> 1) - 1, y0, sw + 2, stem + 1, INK);
        ui.rect(x - (sw >> 1), y0, sw, stem, HONEY_RAMP[2]!);
        ui.rect(x - (sw >> 1), y0, 1, stem, HONEY_RAMP[1]!);
      }
      ui.circle(x, bulbY, r + 1, INK);
      ui.circle(x, bulbY, r, HONEY_RAMP[2]!);
      ui.circle(x - r * 0.35, bulbY - r * 0.35, Math.max(0.8, r * 0.35), HONEY_RAMP[0]!);
    }
  }

  private smallCache = new Map<string, Sprite>();
  /** a small cream label (cached) for overlays such as the test flight */
  small(str: string): Sprite {
    let s = this.smallCache.get(str);
    if (!s) {
      s = bakeText(str, { scale: 1, fill: [packHex('#ffffff'), CREAM], outline: INK, shadow: SHADOW });
      if (this.smallCache.size > 40) this.smallCache.clear();
      this.smallCache.set(str, s);
    }
    return s;
  }

  /** Hive Rank and wallet, shown as a chip at the top right of the title. */
  badge = { rank: 1, pollen: 0, missions: 0 };
  private badgeSprites: Sprite[] = [];
  private badgeKey = '';

  private drawBadge(ui: DisplayList, W: number): void {
    const b = this.badge;
    const key = `${b.rank}|${b.pollen}|${b.missions}`;
    if (key !== this.badgeKey) {
      this.badgeKey = key;
      this.badgeSprites = [
        bakeText(`RANK ${b.rank}`, { fill: [packHex('#ffffff'), packHex('#fff6c8')], shadow: SHADOW }),
        bakeText(`${b.pollen}`, { fill: packHex('#ffc21a'), shadow: SHADOW }),
        bakeText(`${b.missions}/3`, { fill: packHex('#a6f58a'), shadow: SHADOW }),
      ];
    }
    const [r, p, m] = this.badgeSprites as [Sprite, Sprite, Sprite];
    const w = r.w + p.w + m.w + 30;
    const x = W - w - 4;
    const y = 4;
    ui.rect(x, y, w, r.h + 4, SHADOW, BLEND_ALPHA, 160);
    ui.sprite(r, x + 3, y + 2);
    ui.circle(x + r.w + 10, y + 2 + r.h / 2, 2.5, packHex('#ffc21a'));
    ui.sprite(p, x + r.w + 15, y + 2);
    ui.rect(x + r.w + p.w + 19, y + 2 + Math.round(r.h / 2) - 1, 3, 3, packHex('#3fd65e'));
    ui.sprite(m, x + r.w + p.w + 25, y + 2);
  }

  /** "Coming soon" for the menus that are not built yet. */
  comingSoon(): void {
    this.toastT = 0;
  }

  private toast(ui: DisplayList, W: number, H: number, dt: number): void {
    this.toastT += dt;
    const s = this.toastSprite;
    if (!s || this.toastT > 1.6) return;
    const t = this.toastT;
    const k = t < 0.2 ? 1 - Math.pow(1 - t / 0.2, 3) : 1;
    const out = t > 1.3 ? (t - 1.3) / 0.3 : 0;
    const y = Math.round(H * 0.6 - k * 8 + out * 10);
    ui.rect(Math.round((W - s.w) / 2) - 6, y - 4, s.w + 12, s.h + 8, SHADOW, BLEND_ALPHA, Math.round(200 * (1 - out)));
    ui.sprite(s, Math.round((W - s.w) / 2), y);
  }

  /** Settings, Garage, Daily, Ranks: a row of small honeycomb pills under PLAY. */
  private menuRow(ui: DisplayList, W: number, H: number): void {
    const n = MENU.length;
    const pad = 4;
    const gap = 3;
    const lh = this.menuLabels[0]?.h ?? 7;
    const need = this.menuLabels.reduce((a, l) => a + l.w + pad * 2, 0) + gap * (n - 1);
    const cols = need <= W - 8 ? n : 2;
    const rows = Math.ceil(n / cols);
    const bw = Math.floor((Math.min(W - 8, cols === n ? Math.max(need, W * 0.86) : W * 0.7) - gap * (cols - 1)) / cols);
    const bh = lh + 8;
    const credTop = H - 4 - this.credit.length * 7 - 5;
    const y0 = Math.min(this.playRect.y + this.playRect.h + 8, credTop - rows * (bh + gap) - 2);
    const x0 = Math.round((W - (bw * cols + gap * (cols - 1))) / 2);
    this.menu = [];
    MENU.forEach(([id], i) => {
      const x = x0 + (i % cols) * (bw + gap);
      const y = y0 + Math.floor(i / cols) * (bh + gap);
      const soon = false;
      ui.rect(x - 1, y - 1, bw + 2, bh + 3, INK);
      ui.rect(x, y + 1, bw, bh, packHex('#5a2400'));
      ui.rect(x, y, bw, bh, soon ? packHex('#7a4a1a') : packHex('#c86400'));
      ui.rect(x + 1, y, bw - 2, 1, soon ? packHex('#a8743a') : packHex('#ffc23a'));
      const l = this.menuLabels[i]!;
      ui.sprite(l, Math.round(x + (bw - l.w) / 2), Math.round(y + (bh - l.h) / 2));
      this.menu.push({ id, x: x - 2, y: y - 2, w: bw + 4, h: bh + 4 });
    });
  }

  /** A chunky honey PLAY button that breathes. */
  private playButton(ui: DisplayList, W: number, H: number, time: number): void {
    const p = this.play;
    if (!p) return;
    const pulse = Math.sin(time * 3.2);
    const bw = p.w + 26;
    const bh = p.h + 10;
    const x = Math.round((W - bw) / 2);
    const y = Math.round(H * 0.79 - bh / 2 + (pulse > 0 ? 0 : 1));
    this.playRect = { x: x - 6, y: Math.round(H * 0.79 - bh / 2) - 4, w: bw + 12, h: bh + 10 };
    ui.circle(W / 2, y + bh / 2, bw * 0.62, packHex('#ffb020'), BLEND_ADD, Math.round(40 + 30 * pulse));
    // ink border, dark base (the button's depth), honey face, light top edge
    ui.rect(x - 1, y - 1, bw + 2, bh + 5, INK);
    ui.rect(x + 1, y - 2, bw - 2, bh + 7, INK);
    ui.rect(x, y + 3, bw, bh + 1, packHex('#a84400'));
    ui.rect(x + 1, y + bh + 3, bw - 2, 1, packHex('#a84400'));
    ui.rect(x, y, bw, bh, HONEY_RAMP[3]!);
    ui.rect(x, y, bw, Math.round(bh * 0.5), HONEY_RAMP[2]!);
    ui.rect(x + 2, y + 1, bw - 4, 1, HONEY_RAMP[0]!);
    // play triangle
    const tx = x + 7;
    const ty = y + bh / 2;
    ui.poly([tx - 1, tx + 7, tx - 1], [ty - 6, ty, ty + 6], 3, INK);
    ui.poly([tx, tx + 5, tx], [ty - 4, ty, ty + 4], 3, packHex('#ffffff'));
    ui.sprite(p, x + 16, Math.round(y + (bh - p.h) / 2));
  }
}
