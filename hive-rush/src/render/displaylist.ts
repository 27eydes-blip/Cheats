/**
 * Backend-neutral display list. The tunnel and atmosphere code emit flat-coloured primitives
 * here (screen space, far to near); a backend (software raster, Canvas2D or Phaser Graphics)
 * then draws them. Typed arrays, grown on demand and reused every frame: no per-frame garbage.
 *
 * Colours are packed ABGR. A polygon has two colours and a 0..16 dither fraction: pixels whose
 * 4x4 Bayer threshold is below `frac` take colour B. That is how ramp steps and fog blend
 * without leaving the palette.
 */
export const OP_POLY = 1;
export const OP_LINE = 2;
export const OP_CIRCLE = 3;
export const OP_RECT = 4;
export const OP_SPRITE = 5;
/** Scissor rectangle (x0, y0, x1, y1 exclusive) for the commands after it in the same list; w <= 0 clears it. */
export const OP_CLIP = 6;

export const BLEND_NORMAL = 0;
export const BLEND_ADD = 1;
export const BLEND_ALPHA = 2;

export const CMD_STRIDE = 8;

/**
 * Round 42: what a text sprite says, so a GPU layer can redraw it with a real font at the
 * canvas's full resolution. x, y, w, h: the glyph box inside the sprite (raster px).
 */
export interface HdText {
  str: string;
  style: {
    fill: number | Uint32Array | number[];
    outline?: number;
    shadow?: number;
    shadowOffset?: number;
    big?: boolean;
    slant?: number;
  };
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Sprite {
  data: Uint32Array;
  w: number;
  h: number;
  /** set on baked text (font.ts): the HD text layer draws it instead of the raster */
  text?: HdText;
  /** opaque runs per row, built lazily by the rasteriser: [y, x0, x1+1, ...] */
  runs?: Int32Array;
}

export class DisplayList {
  cmd: Int32Array;
  f: Float32Array;
  nCmd = 0;
  nF = 0;
  sprites: Sprite[] = [];

  constructor(cmdCap = 4096, fCap = 65536) {
    this.cmd = new Int32Array(cmdCap * CMD_STRIDE);
    this.f = new Float32Array(fCap);
  }

  reset(): void {
    this.nCmd = 0;
    this.nF = 0;
    this.sprites.length = 0;
  }

  private ensure(nf: number): void {
    if ((this.nCmd + 1) * CMD_STRIDE > this.cmd.length) {
      const c = new Int32Array(this.cmd.length * 2);
      c.set(this.cmd);
      this.cmd = c;
    }
    if (this.nF + nf > this.f.length) {
      const f = new Float32Array(Math.max(this.f.length * 2, this.nF + nf));
      f.set(this.f);
      this.f = f;
    }
  }

  /**
   * Opacity (0..255) applied to everything emitted while it is below 255: opaque draws become
   * alpha blends, blended ones scale. Props passing the lens fade with it (round 23).
   */
  fade = 255;

  private head(op: number, n: number, colA: number, colB: number, frac: number, blend: number, alpha: number): void {
    if (this.fade < 255 && op !== OP_CLIP) {
      if (blend === BLEND_NORMAL) {
        blend = BLEND_ALPHA;
        alpha = this.fade;
      } else alpha = Math.round((alpha * this.fade) / 255);
    }
    const o = this.nCmd * CMD_STRIDE;
    const c = this.cmd;
    c[o] = op;
    c[o + 1] = this.nF;
    c[o + 2] = n;
    c[o + 3] = colA | 0;
    c[o + 4] = colB | 0;
    c[o + 5] = frac;
    c[o + 6] = blend;
    c[o + 7] = alpha;
    this.nCmd++;
  }

  /** Convex polygon from parallel coordinate arrays. */
  poly(xs: ArrayLike<number>, ys: ArrayLike<number>, n: number, colA: number, colB = colA, frac = 0, blend = BLEND_NORMAL, alpha = 255): void {
    if (n < 3) return;
    this.ensure(n * 2);
    this.head(OP_POLY, n, colA, colB, frac, blend, alpha);
    const f = this.f;
    let k = this.nF;
    for (let i = 0; i < n; i++) {
      f[k++] = xs[i]!;
      f[k++] = ys[i]!;
    }
    this.nF = k;
  }

  line(x0: number, y0: number, x1: number, y1: number, col: number, blend = BLEND_NORMAL, alpha = 255): void {
    this.ensure(4);
    this.head(OP_LINE, 2, col, col, 0, blend, alpha);
    const f = this.f;
    const k = this.nF;
    f[k] = x0;
    f[k + 1] = y0;
    f[k + 2] = x1;
    f[k + 3] = y1;
    this.nF += 4;
  }

  circle(cx: number, cy: number, r: number, col: number, blend = BLEND_NORMAL, alpha = 255, colB = col, frac = 0): void {
    this.ensure(3);
    this.head(OP_CIRCLE, 1, col, colB, frac, blend, alpha);
    const f = this.f;
    const k = this.nF;
    f[k] = cx;
    f[k + 1] = cy;
    f[k + 2] = r;
    this.nF += 3;
  }

  rect(x: number, y: number, w: number, h: number, col: number, blend = BLEND_NORMAL, alpha = 255): void {
    this.ensure(4);
    this.head(OP_RECT, 1, col, col, 0, blend, alpha);
    const f = this.f;
    const k = this.nF;
    f[k] = x;
    f[k + 1] = y;
    f[k + 2] = w;
    f[k + 3] = h;
    this.nF += 4;
  }

  /** Restrict later commands of this list to a screen rectangle (debug backends may ignore it). */
  clip(x0: number, y0: number, x1: number, y1: number): void {
    this.ensure(4);
    this.head(OP_CLIP, 1, 0, 0, 0, BLEND_NORMAL, 255);
    const f = this.f;
    const k = this.nF;
    f[k] = x0;
    f[k + 1] = y0;
    f[k + 2] = x1;
    f[k + 3] = y1;
    this.nF += 4;
  }

  /** Back to the full screen. */
  unclip(): void {
    this.clip(0, 0, -1, -1);
  }

  sprite(s: Sprite, x: number, y: number): void {
    // sprites have no alpha path: a fading sprite drops out at half opacity
    if (this.fade < 128) return;
    this.ensure(2);
    this.head(OP_SPRITE, this.sprites.length, 0, 0, 0, BLEND_NORMAL, 255);
    this.sprites.push(s);
    const f = this.f;
    const k = this.nF;
    f[k] = x;
    f[k + 1] = y;
    this.nF += 2;
  }
}
