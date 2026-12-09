/**
 * The six training games, built from the race you already know: each is a short flight from a
 * chosen point on the track with a time limit and its own score. Pure: the scene runs the Race
 * and hands the result here; the calibration script runs the same with a bot.
 */
import type { Race } from '../sim/race';
import { SEGMENTS } from '../world/track';
import type { Game } from './career';

export interface DrillDef {
  game: Game;
  /** track distance to start from */
  start: number;
  /** seconds of flying */
  limit: number;
  /** the goal shown before and during the run */
  goal: string;
}

export const DRILLS: Record<Game, DrillDef> = {
  sprint: { game: 'sprint', start: 0, limit: 25, goal: 'FLY AS FAR AS YOU CAN' },
  dodge: { game: 'dodge', start: 560, limit: 28, goal: 'DON\'T GET HIT' },
  endurance: { game: 'endurance', start: 262, limit: 40, goal: 'GRAB POLLEN · KEEP THE CHAIN' },
  boostlab: { game: 'boostlab', start: 0, limit: 32, goal: 'FLY THROUGH RINGS · SURGE' },
  gauntlet: { game: 'gauntlet', start: 1220, limit: 26, goal: 'SURVIVE THE BREACH' },
  forks: { game: 'forks', start: 40, limit: 42, goal: 'TAKE EVERY SHORTCUT' },
};

/** What a drill measures, read off the Race at the end. */
export interface DrillStats {
  dist: number;
  hits: number;
  closes: number;
  pollen: number;
  chainBest: number;
  rings: number;
  surges: number;
  shortcuts: number;
  forks: number;
  tricks: number;
}

export function drillStats(r: Race, def: DrillDef): DrillStats {
  const end = r.zipS;
  const forks = SEGMENTS.filter((g) => g.fork && g.start + g.len * 0.5 > def.start && g.start + g.len * 0.5 < end).length;
  return { dist: end - def.start, hits: r.hits, closes: r.closes, pollen: r.pollen, chainBest: r.chainBest, rings: r.rings, surges: r.surges, shortcuts: r.shortcuts, forks, tricks: r.tricks };
}

const lin = (v: number, lo: number, hi: number): number => Math.max(0, Math.min(1, (v - lo) / (hi - lo)));

/**
 * The 0..1 score (0.9 S, 0.7 A, 0.45 B; 0.97+ a breakthrough). Calibrated with the playtest bot
 * (scripts/drills.ts): an expert bot lands around A/S, a casual one around B.
 */
export function drillScore(game: Game, s: DrillStats): number {
  return Math.max(0, Math.min(1, rawScore(game, s)));
}

function rawScore(game: Game, s: DrillStats): number {
  switch (game) {
    case 'sprint':
      return lin(s.dist, 440, 740) - 0.04 * s.hits;
    case 'dodge':
      return Math.max(0, Math.min(1, 0.9 - 0.12 * s.hits + 0.03 * s.closes + lin(s.dist, 600, 850) * 0.1));
    case 'endurance':
      return lin(s.pollen * 0.7 + s.chainBest * 1.2, 25, 100) - 0.03 * s.hits;
    case 'boostlab':
      return lin(s.rings * 1 + s.surges * 3 + s.tricks * 0.5, 2, 14) - 0.03 * s.hits;
    case 'gauntlet':
      return lin(s.dist, 420, 660) - 0.05 * s.hits;
    case 'forks':
      return Math.max(0, Math.min(1, (s.forks ? s.shortcuts / s.forks : 0) * 0.75 + lin(s.dist, 550, 900) * 0.27 - 0.03 * s.hits));
  }
}

/** a short line for the result screen: what counted */
export function drillLine(game: Game, s: DrillStats): string {
  switch (game) {
    case 'sprint':
      return `${Math.round(s.dist)} m in ${DRILLS.sprint.limit} s`;
    case 'dodge':
      return `${s.hits} hits · ${s.closes} near misses`;
    case 'endurance':
      return `${s.pollen} pollen · best chain ${s.chainBest}`;
    case 'boostlab':
      return `${s.rings} rings · ${s.surges} surges · ${s.tricks} tricks`;
    case 'gauntlet':
      return `${Math.round(s.dist)} m · ${s.hits} hits`;
    case 'forks':
      return `${s.shortcuts}/${s.forks} shortcuts`;
  }
}
