/**
 * Procedural animal sprites. Each species is drawn from a parametric body template (quadruped,
 * hopper, bird, wader, fish, whale, bee, beetle, moth) with its own proportions and parts, then
 * shaded with one light direction (top-left), a 3-tone body ramp and a soft coloured outline.
 * Frames: 0-3 walk / swim / flap, 4 idle, 5 asleep. All original art.
 *
 * Visual language: predators have the eye at the very front of the head and a tooth showing;
 * prey animals have the eye set back on the side of the head with a light catch-light.
 */
import { ANIMAL, type AnimalDef, type AnimalVariant, IS_PREDATOR } from "../content/animals";
import { hex, u32 } from "./palette";

export const FRAMES = 6;
export const F_IDLE = 4;
export const F_SLEEP = 5;

// Palette indices.
export const T = 0; // transparent
export const OUT = 1;
export const DARK = 2;
export const BASE = 3;
export const LIGHT = 4;
export const BELLY = 5;
export const ACC = 6;
export const ACCD = 7;
export const EYE = 8;
export const WHITE = 9;
export const HEAD = 10;
export const GLOW = 11;
export const LEG = 12; // near legs: body colour, unshaded
export const PINK = 13;

export class Grid {
  readonly px: Uint8Array;
  constructor(readonly w: number, readonly h: number) {
    this.px = new Uint8Array(w * h);
  }
  set(x: number, y: number, c: number) {
    x = Math.round(x);
    y = Math.round(y);
    if (x >= 0 && y >= 0 && x < this.w && y < this.h) this.px[y * this.w + x] = c;
  }
  get(x: number, y: number) {
    return x >= 0 && y >= 0 && x < this.w && y < this.h ? this.px[y * this.w + x] : T;
  }
  ellipse(cx: number, cy: number, rx: number, ry: number, c: number, only?: (old: number) => boolean) {
    for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++) {
      for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) {
        const dx = (x - cx) / (rx + 0.35);
        const dy = (y - cy) / (ry + 0.35);
        if (dx * dx + dy * dy <= 1 && (!only || only(this.get(x, y)))) this.set(x, y, c);
      }
    }
  }
  rect(x0: number, y0: number, x1: number, y1: number, c: number) {
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) this.set(x, y, c);
  }
  line(x0: number, y0: number, x1: number, y1: number, c: number) {
    const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1);
    for (let i = 0; i <= n; i++) this.set(x0 + ((x1 - x0) * i) / n, y0 + ((y1 - y0) * i) / n, c);
  }
}

export const num = (b: AnimalDef["body"], k: string, d: number) => (typeof b[k] === "number" ? (b[k] as number) : d);
export const str = (b: AnimalDef["body"], k: string, d: string) => (typeof b[k] === "string" ? (b[k] as string) : d);
export const flag = (b: AnimalDef["body"], k: string) => b[k] === true;

/** Light from the top-left: lit top edges, shaded bottom edges, on the body only. */
export function shade(g: Grid) {
  const src = g.px.slice();
  for (let y = 0; y < g.h; y++) {
    for (let x = 0; x < g.w; x++) {
      const c = src[y * g.w + x];
      if (c !== BASE && c !== HEAD) continue;
      const up = y > 0 ? src[(y - 1) * g.w + x] : T;
      const down = y < g.h - 1 ? src[(y + 1) * g.w + x] : T;
      const left = x > 0 ? src[y * g.w + x - 1] : T;
      if (c === BASE && (up === T || (left === T && up !== BASE))) g.px[y * g.w + x] = LIGHT;
      else if (c === BASE && down === T) g.px[y * g.w + x] = DARK;
    }
  }
}

/** Soft outline: a dark tint of the body colour around every opaque pixel. */
export function outline(g: Grid) {
  const src = g.px.slice();
  for (let y = 0; y < g.h; y++) {
    for (let x = 0; x < g.w; x++) {
      if (src[y * g.w + x] !== T) continue;
      const n = (xx: number, yy: number) => xx >= 0 && yy >= 0 && xx < g.w && yy < g.h && src[yy * g.w + xx] !== T && src[yy * g.w + xx] !== GLOW;
      if (n(x - 1, y) || n(x + 1, y) || n(x, y - 1) || n(x, y + 1)) g.px[y * g.w + x] = OUT;
    }
  }
}

export function pattern(g: Grid, kind: string | undefined, x0: number, x1: number, seed: number) {
  if (!kind) return;
  for (let y = 0; y < g.h; y++) {
    for (let x = x0; x <= x1; x++) {
      const c = g.get(x, y);
      if (c !== BASE && c !== LIGHT && c !== DARK) continue;
      const hsh = (Math.imul(x * 73 + y * 151 + seed, 2654435761) >>> 24) & 255;
      if (kind === "stripes" && (x + (y >> 1)) % 3 === 0) g.set(x, y, ACCD);
      else if (kind === "spots" && hsh < 40) g.set(x, y, ACC);
      else if (kind === "patches" && ((x >> 1) + (y >> 1) * 3 + seed) % 5 < 2) g.set(x, y, ACC);
    }
  }
}

// ---------------------------------------------------------------- templates
function quad(a: AnimalDef, v: AnimalVariant, f: number): Grid {
  const b = a.body;
  const len = num(b, "len", 8);
  const h = num(b, "h", 4);
  const leg = num(b, "leg", 2);
  const head = num(b, "head", 2);
  const neck = num(b, "neck", 0);
  const tail = str(b, "tail", "short");
  const horns = str(b, "horns", "none");
  const predator = IS_PREDATOR[a.id] === 1;
  const grazer = !predator && (a.diet === "grazer" || a.diet === "browser");
  const W = len + head + neck + (tail === "dragon" ? 6 : 4) + 2;
  const H = h + leg + head + neck + (horns === "antler" ? 4 : horns === "curl" ? 1 : 2) + 3;
  const g = new Grid(W, H);
  const ground = H - 2;
  const bob = f === 1 || f === 3 ? -0 : 0;
  const sleep = f === F_SLEEP;
  const legLen = sleep ? 0 : leg;
  const bx0 = tail === "dragon" ? 6 : 3;
  const bx1 = bx0 + len - 1;
  const by1 = ground - legLen + bob;
  const by0 = by1 - h + 1;
  const cx = (bx0 + bx1) / 2;
  const cy = (by0 + by1) / 2;
  // Far legs (behind the body), drawn first in the shaded tone.
  const phase = [1, 0, -1, 0, 0, 0][f];
  const legAt = (x: number, dx: number, c: number) => {
    if (legLen <= 0) return;
    g.line(x, by1, x + dx, ground, c);
    if (flag(b, "bulk") || len >= 10) g.line(x + 1, by1, x + 1 + dx, ground, c);
  };
  legAt(bx1 - 2, -phase, DARK);
  legAt(bx0 + 2, phase, DARK);
  // Tail.
  const ty = by0 + 1;
  if (tail === "short") g.set(bx0 - 1, ty, BASE);
  if (tail === "long") {
    g.line(bx0 - 1, ty, bx0 - 2, ty + 3 + (f & 1), ACC);
    g.line(bx0 - 1, ty + 1, bx0 - 3, ty + 4, ACC);
  }
  if (tail === "bushy") {
    g.ellipse(bx0 - 2, ty + 1 - (f === F_IDLE ? 1 : 0), 1.6, 1, BASE);
    g.set(bx0 - 3, ty + 1 - (f === F_IDLE ? 1 : 0), ACC);
  }
  if (tail === "tuft") {
    g.line(bx0 - 1, ty, bx0 - 2, ty + 3, BASE);
    g.set(bx0 - 2, ty + 4 - (f === F_IDLE ? 1 : 0), ACC);
  }
  if (tail === "puff") g.ellipse(bx0 - 1, ty, 1, 1, WHITE);
  if (tail === "dragon") {
    for (let i = 1; i <= 6; i++) g.set(bx0 - i, ty + 1 + Math.round(Math.sin(i * 0.9 + f * 1.5) * 1.2) - (i > 4 ? 1 : 0), i < 4 ? BASE : DARK);
  }
  // Body.
  g.ellipse(cx, cy, len / 2, h / 2, BASE);
  if (flag(b, "bulk")) g.ellipse(bx1 - len * 0.3, by0 + 0.5, len * 0.3, h * 0.35, BASE);
  if (flag(b, "hump")) g.ellipse(cx, by0 - 1, len * 0.22, 1.5, BASE);
  // Belly band (lower body).
  for (let x = bx0; x <= bx1; x++) for (let y = Math.ceil(cy + h * 0.15); y <= by1; y++) if (g.get(x, y) === BASE) g.set(x, y, BELLY);
  if (flag(b, "udder")) g.set(cx + 1, by1 + 1, PINK);
  // Neck and head. Grazers lower the head in the idle frame.
  const down = grazer && (f === F_IDLE || sleep);
  let hx = bx1 + Math.max(1, neck * 0.7) + head * 0.4;
  let hy = by0 - neck * 0.8 + (neck ? 0 : h * 0.3);
  if (down) {
    hx = bx1 + head * 0.6;
    hy = by1 + legLen - head * 0.5;
  }
  if (sleep) {
    hx = bx1 + head * 0.3;
    hy = by1 - head * 0.3;
  }
  if (neck > 0 && !down && !sleep) {
    g.line(bx1 - 1, by0 + 1, hx - 1, hy + 1, BASE);
    g.line(bx1 - 2, by0 + 1, hx - 2, hy + 1, BASE);
    if (neck >= 3) g.line(bx1, by0 + 2, hx, hy + 1, BASE);
  } else if (down) g.line(bx1 - 1, by0 + 1, hx - 1, hy, BASE);
  const hr = head / 2 + 0.3;
  g.ellipse(hx, hy, hr + 0.2, hr, BASE);
  // Snout / muzzle.
  const snout = flag(b, "snout") || predator;
  const mx = Math.round(hx + hr + (snout ? 1 : 0));
  const my = Math.round(hy + (head >= 3 ? 1 : 0));
  if (snout) g.rect(Math.round(hx + hr) - 0, my, mx, my, BASE);
  // Mane: around the head (lion) or along the neck (horse).
  if (flag(b, "mane")) {
    if (predator) g.ellipse(hx - 0.8, hy + 0.3, hr + 1.2, hr + 1.4, ACC, (o) => o === T || o === BASE);
    else g.line(bx1 - 1, by0, hx - 1, hy - 1, ACC);
    g.ellipse(hx + 0.2, hy, hr, hr - 0.2, BASE);
    if (snout) g.rect(Math.round(hx + hr), my, mx, my, BASE);
  }
  if (flag(b, "wool")) {
    for (let x = bx0; x <= bx1; x += 2) g.set(x, by0 - 1, LIGHT);
    g.set(bx0 - 1, cy, LIGHT);
  }
  if (flag(b, "bristle")) for (let x = bx0 + 1; x < bx1; x += 2) g.set(x, by0 - 1, DARK);
  if (flag(b, "spikes")) for (let x = bx0; x <= bx1; x += 2) g.set(x, by0 - 1, ACC);
  if (flag(b, "wings")) {
    const up = f === 1 || f === F_IDLE ? 2 : 0;
    g.line(cx - 2, by0, cx + 1, by0 - 2 - up, ACCD);
    g.line(cx - 1, by0, cx + 2, by0 - 2 - up, ACCD);
    g.line(cx + 2, by0 - 2 - up, cx + 3, by0 - 1, ACCD);
  }
  pattern(g, v.pattern ?? (flag(b, "spots") ? "spots" : undefined), bx0, bx1, a.id);
  // Ears.
  const ears = str(b, "ears", "none");
  const ex = Math.round(hx - hr * 0.4);
  const ey = Math.round(hy - hr);
  if (ears === "point") {
    g.set(ex, ey - 1, BASE);
    if (head >= 3) g.set(ex, ey - 2, DARK);
  }
  if (ears === "round") g.set(ex - 1, ey, BASE);
  if (ears === "long") {
    g.line(ex, ey - 1, ex - 1, ey - 3, BASE);
    g.line(ex + 1, ey - 1, ex, ey - 3, LIGHT);
  }
  if (flag(b, "tufts")) g.set(ex, ey - 1, ACCD);
  // Horns.
  if (horns === "antler") {
    const tx = ex + 1;
    g.line(tx, ey, tx - 1, ey - 3, ACC);
    g.line(tx - 1, ey - 2, tx - 3, ey - 3, ACC);
    g.line(tx, ey - 1, tx + 2, ey - 3, ACC);
    g.set(tx - 1, ey - 4, ACC);
  }
  if (horns === "curl") {
    g.line(ex, ey, ex - 2, ey - 1, ACCD);
    g.line(ex - 2, ey - 1, ex - 3, ey + 1, ACCD);
    g.set(ex - 2, ey + 2, ACCD);
  }
  if (horns === "spike") {
    g.set(ex + 1, ey - 1, ACC);
    g.set(ex + 1, ey - 2, ACC);
  }
  if (horns === "tusk") {
    g.line(mx, my + 1, mx + 1, my + 2, WHITE);
    g.set(mx + 2, my + 1, WHITE);
  }
  if (flag(b, "tusks")) g.set(mx + (snout ? 0 : 1), my, WHITE);
  if (flag(b, "beard")) g.set(Math.round(hx + hr * 0.4), Math.round(hy + hr + 1), ACCD);
  // Near legs, over the body.
  legAt(bx1 - 1, phase, LEG);
  legAt(bx0 + 1, -phase, LEG);
  // Eye (and tooth for predators).
  eye(g, hx, hy, hr, predator, sleep);
  if (predator && !sleep) g.set(mx, my + 1, WHITE);
  return g;
}

function eye(g: Grid, hx: number, hy: number, hr: number, predator: boolean, sleep: boolean) {
  if (predator) {
    // Forward-set eye at the front of the head.
    const x = Math.round(hx + hr * 0.6);
    const y = Math.round(hy - hr * 0.35);
    g.set(x, y, sleep ? DARK : EYE);
  } else {
    // Side-set eye toward the back of the head, with a catch-light.
    const x = Math.round(hx - 0.2);
    const y = Math.round(hy - hr * 0.3);
    g.set(x, y, sleep ? DARK : EYE);
    if (!sleep && hr >= 1.3) g.set(x - 1, y - 1, WHITE);
  }
}

function hopper(a: AnimalDef, v: AnimalVariant, f: number): Grid {
  const g = new Grid(11, 10);
  const sleep = f === F_SLEEP;
  const lift = [0, 2, 1, 0, 0, 0][f];
  const y1 = 8 - lift;
  // Hind leg (stretched mid-hop), body, head, ears.
  if (lift) g.line(3, y1, 1, y1 + 1, LEG);
  else g.rect(2, 8, 5, 8, LEG);
  g.ellipse(4.5, y1 - 1.5, 2.6, 1.8, BASE);
  for (let x = 2; x <= 7; x++) if (g.get(x, y1 - 0) === BASE) g.set(x, y1, BELLY);
  g.set(6, y1 + (lift ? 0 : 0), LEG);
  const hx = 7.3;
  const hy = y1 - 3 + (sleep ? 1.5 : 0);
  g.ellipse(hx, hy, 1.4, 1.2, BASE);
  if (!sleep) {
    g.line(6, hy - 1, 5, hy - 4 + (f === F_IDLE ? 1 : 0), BASE);
    g.line(7, hy - 1, 6, hy - 4, LIGHT);
  } else g.line(6, hy - 1, 4, hy - 1, BASE);
  g.ellipse(1.6, y1 - 2, 0.8, 0.8, WHITE);
  pattern(g, v.pattern, 2, 8, a.id);
  eye(g, hx, hy, 1.2, false, sleep);
  g.set(8.8, hy + 0.5, PINK);
  return g;
}

function bird(a: AnimalDef, _v: AnimalVariant, f: number): Grid {
  const b = a.body;
  const len = num(b, "len", 6);
  const h = num(b, "h", 3);
  const wing = num(b, "wing", 4);
  const walk = flag(b, "walk") || a.move !== "air";
  const flying = !walk && f < F_IDLE;
  const round = flag(b, "round");
  const W = len + 6;
  const H = h + wing * 2 + 3;
  const g = new Grid(W, H);
  const sleep = f === F_SLEEP;
  const ground = H - 2;
  const cy = flying ? H / 2 : ground - 1 - h / 2 - (walk || f === F_IDLE ? 1 : 0);
  const cx = 2 + len / 2;
  const tail = str(b, "tail", "short");
  // Tail.
  if (tail === "fan") {
    g.line(cx - len / 2, cy, cx - len / 2 - 2, cy - (walk ? 2 : 0), DARK);
    g.line(cx - len / 2, cy + 1, cx - len / 2 - 2, cy + (walk ? -1 : 1), DARK);
  } else g.set(cx - len / 2 - 1, cy, DARK);
  // Far wing when flying.
  const wy = [-(wing + (round ? 1 : 0)), -1, wing - 1, -1][f] ?? 0;
  if (flying) {
    g.line(cx, cy - 1, cx + 1, cy + wy, DARK);
    g.line(cx - 1, cy - 1, cx, cy + wy, DARK);
  }
  // Body and head.
  g.ellipse(cx, cy, len / 2, (round ? h * 0.65 : h / 2), BASE);
  for (let x = 0; x < W; x++) for (let y = Math.ceil(cy + 0.5); y < H; y++) if (g.get(x, y) === BASE) g.set(x, y, BELLY);
  const hx = cx + len / 2 - (round ? 1.5 : 0.5);
  const hy = cy - h / 2 - (round ? 0 : 0.5) + (sleep ? 1 : 0);
  g.ellipse(hx, hy, round ? 1.7 : 1.2, round ? 1.5 : 1.1, HEAD);
  if (flag(b, "comb")) {
    g.set(hx, hy - 2, ACC);
    g.set(hx - 1, hy - 2, ACC);
    g.set(hx + 1, hy + 1.5, ACC);
  }
  if (flag(b, "tufts")) {
    g.set(hx - 1, hy - 2, DARK);
    g.set(hx + 1, hy - 2, DARK);
  }
  // Beak.
  const beak = str(b, "beak", "straight");
  const bx = Math.round(hx + (round ? 1.5 : 1.3));
  const by = Math.round(hy);
  if (beak === "hook") {
    g.set(bx, by, ACC);
    g.set(bx, by + 1, ACCD);
  } else if (beak === "flat") {
    g.set(bx, by + 0, ACC);
    g.set(bx + 1, by + 0, ACC);
  } else if (beak === "spear") {
    g.line(bx, by, bx + 3, by, ACC);
  } else g.set(bx, by, ACC);
  // Near wing.
  if (flying) {
    g.line(cx - 1, cy, cx - 2, cy + wy - 1, BASE);
    g.line(cx, cy, cx - 1, cy + wy - 1, LIGHT);
    g.line(cx + 1, cy, cx, cy + wy, BASE);
  } else {
    g.line(cx - len / 2 + 1, cy, cx + 1, cy, DARK);
    if (!sleep) {
      const step = walk ? [1, 0, -1, 0, 0, 0][f] : 0;
      g.line(cx, cy + h / 2, cx + step, ground, ACCD);
      g.line(cx + 1, cy + h / 2, cx + 1 - step, ground, ACCD);
    }
  }
  // Eye: hunters look forward (beak-side), others to the side.
  const predator = IS_PREDATOR[a.id] === 1;
  const ex = Math.round(hx + (predator ? 0.8 : 0));
  g.set(ex, Math.round(hy - 0.3), sleep ? DARK : round ? ACC : EYE);
  if (round && !sleep) {
    g.set(ex - 1, Math.round(hy - 0.3), ACC);
    g.set(ex, Math.round(hy - 0.3) + 0, EYE);
  }
  return g;
}

function wader(a: AnimalDef, _v: AnimalVariant, f: number): Grid {
  const b = a.body;
  const g = new Grid(14, 14);
  const sleep = f === F_SLEEP;
  const legL = num(b, "leg", 4);
  const ground = 12;
  const cy = ground - legL - 1.5;
  const step = [1, 0, -1, 0, 0, 0][f];
  g.line(5, cy + 1, 5 + step, ground, ACCD);
  g.ellipse(5, cy, 3, 1.6, BASE);
  g.line(2, cy, 1, cy + 1, DARK);
  for (let x = 0; x < 14; x++) for (let y = Math.ceil(cy + 0.6); y < 14; y++) if (g.get(x, y) === BASE) g.set(x, y, BELLY);
  // S-shaped neck; down to the water when idle (fishing).
  const fishing = f === F_IDLE;
  const hx = fishing ? 9.5 : sleep ? 7 : 8;
  const hy = fishing ? cy + 2 : sleep ? cy - 1.5 : cy - 4;
  if (!sleep) {
    g.line(7, cy - 1, 7, cy - 2, HEAD);
    g.line(7, cy - 2, hx - 1, hy + 1, HEAD);
  }
  g.ellipse(hx, hy, 1.1, 0.9, HEAD);
  g.line(hx + 1, hy, hx + 3.5, hy + (fishing ? 1 : 0), ACC);
  g.line(5, cy + 1, 5 - step, ground, ACCD);
  g.line(3, cy, 6, cy, DARK);
  g.set(Math.round(hx + 0.3), Math.round(hy - 0.3), sleep ? DARK : EYE);
  return g;
}

function fish(a: AnimalDef, _v: AnimalVariant, f: number): Grid {
  const b = a.body;
  const len = num(b, "len", 6);
  const h = num(b, "h", 3);
  const big = len >= 10;
  const g = new Grid(len + 5, h + (flag(b, "fin") ? 5 : 3));
  const cy = g.h - 1.5 - h / 2;
  const cx = 3 + len / 2;
  const wag = [-1, 0, 1, 0, 0, 0][f];
  // Tail fin.
  const tx = cx - len / 2;
  g.line(tx, cy, tx - 2, cy - 1 - (big ? 1 : 0) + wag, ACC);
  g.line(tx, cy, tx - 2, cy + 1 + (big ? 1 : 0) + wag, ACC);
  if (big) g.line(tx - 1, cy + wag, tx - 2, cy + wag, ACC);
  g.ellipse(cx, cy, len / 2, h / 2, BASE);
  for (let x = 0; x < g.w; x++) for (let y = Math.ceil(cy + 0.3); y < g.h; y++) if (g.get(x, y) === BASE) g.set(x, y, BELLY);
  if (flag(b, "fin")) {
    g.line(cx - 1, cy - h / 2, cx + 1, cy - h / 2 - 2, ACCD);
    g.line(cx - 2, cy - h / 2, cx + 1, cy - h / 2 - 2, ACCD);
    g.line(cx, cy + h / 2, cx - 1, cy + h / 2 + 1, ACCD);
  } else g.set(cx, cy - h / 2 - 0.5, ACC);
  const predator = IS_PREDATOR[a.id] === 1;
  const ex = Math.round(cx + len / 2 - (big ? 2 : 1));
  const ey = Math.round(cy - (big ? 1 : 0.3));
  g.set(ex, ey, EYE);
  if (!predator && len >= 6) g.set(ex - 1, ey - 0, WHITE);
  if (flag(b, "teeth")) {
    g.set(ex + 1, Math.round(cy + 1), WHITE);
    g.set(ex, Math.round(cy + 1), WHITE);
  }
  return g;
}

function whale(a: AnimalDef, _v: AnimalVariant, f: number): Grid {
  const len = num(a.body, "len", 17);
  const h = num(a.body, "h", 6);
  const g = new Grid(len + 6, h + 6);
  const cy = g.h - 1.5 - h / 2;
  const cx = 4 + len / 2;
  const wag = [-1, 0, 1, 0, 0, 0][f];
  // Flukes.
  const tx = cx - len / 2;
  g.line(tx + 1, cy - 1, tx - 3, cy - 2 + wag, BASE);
  g.line(tx + 1, cy, tx - 3, cy + 1 + wag, BASE);
  g.line(tx - 2, cy - 2 + wag, tx - 3, cy - 3 + wag, BASE);
  g.ellipse(cx + 1, cy, len / 2, h / 2, BASE);
  g.ellipse(cx + len / 2 - 2, cy - 0.5, 2.5, h / 2 - 0.3, BASE);
  for (let x = 0; x < g.w; x++) for (let y = Math.ceil(cy + 0.8); y < g.h; y++) if (g.get(x, y) === BASE) g.set(x, y, (x & 1) ? BELLY : LIGHT);
  g.line(cx - 1, cy + h / 2 - 1, cx - 3, cy + h / 2 + 1, DARK);
  g.set(Math.round(cx + len / 2 - 2), Math.round(cy), EYE);
  if (f === F_IDLE) {
    // Spout.
    const sx = Math.round(cx + len / 2 - 4);
    const sy = Math.round(cy - h / 2 - 1);
    g.line(sx, sy, sx, sy - 3, WHITE);
    g.set(sx - 1, sy - 4, WHITE);
    g.set(sx + 1, sy - 4, WHITE);
  }
  return g;
}

function bee(_a: AnimalDef, _v: AnimalVariant, f: number): Grid {
  const g = new Grid(7, 7);
  const sleep = f === F_SLEEP;
  const wy = f & 1 ? 1 : 2;
  if (!sleep) {
    g.set(3, wy, ACC);
    g.set(4, wy, ACC);
    g.set(3, wy - 1 + (f & 1), ACC);
  }
  for (let x = 2; x <= 4; x++) for (let y = 3; y <= 4; y++) g.set(x, y, x === 3 ? BELLY : BASE);
  g.set(5, 3, BELLY);
  g.set(1, 4, BELLY);
  return g;
}

function beetle(_a: AnimalDef, _v: AnimalVariant, f: number): Grid {
  const g = new Grid(8, 6);
  const sleep = f === F_SLEEP;
  if (!sleep) {
    const xs = f & 1 ? [3, 5] : [2, 4, 6];
    for (const x of xs) g.set(x, 5, BELLY);
  }
  g.ellipse(3.5, 3, 2.4, 1.6, BASE);
  g.line(2, 2, 3, 2, ACC);
  g.set(6, 3.5, BELLY);
  g.set(7, 3, BELLY);
  g.line(3.5, 2, 3.5, 4, DARK);
  return g;
}

function moth(_a: AnimalDef, _v: AnimalVariant, f: number): Grid {
  const g = new Grid(9, 8);
  const sleep = f === F_SLEEP;
  const up = sleep ? 0 : [2, 1, 0, 1, 1][f] ?? 1;
  g.ellipse(2.8, 4 - up, 1.8, 1.4 + (2 - up) * 0.3, BASE);
  g.ellipse(5.2, 4 - up, 1.8, 1.4 + (2 - up) * 0.3, BASE);
  g.set(2.5, 4 - up, GLOW);
  g.set(5.5, 4 - up, GLOW);
  g.line(4, 3, 4, 6, BELLY);
  g.set(3, 2, BELLY);
  g.set(5, 2, BELLY);
  return g;
}

const TEMPLATES: Record<string, (a: AnimalDef, v: AnimalVariant, f: number) => Grid> = { quad, hopper, bird, wader, fish, whale, bee, beetle, moth };

// ---------------------------------------------------------------- palette & output
function mix(a: string, b: string, t: number): [number, number, number] {
  const A = hex(a);
  const B = hex(b);
  return [0, 1, 2].map((i) => Math.round(A[i] + (B[i] - A[i]) * t)) as [number, number, number];
}

export function paletteFor(v: AnimalVariant, winter: boolean): number[] {
  const toWhite = (c: string) => (winter ? `#${mix(c, "#f4f6fa", 0.45).map((n) => n.toString(16).padStart(2, "0")).join("")}` : c);
  const body = toWhite(v.body);
  const belly = toWhite(v.belly);
  const head = toWhite(v.head ?? v.body);
  const c = (rgb: [number, number, number]) => u32(rgb[0], rgb[1], rgb[2]);
  const p: number[] = [];
  p[T] = 0;
  p[OUT] = c(mix(body, "#1a1424", 0.6));
  p[DARK] = c(mix(body, "#1a1424", 0.3));
  p[BASE] = c(hex(body));
  p[LIGHT] = c(mix(body, "#fffbe8", 0.28));
  p[BELLY] = c(hex(belly));
  p[ACC] = c(hex(v.accent));
  p[ACCD] = c(mix(v.accent, "#1a1424", 0.35));
  p[EYE] = u32(13, 11, 20);
  p[WHITE] = u32(250, 248, 238);
  p[HEAD] = c(hex(head));
  p[GLOW] = c(hex(v.accent));
  p[LEG] = c(mix(body, "#1a1424", 0.12));
  p[PINK] = u32(240, 160, 160);
  return p;
}

export interface AnimalFrame {
  w: number;
  h: number;
  /** RGBA (little-endian u32) pixels. */
  data: Uint32Array;
}

/** Render one frame of a species in a colour variant. */
export function animalFrame(sp: number, variant: number, frame: number, winter = false): AnimalFrame {
  const a = ANIMAL[sp];
  if (!a) throw new Error(`not an animal: ${sp}`);
  const v = a.variants[Math.min(variant, a.variants.length - 1)];
  const t = TEMPLATES[String(a.body.t)];
  const g = t(a, v, frame);
  shade(g);
  outline(g);
  const pal = paletteFor(v, winter && a.winter === "coat");
  const data = new Uint32Array(g.w * g.h);
  for (let i = 0; i < data.length; i++) data[i] = pal[g.px[i]];
  return { w: g.w, h: g.h, data };
}

/** Indices of opaque pixels per frame (for silhouette tests). */
export function silhouette(sp: number, frame = 0): { w: number; h: number; mask: Uint8Array } {
  const f = animalFrame(sp, 0, frame);
  return { w: f.w, h: f.h, mask: Uint8Array.from(f.data, (c) => (c >>> 24 ? 1 : 0)) };
}
