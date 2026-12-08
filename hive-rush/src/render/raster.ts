// Software rasterizer for the low-res world.
// The world is drawn into an *indexed* buffer (palette ramp * 8 + shade) with ordered Bayer 4x4
// dithering between neighbouring shades, plus a separate additive glow buffer. compose() turns
// both into RGBA with a dithered vignette. No allocation per frame.

import { LUT_SIZE, BANK_SIZE, FIXED_TABLE, FIXED_BASE, SHADES, hexToRgb, packRGBA } from './palette';

/** Bayer 4x4 thresholds in (0, 1). */
export const BAYER = new Float32Array([0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + 0.5) / 16));

const GLOW_LEVELS = 64;

export class FrameBuffer {
  width = 0;
  height = 0;
  idx = new Uint16Array(0);
  glow = new Uint8Array(0);
  vig = new Uint8Array(0);
  out32 = new Uint32Array(0);
  imageData: ImageData | null = null;
  readonly lut = new Uint32Array(LUT_SIZE);
  /** packed additive glow per level (r,g,b in 0..255) */
  private glowR = new Uint8Array(GLOW_LEVELS);
  private glowG = new Uint8Array(GLOW_LEVELS);
  private glowB = new Uint8Array(GLOW_LEVELS);
  private spanL = new Float32Array(0);
  private spanR = new Float32Array(0);
  /** vignette strength in shades at the corners */
  vignette = 3.2;

  constructor() {
    this.lut.set(FIXED_TABLE, FIXED_BASE * SHADES);
  }

  resize(w: number, h: number, makeImage = true): void {
    if (w === this.width && h === this.height) return;
    this.width = w;
    this.height = h;
    const n = w * h;
    this.idx = new Uint16Array(n);
    this.glow = new Uint8Array(n);
    this.vig = new Uint8Array(n);
    this.spanL = new Float32Array(h);
    this.spanR = new Float32Array(h);
    if (makeImage && typeof ImageData !== 'undefined') {
      this.imageData = new ImageData(w, h);
      this.out32 = new Uint32Array(this.imageData.data.buffer);
    } else {
      this.out32 = new Uint32Array(n);
    }
    this.buildVignette();
  }

  private buildVignette(): void {
    const { width: w, height: h } = this;
    const cx = w / 2;
    const cy = h * 0.47;
    const rx = w * 0.62;
    const ry = h * 0.6;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const dx = (x + 0.5 - cx) / rx;
        const dy = (y + 0.5 - cy) / ry;
        const d = Math.sqrt(dx * dx + dy * dy);
        const t = Math.max(0, (d - 0.55) / 0.75);
        const v = this.vignette * Math.min(1.4, t * t);
        const b = BAYER[((y & 3) << 2) | (x & 3)];
        this.vig[y * w + x] = Math.floor(v + b);
      }
    }
  }

  /** Copy a zone's 128-entry table into bank 0 or 1. */
  setBank(bank: number, table: Uint32Array): void {
    this.lut.set(table, bank * BANK_SIZE);
  }

  setGlowColor(hex: string, gain = 1): void {
    const [r, g, b] = hexToRgb(hex);
    for (let l = 0; l < GLOW_LEVELS; l++) {
      const t = Math.min(1, (l / 24) * gain);
      this.glowR[l] = Math.min(255, r * t);
      this.glowG[l] = Math.min(255, g * t);
      this.glowB[l] = Math.min(255, b * t);
    }
  }

  clear(index: number): void {
    this.idx.fill(index);
    this.glow.fill(0);
  }

  /**
   * Fill a convex polygon with a dithered shade of a ramp.
   * shade is fractional 0..7.999: pixels pick floor or floor+1 by the Bayer threshold.
   */
  fillPoly(xs: Float32Array | number[], ys: Float32Array | number[], n: number, ramp: number, shade: number): void {
    if (shade < 0) shade = 0;
    else if (shade > 7) shade = 7;
    const si = shade | 0;
    const frac = shade - si;
    const i0 = ramp * SHADES + si;
    const i1 = si < 7 ? i0 + 1 : i0;
    const rows = this.scan(xs, ys, n);
    if (rows < 0) return;
    const { spanL, spanR, idx, width } = this;
    const y0 = this.scanY0;
    for (let y = y0; y <= rows; y++) {
      const l = spanL[y];
      const r = spanR[y];
      let xa = Math.ceil(l - 0.5);
      let xb = Math.floor(r - 0.5);
      if (xa < 0) xa = 0;
      if (xb >= width) xb = width - 1;
      if (xa > xb) continue;
      const off = y * width;
      const by = (y & 3) << 2;
      if (frac <= 0.0001 || i1 === i0) {
        idx.fill(i0, off + xa, off + xb + 1);
      } else {
        for (let x = xa; x <= xb; x++) idx[off + x] = BAYER[by | (x & 3)] < frac ? i1 : i0;
      }
    }
  }

  /** Add dithered light (in glow levels) over a convex polygon. */
  glowPoly(xs: Float32Array | number[], ys: Float32Array | number[], n: number, level: number): void {
    if (level <= 0.05) return;
    const rows = this.scan(xs, ys, n);
    if (rows < 0) return;
    const { spanL, spanR, glow, width } = this;
    const li = level | 0;
    const frac = level - li;
    for (let y = this.scanY0; y <= rows; y++) {
      let xa = Math.ceil(spanL[y] - 0.5);
      let xb = Math.floor(spanR[y] - 0.5);
      if (xa < 0) xa = 0;
      if (xb >= width) xb = width - 1;
      const off = y * width;
      const by = (y & 3) << 2;
      for (let x = xa; x <= xb; x++) {
        const v = glow[off + x] + li + (BAYER[by | (x & 3)] < frac ? 1 : 0);
        glow[off + x] = v > 255 ? 255 : v;
      }
    }
  }

  /** Radial additive glow with quadratic falloff. */
  glowDisc(cx: number, cy: number, radius: number, level: number): void {
    if (radius < 0.5 || level <= 0.05) return;
    const { glow, width, height } = this;
    const x0 = Math.max(0, Math.floor(cx - radius));
    const x1 = Math.min(width - 1, Math.ceil(cx + radius));
    const y0 = Math.max(0, Math.floor(cy - radius));
    const y1 = Math.min(height - 1, Math.ceil(cy + radius));
    const inv = 1 / (radius * radius);
    for (let y = y0; y <= y1; y++) {
      const dy = y + 0.5 - cy;
      const off = y * width;
      const by = (y & 3) << 2;
      for (let x = x0; x <= x1; x++) {
        const dx = x + 0.5 - cx;
        const t = 1 - (dx * dx + dy * dy) * inv;
        if (t <= 0) continue;
        const v = level * t * t + BAYER[by | (x & 3)];
        const g = glow[off + x] + (v | 0);
        glow[off + x] = g > 255 ? 255 : g;
      }
    }
  }

  /** Dithered radial gradient of one ramp (used for the far-end glow of the tunnel). */
  shadeDisc(cx: number, cy: number, radius: number, ramp: number, inner: number, outer: number): void {
    const { idx, width, height } = this;
    const x0 = Math.max(0, Math.floor(cx - radius));
    const x1 = Math.min(width - 1, Math.ceil(cx + radius));
    const y0 = Math.max(0, Math.floor(cy - radius));
    const y1 = Math.min(height - 1, Math.ceil(cy + radius));
    const inv = 1 / radius;
    const base = ramp * SHADES;
    for (let y = y0; y <= y1; y++) {
      const dy = y + 0.5 - cy;
      const off = y * width;
      const by = (y & 3) << 2;
      for (let x = x0; x <= x1; x++) {
        const dx = x + 0.5 - cx;
        const d = Math.sqrt(dx * dx + dy * dy) * inv;
        if (d >= 1) continue;
        const s = outer + (inner - outer) * (1 - d) * (1 - d) + BAYER[by | (x & 3)];
        idx[off + x] = base + (s >= 7 ? 7 : s | 0);
      }
    }
  }

  /** Axis-aligned rectangle (for particles), dithered shade. */
  fillRect(x: number, y: number, w: number, h: number, ramp: number, shade: number): void {
    let xa = Math.round(x);
    let ya = Math.round(y);
    let xb = xa + Math.max(1, Math.round(w)) - 1;
    let yb = ya + Math.max(1, Math.round(h)) - 1;
    if (xa < 0) xa = 0;
    if (ya < 0) ya = 0;
    if (xb >= this.width) xb = this.width - 1;
    if (yb >= this.height) yb = this.height - 1;
    if (shade < 0) shade = 0;
    else if (shade > 7) shade = 7;
    const si = shade | 0;
    const frac = shade - si;
    const i0 = ramp * SHADES + si;
    const i1 = si < 7 ? i0 + 1 : i0;
    for (let yy = ya; yy <= yb; yy++) {
      const off = yy * this.width;
      const by = (yy & 3) << 2;
      for (let xx = xa; xx <= xb; xx++) this.idx[off + xx] = BAYER[by | (xx & 3)] < frac ? i1 : i0;
    }
  }

  private scanY0 = 0;
  /** Edge-walk a convex polygon into spanL/spanR. Returns last row or -1 if empty. */
  private scan(xs: Float32Array | number[], ys: Float32Array | number[], n: number): number {
    let minY = Infinity;
    let maxY = -Infinity;
    for (let i = 0; i < n; i++) {
      const y = ys[i];
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
    let ya = Math.ceil(minY - 0.5);
    let yb = Math.floor(maxY - 0.5);
    if (ya < 0) ya = 0;
    if (yb >= this.height) yb = this.height - 1;
    if (ya > yb) return -1;
    const { spanL, spanR } = this;
    for (let y = ya; y <= yb; y++) {
      spanL[y] = Infinity;
      spanR[y] = -Infinity;
    }
    for (let i = 0; i < n; i++) {
      const j = i + 1 === n ? 0 : i + 1;
      let x0 = xs[i];
      let y0 = ys[i];
      let x1 = xs[j];
      let y1 = ys[j];
      if (y0 === y1) continue;
      if (y0 > y1) {
        let t = x0;
        x0 = x1;
        x1 = t;
        t = y0;
        y0 = y1;
        y1 = t;
      }
      let sa = Math.ceil(y0 - 0.5);
      let sb = Math.floor(y1 - 0.5);
      if (sa < ya) sa = ya;
      if (sb > yb) sb = yb;
      if (sa > sb) continue;
      const dxdy = (x1 - x0) / (y1 - y0);
      let x = x0 + (sa + 0.5 - y0) * dxdy;
      for (let y = sa; y <= sb; y++) {
        if (x < spanL[y]) spanL[y] = x;
        if (x > spanR[y]) spanR[y] = x;
        x += dxdy;
      }
    }
    this.scanY0 = ya;
    return yb;
  }

  /** Resolve indices + vignette + glow into RGBA. */
  compose(): void {
    const { idx, vig, glow, lut, out32, glowR, glowG, glowB } = this;
    const n = idx.length;
    for (let i = 0; i < n; i++) {
      let c = idx[i];
      const v = vig[i];
      if (v !== 0) {
        const s = c & 7;
        c = s > v ? c - v : c - s;
      }
      let rgba = lut[c];
      const g = glow[i];
      if (g !== 0) {
        const l = g >= GLOW_LEVELS ? GLOW_LEVELS - 1 : g;
        let r = (rgba & 255) + glowR[l];
        let gg = ((rgba >>> 8) & 255) + glowG[l];
        let b = ((rgba >>> 16) & 255) + glowB[l];
        if (r > 255) r = 255;
        if (gg > 255) gg = 255;
        if (b > 255) b = 255;
        rgba = (0xff000000 | (b << 16) | (gg << 8) | r) >>> 0;
      }
      out32[i] = rgba;
    }
  }

  /** Solid RGBA pixel write after compose (UI layer). */
  plot(x: number, y: number, rgba: number): void {
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) return;
    this.out32[y * this.width + x] = rgba;
  }
}

export { packRGBA };
