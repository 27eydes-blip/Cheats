/**
 * Pseudo-3D honeycomb tunnel. No 3D engine: every cell is projected by hand and emitted as
 * flat, palette-ramped polygons into display lists, far to near. See DESIGN.md.
 *
 * Per cell (near LOD): wax rim (hex) -> opening -> recessed back face and the inner side faces
 * that face the camera, clipped to the opening in screen space (real parallax as the camera
 * moves) -> lit lip chevron and specular glint. Materials: plain wax, capped, honey (emissive,
 * shimmer, meniscus), brood (larva wiggling), pollen (granules), torn, royal.
 */
import { hash01 } from '../core/rng';
import { noise1 } from '../core/noise';
import { BendTable } from '../world/bend';
import { CellTypeCache } from '../world/cells';
import { APOTHEM, CELL_W, COLS, CR, NX, NY, R, ROW, TX, TY, VX, VY } from '../world/geometry';
import {
  CELL,
  FOG_LEVELS,
  RAMP,
  RAMP_STEPS,
  rampSetFor,
  zoneColor,
  zoneMixAt,
  zoneScalar,
  type RampSet,
  type ZoneMix,
} from '../world/zones';
import { lerpPacked } from './color';
import { BLEND_ADD, BLEND_ALPHA, BLEND_NORMAL, type DisplayList } from './displaylist';

/**
 * Field of view scale for a frame: speed and boost widen it, and so does open space (a big room
 * needs a wider lens to feel fast; ~7% at full openness).
 */
export function fovFor(speed: number, boost: number, open: number): number {
  return 1 / (1 + 0.1 * boost + Math.max(0, speed - 16) * 0.003 + 0.07 * open);
}

export interface View {
  /** camera track distance (m) */
  s: number;
  /** screen rotation applied to tunnel space (rad) */
  roll: number;
  /** headlamp (the bee) position in the cross-section, unscaled units, and its depth */
  lampX: number;
  lampY: number;
  lampZ: number;
  speed: number;
  /** focal-length multiplier (FOV breathing; <1 is wider) */
  fov: number;
  /** camera offset in the cross-section (m): 0 in corridors, follows the bee in open spaces */
  camX: number;
  camY: number;
  /** deterministic animation clock (s) */
  time: number;
  /** screen-space camera sway in internal px */
  swayX: number;
  swayY: number;
  /** 0..1 boost amount, for FX */
  boost: number;
}

export interface TunnelLists {
  main: DisplayList;
  decal: DisplayList;
  glow: DisplayList;
}

export interface TunnelStats {
  cells: number;
  polys: number;
}

const Z_NEAR = 0.42;
export const Z_FAR = 17.2;
/** draw distance of the open spaces */
export const Z_MAX = 52;
const LOD_NEAR = 9;
const LOD_MID = 14;
/** metres over which a cell cross-fades into its next level of detail */
const LOD_FADE = 1.5;
/** shade -> ramp step for wax rims */
const LV = 3.9;

/** full-hex vertex offsets in wall space, in units of (CELL_W, CR): near tip first, clockwise */
const HEX_DU = [0, 0.5, 0.5, 0, -0.5, -0.5];
const HEX_DZ = [-1, -0.5, 0.5, 1, 0.5, -0.5];
/** vertex index lists for whole cells and for the two halves of a corner-straddling cell */
const PART_FULL = [0, 1, 2, 3, 4, 5];
const PART_RIGHT = [0, 1, 2, 3];
const PART_LEFT = [3, 4, 5, 0];

const clamp = (v: number, a: number, b: number): number => (v < a ? a : v > b ? b : v);
const smoothstep = (a: number, b: number, x: number): number => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

export class TunnelRenderer {
  W = 0;
  H = 0;
  cx = 0;
  cy = 0;
  F = 0;
  readonly bend = new BendTable(Z_MAX + 2, 0.2);
  readonly cache = new CellTypeCache(ROW);
  stats: TunnelStats = { cells: 0, polys: 0 };
  /** distance (m) inside which cells get full recess/bevel detail; lowered by adaptive quality */
  lodNear = LOD_NEAR;
  /** blend mode / alpha for cell detail: alpha while a cell cross-fades between LODs */
  private fb = BLEND_NORMAL;
  private fa = 255;

  /** projected vanishing point of the current frame */
  vpx = 0;
  vpy = 0;
  /** screen radius of the tunnel at Z_FAR */
  vpr = 0;

  cosR = 1;
  sinR = 0;
  private view!: View;
  private readonly mix: ZoneMix = { a: 0, b: 0, w: 0 };
  private readonly bs = { x: 0, y: 0, r: 1 };

  // scratch polygons (screen space)
  private readonly rimX = new Float32Array(8);
  private readonly rimY = new Float32Array(8);
  private readonly opX = new Float32Array(8);
  private readonly opY = new Float32Array(8);
  private readonly bkX = new Float32Array(8);
  private readonly bkY = new Float32Array(8);
  private readonly qX = new Float32Array(4);
  private readonly qY = new Float32Array(4);
  private readonly tX = new Float32Array(8);
  private readonly tY = new Float32Array(8);
  private readonly cA = new Float32Array(16);
  private readonly cB = new Float32Array(16);
  private readonly cC = new Float32Array(16);
  private readonly cD = new Float32Array(16);
  // wall-space scratch
  private readonly wu = new Float64Array(8);
  private readonly wz = new Float64Array(8);
  /** last projected point */
  px = 0;
  py = 0;
  pz = 0;

  resize(w: number, h: number): void {
    this.W = w;
    this.H = h;
  }

  /** Project a cross-section point (unscaled x, y) at depth z; result in px/py. */
  project(x: number, y: number, z: number): void {
    this.bend.sample(z, this.bs);
    const X = x * this.bs.r + this.bs.x - this.view.camX;
    const Y = y * this.bs.r + this.bs.y - this.view.camY;
    const xr = X * this.cosR - Y * this.sinR;
    const yr = X * this.sinR + Y * this.cosR;
    const k = this.F / (z < 0.05 ? 0.05 : z);
    this.px = this.cx + xr * k;
    this.py = this.cy - yr * k;
    this.pz = z;
  }

  /** Project a world point (m, no tunnel radius scaling) at depth z; result in px/py. */
  projectW(x: number, y: number, z: number): void {
    this.bend.sample(z, this.bs);
    const X = x + this.bs.x - this.view.camX;
    const Y = y + this.bs.y - this.view.camY;
    const xr = X * this.cosR - Y * this.sinR;
    const yr = X * this.sinR + Y * this.cosR;
    const k = this.F / (z < 0.05 ? 0.05 : z);
    this.px = this.cx + xr * k;
    this.py = this.cy - yr * k;
    this.pz = z;
  }

  /** Project wall-space (u, z) on the wall starting at unwrapped wall index wallU, pushed `out` behind the surface. */
  private projectWall(wallU: number, u: number, z: number, out: number): void {
    const wi = ((wallU % 6) + 6) % 6;
    const t = (u - wallU * R) / R;
    const x = VX[wi]! + (VX[wi + 1]! - VX[wi]!) * t - NX[wi]! * out;
    const y = VY[wi]! + (VY[wi + 1]! - VY[wi]!) * t - NY[wi]! * out;
    this.project(x, y, z);
  }

  beginFrame(view: View): void {
    this.view = view;
    const short = Math.min(this.W, this.H);
    this.F = 0.95 * short * view.fov;
    this.cx = this.W / 2 + view.swayX;
    this.cy = this.H / 2 + view.swayY;
    this.cosR = Math.cos(view.roll);
    this.sinR = Math.sin(view.roll);
    this.bend.build(view.s);
    this.project(0, 0, Z_FAR);
    this.vpx = this.px;
    this.vpy = this.py;
    this.bend.sample(Z_FAR, this.bs);
    this.vpr = (APOTHEM * this.bs.r * this.F) / Z_FAR;
  }

  /** Emit the whole tunnel. beginFrame() first. */
  build(lists: TunnelLists, reduced: boolean, zMin = 0, zMax = Z_FAR, background = true): void {
    const v = this.view;
    const { main } = lists;

    if (background) this.drawBackground(main, lists.glow);

    const rMin = Math.ceil((v.s + Math.max(Z_NEAR + CR, zMin + CR * 0.5)) / ROW);
    const rMax = Math.floor((v.s + Math.min(Z_FAR, zMax - CR * 0.5)) / ROW);
    for (let r = rMax; r >= rMin; r--) this.drawRow(r, lists, reduced);
  }

  resetStats(): void {
    this.stats.cells = 0;
    this.stats.polys = 0;
  }

  private drawBackground(main: DisplayList, glow: DisplayList): void {
    const v = this.view;
    zoneMixAt(v.s + Z_FAR, this.mix);
    const fogFar = zoneColor(this.mix, 'fogFar');
    const vp = zoneColor(this.mix, 'vpGlow');
    // the far end of the tunnel: stepped glow rings into the vanishing point. Flat colours: a
    // screen-space dither inside a ring that moves with the camera swims (round 23)
    const rings = 6;
    const base = this.vpr * 1.2;
    for (let i = 0; i < rings; i++) {
      const t = (i + 1) / rings;
      const r = base * (1 - t * 0.8);
      const a = lerpPacked(fogFar, vp, t * t * 0.75);
      const b = lerpPacked(fogFar, vp, Math.min(1, (t + 1 / rings) * (t + 1 / rings) * 0.75));
      main.circle(this.vpx, this.vpy, r, lerpPacked(a, b, 6 / 16));
    }
    // soft additive halo over the far cells
    glow.circle(this.vpx, this.vpy, base * 2.6, vp, BLEND_ADD, 10);
    glow.circle(this.vpx, this.vpy, base * 1.7, vp, BLEND_ADD, 12);
  }

  private drawRow(r: number, lists: TunnelLists, reduced: boolean): void {
    const v = this.view;
    const zc = r * ROW - v.s;
    const zw = r * ROW;
    const m = zoneMixAt(zw, this.mix);
    const set = rampSetFor(m);
    const fogNear = zoneScalar(m, 'fogNear');
    const fogFarD = zoneScalar(m, 'fogFar');
    const fogT = smoothstep(fogNear, fogFarD, zc);
    if (fogT >= 0.999) return;
    let ambient = zoneScalar(m, 'ambient');
    const flicker = zoneScalar(m, 'flicker');
    if (flicker > 0) {
      // a smooth, uneasy breathing of the light; the old 11 Hz random steps strobed (round 23)
      const f = 0.5 + 0.5 * noise1(v.time * 3.5, 99);
      ambient *= 1 - flicker * 0.45 * f;
    }
    const lampI = zoneScalar(m, 'lamp');
    const glowCol = zoneColor(m, 'glow');
    const odd = r & 1;
    for (let c = 0; c < COLS; c++) {
      this.drawCell(r, c, odd, zc, set, fogT, ambient, lampI, glowCol, lists, reduced);
    }
  }

  private drawCell(
    r: number,
    c: number,
    odd: number,
    zc: number,
    set: RampSet,
    fogT: number,
    ambient: number,
    lampI: number,
    glowCol: number,
    lists: TunnelLists,
    reduced: boolean,
  ): void {
    const v = this.view;
    const main = lists.main;
    const type = this.cache.get(r, c);
    const u0 = (c + 0.5 + 0.5 * odd) * CELL_W;
    const corner = odd === 1 && (c + 1) % 3 === 0;
    const h1 = hash01(r, c, 1);
    const h2 = hash01(r, c, 2);
    const fogJ = hash01(r, c, 5);
    // LOD with cross-fade bands: across the last LOD_FADE metres before each switch the coarser
    // level is drawn and the finer one fades in over it, so detail never pops (round 23)
    const lod = zc < this.lodNear ? 0 : zc < LOD_MID ? 1 : 2;
    const fadeNear = lod === 0 && !reduced ? Math.min(1, (this.lodNear - zc) / LOD_FADE) : 1;
    const fadeMid = lod === 1 ? Math.min(1, (LOD_MID - zc) / LOD_FADE) : 1;

    // fog level: continuous (blended between table rows), so a cell's colour glides as it nears;
    // stepped, randomly rounded levels made cells change colour in visible jumps (round 23)
    const fl = fogT * (FOG_LEVELS - 1);
    const emissive = type === CELL.honey || type === CELL.royal;
    const flE = fogT * fogT * (FOG_LEVELS - 1);
    void fogJ;

    // lighting at the cell centre (cross-section units scaled by the local radius)
    this.bend.sample(zc, this.bs);
    const rs = this.bs.r;
    const uw = ((u0 % (6 * R)) + 6 * R) % (6 * R);
    const wC = Math.min(5, Math.floor((uw + 1e-6) / R));
    const tC = (uw - wC * R) / R;
    const Px = (VX[wC]! + (VX[wC + 1]! - VX[wC]!) * tC) * rs;
    const Py = (VY[wC]! + (VY[wC + 1]! - VY[wC]!) * tC) * rs;
    const Pz = zc;
    let Lx = v.lampX * rs - Px;
    let Ly = v.lampY * rs - Py;
    let Lz = v.lampZ - Pz;
    const d2 = Lx * Lx + Ly * Ly + Lz * Lz;
    const dl = Math.sqrt(d2);
    Lx /= dl;
    Ly /= dl;
    Lz /= dl;
    const att = lampI / (1 + 0.045 * d2);
    const pl = Math.sqrt(Px * Px + Py * Py + Pz * Pz);
    let Hx = Lx - Px / pl;
    let Hy = Ly - Py / pl;
    let Hz = Lz - Pz / pl;
    const hl = Math.sqrt(Hx * Hx + Hy * Hy + Hz * Hz) || 1;
    Hx /= hl;
    Hy /= hl;
    Hz /= hl;
    const glowN = this.cache.emissiveNeighbours(r, c);
    const jitter = (h1 - 0.5) * 0.7;

    // number of parts (corner cells fold across two walls)
    const parts = corner ? 2 : 1;
    let any = false;
    for (let p = 0; p < parts; p++) {
      const idx = corner ? (p === 0 ? PART_RIGHT : PART_LEFT) : PART_FULL;
      const n = idx.length;
      const wallU = corner ? Math.round(u0 / R) - p : Math.floor(u0 / R);
      const wi = ((wallU % 6) + 6) % 6;
      const Nx = NX[wi]!;
      const Ny = NY[wi]!;
      const diff = Math.max(0, Nx * Lx + Ny * Ly);
      const nh = Math.max(0, Nx * Hx + Ny * Hy);
      const spec = nh > 0.85 ? Math.pow(nh, 40) * att * 2.2 : 0;
      const shade = ambient + diff * att + glowN * 0.075 + jitter * 0.12;

      // --- rim -----------------------------------------------------------------------------
      for (let i = 0; i < n; i++) {
        const k = idx[i]!;
        this.projectWall(wallU, u0 + HEX_DU[k]! * CELL_W, zc + HEX_DZ[k]! * CR, 0);
        this.rimX[i] = this.px;
        this.rimY[i] = this.py;
      }
      if (this.offscreen(this.rimX, this.rimY, n)) continue;
      any = true;

      const rimRamp =
        type === CELL.royal ? RAMP.royal : type === CELL.torn ? RAMP.torn : h2 < 0.5 ? RAMP.wax : RAMP.waxAlt;
      if (lod === 2 || fadeMid < 1) {
        // far: one flat polygon tinted by what the cell holds
        let ramp = rimRamp;
        let s = shade * 0.82;
        let f = fl;
        if (type === CELL.honey) {
          ramp = RAMP.honey;
          s = 0.75 + 0.15 * h1;
          f = flE;
        } else if (type === CELL.capped) {
          ramp = RAMP.cap;
          s = shade * 0.7;
        } else if (type === CELL.pollen) {
          ramp = h2 < 0.33 ? RAMP.pollenA : h2 < 0.66 ? RAMP.pollenB : RAMP.pollenC;
          s = shade * 0.85;
        } else if (type === CELL.royal) {
          s = 0.8;
          f = flE;
        } else if (type === CELL.plain || type === CELL.torn || type === CELL.brood) {
          s = shade * 0.62;
        }
        this.emitRamp(main, this.rimX, this.rimY, n, set, ramp, f, s * LV, true);
        if (lod === 2) continue;
        this.fade(fadeMid);
      }
      const nearDetail = lod === 0 && !reduced && fadeNear >= 1;
      // mid distance: the rim is one hex under the opening; near: bevelled ring segments below
      if (!nearDetail) this.emitRamp(main, this.rimX, this.rimY, n, set, rimRamp, fl, shade * LV, true);

      // --- opening ---------------------------------------------------------------------------
      const torn = type === CELL.torn;
      const openK = torn ? 0.86 : type === CELL.capped ? 0.88 : 0.83 + 0.04 * h2;
      const ou = (h1 - 0.5) * 0.04 * CELL_W;
      const oz = (h2 - 0.5) * 0.06 * CR;
      for (let i = 0; i < n; i++) {
        const k = idx[i]!;
        let du = HEX_DU[k]! * openK;
        let dz = HEX_DZ[k]! * openK;
        if (torn) {
          du += (hash01(r * 7 + k, c, 41) - 0.5) * 0.22;
          dz += (hash01(r * 7 + k, c, 43) - 0.5) * 0.34;
        }
        // corner halves keep their split edge on the corner line
        const uu = corner && HEX_DU[k] === 0 ? u0 : u0 + du * CELL_W + ou;
        this.wu[i] = uu;
        this.wz[i] = zc + dz * CR + oz;
        this.projectWall(wallU, uu, this.wz[i]!, 0);
        this.opX[i] = this.px;
        this.opY[i] = this.py;
      }

      if (lod === 1 || reduced || fadeNear < 1) {
        this.drawOpeningFlat(main, type, set, n, fl, flE, shade, h1, h2);
        this.emitLip(main, idx, n, set, rimRamp, fl, shade, spec, zc);
        this.fade(1);
        if (emissive && !reduced) this.emitGlow(lists.glow, glowCol, fogT, h1, zc, n);
        if (fadeNear >= 1 || lod !== 0 || reduced) continue;
        this.fade(fadeNear);
      }

      // --- near: bevelled wax rim + recessed cell with parallax --------------------------------
      this.emitRimBevel(main, idx, n, set, rimRamp, fl, shade, spec);
      this.drawCavity(lists, type, set, idx, n, wallU, u0, zc, fl, flE, shade, h1, h2, r, c, Lx, Ly, Lz, att, ambient, corner);
      this.emitGlint(main, idx, set, rimRamp, fl, spec, zc);
      this.fade(1);
      if (emissive && fadeNear >= 1) this.emitGlow(lists.glow, glowCol, fogT, h1, zc, n);
    }
    if (any) this.stats.cells++;
    if (any && !corner) this.maybeWorker(lists.decal, r, c, u0, zc, set, fl, type);
  }

  /** Cell detail drawn from here on blends in at `k` (1 = opaque, the normal path). */
  private fade(k: number): void {
    if (k >= 1) {
      this.fb = BLEND_NORMAL;
      this.fa = 255;
    } else {
      this.fb = BLEND_ALPHA;
      this.fa = Math.max(1, Math.round(k * k * (3 - 2 * k) * 255));
    }
  }

  private offscreen(xs: Float32Array, ys: Float32Array, n: number): boolean {
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (let i = 0; i < n; i++) {
      const x = xs[i]!;
      const y = ys[i]!;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
    return maxX < 0 || maxY < 0 || minX > this.W || minY > this.H;
  }

  /** Emit a polygon shaded on a ramp: `level` is a fractional ramp step, dithered between steps. */
  private emitRamp(
    list: DisplayList,
    xs: ArrayLike<number>,
    ys: ArrayLike<number>,
    n: number,
    set: RampSet,
    ramp: number,
    fog: number,
    level: number,
    count: boolean,
  ): void {
    // one flat colour, blended between ramp steps and fog levels: no screen-space dither that
    // swims as the camera moves, no colour steps as the cell nears (round 23)
    const col = rampBlend(set.fogged, ramp, fog, level);
    list.poly(xs, ys, n, col, col, 0, this.fb, this.fa);
    if (count) this.stats.polys++;
  }

  private rampColor(set: RampSet, ramp: number, fog: number, level: number): number {
    return rampBlend(set.fogged, ramp, fog, level);
  }

  private drawOpeningFlat(
    main: DisplayList,
    type: number,
    set: RampSet,
    n: number,
    fl: number,
    flE: number,
    shade: number,
    h1: number,
    h2: number,
  ): void {
    const t = this.view.time;
    switch (type) {
      case CELL.honey: {
        const sh = 0.5 + 0.5 * Math.sin(t * 1.3 + h1 * 6.283);
        this.emitRamp(main, this.opX, this.opY, n, set, RAMP.honey, flE, 3.6 + sh * 1.6, true);
        break;
      }
      case CELL.capped:
        this.emitRamp(main, this.opX, this.opY, n, set, RAMP.cap, fl, shade * 3.5, true);
        break;
      case CELL.pollen: {
        const ramp = h2 < 0.33 ? RAMP.pollenA : h2 < 0.66 ? RAMP.pollenB : RAMP.pollenC;
        this.emitRamp(main, this.opX, this.opY, n, set, ramp, fl, shade * 4.4, true);
        break;
      }
      case CELL.royal:
        this.emitRamp(main, this.opX, this.opY, n, set, RAMP.jelly, flE, 4.2, true);
        break;
      case CELL.brood:
        this.emitRamp(main, this.opX, this.opY, n, set, RAMP.brood, fl, shade * 2.6, true);
        break;
      default:
        this.emitRamp(main, this.opX, this.opY, n, set, RAMP.cavity, fl, shade * 2.4, true);
    }
  }

  /**
   * Near cells: the wax wall around the opening as six bevelled segments (rim edge -> opening
   * edge). The near-side slopes face the camera and the lamp: the thick lit upper lip. The far
   * slopes fall into shadow. Writes far fewer pixels than a full hex under the opening.
   */
  private emitRimBevel(main: DisplayList, idx: readonly number[], n: number, set: RampSet, ramp: number, fl: number, shade: number, spec: number): void {
    const base = shade * LV;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const a = idx[i]!;
      const b = idx[j]!;
      // degenerate split edge of a corner half
      if (HEX_DU[a] === 0 && HEX_DU[b] === 0) continue;
      const dz = HEX_DZ[a]! + HEX_DZ[b]!;
      const bevel = dz < -0.1 ? 1.25 + spec * 2.2 : dz > 0.1 ? -0.55 : 0.35;
      this.qX[0] = this.rimX[i]!;
      this.qY[0] = this.rimY[i]!;
      this.qX[1] = this.rimX[j]!;
      this.qY[1] = this.rimY[j]!;
      this.qX[2] = this.opX[j]!;
      this.qY[2] = this.opY[j]!;
      this.qX[3] = this.opX[i]!;
      this.qY[3] = this.opY[i]!;
      this.emitRamp(main, this.qX, this.qY, 4, set, ramp, fl, base + bevel, true);
    }
  }

  private emitGlint(main: DisplayList, idx: readonly number[], set: RampSet, ramp: number, fl: number, spec: number, zc: number): void {
    if (spec <= 0.35) return;
    const k = idx.indexOf(0);
    if (k < 0) return;
    const g = this.rampColor(set, ramp, fl, 7);
    main.rect(Math.floor(this.opX[k]!), Math.floor(this.opY[k]!) - 1, 1, 1, g, this.fb, this.fa);
    if (spec > 0.8 && zc < 6) main.rect(Math.floor(this.opX[k]!) + 1, Math.floor(this.opY[k]!) - 1, 1, 1, g, this.fb, this.fa);
  }

  /** Lit chevron on the near lip of the opening (the "thick lit upper lip") plus the wet glint. */
  private emitLip(
    main: DisplayList,
    idx: readonly number[],
    n: number,
    set: RampSet,
    ramp: number,
    fl: number,
    shade: number,
    spec: number,
    zc: number,
  ): void {
    if (zc > LOD_MID) return;
    const hi = this.rampColor(set, ramp, fl, shade * LV + 1.7 + spec * 3);
    for (let i = 0; i < n; i++) {
      const a = idx[i]!;
      const b = idx[(i + 1) % n]!;
      // near edges: those touching the near tip (vertex 0) of the hex
      if (!((a === 0 && b === 1) || (a === 5 && b === 0))) continue;
      main.line(this.opX[i]!, this.opY[i]!, this.opX[(i + 1) % n]!, this.opY[(i + 1) % n]!, hi, this.fb, this.fa);
    }
    if (spec > 0.35) {
      // wet specular glint at the near tip
      const k = idx.indexOf(0);
      if (k >= 0) {
        const g = this.rampColor(set, ramp, fl, 7);
        main.rect(Math.floor(this.opX[k]!), Math.floor(this.opY[k]!) - 1, 1, 1, g, this.fb, this.fa);
        if (spec > 0.8 && zc < 6) main.rect(Math.floor(this.opX[k]!) + 1, Math.floor(this.opY[k]!) - 1, 1, 1, g, this.fb, this.fa);
      }
    }
  }

  private emitGlow(glow: DisplayList, col: number, fogT: number, h1: number, zc: number, n: number): void {
    if (zc > 13) return;
    // centre and size of the opening
    let cx = 0;
    let cy = 0;
    for (let i = 0; i < n; i++) {
      cx += this.opX[i]!;
      cy += this.opY[i]!;
    }
    cx /= n;
    cy /= n;
    const rad = Math.hypot(this.opX[0]! - this.opX[n >> 1]!, this.opY[0]! - this.opY[n >> 1]!) * 0.55;
    const sh = 0.6 + 0.4 * Math.sin(this.view.time * 1.3 + h1 * 6.283);
    const a = (1 - fogT) * sh;
    // one soft disc per glowing cell, capped in size so near cells don't flood the frame
    glow.circle(cx, cy, Math.min(rad * 1.15, 18), col, BLEND_ADD, Math.round(40 * a));
  }

  /** Clip (sx, sy, n) against the convex opening polygon; result in cA/cB, returns count. */
  private clipToOpening(sx: ArrayLike<number>, sy: ArrayLike<number>, n: number, on: number): number {
    // orientation of the opening
    let area = 0;
    for (let i = 0, j = on - 1; i < on; j = i++) area += this.opX[j]! * this.opY[i]! - this.opX[i]! * this.opY[j]!;
    const sgn = area >= 0 ? 1 : -1;
    let inX = this.cA;
    let inY = this.cB;
    let outX = this.cC;
    let outY = this.cD;
    for (let i = 0; i < n; i++) {
      inX[i] = sx[i]!;
      inY[i] = sy[i]!;
    }
    let cnt = n;
    for (let e = 0; e < on && cnt > 0; e++) {
      const ax = this.opX[e]!;
      const ay = this.opY[e]!;
      const bx = this.opX[(e + 1) % on]!;
      const by = this.opY[(e + 1) % on]!;
      const ex = bx - ax;
      const ey = by - ay;
      let oc = 0;
      for (let i = 0; i < cnt; i++) {
        const j = (i + 1) % cnt;
        const px = inX[i]!;
        const py = inY[i]!;
        const qx = inX[j]!;
        const qy = inY[j]!;
        const dp = sgn * (ex * (py - ay) - ey * (px - ax));
        const dq = sgn * (ex * (qy - ay) - ey * (qx - ax));
        if (dp >= 0) {
          if (oc < 15) {
            outX[oc] = px;
            outY[oc] = py;
            oc++;
          }
        }
        if ((dp >= 0) !== (dq >= 0)) {
          const t = dp / (dp - dq);
          if (oc < 15) {
            outX[oc] = px + (qx - px) * t;
            outY[oc] = py + (qy - py) * t;
            oc++;
          }
        }
      }
      const tx = inX;
      const ty = inY;
      inX = outX;
      inY = outY;
      outX = tx;
      outY = ty;
      cnt = oc;
    }
    // result must live in cA/cB
    if (inX !== this.cA) {
      for (let i = 0; i < cnt; i++) {
        this.cA[i] = inX[i]!;
        this.cB[i] = inY[i]!;
      }
    }
    return cnt;
  }

  private drawCavity(
    lists: TunnelLists,
    type: number,
    set: RampSet,
    idx: readonly number[],
    n: number,
    wallU: number,
    u0: number,
    zc: number,
    fl: number,
    flE: number,
    shade: number,
    h1: number,
    h2: number,
    r: number,
    c: number,
    Lx: number,
    Ly: number,
    Lz: number,
    att: number,
    ambient: number,
    corner: boolean,
  ): void {
    const main = lists.main;
    const t = this.view.time;
    const wi = ((wallU % 6) + 6) % 6;

    if (type === CELL.capped) {
      // wax cap: darker ring, mid dome, highlight offset toward the near tip
      this.emitRamp(main, this.opX, this.opY, n, set, RAMP.cap, fl, shade * 3.4 - 0.9, true);
      this.scaledOpening(0.74, 0, 0, n);
      this.emitRamp(main, this.tX, this.tY, n, set, RAMP.cap, fl, shade * 3.6, true);
      if (!corner) {
        const nx = this.opX[0]! - this.opX[3]!;
        const ny = this.opY[0]! - this.opY[3]!;
        this.scaledOpening(0.34, nx * 0.16, ny * 0.16, n);
        this.emitRamp(main, this.tX, this.tY, n, set, RAMP.cap, fl, shade * 3.6 + 0.9, true);
      }
      return;
    }

    const depth =
      type === CELL.honey ? 0.045 : type === CELL.pollen ? 0.07 : type === CELL.royal ? 0.08 : type === CELL.brood ? 0.15 : 0.21;
    const backK = type === CELL.honey ? 0.86 : 0.7;

    // (no base fill under the cavity: the back face and the visible side faces tile the
    // opening exactly, so a base would be pure overdraw)

    // back face, pushed behind the wall
    for (let i = 0; i < n; i++) {
      const k = idx[i]!;
      const uu = corner && HEX_DU[k] === 0 ? u0 : u0 + (this.wu[i]! - u0) * backK;
      const zz = zc + (this.wz[i]! - zc) * backK;
      this.projectWall(wallU, uu, zz, depth);
      this.bkX[i] = this.px;
      this.bkY[i] = this.py;
    }

    let backRamp: number = RAMP.cavity;
    let backLevel = shade * 1.5;
    let backFog = fl;
    const shimmer = 0.5 + 0.5 * Math.sin(t * 1.3 + h1 * 6.283 + r * 0.21);
    if (type === CELL.honey) {
      backRamp = RAMP.honey;
      backLevel = 2.9 + shimmer * 1.7;
      backFog = flE;
    } else if (type === CELL.pollen) {
      backRamp = h2 < 0.33 ? RAMP.pollenA : h2 < 0.66 ? RAMP.pollenB : RAMP.pollenC;
      backLevel = shade * 3.4 + 0.2;
    } else if (type === CELL.royal) {
      backRamp = RAMP.jelly;
      backLevel = 3.2 + shimmer * 1.4;
      backFog = flE;
    } else if (type === CELL.brood) {
      backRamp = RAMP.brood;
      backLevel = shade * 3.0;
    }
    let cn = this.clipToOpening(this.bkX, this.bkY, n, n);
    if (cn >= 3) this.emitRamp(main, this.cA, this.cB, cn, set, backRamp, backFog, backLevel, true);

    // inner side faces that face the camera
    const sideRamp =
      type === CELL.honey ? RAMP.honey : type === CELL.royal ? RAMP.royal : type === CELL.pollen ? backRamp : RAMP.cavity;
    const ucam = wallU * R + R / 2;
    for (let i = 0; i < n; i++) {
      const a = idx[i]!;
      const b = idx[(i + 1) % n]!;
      // the split line of a corner half is not a face
      if (corner && HEX_DU[a] === 0 && HEX_DU[b] === 0) continue;
      const j = (i + 1) % n;
      const mu = (this.wu[i]! + this.wu[j]!) * 0.5;
      const mz = (this.wz[i]! + this.wz[j]!) * 0.5;
      let nu = u0 - mu;
      let nz = zc - mz;
      const nl = Math.hypot(nu, nz) || 1;
      nu /= nl;
      nz /= nl;
      if ((ucam - mu) * nu + (0 - mz) * nz <= 0) continue;
      // face normal in 3D: tangent * nu + depth axis * nz
      const fx = TX[wi]! * nu;
      const fy = TY[wi]! * nu;
      const fz = nz;
      const fd = Math.max(0, fx * Lx + fy * Ly + fz * Lz);
      let level = (ambient * 0.55 + fd * att * 1.1) * 4.4;
      if (type === CELL.honey) level = 2.2 + fd * 1.5 + shimmer * 0.6;
      else if (type === CELL.royal) level = 2.6 + fd * 2;
      this.qX[0] = this.opX[i]!;
      this.qY[0] = this.opY[i]!;
      this.qX[1] = this.opX[j]!;
      this.qY[1] = this.opY[j]!;
      this.qX[2] = this.bkX[j]!;
      this.qY[2] = this.bkY[j]!;
      this.qX[3] = this.bkX[i]!;
      this.qY[3] = this.bkY[i]!;
      cn = this.clipToOpening(this.qX, this.qY, 4, n);
      if (cn >= 3) this.emitRamp(main, this.cA, this.cB, cn, set, sideRamp, type === CELL.honey ? flE : fl, level, true);
    }

    if (corner) return;
    // --- contents ----------------------------------------------------------------------------
    let bx = 0;
    let by = 0;
    for (let i = 0; i < n; i++) {
      bx += this.bkX[i]!;
      by += this.bkY[i]!;
    }
    bx /= n;
    by /= n;
    const br = Math.hypot(this.bkX[0]! - this.bkX[3]!, this.bkY[0]! - this.bkY[3]!) * 0.5;

    if (type === CELL.honey) {
      // meniscus: bright arc along the far edge of the honey surface
      const col = this.rampColor(set, RAMP.honey, flE, 6.5);
      main.line(this.bkX[2]!, this.bkY[2]!, this.bkX[3]!, this.bkY[3]!, col, this.fb, this.fa);
      main.line(this.bkX[3]!, this.bkY[3]!, this.bkX[4]!, this.bkY[4]!, col, this.fb, this.fa);
      if (zc < 5 && shimmer > 0.7) {
        const g = this.rampColor(set, RAMP.honey, flE, 7);
        main.rect(Math.floor(bx + br * 0.2), Math.floor(by - br * 0.25), 1, 1, g, this.fb, this.fa);
      }
    } else if (type === CELL.brood && zc < 7.5 && br > 2.2) {
      // larva: a pale C of three segments with a slow idle wiggle
      const wig = Math.sin(t * 3.1 + h1 * 9) * 0.45;
      const base = h2 * 6.283;
      const seg = Math.max(1, br * 0.32);
      for (let k = 0; k < 3; k++) {
        const ang = base + wig + (k - 1) * 1.05;
        const sx = bx + Math.cos(ang) * br * 0.34;
        const sy = by + Math.sin(ang) * br * 0.34;
        const col = this.rampColor(set, RAMP.larva, fl, 2.4 + k * 0.7 + shade * 1.4);
        main.circle(sx, sy, seg * (k === 1 ? 1.15 : 0.95), col, this.fb, this.fa);
      }
      const hiC = this.rampColor(set, RAMP.larva, fl, 6);
      main.rect(Math.floor(bx + Math.cos(base + wig) * br * 0.34), Math.floor(by + Math.sin(base + wig) * br * 0.34 - seg * 0.5), 1, 1, hiC, this.fb, this.fa);
    } else if (type === CELL.pollen && zc < 8 && br > 1.8) {
      // packed granules
      const ramp = backRamp;
      const cnt = br > 5 ? 7 : 4;
      for (let k = 0; k < cnt; k++) {
        const a = hash01(r * 13 + k, c, 61) * 6.283;
        const d = Math.sqrt(hash01(r * 13 + k, c, 67)) * br * 0.75;
        const lvl = hash01(r * 13 + k, c, 71) < 0.5 ? backLevel + 1.6 : backLevel - 1.8;
        main.rect(Math.floor(bx + Math.cos(a) * d), Math.floor(by + Math.sin(a) * d), 1, 1, this.rampColor(set, ramp, fl, lvl), this.fb, this.fa);
      }
    } else if (type === CELL.royal) {
      // ornate rim: bright ring around the opening
      const col = this.rampColor(set, RAMP.royal, flE, 6.4);
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        main.line(this.opX[i]!, this.opY[i]!, this.opX[j]!, this.opY[j]!, col, this.fb, this.fa);
      }
    }
  }

  /** Opening scaled about its centroid (plus a screen offset) into tX/tY. */
  private scaledOpening(k: number, ox: number, oy: number, n: number): void {
    let cx = 0;
    let cy = 0;
    for (let i = 0; i < n; i++) {
      cx += this.opX[i]!;
      cy += this.opY[i]!;
    }
    cx /= n;
    cy /= n;
    for (let i = 0; i < n; i++) {
      this.tX[i] = cx + (this.opX[i]! - cx) * k + ox;
      this.tY[i] = cy + (this.opY[i]! - cy) * k + oy;
    }
  }

  /** Worker-bee silhouettes crawling over far cells. */
  private maybeWorker(decal: DisplayList, r: number, c: number, u0: number, zc: number, set: RampSet, fl: number, type: number): void {
    if (zc < 3.5 || zc > 13.5) return;
    if (type !== CELL.plain && type !== CELL.capped && type !== CELL.brood) return;
    const h = hash01(r, c, 21);
    if (h > 0.018) return;
    const t = this.view.time;
    const ph = h * 3000;
    const du = Math.sin(t * 0.55 + ph) * 0.45 * CELL_W;
    const dz = Math.cos(t * 0.37 + ph) * 0.35 * CR;
    const wallU = Math.floor(u0 / R);
    this.projectWall(wallU, u0 + du, zc + dz, -0.02);
    const x0 = this.px;
    const y0 = this.py;
    this.projectWall(wallU, u0 + du + Math.cos(t * 0.55 + ph) * 0.08, zc + dz + 0.1, -0.02);
    const hx = this.px - x0;
    const hy = this.py - y0;
    const hlen = Math.hypot(hx, hy) || 1;
    const scale = (this.F / zc) * 0.06;
    const body = this.rampColor(set, RAMP.cavity, fl, 0);
    const stripe = this.rampColor(set, RAMP.wax, fl, 3);
    const wing = this.rampColor(set, RAMP.cap, Math.min(FOG_LEVELS - 1, fl + 2), 5);
    const ux = hx / hlen;
    const uy = hy / hlen;
    const rad = Math.max(0.8, scale);
    decal.circle(x0 - ux * rad, y0 - uy * rad, rad * 1.1, body);
    decal.circle(x0 + ux * rad * 0.6, y0 + uy * rad * 0.6, rad * 0.8, body);
    if (rad > 1.4) decal.rect(Math.floor(x0 - ux * rad), Math.floor(y0 - uy * rad), 1, 1, stripe);
    const flap = Math.sin(t * 40 + ph) > 0 ? 1 : 0;
    decal.rect(Math.floor(x0 - uy * rad * (1 + flap * 0.4)), Math.floor(y0 + ux * rad * (1 + flap * 0.4)), 1, 1, wing);
    decal.rect(Math.floor(x0 + uy * rad * (1 + flap * 0.4)), Math.floor(y0 - ux * rad * (1 + flap * 0.4)), 1, 1, wing);
  }
}

export { CELL_W, CR, ROW, APOTHEM };

/** Bilinear lookup in a pre-fogged ramp table: fractional ramp step and fractional fog level. */
export function rampBlend(T: Uint32Array, ramp: number, fog: number, level: number): number {
  const lv = level <= 0 ? 0 : level >= RAMP_STEPS - 1 ? RAMP_STEPS - 1.0001 : level;
  const fg = fog <= 0 ? 0 : fog >= FOG_LEVELS - 1 ? FOG_LEVELS - 1.0001 : fog;
  const i0 = lv | 0;
  const f0 = fg | 0;
  const fi = lv - i0;
  const ff = fg - f0;
  const b0 = (ramp * FOG_LEVELS + f0) * RAMP_STEPS + i0;
  const b1 = b0 + RAMP_STEPS;
  const a = T[b0]!;
  const b = T[b0 + 1]!;
  const c = T[b1]!;
  const d = T[b1 + 1]!;
  const w00 = (1 - fi) * (1 - ff);
  const w01 = fi * (1 - ff);
  const w10 = (1 - fi) * ff;
  const w11 = fi * ff;
  const r = (a & 255) * w00 + (b & 255) * w01 + (c & 255) * w10 + (d & 255) * w11;
  const g = ((a >>> 8) & 255) * w00 + ((b >>> 8) & 255) * w01 + ((c >>> 8) & 255) * w10 + ((d >>> 8) & 255) * w11;
  const bl = ((a >>> 16) & 255) * w00 + ((b >>> 16) & 255) * w01 + ((c >>> 16) & 255) * w10 + ((d >>> 16) & 255) * w11;
  return ((0xff << 24) | (((bl + 0.5) | 0) << 16) | (((g + 0.5) | 0) << 8) | ((r + 0.5) | 0)) >>> 0;
}
