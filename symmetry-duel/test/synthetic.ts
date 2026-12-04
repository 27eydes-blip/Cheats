import { BROWS, EYE_RINGS, FACE_EDGES, FEATURE_PAIRS, MIDLINE, PUPILS } from "../src/core/landmarks";
import type { Point } from "../src/core/types";

/** Small deterministic PRNG so tests are repeatable. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const CENTRES: Record<keyof typeof FEATURE_PAIRS, Point> = {
  eyes: { x: -0.5, y: 0 },
  brows: { x: -0.5, y: -0.38 },
  nostrils: { x: -0.17, y: 0.55 },
  mouth: { x: -0.28, y: 0.95 },
  jaw: { x: -0.8, y: 0.8 },
};

/**
 * A synthetic face in the aligned frame (pupils at x = -0.5 and 0.5, y = 0) where every
 * landmark pair is an exact mirror image across x = 0. Unit = inter-pupillary distance.
 */
export function perfectAlignedFace(seed = 1): Point[] {
  const rand = mulberry32(seed);
  const pts: Point[] = Array.from({ length: 478 }, () => ({ x: 0, y: 0.4 }));
  const setPair = (r: number, l: number, p: Point) => {
    pts[r] = { x: p.x, y: p.y };
    pts[l] = { x: -p.x, y: p.y };
  };
  const jitter = (c: Point, s: number) => ({
    x: Math.min(-0.02, c.x + (rand() - 0.5) * s),
    y: c.y + (rand() - 0.5) * s,
  });
  EYE_RINGS[0].forEach((r, k) => setPair(r, EYE_RINGS[1][k], jitter(CENTRES.eyes, 0.3)));
  BROWS[0].forEach((r, k) => setPair(r, BROWS[1][k], jitter(CENTRES.brows, 0.3)));
  for (const key of Object.keys(FEATURE_PAIRS) as (keyof typeof FEATURE_PAIRS)[]) {
    for (const [r, l] of FEATURE_PAIRS[key]) setPair(r, l, jitter(CENTRES[key], 0.3));
  }
  setPair(FACE_EDGES[0], FACE_EDGES[1], { x: -0.95, y: 0.25 });
  setPair(PUPILS[0], PUPILS[1], { x: -0.5, y: 0 });
  pts[MIDLINE.noseTip] = { x: 0, y: 0.5 };
  pts[MIDLINE.noseBridge] = { x: 0, y: 0 };
  pts[MIDLINE.forehead] = { x: 0, y: -0.9 };
  pts[MIDLINE.chin] = { x: 0, y: 1.55 };
  pts[MIDLINE.upperLip] = { x: 0, y: 0.9 };
  return pts;
}

/** Places an aligned face into an image: scale (IPD in px), roll (degrees), centre. */
export function placeFace(aligned: Point[], ipd: number, rollDeg: number, centre: Point): Point[] {
  const a = (rollDeg * Math.PI) / 180;
  const c = Math.cos(a);
  const s = Math.sin(a);
  return aligned.map((p) => ({
    x: centre.x + (p.x * c - p.y * s) * ipd,
    y: centre.y + (p.x * s + p.y * c) * ipd,
  }));
}

export function normalize(points: Point[], w: number, h: number) {
  return points.map((p) => ({ x: p.x / w, y: p.y / h, z: 0 }));
}
