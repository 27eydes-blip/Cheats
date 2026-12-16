import { SPECIES } from "../content/species";
import { ENT_STRIDE } from "../sim/constants";
import type { Camera } from "./camera";
import { bake } from "./pixelart";
import { SKY_BG } from "./palette";
import { CREATURE_DOT, CREATURE_SPRITES } from "./sprites";
import { CHUNK_PX, CHUNK_TILES, TILE_PX, TerrainPainter } from "./terrain";

interface Chunk {
  canvas: HTMLCanvasElement | OffscreenCanvas;
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
  img: ImageData;
  buf: Uint32Array;
  dirty: boolean;
}

export interface BrushCursor {
  tx: number;
  ty: number;
  radius: number;
  shape: "circle" | "square" | "spray";
  color: string;
}

function makeCanvas(w: number, h: number): HTMLCanvasElement | OffscreenCanvas {
  if (typeof OffscreenCanvas !== "undefined") return new OffscreenCanvas(w, h);
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return c;
}

/** Chunked tile renderer with dirty-rect repaint + sprite drawing. */
export class Renderer {
  readonly painter: TerrainPainter;
  readonly cw: number;
  readonly ch: number;
  private readonly chunks: Chunk[];
  private readonly sprites: { right: HTMLCanvasElement; left: HTMLCanvasElement }[][] = [];
  private readonly dots: string[] = [];
  /** Entity buffers: latest frame. */
  ents: Float32Array = new Float32Array(0);
  alpha = 1;
  cursor: BrushCursor | null = null;
  chunksRepaintedLastFrame = 0;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    w: number, h: number, seed: number,
    height: Float32Array, ground: Uint8Array, feature: Uint8Array,
  ) {
    this.painter = new TerrainPainter(w, h, seed, height, ground, feature);
    this.cw = Math.ceil(w / CHUNK_TILES);
    this.ch = Math.ceil(h / CHUNK_TILES);
    this.chunks = [];
    for (let k = 0; k < this.cw * this.ch; k++) {
      const canvas = makeCanvas(CHUNK_PX, CHUNK_PX);
      const ctx = canvas.getContext("2d") as CanvasRenderingContext2D;
      const img = ctx.createImageData(CHUNK_PX, CHUNK_PX);
      this.chunks.push({ canvas, ctx, img, buf: new Uint32Array(img.data.buffer), dirty: true });
    }
    for (const sp of SPECIES) {
      const frames = CREATURE_SPRITES[sp.key];
      this.sprites[sp.id] = frames.map((f) => ({ right: bake(f), left: bake(f, 1, true) }));
      this.dots[sp.id] = CREATURE_DOT[sp.key];
    }
  }

  get worldPxW() {
    return this.painter.w * TILE_PX;
  }

  get worldPxH() {
    return this.painter.h * TILE_PX;
  }

  /** Apply a tile diff from the worker and mark affected chunks (and neighbours for shading). */
  applyDiff(idx: Int32Array, ground: Uint8Array, height: Float32Array, feature: Uint8Array) {
    const p = this.painter;
    for (let k = 0; k < idx.length; k++) {
      const i = idx[k];
      p.ground[i] = ground[k];
      p.height[i] = height[k];
      p.feature[i] = feature[k];
      const x = i % p.w;
      const y = (i / p.w) | 0;
      const cx0 = Math.max(0, ((x - 1) / CHUNK_TILES) | 0);
      const cx1 = Math.min(this.cw - 1, ((x + 1) / CHUNK_TILES) | 0);
      const cy0 = Math.max(0, ((y - 1) / CHUNK_TILES) | 0);
      const cy1 = Math.min(this.ch - 1, ((y + 1) / CHUNK_TILES) | 0);
      for (let cy = cy0; cy <= cy1; cy++) for (let cx = cx0; cx <= cx1; cx++) this.chunks[cy * this.cw + cx].dirty = true;
    }
  }

  private paintChunk(k: number) {
    const c = this.chunks[k];
    const cx = k % this.cw;
    const cy = (k / this.cw) | 0;
    const p = this.painter;
    const tx0 = cx * CHUNK_TILES;
    const ty0 = cy * CHUNK_TILES;
    for (let ty = 0; ty < CHUNK_TILES; ty++) {
      const y = ty0 + ty;
      if (y >= p.h) break;
      for (let tx = 0; tx < CHUNK_TILES; tx++) {
        const x = tx0 + tx;
        if (x >= p.w) break;
        p.paintTile(c.buf, CHUNK_PX, tx * TILE_PX, ty * TILE_PX, x, y);
      }
    }
    c.ctx.putImageData(c.img, 0, 0);
    c.dirty = false;
  }

  /** Paint every chunk now (used during loading). Calls back with progress. */
  paintAll(onProgress?: (f: number) => void) {
    for (let k = 0; k < this.chunks.length; k++) {
      this.paintChunk(k);
      if (onProgress && k % 8 === 0) onProgress(k / this.chunks.length);
    }
  }

  draw(cam: Camera, dpr: number, time: number) {
    const ctx = this.canvas.getContext("2d")!;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.imageSmoothingEnabled = false;
    // Beyond the map edge is open abyssal sea, the same tone as the world's deepest water.
    ctx.fillStyle = SKY_BG;
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    const z = cam.zoom * dpr;
    const ox = (cam.viewW / 2) * dpr - cam.x * z;
    const oy = (cam.viewH / 2) * dpr - cam.y * z;

    const [wx0, wy0] = cam.screenToWorld(0, 0);
    const [wx1, wy1] = cam.screenToWorld(cam.viewW, cam.viewH);
    const cx0 = Math.max(0, Math.floor(wx0 / CHUNK_PX));
    const cy0 = Math.max(0, Math.floor(wy0 / CHUNK_PX));
    const cx1 = Math.min(this.cw - 1, Math.floor(wx1 / CHUNK_PX));
    const cy1 = Math.min(this.ch - 1, Math.floor(wy1 / CHUNK_PX));
    let budget = 12; // max chunk repaints per frame keeps brush strokes smooth
    let repainted = 0;
    for (let cy = cy0; cy <= cy1; cy++) {
      for (let cx = cx0; cx <= cx1; cx++) {
        const k = cy * this.cw + cx;
        const c = this.chunks[k];
        if (c.dirty && budget > 0) {
          this.paintChunk(k);
          budget--;
          repainted++;
        }
        const sx = Math.round(ox + cx * CHUNK_PX * z);
        const sy = Math.round(oy + cy * CHUNK_PX * z);
        const ex = Math.round(ox + (cx + 1) * CHUNK_PX * z);
        const ey = Math.round(oy + (cy + 1) * CHUNK_PX * z);
        ctx.drawImage(c.canvas, sx, sy, ex - sx, ey - sy);
      }
    }
    // Repaint offscreen dirty chunks lazily with leftover budget.
    if (budget > 0) {
      for (let k = 0; k < this.chunks.length && budget > 0; k++) {
        if (this.chunks[k].dirty) {
          this.paintChunk(k);
          budget--;
          repainted++;
        }
      }
    }
    this.chunksRepaintedLastFrame = repainted;

    this.drawEntities(ctx, ox, oy, z, wx0, wy0, wx1, wy1, time);
    this.drawCursor(ctx, ox, oy, z);
  }

  private drawEntities(
    ctx: CanvasRenderingContext2D, ox: number, oy: number, z: number,
    wx0: number, wy0: number, wx1: number, wy1: number, time: number,
  ) {
    const e = this.ents;
    const a = this.alpha;
    const n = e.length / ENT_STRIDE;
    const margin = 8;
    if (z < 1.6) {
      // Far LOD: tinted dots, batched by colour.
      const size = Math.max(1, Math.round(z * 3));
      for (let sp = 0; sp < this.dots.length; sp++) {
        ctx.fillStyle = this.dots[sp];
        for (let k = 0; k < n; k++) {
          const o = k * ENT_STRIDE;
          if (e[o + 4] !== sp) continue;
          const x = (e[o + 2] + (e[o] - e[o + 2]) * a) * TILE_PX;
          const y = (e[o + 3] + (e[o + 1] - e[o + 3]) * a) * TILE_PX;
          if (x < wx0 - margin || x > wx1 + margin || y < wy0 - margin || y > wy1 + margin) continue;
          ctx.fillRect(Math.round(ox + x * z - size / 2), Math.round(oy + y * z - size), size, size);
        }
      }
      return;
    }
    const s = Math.round(8 * z);
    const frameT = Math.floor(time / 220);
    for (let k = 0; k < n; k++) {
      const o = k * ENT_STRIDE;
      const x = (e[o + 2] + (e[o] - e[o + 2]) * a) * TILE_PX;
      const y = (e[o + 3] + (e[o + 1] - e[o + 3]) * a) * TILE_PX;
      if (x < wx0 - margin || x > wx1 + margin || y < wy0 - margin || y > wy1 + margin) continue;
      const sp = e[o + 4];
      const flags = e[o + 5];
      const moving = flags >> 1 === 0;
      const frames = this.sprites[sp];
      if (!frames) continue;
      const fr = frames[moving ? (frameT + k) & 1 : 0];
      const img = flags & 1 ? fr.left : fr.right;
      ctx.drawImage(img, Math.round(ox + x * z - s / 2), Math.round(oy + y * z - s * 0.8), s, s);
    }
  }

  private drawCursor(ctx: CanvasRenderingContext2D, ox: number, oy: number, z: number) {
    const c = this.cursor;
    if (!c) return;
    const r = c.radius;
    ctx.strokeStyle = c.color;
    ctx.lineWidth = Math.max(1, Math.round(z * 0.75));
    const px = (v: number) => v * TILE_PX * z;
    if (c.shape === "square") {
      const x0 = Math.floor(c.tx - r);
      const y0 = Math.floor(c.ty - r);
      const sz = Math.floor(c.tx + r) - x0 + 1;
      ctx.strokeRect(Math.round(ox + px(x0)), Math.round(oy + px(y0)), Math.round(px(sz)), Math.round(px(sz)));
    } else {
      ctx.beginPath();
      ctx.arc(ox + px(c.tx), oy + px(c.ty), Math.max(px(0.6), px(r + 0.5)), 0, Math.PI * 2);
      ctx.stroke();
    }
  }
}
