/**
 * Smooth 1D value noise for camera shake: a hashed lattice with a quintic fade, so the
 * offset glides between random targets instead of jumping frame to frame (the Run 3 glitch
 * hunt found the old 7-11 Hz sines read as single-frame jitter at 60 Hz). Range [-1, 1].
 */
function lattice(i: number, seed: number): number {
  let h = (Math.imul(i | 0, 0x27d4eb2d) ^ Math.imul(seed | 0, 0x165667b1)) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b) >>> 0;
  h = (h ^ (h >>> 13)) >>> 0;
  return (h / 0xffffffff) * 2 - 1;
}

export function noise1(t: number, seed = 0): number {
  const i = Math.floor(t);
  const f = t - i;
  const u = f * f * f * (f * (f * 6 - 15) + 10);
  const a = lattice(i, seed);
  return a + (lattice(i + 1, seed) - a) * u;
}
