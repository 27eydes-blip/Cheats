import type { FeatureKey } from "./types";

/**
 * MediaPipe Face Landmarker (478-point face mesh) indices.
 *
 * Each pair is [subject's right side, subject's left side]: two landmarks that are
 * mirror images of each other on a perfectly symmetrical face.
 */
export const PUPILS: [number, number] = [468, 473];

export const FEATURE_PAIRS: Record<FeatureKey, Array<[number, number]>> = {
  eyes: [
    [33, 263], // outer corners
    [133, 362], // inner corners
    [159, 386], // upper lid, middle
    [145, 374], // lower lid, middle
    [160, 387],
    [158, 385],
    [144, 373],
    [153, 380],
  ],
  brows: [
    [70, 300],
    [63, 293],
    [105, 334],
    [66, 296],
    [107, 336],
    [46, 276],
    [53, 283],
    [52, 282],
    [65, 295],
    [55, 285],
  ],
  nostrils: [
    [98, 327],
    [64, 294],
    [48, 278],
    [129, 358],
    [49, 279],
    [102, 331],
  ],
  mouth: [
    [61, 291], // corners (outer lip line)
    [78, 308], // corners (inner lip line)
    [40, 270],
    [37, 267],
    [39, 269],
    [91, 321],
    [84, 314],
    [181, 405],
    [146, 375],
  ],
  jaw: [
    [234, 454],
    [93, 323],
    [132, 361],
    [58, 288],
    [172, 397],
    [136, 365],
    [150, 379],
    [149, 378],
    [176, 400],
    [148, 377],
  ],
};

export const FEATURE_LABELS: Record<FeatureKey, string> = {
  eyes: "Eyes",
  brows: "Brows",
  nostrils: "Nostrils",
  mouth: "Mouth corners",
  jaw: "Jaw",
};

/** Relative weight of each feature in the combined score (sums to 1). */
export const FEATURE_WEIGHTS: Record<FeatureKey, number> = {
  eyes: 0.25,
  brows: 0.2,
  nostrils: 0.15,
  mouth: 0.2,
  jaw: 0.2,
};

/** Points on the facial midline, used for pose estimation. */
export const MIDLINE = {
  noseTip: 1,
  noseBridge: 168,
  forehead: 10,
  chin: 152,
  upperLip: 13,
};

/** Landmarks at the left and right edge of the face at cheekbone height. */
export const FACE_EDGES: [number, number] = [234, 454];

/** Eye outline rings, used for the occlusion heuristics. */
export const EYE_RINGS: [number[], number[]] = [
  [33, 246, 161, 160, 159, 158, 157, 173, 133, 155, 154, 153, 145, 144, 163, 7],
  [263, 466, 388, 387, 386, 385, 384, 398, 362, 382, 381, 380, 374, 373, 390, 249],
];

/** Brow landmarks per side, used for the occlusion heuristics. */
export const BROWS: [number[], number[]] = [
  [70, 63, 105, 66, 107, 46, 53, 52, 65, 55],
  [300, 293, 334, 296, 336, 276, 283, 282, 295, 285],
];
