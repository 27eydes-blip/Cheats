/**
 * The playable race: one lap of the hive against five rivals. Pure sim at the fixed 60 Hz step:
 * player steering (relative drag), boost meter, pollen chain, boost rings, hazards that slow
 * (never kill), fork shortcuts, countdown, finish and place. Rivals have personalities
 * (sim/rivals.ts): they pick lines, chase pollen, mostly dodge hazards, make human mistakes,
 * take forks, block and bump; a mild invisible rubber band (±8%) keeps the pack together.
 * Sitting in a rival's wake drafts (slipstream), and leaving it slingshots. Flow builds from
 * chains, near misses, drafting and clean forks; at full Flow, boost fires a Honey Surge.
 *
 * Gameplay reads the same item list the renderer draws (world/items.ts), so what you see is
 * what you hit. Zip flies ZIP_AHEAD metres in front of the camera; collisions test Zip's track
 * distance crossing an item's, against the pilot's cross-section position.
 */
import { SIM_DT } from "../core/loop";
import { Rng } from "../core/rng";
import { flightLine, lineEase, spaceLine, type XY } from "../world/flight";
import { APOTHEM } from "../world/geometry";
import {
  ITEM,
  ITEMS,
  ZIP_AHEAD,
  SHORTCUT_GAIN,
  shortcutSide,
  SHORTCUT_X,
  CURTAIN_U,
  CURTAIN_X,
  CURTAIN_HALF,
} from "../world/items";
import {
  opennessAt,
  segmentAt,
  trackScalar,
  TRACK_LENGTH,
  wrap,
} from "../world/track";
import { AttractPilot, type PilotControl } from "./attract";
import type { Feel } from "./feel";
import { paceCurve, ROSTER } from "./rivals";

import { COMBO_WINDOW, comboMult, DASH_TIME, MAX_DROPS, PU, rollPowerUp, SCORE, SHIELD_TIME, SWARM_TIME, TELEGRAPH, type Drop, type PowerUp } from './powerups';

export const RIVALS = 5;
export type RacePhase = "countdown" | "racing" | "finished";
export type RaceEventType =
  | "count"
  | "go"
  | "pollen"
  | "ring"
  | "hit"
  | "shortcut"
  | "finish"
  | "pass"
  | "passed"
  | "close"
  | "boost"
  | "draft"
  | "sling"
  | "bump"
  | "warn"
  | "unwind"
  | "flowFull"
  | "surge"
  | "surgeEnd"
  | "phase"
  // Run 4: power-ups, tricks, combos
  | "box"
  | "item"
  | "rivalItem"
  | "rivalUse"
  | "zap"
  | "block"
  | "trick"
  | "strip"
  | "combo"
  | "queen"
  | "spin";
export interface RaceEvent {
  type: RaceEventType;
  /** count: number shown; pollen: chain length; hit: item kind; finish: place;
   *  draft/sling/bump: rival index; warn: side (-1/1); unwind: Flow lost (%);
   *  box/item: power-up; rivalItem/rivalUse: rival * 8 + power-up; zap: victim (-1 Zip);
   *  block: who (-1 Zip); trick: 1 clean, 0 crashed; combo: new multiplier; queen: target */
  a: number;
}

const COUNT_FROM = 3;
/** the countdown starts this long before "3": time for the rival intro cards */
export const INTRO = 1.4;
export const SURGE_TIME = 6;
/** repeat races: 0.6 s for the nemesis card, then 3-2-1 at 0.7 s a beat (2.7 s to GO) */
export const QUICK_INTRO = 0.6;
export const QUICK_BEAT = 0.7;
/** a deterministic 0..1 per (rival, item): each rival sees each item its own way */
const hash = (a: number, b: number): number => {
  const x = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453;
  return x - Math.floor(x);
};
const smooth = (t: number): number =>
  t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t);

/** collision radius of each hazard kind (m, centre to Zip's centre) */
const HIT_R: Record<number, number> = {
  [ITEM.drip]: 0.6,
  [ITEM.geyser]: 0.85,
  [ITEM.waspDive]: 0.8,
  [ITEM.chunk]: 0.85,
  [ITEM.knock]: 0.9,
};

/**
 * Race day hooks (the career): stats, strategy, abilities and coach calls shape the race through
 * these. All optional; a race without a setup is the classic race, bit for bit.
 */
export interface RaceSetup {
  /** race length in metres (default: the whole track) */
  length?: number;
  /** each rival's base pace (replaces the roster's) */
  rivalSkill?: number[];
  /** Zip's pace multiplier now (stamina, mood, abilities, coach calls) */
  zipPace?: (r: Race, prog: number) => number;
  /** a rival's pace multiplier now */
  rivalPace?: (r: Race, i: number, prog: number) => number;
  /** slipstream lift multiplier for Zip */
  draftMul?: number;
  /** Surge length multiplier */
  surgeMul?: number;
  /** hits Zip shrugs off */
  shield?: number;
  /** runs after every step (ability triggers, coach effects) */
  onStep?: (r: Race) => void;
}

export class Race {
  setup: RaceSetup | null = null;
  /** hits shrugged off by a setup shield (Iron Wings) */
  shrugs = 0;
  readonly pilot: AttractPilot;
  readonly ctl: PilotControl;
  phase: RacePhase = "countdown";
  /** seconds since GO (race clock); negative during the countdown */
  t = -COUNT_FROM - INTRO;
  /** seconds per countdown number (1 on a session's first race, quicker on repeats) */
  beat = 1;
  /** seconds of intro cards before the countdown (cut short by skipIntro) */
  intro = INTRO;
  readonly start: number;
  readonly finishS: number;
  /** 0 there, 1 collected, 2 hit */
  readonly taken = new Uint8Array(ITEMS.length);
  private next = 0;
  meter = 0.35;
  pollen = 0;
  chain = 0;
  private chainT = 0;
  ringT = 0;
  /** rings flown through and the longest pollen chain (training grades) */
  rings = 0;
  chainBest = 0;
  /** seconds since the last hit (for HUD/shake) */
  hitT = 9;
  place = RIVALS + 1;
  finishTime = 0;
  shortcuts = 0;
  closes = 0;
  hits = 0;
  bumps = 0;
  drafts = 0;
  slings = 0;
  surges = 0;
  /** positions gained (pass events) */
  overtakes = 0;
  /** seconds spent in a rival's slipstream */
  draftTime = 0;
  /** Flow 0..1: chains, near misses, drafting and clean forks build it; hits drain it */
  flow = 0;
  /** seconds of Honey Surge left */
  surgeT = 0;
  /** slipstream 0..1 and the rival being drafted (-1 none) */
  draft = 0;
  draftOf = -1;
  private draftDz = 99;
  slingT = 0;
  private slingAmt = 0;
  readonly rivalS = new Float64Array(RIVALS);
  readonly rivalPrev = new Float64Array(RIVALS);
  /** rival cross-section positions (m), now and at the previous step */
  readonly rivalX = new Float64Array(RIVALS);
  readonly rivalY = new Float64Array(RIVALS);
  readonly rivalPX = new Float64Array(RIVALS);
  readonly rivalPY = new Float64Array(RIVALS);
  readonly rivalSpeed = new Float64Array(RIVALS);
  private readonly rivalSkill = new Float64Array(RIVALS);
  private readonly rivalBoost = new Float64Array(RIVALS);
  readonly rivalFinish = new Float64Array(RIVALS);
  private readonly rivalNext = new Int32Array(RIVALS);
  private readonly rivalSlow = new Float64Array(RIVALS);
  private readonly rivalWobT = new Float64Array(RIVALS);
  private readonly rivalWobX = new Float64Array(RIVALS);
  private readonly rivalWobY = new Float64Array(RIVALS);
  private readonly rivalBumpT = new Float64Array(RIVALS);
  /** hazards each rival has hit and shortcuts taken (tests, playtest log) */
  readonly rivalHits = new Int32Array(RIVALS);
  readonly rivalCuts = new Int32Array(RIVALS);
  private readonly warned = new Set<number>();
  private readonly tgt: XY = { x: 0, y: 0 };
  readonly events: RaceEvent[] = [];
  /** input, set by the scene: drag accumulated since last tick (CSS px), keys -1..1, boost held */
  // --- Run 4: power-ups, tricks, combo --------------------------------------------------------
  /** Zip's item slot */
  item: PowerUp = PU.none;
  /** input: fire the held item this tick */
  useItem = false;
  /** input: a fast swipe asks for a barrel roll (-1 left, 1 right) */
  rollReq = 0;
  /** barrel roll: time into it (s), direction; landing it clean pays a burst */
  rollT = 9;
  rollDir = 0;
  private rollCool = 0;
  private rollHit = false;
  /** time since Zip was knocked into a spin (render: BONK) */
  spinT = 9;
  dashT = 0;
  shieldT = 0;
  swarmT = 0;
  private readonly dashHit = new Uint8Array(RIVALS);
  combo = 0;
  comboT = 0;
  score = 0;
  comboBest = 0;
  tricks = 0;
  zaps = 0;
  itemsUsed = 0;
  boxes = 0;
  /** Zip's place changed (passes + being passed) */
  posChanges = 0;
  /** wall-ride strips ridden */
  stripRides = 0;
  private stripT = 0;
  /** dropped clouds and traps, live */
  readonly drops: Drop[] = [];
  readonly rivalItem = new Int32Array(RIVALS);
  /** >0: the rival is showing its item (telegraph), counting down to use */
  readonly rivalTele = new Float64Array(RIVALS);
  readonly rivalDash = new Float64Array(RIVALS);
  readonly rivalShield = new Float64Array(RIVALS);
  readonly rivalSwarm = new Float64Array(RIVALS);
  /** seconds a rival has been spinning after a hit (render) */
  readonly rivalSpin = new Float64Array(RIVALS).fill(9);
  private readonly rivalDashHit = new Uint8Array(RIVALS * (RIVALS + 1));
  /** Queen's Call: time since the beam, and who it hit (-1 Zip) */
  queenT = 9;
  queenOn = 0;
  dragX = 0;
  dragY = 0;
  keyX = 0;
  keyY = 0;
  boostHeld = false;
  private offX = 0;
  private offY = 0;
  private readonly rng: Rng;
  private readonly fl: XY = { x: 0, y: 0 };

  constructor(
    seed: number,
    readonly feel: Feel,
    start = 0,
    /** a repeat race this session: a short intro and a quick countdown (under 3 s in all) */
    quick = false,
    setup?: RaceSetup,
  ) {
    if (quick) {
      this.beat = QUICK_BEAT;
      this.intro = QUICK_INTRO;
    }
    this.t = -COUNT_FROM * this.beat - this.intro;
    this.start = start;
    this.finishS = start + TRACK_LENGTH;
    if (setup?.length) this.finishS = start + setup.length;
    this.setup = setup ?? null;
    this.rng = new Rng(seed ^ 0x5eed);
    this.pilot = new AttractPilot(seed, {
      cruise: feel.cruise,
      boostSpeed: feel.boost,
      start,
    });
    this.ctl = {
      theta: -Math.PI / 2,
      rho: 0.55,
      offX: 0,
      offY: 0,
      boosting: false,
      speedMul: 1,
      wTube: feel.springTube,
      wOpen: feel.springOpen,
      cruise: feel.cruise,
      boostSpeed: feel.boost,
    };
    this.pilot.control = this.ctl;
    this.pilot.pace = 0;
    this.pilot.cur.speed = 0;
    // the grid: Zip starts last, the rivals strung out ahead
    for (let i = 0; i < RIVALS; i++) {
      this.rivalS[i] = start + 3 + i * 2.2;
      this.rivalPrev[i] = this.rivalS[i]!;
      this.rivalSkill[i] = (setup?.rivalSkill?.[i] ?? ROSTER[i]!.pace) * (0.98 + this.rng.float() * 0.04);
      this.rivalSpeed[i] = 0;
      this.rivalFinish[i] = 0;
      this.rivalSlow[i] = 1;
      this.rivalNext[i] = firstAfter(this.rivalS[i]!);
      this.lane(i, this.rivalS[i]!, this.tgt);
      this.rivalX[i] = this.rivalPX[i] = this.tgt.x;
      this.rivalY[i] = this.rivalPY[i] = this.tgt.y;
    }
    this.next = firstAfter(start + ZIP_AHEAD);
  }

  /** Zip's track distance (unwrapped, from the race start). */
  get zipS(): number {
    return this.pilot.cur.s + ZIP_AHEAD;
  }

  /** Tap during the intro cards: jump straight to the countdown. */
  skipIntro(): boolean {
    const countStart = -COUNT_FROM * this.beat;
    if (this.phase !== "countdown" || this.t >= countStart - 0.05) return false;
    this.t = countStart - 0.01;
    return true;
  }

  /** Seconds into the intro (0 at the start of a race, `intro` when the countdown begins). */
  get introT(): number {
    return this.t + COUNT_FROM * this.beat + this.intro;
  }

  step(): void {
    const dt = SIM_DT;
    const f = this.feel;
    const c = this.pilot.cur;
    this.ctl.wTube = f.springTube;
    this.ctl.wOpen = f.springOpen;
    // slipstream and slingshot lift the top speed; the surge pins it past boost
    const su = this.setup;
    const lift =
      1 +
      0.1 * this.draft * (su?.draftMul ?? 1) +
      0.16 * this.slingAmt * Math.min(1, this.slingT / 0.6);
    // a Stinger Dash or the Swarm carries Zip well past boost
    const carry = this.dashT > 0 ? 1.32 : this.swarmT > 0 ? 1.28 : 1;
    const zp = su?.zipPace && this.phase === "racing" ? su.zipPace(this, this.progress) : 1;
    this.ctl.cruise = f.cruise * lift * carry * zp;
    this.ctl.boostSpeed = f.boost * (this.surgeT > 0 ? 1.15 : lift) * carry * zp;
    for (let i = 0; i < RIVALS; i++) {
      this.rivalPrev[i] = this.rivalS[i]!;
      this.rivalPX[i] = this.rivalX[i]!;
      this.rivalPY[i] = this.rivalY[i]!;
    }
    const prevT = this.t;
    this.t += dt;

    if (this.phase === "countdown") {
      const n0 = Math.ceil(-prevT / this.beat);
      const n1 = Math.ceil(-this.t / this.beat);
      if (n1 !== n0 && n1 >= 1 && n1 <= COUNT_FROM)
        this.events.push({ type: "count", a: n1 });
      if (this.t >= 0) {
        this.phase = "racing";
        this.t = 0;
        this.pilot.pace = 1;
        this.events.push({ type: "go", a: 0 });
      }
      this.steer(dt);
      this.ctl.boosting = false;
      this.pilot.step();
      c.speed = 0;
      for (let i = 0; i < RIVALS; i++) this.aim(i, dt);
      return;
    }

    if (this.phase === "racing") {
      this.steer(dt);
      // boost: hold to burn the meter; rings give a free burst; a trickle refills it
      this.ringT = Math.max(0, this.ringT - dt);
      // full Flow + boost: HONEY SURGE
      if (this.surgeT <= 0 && this.flow >= 1 && this.boostHeld) {
        this.surgeT = SURGE_TIME * (su?.surgeMul ?? 1);
        this.surges++;
        this.draft = 0;
        this.events.push({ type: "surge", a: 0 });
      }
      const surging = this.surgeT > 0;
      const burn = !surging && this.boostHeld && this.meter > 0.01;
      if (burn) this.meter = Math.max(0, this.meter - f.boostDrain * dt);
      this.meter = Math.min(1, this.meter + 0.025 * dt);
      const was = this.ctl.boosting;
      this.ctl.boosting = burn || this.ringT > 0 || surging || this.dashT > 0 || this.swarmT > 0;
      if (this.ctl.boosting && !was && !surging)
        this.events.push({ type: "boost", a: 0 });
      if (surging) {
        this.surgeT -= dt;
        this.flow = Math.max(0, this.surgeT / (SURGE_TIME * (su?.surgeMul ?? 1)));
        if (this.surgeT <= 0) {
          this.surgeT = 0;
          this.flow = 0;
          this.events.push({ type: "surgeEnd", a: 0 });
        }
      } else if (this.flow < 1) this.flow = Math.max(0, this.flow - 0.015 * dt); // Flow ebbs when nothing feeds it; full Flow waits for you
      this.slingT = Math.max(0, this.slingT - dt);
      if (this.slingT <= 0) this.slingAmt = 0;
      this.powerUps(dt);
    } else {
      // after the line: coast on, hands off
      this.ctl.boosting = false;
      this.offX *= 0.97;
      this.offY *= 0.97;
      this.ctl.offX = this.offX;
      this.ctl.offY = this.offY;
    }
    this.ctl.speedMul = Math.min(
      1,
      this.ctl.speedMul + ((1 - f.hitSlow) / Math.max(0.1, f.hitRecover)) * dt,
    );
    this.hitT += dt;
    this.spinT += dt;
    this.queenT += dt;
    for (let i = 0; i < RIVALS; i++) this.rivalSpin[i] = this.rivalSpin[i]! + dt;
    this.chainT += dt;
    if (this.chainT > 1.5) this.chain = 0;

    const s0 = c.s;
    this.pilot.step();
    if (this.phase === "racing") this.collide(s0 + ZIP_AHEAD, c.s + ZIP_AHEAD);
    this.rivals(dt);
    if (this.phase === "racing") {
      this.slipstream(dt);
      this.contact();
      this.warnings();
    }

    if (this.phase === "racing") {
      let ahead = 0;
      for (let i = 0; i < RIVALS; i++) if (this.rivalS[i]! > this.zipS) ahead++;
      const place = ahead + 1;
      if (place < this.place) {
        if (this.t > 0.5) {
          this.overtakes += this.place - place;
          this.posChanges++;
          this.addCombo(SCORE.pass * (this.place - place));
        }
        this.events.push({ type: "pass", a: place });
      }
      else if (place > this.place) {
        if (this.t > 0.5) this.posChanges++;
        this.events.push({ type: "passed", a: place });
      }
      this.place = place;
      if (this.zipS >= this.finishS) {
        this.phase = "finished";
        this.finishTime = this.t;
        this.events.push({ type: "finish", a: this.place });
      }
    }
    su?.onStep?.(this);
  }

  /** Zip's progress through the race, 0..1 */
  get progress(): number {
    return Math.max(0, Math.min(1, (this.zipS - this.start) / (this.finishS - this.start)));
  }

  /** Relative drag: tube orbit + wall distance, or offset from the racing line in open spaces. */
  private steer(dt: number): void {
    const f = this.feel;
    const c = this.pilot.cur;
    const open = c.open;
    const dx = this.dragX + this.keyX * 260 * dt;
    const dy = this.dragY + this.keyY * 260 * dt;
    this.dragX = 0;
    this.dragY = 0;
    // tube: drag right moves Zip right (theta up from the bottom), drag up pulls him to the centre
    if (open < 0.5) {
      this.ctl.theta += dx * f.steerTube * (1 - open);
      this.ctl.rho = Math.max(
        0.12,
        Math.min(0.78, this.ctl.rho + dy * f.steerRho * (1 - open)),
      );
      this.offX = 0;
      this.offY = 0;
    } else {
      // the tube target follows the bee so leaving the space hands over without a snap
      this.ctl.theta = c.theta;
      this.ctl.rho = c.rho;
    }
    const seg = segmentAt(c.s + c.speed * 0.3);
    const u = wrap(c.s + c.speed * 0.3) - seg.start;
    if (seg.open) {
      this.offX += dx * f.steerOpen * open;
      this.offY -= dy * f.steerOpen * open;
      // near a fork's end the shortcut side opens up; elsewhere the offsets close on the mouth
      let maxX = 3.4;
      const end = smooth((seg.len - u) / 16);
      if (seg.fork) {
        const side = shortcutSide(seg);
        spaceLine(seg, u, this.fl);
        const e = lineEase(seg, u);
        const lineX = this.fl.x * e;
        const reach = smooth((u - (seg.len - 42)) / 22);
        maxX = 3.4 + reach * 2;
        if (Math.sign(this.offX) === side) {
          const want = side * SHORTCUT_X - lineX;
          if (Math.abs(this.offX) > Math.abs(want)) this.offX = want;
        } else this.offX *= end;
      } else this.offX *= end;
      this.offY *= end;
      this.offX = Math.max(-maxX, Math.min(maxX, this.offX));
      // the honey curtain is scenery to skim past, not a wall of yellow: a soft edge beside it
      if (seg.kind === "chamber" && u > CURTAIN_U - 10 && u < CURTAIN_U + 4)
        this.offX = Math.min(this.offX, CURTAIN_X - CURTAIN_HALF - 0.7);
      this.offY = Math.max(-1.6, Math.min(2.2, this.offY));
    }
    this.ctl.offX = this.offX;
    this.ctl.offY = this.offY;
  }

  private collide(z0: number, z1: number): void {
    const c = this.pilot.cur;
    const lap = this.start - wrap(this.start);
    while (this.next < ITEMS.length) {
      const it = ITEMS[this.next]!;
      const s = it.s + lap;
      if (s > z1) break;
      this.next++;
      if (s < z0 - 0.01 || this.taken[it.id]) continue;
      const d = Math.hypot(c.x - it.x, c.y - it.y);
      switch (it.kind) {
        case ITEM.pollen:
          if (d < 0.55) {
            this.taken[it.id] = 1;
            this.pollen++;
            this.chain++;
            if (this.chain > this.chainBest) this.chainBest = this.chain;
            this.chainT = 0;
            this.meter = Math.min(1, this.meter + this.feel.pollenFill);
            this.addFlow(0.011 + Math.min(0.01, this.chain * 0.001));
            this.addCombo(SCORE.pollen);
            this.events.push({ type: "pollen", a: this.chain });
          }
          break;
        case ITEM.ring:
          if (d < it.r * 1.15 + 0.15) {
            this.taken[it.id] = 1;
            this.rings++;
            this.ringT = 1.3;
            this.meter = Math.min(1, this.meter + 0.15);
            this.addFlow(0.04);
            this.addCombo(SCORE.ring);
            this.events.push({ type: "ring", a: 0 });
          }
          break;
        case ITEM.shortcut:
          if (Math.abs(c.x - it.x) < 1.5 && Math.abs(c.y - it.y) < 1.6) {
            this.shortcuts++;
            this.addFlow(0.12);
            this.addCombo(SCORE.shortcut);
            this.events.push({ type: "shortcut", a: 0 });
            c.s += SHORTCUT_GAIN;
            this.pilot.prev.s += SHORTCUT_GAIN;
            this.next = firstAfter(c.s + ZIP_AHEAD);
            return;
          }
          break;
        case ITEM.box:
          if (d < it.r + 0.35) {
            this.taken[it.id] = 1;
            this.boxes++;
            this.addCombo(SCORE.box);
            if (this.item === PU.none) {
              this.item = rollPowerUp(this.place, this.rng);
              this.events.push({ type: "box", a: this.item });
            } else this.events.push({ type: "box", a: 0 });
          }
          break;
        case ITEM.strip:
          // riding the wall: out near the wall, on the strip's side
          if (c.open < 0.5 && c.rho > 0.66 && Math.abs(angleDiff(c.theta, it.a)) < 0.45) {
            if (this.stripT <= 0) {
              this.stripRides++;
              this.addCombo(SCORE.strip);
              this.events.push({ type: "strip", a: 0 });
            }
            this.stripT = 0.5;
            this.ringT = Math.max(this.ringT, 0.7);
            this.meter = Math.min(1, this.meter + 0.03);
            this.addFlow(0.012);
          }
          break;
        default: {
          const hr = HIT_R[it.kind] ?? 0.6;
          if ((this.surgeT > 0 || this.swarmT > 0) && d < hr + 0.7) {
            // surging: hazards are sparkle you phase straight through
            this.taken[it.id] = 3;
            this.events.push({ type: "phase", a: it.kind });
            break;
          }
          if (d >= hr && d < hr + 0.7) {
            // a near miss: the thrill of a dodge, and playing close to danger fills boost fast
            this.closes++;
            this.addFlow(0.07);
            this.meter = Math.min(1, this.meter + 0.12);
            this.addCombo(SCORE.close);
            this.events.push({ type: "close", a: it.kind });
            break;
          }
          if (d < hr) {
            this.taken[it.id] = 2;
            this.zipHit(it.kind);
          }
          break;
        }
      }
    }
  }

  private addFlow(v: number): void {
    if (this.surgeT > 0) return;
    const was = this.flow;
    this.flow = Math.min(1, this.flow + v);
    if (was < 1 && this.flow >= 1) this.events.push({ type: "flowFull", a: 0 });
  }

  /** Rival i's own racing lane at track distance s (no items, no tricks). */
  private lane(i: number, s: number, out: XY): XY {
    const w = opennessAt(s);
    const rs = trackScalar(s, "radius");
    const t = this.t;
    // tube: each rival favours its own sector of the lower tube, drifting slowly
    const a =
      -Math.PI / 2 + (i - 2) * 0.62 + 0.38 * Math.sin(t * 0.45 + i * 2.1);
    const rho = 0.5 + 0.08 * Math.sin(t * 0.6 + i);
    const tx = Math.cos(a) * rho * APOTHEM * rs;
    const ty = Math.sin(a) * rho * APOTHEM * rs;
    flightLine(s + 4, this.fl);
    const ox = this.fl.x + (i - 2) * 1.1 + 0.7 * Math.sin(t * 0.5 + i * 3.1);
    const oy = this.fl.y + 0.4 * Math.sin(t * 0.4 + i * 2.3);
    out.x = tx + (ox - tx) * w;
    out.y = ty + (oy - ty) * w;
    return out;
  }

  /** Where rival i wants to be: its lane, bent toward pollen and forks, away from hazards. */
  private aim(i: number, dt: number): void {
    const R = ROSTER[i]!;
    const s = this.rivalS[i]!;
    const tg = this.lane(i, s, this.tgt);
    const lap = this.start - wrap(this.start);
    const x = this.rivalX[i]!;
    const y = this.rivalY[i]!;
    let goodie = false;
    let pull = 0;
    for (let k = this.rivalNext[i]!; k < ITEMS.length; k++) {
      const it = ITEMS[k]!;
      const ds = it.s + lap - s;
      if (ds > 40) break;
      if (ds < 0.2) continue;
      const h = hash(i + 1, it.id);
      if (it.kind === ITEM.shortcut) {
        // forks: risk-takers line up for the hole well ahead
        if (h < R.risk) {
          tg.x = it.x;
          tg.y = it.y;
          pull = 1;
          goodie = true;
        }
        break;
      }
      if (ds > 16) continue;
      if (it.kind === ITEM.pollen || it.kind === ITEM.ring) {
        if (!goodie && h < R.greedy) {
          tg.x += (it.x - tg.x) * 0.85;
          tg.y += (it.y - tg.y) * 0.85;
          goodie = true;
        }
        continue;
      }
      if (it.kind === ITEM.knock) continue;
      // a hazard: if it would catch us and we noticed it, step around it
      const hr = HIT_R[it.kind] ?? 0.6;
      const px = x + (tg.x - x) * 0.5;
      const py = y + (tg.y - y) * 0.5;
      const d = Math.hypot(px - it.x, py - it.y);
      if (Math.min(d, Math.hypot(tg.x - it.x, tg.y - it.y)) < hr + 0.6 && h < R.dodge && !R.unstoppable) {
        const nx = d > 1e-3 ? (px - it.x) / d : i % 2 ? 1 : -1;
        const ny = d > 1e-3 ? (py - it.y) / d : 0;
        tg.x = it.x + nx * (hr + 1);
        tg.y = it.y + ny * (hr + 1);
        pull = Math.max(pull, 0.6);
        break;
      }
    }
    // VEX: when Zip is close behind, cut across into his line
    const dzZip = this.zipS - s;
    if (R.blocks && this.phase === "racing" && dzZip < -1.2 && dzZip > -9) {
      const c = this.pilot.cur;
      tg.x += (c.x - tg.x) * 0.75;
      tg.y += (c.y - tg.y) * 0.75;
    }
    // give Zip room: near him, steer the line away from his (TANK barely bothers; VEX's
    // block above still cuts in, but stops short of contact)
    {
      const c = this.pilot.cur;
      const dzz = this.zipS - s;
      if (this.phase === "racing" && dzz > -3 && dzz < 4) {
        const ax = tg.x - c.x;
        const ay = tg.y - c.y;
        const d = Math.hypot(ax, ay);
        const room = 1.7;
        if (d < room) {
          const k2 = (R.unstoppable ? 0.35 : 1.4) * (room - d);
          const ux = d > 1e-3 ? ax / d : i % 2 ? 1 : -1;
          const uy = d > 1e-3 ? ay / d : 0;
          tg.x += ux * k2;
          tg.y += uy * k2;
        }
      }
    }
    // a human mistake: a moment of a bad line
    if (this.rivalWobT[i]! > 0) {
      this.rivalWobT[i] = this.rivalWobT[i]! - dt;
      tg.x += this.rivalWobX[i]!;
      tg.y += this.rivalWobY[i]!;
    } else if (this.phase === "racing" && this.rng.float() < R.mistake * dt) {
      this.rivalWobT[i] = 0.5 + this.rng.float() * 0.5;
      this.rivalWobX[i] = (this.rng.float() - 0.5) * 2.4;
      this.rivalWobY[i] = (this.rng.float() - 0.5) * 1.2;
    }
    const k = 1 - Math.exp(-dt * (R.line + pull * 4));
    let nx = x + (tg.x - x) * k;
    let ny = y + (tg.y - y) * k;
    // GLITCH: now and then a jittery sideways blink
    if (
      R.name === "GLITCH" &&
      this.phase === "racing" &&
      this.rng.float() < dt * 0.4
    ) {
      nx += (this.rng.float() - 0.5) * 1.4;
      ny += (this.rng.float() - 0.5) * 0.6;
    }
    // stay inside the tube
    const w = opennessAt(s);
    if (w < 0.5) {
      const lim = 0.78 * APOTHEM * trackScalar(s, "radius");
      const r = Math.hypot(nx, ny);
      if (r > lim) {
        nx *= lim / r;
        ny *= lim / r;
      }
    }
    this.rivalX[i] = nx;
    this.rivalY[i] = ny;
  }

  /** Personality-driven rivals with a mild, invisible rubber band. */
  private rivals(dt: number): void {
    const f = this.feel;
    const me = this.zipS;
    if (this.phase === "countdown") return;
    const lap = this.start - wrap(this.start);
    for (let i = 0; i < RIVALS; i++) {
      const R = ROSTER[i]!;
      this.aim(i, dt);
      const rel = this.rivalS[i]! - me;
      let band = 1;
      // a mild band (at most 4% either way, only when far off) so the pack still strings out
      if (rel > 30) band = 1 - Math.min(0.04, (rel - 30) * 0.002);
      else if (rel < -24) band = 1 + Math.min(0.04, (-24 - rel) * 0.002);
      const prog = (this.rivalS[i]! - this.start) / (this.finishS - this.start);
      band *= paceCurve(i, prog, Math.max(0, this.t));
      if (this.setup?.rivalPace) band *= this.setup.rivalPace(this, i, prog);
      if (this.rivalBoost[i]! > 0)
        this.rivalBoost[i] = this.rivalBoost[i]! - dt;
      else if (this.rng.float() < dt * R.boostRate)
        this.rivalBoost[i] = R.boostLen * (0.7 + this.rng.float() * 0.6);
      const boosting = this.rivalBoost[i]! > 0;
      const seg = segmentAt(this.rivalS[i]!);
      this.rivalSlow[i] = Math.min(1, this.rivalSlow[i]! + dt / 1.6);
      const wob = this.rivalWobT[i]! > 0 ? 0.93 : 1;
      const carried = this.rivalDash[i]! > 0 ? 1.3 : this.rivalSwarm[i]! > 0 ? 1.26 : 1;
      const target =
        carried *
        (boosting || seg.kind === "drop" ? f.boost * 0.96 : f.cruise) *
        this.rivalSkill[i]! *
        band *
        this.rivalSlow[i]! *
        wob;
      // TANK takes ages to wind up; GLITCH snaps to speed
      const tau = this.t < 6 ? R.accel : Math.min(R.accel, 0.6);
      this.rivalSpeed[i] =
        this.rivalSpeed[i]! +
        (target - this.rivalSpeed[i]!) * (1 - Math.exp(-dt / tau));
      if (this.rivalFinish[i]! > 0) this.rivalSpeed[i] = f.cruise * 0.9;
      this.rivalBumpT[i] = Math.max(0, this.rivalBumpT[i]! - dt);
      const s0 = this.rivalS[i]!;
      const s1 = s0 + this.rivalSpeed[i]! * dt;
      this.rivalS[i] = s1;
      // what the rival flew through
      let k = this.rivalNext[i]!;
      while (k < ITEMS.length) {
        const it = ITEMS[k]!;
        const sx = it.s + lap;
        if (sx > s1) break;
        k++;
        if (sx < s0 - 0.01) continue;
        const x = this.rivalX[i]!;
        const y = this.rivalY[i]!;
        if (it.kind === ITEM.shortcut) {
          if (Math.abs(x - it.x) < 1.5 && Math.abs(y - it.y) < 1.6) {
            this.rivalS[i] = s1 + SHORTCUT_GAIN;
            this.rivalPrev[i] = this.rivalPrev[i]! + SHORTCUT_GAIN;
            this.rivalCuts[i] = this.rivalCuts[i]! + 1;
            k = firstAfter(this.rivalS[i]!);
            break;
          }
          continue;
        }
        if (it.kind === ITEM.box) {
          // rivals pick up boxes on their line about half the time
          if (this.rivalItem[i] === PU.none && this.rivalFinish[i] === 0 && Math.hypot(x - it.x, y - it.y) < 1.3 && this.rng.float() < 0.75) {
            this.rivalItem[i] = rollPowerUp(this.placeOf(i), this.rng);
            this.rivalTele[i] = 0;
          }
          continue;
        }
        if (
          it.kind === ITEM.pollen ||
          it.kind === ITEM.ring ||
          it.kind === ITEM.knock ||
          it.kind === ITEM.strip
        )
          continue;
        if (this.rivalSwarm[i]! > 0) continue;
        const hr = HIT_R[it.kind] ?? 0.6;
        if (Math.hypot(x - it.x, y - it.y) < hr) {
          this.rivalHits[i] = this.rivalHits[i]! + 1;
          // TANK ploughs straight through
          this.rivalSlow[i] = R.unstoppable ? 0.94 : 0.6;
        }
      }
      this.rivalNext[i] = k;
      if (!this.rivalFinish[i] && this.rivalS[i]! >= this.finishS)
        this.rivalFinish[i] = this.t;
    }
  }

  /** Slipstream: tuck in behind a rival to draft, then pull out (or pass) to slingshot. */
  private slipstream(dt: number): void {
    const c = this.pilot.cur;
    const me = this.zipS;
    let best = -1;
    let bestDz = 99;
    for (let i = 0; i < RIVALS; i++) {
      const dz = this.rivalS[i]! - me;
      if (dz < 0.8 || dz > 9) continue;
      const lat = Math.hypot(this.rivalX[i]! - c.x, this.rivalY[i]! - c.y);
      if (lat < 0.9 + dz * 0.05 && dz < bestDz) {
        best = i;
        bestDz = dz;
      }
    }
    // off the grid everyone is in someone's wake: drafting counts once the field strings out
    if (best >= 0 && this.surgeT <= 0 && this.t > 2) {
      if (this.draftOf !== best) {
        this.draftOf = best;
        if (this.draft < 0.05) {
          this.drafts++;
          this.events.push({ type: "draft", a: best });
        }
      }
      this.draftDz = bestDz;
      if (this.phase === "racing") this.draftTime += dt;
      this.draft = Math.min(1, this.draft + dt / 1.1);
      this.addFlow(0.04 * dt);
      return;
    }
    // leaving a good draft beside or past the rival (not dropping back) is the slingshot
    if (
      this.draftOf >= 0 &&
      this.draft > 0.45 &&
      this.draftDz < 6 &&
      this.surgeT <= 0
    ) {
      this.slingT = 1.3;
      this.slingAmt = this.draft;
      this.slings++;
      this.addFlow(0.06);
      this.events.push({ type: "sling", a: this.draftOf });
      this.draft = 0;
    }
    this.draftOf = -1;
    this.draft = Math.max(0, this.draft - dt * 2.5);
  }

  /** Bumping a rival: you both get shoved; behind, you lose a little; TANK barely notices. */
  private contact(): void {
    const c = this.pilot.cur;
    const me = this.zipS;
    for (let i = 0; i < RIVALS; i++) {
      if (this.rivalBumpT[i]! > 0) continue;
      const dz = this.rivalS[i]! - me;
      if (Math.abs(dz) > 0.75) continue;
      const dx = c.x - this.rivalX[i]!;
      const dy = c.y - this.rivalY[i]!;
      const d = Math.hypot(dx, dy);
      if (d > 0.55) continue;
      const R = ROSTER[i]!;
      const nx = d > 1e-3 ? dx / d : 1;
      const ny = d > 1e-3 ? dy / d : 0;
      const surging = this.surgeT > 0;
      const me2 = surging ? 0.15 : R.unstoppable ? 1.1 : 0.6;
      this.shove(nx * me2, ny * me2);
      const them = surging ? 1.2 : R.unstoppable ? 0.05 : 0.45;
      this.rivalX[i] = this.rivalX[i]! - nx * them;
      this.rivalY[i] = this.rivalY[i]! - ny * them;
      if (surging) this.rivalSlow[i] = 0.55;
      else if (dz > 0)
        // a bump costs a little, not the race (Run 3: was 0.9, and 0.78 off TANK)
        this.ctl.speedMul = Math.min(
          this.ctl.speedMul,
          R.unstoppable ? 0.88 : 0.95,
        );
      else this.rivalSlow[i] = Math.min(this.rivalSlow[i]!, 0.9);
      this.rivalBumpT[i] = 2.5;
      this.bumps++;
      this.events.push({ type: "bump", a: i });
    }
  }

  /** Push Zip sideways by (dx, dy) metres through his steering targets. */
  private shove(dx: number, dy: number): void {
    const c = this.pilot.cur;
    if (c.open >= 0.5) {
      this.offX += dx;
      this.offY += dy;
      this.ctl.offX = this.offX;
      this.ctl.offY = this.offY;
    } else {
      const r = Math.max(0.2, c.rho * APOTHEM);
      // the tangential part turns Zip around the tube
      this.ctl.theta += (-Math.sin(c.theta) * dx + Math.cos(c.theta) * dy) / r;
    }
  }

  /** The buzz before a wasp dives: one warning per wasp, from its side. */
  private warnings(): void {
    const c = this.pilot.cur;
    const me = this.zipS;
    const lap = this.start - wrap(this.start);
    for (let k = this.next; k < ITEMS.length; k++) {
      const it = ITEMS[k]!;
      const ds = it.s + lap - me;
      if (ds > 26) break;
      if (it.kind !== ITEM.waspDive || ds < 6 || this.warned.has(it.id))
        continue;
      this.warned.add(it.id);
      this.events.push({ type: "warn", a: it.x >= c.x ? 1 : -1 });
    }
  }

  // --- Run 4: power-ups, tricks, combo ----------------------------------------------------------

  /** A combo action: the chain grows, points land times the multiplier. A hit breaks it. */
  private addCombo(points: number): void {
    if (this.phase !== "racing") return;
    const before = comboMult(this.combo);
    this.combo++;
    this.comboT = 0;
    this.comboBest = Math.max(this.comboBest, this.combo);
    const m = comboMult(this.combo);
    this.score += points * m;
    if (m > before) this.events.push({ type: "combo", a: m });
  }

  /** Zip is hit (a hazard, a dropped trap or cloud, a rival's dash, the Queen's beam). */
  private zipHit(kind: number, hard = 1): void {
    if (this.surgeT > 0 || this.swarmT > 0) {
      this.events.push({ type: "phase", a: kind });
      return;
    }
    if (this.shieldT > 0) {
      this.shieldT = 0;
      this.addCombo(SCORE.block);
      this.events.push({ type: "block", a: -1 });
      return;
    }
    if (this.setup?.shield && this.shrugs < this.setup.shield) {
      this.shrugs++;
      this.events.push({ type: "block", a: -2 });
      return;
    }
    // short, clear and funny: a spin and a BONK, then back up to speed fast
    const rolling = this.rollT < 0.55;
    this.ctl.speedMul = Math.min(this.ctl.speedMul, this.feel.hitSlow * (rolling ? 0.8 : 1) * hard);
    if (rolling) this.rollHit = true;
    this.chain = 0;
    this.combo = 0;
    this.comboT = 0;
    this.hitT = 0;
    this.spinT = 0;
    this.hits++;
    this.ringT = 0;
    this.dashT = 0;
    this.events.push({ type: "hit", a: kind });
    if (this.flow > 0.05) this.events.push({ type: "unwind", a: Math.round(this.flow * 100) });
    this.flow *= 0.45;
    this.draft = 0;
  }

  /** A rival shoves Zip (rough racing in the career); `hard` near 1 is a light knock. */
  bumpZip(hard: number): void {
    this.zipHit(100 + PU.dash, hard);
  }

  /** A rival is knocked aside (a dash, a trap, a cloud, the beam). */
  knockRival(i: number, slow: number): boolean {
    if (this.rivalSwarm[i]! > 0) return false;
    if (this.rivalShield[i]! > 0) {
      this.rivalShield[i] = 0;
      this.events.push({ type: "block", a: i });
      return false;
    }
    const R = ROSTER[i]!;
    this.rivalSlow[i] = Math.min(this.rivalSlow[i]!, R.unstoppable ? Math.max(slow, 0.75) : slow);
    this.rivalSpin[i] = 0;
    this.rivalWobT[i] = Math.max(this.rivalWobT[i]!, 0.8);
    return true;
  }

  /** Rival i's place among everyone (1 = leading). */
  private placeOf(i: number): number {
    let p = 1;
    const me = this.rivalS[i]!;
    if (this.zipS > me) p++;
    for (let j = 0; j < RIVALS; j++) if (j !== i && this.rivalS[j]! > me) p++;
    return p;
  }

  private posOf(who: number): number {
    return who < 0 ? this.zipS : this.rivalS[who]!;
  }

  /** Use a power-up: who = -1 for Zip, else the rival index. */
  private fire(kind: PowerUp, who: number): void {
    const c = this.pilot.cur;
    const x = who < 0 ? c.x : this.rivalX[who]!;
    const y = who < 0 ? c.y : this.rivalY[who]!;
    const at = this.posOf(who);
    switch (kind) {
      case PU.dash:
        if (who < 0) {
          this.dashT = DASH_TIME;
          this.dashHit.fill(0);
        } else {
          this.rivalDash[who] = DASH_TIME;
          this.rivalDashHit.fill(0, who * (RIVALS + 1), (who + 1) * (RIVALS + 1));
        }
        break;
      case PU.bomb:
      case PU.trap: {
        const cloud = kind === PU.bomb;
        if (this.drops.length >= MAX_DROPS) this.drops.shift();
        this.drops.push({ kind, s: at - (cloud ? 5 : 2), x, y, r: cloud ? 2.2 : 1.0, t: cloud ? 6 : 12, owner: who, age: 0 });
        break;
      }
      case PU.shield:
        if (who < 0) this.shieldT = SHIELD_TIME;
        else this.rivalShield[who] = SHIELD_TIME;
        break;
      case PU.swarm:
        if (who < 0) this.swarmT = SWARM_TIME;
        else this.rivalSwarm[who] = SWARM_TIME;
        break;
      case PU.queen: {
        // the leader, whoever it is
        let lead = -1;
        let best = this.zipS;
        for (let j = 0; j < RIVALS; j++) if (this.rivalFinish[j] === 0 && this.rivalS[j]! > best) {
          best = this.rivalS[j]!;
          lead = j;
        }
        if (lead === who) break;
        this.queenT = 0;
        this.queenOn = lead;
        this.events.push({ type: "queen", a: lead });
        if (lead < 0) this.zipHit(100 + PU.queen, 0.85);
        else if (this.knockRival(lead, 0.45) && who < 0) {
          this.zaps++;
          this.addCombo(SCORE.zap);
        }
        break;
      }
      default:
        break;
    }
    if (who < 0) {
      this.itemsUsed++;
      this.events.push({ type: "item", a: kind });
    } else this.events.push({ type: "rivalUse", a: who * 8 + kind });
  }

  private powerUps(dt: number): void {
    const c = this.pilot.cur;
    const me = this.zipS;
    // combo window
    this.comboT += dt;
    if (this.comboT > COMBO_WINDOW) this.combo = 0;
    this.stripT = Math.max(0, this.stripT - dt);
    this.shieldT = Math.max(0, this.shieldT - dt);
    this.swarmT = Math.max(0, this.swarmT - dt);
    // Zip's item
    if (this.useItem && this.item !== PU.none) {
      const k = this.item;
      this.item = PU.none;
      this.fire(k, -1);
    }
    this.useItem = false;
    // barrel roll: a fast swipe; landing it clean pays a burst, rolling into a hazard costs more
    this.rollCool = Math.max(0, this.rollCool - dt);
    if (this.rollReq !== 0 && this.rollCool <= 0 && this.rollT >= 0.55) {
      this.rollT = 0;
      this.rollDir = this.rollReq;
      this.rollHit = false;
      this.rollCool = 1.1;
      this.events.push({ type: "spin", a: this.rollDir });
    }
    this.rollReq = 0;
    if (this.rollT < 0.55) {
      this.rollT += dt;
      if (this.rollT >= 0.55) {
        this.rollT = 1;
        if (!this.rollHit) {
          this.tricks++;
          this.meter = Math.min(1, this.meter + 0.22);
          this.ringT = Math.max(this.ringT, 0.6);
          this.addFlow(0.05);
          this.addCombo(SCORE.trick);
        }
        this.events.push({ type: "trick", a: this.rollHit ? 0 : 1 });
      }
    }
    // Zip's dash knocks rivals aside
    if (this.dashT > 0) {
      this.dashT = Math.max(0, this.dashT - dt);
      for (let i = 0; i < RIVALS; i++) {
        if (this.dashHit[i]) continue;
        const dz = this.rivalS[i]! - me;
        if (dz < -0.6 || dz > 3.2) continue;
        if (Math.hypot(this.rivalX[i]! - c.x, this.rivalY[i]! - c.y) > 1.8) continue;
        this.dashHit[i] = 1;
        if (this.knockRival(i, 0.5)) {
          this.zaps++;
          this.addCombo(SCORE.zap);
          this.events.push({ type: "zap", a: i });
        }
      }
    }
    // dropped clouds and traps
    for (let k = this.drops.length - 1; k >= 0; k--) {
      const d = this.drops[k]!;
      d.t -= dt;
      d.age += dt;
      if (d.t <= 0) {
        this.drops.splice(k, 1);
        continue;
      }
      if (d.age < 0.25) continue;
      const depth = d.kind === PU.bomb ? 1.6 : 0.6;
      if (d.owner !== -1 && Math.abs(me - d.s) < depth && Math.hypot(c.x - d.x, c.y - d.y) < d.r) {
        d.t = Math.min(d.t, 0.3);
        d.owner = -1;
        this.zipHit(100 + d.kind, d.kind === PU.trap ? 0.85 : 1);
      }
      for (let i = 0; i < RIVALS; i++) {
        if (d.owner === i || this.rivalFinish[i] !== 0) continue;
        if (Math.abs(this.rivalS[i]! - d.s) < depth && Math.hypot(this.rivalX[i]! - d.x, this.rivalY[i]! - d.y) < d.r) {
          const zipDrop = d.owner === -1;
          if (this.knockRival(i, d.kind === PU.trap ? 0.5 : 0.62)) {
            if (zipDrop) {
              this.zaps++;
              this.addCombo(SCORE.zap);
              this.events.push({ type: "zap", a: i });
            }
          }
          d.owner = i; // one victim per pass of a rival; it stays for others
        }
      }
    }
    this.rivalPowerUps(dt);
  }

  /** Rivals use what they hold, telegraphed: the item shows over them before it fires. */
  private rivalPowerUps(dt: number): void {
    const c = this.pilot.cur;
    const me = this.zipS;
    for (let i = 0; i < RIVALS; i++) {
      this.rivalShield[i] = Math.max(0, this.rivalShield[i]! - dt);
      this.rivalSwarm[i] = Math.max(0, this.rivalSwarm[i]! - dt);
      // a rival's dash knocks whoever is just ahead on its line, Zip included
      if (this.rivalDash[i]! > 0) {
        this.rivalDash[i] = Math.max(0, this.rivalDash[i]! - dt);
        const si = this.rivalS[i]!;
        const base = i * (RIVALS + 1);
        if (!this.rivalDashHit[base + RIVALS]) {
          const dz = me - si;
          if (dz > -0.6 && dz < 3 && Math.hypot(c.x - this.rivalX[i]!, c.y - this.rivalY[i]!) < 1.7) {
            this.rivalDashHit[base + RIVALS] = 1;
            this.events.push({ type: "zap", a: -1 });
            this.zipHit(100 + PU.dash, 0.9);
          }
        }
        for (let j = 0; j < RIVALS; j++) {
          if (j === i || this.rivalDashHit[base + j]) continue;
          const dz = this.rivalS[j]! - si;
          if (dz > -0.6 && dz < 3 && Math.hypot(this.rivalX[j]! - this.rivalX[i]!, this.rivalY[j]! - this.rivalY[i]!) < 1.7) {
            this.rivalDashHit[base + j] = 1;
            this.knockRival(j, 0.55);
          }
        }
      }
      const k = this.rivalItem[i]! as PowerUp;
      if (k === PU.none || this.rivalFinish[i] !== 0) continue;
      if (this.rivalTele[i]! > 0) {
        this.rivalTele[i] = this.rivalTele[i]! - dt;
        if (this.rivalTele[i]! <= 0) {
          this.rivalTele[i] = 0;
          this.rivalItem[i] = PU.none;
          this.fire(k, i);
        }
        continue;
      }
      // when to use it: a dash with someone just ahead, a drop with someone close behind,
      // the rest straight away
      const si = this.rivalS[i]!;
      let go = false;
      if (k === PU.dash || k === PU.bomb || k === PU.trap) {
        const near = (dz0: number, dz1: number): boolean => {
          if (me - si > dz0 && me - si < dz1) return true;
          for (let j = 0; j < RIVALS; j++) if (j !== i && this.rivalS[j]! - si > dz0 && this.rivalS[j]! - si < dz1) return true;
          return false;
        };
        go = k === PU.dash ? near(1.5, 9) : near(-14, -2);
        // never sit on it forever
        if (!go && this.rng.float() < dt * 0.12) go = true;
      } else go = this.rng.float() < dt * 1.5;
      if (go) {
        this.rivalTele[i] = TELEGRAPH;
        this.events.push({ type: "rivalItem", a: i * 8 + k });
      }
    }
  }

  /** Rival i's cross-section position at interpolation alpha. */
  rivalXY(i: number, alpha: number, out: XY): XY {
    out.x = this.rivalPX[i]! + (this.rivalX[i]! - this.rivalPX[i]!) * alpha;
    out.y = this.rivalPY[i]! + (this.rivalY[i]! - this.rivalPY[i]!) * alpha;
    return out;
  }

  /** Finishing order of the rivals (index list), finished ones first, then by distance. */
  rivalOrder(): number[] {
    const idx = [...Array(RIVALS).keys()];
    return idx.sort((a, b) => {
      const fa = this.rivalFinish[a]!;
      const fb = this.rivalFinish[b]!;
      if (fa && fb) return fa - fb;
      if (fa || fb) return fa ? -1 : 1;
      return this.rivalS[b]! - this.rivalS[a]!;
    });
  }

  /** The post-race line: the winner's taunt if you lost, the runner-up's respect if you won. */
  quip(): { who: number; text: string; respect: boolean } {
    const order = this.rivalOrder();
    if (this.place === 1) {
      const who = order[0]!;
      return { who, text: ROSTER[who]!.respect, respect: true };
    }
    // the rival who finished just ahead of you has the most to say
    const who = order[Math.max(0, this.place - 2)]!;
    return { who, text: ROSTER[who]!.taunt, respect: false };
  }

  /** Rival i's distance ahead of the camera at interpolation alpha. */
  rivalAhead(i: number, alpha: number, camS: number): number {
    return (
      this.rivalPrev[i]! + (this.rivalS[i]! - this.rivalPrev[i]!) * alpha - camS
    );
  }

  /** for the HUD: distance from Zip to the finish */
  get toGo(): number {
    return Math.max(0, this.finishS - this.zipS);
  }
}

function firstAfter(s: number): number {
  const x = wrap(s);
  let lo = 0;
  let hi = ITEMS.length;
  while (lo < hi) {
    const m = (lo + hi) >> 1;
    if (ITEMS[m]!.s < x) lo = m + 1;
    else hi = m;
  }
  return lo;
}

/** Shortest signed difference between two angles (rad). */
function angleDiff(a: number, b: number): number {
  let d = a - b;
  d -= Math.PI * 2 * Math.round(d / (Math.PI * 2));
  return d;
}
