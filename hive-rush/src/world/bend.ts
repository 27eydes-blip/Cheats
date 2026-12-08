/**
 * Track curvature. Curvature is a smooth function of track distance: four octaves of sine per
 * axis, scaled per zone. The renderer integrates it outward from the camera
 * (vel += curvature * dz; offset += vel * dz) so the tunnel genuinely snakes, and every sprite
 * uses the same offset table.
 */
import { trackScalar } from './track';
import { BEND, zoneMixAt, zoneScalar, type ZoneMix } from './zones';

const mix: ZoneMix = { a: 0, b: 0, w: 0 };

export function curvatureAt(s: number, out: { x: number; y: number }): void {
  let cx = 0;
  let cy = 0;
  for (const o of BEND.octavesX) cx += o[1]! * Math.sin(o[0]! * Math.PI * 2 * s + o[2]!);
  for (const o of BEND.octavesY) cy += o[1]! * Math.sin(o[0]! * Math.PI * 2 * s + o[2]!);
  const amp = zoneScalar(zoneMixAt(s, mix), 'bendAmp') * trackScalar(s, 'bend') * BEND.scale;
  out.x = cx * amp;
  out.y = cy * amp;
}

/** Per-frame table of bend offsets and radius scale sampled along depth. */
export class BendTable {
  readonly dz: number;
  readonly n: number;
  readonly bx: Float64Array;
  readonly by: Float64Array;
  readonly rs: Float64Array;
  private readonly c = { x: 0, y: 0 };
  private readonly m: ZoneMix = { a: 0, b: 0, w: 0 };

  constructor(maxDepth = 20, dz = 0.1) {
    this.dz = dz;
    this.n = Math.ceil(maxDepth / dz) + 2;
    this.bx = new Float64Array(this.n);
    this.by = new Float64Array(this.n);
    this.rs = new Float64Array(this.n);
  }

  /** Integrate from the camera at track distance s. */
  build(s: number): void {
    let ox = 0;
    let oy = 0;
    let vx = 0;
    let vy = 0;
    const dz = this.dz;
    for (let i = 0; i < this.n; i++) {
      const z = i * dz;
      this.bx[i] = ox;
      this.by[i] = oy;
      this.rs[i] = zoneScalar(zoneMixAt(s + z, this.m), 'radiusScale') * trackScalar(s + z, 'radius');
      curvatureAt(s + z, this.c);
      vx += this.c.x * dz;
      vy += this.c.y * dz;
      ox += vx * dz;
      oy += vy * dz;
    }
  }

  /** Linear lookup; writes bend x/y and radius scale at depth z. */
  sample(z: number, out: { x: number; y: number; r: number }): void {
    let f = z / this.dz;
    if (f < 0) f = 0;
    const max = this.n - 2;
    if (f > max) f = max;
    const i = f | 0;
    const t = f - i;
    out.x = this.bx[i]! + (this.bx[i + 1]! - this.bx[i]!) * t;
    out.y = this.by[i]! + (this.by[i + 1]! - this.by[i]!) * t;
    out.r = this.rs[i]! + (this.rs[i + 1]! - this.rs[i]!) * t;
  }
}
