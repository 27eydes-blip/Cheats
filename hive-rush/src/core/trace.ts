/**
 * The last few seconds of frames, kept in preallocated typed arrays (no per-frame garbage).
 * It feeds the #perf hitch counter and the #debug glitch code: one tap packs the trace, the
 * device and the game state into a short text the player can paste back to us.
 */
export const TRACE_N = 640; // 5 s at 120 Hz, ~10 s at 60 Hz

export interface TraceState {
  quality: number;
  scene: string;
  s: number;
  speed: number;
}

export class FrameTrace {
  /** rAF timestamp (ms, relative to start) */
  readonly t = new Float64Array(TRACE_N);
  /** raw frame interval (ms) */
  readonly raw = new Float32Array(TRACE_N);
  /** the interval the sim was handed (ms) */
  readonly paced = new Float32Array(TRACE_N);
  /** CPU time of the frame (ms) */
  readonly cpu = new Float32Array(TRACE_N);
  /** sim ticks run this frame */
  readonly ticks = new Uint8Array(TRACE_N);
  /** quality tier */
  readonly q = new Uint8Array(TRACE_N);
  /** canvas backing size changed this frame, or a touch landed (bit flags: 1 size, 2 touch down, 4 touch up, 8 resumed) */
  readonly flags = new Uint8Array(TRACE_N);
  i = 0;
  n = 0;
  /** frames over 2x the display interval since load (not counting the first after a resume) */
  hitches = 0;
  lastHitchAt = -1;
  /** a touch / size / resume event to stamp on the next frame */
  pending = 0;
  private t0 = -1;
  /** recent raw intervals, for the hitch baseline (the display's real cadence: 60, 120, 30 Hz) */
  private readonly recent = new Float32Array(61);
  private readonly sorted = new Float32Array(61);
  private ri = 0;
  /** median of the recent intervals (ms) */
  baseline = 16.7;
  /** 25th percentile of the recent intervals: the display's own cadence when frames drop */
  fast = 16.7;

  push(now: number, rawMs: number, pacedMs: number, cpuMs: number, ticks: number, quality: number): void {
    if (this.t0 < 0) this.t0 = now;
    const k = this.i;
    this.t[k] = now - this.t0;
    this.raw[k] = rawMs;
    this.paced[k] = pacedMs;
    this.cpu[k] = cpuMs;
    this.ticks[k] = ticks;
    this.q[k] = quality;
    this.flags[k] = this.pending;
    // a hitch: over twice the median interval, and not the frame after a background / resume
    if (this.n > 30 && rawMs > this.baseline * 2 && (this.pending & 8) === 0) {
      this.hitches++;
      this.lastHitchAt = now;
    }
    this.pending = 0;
    if (rawMs > 0) {
      this.recent[this.ri] = rawMs;
      this.ri = (this.ri + 1) % this.recent.length;
      if ((this.n & 15) === 0) {
        this.sorted.set(this.recent);
        this.sorted.sort();
        let lo = 0;
        while (lo < this.sorted.length && this.sorted[lo] === 0) lo++;
        if (lo < this.sorted.length) {
          this.baseline = this.sorted[(lo + this.sorted.length) >> 1]!;
          this.fast = this.sorted[lo + ((this.sorted.length - lo) >> 2)]!;
        }
      }
    }
    this.i = (k + 1) % TRACE_N;
    this.n = Math.min(TRACE_N, this.n + 1);
  }

  /** frames in the last `ms`, oldest first, as indices */
  private window(ms: number): number[] {
    const out: number[] = [];
    if (this.n === 0) return out;
    const newest = this.t[(this.i - 1 + TRACE_N) % TRACE_N]!;
    for (let j = this.n; j >= 1; j--) {
      const k = (this.i - j + TRACE_N) % TRACE_N;
      if (newest - this.t[k]! <= ms) out.push(k);
    }
    return out;
  }

  /**
   * The glitch code: "HR4." + base64url(JSON header) + "." + base64url(frames). Frames pack
   * raw interval and CPU in 0.25 ms units (u8, capped at 63.75 ms), then ticks, tier and flags.
   */
  code(state: TraceState, device: Record<string, unknown>, seconds = 5): string {
    const idx = this.window(seconds * 1000);
    const bytes = new Uint8Array(idx.length * 4);
    idx.forEach((k, j) => {
      bytes[j * 4] = Math.min(255, Math.round(this.raw[k]! * 4));
      bytes[j * 4 + 1] = Math.min(255, Math.round(this.cpu[k]! * 4));
      bytes[j * 4 + 2] = (this.ticks[k]! & 15) | ((this.q[k]! & 3) << 4);
      bytes[j * 4 + 3] = this.flags[k]!;
    });
    const head = { v: 1, ...device, ...state, hitches: this.hitches, frames: idx.length };
    return `HR4.${b64(new TextEncoder().encode(JSON.stringify(head)))}.${b64(bytes)}`;
  }
}

function b64(u: Uint8Array): string {
  let s = '';
  for (const c of u) s += String.fromCharCode(c);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** Decode a glitch code (scripts/glitchcode.mjs and the unit test). */
export function decodeGlitchCode(code: string): { head: Record<string, unknown>; frames: { raw: number; cpu: number; ticks: number; q: number; flags: number }[] } {
  const [tag, h, f] = code.trim().split('.');
  if (tag !== 'HR4' || !h || f === undefined) throw new Error('not a Hive Rush glitch code');
  const un = (s: string): Uint8Array => {
    const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4));
    return Uint8Array.from(bin, (c) => c.charCodeAt(0));
  };
  const head = JSON.parse(new TextDecoder().decode(un(h))) as Record<string, unknown>;
  const b = un(f);
  const frames = [];
  for (let j = 0; j + 3 < b.length; j += 4) frames.push({ raw: b[j]! / 4, cpu: b[j + 1]! / 4, ticks: b[j + 2]! & 15, q: (b[j + 2]! >> 4) & 3, flags: b[j + 3]! });
  return { head, frames };
}
