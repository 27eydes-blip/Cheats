import { describe, expect, it } from "vitest";
import { FEATURE_PAIRS } from "../src/core/landmarks";
import {
  analyzeFace,
  computeSymmetry,
  effectiveScore,
  estimatePose,
  type GrayImage,
  makeFrame,
  mirrorDistance,
  occlusionIssues,
} from "../src/core/symmetry";
import type { Point } from "../src/core/types";
import { mulberry32, normalize, perfectAlignedFace, placeFace } from "./synthetic";

const W = 640;
const H = 640;
const centre = { x: 320, y: 260 };

describe("alignment frame", () => {
  it("puts the pupils at (-0.5, 0) and (0.5, 0) whatever the roll and scale", () => {
    for (const roll of [-30, -5, 0, 7, 25]) {
      const [a, b] = placeFace([{ x: -0.5, y: 0 }, { x: 0.5, y: 0 }], 123, roll, centre);
      const f = makeFrame(a, b);
      expect(f.ipd).toBeCloseTo(123, 6);
      expect(f.angle * (180 / Math.PI)).toBeCloseTo(roll, 6);
      const pa = f.toAligned(a);
      const pb = f.toAligned(b);
      expect(pa.x).toBeCloseTo(-0.5, 9);
      expect(pa.y).toBeCloseTo(0, 9);
      expect(pb.x).toBeCloseTo(0.5, 9);
    }
  });

  it("round-trips points between image and aligned coordinates", () => {
    const f = makeFrame({ x: 100, y: 120 }, { x: 180, y: 140 });
    const p = { x: 133.3, y: 251.7 };
    const q = f.fromAligned(f.toAligned(p));
    expect(q.x).toBeCloseTo(p.x, 9);
    expect(q.y).toBeCloseTo(p.y, 9);
  });

  it("handles selfie-mirrored photos where the pupils come in the other order", () => {
    const f = makeFrame({ x: 200, y: 100 }, { x: 100, y: 100 });
    expect(f.angle).toBeCloseTo(0, 9);
  });

  it("measures zero distance for a mirrored pair", () => {
    expect(mirrorDistance({ x: -0.3, y: 0.4 }, { x: 0.3, y: 0.4 })).toBe(0);
    expect(mirrorDistance({ x: -0.3, y: 0.4 }, { x: 0.3, y: 0.5 })).toBeCloseTo(0.1, 9);
  });
});

describe("symmetry score", () => {
  it("scores a perfectly mirrored synthetic face at about 100", () => {
    const pts = placeFace(perfectAlignedFace(1), 110, 0, centre);
    const r = computeSymmetry(pts);
    expect(r.score).toBeGreaterThan(99.99);
    for (const f of r.features) expect(f.score).toBeGreaterThan(99.99);
  });

  it("is unaffected by head roll, size and position", () => {
    for (const [ipd, roll, cx] of [
      [60, -10, 200],
      [150, 8, 330],
      [95, 3.3, 410],
    ]) {
      const pts = placeFace(perfectAlignedFace(7), ipd, roll, { x: cx, y: 300 });
      expect(computeSymmetry(pts).score).toBeGreaterThan(99.99);
    }
  });

  it("drops when one side of the face is moved", () => {
    const aligned = perfectAlignedFace(3);
    const [r, l] = FEATURE_PAIRS.mouth[0];
    aligned[l] = { x: aligned[l].x + 0.05, y: aligned[l].y - 0.06 };
    aligned[r] = { x: aligned[r].x, y: aligned[r].y };
    const pts = placeFace(aligned, 100, 0, centre);
    const res = computeSymmetry(pts);
    const mouth = res.features.find((f) => f.key === "mouth");
    expect(mouth?.score).toBeLessThan(95);
    expect(res.features.find((f) => f.key === "eyes")?.score).toBeGreaterThan(99.99);
    expect(res.score).toBeLessThan(99.5);
  });

  it("gets lower the more asymmetric the face is", () => {
    const scores = [0, 0.01, 0.03, 0.08].map((amount) => {
      const rand = mulberry32(11);
      const aligned = perfectAlignedFace(5).map((p) =>
        p.x > 0 ? { x: p.x + (rand() - 0.5) * amount, y: p.y + (rand() - 0.5) * amount } : p,
      );
      return computeSymmetry(placeFace(aligned, 100, 0, centre)).score;
    });
    for (let i = 1; i < scores.length; i++) expect(scores[i]).toBeLessThan(scores[i - 1]);
    expect(scores[0]).toBeGreaterThan(99.99);
    expect(scores[3]).toBeLessThan(80);
  });

  it("reports all five features", () => {
    const r = computeSymmetry(placeFace(perfectAlignedFace(), 100, 0, centre));
    expect(r.features.map((f) => f.key)).toEqual(["eyes", "brows", "nostrils", "mouth", "jaw"]);
  });
});

describe("pose and quality checks", () => {
  const analyze = (pts: Point[], extra: Partial<Parameters<typeof analyzeFace>[0]> = {}) =>
    analyzeFace({ faces: [normalize(pts, W, H)], width: W, height: H, ...extra }, 0);

  it("scores a good frontal photo with no issues", () => {
    const a = analyze(placeFace(perfectAlignedFace(), 110, 4, centre));
    expect(a.issues).toEqual([]);
    expect(a.score).toBeGreaterThan(99.99);
    expect(effectiveScore(a, false)).toBeGreaterThan(99.99);
    expect(a.landmarks).toHaveLength(478 * 2);
  });

  it("does not score a photo with no face", () => {
    const a = analyzeFace({ faces: [], width: W, height: H });
    expect(a.issues[0].code).toBe("no-face");
    expect(effectiveScore(a, true)).toBeNull();
  });

  it("flags a tilted head", () => {
    const a = analyze(placeFace(perfectAlignedFace(), 110, 20, centre));
    expect(a.issues.map((i) => i.code)).toContain("tilted");
    expect(effectiveScore(a, true)).toBeNull();
  });

  it("flags a face that is too small", () => {
    const a = analyze(placeFace(perfectAlignedFace(), 25, 0, centre));
    expect(a.issues.map((i) => i.code)).toContain("too-small");
  });

  it("flags a head turned to the side (nose shifted towards one face edge)", () => {
    const aligned = perfectAlignedFace();
    aligned[1] = { x: 0.25, y: 0.5 };
    const a = analyze(placeFace(aligned, 110, 0, centre));
    expect(a.issues.map((i) => i.code)).toContain("turned");
    expect(estimatePose(placeFace(aligned, 110, 0, centre).map((p) => ({ ...p, z: 0 }))).yaw).toBeGreaterThan(15);
  });

  it("flags closed eyes and one covered eye from blendshapes", () => {
    const pts = placeFace(perfectAlignedFace(), 110, 0, centre);
    expect(
      analyze(pts, { blendshapes: { eyeBlinkLeft: 0.9, eyeBlinkRight: 0.8 } }).issues[0].code,
    ).toBe("eyes-closed");
    const covered = analyze(pts, { blendshapes: { eyeBlinkLeft: 0.9, eyeBlinkRight: 0.1 } });
    expect(covered.issues[0].code).toBe("eye-covered");
    expect(effectiveScore(covered, false)).toBeNull();
    // Soft issues can be overridden once the user has checked the photo.
    expect(effectiveScore(covered, true)).toBeGreaterThan(99);
  });

  it("flags more than one face", () => {
    const pts = normalize(placeFace(perfectAlignedFace(), 110, 0, centre), W, H);
    const a = analyzeFace({ faces: [pts, pts], width: W, height: H });
    expect(a.issues.map((i) => i.code)).toContain("multiple-faces");
  });
});

describe("occlusion heuristics", () => {
  const pts = placeFace(perfectAlignedFace(), 120, 0, centre);
  const blank = (): GrayImage => ({ width: W, height: H, data: new Uint8ClampedArray(W * H).fill(150) });
  const fill = (img: GrayImage, x0: number, y0: number, x1: number, y1: number, v: number) => {
    for (let y = Math.round(y0); y < y1; y++)
      for (let x = Math.round(x0); x < x1; x++) img.data[y * img.width + x] = v;
  };

  it("finds nothing on an evenly lit, plain face", () => {
    expect(occlusionIssues(blank(), pts)).toEqual([]);
  });

  it("flags one side much darker (hair or shadow)", () => {
    const img = blank();
    fill(img, 0, 0, centre.x, H, 40);
    expect(occlusionIssues(img, pts).map((i) => i.code)).toContain("uneven-light");
  });

  it("flags strong edges on the nose bridge and under the eyes (glasses)", () => {
    const img = blank();
    // A dark frame: a bar across the bridge and lower rims under both eyes.
    for (let k = 0; k < 4; k++) {
      const y = centre.y - 18 + k * 6;
      fill(img, centre.x - 20, y, centre.x + 20, y + 3, 20);
    }
    for (const side of [-1, 1]) {
      for (let k = 0; k < 3; k++) {
        const y = centre.y + 26 + k * 6;
        fill(img, centre.x + side * 60 - 27, y, centre.x + side * 60 + 27, y + 3, 20);
      }
    }
    const codes = occlusionIssues(img, pts).map((i) => i.code);
    expect(codes).toContain("glasses");
    expect(codes).not.toContain("uneven-light");
  });
});
