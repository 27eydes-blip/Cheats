/**
 * Everything on the track Zip can touch: pollen, boost rings, hazards, the Wasp Breach's scripted
 * events and the fork shortcuts. One deterministic list (pure function of the track data), shared
 * by the renderer (what to draw) and the race sim (what Zip collected or hit), so they can never
 * disagree about where something is.
 *
 * Positions: `s` is absolute track distance; x, y are cross-section metres, the same units the
 * pilot and the projection use (tube coordinates in corridors, world coordinates in open spaces).
 *
 * Scripted events (wasp dives, the falling wax chunk) are animated by the camera's distance to
 * them, and every animation converges on the item's own (s, x, y) at the moment Zip arrives. So
 * they telegraph well ahead, always play the same way whatever your speed, and the collision is
 * simply "were you on that spot".
 */
import { lineEase, spaceLine, TUBE_Y, type XY } from './flight';
import { APOTHEM } from './geometry';
import { SEGMENTS, TRACK_LENGTH, type Segment } from './track';

export const ITEM = {
  pollen: 0,
  ring: 1,
  /** a honey drip hanging in the way (corridors, chamber, nursery) */
  drip: 2,
  /** a honey geyser bursting out of the river */
  geyser: 3,
  /** a wasp diving across the racing line (breach event) */
  waspDive: 4,
  /** a chunk of torn wax falling from the roof (breach event) */
  chunk: 5,
  /** a wasp knocking a rival into the wall (breach event, visual only) */
  knock: 6,
  /** the shortcut hole of a fork */
  shortcut: 7,
  /** an item box: a glowing honey cell with one random power-up (Run 4) */
  box: 8,
  /** a wall-ride boost strip on a corridor wall: ride the wall over it for a burst (Run 4) */
  strip: 9,
} as const;
export type ItemKind = (typeof ITEM)[keyof typeof ITEM];

export interface Item {
  id: number;
  kind: ItemKind;
  s: number;
  x: number;
  y: number;
  /** touch radius (m) */
  r: number;
  /** per-kind extra: side of a dive (-1/1), chain index of pollen, fork segment index... */
  a: number;
}

export const HAZARD_KINDS: ReadonlySet<number> = new Set([ITEM.drip, ITEM.geyser, ITEM.waspDive, ITEM.chunk]);

/** Where Zip is relative to the camera (the camera trails him by this much). */
export const ZIP_AHEAD = 1.3;

/** Side of the shortcut hole at a fork's far wall (+1 right, -1 left) and its x offset. */
export function shortcutSide(seg: Segment): number {
  return seg.index % 4 === 1 ? 1 : -1;
}
export const SHORTCUT_X = 4.3;
export const SHORTCUT_Y = 0.1;
/** the Great Chamber's honey curtain: metres in, its centre's offset right of the line, half-width */
export const CURTAIN_U = 46;
export const CURTAIN_X = 3.5;
export const CURTAIN_HALF = 1.5;

/** metres a shortcut saves */
export const SHORTCUT_GAIN = 24;

const line: XY = { x: 0, y: 0 };
function lineAtU(seg: Segment, u: number): XY {
  spaceLine(seg, u, line);
  const e = lineEase(seg, u);
  line.x *= e;
  line.y = TUBE_Y + (line.y - TUBE_Y) * e;
  return line;
}

const tubeR = (rho: number): number => rho * APOTHEM;

function build(): Item[] {
  const out: Item[] = [];
  const add = (kind: ItemKind, s: number, x: number, y: number, r: number, a = 0): void => {
    out.push({ id: out.length, kind, s, x, y, r, a });
  };
  let chain = 0;
  let corr = 0;
  for (const seg of SEGMENTS) {
    const L = seg.len;
    const s0 = seg.start;
    if (!seg.open) {
      // a pollen spiral sweeping round the tube: follow it with the finger to collect it
      const ph = seg.index * 1.7;
      for (let u = 14; u <= 54; u += 2.6) {
        const th = -Math.PI / 2 + 1.9 * Math.sin(u * 0.09 + ph);
        add(ITEM.pollen, s0 + u, Math.cos(th) * tubeR(0.55), Math.sin(th) * tubeR(0.55), 0.42, chain++);
      }
      // a boost ring low in the tube in every other corridor
      if (seg.index % 4 === 2) add(ITEM.ring, s0 + 62, 0, TUBE_Y, 0.62);
      // Run 4: an item-box row across the tube floor at the mouth of every other corridor, and
      // a wall-ride strip up one wall of the others (a = the wall angle)
      corr++;
      if (corr % 2 === 1) {
        for (const d of [-0.85, 0, 0.85]) {
          const th = -Math.PI / 2 + d;
          add(ITEM.box, s0 + 7, Math.cos(th) * tubeR(0.5), Math.sin(th) * tubeR(0.5), 0.6);
        }
      } else {
        const side = corr % 4 === 0 ? 1 : -1;
        const th = -Math.PI / 2 + side * 1.3;
        for (let u = 16; u <= 30; u += 2) add(ITEM.strip, s0 + u, Math.cos(th) * tubeR(0.8), Math.sin(th) * tubeR(0.8), 0.7, th);
      }
      // a sticky honey drip well across the tube from the spiral, early enough that you are still
      // free to orbit (near the mouth Zip is eased to the bottom to thread the hole, so a drip
      // there could not be dodged: playtest round 21)
      if (seg.index > 0) {
        const du = 33;
        const ths = -Math.PI / 2 + 1.9 * Math.sin(du * 0.09 + ph);
        const th = ths + Math.PI * 0.65 * (Math.sin(du * 0.09 + ph) >= 0 ? -1 : 1);
        add(ITEM.drip, s0 + du, Math.cos(th) * tubeR(0.55), Math.sin(th) * tubeR(0.55), 0.45);
      }
      continue;
    }
    // boost rings on the racing line
    for (const f of [0.38, 0.72]) {
      const u = Math.round(L * f);
      const p = lineAtU(seg, u);
      add(ITEM.ring, s0 + u, p.x, p.y, 0.95);
    }
    // two weaving pollen trails, swinging off the line: steer to get them
    for (const [fa, fb, amp, ph] of [
      [0.12, 0.33, 1.9, 0],
      [0.48, 0.66, 1.7, 2],
      [0.78, 0.9, 1.5, 4],
    ] as const) {
      if (seg.fork && fa > 0.7) continue;
      for (let u = L * fa; u <= L * fb; u += 1.9) {
        const p = lineAtU(seg, u);
        const o = amp * Math.sin(u * 0.16 + ph + seg.index);
        add(ITEM.pollen, s0 + u, p.x + o, p.y + 0.15 * Math.cos(u * 0.2), 0.45, chain++);
      }
    }
    // Run 4: an item-box row across the racing line
    {
      const u = Math.round(L * 0.45);
      const p = lineAtU(seg, u);
      for (const dx of [-1.7, 0, 1.7]) add(ITEM.box, s0 + u, p.x + dx, p.y, 0.7);
    }
    switch (seg.kind) {
      case 'chamber':
      case 'nursery':
        for (const f of [0.56, 0.86]) {
          const u = L * f;
          const p = lineAtU(seg, u);
          add(ITEM.drip, s0 + u, p.x + (f > 0.7 ? -0.35 : 0.35), p.y + 0.1, 0.55);
        }
        break;
      case 'river':
        for (const [f, dx] of [
          [0.3, 0.5],
          [0.52, -0.6],
          [0.84, 0.4],
        ] as const) {
          const u = L * f;
          const p = lineAtU(seg, u);
          add(ITEM.geyser, s0 + u, p.x + dx, p.y, 0.6);
        }
        break;
      case 'breach': {
        // the scripted wasp breach: dive, falling chunk, rival knocked out, second dive
        const ev = (u: number, kind: ItemKind, dx: number, a: number, r: number): void => {
          const p = lineAtU(seg, u);
          add(kind, s0 + u, p.x + dx, p.y + (kind === ITEM.knock ? 0.7 : 0), r, a);
        };
        ev(28, ITEM.waspDive, 0, 1, 0.65);
        ev(62, ITEM.chunk, 0.45, 0, 0.7);
        ev(92, ITEM.knock, 1.4, 0, 0);
        ev(104, ITEM.waspDive, -0.2, -1, 0.65);
        break;
      }
      default:
        break;
    }
    if (seg.fork) {
      // pollen trails into both holes over the last 40 m; the shortcut hole itself
      const side = shortcutSide(seg);
      for (let u = L - 40; u <= L - 6; u += 2.2) {
        const p = lineAtU(seg, u);
        add(ITEM.pollen, s0 + u, p.x * 0.6, p.y + 0.1, 0.45, chain++);
        const f = (u - (L - 40)) / 34;
        add(ITEM.pollen, s0 + u, p.x + (side * SHORTCUT_X - p.x) * f, p.y + (SHORTCUT_Y - p.y) * f, 0.45, chain++);
      }
      // triggers a few metres before the wall, while Zip is still flying free of the tube blend
      add(ITEM.shortcut, s0 + L - 6, side * SHORTCUT_X, SHORTCUT_Y, 1.0, seg.index);
      // Run 4, risk vs reward: the fast route also carries item boxes and two drips across it;
      // the safe route along the line has neither
      for (const [f, kind, dx] of [
        [0.3, ITEM.box, 0],
        [0.48, ITEM.drip, 0.3],
        [0.66, ITEM.box, 0],
        [0.82, ITEM.drip, -0.3],
      ] as const) {
        const u = L - 40 + 34 * f;
        const p = lineAtU(seg, u);
        add(kind, s0 + u, p.x + (side * SHORTCUT_X - p.x) * f + dx, p.y + (SHORTCUT_Y - p.y) * f + 0.1, kind === ITEM.box ? 0.7 : 0.5);
      }
    }
  }
  out.sort((a, b) => a.s - b.s);
  out.forEach((it, i) => (it.id = i));
  return out;
}

export const ITEMS: readonly Item[] = build();

/** Index of the first item with s >= x (items are sorted by s; x in [0, TRACK_LENGTH)). */
export function firstItemAt(x: number): number {
  let lo = 0;
  let hi = ITEMS.length;
  while (lo < hi) {
    const m = (lo + hi) >> 1;
    if (ITEMS[m]!.s < x) lo = m + 1;
    else hi = m;
  }
  return lo;
}

/**
 * Event animation phase from the camera's distance to an item: 1 at `lead` m before Zip reaches
 * it, 0 at the moment he does, negative after.
 */
export function eventPhase(zItem: number, lead: number): number {
  return (zItem - ZIP_AHEAD) / lead;
}

export { TRACK_LENGTH };
