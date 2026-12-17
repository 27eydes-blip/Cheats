/**
 * World-scale animal sprites, drawn on the same logical pixel grid as the terrain (4 px per tile).
 * Sizes follow the city scale: a citizen is about one tile, a house two to three, so a rabbit
 * is a few pixels, a deer about two tiles long and a whale about three. Each template keeps the
 * one or two features that make a species readable at that size (antlers, hump, mane, long neck,
 * fins, wings) and uses the same palette, top-left light and tinted outline as the Codex art.
 *
 * Frames: 0–3 walk / swim / flap, 4 idle, 5 asleep (same as animalart).
 */
import { ANIMAL, type AnimalDef, type AnimalVariant, IS_PREDATOR } from "../content/animals";
import {
  ACC, ACCD, BASE, BELLY, DARK, EYE, F_IDLE, F_SLEEP, GLOW, Grid, HEAD, LEG, LIGHT, PINK, T, WHITE,
  flag, num, outline, paletteFor, pattern, shade, str, type AnimalFrame,
} from "./animalart";

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

function quad(a: AnimalDef, v: AnimalVariant, f: number): Grid {
  const b = a.body;
  const len = num(b, "len", 8);
  const h = num(b, "h", 4);
  const leg = num(b, "leg", 2);
  const neckIn = num(b, "neck", 0);
  const tail = str(b, "tail", "short");
  const horns = str(b, "horns", "none");
  const ears = str(b, "ears", "none");
  const predator = IS_PREDATOR[a.id] === 1;
  const grazer = !predator && (a.diet === "grazer" || a.diet === "browser");
  const L = clamp(Math.round(len * 0.62), 4, 8);
  const Hb = h >= 5 ? 3 : 2;
  const legs = leg >= 5 ? 3 : leg >= 3 ? 2 : 1;
  const neck = neckIn >= 4 ? 3 : neckIn === 3 ? 2 : neckIn >= 1 ? 1 : 0;
  const headW = num(b, "head", 2) >= 3 ? 3 : 2;
  const sleep = f === F_SLEEP;
  const legLen = sleep ? 0 : legs;
  const back = tail === "dragon" ? 4 : 3;
  const W = back + L + headW + 3;
  const H = 1 + 3 + neck + 2 + Hb + legs + 1;
  const g = new Grid(W, H);
  const ground = H - 2;
  const bx0 = back;
  const bx1 = bx0 + L - 1;
  const by1 = ground - legLen;
  const by0 = by1 - Hb + 1;
  const cx = Math.round((bx0 + bx1) / 2);
  // Legs: far pair in the shade colour, near pair over them; walking swaps their columns.
  const p = !sleep && (f === 1 || f === 3) ? 1 : 0;
  if (legLen > 0) {
    for (const [x, c] of [[p ? bx0 : bx0 + 1, DARK], [p ? bx1 : bx1 - 1, DARK], [p ? bx0 + 1 : bx0, LEG], [p ? bx1 - 1 : bx1, LEG]] as const)
      for (let y = by1 + 1; y <= ground; y++) g.set(x, y, c);
  }
  // Tail (back, top).
  const ty = by0;
  const wave = f & 1;
  if (tail === "short") g.set(bx0 - 1, ty, BASE);
  if (tail === "long") { g.set(bx0 - 1, ty, ACC); g.set(bx0 - 2, ty + 1, ACC); g.set(bx0 - 2, ty + 2 - wave, ACC); }
  if (tail === "bushy") { g.set(bx0 - 1, ty, BASE); g.set(bx0 - 2, ty, BASE); g.set(bx0 - 2, ty + 1, ACC); }
  if (tail === "tuft") { g.set(bx0 - 1, ty, BASE); g.set(bx0 - 2, ty + 1, ACC); }
  if (tail === "puff") g.set(bx0 - 1, ty, WHITE);
  if (tail === "dragon") { g.set(bx0 - 1, ty, BASE); g.set(bx0 - 2, ty + wave, BASE); g.set(bx0 - 3, ty + 1 - wave, DARK); g.set(bx0 - 4, ty + 1, DARK); }
  // Body.
  g.rect(bx0, by0, bx1, by1, BASE);
  if (Hb >= 3) { g.set(bx0, by0, T); for (let x = bx0 + 1; x < bx1; x++) g.set(x, by1, BELLY); }
  if (flag(b, "hump")) { g.set(cx - 1, by0 - 1, BASE); g.set(cx, by0 - 1, BASE); }
  if (flag(b, "bulk")) { g.set(bx1 - 1, by0 - 1, BASE); g.set(bx1 - 2, by0 - 1, BASE); }
  if (flag(b, "udder") && legLen > 0) g.set(bx1 - 2, by1 + 1, PINK);
  pattern(g, v.pattern ?? (flag(b, "spots") ? "spots" : undefined), bx0, bx1, a.id);
  if (flag(b, "wool")) for (let x = bx0 + 1; x <= bx1; x += 2) g.set(x, by0, LIGHT);
  if (flag(b, "spikes")) for (let x = bx0; x <= bx1; x += 2) g.set(x, by0 - 1, ACC);
  if (flag(b, "wings")) {
    const up = f === 1 || f === F_IDLE ? 1 : 0;
    g.set(cx - 1, by0 - 1, ACCD); g.set(cx, by0 - 1, ACCD); g.set(cx, by0 - 2 - up, ACCD); g.set(cx + 1, by0 - 2 - up, ACCD);
    if (up) g.set(cx + 1, by0 - 4, ACCD);
  }
  // Neck and head. Grazers drop the head to graze when idle; sleepers rest it low.
  const down = grazer && f === F_IDLE;
  let hx = bx1 + 1;
  let hy = by0 - 1 - neck;
  if (neck === 0) { hx = bx1 + (headW >= 3 ? 0 : 1); hy = by0 - 1; }
  if (down) { hx = bx1 + 1; hy = by1; }
  if (sleep) { hx = bx1; hy = by1 - 1; }
  if (!down && !sleep && neck > 0) for (let y = hy + 1; y <= by0; y++) g.set(bx1 + (y > hy + 1 ? 0 : 1), y, BASE);
  if (down) g.set(bx1 + 1, by0, BASE);
  if (flag(b, "mane") && !sleep) {
    if (predator) {
      for (let y = hy - 1; y <= hy + 2; y++) g.set(hx - 1, y, ACC);
      g.set(hx, hy - 1, ACC); g.set(hx + 1, hy - 1, ACC); g.set(hx, hy + 2, ACC);
    } else for (let y = hy; y <= by0; y++) g.set(bx1, y, ACC);
  }
  g.rect(hx, hy, hx + headW - 1, hy + 1, HEAD);
  const snout = flag(b, "snout") || predator;
  if (snout && !sleep) g.set(hx + headW, hy + 1, HEAD);
  // Ears and horns.
  if (ears === "point") g.set(hx, hy - 1, BASE);
  if (ears === "round") g.set(hx, hy - 1, DARK);
  if (horns === "antler" && !sleep) { g.set(hx, hy - 1, ACC); g.set(hx - 1, hy - 2, ACC); g.set(hx + 1, hy - 2, ACC); g.set(hx + 1, hy - 3, ACC); g.set(hx - 1, hy - 3, ACC); }
  if (horns === "curl") { g.set(hx, hy - 1, ACCD); g.set(hx - 1, hy - 1, ACCD); g.set(hx - 1, hy, ACCD); }
  if (horns === "spike") g.set(hx + 1, hy - 1, ACC);
  if (horns === "tusk") { g.set(hx + headW, hy + 1, WHITE); g.set(hx + headW, hy + 2, WHITE); }
  if (flag(b, "tusks")) g.set(hx + headW, hy + 1, WHITE);
  if (flag(b, "beard")) g.set(hx + headW - 1, hy + 2, ACCD);
  // Eye: predators look forward from the front of the head, prey from the side.
  const ex = predator ? hx + headW - 1 : hx + (headW >= 3 ? 1 : 0) + (headW >= 3 ? 0 : 1);
  g.set(ex, hy, sleep ? DARK : EYE);
  return g;
}

function hopper(a: AnimalDef, v: AnimalVariant, f: number): Grid {
  const g = new Grid(10, 9);
  const sleep = f === F_SLEEP;
  const lift = [0, 1, 1, 0, 0, 0][f];
  const y1 = 6 - lift;
  g.rect(3, y1 - 1, 5, y1, BASE);
  if (!lift) { g.set(3, 7, LEG); g.set(5, 7, LEG); } else g.set(2, y1 + 1, LEG);
  const hy = y1 - 2 + (sleep ? 1 : 0);
  g.rect(6, hy, 7, hy + 1, BASE);
  if (!sleep) { g.set(6, hy - 1, BASE); g.set(6, hy - 2, BASE); g.set(7, hy - 2 + (f === F_IDLE ? 1 : 0), LIGHT); }
  g.set(2, y1 - 1, WHITE);
  pattern(g, v.pattern, 3, 5, a.id);
  g.set(7, hy, sleep ? DARK : EYE);
  return g;
}

function bird(a: AnimalDef, _v: AnimalVariant, f: number): Grid {
  const b = a.body;
  const len = num(b, "len", 6);
  const wing = num(b, "wing", 4);
  const walk = flag(b, "walk") || a.move !== "air";
  const flying = !walk && f < F_IDLE;
  const round = flag(b, "round");
  const sleep = f === F_SLEEP;
  const L = len >= 9 ? 4 : 3;
  const Hb = round ? 3 : 2;
  const g = new Grid(L + 9, Hb + 8);
  const ground = g.h - 2;
  const bx0 = 4;
  const bx1 = bx0 + L - 1;
  const by1 = flying ? ground - 3 : ground - (flag(b, "swim") || sleep ? 0 : 1);
  const by0 = by1 - Hb + 1;
  const cx = bx0 + Math.floor(L / 2);
  // Far wing.
  const up = flying && (f === 0 || f === 2);
  const span = wing >= 6 ? 3 : 2;
  if (flying && up) for (let k = 1; k <= span; k++) g.set(cx - 1 + (k > 1 ? 0 : 0), by0 - k, DARK);
  // Tail.
  const tail = str(b, "tail", "short");
  if (tail === "fan") { g.set(bx0 - 1, by0 - (walk ? 1 : 0), DARK); g.set(bx0 - 1, by0 + 1 - (walk ? 1 : 0), DARK); }
  else g.set(bx0 - 1, by0 + (Hb > 2 ? 1 : 0), DARK);
  // Body and head.
  g.rect(bx0, by0, bx1, by1, BASE);
  for (let x = bx0; x <= bx1; x++) g.set(x, by1, BELLY);
  const hx = round ? bx1 - 1 : bx1;
  const hy = round ? by0 : by0 - 1;
  g.rect(hx, hy, hx + 1, hy + (round ? 1 : 0), HEAD);
  if (flag(b, "comb")) g.set(hx + 1, hy - 1, ACC);
  if (flag(b, "tufts")) { g.set(hx, hy - 1, DARK); g.set(hx + 1, hy - 1, DARK); }
  const beak = str(b, "beak", "straight");
  const kx = hx + 2;
  if (beak === "spear") { g.set(kx, hy + (round ? 1 : 0), ACC); g.set(kx + 1, hy + (round ? 1 : 0), ACC); }
  else if (beak === "flat") { g.set(kx, hy, ACC); g.set(kx + 1, hy, ACC); }
  else if (beak === "hook") { g.set(kx, hy, ACC); g.set(kx, hy + 1, ACCD); }
  else g.set(kx, hy, ACC);
  // Near wing.
  if (flying) {
    if (up) for (let k = 1; k <= span; k++) g.set(cx + (k > 1 ? 1 : 0), by0 - k, BASE);
    else { for (let k = 1; k <= span; k++) { g.set(bx0 - k, by0, BASE); g.set(bx1 + k - 1, by0 + 1, DARK); } }
  } else if (!sleep && !flag(b, "swim")) {
    const st = walk ? [0, 1, 0, 1, 0, 0][f] : 0;
    g.set(cx - 1 + st, by1 + 1, ACCD);
    g.set(cx + 1 - st, by1 + 1, ACCD);
  }
  const predator = IS_PREDATOR[a.id] === 1;
  if (round && !sleep) { g.set(hx, hy, ACC); g.set(hx + 1, hy, ACC); }
  g.set(predator || round ? hx + 1 : hx, hy, sleep ? DARK : EYE);
  return g;
}

function wader(_a: AnimalDef, _v: AnimalVariant, f: number): Grid {
  const g = new Grid(11, 12);
  const sleep = f === F_SLEEP;
  const ground = 10;
  const by1 = ground - (sleep ? 1 : 3);
  const step = [1, 0, -1, 0, 0, 0][f];
  if (!sleep) {
    for (let y = by1 + 1; y <= ground; y++) g.set(4 + (y === ground ? step : 0), y, ACCD);
    for (let y = by1 + 1; y <= ground; y++) g.set(5 - (y === ground ? step : 0), y, ACCD);
  }
  g.rect(3, by1 - 1, 5, by1, BASE);
  g.set(2, by1 - 1, DARK);
  for (let x = 3; x <= 5; x++) g.set(x, by1, BELLY);
  const fishing = f === F_IDLE;
  const hx = fishing ? 7 : 6;
  const hy = fishing ? by1 + 1 : sleep ? by1 - 2 : by1 - 4;
  if (!sleep && !fishing) for (let y = hy + 1; y < by1 - 1; y++) g.set(6, y, HEAD);
  if (fishing) { g.set(6, by1 - 1, HEAD); g.set(6, by1, HEAD); }
  g.set(hx, hy, HEAD);
  g.set(hx + 1, hy, ACC);
  g.set(hx + 2, hy + (fishing ? 1 : 0), ACC);
  if (!fishing) g.set(hx, hy - 1, sleep ? DARK : EYE);
  return g;
}

function fish(a: AnimalDef, _v: AnimalVariant, f: number): Grid {
  const b = a.body;
  const len = num(b, "len", 6);
  const L = clamp(Math.round(len * 0.55), 3, 7);
  const g = new Grid(L + 6, 7);
  const by0 = 3;
  const by1 = 4;
  const bx0 = 3;
  const bx1 = bx0 + L - 1;
  const wag = [-1, 0, 1, 0, 0, 0][f];
  g.set(bx0 - 1, by0 + Math.min(0, wag), ACC);
  g.set(bx0 - 1, by1 + Math.max(0, wag), ACC);
  if (len >= 10) { g.set(bx0 - 2, by0 - 1 + wag, ACC); g.set(bx0 - 2, by1 + 1 + wag, ACC); }
  g.rect(bx0, by0, bx1, by1, BASE);
  for (let x = bx0; x <= bx1; x++) g.set(x, by1, BELLY);
  if (flag(b, "fin")) { const cx = Math.round((bx0 + bx1) / 2); g.set(cx, by0 - 1, ACCD); g.set(cx - 1, by0 - 1, ACCD); g.set(cx, by0 - 2, ACCD); }
  g.set(bx1 + 1, by0 + (len >= 10 ? 0 : 1), BASE);
  g.set(bx1, by0, EYE);
  if (flag(b, "teeth")) g.set(bx1 + 1, by1, WHITE);
  return g;
}

function whale(a: AnimalDef, _v: AnimalVariant, f: number): Grid {
  const L = clamp(Math.round(num(a.body, "len", 17) * 0.6), 6, 11);
  const g = new Grid(L + 7, 10);
  const by0 = 5;
  const by1 = 7;
  const bx0 = 4;
  const bx1 = bx0 + L - 1;
  const wag = [-1, 0, 1, 0, 0, 0][f];
  g.set(bx0 - 1, by0 + 1, BASE);
  g.set(bx0 - 2, by0 + wag, BASE);
  g.set(bx0 - 3, by0 - 1 + wag, BASE);
  g.set(bx0 - 2, by0 + 2 + wag, BASE);
  g.rect(bx0, by0, bx1, by1, BASE);
  g.set(bx0, by0, T);
  for (let x = bx0 + 1; x <= bx1; x++) g.set(x, by1, (x & 1) ? BELLY : LIGHT);
  g.set(bx1 - 1, by0 + 1, EYE);
  if (f === F_IDLE) {
    const sx = bx1 - 3;
    g.set(sx, by0 - 1, WHITE);
    g.set(sx, by0 - 2, WHITE);
    g.set(sx - 1, by0 - 3, WHITE);
    g.set(sx + 1, by0 - 3, WHITE);
  }
  return g;
}

function bee(_a: AnimalDef, _v: AnimalVariant, f: number): Grid {
  const g = new Grid(5, 5);
  if (f !== F_SLEEP) g.set(2, f & 1 ? 1 : 0, ACC);
  g.set(1, 2, BASE);
  g.set(2, 2, BELLY);
  g.set(3, 2, BASE);
  return g;
}

function beetle(_a: AnimalDef, _v: AnimalVariant, f: number): Grid {
  const g = new Grid(6, 5);
  g.rect(1, 1, 3, 2, BASE);
  g.set(1, 1, ACC);
  g.set(4, 2, BELLY);
  if (f !== F_SLEEP) { g.set(1 + (f & 1), 3, BELLY); g.set(3 - (f & 1), 3, BELLY); }
  return g;
}

function moth(_a: AnimalDef, _v: AnimalVariant, f: number): Grid {
  const g = new Grid(7, 6);
  const up = f === F_SLEEP ? 0 : f & 1;
  g.rect(1, 2 - up, 2, 3 - up, BASE);
  g.rect(4, 2 - up, 5, 3 - up, BASE);
  g.set(1, 2 - up, GLOW);
  g.set(5, 2 - up, GLOW);
  g.set(3, 2, BELLY);
  g.set(3, 3, BELLY);
  return g;
}

const TEMPLATES: Record<string, (a: AnimalDef, v: AnimalVariant, f: number) => Grid> = { quad, hopper, bird, wader, fish, whale, bee, beetle, moth };

/** World-scale frame of a species (same palette and frame numbering as animalFrame). */
export function microFrame(sp: number, variant: number, frame: number, winter = false): AnimalFrame {
  const a = ANIMAL[sp];
  if (!a) throw new Error(`not an animal: ${sp}`);
  const v = a.variants[Math.min(variant, a.variants.length - 1)];
  const g = TEMPLATES[String(a.body.t)](a, v, frame);
  shade(g);
  outline(g);
  const pal = paletteFor(v, winter && a.winter === "coat");
  const data = new Uint32Array(g.w * g.h);
  for (let i = 0; i < data.length; i++) data[i] = pal[g.px[i]];
  return { w: g.w, h: g.h, data };
}

/** Opaque-pixel bounding box size of a world-scale frame (for scale tests). */
export function microSize(sp: number, frame = 0): { w: number; h: number } {
  const f = microFrame(sp, 0, frame);
  let x0 = f.w, y0 = f.h, x1 = -1, y1 = -1;
  for (let y = 0; y < f.h; y++)
    for (let x = 0; x < f.w; x++)
      if (f.data[y * f.w + x] >>> 24) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  return { w: x1 - x0 + 1, h: y1 - y0 + 1 };
}
