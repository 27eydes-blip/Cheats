/**
 * Ranking logic, independent of storage and UI.
 *
 * The ranked list is ordered best (most symmetrical) first. A new face is placed with a
 * binary search: each duel against the face in the middle of the remaining range halves
 * that range, so placing into a list of n faces takes at most ceil(log2(n + 1)) duels.
 * The new face then gets an Elo rating between its two neighbours, and later random
 * duels refine the ratings with the standard Elo update.
 */

export const ELO_K = 32;
export const ELO_START = 1500;
/** Rating gap used when a face is placed above the top or below the bottom face. */
export const ELO_EDGE_GAP = 80;

export type DuelChoice = "new" | "existing" | "tie";

interface Step {
  lo: number;
  hi: number;
}

/** A Beli-style binary-search placement of one new item into a ranked list. */
export class InsertionSession<T = string> {
  private lo = 0;
  private hi: number;
  private history: Step[] = [];
  private tieIndex: number | null = null;
  readonly maxSteps: number;

  constructor(
    readonly ranked: readonly T[],
    readonly item: T,
  ) {
    this.hi = ranked.length;
    this.maxSteps = maxDuelsFor(ranked.length);
  }

  get done(): boolean {
    return this.tieIndex !== null || this.lo >= this.hi;
  }

  /** Number of duels answered so far. */
  get step(): number {
    return this.history.length;
  }

  /** Index in `ranked` of the current opponent. */
  get opponentIndex(): number | null {
    if (this.done) return null;
    return Math.floor((this.lo + this.hi) / 2);
  }

  get opponent(): T | null {
    const i = this.opponentIndex;
    return i === null ? null : this.ranked[i];
  }

  /** Records the answer to "which is more symmetrical?" for the current duel. */
  answer(choice: DuelChoice): void {
    const mid = this.opponentIndex;
    if (mid === null) throw new Error("Placement is already finished");
    this.history.push({ lo: this.lo, hi: this.hi });
    if (choice === "tie") {
      // Too close to call: place directly below the opponent.
      this.tieIndex = mid + 1;
    } else if (choice === "new") {
      this.hi = mid;
    } else {
      this.lo = mid + 1;
    }
  }

  get canUndo(): boolean {
    return this.history.length > 0;
  }

  undo(): void {
    const prev = this.history.pop();
    if (!prev) return;
    this.lo = prev.lo;
    this.hi = prev.hi;
    this.tieIndex = null;
  }

  /** Position (0 = best) at which the item is inserted. Only valid when done. */
  get insertIndex(): number {
    if (!this.done) throw new Error("Placement is not finished");
    return this.tieIndex ?? this.lo;
  }

  /** The ranked list with the item inserted. */
  result(): T[] {
    const out = this.ranked.slice();
    out.splice(this.insertIndex, 0, this.item);
    return out;
  }

  /** Progress through placement, 0-1, for the progress bar. */
  get progress(): number {
    if (this.done) return 1;
    return Math.min(0.95, this.step / Math.max(1, this.maxSteps));
  }
}

/** Upper bound on duels needed to place one item into a list of n. */
export function maxDuelsFor(n: number): number {
  return n <= 0 ? 0 : Math.ceil(Math.log2(n + 1));
}

/**
 * Elo for a newly placed item given the ratings of its neighbours in the sorted list
 * (`above` is the better neighbour). Keeps the list sorted by rating.
 */
export function eloForPosition(above: number | undefined, below: number | undefined): number {
  if (above === undefined && below === undefined) return ELO_START;
  if (above === undefined) return (below as number) + ELO_EDGE_GAP;
  if (below === undefined) return above - ELO_EDGE_GAP;
  return (above + below) / 2;
}

export function expectedScore(ra: number, rb: number): number {
  return 1 / (1 + 10 ** ((rb - ra) / 400));
}

/** Standard Elo update. `scoreA` is 1 if A won, 0 if B won, 0.5 for a draw. */
export function eloUpdate(ra: number, rb: number, scoreA: number, k = ELO_K): [number, number] {
  const ea = expectedScore(ra, rb);
  const delta = k * (scoreA - ea);
  return [ra + delta, rb - delta];
}

export interface Rated {
  id: string;
  elo: number;
  createdAt: number;
}

/** Sorts best first by rating; ties keep the older item first so order is stable. */
export function sortByRating<T extends Rated>(items: readonly T[]): T[] {
  return items.slice().sort((a, b) => b.elo - a.elo || a.createdAt - b.createdAt);
}

/**
 * 0-10 "Your vote" score: 10x the chance this face beats an average face in the group
 * under the Elo model (with a 200-point scale so small groups still spread out).
 */
export function voteScore(elo: number, allElos: readonly number[]): number {
  if (allElos.length <= 1) return 5;
  const mean = allElos.reduce((s, e) => s + e, 0) / allElos.length;
  return 10 / (1 + 10 ** ((mean - elo) / 200));
}

/**
 * Picks two items for a refinement duel. Favours items with few duels so far, and
 * opponents close in the ranking (where the order is least certain), with some
 * randomness so every pair can come up.
 */
export function pickDuelPair<T extends Rated & { wins: number; losses: number }>(
  items: readonly T[],
  rand: () => number = Math.random,
  avoid?: [string, string],
): [T, T] | null {
  if (items.length < 2) return null;
  const sorted = sortByRating(items);
  for (let attempt = 0; attempt < 8; attempt++) {
    const weights = sorted.map((f) => 1 / (1 + f.wins + f.losses));
    const a = weightedIndex(weights, rand);
    let b: number;
    if (rand() < 0.7) {
      const span = Math.min(3, sorted.length - 1);
      const offset = 1 + Math.floor(rand() * span);
      b = rand() < 0.5 ? a - offset : a + offset;
      if (b < 0 || b >= sorted.length) b = a + (b < 0 ? offset : -offset);
      b = Math.min(sorted.length - 1, Math.max(0, b));
    } else {
      b = Math.floor(rand() * sorted.length);
    }
    if (b === a) b = (a + 1) % sorted.length;
    const pair: [T, T] = rand() < 0.5 ? [sorted[a], sorted[b]] : [sorted[b], sorted[a]];
    const same =
      avoid &&
      ((pair[0].id === avoid[0] && pair[1].id === avoid[1]) ||
        (pair[0].id === avoid[1] && pair[1].id === avoid[0]));
    if (!same || sorted.length === 2) return pair;
  }
  return [sorted[0], sorted[1]];
}

function weightedIndex(weights: number[], rand: () => number): number {
  const total = weights.reduce((s, w) => s + w, 0);
  let r = rand() * total;
  for (let i = 0; i < weights.length; i++) {
    r -= weights[i];
    if (r < 0) return i;
  }
  return weights.length - 1;
}

/** "Face A", "Face B", … "Face Z", "Face AA", … for class mode, from a 0-based index. */
export function anonLabel(i: number): string {
  let n = i;
  let s = "";
  do {
    s = String.fromCharCode(65 + (n % 26)) + s;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return `Face ${s}`;
}
