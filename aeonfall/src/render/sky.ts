import { Rng } from "../sim/rng";

/** Ticks in one day: 3240 ticks = 108 s at ×1 (a year is 1200 ticks; days are poetic, not literal). 2.7 years a day, so every season sees day and night. */
export const DAY_TICKS = 3240;

export interface Light {
  /** 0 = full daylight, 1 = deepest night (before amplitude scaling). */
  darkness: number;
  /** 0..1 strength of the warm dawn/dusk tint. */
  dusk: number;
  /** Colour and opacity of the wash drawn over the world. */
  rgb: [number, number, number];
  alpha: number;
}

/** Sun elevation in [-1, 1] for a fractional tick. 0 ticks = dawn-ish morning. */
export function sunElevation(worldTicks: number): number {
  const f = ((worldTicks + DAY_TICKS * 0.3) % DAY_TICKS) / DAY_TICKS; // start the world mid-morning
  return -Math.cos(2 * Math.PI * f);
}

/**
 * Lighting for a moment of the day. `amplitude` scales how dark nights get (reduced at high
 * game speed so fast-forwarding doesn't strobe; 0 disables the cycle).
 */
export function lightAt(worldTicks: number, amplitude: number): Light {
  const e = sunElevation(worldTicks);
  const darkness = Math.min(1, Math.max(0, (0.2 - e) / 0.7)) * amplitude;
  const dusk = Math.max(0, 1 - Math.abs(e - 0.05) / 0.3) * amplitude;
  const night: [number, number, number] = [10, 16, 52];
  const warm: [number, number, number] = [255, 120, 60];
  // Blend the wash colour from warm (dusk) to deep blue (night) by their relative weights.
  const a = darkness * 0.62;
  const d = dusk * 0.16;
  const total = a + d;
  const t = total > 0 ? a / total : 1;
  const rgb: [number, number, number] = [0, 1, 2].map((c) => Math.round(warm[c] + (night[c] - warm[c]) * t)) as [number, number, number];
  return { darkness, dusk, rgb, alpha: Math.min(0.75, total) };
}

/** How dark nights get at a given game speed. */
export function nightAmplitude(speed: number): number {
  return speed <= 2 ? 1 : speed <= 5 ? 0.6 : speed <= 10 ? 0.35 : 0.2;
}

interface Cloud {
  x: number;
  y: number;
  speed: number;
  img: HTMLCanvasElement | OffscreenCanvas;
  shadow: HTMLCanvasElement | OffscreenCanvas;
}

function canvas(w: number, h: number) {
  if (typeof OffscreenCanvas !== "undefined") return new OffscreenCanvas(w, h);
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return c;
}

/** Build a pixel cloud from overlapping blobs: a bright top, a cooler shaded underside. */
function bakeCloud(r: Rng): { img: HTMLCanvasElement | OffscreenCanvas; shadow: HTMLCanvasElement | OffscreenCanvas } {
  const W = 70 + r.int(60);
  const H = 20 + r.int(10);
  const blobs: [number, number, number][] = [];
  const n = 4 + r.int(4);
  for (let k = 0; k < n; k++) {
    const rad = 5 + r.int(6);
    // Puffs sit on a flat base line, taller in the middle of the cloud.
    const bx = rad * 1.6 + r.range(0, W - 3.2 * rad);
    const mid = 1 - Math.abs(bx / W - 0.5) * 2;
    blobs.push([bx, H - rad - r.range(0, (H - 2 * rad) * mid), rad]);
  }
  // Ellipses (1.6× wider than tall) give long, flat-bottomed clouds instead of cotton balls.
  const inside = (x: number, y: number) =>
    y <= H - 3 && blobs.some(([bx, by, br]) => ((x - bx) / 1.6) ** 2 + (y - by) ** 2 <= br * br);
  const img = canvas(W, H);
  const shadow = canvas(W, H);
  const a = img.getContext("2d") as CanvasRenderingContext2D;
  const b = shadow.getContext("2d") as CanvasRenderingContext2D;
  b.fillStyle = "#000";
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      if (!inside(x, y)) continue;
      const under = !inside(x, y + 3);
      const rim = !inside(x, y - 2);
      a.fillStyle = under ? "#c9cbe4" : rim ? "#ffffff" : "#eef0f8";
      a.fillRect(x, y, 1, 1);
      b.fillRect(x, y, 1, 1);
    }
  return { img, shadow };
}

/** Drifting clouds, positioned in world texture pixels, moving with world time. */
export class CloudLayer {
  private readonly clouds: Cloud[] = [];
  private readonly margin = 120;

  constructor(seed: number, private readonly worldPxW: number, worldPxH: number) {
    const r = new Rng(seed, 0xc10d);
    const count = Math.max(6, Math.round((worldPxW * worldPxH) / 16 / 1700));
    const shapes = Array.from({ length: 8 }, () => bakeCloud(r));
    for (let k = 0; k < count; k++) {
      const s = r.pick(shapes);
      this.clouds.push({
        x: r.range(-this.margin, worldPxW + this.margin),
        y: r.range(-40, worldPxH),
        speed: r.range(0.05, 0.11),
        img: s.img,
        shadow: s.shadow,
      });
    }
  }

  /** Draw shadows then clouds. `alpha` fades clouds out as the camera zooms in. */
  draw(ctx: CanvasRenderingContext2D, ox: number, oy: number, z: number, worldTicks: number, alpha: number, viewW: number, viewH: number) {
    if (alpha <= 0.01) return;
    const span = this.worldPxW + this.margin * 2;
    const place = (c: Cloud) => {
      const x = ((((c.x + worldTicks * c.speed + this.margin) % span) + span) % span) - this.margin;
      return [x, c.y + Math.sin((worldTicks * c.speed) / 60) * 3] as const;
    };
    ctx.globalAlpha = 0.16 * alpha;
    for (const c of this.clouds) {
      const [x, y] = place(c);
      const sx = Math.round(ox + (x + 14) * z);
      const sy = Math.round(oy + (y + 20) * z);
      const w = Math.round(c.shadow.width * z);
      const h = Math.round(c.shadow.height * z);
      if (sx > viewW || sy > viewH || sx + w < 0 || sy + h < 0) continue;
      ctx.drawImage(c.shadow, sx, sy, w, h);
    }
    ctx.globalAlpha = 0.88 * alpha;
    for (const c of this.clouds) {
      const [x, y] = place(c);
      const sx = Math.round(ox + x * z);
      const sy = Math.round(oy + y * z);
      const w = Math.round(c.img.width * z);
      const h = Math.round(c.img.height * z);
      if (sx > viewW || sy > viewH || sx + w < 0 || sy + h < 0) continue;
      ctx.drawImage(c.img, sx, sy, w, h);
    }
    ctx.globalAlpha = 1;
  }
}
