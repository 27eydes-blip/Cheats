/**
 * Run 5 balance: whole careers with bot coaches, from the egg to the Queen's Crown.
 *
 *   npx esbuild scripts/balance.ts --bundle --platform=node --outfile=/tmp/bal.cjs
 *   node /tmp/bal.cjs careers <n> <offset> [coach]   -> JSON lines, one per career
 *
 * The bot is a "good player": it plays half its drills by hand (hand play can reach S and
 * breakthroughs; sim training caps at A), rests before it is worn out, keeps the mood up, trains
 * what Coach's Notes say to train, reads the field to pick a strategy, and makes the smart call.
 * `coach=casual` makes random calls, trains at random and picks a random strategy.
 *
 * The time model (seconds): a drill played by hand ~ its limit + 12 s of results; a simmed drill
 * or Rest/Feed/Play 9 s; a story event 25 s; race day 45 s of menus + the race in real time +
 * 4 s per coach call.
 */
import { Rng } from '../src/core/rng';
import { rating, STATS, type Stat } from '../src/career/bee';
import { ACTIONS_PER_WEEK, BALANCE, chooseEgg, closeSeason, endWeek, evolve, feed, GAME_INFO, GAMES, HOME_UPGRADES, newCareer, play, quickScore, recordRace, rest, takeAction, train, type Career, type Game } from '../src/career/career';
import { hooksFor, learnable } from '../src/career/abilities';
import { DRILLS } from '../src/career/drills';
import { LEAGUES, planRace, POINTS, PURSE } from '../src/career/leagues';
import { coachNotes, RaceDay, randomCoach, smartCoach } from '../src/career/raceday';
import { answerEvent, eventById, rollEvent, settleDuel } from '../src/career/story';
import type { Strategy } from '../src/career/rivals';

const HAND = Number(process.env.HAND ?? 0.75);
if (process.env.GAIN) BALANCE.gainK = Number(process.env.GAIN);
if (process.env.LGAIN) BALANCE.league = process.env.LGAIN.split(',').map(Number);
const STAT_GAME = Object.fromEntries(GAMES.map((g) => [GAME_INFO[g].stat, g])) as Record<Stat, Game>;
const LIMIT = Object.fromEntries(GAMES.map((g) => [g, DRILLS[g].limit])) as Record<string, number>;

interface RaceRow {
  lg: number;
  place: number;
  /** the field's ratings in finishing order (yours included), for upsets */
  ovr: number[];
}

export interface CareerRow {
  seed: number;
  crown: boolean;
  weeks: number;
  hours: number;
  races: number;
  /** hours to finish each league (cumulative) */
  leagueHours: number[];
  seasonsPerLeague: number[];
  injuries: number;
  abilities: number;
  stats: Record<Stat, number>;
  strategyUse: Record<string, number>;
  rows: RaceRow[];
}

function pickStrategy(c: Career, rng: Rng, casual: boolean): Strategy {
  const s = c.bee!.stats;
  if (casual) return (['front', 'draft', 'closer', 'brawler'] as Strategy[])[rng.int(4)]!;
  const plan = planRace(c);
  const top = [...STATS].sort((a, b) => s[b] - s[a]);
  if (plan.rough && s.grit >= s.speed) return 'brawler';
  if (top[0] === 'stamina' || top[1] === 'stamina') return 'closer';
  if (top[0] === 'speed' && s.boost >= s.stamina) return 'front';
  return 'draft';
}

export function runCareer(seed: number, casual = false, maxWeeks = 420): CareerRow {
  const rng = new Rng(seed * 7 + 1);
  const c = newCareer(seed);
  chooseEgg(c, rng.int(3), 'ZIP');
  const wallet = { pollen: 0 };
  let secs = 0;
  let injuries = 0;
  let nextStat: Stat | null = null;
  const leagueHours: number[] = [];
  const seasonsPerLeague: number[] = [];
  const strategyUse: Record<string, number> = {};
  const rows: RaceRow[] = [];
  let crown = false;
  while (c.week < maxWeeks && !crown) {
    const b = c.bee!;
    // the week's story first
    if (rollEvent(c) && c.event) {
      const e = eventById(c.event)!;
      const n = e.choices(c).length;
      const out = answerEvent(c, casual ? rng.int(n) : 0)!;
      if (out.pollen) wallet.pollen += out.pollen;
      if (out.usedAction) takeAction(c, { kind: 'event', gains: out.gains, mood: b.mood, bond: b.bond, fatigue: b.fatigue, line: '' });
      if (out.injured) injuries++;
      secs += 25;
    }
    // three actions
    while (c.actions.length < ACTIONS_PER_WEEK) {
      const hurt = b.injury > 0;
      if (!casual && (hurt || b.fatigue >= 52)) {
        takeAction(c, rest(c));
        secs += 9;
        continue;
      }
      if (!casual && b.mood <= 1) {
        const f = wallet.pollen >= 60 ? feed(c, 1, wallet, rng) : null;
        takeAction(c, f ?? play(c));
        secs += 9;
        continue;
      }
      if (hurt) {
        takeAction(c, rest(c));
        secs += 9;
        continue;
      }
      if (casual && rng.float() < 0.25) {
        takeAction(c, rng.float() < 0.5 ? rest(c) : play(c));
        secs += 9;
        continue;
      }
      // what to train: the notes' advice, else the weakest stat; never the same drill 3 in a row
      let stat: Stat = nextStat ?? [...STATS].sort((x, y) => b.stats[x] - b.stats[y])[0]!;
      if (casual) stat = STATS[rng.int(6)]!;
      let g = STAT_GAME[stat];
      if (c.lastGame === g && c.streak >= 2) g = GAMES[(GAMES.indexOf(g) + 1 + rng.int(5)) % 6]!;
      const byHand = rng.float() < HAND;
      const score = byHand ? Math.min(1, (casual ? 0.45 : 0.6) + 0.4 * Math.pow(rng.float(), 0.7)) : quickScore(b, g, rng);
      const r = train(c, g, score, rng, learnable);
      if (r.injured) injuries++;
      takeAction(c, r);
      secs += byHand ? LIMIT[g]! + 12 : 9;
      nextStat = null;
    }
    // race day
    const plan = planRace(c);
    const strat = pickStrategy(c, rng, casual);
    strategyUse[strat] = (strategyUse[strat] ?? 0) + 1;
    const d = new RaceDay(plan, b, strat, hooksFor(b));
    d.runAll(casual ? randomCoach(rng) : smartCoach);
    const order = d.finishNames();
    const L = LEAGUES[c.league]!;
    const place = order.indexOf(b.name) + 1;
    const out = recordRace(c, order, Math.round(PURSE[place - 1]! * L.purse), L.races, POINTS);
    wallet.pollen += Math.round(PURSE[place - 1]! * L.purse);
    settleDuel(c, order);
    const ovr = new Map<string, number>([[b.name, rating(d.bee.stats)], ...plan.field.map((e) => [e.name, rating(e.stats)] as [string, number])]);
    rows.push({ lg: c.league, place, ovr: order.map((n) => ovr.get(n)!) });
    secs += 45 + d.race.t + 4 * d.calls.length;
    const tip = [...coachNotes(d)].reverse().find((n) => n.stat);
    nextStat = tip?.stat ?? null;
    if (out.seasonOver) {
      const lg = c.league;
      const won = lg === 6 ? place === 1 : out.promoted;
      seasonsPerLeague[lg] = (seasonsPerLeague[lg] ?? 0) + 1;
      if (won) {
        wallet.pollen += Math.round(150 * L.purse);
        leagueHours[lg] = secs / 3600;
        if (lg === 6) crown = true;
      }
      closeSeason(c, won && lg < 6, L.prize);
    }
    endWeek(c);
    evolve(c);
    // a good player spends prize money on the home
    if (!casual) {
      for (const u of HOME_UPGRADES) {
        const lv = c.home[u.id];
        const cost = u.costs[lv];
        if (cost !== undefined && wallet.pollen >= cost + 80) {
          wallet.pollen -= cost;
          c.home[u.id]++;
        }
      }
    }
  }
  const b = c.bee!;
  return { seed, crown, weeks: c.week, hours: secs / 3600, races: b.record.races, leagueHours, seasonsPerLeague, injuries, abilities: b.abilities.length, stats: { ...b.stats }, strategyUse, rows };
}

if (process.argv[2] === 'careers') {
  const n = Number(process.argv[3] ?? 10);
  const off = Number(process.argv[4] ?? 0);
  const casual = process.argv[5] === 'casual';
  for (let i = 0; i < n; i++) {
    const row = runCareer(1 + off + i, casual);
    process.stdout.write(JSON.stringify(row) + '\n');
  }
}
