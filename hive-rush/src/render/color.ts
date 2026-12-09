/**
 * Colours are packed as little-endian ABGR (the byte order of ImageData), so a packed colour
 * can be written straight into a Uint32Array view of the frame buffer. They travel as signed
 * int32 (`| 0`), not uint32: an opaque colour is then a small integer V8 passes unboxed,
 * where a uint32 above 2^31 is a heap number allocated at every call (Run 4: ~0.7 MB of
 * garbage a frame, a GC every few frames, stutter on phones). Typed-array stores wrap either way.
 */
export function packRGB(r: number, g: number, b: number): number {
  return (255 << 24) | ((b & 255) << 16) | ((g & 255) << 8) | (r & 255);
}

export function hexToRGB(hex: string): [number, number, number] {
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3 ? h.replace(/(.)/g, '$1$1') : h, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function packHex(hex: string): number {
  const [r, g, b] = hexToRGB(hex);
  return packRGB(r, g, b);
}

export const R = (c: number): number => c & 255;
export const G = (c: number): number => (c >>> 8) & 255;
export const B = (c: number): number => (c >>> 16) & 255;

export function lerpPacked(a: number, b: number, t: number): number {
  if (t <= 0) return a | 0;
  if (t >= 1) return b | 0;
  return packRGB(
    Math.round(R(a) + (R(b) - R(a)) * t),
    Math.round(G(a) + (G(b) - G(a)) * t),
    Math.round(B(a) + (B(b) - B(a)) * t),
  );
}

export function scalePacked(c: number, k: number): number {
  return packRGB(Math.min(255, Math.round(R(c) * k)), Math.min(255, Math.round(G(c) * k)), Math.min(255, Math.round(B(c) * k)));
}

/** Expand authored key colours (dark to light) to an n-step ramp. */
export function expandRamp(keys: readonly string[], n = 8): Uint32Array {
  const packed = keys.map(packHex);
  const out = new Uint32Array(n);
  for (let i = 0; i < n; i++) {
    const p = (i * (packed.length - 1)) / (n - 1);
    const k = Math.min(packed.length - 2, Math.floor(p));
    out[i] = lerpPacked(packed[k]!, packed[k + 1]!, p - k);
  }
  return out;
}

export function packedToCss(c: number): string {
  return `rgb(${R(c)},${G(c)},${B(c)})`;
}

/** Packed ABGR to 0xRRGGBB (Phaser colour format). */
export function packedToRGB24(c: number): number {
  return (R(c) << 16) | (G(c) << 8) | B(c);
}
