import type Phaser from 'phaser';
import { CMD_STRIDE, OP_CIRCLE, OP_CLIP, OP_LINE, OP_POLY, OP_RECT, OP_SPRITE, type DisplayList } from '../displaylist';
import { SoftRaster } from '../raster';
import type { RenderBackend } from './backend';

/** Software scanline raster into ImageData, uploaded through a Phaser CanvasTexture. */
export class SoftBackend implements RenderBackend {
  readonly name = 'soft';
  private image!: ImageData;
  private raster!: SoftRaster;
  private ctx: CanvasRenderingContext2D;

  constructor(
    private readonly tex: Phaser.Textures.CanvasTexture,
    /** a transparent straight-alpha layer (the HUD) instead of an opaque frame */
    private readonly straight = false,
  ) {
    this.ctx = tex.getContext();
    this.resize(tex.width, tex.height);
  }

  resize(w: number, h: number): void {
    this.image = this.ctx.createImageData(w, h);
    this.raster = new SoftRaster(w, h, new Uint32Array(this.image.data.buffer));
    this.raster.straight = this.straight;
  }

  get pixels(): Uint32Array {
    return this.raster.buf;
  }

  draw(lists: readonly DisplayList[], clearCol: number): void {
    const r = this.raster;
    r.unclip();
    r.clear(clearCol);
    for (const list of lists) drawList(r, list);
  }

  present(): void {
    this.ctx.putImageData(this.image, 0, 0);
    this.tex.refresh();
  }
}

export function drawList(r: SoftRaster, list: DisplayList): void {
  const c = list.cmd;
  const f = list.f;
  for (let i = 0; i < list.nCmd; i++) {
    const o = i * CMD_STRIDE;
    const op = c[o]!;
    const off = c[o + 1]!;
    const n = c[o + 2]!;
    const a = c[o + 3]!;
    const blend = c[o + 6]!;
    const alpha = c[o + 7]!;
    switch (op) {
      case OP_POLY:
        r.fillPoly(f, off, n, a, c[o + 4]!, c[o + 5]!, blend, alpha);
        break;
      case OP_LINE:
        r.line(f[off]!, f[off + 1]!, f[off + 2]!, f[off + 3]!, a, blend, alpha);
        break;
      case OP_CIRCLE:
        r.circle(f[off]!, f[off + 1]!, f[off + 2]!, a, blend, alpha, c[o + 4]!, c[o + 5]!);
        break;
      case OP_RECT:
        r.rect(f[off]!, f[off + 1]!, f[off + 2]!, f[off + 3]!, a, blend, alpha);
        break;
      case OP_SPRITE: {
        const s = list.sprites[n];
        if (s) r.blit(s, f[off]!, f[off + 1]!);
        break;
      }
      case OP_CLIP:
        r.clip(f[off]!, f[off + 1]!, f[off + 2]!, f[off + 3]!);
        break;
      default:
        break;
    }
  }
  r.unclip();
}
