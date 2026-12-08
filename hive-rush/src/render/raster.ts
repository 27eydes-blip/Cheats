/**
 * Software rasteriser into a Uint32Array (ABGR). Hard-edged scanline fills with no
 * anti-aliasing, so every pixel is a palette colour: real pixel art, not blurred vector art.
 * Pixel centres are sampled at (x + 0.5, y + 0.5) with a half-open rule, so polygons sharing an
 * edge never double-fill or leave gaps.
 */
import type { Sprite } from './displaylist';

/** 4x4 Bayer matrix, values 0..15. */
export const BAYER4 = new Uint8Array([0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5]);

export class SoftRaster {
  w: number;
  h: number;
  buf: Uint32Array;

  constructor(w: number, h: number, buf?: Uint32Array) {
    this.w = w;
    this.h = h;
    this.buf = buf ?? new Uint32Array(w * h);
  }

  bind(buf: Uint32Array, w: number, h: number): void {
    this.buf = buf;
    this.w = w;
    this.h = h;
  }

  clear(col: number): void {
    this.buf.fill(col >>> 0);
  }

  /**
   * Convex polygon; f holds x,y pairs starting at off. Edge-walking: the two chains from the
   * top vertex are stepped incrementally, so each scanline costs O(1), not O(vertices).
   */
  fillPoly(f: Float32Array, off: number, n: number, colA: number, colB: number, frac: number, blend: number, alpha: number): void {
    let ymin = Infinity;
    let ymax = -Infinity;
    let top = 0;
    let bot = 0;
    for (let i = 0; i < n; i++) {
      const y = f[off + i * 2 + 1]!;
      if (y < ymin) {
        ymin = y;
        top = i;
      }
      if (y > ymax) {
        ymax = y;
        bot = i;
      }
    }
    const W = this.w;
    let y0 = Math.ceil(ymin - 0.5);
    let y1 = Math.ceil(ymax - 0.5) - 1;
    if (y0 < 0) y0 = 0;
    if (y1 > this.h - 1) y1 = this.h - 1;
    if (y0 > y1) return;
    const a = colA >>> 0;
    const b = colB >>> 0;
    // chain A walks forward from the top vertex, chain B backward
    let ai = top;
    let an = top + 1 === n ? 0 : top + 1;
    let bi = top;
    let bn = top === 0 ? n - 1 : top - 1;
    let guardA = n;
    let guardB = n;
    let ax = 0;
    let ay = 0;
    let aSlope = 0;
    let bx = 0;
    let by = 0;
    let bSlope = 0;
    let aEdge = -1;
    let bEdge = -1;
    for (let y = y0; y <= y1; y++) {
      const yc = y + 0.5;
      while (ai !== bot && f[off + an * 2 + 1]! <= yc && guardA-- > 0) {
        ai = an;
        an = an + 1 === n ? 0 : an + 1;
      }
      while (bi !== bot && f[off + bn * 2 + 1]! <= yc && guardB-- > 0) {
        bi = bn;
        bn = bn === 0 ? n - 1 : bn - 1;
      }
      if (aEdge !== ai) {
        aEdge = ai;
        ax = f[off + ai * 2]!;
        ay = f[off + ai * 2 + 1]!;
        const dy = f[off + an * 2 + 1]! - ay;
        aSlope = dy > 1e-6 ? (f[off + an * 2]! - ax) / dy : 0;
      }
      if (bEdge !== bi) {
        bEdge = bi;
        bx = f[off + bi * 2]!;
        by = f[off + bi * 2 + 1]!;
        const dy = f[off + bn * 2 + 1]! - by;
        bSlope = dy > 1e-6 ? (f[off + bn * 2]! - bx) / dy : 0;
      }
      const xa = ax + (yc - ay) * aSlope;
      const xb = bx + (yc - by) * bSlope;
      const xl = xa < xb ? xa : xb;
      const xr = xa < xb ? xb : xa;
      let x0 = Math.ceil(xl - 0.5);
      let x1 = Math.ceil(xr - 0.5) - 1;
      if (x0 < 0) x0 = 0;
      if (x1 > W - 1) x1 = W - 1;
      if (x0 > x1) continue;
      this.span(y, x0, x1, a, b, frac, blend, alpha);
    }
  }

  /** Fill pixels x0..x1 (inclusive) on row y. */
  span(y: number, x0: number, x1: number, a: number, b: number, frac: number, blend: number, alpha: number): void {
    const buf = this.buf;
    const row = y * this.w;
    if (blend === 0) {
      if (frac <= 0) {
        buf.fill(a, row + x0, row + x1 + 1);
      } else if (frac >= 16) {
        buf.fill(b, row + x0, row + x1 + 1);
      } else {
        // the 4-pixel Bayer pattern of this row, written 4 at a time
        const bo = (y & 3) << 2;
        const p0 = BAYER4[bo]! < frac ? b : a;
        const p1 = BAYER4[bo + 1]! < frac ? b : a;
        const p2 = BAYER4[bo + 2]! < frac ? b : a;
        const p3 = BAYER4[bo + 3]! < frac ? b : a;
        if (p0 === p1 && p1 === p2 && p2 === p3) {
          buf.fill(p0, row + x0, row + x1 + 1);
          return;
        }
        let x = x0;
        for (; x <= x1 && (x & 3) !== 0; x++) buf[row + x] = (x & 3) === 1 ? p1 : (x & 3) === 2 ? p2 : p3;
        const end = row + x1 - 3;
        let i = row + x;
        for (; i <= end; i += 4) {
          buf[i] = p0;
          buf[i + 1] = p1;
          buf[i + 2] = p2;
          buf[i + 3] = p3;
        }
        for (let k = 0; i <= row + x1; i++, k++) buf[i] = k === 0 ? p0 : k === 1 ? p1 : p2;
      }
    } else if (blend === 1) {
      // additive, scaled by alpha/255
      const k = alpha / 255;
      const sr = (a & 255) * k;
      const sg = ((a >>> 8) & 255) * k;
      const sb = ((a >>> 16) & 255) * k;
      const bo = (y & 3) << 2;
      for (let x = x0; x <= x1; x++) {
        const d = buf[row + x]!;
        // ordered dither on the fractional part keeps low-alpha glows from banding
        const t = (BAYER4[bo + (x & 3)]! + 0.5) / 16;
        let r = (d & 255) + sr + t;
        let g = ((d >>> 8) & 255) + sg + t;
        let bl = ((d >>> 16) & 255) + sb + t;
        if (r > 255) r = 255;
        if (g > 255) g = 255;
        if (bl > 255) bl = 255;
        buf[row + x] = (0xff000000 | ((bl | 0) << 16) | ((g | 0) << 8) | (r | 0)) >>> 0;
      }
    } else {
      // alpha blend
      const k = alpha / 255;
      const ik = 1 - k;
      const sr = (a & 255) * k;
      const sg = ((a >>> 8) & 255) * k;
      const sb = ((a >>> 16) & 255) * k;
      for (let x = x0; x <= x1; x++) {
        const d = buf[row + x]!;
        const r = (d & 255) * ik + sr;
        const g = ((d >>> 8) & 255) * ik + sg;
        const bl = ((d >>> 16) & 255) * ik + sb;
        buf[row + x] = (0xff000000 | ((bl | 0) << 16) | ((g | 0) << 8) | (r | 0)) >>> 0;
      }
    }
  }

  rect(x: number, y: number, w: number, h: number, col: number, blend: number, alpha: number): void {
    let x0 = Math.round(x);
    let y0 = Math.round(y);
    let x1 = Math.round(x + w) - 1;
    let y1 = Math.round(y + h) - 1;
    if (x0 < 0) x0 = 0;
    if (y0 < 0) y0 = 0;
    if (x1 > this.w - 1) x1 = this.w - 1;
    if (y1 > this.h - 1) y1 = this.h - 1;
    const c = col >>> 0;
    for (let yy = y0; yy <= y1; yy++) this.span(yy, x0, x1, c, c, 0, blend, alpha);
  }

  circle(cx: number, cy: number, r: number, col: number, blend: number, alpha: number, colB = col, frac = 0): void {
    if (r <= 0) return;
    const c = col >>> 0;
    const cb = colB >>> 0;
    if (r < 0.75) {
      const x = Math.floor(cx);
      const y = Math.floor(cy);
      if (x >= 0 && y >= 0 && x < this.w && y < this.h) this.span(y, x, x, c, c, 0, blend, alpha);
      return;
    }
    let y0 = Math.ceil(cy - r - 0.5);
    let y1 = Math.ceil(cy + r - 0.5) - 1;
    if (y0 < 0) y0 = 0;
    if (y1 > this.h - 1) y1 = this.h - 1;
    const r2 = r * r;
    for (let y = y0; y <= y1; y++) {
      const dy = y + 0.5 - cy;
      const d = r2 - dy * dy;
      if (d <= 0) continue;
      const hw = Math.sqrt(d);
      let x0 = Math.ceil(cx - hw - 0.5);
      let x1 = Math.ceil(cx + hw - 0.5) - 1;
      if (x0 < 0) x0 = 0;
      if (x1 > this.w - 1) x1 = this.w - 1;
      if (x0 <= x1) this.span(y, x0, x1, c, cb, frac, blend, alpha);
    }
  }

  line(x0: number, y0: number, x1: number, y1: number, col: number, blend: number, alpha: number): void {
    const c = col >>> 0;
    let ax = Math.floor(x0);
    let ay = Math.floor(y0);
    const bx = Math.floor(x1);
    const by = Math.floor(y1);
    const dx = Math.abs(bx - ax);
    const dy = -Math.abs(by - ay);
    const sx = ax < bx ? 1 : -1;
    const sy = ay < by ? 1 : -1;
    let err = dx + dy;
    let guard = 2048;
    const W = this.w;
    const H = this.h;
    for (;;) {
      if (ax >= 0 && ay >= 0 && ax < W && ay < H) this.span(ay, ax, ax, c, c, 0, blend, alpha);
      if ((ax === bx && ay === by) || --guard <= 0) break;
      const e2 = 2 * err;
      if (e2 >= dy) {
        err += dy;
        ax += sx;
      }
      if (e2 <= dx) {
        err += dx;
        ay += sy;
      }
    }
  }

  /** Blit a sprite; fully transparent (alpha 0) pixels are skipped. Opaque runs are copied natively. */
  blit(s: Sprite, x: number, y: number): void {
    const ox = Math.round(x);
    const oy = Math.round(y);
    const W = this.w;
    const H = this.h;
    if (ox >= W || oy >= H || ox + s.w <= 0 || oy + s.h <= 0) return;
    const runs = s.runs ?? (s.runs = spriteRuns(s));
    const buf = this.buf;
    const data = s.data;
    for (let i = 0; i < runs.length; i += 3) {
      const ty = oy + runs[i]!;
      if (ty < 0 || ty >= H) continue;
      let a = runs[i + 1]!;
      let e = runs[i + 2]!;
      if (ox + a < 0) a = -ox;
      if (ox + e > W) e = W - ox;
      if (a >= e) continue;
      const src = runs[i]! * s.w;
      buf.set(data.subarray(src + a, src + e), ty * W + ox + a);
    }
  }
}

/** Opaque runs of a sprite: triples (row, x0, x1 exclusive). */
export function spriteRuns(s: Sprite): Int32Array {
  const out: number[] = [];
  for (let y = 0; y < s.h; y++) {
    let x = 0;
    while (x < s.w) {
      while (x < s.w && s.data[y * s.w + x]! >>> 24 === 0) x++;
      const a = x;
      while (x < s.w && s.data[y * s.w + x]! >>> 24 !== 0) x++;
      if (x > a) out.push(y, a, x);
    }
  }
  return new Int32Array(out);
}
