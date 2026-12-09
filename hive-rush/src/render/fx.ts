/**
 * Run 4 power-up visuals: item icons (HUD slot and the rivals' telegraphs), dropped pollen clouds
 * and honey traps on the track, and the race's power-up state the renderer reads.
 *
 * Kept deliberately simple and steady: flat shapes, no per-frame random noise (all wobble is a
 * smooth function of time), so nothing shimmers on a phone.
 */
import { BLEND_ADD, BLEND_ALPHA, type DisplayList } from './displaylist';
import { packHex } from './color';
import { Z_MAX } from './tunnel';
import type { VisibleSegment } from '../world/track';
import type { PropFn, World } from './world';

/** The race's power-up state, read by the renderer (the Race satisfies it). */
export interface RaceFx {
  readonly drops: readonly { kind: number; s: number; x: number; y: number; r: number; t: number; age: number }[];
  readonly rivalItem: Int32Array;
  readonly rivalTele: Float64Array;
  readonly rivalShield: Float64Array;
  readonly rivalSwarm: Float64Array;
  readonly rivalDash: Float64Array;
  readonly rivalSpin: Float64Array;
  readonly rollT: number;
  readonly rollDir: number;
  readonly spinT: number;
  readonly shieldT: number;
  readonly swarmT: number;
  readonly dashT: number;
  readonly queenT: number;
  readonly queenOn: number;
}

const INK = packHex('#24102a');
const WHITE = packHex('#ffffff');
const RED = packHex('#ff3a1a');
const ORANGE = packHex('#ff8a00');
const GOLD = packHex('#ffd23a');
const PALE = packHex('#fff2a0');
const POLLEN = packHex('#e8f070');
const POLLEN_D = packHex('#a8b820');
const CYAN = packHex('#7ff0ff');
const HONEY_D = packHex('#7a3000');
const HONEY = packHex('#c85a00');
const BLACK = packHex('#2a1a1a');
const TAU = Math.PI * 2;

const xs = new Float32Array(8);
const ys = new Float32Array(8);

/** An item's icon, `s` px across, centred on (cx, cy). Flat shapes with an ink outline. */
export function itemIcon(list: DisplayList, kind: number, cx: number, cy: number, s: number, alpha = 255): void {
  const r = s / 2;
  switch (kind) {
    case 1: {
      // Stinger Dash: a red stinger pointing up, with speed lines
      xs[0] = cx;
      ys[0] = cy - r;
      xs[1] = cx + r * 0.55;
      ys[1] = cy + r * 0.7;
      xs[2] = cx - r * 0.55;
      ys[2] = cy + r * 0.7;
      list.circle(cx, cy, r * 1.02, INK, BLEND_ALPHA, alpha);
      list.poly(xs, ys, 3, RED, ORANGE, 0.5, BLEND_ALPHA, alpha);
      list.rect(cx - r * 0.12, cy + r * 0.05, r * 0.24, r * 0.5, WHITE, BLEND_ALPHA, alpha);
      break;
    }
    case 2: {
      // Pollen Bomb: a fuzzy yellow-green ball
      list.circle(cx, cy, r, INK, BLEND_ALPHA, alpha);
      list.circle(cx, cy, r * 0.82, POLLEN_D, BLEND_ALPHA, alpha);
      list.circle(cx - r * 0.12, cy - r * 0.12, r * 0.6, POLLEN, BLEND_ALPHA, alpha);
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * TAU;
        list.rect(cx + Math.cos(a) * r * 0.45 - 1, cy + Math.sin(a) * r * 0.45 - 1, 2, 2, POLLEN_D, BLEND_ALPHA, alpha);
      }
      break;
    }
    case 3: {
      // Wax Shield: a pale hexagon with a bright rim
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * TAU + Math.PI / 6;
        xs[i] = cx + Math.cos(a) * r;
        ys[i] = cy + Math.sin(a) * r;
      }
      list.poly(xs, ys, 6, INK, INK, 0, BLEND_ALPHA, alpha);
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * TAU + Math.PI / 6;
        xs[i] = cx + Math.cos(a) * r * 0.8;
        ys[i] = cy + Math.sin(a) * r * 0.8;
      }
      list.poly(xs, ys, 6, CYAN, PALE, 0.5, BLEND_ALPHA, alpha);
      list.rect(cx - r * 0.3, cy - r * 0.35, r * 0.18, r * 0.5, WHITE, BLEND_ALPHA, alpha);
      break;
    }
    case 4: {
      // Honey Trap: a sticky amber puddle with a drip
      list.circle(cx, cy + r * 0.25, r * 0.9, INK, BLEND_ALPHA, alpha);
      list.circle(cx, cy + r * 0.25, r * 0.72, HONEY, BLEND_ALPHA, alpha);
      list.circle(cx - r * 0.2, cy + r * 0.1, r * 0.28, GOLD, BLEND_ALPHA, alpha);
      list.rect(cx - r * 0.15, cy - r, r * 0.3, r * 0.7, HONEY, BLEND_ALPHA, alpha);
      break;
    }
    case 5: {
      // Swarm: three little worker bees
      for (let i = 0; i < 3; i++) {
        const bx = cx + (i - 1) * r * 0.62;
        const by = cy + (i === 1 ? -r * 0.35 : r * 0.25);
        list.circle(bx, by, r * 0.36, INK, BLEND_ALPHA, alpha);
        list.circle(bx, by, r * 0.27, GOLD, BLEND_ALPHA, alpha);
        list.rect(bx - r * 0.27, by - 1, r * 0.54, 2, BLACK, BLEND_ALPHA, alpha);
      }
      break;
    }
    case 6: {
      // Queen's Call: a gold crown
      const w = r * 0.95;
      xs[0] = cx - w;
      ys[0] = cy + r * 0.6;
      xs[1] = cx - w;
      ys[1] = cy - r * 0.6;
      xs[2] = cx - w * 0.5;
      ys[2] = cy - r * 0.05;
      xs[3] = cx;
      ys[3] = cy - r * 0.85;
      xs[4] = cx + w * 0.5;
      ys[4] = cy - r * 0.05;
      xs[5] = cx + w;
      ys[5] = cy - r * 0.6;
      xs[6] = cx + w;
      ys[6] = cy + r * 0.6;
      list.circle(cx, cy, r * 1.05, INK, BLEND_ALPHA, alpha);
      list.poly(xs, ys, 7, GOLD, ORANGE, 0.7, BLEND_ALPHA, alpha);
      list.rect(cx - 1, cy + r * 0.1, 2, 2, RED, BLEND_ALPHA, alpha);
      break;
    }
    default:
      break;
  }
}

/** Push every live drop (pollen cloud, honey trap) that is in view into the prop queue. */
export function pushDrops(w: World, vis: VisibleSegment[], fx: RaceFx, camS: number): void {
  const P = w.props;
  for (let i = 0; i < fx.drops.length; i++) {
    const d = fx.drops[i]!;
    const z = d.s - camS;
    if (z < 0.6 || z > Z_MAX - 1) continue;
    let tag = 0;
    for (let k = vis.length - 1; k >= 0; k--)
      if (z >= vis[k]!.zs) {
        tag = k;
        break;
      }
    P.seg = tag;
    const o = P.push(z, drawDrop, d);
    P.d[o] = z;
  }
}

const drawDrop: PropFn = (w, dd, o, ref) => {
  const d = ref as RaceFx['drops'][number];
  const z = dd[o]!;
  const t = w.view.time;
  const grow = Math.min(1, d.age / 0.25);
  const fade = Math.min(1, d.t / 0.4) * (1 - w.fogT(z));
  if (fade <= 0.02) return;
  const k = w.k(z);
  w.P(d.x, d.y, z);
  const cx = w.px;
  const cy = w.py;
  const R = Math.min(90, d.r * k * grow);
  if (R < 1) return;
  const list = w.L.main;
  if (d.kind === 2) {
    // a pollen cloud: soft overlapping puffs, slowly turning
    const a = Math.round(200 * fade);
    for (let i = 0; i < 6; i++) {
      const ang = (i / 6) * TAU + t * 0.6 + d.s;
      const px = cx + Math.cos(ang) * R * 0.45;
      const py = cy + Math.sin(ang) * R * 0.32;
      list.circle(px, py, R * 0.5, POLLEN_D, BLEND_ALPHA, a);
    }
    list.circle(cx, cy, R * 0.55, POLLEN, BLEND_ALPHA, a);
    w.L.glow.circle(cx, cy, R * 0.9, POLLEN, BLEND_ADD, Math.round(40 * fade));
  } else {
    // a honey trap: a sticky amber puddle with a red warning rim
    const a = Math.round(230 * fade);
    const flash = 0.5 + 0.5 * Math.sin(t * 9);
    list.circle(cx, cy, R, INK, BLEND_ALPHA, a);
    list.circle(cx, cy, R * 0.86, HONEY_D, BLEND_ALPHA, a);
    list.circle(cx - R * 0.1, cy - R * 0.08, R * 0.62, HONEY, BLEND_ALPHA, a);
    list.circle(cx - R * 0.3, cy - R * 0.3, R * 0.16, GOLD, BLEND_ALPHA, a);
    w.L.glow.circle(cx, cy, R * 1.1, RED, BLEND_ADD, Math.round(50 * flash * fade));
  }
};

/** An item box: a glowing honey cell that turns slowly, with a bright core. */
export const drawBox: PropFn = (w, d, o) => {
  const x = d[o]!;
  const y = d[o + 1]!;
  const z = d[o + 2]!;
  const s = d[o + 3]!;
  const t = w.view.time;
  const fade = 1 - w.fogT(z);
  const k = w.k(z);
  // passing Zip it shrinks away (it is his, or it is gone): never a wall of orange at the lens
  if (z < 0.9) return;
  const R = Math.min(44, 0.36 * k) * Math.min(1, (z - 0.9) / 0.6);
  if (R < 1.5) return;
  w.P(x, y, z);
  const cx = w.px;
  const cy = w.py + Math.sin(t * 3 + s) * R * 0.08;
  const rot = t * 1.2 + s;
  const list = w.L.main;
  w.L.glow.circle(cx, cy, R * 1.5, GOLD, BLEND_ADD, Math.round(70 * fade * (0.75 + 0.25 * Math.sin(t * 5 + s))));
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * TAU + rot;
    xs[i] = cx + Math.cos(a) * R;
    ys[i] = cy + Math.sin(a) * R;
  }
  list.poly(xs, ys, 6, w.fc(INK, z), w.fc(INK, z), 0);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * TAU + rot;
    xs[i] = cx + Math.cos(a) * R * 0.82;
    ys[i] = cy + Math.sin(a) * R * 0.82;
  }
  list.poly(xs, ys, 6, w.fc(ORANGE, z), w.fc(GOLD, z), 0.6);
  // a bright "?" core
  const q = Math.max(1, Math.round(R * 0.16));
  list.rect(cx - q * 1.5, cy - q * 2.5, q * 3, q, WHITE);
  list.rect(cx + q * 0.5, cy - q * 2, q, q * 1.5, WHITE);
  list.rect(cx - q * 0.5, cy - q * 0.5, q * 1.5, q, WHITE);
  list.rect(cx - q * 0.5, cy + q * 1.2, q, q, WHITE);
};

/** A wall-ride strip: a bright streak along the wall pointing down the track. */
export const drawStrip: PropFn = (w, d, o) => {
  const x = d[o]!;
  const y = d[o + 1]!;
  const z = d[o + 2]!;
  const t = w.view.time;
  const fade = 1 - w.fogT(z);
  if (z < 0.8) return;
  w.P(x, y, z);
  const x0 = w.px;
  const y0 = w.py;
  w.P(x, y, z + 1.2);
  const x1 = w.px;
  const y1 = w.py;
  const wd = Math.max(1, Math.min(10, 0.16 * w.k(z)));
  const pulse = 0.6 + 0.4 * Math.sin(t * 10 - z * 0.8);
  w.bandTo(w.L.main, x0, y0, x1, y1, wd * 1.6, w.fc(INK, z), BLEND_ALPHA, 255);
  w.bandTo(w.L.main, x0, y0, x1, y1, wd, w.fc(CYAN, z), BLEND_ALPHA, 255);
  w.bandTo(w.L.glow, x0, y0, x1, y1, wd * 2.2, CYAN, BLEND_ADD, Math.round(90 * pulse * fade));
};
