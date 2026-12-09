/**
 * The playable race: one lap of the hive against five rivals. Pure sim at the fixed 60 Hz step:
 * player steering (relative drag), boost meter, pollen chain, boost rings, hazards that slow
 * (never kill), fork shortcuts, rubber-banded rivals, countdown, finish and place.
 *
 * Gameplay reads the same item list the renderer draws (world/items.ts), so what you see is
 * what you hit. Zip flies ZIP_AHEAD metres in front of the camera; collisions test Zip's track
 * distance crossing an item's, against the pilot's cross-section position.
 */
import { SIM_DT } from '../core/loop';
import { Rng } from '../core/rng';
import { lineEase, spaceLine, type XY } from '../world/flight';
import { ITEM, ITEMS, ZIP_AHEAD, SHORTCUT_GAIN, shortcutSide, SHORTCUT_X, CURTAIN_U, CURTAIN_X, CURTAIN_HALF } from '../world/items';
import { segmentAt, TRACK_LENGTH, wrap } from '../world/track';
import { AttractPilot, type PilotControl } from './attract';
import type { Feel } from './feel';

export const RIVALS = 5;
export type RacePhase = 'countdown' | 'racing' | 'finished';
export type RaceEventType = 'count' | 'go' | 'pollen' | 'ring' | 'hit' | 'shortcut' | 'finish' | 'pass' | 'passed' | 'close' | 'boost';
export interface RaceEvent {
  type: RaceEventType;
  /** count: number shown; pollen: chain length; hit: item kind; finish: place */
  a: number;
}

const COUNT_FROM = 3;
const smooth = (t: number): number => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

/** collision radius of each hazard kind (m, centre to Zip's centre) */
const HIT_R: Record<number, number> = {
  [ITEM.drip]: 0.6,
  [ITEM.geyser]: 0.85,
  [ITEM.waspDive]: 0.8,
  [ITEM.chunk]: 0.85,
  [ITEM.knock]: 0.9,
};

export class Race {
  readonly pilot: AttractPilot;
  readonly ctl: PilotControl;
  phase: RacePhase = 'countdown';
  /** seconds since GO (race clock); negative during the countdown */
  t = -COUNT_FROM - 0.4;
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
  /** seconds since the last hit (for HUD/shake) */
  hitT = 9;
  place = RIVALS + 1;
  finishTime = 0;
  shortcuts = 0;
  closes = 0;
  hits = 0;
  readonly rivalS = new Float64Array(RIVALS);
  readonly rivalPrev = new Float64Array(RIVALS);
  private readonly rivalSpeed = new Float64Array(RIVALS);
  private readonly rivalSkill = new Float64Array(RIVALS);
  private readonly rivalBoost = new Float64Array(RIVALS);
  private readonly rivalFinish = new Float64Array(RIVALS);
  readonly events: RaceEvent[] = [];
  /** input, set by the scene: drag accumulated since last tick (CSS px), keys -1..1, boost held */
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
  ) {
    this.start = start;
    this.finishS = start + TRACK_LENGTH;
    this.rng = new Rng(seed ^ 0x5eed);
    this.pilot = new AttractPilot(seed, { cruise: feel.cruise, boostSpeed: feel.boost, start });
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
      this.rivalSkill[i] = 1.07 + 0.04 * i + this.rng.float() * 0.02;
      this.rivalSpeed[i] = 0;
      this.rivalFinish[i] = 0;
    }
    this.next = firstAfter(start + ZIP_AHEAD);
  }

  /** Zip's track distance (unwrapped, from the race start). */
  get zipS(): number {
    return this.pilot.cur.s + ZIP_AHEAD;
  }

  step(): void {
    const dt = SIM_DT;
    const f = this.feel;
    const c = this.pilot.cur;
    this.ctl.wTube = f.springTube;
    this.ctl.wOpen = f.springOpen;
    this.ctl.cruise = f.cruise;
    this.ctl.boostSpeed = f.boost;
    for (let i = 0; i < RIVALS; i++) this.rivalPrev[i] = this.rivalS[i]!;
    const prevT = this.t;
    this.t += dt;

    if (this.phase === 'countdown') {
      const n0 = Math.ceil(-prevT);
      const n1 = Math.ceil(-this.t);
      if (n1 !== n0 && n1 >= 1 && n1 <= COUNT_FROM) this.events.push({ type: 'count', a: n1 });
      if (this.t >= 0) {
        this.phase = 'racing';
        this.t = 0;
        this.pilot.pace = 1;
        this.events.push({ type: 'go', a: 0 });
      }
      this.steer(dt);
      this.ctl.boosting = false;
      this.pilot.step();
      c.speed = 0;
      return;
    }

    if (this.phase === 'racing') {
      this.steer(dt);
      // boost: hold to burn the meter; rings give a free burst; a trickle refills it
      this.ringT = Math.max(0, this.ringT - dt);
      const burn = this.boostHeld && this.meter > 0.01;
      if (burn) this.meter = Math.max(0, this.meter - f.boostDrain * dt);
      this.meter = Math.min(1, this.meter + 0.025 * dt);
      const was = this.ctl.boosting;
      this.ctl.boosting = burn || this.ringT > 0;
      if (this.ctl.boosting && !was) this.events.push({ type: 'boost', a: 0 });
    } else {
      // after the line: coast on, hands off
      this.ctl.boosting = false;
      this.offX *= 0.97;
      this.offY *= 0.97;
      this.ctl.offX = this.offX;
      this.ctl.offY = this.offY;
    }
    this.ctl.speedMul = Math.min(1, this.ctl.speedMul + ((1 - f.hitSlow) / Math.max(0.1, f.hitRecover)) * dt);
    this.hitT += dt;
    this.chainT += dt;
    if (this.chainT > 1.5) this.chain = 0;

    const s0 = c.s;
    this.pilot.step();
    if (this.phase === 'racing') this.collide(s0 + ZIP_AHEAD, c.s + ZIP_AHEAD);
    this.rivals(dt);

    if (this.phase === 'racing') {
      let ahead = 0;
      for (let i = 0; i < RIVALS; i++) if (this.rivalS[i]! > this.zipS) ahead++;
      const place = ahead + 1;
      if (place < this.place) this.events.push({ type: 'pass', a: place });
      else if (place > this.place) this.events.push({ type: 'passed', a: place });
      this.place = place;
      if (this.zipS >= this.finishS) {
        this.phase = 'finished';
        this.finishTime = this.t;
        this.events.push({ type: 'finish', a: this.place });
      }
    }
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
      this.ctl.rho = Math.max(0.12, Math.min(0.78, this.ctl.rho + dy * f.steerRho * (1 - open)));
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
      if (seg.kind === 'chamber' && u > CURTAIN_U - 10 && u < CURTAIN_U + 4) this.offX = Math.min(this.offX, CURTAIN_X - CURTAIN_HALF - 0.7);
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
            this.chainT = 0;
            this.meter = Math.min(1, this.meter + this.feel.pollenFill);
            this.events.push({ type: 'pollen', a: this.chain });
          }
          break;
        case ITEM.ring:
          if (d < it.r * 1.15 + 0.15) {
            this.taken[it.id] = 1;
            this.ringT = 1.3;
            this.meter = Math.min(1, this.meter + 0.15);
            this.events.push({ type: 'ring', a: 0 });
          }
          break;
        case ITEM.shortcut:
          if (Math.abs(c.x - it.x) < 1.5 && Math.abs(c.y - it.y) < 1.6) {
            this.shortcuts++;
            this.events.push({ type: 'shortcut', a: 0 });
            c.s += SHORTCUT_GAIN;
            this.pilot.prev.s += SHORTCUT_GAIN;
            this.next = firstAfter(c.s + ZIP_AHEAD);
            return;
          }
          break;
        default: {
          const hr = HIT_R[it.kind] ?? 0.6;
          if (d >= hr && d < hr + 0.7) {
            // a near miss: the thrill of a dodge
            this.closes++;
            this.events.push({ type: 'close', a: it.kind });
            break;
          }
          if (d < hr) {
            this.taken[it.id] = 2;
            this.ctl.speedMul = this.feel.hitSlow;
            this.chain = 0;
            this.hitT = 0;
            this.hits++;
            this.ringT = 0;
            this.events.push({ type: 'hit', a: it.kind });
          }
          break;
        }
      }
    }
  }

  /** Rubber-banded rivals: close enough to fight, never a procession. */
  private rivals(dt: number): void {
    const f = this.feel;
    const me = this.zipS;
    const racing = this.phase !== 'countdown';
    for (let i = 0; i < RIVALS; i++) {
      if (!racing) break;
      const rel = this.rivalS[i]! - me;
      let band = 1;
      // mild, invisible rubber band: at most 8% either way
      if (rel > 18) band = 1 - Math.min(0.08, (rel - 18) * 0.003);
      else if (rel < -14) band = 1 + Math.min(0.08, (-14 - rel) * 0.003);
      // each rival boosts now and then
      if (this.rivalBoost[i]! > 0) this.rivalBoost[i] = this.rivalBoost[i]! - dt;
      else if (this.rng.float() < dt * 0.12) this.rivalBoost[i] = 1.2 + this.rng.float();
      const boosting = this.rivalBoost[i]! > 0;
      const seg = segmentAt(this.rivalS[i]!);
      const target = (boosting || seg.kind === 'drop' ? f.boost * 0.96 : f.cruise) * this.rivalSkill[i]! * band;
      this.rivalSpeed[i] = this.rivalSpeed[i]! + (target - this.rivalSpeed[i]!) * (1 - Math.exp(-dt / 0.5));
      if (this.rivalFinish[i]! > 0) this.rivalSpeed[i] = f.cruise * 0.9;
      this.rivalS[i] = this.rivalS[i]! + this.rivalSpeed[i]! * dt;
      if (!this.rivalFinish[i] && this.rivalS[i]! >= this.finishS) this.rivalFinish[i] = this.t;
    }
  }

  /** Rival i's distance ahead of the camera at interpolation alpha. */
  rivalAhead(i: number, alpha: number, camS: number): number {
    return this.rivalPrev[i]! + (this.rivalS[i]! - this.rivalPrev[i]!) * alpha - camS;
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

