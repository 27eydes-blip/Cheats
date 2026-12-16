/**
 * Live city details drawn over a baked city sprite: waving flags in the ruler's colours, swaying
 * palms and crops, rocking boats, laundry, tethered camels and horses, fountain sparkle, festival
 * bunting and parades, flooded streets, drifting sand, heat haze and dust storms, and night lights.
 *
 * Everything is a handful of fillRects per city at sprite-pixel resolution (scaled by z), so a
 * city on screen costs well under 0.1 ms. Positions come from the anchors CityArt records.
 */
import { ANIMAL_BY_KEY } from "../content/animals";
import { animalFrame, F_IDLE } from "./animalart";
import type { CityArt } from "./citygen";

export interface LifeOpts {
  /** Real time (ms) for cosmetic animation. */
  time: number;
  /** 0 day … 1 night. */
  darkness: number;
  season: number;
  /** Ruler's banner colours. */
  banner: [string, string];
  /** Election / festival colours (bunting and parade), or null. */
  festival?: string[] | null;
  flooded?: boolean;
  /** 0..1 dust storm strength. */
  dust?: number;
  /** Desert style: drifting sand and midday haze. */
  desert?: boolean;
  /** Per-city phase offset. */
  seed?: number;
}

const LAUNDRY = ["#f4ecd8", "#c83a3a", "#3a78bc", "#e8b830", "#8ac8f0"];

function px(ctx: CanvasRenderingContext2D, bx: number, by: number, z: number, x: number, y: number, w = 1, h = 1) {
  ctx.fillRect(Math.round(bx + x * z), Math.round(by + y * z), Math.max(1, Math.round(w * z)), Math.max(1, Math.round(h * z)));
}

const beastCache = new Map<string, HTMLCanvasElement | OffscreenCanvas>();
function beastCanvas(key: string, frame: number, left: boolean): HTMLCanvasElement | OffscreenCanvas | null {
  const a = ANIMAL_BY_KEY.get(key);
  if (!a) return null;
  const k = `${key}|${frame}|${left}`;
  let c = beastCache.get(k);
  if (!c) {
    const f = animalFrame(a.id, 0, frame);
    c = typeof OffscreenCanvas !== "undefined" ? new OffscreenCanvas(f.w, f.h) : Object.assign(document.createElement("canvas"), { width: f.w, height: f.h });
    const cx = c.getContext("2d") as CanvasRenderingContext2D;
    const img = cx.createImageData(f.w, f.h);
    const out = new Uint32Array(img.data.buffer);
    for (let y = 0; y < f.h; y++) for (let x = 0; x < f.w; x++) out[y * f.w + (left ? f.w - 1 - x : x)] = f.data[y * f.w + x];
    cx.putImageData(img, 0, 0);
    beastCache.set(k, c);
  }
  return c;
}

/** Everything that moves (drawn before the night wash). */
export function drawLife(ctx: CanvasRenderingContext2D, art: CityArt, bx: number, by: number, z: number, o: LifeOpts) {
  const t = o.time / 1000 + (o.seed ?? 0) * 0.37;
  const dust = o.dust ?? 0;
  // Flooded streets.
  if (o.flooded) {
    ctx.fillStyle = "rgba(58,120,188,0.6)";
    for (const s of art.streets) px(ctx, bx, by, z, s.x, s.y, s.w, s.h);
    ctx.fillStyle = "rgba(160,210,250,0.7)";
    for (let k = 0; k < art.streets.length; k++) {
      const s = art.streets[k];
      const f = (t * 0.6 + k * 0.37) % 1;
      px(ctx, bx, by, z, s.x + Math.floor(f * s.w), s.y + (k % Math.max(1, s.h)));
    }
  }
  // Crops sway: bright heads ripple along each row.
  for (const c of art.crops) {
    ctx.fillStyle = o.season === 0 ? "#8ad05a" : o.season === 2 ? "#e8c060" : "#f0dc70";
    for (let yy = 0; yy < c.h; yy += 2)
      for (let xx = 0; xx < c.w; xx++) {
        const w = Math.sin(t * 2.2 - xx * 0.8 + yy * 0.5);
        if (w > 0.55) px(ctx, bx, by, z, c.x + xx, c.y + yy - 1);
      }
  }
  // Boats rock on their moorings.
  for (let k = 0; k < art.boats.length; k++) {
    const b = art.boats[k];
    const roll = Math.sin(t * 1.6 + k * 1.3);
    const dy = Math.round(roll * 0.6);
    const L = 3 + b.s * 2;
    ctx.fillStyle = "rgba(20,30,60,0.35)";
    px(ctx, bx, by, z, b.x - L / 2, b.y + 2, L + 1, 1);
    ctx.fillStyle = "#6a4424";
    px(ctx, bx, by, z, b.x - L / 2, b.y + dy, L, 1);
    ctx.fillStyle = "#4f321f";
    px(ctx, bx, by, z, b.x - L / 2 + 1, b.y + 1 + dy, L - 2, 1);
    const mx = b.x + (roll > 0.5 ? 1 : roll < -0.5 ? -1 : 0) * 0;
    ctx.fillStyle = "#3a2a1a";
    px(ctx, bx, by, z, mx, b.y - 4 - b.s * 2 + dy, 1, 4 + b.s * 2);
    ctx.fillStyle = "#f4f0e6";
    for (let j = 0; j < 3 + b.s; j++) px(ctx, bx, by, z, mx + 1, b.y - 3 - b.s * 2 + j + dy, Math.max(1, Math.round(((j + 1) * (2 + b.s)) / (3 + b.s))), 1);
    ctx.fillStyle = o.banner[0];
    px(ctx, bx, by, z, mx, b.y - 5 - b.s * 2 + dy, 2, 1);
  }
  // Laundry: lines with cloth that flutters.
  for (let k = 0; k < art.laundry.length; k++) {
    const l = art.laundry[k];
    ctx.fillStyle = "#3a2a1a";
    for (let x = l.x0; x <= l.x1; x++) px(ctx, bx, by, z, x, l.y + (x - l.x0 > 0 && x < l.x1 ? 1 : 0) * (Math.abs(x - (l.x0 + l.x1) / 2) < (l.x1 - l.x0) / 3 ? 1 : 0));
    for (let x = l.x0 + 1; x < l.x1; x += 2) {
      ctx.fillStyle = LAUNDRY[(x + k) % LAUNDRY.length];
      const sag = Math.abs(x - (l.x0 + l.x1) / 2) < (l.x1 - l.x0) / 3 ? 1 : 0;
      const fl = Math.sin(t * 3 + x) > 0.3 ? 1 : 0;
      px(ctx, bx, by, z, x + fl * 0, l.y + 1 + sag, 1, 2 - (fl && dust < 0.3 ? 0 : 0));
    }
  }
  // Tethered camels and horses.
  for (let k = 0; k < art.beasts.length; k++) {
    const b = art.beasts[k];
    const walking = Math.sin(t * 0.25 + k * 2) > 0.7;
    const frame = walking ? Math.floor(t * 6 + k) % 4 : F_IDLE;
    const c = beastCanvas(b.key, frame, k % 2 === 1);
    if (!c) continue;
    // Beasts are drawn at half a sprite pixel so they stay in scale with the houses.
    const s = z * 0.5;
    const w = c.width;
    const h = c.height;
    const dx = walking ? Math.round(Math.sin(t * 0.25 + k * 2) * 2) : 0;
    ctx.drawImage(c, Math.round(bx + (b.x + dx) * z - (w * s) / 2), Math.round(by + (b.y + 1) * z - h * s), Math.round(w * s), Math.round(h * s));
  }
  // Flags in the ruler's colours.
  for (let k = 0; k < art.flags.length; k++) {
    const f = art.flags[k];
    const W = f.big ? 6 : 4;
    const H = f.big ? 3 : 2;
    const wind = 1 + dust * 2;
    for (let i = 0; i < W; i++) {
      const wy = Math.round(Math.sin(t * 4 * wind - i * 0.9 + k) * 0.7 * Math.min(1, i / 2));
      for (let j = 0; j < H; j++) {
        ctx.fillStyle = j < H / 2 ? o.banner[0] : o.banner[1];
        if (i === W - 1 && j === H - 1 && (Math.floor(t * 3 + k) & 1)) continue;
        px(ctx, bx, by, z, f.x + 1 + i, f.y + j + wy);
      }
    }
  }
  // Fountains and pools sparkle.
  for (let k = 0; k < art.fountains.length; k++) {
    const f = art.fountains[k];
    for (let s = 0; s < 3; s++) {
      const ph = Math.floor(t * 2.5 + s * 1.7 + k);
      const a = (ph * 2.39996) % (Math.PI * 2);
      const r = ((ph * 0.618) % 1) * f.r * 0.8;
      ctx.fillStyle = s === 0 ? "#ffffff" : "#c8ecff";
      px(ctx, bx, by, z, Math.round(f.x + Math.cos(a) * r), Math.round(f.y + Math.sin(a) * r * 0.4));
    }
  }
  // Festival: bunting between poles and a parade on the avenue.
  if (o.festival && o.festival.length) {
    const cols = o.festival;
    for (const b of art.bunting) {
      const n = Math.max(1, Math.round(Math.abs(b.x1 - b.x0)));
      for (let i = 0; i <= n; i++) {
        const f = i / n;
        const sag = Math.sin(f * Math.PI) * 2;
        const x = b.x0 + (b.x1 - b.x0) * f;
        const y = b.y0 + (b.y1 - b.y0) * f + sag;
        ctx.fillStyle = "#3a2a1a";
        px(ctx, bx, by, z, x, y);
        if (i % 2 === 0) {
          ctx.fillStyle = cols[(i / 2) % cols.length];
          px(ctx, bx, by, z, x, y + 1);
          if (Math.sin(t * 3 + i) > -0.2) px(ctx, bx, by, z, x, y + 2);
        }
      }
    }
    const a = art.avenue;
    if (a) {
      const len = Math.hypot(a.x1 - a.x0, a.y1 - a.y0);
      const n = Math.max(4, Math.floor(len / 3));
      for (let i = 0; i < n; i++) {
        const f = ((t * 0.05 + i / n) % 1 + 1) % 1;
        const x = a.x0 + (a.x1 - a.x0) * f;
        const y = a.y0 + (a.y1 - a.y0) * f;
        const step = Math.floor(t * 6 + i) & 1;
        ctx.fillStyle = "#2a1a22";
        px(ctx, bx, by, z, x, y + 1);
        ctx.fillStyle = cols[i % cols.length];
        px(ctx, bx, by, z, x, y - step);
        if (i % 3 === 0) {
          // Standard-bearer.
          ctx.fillStyle = "#3a2a1a";
          px(ctx, bx, by, z, x + 1, y - 3, 1, 3);
          ctx.fillStyle = o.banner[0];
          px(ctx, bx, by, z, x + 2, y - 3, 2, 1);
          ctx.fillStyle = o.banner[1];
          px(ctx, bx, by, z, x + 2, y - 2, 2, 1);
        }
      }
    }
    // Confetti.
    for (let i = 0; i < 10; i++) {
      const ph = (t * 0.4 + i * 0.137) % 1;
      ctx.fillStyle = cols[i % cols.length];
      px(ctx, bx, by, z, art.ax + Math.sin(i * 7.3 + t) * art.w * 0.35, art.ay - 22 + ph * 26);
    }
  }
  // Drifting sand and midday heat haze (desert towns).
  if (o.desert && dust < 0.2) {
    ctx.fillStyle = "rgba(240,210,150,0.55)";
    for (let i = 0; i < 6; i++) {
      const f = (t * 0.07 + i * 0.173) % 1;
      px(ctx, bx, by, z, f * art.w, art.ay - 6 + ((i * 7) % 18) + Math.sin(t + i) * 1.2);
    }
    if (o.darkness < 0.1 && o.season === 1) {
      ctx.fillStyle = "rgba(255,240,210,0.07)";
      for (let i = 0; i < 5; i++) {
        const y = art.ay - 30 + i * 6 + Math.sin(t * 2 + i) * 1.5;
        px(ctx, bx, by, z, art.w * 0.15 + Math.sin(t * 1.3 + i * 2) * 2, y, art.w * 0.7, 1);
      }
    }
  }
}

/** Dust storm over a city: a sand wash, streaks blown sideways, the sun dimmed. */
export function drawDust(ctx: CanvasRenderingContext2D, art: CityArt, bx: number, by: number, z: number, strength: number, time: number) {
  if (strength <= 0.01) return;
  const t = time / 1000;
  const pad = 14;
  const cx = bx + art.ax * z;
  const cy = by + (art.ay - art.h * 0.25) * z;
  const rad = Math.max(art.w, art.h) * z * 0.9;
  const g = ctx.createRadialGradient(cx, cy, rad * 0.2, cx, cy, rad);
  g.addColorStop(0, `rgba(214,160,92,${(0.5 * strength).toFixed(3)})`);
  g.addColorStop(1, "rgba(214,160,92,0)");
  ctx.fillStyle = g;
  ctx.fillRect(cx - rad, cy - rad, rad * 2, rad * 2);
  ctx.fillStyle = `rgba(242,204,140,${(0.55 * strength).toFixed(3)})`;
  const n = Math.round(40 * strength);
  for (let i = 0; i < n; i++) {
    const f = (t * (0.35 + (i % 5) * 0.06) + i * 0.0731) % 1;
    const y = ((i * 37) % (art.h + pad * 2)) - pad;
    px(ctx, bx, by, z, -pad + f * (art.w + pad * 2), y, 3 + (i % 3) * 2, 1);
  }
  ctx.fillStyle = `rgba(150,96,50,${(0.3 * strength).toFixed(3)})`;
  for (let i = 0; i < n / 2; i++) {
    const f = (t * 0.5 + i * 0.113) % 1;
    px(ctx, bx, by, z, -pad + f * (art.w + pad * 2), ((i * 53) % (art.h + pad * 2)) - pad, 2, 1);
  }
}

/** Additive night lights: windows, lamps, lanterns, vents; festival lanterns in party colours. */
export function drawCityLights(ctx: CanvasRenderingContext2D, art: CityArt, bx: number, by: number, z: number, darkness: number, time: number, seed = 0, festival?: string[] | null) {
  for (let k = 0; k < art.lights.length; k++) {
    const l = art.lights[k];
    // Windows go dark one by one late at night; lamps and fires stay lit.
    const isWindow = l.r <= 1.5;
    if (isWindow && darkness > 0.85 && ((k * 7 + seed) % 5) === 0) continue;
    const flick = 0.8 + 0.2 * Math.sin(time * 0.004 + k * 1.7 + seed);
    const cx = bx + (l.x + 0.5) * z;
    const cy = by + (l.y + 0.5) * z;
    ctx.fillStyle = l.c;
    // Core: the lit pixel itself; then two soft halos.
    ctx.globalAlpha = Math.min(1, darkness * 1.1 * flick);
    ctx.fillRect(Math.round(cx - z / 2), Math.round(cy - z / 2), Math.ceil(z), Math.ceil(z));
    ctx.globalAlpha = darkness * 0.28 * flick;
    ctx.beginPath();
    ctx.arc(cx, cy, l.r * z * 0.9, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = darkness * 0.1 * flick;
    ctx.beginPath();
    ctx.arc(cx, cy, l.r * z * 1.9, 0, Math.PI * 2);
    ctx.fill();
  }
  if (festival && festival.length) {
    for (const b of art.bunting) {
      const n = Math.max(1, Math.round(Math.abs(b.x1 - b.x0)));
      for (let i = 0; i <= n; i += 3) {
        const f = i / n;
        ctx.globalAlpha = Math.min(1, darkness * (0.8 + 0.2 * Math.sin(time * 0.006 + i)));
        ctx.fillStyle = festival[(i / 3) % festival.length];
        ctx.fillRect(bx + (b.x0 + (b.x1 - b.x0) * f) * z - z, by + (b.y0 + Math.sin(f * Math.PI) * 2 + 1) * z - z, z * 2, z * 2);
      }
    }
  }
  ctx.globalAlpha = 1;
}

/** Is a dust storm blowing over this city now? Deterministic from world time (cosmetic). */
export function dustAt(worldTicks: number, seed: number, season: number): number {
  if (season !== 1 && season !== 2) return 0;
  // A storm every few days, lasting about a day, fading in and out.
  const day = worldTicks / 720;
  const k = Math.floor(day / 3);
  const h = ((Math.imul(k + seed * 31, 2654435761) >>> 0) % 1000) / 1000;
  if (h > 0.4) return 0;
  const f = day / 3 - k;
  const start = h;
  const len = 0.3;
  if (f < start || f > start + len) return 0;
  return Math.sin(((f - start) / len) * Math.PI);
}
