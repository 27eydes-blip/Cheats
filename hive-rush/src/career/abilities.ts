/**
 * Abilities: 30 of them in three tiers, five unique to a personality. They trigger on their own in
 * a race with a big callout. Bees learn them from training breakthroughs, story events, mentors
 * and legacy; four slots to equip. Rivals have theirs too (RIVAL_FX).
 */
import type { Rng } from '../core/rng';
import { segmentAt } from '../world/track';
import type { Bee, Personality } from './bee';
import type { AbilityHook, RaceDay } from './raceday';

export type Tier = 'common' | 'rare' | 'legendary';

export interface AbilityDef {
  id: string;
  name: string;
  tier: Tier;
  desc: string;
  /** unique to one personality */
  only?: Personality;
  /** learned only from the story (never from training) */
  story?: boolean;
  make(): Omit<AbilityHook, 'id' | 'name'>;
}

const left = (d: RaceDay): number => d.race.finishS - d.race.zipS;

/** fire once when `when` holds: a timed pace lift */
const burst = (when: (d: RaceDay) => boolean, mul: number, secs: number): (() => Omit<AbilityHook, 'id' | 'name'>) => () => ({
  check: when,
  fire: (d) => d.addMod(mul, secs),
});

/** fire every time `when` holds, with a cooldown (s) */
const repeat = (when: (d: RaceDay) => boolean, mul: number, secs: number, cool: number): (() => Omit<AbilityHook, 'id' | 'name'>) => () => {
  let next = 0;
  return {
    repeat: true,
    check: (d) => d.t >= next && when(d),
    fire: (d) => {
      next = d.t + cool;
      d.addMod(mul, secs);
    },
  };
};

/** a passive effect set up at the start, announced the first time `show` holds */
const passive = (set: AbilityHook['setup'], show: (d: RaceDay) => boolean): (() => Omit<AbilityHook, 'id' | 'name'>) => () => ({
  setup: set,
  check: show,
  fire: () => undefined,
});

/** "was just passed" tracker per hook */
const passedTrack = (): ((d: RaceDay) => boolean) => {
  let prev = 99;
  return (d) => {
    const p = d.race.place;
    const hit = p > prev && d.race.t > 2;
    prev = p;
    return hit;
  };
};

export const ABILITIES: AbilityDef[] = [
  // --- common -------------------------------------------------------------------------------
  { id: 'last-gasp', name: 'Last Gasp', tier: 'common', desc: 'A burst of speed in the final 200 m when behind.', make: burst((d) => left(d) < 200 && d.race.place > 1, 1.07, 7) },
  { id: 'slipstream-master', name: 'Slipstream Master', tier: 'common', desc: 'Drafting bonus doubled.', make: passive((_d, s) => (s.draftMul = (s.draftMul ?? 1) * 2), (d) => d.race.draft > 0.6) },
  { id: 'iron-wings', name: 'Iron Wings', tier: 'common', desc: 'Shrugs off the first hit.', make: passive((_d, s) => (s.shield = (s.shield ?? 0) + 1), (d) => d.race.shrugs > 0) },
  { id: 'shortcut-sense', name: 'Shortcut Sense', tier: 'common', desc: 'Always finds the best fork.', make: passive((d) => (d.jockey.wantsCut = true), (d) => d.race.shortcuts > 0) },
  {
    id: 'crowd-favorite', name: 'Crowd Favorite', tier: 'common', desc: 'Speeds up when a rival passes in a big race.',
    make: () => {
      const passed = passedTrack();
      let next = 0;
      return { repeat: true, check: (d) => passed(d) && (d.plan.finale || d.plan.league >= 3) && d.t >= next, fire: (d) => { next = d.t + 5; d.addMod(1.05, 4); } };
    },
  },
  { id: 'honey-heart', name: 'Honey Heart', tier: 'common', desc: 'Surge lasts 50% longer.', make: passive((_d, s) => (s.surgeMul = (s.surgeMul ?? 1) * 1.5), (d) => d.race.surgeT > 0) },
  { id: 'fast-start', name: 'Fast Start', tier: 'common', desc: 'Explodes off the line: +8% for 5 s.', make: burst((d) => d.race.t > 0.1, 1.08, 5) },
  { id: 'second-wind', name: 'Second Wind', tier: 'common', desc: 'At 70%, a fresh lungful: +5% for 9 s.', make: burst((d) => d.race.progress >= 0.7, 1.05, 9) },
  { id: 'quick-recovery', name: 'Quick Recovery', tier: 'common', desc: 'Back to speed twice as fast after a hit.', make: passive((d) => (d.feel.hitRecover *= 0.5), (d) => d.race.hits > 0) },
  { id: 'open-air', name: 'Open Air', tier: 'common', desc: '+2.5% in the big open spaces.', make: repeat((d) => d.race.pilot.cur.open > 0.5, 1.025, 2, 2) },
  { id: 'clean-line', name: 'Clean Line', tier: 'common', desc: 'A tidier jockey: fewer hits, better lines.', make: passive((d) => (d.bonusSkill += 0.08), (d) => d.race.progress > 0.3 && d.race.hits === 0) },
  // --- rare ---------------------------------------------------------------------------------
  { id: 'overclock', name: 'Overclock', tier: 'rare', desc: 'A full boost meter overloads: +8% for 3 s.', make: repeat((d) => d.race.meter >= 0.99, 1.08, 3, 10) },
  { id: 'slingshot-pro', name: 'Slingshot Pro', tier: 'rare', desc: 'Every slingshot out of a draft adds +5% for 3 s.', make: repeat((d) => d.race.slingT > 0.5, 1.05, 3, 5) },
  { id: 'ghost-step', name: 'Ghost Step', tier: 'rare', desc: 'Slips through the first two hits.', make: passive((_d, s) => (s.shield = (s.shield ?? 0) + 2), (d) => d.race.shrugs > 0) },
  { id: 'underdog', name: 'Underdog', tier: 'rare', desc: '4th or worse at 40%? +7% for 10 s.', make: burst((d) => d.race.progress >= 0.4 && d.race.place >= 4, 1.07, 10) },
  { id: 'second-surge', name: 'Second Surge', tier: 'rare', desc: 'At 60%, Flow jumps by half.', make: () => ({ check: (d) => d.race.progress >= 0.6, fire: (d) => (d.race.flow = Math.min(1, d.race.flow + 0.5)) }) },
  { id: 'pressure-proof', name: 'Pressure Proof', tier: 'rare', desc: 'Coach calls are carried out 20% more often.', make: passive((d) => (d.callBonus += 0.2), (d) => d.calls.length > 0) },
  { id: 'sprint-king', name: 'Tunnel King', tier: 'rare', desc: '+4% in the corridors.', make: repeat((d) => segmentAt(d.race.zipS).kind === 'corridor', 1.04, 2, 2) },
  { id: 'honey-tank', name: 'Honey Tank', tier: 'rare', desc: 'Fades 25% less late in a race.', make: passive((d) => (d.fadeScale *= 0.75), (d) => d.race.progress > 0.75) },
  { id: 'bully', name: 'Bully', tier: 'rare', desc: 'Bumps the rival just ahead aside (every 5 s).', make: () => {
    let next = 0;
    return {
      repeat: true,
      check: (d) => {
        if (d.t < next || d.race.phase !== 'racing') return false;
        for (let i = 0; i < d.plan.field.length; i++) {
          const g = d.race.rivalS[i]! - d.race.zipS;
          if (g > -0.5 && g < 2) return true;
        }
        return false;
      },
      fire: (d) => {
        next = d.t + 5;
        for (let i = 0; i < d.plan.field.length; i++) {
          const g = d.race.rivalS[i]! - d.race.zipS;
          if (g > -0.5 && g < 2) d.race.knockRival(i, 0.42);
        }
      },
    };
  } },
  // --- legendary ----------------------------------------------------------------------------
  { id: 'royal-jelly', name: 'Royal Jelly', tier: 'legendary', desc: 'The drop of AURA\'s jelly: +2% all race, Surge twice as long.', story: true, make: () => ({ setup: (_d, s) => (s.surgeMul = (s.surgeMul ?? 1) * 2), check: (d) => d.race.t > 0.5, fire: (d) => d.addMod(1.02, 999) }) },
  { id: 'supernova', name: 'Supernova', tier: 'legendary', desc: 'At half way, Flow fills and a Surge ignites: +5% for 6 s.', make: () => ({ check: (d) => d.race.progress >= 0.5, fire: (d) => { d.race.flow = 1; d.race.boostHeld = true; d.addMod(1.05, 6); } }) },
  { id: 'perfect-line', name: 'Perfect Line', tier: 'legendary', desc: 'A flawless jockey: +15% skill, every shortcut.', make: passive((d) => { d.bonusSkill += 0.15; d.jockey.wantsCut = true; }, (d) => d.race.progress > 0.2) },
  { id: 'royal-presence', name: 'Royal Presence', tier: 'legendary', desc: 'Rivals close behind you lose 5% pace.', make: passive((d) => { d.rivalMul = (i) => { const g = d.race.zipS - d.race.rivalS[i]!; return g > 0 && g < 14 ? 0.95 : 1; }; }, (d) => d.race.place === 1) },
  { id: 'legend-heart', name: 'Legend\'s Heart', tier: 'legendary', desc: 'The last 400 m behind: +10% for 9 s.', make: burst((d) => left(d) < 400 && d.race.place > 1, 1.1, 9) },
  // --- personality --------------------------------------------------------------------------
  { id: 'red-mist', name: 'Red Mist', tier: 'rare', only: 'hothead', desc: 'Passed? Furious: +6% for 3 s.', make: () => { const p = passedTrack(); let n = 0; return { repeat: true, check: (d) => p(d) && d.t >= n, fire: (d) => { n = d.t + 6; d.addMod(1.06, 3); } }; } },
  { id: 'zen-flight', name: 'Zen Flight', tier: 'rare', only: 'calm', desc: 'Never rattled: fades 30% less.', make: passive((d) => (d.fadeScale *= 0.7), (d) => d.race.progress > 0.8) },
  { id: 'spotlight', name: 'Spotlight', tier: 'rare', only: 'showoff', desc: 'Leading lights it up: +4% while in front.', make: repeat((d) => d.race.place === 1, 1.04, 2, 2) },
  { id: 'mapmaker', name: 'Mapmaker', tier: 'rare', only: 'clever', desc: 'Knows every fork, and calls land 15% more.', make: passive((d) => { d.jockey.wantsCut = true; d.callBonus += 0.15; }, (d) => d.race.shortcuts > 0) },
  { id: 'never-quit', name: 'Never Quit', tier: 'rare', only: 'scrappy', desc: '5th or worse after half way: +8% for 6 s.', make: burst((d) => d.race.progress > 0.5 && d.race.place >= 5, 1.08, 6) },
];

export const ABILITY = new Map(ABILITIES.map((a) => [a.id, a]));
export const abilityName = (id: string): string => ABILITY.get(id)?.name ?? id;
export const TIER_COLOR: Record<Tier, string> = { common: '#e8e8e8', rare: '#5ac8ff', legendary: '#ffc23a' };

/** Race hooks for the equipped abilities (fresh state per race). */
export function hooksFor(b: Bee): AbilityHook[] {
  return b.equipped.map((id) => ABILITY.get(id)).filter((a): a is AbilityDef => !!a).map((a) => ({ id: a.id, name: a.name, ...a.make() }));
}

/** A breakthrough's prize: an ability the bee doesn't know yet (rarer the tier, rarer the roll). */
export function learnable(b: Bee, rng: Rng): string | null {
  const pool = ABILITIES.filter((a) => !a.story && !b.abilities.includes(a.id) && (!a.only || a.only === b.personality));
  if (!pool.length) return null;
  const roll = rng.float();
  const tier: Tier = roll < 0.04 ? 'legendary' : roll < 0.32 ? 'rare' : 'common';
  const inTier = pool.filter((a) => a.tier === tier);
  const from = inTier.length ? inTier : pool;
  // a personality's own ability is a little more likely
  const own = from.find((a) => a.only === b.personality);
  if (own && rng.float() < 0.3) return own.id;
  return from[rng.int(from.length)]!.id;
}

/** Rivals' abilities: a pace lift in their phase of the race (progress from..to). */
export const RIVAL_FX: Record<string, { from: number; to: number; mul: number }> = {
  'fast-start': { from: 0, to: 0.12, mul: 1.05 },
  'last-gasp': { from: 0.88, to: 1.01, mul: 1.05 },
  'legend-heart': { from: 0.84, to: 1.01, mul: 1.07 },
  'second-wind': { from: 0.7, to: 0.85, mul: 1.04 },
  overclock: { from: 0.45, to: 0.55, mul: 1.06 },
  supernova: { from: 0.5, to: 0.62, mul: 1.08 },
  'honey-heart': { from: 0.6, to: 0.7, mul: 1.04 },
  'iron-wings': { from: 0, to: 1.01, mul: 1.008 },
  'ghost-step': { from: 0, to: 1.01, mul: 1.01 },
  'slipstream-master': { from: 0, to: 1.01, mul: 1.01 },
  'shortcut-sense': { from: 0, to: 1.01, mul: 1.01 },
  'lucky-break': { from: 0.3, to: 0.4, mul: 1.05 },
  'perfect-line': { from: 0, to: 1.01, mul: 1.015 },
  'royal-presence': { from: 0, to: 1.01, mul: 1.012 },
};
