/**
 * The seven leagues: a season of races each, a finale with promotion on the line, rivals who
 * grow with you, and the road to the Queen's Crown.
 */
import { Rng } from '../core/rng';
import { TRACK_LENGTH } from '../world/track';
import type { Career } from './career';
import type { Entrant, RacePlan, Weather } from './raceday';
import { rivalDef, rivalStats, RIVAL_DEFS, type Strategy } from './rivals';

export interface League {
  name: string;
  short: string;
  blurb: string;
  races: number;
  /** share of the track raced */
  length: number;
  /** Pollen purse multiplier */
  purse: number;
  /** the trophy / reward on promotion */
  prize: string;
}

export const LEAGUES: League[] = [
  { name: 'LARVA LEAGUE', short: 'LARVA', blurb: 'Learn everything. Short races, gentle rivals.', races: 4, length: 0.5, purse: 1, prize: 'LARVA CUP' },
  { name: 'MEADOW CIRCUIT', short: 'MEADOW', blurb: 'Forks and items. Read the track.', races: 4, length: 0.72, purse: 1.4, prize: 'MEADOW SHIELD' },
  { name: 'COMB CUP', short: 'COMB', blurb: 'The full track. Stamina matters now.', races: 5, length: 1, purse: 1.8, prize: 'COMB CUP' },
  { name: 'HONEY MASTERS', short: 'MASTERS', blurb: 'Smart rivals with real strategies.', races: 5, length: 1, purse: 2.3, prize: 'GOLDEN COMB' },
  { name: 'WASP WARS', short: 'WASP', blurb: 'Rough racing. Grit matters.', races: 5, length: 1, purse: 2.8, prize: 'STINGER TROPHY' },
  { name: 'ROYAL GRAND PRIX', short: 'ROYAL', blurb: 'The elite of the hive.', races: 6, length: 1, purse: 3.4, prize: 'ROYAL CHALICE' },
  { name: 'THE QUEEN\'S CROWN', short: 'CROWN', blurb: 'Race AURA herself.', races: 6, length: 1, purse: 4.2, prize: 'THE QUEEN\'S CROWN' },
];

export const RACE_NAMES = [
  ['Pupa Dash', 'Nursery Hop', 'First Flight', 'Larva Cup Final'],
  ['Clover Sprint', 'Fork Fest', 'Dandelion Derby', 'Meadow Final'],
  ['Comb Classic', 'Wax Run', 'Long Haul', 'Cell Block Stakes', 'Comb Cup Final'],
  ['Masters Invitational', 'Nectar Stakes', 'Mind Games', 'The Gauntlet', 'Masters Final'],
  ['Stinger Scramble', 'Breach Brawl', 'Wasp Nest Run', 'Iron Wing Cup', 'Wasp Wars Final'],
  ['Royal Opener', 'Golden Mile', 'Palace Run', 'Royal Jelly Stakes', 'Throne Room Dash', 'Grand Prix Final'],
  ['Crown Trial I', 'Crown Trial II', 'Crown Trial III', 'The Queen\'s Gambit', 'Royal Decree', 'THE QUEEN\'S CROWN'],
];

/** points per place (a season's standings) */
export const POINTS = [10, 7, 5, 3, 2, 1];
/** Pollen per place before the league purse */
export const PURSE = [70, 50, 38, 28, 20, 14];

/** The five rivals in this league's field: newcomers replace the old guard in the royal leagues. */
export function fieldNames(league: number): string[] {
  const names = ['VEX', 'TANK', 'JINX', 'RONIN', 'GLITCH'];
  if (league >= 4) names[4] = 'WRAITH';
  if (league >= 5) names[2] = 'NOVA';
  if (league >= 6) names[1] = 'AURA';
  return names;
}

const RIVAL_ABILITIES: Record<string, string[]> = {
  VEX: ['fast-start', 'last-gasp'],
  TANK: ['iron-wings', 'second-wind'],
  JINX: ['shortcut-sense', 'lucky-break'],
  RONIN: ['slipstream-master', 'perfect-line'],
  GLITCH: ['overclock', 'honey-heart'],
  WRAITH: ['ghost-step', 'last-gasp', 'slipstream-master'],
  NOVA: ['fast-start', 'supernova', 'honey-heart'],
  AURA: ['royal-presence', 'last-gasp', 'perfect-line', 'iron-wings'],
};

/** Plan the next race of the season. */
export function planRace(c: Career): RacePlan {
  const L = LEAGUES[c.league]!;
  const no = c.season.race;
  const seed = (c.seed ^ Math.imul(c.week + 1, 0x9e3779b1) ^ Math.imul(c.league + 1, 0x85ebca6b)) >>> 0;
  const rng = new Rng(seed);
  const finale = no === L.races - 1;
  const field: Entrant[] = fieldNames(c.league).map((n) => {
    const d = rivalDef(n);
    const r = c.rivals[n];
    // rivals vary their plan in the Honey Masters and above
    const strategy: Strategy = c.league >= 3 && rng.float() < 0.4 ? (['front', 'draft', 'closer', 'brawler'] as Strategy[])[rng.int(4)]! : d.strategy;
    const stats = rivalStats(n, c.league, (r?.boost ?? 0) + (finale && c.league < 6 ? 2 : 0) + no * 0.6);
    const abil = RIVAL_ABILITIES[n] ?? [];
    return { name: n, stats, strategy, abilities: abil.slice(0, Math.min(abil.length, 3, 1 + (c.league >> 1))), color: d.color };
  });
  const wr = rng.float();
  const weather: Weather =
    L.length >= 0.7 && wr < 0.25
      ? { kind: 'wind', dir: rng.float() < 0.5 ? 1 : -1, label: '' }
      : wr < 0.45
        ? { kind: 'fog', dir: 0, label: 'FOG IN THE POLLEN STORES' }
        : { kind: 'clear', dir: 0, label: 'CLEAR SKIES' };
  if (weather.kind === 'wind') weather.label = weather.dir > 0 ? 'TAILWIND IN THE BREAKOUT' : 'HEADWIND IN THE BREAKOUT';
  return {
    seed,
    league: c.league,
    no,
    of: L.races,
    name: RACE_NAMES[c.league]?.[no] ?? `RACE ${no + 1}`,
    length: Math.round(TRACK_LENGTH * L.length),
    field,
    weather,
    finale,
    rough: c.league >= 4 ? (c.league === 4 ? 1 : 0.6) : 0,
  };
}

export { RIVAL_DEFS };
