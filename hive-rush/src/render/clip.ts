/** Near-plane clipping for world-space polygons (round 23: no full-screen blowups at the lens). */

/** Near clip plane (m) for world quads. */
export const NEAR_Z = 0.3;

/** Sutherland-Hodgman clip of an xyz polygon against z >= NEAR_Z; returns the vertex count. */
export function clipNear(src: Float64Array, n: number, dst: Float64Array): number {
  let m = 0;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const za = src[i * 3 + 2]!;
    const zb = src[j * 3 + 2]!;
    const ina = za >= NEAR_Z;
    const inb = zb >= NEAR_Z;
    if (ina) {
      dst[m * 3] = src[i * 3]!;
      dst[m * 3 + 1] = src[i * 3 + 1]!;
      dst[m * 3 + 2] = za;
      m++;
    }
    if (ina !== inb) {
      const t = (NEAR_Z - za) / (zb - za);
      dst[m * 3] = src[i * 3]! + (src[j * 3]! - src[i * 3]!) * t;
      dst[m * 3 + 1] = src[i * 3 + 1]! + (src[j * 3 + 1]! - src[i * 3 + 1]!) * t;
      dst[m * 3 + 2] = NEAR_Z;
      m++;
    }
  }
  return m;
}

