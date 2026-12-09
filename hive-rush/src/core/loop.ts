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

/**
 * Frame pacing: rAF timestamps jitter by a millisecond or two even on a steady display, and
 * feeding that jitter straight to the sim makes motion stutter (a 16.2 ms frame followed by a
 * 17.1 ms one). The pacer tracks the display's refresh interval and hands out exactly that,
 * repaying any real drift gradually so long-run time still matches the wall clock. Real
 * hitches pass through (clamped to 1/15 s) instead of being smoothed into slow motion.
 */
export class FramePacer {
  /** estimated refresh interval (s) */
  interval = 1 / 60;
  /** wall time not yet handed out (s), positive or negative */
  private debt = 0;

  step(raw: number): number {
    if (!(raw > 0)) return 0;
    // a long stall is handed out as four frames at most: the world slows for a beat instead of
    // teleporting (six catch-up ticks in one frame read as a jump on a phone; resuming from the background is handled by the scene: one ordinary frame)
    if (raw > 1 / 15) raw = 1 / 15;
    // a frame within 30% of the interval is a normal frame: learn the interval from it
    const off = Math.abs(raw - this.interval);
    const near = off < this.interval * 0.3;
    // settle fast while far from the display's rate (a 120 Hz screen), then hold steady
    if (near) this.interval += (raw - this.interval) * (off > this.interval * 0.15 ? 0.25 : 0.05);
    else if (raw < this.interval * 0.7) this.interval += (raw - this.interval) * 0.25;
    if (!near) {
      // a real hitch (or a faster display): pass it through, drop any accumulated debt
      this.debt = 0;
      return raw;
    }
    this.debt += raw - this.interval;
    const repay = this.debt * 0.1;
    this.debt -= repay;
    return this.interval + repay;
  }
}
