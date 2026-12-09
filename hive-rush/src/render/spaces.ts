/**
 * The eight kinds of space. Each one is a different shape fed to the same projection plus its own
 * set dressing, all placed deterministically from the track position (hash of segment + slot), so
 * every lap and every capture is identical.
 *
 *   background  far wall / sky / shaft glow (drawn once, behind everything)
 *   planes      floors, ceilings, side walls and the far end wall (with the corridor's mouth or
 *               the two holes of a fork), far to near
 *   props       everything standing in the space, pushed to the depth-sorted prop queue
 */
import { hash01 } from '../core/rng';
import spacesData from '../data/spaces.json';
import { spaceLine, lineEase, TUBE_Y, type XY } from '../world/flight';
import { VX, VY } from '../world/geometry';
import { SEGMENTS, type Segment, type VisibleSegment } from '../world/track';
import { shortcutSide, SHORTCUT_X, SHORTCUT_Y, CURTAIN_U, CURTAIN_X, CURTAIN_HALF } from '../world/items';
export { CURTAIN_U };
import { zoneColor, zoneMixAt, type ZoneMix } from '../world/zones';
import { lerpPacked, packHex } from './color';
import { BLEND_ADD, BLEND_ALPHA, BLEND_NORMAL, type DisplayList } from './displaylist';
import { flower, larva, LOOK_NURSE, LOOK_WASP, LOOK_WASP_SIDE, LOOK_WORKER, LOOK_WORKER_FACE, LOOK_WORKER_SIDE, queen, shard, sunflowerHead, bee } from './sprites';
import { Z_MAX } from './tunnel';
import type { PropFn, World } from './world';
import { clipNear } from './clip';

// ---------------------------------------------------------------------------------------------
// palettes

type StyleVal = number | number[];
export const STYLE: Record<string, Record<string, StyleVal>> = {};
for (const [kind, raw] of Object.entries(spacesData as unknown as Record<string, unknown>)) {
  if (typeof raw !== 'object' || raw === null) continue;
  const o: Record<string, StyleVal> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof v === 'string' && v.startsWith('#')) o[k] = packHex(v);
    else if (Array.isArray(v)) o[k] = (v as string[]).map(packHex);
    else if (typeof v === 'number') o[k] = v;
  }
  STYLE[kind] = o;
}
const C = (kind: string, key: string): number => STYLE[kind]![key] as number;
const RP = (kind: string, key: string): number[] => STYLE[kind]![key] as number[];

const INK = packHex('#24102a');
const WHITE = packHex('#ffffff');
const TAU = Math.PI * 2;
const lp = lerpPacked;
const mixZ: ZoneMix = { a: 0, b: 0, w: 0 };
const line: XY = { x: 0, y: 0 };

function useFog(w: World, kind: string): void {
  w.setFog(C(kind, 'fog'), C(kind, 'fogNear'), C(kind, 'fogFar'));
}

/** Local distance range of a visible segment. */
function uRange(vs: VisibleSegment): [number, number] {
  return [vs.z0 - vs.zs, vs.z1 - vs.zs];
}

/** The eased racing line of a segment at local u. */
function lineAt(seg: Segment, u: number): XY {
  spaceLine(seg, u, line);
  const e = lineEase(seg, u);
  line.x *= e;
  line.y = TUBE_Y + (line.y - TUBE_Y) * e;
  return line;
}

// ---------------------------------------------------------------------------------------------
// backgrounds

/**
 * A vertical gradient wall at depth z (world y stops) in flat sub-bands. `smooth` doubles the
 * bands; it used to dither between them, and a screen-space dither swims as the camera rolls.
 */
function gradientWall(w: World, z: number, stops: readonly number[], cols: readonly number[], sub = 4, smooth = false): void {
  const list = w.L.main;
  if (smooth) sub *= 2;
  for (let i = 0; i < stops.length - 1; i++) {
    const y0 = stops[i]!;
    const y1 = stops[i + 1]!;
    for (let j = 0; j < sub; j++) {
      const ya = y0 + ((y1 - y0) * j) / sub;
      const yb = y0 + ((y1 - y0) * (j + 1)) / sub;
      const ca = lp(cols[i]!, cols[i + 1]!, j / sub);
      const cb = lp(cols[i]!, cols[i + 1]!, (j + 1) / sub);
      w.quad(list, -400, ya, z, 400, ya, z, 400, yb, z, -400, yb, z, lp(ca, cb, 0.5), z, true);
    }
  }
}

export function flashColor(kind: string): number {
  return (STYLE[kind]?.['flash'] as number | undefined) ?? packHex('#fff6d0');
}

export function drawSpaceBackground(w: World, vs: VisibleSegment): void {
  const kind = vs.seg.kind;
  useFog(w, kind);
  const z = Z_MAX - 0.5;
  const t = w.view.time;
  const g = w.L.glow;
  switch (kind) {
    case 'chamber': {
      const b = RP(kind, 'bg');
      gradientWall(w, z, [-300, -20, -6, 3, 10, 24, 300], [b[0]!, b[0]!, b[1]!, b[2]!, b[1]!, b[0]!, b[0]!]);
      w.P(0, 2, z);
      g.circle(w.px, w.py, 70, C(kind, 'glow'), BLEND_ADD, 30);
      g.circle(w.px, w.py, 34, b[3]!, BLEND_ADD, 40);
      break;
    }
    case 'river': {
      const b = RP(kind, 'bg');
      gradientWall(w, z, [-300, -4, -1, 4, 16, 300], [b[3]!, b[3]!, b[2]!, b[1]!, b[0]!, b[0]!]);
      break;
    }
    case 'drop': {
      const b = RP(kind, 'bg');
      w.P(0, 0, z);
      const cx = w.px;
      const cy = w.py;
      const R = Math.hypot(w.W, w.H);
      const n = 9;
      for (let i = 0; i < n; i++) {
        const f = i / (n - 1);
        const r = R * Math.pow(1 - f, 1.8) + 6;
        const seg = f * 3;
        const k = Math.min(2, Math.floor(seg));
        const ca = lp(b[k]!, b[k + 1]!, seg - k);
        const f2 = Math.min(1, (i + 1) / (n - 1)) * 3;
        const k2 = Math.min(2, Math.floor(f2));
        const cb = lp(b[k2]!, b[k2 + 1]!, f2 - k2);
        w.L.main.circle(cx, cy, r, lp(ca, cb, 0.5));
      }
      g.circle(cx, cy, 30 + 6 * Math.sin(t * 3), b[3]!, BLEND_ADD, 70);
      break;
    }
    case 'nursery': {
      const b = RP(kind, 'bg');
      gradientWall(w, z, [-300, -3, 0, 4, 300], [b[2]!, b[1]!, b[3]!, b[0]!, b[1]!]);
      break;
    }
    case 'outside': {
      const s = RP(kind, 'sky');
      gradientWall(w, z, [-300, -3, 2, 10, 22, 36, 300], [s[3]!, s[3]!, s[3]!, s[2]!, s[1]!, s[0]!, s[0]!], 6, true);
      // sun with slowly turning rays
      const sun = RP(kind, 'sun');
      w.P(-14, 21, z);
      const sx = w.px;
      const sy = w.py;
      for (let i = 0; i < 12; i++) {
        const a = t * 0.15 + (i * TAU) / 12;
        const r0 = 16;
        const r1 = 120;
        const da = 0.07;
        w.xs[0] = sx + Math.cos(a - da) * r0;
        w.ys[0] = sy + Math.sin(a - da) * r0;
        w.xs[1] = sx + Math.cos(a - da * 1.8) * r1;
        w.ys[1] = sy + Math.sin(a - da * 1.8) * r1;
        w.xs[2] = sx + Math.cos(a + da * 1.8) * r1;
        w.ys[2] = sy + Math.sin(a + da * 1.8) * r1;
        w.xs[3] = sx + Math.cos(a + da) * r0;
        w.ys[3] = sy + Math.sin(a + da) * r0;
        g.poly(w.xs, w.ys, 4, sun[0]!, sun[0]!, 0, BLEND_ADD, 22);
      }
      g.circle(sx, sy, 40, sun[0]!, BLEND_ADD, 40);
      w.L.main.circle(sx, sy, 15, sun[0]!);
      w.L.main.circle(sx - 2, sy - 2, 10, sun[1]!);
      // clouds: chunky white puffs drifting
      const cl = RP(kind, 'cloud');
      for (let i = 0; i < 6; i++) {
        const cx0 = -50 + i * 22 + ((t * 0.6 + i * 7) % 22);
        const cy0 = 10 + hash01(i, 3, 9) * 16;
        for (let j = 0; j < 4; j++) {
          const r = 2.2 + hash01(i, j, 11) * 2.2;
          w.P(cx0 + j * 2.6 - 4, cy0 + (j === 1 || j === 2 ? 1.2 : 0), z - 1);
          const rp = r * w.k(z - 1);
          w.L.main.circle(w.px, w.py + 1, rp, cl[1]!);
          w.L.main.circle(w.px, w.py, rp, cl[0]!);
        }
      }
      // rolling hills on the horizon
      const hill = RP(kind, 'hill');
      for (let i = 0; i < 9; i++) {
        w.P(-80 + i * 20 + hash01(i, 1, 5) * 8, -9 - hash01(i, 2, 5) * 4, z - 2);
        w.L.main.circle(w.px, w.py, (9 + hash01(i, 4, 5) * 8) * w.k(z - 2), hill[i & 1]!);
      }
      break;
    }
    case 'breach': {
      const b = RP(kind, 'bg');
      const fl = 0.85 + 0.15 * Math.sin(t * 13) * Math.sin(t * 7.3);
      // the hive is burning: a white-hot band on the horizon under a smoke-black sky
      gradientWall(w, z, [-300, -10, -2, 1.5, 4, 7, 11, 22, 300], [b[7]!, b[6]!, b[5]!, b[4]!, b[3]!, b[2]!, b[1]!, b[0]!, b[0]!], 3);
      w.P(0, 0, z);
      g.circle(w.px, w.py, 90, C(kind, 'glow'), BLEND_ADD, Math.round(46 * fl));
      // a far wall of torn comb: jagged black teeth against the fire
      const sh = RP(kind, 'shard');
      for (let i = -9; i <= 9; i++) {
        const x0 = i * 7 - 3.5;
        const h1 = hash01(i + 20, 1, 77);
        const h2 = hash01(i + 20, 2, 77);
        w.quad(w.L.main, x0, -40, z - 1, x0 + 7, -40, z - 1, x0 + 7, -2 + h2 * 3, z - 1, x0, -2 + h1 * 3, z - 1, sh[0]!, z, true);
        w.P(x0 + 2 + h1 * 3, 2.5 + h2 * 5, z - 1);
        const tx = w.px;
        const ty = w.py;
        w.P(x0, -2 + h1 * 3, z - 1);
        w.xs[0] = w.px;
        w.ys[0] = w.py;
        w.xs[1] = tx;
        w.ys[1] = ty;
        w.P(x0 + 7, -2 + h2 * 3, z - 1);
        w.xs[2] = w.px;
        w.ys[2] = w.py;
        w.L.main.poly(w.xs, w.ys, 3, sh[0]!);
        // smoke column rising from the gap
        if (i % 3 === 0) {
          w.P(x0 + 3.5 + Math.sin(t * 0.7 + i) * 1.5, 14, z - 1);
          w.L.main.circle(w.px, w.py, 5 * w.k(z - 1), lp(b[0]!, b[1]!, 0.5));
        }
      }
      break;
    }
    case 'royal': {
      const b = RP(kind, 'bg');
      gradientWall(w, z, [-300, -3, 1, 6, 300], [b[1]!, b[2]!, b[0]!, b[1]!, b[2]!]);
      w.P(0, 1, z);
      g.circle(w.px, w.py, 60, b[3]!, BLEND_ADD, 22);
      break;
    }
    default:
      break;
  }
}

// ---------------------------------------------------------------------------------------------
// end walls: the corridor's mouth, or the two holes of a fork

/**
 * Far wall of an open space at depth z with the next corridor's hexagonal mouth cut out at the
 * track centre, a bevelled wax rim, cells around it, and (fork) a second, narrow hole drawn as a
 * tunnel seen from afar.
 */
function endWall(w: World, vs: VisibleSegment, wax: readonly number[], fill: number): void {
  const z = vs.ze;
  if (z > Z_MAX - 1 || z < 0.6) return;
  // the far wall fades in over its first 12 m in range instead of appearing whole (round 23:
  // the Drop's floor popped in over the shaft glow)
  const k = Math.min(1, (Z_MAX - 1 - z) / 12);
  // and fades out over the last metres as Zip flies through its mouth, handing over to the
  // corridor walls behind it (it used to vanish at 0.6 m with its corners still on screen)
  const n = Math.min(1, (z - 0.6) / 2.4);
  const f = Math.round(255 * k * k * (3 - 2 * k) * n * n * (3 - 2 * n));
  if (f <= 0) return;
  w.setFade(f);
  endWallBody(w, vs, wax, fill, z);
  w.setFade(255);
}

function endWallBody(w: World, vs: VisibleSegment, wax: readonly number[], fill: number, z: number): void {
  const list = w.L.main;
  const t = w.t;
  // tube hexagon at the mouth (same scaling as the corridor rows behind it)
  const hxs = new Float32Array(6);
  const hys = new Float32Array(6);
  for (let i = 0; i < 6; i++) {
    t.project(VX[i]!, VY[i]!, z);
    hxs[i] = t.px;
    hys[i] = t.py;
  }
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < 6; i++) {
    cx += hxs[i]!;
    cy += hys[i]!;
  }
  cx /= 6;
  cy /= 6;
  const ring = (k0: number, k1: number, col: (i: number) => number): void => {
    for (let i = 0; i < 6; i++) {
      const j = (i + 1) % 6;
      w.xs[0] = cx + (hxs[i]! - cx) * k0;
      w.ys[0] = cy + (hys[i]! - cy) * k0;
      w.xs[1] = cx + (hxs[j]! - cx) * k0;
      w.ys[1] = cy + (hys[j]! - cy) * k0;
      w.xs[2] = cx + (hxs[j]! - cx) * k1;
      w.ys[2] = cy + (hys[j]! - cy) * k1;
      w.xs[3] = cx + (hxs[i]! - cx) * k1;
      w.ys[3] = cy + (hys[i]! - cy) * k1;
      list.poly(w.xs, w.ys, 4, col(i));
    }
  };
  // the wall itself
  ring(1, 400, () => w.fc(fill, z));
  // honeycomb texture on the wall around the mouth
  const cr = 0.62;
  const dxC = cr * Math.sqrt(3);
  const dyC = cr * 1.5;
  // far away the plain cells blur into the wall colour: only the honey-filled ones are drawn
  const plain = cr * w.k(z) > 2.2;
  for (let j = -6; j <= 6; j++) {
    for (let i = -7; i <= 7; i++) {
      const x = i * dxC + (j & 1 ? dxC / 2 : 0);
      const y = j * dyC;
      const d = Math.hypot(x, y);
      if (d < 1.85 || d > 8.5) continue;
      const h = hash01(i + 40, j + 40, vs.seg.index);
      if (!plain && h >= 0.3) continue;
      const inner = h < 0.22 ? wax[2]! : h < 0.3 ? wax[3]! : lp(fill, INK, 0.45);
      w.hex(list, x, y, z, cr * 0.72, inner);
    }
  }
  // bevelled rim: lit on top
  ring(1, 1.42, (i) => w.fc(i === 0 || i === 1 ? wax[3]! : i === 2 || i === 5 ? wax[2]! : wax[1]!, z));
  ring(1, 1.12, (i) => w.fc(i === 0 || i === 1 ? wax[1]! : wax[0]!, z));
  if (vs.seg.fork) {
    // the other route: a narrow shortcut hole off to the side, glowing red inside, sparkling pollen round its rim
    const side = shortcutSide(vs.seg);
    const hxw = side * SHORTCUT_X;
    const hy = SHORTCUT_Y;
    const r = 0.7;
    w.hex(list, hxw, hy, z, r * 1.55, wax[1]!);
    w.hex(list, hxw, hy, z, r * 1.32, wax[3]!);
    w.hex(list, hxw, hy, z, r, INK, 0, false);
    for (let k = 1; k <= 3; k++) w.hex(list, hxw, hy - k * 0.05, z + k * 2.2, r * 0.9, lp(fill, INK, 0.5 + k * 0.12), 0, false);
    const tw = w.view.time;
    // peek: the shortcut is the Breach-red danger route, the main hole shows the colour of where it goes
    // the peek glows hand over to the corridor's own exit light as Zip reaches the wall,
    // instead of ballooning through the hole and vanishing on the next frame (round 23)
    const near = Math.max(0, Math.min(1, (z - 0.5) / 6));
    const pulse = (0.85 + 0.15 * Math.sin(tw * 5)) * near * near * (3 - 2 * near);
    w.P(hxw, hy, z + 3);
    w.L.glow.circle(w.px, w.py, r * w.k(z) * 1.1, RISK, BLEND_ADD, Math.round(150 * pulse));
    const dest = DEST[SEGMENTS[(vs.seg.index + 2) % SEGMENTS.length]!.kind] ?? GOLD;
    w.P(0, 0, z + 3);
    w.L.glow.circle(w.px, w.py, 1.0 * w.k(z), dest, BLEND_ADD, Math.round(130 * pulse));
    w.L.glow.circle(w.px, w.py, 0.45 * w.k(z), WHITE, BLEND_ADD, Math.round(90 * pulse));
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * TAU + tw * 2.2 * side;
      w.P(hxw + Math.cos(a) * r * 1.55, hy + Math.sin(a) * r * 1.55, z);
      const b = (k + Math.floor(tw * 8)) % 3 === 0;
      w.L.glow.circle(w.px, w.py, b ? 4 : 2.5, packHex('#ffe45a'), BLEND_ADD, Math.round((b ? 200 : 110) * near));
    }
  }
}

// ---------------------------------------------------------------------------------------------
// fork signs: a hex arch per branch, 2 s ahead of the split, coloured for where it goes

const GOLD = packHex('#ffc21a');
const RISK = packHex('#ff2a10');
/** the colour of the space each fork's main branch leads to */
const DEST: Record<string, number> = {
  chamber: packHex('#ffb84a'),
  river: packHex('#ff7a1a'),
  drop: packHex('#9a6aff'),
  nursery: packHex('#ff7ab8'),
  outside: packHex('#8ad8ff'),
  breach: packHex('#ff3010'),
  royal: packHex('#fff2c8'),
};
const DEST_KINDS = Object.keys(DEST);
/** distance before the far wall at which the arches stand */
export const SIGN_U = 20;

function forkSigns(w: World, vs: VisibleSegment): void {
  const seg = vs.seg;
  const u = seg.len - SIGN_U;
  const z = vs.zs + u;
  if (z < 0.8 || z > Z_MAX - 2) return;
  const p = lineAt(seg, u);
  const side = shortcutSide(seg);
  const f = (u - (seg.len - 40)) / 34;
  // main arch on the safe trail, risky arch on the shortcut trail (same paths as the pollen)
  for (let b = 0; b < 2; b++) {
    const o = w.props.push(z, drawSign);
    const d = w.props.d;
    if (b === 0) {
      d[o] = p.x * 0.6 - side * 0.5;
      d[o + 1] = p.y + 0.1;
    } else {
      d[o] = p.x + (side * SHORTCUT_X - p.x) * f;
      d[o + 1] = p.y + (SHORTCUT_Y - p.y) * f;
    }
    d[o + 2] = z;
    d[o + 3] = b;
    // colours go by palette index: packed 32-bit colours don't survive the Float32 prop buffer
    d[o + 4] = b === 0 ? Math.max(0, DEST_KINDS.indexOf(SEGMENTS[(seg.index + 2) % SEGMENTS.length]!.kind)) : -1;
  }
}

const drawSign: PropFn = (w, d, o) => {
  const x = d[o]!;
  const y = d[o + 1]!;
  const z = d[o + 2]!;
  const risky = d[o + 3] === 1;
  const ci = d[o + 4]!;
  const col = ci < 0 ? RISK : DEST[DEST_KINDS[ci]!] ?? GOLD;
  const t = w.view.time;
  const k = w.k(z);
  const R = risky ? 1.25 : 1.6;
  const list = w.L.main;
  // the arch: a thick hexagonal frame, dark backing then the destination colour
  w.hoop(list, x, y, z, R * 0.84, R * 1.08, INK, INK, 6, 1);
  w.hoop(list, x, y, z, R * 0.88, R, w.fc(col, z), w.fc(lp(col, WHITE, 0.45), z), 6, 0.5);
  const pulse = 0.75 + 0.25 * Math.sin(t * (risky ? 9 : 4));
  w.P(x, y, z);
  w.L.glow.circle(w.px, w.py, Math.min(90, R * k * 1.25), col, BLEND_ADD, Math.round(70 * pulse));
  // the sign board above the arch, with its icon
  const by = y + R + 0.55;
  w.P(x, by, z);
  const cx = w.px;
  const cy = w.py;
  const s = Math.max(3, 0.55 * k);
  if (s > 70) return;
  list.circle(cx, cy, s + 2, INK);
  list.circle(cx, cy, s, w.fc(col, z));
  w.L.glow.circle(cx, cy, s * 2, col, BLEND_ADD, Math.round(90 * pulse));
  if (s < 4) return;
  if (!risky) {
    // pollen: a bright ball with a highlight
    list.circle(cx, cy, s * 0.62, INK);
    list.circle(cx, cy, s * 0.5, packHex('#ffd23a'));
    list.circle(cx - s * 0.15, cy - s * 0.15, s * 0.22, packHex('#fff6a0'));
  } else {
    // skull: white dome, two dark eyes, teeth
    list.circle(cx, cy - s * 0.12, s * 0.58, WHITE);
    list.rect(Math.round(cx - s * 0.36), Math.round(cy + s * 0.2), Math.max(2, Math.round(s * 0.72)), Math.max(2, Math.round(s * 0.36)), WHITE);
    list.circle(cx - s * 0.22, cy - s * 0.1, s * 0.16, INK);
    list.circle(cx + s * 0.22, cy - s * 0.1, s * 0.16, INK);
    const tw = Math.max(1, Math.round(s * 0.08));
    for (let i = -1; i <= 1; i++) list.rect(Math.round(cx + i * s * 0.2 - tw / 2), Math.round(cy + s * 0.3), tw, Math.max(1, Math.round(s * 0.26)), INK);
  }
  // chevrons under the arch, pointing the way in
  if (k * R > 14) {
    const a = Math.round(150 * pulse);
    for (let i = 0; i < 3; i++) {
      w.P(x, y - R * 0.2 + i * 0.28, z + i * 0.8);
      w.L.glow.circle(w.px, w.py, Math.max(1.5, 0.09 * w.k(z + i * 0.8)), lp(col, WHITE, 0.5), BLEND_ADD, a);
    }
  }
};

/** Seen from an open space: the dark inside of the corridor's mouth before its rows draw. */
export function drawMouth(w: World, vs: VisibleSegment): void {
  const z = vs.zs;
  const t = w.t;
  for (let i = 0; i < 6; i++) {
    t.project(VX[i]!, VY[i]!, z + 0.2);
    w.xs[i] = t.px;
    w.ys[i] = t.py;
  }
  w.L.main.poly(w.xs, w.ys, 6, zoneColor(zoneMixAt(vs.seg.start + 20, mixZ), 'fogFar'));
}

// ---------------------------------------------------------------------------------------------
// planes

export function drawSpacePlanes(w: World, vs: VisibleSegment): void {
  const kind = vs.seg.kind;
  useFog(w, kind);
  const list = w.L.main;
  const zA = Math.min(vs.z1, Z_MAX - 1);
  const zB = vs.z0;
  const tm = w.view.time;
  switch (kind) {
    case 'chamber': {
      endWall(w, vs, RP(kind, 'wax'), C(kind, 'ceil'));
      w.hplane(list, 9, -70, 70, zA, zB, C(kind, 'ceil'), lp(C(kind, 'ceil'), INK, 0.25), 7);
      w.hplane(list, -7, -70, 70, zA, zB, C(kind, 'floor'), C(kind, 'floor2'), 2.6);
      // light beams through cracks in the ceiling
      const [ua, ub] = uRange(vs);
      for (const bu of [22, 64, 108]) {
        if (bu < ua - 6 || bu > ub + 6) continue;
        const z = vs.zs + bu;
        if (z < 2) continue;
        const bx = -6 + hash01(bu, 1, 3) * 12;
        const a = Math.round(26 + 10 * Math.sin(tm * 0.9 + bu));
        w.quad(w.L.glow, bx - 1.4, 9, z, bx + 1.4, 9, z, bx + 6.5, -7, z - 3, bx + 2.2, -7, z - 3, C(kind, 'beam'), z, true);
        const g = w.L.glow;
        g.cmd[(g.nCmd - 1) * 8 + 6] = BLEND_ADD;
        g.cmd[(g.nCmd - 1) * 8 + 7] = a;
      }
      break;
    }
    case 'river': {
      endWall(w, vs, RP(kind, 'bank'), RP(kind, 'bank')[0]!);
      const bank = RP(kind, 'bank');
      const rv = RP(kind, 'river');
      w.hplane(list, 5.5, -60, 60, zA, zB, C(kind, 'ceil'), lp(C(kind, 'ceil'), INK, 0.3), 5);
      // banks: ground beyond, then the inner walls of the channel
      w.hplane(list, 1.6, -60, -3.4, zA, zB, bank[1]!, bank[0]!, 4);
      w.hplane(list, 1.6, 3.4, 60, zA, zB, bank[1]!, bank[0]!, 4);
      w.vplane(list, -3.4, -1.4, 1.6, zA, zB, bank[2]!, bank[1]!, 2.6);
      w.vplane(list, 3.4, -1.4, 1.6, zA, zB, bank[2]!, bank[1]!, 2.6);
      // the honey river: bands rushing toward the camera
      riverPlane(w, list, zA, zB, rv, tm);
      break;
    }
    case 'drop': {
      endWall(w, vs, RP(kind, 'ring'), RP(kind, 'ring')[0]!);
      // falling-speed streaks along the shaft walls
      const g = w.L.glow;
      const lc = C(kind, 'line');
      const n = w.reduced ? 10 : 22;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * TAU + hash01(i, 2, 3);
        const r = 3.6 + hash01(i, 5, 3) * 1.4;
        const ph = (tm * 1.6 + hash01(i, 7, 3)) % 1;
        const z0 = 2 + ph * 30;
        if (z0 > zA) continue;
        w.P(Math.cos(a) * r, Math.sin(a) * r, z0);
        const x0 = w.px;
        const y0 = w.py;
        w.P(Math.cos(a) * r, Math.sin(a) * r, z0 + 7);
        g.line(x0, y0, w.px, w.py, lc, BLEND_ADD, Math.round(140 * (1 - ph)));
      }
      break;
    }
    case 'nursery': {
      endWall(w, vs, RP(kind, 'wax'), RP(kind, 'wax')[0]!);
      w.hplane(list, 3.4, -4.4, 4.4, zA, zB, C(kind, 'ceil'), lp(C(kind, 'ceil'), WHITE, 0.15), 4);
      w.hplane(list, -1.8, -4.4, 4.4, zA, zB, C(kind, 'floor'), C(kind, 'floor2'), 3);
      giantCellWall(w, vs, -4.2, zA, zB);
      giantCellWall(w, vs, 4.2, zA, zB);
      nurseryFloor(w, vs, zA, zB, -1.79, 34, false);
      nurseryFloor(w, vs, zA, zB, 3.39, 26, true);
      break;
    }
    case 'outside': {
      endWall(w, vs, RP(kind, 'hive'), RP(kind, 'hive')[1]!);
      w.hplane(list, -3, -140, 140, zA, zB, C(kind, 'ground'), C(kind, 'ground2'), 2.4);
      break;
    }
    case 'breach': {
      endWall(w, vs, RP(kind, 'shard'), RP(kind, 'shard')[0]!);
      w.hplane(list, -2.6, -60, 60, zA, zB, C(kind, 'floor'), C(kind, 'floor2'), 2.2);
      break;
    }
    case 'royal': {
      endWall(w, vs, RP(kind, 'gold'), RP(kind, 'column')[1]!);
      const fl = RP(kind, 'floor');
      const cp = RP(kind, 'carpet');
      w.hplane(list, 5.5, -8, 8, zA, zB, C(kind, 'ceil'), lp(C(kind, 'ceil'), RP(kind, 'banner')[1]!, 0.5), 3);
      w.hplane(list, -1.8, -8, 8, zA, zB, fl[0]!, fl[1]!, 3);
      w.hplane(list, -1.79, -1.45, 1.45, zA, zB, cp[2]!, cp[2]!, 3);
      w.hplane(list, -1.78, -1.2, 1.2, zA, zB, cp[0]!, cp[1]!, 3);
      break;
    }
    default:
      break;
  }
}

/** River surface with flow: stripes advance toward the camera at 6 m/s plus the world speed. */
function riverPlane(w: World, list: DisplayList, zA: number, zB: number, rv: readonly number[], tm: number): void {
  const flow = tm * 6;
  const zNear = Math.max(zB, 0.35);
  const period = 1.6;
  const s = w.view.s;
  let k = Math.floor((s + zA + flow) / period);
  let zf = zA;
  while (zf > zNear) {
    const zn = Math.max(zNear, k * period - flow - s);
    const h = hash01(k, 3, 17);
    const col = h < 0.55 ? rv[1]! : rv[2]!;
    // each band ends in a dark ripple trough; a bright crest rides on some: the flow reads at a glance
    const zt = Math.min(zf, zn + 0.45);
    if (zf - zt > 0.001) w.quad(list, -3.4, -1.4, zf, 3.4, -1.4, zf, 3.4, -1.4, zt, -3.4, -1.4, zt, col, (zf + zt) * 0.5);
    if (zt - zn > 0.001) w.quad(list, -3.4, -1.4, zt, 3.4, -1.4, zt, 3.4, -1.4, zn, -3.4, -1.4, zn, rv[0]!, (zt + zn) * 0.5);
    if (h > 0.4 && zn < 30 && zf - zn > 0.9) {
      const off = (hash01(k, 5, 17) - 0.5) * 2;
      w.quad(list, -1.6 + off, -1.4, zn + 0.85, 1.2 + off, -1.4, zn + 0.85, 1.2 + off, -1.4, zn + 0.7, -1.6 + off, -1.4, zn + 0.7, rv[3]!, zn, true);
    }
    zf = zn;
    k--;
  }
  // glow lifting off the river
  const g = w.L.glow;
  w.P(0, -1.4, Math.min(zA, 14));
  g.circle(w.px, w.py, 60, rv[2]!, BLEND_ADD, 22);
}

/** The nursery floor: a lane of big capped brood cells, so the floor reads as comb, not paint. */
function nurseryFloor(w: World, vs: VisibleSegment, zA: number, zB: number, y: number, reach: number, roof: boolean): void {
  const list = w.L.main;
  const cap = RP('nursery', 'cap');
  const wax = RP('nursery', 'wax');
  const r = 0.95;
  const dzc = r * 1.5;
  const dx = r * Math.sqrt(3);
  const s0 = vs.zs;
  const kFar = Math.floor((Math.min(zA, reach) - s0) / dzc);
  const kNear = Math.ceil((Math.max(zB, 0.8) - s0) / dzc);
  for (let k = kFar; k >= kNear - 1; k--) {
    const zc = s0 + k * dzc;
    // near tiles are clipped at the lens (floorHex), not dropped whole while still on screen
    if (zc + r < 0.35 || zc > zA) continue;
    for (let c = -2; c <= 2; c++) {
      const x = c * dx + (k & 1 ? dx / 2 : 0);
      if (Math.abs(x) > 4.2 - r) continue;
      const h = hash01(k, c + 9, vs.seg.index * 3 + (roof ? 2 : 1));
      const dy = roof ? -0.01 : 0.01;
      if (roof) {
        // the roof is darker comb with some cells glowing
        floorHex(w, list, x, y, zc, r * 0.98, C('nursery', 'ceil'));
        floorHex(w, list, x, y + dy, zc, r * 0.8, h < 0.2 ? cap[1]! : lp(C('nursery', 'ceil'), INK, 0.35));
        continue;
      }
      floorHex(w, list, x, y, zc, r * 0.98, wax[0]!);
      floorHex(w, list, x, y + dy, zc, r * 0.8, h < 0.75 ? cap[0]! : C('nursery', 'open'));
      if (h < 0.75) floorHex(w, list, x - 0.12, y + dy * 2, zc - 0.1, r * 0.4, cap[2]!);
    }
  }
}

/** Hexagon lying flat on the plane y = const. */
const HEX3 = new Float64Array(18);
const HEX3B = new Float64Array(24);
function floorHex(w: World, list: DisplayList, x: number, y: number, zc: number, r: number, col: number): void {
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI) / 3 + Math.PI / 6;
    HEX3[i * 3] = x + Math.cos(a) * r;
    HEX3[i * 3 + 1] = y;
    HEX3[i * 3 + 2] = zc + Math.sin(a) * r;
  }
  const n = clipNear(HEX3, 6, HEX3B);
  if (n < 3) return;
  for (let i = 0; i < n; i++) {
    w.P(HEX3B[i * 3]!, HEX3B[i * 3 + 1]!, HEX3B[i * 3 + 2]!);
    w.xs[i] = w.px;
    w.ys[i] = w.py;
  }
  list.poly(w.xs, w.ys, n, w.fc(col, Math.max(zc, 0.35)));
}

/** A side wall of giant brood cells (hex grid on the plane x = const). */
function giantCellWall(w: World, vs: VisibleSegment, x: number, zA: number, zB: number): void {
  const list = w.L.main;
  const wax = RP('nursery', 'wax');
  const cap = RP('nursery', 'cap');
  const r = 1.05;
  const dz = r * Math.sqrt(3);
  const dy = r * 1.5;
  const s0 = vs.zs;
  const kFar = Math.floor((zA - s0) / dz);
  const kNear = Math.ceil((Math.max(zB, 0.6) - s0) / dz);
  const side = x < 0 ? -1 : 1;
  for (let k = kFar; k >= kNear - 1; k--) {
    for (let row = 0; row < 4; row++) {
      const y = -1.6 + row * dy;
      const zc = s0 + k * dz + (row & 1 ? dz / 2 : 0);
      if (zc - r < 0.45 || zc > zA) continue;
      // wax wall hex (slightly bigger: the walls between cells), then the cell
      wallHex(w, x, y, zc, r * 1.02, wax[1]!, 1);
      const h = hash01(k, row, vs.seg.index * 7 + (side + 1));
      if (h < 0.7) {
        wallHex(w, x + side * 0.02, y, zc, r * 0.8, cap[0]!, 0);
        wallHex(w, x + side * 0.03, y + 0.12, zc - 0.12, r * 0.45, cap[2]!, 0);
      } else {
        wallHex(w, x + side * 0.02, y, zc, r * 0.8, C('nursery', 'open'), 0);
      }
    }
  }
  void list;
}

/** Hexagon lying on the side-wall plane x = const (u along depth, v up). */
function wallHex(w: World, x: number, y: number, zc: number, r: number, col: number, outline: number): void {
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI) / 3;
    w.P(x, y + Math.sin(a) * r, zc + Math.cos(a) * r);
    w.xs[i] = w.px;
    w.ys[i] = w.py;
  }
  if (outline) {
    // grow the outline hex by ~1 px about its centre
    let cx = 0;
    let cy = 0;
    for (let i = 0; i < 6; i++) {
      cx += w.xs[i]!;
      cy += w.ys[i]!;
    }
    cx /= 6;
    cy /= 6;
    const xs2 = w.xs;
    const ys2 = w.ys;
    const tmpX = [0, 0, 0, 0, 0, 0];
    const tmpY = [0, 0, 0, 0, 0, 0];
    for (let i = 0; i < 6; i++) {
      tmpX[i] = xs2[i]!;
      tmpY[i] = ys2[i]!;
      const dx = xs2[i]! - cx;
      const dy = ys2[i]! - cy;
      const l = Math.hypot(dx, dy) || 1;
      xs2[i] = xs2[i]! + (dx / l) * 1.2;
      ys2[i] = ys2[i]! + (dy / l) * 1.2;
    }
    w.L.main.poly(xs2, ys2, 6, w.fc(INK, zc));
    for (let i = 0; i < 6; i++) {
      xs2[i] = tmpX[i]!;
      ys2[i] = tmpY[i]!;
    }
  }
  w.fpoly(w.L.main, 6, col, zc);
}

// ---------------------------------------------------------------------------------------------
// props

/** Iterate slots of `period` m across the visible part of a segment. */
function slots(vs: VisibleSegment, period: number, cb: (k: number, u: number, z: number) => void, margin = 4): void {
  const [ua, ub] = uRange(vs);
  const k0 = Math.max(0, Math.ceil((ua - margin) / period));
  const k1 = Math.floor(Math.min(vs.seg.len, ub + margin) / period);
  for (let k = k0; k <= k1; k++) {
    const u = k * period;
    const z = vs.zs + u;
    if (z < 0.4 || z > Z_MAX - 0.5) continue;
    cb(k, u, z);
  }
}

export function pushSpaceProps(w: World, vs: VisibleSegment): void {
  const seg = vs.seg;
  if (seg.fork) forkSigns(w, vs);
  switch (seg.kind) {
    case 'chamber':
      chamberProps(w, vs);
      break;
    case 'river':
      riverProps(w, vs);
      break;
    case 'drop':
      dropProps(w, vs);
      break;
    case 'nursery':
      nurseryProps(w, vs);
      break;
    case 'outside':
      outsideProps(w, vs);
      break;
    case 'breach':
      breachProps(w, vs);
      break;
    case 'royal':
      royalProps(w, vs);
      break;
    default:
      break;
  }
  nearProps(w, vs);
}

// --- near-camera foreground: the speed cue in open spaces ---------------------------------------
//
// Big rooms felt floaty because nothing passed close to the camera. Every few metres something
// stands just beside the racing line (strands, streams, pillars, stems, banners), so it whips past
// big at the edge of the screen, smeared along its motion when it is close.

const NEAR_PERIOD = 4.5;
const NEAR_KINDS: Record<string, number> = { chamber: 0, river: 1, nursery: 2, outside: 3, breach: 4, royal: 5 };

function nearProps(w: World, vs: VisibleSegment): void {
  const type = NEAR_KINDS[vs.seg.kind];
  if (type === undefined) return;
  const seg = vs.seg;
  slots(vs, NEAR_PERIOD, (k, u, z) => {
    if (z > 26) return;
    // fade in over the first and last metres so the mouths stay clear
    if (u < 10 || u > seg.len - 10) return;
    if (type === 5 && (k & 1) === 1) return;
    const p = lineAt(seg, u);
    const h = hash01(k, seg.index, 91);
    const side = ((type === 5 ? k >> 1 : k) + seg.index) & 1 ? 1 : -1;
    const o = w.props.push(z, drawNear);
    const d = w.props.d;
    d[o] = p.x + side * (type === 5 ? 1.9 + h * 0.4 : 1.25 + h * 0.6);
    d[o + 1] = p.y;
    d[o + 2] = z;
    d[o + 3] = h;
    d[o + 4] = k;
    d[o + 5] = type;
  }, 1);
}

/** Ghost copies of a vertical bar further back along its motion: a cheap motion smear. */
function smearBar(w: World, x: number, r: number, y0: number, y1: number, z: number, col: number): void {
  if (z > 7 || w.reduced) return;
  const L = Math.min(2.4, w.view.speed * 0.07);
  for (let i = 2; i >= 1; i--) {
    const zz = z + (L * i) / 2;
    w.P(x - r, y0, zz);
    w.xs[0] = w.px;
    w.ys[0] = w.py;
    w.P(x + r, y0, zz);
    w.xs[1] = w.px;
    w.ys[1] = w.py;
    w.P(x + r, y1, zz);
    w.xs[2] = w.px;
    w.ys[2] = w.py;
    w.P(x - r, y1, zz);
    w.xs[3] = w.px;
    w.ys[3] = w.py;
    w.L.main.poly(w.xs, w.ys, 4, col, col, 0, BLEND_ALPHA, i === 2 ? 50 : 90);
  }
}

const NEAR_HONEY = [packHex('#c85a00'), packHex('#ff9a0a'), packHex('#ffd23a'), packHex('#fff4b0')];
const NEAR_STEM = [packHex('#1e6a2a'), packHex('#3aa03a'), packHex('#7ad84a')];

const drawNear: PropFn = (w, d, o) => {
  const x = d[o]!;
  const ly = d[o + 1]!;
  const z = d[o + 2]!;
  const h = d[o + 3]!;
  const kk = d[o + 4]!;
  const type = d[o + 5]!;
  if (z < 0.45) return;
  const list = w.L.main;
  const k = w.k(z);
  const t = w.view.time;
  switch (type) {
    case 0: {
      // a hanging comb strand: wax rope from the roof ending in a fat honey bead
      const wax = RP('chamber', 'pillar');
      const yb = ly + 0.7 + h * 0.9;
      smearBar(w, x, 0.2, yb, 9, z, wax[1]!);
      pillar(w, x, yb, 9, z, 0.2, wax, true);
      w.P(x, yb - 0.12, z);
      const r = Math.max(1.5, 0.3 * k);
      list.circle(w.px, w.py, r + 1.2, w.fc(INK, z));
      list.circle(w.px, w.py, r, w.fc(NEAR_HONEY[1]!, z));
      list.circle(w.px - r * 0.3, w.py - r * 0.3, r * 0.4, w.fc(NEAR_HONEY[3]!, z));
      // a drop falling off it
      const ph = (t * 1.2 + h * 3) % 1;
      w.P(x, yb - 0.3 - ph * ph * 4, z);
      list.circle(w.px, w.py, Math.max(1, 0.1 * k), w.fc(NEAR_HONEY[2]!, z));
      break;
    }
    case 1: {
      // a honey stream pouring from the roof into the river, with a splash ring
      const yb = -1.4;
      smearBar(w, x, 0.09, yb, 5.5, z, NEAR_HONEY[1]!);
      const g = 1.2 / k;
      w.quad(list, x - 0.09 - g, yb, z, x + 0.09 + g, yb, z, x + 0.09 + g, 5.5, z, x - 0.09 - g, 5.5, z, w.fc(INK, z), z, true);
      w.quad(list, x - 0.09, yb, z, x + 0.09, yb, z, x + 0.09, 5.5, z, x - 0.09, 5.5, z, w.fc(NEAR_HONEY[1]!, z), z, true);
      w.quad(list, x - 0.03, yb, z, x + 0.02, yb, z, x + 0.02, 5.5, z, x - 0.03, 5.5, z, w.fc(NEAR_HONEY[3]!, z), z, true);
      for (let i = 0; i < 4; i++) {
        const ph = (t * 1.6 + i * 0.25 + h) % 1;
        const yy = 5.5 - ph * 6.9;
        w.P(x, yy, z);
        list.circle(w.px, w.py, Math.max(1, 0.12 * k), w.fc(NEAR_HONEY[2]!, z));
      }
      w.P(x, yb, z);
      w.L.glow.circle(w.px, w.py, Math.max(2, 0.6 * k), NEAR_HONEY[2]!, BLEND_ADD, Math.round(70 * (1 - w.fogT(z))));
      break;
    }
    case 2: {
      // a wax pillar, floor to roof, with glowing brood-cell windows
      const wax = RP('nursery', 'wax');
      smearBar(w, x, 0.32, -1.8, 3.4, z, wax[1]!);
      pillar(w, x, -1.8, 3.4, z, 0.32, wax, true);
      w.P(x, 0.8 + h, z);
      w.L.glow.circle(w.px, w.py, Math.max(2, 0.5 * k), packHex('#ff9ac8'), BLEND_ADD, Math.round(50 * (1 - w.fogT(z))));
      break;
    }
    case 3: {
      // a tall flower stem right beside the line, its head just below Zip
      const top = ly - 0.35 - h * 0.5;
      smearBar(w, x, 0.06, -3, top, z, NEAR_STEM[1]!);
      const g = 1.2 / k;
      w.quad(list, x - 0.06 - g, -3, z, x + 0.06 + g, -3, z, x + 0.06 + g, top, z, x - 0.06 - g, top, z, w.fc(INK, z), z, true);
      w.quad(list, x - 0.06, -3, z, x + 0.06, -3, z, x + 0.06, top, z, x - 0.06, top, z, w.fc(NEAR_STEM[1]!, z), z, true);
      // leaf
      w.P(x, (top - 3) / 2, z);
      const lx = w.px;
      const lyy = w.py;
      const ls = 0.45 * k;
      w.xs[0] = lx;
      w.ys[0] = lyy;
      w.xs[1] = lx + ls * (x > 0 ? -1 : 1);
      w.ys[1] = lyy - ls * 0.6;
      w.xs[2] = lx + ls * 0.3 * (x > 0 ? -1 : 1);
      w.ys[2] = lyy + ls * 0.1;
      list.poly(w.xs, w.ys, 3, w.fc(NEAR_STEM[2]!, z));
      // head: six petals and a centre, primitives (sprite sizes would thrash the cache this close)
      const pet = [packHex('#ff4f8a'), packHex('#ff7a1a'), packHex('#b45cff'), packHex('#ffffff'), packHex('#ff3a3a')][Math.floor(h * 5)]!;
      w.P(x, top, z);
      const cx = w.px;
      const cy = w.py;
      const pr = 0.2 * k;
      const spin = t * 0.5 + kk;
      for (let i = 0; i < 6; i++) {
        const a = spin + (i * TAU) / 6;
        list.circle(cx + Math.cos(a) * pr * 1.2, cy + Math.sin(a) * pr * 1.2, pr * 0.85 + 1, w.fc(INK, z));
      }
      for (let i = 0; i < 6; i++) {
        const a = spin + (i * TAU) / 6;
        list.circle(cx + Math.cos(a) * pr * 1.2, cy + Math.sin(a) * pr * 1.2, pr * 0.85, w.fc(pet, z));
      }
      list.circle(cx, cy, pr * 0.8, w.fc(packHex('#ffd23a'), z));
      list.circle(cx - pr * 0.2, cy - pr * 0.2, pr * 0.35, w.fc(packHex('#fff6a0'), z));
      break;
    }
    case 4: {
      // a torn comb fang hanging from the burning roof, sparks shedding off it
      const sh = RP('breach', 'shard');
      const yb = ly + 0.8 + h * 0.8;
      smearBar(w, x, 0.25, yb, 5.6, z, sh[1]!);
      w.P(x - 0.35, 5.6, z);
      w.xs[0] = w.px;
      w.ys[0] = w.py;
      w.P(x + 0.35, 5.6, z);
      w.xs[1] = w.px;
      w.ys[1] = w.py;
      w.P(x + (h - 0.5) * 0.3, yb, z);
      w.xs[2] = w.px;
      w.ys[2] = w.py;
      const cx = (w.xs[0]! + w.xs[1]!) / 2;
      const grow = 1.3;
      list.poly([w.xs[0]! - grow, w.xs[1]! + grow, w.xs[2]!], [w.ys[0]!, w.ys[1]!, w.ys[2]! + grow], 3, w.fc(INK, z));
      list.poly(w.xs, w.ys, 3, w.fc(sh[1]!, z));
      list.poly([w.xs[0]!, cx, w.xs[2]!], [w.ys[0]!, w.ys[0]!, w.ys[2]!], 3, w.fc(sh[3]!, z));
      // a chunk of comb tumbling off it, past the camera
      if (kk % 2 === 0 && z < 14) {
        const ph = (t * 0.9 + h) % 1;
        const cy = yb - ph * 5;
        const cx = x + (h - 0.5) * 0.8 - ph * 0.6 * (x > 0 ? 1 : -1);
        w.P(cx, cy, z - ph * 1.5);
        const r = Math.max(2, 0.22 * w.k(z - ph * 1.5));
        const spin = t * 7 + kk;
        for (let i = 0; i < 4; i++) {
          w.xs[i] = w.px + Math.cos(spin + i * 1.7) * r;
          w.ys[i] = w.py + Math.sin(spin + i * 1.7) * r;
        }
        list.poly(w.xs, w.ys, 4, w.fc(sh[2]!, z));
      }
      for (let i = 0; i < 3; i++) {
        const ph = (t * 2.2 + i / 3 + h) % 1;
        w.P(x + (hash01(kk, i, 5) - 0.5) * 0.6, yb - ph * 3, z);
        w.L.glow.circle(w.px, w.py, Math.max(1, 0.08 * k), packHex('#ffb040'), BLEND_ADD, Math.round(220 * (1 - ph)));
      }
      break;
    }
    case 5: {
      // a royal banner hanging right beside the carpet run
      const b = RP('royal', 'banner');
      const yb = ly + 2.4;
      smearBar(w, x, 0.45, yb, 5.5, z, b[0]!);
      const g = 1.2 / k;
      w.quad(list, x - 0.45 - g, 5.5, z, x + 0.45 + g, 5.5, z, x + 0.45 + g, yb - g, z, x - 0.45 - g, yb - g, z, w.fc(INK, z), z, true);
      w.quad(list, x - 0.45, 5.5, z, x + 0.45, 5.5, z, x + 0.45, yb, z, x - 0.45, yb, z, w.fc(b[0]!, z), z, true);
      w.quad(list, x - 0.28, 5.5, z, x + 0.28, 5.5, z, x + 0.28, yb + 0.15, z, x - 0.28, yb + 0.15, z, w.fc(b[1]!, z), z, true);
      // gold fringe
      w.quad(list, x - 0.45, yb + 0.12, z, x + 0.45, yb + 0.12, z, x + 0.45, yb, z, x - 0.45, yb, z, w.fc(RP('royal', 'gold')[1]!, z), z, true);
      break;
    }
    default:
      break;
  }
};

export function pushCorridorProps(_w: World, _vs: VisibleSegment): void {
  // pollen, rings and drips in corridors come from the shared item list (render/items.ts)
}

// --- shared prop drawers ------------------------------------------------------------------------

export const drawOrb: PropFn = (w, d, o) => {
  const x = d[o]!;
  const y = d[o + 1]!;
  const z = d[o + 2]!;
  const nf = w.nearFade(z);
  if (nf <= 0) return;
  const k = w.k(z);
  const r = Math.max(1, 0.085 * k);
  w.P(x, y, z);
  const pulse = 0.8 + 0.2 * Math.sin(w.view.time * 8 + d[o + 3]!);
  w.L.glow.circle(w.px, w.py, r * 3.2 * pulse, packHex('#ffd23a'), BLEND_ADD, Math.round(90 * (1 - w.fogT(z)) * nf));
  if (r < 1.6) {
    w.L.main.rect(Math.floor(w.px), Math.floor(w.py), 1, 1, packHex('#fff6a0'));
    return;
  }
  const bl = nf < 1 ? BLEND_ALPHA : BLEND_NORMAL;
  const a = Math.round(255 * nf);
  w.L.main.circle(w.px, w.py, r + 1, INK, bl, a);
  w.L.main.circle(w.px, w.py, r, packHex('#ffc21a'), bl, a);
  w.L.main.circle(w.px - r * 0.25, w.py - r * 0.25, r * 0.55, packHex('#fff07a'), bl, a);
  if (nf >= 1) w.L.main.rect(Math.floor(w.px - r * 0.45), Math.floor(w.py - r * 0.5), 1, 1, WHITE);
};

export const drawRing: PropFn = (w, d, o) => {
  const x = d[o]!;
  const y = d[o + 1]!;
  const z = d[o + 2]!;
  const R = d[o + 3]! || 1.05;
  const spin = w.view.time * 3;
  const nf = w.nearFade(z);
  if (nf <= 0) return;
  const a = Math.round(255 * nf);
  w.hoop(w.L.main, x, y, z, R * 0.82, R, w.fc(packHex('#ff9a00'), z), w.fc(packHex('#ffe45a'), z), 18, 1.2, a);
  w.hoop(w.L.main, x, y, z, R * 0.86, R * 0.96, w.fc(packHex('#ffd23a'), z), w.fc(packHex('#fff8c0'), z), 18, 0, a);
  // twinkles running round the ring
  for (let i = 0; i < 4; i++) {
    const a = spin + (i * TAU) / 4;
    w.P(x + Math.cos(a) * R * 0.91, y + Math.sin(a) * R * 0.91, z);
    w.L.glow.circle(w.px, w.py, Math.max(2, 0.12 * w.k(z)), WHITE, BLEND_ADD, Math.round(180 * nf));
  }
  w.P(x, y, z);
  w.L.glow.circle(w.px, w.py, R * w.k(z) * 1.3, packHex('#ffb000'), BLEND_ADD, Math.round(26 * nf));
};

const drawBeeProp: PropFn = (w, d, o, ref) => {
  w.bee(w.L.main, ref as typeof LOOK_WORKER, d[o]!, d[o + 1]!, d[o + 2]!, d[o + 3]!, d[o + 4]!, 'smile', d[o + 5]! > 0);
};

/** Worker swarms: bees wandering around slot centres, kept clear of the racing line. */
function swarm(w: World, vs: VisibleSegment, period: number, spreadX: number, yLo: number, yHi: number, size: number, salt: number, look = LOOK_WORKER): void {
  const t = w.view.time;
  slots(vs, period, (k, u, z0) => {
    const h1 = hash01(k, salt, 1);
    const h2 = hash01(k, salt, 2);
    const h3 = hash01(k, salt, 3);
    const p = lineAt(vs.seg, u);
    let x = (h1 * 2 - 1) * spreadX + Math.sin(t * 0.9 + h3 * 20) * 1.4;
    const y = yLo + h2 * (yHi - yLo) + Math.cos(t * 1.3 + h3 * 30) * 0.5;
    if (Math.abs(x - p.x) < 1.1 && Math.abs(y - p.y) < 1.0) x += x > p.x ? 1.2 : -1.2;
    const z = z0 + Math.sin(t * 0.6 + h1 * 10) * 1.5;
    if (z < 0.8) return;
    const o = w.props.push(z, drawBeeProp, look);
    const d = w.props.d;
    d[o] = x;
    d[o + 1] = y;
    d[o + 2] = z;
    d[o + 3] = size;
    d[o + 4] = h3;
    d[o + 5] = 0;
  }, 2);
}

// --- chamber ------------------------------------------------------------------------------------

const drawSheet: PropFn = (w, d, o) => {
  const x = d[o]!;
  const yTop = d[o + 1]!;
  const z = d[o + 2]!;
  const wd = d[o + 3]!;
  const ht = d[o + 4]!;
  const seed = d[o + 5]!;
  combSheet(w, 'chamber', x, yTop, z, wd, ht, 0.42, seed);
};

/** A hanging comb sheet facing the camera: a tongue of hex cells with a dark outline. */
let SHEET_GRID = new Uint8Array(4096);
function combSheet(w: World, kind: string, x: number, yTop: number, z: number, wd: number, ht: number, cr: number, seed: number): void {
  const list = w.L.main;
  const k = w.k(z);
  const wax = RP(kind, 'wax');
  const honey = RP(kind, 'honey');
  const cap = RP(kind, 'cap');
  const empty = C(kind, 'empty');
  const dxC = cr * Math.sqrt(3);
  const dyC = cr * 1.5;
  const cols = Math.ceil(wd / dxC / 2) + 1;
  const rows = Math.ceil(ht / dyC);
  // which cells are in the sheet, computed once into a reused grid (was a closure called up to
  // 15 times per cell per frame: CPU and, on V8, a heap number per call)
  const gw = 2 * cols + 3;
  const gh = rows + 3;
  if (SHEET_GRID.length < gw * gh) SHEET_GRID = new Uint8Array(gw * gh * 2);
  const grid = SHEET_GRID;
  const halfW = wd / 2;
  for (let j = 0; j < gh; j++) {
    const v = -j * dyC;
    for (let ii = 0; ii < gw; ii++) {
      const i = ii - cols - 1;
      const u = i * dxC + (j & 1 ? dxC / 2 : 0);
      let inn: boolean;
      // v from 0 at the top down to -ht; tongue-shaped with a ragged bottom
      if (v > -ht * 0.45) inn = Math.abs(u) < halfW;
      else {
        const rag = hash01(j, Math.round(u * 10), seed) * 0.9;
        const eu = u / halfW;
        const ev = (v + ht * 0.45) / (ht * 0.55 + rag);
        inn = eu * eu + ev * ev < 1;
      }
      grid[j * gw + ii] = inn ? 1 : 0;
    }
  }
  // neighbour (i, j) -> grid; on odd rows the cell is offset half a cell right
  const at = (i: number, j: number): number => (i < -cols - 1 || i > cols + 1 || j >= gh ? 0 : grid[j * gw + i + cols + 1]!);
  const px = cr * k;
  if (px < 1.3) {
    // tiny: a silhouette
    const n = 10;
    for (let i = 0; i < n; i++) {
      const a = Math.PI + (i / (n - 1)) * Math.PI;
      const xx = i === 0 ? -wd / 2 : i === n - 1 ? wd / 2 : Math.cos(a) * wd * 0.5;
      const yy = i === 0 || i === n - 1 ? yTop : yTop - ht * 0.45 + Math.sin(a) * ht * 0.55;
      w.P(x + xx, yy, z);
      w.xs[i] = w.px;
      w.ys[i] = w.py;
    }
    list.poly(w.xs, w.ys, n, w.fc(wax[1]!, z));
    return;
  }
  const ink = w.fc(INK, z);
  for (let pass = 0; pass < 3; pass++) {
    for (let j = 0; j <= rows; j++) {
      const v = -j * dyC;
      for (let i = -cols; i <= cols; i++) {
        const u = i * dxC + (j & 1 ? dxC / 2 : 0);
        if (!at(i, j)) continue;
        const cxw = x + u;
        const cyw = yTop + v;
        if (pass === 0) {
          // outline only where the sheet ends (a neighbour cell is missing)
          // the next row is offset by half a cell: even row j -> neighbours i-1+1..i on odd j+1
          const odd = j & 1;
          const edge = !at(i + 1, j) || !at(i - 1, j) || !at(i + odd, j + 1) || !at(i - 1 + odd, j + 1) || j === rows;
          if (edge) w.hex(list, cxw, cyw, z, cr, ink, 1.2, false);
        }
        else if (pass === 1) w.hex(list, cxw, cyw, z, cr, j === 0 ? wax[3]! : (i + j) % 5 === 0 ? wax[2]! : wax[1]!);
        else {
          if (px < 2.2) continue;
          const h = hash01(i + 50, j, seed);
          if (h < 0.42) {
            w.hex(list, cxw, cyw, z, cr * 0.74, honey[0]!);
            w.hex(list, cxw - cr * 0.12, cyw + cr * 0.12, z, cr * 0.42, honey[1]!);
            if (px > 5) w.hex(list, cxw - cr * 0.3, cyw + cr * 0.3, z, cr * 0.14, honey[2]!);
          } else if (h < 0.68) {
            w.hex(list, cxw, cyw, z, cr * 0.76, cap[0]!);
            if (px > 4) w.hex(list, cxw - cr * 0.18, cyw + cr * 0.18, z, cr * 0.3, cap[1]!);
          } else {
            w.hex(list, cxw, cyw, z, cr * 0.74, empty);
            if (px > 4) w.hex(list, cxw, cyw - cr * 0.22, z, cr * 0.42, wax[0]!);
          }
        }
      }
    }
  }
  // honey glow from the sheet
  w.P(x, yTop - ht * 0.5, z);
  w.L.glow.circle(w.px, w.py, Math.min(60, wd * 0.6 * k), honey[1]!, BLEND_ADD, Math.round(24 * (1 - w.fogT(z))));
}

const drawPillar: PropFn = (w, d, o, ref) => {
  pillar(w, d[o]!, d[o + 1]!, d[o + 2]!, d[o + 3]!, d[o + 4]!, ref as number[], d[o + 5]! > 0);
};

/** A camera-facing column: outline, four shading stripes, ring bands. */
function pillar(w: World, x: number, y0: number, y1: number, z: number, r: number, col: readonly number[], rings: boolean): void {
  const list = w.L.main;
  const k = w.k(z);
  const g = 1.2 / k;
  w.quad(list, x - r - g, y0, z, x + r + g, y0, z, x + r + g, y1, z, x - r - g, y1, z, w.fc(INK, z), z, true);
  const stops = [-1, -0.62, -0.1, 0.45, 1];
  const shades = [col[0]!, col[1]!, col[2]!, col[1]!];
  for (let i = 0; i < 4; i++) {
    const xa = x + stops[i]! * r;
    const xb = x + stops[i + 1]! * r;
    w.quad(list, xa, y0, z, xb, y0, z, xb, y1, z, xa, y1, z, w.fc(shades[i]!, z), z, true);
  }
  // highlight stripe
  if (r * k > 6) {
    const xa = x - 0.35 * r;
    w.quad(list, xa, y0, z, xa + 0.12 * r, y0, z, xa + 0.12 * r, y1, z, xa, y1, z, w.fc(col[3]!, z), z, true);
  }
  if (rings) {
    for (let yy = y0 + 1.5; yy < y1 - 0.5; yy += 2.6) {
      const rr = r * 1.12;
      w.quad(list, x - rr - g, yy - 0.18 - g, z, x + rr + g, yy - 0.18 - g, z, x + rr + g, yy + 0.18 + g, z, x - rr - g, yy + 0.18 + g, z, w.fc(INK, z), z, true);
      w.quad(list, x - rr, yy - 0.18, z, x + rr, yy - 0.18, z, x + rr, yy + 0.18, z, x - rr, yy + 0.18, z, w.fc(col[2]!, z), z, true);
      w.quad(list, x - rr, yy + 0.06, z, x + rr, yy + 0.06, z, x + rr, yy + 0.18, z, x - rr, yy + 0.18, z, w.fc(col[3]!, z), z, true);
    }
  }
}

const drawFall: PropFn = (w, d, o) => {
  const x = d[o]!;
  const z = d[o + 1]!;
  const wd = d[o + 2]!;
  const y0 = d[o + 3]!;
  const y1 = d[o + 4]!;
  const kind = 'chamber';
  const f = RP(kind, 'fall');
  const list = w.L.main;
  const t = w.view.time;
  const k = w.k(z);
  const g = 1.2 / k;
  w.quad(list, x - wd - g, y0, z, x + wd + g, y0, z, x + wd + g, y1, z, x - wd - g, y1, z, w.fc(INK, z), z, true);
  w.quad(list, x - wd, y0, z, x + wd, y0, z, x + wd, y1, z, x - wd, y1, z, w.fc(f[0]!, z), z, true);
  w.quad(list, x - wd * 0.55, y0, z, x + wd * 0.35, y0, z, x + wd * 0.35, y1, z, x - wd * 0.55, y1, z, w.fc(f[1]!, z), z, true);
  // streaks running down
  for (let i = 0; i < 7; i++) {
    const ph = (t * 0.9 + i / 7) % 1;
    const yy = y1 - ph * (y1 - y0);
    const xx = x + (hash01(i, 3, 5) - 0.5) * wd * 1.2;
    w.quad(list, xx - 0.06, yy, z, xx + 0.06, yy, z, xx + 0.06, yy - 1.6, z, xx - 0.06, yy - 1.6, z, w.fc(f[2]!, z), z, true);
  }
  // splash pool + glow
  for (let i = 0; i < 5; i++) {
    const ph = (t * 1.7 + i * 0.2) % 1;
    const a = (i / 5) * Math.PI + 0.3;
    w.P(x + Math.cos(a) * wd * (1 + ph * 2), y0 + Math.sin(a) * ph * 1.6 * (1 - ph) * 3, z - 0.2);
    w.L.main.circle(w.px, w.py, Math.max(1, 0.16 * k * (1 - ph * 0.5)), w.fc(f[2]!, z));
  }
  w.P(x, y0 + 1, z);
  w.L.glow.circle(w.px, w.py, Math.min(80, wd * 4 * k), f[1]!, BLEND_ADD, Math.round(40 * (1 - w.fogT(z))));
};

const drawPaw: PropFn = (w, d, o) => {
  const x = d[o]!;
  const y = d[o + 1]!;
  const z = d[o + 2]!;
  const t = w.view.time;
  const list = w.L.main;
  const k = w.k(z);
  // the swipe: the paw punches in and out of a cracked comb wall
  const ph = (t * 0.45) % 1;
  const reach = Math.sin(Math.min(1, ph * 1.6) * Math.PI) * 2.4;
  const fur = [packHex('#3a1a0a'), packHex('#6e3a18'), packHex('#9a5a2a')];
  const pad = packHex('#2a1010');
  const claw = packHex('#fff4dc');
  // crack in the wall behind
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * TAU;
    const rr = 2.0 + hash01(i, 9, 9) * 1.2;
    w.P(x - 1 + Math.cos(a) * rr * 0.7, y + Math.sin(a) * rr, z + 0.3);
    w.xs[i] = w.px;
    w.ys[i] = w.py;
  }
  list.poly(w.xs, w.ys, 7, w.fc(packHex('#120402'), z));
  const px0 = x + reach;
  // arm
  w.quad(list, x - 3, y - 0.9, z, px0, y - 0.9, z, px0, y + 0.9, z, x - 3, y + 0.9, z, w.fc(fur[0]!, z), z, true);
  w.quad(list, x - 3, y - 0.2, z, px0, y - 0.2, z, px0, y + 0.8, z, x - 3, y + 0.8, z, w.fc(fur[1]!, z), z, true);
  // paw
  w.P(px0 + 0.5, y, z);
  const pr = 1.25 * k;
  list.circle(w.px, w.py, pr + 1.2, w.fc(INK, z));
  list.circle(w.px, w.py, pr, w.fc(fur[1]!, z));
  list.circle(w.px - pr * 0.2, w.py - pr * 0.25, pr * 0.6, w.fc(fur[2]!, z));
  list.circle(w.px + pr * 0.15, w.py + pr * 0.2, pr * 0.45, w.fc(pad, z));
  for (let i = 0; i < 4; i++) {
    const a = -0.9 + i * 0.6;
    const cx = w.px + Math.cos(a) * pr * 1.05;
    const cy = w.py + Math.sin(a) * pr * 1.05;
    w.xs[0] = cx - 2;
    w.ys[0] = cy - Math.sin(a) * 1;
    w.xs[1] = cx + Math.cos(a) * pr * 0.55;
    w.ys[1] = cy + Math.sin(a) * pr * 0.55;
    w.xs[2] = cx + 2;
    w.ys[2] = cy + 1;
    list.poly(w.xs, w.ys, 3, w.fc(claw, z));
  }
  // wax chunks flying off
  for (let i = 0; i < 6; i++) {
    const q = (ph * 1.6 + i * 0.13) % 1;
    w.P(x + 0.5 + q * (2 + i * 0.6), y + 1.6 - q * q * 5 + i * 0.3, z - 0.4);
    w.L.main.circle(w.px, w.py, Math.max(1, (0.25 - q * 0.1) * k), w.fc(packHex('#ffb21a'), z));
  }
};


function chamberProps(w: World, vs: VisibleSegment): void {
  const seg = vs.seg;
  const kind = 'chamber';
  // hanging sheets beside the racing line, alternating sides
  slots(vs, 7, (k, u, z) => {
    const p = lineAt(seg, u);
    const side = k & 1 ? 1 : -1;
    const h = hash01(k, seg.index, 41);
    const wd = 3.2 + h * 2.4;
    const x = p.x + side * (wd / 2 + 1.1 + h * 0.8);
    const ht = 6.5 + hash01(k, 2, 41) * 3.5;
    const o = w.props.push(z, drawSheet);
    const d = w.props.d;
    d[o] = x;
    d[o + 1] = 9.5;
    d[o + 2] = z;
    d[o + 3] = wd;
    d[o + 4] = ht;
    d[o + 5] = k;
  }, 6);
  // big background sheets far out to the sides
  slots(vs, 11, (k, _u, z) => {
    const side = k & 1 ? 1 : -1;
    const o = w.props.push(z + 3, drawSheet);
    const d = w.props.d;
    d[o] = side * (11 + hash01(k, 3, 7) * 6);
    d[o + 1] = 9.5;
    d[o + 2] = z + 3;
    d[o + 3] = 6 + hash01(k, 4, 7) * 3;
    d[o + 4] = 12 + hash01(k, 5, 7) * 4;
    d[o + 5] = k + 100;
  });
  // wax pillars
  slots(vs, 16, (k, u, z) => {
    const p = lineAt(seg, u);
    const side = k & 1 ? -1 : 1;
    const o = w.props.push(z, drawPillar, RP(kind, 'pillar'));
    const d = w.props.d;
    d[o] = p.x + side * (6 + hash01(k, 1, 13) * 4);
    d[o + 1] = -7;
    d[o + 2] = 9;
    d[o + 3] = z;
    d[o + 4] = 0.9 + hash01(k, 2, 13) * 0.5;
    d[o + 5] = 1;
  });
  // honey waterfalls
  for (const [fu, fx, fw] of [
    [22, -6.5, 0.9],
    [44, 7, 1.0],
    [68, -7.5, 1.1],
    [92, 6.5, 0.9],
    // the money shot: a wide honey curtain right beside the racing line, framed as you enter
    [CURTAIN_U, 99, CURTAIN_HALF],
    [130, -6, 1.0],
  ] as const) {
    const z = vs.zs + fu;
    if (z < 0.6 || z > Z_MAX - 1 || z < vs.z0 - 2 || z > vs.z1 + 2) continue;
    const o = w.props.push(z, drawFall);
    const d = w.props.d;
    d[o] = fx === 99 ? lineAt(seg, fu).x + CURTAIN_X : fx;
    d[o + 1] = z;
    d[o + 2] = fw;
    d[o + 3] = -7;
    d[o + 4] = 9;
  }
  // the bear paw smashing through
  {
    const z = vs.zs + 96;
    if (z > 0.8 && z < Z_MAX - 1 && z >= vs.z0 - 2 && z <= vs.z1 + 2) {
      const o = w.props.push(z, drawPaw);
      const d = w.props.d;
      d[o] = -9;
      d[o + 1] = 2;
      d[o + 2] = z;
    }
  }
  swarm(w, vs, 0.9, 12, -5, 7, 0.32, 3);
  // flight lanes of the hive: ribbons of workers streaming across the chamber up high
  const t = w.view.time;
  slots(vs, 9, (k, _u, z0) => {
    const dir = k & 1 ? 1 : -1;
    const yb = 4 + hash01(k, 1, 57) * 3.5;
    for (let j = 0; j < 12; j++) {
      const x = (((t * 2.6 + j * 2.2 + k * 1.3) % 26.4) - 13.2) * dir;
      const y = yb + Math.sin(x * 0.35 + k) * 0.8;
      const z = z0 + Math.sin(j * 1.7) * 1.2;
      if (z < 2) continue;
      const o = w.props.push(z, drawBeeProp, LOOK_WORKER_SIDE);
      const d = w.props.d;
      d[o] = x;
      d[o + 1] = y;
      d[o + 2] = z;
      d[o + 3] = 0.3;
      d[o + 4] = j * 0.13;
      d[o + 5] = dir < 0 ? 1 : 0;
    }
  });
}

// --- river --------------------------------------------------------------------------------------

const drawRock: PropFn = (w, d, o) => {
  const x = d[o]!;
  const z = d[o + 1]!;
  const r = d[o + 2]!;
  const t = w.view.time;
  const rk = RP('river', 'rock');
  const hn = RP('river', 'honey');
  const list = w.L.main;
  const k = w.k(z);
  // a wax mound half-sunk in honey
  w.P(x, -1.4, z);
  const cx = w.px;
  const cy = w.py;
  const rp = r * k;
  for (let i = 0; i < 9; i++) {
    const a = Math.PI + (i / 8) * Math.PI;
    w.xs[i] = cx + Math.cos(a) * (rp + 1.2);
    w.ys[i] = cy + Math.sin(a) * (rp * 0.8 + 1.2);
  }
  list.poly(w.xs, w.ys, 9, w.fc(INK, z));
  for (let i = 0; i < 9; i++) {
    const a = Math.PI + (i / 8) * Math.PI;
    w.xs[i] = cx + Math.cos(a) * rp;
    w.ys[i] = cy + Math.sin(a) * rp * 0.8;
  }
  list.poly(w.xs, w.ys, 9, w.fc(rk[1]!, z));
  list.circle(cx - rp * 0.3, cy - rp * 0.4, rp * 0.32, w.fc(rk[2]!, z));
  // splash ring and droplets
  const ph = (t * 1.4 + x) % 1;
  for (let i = 0; i < 6; i++) {
    const a = Math.PI * (0.15 + (i / 5) * 0.7);
    const q = (ph + i * 0.17) % 1;
    w.P(x + Math.cos(a) * r * (1 + q), -1.4 + Math.sin(a) * q * (1 - q) * 4 * r, z - 0.3);
    list.circle(w.px, w.py, Math.max(1, 0.12 * k), w.fc(hn[i & 1 ? 1 : 2]!, z));
  }
};

const drawDrip: PropFn = (w, d, o) => {
  const x = d[o]!;
  const z = d[o + 1]!;
  const ph = d[o + 2]!;
  const t = w.view.time;
  const hn = RP('river', 'honey');
  const list = w.L.main;
  const k = w.k(z);
  // a honey stalactite with a drop stretching and falling
  w.quad(list, x - 0.12, 5.5, z, x + 0.12, 5.5, z, x + 0.03, 4.1, z, x - 0.03, 4.1, z, w.fc(hn[0]!, z), z, true);
  const q = (t * 0.55 + ph) % 1;
  const yy = q < 0.4 ? 4.0 - q * 0.6 : 3.76 - (q - 0.4) * (q - 0.4) * 22;
  if (yy > -1.4) {
    w.P(x, yy, z);
    list.circle(w.px, w.py, Math.max(1, 0.1 * k) + 1, w.fc(INK, z));
    list.circle(w.px, w.py, Math.max(1, 0.1 * k), w.fc(hn[1]!, z));
    w.L.glow.circle(w.px, w.py, 0.4 * k, hn[1]!, BLEND_ADD, 50);
  }
};

const drawGlint: PropFn = (w, d, o) => {
  const x = d[o]!;
  const z = d[o + 1]!;
  const t = w.view.time;
  w.P(x, -1.39, z);
  const on = Math.sin(t * 6 + d[o + 2]! * 30) > 0.3;
  if (!on) return;
  const k = w.k(z);
  const l = Math.max(1, Math.round(0.14 * k));
  w.L.main.rect(Math.floor(w.px - l), Math.floor(w.py), l * 2 + 1, 1, WHITE);
  w.L.main.rect(Math.floor(w.px), Math.floor(w.py - l * 0.5), 1, Math.max(1, l), WHITE);
};

function riverProps(w: World, vs: VisibleSegment): void {
  const seg = vs.seg;
  slots(vs, 9, (k, u, z) => {
    const p = lineAt(seg, u);
    const side = k & 1 ? 1 : -1;
    const x = Math.max(-2.8, Math.min(2.8, p.x + side * (1.3 + hash01(k, 2, 5) * 0.9)));
    const o = w.props.push(z, drawRock);
    w.props.d[o] = x;
    w.props.d[o + 1] = z;
    w.props.d[o + 2] = 0.45 + hash01(k, 3, 5) * 0.35;
  });
  slots(vs, 2.3, (k, _u, z) => {
    const o = w.props.push(z, drawDrip);
    w.props.d[o] = (hash01(k, 1, 19) - 0.5) * 9;
    w.props.d[o + 1] = z;
    w.props.d[o + 2] = hash01(k, 2, 19);
  });
  slots(vs, 0.8, (k, _u, z) => {
    if (z > 26) return;
    const o = w.props.push(z, drawGlint);
    w.props.d[o] = (hash01(k, 1, 23) - 0.5) * 6.4;
    w.props.d[o + 1] = z;
    w.props.d[o + 2] = hash01(k, 3, 23);
  }, 1);
  swarm(w, vs, 3.2, 3, -0.6, 2.4, 0.3, 5, LOOK_WORKER);
  // honeycomb hanging from the roof, so the river runs through a cave of comb, not under a void
  slots(vs, 5, (k, _u, z) => {
    const o = w.props.push(z + 0.5, drawSheet);
    const d = w.props.d;
    const side = k & 1 ? 1 : -1;
    d[o] = side * (2 + hash01(k, 1, 29) * 5);
    d[o + 1] = 5.6;
    d[o + 2] = z + 0.5;
    d[o + 3] = 2.4 + hash01(k, 2, 29) * 2.2;
    d[o + 4] = 1.6 + hash01(k, 3, 29) * 1.8;
    d[o + 5] = k + 300;
  });
  // Zip's shadow and spray on the honey: he is skimming it, not floating over it
  const v = w.view;
  // (a little further ahead than Zip really is, so it sits just under him on screen)
  const zz = v.lampZ + 1.1;
  const o = w.props.push(zz + 0.02, drawSkim);
  w.props.d[o] = v.lampX;
  w.props.d[o + 1] = v.lampY;
  w.props.d[o + 2] = zz;
}

const drawSkim: PropFn = (w, d, o) => {
  const x = d[o]!;
  const y = d[o + 1]!;
  const z = d[o + 2]!;
  const hgt = y + 1.4;
  const near = Math.max(0.35, Math.min(1, 1.3 - hgt / 4));
  const k = w.k(z);
  w.P(x, -1.4, z);
  const cx = w.px;
  const cy = w.py;
  const rx = 0.42 * k * (0.7 + 0.3 * near);
  const ry = rx * 0.28;
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * TAU;
    w.xs[i] = cx + Math.cos(a) * rx;
    w.ys[i] = cy + Math.sin(a) * ry;
  }
  w.L.decal.poly(w.xs, w.ys, 10, RP('river', 'river')[0]!, RP('river', 'river')[0]!, 0, BLEND_ALPHA, Math.round(150 * near));
  // spray: droplets kicked up behind and to the sides
  const t = w.view.time;
  const g = w.L.glow;
  const white = RP('river', 'river')[3]!;
  for (let i = 0; i < 10; i++) {
    const ph = (t * 2.2 + i * 0.137) % 1;
    const side = i & 1 ? 1 : -1;
    const sx = cx + side * rx * (0.6 + ph * 1.6);
    const sy = cy - Math.sin(ph * Math.PI) * rx * 0.9 * near;
    g.circle(sx, sy, Math.max(1, rx * 0.09 * (1 - ph)), white, BLEND_ADD, Math.round(220 * near * (1 - ph)));
  }
};

// --- drop ---------------------------------------------------------------------------------------

const drawCombRing: PropFn = (w, d, o) => {
  const z = d[o]!;
  const k0 = d[o + 1]!;
  const kind = 'drop';
  const ring = RP(kind, 'ring');
  const honey = RP(kind, 'honey');
  const list = w.L.main;
  const n = 22;
  const R = 3.5;
  const cr = 0.58;
  const rot = k0 * 0.37;
  const px = cr * w.k(z);
  for (let pass = 0; pass < (px > 1.5 ? 3 : 1); pass++) {
    for (let i = 0; i < n; i++) {
      const a = rot + (i / n) * TAU;
      for (let layer = 0; layer < 2; layer++) {
        const rr = R + layer * cr * 1.5;
        const aa = a + (layer ? Math.PI / n : 0);
        const x = Math.cos(aa) * rr;
        const y = Math.sin(aa) * rr;
        if (pass === 0) w.hex(list, x, y, z, cr, INK, 1.2, false);
        else if (pass === 1) w.hex(list, x, y, z, cr, layer === 0 ? ring[2]! : ring[1]!);
        else {
          const h = hash01(i, layer, k0);
          w.hex(list, x, y, z, cr * 0.72, h < 0.5 ? honey[1]! : h < 0.7 ? honey[2]! : C(kind, 'empty'));
        }
      }
    }
  }
  w.P(0, 0, z);
  w.L.glow.circle(w.px, w.py, (R + 0.5) * w.k(z), C(kind, 'glow'), BLEND_ADD, Math.round(18 * (1 - w.fogT(z))));
};

function dropProps(w: World, vs: VisibleSegment): void {
  slots(vs, 6, (k, _u, z) => {
    const o = w.props.push(z, drawCombRing);
    w.props.d[o] = z;
    w.props.d[o + 1] = k;
  }, 2);
  // wax flakes falling with us
  const t = w.view.time;
  slots(vs, 2.5, (k, _u, z) => {
    const a = hash01(k, 1, 31) * TAU + t * 0.6;
    const r = 1.2 + hash01(k, 2, 31) * 1.8;
    const o = w.props.push(z, drawOrb);
    const d = w.props.d;
    d[o] = Math.cos(a) * r;
    d[o + 1] = Math.sin(a) * r;
    d[o + 2] = z;
    d[o + 3] = k;
  });
}

// --- nursery ------------------------------------------------------------------------------------

const drawLarva: PropFn = (w, d, o) => {
  const x = d[o]!;
  const y = d[o + 1]!;
  const z = d[o + 2]!;
  const px = 1.3 * w.k(z);
  if (px < 4) return;
  if (px <= 44) {
    w.sprite(w.L.main, larva(px, w.view.time + d[o + 3]!), x, y, z);
    return;
  }
  // close up: the same C of segments, drawn as primitives (any size, no painting)
  const list = w.L.main;
  const wig = Math.sin(w.view.time * 4 + d[o + 3]!) * 0.06;
  w.P(x, y, z);
  const cx = w.px;
  const cy = w.py;
  const R = px / 2;
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 5; i >= 0; i--) {
      const ang = -2.2 + i * 0.75 + wig;
      const sx = cx + Math.cos(ang) * 0.48 * R;
      const sy = cy + (Math.sin(ang) * 0.48 + 0.05) * R;
      const rr = (0.3 - i * 0.025) * R;
      if (pass === 0) list.circle(sx, sy, rr + 1.2, w.fc(packHex('#7a4a3a'), z));
      else {
        list.circle(sx, sy, rr, w.fc(packHex('#fff0e2'), z));
        list.circle(sx - rr * 0.25, sy - rr * 0.3, rr * 0.5, w.fc(WHITE, z));
      }
    }
  }
  const hx = cx + Math.cos(-2.2 + wig) * 0.48 * R;
  const hy = cy + (Math.sin(-2.2 + wig) * 0.48 + 0.05) * R;
  const e = Math.max(1, R * 0.05);
  list.circle(hx + R * 0.07, hy - R * 0.06, e, INK);
  list.circle(hx - R * 0.1, hy - R * 0.04, e, INK);
  list.circle(hx, hy + R * 0.1, e * 0.9, packHex('#7a1030'));
};

const drawNurse: PropFn = (w, d, o) => {
  const x = d[o]!;
  const y = d[o + 1]!;
  const z = d[o + 2]!;
  const px = 0.6 * w.k(z);
  const frame = Math.floor(w.view.time * 24 + d[o + 3]! * 4) & 3;
  if (px < 3) {
    w.bee(w.L.main, LOOK_NURSE, x, y, z, 0.6, d[o + 3]!);
    return;
  }
  w.sprite(w.L.main, bee(LOOK_NURSE, px, frame, 'smile', 0, d[o + 4]! < 0), x, y, z);
};

function nurseryProps(w: World, vs: VisibleSegment): void {
  const seg = vs.seg;
  const t = w.view.time;
  // larvae peeking out of open cells (matching giantCellWall's open cells)
  const r = 1.05;
  const dz = r * Math.sqrt(3);
  for (const side of [-1, 1]) {
    slots(vs, dz, (k, _u, z0) => {
      for (let row = 0; row < 4; row++) {
        const h = hash01(k, row, seg.index * 7 + (side + 1));
        if (h < 0.7) continue;
        const zc = z0 + (row & 1 ? dz / 2 : 0);
        const o = w.props.push(zc - 0.2, drawLarva);
        const d = w.props.d;
        d[o] = side * 3.75;
        d[o + 1] = -1.6 + row * r * 1.5;
        d[o + 2] = zc;
        d[o + 3] = h * 7;
      }
    }, 0);
  }
  // nurse bees ferrying jelly across the hall
  slots(vs, 8, (k, _u, z) => {
    const dir = k & 1 ? 1 : -1;
    const ph = hash01(k, 4, 29);
    const x = (((t * 1.6 + ph * 8) % 8) - 4) * dir;
    const o = w.props.push(z, drawNurse);
    const d = w.props.d;
    d[o] = x;
    d[o + 1] = 0.3 + hash01(k, 5, 29) * 1.6;
    d[o + 2] = z;
    d[o + 3] = ph;
    d[o + 4] = dir;
  });
  swarm(w, vs, 4, 3, -1, 2.8, 0.3, 9, LOOK_WORKER_FACE);
  // glowing royal-jelly lanterns hanging from the roof on threads
  slots(vs, 2.4, (k, _u, z) => {
    const o = w.props.push(z, drawLantern);
    const d = w.props.d;
    d[o] = (k & 1 ? 1 : -1) * (1.6 + hash01(k, 1, 61) * 1.4);
    d[o + 1] = 1.6 + hash01(k, 2, 61) * 1.0;
    d[o + 2] = z;
    d[o + 3] = k;
  });
}

const drawLantern: PropFn = (w, d, o) => {
  const x = d[o]!;
  const y = d[o + 1]!;
  const z = d[o + 2]!;
  const k = d[o + 3]!;
  const sway = Math.sin(w.view.time * 1.3 + k) * 0.08;
  w.P(x, 3.4, z);
  const tx = w.px;
  const ty = w.py;
  w.P(x + sway, y, z);
  const r = 0.26 * w.k(z);
  w.L.main.line(tx, ty, w.px, w.py - r, w.fc(C('nursery', 'ceil'), z));
  if (r < 1) {
    w.L.main.rect(w.px - 0.5, w.py - 0.5, 1, 1, w.fc(RP('nursery', 'cap')[2]!, z));
    return;
  }
  const fade = 1 - w.fogT(z);
  w.L.glow.circle(w.px, w.py, r * 3.2, C('nursery', 'glow'), BLEND_ADD, Math.round(60 * fade));
  w.L.main.circle(w.px, w.py, r + 1, w.fc(INK, z));
  w.L.main.circle(w.px, w.py, r, w.fc(RP('nursery', 'cap')[1]!, z));
  w.L.main.circle(w.px - r * 0.3, w.py - r * 0.3, r * 0.35, w.fc(RP('nursery', 'cap')[2]!, z));
};

// --- outside ------------------------------------------------------------------------------------

const drawFlower: PropFn = (w, d, o) => {
  const x = d[o]!;
  const z = d[o + 1]!;
  const ht = d[o + 2]!;
  const ci = d[o + 3]!;
  const pet = RP('outside', 'petals');
  const stem = RP('outside', 'stem');
  const k = w.k(z);
  const sz = (0.5 + ht * 0.3) * k;
  w.P(x, -3, z);
  const bx = w.px;
  const by = w.py;
  w.P(x, -3 + ht, z);
  if (sz < 2.5) {
    w.L.main.rect(Math.floor(w.px), Math.floor(w.py), 2, 2, w.fc(pet[ci % pet.length]!, z));
    return;
  }
  const sw = Math.max(1, 0.06 * k);
  w.xs[0] = bx - sw;
  w.ys[0] = by;
  w.xs[1] = bx + sw;
  w.ys[1] = by;
  w.xs[2] = w.px + sw;
  w.ys[2] = w.py;
  w.xs[3] = w.px - sw;
  w.ys[3] = w.py;
  w.L.main.poly(w.xs, w.ys, 4, w.fc(stem[0]!, z));
  // a leaf
  w.xs[0] = bx;
  w.ys[0] = (by + w.py) / 2;
  w.xs[1] = bx + sz * 0.5;
  w.ys[1] = (by + w.py) / 2 - sz * 0.3;
  w.xs[2] = bx + sz * 0.15;
  w.ys[2] = (by + w.py) / 2 + sz * 0.05;
  w.L.main.poly(w.xs, w.ys, 3, w.fc(stem[1]!, z));
  const petal = ['#ff4f8a', '#ff7a1a', '#ffd23a', '#b45cff', '#ffffff', '#ff3a3a'][ci % 6]!;
  const spr = flower(sz, petal, ci % 6 === 2 ? '#ff7a1a' : '#ffd23a');
  w.L.main.sprite(spr, Math.round(w.px - spr.w / 2), Math.round(w.py - spr.h / 2));
};

const drawSunflower: PropFn = (w, d, o) => {
  const x = d[o]!;
  const z = d[o + 1]!;
  const stem = RP('outside', 'stem');
  const list = w.L.main;
  const k = w.k(z);
  const top = 2.2;
  const g = 1.2 / k;
  w.quad(list, x - 0.35 - g, -3, z, x + 0.35 + g, -3, z, x + 0.35 + g, top, z, x - 0.35 - g, top, z, w.fc(INK, z), z, true);
  w.quad(list, x - 0.35, -3, z, x + 0.35, -3, z, x + 0.35, top, z, x - 0.35, top, z, w.fc(stem[0]!, z), z, true);
  w.quad(list, x - 0.3, -3, z, x - 0.05, -3, z, x - 0.05, top, z, x - 0.3, top, z, w.fc(stem[1]!, z), z, true);
  // two big leaves
  for (const sgn of [-1, 1]) {
    w.P(x, -1 + sgn * 0.4, z);
    const lx = w.px;
    const ly = w.py;
    w.xs[0] = lx;
    w.ys[0] = ly;
    w.xs[1] = lx + sgn * 1.6 * k;
    w.ys[1] = ly - 0.9 * k;
    w.xs[2] = lx + sgn * 2.2 * k;
    w.ys[2] = ly - 0.2 * k;
    w.xs[3] = lx + sgn * 1.0 * k;
    w.ys[3] = ly + 0.35 * k;
    list.poly(w.xs, w.ys, 4, w.fc(INK, z));
    for (let i = 0; i < 4; i++) {
      w.xs[i] = lx + (w.xs[i]! - lx) * 0.9;
      w.ys[i] = ly + (w.ys[i]! - ly) * 0.85;
    }
    list.poly(w.xs, w.ys, 4, w.fc(stem[1]!, z));
  }
  // the head: painted sprite while it fits, primitives beyond that
  const hpx = 4.6 * k;
  w.P(x, top + 1.6, z);
  const cx = w.px;
  const cy = w.py;
  if (hpx <= 90) {
    const s = sunflowerHead(hpx);
    list.sprite(s, Math.round(cx - s.w / 2), Math.round(cy - s.h / 2));
  } else {
    const R = hpx / 2;
    for (let i = 0; i < 22; i++) {
      const a = (i / 22) * TAU;
      w.xs[0] = cx + Math.cos(a - 0.12) * R * 0.45;
      w.ys[0] = cy + Math.sin(a - 0.12) * R * 0.45;
      w.xs[1] = cx + Math.cos(a) * R;
      w.ys[1] = cy + Math.sin(a) * R;
      w.xs[2] = cx + Math.cos(a + 0.12) * R * 0.45;
      w.ys[2] = cy + Math.sin(a + 0.12) * R * 0.45;
      list.poly(w.xs, w.ys, 3, i & 1 ? packHex('#ffd93a') : packHex('#ffb800'));
    }
    list.circle(cx, cy, R * 0.5 + 1, packHex('#3a1a04'));
    list.circle(cx, cy, R * 0.5, packHex('#6e3a12'));
    list.circle(cx - R * 0.12, cy - R * 0.12, R * 0.3, packHex('#8a5420'));
  }
  w.L.glow.circle(cx, cy, hpx * 0.7, packHex('#fff0a0'), BLEND_ADD, 30);
};

const drawButterfly: PropFn = (w, d, o) => {
  const x = d[o]!;
  const y = d[o + 1]!;
  const z = d[o + 2]!;
  const ph = d[o + 3]!;
  const k = w.k(z);
  const s = Math.max(1.5, 0.3 * k);
  w.P(x, y, z);
  const flap = Math.abs(Math.sin(w.view.time * 14 + ph * 20));
  const col = ['#ff5fbf', '#59c2ff', '#ffe14a', '#ff8a1a'][Math.floor(ph * 4)]!;
  const c = packHex(col);
  w.L.main.circle(w.px - s * 0.6, w.py - s * 0.2, s * (0.4 + 0.6 * flap) + 0.5, c);
  w.L.main.circle(w.px + s * 0.6, w.py - s * 0.2, s * (0.4 + 0.6 * flap) + 0.5, c);
  w.L.main.rect(Math.floor(w.px), Math.floor(w.py - s * 0.5), 1, Math.max(1, Math.round(s)), INK);
};

function outsideProps(w: World, vs: VisibleSegment): void {
  const seg = vs.seg;
  const t = w.view.time;
  // a meadow of flowers on either side of the racing line
  slots(vs, 0.55, (k, u, z) => {
    const p = lineAt(seg, u);
    for (let j = 0; j < 2; j++) {
      const h = hash01(k, j, 61);
      let x = (h - 0.5) * 34;
      if (Math.abs(x - p.x) < 1.2) x += x > p.x ? 1.6 : -1.6;
      const o = w.props.push(z + j * 0.27, drawFlower);
      const d = w.props.d;
      d[o] = x;
      d[o + 1] = z + j * 0.27;
      d[o + 2] = 0.6 + hash01(k, j, 62) * 1.4;
      d[o + 3] = Math.floor(hash01(k, j, 63) * 6);
    }
  }, 1);
  // the giant sunflower to fly around
  {
    const fu = 82;
    const z = vs.zs + fu;
    if (z > 0.6 && z < Z_MAX - 1 && z >= vs.z0 - 2 && z <= vs.z1 + 2) {
      const p = lineAt(seg, fu);
      const o = w.props.push(z, drawSunflower);
      w.props.d[o] = p.x + (p.x > 0 ? -3.6 : 3.6);
      w.props.d[o + 1] = z;
    }
  }
  slots(vs, 6, (k, _u, z) => {
    const o = w.props.push(z, drawButterfly);
    const d = w.props.d;
    const h = hash01(k, 1, 71);
    d[o] = (h - 0.5) * 14 + Math.sin(t * 0.9 + h * 9) * 1.2;
    d[o + 1] = -1.5 + hash01(k, 2, 71) * 3 + Math.sin(t * 2.1 + h * 5) * 0.4;
    d[o + 2] = z;
    d[o + 3] = h;
  });
  swarm(w, vs, 5, 6, -1, 3, 0.3, 11, LOOK_WORKER);
}

// --- breach -------------------------------------------------------------------------------------

const drawSpike: PropFn = (w, d, o) => {
  const x = d[o]!;
  const z = d[o + 1]!;
  const ht = d[o + 2]!;
  const up = d[o + 3]! > 0;
  const seed = d[o + 4]!;
  if (z < 3.5) return;
  const sh = RP('breach', 'shard');
  const list = w.L.main;
  const y0 = up ? -2.6 : 5.6;
  const dir = up ? 1 : -1;
  const wd = 1.0 + hash01(seed, 1, 3) * 1.4;
  const tipX = x + (hash01(seed, 2, 3) - 0.5) * 1.5;
  const tipY = y0 + dir * ht;
  // torn comb: a big wedge and a smaller broken one leaning off it (both convex)
  const tri = (ax: number, ay: number, bx: number, by: number, cx: number, cy: number, col: number, grow: number): void => {
    w.P(ax, ay, z);
    w.xs[0] = w.px;
    w.ys[0] = w.py;
    w.P(bx, by, z);
    w.xs[1] = w.px;
    w.ys[1] = w.py;
    w.P(cx, cy, z);
    w.xs[2] = w.px;
    w.ys[2] = w.py;
    if (grow) {
      const mx = (w.xs[0]! + w.xs[1]! + w.xs[2]!) / 3;
      const my = (w.ys[0]! + w.ys[1]! + w.ys[2]!) / 3;
      for (let i = 0; i < 3; i++) {
        const dx = w.xs[i]! - mx;
        const dy = w.ys[i]! - my;
        const l = Math.hypot(dx, dy) || 1;
        w.xs[i] = w.xs[i]! + (dx / l) * grow;
        w.ys[i] = w.ys[i]! + (dy / l) * grow;
      }
    }
    list.poly(w.xs, w.ys, 3, col);
  };
  const ink = w.fc(INK, z);
  const body = w.fc(sh[1]!, z);
  const lit = w.fc(sh[3]!, z * 0.8);
  const rim = w.fc(sh[2]!, z * 0.6);
  const sx = x - wd * 0.8;
  const sTipX = sx - wd * 0.7;
  const sTipY = y0 + dir * ht * 0.55;
  // ink outlines first
  tri(x - wd, y0, x + wd, y0, tipX, tipY, ink, 1.6);
  tri(sx - wd * 0.4, y0, sx + wd * 0.4, y0, sTipX, sTipY, ink, 1.6);
  // dark bodies, fire-lit faces on the side facing the blaze, hot rim along the lit edge
  tri(sx - wd * 0.4, y0, sx + wd * 0.4, y0, sTipX, sTipY, body, 0);
  tri(x - wd, y0, x + wd, y0, tipX, tipY, body, 0);
  tri(x + wd * 0.05, y0, x + wd, y0, tipX, tipY, lit, 0);
  tri(x + wd * 0.7, y0, x + wd, y0, tipX, tipY, rim, 0);
  // embers glowing at the base
  if (up) {
    w.P(x, y0 + 0.3, z);
    w.L.glow.circle(w.px, w.py, wd * 0.8 * w.k(z), C('breach', 'glow'), BLEND_ADD, Math.round(26 * (1 - w.fogT(z))));
  }
};

const drawDebris: PropFn = (w, d, o) => {
  const x = d[o]!;
  const y = d[o + 1]!;
  const z = d[o + 2]!;
  const seed = d[o + 3]!;
  const px = (0.3 + hash01(seed, 1, 1) * 0.3) * w.k(z);
  const t = w.view.time;
  const tone: [string, string, string] = hash01(seed, 2, 1) < 0.6 ? ['#3a0a08', '#7a2a1a', '#c4603a'] : ['#6a3a04', '#c47a10', '#ffb83a'];
  // tumbling: cycle through shard variants
  const spr = shard(px, Math.floor(t * 6 + seed) % 6, tone);
  w.sprite(w.L.main, spr, x, y, z);
};

const drawCrack: PropFn = (w, d, o) => {
  const x = d[o]!;
  const z = d[o + 1]!;
  const len = d[o + 2]!;
  const sk = d[o + 3]!;
  if (z < 0.6) return;
  // a glowing fissure in the floor: a thin lava strip, brighter in the middle
  const hw = 0.09;
  const x1 = x + sk * len;
  const z1 = z + len;
  const pts = [x - hw, z, x + hw, z, x1 + hw * 0.4, z1, x1 - hw * 0.4, z1];
  for (let i = 0; i < 4; i++) {
    w.P(pts[i * 2]!, -2.59, pts[i * 2 + 1]!);
    w.xs[i] = w.px;
    w.ys[i] = w.py;
  }
  const fl = 0.7 + 0.3 * Math.sin(w.view.time * 9 + x * 3);
  const fade = 1 - w.fogT(z);
  w.L.glow.poly(w.xs, w.ys, 4, C('breach', 'crack'), C('breach', 'crack'), 0, BLEND_ADD, Math.round(230 * fl * fade));
  w.P(x, -2.59, z);
  const ax = w.px;
  const ay = w.py;
  w.P(x1, -2.59, z1);
  w.L.glow.line(ax, ay, w.px, w.py, packHex('#fff0a0'), BLEND_ADD, Math.round(200 * fl * fade));
};

const drawEmber: PropFn = (w, d, o) => {
  w.P(d[o]!, d[o + 1]!, d[o + 2]!);
  const c = C('breach', 'ember');
  w.L.glow.circle(w.px, w.py, 2.5, c, BLEND_ADD, 140);
  w.L.main.rect(Math.floor(w.px), Math.floor(w.py), 1, 1, packHex('#fff0a0'));
};

const drawWasp: PropFn = (w, d, o) => {
  const x = d[o]!;
  const y = d[o + 1]!;
  const z = d[o + 2]!;
  const side = d[o + 3]!;
  const px = 0.75 * w.k(z);
  const frame = Math.floor(w.view.time * 30 + x) & 3;
  if (px < 3) {
    w.bee(w.L.main, LOOK_WASP, x, y, z, 0.75, 0);
    return;
  }
  w.sprite(w.L.main, side ? bee(LOOK_WASP_SIDE, px, frame, 'smile', 0, side < 0) : bee(LOOK_WASP, px, frame, 'smile', w.view.time), x, y, z);
};

function breachProps(w: World, vs: VisibleSegment): void {
  const seg = vs.seg;
  const t = w.view.time;
  slots(vs, 4, (k, u, z) => {
    const p = lineAt(seg, u);
    for (let j = 0; j < 2; j++) {
      const side = (k + j) & 1 ? 1 : -1;
      const up = hash01(k, j, 81) < 0.6;
      const o = w.props.push(z + j * 1.7, drawSpike);
      const d = w.props.d;
      d[o] = p.x + side * (2.6 + hash01(k, j, 82) * 4);
      d[o + 1] = z + j * 1.7;
      d[o + 2] = up ? 3 + hash01(k, j, 83) * 5 : 2.5 + hash01(k, j, 83) * 3.5;
      d[o + 3] = up ? 1 : 0;
      d[o + 4] = k * 2 + j;
    }
  }, 6);
  slots(vs, 3, (k, _u, z) => {
    const h = hash01(k, 1, 91);
    const fall = (t * 0.5 + h) % 1;
    if (z < 7) return; // close up a tumbling chunk just reads as a blob over the screen
    const o = w.props.push(z, drawDebris);
    const d = w.props.d;
    d[o] = (h - 0.5) * 9;
    d[o + 1] = 6 - fall * 9;
    d[o + 2] = z;
    d[o + 3] = k;
  });
  slots(vs, 0.9, (k, _u, z) => {
    const h = hash01(k, 1, 97);
    const rise = (t * 0.35 + h) % 1;
    const o = w.props.push(z, drawEmber);
    const d = w.props.d;
    d[o] = (h - 0.5) * 12 + Math.sin(t * 2 + h * 20) * 0.4;
    d[o + 1] = -2.6 + rise * 9;
    d[o + 2] = z;
  });
  // ember cracks glowing in the floor
  slots(vs, 0.9, (k, _u, z) => {
    if (z > 34) return;
    const o = w.props.push(z + 40, drawCrack);
    const d = w.props.d;
    d[o] = (hash01(k, 1, 101) - 0.5) * 16;
    d[o + 1] = z;
    d[o + 2] = 0.8 + hash01(k, 2, 101) * 1.6;
    d[o + 3] = hash01(k, 3, 101) - 0.5;
  });
  // ambient wasps patrol off to the sides; the ones that cross the line are the scripted events
  slots(vs, 11, (k, u, z) => {
    const p = lineAt(seg, u);
    const o = w.props.push(z, drawWasp);
    const d = w.props.d;
    d[o] = p.x + (k & 1 ? 3.2 : -3.2) + Math.sin(t * 2 + k) * 0.5;
    d[o + 1] = p.y + 0.8 + Math.sin(t * 3 + k) * 0.4;
    d[o + 2] = z;
    d[o + 3] = 0;
  });
}

// --- royal --------------------------------------------------------------------------------------

const drawColumn: PropFn = (w, d, o) => {
  const x = d[o]!;
  const z = d[o + 1]!;
  const col = RP('royal', 'column');
  const gold = RP('royal', 'gold');
  pillar(w, x, -1.8, 5.5, z, 0.42, col, false);
  // gold capital and base
  const list = w.L.main;
  const g = 1.2 / w.k(z);
  for (const [ya, yb] of [
    [4.9, 5.5],
    [-1.8, -1.3],
  ] as const) {
    w.quad(list, x - 0.62 - g, ya - g, z, x + 0.62 + g, ya - g, z, x + 0.62 + g, yb + g, z, x - 0.62 - g, yb + g, z, w.fc(INK, z), z, true);
    w.quad(list, x - 0.62, ya, z, x + 0.62, ya, z, x + 0.62, yb, z, x - 0.62, yb, z, w.fc(gold[1]!, z), z, true);
    w.quad(list, x - 0.62, (ya + yb) / 2, z, x + 0.62, (ya + yb) / 2, z, x + 0.62, yb, z, x - 0.62, yb, z, w.fc(gold[2]!, z), z, true);
  }
};

const drawBanner: PropFn = (w, d, o) => {
  const x = d[o]!;
  const z = d[o + 1]!;
  const b = RP('royal', 'banner');
  const list = w.L.main;
  const t = w.view.time;
  const sway = Math.sin(t * 1.5 + z) * 0.08;
  const g = 1.2 / w.k(z);
  w.quad(list, x - 0.7 - g, 4.8, z, x + 0.7 + g, 4.8, z, x + 0.7 + sway + g, 1.6 - g, z, x - 0.7 + sway - g, 1.6 - g, z, w.fc(INK, z), z, true);
  w.quad(list, x - 0.7, 4.8, z, x + 0.7, 4.8, z, x + 0.7 + sway, 1.6, z, x - 0.7 + sway, 1.6, z, w.fc(b[0]!, z), z, true);
  w.quad(list, x - 0.45, 4.8, z, x + 0.45, 4.8, z, x + 0.45 + sway, 1.75, z, x - 0.45 + sway, 1.75, z, w.fc(b[1]!, z), z, true);
  // gold crown emblem
  w.P(x + sway * 0.5, 3.3, z);
  const k = w.k(z);
  const s = 0.32 * k;
  w.xs[0] = w.px - s;
  w.ys[0] = w.py + s * 0.6;
  w.xs[1] = w.px - s;
  w.ys[1] = w.py - s * 0.5;
  w.xs[2] = w.px;
  w.ys[2] = w.py;
  w.xs[3] = w.px + s;
  w.ys[3] = w.py - s * 0.5;
  w.xs[4] = w.px + s;
  w.ys[4] = w.py + s * 0.6;
  list.poly(w.xs, w.ys, 5, w.fc(b[2]!, z));
};

const drawThrone: PropFn = (w, d, o) => {
  const x = d[o]!;
  const z = d[o + 1]!;
  const yb = d[o + 2]!;
  const gold = RP('royal', 'gold');
  const cp = RP('royal', 'carpet');
  const list = w.L.main;
  const k = w.k(z);
  const g = 1.2 / k;
  // dais steps
  w.quad(list, x - 2.2, yb - 1.8, z + 0.6, x + 2.2, yb - 1.8, z + 0.6, x + 2.2, yb - 1.2, z + 0.6, x - 2.2, yb - 1.2, z + 0.6, w.fc(gold[0]!, z), z, true);
  w.quad(list, x - 1.8, yb - 1.2, z + 0.6, x + 1.8, yb - 1.2, z + 0.6, x + 1.8, yb - 0.8, z + 0.6, x - 1.8, yb - 0.8, z + 0.6, w.fc(gold[1]!, z), z, true);
  // tall back with a hex crest
  w.quad(list, x - 1.3 - g, yb - 0.8, z + 0.5, x + 1.3 + g, yb - 0.8, z + 0.5, x + 1.0 + g, yb + 3.6 + g, z + 0.5, x - 1.0 - g, yb + 3.6 + g, z + 0.5, w.fc(INK, z), z, true);
  w.quad(list, x - 1.3, yb - 0.8, z + 0.5, x + 1.3, yb - 0.8, z + 0.5, x + 1.0, yb + 3.6, z + 0.5, x - 1.0, yb + 3.6, z + 0.5, w.fc(gold[1]!, z), z, true);
  w.quad(list, x - 0.9, yb - 0.5, z + 0.5, x + 0.9, yb - 0.5, z + 0.5, x + 0.7, yb + 3.2, z + 0.5, x - 0.7, yb + 3.2, z + 0.5, w.fc(cp[0]!, z), z, true);
  w.hex(list, x, yb + 4.0, z + 0.5, 0.75, INK, 1.2, false);
  w.hex(list, x, yb + 4.0, z + 0.5, 0.75, gold[2]!);
  w.hex(list, x, yb + 4.0, z + 0.5, 0.42, cp[1]!);
  // halo
  w.P(x, yb + 1.5, z + 0.5);
  w.L.glow.circle(w.px, w.py, 3.2 * k, packHex('#fff2c0'), BLEND_ADD, 24);
  // Queen Aura, watching you race by
  const qpx = 4.2 * k;
  const blink = Math.sin(w.view.time * 1.3) > 0.96;
  w.sprite(list, queen(Math.min(qpx, 96), blink), x, yb + 0.6, z);
};

function royalProps(w: World, vs: VisibleSegment): void {
  const seg = vs.seg;
  slots(vs, 6, (_k, _u, z) => {
    for (const side of [-1, 1]) {
      const o = w.props.push(z, drawColumn);
      w.props.d[o] = side * 3.6;
      w.props.d[o + 1] = z;
    }
    for (const side of [-1, 1]) {
      const o = w.props.push(z + 3.2, drawBanner);
      w.props.d[o] = side * 4.6;
      w.props.d[o + 1] = z + 3.2;
    }
  });
  {
    // Queen Aura's throne on a balcony over the end of the hall: the racers pass beneath her
    const tu = Math.round(vs.seg.len * 0.71);
    const z = vs.zs + tu;
    if (z > 0.6 && z < Z_MAX - 1 && z >= vs.z0 - 2 && z <= vs.z1 + 2) {
      const o = w.props.push(z, drawThrone);
      w.props.d[o] = 0;
      w.props.d[o + 1] = z;
      w.props.d[o + 2] = 2.3;
    }
  }
  // royal guards lining the carpet, and courtiers fluttering above
  slots(vs, 12, (k, _u, z) => {
    for (const side of [-1, 1]) {
      const o = w.props.push(z - 1, drawBeeProp, LOOK_WORKER_FACE);
      const d = w.props.d;
      d[o] = side * 2.5;
      d[o + 1] = -1.25;
      d[o + 2] = z - 1;
      d[o + 3] = 0.42;
      d[o + 4] = k * 0.3;
      d[o + 5] = 0;
    }
  });
  swarm(w, vs, 5, 3, 1.5, 4.5, 0.3, 13, LOOK_WORKER_SIDE);
  void seg;
}
