/**
 * Pixel-art drawing for fires and god-made effects (src/sim/forces.ts). Everything is drawn in
 * whole logical pixels so it sits on the terrain's pixel grid. Original art.
 */
import { FX_STRIDE, Fx } from "../sim/forces";
import { TILE_PX } from "./terrain";

function hash(a: number, b: number): number {
  let h = (a * 374761393 + b * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

const FLAME = ["#ffe066", "#ffb23f", "#ff7a1f", "#e8401c", "#a8241a"];

/** A filled pixel disc (rows of rects) centred at (cx, cy), radius r, in logical px of size p. */
function disc(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, p: number) {
  const R = Math.max(1, Math.round(r));
  for (let dy = -R; dy <= R; dy++) {
    const half = Math.round(Math.sqrt(Math.max(0, R * R - dy * dy)));
    ctx.fillRect(Math.round(cx - half * p), Math.round(cy + dy * p), (half * 2 + 1) * p, p);
  }
}

/** A lumpy storm cloud of a few discs, in logical px. */
function cloud(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, p: number, dark: string, light: string, seed: number) {
  ctx.fillStyle = dark;
  for (let k = 0; k < 5; k++) {
    const a = (k / 5) * Math.PI * 2 + seed;
    disc(ctx, cx + Math.cos(a) * r * 0.55 * p, cy + Math.sin(a) * r * 0.3 * p, r * (0.45 + 0.15 * hash(seed * 7, k)), p);
  }
  disc(ctx, cx, cy, r * 0.6, p);
  ctx.fillStyle = light;
  for (let k = 0; k < 3; k++) {
    const a = (k / 3) * Math.PI * 2 + seed * 2;
    disc(ctx, cx + Math.cos(a) * r * 0.35 * p, cy - r * 0.2 * p + Math.sin(a) * r * 0.15 * p, r * 0.3, p);
  }
}

/** Flames on burning tiles, with a little smoke. */
export function drawFires(
  ctx: CanvasRenderingContext2D, fires: Int32Array, worldW: number, ox: number, oy: number, z: number,
  vx0: number, vy0: number, vx1: number, vy1: number, time: number, zoom: number,
) {
  if (!fires.length) return;
  const T = TILE_PX * z;
  const p = z;
  const f = Math.floor(time / 110);
  for (let k = 0; k < fires.length; k++) {
    const i = fires[k];
    const tx = i % worldW;
    const ty = (i / worldW) | 0;
    if (tx < vx0 - 1 || tx > vx1 + 1 || ty < vy0 - 2 || ty > vy1 + 1) continue;
    const sx = Math.round(ox + tx * T);
    const sy = Math.round(oy + ty * T);
    // Glowing embers on the ground.
    ctx.fillStyle = "rgba(120,30,10,0.55)";
    ctx.fillRect(sx, sy, T, T);
    if (zoom < 0.6) {
      ctx.fillStyle = FLAME[(f + k) % 3];
      ctx.fillRect(sx, sy, T, T);
      continue;
    }
    // Two or three tongues of flame that flicker frame by frame.
    for (let c = 0; c < 3; c++) {
      const h = hash(i + c * 31, f + c);
      const hgt = 2 + Math.floor(h * 4);
      const cx = sx + ((c + (h > 0.5 ? 1 : 0)) % 4) * p;
      for (let y = 0; y < hgt; y++) {
        ctx.fillStyle = FLAME[Math.min(4, hgt - 1 - y < 1 ? 0 : y === 0 ? 3 : 1 + (y & 1))];
        ctx.fillRect(cx, sy + T - p - y * p, p, p);
      }
    }
    // A wisp of smoke above some tiles.
    if (zoom >= 1.2 && (i + f) % 5 === 0) {
      const rise = (f % 6) * p;
      ctx.fillStyle = "rgba(70,64,72,0.5)";
      ctx.fillRect(sx + p, sy - 2 * p - rise, 2 * p, 2 * p);
    }
  }
}

/** Effects: storms, strikes, craft, sparkles. Positions in tiles; age/ttl in ticks. */
export function drawEffects(
  ctx: CanvasRenderingContext2D, fx: Float32Array, ox: number, oy: number, z: number, W: number, H: number, time: number,
) {
  if (!fx.length) return;
  const T = TILE_PX * z;
  const p = z;
  const f = Math.floor(time / 90);
  for (let o = 0; o < fx.length; o += FX_STRIDE) {
    const kind = fx[o] as Fx;
    const x = fx[o + 1];
    const y = fx[o + 2];
    const age = fx[o + 3];
    const ttl = fx[o + 4];
    const r = fx[o + 5];
    const sx = ox + x * T;
    const sy = oy + y * T;
    const reach = (r + 30) * T;
    if (sx < -reach || sy < -reach || sx > W + reach || sy > H + reach) continue;
    const t = age / Math.max(1, ttl);
    const seed = (x * 13 + y * 7) | 0;
    switch (kind) {
      case Fx.Bolt: {
        // A red turret bolt from a tower's lens to its target, then a spark where it hits.
        const bx = ox + fx[o + 6] * T;
        const by = oy + fx[o + 7] * T - 9 * p;
        if (age < 5) {
          const n = Math.max(1, Math.round(Math.hypot(sx - bx, sy - by) / p));
          const head = Math.min(1, (age + 1) / 3);
          for (let q = 0; q <= n * head; q++) {
            const u = q / n;
            ctx.fillStyle = q % 3 === 0 ? "#ffd0d8" : "#ff2040";
            ctx.fillRect(Math.round(bx + (sx - bx) * u), Math.round(by + (sy - by) * u), p, p);
          }
        }
        if (age >= 2) {
          ctx.fillStyle = age < 5 ? "#fff3a8" : "rgba(255,32,64,0.7)";
          disc(ctx, sx, sy - 2 * p, Math.max(1, 3 - (age - 2) * 0.4), p);
        }
        break;
      }
      case Fx.Shell:
      case Fx.Bomb: {
        // A shell arcing from the gun (or a bomb dropping from the aircraft), then the burst.
        const bomb = kind === Fx.Bomb;
        const fly = bomb ? 7 : 6;
        const bx = ox + fx[o + 6] * T;
        const by = oy + fx[o + 7] * T - (bomb ? 14 * p : 0);
        if (age < fly) {
          const u = (age + 1) / fly;
          const hx = bx + (sx - bx) * (bomb ? 0.15 + u * 0.85 : u);
          const hy = by + (sy - by) * (bomb ? u * u : u) - (bomb ? 0 : Math.sin(Math.PI * u) * Math.min(18, Math.hypot(sx - bx, sy - by) * 0.25));
          ctx.fillStyle = bomb ? "#2a2c30" : "#fff6c0";
          ctx.fillRect(Math.round(hx - p), Math.round(hy - p), 2 * p, 2 * p);
          if (!bomb) {
            ctx.fillStyle = "rgba(255,200,90,0.5)";
            ctx.fillRect(Math.round(hx - (sx - bx) / fly * 0.6 - p / 2), Math.round(hy - (sy - by) / fly * 0.6 - p / 2), p, p);
          }
          break;
        }
        const tt = (age - fly) / Math.max(1, ttl - fly);
        const R = (r * TILE_PX) * Math.min(1, tt * 3) * (bomb ? 1.3 : 1);
        // Shock ring, fireball, then dark smoke rising.
        if (tt < 0.35) {
          ctx.strokeStyle = `rgba(255,240,200,${(0.7 * (1 - tt / 0.35)).toFixed(3)})`;
          ctx.lineWidth = p;
          ctx.beginPath();
          ctx.arc(sx, sy, R * 1.6 * p, 0, Math.PI * 2);
          ctx.stroke();
        }
        ctx.fillStyle = tt < 0.2 ? "#fffbe0" : tt < 0.45 ? "#ffc040" : tt < 0.7 ? "rgba(232,90,30,0.85)" : "rgba(60,54,58,0.6)";
        disc(ctx, sx, sy - tt * 4 * p, R * (tt < 0.7 ? 1 : 1.2), p);
        if (tt < 0.5) {
          ctx.fillStyle = "#fff3a8";
          disc(ctx, sx, sy, Math.max(1, R * 0.45), p);
        }
        for (let q = 0; q < (bomb ? 14 : 8); q++) {
          const a = hash(seed, q) * Math.PI * 2;
          const d = R * (0.8 + hash(q, seed) * 1.1) * Math.min(1, tt * 2.5);
          ctx.fillStyle = q & 1 ? "#ffd23f" : "#4a3e34";
          ctx.fillRect(Math.round(sx + Math.cos(a) * d * p), Math.round(sy + Math.sin(a) * d * p - (1 - tt) * 3 * p), p, p);
        }
        break;
      }
      case Fx.Flash: {
        // A jagged bolt from the sky, bright for a few frames.
        if (age > 10) break;
        ctx.fillStyle = age < 4 ? "#ffffff" : "#fff3a8";
        let bx = sx;
        let by = sy - 34 * T;
        const steps = 22;
        for (let s = 0; s < steps; s++) {
          const ny = by + (sy - by) / (steps - s);
          const nx = s === steps - 1 ? sx : bx + (hash(seed + s, age >> 1) - 0.5) * 3 * T;
          const n = Math.max(1, Math.round(Math.abs(ny - by) / p));
          for (let q = 0; q < n; q++) ctx.fillRect(Math.round(bx + ((nx - bx) * q) / n), Math.round(by + ((ny - by) * q) / n), p * (age < 4 ? 2 : 1), p);
          bx = nx;
          by = ny;
        }
        if (age < 3) {
          ctx.fillStyle = "rgba(255,255,240,0.35)";
          ctx.fillRect(0, 0, W, H);
        }
        ctx.fillStyle = "rgba(255,240,180,0.6)";
        disc(ctx, sx, sy, 3 * (1 - age / 10) + 1, p);
        break;
      }
      case Fx.Explosion: {
        const R = (r * TILE_PX) * Math.min(1, t * 2.2);
        ctx.fillStyle = t < 0.25 ? "#fff3a8" : t < 0.5 ? "#ffb23f" : "rgba(232,64,28,0.8)";
        if (t < 0.7) disc(ctx, sx, sy, R * (1 - t * 0.4), p);
        // Sparks and debris flung outward.
        for (let k = 0; k < 18; k++) {
          const a = hash(seed, k) * Math.PI * 2;
          const d = R * (0.6 + hash(k, seed) * 0.8);
          ctx.fillStyle = k & 1 ? "#ffd23f" : "#5a4a3a";
          ctx.fillRect(Math.round(sx + Math.cos(a) * d * p), Math.round(sy + Math.sin(a) * d * p - (1 - t) * 4 * p), p, p);
        }
        break;
      }
      case Fx.Meteor: {
        // A burning rock falling in from the upper right.
        const k = 1 - t;
        const mx = sx + k * 26 * T;
        const my = sy - k * 40 * T;
        for (let q = 1; q < 14; q++) {
          ctx.fillStyle = q < 4 ? "#ffe066" : q < 8 ? "#ff7a1f" : "rgba(168,36,26,0.6)";
          ctx.fillRect(Math.round(mx + q * 1.3 * p), Math.round(my - q * 2 * p), p * (q < 6 ? 2 : 1), p * (q < 6 ? 2 : 1));
        }
        ctx.fillStyle = "#4f321f";
        disc(ctx, mx, my, 2, p);
        ctx.fillStyle = "#8a5a34";
        ctx.fillRect(Math.round(mx - p), Math.round(my - p), p, p);
        // Its shadow grows on the ground.
        ctx.fillStyle = "rgba(0,0,0,0.25)";
        disc(ctx, sx, sy, 1 + t * r * 1.5, p);
        break;
      }
      case Fx.Tornado: {
        // A tapering column of grey rings that sway, with debris circling.
        const layers = 12;
        for (let l = 0; l < layers; l++) {
          const w = (1.5 + l * 0.9) * p;
          const off = Math.sin(time / 120 + l * 0.6) * (l * 0.5) * p;
          const yy = sy - l * 2.2 * p;
          ctx.fillStyle = l % 3 === 0 ? "#cfc8d6" : l % 3 === 1 ? "#9a94a8" : "#b8b0c4";
          ctx.fillRect(Math.round(sx - w + off), Math.round(yy), Math.round(w * 2), Math.round(p * 2));
        }
        for (let k = 0; k < 8; k++) {
          const a = time / 90 + k * 0.8;
          const d = (2 + (k % 4) * 2) * p;
          ctx.fillStyle = k & 1 ? "#4f321f" : "#3f9a3a";
          ctx.fillRect(Math.round(sx + Math.cos(a) * d), Math.round(sy - k * 2.5 * p + Math.sin(a) * d * 0.4), p, p);
        }
        ctx.fillStyle = "rgba(0,0,0,0.2)";
        disc(ctx, sx, sy + p, 3, p);
        break;
      }
      case Fx.Rain:
      case Fx.Acid:
      case Fx.Blizzard: {
        const fade = Math.min(1, age / 30, (ttl - age) / 40);
        ctx.globalAlpha = Math.max(0, fade);
        const R = r * TILE_PX;
        const drop = kind === Fx.Rain ? "#8ad0ff" : kind === Fx.Acid ? "#a8ff5a" : "#ffffff";
        // Falling drops / flakes under the cloud.
        ctx.fillStyle = drop;
        for (let k = 0; k < 40; k++) {
          const a = hash(seed + k, 3) * Math.PI * 2;
          const d = Math.sqrt(hash(k, seed)) * R;
          const fall = ((f * (kind === Fx.Blizzard ? 1 : 3) + k * 5) % 12) * p;
          const dx = Math.round(sx + Math.cos(a) * d * p + (kind === Fx.Blizzard ? Math.sin(f + k) * p : 0));
          const dy = Math.round(sy + Math.sin(a) * d * 0.6 * p - 10 * p + fall);
          ctx.fillRect(dx, dy, p, kind === Fx.Blizzard ? p : 2 * p);
        }
        const dark = kind === Fx.Rain ? "#4a4a62" : kind === Fx.Acid ? "#4a6a2a" : "#9aa4b8";
        const light = kind === Fx.Rain ? "#6a6a82" : kind === Fx.Acid ? "#7a9a3a" : "#dfe6f0";
        cloud(ctx, sx, sy - R * 0.35 * p - 12 * p, R * 0.55 + 3, p, dark, light, seed);
        ctx.globalAlpha = 1;
        break;
      }
      case Fx.Quake: {
        // Dust rising along the shaking ground.
        ctx.fillStyle = "rgba(176,141,87,0.55)";
        for (let k = 0; k < 30; k++) {
          const a = hash(seed, k) * Math.PI * 2;
          const d = hash(k, seed + 1) * r * TILE_PX;
          const up = ((f + k) % 8) * p;
          ctx.fillRect(Math.round(sx + Math.cos(a) * d * p), Math.round(sy + Math.sin(a) * d * 0.7 * p - up), 2 * p, p);
        }
        break;
      }
      case Fx.Ufo: {
        const bob = Math.round(Math.sin(time / 200) * 1.5) * p;
        const ux = Math.round(sx);
        const uy = Math.round(sy - 14 * p + bob);
        // Tractor beam.
        if ((age % 25) > 12) {
          ctx.fillStyle = "rgba(95,211,232,0.35)";
          for (let q = 0; q < 14; q++) {
            const w = 2 + q * 0.5;
            ctx.fillRect(Math.round(ux - w * p), uy + (q + 2) * p, Math.round(w * 2 * p), p);
          }
        }
        // Saucer: hull, rim lights, dome.
        ctx.fillStyle = "#5a5468";
        ctx.fillRect(ux - 7 * p, uy, 14 * p, 2 * p);
        ctx.fillStyle = "#9a94a8";
        ctx.fillRect(ux - 5 * p, uy - p, 10 * p, p);
        ctx.fillRect(ux - 6 * p, uy + 2 * p, 12 * p, p);
        ctx.fillStyle = "#5fd3e8";
        ctx.fillRect(ux - 2 * p, uy - 3 * p, 4 * p, 2 * p);
        ctx.fillStyle = "#f4f0e6";
        ctx.fillRect(ux - p, uy - 3 * p, p, p);
        for (let q = 0; q < 4; q++) {
          ctx.fillStyle = (f + q) % 4 === 0 ? "#fff3a8" : "#e8792e";
          ctx.fillRect(ux + (-5 + q * 3) * p, uy + p, p, p);
        }
        ctx.fillStyle = "rgba(0,0,0,0.25)";
        disc(ctx, sx, sy, 3, p);
        break;
      }
      case Fx.Plague:
      case Fx.Gloom:
      case Fx.Sparkle:
      case Fx.Bloom: {
        const fade = Math.min(1, (ttl - age) / 30);
        ctx.globalAlpha = Math.max(0, fade);
        const cols = kind === Fx.Plague ? ["#6ec8a0", "#2f7a6a", "#9a94a8"] : kind === Fx.Gloom ? ["#e8792e", "#f2c94c", "#b08d57"] : kind === Fx.Sparkle ? ["#fff3a8", "#f2c94c", "#ffffff"] : ["#e07ad0", "#ffffff", "#ffb0a0"];
        const n = kind === Fx.Gloom ? 24 : 30;
        for (let k = 0; k < n; k++) {
          const a = hash(seed + k, 9) * Math.PI * 2;
          const d = Math.sqrt(hash(k, seed + 9)) * r * TILE_PX;
          const up = kind === Fx.Plague || kind === Fx.Gloom ? ((f + k * 3) % 10) * p : 0;
          if (kind === Fx.Sparkle && (f + k) % 3 === 0) continue;
          ctx.fillStyle = cols[k % 3];
          const s = kind === Fx.Plague ? 2 * p : p;
          ctx.fillRect(Math.round(sx + Math.cos(a) * d * p), Math.round(sy + Math.sin(a) * d * 0.7 * p - up), s, s);
        }
        ctx.globalAlpha = 1;
        break;
      }
      case Fx.Eruption: {
        if (age > 260) break;
        for (let k = 0; k < 26; k++) {
          const ph = ((age + k * 7) % 40) / 40;
          const a = -Math.PI / 2 + (hash(seed, k) - 0.5) * 1.6;
          const v = 14 + hash(k, seed) * 10;
          const px = sx + Math.cos(a) * v * ph * p * 1.5;
          const py = sy - 4 * p + Math.sin(a) * v * ph * p * 2 + ph * ph * 30 * p;
          ctx.fillStyle = ph < 0.3 ? "#ffe066" : ph < 0.7 ? "#ff7a1f" : "#a8241a";
          ctx.fillRect(Math.round(px), Math.round(py), p * 2, p * 2);
        }
        break;
      }
      case Fx.Smoke: {
        const fade = Math.min(1, (ttl - age) / 60) * 0.6;
        ctx.fillStyle = `rgba(60,56,66,${fade.toFixed(2)})`;
        for (let k = 0; k < 8; k++) {
          const ph = ((age + k * 15) % 120) / 120;
          disc(ctx, sx + (hash(seed, k) - 0.5) * r * TILE_PX * p + ph * 6 * p, sy - ph * 30 * p, 2 + ph * 4, p);
        }
        break;
      }
    }
  }
}

/** Screen shake (logical px) from quakes near the view centre. */
export function shakeOf(fx: Float32Array, time: number): number {
  for (let o = 0; o < fx.length; o += FX_STRIDE) {
    if (fx[o] !== Fx.Quake) continue;
    const t = fx[o + 3] / fx[o + 4];
    return Math.round(Math.sin(time / 25) * 3 * (1 - t));
  }
  return 0;
}
