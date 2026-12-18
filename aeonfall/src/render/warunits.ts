/**
 * Draws warships, aircraft and war machines (render/warart.ts models) with their live details:
 * ship wakes, funnel smoke, spinning propellers, jet afterburners, muzzle flashes and aircraft
 * shadows on the ground. Sprites are baked lazily per (kind, era, heading, frame, colour) with a
 * small per-frame budget so a fleet coming into view never stalls a frame.
 */
import type { CivView } from "../sim/civ/types";
import type { BakeReply, BakeRequest } from "./bake.worker";
import { WAR_SCALE, framesOf, headingOf, hexRgb, rasterUnit, rotate, unitModel, type UnitKind, type UnitModel } from "./warart";

interface Baked {
  img: HTMLCanvasElement | OffscreenCanvas;
  shadow: HTMLCanvasElement | OffscreenCanvas | null;
  w: number;
  h: number;
}

const BAKES_PER_FRAME = 3;
/** And no more than this many ms of baking a frame (one bake always goes). */
const BAKE_MS = 3;
/** World px per model unit: a battleship is ~17 px long, a jet ~8 px across, beside 8 px people. */
export const UNIT_PX = 0.9;
const CACHE_MAX = 700;

function toCanvas(px: Uint32Array, w: number, h: number): HTMLCanvasElement | OffscreenCanvas {
  const c = typeof OffscreenCanvas !== "undefined" ? new OffscreenCanvas(w, h) : Object.assign(document.createElement("canvas"), { width: w, height: h });
  const ctx = c.getContext("2d") as CanvasRenderingContext2D;
  const img = ctx.createImageData(w, h);
  new Uint32Array(img.data.buffer).set(px);
  ctx.putImageData(img, 0, 0);
  return c;
}

export class WarLayer {
  private readonly cache = new Map<string, Baked>();
  private readonly models = new Map<string, UnitModel>();
  private budget = BAKES_PER_FRAME;
  private bakeStart = 0;
  /** Off-thread baking (browser only); null where workers are missing (tests). */
  private baker: Worker | null | undefined;
  private readonly pending = new Set<string>();

  private bakerOf(): Worker | null {
    if (this.baker !== undefined) return this.baker;
    try {
      this.baker = typeof Worker !== "undefined" && typeof document !== "undefined" ? new Worker(new URL("./bake.worker.ts", import.meta.url), { type: "module" }) : null;
    } catch {
      this.baker = null;
    }
    if (this.baker) {
      this.baker.onmessage = (ev: MessageEvent<BakeReply>) => {
        const r = ev.data;
        this.pending.delete(r.key);
        const img = toCanvas(new Uint32Array(r.px), r.w, r.h);
        const shadow = r.shadow ? toCanvas(new Uint32Array(r.shadow), r.w, r.h) : null;
        this.cache.set(r.key, { img, shadow, w: r.w, h: r.h });
        if (this.cache.size > CACHE_MAX) this.cache.delete(this.cache.keys().next().value!);
      };
      this.baker.onerror = () => {
        // Fall back to baking here (within the frame budget).
        this.baker = null;
        this.pending.clear();
      };
    }
    return this.baker;
  }
  /** Country colour of each city (by id), refreshed when the civ view changes. */
  private colour: string[] = [];
  /** People of each city (by id): picks its national jet design. */
  private folk: number[] = [];
  private viewSeen: CivView | null = null;

  /** Night tint over the units (the world below has the same tint), quantised for caching. */
  private tintKey = "";
  private tintRgb = "";
  private tints = new WeakMap<object, { key: string; img: HTMLCanvasElement | OffscreenCanvas }>();
  private tintBudget = 0;

  setTint(rgb: number[], alpha: number) {
    const a = Math.round(alpha * 32) / 32;
    this.tintKey = a < 0.01 ? "" : `${rgb.map((v) => v >> 3).join(",")}|${a}`;
    this.tintRgb = a < 0.01 ? "" : `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${a})`;
  }

  /**
   * A sprite (or its shadow) at its on-screen size and, for hulls, the night's tint: made once
   * per zoom and tint level with high-quality smoothing, then copied 1:1 every frame.
   * (Downscaling the supersampled art with high-quality smoothing every frame cost ~35 ms a
   * frame on a phone at mid zoom.) Over the per-frame budget, the old picture is stretched.
   */
  private fitted(src: HTMLCanvasElement | OffscreenCanvas, w: number, h: number, tint: boolean): [HTMLCanvasElement | OffscreenCanvas, boolean] {
    const tk = tint ? this.tintKey : "";
    const key = `${w}x${h}|${tk}`;
    const hit = this.tints.get(src);
    if (hit && hit.key === key) return [hit.img, true];
    if (this.tintBudget <= 0 || w > 2048 || h > 2048) return [hit && hit.key.endsWith(`|${tk}`) ? hit.img : src, false];
    this.tintBudget--;
    let img = hit?.img;
    if (!img || img.width !== w || img.height !== h) {
      img = typeof OffscreenCanvas !== "undefined" ? new OffscreenCanvas(w, h) : Object.assign(document.createElement("canvas"), { width: w, height: h });
    }
    const c = img.getContext("2d") as CanvasRenderingContext2D;
    c.globalCompositeOperation = "copy";
    c.imageSmoothingEnabled = true;
    c.imageSmoothingQuality = "high";
    c.drawImage(src, 0, 0, w, h);
    if (tk) {
      c.globalCompositeOperation = "source-atop";
      c.fillStyle = this.tintRgb;
      c.fillRect(0, 0, w, h);
    }
    c.globalCompositeOperation = "source-over";
    this.tints.set(src, { key, img });
    return [img, true];
  }

  beginFrame(view: CivView | null, colorOf: Map<number, string>) {
    this.budget = BAKES_PER_FRAME;
    this.bakeStart = 0;
    this.tintBudget = 48;
    if (view && view !== this.viewSeen) {
      this.viewSeen = view;
      this.colour = [];
      this.folk = [];
      for (const c of view.cities) {
        this.colour[c.id] = colorOf.get(c.pol >= 0 ? 1000 + c.pol : c.id) ?? "#c83232";
        this.folk[c.id] = c.people;
      }
    }
  }

  private model(kind: UnitKind, era: number, frame: number, team: string, folk: number): UnitModel {
    const key = `${kind}|${era}|${frame}|${team}|${folk}`;
    let m = this.models.get(key);
    if (!m) {
      m = unitModel(kind, era, frame, hexRgb(team), folk);
      this.models.set(key, m);
    }
    return m;
  }

  private sprite(kind: UnitKind, era: number, hd: number, frame: number, team: string, folk: number): Baked | null {
    const key = `${kind}|${era}|${hd}|${frame}|${team}|${folk}`;
    let b = this.cache.get(key);
    if (b) return b;
    const baker = this.bakerOf();
    if (baker) {
      // Ask the bake worker (a few requests in flight at most); draw the nearest heading meanwhile.
      if (!this.pending.has(key) && this.pending.size < 24) {
        this.pending.add(key);
        const req: BakeRequest = { key, kind, era, hd, frame, team, people: folk };
        baker.postMessage(req);
      }
      return null;
    }
    if (this.budget <= 0) return null;
    const now = performance.now();
    if (this.budget < BAKES_PER_FRAME && now - this.bakeStart > BAKE_MS) return null;
    if (this.budget === BAKES_PER_FRAME) this.bakeStart = now;
    this.budget--;
    const art = rasterUnit(this.model(kind, era, frame, team, folk), headingOf(hd), frame);
    b = { img: toCanvas(art.px, art.w, art.h), shadow: art.shadow ? toCanvas(art.shadow, art.w, art.h) : null, w: art.w, h: art.h };
    this.cache.set(key, b);
    if (this.cache.size > CACHE_MAX) this.cache.delete(this.cache.keys().next().value!);
    return b;
  }

  /** Look for any baked heading of this unit (used while its exact heading is still baking). */
  private anySprite(kind: UnitKind, era: number, hd: number, frame: number, team: string, folk: number): Baked | null {
    for (let d = 1; d <= 8; d++) {
      for (const s of [hd + d, hd - d]) {
        const b = this.cache.get(`${kind}|${era}|${(s + 16) & 15}|${frame}|${team}|${folk}`);
        if (b) return b;
      }
    }
    return null;
  }

  /**
   * Draw one unit. (fx, fy): its position in screen px; z: screen px per world px; flags from
   * the entity pack (role 7: heading, era, firing, home city). `layer` 0 draws ground and sea
   * units, 1 aircraft shadows, 2 aircraft.
   */
  draw(ctx: CanvasRenderingContext2D, kind: UnitKind, flags: number, k: number, fx: number, fy: number, z: number, time: number, layer: number): number {
    if ((kind === 1) !== (layer > 0)) return 0;
    const hd = (flags >> 5) & 15;
    const era = (flags >> 9) & 3;
    const firing = (flags & 2048) !== 0;
    const moving = (flags & 2) === 0;
    const home = (flags >> 12) & 1023;
    // Aircraft altitude: 0 on the ground (parked, taxiing) … 3 cruising.
    const alt = kind === 1 ? ((flags >> 22) & 3) / 3 : 0;
    const team = this.colour[home] ?? "#c83232";
    // Only jet fighters differ by people (each people flies its own design).
    const folk = kind === 1 && era === 3 ? (this.folk[home] ?? -1) : -1;
    const nf = framesOf(kind, era);
    const frame = nf > 1 && moving ? Math.floor(time / 160 + k) % nf : 0;
    const b = this.sprite(kind, era, hd, frame, team, folk) ?? this.anySprite(kind, era, hd, frame, team, folk);
    if (!b) return 0;
    const m = this.model(kind, era, frame, team, folk);
    const h = headingOf(hd);
    const s = (z * UNIT_PX) / WAR_SCALE;
    // From here on z means screen px per model unit.
    z *= UNIT_PX;
    const w = b.w * s;
    const hh = b.h * s;
    const lift = m.altitude * alt * z;
    // How far from (fx, fy) this unit can paint: hull or shadow, wake, smoke and muzzle flash.
    const reach = Math.max(w, hh) / 2 + lift + (kind === 0 ? (m.length / 2 + 18) * z : 0) + (m.exhaust ? 48 * z : 0) + 12 * z + 2;
    const at = (x: number, y: number): [number, number] => {
      const [rx, ry] = rotate(x, y, h);
      return [fx + rx * z, fy - lift + ry * z];
    };
    // The models are supersampled art: scaled once per zoom (smoothly), then copied 1:1.
    const pw = Math.max(1, Math.round(w));
    const ph = Math.max(1, Math.round(hh));
    const put = (src: HTMLCanvasElement | OffscreenCanvas, x: number, y: number, tint: boolean) => {
      const [img, exact] = this.fitted(src, pw, ph, tint);
      if (exact) {
        ctx.drawImage(img, Math.round(x), Math.round(y));
      } else {
        ctx.imageSmoothingEnabled = true;
        ctx.drawImage(img, Math.round(x), Math.round(y), pw, ph);
        ctx.imageSmoothingEnabled = false;
      }
    };
    if (layer === 1) {
      if (b.shadow) put(b.shadow, fx - w / 2 + lift * 0.45, fy - hh / 2 + lift * 0.25, false);
      return reach;
    }
    // Under the hull: a ship's wake.
    if (kind === 0 && moving) this.wake(ctx, m, h, fx, fy, z, time, k);
    // The Red Air: a long exhaust trail streams out behind it, under the plane.
    if (m.exhaust && (moving || alt > 0)) this.exhaustTrail(ctx, m, h, at, z, time, k);
    put(b.img, fx - w / 2, fy - lift - hh / 2, true);
    // Smoke from funnels and stacks.
    for (const [ax, ay] of m.funnels) {
      const [px, py] = at(ax, ay);
      for (let q = 0; q < 5; q++) {
        const u = ((time / 900 + q / 5 + k * 0.13) % 1);
        const r = (0.8 + u * 2.2) * z;
        ctx.fillStyle = `rgba(${70 + q * 8},${70 + q * 8},${74 + q * 8},${(0.45 * (1 - u)).toFixed(3)})`;
        ctx.fillRect(Math.round(px - r / 2 + u * 3 * z), Math.round(py - r / 2 - u * 7 * z), Math.round(r), Math.round(r));
      }
    }
    // Propellers: a blurred spinning disc. Jets: an afterburner flicker.
    if ((m.prop || m.jet) && (moving || alt > 0)) {
      const [dx, dy] = rotate(1, 0, h);
      for (const [ax, ay] of m.engines) {
        const [px, py] = at(ax, ay);
        if (m.prop) {
          const spin = (time / 30 + k) % 2 < 1;
          ctx.fillStyle = "rgba(30,30,34,0.35)";
          const L = 2.2 * z;
          for (let q = -2; q <= 2; q++) {
            const ox = spin ? -dy * q * L * 0.5 : (dx - dy) * q * L * 0.35;
            const oy = spin ? dx * q * L * 0.5 : (dy + dx) * q * L * 0.35;
            ctx.fillRect(Math.round(px + ox - z * 0.3), Math.round(py + oy - z * 0.3), Math.max(1, Math.round(z * 0.6)), Math.max(1, Math.round(z * 0.6)));
          }
        } else if (m.exhaust) {
          // A long roaring afterburner: a white core, then yellow, orange and red.
          const f = 2.6 + ((time / 35 + k) % 3) * 0.7;
          const cols = ["#ffffff", "#fff2b0", "#ffd050", "#ff9a30", "#ff5a20", "rgba(230,40,20,0.6)", "rgba(200,30,20,0.3)"];
          for (let q = 0; q < cols.length; q++) {
            const u = q / (cols.length - 1);
            ctx.fillStyle = cols[q];
            const sz = Math.max(1, Math.round(z * (1.5 - u * 0.7)));
            ctx.fillRect(Math.round(px - dx * u * f * z - sz / 2), Math.round(py - dy * u * f * z - sz / 2), sz, sz);
          }
        } else {
          const f = 1.6 + ((time / 40 + k) % 3) * 0.6;
          for (let q = 0; q < 4; q++) {
            const u = q / 3;
            ctx.fillStyle = q === 0 ? "#ffffff" : q === 1 ? "#ffe680" : q === 2 ? "#ff9a30" : "rgba(255,80,30,0.5)";
            const sz = Math.max(1, Math.round(z * (0.9 - u * 0.4)));
            ctx.fillRect(Math.round(px - dx * u * f * z - sz / 2), Math.round(py - dy * u * f * z - sz / 2), sz, sz);
          }
        }
      }
    }
    if (firing) {
      const [px, py] = at(m.muzzle[0], m.muzzle[1]);
      const r = (1.2 + ((time / 50) % 2) * 0.6) * z;
      ctx.fillStyle = "rgba(255,190,70,0.85)";
      ctx.fillRect(Math.round(px - r), Math.round(py - r), Math.round(r * 2), Math.round(r * 2));
      ctx.fillStyle = "#fffbe0";
      ctx.fillRect(Math.round(px - r / 2), Math.round(py - r / 2), Math.round(r), Math.round(r));
    }
    return reach;
  }

  /**
   * A jet exhaust trail: hot puffs just behind each engine, cooling to grey smoke that swells,
   * drifts and fades over about thirty model units. The puffs stream backwards over time.
   */
  private exhaustTrail(ctx: CanvasRenderingContext2D, m: UnitModel, h: number, at: (x: number, y: number) => [number, number], z: number, time: number, k: number) {
    const [dx, dy] = rotate(1, 0, h);
    const N = 26;
    const phase = (time / 60 + k * 0.37) % 1;
    for (const [ex, ey] of m.engines) {
      const [px, py] = at(ex, ey);
      for (let q = N - 1; q >= 0; q--) {
        const u = (q + phase) / N; // 0 at the nozzle … 1 at the tail of the trail
        const d = (1.6 + u * 42) * z;
        const wob = Math.sin(u * 9 + time / 260 + k + ey) * u * 1.6 * z;
        const r = (0.6 + u * 3) * z;
        const cx = px - dx * d - dy * wob;
        const cy = py - dy * d + dx * wob;
        let fill: string;
        if (u < 0.14) fill = `rgba(255,${Math.round(170 - u * 700)},40,${(0.9 - u * 2.5).toFixed(3)})`;
        else {
          const a = 0.72 * Math.pow(1 - u, 1.4);
          const g = Math.round(46 + u * 90);
          fill = `rgba(${g},${g},${g + 6},${a.toFixed(3)})`;
        }
        ctx.fillStyle = fill;
        ctx.fillRect(Math.round(cx - r), Math.round(cy - r), Math.max(1, Math.round(r * 2)), Math.max(1, Math.round(r * 2)));
      }
      // Sparks spat out of the burner.
      for (let q = 0; q < 3; q++) {
        const u = ((time / 90 + q / 3 + k * 0.21) % 1) * 0.35;
        const side = Math.sin(q * 7.1 + time / 47 + k) * (0.4 + u * 4) * z;
        ctx.fillStyle = q === 0 ? "#ffe080" : "#ff7a30";
        const sz = Math.max(1, Math.round(z * 0.5));
        ctx.fillRect(Math.round(px - dx * (2 + u * 30) * z - dy * side), Math.round(py - dy * (2 + u * 30) * z + dx * side), sz, sz);
      }
    }
  }

  private wake(ctx: CanvasRenderingContext2D, m: UnitModel, h: number, fx: number, fy: number, z: number, time: number, k: number) {
    const [dx, dy] = rotate(1, 0, h);
    const sx = fx - dx * (m.length / 2) * z;
    const sy = fy - dy * (m.length / 2) * z;
    const sz = Math.max(1, Math.round(z * 0.7));
    const shimmer = (time / 120 + k) % 2;
    for (let q = 0; q < 14; q++) {
      const d = q * 1.2 * z;
      const spread = (0.6 + q * 0.42) * z;
      const a = 0.7 * (1 - q / 14);
      ctx.fillStyle = `rgba(232,244,255,${a.toFixed(3)})`;
      for (const side of [-1, 1]) {
        const jitter = ((q + shimmer) & 1) * 0.4 * z;
        ctx.fillRect(Math.round(sx - dx * d - dy * side * (spread + jitter)), Math.round(sy - dy * d + dx * side * (spread + jitter)), sz, sz);
      }
      if (q < 8 && (q + Math.floor(shimmer)) % 2 === 0) {
        ctx.fillStyle = `rgba(210,232,250,${(a * 0.6).toFixed(3)})`;
        ctx.fillRect(Math.round(sx - dx * d), Math.round(sy - dy * d), sz, sz);
      }
    }
    // Bow wave.
    const bx = fx + dx * (m.length / 2) * z;
    const by = fy + dy * (m.length / 2) * z;
    ctx.fillStyle = "rgba(240,248,255,0.65)";
    for (const side of [-1, 1]) ctx.fillRect(Math.round(bx - dx * z - dy * side * 1.4 * z), Math.round(by - dy * z + dx * side * 1.4 * z), sz, sz);
  }
}
