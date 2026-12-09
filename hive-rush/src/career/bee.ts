/**
 * Your bee (Run 5): the heart of the career. Pure data and rules, no DOM, no rendering, so the
 * balance simulator runs it in Node exactly as the game does.
 *
 *  - six stats, 1..100, capped by growth stage
 *  - a personality picked at hatching (it shows in training, racing and talk)
 *  - mood (GRUMPY..FIRED UP), bond (0..100), fatigue (0..100) and injury weeks
 *  - growth stages Larva -> Young Bee -> Racer -> Champion -> Legend
 */
import { Rng } from '../core/rng';

export const STATS = ['speed', 'agility', 'stamina', 'boost', 'grit', 'smarts'] as const;
export type Stat = (typeof STATS)[number];
export type Stats = Record<Stat, number>;
export const STAT_LABEL: Record<Stat, string> = { speed: 'SPEED', agility: 'AGILITY', stamina: 'STAMINA', boost: 'BOOST', grit: 'GRIT', smarts: 'SMARTS' };
export const STAT_SHORT: Record<Stat, string> = { speed: 'SPD', agility: 'AGI', stamina: 'STA', boost: 'BST', grit: 'GRT', smarts: 'SMT' };

export const PERSONALITIES = ['hothead', 'calm', 'showoff', 'clever', 'scrappy'] as const;
export type Personality = (typeof PERSONALITIES)[number];
export const PERSONALITY: Record<Personality, { name: string; blurb: string; likes: string; lean: Stat[] }> = {
  hothead: { name: 'HOTHEAD', blurb: 'Fast starts. Hates being passed.', likes: 'sprint', lean: ['speed', 'boost'] },
  calm: { name: 'CALM', blurb: 'Consistent. Steady late in a race.', likes: 'endurance', lean: ['stamina', 'agility'] },
  showoff: { name: 'SHOWOFF', blurb: 'Loves a crowd. Peaks in big races.', likes: 'boost', lean: ['boost', 'speed'] },
  clever: { name: 'CLEVER', blurb: 'Reads the track. Great fork calls.', likes: 'forks', lean: ['smarts', 'agility'] },
  scrappy: { name: 'SCRAPPY', blurb: 'Never quits. Great comebacks.', likes: 'gauntlet', lean: ['grit', 'stamina'] },
};

export const STAGES = ['LARVA', 'YOUNG BEE', 'RACER', 'CHAMPION', 'LEGEND'] as const;
/** each stat's ceiling at each growth stage */
export const STAGE_CAP = [30, 50, 68, 84, 100];

/** mood index 0..4 */
export const MOODS = ['GRUMPY', 'TIRED', 'NORMAL', 'HAPPY', 'FIRED UP'] as const;
export const MOOD_COLOR = ['#ff6a4a', '#9aa8c8', '#fff2d0', '#a6f58a', '#ffc23a'];
/** training / race multiplier by mood */
export const MOOD_MUL = [0.8, 0.88, 1, 1.08, 1.16];

export interface Record5 {
  races: number;
  wins: number;
  podiums: number;
  /** trophy ids (league promotions, finale wins) */
  trophies: string[];
  /** best career result per league index: 1 = won the league */
  seasons: number;
}

export interface Bee {
  v: 1;
  id: string;
  name: string;
  seed: number;
  personality: Personality;
  stats: Stats;
  stage: number;
  mood: number;
  bond: number;
  fatigue: number;
  /** weeks left out injured (0 = fit) */
  injury: number;
  /** body hue in degrees (the egg's colour; a trace of the parent's) */
  hue: number;
  /** learned ability ids, and the up-to-4 equipped */
  abilities: string[];
  equipped: string[];
  gen: number;
  /** parent's name (legacy) */
  parent: string;
  /** weeks lived */
  weeks: number;
  record: Record5;
  /** the fractions of a point earned but not shown yet (slow growth adds up) */
  frac?: Partial<Record<Stat, number>>;
}

export interface Egg {
  seed: number;
  hue: number;
  personality: Personality;
  lean: Stat[];
  /** a short hint shown on the egg */
  hint: string;
}

const EGG_HINTS: Record<Personality, string[]> = {
  hothead: ['It is warm, and it twitches when you look away.', 'It rattles. Impatiently.'],
  calm: ['It hums a slow, steady note.', 'Cool to the touch, perfectly still.'],
  showoff: ['It sparkles more when you watch it.', 'It rolls to face the light.'],
  clever: ['Tiny lines on the shell, like a map.', 'It taps back when you tap it.'],
  scrappy: ['A dented shell. It survived a fall.', 'It wobbles but never tips over.'],
};

/** Three eggs to choose from (deterministic from a seed). */
export function rollEggs(seed: number): Egg[] {
  const rng = new Rng(seed ^ 0xe66);
  const pool = [...PERSONALITIES];
  const out: Egg[] = [];
  for (let i = 0; i < 3; i++) {
    const p = pool.splice(rng.int(pool.length), 1)[0]!;
    const hints = EGG_HINTS[p];
    out.push({ seed: (seed * 31 + i * 7919) >>> 0, hue: Math.round(20 + rng.float() * 320 + i * 40) % 360, personality: p, lean: PERSONALITY[p].lean, hint: hints[rng.int(hints.length)]! });
  }
  // keep one classic honey egg so Zip's own amber is always on offer
  out[0]!.hue = 40;
  return out;
}

/** Hatch an egg into a larva. `head` is the legacy head start (added to every stat). */
export function hatch(egg: Egg, name: string, head = 0, gen = 1, parent = ''): Bee {
  const rng = new Rng(egg.seed);
  const stats = {} as Stats;
  for (const s of STATS) stats[s] = Math.round(8 + rng.float() * 6 + (egg.lean.includes(s) ? 6 : 0) + head);
  return {
    v: 1,
    id: `${egg.seed.toString(36)}`,
    name: cleanName(name) || 'ZIP',
    seed: egg.seed,
    personality: egg.personality,
    stats: capStats(stats, 0),
    stage: 0,
    mood: 3,
    bond: 0,
    fatigue: 0,
    injury: 0,
    hue: egg.hue,
    abilities: [],
    equipped: [],
    gen,
    parent,
    weeks: 0,
    record: { races: 0, wins: 0, podiums: 0, trophies: [], seasons: 0 },
  };
}

export function cleanName(s: string): string {
  return s
    .toUpperCase()
    .replace(/[^A-Z0-9 .'-]/g, '')
    .trim()
    .slice(0, 10);
}

export function capStats(s: Stats, stage: number): Stats {
  const cap = STAGE_CAP[Math.min(stage, STAGE_CAP.length - 1)]!;
  for (const k of STATS) s[k] = Math.max(1, Math.min(cap, Math.round(s[k])));
  return s;
}

export const statCap = (b: Bee): number => STAGE_CAP[Math.min(b.stage, STAGE_CAP.length - 1)]!;

/** Overall rating: the mean of the stats. */
export function rating(s: Stats): number {
  let t = 0;
  for (const k of STATS) t += s[k];
  return Math.round(t / STATS.length);
}

/** Raise a stat (capped); returns the real gain. */
export function gain(b: Bee, s: Stat, n: number): number {
  const before = b.stats[s];
  const f = (b.frac ??= {});
  const total = before + n + (f[s] ?? 0);
  const whole = n >= 0 ? Math.floor(total + 1e-9) : Math.ceil(total - 1e-9);
  b.stats[s] = Math.max(1, Math.min(statCap(b), whole));
  // keep the remainder unless the cap swallowed it
  f[s] = b.stats[s] === whole ? total - whole : 0;
  return b.stats[s] - before;
}

export function moodShift(b: Bee, d: number): void {
  b.mood = Math.max(0, Math.min(4, b.mood + d));
}

export function addBond(b: Bee, n: number): void {
  b.bond = Math.max(0, Math.min(100, b.bond + n));
}

/** Bond tiers: what each unlocks. */
export const BOND_TIERS = [
  { at: 0, name: 'NEW FRIENDS' },
  { at: 20, name: 'TRUSTED', unlock: 'CHEER (once a race)' },
  { at: 45, name: 'PARTNERS', unlock: 'a stronger Cheer, a look back before the finale' },
  { at: 70, name: 'BEST BUDS', unlock: 'a Cheer that can fire an ability, a victory lap together' },
  { at: 90, name: 'ONE MIND', unlock: 'coach calls land almost every time' },
];
export function bondTier(bond: number): number {
  let t = 0;
  for (let i = 0; i < BOND_TIERS.length; i++) if (bond >= BOND_TIERS[i]!.at) t = i;
  return t;
}

/** What the bee says: short lines by personality and situation. */
const LINES: Record<string, Record<Personality, string[]>> = {
  hello: {
    hothead: ['Let\'s GO already!', 'Who are we racing?', 'Again! AGAIN!'],
    calm: ['Morning, coach.', 'Nice and steady today.', 'I\'m ready when you are.'],
    showoff: ['Did you see my wings?', 'Is the crowd here yet?', 'Watch THIS.'],
    clever: ['I\'ve been thinking about the forks.', 'Left at the Chamber. Trust me.', 'Hmm. Interesting.'],
    scrappy: ['Knock me down, I get up.', 'Bring it on!', 'I don\'t do quitting.'],
  },
  tired: {
    hothead: ['...fine. FINE. I\'m tired.', 'Can\'t... feel... wings.'],
    calm: ['...I\'m tired, coach.', 'A rest would be wise.'],
    showoff: ['Nobody can see me like this.', 'I need my beauty sleep.'],
    clever: ['Statistically, I need a nap.', 'Rest now, win later.'],
    scrappy: ['I can go. I can... zzz.', 'Just a short rest...'],
  },
  happy: {
    hothead: ['FASTER! Let\'s train more!', 'I\'m on FIRE!'],
    calm: ['This feels right.', 'Good day, coach.'],
    showoff: ['I\'m a STAR!', 'They\'ll write songs about me.'],
    clever: ['Everything is going to plan.', 'Optimal mood achieved.'],
    scrappy: ['Nothing can stop us now!', 'Let\'s gooo!'],
  },
  grumpy: {
    hothead: ['Hmph.', 'Don\'t talk to me.'],
    calm: ['...not today.', 'I need a moment.'],
    showoff: ['Nobody appreciates me.', 'Ugh. Boring.'],
    clever: ['This plan is bad.', 'I disagree. Strongly.'],
    scrappy: ['I\'m fine. I\'m FINE.', 'Grr.'],
  },
  win: {
    hothead: ['TOLD YOU! TOLD YOU!', 'Nobody passes me!'],
    calm: ['We did it, coach.', 'Steady wins.'],
    showoff: ['Did everyone SEE that?!', 'Autographs later!'],
    clever: ['Exactly as calculated.', 'The plan worked!'],
    scrappy: ['From the back to the front!', 'We never quit!'],
  },
  lose: {
    hothead: ['Next time. NEXT TIME.', 'I hate losing!'],
    calm: ['We\'ll learn from it.', 'Not our day.'],
    showoff: ['The cameras missed my best part.', 'That didn\'t count.'],
    clever: ['I know what went wrong.', 'Back to the drawing board.'],
    scrappy: ['I\'ll be back. Stronger.', 'That just makes me mad.'],
  },
  train: {
    hothead: ['More! Harder!', 'Is that all?'],
    calm: ['One more set.', 'Good work.'],
    showoff: ['Did you get that on camera?', 'Flawless, right?'],
    clever: ['I see the pattern now.', 'Learning!'],
    scrappy: ['Ow. Again!', 'Can\'t stop me.'],
  },
};

export function say(b: Bee, kind: keyof typeof LINES, k = 0): string {
  const set = LINES[kind]![b.personality];
  return set[(b.weeks + k) % set.length]!;
}

/** The bee's mood line for the Hive Home. */
export function greeting(b: Bee, k = 0): string {
  if (b.injury > 0) return 'My wing still hurts...';
  if (b.fatigue >= 70 || b.mood === 1) return say(b, 'tired', k);
  if (b.mood === 0) return say(b, 'grumpy', k);
  if (b.mood >= 3) return say(b, 'happy', k);
  return say(b, 'hello', k);
}

/** HSL -> #rrggbb */
export function hsl(h: number, s: number, l: number): string {
  const f = (n: number): number => {
    const k = (n + h / 30) % 12;
    const a = s * Math.min(l, 1 - l);
    return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))));
  };
  return `#${[f(0), f(8), f(4)].map((x) => x.toString(16).padStart(2, '0')).join('')}`;
}

/** The bee's four body shades from its hue (the classic honey egg is Zip's own amber). */
export function bodyShades(hue: number): [string, string, string, string] {
  if (hue === 40) return ['#d97a00', '#ffb300', '#ffd84a', '#fff4a8'];
  return [hsl(hue, 0.85, 0.32), hsl(hue, 0.9, 0.5), hsl(hue, 0.95, 0.66), hsl(hue, 1, 0.84)];
}
