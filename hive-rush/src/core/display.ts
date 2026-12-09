/**
 * Integer-scaled pixel canvas. The game renders to a low-resolution target whose short side is
 * 180-216 px, chosen so that (internal px) x (integer scale) lands exactly on device pixels.
 * The canvas is then upscaled by CSS with nearest-neighbour sampling: never blurry.
 */
export interface Resolution {
  /** internal (game) pixels */
  width: number;
  height: number;
  /** device pixels per internal pixel (integer) */
  scale: number;
  dpr: number;
  /** CSS size of the canvas */
  cssWidth: number;
  cssHeight: number;
  portrait: boolean;
}

export const SHORT_MIN = 180;
export const SHORT_MAX = 216;

export function chooseResolution(cssW: number, cssH: number, dpr: number): Resolution {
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
