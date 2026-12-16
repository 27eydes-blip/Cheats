import { SPECIES } from "../content/species";
import { ENT_STRIDE, Ground } from "../sim/constants";
import type { Camera } from "./camera";
import { bake } from "./pixelart";
import { SKY_BG } from "./palette";
import { CREATURE_DOT, CREATURE_SPRITES, armed } from "./sprites";
import { ANIMAL } from "../content/animals";
import { animalFrame, F_IDLE, F_SLEEP } from "./animalart";
import { CityLayer } from "./cities";
import { CloudLayer, lightAt, nightAmplitude } from "./sky";
import { CHUNK_PX, CHUNK_TILES, FX_LAVA, FX_WATER, TILE_PX, TerrainPainter, paintFxTile } from "./terrain";
import type { TileDiff } from "../sim/protocol";

interface Chunk {
  canvas: HTMLCanvasElement | OffscreenCanvas;
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
  img: ImageData;
  buf: Uint32Array;
  dirty: boolean;
  /** FX_* bits found when last painted (0 = nothing animated in this chunk). */
  fx: number;
}

/** Visual options that the player can toggle. */
export interface RenderOptions {
  dayNight: boolean;
  clouds: boolean;
  animateWater: boolean;
  /** Lines between cities coloured by relation. */
  relations?: boolean;
  /** Polity colours, federations, legitimacy and backsliding warnings. */
  politics?: boolean;
  /** City name banners (default on; photo mode can hide them). */
  labels?: boolean;
}

/** Max cached animated-water layers (each is 2 × 128² RGBA ≈ 128 KB). */
const FX_CACHE_MAX = 96;
const FX_MIN_ZOOM = 1.5;
/** Sprite scale of animals and folk relative to the 4-px tile grid (keeps them in scale with buildings). */
export const ANIMAL_SCALE = 0.6;
export const FOLK_SCALE = 0.7;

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
  private readonly armedSprites: { right: HTMLCanvasElement; left: HTMLCanvasElement }[][] = [];
  readonly cities = new CityLayer();
  private readonly dots: string[] = [];
  /** Entity buffers: latest frame. */
  ents: Float32Array = new Float32Array(0);
  alpha = 1;
  cursor: BrushCursor | null = null;
  chunksRepaintedLastFrame = 0;
  options: RenderOptions = { dayNight: true, clouds: true, animateWater: true };
  /** Photo mode hides the brush cursor. */
  hideCursor = false;
  /** Current darkness after amplitude (0 day … ~0.7 night), for UI. */
  darkness = 0;
  private readonly fxCache = new Map<number, HTMLCanvasElement | OffscreenCanvas>();
  private readonly clouds: CloudLayer;
  /** Baked animal frames: key = ((sp * 4 + variant) * 8 + frame) * 4 + winter * 2 + left. */
  private readonly animalCache = new Map<number, HTMLCanvasElement | OffscreenCanvas>();

  private animalCanvas(sp: number, v: number, f: number, winter: number, left: number): HTMLCanvasElement | OffscreenCanvas {
    const key = ((sp * 4 + v) * 8 + f) * 4 + winter * 2 + left;
    let c = this.animalCache.get(key);
    if (!c) {
      const fr = animalFrame(sp, v, f, winter === 1);
      c = makeCanvas(fr.w, fr.h);
      const ctx = c.getContext("2d") as CanvasRenderingContext2D;
      const img = ctx.createImageData(fr.w, fr.h);
      const out = new Uint32Array(img.data.buffer);
      if (left) {
        for (let y = 0; y < fr.h; y++) for (let x = 0; x < fr.w; x++) out[y * fr.w + x] = fr.data[y * fr.w + fr.w - 1 - x];
      } else out.set(fr.data);
      ctx.putImageData(img, 0, 0);
      this.animalCache.set(key, c);
    }
    return c;
  }

  constructor(
    private readonly canvas: HTMLCanvasElement,
    w: number, h: number, seed: number,
    height: Float32Array, ground: Uint8Array, feature: Uint8Array, river: Uint8Array, cover: Uint8Array, road: Uint8Array,
  ) {
    this.painter = new TerrainPainter(w, h, seed, height, ground, feature, river, cover, road);
    this.clouds = new CloudLayer(seed, w * TILE_PX, h * TILE_PX);
    this.cw = Math.ceil(w / CHUNK_TILES);
    this.ch = Math.ceil(h / CHUNK_TILES);
    this.chunks = [];
    for (let k = 0; k < this.cw * this.ch; k++) {
      const canvas = makeCanvas(CHUNK_PX, CHUNK_PX);
      const ctx = canvas.getContext("2d") as CanvasRenderingContext2D;
      const img = ctx.createImageData(CHUNK_PX, CHUNK_PX);
      this.chunks.push({ canvas, ctx, img, buf: new Uint32Array(img.data.buffer), dirty: true, fx: 0 });
    }
    for (const sp of SPECIES) {
      const an = ANIMAL[sp.id];
      if (an) {
        this.dots[sp.id] = an.variants[0].body;
        continue;
      }
      const frames = CREATURE_SPRITES[sp.key];
      this.sprites[sp.id] = frames.map((f) => ({ right: bake(f), left: bake(f, 1, true) }));
      if (sp.kind === "folk") this.armedSprites[sp.id] = frames.map((f) => ({ right: bake(armed(f)), left: bake(armed(f), 1, true) }));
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
  applyDiff(d: TileDiff) {
    const p = this.painter;
    const { idx } = d;
    for (let k = 0; k < idx.length; k++) {
      const i = idx[k];
      p.ground[i] = d.ground[k];
      p.height[i] = d.height[k];
      p.feature[i] = d.feature[k];
      p.river[i] = d.river[k];
      p.cover[i] = d.cover[k];
      p.road[i] = d.road[k];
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
    c.fx = this.scanFx(k);
    this.fxCache.delete(k);
  }

  /** Which animated effects a chunk needs (cheap scan, no allocation). */
  private scanFx(k: number): number {
    const p = this.painter;
    const cx = (k % this.cw) * CHUNK_TILES;
    const cy = ((k / this.cw) | 0) * CHUNK_TILES;
    let bits = 0;
    for (let y = cy; y < Math.min(p.h, cy + CHUNK_TILES); y++)
      for (let x = cx; x < Math.min(p.w, cx + CHUNK_TILES); x++) {
        const i = y * p.w + x;
        const g = p.ground[i];
        if (g === Ground.Lava) bits |= FX_LAVA;
        else if (g <= Ground.Shallow || p.river[i]) bits |= FX_WATER;
        if (bits === 3) return bits;
      }
    return bits;
  }

  /** Two animation frames side by side for one chunk, built lazily and cached (LRU). */
  private fxFor(k: number): HTMLCanvasElement | OffscreenCanvas {
    const hit = this.fxCache.get(k);
    if (hit) {
      this.fxCache.delete(k);
      this.fxCache.set(k, hit);
      return hit;
    }
    const canvas = makeCanvas(CHUNK_PX * 2, CHUNK_PX);
    const ctx = canvas.getContext("2d") as CanvasRenderingContext2D;
    const img = ctx.createImageData(CHUNK_PX * 2, CHUNK_PX);
    const buf = new Uint32Array(img.data.buffer);
    const p = this.painter;
    const tx0 = (k % this.cw) * CHUNK_TILES;
    const ty0 = ((k / this.cw) | 0) * CHUNK_TILES;
    for (let f = 0; f < 2; f++)
      for (let ty = 0; ty < CHUNK_TILES && ty0 + ty < p.h; ty++)
        for (let tx = 0; tx < CHUNK_TILES && tx0 + tx < p.w; tx++)
          paintFxTile(p, buf, CHUNK_PX * 2, f * CHUNK_PX + tx * TILE_PX, ty * TILE_PX, tx0 + tx, ty0 + ty, f);
    ctx.putImageData(img, 0, 0);
    this.fxCache.set(k, canvas);
    if (this.fxCache.size > FX_CACHE_MAX) this.fxCache.delete(this.fxCache.keys().next().value!);
    return canvas;
  }

  /** Paint every chunk now (used during loading). Calls back with progress. */
  paintAll(onProgress?: (f: number) => void) {
    for (let k = 0; k < this.chunks.length; k++) {
      this.paintChunk(k);
      if (onProgress && k % 8 === 0) onProgress(k / this.chunks.length);
    }
  }

  /**
   * @param time real time (ms) for purely cosmetic animation
   * @param worldTicks simulation time (ticks, fractional) for clouds and the day cycle
   */
  draw(cam: Camera, dpr: number, time: number, worldTicks = 0, speed = 1) {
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

    const opts = this.options;
    // Classic 2-frame pixel animation: one draw per chunk (a cross-fade would cost two).
    const frame = opts.animateWater ? Math.floor(time / 420) & 1 : 0;
    const showFx = cam.zoom >= FX_MIN_ZOOM;
    if (showFx) this.drawFx(ctx, ox, oy, z, cx0, cy0, cx1, cy1, frame, 0);

    const W = this.canvas.width;
    const H = this.canvas.height;
    this.cities.season = Math.floor((((worldTicks % 1200) + 1200) % 1200) / 300);
    this.cities.worldTicks = worldTicks;
    this.cities.drawCities(ctx, ox, oy, z, cam.zoom, dpr, W, H, time);
    this.drawEntities(ctx, ox, oy, z, wx0, wy0, wx1, wy1, time);
    this.cities.drawSmoke(ctx, ox, oy, z, cam.zoom, time);
    this.cities.drawWeather(ctx, ox, oy, z, cam.zoom, time);

    if (opts.clouds) {
      const fade = Math.min(1, Math.max(0, (3.2 - cam.zoom) / 1.6));
      this.clouds.draw(ctx, ox, oy, z, worldTicks, fade, this.canvas.width, this.canvas.height);
    }

    // Day / night: multiply a tint over the world, then add glows for things that shine.
    const light = lightAt(worldTicks, opts.dayNight ? nightAmplitude(speed) : 0);
    this.darkness = light.darkness;
    // A translucent source-over wash is much cheaper than a "multiply" blend on weak GPUs.
    if (light.alpha > 0.01) {
      ctx.fillStyle = `rgba(${light.rgb[0]},${light.rgb[1]},${light.rgb[2]},${light.alpha.toFixed(3)})`;
      ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    }
    if (light.darkness > 0.15) {
      ctx.globalCompositeOperation = "lighter";
      if (showFx) this.drawFx(ctx, ox, oy, z, cx0, cy0, cx1, cy1, frame, FX_LAVA, light.darkness);
      this.drawGlows(ctx, ox, oy, z, light.darkness, time);
      if (z >= 1.6) this.drawAnimalGlows(ctx, ox, oy, z, light.darkness, time);
      this.cities.drawLights(ctx, ox, oy, z, cam.zoom, light.darkness, time);
      ctx.globalCompositeOperation = "source-over";
    }
    this.cities.drawRelations(ctx, ox, oy, z, dpr, time);
    this.cities.drawPolitics(ctx, ox, oy, z, dpr, time);
    if (opts.labels !== false) this.cities.drawLabels(ctx, ox, oy, z, cam.zoom, dpr, W, H, time);
    if (!this.hideCursor) this.drawCursor(ctx, ox, oy, z);
  }

  /** Draw the current animation frame of each visible animated chunk. */
  private drawFx(
    ctx: CanvasRenderingContext2D, ox: number, oy: number, z: number,
    cx0: number, cy0: number, cx1: number, cy1: number, frame: number, only: number, strength = 1,
  ) {
    ctx.globalAlpha = strength;
    for (let cy = cy0; cy <= cy1; cy++) {
      for (let cx = cx0; cx <= cx1; cx++) {
        const k = cy * this.cw + cx;
        const c = this.chunks[k];
        if (!c.fx || c.dirty || (only && !(c.fx & only))) continue;
        const fx = this.fxFor(k);
        const sx = Math.round(ox + cx * CHUNK_PX * z);
        const sy = Math.round(oy + cy * CHUNK_PX * z);
        const w = Math.round(ox + (cx + 1) * CHUNK_PX * z) - sx;
        const h = Math.round(oy + (cy + 1) * CHUNK_PX * z) - sy;
        ctx.drawImage(fx, frame * CHUNK_PX, 0, CHUNK_PX, CHUNK_PX, sx, sy, w, h);
      }
    }
    ctx.globalAlpha = 1;
  }

  /** Night glows: Emberfox tails shine at dusk. */
  private drawGlows(ctx: CanvasRenderingContext2D, ox: number, oy: number, z: number, darkness: number, time: number) {
    const e = this.ents;
    const a = this.alpha;
    const fox = SPECIES.findIndex((s) => s.key === "emberfox");
    const r = Math.max(2, Math.round(z * 2.5));
    ctx.fillStyle = `rgba(255,140,50,${(0.35 + 0.15 * Math.sin(time * 0.006)) * darkness})`;
    for (let o = 0; o < e.length; o += ENT_STRIDE) {
      if (e[o + 4] !== fox) continue;
      const x = (e[o + 2] + (e[o] - e[o + 2]) * a) * TILE_PX;
      const y = (e[o + 3] + (e[o + 1] - e[o + 3]) * a) * TILE_PX;
      const sx = Math.round(ox + x * z);
      const sy = Math.round(oy + y * z - r);
      if (sx < -r || sy < -r || sx > this.canvas.width + r || sy > this.canvas.height + r) continue;
      ctx.fillRect(sx - r, sy - r, r * 2, r * 2);
    }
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
          if (e[o + 4] !== sp || e[o + 5] & 512) continue;
          const x = (e[o + 2] + (e[o] - e[o + 2]) * a) * TILE_PX;
          const y = (e[o + 3] + (e[o + 1] - e[o + 3]) * a) * TILE_PX;
          if (x < wx0 - margin || x > wx1 + margin || y < wy0 - margin || y > wy1 + margin) continue;
          ctx.fillRect(Math.round(ox + x * z - size / 2), Math.round(oy + y * z - size), size, size);
        }
      }
      return;
    }
    // Entities share the cities' scale: a deer is about as big as a cottage, a person a little smaller.
    const s = Math.round(8 * z * FOLK_SCALE);
    const za = z * ANIMAL_SCALE;
    const frameT = Math.floor(time / 220);
    const walkT = Math.floor(time / 140);
    for (let k = 0; k < n; k++) {
      const o = k * ENT_STRIDE;
      const x = (e[o + 2] + (e[o] - e[o + 2]) * a) * TILE_PX;
      const y = (e[o + 3] + (e[o + 1] - e[o + 3]) * a) * TILE_PX;
      if (x < wx0 - margin || x > wx1 + margin || y < wy0 - margin || y > wy1 + margin) continue;
      const sp = e[o + 4];
      const flags = e[o + 5];
      const moving = (flags & 2) === 0;
      const role = (flags >> 2) & 7;
      const an = ANIMAL[sp];
      if (an && !role) {
        if (flags & 512) continue; // migrated away for the winter
        const asleep = (flags & 128) !== 0;
        const f = asleep ? F_SLEEP : moving ? (walkT + k) & 3 : ((frameT + k) % 7 === 0 ? 0 : F_IDLE);
        const img = this.animalCanvas(sp, (flags >> 5) & 3, f, an.winter === "coat" && flags & 256 ? 1 : 0, flags & 1);
        const w = img.width * za;
        const hh = img.height * za;
        const sx = Math.round(ox + x * z - w / 2);
        let sy = Math.round(oy + y * z - hh + za);
        if (an.move === "air" && moving && !asleep) {
          // Flyers: a soft shadow on the ground, the bird a little above it.
          ctx.fillStyle = "rgba(0,0,0,0.22)";
          ctx.fillRect(Math.round(ox + x * z - w * 0.25), Math.round(oy + y * z), Math.round(w * 0.5), Math.max(1, Math.round(z)));
          sy -= Math.round(6 * z);
        }
        ctx.drawImage(img, sx, sy, Math.round(w), Math.round(hh));
        if (asleep && (frameT + k) % 6 < 3 && z >= 2.5) {
          ctx.fillStyle = "#e8f0ff";
          const zz = Math.max(1, Math.round(z * 0.75));
          const bx = sx + Math.round(w * 0.7) + ((frameT + k) % 3) * zz;
          const by = sy - ((frameT + k) % 3) * zz * 2;
          ctx.fillRect(bx, by, zz * 3, zz);
          ctx.fillRect(bx + zz * 2, by + zz, zz, zz);
          ctx.fillRect(bx + zz, by + zz * 2, zz, zz);
          ctx.fillRect(bx, by + zz * 3, zz * 3, zz);
        }
        continue;
      }
      const frames = role === 3 || role === 4 ? this.armedSprites[sp] ?? this.sprites[sp] : this.sprites[sp];
      if (!frames) continue;
      const fr = frames[moving ? (frameT + k) & 1 : 0];
      const img = flags & 1 ? fr.left : fr.right;
      ctx.drawImage(img, Math.round(ox + x * z - s / 2), Math.round(oy + y * z - s * 0.8), s, s);
    }
  }

  /** Glowing animals (lanternwings) light up at night. */
  private drawAnimalGlows(ctx: CanvasRenderingContext2D, ox: number, oy: number, z: number, darkness: number, time: number) {
    const e = this.ents;
    const n = e.length / ENT_STRIDE;
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    for (let k = 0; k < n; k++) {
      const o = k * ENT_STRIDE;
      const an = ANIMAL[e[o + 4]];
      if (!an?.glow || e[o + 5] & 512) continue;
      const v = an.variants[(e[o + 5] >> 5) & 3];
      const x = ox + e[o] * TILE_PX * z;
      const y = oy + e[o + 1] * TILE_PX * z - 8 * z;
      const r = (3 + Math.sin(time / 200 + k)) * z;
      ctx.globalAlpha = 0.35 * darkness;
      ctx.fillStyle = v.accent;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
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
