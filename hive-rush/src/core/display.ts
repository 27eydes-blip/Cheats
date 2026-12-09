/**
 * The game rasterises on the CPU into a low-resolution frame whose short side is 180-216 px,
 * chosen so that (internal px) x (integer scale) lands exactly on device pixels.
 *
 * Presentation (Round 41, "less pixel"): the GPU draws that frame onto a canvas `out` times larger
 * (an integer that divides `scale`), with edge smoothing, a smooth filtered upscale and the
 * filmic grade in the post pass, so the race reads as a rendered picture rather than blocks. CSS
 * then covers the remaining scale / out, also an exact integer. `?pixel` keeps the old look:
 * out = 1 and a nearest-neighbour CSS upscale.
 */
export interface Resolution {
  /** internal (game) pixels */
  width: number;
  height: number;
  /** device pixels per internal pixel (integer) */
  scale: number;
  /** canvas pixels per internal pixel (integer, divides scale): the GPU presentation size */
  out: number;
  dpr: number;
  /** CSS size of the canvas */
  cssWidth: number;
  cssHeight: number;
  portrait: boolean;
}

export const SHORT_MIN = 180;
export const SHORT_MAX = 216;

/**
 * Whether the GPU can afford out > 1 (src/core/gpu.ts probes it once at boot). Software WebGL
 * keeps out = 1: the frame still gets the smoothing and the grade, at the raster's size.
 */
let gpuFast = true;
export function setGpuFast(v: boolean): void {
  gpuFast = v;
}
export function isGpuFast(): boolean {
  return gpuFast;
}

/** canvas pixels the GPU fills per frame at most: a phone at dpr 3 gets out = 3 (585 x 1266) */
export const OUT_MAX_PIXELS = 800_000;

/** The largest divisor of `scale` up to 3 whose canvas stays inside OUT_MAX_PIXELS. */
export function chooseOut(scale: number, width: number, height: number): number {
  for (let k = Math.min(3, scale); k > 1; k--) {
    if (scale % k === 0 && width * k * height * k <= OUT_MAX_PIXELS) return k;
  }
  return 1;
}

export function chooseResolution(cssW: number, cssH: number, dpr: number, smooth = true): Resolution {
  const devW = Math.max(1, Math.round(cssW * dpr));
  const devH = Math.max(1, Math.round(cssH * dpr));
  const shortDev = Math.min(devW, devH);
  let best = { scale: 0, short: 0, waste: Infinity };
  for (let s = 1; s <= 24; s++) {
    const short = Math.floor(shortDev / s);
    if (short < SHORT_MIN || short > SHORT_MAX) continue;
    const waste = shortDev - short * s;
    if (waste < best.waste || (waste === best.waste && short > best.short)) best = { scale: s, short, waste };
  }
  if (best.scale === 0) {
    // tiny or odd screens: nearest integer scale to a ~198 px short side, never below 1
    const s = Math.max(1, Math.round(shortDev / 198));
    best = { scale: s, short: Math.floor(shortDev / s), waste: shortDev % s };
  }
  const scale = best.scale;
  let width = Math.floor(devW / scale);
  let height = Math.floor(devH / scale);
  // the CSS size is (size * scale) / dpr: on an integer dpr keep that a whole CSS pixel, or
  // layout rounds it (843.33 px at dpr 3) and the browser stretches the canvas by a hair, which
  // makes the pixel columns uneven
  if (dpr > 1 && Number.isInteger(dpr)) {
    while (width > 1 && (width * scale) % dpr !== 0) width--;
    while (height > 1 && (height * scale) % dpr !== 0) height--;
  }
  return {
    width,
    height,
    scale,
    out: smooth && gpuFast ? chooseOut(scale, width, height) : 1,
    dpr,
    cssWidth: (width * scale) / dpr,
    cssHeight: (height * scale) / dpr,
    portrait: height >= width,
  };
}

/** CSS size available to the game: the #game container (inside the safe area), else the window. */
export function availableSize(): { w: number; h: number } {
  const el = typeof document !== 'undefined' ? document.getElementById('game') : null;
  if (el) {
    const cs = getComputedStyle(el);
    const w = el.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    const h = el.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
    if (w > 0 && h > 0) return { w, h };
  }
  return { w: window.innerWidth, h: window.innerHeight };
}
