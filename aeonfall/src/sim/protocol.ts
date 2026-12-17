/** Messages exchanged between the main thread and the simulation worker. */

import type { ForceId } from "./forces";
import type { CityInfo, CivEvent, CivView, DivineAct, EntityInfo } from "./civ/types";

export type BrushShape = "circle" | "square" | "spray";

/** Ids of powers the engine knows how to apply. Data for the UI lives in src/content/powers.ts. */
export type BrushPower =
  | "raise" | "lower" | "water" | "sand" | "grass" | "snow" | "lava" | "forest" | "clear";

export type Command =
  | { c: "strokeBegin" }
  | { c: "strokeEnd" }
  | { c: "brush"; power: BrushPower; x: number; y: number; radius: number; shape: BrushShape }
  | { c: "spawn"; species: number; x: number; y: number; count: number }
  /** A settler band of a people appears and looks for a site to found a city. */
  | { c: "settlers"; people: number; x: number; y: number }
  | { c: "divine"; act: DivineAct; a: number; b?: number }
  /** Call down a force of nature or ruin (fire, lightning, meteor, storms…). */
  | { c: "force"; f: ForceId; x: number; y: number; radius: number }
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
  road: Uint8Array;
}

export interface FrameStats {
  tick: number;
  entities: number;
  tickMs: number;
  ticksPerSec: number;
  undoDepth: number;
  cities: number;
  folk: number;
}

export type ToWorker =
  | { t: "init"; size: number; seed: number; label: string; bench?: number }
  /** Replace the world with a saved one (deflate-compressed snapshot bytes). */
  | { t: "load"; data: ArrayBuffer }
  /** Ask for a compressed snapshot of the current world. */
  | { t: "snapshot"; id: number }
  | { t: "cmd"; cmd: Command }
  /** Ask for the detailed inspect data of a city. */
  | { t: "cityInfo"; id: number; req: number }
  | { t: "entityInfo"; x: number; y: number; r: number; req: number }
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
      road: Uint8Array;
      civ: CivView;
    }
  | { t: "cityInfo"; req: number; info: CityInfo | null }
  | { t: "entityInfo"; req: number; info: EntityInfo | null }
  | { t: "snapshot"; id: number; data: ArrayBuffer; tick: number }
  | {
      t: "frame";
      alpha: number;
      speed: number;
      paused: boolean;
      diff: TileDiff;
      ents: Float32Array;
      stats: FrameStats;
      /** City state, sent when it changed (at most every few frames). */
      civ?: CivView;
      /** New chronicle lines since the last frame. */
      events: CivEvent[];
      /** Burning tile indices, sent when they changed. */
      fires?: Int32Array;
      /** Active effects: kind, x, y, age, ttl, radius (see forces.ts FX_STRIDE). */
      fx: Float32Array;
    }
  | { t: "error"; message: string };
