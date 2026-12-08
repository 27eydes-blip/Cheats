/**
 * The race track: a loop of SPACES (data/track.json). Comb corridors are short connectors; the
 * other kinds are big open spaces with their own shape, palette and set dressing. Everything here
 * is a pure function of track distance s, so the sim, renderer and tests agree.
 */
import trackData from '../data/track.json';

export const SPACE_KINDS = ['corridor', 'chamber', 'river', 'drop', 'nursery', 'outside', 'breach', 'royal'] as const;
export type SpaceKind = (typeof SPACE_KINDS)[number];

export interface SegmentDef {
  kind: SpaceKind;
  len: number;
  zone: string;
  name?: string;
  fork?: boolean;
  radius?: number;
  bend?: number;
}

export interface Segment extends SegmentDef {
  index: number;
  start: number;
  end: number;
  /** corridors are tubes drawn by the tunnel renderer; everything else is an open space */
  open: boolean;
  radius: number;
  bend: number;
  /** which hole of a fork the attract pilot takes: -1 the wide safe hole (left), +1 the narrow shortcut (right) */
  forkSide: number;
}

interface TrackFile {
  cruise: number;
  boost: number;
  segments: SegmentDef[];
}

const file = trackData as unknown as TrackFile;
export const CRUISE = file.cruise;
export const BOOST = file.boost;

let acc = 0;
export const SEGMENTS: Segment[] = file.segments.map((d, index) => {
  const s: Segment = {
    ...d,
    index,
    start: acc,
    end: acc + d.len,
    open: d.kind !== 'corridor',
    radius: d.radius ?? 1,
    bend: d.bend ?? 1,
    forkSide: d.fork ? (index % 4 === 1 ? 1 : -1) : 0,
  };
  acc += d.len;
  return s;
});
export const TRACK_LENGTH = acc;

export const wrap = (s: number): number => ((s % TRACK_LENGTH) + TRACK_LENGTH) % TRACK_LENGTH;

/** Segment containing track distance s (wraps). */
export function segmentAt(s: number): Segment {
  const sm = wrap(s);
  let lo = 0;
  let hi = SEGMENTS.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (SEGMENTS[mid]!.start <= sm) lo = mid;
    else hi = mid - 1;
  }
  return SEGMENTS[lo]!;
}

/** Absolute (unwrapped) start of the segment containing s. */
export function segmentStartAbs(s: number): number {
  const seg = segmentAt(s);
  return s - (wrap(s) - seg.start);
}

export interface VisibleSegment {
  seg: Segment;
  /** segment range relative to the camera, clipped to [0, zMax] */
  z0: number;
  z1: number;
  /** unclipped start / end relative to the camera */
  zs: number;
  ze: number;
}

/** Segments overlapping [s, s + zMax], nearest first. */
export function visibleSegments(s: number, zMax: number, out: VisibleSegment[]): VisibleSegment[] {
  out.length = 0;
  let base = segmentStartAbs(s);
  let seg = segmentAt(s);
  for (let guard = 0; guard < 8; guard++) {
    const zs = base - s;
    const ze = zs + seg.len;
    out.push({ seg, z0: Math.max(0, zs), z1: Math.min(zMax, ze), zs, ze });
    if (ze >= zMax) break;
    base += seg.len;
    seg = SEGMENTS[(seg.index + 1) % SEGMENTS.length]!;
  }
  return out;
}

const smooth = (t: number): number => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

/**
 * 0 inside corridors, 1 inside open spaces, eased over `ramp` metres either side of every
 * corridor/space boundary. Drives the pilot (tube orbit vs free flight) and the camera.
 */
export function opennessAt(s: number, ramp = 6): number {
  const seg = segmentAt(s);
  const u = wrap(s) - seg.start;
  const here = seg.open ? 1 : 0;
  const prev = SEGMENTS[(seg.index - 1 + SEGMENTS.length) % SEGMENTS.length]!;
  const next = SEGMENTS[(seg.index + 1) % SEGMENTS.length]!;
  if (u < ramp && (prev.open ? 1 : 0) !== here) return here + ((prev.open ? 1 : 0) - here) * (0.5 - 0.5 * smooth(u / ramp));
  if (seg.len - u < ramp && (next.open ? 1 : 0) !== here) return here + ((next.open ? 1 : 0) - here) * (0.5 - 0.5 * smooth((seg.len - u) / ramp));
  return here;
}

/** Smoothly blended per-segment scalar (radius, bend) with a `ramp` metre blend at boundaries. */
export function trackScalar(s: number, key: 'radius' | 'bend', ramp = 8): number {
  const seg = segmentAt(s);
  const u = wrap(s) - seg.start;
  const v = seg[key];
  if (u < ramp) {
    const prev = SEGMENTS[(seg.index - 1 + SEGMENTS.length) % SEGMENTS.length]!;
    return v + (prev[key] - v) * (0.5 - 0.5 * smooth(u / ramp));
  }
  if (seg.len - u < ramp) {
    const next = SEGMENTS[(seg.index + 1) % SEGMENTS.length]!;
    return v + (next[key] - v) * (0.5 - 0.5 * smooth((seg.len - u) / ramp));
  }
  return v;
}

/** A point of interest per space for art review / attract: a little past the middle. */
export function heroPoint(seg: Segment): number {
  return seg.start + seg.len * 0.42;
}
