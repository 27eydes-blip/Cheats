/**
 * The racing line through every space, as a pure function of track distance: where the attract
 * pilot, the rivals and the pickups fly. Open spaces weave; every space eases onto the corridor
 * line (low in the tube) near its mouths so tube and open flight join without a jump.
 */
import { segmentAt, wrap, type Segment } from './track';

/** where a bee flies in a corridor: low in the tube */
export const TUBE_Y = -0.46;

const TAU = Math.PI * 2;
const smooth = (t: number): number => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

export interface XY {
  x: number;
  y: number;
}

/** Raw (un-eased) line of a space at local distance u. */
export function spaceLine(seg: Segment, u: number, out: XY): XY {
  let x = 0;
  let y = TUBE_Y;
  switch (seg.kind) {
    case 'chamber':
      // low over the floor (-7) so the stripes rush past underneath
      x = 2.6 * Math.sin((TAU * u) / 24);
      y = -4.4 + 0.8 * Math.sin((TAU * u) / 37 + 1);
      break;
    case 'river':
      x = 1.3 * Math.sin((TAU * u) / 18);
      y = -0.9 + 0.08 * Math.sin((TAU * u) / 7);
      break;
    case 'drop':
      x = 0.9 * Math.sin((TAU * u) / 30);
      y = 0.9 * Math.cos((TAU * u) / 30) - 0.9;
      break;
    case 'nursery':
      x = 1.5 * Math.sin((TAU * u) / 20);
      y = -0.75 + 0.3 * Math.sin((TAU * u) / 15);
      break;
    case 'outside':
      // skimming the meadow (-3): flower heads flick past just below
      x = 3.2 * Math.sin((TAU * u) / 34);
      y = -1.5 + 0.5 * Math.sin((TAU * u) / 26 - 0.6);
      break;
    case 'breach':
      x = 1.9 * Math.sin((TAU * u) / 21);
      y = -1.3 + 0.35 * Math.sin((TAU * u) / 11);
      break;
    case 'royal':
      x = 1.3 * Math.sin((TAU * u) / 28);
      y = -0.85 + 0.2 * Math.sin((TAU * u) / 13);
      break;
    default:
      break;
  }
  out.x = x;
  out.y = y;
  return out;
}

/** How far the line has eased away from the corridor line (0 at mouths, 1 in the open). */
export function lineEase(seg: Segment, u: number): number {
  if (!seg.open) return 0;
  return Math.min(smooth(u / 14), smooth((seg.len - u) / (seg.fork ? 30 : 16)));
}

export function flightLine(s: number, out: XY): XY {
  const seg = segmentAt(s);
  const u = wrap(s) - seg.start;
  spaceLine(seg, u, out);
  const e = lineEase(seg, u);
  out.x *= e;
  out.y = TUBE_Y + (out.y - TUBE_Y) * e;
  return out;
}
