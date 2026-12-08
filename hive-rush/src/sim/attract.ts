/**
 * Attract-mode pilot: a deterministic "ghost bee" that flies the hive behind the title screen.
 * Pure: a function of (seed, tick count). No Phaser, no Math.random, no clocks.
 */
import { Rng } from '../core/rng';
import { SIM_DT } from '../core/loop';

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
}

export interface PilotConfig {
  cruise: number;
  boostSpeed: number;
  start: number;
}

export const DEFAULT_PILOT: PilotConfig = { cruise: 16, boostSpeed: 23, start: 0 };

export class AttractPilot {
  readonly cur: PilotState;
  readonly prev: PilotState;
  private readonly rng: Rng;
  private targetTheta = -Math.PI / 2;
  private targetRho = 0.55;
  private nextTurn = 0;
  private boostLeft = 0;
  private nextBoost = 0;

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
    };
    this.prev = { ...this.cur };
    this.nextTurn = 60;
    this.nextBoost = Math.round(60 * (4 + this.rng.float() * 3));
  }

  step(): void {
    Object.assign(this.prev, this.cur);
    const c = this.cur;
    const dt = SIM_DT;
    c.tick++;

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

    // critically damped springs (cinematic omega; the player's is 18)
    const w = 4.2;
    c.thetaVel += (w * w * (this.targetTheta - c.theta) - 2 * w * c.thetaVel) * dt;
    c.theta += c.thetaVel * dt;
    const wr = 3.2;
    c.rhoVel += (wr * wr * (this.targetRho - c.rho) - 2 * wr * c.rhoVel) * dt;
    c.rho += c.rhoVel * dt;
    if (c.rho < 0.1) c.rho = 0.1;
    if (c.rho > 0.78) c.rho = 0.78;

    // camera roll follows the bee with a 0.12 s lag
    c.roll += (c.theta - c.roll) * (1 - Math.exp(-dt / 0.12));

    // speed eases, never snaps
    const target = boosting ? this.cfg.boostSpeed : this.cfg.cruise;
    c.speed += (target - c.speed) * (1 - Math.exp(-dt / (boosting ? 0.25 : 0.6)));
    c.boost += ((boosting ? 1 : 0) - c.boost) * (1 - Math.exp(-dt / (boosting ? 0.09 : 0.35)));
    c.s += c.speed * dt;
  }
}
