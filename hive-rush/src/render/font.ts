// 3x5 pixel bitmap font, drawn straight into the composed RGBA buffer (UI layer).
// Upper-case only: lower-case input is shown in capitals (like CSS text-transform).

import type { FrameBuffer } from './raster';

const G: Record<string, string> = {
  A: '010101111101101', B: '110101110101110', C: '011100100100011', D: '110101101101110',
  E: '111100110100111', F: '111100110100100', G: '011100101101011', H: '101101111101101',
  I: '111010010010111', J: '001001001101010', K: '101101110101101', L: '100100100100111',
  M: '101111111101101', N: '110101101101101', O: '010101101101010', P: '110101110100100',
  Q: '010101101110011', R: '110101110101101', S: '011100010001110', T: '111010010010010',
  U: '101101101101111', V: '101101101101010', W: '101101111111101', X: '101101010101101',
  Y: '101101010010010', Z: '111001010100111',
  '0': '111101101101111', '1': '010110010010111', '2': '110001010100111', '3': '110001010001110',
  '4': '101101111001001', '5': '111100110001110', '6': '011100111101111', '7': '111001010010010',
  '8': '111101111101111', '9': '111101111001110',
  ' ': '000000000000000', '.': '000000000000010', ',': '000000000010100', "'": '010010000000000',
  ':': '000010000010000', '-': '000000111000000', '!': '010010010000010', '?': '110001010000010',
  '·': '000000010000000', '/': '001001010100100', '&': '010101010101011', '(': '010100100100010',
  ')': '010001001001010', '#': '101111101111101', '%': '101001010100101', '+': '000010111010000',
};

export const GLYPH_W = 3;
export const GLYPH_H = 5;

export function textWidth(s: string, scale = 1, spacing = 1): number {
  return s.length ? (s.length * (GLYPH_W + spacing) - spacing) * scale : 0;
}

/** Draw text with an optional 1px dark outline (keeps it readable over the busy hive). */
export function drawText(
  fb: FrameBuffer,
  s: string,
  x: number,
  y: number,
  rgba: number,
  opts: { scale?: number; outline?: number; spacing?: number; shadow?: number; rows?: number[] } = {},
): void {
  const scale = opts.scale ?? 1;
  const sp = opts.spacing ?? 1;
  const up = s.toUpperCase();
  const pass = (ox: number, oy: number, col: number, rows?: number[]) => {
    let cx = x;
    for (const ch of up) {
      const g = G[ch] ?? G['?'];
      for (let r = 0; r < GLYPH_H; r++)
        for (let c = 0; c < GLYPH_W; c++)
          if (g.charCodeAt(r * 3 + c) === 49)
            for (let yy = 0; yy < scale; yy++)
              for (let xx = 0; xx < scale; xx++)
                fb.plot(cx + c * scale + xx + ox, y + r * scale + yy + oy, rows ? rows[r * scale + yy] ?? col : col);
      cx += (GLYPH_W + sp) * scale;
    }
  };
  if (opts.shadow !== undefined) pass(0, scale, opts.shadow);
  if (opts.outline !== undefined) {
    const o = opts.outline;
    for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) if (ox || oy) pass(ox, oy, o);
  }
  pass(0, 0, rgba, opts.rows);
}

export function drawTextCentered(fb: FrameBuffer, s: string, cx: number, y: number, rgba: number, opts: Parameters<typeof drawText>[5] = {}): void {
  const w = textWidth(s, opts.scale ?? 1, opts.spacing ?? 1);
  drawText(fb, s, Math.round(cx - w / 2), y, rgba, opts);
}
