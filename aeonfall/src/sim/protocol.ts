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

export interface FrameStats {
  tick: number;
  entities: number;
  tickMs: number;
  ticksPerSec: number;
  undoDepth: number;
}

export type ToWorker =
  | { t: "init"; size: number; seed: number; bench?: number }
  | { t: "cmd"; cmd: Command }
  | { t: "pull" };

export type FromWorker =
  | { t: "progress"; fraction: number; label: string }
  | {
      t: "ready";
      w: number;
      h: number;
      seed: number;
      height: Float32Array;
      ground: Uint8Array;
      feature: Uint8Array;
    }
  | {
      t: "frame";
      alpha: number;
      speed: number;
      paused: boolean;
      diffIdx: Int32Array;
      diffGround: Uint8Array;
      diffHeight: Float32Array;
      diffFeature: Uint8Array;
      ents: Float32Array;
      stats: FrameStats;
    }
  | { t: "error"; message: string };
