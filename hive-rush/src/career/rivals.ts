/**
 * The rival bees as career characters: each is a trained bee with a stat shape that grows league
 * by league, a strategy it likes, and abilities (wired in by the abilities module). The first
 * five are the racers you already know; WRAITH and NOVA join in the Royal leagues; AURA is the
 * Queen's champion.
 */
import { Rng } from '../core/rng';
import { STATS, type Stat, type Stats } from './bee';

export type Strategy = 'front' | 'draft' | 'closer' | 'brawler';

export interface RivalDef {
  name: string;
  lean: Stat[];
  weak: Stat;
  strategy: Strategy;
  /** first league they race in */
  from: number;
  /** colour for the position tower */
  color: string;
  blurb: string;
}

export const RIVAL_DEFS: RivalDef[] = [
  { name: 'VEX', lean: ['speed', 'boost'], weak: 'stamina', strategy: 'front', from: 0, color: '#ff4a5a', blurb: 'Fast, mean, hates being passed.' },
  { name: 'TANK', lean: ['grit', 'stamina'], weak: 'agility', strategy: 'brawler', from: 0, color: '#8a9aa8', blurb: 'Slow start. No stop.' },
  { name: 'JINX', lean: ['agility', 'smarts'], weak: 'grit', strategy: 'closer', from: 0, color: '#c86aff', blurb: 'Takes every shortcut.' },
  { name: 'RONIN', lean: ['smarts', 'speed'], weak: 'boost', strategy: 'draft', from: 0, color: '#e8e8f0', blurb: 'One line. No waste.' },
  { name: 'GLITCH', lean: ['boost', 'agility'], weak: 'smarts', strategy: 'front', from: 0, color: '#3affc8', blurb: 'Boosts in bursts. Unpredictable.' },
  { name: 'WRAITH', lean: ['agility', 'speed'], weak: 'grit', strategy: 'closer', from: 4, color: '#5a6aff', blurb: 'You never see her coming.' },
  { name: 'NOVA', lean: ['boost', 'stamina'], weak: 'smarts', strategy: 'front', from: 5, color: '#ffa03a', blurb: 'Burns bright from the gun.' },
  { name: 'AURA', lean: ['speed', 'smarts', 'stamina'], weak: 'grit', strategy: 'draft', from: 6, color: '#ffe86a', blurb: 'The Queen\'s champion.' },
];

export const rivalDef = (name: string): RivalDef => RIVAL_DEFS.find((r) => r.name === name) ?? RIVAL_DEFS[0]!;

/** the field's mean stat in each league (the bar your bee must reach) */
export const LEAGUE_LEVEL = [17, 29, 41, 52, 62, 72, 84];

/** A rival's stats this league: its shape around the league level, plus story growth. */
export function rivalStats(name: string, league: number, boost = 0): Stats {
  const d = rivalDef(name);
  const lv = LEAGUE_LEVEL[Math.min(league, LEAGUE_LEVEL.length - 1)]! + boost + (name === 'AURA' ? 6 : 0);
  const rng = new Rng(`${name}:${league}`);
  const s = {} as Stats;
  for (const k of STATS) s[k] = Math.round(Math.max(5, Math.min(100, lv + (d.lean.includes(k) ? 7 : 0) - (d.weak === k ? 9 : 0) + (rng.float() - 0.5) * 6)));
  return s;
}
