import type Phaser from 'phaser';
import { packedToCss } from '../color';
import { BLEND_ADD, BLEND_ALPHA, CMD_STRIDE, OP_CIRCLE, OP_LINE, OP_POLY, OP_RECT, type DisplayList } from '../displaylist';
import type { RenderBackend } from './backend';

/** Canvas2D path fills into the CanvasTexture (benchmark candidate; anti-aliased edges). */
export class Canvas2DBackend implements RenderBackend {
  readonly name = 'canvas';
  private ctx: CanvasRenderingContext2D;
  private styles = new Map<number, string>();

  constructor(private readonly tex: Phaser.Textures.CanvasTexture) {
    this.ctx = tex.getContext();
  }

  resize(): void {}

  private style(c: number): string {
    let s = this.styles.get(c);
    if (s === undefined) {
      s = packedToCss(c >>> 0);
      if (this.styles.size > 8192) this.styles.clear();
      this.styles.set(c, s);
    }
    return s;
  }

  draw(lists: readonly DisplayList[], clearCol: number): void {
    const ctx = this.ctx;
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    ctx.fillStyle = this.style(clearCol);
    ctx.fillRect(0, 0, this.tex.width, this.tex.height);
    for (const list of lists) {
      const c = list.cmd;
      const f = list.f;
      for (let i = 0; i < list.nCmd; i++) {
        const o = i * CMD_STRIDE;
        const op = c[o]!;
        const off = c[o + 1]!;
        const n = c[o + 2]!;
        const blend = c[o + 6]!;
        // dithered polys: approximate with the dominant colour
        const col = c[o + 5]! >= 8 ? c[o + 4]! : c[o + 3]!;
        ctx.globalCompositeOperation = blend === BLEND_ADD ? 'lighter' : 'source-over';
        ctx.globalAlpha = blend === BLEND_ADD || blend === BLEND_ALPHA ? c[o + 7]! / 255 : 1;
        if (op === OP_POLY) {
          ctx.fillStyle = this.style(col);
          ctx.beginPath();
          ctx.moveTo(f[off]!, f[off + 1]!);
          for (let k = 1; k < n; k++) ctx.lineTo(f[off + k * 2]!, f[off + k * 2 + 1]!);
          ctx.closePath();
          ctx.fill();
        } else if (op === OP_LINE) {
          ctx.strokeStyle = this.style(col);
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(f[off]! + 0.5, f[off + 1]! + 0.5);
          ctx.lineTo(f[off + 2]! + 0.5, f[off + 3]! + 0.5);
          ctx.stroke();
        } else if (op === OP_CIRCLE) {
          ctx.fillStyle = this.style(col);
          ctx.beginPath();
          ctx.arc(f[off]!, f[off + 1]!, Math.max(0.5, f[off + 2]!), 0, Math.PI * 2);
          ctx.fill();
        } else if (op === OP_RECT) {
          ctx.fillStyle = this.style(col);
          ctx.fillRect(f[off]!, f[off + 1]!, f[off + 2]!, f[off + 3]!);
        }
      }
    }
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
  }

  present(): void {
    this.tex.refresh();
  }
}

