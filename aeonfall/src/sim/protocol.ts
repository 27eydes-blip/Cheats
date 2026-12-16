/** Messages exchanged between the main thread and the simulation worker. */

export type BrushShape = "circle" | "square" | "spray";

/** Ids of powers the engine knows how to apply. Data for the UI lives in src/content/powers.ts. */
export type BrushPower =
  | "raise" | "lower" | "water" | "sand" | "grass" | "snow" | "lava" | "forest" | "clear";

export type Command =
  | { c: "strokeBegin" }
  | { c: "strokeEnd" }
  | { c: "brush"; power: BrushPower; x: number; y: number; radius: number; shape: BrushShape }
  | { c: "spawn"; species: number; x: number; y: number; count: number }
  | { c: "undo" }
  | { c: "setSpeed"; speed: number }
  | { c: "setPaused"; paused: boolean };

/** Changed tiles since the last frame, with their new values (parallel arrays). */
export interface TileDiff {
  idx: Int32Array;
  ground: Uint8Array;
  height: Float32Array;
  feature: Uint8Array;
  river: Uint8Array;
  cover: Uint8Array;
}

export interface FrameStats {
  tick: number;
  entities: number;
  tickMs: number;
  ticksPerSec: number;
  undoDepth: number;
}

export type ToWorker =
  | { t: "init"; size: number; seed: number; label: string; bench?: number }
  /** Replace the world with a saved one (deflate-compressed snapshot bytes). */
  | { t: "load"; data: ArrayBuffer }
  /** Ask for a compressed snapshot of the current world. */
  | { t: "snapshot"; id: number }
  | { t: "cmd"; cmd: Command }
  | { t: "pull" };

export type FromWorker =
  | { t: "progress"; fraction: number; label: string }
  | {
      t: "ready";
      w: number;
      h: number;
      seed: number;
      /** Human-readable seed the world was made from. */
      label: string;
      tick: number;
      height: Float32Array;
      ground: Uint8Array;
      feature: Uint8Array;
      river: Uint8Array;
      cover: Uint8Array;
    }
  | { t: "snapshot"; id: number; data: ArrayBuffer; tick: number }
  | {
      t: "frame";
      alpha: number;
      speed: number;
      paused: boolean;
      diff: TileDiff;
      ents: Float32Array;
      stats: FrameStats;
    }
  | { t: "error"; message: string };
