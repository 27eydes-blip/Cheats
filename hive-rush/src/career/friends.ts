/**
 * Race your friends' bees, and the weekly Hive Tournament.
 *
 * A bee travels as a share code: its stats, abilities and the coach's strategy, packed into
 * base64 with a checksum so a typo is caught. A friend's bee races yours in the same sim, its
 * coach calls made by the AI from its strategy. Nobody needs to be online together.
 *
 * Everything goes through `HiveService`, which is local today (codes and a seeded bracket). The
 * same shape moves onto Supabase later: `publish` becomes an insert, `lookup` a select by code,
 * and the tournament a scheduled job writing brackets that `tournament()` reads back.
 */
import { Rng } from '../core/rng';
import { PERSONALITIES, STAGE_CAP, STATS, type Bee, type Personality, type Stats } from './bee';
import type { Career } from './career';
import { LEAGUES, RIVAL_DEFS } from './leagues';
import { RaceDay, smartCoach, type AbilityHook, type Entrant, type RacePlan } from './raceday';
import { ABILITY, RIVAL_FX } from './abilities';
import { LEAGUE_LEVEL, rivalStats, type Strategy } from './rivals';
import { TRACK_LENGTH } from '../world/track';

export interface BeeCard {
  v: 1;
  name: string;
  personality: Personality;
  hue: number;
  stage: number;
  gen: number;
  stats: Stats;
  /** equipped abilities, up to 4 */
  abilities: string[];
  strategy: Strategy;
  /** a career summary for the card */
  wins: number;
  races: number;
  league: number;
}

const STRATS: Strategy[] = ['front', 'draft', 'closer', 'brawler'];

export function cardOf(c: Career, strategy?: string): BeeCard {
  const b = c.bee!;
  return {
    v: 1,
    name: b.name,
    personality: b.personality,
    hue: b.hue,
    stage: b.stage,
    gen: b.gen,
    stats: { ...b.stats },
    abilities: b.equipped.slice(0, 4),
    strategy: (STRATS.includes(strategy as Strategy) ? strategy : c.season.strategy && STRATS.includes(c.season.strategy as Strategy) ? c.season.strategy : 'draft') as Strategy,
    wins: b.record.wins,
    races: b.record.races,
    league: c.league,
  };
}

// --- the share code --------------------------------------------------------------------------

function sum(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
  return ((h >>> 0) % 0x10000).toString(16).toUpperCase().padStart(4, '0');
}
const b64 = (s: string): string => btoa(unescape(encodeURIComponent(s))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64 = (s: string): string => decodeURIComponent(escape(atob(s.replace(/-/g, '+').replace(/_/g, '/'))));

/** compact: [name, personality index, hue, stage, gen, 6 stats, abilities, strategy, wins, races, league] */
export function encodeCard(card: BeeCard): string {
  const packed = JSON.stringify([card.name, PERSONALITIES.indexOf(card.personality), card.hue, card.stage, card.gen, STATS.map((s) => card.stats[s]), card.abilities, STRATS.indexOf(card.strategy), card.wins, card.races, card.league]);
  const body = b64(packed);
  return `HIVE-${body}-${sum(body)}`;
}

/** Decode and sanitise a share code; null if it is broken, tampered or not a bee. */
export function decodeCard(code: string): BeeCard | null {
  const m = /^HIVE-([A-Za-z0-9_-]+)-([0-9A-F]{4})$/.exec(code.trim().replace(/\s+/g, ''));
  if (!m || sum(m[1]!) !== m[2]) return null;
  try {
    const a = JSON.parse(unb64(m[1]!)) as unknown[];
    if (!Array.isArray(a) || a.length < 11) return null;
    const [name, pi, hue, stage, gen, st, ab, si, wins, races, league] = a as [string, number, number, number, number, number[], string[], number, number, number, number];
    if (typeof name !== 'string' || !Array.isArray(st) || st.length !== 6 || !Array.isArray(ab)) return null;
    const stg = Math.max(0, Math.min(4, Math.floor(Number(stage) || 0)));
    const cap = STAGE_CAP[stg]!;
    const stats = {} as Stats;
    STATS.forEach((s, i) => (stats[s] = Math.max(1, Math.min(cap, Math.round(Number(st[i]) || 1)))));
    return {
      v: 1,
      name: name.toUpperCase().replace(/[^A-Z0-9 ]/g, '').slice(0, 8) || 'FRIEND',
      personality: PERSONALITIES[Math.max(0, Math.min(4, Math.floor(Number(pi) || 0)))]!,
      hue: Math.max(0, Math.min(359, Math.round(Number(hue) || 0))),
      stage: stg,
      gen: Math.max(1, Math.min(99, Math.floor(Number(gen) || 1))),
      stats,
      abilities: [...new Set(ab.filter((x) => typeof x === 'string' && ABILITY.has(x)))].slice(0, 4),
      strategy: STRATS[Math.max(0, Math.min(3, Math.floor(Number(si) || 0)))]!,
      wins: Math.max(0, Math.floor(Number(wins) || 0)),
      races: Math.max(0, Math.floor(Number(races) || 0)),
      league: Math.max(0, Math.min(LEAGUES.length - 1, Math.floor(Number(league) || 0))),
    };
  } catch {
    return null;
  }
}

/** a card raced as your-side bee (the sim's main racer) */
export function beeFromCard(card: BeeCard): Bee {
  return {
    v: 1,
    id: `card-${card.name}`,
    name: card.name,
    seed: card.hue * 977 + card.gen,
    personality: card.personality,
    stats: { ...card.stats },
    stage: card.stage,
    mood: 2,
    bond: 50,
    fatigue: 0,
    injury: 0,
    hue: card.hue,
    abilities: [...card.abilities],
    equipped: [...card.abilities],
    gen: card.gen,
    parent: '',
    weeks: 0,
    record: { races: card.races, wins: card.wins, podiums: 0, trophies: [], seasons: 0 },
  };
}

/** a card raced in the field: rivals' abilities fire as phase-of-race lifts (RIVAL_FX) */
export function entrantOf(card: BeeCard, color: string): Entrant {
  return { name: card.name, stats: { ...card.stats }, strategy: card.strategy, abilities: card.abilities.filter((a) => a in RIVAL_FX), color };
}

export function hueColor(h: number): string {
  return `hsl(${h},85%,60%)`;
}

/**
 * A friendly: your bee vs your friend's, with four rivals filling the field at the stronger bee's
 * league. Full-length track, clear skies, no points or prize: just bragging rights.
 */
export function friendPlan(friend: BeeCard, league: number, seed: number, mine = ''): RacePlan {
  const lg = Math.max(0, Math.min(LEAGUES.length - 1, league));
  let name = friend.name;
  if (name === mine) name = `${name}*`;
  const others = RIVAL_DEFS.filter((d) => d.from <= lg && d.name !== 'AURA').slice(-4);
  const field: Entrant[] = [
    entrantOf({ ...friend, name }, hueColor(friend.hue)),
    ...others.map((d) => ({ name: d.name, stats: rivalStats(d.name, lg, 0), strategy: d.strategy, abilities: [], color: d.color })),
  ];
  return { seed: seed >>> 0, league: lg, no: 0, of: 1, name: 'FRIENDLY', length: TRACK_LENGTH, field, weather: { kind: 'clear', dir: 0, label: 'CLEAR SKIES' }, finale: false };
}

// --- the Hive Tournament ---------------------------------------------------------------------

/** ISO week key, e.g. 2026-W50 */
export function weekKey(d: Date): string {
  const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const day = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - day);
  const y = t.getUTCFullYear();
  const wk = Math.ceil(((t.getTime() - Date.UTC(y, 0, 1)) / 86400000 + 1) / 7);
  return `${y}-W${String(wk).padStart(2, '0')}`;
}

const HIVE_NAMES = ['BUZZ', 'HONEYBUN', 'STING', 'DOT', 'MAPLE', 'COMET', 'PIP', 'SUNNY', 'BRAMBLE', 'FIZZ', 'NECTA', 'WALTZ'];

/** a hive bee for this week's bracket (deterministic from the week) */
export function hiveBee(week: string, i: number, level: number): BeeCard {
  const rng = new Rng(`${week}:${i}`);
  const stats = {} as Stats;
  for (const s of STATS) stats[s] = Math.max(1, Math.min(100, Math.round(level + (rng.float() - 0.5) * 18)));
  const ab = [...ABILITY.keys()].filter((a) => ABILITY.get(a)!.tier !== 'legendary');
  return {
    v: 1,
    name: HIVE_NAMES[(rng.int(HIVE_NAMES.length) + i) % HIVE_NAMES.length]!,
    personality: PERSONALITIES[rng.int(5)]!,
    hue: rng.int(360),
    stage: level > 68 ? 4 : level > 50 ? 3 : 2,
    gen: 1 + rng.int(3),
    stats,
    abilities: [ab[rng.int(ab.length)]!, ab[rng.int(ab.length)]!].filter((x, k, arr) => arr.indexOf(x) === k),
    strategy: STRATS[rng.int(4)]!,
    wins: rng.int(30),
    races: 30 + rng.int(40),
    league: Math.min(6, Math.max(0, LEAGUE_LEVEL.findIndex((l) => l >= level))),
  };
}

export interface Match {
  a: string;
  b: string;
  winner: string;
  /** combined finishing places over the two legs (lower wins) */
  score: [number, number];
}
export interface Bracket {
  week: string;
  entrants: BeeCard[];
  rounds: Match[][];
  champion: string;
}

/**
 * Head-to-head, two legs so neither bee has the home side: each leg one bee races as the main
 * racer (its abilities in full, the smart coach) and the other in the field.
 */
export function duel(a: BeeCard, b: BeeCard, seed: number, hooks: (b: Bee) => AbilityHook[]): Match {
  let pa = 0;
  let pb = 0;
  const lg = Math.max(a.league, b.league);
  for (const leg of [0, 1]) {
    const [me, them] = leg ? [b, a] : [a, b];
    const plan = friendPlan(them, lg, seed + leg * 7919, me.name);
    const bee = beeFromCard(me);
    const d = new RaceDay(plan, bee, me.strategy, hooks(bee));
    d.runAll(smartCoach);
    const order = d.order();
    const pm = order.indexOf(-1) + 1;
    const pt = order.indexOf(0) + 1;
    if (leg) {
      pb += pm;
      pa += pt;
    } else {
      pa += pm;
      pb += pt;
    }
  }
  const winner = pa < pb || (pa === pb && (seed & 1) === 0) ? a.name : b.name;
  return { a: a.name, b: b.name, winner, score: [pa, pb] };
}

/** Run an 8-bee bracket: your entry, your friends, and hive bees to fill it. */
export function runBracket(week: string, entry: BeeCard, friends: BeeCard[], hooks: (b: Bee) => AbilityHook[]): Bracket {
  const it = bracketSteps(week, entry, friends, hooks);
  for (;;) {
    const r = it.next();
    if (r.done) return r.value;
  }
}

/** The bracket one duel at a time (the UI races one per frame); returns the finished bracket. */
export function* bracketSteps(week: string, entry: BeeCard, friends: BeeCard[], hooks: (b: Bee) => AbilityHook[]): Generator<Match, Bracket> {
  const level = Math.round(STATS.reduce((s, k) => s + entry.stats[k], 0) / 6);
  const pool: BeeCard[] = [entry];
  for (const f of friends) if (pool.length < 8 && !pool.some((p) => p.name === f.name)) pool.push(f);
  for (let i = 0; pool.length < 8; i++) {
    const hb = hiveBee(week, i, level);
    if (!pool.some((p) => p.name === hb.name)) pool.push(hb);
  }
  // seeded draw: the same week, the same bracket
  const rng = new Rng(`draw:${week}`);
  const draw = [pool[0]!, ...pool.slice(1).sort(() => rng.float() - 0.5)];
  const rounds: Match[][] = [];
  let alive = draw;
  let seed = new Rng(`race:${week}`).int(1e9);
  while (alive.length > 1) {
    const ms: Match[] = [];
    const next: BeeCard[] = [];
    for (let i = 0; i < alive.length; i += 2) {
      const m = duel(alive[i]!, alive[i + 1]!, seed++, hooks);
      ms.push(m);
      next.push(m.winner === alive[i]!.name ? alive[i]! : alive[i + 1]!);
      yield m;
    }
    rounds.push(ms);
    alive = next;
  }
  return { week, entrants: draw, rounds, champion: alive[0]!.name };
}

// --- the service (local now; Supabase later) ---------------------------------------------------

export interface HiveService {
  /** a code your friends can paste */
  publish(card: BeeCard): string;
  /** look up a friend's bee by code */
  lookup(code: string): BeeCard | null;
}

export const localHive: HiveService = {
  publish: encodeCard,
  lookup: decodeCard,
};
