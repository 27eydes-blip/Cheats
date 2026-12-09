/**
 * Title screen overlay (HIVE OS look): the chrome HIVE RUSH logo over the attract-mode
 * flythrough, calmed by soft fades, a HUD frame and a scan line. The layout is built from the
 * bottom up (credit, menu row, PLAY) and the top down (status chip, logo, tagline), so nothing
 * ever overlaps: the logo shrinks to fit the space left. The credit line must never be removed.
 */
import { packHex } from '../render/color';
import { BLEND_ADD, BLEND_ALPHA, type DisplayList, type Sprite } from '../render/displaylist';
import { SEGMENTS } from '../world/track';
import { bakeText, textWidth } from './font';
import { actionButton, C, CHROME, fade, hudFrame, ICE, panel } from './theme';

export const CREDIT = 'Gleyde Technologies, LLC · Created by Sam Eyde III';

const INK = packHex('#02060f');
const SHADOW = packHex('#000000');

export type MenuId = 'settings' | 'garage' | 'daily' | 'ranks';
const MENU: [MenuId, string][] = [
  ['settings', 'SETTINGS'],
  ['garage', 'GARAGE'],
  ['daily', 'DAILY'],
  ['ranks', 'RANKS'],
];

export class TitleOverlay {
  private logos = new Map<number, Sprite[]>();
  private credit: Sprite[] = [];
  private creditW = 0;
  private play: Sprite | null = null;
  private tagline: Sprite | null = null;
  private zoneBanners: Sprite[] = [];
  private menuLabels: Sprite[] = [];
  private toastSprite: Sprite | null = null;
  private toastT = 9;
  private portrait = true;
  /** hit areas, in frame pixels, refreshed each frame the title is drawn */
  playRect = { x: -99, y: -99, w: 0, h: 0 };
  menu: { id: MenuId; x: number; y: number; w: number; h: number }[] = [];
  private lastZone = -1;
  private bannerT = 99;

  private ensure(W: number, H: number): void {
    const portrait = H >= W;
    if (this.creditW === W && this.portrait === portrait && this.play) return;
    this.portrait = portrait;
    this.logos.clear();
    const one = textWidth(CREDIT, 1, 1);
    const lines = one + 4 <= W ? [CREDIT] : CREDIT.split(' · ').map((s, i) => (i === 0 ? s + ' ·' : s));
    this.credit = lines.map((l) => bakeText(l, { fill: C.text, shadow: SHADOW }));
    this.creditW = W;
    const ps = W >= 260 ? 3 : 2;
    this.play = bakeText('PLAY', { big: true, scale: ps, spacing: 1, fill: INK });
    this.menuLabels = MENU.map(([, t]) => bakeText(t, { fill: C.text, shadow: SHADOW }));
    this.toastSprite = bakeText('COMING SOON', { scale: 2, fill: ICE, outline: INK, shadow: SHADOW });
    this.tagline = bakeText('THE FASTEST BEE IN THE HIVE', { fill: C.edge, shadow: SHADOW });
    this.zoneBanners = SEGMENTS.map((z) => bakeText(z.name ?? '', { scale: 2, fill: ICE, outline: INK, shadow: SHADOW }));
  }

  /** the logo at a scale: two stacked words in portrait, one line in landscape (cached) */
  private logo(scale: number): Sprite[] {
    let l = this.logos.get(scale);
    if (!l) {
      const words = this.portrait ? ['HIVE', 'RUSH'] : ['HIVE RUSH'];
      l = words.map((w) => bakeText(w, { big: true, slant: 0.22, scale, spacing: 1, fill: CHROME, outline: INK, shadow: packHex('#0b2a4a'), shadowOffset: Math.max(2, scale >> 1), highlight: C.white }));
      this.logos.set(scale, l);
    }
    return l;
  }

  /** Emit the title into `ui`. */
  draw(ui: DisplayList, W: number, H: number, time: number, showTitle: boolean, zone: number, dt: number): void {
    this.ensure(W, H);
    if (showTitle) {
      // calm the flythrough: darker top and bottom where the interface sits, a frame, a scan line
      fade(ui, W, 0, H * 0.5, 170, 40);
      fade(ui, W, H * 0.55, H, 30, 215);
      hudFrame(ui, W, H, time);
      // bottom up: credit, menu row, PLAY
      const credTop = H - 4 - this.credit.length * 7 - 4;
      const menuBottom = credTop - 5;
      const menuTop = this.menuRow(ui, W, menuBottom);
      const playBottom = menuTop - 7;
      const playTop = this.playButton(ui, W, playBottom, time);
      // top down: status chip, logo, tagline, in the space that is left
      const top = this.drawBadge(ui, W) + 6;
      this.drawLogo(ui, W, top, playTop - 10, time);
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
        const inT = Math.min(1, t / 0.28);
        const ease = 1 + 2.2 * Math.pow(inT - 1, 3) + 1.2 * Math.pow(inT - 1, 2);
        const out = t > 2.2 ? (t - 2.2) / 0.4 : 0;
        const y = Math.round(H * 0.2 * ease - 30 * (1 - ease) - out * out * 60);
        const x = Math.round((W - b.w) / 2);
        panel(ui, x - 6, y - 4, b.w + 12, b.h + 8, C.edge, 170);
        ui.sprite(b, x, y);
      }
    }
    // the credit is always on the title screen
    if (showTitle) {
      let cy = H - 4 - this.credit.length * 7;
      ui.rect(Math.round(W * 0.2), cy - 5, Math.round(W * 0.6), 1, C.edgeDim);
      for (const s of this.credit) {
        ui.sprite(s, Math.round((W - s.w) / 2), cy);
        cy += 7;
      }
    }
  }

  /** The logo, as big as fits between `top` and `bottom`, with the tagline under it. */
  private drawLogo(ui: DisplayList, W: number, top: number, bottom: number, time: number): void {
    const tag = this.tagline!;
    const room = bottom - top;
    let scale = 9;
    let parts = this.logo(scale);
    const height = (p: Sprite[]): number => p.reduce((a, s) => a + s.h - Math.max(1, scale >> 1), 0) + tag.h + 12;
    while (scale > 2 && (parts.some((s) => s.w > W * 0.94) || height(parts) > room)) parts = this.logo(--scale);
    const bob = Math.round(Math.sin(time * 1.6) * 1);
    let y = Math.round(top + Math.max(0, (room - height(parts)) * 0.35)) + bob;
    const y0 = y;
    let maxW = 0;
    for (const s of parts) {
      ui.sprite(s, Math.round((W - s.w) / 2), y);
      y += s.h - Math.max(1, scale >> 1);
      maxW = Math.max(maxW, s.w);
    }
    // a glint sweeps across the chrome every few seconds
    const lx = Math.round((W - maxW) / 2);
    const sweep = ((time * 0.45) % 1.6) / 1.2;
    if (sweep < 1) {
      ui.clip(lx, y0, lx + maxW, y);
      const gx = lx - 20 + sweep * (maxW + 40);
      ui.poly([gx, gx + 7, gx - 7 + 22, gx - 22 + 7], [y0, y0, y, y], 4, C.white, C.white, 0, BLEND_ADD, 70);
      ui.unclip();
    }
    // tagline: a thin cyan rule either side
    const tx = Math.round((W - tag.w) / 2);
    const ty = y + 5;
    ui.rect(tx - 4, ty - 3, tag.w + 8, tag.h + 6, C.void, BLEND_ALPHA, 185);
    ui.sprite(tag, tx, ty);
    const ry = ty + (tag.h >> 1);
    const rw = Math.min(28, Math.round((W - tag.w) / 2) - 14);
    if (rw > 4) {
      ui.rect(tx - rw - 8, ry, rw, 1, C.edge, BLEND_ALPHA, 160);
      ui.rect(tx + tag.w + 8, ry, rw, 1, C.edge, BLEND_ALPHA, 160);
      ui.rect(tx - 8, ry - 1, 2, 3, C.edge);
      ui.rect(tx + tag.w + 6, ry - 1, 2, 3, C.edge);
    }
  }

  private smallCache = new Map<string, Sprite>();
  /** a small label (cached) for overlays such as the test flight */
  small(str: string): Sprite {
    let s = this.smallCache.get(str);
    if (!s) {
      s = bakeText(str, { scale: 1, fill: [packHex('#ffffff'), C.text], outline: INK, shadow: SHADOW });
      if (this.smallCache.size > 40) this.smallCache.clear();
      this.smallCache.set(str, s);
    }
    return s;
  }

  /** Hive Rank and wallet, shown as a status chip at the top right of the title. */
  badge = { rank: 1, pollen: 0, missions: 0 };
  private badgeSprites: Sprite[] = [];
  private badgeKey = '';

  /** draws the chip; returns its bottom edge */
  private drawBadge(ui: DisplayList, W: number): number {
    const b = this.badge;
    const key = `${b.rank}|${b.pollen}|${b.missions}`;
    if (key !== this.badgeKey) {
      this.badgeKey = key;
      this.badgeSprites = [
        bakeText(`RANK ${b.rank}`, { fill: C.text, shadow: SHADOW }),
        bakeText(`${b.pollen}`, { fill: C.honeyHi, shadow: SHADOW }),
        bakeText(`${b.missions}/3`, { fill: C.ok, shadow: SHADOW }),
      ];
    }
    const [r, p, m] = this.badgeSprites as [Sprite, Sprite, Sprite];
    const w = r.w + p.w + m.w + 34;
    const x = W - w - 6;
    const y = 6;
    const h = r.h + 6;
    panel(ui, x, y, w, h, C.edge, 190, 2);
    ui.sprite(r, x + 4, y + 3);
    ui.rect(x + r.w + 8, y + 2, 1, h - 4, C.edgeDim);
    ui.circle(x + r.w + 13, y + 3 + r.h / 2, 2, C.honey);
    ui.sprite(p, x + r.w + 17, y + 3);
    ui.rect(x + r.w + p.w + 21, y + 2, 1, h - 4, C.edgeDim);
    ui.rect(x + r.w + p.w + 24, y + 2 + Math.round(r.h / 2), 3, 3, C.ok);
    ui.sprite(m, x + r.w + p.w + 29, y + 3);
    return y + h;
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
    const y = Math.round(H * 0.5 - k * 8 + out * 10);
    panel(ui, Math.round((W - s.w) / 2) - 8, y - 5, s.w + 16, s.h + 10, C.edge, Math.round(220 * (1 - out)));
    ui.sprite(s, Math.round((W - s.w) / 2), y);
  }

  /** Settings, Garage, Daily, Ranks: glass tiles ending at `bottom`; returns their top edge. */
  private menuRow(ui: DisplayList, W: number, bottom: number): number {
    const n = MENU.length;
    const pad = 5;
    const gap = 4;
    const lh = this.menuLabels[0]?.h ?? 7;
    const need = this.menuLabels.reduce((a, l) => a + l.w + pad * 2, 0) + gap * (n - 1);
    const cols = need <= W - 12 ? n : 2;
    const rows = Math.ceil(n / cols);
    const bw = Math.floor((Math.min(W - 12, cols === n ? Math.max(need, W * 0.88) : W * 0.74) - gap * (cols - 1)) / cols);
    const bh = lh + 10;
    const y0 = bottom - rows * bh - (rows - 1) * gap;
    const x0 = Math.round((W - (bw * cols + gap * (cols - 1))) / 2);
    this.menu = [];
    MENU.forEach(([id], i) => {
      const x = x0 + (i % cols) * (bw + gap);
      const y = y0 + Math.floor(i / cols) * (bh + gap);
      panel(ui, x, y, bw, bh, C.edge, 200, 2);
      const l = this.menuLabels[i]!;
      ui.sprite(l, Math.round(x + (bw - l.w) / 2), Math.round(y + (bh - l.h) / 2));
      this.menu.push({ id, x: x - 1, y: y - 1, w: bw + 2, h: bh + 2 });
    });
    return y0;
  }

  /** The main action: a solid honey bar with clipped corners, brackets and a breathing glow. */
  private playButton(ui: DisplayList, W: number, bottom: number, time: number): number {
    const p = this.play!;
    const pulse = 0.5 + 0.5 * Math.sin(time * 3.2);
    const bw = Math.min(W - 24, Math.max(p.w + 48, Math.round(Math.min(W * 0.62, p.w * 2.6))));
    const bh = p.h + 12;
    const x = Math.round((W - bw) / 2);
    const y = bottom - bh;
    this.playRect = { x: x - 4, y: y - 4, w: bw + 8, h: bh + 8 };
    actionButton(ui, x, y, bw, bh, pulse);
    // play triangle and the label
    const tw = 6;
    const total = tw + 6 + p.w;
    const tx = Math.round(x + (bw - total) / 2);
    const ty = Math.round(y + bh / 2);
    ui.poly([tx, tx + tw, tx], [ty - 5, ty, ty + 5], 3, INK);
    ui.sprite(p, tx + tw + 6, Math.round(y + (bh - p.h) / 2));
    const o = 3 + Math.round(pulse * 2);
    return y - o;
  }
}
