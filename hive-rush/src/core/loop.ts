/**
 * Fixed-timestep driver: the simulation always advances in exact 1/60 s ticks, whatever the
 * display refresh (60, 90, 120 Hz). Rendering interpolates between the last two ticks with
 * `alpha`, so motion is smooth on ProMotion screens and the sim stays deterministic.
 */
export const SIM_HZ = 60;
export const SIM_DT = 1 / SIM_HZ;

export class FixedStepLoop {
  private acc = 0;
  /** Ticks run since construction. */
  ticks = 0;
  /** Longest frame we try to catch up on (prevents the spiral of death after a stall). */
  maxFrame = 0.25;

  /**
   * Feed real elapsed seconds; runs `step` zero or more times; returns the interpolation
   * factor in [0, 1) for rendering between the previous and current tick.
   */
  advance(seconds: number, step: () => void): number {
    if (!(seconds > 0)) seconds = 0;
    if (seconds > this.maxFrame) seconds = this.maxFrame;
    this.acc += seconds;
    // tolerate float drift so a 60 Hz display runs exactly one tick per frame
    while (this.acc >= SIM_DT - 1e-6) {
      step();
      this.ticks++;
      this.acc -= SIM_DT;
    }
    if (this.acc < 0) this.acc = 0;
    return this.acc / SIM_DT;
  }

  reset(): void {
    this.acc = 0;
  }
}
