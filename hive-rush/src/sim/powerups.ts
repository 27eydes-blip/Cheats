/**
 * Power-ups (Run 4): item boxes give one random item, weighted by place (last place gets the
 * best ones). Everything here is deterministic (the race's own Rng), so races replay exactly.
 *
 *   Stinger Dash  a short charge that knocks a rival aside
 *   Pollen Bomb   thrown behind: a cloud that slows whoever flies through it
 *   Wax Shield    blocks one hit
 *   Honey Trap    a sticky puddle dropped behind
 *   Swarm         worker bees carry you forward for 3 s (hazards pass through)
 *   Queen's Call  rare, last place only: a beam hits the leader
 */
import type { Rng } from '../core/rng';

export const PU = { none: 0, dash: 1, bomb: 2, shield: 3, trap: 4, swarm: 5, queen: 6 } as const;
export type PowerUp = (typeof PU)[keyof typeof PU];
export const PU_NAME: Record<number, string> = { 1: 'STINGER DASH', 2: 'POLLEN BOMB', 3: 'WAX SHIELD', 4: 'HONEY TRAP', 5: 'SWARM', 6: "QUEEN'S CALL" };

export const DASH_TIME = 0.7;
export const SHIELD_TIME = 10;
export const SWARM_TIME = 3;
/** how long a rival shows its item before using it (s) */
export const TELEGRAPH = 0.8;

/**
 * Weights per item by place (1 = leading .. 6 = last). The leader gets defence; the back of
 * the pack gets speed and the big hitters; only last place can roll Queen's Call.
 */
const WEIGHTS: Record<number, [PowerUp, number][]> = {
  1: [[PU.shield, 40], [PU.trap, 35], [PU.bomb, 25]],
  2: [[PU.bomb, 30], [PU.trap, 25], [PU.shield, 20], [PU.dash, 25]],
  3: [[PU.bomb, 28], [PU.dash, 30], [PU.trap, 17], [PU.shield, 15], [PU.swarm, 10]],
  4: [[PU.dash, 32], [PU.bomb, 22], [PU.swarm, 22], [PU.shield, 12], [PU.trap, 12]],
  5: [[PU.dash, 30], [PU.swarm, 35], [PU.bomb, 20], [PU.shield, 15]],
  6: [[PU.swarm, 38], [PU.dash, 24], [PU.queen, 22], [PU.bomb, 16]],
};

export function rollPowerUp(place: number, rng: Rng): PowerUp {
  const w = WEIGHTS[Math.max(1, Math.min(6, place))]!;
  let total = 0;
  for (const [, n] of w) total += n;
  let r = rng.float() * total;
  for (const [k, n] of w) {
    r -= n;
    if (r < 0) return k;
  }
  return w[0]![0];
}

/** A dropped hazard: a pollen cloud or a honey trap, sitting at a track position. */
export interface Drop {
  kind: PowerUp; // PU.bomb (cloud) or PU.trap (puddle)
  s: number;
  x: number;
  y: number;
  r: number;
  /** seconds left */
  t: number;
  /** who dropped it: -1 Zip, else rival index (immune to its own drop) */
  owner: number;
  /** spawn time (render: grow in) */
  age: number;
}

export const MAX_DROPS = 24;

/** The combo multiplier for a chain length. */
export function comboMult(n: number): number {
  return n >= 25 ? 5 : n >= 12 ? 3 : n >= 5 ? 2 : 1;
}
/** seconds a combo stays alive without a new action */
export const COMBO_WINDOW = 3.5;
/** points per action before the multiplier */
export const SCORE = { pollen: 10, ring: 40, close: 60, trick: 150, pass: 100, zap: 150, box: 25, strip: 60, shortcut: 200, block: 80 } as const;
