/**
 * Feel parameters of the playable race: steering, speeds, boost and hazards. Tuned in the Feel
 * Lab (`?feel`), persisted in localStorage so a tuned feel survives a reload.
 */
export interface Feel {
  /** tube: radians of orbit per CSS pixel of horizontal drag */
  steerTube: number;
  /** tube: wall-distance change per CSS pixel of vertical drag */
  steerRho: number;
  /** open spaces: metres per CSS pixel of drag */
  steerOpen: number;
  /** steering spring stiffness (1/s): higher is snappier */
  springTube: number;
  springOpen: number;
  /** m/s */
  cruise: number;
  boost: number;
  /** boost meter drained per second of boosting (meter is 0..1) */
  boostDrain: number;
  /** meter gained per pollen */
  pollenFill: number;
  /** speed multiplier right after a hazard hit, recovering over `hitRecover` s */
  hitSlow: number;
  hitRecover: number;
}

export const DEFAULT_FEEL: Feel = {
  steerTube: 0.012,
  steerRho: 0.0045,
  steerOpen: 0.028,
  springTube: 16,
  springOpen: 11,
  cruise: 20,
  boost: 28,
  boostDrain: 0.38,
  pollenFill: 0.045,
  hitSlow: 0.55,
  hitRecover: 1.1,
};

/** slider ranges for the Feel Lab: [min, max, step] */
export const FEEL_RANGES: Record<keyof Feel, [number, number, number]> = {
  steerTube: [0.004, 0.03, 0.001],
  steerRho: [0.001, 0.012, 0.0005],
  steerOpen: [0.008, 0.07, 0.002],
  springTube: [5, 30, 1],
  springOpen: [4, 24, 1],
  cruise: [14, 28, 0.5],
  boost: [20, 38, 0.5],
  boostDrain: [0.1, 1, 0.02],
  pollenFill: [0.01, 0.12, 0.005],
  hitSlow: [0.3, 0.95, 0.05],
  hitRecover: [0.3, 3, 0.1],
};

const KEY = 'hive-rush.feel.v1';

export function loadFeel(): Feel {
  try {
    const raw = globalThis.localStorage?.getItem(KEY);
    if (raw) return { ...DEFAULT_FEEL, ...(JSON.parse(raw) as Partial<Feel>) };
  } catch {
    /* private mode or corrupt */
  }
  return { ...DEFAULT_FEEL };
}

export function saveFeel(f: Feel): void {
  try {
    globalThis.localStorage?.setItem(KEY, JSON.stringify(f));
  } catch {
    /* ignore */
  }
}
