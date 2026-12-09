/**
 * Round 42: HD text. The HUD, title and garage lay their text out in raster pixels with the
 * 3x5 bitmap font (font.ts), which the CPU raster then blitted: chunky letters scaled 3-6x.
 * On the smooth presentation (res.out > 1) every text sprite is handed here instead. It is
 * redrawn once with a real, heavy font into a canvas at the canvas's own resolution, fitted
 * to exactly the same glyph box, and shown as a GPU image over the HUD layer. Layout, timing
 * and the CPU raster are unchanged; only the letters get sharp.
 */
import Phaser from 'phaser';
import { packedToCss } from './color';
import type { Sprite } from './displaylist';

const FAMILY = `"Helvetica Neue", "Arial Black", "Segoe UI", Roboto, Arial, system-ui, sans-serif`;
/** raster px of margin round each sprite: heavy fonts overhang the bitmap glyph box */
const M = 2;
/** textures kept; least recently used ones beyond this are dropped */
const KEEP = 320;

let capRatio = 0;
function capHeight(ctx: CanvasRenderingContext2D): number {
  if (!capRatio) {
    ctx.font = `900 100px ${FAMILY}`;
    const m = ctx.measureText('H');
    capRatio = m.actualBoundingBoxAscent > 10 ? m.actualBoundingBoxAscent / 100 : 0.72;
  }
  return capRatio;
}

interface Entry {
  key: string;
  used: number;
}

export class HdTextLayer {
  private readonly cache = new Map<Sprite, Entry>();
  private readonly pool: Phaser.GameObjects.Image[] = [];
  private n = 0;
  private frame = 0;
  private seq = 0;
  private k = 1;
  /** text sprites drawn by the GPU last frame (debug / tests) */
  count = 0;

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly depth = 1.5,
  ) {}

  /** canvas px per raster px; a change re-renders every text at the new size */
  setScale(k: number): void {
    if (k === this.k) return;
    this.k = k;
    this.clear();
  }

  begin(): void {
    this.frame++;
    this.n = 0;
  }

  /** the HdSink: show text sprite `s` with its top-left at raster (x, y) */
  readonly add = (s: Sprite, x: number, y: number): void => {
    const key = this.texture(s);
    let img = this.pool[this.n];
    if (!img) {
      img = this.scene.add.image(0, 0, key).setOrigin(0, 0).setDepth(this.depth);
      this.pool.push(img);
    } else if (img.texture.key !== key) {
      img.setTexture(key);
    }
    img.setPosition(Math.round(x) - M, Math.round(y) - M).setDisplaySize(s.w + M * 2, s.h + M * 2).setVisible(true);
    this.n++;
  };

  end(): void {
    for (let i = this.n; i < this.pool.length; i++) {
      const img = this.pool[i]!;
      if (img.visible) img.setVisible(false);
    }
    this.count = this.n;
    if (this.cache.size > KEEP) this.evict();
  }

  /** hide everything (the layer is off this frame) */
  hideAll(): void {
    this.begin();
    this.end();
  }

  clear(): void {
    for (const img of this.pool) img.destroy();
    this.pool.length = 0;
    for (const e of this.cache.values()) this.scene.textures.remove(e.key);
    this.cache.clear();
  }

  private evict(): void {
    // Map order is insertion order; refresh-on-use below keeps it least-recently-used first
    for (const [s, e] of this.cache) {
      if (this.cache.size <= KEEP * 0.75) break;
      if (e.used === this.frame) continue;
      this.scene.textures.remove(e.key);
      this.cache.delete(s);
    }
  }

  private texture(s: Sprite): string {
    const hit = this.cache.get(s);
    if (hit) {
      if (hit.used !== this.frame) {
        hit.used = this.frame;
        this.cache.delete(s);
        this.cache.set(s, hit);
      }
      return hit.key;
    }
    const key = `hd-text-${this.seq++}`;
    const canvas = render(s, this.k);
    const tex = this.scene.textures.addCanvas(key, canvas);
    tex?.setFilter(Phaser.Textures.FilterMode.LINEAR);
    this.cache.set(s, { key, used: this.frame });
    return key;
  }
}

/** Draw text sprite `s` at k canvas px per raster px, fitted to its bitmap glyph box. */
export function render(s: Sprite, k: number): HTMLCanvasElement {
  const t = s.text!;
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round((s.w + M * 2) * k));
  c.height = Math.max(1, Math.round((s.h + M * 2) * k));
  const ctx = c.getContext('2d')!;
  const st = t.style;
  const bx = (t.x + M) * k;
  const bh = t.h * k;
  const bw = t.w * k;
  const base = (t.y + M) * k + bh;
  const px = bh / capHeight(ctx);
  ctx.font = `${st.big ? 900 : 800} ${px.toFixed(2)}px ${FAMILY}`;
  ctx.textBaseline = 'alphabetic';
  const m = ctx.measureText(t.str);
  const left = m.actualBoundingBoxLeft || 0;
  const mw = Math.max(1, (m.actualBoundingBoxRight || m.width) + left);
  // squeeze or stretch to the bitmap box so the layout is exactly the pixel font's
  let sx = bw / mw;
  const clamped = Math.min(1.5, Math.max(0.42, sx));
  const dx = clamped !== sx ? (bw - mw * clamped) / 2 : 0;
  sx = clamped;
  const o = st.outline !== undefined ? 1 : 0;
  const draw = (ox: number, oy: number, fill: string | CanvasGradient, outline: string | null): void => {
    ctx.save();
    ctx.translate(bx + dx + ox, base + oy);
    if (st.slant) ctx.transform(1, 0, -st.slant, 1, 0, 0);
    ctx.scale(sx, 1);
    if (outline) {
      ctx.lineJoin = 'round';
      ctx.lineWidth = (2 * o * k + k * 0.6) / sx;
      ctx.strokeStyle = outline;
      ctx.strokeText(t.str, left, 0);
    }
    ctx.fillStyle = fill;
    ctx.fillText(t.str, left, 0);
    ctx.restore();
  };
  if (st.shadow !== undefined) {
    const so = (st.shadowOffset ?? 1) * k;
    const sc = packedToCss(st.shadow);
    draw(so, so, sc, o ? sc : null);
  }
  let fill: string | CanvasGradient;
  if (typeof st.fill === 'number') {
    fill = packedToCss(st.fill);
  } else {
    const g = ctx.createLinearGradient(0, -bh, 0, 0);
    const n = st.fill.length;
    for (let i = 0; i < n; i++) g.addColorStop(n === 1 ? 0 : i / (n - 1), packedToCss(st.fill[i]!));
    fill = g;
  }
  draw(0, 0, fill, st.outline !== undefined ? packedToCss(st.outline) : null);
  return c;
}
