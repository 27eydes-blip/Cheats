/**
 * Race day: your bee races on its own, you coach. Stats become physics (speed, handling, boost,
 * stamina fade, hit recovery, fork sense), a jockey flies the line by strategy, three coach calls
 * pause the race at checkpoints, one Cheer, abilities fire on their own, and afterwards Coach's
 * Notes explain the result. Pure and deterministic: same seed + same bee + same calls = the same race.
 */
import { Rng } from '../core/rng';
import { Bot } from '../sim/bot';
import { DEFAULT_FEEL, type Feel } from '../sim/feel';
import { Race, RIVALS, type RaceSetup } from '../sim/race';
import { useField } from '../sim/rivals';
import { SEGMENTS, segmentAt, TRACK_LENGTH } from '../world/track';
import { bondTier, STAT_LABEL, type Bee, type Stat, type Stats } from './bee';
import type { Strategy } from './rivals';
import { abilityName, RIVAL_FX } from './abilities';

export const STRATEGIES: Record<Strategy, { name: string; blurb: string; good: string }> = {
  front: { name: 'FRONT-RUNNER', blurb: 'Go hard from the gun and lead. Burns stamina.', good: 'High Speed and Stamina.' },
  draft: { name: 'DRAFTER', blurb: 'Sit in a slipstream (×1.5 draft), strike late.', good: 'High Agility; a strong field.' },
  closer: { name: 'CLOSER', blurb: 'Hang back, save boost, explode in the last 30%.', good: 'High Boost; low Stamina.' },
  brawler: { name: 'BRAWLER', blurb: 'Fight for every spot: bumps, items, no fear.', good: 'High Grit; a rough field.' },
};
export const STRATEGY_IDS = Object.keys(STRATEGIES) as Strategy[];

export interface Weather {
  kind: 'clear' | 'wind' | 'fog';
  /** wind: +1 tailwind, -1 headwind (in the Breakout) */
  dir: number;
  label: string;
}

export interface Entrant {
  name: string;
  stats: Stats;
  strategy: Strategy;
  abilities: string[];
  color: string;
}

export interface RacePlan {
  seed: number;
  league: number;
  /** race number in the season (0-based) and how many */
  no: number;
  of: number;
  name: string;
  /** metres */
  length: number;
  field: Entrant[];
  weather: Weather;
  /** the season finale (promotion on the line) */
  finale: boolean;
  /** rough racing (Wasp Wars and above): rivals alongside shove; Grit resists. 0..1 */
  rough?: number;
}

// ---------------------------------------------------------------------------------------------
// stats -> physics

const ENV = (globalThis as { process?: { env: Record<string, string> } }).process?.env ?? {};
/** how much stats count against the race's own chaos (items, forks, bumps); tuned by scripts/balance.ts */
export const STAT_K = Number(ENV.STAT_K ?? 1.6);
/** the speed stat's pace factor: 1.0 at 50 */
export const kSpeed = (v: number): number => 1 + 0.0018 * STAT_K * (v - 50);
/** race craft: a smart bee wastes less (cleaner lines, better boost timing); rivals too */
export const kCraft = (v: number): number => 1 + 0.0011 * STAT_K * (v - 50);
/** nimbleness: tighter turns and quicker recoveries everywhere (both sides) */
export const kNimble = (v: number): number => 1 + 0.001 * STAT_K * (v - 50);
/** boost: more meter and harder bursts over a race (both sides) */
export const kBoostStat = (v: number): number => 1 + 0.0009 * STAT_K * (v - 50);
/** the rival pace that matches Zip's jockey at equal stats (calibrated with scripts/raceday.ts) */
export const RIVAL_BASE = Number(ENV.RIVAL_BASE ?? 1.28);
/**
 * Rival pace by league, calibrated (scripts/calibrate.ts) so a bee at the league's level is a
 * mid-pack contender everywhere: the sim's own limits (jockey skill, boost drain) flatten out at
 * high stats where rivals' do not, and rivals carry more abilities in the higher leagues.
 */
export const LEAGUE_PACE: number[] = ENV.LEAGUE_PACE ? ENV.LEAGUE_PACE.split(',').map(Number) : [1.045, 1.056, 1.037, 1.005, 0.933, 0.954, 0.905];

export function zipFeel(s: Stats): Feel {
  const k = kSpeed(s.speed);
  return {
    ...DEFAULT_FEEL,
    cruise: DEFAULT_FEEL.cruise * k,
    boost: DEFAULT_FEEL.boost * k * (0.96 + 0.0008 * s.boost),
    boostDrain: DEFAULT_FEEL.boostDrain * (1.2 - 0.004 * s.boost),
    pollenFill: DEFAULT_FEEL.pollenFill * (0.8 + 0.006 * s.boost),
    hitSlow: Math.min(0.82, 0.45 + 0.0035 * s.grit),
    hitRecover: Math.max(0.35, 1.0 - 0.005 * s.grit),
  };
}
/** a rival's handling as pace: mirrors what agility gives Zip's jockey (fewer hits, cleaner lines) */
export const handling = (agi: number): number => 1.01 + 0.0022 * STAT_K * (agi - 50);
export const jockeySkill = (s: Stats): number => Math.min(0.95, 0.3 + 0.0065 * s.agility);
/** how much pace a bee loses by the line (0..), longer races hurt more */
export const fadeOf = (sta: number, length: number): number => Math.max(0, 0.4 * (1 + (STAT_K - 1) * 0.5) * (1 - sta / 100) * (length / TRACK_LENGTH));

function strategyPace(st: Strategy, prog: number): number {
  switch (st) {
    case 'front':
      return prog < 0.45 ? 1.03 : 1;
    case 'draft':
      return prog < 0.65 ? 0.997 : 1.018;
    case 'closer':
      return prog < 0.6 ? 0.988 : prog > 0.7 ? 1.05 : 1;
    default:
      return 1;
  }
}
const strategyFade = (st: Strategy): number => (st === 'front' ? 1.3 : st === 'closer' ? 0.7 : 1);

function fadeCurve(prog: number): number {
  return prog < 0.5 ? 0 : Math.pow((prog - 0.5) / 0.5, 1.2);
}

// ---------------------------------------------------------------------------------------------
// coach calls

export type CallId = 'push' | 'hold' | 'cut' | 'safe' | 'attack' | 'defend' | 'allout' | 'wait';
export interface CallCard {
  idx: number;
  title: string;
  options: { id: CallId; label: string; hint: string }[];
  /** the call the situation favours (for the bot coach and the notes) */
  best: CallId;
  /** attack target (rival index) */
  target: number;
  /** tick the race paused on */
  tick: number;
}
export const CALL_AT = [0.27, 0.57, 0.83];

export interface CallRecord {
  idx: number;
  id: CallId;
  label: string;
  ok: boolean;
  best: boolean;
  placeBefore: number;
  placeAfter: number;
  tick: number;
}

/** the announcer feed */
export interface Line {
  t: number;
  text: string;
  kind: 'call' | 'pass' | 'drama' | 'ability' | 'info';
}

interface Mod {
  mul: number;
  until: number;
  from: number;
}

/** an ability as the race sees it (the abilities module provides these) */
export interface AbilityHook {
  id: string;
  name: string;
  /** checked every step; return true to fire (once unless `repeat`) */
  check(d: RaceDay): boolean;
  fire(d: RaceDay): void;
  repeat?: boolean;
  /** applied at the start (passive effects) */
  setup?(d: RaceDay, s: RaceSetup): void;
}

export interface Moment {
  tick: number;
  score: number;
  label: string;
}

/** A script to re-run a race exactly (replays, friend races): the calls and the Cheer tick. */
export interface RaceScript {
  calls: CallId[];
  cheer: number;
}

export class RaceDay {
  readonly race: Race;
  readonly jockey: Bot;
  readonly feel: Feel;
  readonly bee: Bee;
  readonly strategy: Strategy;
  tick = 0;
  pending: CallCard | null = null;
  readonly calls: CallRecord[] = [];
  readonly lines: Line[] = [];
  readonly moments: Moment[] = [];
  /** place at 25/50/75% and at the line */
  readonly splits: number[] = [];
  readonly fired: { id: string; name: string; tick: number }[] = [];
  readonly rivalFired: { who: number; name: string }[] = [];
  cheerUsed = false;
  cheerTick = -1;
  /** ability knobs: extra jockey skill, call success, fade scale, extra Cheers, rival pace */
  bonusSkill = 0;
  callBonus = 0;
  fadeScale = 1;
  extraCheers = 0;
  rivalMul: ((i: number, prog: number) => number) | null = null;
  private mods: Mod[] = [];
  private fadeK = 1;
  private nextCall = 0;
  private nextSplit = 0;
  private attack = -1;
  private attackUntil = 0;
  private waitAt = -1;
  private holdBoost = 0;
  private skillMod = 0;
  private skillUntil = 0;
  private lastPassedT = -9;
  private readonly rng: Rng;
  private readonly rivalFade: number[];
  private readonly hooks: AbilityHook[];
  private readonly once = new Set<string>();
  private readonly pendingAfter: { rec: CallRecord; at: number }[] = [];
  /** Cheer lift for this bond tier */
  readonly cheerTier: number;

  constructor(
    readonly plan: RacePlan,
    bee: Bee,
    strategy: Strategy,
    hooks: AbilityHook[] = [],
    readonly script: RaceScript | null = null,
    quick = true,
  ) {
    // a snapshot: the race (and its replay) sees the bee as it was at the start line
    this.bee = JSON.parse(JSON.stringify(bee)) as Bee;
    this.strategy = strategy;
    this.hooks = hooks;
    this.cheerTier = bondTier(bee.bond);
    this.rng = new Rng(plan.seed ^ 0xc0ac4);
    this.roughRng = new Rng(plan.seed ^ 0x5a5b);
    const s = this.bee.stats;
    this.feel = zipFeel(s);
    const kz = kSpeed(s.speed);
    const field = plan.field;
    this.rivalFade = field.map((e) => fadeOf(e.stats.stamina, plan.length) * strategyFade(e.strategy));
    const self = this;
    const setup: RaceSetup = {
      length: plan.length,
      rivalSkill: field.map((e) => (RIVAL_BASE * (LEAGUE_PACE[plan.league] ?? 1) * kSpeed(e.stats.speed) * kCraft(e.stats.smarts) * kNimble(e.stats.agility) * kBoostStat(e.stats.boost) * handling(e.stats.agility)) / kz),
      zipPace: (r, prog) => self.zipPace(r, prog),
      rivalPace: (r, i, prog) => self.rivalPace(r, i, prog),
      draftMul: strategy === 'draft' ? 1.5 : 1,
      surgeMul: 1,
      shield: 0,
      onStep: () => undefined,
    };
    this.jockey = new Bot(jockeySkill(s), plan.seed ^ 0x77);
    this.jockey.wantsCut = this.rng.float() < 0.25 + 0.006 * s.smarts + (bee.personality === 'clever' ? 0.25 : 0);
    this.fadeK = fadeOf(s.stamina, plan.length) * strategyFade(strategy) * (bee.personality === 'calm' ? 0.7 : 1);
    for (const h of hooks) h.setup?.(this, setup);
    useField(field.map((e) => e.name));
    this.race = new Race(plan.seed, this.feel, 0, quick, setup);
  }

  get done(): boolean {
    return this.race.phase === 'finished';
  }

  /** seconds of race clock */
  get t(): number {
    return Math.max(0, this.race.t);
  }

  say(text: string, kind: Line['kind'] = 'info'): void {
    this.lines.push({ t: this.t, text, kind });
  }

  /** a timed pace multiplier (coach calls, abilities, the Cheer) */
  addMod(mul: number, secs: number): void {
    this.mods.push({ mul, until: this.t + secs, from: this.t });
  }

  /** an ability fires: callout and a moment worth replaying */
  fire(id: string, name: string): void {
    this.fired.push({ id, name, tick: this.tick });
    this.say(`${name.toUpperCase()}!`, 'ability');
    this.moments.push({ tick: this.tick, score: 4 + this.race.progress * 2, label: name });
  }

  // --- pace ------------------------------------------------------------------------------------

  private zipPace(r: Race, prog: number): number {
    const b = this.bee;
    let k = strategyPace(this.strategy, prog) * (1 + (b.mood - 2) * 0.012) * kCraft(b.stats.smarts) * kNimble(b.stats.agility) * kBoostStat(b.stats.boost);
    k *= 1 - this.fadeK * this.fadeScale * fadeCurve(prog);
    // personality
    if (b.personality === 'hothead' && prog < 0.25) k *= 1.02;
    if (b.personality === 'hothead' && this.t - this.lastPassedT < 3) k *= 1.03;
    if (b.personality === 'showoff' && this.plan.finale) k *= 1.02;
    if (b.personality === 'scrappy' && prog > 0.6 && r.place >= 4) k *= 1.03;
    k *= this.weatherK(r.zipS, b.stats);
    if (this.waitAt >= 0) k *= prog < this.waitAt ? 0.99 : 1.07;
    for (const m of this.mods) if (this.t < m.until) k *= m.mul;
    return k;
  }

  private rivalPace(r: Race, i: number, prog: number): number {
    const e = this.plan.field[i]!;
    let k = strategyPace(e.strategy, prog) * (1 - this.rivalFade[i]! * fadeCurve(prog));
    k *= this.weatherK(r.rivalS[i]!, e.stats);
    // rivals' own abilities fire in their phase of the race, with a callout the first time
    for (const a of e.abilities) {
      const fx = RIVAL_FX[a];
      if (!fx) continue;
      const on = prog >= fx.from && prog < fx.to;
      if (on) {
        k *= fx.mul;
        const key = `${i}:${a}`;
        if (fx.to - fx.from < 0.9 && !this.once.has(key) && r.phase === 'racing') {
          this.once.add(key);
          this.say(`${e.name}: ${abilityName(a).toUpperCase()}!`, 'ability');
          this.rivalFired.push({ who: i, name: abilityName(a) });
        }
      }
    }
    if (this.rivalMul) k *= this.rivalMul(i, prog);
    return k;
  }

  private weatherK(s: number, st: Stats): number {
    const w = this.plan.weather;
    if (w.kind === 'clear') return 1;
    const seg = segmentAt(s);
    if (w.kind === 'wind' && seg.kind === 'outside') return 1 + w.dir * 0.05 * (w.dir < 0 ? 1 - st.grit / 140 : 1);
    if (w.kind === 'fog' && seg.zone === 'stores') return 0.97 + 0.0004 * st.smarts;
    return 1;
  }

  // --- stepping --------------------------------------------------------------------------------

  /** One sim tick (unless a coach call is waiting). */
  step(): void {
    if (this.pending) return;
    if (this.script && this.tick === this.script.cheer && !this.cheerUsed) this.cheer();
    const r = this.race;
    if (r.phase === 'racing') {
      // fog in the Pollen Stores rattles a jockey without the smarts to read it
      const fog = this.plan.weather.kind === 'fog' && segmentAt(r.zipS).zone === 'stores';
      const sk = (this.t < this.skillUntil ? this.skillMod : 0) - (this.strategy === 'brawler' ? 0.08 : 0) + this.bonusSkill;
      (this.jockey as { skill: number }).skill = Math.max(0.2, Math.min(0.97, jockeySkill(this.bee.stats) + sk - (fog ? 0.25 * (1 - this.bee.stats.smarts / 100) : 0)));
      this.jockey.drive(r);
      this.strategyBoost(r);
    }
    const n0 = r.events.length;
    r.step();
    this.tick++;
    this.events(n0);
    if (r.phase !== 'racing') return;
    const prog = r.progress;
    for (const h of this.hooks) {
      if ((h.repeat || !this.once.has(h.id)) && h.check(this)) {
        this.once.add(h.id);
        h.fire(this);
        this.fire(h.id, h.name);
      }
    }
    // rough racing: a rival alongside may shove; grit decides how often and how hard
    if (this.plan.rough && r.phase === 'racing' && this.tick % 20 === 10) this.roughHouse(r);
    // the attack call: close the gap and knock them aside
    if (this.attack >= 0 && this.t < this.attackUntil) {
      const gap = r.rivalS[this.attack]! - r.zipS;
      if (gap > -1 && gap < 2.6 && r.knockRival(this.attack, 0.55 + 0.002 * this.plan.field[this.attack]!.stats.grit)) {
        this.say(`${this.bee.name} BUMPS ${this.plan.field[this.attack]!.name} ASIDE!`, 'drama');
        this.moments.push({ tick: this.tick, score: 4, label: 'the bump' });
        this.attack = -1;
      }
    }
    // splits for the notes
    while (this.nextSplit < 3 && prog >= [0.25, 0.5, 0.75][this.nextSplit]!) {
      this.splits.push(r.place);
      this.nextSplit++;
    }
    // how did the calls work out (8 s later)?
    for (let i = this.pendingAfter.length - 1; i >= 0; i--) {
      const p = this.pendingAfter[i]!;
      if (this.t >= p.at) {
        p.rec.placeAfter = r.place;
        this.pendingAfter.splice(i, 1);
      }
    }
    if (prog > 0.88 && !this.once.has('_200')) {
      this.once.add('_200');
      this.say(r.place === 1 ? `${this.bee.name} LEADS INTO THE FINAL 200!` : `FINAL 200 M! ${this.bee.name} IN ${ord(r.place)}!`, 'drama');
    }
    if (this.nextCall < CALL_AT.length && prog >= CALL_AT[this.nextCall]!) this.openCall();
  }

  private readonly roughRng: Rng;
  shoves = 0;
  private roughHouse(r: Race): void {
    const zg = this.bee.stats.grit;
    for (let i = 0; i < this.plan.field.length; i++) {
      const e = this.plan.field[i]!;
      const gap = r.rivalS[i]! - r.zipS;
      if (Math.abs(gap) > 2.2) continue;
      const p = Math.max(0.04, Math.min(0.45, (0.2 + 0.012 * (e.stats.grit - zg) + (e.strategy === 'brawler' ? 0.1 : 0)) * this.plan.rough!));
      if (this.roughRng.float() >= p) continue;
      this.shoves++;
      r.bumpZip(Math.max(0.55, Math.min(0.95, 0.62 + 0.0045 * (zg - e.stats.grit) + 0.002 * zg)));
      this.say(zg >= e.stats.grit + 5 ? `${e.name} SHOVES... ${this.bee.name} BARELY FLINCHES!` : `${e.name} SHOVES ${this.bee.name} INTO THE WALL!`, 'drama');
      this.moments.push({ tick: this.tick, score: 2, label: `${e.name}'s shove` });
      return;
    }
  }

  private strategyBoost(r: Race): void {
    const prog = r.progress;
    const m = r.meter;
    let hold: boolean;
    switch (this.strategy) {
      case 'front':
        hold = prog < 0.6 ? m > 0.18 : m > 0.35 || (r.boostHeld && m > 0.05);
        break;
      case 'draft':
        hold = prog > 0.75 ? m > 0.05 : r.draft > 0.3 ? false : m > 0.7;
        break;
      case 'closer':
        hold = prog > 0.7 ? m > 0.02 : m > 0.95;
        break;
      default:
        hold = m > 0.3 || (r.boostHeld && m > 0.05);
    }
    if (this.holdBoost > 0) {
      this.holdBoost--;
      hold = m > 0.01;
    }
    r.boostHeld = hold;
    // brawlers fire items the moment they have them
    if (this.strategy === 'brawler' && r.item !== 0) r.useItem = true;
  }

  private events(n0: number): void {
    const r = this.race;
    const name = this.bee.name;
    for (let k = n0; k < r.events.length; k++) {
      const ev = r.events[k]!;
      switch (ev.type) {
        case 'go':
          if (this.plan.finale && this.plan.league === 6) this.say('THE QUEEN\'S CROWN! AURA HERSELF ON THE LINE!', 'drama');
          if (this.plan.finale && this.plan.league === 6) this.say('THE QUEEN\'S CROWN! AURA HERSELF ON THE LINE!', 'drama');
          this.say('AND THEY\'RE OFF!', 'drama');
          break;
        case 'pass':
          if (ev.a === 1) {
            this.say(`${name} TAKES THE LEAD!`, 'pass');
            this.moments.push({ tick: this.tick, score: 3 + 4 * r.progress, label: 'into the lead' });
          } else if (this.rng.float() < 0.5) this.say(`${name} MOVES UP TO ${ord(ev.a)}!`, 'pass');
          break;
        case 'passed':
          this.lastPassedT = this.t;
          if (this.rng.float() < 0.35) this.say(`${name} DROPS TO ${ord(ev.a)}...`, 'pass');
          if (this.bee.personality === 'hothead' && this.rng.float() < 0.5) this.say(`${name} DOES NOT LIKE THAT!`, 'drama');
          break;
        case 'shortcut':
          this.say(`${name} TAKES THE RISKY ROUTE!`, 'drama');
          this.moments.push({ tick: this.tick, score: 2.5, label: 'the shortcut' });
          break;
        case 'hit':
          if (this.rng.float() < 0.6) this.say(`OOF! ${name} CLIPS A HAZARD!`, 'drama');
          break;
        case 'block':
          if (ev.a === -2) this.say(`${name} SHRUGS IT OFF!`, 'ability');
          break;
        case 'surge':
          this.say('HONEY SURGE!', 'drama');
          this.moments.push({ tick: this.tick, score: 3, label: 'the Surge' });
          break;
        case 'zap':
          if (ev.a >= 0) this.say(`${name} ZAPS ${this.plan.field[ev.a]?.name ?? ''}!`, 'drama');
          break;
        case 'finish': {
          this.splits.push(ev.a);
          // photo finish: someone within a few metres either side
          let close = 99;
          for (let i = 0; i < RIVALS; i++) close = Math.min(close, Math.abs(r.rivalS[i]! - r.zipS));
          if (close < 3) {
            this.say('PHOTO FINISH!!', 'drama');
            this.moments.push({ tick: this.tick, score: 9, label: 'the photo finish' });
          }
          this.say(ev.a === 1 ? `${name} WINS IT!` : `${name} FINISHES ${ord(ev.a)}.`, 'drama');
          if (ev.a === 1 && this.splits[2] !== undefined && this.splits[2] >= 3) this.moments.push({ tick: this.tick, score: 8, label: 'the comeback' });
          break;
        }
        default:
          break;
      }
    }
  }

  // --- coach calls -----------------------------------------------------------------------------

  private openCall(): void {
    const r = this.race;
    const idx = this.nextCall++;
    const s = this.bee.stats;
    const z = r.zipS;
    // a fork coming up?
    const fork = SEGMENTS.find((g) => g.fork && g.start + g.len * 0.5 > z && g.start + g.len * 0.5 < z + 160 && g.start + g.len * 0.5 < r.finishS);
    // the rival just ahead, for an attack
    let ahead = -1;
    let gapA = 99;
    let behindGap = 99;
    for (let i = 0; i < RIVALS; i++) {
      const g = r.rivalS[i]! - z;
      if (g > 0 && g < gapA) {
        gapA = g;
        ahead = i;
      }
      if (g < 0) behindGap = Math.min(behindGap, -g);
    }
    const left = 1 - r.progress;
    let card: CallCard;
    const fieldSta = avg(this.plan.field.map((e) => e.stats.stamina));
    const staOK = s.stamina >= fieldSta + 2 - 6 * (1 - left);
    void left;
    if (fork) {
      const fieldNimble = avg(this.plan.field.map((e) => e.stats.agility + e.stats.smarts));
      const nimble = s.agility + s.smarts >= fieldNimble - 4;
      card = {
        idx,
        title: `FORK AHEAD: ${fork.name ?? 'THE FORK'}`,
        options: [
          { id: 'cut', label: 'TAKE THE SHORTCUT', hint: `Narrow: +24 m if clean. Agility+Smarts ${s.agility + s.smarts} vs field ${Math.round(fieldNimble)}.` },
          { id: 'safe', label: 'SAFE LINE', hint: 'Wide and clean. No risk.' },
        ],
        best: nimble ? 'cut' : 'safe',
        target: -1,
        tick: this.tick,
      };
    } else if (idx === CALL_AT.length - 1) {
      card = {
        idx,
        title: 'THE FINAL PUSH',
        options: [
          { id: 'allout', label: 'ALL OUT NOW!', hint: `Everything left, now. Stamina ${s.stamina} vs field ${Math.round(fieldSta)}.` },
          { id: 'wait', label: 'WAIT FOR THE LINE', hint: 'Hold, then kick at 92%. Safer on low Stamina.' },
        ],
        best: staOK ? 'allout' : 'wait',
        target: -1,
        tick: this.tick,
      };
      if (ahead >= 0 && gapA < 14) card.options.push({ id: 'attack', label: `ATTACK ${this.plan.field[ahead]!.name}`, hint: 'Close in and bump them.' });
    } else if (r.place === 1) {
      card = {
        idx,
        title: 'LEADING!',
        options: [
          { id: 'defend', label: 'DEFEND', hint: behindGap < 10 ? `Someone is ${behindGap.toFixed(0)} m behind!` : 'Nobody close behind.' },
          { id: 'push', label: 'PUSH NOW', hint: `Stretch the lead. Stamina ${s.stamina} vs field ${Math.round(fieldSta)}.` },
          { id: 'hold', label: 'HOLD', hint: 'Save energy and boost for the end.' },
        ],
        best: behindGap < 10 ? 'defend' : staOK ? 'push' : 'hold',
        target: -1,
        tick: this.tick,
      };
    } else {
      const opp = ahead >= 0 ? this.plan.field[ahead]! : null;
      card = {
        idx,
        title: `${ord(r.place)} PLACE`,
        options: [
          { id: 'push', label: 'PUSH NOW', hint: `Go now. Stamina ${s.stamina} vs field ${Math.round(fieldSta)}.` },
          { id: 'hold', label: 'HOLD', hint: 'Save energy and boost for later.' },
        ],
        best: staOK ? 'push' : 'hold',
        target: ahead,
        tick: this.tick,
      };
      if (opp && gapA < 16) {
        card.options.unshift({ id: 'attack', label: `ATTACK ${opp.name}`, hint: `${gapA.toFixed(0)} m ahead. Grit ${s.grit} vs ${opp.stats.grit}.` });
        if (s.grit >= opp.stats.grit + 4 && gapA < 9) card.best = 'attack';
      }
    }
    this.pending = card;
    this.say(`COACH'S CALL: ${card.title}`, 'call');
    // a scripted race answers at once
    if (this.script) {
      const id = this.script.calls[idx];
      this.answer(id && card.options.some((o) => o.id === id) ? id : card.best);
    }
  }

  /** chance the bee carries out a call well: smarts and bond */
  callChance(): number {
    const b = this.bee;
    return Math.min(this.callBonus >= 1 ? 1 : 0.97, 0.45 + 0.004 * b.stats.smarts + 0.003 * b.bond + (b.personality === 'clever' ? 0.08 : 0) + (b.bond >= 90 ? 0.2 : 0) + this.callBonus);
  }

  /** Answer the waiting call. */
  answer(id: CallId): void {
    const card = this.pending;
    if (!card) return;
    const r = this.race;
    const ok = this.rng.float() < this.callChance();
    const k = ok ? 1 : 0.35;
    const opt = card.options.find((o) => o.id === id) ?? card.options[0]!;
    const sta = this.bee.stats.stamina / 100;
    switch (opt.id) {
      case 'push':
        this.addMod(1 + 0.05 * k, 9);
        this.fadeK += 0.05 * k * (1 - sta);
        this.holdBoost = 120;
        r.meter = Math.min(1, r.meter + 0.25 * k);
        break;
      case 'hold':
        this.addMod(0.988, 8);
        this.fadeK = Math.max(0, this.fadeK - 0.03 * k);
        r.meter = Math.min(1, r.meter + 0.3 * k);
        break;
      case 'cut':
        this.jockey.wantsCut = ok || this.rng.float() < 0.3;
        this.skillMod = 0.15 * k;
        this.skillUntil = this.t + 7;
        break;
      case 'safe':
        this.jockey.wantsCut = false;
        this.addMod(1 + 0.012 * k, 7);
        break;
      case 'attack':
        this.attack = card.target >= 0 ? card.target : this.nearestAhead();
        this.attackUntil = this.t + 8;
        this.addMod(1 + 0.04 * k, 7);
        break;
      case 'defend': {
        let near = false;
        for (let i = 0; i < RIVALS; i++) if (r.zipS - r.rivalS[i]! > 0 && r.zipS - r.rivalS[i]! < 12) near = true;
        this.addMod(near ? 1 + 0.025 * k : 1, 10);
        break;
      }
      case 'allout':
        this.addMod(1 + 0.06 * k, 60);
        this.fadeK += 0.07 * (1 - sta);
        this.holdBoost = 600;
        r.meter = Math.min(1, r.meter + 0.3 * k);
        break;
      case 'wait':
        this.waitAt = 0.92;
        this.fadeK = Math.max(0, this.fadeK - 0.025 * k);
        break;
    }
    // reading the race right is worth more than any single effect: a well-carried right call
    // lifts the bee, a wrong one costs it (the hints show the numbers that decide it)
    if (opt.id === card.best) this.addMod(1 + 0.05 * k, 8);
    else {
      this.addMod(0.965, 8);
      if (opt.id === 'cut') this.say(`${this.bee.name} CLIPS THE FORK WALL!`, 'drama');
      if (opt.id === 'attack') this.say(`${this.plan.field[card.target]?.name ?? 'THEY'} BUMPS BACK HARDER!`, 'drama');
    }
    const rec: CallRecord = { idx: card.idx, id: opt.id, label: opt.label, ok, best: opt.id === card.best, placeBefore: r.place, placeAfter: r.place, tick: this.tick };
    this.calls.push(rec);
    this.pendingAfter.push({ rec, at: this.t + 8 });
    this.say(ok ? `${this.bee.name} HEARS THE CALL: ${opt.label}!` : `${this.bee.name} MISREADS THE CALL...`, 'call');
    this.pending = null;
  }

  private nearestAhead(): number {
    const r = this.race;
    let best = -1;
    let g = 99;
    for (let i = 0; i < RIVALS; i++) {
      const d = r.rivalS[i]! - r.zipS;
      if (d > 0 && d < g) {
        g = d;
        best = i;
      }
    }
    return best;
  }

  /** the Cheer: once a race, with bond 20+ */
  get canCheer(): boolean {
    return (!this.cheerUsed || this.extraCheers > 0) && this.cheerTier >= 1 && this.race.phase === 'racing';
  }

  cheer(): boolean {
    if (!this.canCheer) return false;
    if (this.cheerUsed) this.extraCheers--;
    this.cheerUsed = true;
    this.cheerTick = this.tick;
    const b = this.bee;
    const love = b.personality === 'showoff' || b.personality === 'hothead' ? 1.2 : 1;
    this.addMod(1 + (0.035 + 0.015 * this.cheerTier) * love, 5);
    this.race.flow = Math.min(1, this.race.flow + 0.35);
    this.say(`THE COACH CHEERS! ${b.name} LIGHTS UP!`, 'drama');
    this.moments.push({ tick: this.tick, score: 3, label: 'the Cheer' });
    // best buds: the Cheer can set an ability off
    if (this.cheerTier >= 3 && this.hooks.length) {
      const h = this.hooks[this.rng.int(this.hooks.length)]!;
      h.fire(this);
      this.fire(h.id, h.name);
    }
    return true;
  }

  /** the race's best moment (for the replay) */
  best(): Moment {
    let m: Moment = { tick: Math.max(0, this.tick - 240), score: 0, label: 'the finish' };
    for (const x of this.moments) if (x.score >= m.score) m = x;
    return m;
  }

  /** the race as a script, to re-run it exactly */
  toScript(): RaceScript {
    return { calls: this.calls.map((c) => c.id), cheer: this.cheerTick };
  }

  /** Run to the end headless; `coach` answers calls, `cheerAt` (0..1 progress) cheers. */
  /** finishing order as slots: -1 your bee, 0.. the field (your place is the race's own) */
  order(): number[] {
    const r = this.race;
    const ent = [-1, ...this.plan.field.map((_, i) => i)].sort((a, b) => (b < 0 ? r.zipS : r.rivalS[b]!) - (a < 0 ? r.zipS : r.rivalS[a]!));
    ent.splice(ent.indexOf(-1), 1);
    ent.splice(r.place - 1, 0, -1);
    return ent;
  }

  /** finishing order as names */
  finishNames(): string[] {
    return this.order().map((i) => (i < 0 ? this.bee.name : this.plan.field[i]!.name));
  }

  runAll(coach: (c: CallCard, d: RaceDay) => CallId, cheerAt = 0.9): void {
    let guard = 0;
    while (!this.done && guard++ < 60 * 400) {
      if (this.pending) this.answer(coach(this.pending, this));
      if (!this.script && this.race.progress >= cheerAt && this.canCheer) this.cheer();
      this.step();
    }
  }
}

// ---------------------------------------------------------------------------------------------
// Coach's Notes: why you placed where you did, and what to train next

export interface Note {
  text: string;
  stat?: Stat;
  game?: string;
  good?: boolean;
}

const TRAIN_FOR: Record<Stat, string> = { speed: 'Sprint Drills', agility: 'the Dodge Course', stamina: 'Endurance Flight', boost: 'Boost Lab', grit: 'the Wasp Gauntlet', smarts: 'the Fork Maze' };

export function coachNotes(d: RaceDay): Note[] {
  const r = d.race;
  const s = d.bee.stats;
  const field = d.plan.field;
  const notes: Note[] = [];
  const place = r.place;
  const [p25 = place, , p75 = place] = d.splits;
  const best = (k: Stat): Entrant => field.reduce((a, e) => (e.stats[k] > a.stats[k] ? e : a), field[0]!);
  const len = Math.round(d.plan.length * 0.3);
  if (place > p75) {
    const e = best('stamina');
    notes.push({ text: `Faded in the last ${len} m (${ord(p75)} → ${ord(place)}): Stamina ${s.stamina} vs ${e.name}'s ${e.stats.stamina}.`, stat: 'stamina' });
  }
  if (p25 >= 4) {
    const e = best('speed');
    notes.push({ text: `Slow early (${ord(p25)} at the quarter): Speed ${s.speed} vs ${e.name}'s ${e.stats.speed}.`, stat: 'speed' });
  }
  if (d.shoves >= 2) {
    const e = best('grit');
    notes.push({ text: `Shoved ${d.shoves} times in a rough field: Grit ${s.grit} vs ${e.name}'s ${e.stats.grit}.`, stat: 'grit' });
  } else if (r.hits >= 2) notes.push({ text: `Hit ${r.hits} times: Agility ${s.agility}, Grit ${s.grit} (recovery).`, stat: s.agility <= s.grit ? 'agility' : 'grit' });
  const forks = SEGMENTS.filter((g) => g.fork && g.start + g.len * 0.5 < d.plan.length).length;
  if (forks > 0 && r.shortcuts === 0) notes.push({ text: `No shortcuts in ${forks} fork${forks > 1 ? 's' : ''}: Smarts ${s.smarts}.`, stat: 'smarts' });
  if (r.surges === 0 && d.plan.length > 1000) notes.push({ text: `Never reached a Honey Surge: Boost ${s.boost}.`, stat: 'boost' });
  if (place <= p75 && place < p25) notes.push({ text: `Strong finish: up from ${ord(p25)} to ${ord(place)}.`, good: true });
  for (const c of d.calls) {
    const delta = c.placeBefore - c.placeAfter;
    notes.push({
      text: `Call ${c.idx + 1}, ${c.label}: ${c.ok ? '' : 'misread, '}${delta > 0 ? `+${delta} place${delta > 1 ? 's' : ''}` : delta < 0 ? `${delta} place${delta < -1 ? 's' : ''}` : 'held position'}${c.best ? ' ✓ the right call' : ''}.`,
      good: delta >= 0 && c.best,
    });
  }
  // what to train next: the stat furthest behind the field's best, weighted by what hurt today
  const want = new Map<Stat, number>();
  for (const k of ['speed', 'agility', 'stamina', 'boost', 'grit', 'smarts'] as Stat[]) want.set(k, best(k).stats[k] - s[k]);
  for (const n of notes) if (n.stat) want.set(n.stat, (want.get(n.stat) ?? 0) + 12);
  const next = [...want.entries()].sort((a, b) => b[1] - a[1])[0]![0];
  notes.push({ text: `Train next: ${STAT_LABEL[next]}. Try ${TRAIN_FOR[next]}.`, stat: next, game: TRAIN_FOR[next] });
  return notes;
}

export const avg = (a: number[]): number => a.reduce((t, v) => t + v, 0) / Math.max(1, a.length);
export const ord = (n: number): string => `${n}${n === 1 ? 'ST' : n === 2 ? 'ND' : n === 3 ? 'RD' : 'TH'}`;

/** A reasonable coach: the situation's best call (balance bots; friends' AI coaches). */
export const smartCoach = (c: CallCard): CallId => c.best;
/** A coach that picks at random (to measure what calls are worth). */
export const randomCoach = (rng: Rng) => (c: CallCard): CallId => c.options[rng.int(c.options.length)]!.id;
