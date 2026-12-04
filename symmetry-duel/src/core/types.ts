/** A 2D point in image pixels. */
export interface Point {
  x: number;
  y: number;
}

export type FeatureKey = "eyes" | "brows" | "nostrils" | "mouth" | "jaw";

export interface FeatureResult {
  key: FeatureKey;
  label: string;
  /** Mean mirrored distance between paired landmarks, as a fraction of inter-pupillary distance. */
  error: number;
  /** 0-100, higher means more symmetrical. */
  score: number;
}

export type QualityIssueCode =
  | "no-face"
  | "multiple-faces"
  | "too-small"
  | "tilted"
  | "turned"
  | "pitched"
  | "eyes-closed"
  | "eye-covered"
  | "uneven-light"
  | "glasses";

export interface QualityIssue {
  code: QualityIssueCode;
  message: string;
  /**
   * Hard issues (no face, pose, size) always block scoring. Soft issues come from
   * image heuristics (glasses, hair, shadow) and can be overridden by the user after
   * they have checked the photo themselves.
   */
  severity: "hard" | "soft";
}

export interface PoseInfo {
  /** Head roll in degrees (in-plane tilt), measured from the eye line. */
  roll: number;
  /** Head yaw (left/right turn) in degrees; estimated. */
  yaw: number;
  /** Head pitch (up/down) in degrees; estimated. */
  pitch: number;
  /** Inter-pupillary distance in pixels. */
  ipd: number;
}

export interface Analysis {
  version: number;
  /** 0-100 combined symmetry score, or null if the photo was not scored. */
  score: number | null;
  features: FeatureResult[];
  issues: QualityIssue[];
  pose: PoseInfo | null;
  /** Landmarks in image pixel coordinates (x, y interleaved), for overlays. */
  landmarks: number[] | null;
  imageWidth: number;
  imageHeight: number;
  analyzedAt: number;
}

export interface Face {
  id: string;
  name: string;
  /** Downscaled JPEG (max 640px side). */
  blob: Blob;
  width: number;
  height: number;
  createdAt: number;
  /** Elo rating from duels; placement interpolates between neighbours. */
  elo: number;
  wins: number;
  losses: number;
  /** False until the face has been placed in the ranking with binary-search duels. */
  placed: boolean;
  analysis: Analysis | null;
  /** User confirmed nothing covers the face, so soft (heuristic) issues are ignored. */
  overrideSoftIssues: boolean;
}

export type Theme = "system" | "light" | "dark";

export interface Settings {
  theme: Theme;
  classMode: boolean;
  groupName: string;
  explainerSeen: boolean;
  haptics: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  theme: "system",
  classMode: false,
  groupName: "",
  explainerSeen: false,
  haptics: true,
};
