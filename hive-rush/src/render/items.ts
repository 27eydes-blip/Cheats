/**
 * Draws the shared track items (world/items.ts): pollen, boost rings, hazards and the Wasp
 * Breach's scripted events. Items Zip has collected are skipped (World.taken).
 *
 * Hazards read as hazards: sticky dark amber with a pulsing red warning rim. Events telegraph two
 * seconds ahead with a red reticle on the exact spot they will cross the racing line.
 */
import { hash01 } from '../core/rng';
import { eventPhase, firstItemAt, ITEM, ITEMS, ZIP_AHEAD, type Item } from '../world/items';
import { segmentAt, TRACK_LENGTH, wrap, type VisibleSegment } from '../world/track';
import { packHex } from './color';
import { BLEND_ADD, BLEND_ALPHA } from './displaylist';
import { drawBox, drawStrip } from './fx';
import { drawOrb, drawRing } from './spaces';
import { bee, LOOK_WASP, LOOK_WASP_DIVE, LOOK_WASP_SIDE, RIVAL_LOOKS } from './sprites';
import { Z_MAX } from './tunnel';
import type { PropFn, World } from './world';

const INK = packHex('#24102a');
const WHITE = packHex('#ffffff');
const HONEY = [packHex('#6a2400'), packHex('#b84a00'), packHex('#ff8a00'), packHex('#ffd070')];
const WARN = packHex('#ff2a1a');
const TAU = Math.PI * 2;

/** Push every item inside a visible segment into the prop queue. */
export function pushItems(w: World, vs: VisibleSegment): void {
  const seg = vs.seg;
  // the start/finish gate of a race: a chequered ring round the tube where Zip crosses s = 0
  if (w.finishGate && seg.index === 0) {
    const z = vs.zs + ZIP_AHEAD;
    if (z > 0.4 && z < Z_MAX - 1) {
      const o = w.props.push(z, drawGate);
      w.props.d[o] = z;
    }
  }
  let i = firstItemAt(seg.start);
  for (; i < ITEMS.length; i++) {
    const it = ITEMS[i]!;
    if (it.s >= seg.end) break;
    const z = vs.zs + (it.s - seg.start);
    if (z > Z_MAX - 1) break;
    // events start before they reach their spot, and play on after Zip passes
    if (z < (it.kind === ITEM.knock || it.kind === ITEM.waspDive ? -4 : 0.5)) continue;
    if (z < vs.z0 - 3 || z > vs.z1 + 3) continue;
    if (w.taken && w.taken[it.id]) {
      if (it.kind === ITEM.pollen || it.kind === ITEM.ring || it.kind === ITEM.box) continue;
    }
    pushItem(w, it, z);
  }
}

function pushItem(w: World, it: Item, z: number): void {
  const P = w.props;
  switch (it.kind) {
    case ITEM.pollen: {
      const o = P.push(z, drawOrb);
      P.d[o] = it.x;
      P.d[o + 1] = it.y;
      P.d[o + 2] = z;
      P.d[o + 3] = it.a;
      break;
    }
    case ITEM.ring: {
      const o = P.push(z, drawRing);
      P.d[o] = it.x;
      P.d[o + 1] = it.y;
      P.d[o + 2] = z;
      P.d[o + 3] = it.r * 1.1;
      break;
    }
    case ITEM.shortcut:
      break;
    case ITEM.box:
    case ITEM.strip: {
      const o = P.push(z, it.kind === ITEM.box ? drawBox : drawStrip);
      P.d[o] = it.x;
      P.d[o + 1] = it.y;
      P.d[o + 2] = z;
      P.d[o + 3] = it.id * 0.7;
      break;
    }
    default: {
      // events are drawn at their animated depth (a dive passes in front of its spot)
      const o = P.push(Math.max(0.5, z), drawHazard, it);
      P.d[o] = z;
      break;
    }
  }
}

/** Honey Surge: a hazard is harmless sparkle to phase through, a twinkling cluster of stars. */
function sparkle(w: World, it: Item, z: number): void {
  if (z < 0.6) return;
  const t = w.view.time;
  const k = w.k(z);
  const fade = 1 - w.fogT(z);
  w.P(it.x, it.y, z);
  const cx = w.px;
  const cy = w.py;
  w.L.glow.circle(cx, cy, Math.min(40, 0.9 * k), HONEY[2]!, BLEND_ADD, Math.round(70 * fade));
  for (let j = 0; j < 6; j++) {
    const a = j * 1.047 + t * 1.7 + it.s;
    const rr = (0.25 + 0.3 * ((j * 7) % 3) / 2) * k;
    const x = cx + Math.cos(a) * rr;
    const y = cy + Math.sin(a) * rr * 0.8;
    const tw = 0.5 + 0.5 * Math.sin(t * 11 + j * 2.3 + it.s);
    const sz = Math.max(1, Math.min(6, 0.08 * k * (0.6 + tw)));
    w.L.glow.rect(x - sz * 2, y - 0.5, sz * 4, 1, WHITE, BLEND_ADD, Math.round(200 * tw * fade));
    w.L.glow.rect(x - 0.5, y - sz * 2, 1, sz * 4, WHITE, BLEND_ADD, Math.round(200 * tw * fade));
  }
}

/** A flashing red/white warning reticle on the spot an event will cross, with a "!" over it. */
function reticle(w: World, x: number, y: number, z: number, r: number, amt: number): void {
  if (amt <= 0 || z < 1) return;
  const t = w.view.time;
  const flash = Math.floor(t * 8) & 1;
  const col = flash ? WARN : WHITE;
  const list = w.L.main;
  w.hoop(list, x, y, z, r * 0.62, r, INK, INK, 12, 1);
  w.hoop(list, x, y, z, r * 0.7, r * 0.92, col, col, 12, 0);
  w.P(x, y, z);
  const k = w.k(z);
  w.L.glow.circle(w.px, w.py, Math.min(36, r * k * 1.6), WARN, BLEND_ADD, Math.round(70 * amt));
  // "!" above it
  w.P(x, y + r * 1.9, z);
  const h = Math.min(16, Math.max(5, 0.7 * k));
  const ww = Math.min(5, Math.max(2, 0.2 * k));
  list.rect(w.px - ww / 2 - 1, w.py - h - 1, ww + 2, h * 0.68 + 2, INK);
  list.rect(w.px - ww / 2, w.py - h, ww, h * 0.68, col);
  list.rect(w.px - ww / 2 - 1, w.py - h * 0.2 - 1, ww + 2, ww + 2, INK);
  list.rect(w.px - ww / 2, w.py - h * 0.2, ww, ww, col);
}

const drawHazard: PropFn = (w, d, o, ref) => {
  const it = ref as Item;
  const z = d[o]!;
  const list = w.L.main;
  const t = w.view.time;
  const hit = w.taken?.[it.id] === 2;
  if (w.surge > 0.5 && it.kind !== ITEM.knock) {
    sparkle(w, it, z);
    return;
  }
  switch (it.kind) {
    case ITEM.drip: {
      // a fat, sticky honey drip hanging on a strand, warning rim pulsing
      if (z < 0.5) return;
      const k = w.k(z);
      const wob = Math.sin(t * 4 + it.s) * 0.04;
      const top = it.y + 1.4;
      const g = 1.2 / k;
      w.quad(list, it.x - 0.07 - g, top, z, it.x + 0.07 + g, top, z, it.x + wob + 0.07 + g, it.y, z, it.x + wob - 0.07 - g, it.y, z, w.fc(INK, z), z, true);
      w.quad(list, it.x - 0.07, top, z, it.x + 0.07, top, z, it.x + wob + 0.07, it.y, z, it.x + wob - 0.07, it.y, z, w.fc(HONEY[1]!, z), z, true);
      w.P(it.x + wob, it.y, z);
      const r = Math.max(1.5, (hit ? 0.2 : 0.3) * k);
      const pulse = 0.5 + 0.5 * Math.sin(t * 9 + it.s);
      w.L.glow.circle(w.px, w.py, r * 1.9, WARN, BLEND_ADD, Math.round((40 + 50 * pulse) * (1 - w.fogT(z))));
      list.circle(w.px, w.py, r + 1.3, w.fc(INK, z));
      list.circle(w.px, w.py, r, w.fc(HONEY[1]!, z));
      list.circle(w.px - r * 0.1, w.py + r * 0.15, r * 0.7, w.fc(HONEY[2]!, z));
      list.circle(w.px - r * 0.35, w.py - r * 0.35, Math.max(1, r * 0.25), w.fc(HONEY[3]!, z));
      break;
    }
    case ITEM.geyser: {
      // the river bubbles, then a honey geyser bursts up through the racing line and falls back
      if (z < 0.5) return;
      const p = eventPhase(z, 22);
      const k = w.k(z);
      const surf = -1.4;
      // bubbles on the surface: the telegraph
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * TAU + t * 2;
        const ph = (t * 3 + i * 0.3) % 1;
        w.P(it.x + Math.cos(a) * 0.5, surf + 0.05, z + Math.sin(a) * 0.4);
        list.circle(w.px, w.py, Math.max(1, (0.1 + ph * 0.1) * k), w.fc(HONEY[3]!, z));
      }
      // eruption: rises over p 0.8..0.15, peaks through Zip's height, falls after
      const up = p > 0.8 ? 0 : p > 0.15 ? (0.8 - p) / 0.65 : Math.max(0, 1 + p * 2);
      const topY = surf + up * (it.y - surf + 0.9);
      if (up > 0.02) {
        const rr = 0.32 + 0.08 * Math.sin(t * 20);
        const g = 1.2 / k;
        w.quad(list, it.x - rr - g, surf, z, it.x + rr + g, surf, z, it.x + rr * 0.6 + g, topY, z, it.x - rr * 0.6 - g, topY, z, w.fc(INK, z), z, true);
        w.quad(list, it.x - rr, surf, z, it.x + rr, surf, z, it.x + rr * 0.6, topY, z, it.x - rr * 0.6, topY, z, w.fc(HONEY[2]!, z), z, true);
        w.quad(list, it.x - rr * 0.3, surf, z, it.x + rr * 0.1, surf, z, it.x + rr * 0.05, topY, z, it.x - rr * 0.2, topY, z, w.fc(HONEY[3]!, z), z, true);
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * Math.PI + 0.2;
          const ph = (t * 2.5 + i * 0.17) % 1;
          w.P(it.x + Math.cos(a) * ph * 1.1, topY + Math.sin(a) * ph * 0.8 - ph * ph * 1.2, z);
          list.circle(w.px, w.py, Math.max(1, 0.14 * k * (1 - ph * 0.5)), w.fc(HONEY[2]!, z));
        }
        w.P(it.x, topY, z);
        w.L.glow.circle(w.px, w.py, Math.max(3, 0.9 * k), HONEY[2]!, BLEND_ADD, 60);
      }
      reticle(w, it.x, it.y, z, 0.5, p > 0 && p < 1.4 ? Math.min(1, (1.4 - p) * 2) : 0);
      break;
    }
    case ITEM.waspDive: {
      // telegraph: reticle on the spot; the wasp swoops from high on one side, through the
      // spot exactly as Zip arrives, and out low on the other
      const p = eventPhase(z, 26);
      if (p > 1.6) return;
      reticle(w, it.x, it.y, Math.max(1, z), 0.75, p > 0 && p < 1.5 ? Math.min(1, (1.5 - p) * 1.6) : 0);
      if (p > 1.05) return;
      const side = it.a;
      const q = Math.max(-1, p);
      const wx = it.x + side * (q > 0 ? 2.6 : 5) * q;
      const wy = it.y + 3.4 * q + (q < 0 ? 1.5 * q : 0);
      const wz = Math.max(0.6, z + (q < 0 ? q * 3 : 0));
      if (wz < 0.8) return;
      // speed streak behind it
      w.P(wx, wy, wz);
      const x0 = w.px;
      const y0 = w.py;
      w.P(wx + side * 1.8, wy + 1.2, wz + 0.5);
      const k = w.k(wz);
      const sw = Math.max(1, 0.25 * k);
      const dx = x0 - w.px;
      const dy = y0 - w.py;
      const l = Math.hypot(dx, dy) || 1;
      w.xs[0] = x0 + (-dy / l) * sw;
      w.ys[0] = y0 + (dx / l) * sw;
      w.xs[1] = x0 - (-dy / l) * sw;
      w.ys[1] = y0 - (dx / l) * sw;
      w.xs[2] = w.px;
      w.ys[2] = w.py;
      w.L.glow.poly(w.xs, w.ys, 3, packHex('#ff6a1a'), packHex('#ff6a1a'), 0, BLEND_ADD, 150);
      const px = 1.3 * k;
      const frame = Math.floor(t * 34) & 3;
      if (px < 3) {
        w.bee(list, LOOK_WASP, wx, wy, wz, 1.3, 0);
        return;
      }
      w.P(wx, wy, wz);
      w.L.glow.circle(w.px, w.py, Math.min(50, px * 0.75), packHex('#ffe070'), BLEND_ADD, 70);
      w.sprite(list, bee(LOOK_WASP_DIVE, Math.min(110, Math.round(px / 4) * 4), frame, 'smile', 0, side > 0), wx, wy, wz);
      break;
    }
    case ITEM.chunk: {
      // a slab of torn wax breaks off the roof (crack glows first), falls through the line as
      // Zip arrives and smashes on the floor
      const p = eventPhase(z, 24);
      if (z < 0.5 || p > 2) return;
      const k = w.k(z);
      const roof = 5.6;
      const floor = -2.6;
      const sh = [packHex('#3a0a12'), packHex('#8a2a1a'), packHex('#d0602a'), packHex('#ffb040')];
      // crack on the roof and shadow on the floor
      const warn = p < 1.8 ? Math.min(1, (1.8 - p) * 2) : 0;
      w.P(it.x, roof - 0.05, z);
      w.L.glow.circle(w.px, w.py, Math.max(2, 0.9 * k), packHex('#ff8a1a'), BLEND_ADD, Math.round(140 * warn * (0.6 + 0.4 * Math.sin(t * 17))));
      // fall: on the roof until p=1, through the spot at p=0, smashed at the floor after
      const yC = p >= 1 ? roof - 0.6 : p >= 0 ? it.y + (roof - 0.6 - it.y) * p * p : it.y + (floor - it.y) * Math.min(1, -p * 3);
      const landed = yC <= floor + 0.4;
      w.P(it.x, floor, z);
      w.L.decal.circle(w.px, w.py, Math.max(2, 0.8 * k * (0.5 + 0.5 * (1 - Math.max(0, Math.min(1, p))))), packHex('#000000'), BLEND_ALPHA, Math.round(110 * warn));
      reticle(w, it.x, it.y, z, 0.6, p > 0 && p < 1.3 ? Math.min(1, (1.3 - p) * 2) : 0);
      if (!landed) {
        const spin = t * 3 + it.s;
        const R = 0.55;
        for (let i = 0; i < 5; i++) {
          const a = spin + (i * TAU) / 5 + (i & 1) * 0.3;
          const rr = R * (i & 1 ? 0.8 : 1.05);
          w.P(it.x + Math.cos(a) * rr, yC + Math.sin(a) * rr, z);
          w.xs[i] = w.px;
          w.ys[i] = w.py;
        }
        // the ink outline first (the shape spread 1.4 px), then the shape: the outline is built
        // in place and the shape restored, no subarray views
        const mx = (w.xs[0]! + w.xs[2]!) / 2;
        for (let i = 0; i < 5; i++) {
          w.xs[i + 5] = w.xs[i]!;
          w.xs[i] = w.xs[i]! + Math.sign(w.xs[i]! - mx) * 1.4;
        }
        list.poly(w.xs, w.ys, 5, w.fc(INK, z));
        for (let i = 0; i < 5; i++) w.xs[i] = w.xs[i + 5]!;
        list.poly(w.xs, w.ys, 5, w.fc(sh[1]!, z));
        w.P(it.x - 0.12, yC + 0.12, z);
        list.circle(w.px, w.py, Math.max(1, 0.22 * k), w.fc(sh[2]!, z));
      } else {
        // smashed: chunks and embers bursting along the floor
        const age = Math.min(1, -p * 3 - 1);
        for (let i = 0; i < 10; i++) {
          const a = (i / 10) * Math.PI + hash01(i, 1, 9) * 0.3;
          const sp = 0.8 + hash01(i, 2, 9) * 1.6;
          const ex = it.x + Math.cos(a) * sp * (0.4 + age);
          const ey = floor + Math.sin(a) * sp * (0.4 + age) * (1.2 - age);
          w.P(ex, ey, z + (hash01(i, 3, 9) - 0.5));
          list.circle(w.px, w.py, Math.max(1, 0.14 * k), w.fc(sh[i & 1 ? 1 : 2]!, z));
        }
        w.P(it.x, floor + 0.2, z);
        w.L.glow.circle(w.px, w.py, Math.max(3, 1.4 * k * (1 - age * 0.5)), packHex('#ff8a1a'), BLEND_ADD, Math.round(120 * (1 - age)));
      }
      break;
    }
    case ITEM.knock: {
      // a wasp catches a rival from behind and slams it into the wall: spin, sparks, stars
      const p = eventPhase(z, 30);
      if (p > 1.2 || p < -0.25) return;
      const k0 = w.k(Math.max(0.8, z));
      // before contact (p > 0.45): rival flies ahead along its line, wasp closing from behind
      const contact = 0.45;
      let rx = it.x;
      let ry = it.y + Math.sin(t * 5) * 0.1;
      let rz = z;
      let spin = 0;
      if (p < contact) {
        const f = Math.min(1, (contact - p) / 0.3);
        rx = it.x + f * 2.6;
        ry = it.y - f * 0.6;
        rz = z + f * 1.5;
        spin = f * 9;
      }
      if (rz > 0.8) {
        const look = RIVAL_LOOKS[1]!;
        const px = 0.32 * w.k(rz);
        const frame = Math.floor(t * 26) & 3;
        if (px >= 3) {
          const spr = bee(look, Math.min(60, px), frame, spin > 0 ? 'wide' : 'smile', t);
          w.P(rx, ry, rz);
          const dx = Math.round(Math.sin(spin) * px * 0.15);
          list.sprite(spr, Math.round(w.px - spr.w / 2 + dx), Math.round(w.py - spr.h / 2));
        }
        if (p < contact) {
          // impact stars and sparks
          for (let i = 0; i < 6; i++) {
            const a = t * 6 + (i * TAU) / 6;
            w.P(rx + Math.cos(a) * 0.45, ry + 0.4 + Math.sin(a) * 0.15, rz);
            w.L.glow.circle(w.px, w.py, Math.max(1.5, 0.07 * w.k(rz)), packHex('#fff070'), BLEND_ADD, 220);
          }
          if (p > contact - 0.12) {
            w.P(rx, ry, rz);
            w.L.glow.circle(w.px, w.py, 0.9 * w.k(rz), WHITE, BLEND_ADD, 160);
          }
        }
      }
      // the wasp: closes in from behind-left, hits, peels away up
      const wq = p - contact;
      const wx = it.x - 1.6 * Math.max(0, wq) * 3 + (wq < 0 ? -wq * 4 : 0);
      const wy = it.y + 0.2 + (wq < 0 ? -wq * 5 : 0);
      const wz = z - Math.max(0, wq) * 6 + (wq < 0 ? -wq * 4 : 0);
      if (wz > 0.8) {
        const px = 0.8 * w.k(wz);
        if (px >= 3) w.sprite(list, bee(LOOK_WASP_SIDE, Math.min(80, px), Math.floor(t * 34) & 3, 'smile', 0, false), wx, wy, wz);
        else w.bee(list, LOOK_WASP, wx, wy, wz, 0.8, 0);
      }
      void k0;
      break;
    }
    default:
      break;
  }
};

/** Absolute s of the camera's current lap position of an item (for the sim). */
export function itemZ(it: Item, camS: number): number {
  const d = it.s - wrap(camS);
  return d < -TRACK_LENGTH / 2 ? d + TRACK_LENGTH : d;
}

export { segmentAt, ZIP_AHEAD };

/** Chequered start/finish ring: two rows of alternating black and white round the tube wall. */
const drawGate: PropFn = (w, d, o) => {
  const z = d[o]!;
  const list = w.L.main;
  const N = 18;
  const rows = [0.8, 0.9, 1.0];
  for (let r = 0; r < 2; r++) {
    for (let k = 0; k < N; k++) {
      const a0 = (k / N) * TAU;
      const a1 = ((k + 1) / N) * TAU;
      const r0 = rows[r]!;
      const r1 = rows[r + 1]!;
      const col = (k + r) & 1 ? packHex('#ffffff') : packHex('#14080c');
      w.quad(list, Math.cos(a0) * r0, Math.sin(a0) * r0, z, Math.cos(a1) * r0, Math.sin(a1) * r0, z, Math.cos(a1) * r1, Math.sin(a1) * r1, z, Math.cos(a0) * r1, Math.sin(a0) * r1, z, w.fc(col, z), z, true);
    }
  }
  w.P(0, 0.95, z);
  w.L.glow.circle(w.px, w.py, Math.min(60, 0.5 * w.k(z)), packHex('#ffffff'), BLEND_ADD, 60);
};
