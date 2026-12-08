// Integer-scaled low-res canvas sizing.
// The world renders at an internal resolution whose short side is 180..200 px and is shown
// scaled up by a whole number of *device* pixels, so every internal pixel is an exact square.

export const SHORT_MIN = 180;
export const SHORT_MAX = 200;
export const SHORT_TARGET = 192;

export interface Viewport {
  /** internal canvas size in game pixels */
  width: number;
  height: number;
  /** device pixels per game pixel (integer) */
  scale: number;
  /** CSS size of the canvas element */
  cssWidth: number;
  cssHeight: number;
}

export function computeViewport(cssW: number, cssH: number, dpr: number): Viewport {
  const devW = Math.max(1, Math.floor(cssW * dpr));
  const devH = Math.max(1, Math.floor(cssH * dpr));
  const devShort = Math.min(devW, devH);
  // Prefer the scale whose internal short side lands in [SHORT_MIN, SHORT_MAX], closest to target.
  let best = 1;
  let bestErr = Infinity;
  for (let k = 1; k <= 32; k++) {
    const s = Math.floor(devShort / k);
    if (s < 60) break;
    const inRange = s >= SHORT_MIN && s <= SHORT_MAX;
    const err = Math.abs(s - SHORT_TARGET) + (inRange ? 0 : 1000);
    if (err < bestErr) {
      bestErr = err;
      best = k;
    }
  }
  const width = Math.floor(devW / best);
  const height = Math.floor(devH / best);
  return {
    width,
    height,
    scale: best,
    cssWidth: (width * best) / dpr,
    cssHeight: (height * best) / dpr,
  };
}
