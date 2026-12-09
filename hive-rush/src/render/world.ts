/**
 * The whole race world for one frame: a sequence of SPACES seen through one camera.
 *
 * Every space shares the tunnel renderer's projection (bend, roll, camera offset, focal length),
 * so a corridor's far mouth genuinely opens onto the chamber behind it and the chamber's far wall
 * genuinely has the corridor's hole in it. Draw order is painter's, far to near:
 *   1. the background of the open space in view (sky, cavern wall, shaft glow)
 *   2. per visible segment, farthest first: its planes / tunnel rows, then its props, depth-sorted
 *   3. actors in front: Zip, speed lines, flashes
 * Props (comb sheets, pillars, bees, pickups, rivals...) are collected first for every visible
 * segment, sorted once by depth, and flushed segment by segment so a far chamber's bees never draw
 * over the corridor walls in front of them.
 */
import { clipNear, NEAR_Z } from './clip';
import { noise1 } from '../core/noise';
import { hash01 } from '../core/rng';
import { flightLine, type XY } from '../world/flight';
import { opennessAt, segmentAt, visibleSegments, wrap, type Segment, type VisibleSegment } from '../world/track';
import { zoneColor, zoneMixAt, type ZoneMix } from '../world/zones';
import { Atmosphere } from './atmosphere';
import { pushItems } from './items';
import { itemIcon, pushDrops, type RaceFx } from './fx';
import { lerpPacked, packHex } from './color';
import { BLEND_ADD, BLEND_ALPHA, type DisplayList, type Sprite } from './displaylist';
import { drawSpaceBackground, drawSpacePlanes, pushSpaceProps, drawMouth, pushCorridorProps, flashColor } from './spaces';
import { skin as skinById, skinLook, type Skin } from '../skins';
import { bee, TILT_MAX, LOOK_WORKER, LOOK_ZIP, RIVAL_LOOKS, RIVAL_TRAILS, RIVAL_SCALE, type BeeLook, type Expr } from './sprites';
import { TunnelRenderer, Z_FAR, Z_MAX, type View } from './tunnel';
import { VX, VY } from '../world/geometry';

export interface WorldLists {
  main: DisplayList;
  decal: DisplayList;
  glow: DisplayList;
  fg: DisplayList;
}

export type PropFn = (w: World, d: Float32Array, o: number, ref: unknown) => void;

const PROP_STRIDE = 10;

/**
 * Depth-sorted prop queue (no per-frame allocation once warm). Every prop carries the index of
 * the visible segment it belongs to (`seg`, set before pushing): props draw with their own
 * segment, farthest segment first, then far to near, ties broken by push order. A prop never
 * leaks into another segment's pass because of its depth (that drew chamber props over the
 * corridor walls for single frames: ART_LOG round 23).
 */
export class Props {
  n = 0;
  /** segment index stamped on props pushed from now on */
  seg = 0;
  z = new Float32Array(2048);
  tags = new Int16Array(2048);
  d = new Float32Array(2048 * PROP_STRIDE);
  fn: PropFn[] = [];
  ref: unknown[] = [];
  order: number[] = [];
  private cursor = 0;

  reset(): void {
    this.n = 0;
    this.cursor = 0;
  }

  /** Queue a prop at depth z; returns the data offset for up to 10 floats. */
  push(z: number, fn: PropFn, ref: unknown = null): number {
    if (this.n >= this.z.length) {
      const z2 = new Float32Array(this.z.length * 2);
      z2.set(this.z);
      this.z = z2;
      const d2 = new Float32Array(this.d.length * 2);
      d2.set(this.d);
      this.d = d2;
      const t2 = new Int16Array(this.tags.length * 2);
      t2.set(this.tags);
      this.tags = t2;
    }
    const i = this.n++;
    this.z[i] = z;
    this.tags[i] = this.seg;
    this.fn[i] = fn;
    this.ref[i] = ref;
    return i * PROP_STRIDE;
  }

  sort(): void {
    const o = this.order;
    o.length = this.n;
    for (let i = 0; i < this.n; i++) o[i] = i;
    const z = this.z;
    const tg = this.tags;
    o.sort((a, b) => tg[b]! - tg[a]! || z[b]! - z[a]! || a - b);
    this.cursor = 0;
  }

  /** Draw the queued props of segment `seg` and any farther ones (consumed far to near). */
  flush(w: World, seg: number): number {
    let k = 0;
    while (this.cursor < this.n) {
      const i = this.order[this.cursor]!;
      if (this.tags[i]! < seg) break;
      // anything passing the lens (just behind Zip, who flies at 1.3 m) fades out instead of
      // ballooning across the screen and vanishing (round 23)
      const z = this.z[i]!;
      const f = z >= PASS_FAR ? 255 : z <= PASS_NEAR ? 0 : Math.round(255 * smooth01((z - PASS_NEAR) / (PASS_FAR - PASS_NEAR)));
      if (f > 0) {
        if (f < 255) w.setFade(f);
        this.fn[i]!(w, this.d, i * PROP_STRIDE, this.ref[i]);
        if (f < 255) w.setFade(255);
      }
      this.cursor++;
      k++;
    }
    return k;
  }
}

/** Props fade across this depth band (m) as they pass the camera. */
const PASS_NEAR = 0.35;
const PASS_FAR = 1.2;
const smooth01 = (t: number): number => t * t * (3 - 2 * t);

const clamp = (v: number, a: number, b: number): number => (v < a ? a : v > b ? b : v);
const INK = packHex('#24102a');
const WHITE = packHex('#ffffff');

/** The light each open space throws down the corridor that leads to it. */
const EXIT_COLORS: Record<string, number> = {
  chamber: packHex('#ffb84a'),
  river: packHex('#ff7a1a'),
  drop: packHex('#9a6aff'),
  nursery: packHex('#ff7ab8'),
  outside: packHex('#8ad8ff'),
  breach: packHex('#ff3010'),
  royal: packHex('#fff2c8'),
};

/** Floor height of each open space, for the rushing floor dashes. */
const FLOOR_Y: Record<string, number> = { chamber: -7, river: -1.4, nursery: -1.8, outside: -3, breach: -2.6, royal: -1.78 };

export class World {
  readonly t = new TunnelRenderer();
  readonly atmos = new Atmosphere();
  readonly props = new Props();
  view!: View;
  L!: WorldLists;
  reduced = false;
  expr: Expr = 'smile';
  /** fog of the space being drawn */
  fogCol = 0;
  fogNear = 10;
  fogFar = 50;
  /** unit hexagon (pointy top) in screen space, rotated by the camera roll */
  readonly hx = new Float32Array(6);
  readonly hy = new Float32Array(6);
  readonly xs = new Float32Array(64);
  readonly ys = new Float32Array(64);
  readonly vis: VisibleSegment[] = [];
  stats = { props: 0, segs: 0, clipped: 0 };
  /** when the GPU post-FX can do the entry flash, the scene reads it here instead of a soft rect */
  gpuFlash = false;
  readonly flash: [number, number, number] = [0, 0, 0];
  /** per item (world/items.ts): 0 there, 1 collected, 2 hit; null = attract (all there) */
  taken: Uint8Array | null = null;
  /** current camera segment */
  seg!: Segment;
  private readonly mix: ZoneMix = { a: 0, b: 0, w: 0 };
  private readonly fl: XY = { x: 0, y: 0 };
  private readonly rv: XY = { x: 0, y: 0 };
  private readonly v2: View = { s: 0, roll: 0, lampX: 0, lampY: 0, lampZ: 1.3, speed: 0, fov: 1, time: 0, swayX: 0, swayY: 0, boost: 0, camX: 0, camY: 0 };

  get W(): number {
    return this.t.W;
  }
  get H(): number {
    return this.t.H;
  }
  get F(): number {
    return this.t.F;
  }
  get px(): number {
    return this.t.px;
  }
  get py(): number {
    return this.t.py;
  }

  resize(w: number, h: number): void {
    this.t.resize(w, h);
  }

  /** Clear colour for the frame (what shows where nothing is drawn). */
  clearColor(s: number): number {
    return zoneColor(zoneMixAt(s + 17, this.mix), 'fogFar');
  }

  // ---------------------------------------------------------------------------------------
  // projection + fog helpers used by the spaces

  P(x: number, y: number, z: number): void {
    this.t.projectW(x, y, z);
  }

  setFog(col: number, near: number, far: number): void {
    this.fogCol = col;
    this.fogNear = near;
    this.fogFar = far;
  }

  fogT(z: number): number {
    return clamp((z - this.fogNear) / (this.fogFar - this.fogNear), 0, 1);
  }

  /** Colour fogged to depth z (continuous: a prop's colour glides into the fog, no steps). */
  fc(col: number, z: number): number {
    return lerpPacked(col, this.fogCol, this.fogT(z));
  }

  /** Emit xs/ys[0..n) fogged at depth z, one flat colour (no screen-space dither). */
  fpoly(list: DisplayList, n: number, col: number, z: number): void {
    list.poly(this.xs, this.ys, n, lerpPacked(col, this.fogCol, this.fogT(z)));
  }

  /**
   * Quad from four world points (same depth convention as P), clipped against the near plane
   * NEAR_Z: a corner behind the lens used to project (clamped) thousands of pixels wide and paint
   * the whole screen for a frame as a prop passed the camera (round 23).
   */
  quad(list: DisplayList, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, x2: number, y2: number, z2: number, x3: number, y3: number, z3: number, col: number, zf: number, flat = false): void {
    const q = this.q3;
    q[0] = x0; q[1] = y0; q[2] = z0;
    q[3] = x1; q[4] = y1; q[5] = z1;
    q[6] = x2; q[7] = y2; q[8] = z2;
    q[9] = x3; q[10] = y3; q[11] = z3;
    let n = 4;
    if (z0 < NEAR_Z || z1 < NEAR_Z || z2 < NEAR_Z || z3 < NEAR_Z) {
      n = clipNear(q, 4, this.q3b);
      if (n < 3) return;
      const b = this.q3b;
      for (let i = 0; i < n * 3; i++) q[i] = b[i]!;
    }
    for (let i = 0; i < n; i++) {
      this.P(q[i * 3]!, q[i * 3 + 1]!, q[i * 3 + 2]!);
      this.xs[i] = this.t.px;
      this.ys[i] = this.t.py;
    }
    if (flat) list.poly(this.xs, this.ys, n, col);
    else this.fpoly(list, n, col, zf);
  }
  private readonly q3 = new Float64Array(24);
  private readonly q3b = new Float64Array(24);

  /**
   * Horizontal plane y between depths zA > zB (drawn far to near), striped across the track every
   * `period` m of world distance (stripes move with the world: the main speed cue on floors).
   */
  hplane(list: DisplayList, y: number, xL: number, xR: number, zA: number, zB: number, colA: number, colB: number, period: number): void {
    const s = this.view.s;
    const zNear = Math.max(zB, 0.35);
    if (zA <= zNear) return;
    // stripe boundaries at absolute world positions multiple of period/2
    const half = period / 2;
    let w = Math.floor((s + zA) / half) * half;
    let zf = zA;
    while (zf > zNear) {
      const zn = Math.max(zNear, w - s);
      const k = Math.round(w / half);
      const col = (k & 1) === 0 ? colA : colB;
      if (zf - zn > 0.001) this.quad(list, xL, y, zf, xR, y, zf, xR, y, zn, xL, y, zn, this.fc(col, (zf + zn) * 0.5), 0, true);
      zf = zn;
      w -= half;
    }
  }

  /** Vertical wall plane at x between depths zA > zB, striped like hplane. */
  vplane(list: DisplayList, x: number, yB: number, yT: number, zA: number, zB: number, colA: number, colB: number, period: number): void {
    const s = this.view.s;
    const zNear = Math.max(zB, 0.35);
    if (zA <= zNear) return;
    const half = period / 2;
    let w = Math.floor((s + zA) / half) * half;
    let zf = zA;
    while (zf > zNear) {
      const zn = Math.max(zNear, w - s);
      const k = Math.round(w / half);
      const col = (k & 1) === 0 ? colA : colB;
      if (zf - zn > 0.001) this.quad(list, x, yB, zf, x, yT, zf, x, yT, zn, x, yB, zn, this.fc(col, (zf + zn) * 0.5), 0, true);
      zf = zn;
      w -= half;
    }
  }

  /** Screen-space radius (px) of r metres at depth z. */
  /** Screen rect props are culled against: the screen, or the active corridor clip (x0, y0, x1, y1). */
  readonly cull = new Float32Array(4);

  k(z: number): number {
    return this.t.F / Math.max(0.05, z);
  }

  /** Opacity for everything emitted next, on every world list (255 = normal). */
  setFade(a: number): void {
    const L = this.L;
    L.main.fade = a;
    L.decal.fade = a;
    L.glow.fade = a;
    L.fg.fade = a;
  }

  /** Camera-facing hexagon at world (x, y, z), radius r metres (vertex), plus `grow` px. */
  hex(list: DisplayList, x: number, y: number, z: number, r: number, col: number, grow = 0, fog = true, colB = col, frac = 0): void {
    // a camera-facing shape at the lens would fill the screen; props fade before they get here
    if (z < PASS_NEAR) return;
    this.P(x, y, z);
    const cx = this.t.px;
    const cy = this.t.py;
    const rp = r * this.k(z) + grow;
    if (cx + rp < this.cull[0] || cx - rp > this.cull[2] || cy + rp < this.cull[1] || cy - rp > this.cull[3]) return;
    if (rp < 0.7) {
      list.rect(cx - 0.5, cy - 0.5, 1, 1, fog ? this.fc(col, z) : col);
      return;
    }
    for (let i = 0; i < 6; i++) {
      this.xs[i] = cx + this.hx[i]! * rp;
      this.ys[i] = cy + this.hy[i]! * rp;
    }
    if (fog) list.poly(this.xs, this.ys, 6, this.fc(col, z), this.fc(colB, z), frac);
    else list.poly(this.xs, this.ys, 6, col, colB, frac);
  }

  /** Camera-facing regular n-gon (circle) at world point. */
  disc(list: DisplayList, x: number, y: number, z: number, r: number, col: number, grow = 0): void {
    if (z < PASS_NEAR) return;
    this.P(x, y, z);
    list.circle(this.t.px, this.t.py, r * this.k(z) + grow, col);
  }

  /** Camera-facing annulus (hoop) of n segments. */
  /** Props fade out as they pass the lens instead of ballooning and then vanishing (round 23). */
  nearFade(z: number): number {
    const t = (z - 0.6) / 1.1;
    return t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t);
  }

  hoop(list: DisplayList, x: number, y: number, z: number, r0: number, r1: number, colA: number, colB: number, n = 16, grow = 0, alpha = 255): void {
    this.P(x, y, z);
    const cx = this.t.px;
    const cy = this.t.py;
    const k = this.k(z);
    const a0 = r0 * k - grow;
    const a1 = r1 * k + grow;
    const cr = this.t.cosR;
    const sr = this.t.sinR;
    for (let i = 0; i < n; i++) {
      const t0 = (i / n) * Math.PI * 2;
      const t1 = ((i + 1) / n) * Math.PI * 2;
      const c0 = Math.cos(t0);
      const s0 = Math.sin(t0);
      const c1 = Math.cos(t1);
      const s1 = Math.sin(t1);
      // light from the upper left: the upper-left arc is the bright one
      const lit = -(c0 + c1) * 0.3 + (s0 + s1) * 0.4 > 0;
      const ux0 = c0 * cr - s0 * sr;
      const uy0 = -(c0 * sr + s0 * cr);
      const ux1 = c1 * cr - s1 * sr;
      const uy1 = -(c1 * sr + s1 * cr);
      this.xs[0] = cx + ux0 * a0;
      this.ys[0] = cy + uy0 * a0;
      this.xs[1] = cx + ux0 * a1;
      this.ys[1] = cy + uy0 * a1;
      this.xs[2] = cx + ux1 * a1;
      this.ys[2] = cy + uy1 * a1;
      this.xs[3] = cx + ux1 * a0;
      this.ys[3] = cy + uy1 * a0;
      if (alpha >= 255) list.poly(this.xs, this.ys, 4, lit ? colB : colA);
      else list.poly(this.xs, this.ys, 4, lit ? colB : colA, lit ? colB : colA, 0, BLEND_ALPHA, alpha);
    }
  }

  /** Sprite centred on a world point. */
  sprite(list: DisplayList, s: Sprite, x: number, y: number, z: number, oy = 0): void {
    this.P(x, y, z);
    list.sprite(s, Math.round(this.t.px - s.w / 2), Math.round(this.t.py - s.h / 2 + oy));
  }

  /** A bee (any look) at a world point, `size` metres wide; tiny ones become 2-px dots. */
  bee(list: DisplayList, look: BeeLook, x: number, y: number, z: number, size: number, phase: number, expr: Expr = 'smile', mirror = false): void {
    const px = size * this.k(z);
    const frame = Math.floor(this.view.time * 26 + phase * 4) & 3;
    if (px < 3.2) {
      this.P(x, y, z);
      const fx = Math.floor(this.t.px);
      const fy = Math.floor(this.t.py);
      list.rect(fx, fy, 2, 1, this.fc(packHex(look.body[1]), z));
      list.rect(fx, fy + 1, 2, 1, this.fc(INK, z));
      if (frame < 2) list.rect(fx, fy - 1, 1, 1, this.fc(WHITE, z));
      return;
    }
    this.sprite(list, bee(look, px, frame, expr, this.view.time, mirror), x, y, z);
  }

  // ---------------------------------------------------------------------------------------
  // frame

  frame(view: View, lists: WorldLists, reduced: boolean, expr: Expr): void {
    this.L = lists;
    this.reduced = reduced;
    this.expr = expr;
    const v = Object.assign(this.v2, view);
    this.view = v;
    const s = v.s;
    this.seg = segmentAt(s);

    // big moments shake the camera: the first metres of every open space
    const u = wrap(s) - this.seg.start;
    if (this.seg.open && u < 14 && !reduced) {
      // eased in: full strength on the first open frame read as a 2 px camera jump (round 23)
      const a = 3.2 * (1 - Math.exp(-u / 1.5)) * Math.exp(-u / 4);
      v.swayX += noise1(v.time * 7, 3) * a;
      v.swayY += noise1(v.time * 7, 4) * a;
    }

    const t = this.t;
    t.resetStats();
    t.beginFrame(v);
    // unit hexagon in screen space
    for (let i = 0; i < 6; i++) {
      const a = Math.PI / 6 + (i * Math.PI) / 3;
      const dx = Math.cos(a);
      const dy = Math.sin(a);
      this.hx[i] = dx * t.cosR - dy * t.sinR;
      this.hy[i] = -(dx * t.sinR + dy * t.cosR);
    }

    const vis = visibleSegments(s, Z_MAX, this.vis);
    this.stats.segs = vis.length;
    // the background belongs to the nearest open space that can be seen
    let bg: VisibleSegment | null = null;
    for (const vs of vis) {
      if (vs.seg.open) {
        // through a corridor, only what lies within the corridor's draw distance shows
        if (vs.zs <= 0 || vs.zs < Z_FAR + 1) bg = vs;
        break;
      }
      if (vs.ze > Z_FAR) break;
    }

    // collect props for every visible segment, then sort once
    const props = this.props;
    props.reset();
    for (let i = 0; i < vis.length; i++) {
      const vs = vis[i]!;
      props.seg = i;
      if (vs.seg.open) pushSpaceProps(this, vs);
      else pushCorridorProps(this, vs);
      pushItems(this, vs);
    }
    this.pushRivals(vis);
    if (this.fx) pushDrops(this, vis, this.fx, v.s);
    props.sort();

    // Deep inside a corridor the tube hides everything beyond its far cross-section, so what lies
    // past it is painted only inside that hexagon's bounding box (the walls overdraw the rest).
    const near = vis[0];
    // inside a comb tube the walls are bright amber; Zip gets a dark backing there
    this.tube = near && !near.seg.open && near.zs <= 0 ? 1 - opennessAt(s) : 0;
    // the Drop's bright comb rings sit right behind Zip too
    if (this.seg.kind === 'drop') this.tube = Math.max(this.tube, 0.8 * opennessAt(s));
    let clipped = false;
    this.cull[0] = 0;
    this.cull[1] = 0;
    this.cull[2] = this.W;
    this.cull[3] = this.H;
    if (near && !near.seg.open && near.zs <= 0 && vis.length > 1 && opennessAt(s) < 0.001) {
      const zc = Math.min(near.ze, Z_FAR);
      let x0 = Infinity;
      let y0 = Infinity;
      let x1 = -Infinity;
      let y1 = -Infinity;
      for (let i = 0; i < 6; i++) {
        t.project(VX[i]!, VY[i]!, zc);
        if (t.px < x0) x0 = t.px;
        if (t.px > x1) x1 = t.px;
        if (t.py < y0) y0 = t.py;
        if (t.py > y1) y1 = t.py;
      }
      lists.main.clip(x0 - 2, y0 - 2, x1 + 2, y1 + 2);
      lists.glow.clip(x0 - 2, y0 - 2, x1 + 2, y1 + 2);
      lists.decal.clip(x0 - 2, y0 - 2, x1 + 2, y1 + 2);
      this.cull[0] = x0 - 2;
      this.cull[1] = y0 - 2;
      this.cull[2] = x1 + 2;
      this.cull[3] = y1 + 2;
      clipped = true;
    }
    this.stats.clipped = clipped ? 1 : 0;

    if (bg) drawSpaceBackground(this, bg);
    let drawn = 0;
    for (let i = vis.length - 1; i >= 0; i--) {
      const vs = vis[i]!;
      if (i === 0 && clipped) {
        lists.main.unclip();
        lists.glow.unclip();
        lists.decal.unclip();
        this.cull[2] = this.W;
        this.cull[3] = this.H;
        this.cull[0] = 0;
        this.cull[1] = 0;
      }
      if (!vs.seg.open) {
        if (vs.zs > 0.5 && vs.zs < Z_FAR) drawMouth(this, vs);
        t.build(lists, reduced, vs.z0, vs.z1, vs.ze >= Z_FAR && (vs.zs <= 0 || !bg));
        if (vs.zs <= 0 && !reduced) this.exitLight(vs, vis[1]);
        if (!reduced) this.hoops(vs);
        if (vs.zs <= 0) {
          // motes and drips only while flying a corridor
          this.atmos.update(v);
          this.atmos.draw(t, v, lists.glow, lists.decal, reduced);
        }
      } else {
        drawSpacePlanes(this, vs);
      }
      drawn += props.flush(this, i);
    }
    this.stats.props = drawn;

    this.drawZip();
    this.drawFx();
  }

  /**
   * Flying a corridor, the space it leads to shines at the end of the tube in its own colour,
   * growing as the mouth nears: the corridor is a run-up to somewhere, not the whole world.
   */
  private exitLight(vs: VisibleSegment, next: VisibleSegment | undefined): void {
    if (!next || !next.seg.open) return;
    const col = EXIT_COLORS[next.seg.kind];
    if (col === undefined) return;
    const dist = vs.ze;
    const near = Math.max(0, Math.min(1, 1 - (dist - 6) / 60));
    // over the last 6 m the light hands over to the space's own entry flash instead of
    // vanishing the frame the corridor ends (round 23: a full-screen pop at every mouth)
    const hand = Math.max(0, Math.min(1, dist / 6));
    const fade = near * hand * hand * (3 - 2 * hand);
    if (fade <= 0) return;
    const t = this.t;
    t.project(0, 0, Math.min(dist, Z_FAR));
    const g = this.L.glow;
    const R = Math.min(this.W, this.H);
    const pulse = 0.9 + 0.1 * Math.sin(this.view.time * 6);
    g.circle(t.px, t.py, R * (0.18 + 0.3 * near), col, BLEND_ADD, Math.round(50 * fade * pulse));
    g.circle(t.px, t.py, R * (0.08 + 0.12 * near), col, BLEND_ADD, Math.round(90 * fade * pulse));
    g.circle(t.px, t.py, R * (0.03 + 0.05 * near), WHITE, BLEND_ADD, Math.round(120 * fade * pulse));
  }

  /**
   * Speed hoops: a glowing hex ring every 8 m down a corridor, in the colour of the space it
   * leads to. They give the tube a beat to fly through, and each corridor its own colour.
   */
  private hoops(vs: VisibleSegment): void {
    const t = this.t;
    const s = this.view.s;
    const zEnd = Math.min(vs.ze - 2, 46);
    const pulse = 0.85 + 0.15 * Math.sin(this.view.time * 9);
    for (let wz = Math.ceil((s + Math.max(vs.zs, 0) + 1.2) / 8) * 8; wz - s < zEnd; wz += 8) {
      const zc = wz - s;
      // the zone's vanishing-point glow: each corridor's hoops are its destination's colour
      const m = zoneMixAt(wz, this.hoopMix);
      const col = zoneColor(m, 'vpGlow');
      const dark = zoneColor(m, 'fogFar');
      const fade = Math.min(1, (zc - 1.2) / 3) * (1 - zc / 52);
      const a = Math.round(235 * fade * pulse);
      if (a < 6) continue;
      for (let k = 0; k < 6; k++) {
        t.project(VX[k]! * 0.8, VY[k]! * 0.8, zc);
        this.xs[k] = t.px;
        this.ys[k] = t.py;
      }
      const w = Math.max(1.5, Math.min(6, 22 / zc));
      for (let k = 0; k < 6; k++) {
        const j = (k + 1) % 6;
        this.band(this.L.decal, this.xs[k]!, this.ys[k]!, this.xs[j]!, this.ys[j]!, w * 2, dark, BLEND_ALPHA, a);
        this.band(this.L.glow, this.xs[k]!, this.ys[k]!, this.xs[j]!, this.ys[j]!, w * 0.8, col, BLEND_ADD, a);
      }
    }
  }

  /** A constant-width band (public: the power-up props draw with it). */
  bandTo(dl: DisplayList, x0: number, y0: number, x1: number, y1: number, w: number, col: number, blend: number, a: number): void {
    this.band(dl, x0, y0, x1, y1, w, col, blend, a);
  }

  /** A constant-width band from (x0,y0) to (x1,y1). */
  private band(dl: DisplayList, x0: number, y0: number, x1: number, y1: number, w: number, col: number, blend: number, a: number): void {
    const dx = x1 - x0;
    const dy = y1 - y0;
    const l = Math.hypot(dx, dy) || 1;
    const nx = (-dy / l) * w * 0.5;
    const ny = (dx / l) * w * 0.5;
    const bx = this.bx;
    const by = this.by;
    bx[0] = x0 + nx; by[0] = y0 + ny;
    bx[1] = x1 + nx; by[1] = y1 + ny;
    bx[2] = x1 - nx; by[2] = y1 - ny;
    bx[3] = x0 - nx; by[3] = y0 - ny;
    dl.poly(bx, by, 4, col, col, 0, blend, a);
  }
  private readonly hoopMix: ZoneMix = { a: 0, b: 0, w: 0 };
  private readonly bx = new Float32Array(4);
  private readonly by = new Float32Array(4);

  // ---------------------------------------------------------------------------------------
  // actors

  /** In a race: each rival's cross-section position (x, y pairs), set by the scene. */
  rivalPos: Float32Array | null = null;

  /** Rival i's position at track distance si and time ti (pure: also used for its trail). */
  rivalAt(i: number, si: number, ti: number, out: XY): XY {
    const rp = this.rivalPos;
    if (rp) {
      out.x = rp[i * 2]!;
      out.y = rp[i * 2 + 1]!;
      return out;
    }
    const w = opennessAt(si);
    flightLine(si, this.fl);
    // tube: spread along the lower half of the tube
    const a = -Math.PI / 2 + (i - 1) * 0.95 + 0.45 * Math.sin(ti * 0.8 + i * 2.1);
    const tx = Math.cos(a) * 0.5;
    const ty = Math.sin(a) * 0.5;
    // open: flank the racing line
    const ox = this.fl.x + (i < 3 ? (i - 1) * 1.5 : i === 3 ? -2.7 : 2.7) + 0.6 * Math.sin(ti * 0.9 + i * 3.1);
    const oy = this.fl.y + 0.5 * Math.sin(ti * 0.7 + i * 2.3) + (i === 1 ? 0.5 : 0);
    out.x = tx + (ox - tx) * w;
    out.y = ty + (oy - ty) * w;
    return out;
  }

  /** In a race: draw the chequered start/finish gate. */
  finishGate = false;

  /** In a race: each rival's distance ahead of the camera this frame (set by the scene). */
  rivalDz: Float32Array | null = null;

  /** How far ahead of the camera rival i is (m). */
  rivalAhead(i: number, ti: number): number {
    if (this.rivalDz) return this.rivalDz[i]!;
    return 3.4 + i * 2.3 + 2.4 * Math.sin(ti * 0.33 + i * 2.4) + 1.2 * Math.sin(ti * 0.71 + i);
  }

  private zipX = 0;
  private zipY = 0;
  private zipW = 0;
  private tube = 0;

  /** Title pose 0..1: Zip big and centred, rivals looping round him. */
  title = 0;
  /** the Garage draws its own Zip on the pedestal */
  hideZip = false;

  /** Rival i's camera-relative position `back` seconds ago: racing ahead, or (title) orbiting Zip. */
  rivalXYZ(i: number, back: number, out: { x: number; y: number; z: number }): void {
    const v = this.view;
    const tt = this.title;
    let x = 0;
    let y = 0;
    let z = 0;
    if (tt < 1) {
      z = this.rivalAhead(i, v.time) - v.speed * back;
      const p = this.rivalAt(i, v.s + z, v.time - back, this.rv);
      x = p.x;
      y = p.y;
    }
    if (tt > 0) {
      // the whole roster loops round him on staggered orbits (TANK, the big one, flies wide)
      const ph = (v.time - back) * (1.9 - i * 0.12) + (i * Math.PI * 2) / 5;
      const rr = 1.25 + (i % 2) * 0.45 + (i === 1 ? 0.4 : 0);
      const ox = v.lampX + rr * Math.sin(ph);
      const oy = v.lampY + 0.32 + 0.3 * Math.sin(ph * 2 + i) + (i - 2) * 0.12;
      const oz = v.lampZ + 1.9 + (i === 1 ? 1.2 : 0) + rr * Math.cos(ph);
      x += (ox - x) * tt;
      y += (oy - y) * tt;
      z += (oz - z) * tt;
    }
    out.x = x;
    out.y = y;
    out.z = z;
  }

  private readonly rq = { x: 0, y: 0, z: 0 };

  private pushRivals(vis: VisibleSegment[]): void {
    // the whole roster: on the title, in the attract flythrough and in the race
    const n = RIVAL_LOOKS.length;
    for (let i = 0; i < n; i++) {
      this.rivalXYZ(i, 0, this.rq);
      const dz = this.rq.z;
      if (this.rivalDz && (dz < 0.7 || dz > 70)) continue;
      // a rival draws with the segment it flies in
      let tag = 0;
      for (let k = vis.length - 1; k >= 0; k--)
        if (dz >= vis[k]!.zs) {
          tag = k;
          break;
        }
      this.props.seg = tag;
      const o = this.props.push(dz, drawRival, RIVAL_LOOKS[i]);
      this.props.d[o] = i;
      this.props.d[o + 1] = dz;
    }
  }

  drawRivalAt(i: number, dz: number): void {
    const look = RIVAL_LOOKS[i]!;
    const q = this.rq;
    this.rivalXYZ(i, 0, q);
    const x = q.x;
    const y = q.y;
    // trail: the rival's own recent path, streaming back behind it
    const trail = packHex(RIVAL_TRAILS[i]!);
    const g = this.L.glow;
    let lx = 0;
    let ly = 0;
    const N = this.reduced ? 5 : 9;
    for (let k = 0; k <= N; k++) {
      const back = k * 0.045;
      this.rivalXYZ(i, back, q);
      const zk = q.z;
      if (zk < 0.5) break;
      this.P(q.x, q.y - 0.04, zk);
      if (k > 0) {
        const wpx = Math.max(1, 0.09 * this.k(zk) * (1 - k / (N + 1)));
        const a = Math.round(190 * (1 - k / (N + 1)));
        const dx = this.t.px - lx;
        const dy = this.t.py - ly;
        const len = Math.hypot(dx, dy) || 1;
        const nx = (-dy / len) * wpx;
        const ny = (dx / len) * wpx;
        this.xs[0] = lx + nx;
        this.ys[0] = ly + ny;
        this.xs[1] = this.t.px + nx;
        this.ys[1] = this.t.py + ny;
        this.xs[2] = this.t.px - nx;
        this.ys[2] = this.t.py - ny;
        this.xs[3] = lx - nx;
        this.ys[3] = ly - ny;
        g.poly(this.xs, this.ys, 4, trail, trail, 0, BLEND_ADD, a);
      }
      lx = this.t.px;
      ly = this.t.py;
    }
    this.bee(this.L.main, look, x, y, dz, 0.3 * (RIVAL_SCALE[i] ?? 1), i * 0.37);
    if (this.fx) this.rivalFx(i, x, y, dz);
  }

  /** Run 4: race power-up state, set by the scene (null outside a race). */
  fx: RaceFx | null = null;

  /** A rival's power-up look: its item shown over its head before use, shield, dash, dizzy stars. */
  private rivalFx(i: number, x: number, y: number, z: number): void {
    const fx = this.fx!;
    const t = this.view.time;
    const k = this.k(z);
    const sz = 0.3 * (RIVAL_SCALE[i] ?? 1) * k;
    if (sz < 4) return;
    this.P(x, y, z);
    const cx = this.t.px;
    const cy = this.t.py;
    const g = this.L.glow;
    if (fx.rivalShield[i]! > 0) {
      const blink = fx.rivalShield[i]! < 2 && (Math.floor(t * 8) & 1) === 1;
      if (!blink) this.bubble(cx, cy, sz * 0.8, 1);
    }
    if (fx.rivalDash[i]! > 0) g.circle(cx, cy, sz * 0.9, packHex('#ff3a1a'), BLEND_ADD, 90);
    if (fx.rivalSwarm[i]! > 0) this.swarmAround(cx, cy, sz, i);
    if (fx.rivalSpin[i]! < 0.6) {
      // dizzy: three stars round its head
      for (let j = 0; j < 3; j++) {
        const a = t * 9 + (j * Math.PI * 2) / 3;
        const px = cx + Math.cos(a) * sz * 0.5;
        const py = cy - sz * 0.55 + Math.sin(a) * sz * 0.15;
        const r = Math.max(1, sz * 0.06);
        this.L.fg.rect(px - r * 1.5, py - 0.5, r * 3, 1.5, WHITE);
        this.L.fg.rect(px - 0.5, py - r * 1.5, 1.5, r * 3, WHITE);
      }
    }
    const tele = fx.rivalTele[i]!;
    const kind = fx.rivalItem[i]!;
    if (tele > 0 && kind > 0) {
      // the item it is about to use, bobbing over its head with a red "!" flash
      const s = Math.max(9, Math.min(26, sz * 0.7));
      const iy = cy - sz * 0.75 - s * 0.6 + Math.sin(t * 12) * 1.5;
      if (Math.floor(t * 10) & 1) g.circle(cx, iy, s * 0.9, packHex('#ff2a1a'), BLEND_ADD, 110);
      itemIcon(this.L.fg, kind, Math.round(cx), Math.round(iy), s);
    }
  }

  /** A soft shield bubble: a cyan ring of light and a faint fill. */
  private bubble(cx: number, cy: number, r: number, a: number): void {
    const g = this.L.glow;
    g.circle(cx, cy, r, packHex('#7ff0ff'), BLEND_ADD, Math.round(36 * a));
    const n = 18;
    const t = this.view.time;
    for (let j = 0; j < n; j++) {
      const ang = (j / n) * Math.PI * 2 + t * 0.8;
      g.circle(cx + Math.cos(ang) * r, cy + Math.sin(ang) * r, Math.max(1, r * 0.07), WHITE, BLEND_ADD, Math.round(150 * a));
    }
  }

  /** Worker bees carrying a racer: a small cloud orbiting under it. */
  private swarmAround(cx: number, cy: number, w: number, seed: number): void {
    const t = this.view.time;
    const n = 6;
    const px = Math.max(6, Math.round(w * 0.32));
    for (let j = 0; j < n; j++) {
      const a = t * 4 + (j * Math.PI * 2) / n + seed;
      const bx = cx + Math.cos(a) * w * 0.62;
      const by = cy + w * 0.28 + Math.sin(a) * w * 0.22;
      if (px < 8) {
        this.L.fg.rect(Math.round(bx) - 1, Math.round(by) - 1, 3, 2, packHex('#ffd24a'));
        this.L.fg.rect(Math.round(bx) - 1, Math.round(by) + 1, 3, 1, INK);
        continue;
      }
      const spr = bee(LOOK_WORKER, px, (Math.floor(t * 26) + j) & 3, 'smile', t);
      this.L.fg.sprite(spr, Math.round(bx - spr.w / 2), Math.round(by - spr.h / 2));
    }
  }

  private drawZip(): void {
    if (this.hideZip) return;
    const v = this.view;
    this.P(v.lampX, v.lampY, v.lampZ);
    // a fixed size (not scaled by the breathing FOV) so Zip is always the same crisp sprite
    const tt = this.title;
    const size = Math.round(this.zipPx() * (1 + 0.5 * tt));
    const frame = Math.floor(v.time * 30) & 3;
    // banking into turns: a pre-painted tilt step (the title pose stays upright)
    let tilt = tt > 0.5 ? 0 : Math.max(-TILT_MAX, Math.min(TILT_MAX, Math.round(this.bank * TILT_MAX)));
    const fx = this.fx;
    if (fx && fx.rollT < 0.55) tilt = Math.round(Math.sin((fx.rollT / 0.55) * Math.PI * 2) * TILT_MAX) * (fx.rollDir || 1);
    else if (fx && fx.spinT < 0.45) tilt = (Math.floor(fx.spinT * 22) & 1 ? 1 : -1) * TILT_MAX;
    const ex = tilt !== 0 && this.expr !== 'smile' && this.expr !== 'grin' ? 'grin' : this.expr;
    const look = this.zipLook ?? (this.skin.id === 'honey' ? LOOK_ZIP : skinLook(this.skin, 'face'));
    const spr = bee(look, size, frame, tt > 0.5 ? 'joy' : ex, v.time, false, tilt);
    const bob = Math.sin(v.time * 5.2) * (1.2 + 2 * tt);
    // on the title Zip is the star: centre stage, just below the middle
    const cx = this.t.px + (this.W / 2 - this.t.px) * tt;
    const cy = this.t.py + (this.H * 0.55 - this.t.py) * tt;
    const x = Math.round(cx - spr.w / 2);
    const y = Math.round(cy - spr.h / 2 + bob);
    this.zipX = cx;
    this.zipY = cy;
    this.zipW = spr.w;
    if (tt > 0) this.L.glow.circle(cx, cy, spr.w * 0.9, packHex('#ffc23a'), BLEND_ADD, Math.round(30 * tt));
    // a dark backing disc, then a soft glow: Zip pops off bright amber comb as well as dark rooms
    const back = Math.round(140 * this.tube * (1 - tt));
    if (back > 4) this.L.decal.circle(cx, cy + 1, spr.w * 0.62, packHex('#2a0a1e'), BLEND_ALPHA, back);
    this.L.glow.circle(cx, cy + 2, spr.w * 0.42, packHex('#fff2b0'), BLEND_ADD, 14);
    const sk = this.skinFx;
    // emissive skins carry their own light
    if (sk.glow) this.L.glow.circle(cx, cy + 2, spr.w * (0.6 + 0.06 * Math.sin(v.time * 3)), sk.glow, BLEND_ADD, 34);
    if (tt < 0.5) this.zipTrail(cx, cy + spr.h * 0.28, spr.w);
    if (tt < 0.5 && this.boostFx < 0.6) this.drawBoostFx(cx, cy, spr.w);
    if (fx && tt < 0.5) this.zipFx(fx, cx, cy, spr.w);
    this.L.fg.sprite(spr, x, y);
    if (fx && tt < 0.5 && fx.shieldT > 0 && !(fx.shieldT < 2 && Math.floor(v.time * 8) & 1)) this.bubble(cx, cy + 1, spr.w * 0.72, 1);
    if (fx && tt < 0.5 && fx.swarmT > 0) this.swarmAround(cx, cy, spr.w, 0);
  }

  /** Zip's power-up look: the barrel-roll helix, the dash flare, the Queen's beam. */
  private zipFx(fx: RaceFx, cx: number, cy: number, w: number): void {
    const g = this.L.glow;
    const t = this.view.time;
    if (fx.rollT < 0.55) {
      // a white helix wrapped round him as he rolls
      const p = fx.rollT / 0.55;
      for (let j = 0; j < 10; j++) {
        const a = p * Math.PI * 4 * (fx.rollDir || 1) + j * 0.35;
        const px = cx + Math.cos(a) * w * 0.62;
        const py = cy + Math.sin(a) * w * 0.2 + (j - 5) * w * 0.04;
        g.circle(px, py, Math.max(1, w * 0.05), WHITE, BLEND_ADD, Math.round(220 * (1 - j / 10) * (1 - p * 0.5)));
      }
    }
    if (fx.dashT > 0) {
      // the stinger charge: a red-hot flare ahead and streaks behind
      g.circle(cx, cy - w * 0.2, w * 0.8, packHex('#ff3a1a'), BLEND_ADD, 110);
      for (let j = 0; j < 5; j++) {
        const ox = (j - 2) * w * 0.18;
        this.band(g, cx + ox, cy + w * 0.3, cx + ox * 1.6, cy + w * (0.9 + 0.15 * Math.sin(t * 30 + j)), Math.max(1, w * 0.05), packHex('#ffb060'), BLEND_ADD, 160);
      }
    }
    if (fx.queenT < 0.9) {
      // Queen's Call: a golden beam from the sky onto the leader (or onto Zip)
      let bx = cx;
      let by = cy;
      if (fx.queenOn >= 0) {
        const q = this.rq;
        this.rivalXYZ(fx.queenOn, 0, q);
        if (q.z > 0.6) {
          this.P(q.x, q.y, q.z);
          bx = this.t.px;
          by = this.t.py;
        } else by = -1;
      }
      if (by >= 0) {
        const a = Math.round(220 * (1 - fx.queenT / 0.9));
        const bw = Math.max(6, w * 0.5) * (1 + 0.15 * Math.sin(t * 40));
        g.rect(Math.round(bx - bw / 2), 0, Math.round(bw), Math.round(by), packHex('#ffd23a'), BLEND_ADD, a);
        g.rect(Math.round(bx - bw / 6), 0, Math.round(bw / 3), Math.round(by), WHITE, BLEND_ADD, a);
        g.circle(bx, by, bw * 1.2, packHex('#ffd23a'), BLEND_ADD, a);
      }
    }
  }

  /** The equipped skin (cosmetic only): Zip's look and his trail and boost colours. */
  get skin(): Skin {
    return this.skinRef;
  }
  set skin(s: Skin) {
    this.skinRef = s;
    this.skinFx = {
      trail: s.trail.colors.map(packHex),
      boost: s.boost.colors.map(packHex),
      glow: s.palette.glow ? packHex(s.palette.glow) : 0,
    };
  }
  private skinRef: Skin = skinById('honey');
  private skinFx = { trail: [packHex('#ffd24a'), WHITE], boost: [packHex('#ff9a0a'), WHITE], glow: 0 };
  /** seconds since the last boost (the scene resets it): drives the skin's boost burst */
  boostFx = 9;

  /** The skin's boost burst around Zip: flare, ring, fire or lightning, ~0.5 s. */
  private drawBoostFx(cx: number, cy: number, w: number): void {
    const t = this.boostFx;
    const k = t / 0.6;
    const fade = 1 - k;
    const [c0, c1] = this.skinFx.boost as [number, number];
    const g = this.L.glow;
    switch (this.skin.boost.style) {
      case 'ring': {
        const r = w * (0.5 + 1.6 * (1 - (1 - k) * (1 - k)));
        for (let i = 0; i < 20; i++) {
          const a = (i / 20) * Math.PI * 2;
          g.circle(cx + Math.cos(a) * r, cy + Math.sin(a) * r * 0.8, Math.max(1, w * 0.06 * fade), i & 1 ? c1 : c0, BLEND_ADD, Math.round(220 * fade));
        }
        break;
      }
      case 'fire': {
        for (let i = 0; i < 9; i++) {
          const h = hash01(i, Math.floor(this.view.time * 20), 5);
          const px = cx + (h - 0.5) * w * 0.9;
          const py = cy + w * 0.3 + k * w * (0.8 + h);
          g.circle(px, py, w * (0.2 + 0.15 * h) * fade, i % 3 ? c0 : c1, BLEND_ADD, Math.round(200 * fade));
        }
        break;
      }
      case 'lightning': {
        for (let b = 0; b < 3; b++) {
          let px = cx;
          let py = cy;
          const a0 = (b / 3) * Math.PI * 2 + this.view.time * 2;
          for (let s2 = 0; s2 < 4; s2++) {
            const h = hash01(b, s2, Math.floor(this.view.time * 24));
            const nx = px + Math.cos(a0 + (h - 0.5) * 1.6) * w * 0.32;
            const ny = py + Math.sin(a0 + (h - 0.5) * 1.6) * w * 0.32;
            this.band(g, px, py, nx, ny, Math.max(1, 2 * fade), s2 & 1 ? c0 : c1, BLEND_ADD, Math.round(255 * fade));
            px = nx;
            py = ny;
          }
        }
        break;
      }
      default: {
        // flare: a hot bloom and a cross of light
        g.circle(cx, cy, w * (0.7 + k), c0, BLEND_ADD, Math.round(90 * fade));
        this.band(g, cx - w * (1 + k), cy, cx + w * (1 + k), cy, Math.max(1, 3 * fade), c1, BLEND_ADD, Math.round(200 * fade));
        break;
      }
    }
  }

  /** -1..1 bank of Zip (set by the scene from his sideways velocity) */
  bank = 0;
  /** 0..1 trail length (Flow lengthens it) */
  trailLen = 0.3;
  /** Honey Surge look 0..1: hazards draw as phase-through sparkle */
  surge = 0;
  /** 0..1 extra fire on the trail (boost ignites it; Surge turns it gold) */
  trailFire = 0;
  private readonly tx = new Float32Array(24);
  private readonly ty = new Float32Array(24);
  private trailN = 0;
  private trailTick = 0;
  get zipScreenX(): number {
    return this.zipX;
  }
  get zipScreenY(): number {
    return this.zipY;
  }

  /**
   * Zip's trail: his recent screen positions streaming down and out toward the camera, a tapered
   * honey ribbon that grows with Flow and ignites (orange, white core, wider) on boost.
   */
  private zipTrail(cx: number, cy: number, w: number): void {
    const tx = this.tx;
    const ty = this.ty;
    // history: newest first
    for (let i = Math.min(this.trailN, tx.length - 1); i > 0; i--) {
      tx[i] = tx[i - 1]!;
      ty[i] = ty[i - 1]!;
    }
    tx[0] = cx;
    ty[0] = cy;
    this.trailTick++;
    this.trailN = Math.min(tx.length, this.trailN + 1);
    const fire = this.trailFire;
    const n = Math.min(this.trailN, Math.round(5 + this.trailLen * 14 + fire * 4));
    if (n < 3 || this.reduced) return;
    const g = this.L.glow;
    const [tc0, tc1] = this.skinFx.trail as [number, number];
    const style = this.skin.trail.style;
    const outer = fire > 0.05 && style === "ribbon" ? lerpPacked(tc0, packHex("#ff5a10"), Math.min(1, fire) * 0.6) : tc0;
    const stream = 2.2 + this.view.speed * 0.12;
    let lx = cx;
    let ly = cy;
    for (let i = 1; i < n; i++) {
      const f = i / n;
      // older samples drift down the screen (toward the camera) and fan with the old sway
      const px = tx[i]! + (tx[i]! - this.W / 2) * f * 0.25;
      const py = ty[i]! + i * stream;
      const wd = w * (0.34 + 0.2 * fire) * (1 - f);
      const a = Math.round((70 + 90 * fire) * (1 - f));
      // the particle trails hash on the sample's age so each mote rides its own sample down
      const seed = (this.trailTick - i) | 0;
      if (style === 'twin') {
        const off = w * 0.18 * (1 - f);
        this.band(g, lx - off, ly, px - off, py, Math.max(1, wd * 0.45), tc0, BLEND_ADD, a);
        this.band(g, lx + off, ly, px + off, py, Math.max(1, wd * 0.45), tc1, BLEND_ADD, a);
      } else if (style === 'wisp') {
        const sway = Math.sin(seed * 0.7) * w * 0.12 * f;
        this.band(g, lx, ly, px + sway, py, Math.max(1, wd * 0.8), outer, BLEND_ADD, Math.round(a * 0.8));
      } else {
        this.band(g, lx, ly, px, py, Math.max(1, wd * (style === 'ribbon' || style === 'fire' ? 1 : 0.6)), outer, BLEND_ADD, style === 'ribbon' || style === 'fire' ? a : Math.round(a * 0.6));
      }
      if (style === 'puffs' || style === 'sparkle' || style === 'embers' || style === 'chips' || style === 'fire') {
        if ((seed & 1) === 0) {
          const h = hash01(seed, 7, 3);
          const sx = px + (h - 0.5) * w * 0.7 * f;
          const r = style === 'puffs' ? w * 0.14 * (1 - f * 0.5) : Math.max(1, w * 0.05);
          const col = style === 'sparkle' || style === 'embers' ? tc1 : style === 'chips' ? tc0 : lerpPacked(tc0, tc1, h);
          g.circle(sx, py, r, col, BLEND_ADD, Math.round((style === 'puffs' ? 120 : 220) * (1 - f)));
          if (style === 'sparkle' && h > 0.5) this.band(g, sx - 3, py, sx + 3, py, 1, WHITE, BLEND_ADD, Math.round(200 * (1 - f)));
        }
      }
      if (fire > 0.1) this.band(g, lx, ly, px, py, Math.max(1, wd * 0.4), lerpPacked(tc0, tc1, 0.5), BLEND_ADD, Math.round(a * fire));
      lx = px;
      ly = py;
    }
  }

  /** Zip's sprite width in px for the current screen. */
  /** race day: your bee's own look (colour, growth stage) instead of the skin's */
  zipLook: BeeLook | null = null;

  zipPx(): number {
    return Math.round((0.27 * 0.95 * Math.min(this.W, this.H)) / 1.3);
  }

  /** A tapered white streak: thin at its start, `w` px wide at its end. */
  private streak(x0: number, y0: number, x1: number, y1: number, w: number, alpha: number): void {
    const dx = x1 - x0;
    const dy = y1 - y0;
    const l = Math.hypot(dx, dy) || 1;
    const nx = (-dy / l) * w * 0.5;
    const ny = (dx / l) * w * 0.5;
    this.xs[0] = x0;
    this.ys[0] = y0;
    this.xs[1] = x1 + nx;
    this.ys[1] = y1 + ny;
    this.xs[2] = x1 - nx;
    this.ys[2] = y1 - ny;
    this.L.fg.poly(this.xs, this.ys, 3, WHITE, WHITE, 0, BLEND_ALPHA, alpha);
  }

  /**
   * Open spaces: pollen and dust streaming past the camera, each a short streak along its motion,
   * so even an empty stretch of a big room reads as speed.
   */
  private motes(): void {
    const v = this.view;
    const open = opennessAt(v.s);
    if (open < 0.05) return;
    const col = EXIT_COLORS[this.seg.kind] ?? WHITE;
    const N = 26;
    const depth = 14;
    const len = Math.min(1.6, v.speed * 0.045);
    const g = this.L.glow;
    for (let i = 0; i < N; i++) {
      const hx = hash01(i, 1, 404);
      const hy = hash01(i, 2, 404);
      const hz = hash01(i, 3, 404);
      // each mote lives in a fixed world slab and recycles as the camera passes it
      const wz = hz * depth;
      const z = ((((wz - v.s) % depth) + depth) % depth) + 0.4;
      const x = v.lampX + (hx * 2 - 1) * 3.2;
      const y = v.lampY + (hy * 2 - 1) * 2.2;
      this.P(x, y, z);
      const x0 = this.t.px;
      const y0 = this.t.py;
      this.P(x, y, z + len);
      const a = Math.round(open * 200 * Math.min(1, (depth - z) / 4) * Math.min(1, z / 1.2));
      if (a < 8) continue;
      const wpx = Math.max(1, Math.min(3, 0.05 * this.k(z)));
      this.band(g, x0, y0, this.t.px, this.t.py, wpx, col, BLEND_ADD, a);
    }
    // dashes rushing along the floor right under Zip, like road markings at speed
    const fy = FLOOR_Y[this.seg.kind];
    if (fy === undefined) return;
    const dl = 0.9 + v.speed * 0.05;
    for (let i = 0; i < 16; i++) {
      const hx = hash01(i, 5, 405);
      const hz = hash01(i, 6, 405);
      const z = ((((hz * 12 - v.s) % 12) + 12) % 12) + 0.3;
      const x = v.lampX + (hx * 2 - 1) * 3.4;
      this.P(x, fy, z);
      const x0 = this.t.px;
      const y0 = this.t.py;
      this.P(x, fy, z + dl);
      const a = Math.round(open * 120 * Math.min(1, (12 - z) / 4));
      if (a < 8) continue;
      const wpx = Math.max(1, Math.min(4, 0.07 * this.k(z)));
      this.band(g, x0, y0, this.t.px, this.t.py, wpx, WHITE, BLEND_ADD, a);
    }
  }

  private drawFx(): void {
    const v = this.view;
    const fg = this.L.fg;
    const W = this.W;
    const H = this.H;
    if (this.reduced) return;
    this.motes();
    // speed lines from the vanishing point, more and longer with speed and boost; the near ones
    // are 2 px wide so they read on a phone
    const vx = this.t.vpx;
    const vy = this.t.vpy;
    const n = Math.round(8 + v.boost * 12 + Math.max(0, v.speed - 16) * 0.5);
    const tq = Math.floor(v.time * 20);
    const reach = Math.hypot(W, H) * 0.75;
    for (let i = 0; i < n; i++) {
      const h = hash01(tq, i, 77);
      const a = hash01(tq, i, 78) * Math.PI * 2;
      const r0 = reach * (0.36 + h * 0.4);
      const r1 = r0 + reach * (0.1 + 0.16 * v.boost + h * 0.08);
      const c = Math.cos(a);
      const sn = Math.sin(a);
      const al = Math.round(90 + 110 * v.boost);
      this.streak(vx + c * r0, vy + sn * r0, vx + c * r1, vy + sn * r1, 1 + h * 2 + v.boost, al);
    }
    // wind streaks whipping past Zip's sides
    {
      const zx = W / 2 + (this.zipX - W / 2);
      const zy = this.zipY;
      const zw = this.zipW;
      const m = 3 + Math.round(v.boost * 3);
      for (let i = 0; i < m; i++) {
        const side = i & 1 ? 1 : -1;
        const ph = (v.time * (2.6 + v.boost * 2) + i * 0.37) % 1;
        const x0 = zx + side * zw * (0.55 + 0.25 * hash01(i, 1, 91));
        const y0 = zy - zw * 0.4 + ph * zw * 1.6;
        const len = zw * (0.35 + 0.3 * v.boost);
        this.streak(x0, y0, x0 + side * 2, y0 + len, 1.6, Math.round(200 * Math.sin(ph * Math.PI)));
      }
    }
    // entering an open space: a burst of light
    const seg = this.seg;
    const u = wrap(v.s) - seg.start;
    this.flash[0] = this.flash[1] = this.flash[2] = 0;
    if (seg.open && u < 10) {
      // a soft swell over the first ~3 m (6+ frames), never full strength on frame one
      const a = Math.round(120 * (1 - Math.exp(-u / 1.5)) * Math.exp(-u / 3));
      const c = flashColor(seg.kind);
      if (this.gpuFlash) {
        this.flash[0] = ((c & 255) / 255) * (a / 255);
        this.flash[1] = (((c >>> 8) & 255) / 255) * (a / 255);
        this.flash[2] = (((c >>> 16) & 255) / 255) * (a / 255);
      } else if (a > 4) fg.rect(0, 0, W, H, c, BLEND_ADD, a);
    }
  }
}

const drawRival: PropFn = (w, d, o) => {
  w.drawRivalAt(d[o]!, d[o + 1]!);
};
