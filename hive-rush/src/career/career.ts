/**
 * The career: your bee, the week (3 actions + race day), the league season, the Hive Home and
 * the Hall of Legends. Pure rules (no DOM): the game's screens and the balance simulator both
 * drive these functions, so what the simulator measures is what the player gets.
 */
import { Rng } from '../core/rng';
import type { BeeCard, Bracket } from './friends';
import { addBond, capStats, gain, hatch, moodShift, rollEggs, STATS, statCap, type Bee, type Egg, type Stat } from './bee';

// ---------------------------------------------------------------------------------------------
// actions

export const GAMES = ['sprint', 'dodge', 'endurance', 'boostlab', 'gauntlet', 'forks'] as const;
export type Game = (typeof GAMES)[number];
export const GAME_INFO: Record<Game, { name: string; stat: Stat; also: Stat; blurb: string }> = {
  sprint: { name: 'SPRINT DRILLS', stat: 'speed', also: 'boost', blurb: 'Fly the corridor flat out. Distance in 30 s.' },
  dodge: { name: 'DODGE COURSE', stat: 'agility', also: 'smarts', blurb: 'Hazards everywhere. Do not get hit.' },
  endurance: { name: 'ENDURANCE FLIGHT', stat: 'stamina', also: 'grit', blurb: 'A long flight. Keep your pollen chain alive.' },
  boostlab: { name: 'BOOST LAB', stat: 'boost', also: 'speed', blurb: 'Rings and boosts. Chain them.' },
  gauntlet: { name: 'WASP GAUNTLET', stat: 'grit', also: 'agility', blurb: 'Through the Wasp Breach. Take it and keep going.' },
  forks: { name: 'FORK MAZE', stat: 'smarts', also: 'agility', blurb: 'Find the shortcut at every fork.' },
};
/** which game each personality enjoys (mood up, a little extra gain) */
export const FAVORITE: Record<Bee['personality'], Game> = { hothead: 'sprint', calm: 'endurance', showoff: 'boostlab', clever: 'forks', scrappy: 'gauntlet' };

export type Grade = 'S' | 'A' | 'B' | 'C';
export const GRADE_GAIN: Record<Grade, number> = { S: 6, A: 4.5, B: 3.2, C: 2 };
/** the growth rate (tuned by scripts/balance.ts: a good player takes the Crown in ~8-12 hours) */
export const BALANCE = { gainK: 0.14, league: [3.0, 2.4, 1.35, 1.0, 0.68, 0.62, 0.8] };
/** this league's growth rate: training, sparring, nectar and story gains all scale with it */
export const growth = (c: Career): number => BALANCE.gainK * (BALANCE.league[c.league] ?? 1);

export type ActionKind = 'train' | 'rest' | 'feed' | 'play' | 'spar' | 'forage' | 'study' | 'cross' | 'event';
export interface ActionResult {
  kind: ActionKind;
  game?: Game;
  grade?: Grade;
  gains: Partial<Record<Stat, number>>;
  /** a perfect run: bigger gain, maybe an ability */
  breakthrough?: boolean;
  learned?: string;
  injured?: boolean;
  mood: number;
  bond: number;
  fatigue: number;
  line: string;
  /** Pollen earned by this action (foraging) */
  pollen?: number;
  /** a sparring match won */
  won?: boolean;
}

export const NECTARS = [
  { id: 'plain', name: 'CLOVER NECTAR', cost: 30, fatigue: -12, mood: 1, stat: 0 },
  { id: 'royal', name: 'ROYAL NECTAR', cost: 90, fatigue: -20, mood: 1, stat: 2 },
] as const;

export const HOME_UPGRADES = [
  { id: 'nest', name: 'COSY NEST', blurb: 'Better rest: more fatigue off per Rest.', costs: [150, 400, 900] },
  { id: 'garden', name: 'NECTAR GARDEN', blurb: 'Cheaper food (-20% a level).', costs: [120, 350, 800] },
  { id: 'wing', name: 'TRAINING WING', blurb: 'A small bonus to every training gain.', costs: [200, 500, 1100] },
] as const;
export type HomeId = (typeof HOME_UPGRADES)[number]['id'];

// ---------------------------------------------------------------------------------------------
// the career state

export interface RivalState {
  /** relation with your bee: -100 bitter rivals .. 100 mentor/friend */
  rel: number;
  /** extra stat growth from seasons and story */
  boost: number;
}

export interface Legend {
  name: string;
  personality: Bee['personality'];
  hue: number;
  stage: number;
  gen: number;
  stats: Bee['stats'];
  abilities: string[];
  record: Bee['record'];
  league: number;
  weeks: number;
  crown: boolean;
}

export interface Career {
  v: 1;
  seed: number;
  bee: Bee | null;
  /** eggs on offer (a new career or a legacy hatch) */
  eggs: Egg[] | null;
  /** legacy waiting to pass to the next hatch */
  legacy: { ability: string; head: number; hue: number; parent: string; gen: number } | null;
  week: number;
  league: number;
  /** this season: race index, Zip's places so far, how many seasons in this league */
  season: { race: number; places: number[]; tries: number; points?: Record<string, number>; strategy?: string };
  /** actions taken this week (3 then race day) */
  actions: ActionResult[];
  /** same training in a row (boredom) */
  lastGame: string;
  streak: number;
  rivals: Record<string, RivalState>;
  home: Record<HomeId, number>;
  hall: Legend[];
  flags: Record<string, number>;
  /** a story event waiting to be answered this week */
  event: string | null;
  /** friends' bees (share codes) and the weekly Hive Tournament */
  friends: BeeCard[];
  cup: { week: string; entry: BeeCard; at: number; result: Bracket | null } | null;
  cupWins: number;
  /** total races / time played estimate (balance) */
  stats: { races: number; trainings: number; promos: number };
}

export const ACTIONS_PER_WEEK = 3;

export function newCareer(seed: number): Career {
  return {
    v: 1,
    seed,
    bee: null,
    eggs: rollEggs(seed),
    legacy: null,
    week: 0,
    league: 0,
    season: { race: 0, places: [], tries: 1 },
    actions: [],
    lastGame: '',
    streak: 0,
    rivals: {},
    home: { nest: 0, garden: 0, wing: 0 },
    hall: [],
    flags: {},
    event: null,
    friends: [],
    cup: null,
    cupWins: 0,
    stats: { races: 0, trainings: 0, promos: 0 },
  };
}

/** Choose an egg and name the bee. */
export function chooseEgg(c: Career, i: number, name: string): Bee {
  const egg = c.eggs![i]!;
  const L = c.legacy;
  if (L) egg.hue = Math.round(egg.hue * 0.5 + L.hue * 0.5);
  const b = hatch(egg, name, L ? L.head : 0, L ? L.gen + 1 : 1, L ? L.parent : '');
  // a rival's name would mix up the standings
  if (['VEX', 'TANK', 'JINX', 'RONIN', 'GLITCH', 'WRAITH', 'NOVA', 'AURA'].includes(b.name)) b.name = `${b.name} JR`;
  if (L && L.ability) {
    b.abilities.push(L.ability);
    b.equipped.push(L.ability);
  }
  c.bee = b;
  c.eggs = null;
  c.legacy = null;
  c.league = 0;
  c.season = { race: 0, places: [], tries: 1 };
  c.actions = [];
  c.week = 0;
  c.rivals = {};
  // story flags are per bee; the hall remembers how many crowns the family has
  c.flags = { hatchedGen: b.gen, crowns: c.flags.crowns ?? 0 };
  return b;
}

/** the legacy head start a retiring bee leaves: more for a longer, better career */
export function legacyHead(c: Career): number {
  const b = c.bee!;
  const crown = b.record.trophies.includes("THE QUEEN'S CROWN") ? 3 : 0;
  return Math.min(12, 2 + c.league + crown + Math.min(3, b.gen - 1));
}

/**
 * Retire your bee into the Hall of Legends. It passes on one ability (the coach's pick, or
 * none), a stat head start, and a trace of its colour to the next egg. Three new eggs are rolled.
 */
export function retire(c: Career, ability: string | null): Legend {
  const b = c.bee!;
  const crown = b.record.trophies.includes("THE QUEEN'S CROWN");
  const legend: Legend = {
    name: b.name,
    personality: b.personality,
    hue: b.hue,
    stage: b.stage,
    gen: b.gen,
    stats: { ...b.stats },
    abilities: [...b.equipped],
    record: { ...b.record, trophies: [...b.record.trophies] },
    league: c.league,
    weeks: b.weeks,
    crown,
  };
  c.hall.push(legend);
  c.legacy = { ability: ability && b.abilities.includes(ability) ? ability : '', head: legacyHead(c), hue: b.hue, parent: b.name, gen: b.gen };
  if (crown) c.flags.crowns = (c.flags.crowns ?? 0) + 1;
  c.eggs = rollEggs((c.seed ^ Math.imul(c.hall.length + 1, 0x51ed27)) >>> 0);
  c.bee = null;
  c.actions = [];
  c.event = null;
  return legend;
}

export const nectarCost = (c: Career, i: number): number => Math.round(NECTARS[i]!.cost * (1 - 0.2 * c.home.garden));

// ---------------------------------------------------------------------------------------------
// training: the grade -> stat gains, fatigue, mood, breakthroughs and injuries

/**
 * Apply a training result. `score` is the game's own 0..1 performance (played by hand, or the
 * quick-train estimate). Fatigue and mood shape the grade; perfect runs break through.
 */
export function train(c: Career, game: Game, score: number, rng: Rng, learnable: (b: Bee, rng: Rng) => string | null): ActionResult {
  const b = c.bee!;
  const info = GAME_INFO[game];
  // tired bees train badly; a bad mood costs a little
  const tiredK = b.fatigue > 50 ? 1 - (b.fatigue - 50) / 110 : 1;
  const s = Math.max(0, Math.min(1, score)) * tiredK;
  const grade: Grade = s >= 0.9 ? 'S' : s >= 0.7 ? 'A' : s >= 0.45 ? 'B' : 'C';
  const fav = FAVORITE[b.personality] === game;
  const mul = growth(c) * MOODK[b.mood]! * (fav ? 1.15 : 1) * (1 + 0.05 * c.home.wing) * diminish(b, info.stat);
  const breakthrough = grade === 'S' && score >= 0.97;
  const gains: Partial<Record<Stat, number>> = {};
  gains[info.stat] = gain(b, info.stat, GRADE_GAIN[grade] * mul * (breakthrough ? 1.6 : 1));
  gains[info.also] = (gains[info.also] ?? 0) + gain(b, info.also, GRADE_GAIN[grade] * 0.4 * mul);
  let learned: string | undefined;
  if (breakthrough) {
    const a = learnable(b, rng);
    if (a && rng.float() < 0.5) {
      learned = a;
      b.abilities.push(a);
      if (b.equipped.length < 4) b.equipped.push(a);
    }
  }
  // fatigue and injury: training while worn out can hurt
  let injured = false;
  if (b.fatigue > 60 && rng.float() < (b.fatigue - 60) / 160) {
    injured = true;
    b.injury = 1;
    moodShift(b, -1);
  }
  b.fatigue = Math.min(100, b.fatigue + 17);
  // boredom: the same drill three times running
  if (c.lastGame === game) c.streak++;
  else c.streak = 1;
  c.lastGame = game;
  if (fav) moodShift(b, 1);
  else if (c.streak >= 3) moodShift(b, -1);
  if (b.fatigue >= 85) moodShift(b, -1);
  addBond(b, 1);
  c.stats.trainings++;
  return { kind: 'train', game, grade, gains, breakthrough, learned, injured, mood: b.mood, bond: b.bond, fatigue: b.fatigue, line: '' };
}

const MOODK = [0.8, 0.88, 1, 1.08, 1.16];

/** Gains taper as a stat nears its cap (the last points are the hardest). */
function diminish(b: Bee, s: Stat): number {
  const cap = statCap(b);
  const room = (cap - b.stats[s]) / cap;
  return 0.45 + 0.75 * Math.min(1, room * 2.2);
}

/** The quick-train estimate of a game's score (for "SIM IT" and the balance bots). */
export function quickScore(b: Bee, game: Game, rng: Rng): number {
  const st = b.stats[GAME_INFO[game].stat];
  // sim training is capped at an A: playing it yourself is how you get S and breakthroughs
  return Math.min(0.86, 0.38 + 0.0035 * st + 0.08 * (b.mood - 2) + rng.float() * 0.35);
}

export function rest(c: Career): ActionResult {
  const b = c.bee!;
  b.fatigue = Math.max(0, b.fatigue - (38 + 10 * c.home.nest));
  if (b.mood < 2) moodShift(b, 1);
  addBond(b, 1);
  c.streak = 0;
  c.lastGame = '';
  return { kind: 'rest', gains: {}, mood: b.mood, bond: b.bond, fatigue: b.fatigue, line: '' };
}

export function feed(c: Career, i: number, wallet: { pollen: number }, rng: Rng): ActionResult | null {
  const n = NECTARS[i]!;
  const cost = nectarCost(c, i);
  if (wallet.pollen < cost) return null;
  wallet.pollen -= cost;
  const b = c.bee!;
  b.fatigue = Math.max(0, b.fatigue + n.fatigue);
  moodShift(b, n.mood);
  addBond(b, 2);
  const gains: Partial<Record<Stat, number>> = {};
  if (n.stat) {
    const s = STATS[rng.int(STATS.length)]!;
    gains[s] = gain(b, s, n.stat * growth(c) * 2.5);
  }
  return { kind: 'feed', gains, mood: b.mood, bond: b.bond, fatigue: b.fatigue, line: '' };
}

export function play(c: Career): ActionResult {
  const b = c.bee!;
  moodShift(b, 1);
  addBond(b, 5);
  b.fatigue = Math.max(0, b.fatigue - 6);
  c.streak = 0;
  return { kind: 'play', gains: {}, mood: b.mood, bond: b.bond, fatigue: b.fatigue, line: '' };
}

/** Spar with a rival: small gains in two stats and a step in that rivalry. */
export function spar(c: Career, rival: string, stats: [Stat, Stat], won: boolean): ActionResult {
  const b = c.bee!;
  const gains: Partial<Record<Stat, number>> = {};
  const k = (won ? 2.6 : 1.8) * growth(c) * 2.5;
  gains[stats[0]] = gain(b, stats[0], k * MOODK[b.mood]!);
  gains[stats[1]] = gain(b, stats[1], k * MOODK[b.mood]!);
  const r = (c.rivals[rival] ??= { rel: 0, boost: 0 });
  r.rel = Math.max(-100, Math.min(100, r.rel + (won ? 6 : 3)));
  b.fatigue = Math.min(100, b.fatigue + 12);
  addBond(b, 1);
  return { kind: 'spar', gains, mood: b.mood, bond: b.bond, fatigue: b.fatigue, line: rival, won };
}

// ---------------------------------------------------------------------------------------------
// forage and study: two quieter ways to spend an action

/** Fly the meadows for Pollen: a little tiring, and sometimes a lucky find (a stat point). */
export function forage(c: Career, wallet: { pollen: number }, rng: Rng): ActionResult {
  const b = c.bee!;
  const pollen = Math.round((18 + 9 * c.league) * (0.8 + rng.float() * 0.6) * (b.personality === 'scrappy' ? 1.2 : 1));
  wallet.pollen += pollen;
  b.fatigue = Math.min(100, b.fatigue + 8);
  addBond(b, 1);
  const gains: Partial<Record<Stat, number>> = {};
  let line = `Found ✿${pollen} in the meadow.`;
  if (rng.float() < 0.25) {
    const st = STATS[rng.int(STATS.length)]!;
    gains[st] = gain(b, st, 1.4 * growth(c) * 2.5);
    line += ' And a patch of wild royal clover!';
  }
  c.streak = 0;
  return { kind: 'forage', gains, mood: b.mood, bond: b.bond, fatigue: b.fatigue, line, pollen };
}

/** Watch race tapes: Smarts, plus a little of the stat the next field is strongest in. Restful. */
export function study(c: Career, focus: Stat): ActionResult {
  const b = c.bee!;
  const k = growth(c) * MOODK[b.mood]! * (b.personality === 'clever' ? 1.2 : 1);
  const gains: Partial<Record<Stat, number>> = {};
  gains.smarts = gain(b, 'smarts', GRADE_GAIN.B * 0.55 * k * diminish(b, 'smarts'));
  if (focus !== 'smarts') gains[focus] = gain(b, focus, GRADE_GAIN.B * 0.2 * k * diminish(b, focus));
  b.fatigue = Math.max(0, b.fatigue - 4);
  if (b.personality === 'clever') moodShift(b, 1);
  c.streak = 0;
  return { kind: 'study', gains, mood: b.mood, bond: b.bond, fatigue: b.fatigue, line: focus };
}

/** Cross-train: a mixed session for the two weakest stats. Evens out a lopsided bee. */
export function crossTrain(c: Career): ActionResult {
  const b = c.bee!;
  const weak = [...STATS].sort((x, y) => b.stats[x] - b.stats[y]).slice(0, 2);
  const k = growth(c) * MOODK[b.mood]! * (1 + 0.05 * c.home.wing);
  const gains: Partial<Record<Stat, number>> = {};
  for (const s of weak) gains[s] = gain(b, s, GRADE_GAIN.B * 0.5 * k * diminish(b, s));
  b.fatigue = Math.min(100, b.fatigue + 12);
  addBond(b, 1);
  c.streak = 0;
  c.lastGame = '';
  return { kind: 'cross', gains, mood: b.mood, bond: b.bond, fatigue: b.fatigue, line: weak.join(' + ') };
}

// ---------------------------------------------------------------------------------------------
// the weekly challenge: one small goal a week for a Pollen bonus

export type WeeklyGoal = { kind: 'grade'; game: Game; text: string; reward: number } | { kind: 'sparwin' | 'forage' | 'study' | 'any-s'; text: string; reward: number };

export function weeklyGoal(c: Career): WeeklyGoal | null {
  if (c.week === 0) return null;
  const rng = new Rng((c.seed ^ Math.imul(c.week + 7, 0x2c1b3c6d)) >>> 0);
  const reward = 30 + 12 * c.league;
  const r = rng.int(10);
  if (r < 5) {
    const game = GAMES[rng.int(GAMES.length)]!;
    return { kind: 'grade', game, text: `Get an A or better in ${GAME_INFO[game].name}.`, reward };
  }
  if (r < 7) return { kind: 'sparwin', text: 'Win a sparring match.', reward };
  if (r < 8) return { kind: 'forage', text: 'Make a lucky find while foraging.', reward };
  if (r < 9) return { kind: 'study', text: 'Study the race tapes.', reward: Math.round(reward * 0.6) };
  return { kind: 'any-s', text: 'Earn an S grade in any drill.', reward: reward * 2 };
}

export function goalMet(g: WeeklyGoal, r: ActionResult): boolean {
  switch (g.kind) {
    case 'grade':
      return r.kind === 'train' && r.game === g.game && (r.grade === 'A' || r.grade === 'S');
    case 'sparwin':
      return r.kind === 'spar' && !!r.won;
    case 'forage':
      return r.kind === 'forage' && Object.keys(r.gains).length > 0;
    case 'study':
      return r.kind === 'study';
    case 'any-s':
      return r.kind === 'train' && r.grade === 'S';
  }
}

/** After an action: pays the week's challenge once. Returns the Pollen paid (0 if none). */
export function claimGoal(c: Career, r: ActionResult, wallet: { pollen: number }): number {
  const g = weeklyGoal(c);
  if (!g || c.flags.goalWeek === c.week + 1 || !goalMet(g, r)) return 0;
  c.flags.goalWeek = c.week + 1;
  wallet.pollen += g.reward;
  return g.reward;
}

/** Record an action taken this week. Returns true when the week's actions are done. */
export function takeAction(c: Career, r: ActionResult): boolean {
  c.actions.push(r);
  return c.actions.length >= ACTIONS_PER_WEEK;
}

/**
 * Growth stage the bee should be at: Young Bee after its first training week, then one stage per
 * promotion out of Meadow Circuit, Honey Masters and the Royal Grand Prix.
 */
export function stageFor(c: Career): number {
  const b = c.bee!;
  if (b.weeks < 1 && c.actions.length < ACTIONS_PER_WEEK) return 0;
  if (c.league >= 6) return 4;
  if (c.league >= 4) return 3;
  if (c.league >= 2) return 2;
  return 1;
}

/** Evolve if due; returns the new stage or -1. */
export function evolve(c: Career): number {
  const b = c.bee!;
  const s = stageFor(c);
  if (s <= b.stage) return -1;
  b.stage = s;
  // an evolution is a lift: +2 to every stat, and the new caps open up
  for (const k of STATS) b.stats[k] += 2;
  capStats(b.stats, b.stage);
  moodShift(b, 2);
  return s;
}

/** After race day: the week ends. Bond grows with time together; injuries heal. */
export function endWeek(c: Career): void {
  const b = c.bee!;
  b.weeks++;
  c.week++;
  addBond(b, 2);
  b.fatigue = Math.max(0, b.fatigue - 8);
  if (b.injury > 0) b.injury--;
  c.actions = [];
  // mood drifts back towards NORMAL a little
  if (b.mood > 3 && (c.week & 1) === 0) moodShift(b, -1);
}

// ---------------------------------------------------------------------------------------------
// race day results and the season

export interface RaceOutcome5 {
  place: number;
  purse: number;
  points: number;
  seasonOver: boolean;
  promoted: boolean;
  /** finishing order (names, Zip as his own name) */
  order: string[];
}

/** Credit a race: record, mood, bond, fatigue, season points; returns what happened. */
export function recordRace(c: Career, order: string[], purseBase: number, races: number, points: readonly number[]): RaceOutcome5 {
  const b = c.bee!;
  const place = order.indexOf(b.name) + 1;
  const pts = (c.season.points ??= {});
  order.forEach((n, i) => (pts[n] = (pts[n] ?? 0) + (points[i] ?? 0)));
  c.season.places.push(place);
  c.season.race++;
  c.stats.races++;
  b.record.races++;
  if (place === 1) b.record.wins++;
  if (place <= 3) b.record.podiums++;
  // how it feels: wins lift, losses sting (a scrappy bee shrugs, a hothead fumes)
  if (place === 1) moodShift(b, b.personality === 'showoff' || b.personality === 'hothead' ? 2 : 1);
  else if (place >= 5 && b.personality !== 'scrappy') moodShift(b, b.personality === 'hothead' ? -2 : -1);
  addBond(b, place === 1 ? 4 : 2);
  b.fatigue = Math.min(100, b.fatigue + 10);
  // rivalries: a close finish stings the loser; a rival you keep beating trains harder
  order.forEach((n, i) => {
    if (n === b.name) return;
    const r = (c.rivals[n] ??= { rel: 0, boost: 0 });
    const gap = i + 1 - place;
    if (Math.abs(gap) === 1) r.rel = Math.max(-100, r.rel - 3);
    if (gap > 0) r.boost = Math.min(8, r.boost + 0.25);
  });
  const seasonOver = c.season.race >= races;
  return { place, purse: purseBase, points: points[place - 1] ?? 0, seasonOver, promoted: seasonOver && place <= 3, order };
}

/** End of a season: promotion (next league, trophy) or another go at this one. */
export function closeSeason(c: Career, promoted: boolean, trophy: string): void {
  if (promoted) {
    c.league++;
    c.stats.promos++;
    c.bee!.record.trophies.push(trophy);
    c.bee!.record.seasons++;
    c.season = { race: 0, places: [], tries: 1, points: {}, strategy: c.season.strategy };
  } else c.season = { race: 0, places: [], tries: c.season.tries + 1, points: {}, strategy: c.season.strategy };
}
