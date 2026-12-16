import { hash2 } from "./rng";

/** Seeded value-gradient noise (2D), deterministic and allocation-free. */
function grad(ix: number, iy: number, seed: number, dx: number, dy: number): number {
  const a = hash2(ix, iy, seed) * Math.PI * 2;
  return Math.cos(a) * dx + Math.sin(a) * dy;
}

const fade = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);

/** Perlin-style gradient noise, roughly in [-0.7, 0.7]. */
export function perlin(x: number, y: number, seed: number): number {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  const u = fade(fx);
  const v = fade(fy);
  const n00 = grad(x0, y0, seed, fx, fy);
  const n10 = grad(x0 + 1, y0, seed, fx - 1, fy);
  const n01 = grad(x0, y0 + 1, seed, fx, fy - 1);
  const n11 = grad(x0 + 1, y0 + 1, seed, fx - 1, fy - 1);
  const nx0 = n00 + u * (n10 - n00);
  const nx1 = n01 + u * (n11 - n01);
  return nx0 + v * (nx1 - nx0);
}

/** Fractal Brownian motion: sum of octaves, normalized to roughly [-1, 1]. */
export function fbm(x: number, y: number, seed: number, octaves = 5, lacunarity = 2, gain = 0.5): number {
  let amp = 1;
  let freq = 1;
  let sum = 0;
  let norm = 0;
  for (let o = 0; o < octaves; o++) {
    sum += amp * perlin(x * freq, y * freq, (seed + o * 1013) >>> 0);
    norm += amp;
    amp *= gain;
    freq *= lacunarity;
  }
  return (sum / norm) * 1.6;
}

/** Ridged noise for mountain chains, in [0, 1]. */
export function ridged(x: number, y: number, seed: number, octaves = 4): number {
  let amp = 0.5;
  let freq = 1;
  let sum = 0;
  for (let o = 0; o < octaves; o++) {
    const n = 1 - Math.abs(perlin(x * freq, y * freq, (seed + o * 7919) >>> 0) * 1.5);
    sum += amp * n * n;
    amp *= 0.5;
    freq *= 2;
  }
  return Math.min(1, Math.max(0, sum));
}
