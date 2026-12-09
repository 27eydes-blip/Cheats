import type Phaser from 'phaser';
import { type Sprite, CMD_STRIDE, OP_CIRCLE, OP_CLIP, OP_LINE, OP_POLY, OP_RECT, OP_SPRITE, type DisplayList } from '../displaylist';
import { SoftRaster } from '../raster';
import type { RenderBackend } from './backend';

/** Software scanline raster into ImageData, uploaded through a Phaser CanvasTexture. */
/** takes over a text sprite (the HD text layer): it draws on the GPU instead of the raster */
export type HdSink = (s: Sprite, x: number, y: number) => void;

export class SoftBackend implements RenderBackend {
  readonly name = 'soft';
  /** when set, text sprites fully inside the clip go here instead of being blitted */
  hd: HdSink | null = null;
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
    this.allocated = false;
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
    for (const list of lists) drawList(r, list, this.hd);
  }

  present(): void {
    if (this.uploadDirect()) return;
    this.ctx.putImageData(this.image, 0, 0);
    this.tex.refresh();
  }

  /**
   * WebGL: hand the raster's bytes straight to the frame texture with texSubImage2D. The canvas
   * path (putImageData, then texImage2D from the canvas) copies the frame twice more and
   * reallocates the texture every frame; WebKit pays ~1 ms+ for it.
   */
  private uploadDirect(): boolean {
    const src = this.tex.source[0] as unknown as { glTexture?: { webGLTexture: WebGLTexture | null; pma: boolean; width: number; height: number } | null; renderer?: { gl?: WebGLRenderingContext } };
    const wrap = src?.glTexture;
    const gl = src?.renderer?.gl;
    if (!wrap?.webGLTexture || !gl || gl.isContextLost()) return false;
    const { width: w, height: h } = this.image;
    gl.activeTexture(gl.TEXTURE0);
    const prev = gl.getParameter(gl.TEXTURE_BINDING_2D) as WebGLTexture | null;
    gl.bindTexture(gl.TEXTURE_2D, wrap.webGLTexture);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, wrap.pma);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    const bytes = new Uint8Array(this.image.data.buffer, 0, w * h * 4);
    if (wrap.width !== w || wrap.height !== h || !this.allocated) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, bytes);
      wrap.width = w;
      wrap.height = h;
      this.allocated = true;
    } else {
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, bytes);
    }
    gl.bindTexture(gl.TEXTURE_2D, prev);
    return true;
  }
  private allocated = false;
}

export function drawList(r: SoftRaster, list: DisplayList, hd: HdSink | null = null): void {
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
        if (!s) break;
        const x = f[off]!;
        const y = f[off + 1]!;
        // unclipped, text may run off the screen edge (the canvas cuts it); under a clip it
        // goes to the GPU only if it is fully inside, else the raster clips it
        const full = r.cx0 === 0 && r.cy0 === 0 && r.cx1 === r.w - 1 && r.cy1 === r.h - 1;
        if (hd && s.text && (full || (x >= r.cx0 && y >= r.cy0 && x + s.w <= r.cx1 + 1 && y + s.h <= r.cy1 + 1))) hd(s, x, y);
        else r.blit(s, x, y);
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
