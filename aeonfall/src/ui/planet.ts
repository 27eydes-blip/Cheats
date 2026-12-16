import { fbm } from "../sim/noise";
import { hashSeed } from "../sim/rng";

/** A small rotating pixel planet with a starfield, drawn on a canvas (loading screen). */
export class PlanetView {
  private readonly tex: Uint8Array; // equirectangular height texture, 128×64
  private readonly ctx: CanvasRenderingContext2D;
  private readonly img: ImageData;
  private readonly stars: { x: number; y: number; p: number }[] = [];
  private raf = 0;
  private readonly R = 30;

  constructor(canvas: HTMLCanvasElement, seed = "aeonfall") {
    const s = hashSeed(seed);
    this.tex = new Uint8Array(128 * 64);
    for (let y = 0; y < 64; y++)
      for (let x = 0; x < 128; x++) {
        // Sample noise on a cylinder so the texture wraps horizontally.
        const a = (x / 128) * Math.PI * 2;
        const v = fbm(Math.cos(a) * 1.6 + 5, Math.sin(a) * 1.6 + 5 + (y / 64) * 3.2, s, 5);
        this.tex[y * 128 + x] = Math.max(0, Math.min(255, (v * 0.5 + 0.5) * 255));
      }
    canvas.width = 96;
    canvas.height = 96;
    this.ctx = canvas.getContext("2d")!;
    this.img = this.ctx.createImageData(96, 96);
    for (let i = 0; i < 40; i++) {
      const h = hashSeed(`star${i}`);
      this.stars.push({ x: h % 96, y: (h >>> 8) % 96, p: (h >>> 16) % 100 });
    }
  }

  start() {
    const loop = (t: number) => {
      this.draw(t);
      this.raf = requestAnimationFrame(loop);
    };
    this.raf = requestAnimationFrame(loop);
  }

  stop() {
    cancelAnimationFrame(this.raf);
  }

  private draw(t: number) {
    const d = new Uint32Array(this.img.data.buffer);
    d.fill(0);
    const rot = t * 0.00004;
    const cx = 48;
    const cy = 48;
    const R = this.R;
    for (const s of this.stars) {
      const tw = (Math.sin(t * 0.002 + s.p) + 1) / 2;
      if (tw > 0.35) d[s.y * 96 + s.x] = tw > 0.85 ? 0xffffffff : 0xffb0a090;
    }
    for (let y = -R; y <= R; y++)
      for (let x = -R; x <= R; x++) {
        const r2 = x * x + y * y;
        if (r2 > R * R) continue;
        const z = Math.sqrt(R * R - r2);
        const lat = Math.asin(y / R);
        const lon = Math.atan2(x, z) + rot * Math.PI * 2;
        const u = (((lon / (Math.PI * 2)) % 1) + 1) % 1;
        const v = lat / Math.PI + 0.5;
        const hgt = this.tex[Math.min(63, (v * 64) | 0) * 128 + ((u * 128) | 0)];
        // Light from upper-left; quantized into 4 bands for a pixel-art look.
        const light = (-x * 0.55 - y * 0.6 + z * 0.6) / R;
        const band = light > 0.55 ? 1.15 : light > 0.15 ? 1 : light > -0.2 ? 0.7 : 0.45;
        let r: number, g: number, b: number;
        const polar = Math.abs(v - 0.5) > 0.41;
        if (polar && hgt > 90) [r, g, b] = [235, 242, 250];
        else if (hgt < 128) [r, g, b] = hgt < 105 ? [24, 52, 130] : [52, 110, 200];
        else if (hgt < 134) [r, g, b] = [230, 210, 150];
        else if (hgt < 165) [r, g, b] = [80, 170, 60];
        else if (hgt < 185) [r, g, b] = [40, 120, 60];
        else [r, g, b] = [130, 120, 110];
        d[(cy + y) * 96 + cx + x] =
          (255 << 24) | (Math.min(255, b * band) << 16) | (Math.min(255, g * band) << 8) | Math.min(255, r * band);
        // Atmosphere rim.
        if (r2 > (R - 1.2) * (R - 1.2) && light > -0.1) d[(cy + y) * 96 + cx + x] = 0xfff0c890;
      }
    this.ctx.putImageData(this.img, 0, 0);
  }
}
