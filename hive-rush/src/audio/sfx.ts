/**
 * Procedural WebAudio sound: wind that swells with speed, a rising pentatonic note chain for
 * pollen, ring whoosh, hazard thud, countdown beeps and a finish fanfare. No assets.
 * The context starts on the first user gesture (browsers block audio before one).
 */
const PENTA = [0, 2, 4, 7, 9];

export class Sfx {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private windGain: GainNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  muted = false;

  /** Call from a pointer/key handler. */
  unlock(): void {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      return;
    }
    const AC = (globalThis as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext }).AudioContext ?? (globalThis as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    try {
      const ctx = new AC();
      this.ctx = ctx;
      this.master = ctx.createGain();
      this.master.gain.value = 0.55;
      this.master.connect(ctx.destination);
      // wind: looped white noise through a band-pass whose centre and level follow speed
      const len = ctx.sampleRate * 2;
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const ch = buf.getChannelData(0);
      let seed = 12345;
      let lp = 0;
      for (let i = 0; i < len; i++) {
        seed = (seed * 1103515245 + 12345) & 0x7fffffff;
        const n = seed / 0x7fffffff - 0.5;
        lp = lp * 0.6 + n * 0.4;
        ch[i] = lp * 1.6;
      }
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      this.windFilter = ctx.createBiquadFilter();
      this.windFilter.type = 'bandpass';
      this.windFilter.frequency.value = 500;
      this.windFilter.Q.value = 0.7;
      this.windGain = ctx.createGain();
      this.windGain.gain.value = 0;
      src.connect(this.windFilter).connect(this.windGain).connect(this.master);
      src.start();
    } catch {
      this.ctx = null;
    }
  }

  /** Wind follows speed (m/s), boost (0..1) and openness (0 tube .. 1 open). */
  wind(speed: number, boost: number, open: number): void {
    const c = this.ctx;
    if (!c || !this.windGain || !this.windFilter) return;
    const v = Math.max(0, Math.min(1, (speed - 6) / 26));
    const g = this.muted ? 0 : (0.05 + 0.32 * v * v + 0.12 * boost) * (0.75 + 0.35 * open);
    this.windGain.gain.setTargetAtTime(g, c.currentTime, 0.08);
    this.windFilter.frequency.setTargetAtTime(320 + 1500 * v + 700 * boost, c.currentTime, 0.1);
  }

  private tone(freq: number, dur: number, type: OscillatorType, vol: number, slide = 0, delay = 0): void {
    const c = this.ctx;
    if (!c || !this.master || this.muted) return;
    const t = c.currentTime + delay;
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq * slide), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.master);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  /** Pollen: each one in a chain a step higher up the pentatonic scale. */
  pollen(chain: number): void {
    const step = Math.min(chain - 1, 19);
    const semis = 12 * Math.floor(step / 5) + PENTA[step % 5]!;
    const f = 660 * Math.pow(2, semis / 12);
    this.tone(f, 0.12, 'square', 0.07);
    this.tone(f * 2, 0.08, 'sine', 0.05);
  }

  ring(): void {
    this.tone(320, 0.35, 'sawtooth', 0.09, 3.2);
    this.tone(640, 0.3, 'sine', 0.08, 2.5, 0.04);
  }

  hit(): void {
    this.tone(140, 0.28, 'square', 0.16, 0.4);
    this.tone(70, 0.35, 'sine', 0.2, 0.5);
  }

  shortcut(): void {
    for (let i = 0; i < 4; i++) this.tone(523 * Math.pow(2, (i * 4) / 12), 0.12, 'triangle', 0.1, 1, i * 0.05);
  }

  count(n: number): void {
    this.tone(n > 0 ? 440 : 880, n > 0 ? 0.16 : 0.45, 'square', 0.1);
  }

  pass(): void {
    this.tone(990, 0.09, 'triangle', 0.08);
    this.tone(1320, 0.12, 'triangle', 0.08, 1, 0.07);
  }

  finish(place: number): void {
    const notes = place === 1 ? [0, 4, 7, 12, 16] : place <= 3 ? [0, 4, 7, 12] : [0, 3, 7];
    notes.forEach((s, i) => this.tone(523 * Math.pow(2, s / 12), 0.3, 'square', 0.09, 1, i * 0.11));
  }

  /** near miss: a quick filtered-noise whoosh */
  close(): void {
    this.noise(0.22, 2400, 6, 0.22);
  }

  /** boost: a sub-bass whoomp with a rising hiss on top */
  whoomp(): void {
    this.tone(70, 0.45, 'sine', 0.35, 0.55);
    this.tone(140, 0.25, 'triangle', 0.12, 0.6);
    this.noise(0.35, 900, 3, 0.12, 3);
  }

  /** overtake: a fast pass-by whoosh and a bright blip */
  overtake(): void {
    this.noise(0.3, 1600, 4, 0.18, 0.5);
    this.pass();
  }

  private noiseBuf: AudioBuffer | null = null;
  private noise(dur: number, freq: number, q: number, vol: number, slide = 1): void {
    const c = this.ctx;
    if (!c || !this.master || this.muted) return;
    if (!this.noiseBuf) {
      const n = Math.floor(c.sampleRate * 0.6);
      this.noiseBuf = c.createBuffer(1, n, c.sampleRate);
      const d = this.noiseBuf.getChannelData(0);
      let s = 777;
      for (let i = 0; i < n; i++) {
        s = (s * 1103515245 + 12345) & 0x7fffffff;
        d[i] = s / 0x7fffffff - 0.5;
      }
    }
    const t = c.currentTime;
    const src = c.createBufferSource();
    src.buffer = this.noiseBuf;
    const f = c.createBiquadFilter();
    f.type = 'bandpass';
    f.Q.value = q;
    f.frequency.setValueAtTime(freq, t);
    f.frequency.exponentialRampToValueAtTime(Math.max(60, freq * slide), t + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + dur * 0.3);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(this.master);
    src.start(t);
    src.stop(t + dur + 0.02);
  }

  tap(): void {
    this.tone(880, 0.06, 'square', 0.06);
  }
}
