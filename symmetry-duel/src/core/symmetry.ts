/**
 * Symmetry math. Pure functions with no DOM or MediaPipe dependency so they can be
 * unit tested in Node.
 *
 * Method:
 *  1. Find the two pupils. The midpoint between them is the origin; the line between
 *     them sets the head roll, which we rotate away. Distances are divided by the
 *     inter-pupillary distance (IPD) so photo size does not matter.
 *  2. In that aligned frame the facial midline is the vertical line x = 0. Mirroring a
 *     point across it maps (x, y) to (-x, y).
 *  3. For every landmark pair (e.g. left and right mouth corner), mirror one point and
 *     measure how far it lands from its partner. A perfect mirror image gives 0.
 *  4. Average those distances per feature, map each to 0-100 and take a weighted mean.
 */
import {
  BROWS,
  EYE_RINGS,
  FACE_EDGES,
  FEATURE_LABELS,
  FEATURE_PAIRS,
  FEATURE_WEIGHTS,
  MIDLINE,
  PUPILS,
} from "./landmarks";
import type {
  Analysis,
  FeatureKey,
  FeatureResult,
  Point,
  PoseInfo,
  QualityIssue,
} from "./types";

export const ANALYSIS_VERSION = 1;

/** A landmark as MediaPipe returns it: x and y are 0-1 fractions of width and height. */
export interface NormalizedLandmark {
  x: number;
  y: number;
  z?: number;
}

export interface Point3 extends Point {
  z: number;
}

/** Grayscale image, one byte (0-255) per pixel. */
export interface GrayImage {
  width: number;
  height: number;
  data: Uint8ClampedArray | Uint8Array;
}

/** Error (in IPD units) at which a feature's score falls to about 37 (= 100/e). */
export const FEATURE_TOLERANCE: Record<FeatureKey, number> = {
  eyes: 0.06,
  brows: 0.08,
  nostrils: 0.06,
  mouth: 0.08,
  jaw: 0.12,
};

export const LIMITS = {
  maxRollDeg: 12,
  maxYawDeg: 15,
  maxPitchDeg: 22,
  /** Minimum IPD as a fraction of the longer image side. */
  minIpdFraction: 0.06,
  /** Minimum IPD in pixels, whatever the image size. */
  minIpdPx: 24,
  blinkClosed: 0.55,
  blinkAsymmetry: 0.45,
  minLightRatio: 0.55,
  glassesEdgeRatio: 2.6,
  glassesMinEdge: 14,
};

const RAD = 180 / Math.PI;

/** Converts MediaPipe's normalized landmarks to pixels. z uses the x scale, as MediaPipe documents. */
export function toPixels(lms: NormalizedLandmark[], width: number, height: number): Point3[] {
  return lms.map((p) => ({ x: p.x * width, y: p.y * height, z: (p.z ?? 0) * width }));
}

/** The coordinate frame centred between the pupils, rotated to undo head roll, scaled by IPD. */
export interface Frame {
  origin: Point;
  /** Roll angle of the eye line in radians, in (-pi/2, pi/2]. */
  angle: number;
  ipd: number;
  toAligned(p: Point): Point;
  fromAligned(p: Point): Point;
}

export function makeFrame(a: Point, b: Point): Frame {
  // Orient the eye line so it points to the right of the image; this keeps the frame
  // upright for both normal and selfie-mirrored photos.
  let dx = b.x - a.x;
  let dy = b.y - a.y;
  if (dx < 0) {
    dx = -dx;
    dy = -dy;
  }
  const ipd = Math.hypot(dx, dy);
  const angle = Math.atan2(dy, dx);
  const origin = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const s = ipd > 0 ? ipd : 1;
  return {
    origin,
    angle,
    ipd,
    toAligned(p) {
      const px = p.x - origin.x;
      const py = p.y - origin.y;
      return { x: (px * cos + py * sin) / s, y: (-px * sin + py * cos) / s };
    },
    fromAligned(p) {
      const x = p.x * s;
      const y = p.y * s;
      return { x: origin.x + x * cos - y * sin, y: origin.y + x * sin + y * cos };
    },
  };
}

export function frameFromLandmarks(points: Point[]): Frame {
  return makeFrame(points[PUPILS[0]], points[PUPILS[1]]);
}

/** Distance between point a mirrored across the midline (x = 0) and its partner b, both aligned. */
export function mirrorDistance(a: Point, b: Point): number {
  return Math.hypot(a.x + b.x, a.y - b.y);
}

export function featureScore(error: number, tolerance: number): number {
  return 100 * Math.exp(-Math.max(0, error) / tolerance);
}

export interface SymmetryResult {
  score: number;
  features: FeatureResult[];
  frame: Frame;
}

/** Scores the symmetry of a full 478-point landmark set given in pixels. */
export function computeSymmetry(points: Point[]): SymmetryResult {
  const frame = frameFromLandmarks(points);
  const aligned = points.map((p) => frame.toAligned(p));
  const features: FeatureResult[] = [];
  let total = 0;
  let weightSum = 0;
  for (const key of Object.keys(FEATURE_PAIRS) as FeatureKey[]) {
    const pairs = FEATURE_PAIRS[key];
    let sum = 0;
    for (const [i, j] of pairs) sum += mirrorDistance(aligned[i], aligned[j]);
    const error = sum / pairs.length;
    const score = featureScore(error, FEATURE_TOLERANCE[key]);
    features.push({ key, label: FEATURE_LABELS[key], error, score });
    total += score * FEATURE_WEIGHTS[key];
    weightSum += FEATURE_WEIGHTS[key];
  }
  return { score: total / weightSum, features, frame };
}

/**
 * Estimates head pose from landmarks. Roll comes from the eye line. Yaw and pitch
 * combine MediaPipe's relative depth (z) with where the nose tip sits between the
 * face edges, which is a rough but dependable signal on frontal photos.
 */
export function estimatePose(points: Point3[]): PoseInfo {
  const frame = frameFromLandmarks(points);
  const roll = frame.angle * RAD;
  const al = (i: number) => frame.toAligned(points[i]);

  const edgeA = al(FACE_EDGES[0]);
  const edgeB = al(FACE_EDGES[1]);
  const nose = al(MIDLINE.noseTip);
  const left = Math.min(edgeA.x, edgeB.x);
  const right = Math.max(edgeA.x, edgeB.x);
  const dl = nose.x - left;
  const dr = right - nose.x;
  // On a turned head the nose tip shifts towards one face edge; ~0.6 of the half-width
  // per unit of sin(yaw) for typical proportions.
  const ratio = dl + dr > 0 ? (dl - dr) / (dl + dr) : 0;
  const noseYaw = Math.asin(clamp(ratio / 0.6, -1, 1)) * RAD;

  const hasDepth = points.some((p) => p.z !== 0);
  let yaw = noseYaw;
  let pitch = 0;
  if (hasDepth) {
    const pa = points[FACE_EDGES[0]];
    const pb = points[FACE_EDGES[1]];
    const [l, r] = pa.x <= pb.x ? [pa, pb] : [pb, pa];
    const depthYaw = Math.atan2(r.z - l.z, Math.hypot(r.x - l.x, r.y - l.y)) * RAD;
    yaw = (noseYaw + depthYaw) / 2;
    const top = points[MIDLINE.forehead];
    const chin = points[MIDLINE.chin];
    pitch = Math.atan2(chin.z - top.z, Math.hypot(chin.x - top.x, chin.y - top.y)) * RAD;
  }
  return { roll, yaw, pitch, ipd: frame.ipd };
}

export function poseIssues(pose: PoseInfo, width: number, height: number): QualityIssue[] {
  const issues: QualityIssue[] = [];
  const minIpd = Math.max(LIMITS.minIpdPx, LIMITS.minIpdFraction * Math.max(width, height));
  if (pose.ipd < minIpd) {
    issues.push({
      code: "too-small",
      severity: "hard",
      message: "The face is too small in the photo. Move closer or crop the photo.",
    });
  }
  if (Math.abs(pose.roll) > LIMITS.maxRollDeg) {
    issues.push({
      code: "tilted",
      severity: "hard",
      message: `The head is tilted about ${Math.round(Math.abs(pose.roll))}°. Hold the head level.`,
    });
  }
  if (Math.abs(pose.yaw) > LIMITS.maxYawDeg) {
    issues.push({
      code: "turned",
      severity: "hard",
      message: "The head is turned to the side. Face the camera straight on.",
    });
  }
  if (Math.abs(pose.pitch) > LIMITS.maxPitchDeg) {
    issues.push({
      code: "pitched",
      severity: "hard",
      message: "The head is tipped up or down. Look straight into the camera.",
    });
  }
  return issues;
}

export function blinkIssues(blendshapes: Record<string, number> | undefined): QualityIssue[] {
  if (!blendshapes) return [];
  const l = blendshapes.eyeBlinkLeft;
  const r = blendshapes.eyeBlinkRight;
  if (l === undefined || r === undefined) return [];
  if (l > LIMITS.blinkClosed && r > LIMITS.blinkClosed) {
    return [{ code: "eyes-closed", severity: "hard", message: "The eyes look closed." }];
  }
  if (Math.abs(l - r) > LIMITS.blinkAsymmetry && Math.max(l, r) > LIMITS.blinkClosed) {
    return [
      {
        code: "eye-covered",
        severity: "soft",
        message: "One eye looks closed or covered, maybe by hair.",
      },
    ];
  }
  return [];
}

// ---------------------------------------------------------------------------
// Image heuristics for things the landmark model cannot report (glasses, hair).
// ---------------------------------------------------------------------------

export function rgbaToGray(data: Uint8ClampedArray, width: number, height: number): GrayImage {
  const out = new Uint8ClampedArray(width * height);
  for (let i = 0, j = 0; j < out.length; i += 4, j++) {
    out[j] = (data[i] * 77 + data[i + 1] * 150 + data[i + 2] * 29) >> 8;
  }
  return { width, height, data: out };
}

interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

function boxAround(c: Point, w: number, h: number): Box {
  return { x0: c.x - w / 2, y0: c.y - h / 2, x1: c.x + w / 2, y1: c.y + h / 2 };
}

function boundsOf(points: Point[], pad: number): Box {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const p of points) {
    x0 = Math.min(x0, p.x);
    y0 = Math.min(y0, p.y);
    x1 = Math.max(x1, p.x);
    y1 = Math.max(y1, p.y);
  }
  return { x0: x0 - pad, y0: y0 - pad, x1: x1 + pad, y1: y1 + pad };
}

function clip(b: Box, img: GrayImage): Box {
  return {
    x0: Math.max(1, Math.floor(b.x0)),
    y0: Math.max(1, Math.floor(b.y0)),
    x1: Math.min(img.width - 2, Math.ceil(b.x1)),
    y1: Math.min(img.height - 2, Math.ceil(b.y1)),
  };
}

export function meanLuminance(img: GrayImage, box: Box): number {
  const b = clip(box, img);
  let sum = 0;
  let n = 0;
  for (let y = b.y0; y <= b.y1; y++) {
    for (let x = b.x0; x <= b.x1; x++) {
      sum += img.data[y * img.width + x];
      n++;
    }
  }
  return n ? sum / n : 0;
}

/** Mean absolute vertical gradient: high where there are horizontal edges (e.g. a glasses frame). */
export function horizontalEdgeStrength(img: GrayImage, box: Box): number {
  const b = clip(box, img);
  let sum = 0;
  let n = 0;
  const w = img.width;
  for (let y = b.y0; y <= b.y1; y++) {
    for (let x = b.x0; x <= b.x1; x++) {
      sum += Math.abs(img.data[(y + 1) * w + x] - img.data[(y - 1) * w + x]);
      n++;
    }
  }
  return n ? sum / n : 0;
}

/**
 * Looks for glasses (strong horizontal edges on the nose bridge and under the eyes,
 * compared with the smooth cheeks) and for hair or shadow over one side (one eye-and-brow
 * region much darker than the other). These are heuristics, so they are "soft" issues.
 */
export function occlusionIssues(img: GrayImage, points: Point[]): QualityIssue[] {
  const issues: QualityIssue[] = [];
  const frame = frameFromLandmarks(points);
  const ipd = frame.ipd;
  if (ipd <= 0) return issues;
  const at = (x: number, y: number) => frame.fromAligned({ x, y });

  // Hair or shadow: compare the eye-and-brow regions of both sides.
  const sides = [0, 1].map((s) =>
    boundsOf([...EYE_RINGS[s], ...BROWS[s]].map((i) => points[i]), ipd * 0.08),
  );
  const lum = sides.map((b) => meanLuminance(img, b));
  const lightRatio = Math.min(lum[0], lum[1]) / Math.max(1, Math.max(lum[0], lum[1]));
  if (lightRatio < LIMITS.minLightRatio) {
    issues.push({
      code: "uneven-light",
      severity: "soft",
      message: "One side of the face is much darker. Hair or a shadow may be covering it.",
    });
  }

  // Glasses: the bridge sits between the eyes, the lower rims just under each eye.
  const bridge = horizontalEdgeStrength(img, boxAround(at(0, -0.05), ipd * 0.3, ipd * 0.3));
  const rims =
    (horizontalEdgeStrength(img, boxAround(at(-0.5, 0.28), ipd * 0.45, ipd * 0.16)) +
      horizontalEdgeStrength(img, boxAround(at(0.5, 0.28), ipd * 0.45, ipd * 0.16))) /
    2;
  const cheeks =
    (horizontalEdgeStrength(img, boxAround(at(-0.55, 0.75), ipd * 0.35, ipd * 0.25)) +
      horizontalEdgeStrength(img, boxAround(at(0.55, 0.75), ipd * 0.35, ipd * 0.25))) /
    2;
  const edge = Math.max(bridge, rims);
  if (edge > LIMITS.glassesMinEdge && edge / Math.max(cheeks, 2) > LIMITS.glassesEdgeRatio) {
    issues.push({
      code: "glasses",
      severity: "soft",
      message: "Glasses may be covering the eyes. Take them off for a fair measurement.",
    });
  }
  return issues;
}

export interface AnalyzeInput {
  /** All faces found; only the first is analysed. */
  faces: NormalizedLandmark[][];
  width: number;
  height: number;
  blendshapes?: Record<string, number>;
  gray?: GrayImage;
}

/** Turns raw detector output into an Analysis: quality checks first, then the score. */
export function analyzeFace(input: AnalyzeInput, now = Date.now()): Analysis {
  const base: Analysis = {
    version: ANALYSIS_VERSION,
    score: null,
    features: [],
    issues: [],
    pose: null,
    landmarks: null,
    imageWidth: input.width,
    imageHeight: input.height,
    analyzedAt: now,
  };
  if (input.faces.length === 0) {
    base.issues.push({
      code: "no-face",
      severity: "hard",
      message: "No face found. Use a clear, front-facing photo.",
    });
    return base;
  }
  const points = toPixels(input.faces[0], input.width, input.height);
  base.landmarks = points.flatMap((p) => [round2(p.x), round2(p.y)]);
  if (input.faces.length > 1) {
    base.issues.push({
      code: "multiple-faces",
      severity: "hard",
      message: "More than one face found. Crop the photo to a single face.",
    });
  }
  base.pose = estimatePose(points);
  base.issues.push(...poseIssues(base.pose, input.width, input.height));
  base.issues.push(...blinkIssues(input.blendshapes));
  if (input.gray) base.issues.push(...occlusionIssues(input.gray, points));

  const sym = computeSymmetry(points);
  base.features = sym.features;
  base.score = sym.score;
  return base;
}

/**
 * The score to show, or null when the photo should not be scored. Hard issues always
 * block; soft (heuristic) issues block unless the user overrode them.
 */
export function effectiveScore(a: Analysis | null, overrideSoft: boolean): number | null {
  if (!a || a.score === null) return null;
  const blocking = a.issues.some((i) => i.severity === "hard" || !overrideSoft);
  return blocking ? null : a.score;
}

export function landmarkPoints(a: Analysis): Point[] {
  const out: Point[] = [];
  const l = a.landmarks ?? [];
  for (let i = 0; i + 1 < l.length; i += 2) out.push({ x: l[i], y: l[i + 1] });
  return out;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}
