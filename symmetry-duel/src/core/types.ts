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
  /** The group (ranking) this face belongs to. */
  groupId: string;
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

/**
 * A ranking of faces. "host" groups are your own; "guest" groups were opened from a
 * friend's duel pack: you vote on them and send your votes back.
 */
export interface Group {
  id: string;
  name: string;
  /** Hide names during duels (Face A / Face B); reveal on the results page. */
  classMode: boolean;
  role: "host" | "guest";
  createdAt: number;
  /** Guest groups: who sent the pack. */
  hostName?: string;
}

export type DuelResult = "a" | "b" | "tie";

/** One "which is more symmetrical?" answer, kept so votes can be shared and merged. */
export interface DuelRecord {
  id: string;
  groupId: string;
  a: string;
  b: string;
  result: DuelResult;
  at: number;
  /** Null for votes made on this device; otherwise the friend's voter id. */
  voterId: string | null;
  voterName?: string;
}

export interface Settings {
  theme: Theme;
  explainerSeen: boolean;
  haptics: boolean;
  activeGroupId: string;
  /** Random id for this device, sent with your votes so a friend can tell voters apart. */
  deviceId: string;
  /** Your name as shown to friends on duel packs and votes you send. */
  myName: string;
}

export const DEFAULT_SETTINGS: Settings = {
  theme: "system",
  explainerSeen: false,
  haptics: true,
  activeGroupId: "",
  deviceId: "",
  myName: "",
};
