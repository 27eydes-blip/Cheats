import { PEOPLES } from "../content/peoples";
import { Cover } from "../sim/seasons";
import { BaseArt } from "./bases";
import { drawEffects, drawFires, shakeOf } from "./forcefx";
import { Territory } from "./territory";
import { pixelHalo } from "./halo";
import { SPECIES } from "../content/species";
import { ENT_STRIDE, Feature, Ground } from "../sim/constants";
import { seasonOf } from "../sim/calendar";
import type { Camera } from "./camera";
import { bake } from "./pixelart";
import { SKY_BG } from "./palette";
import { CREATURE_DOT, CREATURE_SPRITES } from "./sprites";
import { FOLK_CX, FOLK_FEET, FOLK_H, FOLK_W, F_SWING, folkFrame } from "./folkart";
import { type Load, flagLoad, flagLook, flagSwing, flagTool } from "../content/folklook";
import { ANIMAL } from "../content/animals";
import { F_IDLE, F_SLEEP } from "./animalart";
import { microFrame } from "./microart";
import { CityLayer } from "./cities";
import { WarLayer } from "./warunits";
import { WARSHIP_SPECIES } from "../content/species";
import type { UnitKind } from "./warart";
import { behindBuilding } from "./townfolk";
import { CloudLayer, lightAt, nightAmplitude } from "./sky";
import { CHUNK_PX, CHUNK_TILES, FX_LAVA, FX_WATER, TILE_PX, TerrainPainter, paintFxTile } from "./terrain";
import type { TileDiff } from "../sim/protocol";

interface Chunk {
  canvas: HTMLCanvasElement | OffscreenCanvas;
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
  img: ImageData;
  buf: Uint32Array;
  dirty: boolean;
  painted?: boolean;
  /** Only ground cover changed (seasons): repainted gradually, see draw. */
  soon?: boolean;
  /** FX_* bits found when last painted (0 = nothing animated in this chunk). */
  fx: number;
  /** Tiles (local index ty*CHUNK_TILES+tx) to repaint on their own, without redoing the chunk. */
  tiles?: number[];
  /** Marks for `tiles`, so a tile is listed once. */
  tileMark?: Uint8Array;
  /** Water or lava may have changed: rescan animated effects after the repaint. */
  fxStale?: boolean;
  /** A whole repaint in progress: the next tile row to paint (0 = not started). */
  row?: number;
}

/** Past this many changed tiles a chunk is repainted whole (cheaper than tile by tile). */
const PARTIAL_MAX = 420;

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
  /** Country borders (default on). */
  borders?: boolean;
}

/** Max cached animated-water layers (each is 2 × 128² RGBA ≈ 128 KB). */
const FX_CACHE_MAX = 96;
const FX_MIN_ZOOM = 1.5;

export interface BrushCursor {
  tx: number;
  ty: number;
  radius: number;
  shape: "circle" | "square" | "spray";
  color: string;
}

/** Right- and left-facing canvases for one citizen frame. */
function folkCanvases(px: Uint32Array): { right: HTMLCanvasElement; left: HTMLCanvasElement } {
  const mk = (flip: boolean) => {
    const c = document.createElement("canvas");
    c.width = FOLK_W;
    c.height = FOLK_H;
    const ctx = c.getContext("2d")!;
    const img = ctx.createImageData(FOLK_W, FOLK_H);
    const out = new Uint32Array(img.data.buffer);
    for (let y = 0; y < FOLK_H; y++) for (let x = 0; x < FOLK_W; x++) out[y * FOLK_W + x] = px[y * FOLK_W + (flip ? FOLK_W - 1 - x : x)];
    ctx.putImageData(img, 0, 0);
    return c;
  };
  return { right: mk(false), left: mk(true) };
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
  readonly territory: Territory;
  /** Burning tiles and active god-made effects, from the latest frame. */
  fires: Int32Array<ArrayBufferLike> = new Int32Array(0);
  fx: Float32Array<ArrayBufferLike> = new Float32Array(0);
  private soonCursor = 0;
  private offCursor = 0;
  private readonly sprites: { right: HTMLCanvasElement; left: HTMLCanvasElement }[][] = [];
  /** Species id → people index, for folk species. */
  private readonly folkPeople: number[] = [];
  /** Baked people: key = ((((((sp * 64 + look) * 8 + tool) * 4 + frame) * 2 + helm) * 8 + load) * 4 + court). */
  private readonly folkCache = new Map<number, { right: HTMLCanvasElement; left: HTMLCanvasElement }>();

  /** New people sprites baked this frame (capped, so zooming into a big town never stalls). */
  private bakedThisFrame = 0;

  /** court: 0 anyone, 1 the ruler, 2 the ruler rallying troops (war banner), 3 a royal guard. */
  private folkCanvas(sp: number, look: number, tool: number, frame: number, helm: number, load = 0, court = 0): { right: HTMLCanvasElement; left: HTMLCanvasElement } {
    const key = (((((sp * 64 + look) * 8 + tool) * 4 + frame) * 2 + helm) * 8 + load) * 4 + court;
    let c = this.folkCache.get(key);
    if (!c) {
      // Over budget: this frame shows the plain look (always baked first) and bakes next frame.
      if (this.bakedThisFrame >= 12 && look !== 0 && !court) return this.folkCanvas(sp, 0, tool, frame, helm, load);
      this.bakedThisFrame++;
      c = folkCanvases(folkFrame(this.folkPeople[sp], frame, {
        look, tool, helm: helm === 1 || court === 3, load: load as Load, ruler: court === 1 || court === 2, rally: court === 2, guard: court === 3,
      }));
      this.folkCache.set(key, c);
    }
    return c;
  }
  readonly cities = new CityLayer();
  private readonly dots: string[] = [];
  private readonly war = new WarLayer();
  private readonly bases = new BaseArt();
  /** Machines of war seen this frame (entity slots in this.ents), drawn at full resolution. */
  private forceKs: number[] = [];
  /** The day/night wash of the last frame, reapplied to the full-resolution machines. */
  private tint: { rgb: number[]; alpha: number } = { rgb: [0, 0, 0], alpha: 0 };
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
  /** Debug/screenshot hook: shifts only the time of day, not the season. */
  lightOffset = 0;
  private readonly fxCache = new Map<number, HTMLCanvasElement | OffscreenCanvas>();
  private readonly clouds: CloudLayer;
  /** Baked animal frames: key = ((sp * 4 + variant) * 8 + frame) * 4 + winter * 2 + left. */
  private readonly animalCache = new Map<number, HTMLCanvasElement | OffscreenCanvas>();

  private animalCanvas(sp: number, v: number, f: number, winter: number, left: number): HTMLCanvasElement | OffscreenCanvas {
    const key = ((sp * 4 + v) * 8 + f) * 4 + winter * 2 + left;
    let c = this.animalCache.get(key);
    if (!c) {
      const fr = microFrame(sp, v, f, winter === 1);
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
    this.territory = new Territory(w, h, (tx, ty) => ground[ty * w + tx] > Ground.Shallow);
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
      if (sp.kind === "folk" && sp.people !== undefined) {
        this.folkPeople[sp.id] = sp.people;
      } else if (sp.id >= WARSHIP_SPECIES && sp.id < WARSHIP_SPECIES + 3) {
        // Warships, aircraft and war machines: render/warunits.ts.
      } else {
        const frames = CREATURE_SPRITES[sp.key];
        this.sprites[sp.id] = frames.map((f) => ({ right: bake(f), left: bake(f, 1, true) }));
      }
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
      if (p.ground[i] === d.ground[k] && p.height[i] === d.height[k] && p.feature[i] === d.feature[k] && p.river[i] === d.river[k] && p.cover[i] === d.cover[k] && p.road[i] === d.road[k]) continue;
      // A whole tree reaches two tiles aside and three up; anything else only shades its neighbours.
      const tree = p.feature[i] === Feature.Tree || d.feature[k] === Feature.Tree;
      // The animated layer (foam, glints, lava) reads ground, rivers and ice only.
      const fxChange = p.ground[i] !== d.ground[k] || p.river[i] !== d.river[k] || (p.cover[i] !== d.cover[k] && (p.cover[i] === Cover.Ice || d.cover[k] === Cover.Ice));
      const x = i % p.w;
      const y = (i / p.w) | 0;
      const far = p.height[i] !== d.height[k] || p.river[i] !== d.river[k];
      const [tx0, ty0, tx1, ty1] = p.touched(x, y, tree, far);
      p.ground[i] = d.ground[k];
      p.height[i] = d.height[k];
      p.feature[i] = d.feature[k];
      p.river[i] = d.river[k];
      p.cover[i] = d.cover[k];
      p.road[i] = d.road[k];
      p.invalidate(x, y);
      const cx0 = (tx0 / CHUNK_TILES) | 0;
      const cx1 = (tx1 / CHUNK_TILES) | 0;
      const cy0 = (ty0 / CHUNK_TILES) | 0;
      const cy1 = (ty1 / CHUNK_TILES) | 0;
      for (let cy = cy0; cy <= cy1; cy++)
        for (let cx = cx0; cx <= cx1; cx++) {
          const c = this.chunks[cy * this.cw + cx];
          if (fxChange) c.fxStale = true;
          // A chunk never painted, or already due for a whole repaint, needs nothing more
          // (unless that repaint is under way: rows already done must catch this change too).
          if ((c.dirty && !c.row) || !c.painted) {
            c.dirty = true;
            continue;
          }
          // Only the changed tiles are repainted (a felled tree, a road, a field).
          const list = (c.tiles ??= []);
          const mark = (c.tileMark ??= new Uint8Array(CHUNK_TILES * CHUNK_TILES));
          for (let yy = Math.max(ty0, cy * CHUNK_TILES); yy <= Math.min(ty1, cy * CHUNK_TILES + CHUNK_TILES - 1); yy++)
            for (let xx = Math.max(tx0, cx * CHUNK_TILES); xx <= Math.min(tx1, cx * CHUNK_TILES + CHUNK_TILES - 1); xx++) {
              const l = (yy - cy * CHUNK_TILES) * CHUNK_TILES + (xx - cx * CHUNK_TILES);
              if (mark[l]) continue;
              mark[l] = 1;
              list.push(l);
            }
          if (list.length > PARTIAL_MAX) {
            c.dirty = true;
            c.row = 0;
            this.clearTiles(c);
          }
        }
    }
  }

  private clearTiles(c: Chunk) {
    if (!c.tiles) return;
    for (const l of c.tiles) c.tileMark![l] = 0;
    c.tiles.length = 0;
  }

  /** Repaint only the changed tiles of a chunk, and upload just that rectangle. */
  private paintTiles(k: number) {
    const c = this.chunks[k];
    const list = c.tiles!;
    const p = this.painter;
    const tx0 = (k % this.cw) * CHUNK_TILES;
    const ty0 = ((k / this.cw) | 0) * CHUNK_TILES;
    let minX = CHUNK_TILES;
    let minY = CHUNK_TILES;
    let maxX = -1;
    let maxY = -1;
    for (const l of list) {
      const tx = l % CHUNK_TILES;
      const ty = (l / CHUNK_TILES) | 0;
      p.paintTile(c.buf, CHUNK_PX, tx * TILE_PX, ty * TILE_PX, tx0 + tx, ty0 + ty);
      if (tx < minX) minX = tx;
      if (ty < minY) minY = ty;
      if (tx > maxX) maxX = tx;
      if (ty > maxY) maxY = ty;
    }
    this.clearTiles(c);
    if (maxX >= 0) c.ctx.putImageData(c.img, 0, 0, minX * TILE_PX, minY * TILE_PX, (maxX - minX + 1) * TILE_PX, (maxY - minY + 1) * TILE_PX);
    if (c.fxStale) {
      c.fx = this.scanFx(k);
      this.fxCache.delete(k);
      c.fxStale = false;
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
    c.row = 0;
    c.painted = true;
    c.fxStale = false;
    this.clearTiles(c);
    c.fx = this.scanFx(k);
    this.fxCache.delete(k);
  }

  /**
   * Continue a chunk's whole repaint, row by row, until `deadline` (at least two rows). Each
   * finished stretch is uploaded at once. Returns true when the chunk is done.
   */
  private paintRows(k: number, deadline: number): boolean {
    const c = this.chunks[k];
    const p = this.painter;
    const tx0 = (k % this.cw) * CHUNK_TILES;
    const ty0 = ((k / this.cw) | 0) * CHUNK_TILES;
    const r0 = c.row ?? 0;
    let r = r0;
    while (r < CHUNK_TILES && (r - r0 < 2 || performance.now() < deadline)) {
      const y = ty0 + r;
      if (y < p.h) for (let tx = 0; tx < CHUNK_TILES && tx0 + tx < p.w; tx++) p.paintTile(c.buf, CHUNK_PX, tx * TILE_PX, r * TILE_PX, tx0 + tx, y);
      r++;
    }
    c.ctx.putImageData(c.img, 0, 0, 0, r0 * TILE_PX, CHUNK_PX, (r - r0) * TILE_PX);
    if (r < CHUNK_TILES) {
      c.row = r;
      return false;
    }
    c.row = 0;
    c.dirty = false;
    c.fxStale = false;
    c.fx = this.scanFx(k);
    this.fxCache.delete(k);
    // Changes that came in while it was under way are repainted on their own.
    return true;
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
  /** Low-res world buffer: one buffer pixel = one logical (texture) pixel. */
  private pix: HTMLCanvasElement | OffscreenCanvas | null = null;
  /**
   * Optional on-screen canvas under the main one. When set (and `single` is off), close zoom
   * draws the world into it at one canvas pixel per logical pixel and lets the browser's
   * compositor scale it up with crisp edges, instead of rasterising a full device-resolution
   * copy every frame (the biggest cost on high-DPI phones). The main canvas then carries only
   * what needs full resolution: military units, lines, labels and the cursor.
   */
  worldLayer: HTMLCanvasElement | null = null;
  /** Force the one-canvas path (photos: the picture must hold the whole world). */
  single = false;
  private layerCss = "";

  /**
   * Draw a frame. When a logical pixel covers at least one device pixel, the whole world
   * (terrain, cities, creatures, weather, night and lights) is drawn into a low-res buffer at
   * one buffer pixel per logical pixel, then scaled up by a whole number of device pixels.
   * That puts every sprite on the terrain's pixel grid; nothing can be finer or misaligned.
   * Text and UI overlays (labels, relation lines, brush cursor) are drawn at full resolution.
   *
   * @param time real time (ms) for purely cosmetic animation
   * @param worldTicks simulation time (ticks, fractional) for clouds and the day cycle
   */
  draw(cam: Camera, dpr: number, time: number, worldTicks = 0, speed = 1) {
    const ctx = this.canvas.getContext("2d")!;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.imageSmoothingEnabled = false;
    const W = this.canvas.width;
    const H = this.canvas.height;
    const raw = cam.zoom * dpr;
    // Device px per logical px: whole numbers from 1 up (the camera snaps the same way).
    const k = raw >= 1 ? Math.round(raw) : raw;
    const layer = k >= 1 && !this.single ? this.worldLayer : null;
    if (layer) {
      ctx.clearRect(0, 0, W, H);
    } else {
      // Beyond the map edge is open abyssal sea, the same tone as the world's deepest water.
      ctx.fillStyle = SKY_BG;
      ctx.fillRect(0, 0, W, H);
      if (this.worldLayer && this.layerCss !== "none") {
        this.worldLayer.style.display = "none";
        this.layerCss = "none";
      }
    }
    const zoom = k / dpr;
    // Screen mapping (device px) shared by the world blit and the overlays.
    const ox = W / 2 - cam.x * k;
    const oy = H / 2 - cam.y * k;
    const wx0 = cam.x - W / 2 / k;
    const wy0 = cam.y - H / 2 / k;
    const wx1 = cam.x + W / 2 / k;
    const wy1 = cam.y + H / 2 / k;
    if (k >= 1) {
      const tx0 = Math.floor(wx0);
      const ty0 = Math.floor(wy0);
      const bw = Math.ceil(W / k) + 2;
      const bh = Math.ceil(H / k) + 2;
      if (layer) {
        if (layer.width !== bw || layer.height !== bh) {
          layer.width = bw;
          layer.height = bh;
        }
      } else if (!this.pix || this.pix.width < bw || this.pix.height < bh) {
        this.pix = makeCanvas(Math.max(bw, this.pix?.width ?? 0), Math.max(bh, this.pix?.height ?? 0));
      }
      const buf = layer ?? this.pix!;
      const bctx = buf.getContext("2d") as CanvasRenderingContext2D;
      bctx.setTransform(1, 0, 0, 1, 0, 0);
      bctx.imageSmoothingEnabled = false;
      bctx.fillStyle = SKY_BG;
      bctx.fillRect(0, 0, bw, bh);
      this.drawWorld(bctx, -tx0, -ty0, 1, zoom, 1, bw, bh, tx0, ty0, tx0 + bw, ty0 + bh, time, worldTicks, speed);
      const shake = shakeOf(this.fx, time) * k;
      const lx = Math.round(ox + tx0 * k) + shake;
      const ly = Math.round(oy + ty0 * k);
      if (layer) {
        // Device px -> CSS px; the compositor does the ×k upscale.
        const css = `translate(${lx / dpr}px,${ly / dpr}px) scale(${k / dpr})`;
        if (css !== this.layerCss) {
          layer.style.transform = css;
          if (this.layerCss === "none" || !this.layerCss) layer.style.display = "block";
          this.layerCss = css;
        }
      } else {
        ctx.drawImage(buf, 0, 0, bw, bh, lx, ly, bw * k, bh * k);
      }
      this.drawForces(ctx, ox, oy, k, time);
    } else {
      this.forceKs = [];
      this.drawWorld(ctx, ox, oy, k, zoom, dpr, W, H, wx0, wy0, wx1, wy1, time, worldTicks, speed);
    }
    this.cities.drawRelations(ctx, ox, oy, k, dpr, time);
    this.cities.drawWars(ctx, ox, oy, k, dpr, time, (id) => {
      const c = this.cities.view?.cities.find((q) => q.id === id);
      return (c && this.territory.colorOf.get(c.pol >= 0 ? 1000 + c.pol : c.id)) ?? (c ? PEOPLES[c.ruler].palette.banner[0] : "#c83232");
    });
    this.cities.drawPolitics(ctx, ox, oy, k, dpr, time);
    if (this.options.labels !== false) this.cities.drawLabels(ctx, ox, oy, k, zoom, dpr, W, H, time);
    if (!this.hideCursor) this.drawCursor(ctx, ox, oy, k);
  }

  /** Everything that lives in the world, in draw order (into the pixel buffer when zoomed in). */
  private drawWorld(
    ctx: CanvasRenderingContext2D, ox: number, oy: number, z: number, zoom: number, dpr: number, W: number, H: number,
    wx0: number, wy0: number, wx1: number, wy1: number, time: number, worldTicks: number, speed: number,
  ) {
    const cx0 = Math.max(0, Math.floor(wx0 / CHUNK_PX));
    const cy0 = Math.max(0, Math.floor(wy0 / CHUNK_PX));
    const cx1 = Math.min(this.cw - 1, Math.floor(wx1 / CHUNK_PX));
    const cy1 = Math.min(this.ch - 1, Math.floor(wy1 / CHUNK_PX));
    // Repaints are spread over frames: at most 12 chunks, and no more than ~4 ms once the first
    // is done (a stale chunk still shows its last picture). Chunks never painted always go.
    let budget = 12;
    let repainted = 0;
    const t0 = performance.now();
    const soonVisible: number[] = [];
    for (let cy = cy0; cy <= cy1; cy++) {
      for (let cx = cx0; cx <= cx1; cx++) {
        const k = cy * this.cw + cx;
        const c = this.chunks[k];
        if (!c.dirty && c.soon) soonVisible.push(k);
        if (!c.dirty && c.tiles?.length) this.paintTiles(k);
        if (c.dirty && !c.painted) {
          // Nothing to show yet: paint it now.
          this.paintChunk(k);
          c.soon = false;
          repainted++;
        } else if (c.dirty && budget > 0 && performance.now() - t0 < 4) {
          // Stale but painted: repaint a few rows at a time, so scrolling onto a changed area
          // never costs a whole chunk (30+ ms on a phone) in one frame.
          if (this.paintRows(k, t0 + 4)) repainted++;
          budget--;
        }
        const sx = Math.round(ox + cx * CHUNK_PX * z);
        const sy = Math.round(oy + cy * CHUNK_PX * z);
        const ex = Math.round(ox + (cx + 1) * CHUNK_PX * z);
        const ey = Math.round(oy + (cy + 1) * CHUNK_PX * z);
        ctx.drawImage(c.canvas, sx, sy, ex - sx, ey - sy);
      }
    }
    // Seasonal cover (snow, ice, autumn) catches up within ~2.5 ms a frame: on-screen chunks
    // first, starting from a rotating offset so no area is always last, then off-screen ones.
    // (One chunk per 60 ms left whole regions a season behind at fast speeds.)
    const soonBudget = 2.5;
    if (soonVisible.length) {
      const off = this.soonCursor++ % soonVisible.length;
      for (let n = 0; n < soonVisible.length && performance.now() - t0 < soonBudget + 4; n++) {
        const k = soonVisible[(off + n) % soonVisible.length];
        this.paintChunk(k);
        this.chunks[k].soon = false;
        repainted++;
      }
    }
    // Off-screen chunks catch up only in spare time: changed tiles first (cheap), and at most one
    // whole chunk a frame, so a busy world never costs frames while the camera sits still.
    // A stale off-screen chunk is repainted with the visible ones once it scrolls into view.
    const spare = 1.5;
    let whole = 1;
    for (let n = 0; n < this.chunks.length && performance.now() - t0 < spare; n++) {
      const k = (this.offCursor + n) % this.chunks.length;
      const c = this.chunks[k];
      if (!c.dirty && c.tiles?.length) {
        this.paintTiles(k);
        this.offCursor = k + 1;
      }
      if ((c.dirty || c.soon) && whole > 0) {
        if (c.soon && !c.dirty) {
          c.dirty = true;
          c.row = 0;
        }
        c.soon = false;
        if (this.paintRows(k, t0 + spare)) repainted++;
        whole--;
        this.offCursor = c.dirty ? k : k + 1;
      }
    }
    this.chunksRepaintedLastFrame = repainted;

    const opts = this.options;
    // Classic 2-frame pixel animation: one draw per chunk (a cross-fade would cost two).
    const frame = opts.animateWater ? Math.floor(time / 420) & 1 : 0;
    const showFx = zoom >= FX_MIN_ZOOM;
    if (showFx) this.drawFx(ctx, ox, oy, z, cx0, cy0, cx1, cy1, frame, 0);

    if (opts.borders !== false) {
      this.territory.update(this.cities.view);
      this.territory.draw(ctx, ox, oy, z, W, H, zoom < 2.5 ? 1 : Math.max(0.35, 1 - (zoom - 2.5) * 0.4));
    }
    this.cities.season = seasonOf(Math.floor(worldTicks));
    this.cities.beginFrame();
    this.war.beginFrame(this.cities.view, this.territory.colorOf);
    this.cities.worldTicks = worldTicks;
    if (this.cities.view) {
      const colorOf = this.territory.colorOf;
      this.bases.draw(ctx, this.cities.view.cities, this.painter.w, ox, oy, z, W, H, time, (c) => colorOf.get(c.pol >= 0 ? 1000 + c.pol : c.id) ?? "#c83232");
    }
    this.cities.drawCities(ctx, ox, oy, z, zoom, dpr, W, H, time);
    this.drawEntities(ctx, ox, oy, z, zoom, wx0, wy0, wx1, wy1, time);
    drawFires(ctx, this.fires, this.painter.w, ox, oy, z, wx0 / TILE_PX, wy0 / TILE_PX, wx1 / TILE_PX, wy1 / TILE_PX, time, zoom);
    drawEffects(ctx, this.fx, ox, oy, z, W, H, time);
    this.cities.drawSmoke(ctx, ox, oy, z, zoom, time);
    this.cities.drawWeather(ctx, ox, oy, z, zoom, time);

    if (opts.clouds) {
      const fade = Math.min(1, Math.max(0, (3.2 - zoom) / 1.6));
      this.clouds.draw(ctx, ox, oy, z, worldTicks, fade, W, H);
    }

    // Day / night: a tint over the world, then additive light for things that shine.
    const light = lightAt(worldTicks + this.lightOffset, opts.dayNight ? nightAmplitude(speed) : 0);
    this.darkness = light.darkness;
    this.tint = light;
    // A translucent source-over wash is much cheaper than a "multiply" blend on weak GPUs.
    if (light.alpha > 0.01) {
      ctx.fillStyle = `rgba(${light.rgb[0]},${light.rgb[1]},${light.rgb[2]},${light.alpha.toFixed(3)})`;
      ctx.fillRect(0, 0, W, H);
    }
    if (light.darkness > 0.15) {
      ctx.globalCompositeOperation = "lighter";
      if (showFx) this.drawFx(ctx, ox, oy, z, cx0, cy0, cx1, cy1, frame, FX_LAVA, light.darkness);
      this.drawGlows(ctx, ox, oy, z, light.darkness, time, W, H);
      if (zoom >= 1.6) this.drawAnimalGlows(ctx, ox, oy, z, light.darkness, time);
      this.cities.drawLights(ctx, ox, oy, z, zoom, light.darkness, time);
      ctx.globalCompositeOperation = "source-over";
    }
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
  private drawGlows(ctx: CanvasRenderingContext2D, ox: number, oy: number, z: number, darkness: number, time: number, W: number, H: number) {
    const e = this.ents;
    const a = this.alpha;
    const fox = SPECIES.findIndex((s) => s.key === "emberfox");
    const al = (0.75 + 0.25 * Math.sin(time * 0.006)) * darkness;
    for (let o = 0; o < e.length; o += ENT_STRIDE) {
      if (e[o + 4] !== fox) continue;
      const x = (e[o + 2] + (e[o] - e[o + 2]) * a) * TILE_PX;
      const y = (e[o + 3] + (e[o + 1] - e[o + 3]) * a) * TILE_PX;
      // The tail tip, one pixel behind and above the feet.
      const sx = Math.round(ox + Math.round(x + ((e[o + 5] & 1) ? 3 : -3)) * z);
      const sy = Math.round(oy + Math.round(y - 2) * z);
      if (sx < -8 || sy < -8 || sx > W + 8 || sy > H + 8) continue;
      pixelHalo(ctx, sx, sy, z, "#ff8c32", al, 2);
    }
  }

  private drawEntities(
    ctx: CanvasRenderingContext2D, ox: number, oy: number, z: number, zoom: number,
    wx0: number, wy0: number, wx1: number, wy1: number, time: number,
  ) {
    const e = this.ents;
    const a = this.alpha;
    const n = e.length / ENT_STRIDE;
    const margin = 28;
    this.forceKs = [];
    if (zoom < 1.6) {
      // Far LOD: one logical pixel per creature, batched by colour.
      const size = Math.max(1, Math.round(z));
      for (let sp = 0; sp < this.dots.length; sp++) {
        ctx.fillStyle = this.dots[sp];
        for (let k = 0; k < n; k++) {
          const o = k * ENT_STRIDE;
          if (e[o + 4] !== sp || (e[o + 5] & 512 && !((e[o + 5] >> 2) & 7))) continue;
          const x = (e[o + 2] + (e[o] - e[o + 2]) * a) * TILE_PX;
          const y = (e[o + 3] + (e[o + 1] - e[o + 3]) * a) * TILE_PX;
          if (x < wx0 - margin || x > wx1 + margin || y < wy0 - margin || y > wy1 + margin) continue;
          ctx.fillRect(Math.round(ox + x * z - size / 2), Math.round(oy + y * z - size), size, size);
        }
      }
      return;
    }
    // Near: sprites at native size on the logical pixel grid (z is a whole number here).
    const frameT = Math.floor(time / 220);
    const walkT = Math.floor(time / 140);
    // Every person is drawn where the sim has them, back to front after the animals. Someone
    // whose feet are on a building's footprint has gone indoors.
    const towns = this.cities.towns(zoom);
    const folk: number[] = [];
    const forces: number[] = [];
    this.bakedThisFrame = 0;
    for (let k = 0; k < n; k++) {
      const o = k * ENT_STRIDE;
      const x = (e[o + 2] + (e[o] - e[o + 2]) * a) * TILE_PX;
      const y = (e[o + 3] + (e[o + 1] - e[o + 3]) * a) * TILE_PX;
      if (x < wx0 - margin || x > wx1 + margin || y < wy0 - margin || y > wy1 + margin) continue;
      const sp = e[o + 4];
      const flags = e[o + 5];
      const role = (flags >> 2) & 7;
      const moving = (flags & 2) === 0;
      if (role === 7) {
        forces.push(k);
        continue;
      }
      const an = ANIMAL[sp];
      // Feet on the logical pixel under the creature.
      const fx = Math.round(ox + x * z);
      const fy = Math.round(oy + y * z);
      if (an && !role) {
        if (flags & 512) continue; // migrated away for the winter
        const asleep = (flags & 128) !== 0;
        const f = asleep ? F_SLEEP : moving ? (walkT + k) & 3 : ((frameT + k) % 7 === 0 ? 0 : F_IDLE);
        const img = this.animalCanvas(sp, (flags >> 5) & 3, f, an.winter === "coat" && flags & 256 ? 1 : 0, flags & 1);
        // Behind a town building: not drawn (the sim still has it there, on its way to water or food).
        if (an.move !== "air" || !moving || asleep) {
          if (this.indoors(towns, x, y, img.width >> 1)) continue;
        }
        const w = img.width * z;
        const hh = img.height * z;
        const sx = fx - Math.round(img.width / 2) * z;
        let sy = fy - hh + z;
        if (an.move === "air" && moving && !asleep) {
          // Flyers: a small shadow on the ground, the bird a little above it.
          ctx.fillStyle = "rgba(20,16,30,0.25)";
          ctx.fillRect(fx - z, fy, 3 * z, z);
          sy -= 5 * z;
        }
        ctx.drawImage(img, sx, sy, w, hh);
        continue;
      }
      if (this.folkPeople[sp] !== undefined) {
        if (role <= 2 && this.indoors(towns, x, y, 3)) continue;
        folk.push(k);
        continue;
      }
      const frames = this.sprites[sp];
      if (!frames) continue;
      const fr = frames[moving ? (frameT + k) & 1 : 0];
      const img = flags & 1 ? fr.left : fr.right;
      ctx.drawImage(img, fx - (img.width >> 1) * z, fy - (img.height - 1) * z, img.width * z, img.height * z);
    }
    const fy = (k: number) => e[k * ENT_STRIDE + 3] + (e[k * ENT_STRIDE + 1] - e[k * ENT_STRIDE + 3]) * a;
    folk.sort((p, q) => fy(p) - fy(q));
    for (const k of folk) {
      const o = k * ENT_STRIDE;
      const flags = e[o + 5];
      const role = (flags >> 2) & 7;
      const left = (flags & 1) !== 0;
      const frame = flagSwing(flags) ? ((frameT + k) & 1 ? F_SWING : 0) : (flags & 2) === 0 ? 1 + ((walkT + k) & 1) : 0;
      const court = flags & (1 << 18) ? (flags & (1 << 20) ? 2 : 1) : flags & (1 << 19) ? 3 : 0;
      const fr = this.folkCanvas(e[o + 4], flagLook(flags), flagTool(flags), frame, role === 3 || role === 4 ? 1 : 0, flagLoad(flags), court);
      const x = (e[o + 2] + (e[o] - e[o + 2]) * a) * TILE_PX;
      const y = (e[o + 3] + (e[o + 1] - e[o + 3]) * a) * TILE_PX;
      this.drawFolk(ctx, left ? fr.left : fr.right, left, Math.round(ox + x * z), Math.round(oy + y * z), z);
    }
    this.forceKs = forces;
  }

  /**
   * Warships, aircraft and war machines are detailed models finer than the world's pixel grid,
   * so they are drawn after the world is scaled up, at full device resolution, into an overlay
   * that gets the same day/night wash as the world before it goes on screen. Navies and armour
   * first, then aircraft shadows, then the aircraft above everything.
   */
  private drawForces(ctx: CanvasRenderingContext2D, ox: number, oy: number, k: number, time: number) {
    const ks = this.forceKs;
    if (!ks.length) return;
    // Straight onto the screen: the night tint is baked into each sprite (a screen-sized
    // intermediate canvas cost a full-screen copy every frame).
    this.war.setTint(this.tint.rgb, this.tint.alpha);
    const e = this.ents;
    const a = this.alpha;
    for (let layer = 0; layer < 3; layer++) {
      for (const q of ks) {
        const o = q * ENT_STRIDE;
        const x = ox + (e[o + 2] + (e[o] - e[o + 2]) * a) * TILE_PX * k;
        const y = oy + (e[o + 3] + (e[o + 1] - e[o + 3]) * a) * TILE_PX * k;
        this.war.draw(ctx, (e[o + 4] - WARSHIP_SPECIES) as UnitKind, e[o + 5], q, x, y, k, time, layer);
      }
    }
  }

  /** Whether a ground point is behind a town building (inside it, as far as the eye can tell). */
  private indoors(towns: ReturnType<CityLayer["towns"]>, x: number, y: number, half: number): boolean {
    for (let q = 0; q < towns.length; q++) {
      const T = towns[q];
      if (Math.abs(x - T.cx) < T.hw && Math.abs(y - T.cy) < T.hh) return behindBuilding(T, x, y, half);
    }
    return false;
  }

  /** One citizen with its feet on (fx, fy): whole logical pixels only. */
  private drawFolk(ctx: CanvasRenderingContext2D, img: HTMLCanvasElement, left: boolean, fx: number, fy: number, z: number) {
    ctx.drawImage(img, fx - (left ? FOLK_W - 1 - FOLK_CX : FOLK_CX) * z, fy - FOLK_FEET * z, img.width * z, img.height * z);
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
      const x = ox + Math.round(e[o] * TILE_PX) * z;
      const y = oy + (Math.round(e[o + 1] * TILE_PX) - 7) * z;
      pixelHalo(ctx, x, y, z, v.accent, darkness * (0.8 + 0.2 * Math.sin(time / 200 + k)), 2.5);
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
