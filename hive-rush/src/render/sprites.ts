/**
 * Character and prop sprites, painted per pixel at the exact size they appear on screen (size
 * buckets, cached), then given a clean 1 px outline. Painting at native size instead of scaling
 * one bitmap keeps every bee chunky and readable from 4 px to 60 px: real pixel art at any depth.
 *
 * A painter returns, for a point (u, v) in a unit box (u right, v down, both about -1..1), a part
 * id (0 = empty; higher ids are in front) and a colour. The outline pass then darkens the edge of
 * each part that sits in front of another part (inner lines) and grows a dark rim around the
 * silhouette.
 */
import { packHex, lerpPacked } from './color';
import type { Sprite } from './displaylist';

export type Painter = (u: number, v: number, out: { part: number; col: number }) => void;

const cache = new Map<string, Sprite>();
/** cached widths per sprite family, for the over-budget fallback */
const family = new Map<string, number[]>();
let painted = 0;
let spentMs = 0;
let budgetMs = Infinity;
export const spriteStats = {
  get cached(): number {
    return cache.size;
  },
  get painted(): number {
    return painted;
  },
};

/**
 * Painting a new size costs ~0.05-1 ms. In the live game each frame gets a small painting budget;
 * past it, a sprite that is not cached yet borrows the nearest cached size for a frame or two.
 * Offline renders and captures keep the default (unlimited) so they stay deterministic.
 */
export function beginSpriteFrame(ms: number): void {
  spentMs = 0;
  budgetMs = ms;
}

const warmQueue: (() => void)[] = [];
/** Queue sprites to pre-paint in spare frame time (see pumpWarm). */
export function queueWarm(job: () => void): void {
  warmQueue.push(job);
}
/** Paint queued warm-up sprites for up to `ms` milliseconds. Returns how many are left. */
export function pumpWarm(ms: number): number {
  const t0 = performance.now();
  const saved = budgetMs;
  budgetMs = Infinity;
  while (warmQueue.length && performance.now() - t0 < ms) warmQueue.shift()!();
  budgetMs = saved;
  return warmQueue.length;
}

/** Size buckets: exact below 24 px, ~6% steps to 64 px, ~12% steps above (big props). */
export function bucket(px: number): number {
  if (px < 24) return Math.max(3, Math.round(px));
  if (px < 64) return Math.round(24 * Math.pow(1.06, Math.round(Math.log(px / 24) / Math.log(1.06))));
  return Math.round(64 * Math.pow(1.12, Math.round(Math.log(px / 64) / Math.log(1.12))));
}

export interface PaintOpts {
  /** outline colour for the silhouette */
  ink: number;
  /** inner-line strength (0 = no inner lines); inner lines are the part colour darkened */
  inner?: number;
  /** aspect: height / width */
  aspect?: number;
}

/** Paint (cached) sprite `key` at width w. */
/** the last paint() handed back a nearby size instead of the one asked for */
let lastBorrowed = false;
export function paint(key: string, w: number, painter: Painter, o: PaintOpts): Sprite {
  const k = `${key}|${w}`;
  lastBorrowed = false;
  let s = cache.get(k);
  if (s) return s;
  const fam = family.get(key);
  // over budget, or a big paint when something has already been painted this frame: borrow
  if ((spentMs > budgetMs || (w > 48 && spentMs > 0 && budgetMs !== Infinity)) && fam && fam.length) {
    let best = fam[0]!;
    for (const f of fam) if (Math.abs(f - w) < Math.abs(best - w)) best = f;
    lastBorrowed = true;
    return cache.get(`${key}|${best}`)!;
  }
  const t0 = performance.now();
  painted++;
  const aspect = o.aspect ?? 1;
  const iw = w;
  const ih = Math.max(2, Math.round(w * aspect));
  const W = iw + 2;
  const H = ih + 2;
  const part = new Uint8Array(W * H);
  const col = new Uint32Array(W * H);
  const out = { part: 0, col: 0 };
  const half = iw / 2;
  for (let y = 0; y < ih; y++) {
    for (let x = 0; x < iw; x++) {
      const u = (x + 0.5 - half) / half;
      const v = (y + 0.5 - ih / 2) / half;
      out.part = 0;
      painter(u, v, out);
      if (out.part > 0) {
        const i = (y + 1) * W + x + 1;
        part[i] = out.part;
        col[i] = out.col;
      }
    }
  }
  const data = new Uint32Array(W * H);
  const inner = o.inner ?? 0.45;
  const small = iw < 9;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      const p = part[i]!;
      const l = x > 0 ? part[i - 1]! : 0;
      const r = x < W - 1 ? part[i + 1]! : 0;
      const u = y > 0 ? part[i - W]! : 0;
      const d = y < H - 1 ? part[i + W]! : 0;
      if (p === 0) {
        if (l || r || u || d) data[i] = o.ink;
        continue;
      }
      if (!small && inner > 0) {
        // the front part's edge against a part behind it gets a darker line
        const behind = (l && l < p) || (r && r < p) || (u && u < p) || (d && d < p);
        if (behind) {
          data[i] = lerpPacked(col[i]!, o.ink, inner);
          continue;
        }
      }
      data[i] = col[i]!;
    }
  }
  s = { data, w: W, h: H };
  cache.set(k, s);
  if (fam) fam.push(w);
  else family.set(key, [w]);
  spentMs += performance.now() - t0;
  return s;
}

// ---------------------------------------------------------------------------------------------
// shapes

const sq = (x: number): number => x * x;
/** inside ellipse? returns normalised radius^2 */
const ell = (u: number, v: number, cx: number, cy: number, rx: number, ry: number): number => sq((u - cx) / rx) + sq((v - cy) / ry);
/** 3-tone shading from a pseudo-normal (nx, ny) and a light from the upper left */
function shade3(nx: number, ny: number, dark: number, mid: number, light: number, hi?: number): number {
  const d = -nx * 0.6 - ny * 0.8;
  if (hi !== undefined && d > 0.62) return hi;
  return d > 0.15 ? light : d > -0.45 ? mid : dark;
}
/** distance from point to segment */
function segDist(u: number, v: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const t = Math.max(0, Math.min(1, ((u - ax) * dx + (v - ay) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(u - ax - dx * t, v - ay - dy * t);
}

// ---------------------------------------------------------------------------------------------
// bees

export interface BeeLook {
  body: [string, string, string, string];
  stripe: string;
  scarf?: [string, string];
  /** 'face': head turned to the camera; 'back': flying away; 'side': crossing left-to-right */
  view: 'face' | 'back' | 'side';
  /** wasp: pointed, slim waist, angry brows */
  wasp?: boolean;
  /** carrying a blob of royal jelly */
  carry?: string;
  helmet?: string;
  // --- skins (src/skins): all optional, the defaults are Zip's original look ---
  /** cache key for a skin look */
  id?: string;
  /** pupil colour */
  eyes?: string;
  /** emissive colour (neon stripes, magma cracks) */
  glow?: string;
  pattern?: 'stripes' | 'fuzzy' | 'gloss' | 'neon' | 'cracks';
  /** stripe width as a fraction of each band */
  stripeW?: number;
  accessory?: 'scarf' | 'goggles' | 'visor' | 'crown' | 'horns' | 'none';
  accent?: [string, string];
  wing?: [string, string, string];
  wingStyle?: 'round' | 'long' | 'swept' | 'quad' | 'crystal' | 'ember';
}

export type Expr = 'smile' | 'grin' | 'wide' | 'joy';

const WING_A = packHex('#e8fbff');
const WING_B = packHex('#a9e4ff');
const WING_HI = packHex('#ffffff');
const EYE_W = packHex('#ffffff');
const EYE_D = packHex('#1b0d24');
const MOUTH = packHex('#7a1030');
const TONGUE = packHex('#ff6e8a');
const BLUSH = packHex('#ff8aa0');

interface BeeColors {
  body: number[];
  stripe: number;
  scarf: number[];
  carry: number;
  helmet: number;
  pupil: number;
  glow: number;
  accent: number[];
  wing: number[];
}
const colorCache = new Map<BeeLook, BeeColors>();
function colorsOf(l: BeeLook): BeeColors {
  let c = colorCache.get(l);
  if (!c) {
    c = {
      body: l.body.map(packHex),
      stripe: packHex(l.stripe),
      scarf: (l.scarf ?? ['#ff3355', '#b0103a']).map(packHex),
      carry: packHex(l.carry ?? '#fff6c0'),
      helmet: packHex(l.helmet ?? '#ff3355'),
      pupil: l.eyes ? packHex(l.eyes) : l.wasp ? packHex('#ff2a1a') : EYE_D,
      glow: packHex(l.glow ?? l.stripe),
      accent: (l.accent ?? ['#ff3355', '#b0103a']).map(packHex),
      wing: l.wing ? l.wing.map(packHex) : [WING_A, WING_B, WING_HI],
    };
    colorCache.set(l, c);
  }
  return c;
}

/**
 * A bee. frame: wing phase 0..3. expr: face expression (face view only). bank: -1..1 lean.
 */
export function beePainter(look: BeeLook, frame: number, expr: Expr, t: number, mirror = false): Painter {
  const C = colorsOf(look);
  const flap = [0.95, 0.45, -0.15, 0.45][frame & 3]!;
  const side = look.view === 'side';
  const wasp = !!look.wasp;
  return (u0, v, o) => {
    const u = mirror ? -u0 : u0;
    if (side) {
      sideBee(u, v, o, C, flap, wasp, look);
      return;
    }
    const face = look.view === 'face';
    // --- head ----------------------------------------------------------------------------
    const hx = 0;
    const hy = face && !wasp ? -0.36 : -0.42;
    const hr = wasp ? 0.3 : face ? 0.45 : 0.38;
    const eh = ell(u, v, hx, hy, hr, hr * 0.94);
    const acc = look.accessory;
    if (acc === 'crown' && v < hy - hr * 0.55 && v > hy - hr - 0.3 && Math.abs(u) < hr * 0.78) {
      // a gold crown with three points and a gem
      const base = hy - hr * 0.62;
      const top = hy - hr - 0.26 + (1 - Math.abs(Math.cos((u / (hr * 0.78)) * Math.PI * 1.5))) * 0.16;
      if (v > top && v < base) {
        o.part = 8;
        o.col = v > base - 0.07 ? C.accent[1]! : u < -hr * 0.2 ? lerpPacked(C.accent[0]!, WING_HI, 0.35) : C.accent[0]!;
        if (ell(u, v, 0, base - 0.12, 0.06, 0.055) < 1) o.col = packHex('#ff2a6a');
        return;
      }
    }
    if (acc === 'horns') {
      for (const sgn of [-1, 1]) {
        const bx = sgn * hr * 0.55;
        const by = hy - hr * 0.72;
        const tx = sgn * hr * 1.02;
        const ty = hy - hr - 0.3;
        const d = segDist(u, v, bx, by, tx, ty);
        const along = Math.max(0, Math.min(1, ((u - bx) * (tx - bx) + (v - by) * (ty - by)) / ((tx - bx) ** 2 + (ty - by) ** 2)));
        if (d < 0.1 * (1 - along * 0.8)) {
          o.part = 7;
          o.col = along > 0.7 ? C.glow : along > 0.35 ? C.accent[1]! : C.body[1]!;
          return;
        }
      }
    }
    // antennae
    const bob = Math.sin(t * 9) * 0.04;
    for (const sgn of [-1, 1]) {
      if (acc === 'horns') break;
      const tx = sgn * (wasp ? 0.34 : 0.3);
      const ty = -0.98 + bob * sgn;
      if (segDist(u, v, sgn * 0.1, hy - hr * 0.8, tx, ty) < 0.045 || ell(u, v, tx, ty, 0.085, 0.085) < 1) {
        o.part = 7;
        o.col = ell(u, v, tx - 0.03, ty - 0.03, 0.04, 0.04) < 1 && !wasp ? C.body[2]! : C.stripe;
        return;
      }
    }
    if (eh < 1) {
      o.part = 6;
      const nx = (u - hx) / hr;
      const ny = (v - hy) / hr;
      o.col = shade3(nx, ny, C.body[0]!, C.body[1]!, C.body[2]!, C.body[3]);
      // bumblebee: a dark fuzzy head
      if (look.pattern === 'fuzzy') o.col = shade3(nx, ny, C.stripe, lerpPacked(C.stripe, C.body[0]!, 0.35), lerpPacked(C.stripe, C.body[1]!, 0.45));
      if (look.helmet && v < hy - 0.02 && !face) {
        o.col = shade3(nx, ny, lerpPacked(C.helmet, EYE_D, 0.45), C.helmet, lerpPacked(C.helmet, WING_HI, 0.35));
      }
      if (face) faceAt(u - hx, v - hy, hr, expr, wasp, o, C);
      if (acc === 'goggles') {
        // goggles pushed up on the forehead (face) or the strap round the back
        const gy = hy - hr * 0.5;
        if (Math.abs(v - gy) < hr * 0.09) o.col = lerpPacked(C.accent[1]!, EYE_D, 0.3);
        if (face) {
          for (const sgn of [-1, 1]) {
            const e = ell(u, v, hx + sgn * hr * 0.4, gy, hr * 0.24, hr * 0.2);
            if (e < 1) o.col = e > 0.55 ? C.accent[0]! : ell(u, v, hx + sgn * hr * 0.4 - hr * 0.07, gy - hr * 0.06, hr * 0.08, hr * 0.06) < 1 ? WING_HI : lerpPacked(C.accent[0]!, packHex('#3a8aff'), 0.6);
          }
        }
      } else if (acc === 'visor') {
        // a wraparound visor over the eyes, with a glowing slit
        const vy = hy - hr * 0.12;
        if (Math.abs(v - vy) < hr * 0.24 && Math.abs(u - hx) < hr * 0.95) {
          o.col = lerpPacked(C.accent[0]!, EYE_D, 0.25);
          if (Math.abs(v - (vy - hr * 0.02)) < hr * 0.06 && Math.abs(u - hx) < hr * 0.75) o.col = C.pupil === EYE_D ? packHex('#ff3a1a') : C.pupil;
          if (v < vy - hr * 0.16) o.col = lerpPacked(C.accent[0]!, WING_HI, 0.4);
        }
      }
      if (!face && look.view === 'back') {
        // compound eyes bulging at both sides of the head
        if (ell(u, v, hx - hr * 0.86, hy + 0.02, 0.12, 0.17) < 1 || ell(u, v, hx + hr * 0.86, hy + 0.02, 0.12, 0.17) < 1) o.col = EYE_D;
      }
      return;
    }
    // --- scarf / collar -----------------------------------------------------------------
    if (look.scarf) {
      const sy = -0.12;
      if (Math.abs(u) < 0.36 && Math.abs(v - sy) < 0.075) {
        o.part = 5;
        o.col = v < sy - 0.01 ? C.scarf[0]! : C.scarf[1]!;
        return;
      }
      // two tails fluttering out to the side
      const wav = Math.sin(t * 14 + u * 6) * 0.05;
      const tl = u - 0.3;
      if (tl > 0 && tl < 0.5 && Math.abs(v - (sy + 0.02 + tl * 0.35 + wav)) < 0.06 - tl * 0.06) {
        o.part = 5;
        o.col = C.scarf[tl < 0.2 ? 0 : 1]!;
        return;
      }
    }
    // --- abdomen --------------------------------------------------------------------------
    const ay = wasp ? 0.42 : face ? 0.42 : 0.3;
    const arx = wasp ? 0.36 : face ? 0.5 : 0.54;
    const ary = wasp ? 0.5 : face ? 0.46 : 0.56;
    const ea = ell(u, v, 0, ay, arx, ary * (v > ay ? 1 : 0.92));
    // stinger
    if (u * u * 40 < (ay + ary + 0.14 - v) * (v > ay + ary - 0.05 ? 1 : 0) && v < ay + ary + 0.14) {
      o.part = 3;
      o.col = C.stripe;
      return;
    }
    if (ea < 1) {
      o.part = 4;
      const nx = u / arx;
      const ny = (v - ay) / ary;
      const pat = look.pattern ?? 'stripes';
      const band = (v - ay + 0.6) / (wasp ? 0.22 : 0.27);
      const sw = look.stripeW ?? (wasp ? 0.5 : 0.42);
      const fr = band - Math.floor(band);
      const stripe = v > ay - ary * 0.55 && fr < sw;
      if (stripe && (pat === 'neon' || pat === 'cracks')) {
        // emissive: a hot core line, glow colour around it
        o.col = Math.abs(fr - sw / 2) < sw * 0.22 ? lerpPacked(C.glow, WING_HI, 0.55) : C.glow;
      } else if (stripe) o.col = shade3(nx, ny, lerpPacked(C.stripe, EYE_D, 0.4), C.stripe, lerpPacked(C.stripe, WING_HI, 0.18));
      else o.col = shade3(nx, ny, C.body[0]!, C.body[1]!, C.body[2]!, C.body[3]);
      if (pat === 'cracks' && !stripe) {
        const c = Math.abs(Math.sin(u * 11 + Math.sin(v * 9) * 1.8) * Math.sin(v * 10 - u * 4));
        if (c < 0.1) o.col = C.glow;
        else if (c < 0.17) o.col = lerpPacked(C.glow, C.body[1]!, 0.6);
      }
      if (pat === 'gloss') {
        // a hard specular streak and a rim light: polished shell
        if (ell(u, v, -arx * 0.3, ay - ary * 0.35, arx * 0.42, ary * 0.14) < 1) o.col = C.body[3]!;
        else if (ea > 0.78 && nx > 0.2) o.col = C.body[2]!;
      } else if (pat === 'fuzzy') {
        // an orange tail, and a fuzzy rim: speckled lighter hairs round the edge
        if (ny > 0.5) o.col = shade3(nx, ny, C.accent[1]!, C.accent[0]!, lerpPacked(C.accent[0]!, WING_HI, 0.35));
        if (ea > 0.72 && ((Math.floor(u * 40) * 7 + Math.floor(v * 40) * 13) & 3) === 0) o.col = stripe ? C.stripe : C.body[3]!;
      } else if (!stripe && ell(u, v, -arx * 0.42, ay - ary * 0.5, 0.11, 0.07) < 1) o.col = C.body[3]!;
      return;
    }
    // thorax (under the head, fuzzy)
    if (ell(u, v, 0, -0.1, 0.4, 0.28) < 1) {
      o.part = 3;
      o.col = shade3(u / 0.4, (v + 0.1) / 0.28, C.body[0]!, C.body[1]!, C.body[1]!);
      return;
    }
    // carried jelly blob
    if (look.carry && ell(u, v, 0, 0.98, 0.28, 0.2) < 1) {
      o.part = 2;
      o.col = ell(u, v, -0.08, 0.93, 0.08, 0.06) < 1 ? WING_HI : C.carry;
      return;
    }
    // --- wings (behind everything) --------------------------------------------------------
    for (const sgn of [-1, 1]) {
      const wx = sgn * 0.58;
      const wy = -0.28 - flap * 0.3;
      const a = sgn * (0.5 + flap * 0.55);
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const du = u - wx;
      const dv = v - wy;
      const ru = du * ca + dv * sa;
      const rv = -du * sa + dv * ca;
      const ws = look.wingStyle ?? 'round';
      const wl = (wasp ? 0.42 : 0.5) * (ws === 'long' ? 1.22 : ws === 'swept' ? 1.12 : 1);
      let ww = (wasp ? 0.17 : 0.24) * (0.75 + 0.25 * Math.abs(flap)) * (ws === 'long' ? 0.72 : 1);
      // swept wings taper to a point at the tip
      if (ws === 'swept') ww *= Math.max(0.15, 1 - Math.max(0, ru * sgn) / wl);
      const e = sq(ru / wl) + sq(rv / ww);
      const W0 = C.wing[0]!;
      const W1 = C.wing[1]!;
      const W2 = C.wing[2]!;
      if (e < 1) {
        o.part = 1;
        if (ws === 'crystal') {
          // faceted: alternating planes, bright edges
          const f = (Math.floor(ru * 9 + rv * 5) + Math.floor(rv * 9 - ru * 3)) & 1;
          o.col = e > 0.7 ? W2 : f ? W0 : lerpPacked(W0, W1, 0.55);
        } else if (ws === 'ember') {
          // hot at the root, flame-coloured at the tip
          const k = Math.min(1, Math.abs(ru) / wl + e * 0.3);
          o.col = k < 0.35 ? W2 : k < 0.7 ? W0 : W1;
        } else {
          o.col = e > 0.62 ? W1 : rv < -ww * 0.35 ? W2 : W0;
          if (Math.abs(rv + ww * 0.1) < 0.02 && Math.abs(ru) < wl * 0.7) o.col = W1;
        }
        return;
      }
      if (ws === 'quad') {
        // a second, smaller pair below: royal, ornate
        const a2 = a * 0.55 + sgn * 0.5;
        const c2 = Math.cos(a2);
        const s2 = Math.sin(a2);
        const du2 = u - sgn * 0.5;
        const dv2 = v - (wy + 0.3);
        const r2u = du2 * c2 + dv2 * s2;
        const r2v = -du2 * s2 + dv2 * c2;
        const e2 = sq(r2u / (wl * 0.7)) + sq(r2v / (ww * 0.7));
        if (e2 < 1) {
          o.part = 1;
          o.col = e2 > 0.6 ? W1 : W0;
          return;
        }
      }
    }
  };
}

function faceAt(du: number, dv: number, hr: number, expr: Expr, wasp: boolean, o: { col: number }, C: BeeColors): void {
  const ex = hr * 0.42;
  const ey = -hr * 0.12;
  for (const sgn of [-1, 1]) {
    const cx = sgn * ex;
    if (expr === 'joy' || expr === 'grin') {
      // happy closed eyes: an upside-down U
      const r = Math.hypot(du - cx, dv - ey - hr * 0.08);
      if (Math.abs(r - hr * 0.2) < hr * 0.07 && dv < ey + hr * 0.08) {
        o.col = EYE_D;
        return;
      }
      continue;
    }
    const rx = hr * (expr === 'wide' ? 0.27 : 0.22);
    const ry = hr * (expr === 'wide' ? 0.33 : 0.3);
    const e = ell(du, dv, cx, ey, rx, ry);
    if (e < 1) {
      // big glossy eye: white ring, dark iris, two highlights
      const pupil = ell(du, dv, cx + sgn * rx * 0.08, ey + ry * 0.12, rx * (expr === 'wide' ? 0.55 : 0.78), ry * (expr === 'wide' ? 0.55 : 0.8)) < 1;
      o.col = wasp ? (pupil ? C.pupil : EYE_D) : pupil ? C.pupil : EYE_W;
      if (ell(du, dv, cx - rx * 0.28, ey - ry * 0.3, rx * 0.3, ry * 0.26) < 1) o.col = EYE_W;
      return;
    }
    if (wasp) {
      // angry brow
      const by = ey - ry - hr * 0.08 + (du - cx) * sgn * 0.5;
      if (Math.abs(dv - by) < hr * 0.07 && Math.abs(du - cx) < rx * 1.2) {
        o.col = EYE_D;
        return;
      }
    }
  }
  // blush
  if (!wasp && (ell(du, dv, -hr * 0.66, hr * 0.22, hr * 0.15, hr * 0.09) < 1 || ell(du, dv, hr * 0.66, hr * 0.22, hr * 0.15, hr * 0.09) < 1)) {
    o.col = BLUSH;
    return;
  }
  // mouth
  const my = hr * 0.34;
  if (expr === 'grin' || expr === 'joy') {
    // big open D-shaped smile
    if (dv > my - hr * 0.08 && ell(du, dv, 0, my - hr * 0.08, hr * 0.36, hr * 0.32) < 1) {
      o.col = dv > my + hr * 0.1 ? TONGUE : MOUTH;
      if (dv < my - hr * 0.02) o.col = EYE_W;
    }
  } else if (expr === 'wide') {
    if (ell(du, dv, 0, my + hr * 0.04, hr * 0.12, hr * 0.15) < 1) o.col = MOUTH;
  } else {
    const r = Math.hypot(du, dv - my + hr * 0.18);
    if (Math.abs(r - hr * 0.26) < hr * 0.06 && dv > my - hr * 0.1) o.col = wasp ? EYE_D : MOUTH;
  }
}

function sideBee(u: number, v: number, o: { part: number; col: number }, C: BeeColors, flap: number, wasp: boolean, look: BeeLook): void {
  // profile facing +u
  const acc = look.accessory;
  if (acc === 'crown' && v < -0.28 && v > -0.62 && Math.abs(u - 0.52) < 0.2) {
    const top = -0.6 + (1 - Math.abs(Math.cos(((u - 0.52) / 0.2) * Math.PI * 1.5))) * 0.14;
    if (v > top) {
      o.part = 8;
      o.col = v > -0.34 ? C.accent[1]! : C.accent[0]!;
      return;
    }
  }
  if (acc === 'horns' && segDist(u, v, 0.48, -0.28, 0.62, -0.62) < 0.07) {
    o.part = 8;
    o.col = v < -0.5 ? C.glow : C.accent[1]!;
    return;
  }
  if (ell(u, v, 0.55, -0.05, 0.28, 0.27) < 1) {
    o.part = 5;
    o.col = shade3((u - 0.55) / 0.28, (v + 0.05) / 0.27, C.body[0]!, C.body[1]!, C.body[2]!);
    if (ell(u, v, 0.66, -0.1, 0.1, 0.13) < 1) o.col = look.eyes ? C.pupil : wasp ? packHex('#ff2a1a') : EYE_D;
    if (!wasp && ell(u, v, 0.64, -0.14, 0.04, 0.05) < 1) o.col = EYE_W;
    if (acc === 'visor' && Math.abs(v + 0.1) < 0.09 && u > 0.5) o.col = Math.abs(v + 0.1) < 0.03 ? (C.pupil === EYE_D ? packHex('#ff3a1a') : C.pupil) : lerpPacked(C.accent[0]!, EYE_D, 0.25);
    if (acc === 'goggles' && Math.abs(v + 0.2) < 0.05) o.col = lerpPacked(C.accent[1]!, EYE_D, 0.3);
    if (acc === 'goggles' && ell(u, v, 0.68, -0.2, 0.09, 0.08) < 1) o.col = C.accent[0]!;
    if (look.pattern === 'fuzzy') o.col = lerpPacked(o.col, C.stripe, o.col === EYE_W || o.col === C.pupil ? 0 : 0.7);
    return;
  }
  if (segDist(u, v, 0.62, -0.28, 0.85, -0.62) < 0.05) {
    o.part = 6;
    o.col = C.stripe;
    return;
  }
  if (look.carry && ell(u, v, 0.55, 0.4, 0.2, 0.17) < 1) {
    o.part = 6;
    o.col = ell(u, v, 0.5, 0.35, 0.06, 0.05) < 1 ? WING_HI : C.carry;
    return;
  }
  const ea = ell(u, v, -0.2, 0.08, wasp ? 0.48 : 0.6, wasp ? 0.3 : 0.4);
  if (ea < 1) {
    o.part = 3;
    const band = (u + 0.9) / (wasp ? 0.2 : 0.26);
    const stripe = u < 0.15 && band - Math.floor(band) < 0.45;
    o.col = stripe ? C.stripe : shade3((u + 0.2) / 0.6, (v - 0.08) / 0.4, C.body[0]!, C.body[1]!, C.body[2]!, C.body[3]);
    return;
  }
  if (u < -0.75 && u > -0.98 && Math.abs(v - 0.12) < (u + 0.98) * 0.25) {
    o.part = 3;
    o.col = C.stripe;
    return;
  }
  const wy = -0.42 - flap * 0.2;
  if (ell(u, v, -0.05, wy, 0.42, 0.24 * (0.6 + Math.abs(flap) * 0.4)) < 1) {
    o.part = 1;
    o.col = v < wy - 0.08 ? C.wing[2]! : C.wing[0]!;
  }
}

// ---------------------------------------------------------------------------------------------
// looks

export const LOOK_ZIP: BeeLook = {
  body: ['#d97a00', '#ffb300', '#ffd84a', '#fff4a8'],
  stripe: '#2b1638',
  scarf: ['#ff3d6e', '#c4124a'],
  view: 'face',
};
/**
 * The rival roster (Run 2): VEX the aggressive hornet, TANK the huge bumblebee, JINX the trickster,
 * RONIN the clean racer, GLITCH the cyber wasp. Order matches sim/rivals.ts.
 */
export const RIVAL_LOOKS: BeeLook[] = [
  { body: ['#5a0a0a', '#c01818', '#ff5a2a', '#ffc08a'], stripe: '#0a0000', view: 'back', wasp: true, helmet: '#1a1a1a', scarf: ['#1a1a1a', '#000000'] },
  { body: ['#5a3a00', '#d8a000', '#ffd24a', '#fff2b0'], stripe: '#140a00', view: 'back', helmet: '#7a4a1a', scarf: ['#ff4a4a', '#b81a1a'] },
  { body: ['#4a0a6a', '#a030e0', '#de88ff', '#f8e8ff'], stripe: '#0a2a14', view: 'back', helmet: '#5cff7a', scarf: ['#5cff7a', '#1a9a3a'] },
  { body: ['#7a8aa0', '#e8ecf4', '#ffffff', '#ffffff'], stripe: '#101830', view: 'back', helmet: '#101830', scarf: ['#e02030', '#901018'] },
  { body: ['#003a4a', '#00c0d8', '#7affff', '#e0ffff'], stripe: '#2a0030', view: 'back', wasp: true, helmet: '#ff2ad0', scarf: ['#ff2ad0', '#8a0a7a'] },
];
export const RIVAL_TRAILS = ['#ff3a2a', '#ffc21a', '#c060ff', '#e8f0ff', '#20f0ff'];
/** TANK is huge */
export const RIVAL_SCALE = [1, 1.45, 0.95, 1, 1];
const BASE_LOOKS = RIVAL_LOOKS.slice();
const BASE_TRAILS = RIVAL_TRAILS.slice();
const BASE_SCALE = RIVAL_SCALE.slice();
const BASE_NAMES = ['VEX', 'TANK', 'JINX', 'RONIN', 'GLITCH'];
/** the royal newcomers: WRAITH (a shadow), NOVA (a blazing comet), AURA (the Queen's champion) */
const EXTRA_LOOKS: Record<string, [BeeLook, string, number]> = {
  WRAITH: [{ body: ['#141838', '#3a46a8', '#7a8aff', '#d8deff'], stripe: '#05060f', view: 'back', helmet: '#05060f', scarf: ['#7a8aff', '#2a3480'], wingStyle: 'swept' }, '#5a6aff', 1],
  NOVA: [{ body: ['#7a2400', '#ff7a1a', '#ffc04a', '#fff4c0'], stripe: '#2a0800', view: 'back', helmet: '#ffffff', scarf: ['#ffe04a', '#ff7a00'], wingStyle: 'ember' }, '#ffa03a', 1],
  AURA: [{ body: ['#8a6a00', '#ffd23a', '#fff08a', '#ffffff'], stripe: '#3a1a40', view: 'back', accessory: 'crown', scarf: ['#c040ff', '#701890'], wingStyle: 'crystal', glow: '#fff4a0' }, '#ffe86a', 1.15],
};
/** A friend's bee joins the looks (by name) for a friendly. */
export function addLook(name: string, look: BeeLook, trail: string): void {
  EXTRA_LOOKS[name] = [look, trail, 1];
}
/** Dress the grid for a career field (render only; slot order). */
export function useLooks(names: readonly string[]): void {
  for (let i = 0; i < BASE_LOOKS.length; i++) {
    const n = names[i] ?? '';
    const j = BASE_NAMES.indexOf(n);
    const x = EXTRA_LOOKS[n];
    RIVAL_LOOKS[i] = j >= 0 ? BASE_LOOKS[j]! : x ? x[0] : BASE_LOOKS[i]!;
    RIVAL_TRAILS[i] = j >= 0 ? BASE_TRAILS[j]! : x ? x[1] : BASE_TRAILS[i]!;
    RIVAL_SCALE[i] = j >= 0 ? BASE_SCALE[j]! : x ? x[2] : BASE_SCALE[i]!;
  }
}
export const LOOK_WORKER: BeeLook = { body: ['#c06a00', '#f5a300', '#ffd24a', '#fff0a0'], stripe: '#2a1a1a', view: 'back' };
export const LOOK_WORKER_SIDE: BeeLook = { body: ['#c06a00', '#f5a300', '#ffd24a', '#fff0a0'], stripe: '#2a1a1a', view: 'side' };
export const LOOK_WORKER_FACE: BeeLook = { body: ['#c06a00', '#f5a300', '#ffd24a', '#fff0a0'], stripe: '#2a1a1a', view: 'face' };
export const LOOK_NURSE: BeeLook = { body: ['#d0607a', '#ff9ab0', '#ffd0da', '#fff4f6'], stripe: '#4a1a2e', view: 'side', carry: '#fff3b0' };
export const LOOK_WASP: BeeLook = { body: ['#8a2000', '#e04a00', '#ff8a1a', '#ffd070'], stripe: '#120404', view: 'face', wasp: true };
/** the diving wasps of the Breach events: classic yellow-and-black so they read against the fire */
export const LOOK_WASP_DIVE: BeeLook = { body: ['#a87a00', '#ffd000', '#fff04a', '#ffffc0'], stripe: '#0a0404', view: 'side', wasp: true };
export const LOOK_WASP_SIDE: BeeLook = { body: ['#8a2000', '#e04a00', '#ff8a1a', '#ffd070'], stripe: '#120404', view: 'side', wasp: true };

const INK = packHex('#24102a');
const INK_SOFT = packHex('#3a1c1c');

export function bee(look: BeeLook, px: number, frame: number, expr: Expr = 'smile', t = 0, mirror = false, tilt = 0): Sprite {
  const w = bucket(px);
  // antennae bob and scarf flutter only matter for big sprites: quantise time for those
  // (a banking sprite holds still instead: fewer variants to paint)
  const tq = w >= 20 && tilt === 0 ? Math.floor(t * 8) % 4 : 0;
  // a numeric fast path first: a cache hit builds no key strings and no painter closure (dozens
  // of bees a frame; on a phone that garbage turned into GC pauses)
  let id = lookIds.get(look);
  if (id === undefined) lookIds.set(look, (id = ++lookCount));
  const fk = ((((((id * 4 + (frame & 3)) * 4 + EXPR_IDX[expr]) * 4 + tq) * 2 + (mirror ? 1 : 0)) * 64 + (tilt + 32)) * 512 + w) * 2 + (look.carry ? 1 : 0);
  const hit = beeFast.get(fk);
  if (hit && hit.body === look.body[1]) return hit.s;
  const key = `bee:${look.id ?? ''}${RIVAL_LOOKS.indexOf(look)}:${look.view}:${look.body[1]}:${look.carry ?? ''}:${frame & 3}:${expr}:${tq}:${mirror ? 1 : 0}:${tilt}`;
  const base = beePainter(look, frame, expr, tq / 8, mirror);
  const s = beeSlow(key, w, base, look, tilt);
  // only exact paints are remembered (a size borrowed on an over-budget frame is not)
  if (!lastBorrowed) beeFast.set(fk, { s, body: look.body[1]! });
  return s;
}

const lookIds = new WeakMap<BeeLook, number>();
let lookCount = 0;
const beeFast = new Map<number, { s: Sprite; body: string }>();
const EXPR_IDX: Record<Expr, number> = { smile: 0, grin: 1, wide: 2, joy: 3 };

function beeSlow(key: string, w: number, base: Painter, look: BeeLook, tilt: number): Sprite {
  if (tilt === 0) return paint(key, w, base, { ink: INK, aspect: look.view === 'side' ? 0.8 : 1.05 });
  // banking: the painter samples a rotated frame (tilt steps of TILT_STEP rad); a little wider
  // canvas so the wing tips are not clipped
  const a = tilt * TILT_STEP;
  const ca = Math.cos(a);
  const sa = Math.sin(a);
  const k = 1.12;
  return paint(key, Math.round(w * k), (u, v, o) => base((u * ca - v * sa) * k, (u * sa + v * ca) * k, o), { ink: INK, aspect: 1.05 });
}

/**
 * A bee turning on the spot (the Garage pedestal): `angle` 0 faces the camera, PI shows his back.
 * The view switches face / side / back by quadrant and the width squashes with the turn, in
 * steps of 1/8, so each pose is a cached sprite.
 */
export function beeTurn(look: (view: BeeLook['view']) => BeeLook, px: number, frame: number, angle: number, t = 0): Sprite {
  const w = bucket(px);
  const c = Math.cos(angle);
  const sn = Math.sin(angle);
  const view: BeeLook['view'] = c > 0.22 ? 'face' : c < -0.22 ? 'back' : 'side';
  const mirror = view === 'side' ? sn > 0 : false;
  const raw = view === 'side' ? Math.abs(sn) : Math.abs(c);
  const k = Math.max(0.5, Math.round(Math.min(1, 0.35 + raw * 0.75) * 8) / 8);
  const l = look(view);
  const tq = Math.floor(t * 8) % 4;
  const key = `turn:${l.id ?? ''}:${view}:${mirror ? 1 : 0}:${k}:${frame & 3}:${tq}`;
  const base = beePainter(l, frame, 'grin', tq / 8, mirror);
  const sc = view === 'side' ? 1.05 : 1;
  return paint(key, w, (u, v, o) => base(u / (k * sc), v, o), { ink: INK, aspect: 1.05 });
}

/** banking sprite step (rad) and the steps either way */
export const TILT_STEP = 0.11;
export const TILT_MAX = 3;

// ---------------------------------------------------------------------------------------------
// props

/** A flower head seen from the front: petals + centre. */
export function flower(px: number, petal: string, centre: string): Sprite {
  const P = [packHex(petal), lerpPacked(packHex(petal), packHex('#ffffff'), 0.45), lerpPacked(packHex(petal), packHex('#3a0a20'), 0.3)];
  const Cc = [packHex(centre), lerpPacked(packHex(centre), packHex('#ffffff'), 0.4)];
  return paint(`flower:${petal}:${centre}`, bucket(px), (u, v, o) => {
    const r = Math.hypot(u, v);
    const a = Math.atan2(v, u);
    if (r < 0.34) {
      o.part = 2;
      o.col = ell(u, v, -0.1, -0.1, 0.12, 0.12) < 1 ? Cc[1]! : Cc[0]!;
      return;
    }
    const petals = 6;
    const pr = 0.62 + 0.36 * Math.abs(Math.cos((a * petals) / 2));
    if (r < pr) {
      o.part = 1;
      o.col = r < 0.5 ? P[2]! : v < -0.2 ? P[1]! : P[0]!;
    }
  }, { ink: INK_SOFT, inner: 0.35 });
}

/** Giant sunflower head (front): ring of petals, seed disc with a spiral dot pattern and a face-like glint. */
export function sunflowerHead(px: number): Sprite {
  const pet = [packHex('#ffb800'), packHex('#ffd93a'), packHex('#fff07a'), packHex('#e08a00')];
  const seed = [packHex('#4a2208'), packHex('#6e3a12'), packHex('#8a5420')];
  return paint('sunflower', bucket(px), (u, v, o) => {
    const r = Math.hypot(u, v);
    const a = Math.atan2(v, u);
    if (r < 0.48) {
      o.part = 3;
      // phyllotaxis-ish dots
      const k = Math.sin(a * 13 + r * 38) * Math.sin(a * 21 - r * 30);
      o.col = k > 0.35 ? seed[2]! : r > 0.42 ? seed[0]! : seed[1]!;
      if (ell(u, v, -0.15, -0.18, 0.12, 0.08) < 1) o.col = seed[2]!;
      return;
    }
    const n = 22;
    const pa = a * n / 2;
    const pr = 0.74 + 0.25 * Math.abs(Math.cos(pa));
    if (r < pr) {
      o.part = Math.abs(Math.cos(pa)) > 0.7 ? 2 : 1;
      const tip = (r - 0.48) / (pr - 0.48);
      o.col = tip < 0.25 ? pet[3]! : v + u * 0.3 < -0.2 ? pet[2]! : tip > 0.7 ? pet[0]! : pet[1]!;
    }
  }, { ink: packHex('#5a2a00'), inner: 0.3 });
}

/** A grub: plump cream C-shape with a little face. */
export function larva(px: number, t: number): Sprite {
  const L = [packHex('#e8c8b0'), packHex('#fff0e2'), packHex('#ffffff'), packHex('#ffd8c8')];
  const tq = Math.floor(t * 4) % 4;
  return paint(`larva:${tq}`, bucket(px), (u, v, o) => {
    const wig = [0, 0.05, 0, -0.05][tq]!;
    // C made of overlapping segments
    for (let i = 0; i < 6; i++) {
      const ang = -2.2 + i * 0.75 + wig;
      const cx = Math.cos(ang) * 0.48;
      const cy = Math.sin(ang) * 0.48 + 0.05;
      const rr = 0.3 - i * 0.025;
      if (ell(u, v, cx, cy, rr, rr) < 1) {
        o.part = 6 - i;
        o.col = shade3((u - cx) / rr, (v - cy) / rr, L[0]!, L[1]!, L[2]!);
        if (i === 0) {
          // face
          if (ell(u, v, cx + 0.07, cy - 0.06, 0.05, 0.07) < 1 || ell(u, v, cx - 0.1, cy - 0.04, 0.05, 0.07) < 1) o.col = EYE_D;
          else if (ell(u, v, cx, cy + 0.1, 0.1, 0.05) < 1 && v > cy + 0.08) o.col = MOUTH;
          else if (ell(u, v, cx + 0.17, cy + 0.05, 0.06, 0.04) < 1) o.col = L[3]!;
        }
        return;
      }
    }
  }, { ink: packHex('#7a4a3a'), inner: 0.4 });
}

/** Queen Aura on her throne cushion: big face, crown, regal purple-gold. */
export function queen(px: number, blink: boolean): Sprite {
  const body = [packHex('#c47a00'), packHex('#ffb52a'), packHex('#ffd86a'), packHex('#fff2bc')];
  const stripe = packHex('#3a1a4a');
  const crown = [packHex('#d89a00'), packHex('#ffd23a'), packHex('#fff6a8')];
  const gem = packHex('#ff2a6a');
  const robe = [packHex('#5a1a8a'), packHex('#8a34d0'), packHex('#b878ff')];
  const fur = packHex('#ffffff');
  return paint(`queen:${blink ? 1 : 0}`, bucket(px), (u, v, o) => {
    // crown
    if (v < -0.62 && v > -0.98 && Math.abs(u) < 0.3) {
      const spikes = Math.abs(Math.sin((u + 0.3) * Math.PI * 2.5 / 0.6 * 0.6 * 2));
      if (v > -0.72 || v > -0.98 + (1 - spikes) * 0.26) {
        o.part = 8;
        o.col = v > -0.7 ? crown[0]! : u < 0 ? crown[2]! : crown[1]!;
        if (ell(u, v, 0, -0.68, 0.06, 0.05) < 1) o.col = gem;
        return;
      }
    }
    // head
    const hy = -0.38;
    if (ell(u, v, 0, hy, 0.3, 0.27) < 1) {
      o.part = 7;
      o.col = shade3(u / 0.3, (v - hy) / 0.27, body[0]!, body[1]!, body[2]!, body[3]);
      const f = { col: o.col };
      faceAt(u, v - hy, 0.3, blink ? 'joy' : 'smile', false, f, { body: body, stripe, scarf: [], carry: 0, helmet: 0, pupil: EYE_D, glow: 0, accent: [], wing: [] });
      o.col = f.col;
      // lashes
      if (!blink && Math.abs(v - (hy - 0.13)) < 0.025 && (Math.abs(u - 0.18) < 0.03 || Math.abs(u + 0.18) < 0.03)) o.col = EYE_D;
      return;
    }
    // fur collar
    if (ell(u, v, 0, -0.08, 0.42, 0.12) < 1) {
      o.part = 6;
      o.col = Math.sin(u * 40) > 0.6 ? packHex('#e8e0ff') : fur;
      return;
    }
    // robe / abdomen
    if (ell(u, v, 0, 0.42, 0.58, 0.55) < 1 && v > -0.05) {
      o.part = 5;
      const band = (v + 0.6) / 0.26;
      const isStripe = Math.abs(u) < 0.22 && band - Math.floor(band) < 0.4;
      o.col = isStripe ? stripe : Math.abs(u) < 0.22 ? shade3(u / 0.58, (v - 0.42) / 0.55, body[0]!, body[1]!, body[2]!) : shade3(u / 0.58, (v - 0.42) / 0.55, robe[0]!, robe[1]!, robe[2]!);
      if (Math.abs(Math.abs(u) - 0.22) < 0.04) o.col = crown[1]!;
      return;
    }
    // wings
    for (const sgn of [-1, 1]) {
      if (ell(u, v, sgn * 0.62, -0.25, 0.36, 0.48) < 1) {
        o.part = 1;
        o.col = v < -0.45 ? WING_HI : ell(u, v, sgn * 0.62, -0.25, 0.36, 0.48) > 0.65 ? WING_B : WING_A;
        return;
      }
    }
  }, { ink: INK, inner: 0.45, aspect: 1.1 });
}

/** A wasp-torn chunk of wax: irregular hexagonal shard. */
export function shard(px: number, seed: number, tone: [string, string, string]): Sprite {
  const T = tone.map(packHex);
  const s = seed % 6;
  return paint(`shard:${s}:${tone[1]}`, bucket(px), (u, v, o) => {
    const a = Math.atan2(v, u);
    const r = Math.hypot(u, v);
    const rr = 0.72 + 0.26 * Math.sin(a * 3 + s * 1.7) * Math.cos(a * 2 - s);
    if (r < rr) {
      o.part = 1;
      o.col = shade3(u, v, T[0]!, T[1]!, T[2]!);
      // a cell hole
      if (ell(u, v, 0.1 * (s - 3) * 0.3, 0.05, 0.28, 0.24) < 1) o.col = T[0]!;
    }
  }, { ink: packHex('#140404'), inner: 0 });
}

/** Queue every bee look at the sizes the race shows them, so painting never lands mid-race. */
export function warmCommonSprites(zipPx: number, titlePx = 0): void {
  if (titlePx) for (let f = 0; f < 4; f++) for (let tq = 0; tq < 4; tq++) queueWarm(() => bee(LOOK_ZIP, titlePx, f, 'joy', tq / 8));
  for (const e of ['smile', 'grin', 'wide', 'joy'] as const) for (let f = 0; f < 4; f++) for (let tq = 0; tq < 4; tq++) queueWarm(() => bee(LOOK_ZIP, zipPx, f, e, tq / 8));
  // Zip banking into turns
  for (const e of ['smile', 'grin'] as const) for (let b = 1; b <= TILT_MAX; b++) for (const sg of [-1, 1]) for (let f = 0; f < 4; f++) queueWarm(() => bee(LOOK_ZIP, zipPx, f, e, 0, false, b * sg));
  const looks: [BeeLook, boolean][] = [
    ...RIVAL_LOOKS.map((l) => [l, false] as [BeeLook, boolean]),
    [LOOK_WORKER, false],
    [LOOK_WORKER_FACE, false],
    [LOOK_WORKER_SIDE, false],
    [LOOK_NURSE, false],
    [LOOK_NURSE, true],
    [LOOK_WASP, false],
    [LOOK_WASP_SIDE, false],
    [LOOK_WASP_SIDE, true],
  ];
  const sizes = new Set<number>();
  for (let px = 4; px <= 44; px++) sizes.add(bucket(px));
  for (const w of sizes) {
    for (const [l, m] of looks) for (let f = 0; f < 4; f++) queueWarm(() => bee(l, w, f, 'smile', 0, m));
  }
  // props of the later spaces: flowers, shards, larvae, the sunflower and the queen
  const petals = ['#ff4f8a', '#ff7a1a', '#ffd23a', '#b45cff', '#ffffff', '#ff3a3a'];
  for (let px = 3; px <= 40; px++) {
    const w = bucket(px);
    if (!sizes.has(w) && px > 4) continue;
    petals.forEach((p, i) => queueWarm(() => flower(w, p, i === 2 ? '#ff7a1a' : '#ffd23a')));
    for (let sd = 0; sd < 6; sd++) {
      queueWarm(() => shard(w, sd, ['#3a0a08', '#7a2a1a', '#c4603a']));
      queueWarm(() => shard(w, sd, ['#6a3a04', '#c47a10', '#ffb83a']));
    }
    for (let tq = 0; tq < 4; tq++) queueWarm(() => larva(w, tq / 4 + 0.01));
  }
  const big = new Set<number>();
  for (let px = 16; px <= 96; px++) big.add(bucket(px));
  for (const w of big) {
    queueWarm(() => sunflowerHead(w));
    queueWarm(() => queen(w, false));
    queueWarm(() => queen(w, true));
  }
}
