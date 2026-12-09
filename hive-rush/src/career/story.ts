/**
 * Story events: about one a week, each a short scene with a choice and a consequence. Rivals
 * become friends, mentors or nemeses; a storm asks whether to rest or sneak out; and a thread runs
 * through it all: your bee's speed came from a drop of royal jelly AURA lost, and the closer he
 * gets to the Crown, the more she notices.
 *
 * Pure rules, seeded: the same career and week always roll the same event and the same dice.
 */
import { Rng } from '../core/rng';
import { addBond, gain, moodShift, rating, STAT_LABEL, type Bee, type Stat } from './bee';
import { growth, type Career } from './career';
import { rivalStats } from './rivals';

export interface StoryOutcome {
  /** what happened, in a line or two */
  text: string;
  /** what your bee says */
  say?: string;
  gains: Partial<Record<Stat, number>>;
  learned?: string;
  pollen?: number;
  /** true when the choice used up one of the week's three actions */
  usedAction?: boolean;
  injured?: boolean;
}

export interface StoryChoice {
  label: string;
  hint: string;
  pick(c: Career, rng: Rng): StoryOutcome;
}

export interface StoryEvent {
  id: string;
  title: string;
  /** who is in it (a rival's name, or '' for your bee) */
  who: string;
  /** one-off events happen once per bee */
  once?: boolean;
  /** relative weight when it can happen */
  weight: number;
  can(c: Career): boolean;
  text(c: Career): string;
  choices(c: Career): StoryChoice[];
}

const relOf = (c: Career, n: string): number => c.rivals[n]?.rel ?? 0;
function rel(c: Career, n: string, d: number): void {
  const r = (c.rivals[n] ??= { rel: 0, boost: 0 });
  r.rel = Math.max(-100, Math.min(100, r.rel + d));
}
/** story gains scale with the league's growth rate (set while an answer is applied) */
let storyK = 1;
function up(b: Bee, gains: Partial<Record<Stat, number>>, s: Stat, n: number): void {
  const g = gain(b, s, n * storyK);
  if (g) gains[s] = (gains[s] ?? 0) + g;
}
function learn(b: Bee, id: string): string | undefined {
  if (b.abilities.includes(id)) return undefined;
  b.abilities.push(id);
  if (b.equipped.length < 4) b.equipped.push(id);
  return id;
}
/** chance your bee beats a rival in a head-to-head (the same curve as a spar) */
export function duelOdds(b: Bee, rival: string, league: number, boost = 0): number {
  const d = rating(b.stats) - rating(rivalStats(rival, league, boost)) + (b.mood - 2) * 2;
  return Math.max(0.08, Math.min(0.92, 1 / (1 + Math.exp(-d / 5))));
}
const pct = (p: number): string => `${Math.round(p * 100)}%`;

/** a mentor teaches the ability it is known for */
const MENTOR_GIFT: Record<string, string> = {
  VEX: 'fast-start',
  TANK: 'iron-wings',
  JINX: 'shortcut-sense',
  RONIN: 'slipstream-master',
  GLITCH: 'overclock',
  WRAITH: 'ghost-step',
  NOVA: 'supernova',
};

export const EVENTS: StoryEvent[] = [
  {
    id: 'ronin-teach',
    title: 'THE QUIET MASTER',
    who: 'RONIN',
    once: true,
    weight: 3,
    can: (c) => c.week >= 2 && c.league <= 3,
    text: (c) => `RONIN lands beside ${c.bee!.name} at dawn. "I'll teach you to ride a slipstream. First, beat me."`,
    choices: (c) => {
      const odds = duelOdds(c.bee!, 'RONIN', c.league, c.rivals.RONIN?.boost);
      return [
        {
          label: 'TAKE THE SPAR',
          hint: `${pct(odds)} to win · uses an action`,
          pick: (cc, rng) => {
            const b = cc.bee!;
            const gains = {};
            b.fatigue = Math.min(100, b.fatigue + 10);
            if (rng.float() < odds) {
              rel(cc, 'RONIN', 20);
              const l = learn(b, 'slipstream-master');
              return { text: `${b.name} wins! RONIN bows. "${l ? 'Watch the air behind me. Now it is yours.' : 'You already know. Good.'}"`, say: 'He bowed to ME!', gains, learned: l, usedAction: true };
            }
            rel(cc, 'RONIN', 8);
            up(b, gains, 'smarts', 2);
            return { text: 'RONIN wins, but stays to point out every wasted wingbeat.', say: 'Next time, old bee.', gains, usedAction: true };
          },
        },
        { label: 'NOT TODAY', hint: 'keep the week', pick: (cc) => (rel(cc, 'RONIN', -4), { text: 'RONIN nods and is gone. "Another day, maybe."', gains: {} }) },
      ];
    },
  },
  {
    id: 'vex-challenge',
    title: 'CALLED OUT',
    who: 'VEX',
    weight: 2,
    can: (c) => c.week >= 1,
    text: (c) => `VEX buzzes the training field in front of everyone: "${c.bee!.name}? That's a racer? Beat me on race day or keep your stinger shut."`,
    choices: () => [
      {
        label: 'ACCEPT!',
        hint: 'beat VEX this race: big mood and bond. Lose: a bruised ego',
        pick: (cc) => {
          cc.flags.vexDuel = 1;
          moodShift(cc.bee!, 1);
          rel(cc, 'VEX', -6);
          return { text: 'The crowd roars. It\'s on for race day.', say: cc.bee!.personality === 'hothead' ? 'I\'LL EAT HIS DUST... NO, HE\'LL EAT MINE!' : 'You\'re on.', gains: {} };
        },
      },
      {
        label: 'IGNORE HIM',
        hint: 'stay cool (+Smarts); a hothead hates it',
        pick: (cc) => {
          const b = cc.bee!;
          const gains = {};
          up(b, gains, 'smarts', 2);
          if (b.personality === 'hothead') moodShift(b, -1);
          return { text: 'You turn your back. VEX shouts something about cowards.', say: b.personality === 'hothead' ? '...grrr.' : 'Not worth it.', gains };
        },
      },
    ],
  },
  {
    id: 'storm',
    title: 'STORM OVER THE MEADOW',
    who: '',
    weight: 2,
    can: (c) => c.actions.length < 3,
    text: () => 'Thunder. The training fields are closed and the rain is coming down sideways.',
    choices: (c) => [
      {
        label: 'REST INSIDE',
        hint: 'fatigue -25, mood up · uses an action',
        pick: (cc) => {
          const b = cc.bee!;
          b.fatigue = Math.max(0, b.fatigue - 25);
          moodShift(b, 1);
          addBond(b, 2);
          return { text: 'A day of honey tea and stories by the comb.', say: 'Cozy...', gains: {}, usedAction: true };
        },
      },
      {
        label: 'SNEAK OUT',
        hint: `+3 to two stats, bond up · ${pct(Math.max(0.05, 0.3 - c.bee!.stats.grit / 300))} risk of a knock · uses an action`,
        pick: (cc, rng) => {
          const b = cc.bee!;
          const gains = {};
          up(b, gains, 'grit', 3);
          up(b, gains, 'stamina', 3);
          addBond(b, 3);
          b.fatigue = Math.min(100, b.fatigue + 15);
          if (rng.float() < Math.max(0.05, 0.3 - b.stats.grit / 300)) {
            b.injury = 1;
            return { text: 'Flying through the storm was amazing, until a gust slammed into a branch. A sore wing.', say: 'Worth it. Ow.', gains, usedAction: true, injured: true };
          }
          return { text: 'Racing raindrops in the dark. Nobody else trains in this.', say: 'THAT WAS AWESOME!', gains, usedAction: true };
        },
      },
    ],
  },
  {
    id: 'honey-cell',
    title: 'A SECRET HONEY CELL',
    who: '',
    once: true,
    weight: 2,
    can: () => true,
    text: (c) => `${c.bee!.name} finds a sealed cell of golden honey behind the old comb.`,
    choices: () => [
      { label: 'FEAST', hint: 'mood up, +Stamina', pick: (cc) => { const g = {}; moodShift(cc.bee!, 2); up(cc.bee!, g, 'stamina', 3); return { text: 'Sticky, glorious, and gone in minutes.', say: 'Best. Day. Ever.', gains: g }; } },
      { label: 'SHARE IT', hint: 'bond up, every rival warms to you', pick: (cc) => { addBond(cc.bee!, 5); for (const n of ['VEX', 'TANK', 'JINX', 'RONIN', 'GLITCH']) rel(cc, n, 6); return { text: 'The whole hive gets a taste. Even VEX says thanks (quietly).', say: 'Sharing is caring!', gains: {} }; } },
      { label: 'SELL IT', hint: '+90 Pollen', pick: () => ({ text: 'A trader pays well for honey that old.', gains: {}, pollen: 90 }) },
    ],
  },
  {
    id: 'jinx-map',
    title: 'A MAP FROM JINX',
    who: 'JINX',
    weight: 1.5,
    can: (c) => c.league >= 1 && c.league <= 4,
    text: () => 'JINX slides a scrap of petal over. "Shortcut map. Every fork on the circuit. Trust me?"',
    choices: () => [
      {
        label: 'TRUST HER',
        hint: 'it might be real...',
        pick: (cc, rng) => {
          const b = cc.bee!;
          const gains = {};
          if (relOf(cc, 'JINX') >= 0 && rng.float() < 0.6) {
            up(b, gains, 'smarts', 4);
            rel(cc, 'JINX', 10);
            return { text: 'It\'s real. Every fork, every gap.', say: 'She\'s... actually nice?', gains };
          }
          moodShift(b, -1);
          rel(cc, 'JINX', -10);
          return { text: 'It\'s a map of a flower bed. JINX is laughing somewhere.', say: 'I\'m going to get her.', gains };
        },
      },
      { label: 'NO THANKS', hint: 'study the forks yourself (+Smarts)', pick: (cc) => { const g = {}; up(cc.bee!, g, 'smarts', 2); return { text: 'You map the forks the slow way.', gains: g }; } },
    ],
  },
  {
    id: 'glitch-crash',
    title: 'MID-AIR CRASH',
    who: 'GLITCH',
    weight: 1.5,
    can: (c) => c.league <= 3,
    text: (c) => `GLITCH, boosting blind, slams into ${c.bee!.name} at practice. They both tumble into the clover.`,
    choices: () => [
      { label: 'HELP HIM UP', hint: 'GLITCH warms to you, bond up', pick: (cc) => { rel(cc, 'GLITCH', 12); addBond(cc.bee!, 2); return { text: 'GLITCH grins sheepishly. "My boost has a mind of its own."', say: 'You OK, buddy?', gains: {} }; } },
      { label: 'LAUGH AT HIM', hint: 'a show-off or hothead loves it; GLITCH won\'t', pick: (cc) => { const b = cc.bee!; rel(cc, 'GLITCH', -12); if (b.personality === 'showoff' || b.personality === 'hothead') moodShift(b, 1); return { text: 'The other bees laugh too. GLITCH flies off red-faced.', gains: {} }; } },
    ],
  },
  {
    id: 'tank-long-flight',
    title: 'THE LONG WAY ROUND',
    who: 'TANK',
    weight: 1.5,
    can: (c) => c.league >= 1 && c.league <= 5,
    text: () => 'TANK is heading out on a twenty-lap endurance flight. "Coming? Nobody ever keeps up."',
    choices: (c) => [
      { label: 'KEEP UP WITH TANK', hint: '+Stamina +Grit, tiring · uses an action', pick: (cc) => { const b = cc.bee!; const g = {}; up(b, g, 'stamina', 4); up(b, g, 'grit', 2); b.fatigue = Math.min(100, b.fatigue + 20); rel(cc, 'TANK', 10); return { text: `Twenty laps. ${b.name} is still there at the end. TANK is impressed.`, say: c.bee!.personality === 'calm' ? 'A nice steady pace.' : '...can\'t... feel... wings...', gains: g, usedAction: true }; } },
      { label: 'MAYBE LATER', hint: 'no cost', pick: () => ({ text: 'TANK shrugs and lumbers off into the sky.', gains: {} }) },
    ],
  },
  {
    id: 'fan-letter',
    title: 'A LETTER FROM A FAN',
    who: '',
    weight: 1.5,
    can: (c) => c.bee!.record.races >= 2,
    text: (c) => `A larva from the nursery wrote ${c.bee!.name} a letter in crayon pollen: "YOU ARE MY FAVRIT."`,
    choices: () => [
      { label: 'VISIT THE NURSERY', hint: 'mood and bond up', pick: (cc) => { const b = cc.bee!; moodShift(b, b.personality === 'showoff' ? 2 : 1); addBond(b, 3); return { text: 'Twenty tiny larvae want an autograph.', say: 'I have FANS!', gains: {} }; } },
      { label: 'PIN IT TO THE WALL', hint: 'a quiet smile (+Grit)', pick: (cc) => { const g = {}; up(cc.bee!, g, 'grit', 2); return { text: 'It goes up above the nest, where he can see it before every race.', gains: g }; } },
    ],
  },
  {
    id: 'bad-dream',
    title: 'A BAD DREAM',
    who: '',
    weight: 1,
    can: (c) => c.bee!.record.races >= 1,
    text: (c) => `${c.bee!.name} woke up shaking: a dream of falling behind and never catching up.`,
    choices: () => [
      { label: 'TALK IT THROUGH', hint: 'bond up a lot', pick: (cc) => { addBond(cc.bee!, 5); moodShift(cc.bee!, 1); return { text: 'You stay up until he falls asleep again.', say: 'Thanks, coach.', gains: {} }; } },
      { label: 'TOUGH LOVE', hint: '+Grit, mood down', pick: (cc) => { const g = {}; up(cc.bee!, g, 'grit', 3); moodShift(cc.bee!, -1); return { text: '"Then fly faster." He goes back to sleep, jaw set.', say: '...fine.', gains: g }; } },
    ],
  },
  {
    id: 'mentor',
    title: 'A RIVAL BECOMES A MENTOR',
    who: '',
    weight: 4,
    can: (c) => mentorOf(c) !== null,
    text: (c) => `${mentorOf(c)} finds ${c.bee!.name} after practice. "You've earned this. Let me show you something."`,
    choices: (c) => {
      const m = mentorOf(c)!;
      return [
        {
          label: 'LEARN FROM ' + m,
          hint: 'learn their signature ability',
          pick: (cc) => {
            cc.flags[`taught-${m}`] = 1;
            rel(cc, m, 10);
            const l = learn(cc.bee!, MENTOR_GIFT[m]!);
            return { text: `${m} teaches the move it took a whole career to find.`, say: 'I won\'t let you down.', gains: {}, learned: l };
          },
        },
      ];
    },
  },
  {
    id: 'ronin-betrayal',
    title: 'SECRET TRAINING',
    who: 'RONIN',
    once: true,
    weight: 3,
    can: (c) => c.league >= 4,
    text: () => 'Word in the hive: RONIN has been training WRAITH in secret, teaching him everything he showed you.',
    choices: () => [
      { label: 'CONFRONT RONIN', hint: '+Grit; RONIN turns cold', pick: (cc) => { const g = {}; up(cc.bee!, g, 'grit', 4); rel(cc, 'RONIN', -30); rel(cc, 'WRAITH', -15); return { text: '"A teacher teaches," RONIN says. "I owe you nothing." You leave angrier, and stronger.', say: 'Then I\'ll beat you both.', gains: g }; } },
      { label: 'LET IT GO', hint: 'bond up, RONIN respects it', pick: (cc) => { addBond(cc.bee!, 3); rel(cc, 'RONIN', 10); return { text: 'You don\'t say a word. Later, RONIN leaves a feather on your nest: an apology, his way.', say: 'We don\'t need secrets.', gains: {} }; } },
    ],
  },
  {
    id: 'wasp-ambush',
    title: 'WASPS ON THE TRAINING RUN',
    who: '',
    weight: 1.5,
    can: (c) => c.league >= 3,
    text: () => 'A wasp patrol swoops the training run. Everyone scatters.',
    choices: (c) => [
      { label: 'STAND AND DODGE', hint: `+Agility +Grit · ${pct(Math.max(0.05, 0.35 - c.bee!.stats.agility / 300))} risk of a knock`, pick: (cc, rng) => { const b = cc.bee!; const g = {}; up(b, g, 'agility', 3); up(b, g, 'grit', 3); if (rng.float() < Math.max(0.05, 0.35 - b.stats.agility / 300)) { b.injury = 1; return { text: 'Through the swarm, nearly. One sting on the way out.', say: 'Ow. Worth it.', gains: g, injured: true }; } return { text: `${b.name} weaves through them like they're standing still.`, say: 'Too slow, wasps!', gains: g }; } },
      { label: 'RUN FOR THE HIVE', hint: 'safe', pick: () => ({ text: 'Home safe, heart pounding.', gains: {} }) },
    ],
  },
  // --- the royal jelly thread ---
  {
    id: 'aura-1',
    title: 'THE DROP OF GOLD',
    who: 'AURA',
    once: true,
    weight: 6,
    can: (c) => c.league >= 1,
    text: (c) => `An old nurse bee stops you. "I was there when ${c.bee!.name} hatched. A drop of royal jelly fell into his cell: the Queen's own. AURA dropped it on her flight over the nursery. That's where his speed comes from."`,
    choices: () => [
      { label: 'TELL HIM', hint: 'bond up; he wants to know what it means', pick: (cc) => { addBond(cc.bee!, 5); cc.flags.jellyKnown = 1; return { text: 'He listens with his antennae straight up.', say: 'The QUEEN? Me?', gains: {} }; } },
      { label: 'KEEP THE SECRET', hint: '+Speed; let him earn it on his own', pick: (cc) => { const g = {}; up(cc.bee!, g, 'speed', 3); return { text: 'Some things he should find out himself.', gains: g }; } },
    ],
  },
  {
    id: 'aura-2',
    title: 'A ROYAL SCOUT',
    who: 'AURA',
    once: true,
    weight: 6,
    can: (c) => c.league >= 3 && !!c.flags['story-aura-1'],
    text: (c) => `A bee in gold livery watches ${c.bee!.name}'s training from the hedge, and then flies straight to the palace.`,
    choices: () => [
      { label: 'PUT ON A SHOW', hint: '+Boost +Speed, AURA hears about it', pick: (cc) => { const g = {}; up(cc.bee!, g, 'boost', 3); up(cc.bee!, g, 'speed', 2); rel(cc, 'AURA', 5); return { text: 'The scout\'s eyes go wide. The palace will hear about this.', say: 'Tell her I\'m coming!', gains: g }; } },
      { label: 'TRAIN IN SECRET', hint: '+Smarts +Stamina; AURA gets curious', pick: (cc) => { const g = {}; up(cc.bee!, g, 'smarts', 3); up(cc.bee!, g, 'stamina', 2); rel(cc, 'AURA', 10); return { text: 'You move training to the far side of the meadow. Let her wonder.', gains: g }; } },
    ],
  },
  {
    id: 'aura-3',
    title: 'AN AUDIENCE WITH THE QUEEN',
    who: 'AURA',
    once: true,
    weight: 8,
    can: (c) => c.league >= 5 && !!c.flags['story-aura-2'],
    text: (c) => `AURA herself lands at your nest. "So you are the one who carries my jelly. Show me, ${c.bee!.name}. At the Crown."`,
    choices: () => [
      { label: 'BOW', hint: 'learn ROYAL JELLY', pick: (cc) => { const l = learn(cc.bee!, 'royal-jelly'); rel(cc, 'AURA', 15); return { text: 'She touches his forehead. Something golden wakes up in him.', say: '...I can feel it.', gains: {}, learned: l }; } },
      { label: 'STARE HER DOWN', hint: '+Grit, mood fired up; AURA is amused', pick: (cc) => { const g = {}; up(cc.bee!, g, 'grit', 4); moodShift(cc.bee!, 2); rel(cc, 'AURA', -10); return { text: 'AURA laughs. "Good. Don\'t bow to me. Beat me."', say: 'I will.', gains: g }; } },
    ],
  },
];

/** the rival ready to mentor your bee (relation 40+, not yet taught), or null */
export function mentorOf(c: Career): string | null {
  for (const n of Object.keys(MENTOR_GIFT)) if (relOf(c, n) >= 40 && !c.flags[`taught-${n}`] && !c.bee!.abilities.includes(MENTOR_GIFT[n]!)) return n;
  return null;
}

export const eventById = (id: string): StoryEvent | undefined => EVENTS.find((e) => e.id === id);

/** the dice for this week's story */
export function storyRng(c: Career, salt = 0): Rng {
  return new Rng((c.seed ^ Math.imul(c.week + 7, 0x2c1b3c6d) ^ Math.imul(salt + 3, 0x297a2d39)) >>> 0);
}

/**
 * Roll this week's event (about 85% of weeks; none in week 1, the tutorial week). Sets
 * `c.event` and returns it.
 */
export function rollEvent(c: Career): StoryEvent | null {
  if (!c.bee || c.week < 1 || c.flags.rolledWeek === c.week) return null;
  c.flags.rolledWeek = c.week;
  c.event = null;
  const rng = storyRng(c);
  if (rng.float() > 0.85) return null;
  const pool = EVENTS.filter((e) => (!e.once || !c.flags[`story-${e.id}`]) && e.can(c) && c.flags.lastEvent !== EVENTS.indexOf(e));
  if (!pool.length) return null;
  let t = rng.float() * pool.reduce((s, e) => s + e.weight, 0);
  for (const e of pool) {
    t -= e.weight;
    if (t <= 0) {
      c.event = e.id;
      return e;
    }
  }
  c.event = pool[pool.length - 1]!.id;
  return pool[pool.length - 1]!;
}

/** Answer the week's event with choice `i`. */
export function answerEvent(c: Career, i: number): StoryOutcome | null {
  const e = c.event ? eventById(c.event) : undefined;
  if (!e) return null;
  const ch = e.choices(c)[i];
  if (!ch) return null;
  storyK = growth(c) * 2.5;
  const out = ch.pick(c, storyRng(c, 1 + i));
  c.flags[`story-${e.id}`] = 1;
  c.flags.lastEvent = EVENTS.indexOf(e);
  c.event = null;
  return out;
}

/** After a race: settle VEX's challenge. Returns a line for the notes or null. */
export function settleDuel(c: Career, order: string[]): string | null {
  if (!c.flags.vexDuel) return null;
  const b = c.bee!;
  const me = order.indexOf(b.name);
  const vex = order.indexOf('VEX');
  c.flags.vexDuel = 0;
  if (vex < 0) return null;
  if (me < vex) {
    moodShift(b, 2);
    addBond(b, 4);
    rel(c, 'VEX', 8);
    return `Beat VEX, like you said you would. Even VEX has to respect that.`;
  }
  moodShift(b, -1);
  rel(c, 'VEX', -4);
  return `VEX won the challenge and won't shut up about it.`;
}

export const gainText = (g: Partial<Record<Stat, number>>): string =>
  Object.entries(g)
    .filter(([, n]) => n)
    .map(([s, n]) => `${STAT_LABEL[s as Stat]} +${n}`)
    .join(' · ');
