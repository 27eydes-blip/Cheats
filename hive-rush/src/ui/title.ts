/**
 * Title screen overlay: the HIVE RUSH logo over the attract-mode flythrough, a pulsing prompt,
 * and the studio credit. The credit line must never be removed.
 */
import { packHex } from '../render/color';
import { BLEND_ALPHA, type DisplayList, type Sprite } from '../render/displaylist';
import { SEGMENTS } from '../world/track';
import { bakeText, textWidth } from './font';

export const CREDIT = 'Gleyde Technologies, LLC · Created by Sam Eyde III';

const HONEY_RAMP = ['#fff6c8', '#ffe27a', '#ffc23a', '#ff9a0a', '#e06a00', '#a84400'].map(packHex);
const INK = packHex('#1a0802');
const SHADOW = packHex('#0a0300');
const CREAM = packHex('#fff2d0');
const DIM = packHex('#e8c48a');

export class TitleOverlay {
  private logo: Sprite[] = [];
  private logoScale = 0;
  private credit: Sprite[] = [];
  private creditW = 0;
  private prompt: Sprite | null = null;
  private tagline: Sprite | null = null;
  private zoneBanners: Sprite[] = [];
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
      this.prompt = bakeText('TAP TO FLY', { scale: 1, fill: CREAM, outline: INK });
      this.tagline = bakeText('THE FASTEST BEE IN THE HIVE', { fill: DIM, shadow: SHADOW });
      this.zoneBanners = SEGMENTS.map((z) => bakeText(z.name ?? '', { scale: 2, fill: HONEY_RAMP, outline: INK, shadow: SHADOW }));
    }
  }

  /** Emit the title into `ui`. */
  draw(ui: DisplayList, W: number, H: number, time: number, showTitle: boolean, zone: number, dt: number): void {
    this.ensure(W, H);
    if (showTitle) {
      const bob = Math.round(Math.sin(time * 1.6) * 1.5);
      let y = Math.round(H * (H >= W ? 0.13 : 0.1)) + bob;
      for (const s of this.logo) {
        ui.sprite(s, Math.round((W - s.w) / 2), y);
        y += s.h - Math.max(1, this.logoScale >> 1);
      }
      if (this.tagline) {
        const tx = Math.round((W - this.tagline.w) / 2);
        ui.rect(tx - 3, y + 2, this.tagline.w + 6, this.tagline.h + 4, SHADOW, BLEND_ALPHA, 140);
        ui.sprite(this.tagline, tx, y + 4);
      }
      const blink = Math.sin(time * 3.2) > -0.35;
      if (this.prompt && blink) ui.sprite(this.prompt, Math.round((W - this.prompt.w) / 2), Math.round(H * 0.74));
    } else {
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
}
