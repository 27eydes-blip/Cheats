/**
 * Pixel bitmap font (3x5 caps, digits, punctuation), proportional: each glyph is trimmed to its
 * used columns. Text is baked into sprites (cached) and blitted by the software raster.
 */
import type { Sprite } from '../render/displaylist';
import { BAYER4 } from '../render/raster';

const G: Record<string, string> = {
  A: '.#.|#.#|###|#.#|#.#', B: '##.|#.#|##.|#.#|##.', C: '.##|#..|#..|#..|.##', D: '##.|#.#|#.#|#.#|##.',
  E: '###|#..|##.|#..|###', F: '###|#..|##.|#..|#..', G: '.##|#..|#.#|#.#|.##', H: '#.#|#.#|###|#.#|#.#',
  I: '###|.#.|.#.|.#.|###', J: '..#|..#|..#|#.#|.#.', K: '#.#|#.#|##.|#.#|#.#', L: '#..|#..|#..|#..|###',
  M: '#.#|###|###|#.#|#.#', N: '##.|#.#|#.#|#.#|#.#', O: '###|#.#|#.#|#.#|###', P: '##.|#.#|##.|#..|#..',
  Q: '.#.|#.#|#.#|##.|.##', R: '##.|#.#|##.|#.#|#.#', S: '.##|#..|.#.|..#|##.', T: '###|.#.|.#.|.#.|.#.',
  U: '#.#|#.#|#.#|#.#|###', V: '#.#|#.#|#.#|#.#|.#.', W: '#.#|#.#|###|###|#.#', X: '#.#|#.#|.#.|#.#|#.#',
  Y: '#.#|#.#|.#.|.#.|.#.', Z: '###|..#|.#.|#..|###',
  '0': '.#.|#.#|#.#|#.#|.#.', '1': '.#.|##.|.#.|.#.|###', '2': '##.|..#|.#.|#..|###', '3': '##.|..#|.#.|..#|##.',
  '4': '#.#|#.#|###|..#|..#', '5': '###|#..|##.|..#|##.', '6': '.##|#..|###|#.#|###', '7': '###|..#|.#.|.#.|.#.',
  '8': '###|#.#|###|#.#|###', '9': '###|#.#|###|..#|##.',
  ',': '...|...|...|.#.|#..', '.': '...|...|...|...|.#.', "'": '.#.|.#.|...|...|...', '·': '...|...|.#.|...|...',
  '-': '...|...|###|...|...', ':': '...|.#.|...|.#.|...', '!': '.#.|.#.|.#.|...|.#.', '?': '##.|..#|.#.|...|.#.',
  '/': '..#|..#|.#.|#..|#..', '%': '#.#|..#|.#.|#..|#.#', '+': '...|.#.|###|.#.|...', '(': '.#.|#..|#..|#..|.#.',
  ')': '.#.|..#|..#|..#|.#.', '>': '#..|.#.|..#|.#.|#..', '<': '..#|.#.|#..|.#.|..#',
};

/** Chunky 5x7 display face for the logo and big titles. */
const LOGO: Record<string, string> = {
  H: '##.##|##.##|##.##|#####|##.##|##.##|##.##', I: '##|##|##|##|##|##|##',
  V: '##.##|##.##|##.##|##.##|##.##|.###.|..#..', E: '#####|##...|##...|####.|##...|##...|#####',
  R: '####.|##.##|##.##|####.|##.#.|##.##|##.##', U: '##.##|##.##|##.##|##.##|##.##|##.##|.###.',
  S: '.####|##...|##...|.###.|...##|...##|####.',
  P: '####.|##.##|##.##|####.|##...|##...|##...', L: '##...|##...|##...|##...|##...|##...|#####',
  A: '.###.|##.##|##.##|#####|##.##|##.##|##.##', Y: '##.##|##.##|##.##|.###.|..#..|..#..|..#..',
};

interface Glyph {
  w: number;
  rows: number[][];
}

interface GlyphSet {
  h: number;
  map: Map<string, Glyph>;
}

function buildSet(src: Record<string, string>): GlyphSet {
  const map = new Map<string, Glyph>();
  let h = 0;
  for (const [ch, def] of Object.entries(src)) {
    const rows = def.split('|').map((r) => [...r].map((c) => (c === '#' ? 1 : 0)));
    h = Math.max(h, rows.length);
    let lo = 99;
    let hi = -1;
    for (const r of rows) r.forEach((v, i) => {
      if (v) {
        lo = Math.min(lo, i);
        hi = Math.max(hi, i);
      }
    });
    // digits keep their full cell (tabular figures): a trimmed "1" made counters and timers
    // shuffle sideways as their values changed (round 23)
    if (ch >= '0' && ch <= '9') {
      lo = 0;
      hi = rows[0]!.length - 1;
    }
    map.set(ch, { w: hi - lo + 1, rows: rows.map((r) => r.slice(lo, hi + 1)) });
  }
  return { h, map };
}

const SMALL = buildSet(G);
const BIG = buildSet(LOGO);
let glyphs = SMALL.map;

export const FONT_H = 5;

export function textWidth(str: string, scale = 1, spacing = 1, big = false): number {
  glyphs = big ? BIG.map : SMALL.map;
  let w = 0;
  for (const ch of str.toUpperCase()) {
    const g = glyphs.get(ch);
    w += ((g ? g.w : 2) + spacing) * scale;
  }
  return Math.max(0, w - spacing * scale);
}

/** Iterate set pixels of a string: cb(x, y) in glyph-pixel units * scale. */
function forPixels(str: string, scale: number, spacing: number, cb: (x: number, y: number) => void, h = FONT_H): void {
  let x = 0;
  for (const ch of str.toUpperCase()) {
    const g = glyphs.get(ch);
    if (!g) {
      x += (2 + spacing) * scale;
      continue;
    }
    for (let gy = 0; gy < h; gy++) for (let gx = 0; gx < g.w; gx++) if (g.rows[gy]![gx]) cb(x + gx * scale, gy * scale);
    x += (g.w + spacing) * scale;
  }
}

export interface TextStyle {
  scale?: number;
  spacing?: number;
  /** fill colour, or a top-to-bottom ramp (dithered) */
  fill: number | Uint32Array | number[];
  outline?: number;
  shadow?: number;
  shadowOffset?: number;
  /** extra highlight colour on the top pixel row of each glyph block */
  highlight?: number;
  /** use the chunky 5x7 display face */
  big?: boolean;
  /** italic shear: px shifted right per px of height */
  slant?: number;
}

/** Bake text into a sprite with outline / drop shadow / gradient. */
export function bakeText(str: string, style: TextStyle): Sprite {
  glyphs = style.big ? BIG.map : SMALL.map;
  const gh = style.big ? BIG.h : FONT_H;
  const scale = style.scale ?? 1;
  const spacing = style.spacing ?? 1;
  const pad = (style.outline !== undefined ? 1 : 0) + (style.shadow !== undefined ? (style.shadowOffset ?? 1) : 0);
  const tw = textWidth(str, scale, spacing, !!style.big);
  glyphs = style.big ? BIG.map : SMALL.map;
  const th = gh * scale;
  const slant = style.slant ?? 0;
  const extra = Math.ceil(th * slant);
  const w = tw + pad * 2 + 1 + extra;
  const h = th + pad * 2 + 1;
  const data = new Uint32Array(w * h);
  const o = style.outline !== undefined ? 1 : 0;
  const put = (x0: number, y: number, c: number): void => {
    const x = x0 + Math.floor((th + o - y) * slant);
    if (x >= 0 && y >= 0 && x < w && y < h) data[y * w + x] = c >>> 0;
  };
  const block = (bx: number, by: number, c: (x: number, y: number) => number, grow: number): void => {
    for (let y = by - grow; y < by + scale + grow; y++) for (let x = bx - grow; x < bx + scale + grow; x++) put(x, y, c(x, y));
  };
  if (style.shadow !== undefined) {
    const so = style.shadowOffset ?? 1;
    const sc = style.shadow;
    forPixels(str, scale, spacing, (x, y) => block(x + o + so, y + o + so, () => sc, o), gh);
  }
  if (style.outline !== undefined) {
    const oc = style.outline;
    forPixels(str, scale, spacing, (x, y) => block(x + o, y + o, () => oc, 1), gh);
  }
  const fill = style.fill;
  const fillAt =
    typeof fill === 'number'
      ? (): number => fill
      : (x: number, y: number): number => {
          const ramp = fill;
          const t = (y - o) / Math.max(1, th - 1);
          const p = t * (ramp.length - 1);
          const i = Math.floor(p);
          const fr = p - i;
          const b = BAYER4[((y & 3) << 2) | (x & 3)]! / 16;
          return ramp[Math.min(ramp.length - 1, fr > b ? i + 1 : i)]!;
        };
  forPixels(str, scale, spacing, (x, y) => block(x + o, y + o, fillAt, 0), gh);
  if (style.highlight !== undefined && scale >= 2) {
    const hc = style.highlight;
    // 1 px glint along the top of each glyph's first row
    forPixels(str, scale, spacing, (x, y) => {
      if (y !== 0) return;
      for (let i = 0; i < scale - 1; i++) put(x + o + i, y + o, hc);
    }, gh);
  }
  return { data, w, h, text: { str, style, x: o, y: o, w: tw, h: th } };
}
