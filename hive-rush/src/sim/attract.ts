/**
 * Attract-mode pilot: a deterministic "ghost Zip" that races the hive behind the title screen.
 * Pure: a function of (seed, tick count). No Phaser, no Math.random, no clocks.
 *
 * In corridors Zip orbits the tube (the camera rolls so he stays at the bottom of the screen);
 * in open spaces he follows the racing line with a spring and the camera follows him, banking
 * into turns. The two blend over the mouths (track openness), and near a mouth the tube orbit
 * settles at the bottom so tube and open flight meet without a jump.
 */
import { Rng } from '../core/rng';
import { SIM_DT } from '../core/loop';
import { flightLine, TUBE_Y, type XY } from '../world/flight';
import { APOTHEM } from '../world/geometry';
import { BOOST, CRUISE, opennessAt, segmentAt, trackScalar, wrap } from '../world/track';

export const EXPRS = ['smile', 'grin', 'wide', 'joy'] as const;

export interface PilotState {
  tick: number;
  /** track distance (m) */
  s: number;
  speed: number;
  /** bee angle around the tunnel (rad, unwrapped) and its angular velocity */
  theta: number;
  thetaVel: number;
  /** bee radius 0.10 (centre) .. 0.78 (wall) */
  rho: number;
  rhoVel: number;
  /** camera roll, lagging the bee by ~0.12 s */
  roll: number;
  /** 0..1 eased boost amount */
  boost: number;
  /** open-space flight position and velocity (m) */
  ox: number;
  oy: number;
  ovx: number;
  ovy: number;
  /** final bee position, camera offset and screen roll (blended tube/open) */
  x: number;
  y: number;
  camX: number;
  camY: number;
  viewRoll: number;
  /** 0 tube .. 1 open */
  open: number;
  /** index into EXPRS */
  expr: number;
}

export interface PilotConfig {
  cruise: number;
  boostSpeed: number;
  start: number;
}

/**
 * Player control, set by the race each tick. When present it replaces the attract pilot's own
 * random carving and boosting: the tube targets and open-space offsets come from the finger.
 */
export interface PilotControl {
  /** tube target angle (rad, unwrapped) and radius (0.1 centre .. 0.78 wall) */
  theta: number;
  rho: number;
  /** open-space offset from the racing line (m) */
  offX: number;
  offY: number;
  boosting: boolean;
  /** speed multiplier: hazards dip it, it recovers to 1 */
  speedMul: number;
  /** spring stiffness of the steering (tube, open) */
  wTube: number;
  wOpen: number;
  cruise: number;
  boostSpeed: number;
}

export const DEFAULT_PILOT: PilotConfig = { cruise: CRUISE, boostSpeed: BOOST, start: 0 };

const TAU = Math.PI * 2;
const wrapPi = (a: number): number => a - TAU * Math.round(a / TAU);
const smooth = (t: number): number => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

export class AttractPilot {
  readonly cur: PilotState;
  readonly prev: PilotState;
  private readonly rng: Rng;
  private targetTheta = -Math.PI / 2;
  private targetRho = 0.55;
  private nextTurn = 0;
  private boostLeft = 0;
  private nextBoost = 0;
  private readonly fl: XY = { x: 0, y: 0 };

  constructor(
    seed: number,
    private readonly cfg: PilotConfig = DEFAULT_PILOT,
  ) {
    this.rng = new Rng(seed);
    this.cur = {
      tick: 0,
      s: cfg.start,
      speed: cfg.cruise,
      theta: -Math.PI / 2,
      thetaVel: 0,
      rho: 0.55,
      rhoVel: 0,
      roll: -Math.PI / 2,
      boost: 0,
      ox: 0,
      oy: TUBE_Y,
      ovx: 0,
      ovy: 0,
      x: 0,
      y: TUBE_Y,
      camX: 0,
      camY: 0,
      viewRoll: 0,
      open: 0,
      expr: 0,
    };
    // start already on the racing line if the start is in an open space
    flightLine(cfg.start, this.fl);
    this.cur.ox = this.fl.x;
    this.cur.oy = this.fl.y;
    this.prev = { ...this.cur };
    this.nextTurn = 60;
    this.nextBoost = Math.round(60 * (4 + this.rng.float() * 3));
    this.place();
    Object.assign(this.prev, this.cur);
  }

  /** Fraction of the speed that actually moves the pilot along the track (the title hovers). */
  pace = 1;

  /** set by the race: the player is flying */
  control: PilotControl | null = null;

  step(): void {
    Object.assign(this.prev, this.cur);
    const c = this.cur;
    const dt = SIM_DT;
    c.tick++;

    const ctl = this.control;
    if (ctl) {
      this.targetTheta = ctl.theta;
      this.targetRho = ctl.rho;
      this.nextTurn = c.tick + 60;
      this.nextBoost = c.tick + 60;
      this.boostLeft = ctl.boosting ? 1 : 0;
    }
    if (c.tick >= this.nextTurn) {
      // carve to a new line: a swing of 40-160 degrees either way, sometimes hugging the wall
      const swing = (0.7 + this.rng.float() * 2.1) * (this.rng.float() < 0.5 ? -1 : 1);
      this.targetTheta = c.theta + swing;
      this.targetRho = this.rng.float() < 0.35 ? 0.15 + this.rng.float() * 0.2 : 0.5 + this.rng.float() * 0.28;
      this.nextTurn = c.tick + Math.round(60 * (1.2 + this.rng.float() * 2.2));
    }
    if (c.tick >= this.nextBoost) {
      this.boostLeft = Math.round(60 * (1.8 + this.rng.float() * 1.2));
      this.nextBoost = c.tick + this.boostLeft + Math.round(60 * (5 + this.rng.float() * 5));
    }
    const boosting = this.boostLeft > 0;
    if (boosting) this.boostLeft--;

    // near a mouth the orbit settles at the bottom of the tube
    const bias = opennessAt(c.s + c.speed * 0.6, 20);
    let tTheta = this.targetTheta;
    let tRho = this.targetRho;
    if (bias > 0) {
      const bottom = -Math.PI / 2 + TAU * Math.round((c.theta + Math.PI / 2) / TAU);
      tTheta = tTheta + (bottom - tTheta) * Math.min(1, bias * 2.5);
      tRho = tRho + (0.55 - tRho) * Math.min(1, bias * 2.5);
      if (bias > 0.3) this.targetTheta = bottom;
    }

    // critically damped springs (cinematic omega; the player's is 18)
    const w = ctl ? ctl.wTube : 4.2;
    c.thetaVel += (w * w * (tTheta - c.theta) - 2 * w * c.thetaVel) * dt;
    c.theta += c.thetaVel * dt;
    const wr = ctl ? ctl.wTube * 0.8 : 3.2;
    c.rhoVel += (wr * wr * (tRho - c.rho) - 2 * wr * c.rhoVel) * dt;
    c.rho += c.rhoVel * dt;
    if (c.rho < 0.1) c.rho = 0.1;
    if (c.rho > 0.78) c.rho = 0.78;

    // camera roll follows the bee with a 0.12 s lag
    c.roll += (c.theta - c.roll) * (1 - Math.exp(-dt / 0.12));

    // open flight: spring toward the racing line a little ahead
    flightLine(c.s + c.speed * 0.3, this.fl);
    if (ctl) {
      this.fl.x += ctl.offX;
      this.fl.y += ctl.offY;
    }
    const wo = ctl ? ctl.wOpen : 4.6;
    c.ovx += (wo * wo * (this.fl.x - c.ox) - 2 * wo * c.ovx) * dt;
    c.ovy += (wo * wo * (this.fl.y - c.oy) - 2 * wo * c.ovy) * dt;
    c.ox += c.ovx * dt;
    c.oy += c.ovy * dt;

    // speed eases, never snaps; the Drop is a dive at full speed
    const seg = segmentAt(c.s);
    const diving = seg.kind === 'drop';
    const cruise = ctl ? ctl.cruise : this.cfg.cruise;
    const boostSpeed = ctl ? ctl.boostSpeed : this.cfg.boostSpeed;
    const target = (boosting || diving ? boostSpeed : cruise) * (ctl ? ctl.speedMul : 1);
    // a hit bites at once; recovering and boosting ease
    const slowing = ctl && target < c.speed - 3;
    c.speed += (target - c.speed) * (1 - Math.exp(-dt / (slowing ? 0.06 : boosting || diving ? 0.25 : 0.6)));
    c.boost += ((boosting || diving ? 1 : 0) - c.boost) * (1 - Math.exp(-dt / (boosting ? 0.09 : 0.35)));
    c.s += c.speed * dt * this.pace;
    this.place();
  }

  /** Blend tube and open flight into the final position, camera and roll; pick a face. */
  private place(): void {
    const c = this.cur;
    const w = opennessAt(c.s);
    c.open = w;
    const rs = trackScalar(c.s, 'radius');
    const tx = Math.cos(c.theta) * c.rho * APOTHEM * rs;
    const ty = Math.sin(c.theta) * c.rho * APOTHEM * rs;
    if (w <= 0) {
      // in a tube the open-flight state shadows the bee so the hand-over is seamless
      c.ox = tx;
      c.oy = ty;
      c.ovx = 0;
      c.ovy = 0;
    }
    c.x = tx + (c.ox - tx) * w;
    c.y = ty + (c.oy - ty) * w;
    c.camX = w * c.x;
    c.camY = w * (c.y - TUBE_Y);

    const seg = segmentAt(c.s);
    const u = wrap(c.s) - seg.start;
    let openRoll = Math.max(-0.35, Math.min(0.35, -c.ovx * 0.07));
    if (seg.kind === 'drop') openRoll += (u / seg.len) * TAU * 2;
    if (seg.kind === 'outside') openRoll += TAU * smooth((u - 5) / 22);
    const tubeRoll = wrapPi(-Math.PI / 2 - c.roll);
    c.viewRoll = wrapPi(tubeRoll + wrapPi(wrapPi(openRoll) - tubeRoll) * w);

    let e = 0;
    if (seg.kind === 'drop' && u > 2) e = 2;
    else if (seg.kind === 'outside' && u < 45) e = 3;
    else if (c.boost > 0.5) e = 1;
    c.expr = e;
  }
}
