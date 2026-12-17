/** Tiny WebAudio synth for UI feedback. Everything is generated — no sound files. */
class Synth {
  private ctx: AudioContext | null = null;
  muted = localStorage.getItem("aeonfall.muted") === "1";
  private lastBrush = 0;

  /** Must be called from a user gesture (iOS). */
  unlock() {
    if (this.ctx) {
      if (this.ctx.state === "suspended") void this.ctx.resume();
      return;
    }
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
  }

  setMuted(m: boolean) {
    this.muted = m;
    localStorage.setItem("aeonfall.muted", m ? "1" : "0");
  }

  private tone(freq: number, dur: number, type: OscillatorType = "square", vol = 0.06, slide = 0, delay = 0) {
    if (this.muted || !this.ctx) return;
    const t = this.ctx.currentTime + delay;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(20, freq + slide), t + dur);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.ctx.destination);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  click() { this.tone(660, 0.05, "square", 0.04); }
  tab() { this.tone(440, 0.06, "triangle", 0.06, 220); }
  deny() { this.tone(180, 0.12, "sawtooth", 0.04, -60); }
  brush(kind: string) {
    const now = performance.now();
    if (now - this.lastBrush < 70) return;
    this.lastBrush = now;
    const base: Record<string, number> = { raise: 300, lower: 160, water: 520, lava: 120, snow: 880, forest: 600 };
    this.tone((base[kind] ?? 400) * (0.9 + Math.random() * 0.2), 0.05, "triangle", 0.03);
  }
  spawn() { this.tone(520, 0.08, "square", 0.04, 260); }
  /** A filtered noise burst: booms, crackles, wind. */
  noise(dur: number, freq: number, vol = 0.12, delay = 0) {
    if (this.muted || !this.ctx) return;
    const ctx = this.ctx;
    const n = Math.max(1, Math.floor(ctx.sampleRate * dur));
    const buf = ctx.createBuffer(1, n, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const f = ctx.createBiquadFilter();
    f.type = "lowpass";
    f.frequency.value = freq;
    const g = ctx.createGain();
    const t = ctx.currentTime + delay;
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(ctx.destination);
    src.start(t);
  }
  /** The sound of a force of nature or ruin. */
  force(id: string) {
    switch (id) {
      case "bomb": this.noise(0.6, 400, 0.25); this.tone(70, 0.4, "sine", 0.12, -30); break;
      case "meteor": this.tone(900, 1.4, "sawtooth", 0.025, -800); this.noise(1.0, 300, 0.3, 1.45); break;
      case "lightning": this.noise(0.08, 6000, 0.15); this.noise(0.9, 250, 0.2, 0.08); break;
      case "quake": case "volcano": case "sinkhole": this.noise(1.4, 120, 0.3); break;
      case "fire": this.noise(0.2, 1800, 0.05); break;
      case "tornado": case "blizzard": this.noise(1.2, 700, 0.07); break;
      case "rain": case "acid": this.noise(0.8, 3000, 0.04); break;
      case "ufo": this.tone(300, 0.8, "sine", 0.05, 500); this.tone(800, 0.8, "sine", 0.03, -300, 0.1); break;
      case "plague": this.tone(140, 0.6, "sawtooth", 0.04, -40); break;
      default: [523, 784, 1046].forEach((f, i) => this.tone(f, 0.12, "triangle", 0.05, 0, i * 0.06));
    }
  }
  /** War is declared: two long horn calls over a low drum. */
  warHorn() {
    this.tone(147, 0.9, "sawtooth", 0.05, 0);
    this.tone(220, 0.9, "sawtooth", 0.035, 0);
    this.tone(147, 1.3, "sawtooth", 0.05, -10, 1.0);
    this.tone(196, 1.3, "sawtooth", 0.035, -10, 1.0);
    for (let i = 0; i < 4; i++) this.noise(0.25, 140, 0.18, i * 0.5);
  }
  /** A town falls: a crash and a falling tone. */
  townFalls() {
    this.noise(1.2, 300, 0.25);
    this.tone(220, 1.0, "triangle", 0.05, -150, 0.1);
  }
  /** Victory: a rising fanfare. */
  victory() {
    [392, 523, 659, 784, 1046].forEach((f, i) => this.tone(f, i === 4 ? 0.6 : 0.16, "square", 0.04, 0, i * 0.13));
  }
  discover() {
    [523, 659, 784, 1046].forEach((f, i) => this.tone(f, 0.18, "triangle", 0.06, 0, i * 0.09));
  }
  /** A species' call, from its data (see animals.json "sound"). */
  animal(snd: { wave: OscillatorType; f: number; slide: number; dur: number; vol: number; rep?: number; gap?: number; vib?: number; noise?: number }) {
    if (this.muted || !this.ctx) return;
    const ctx = this.ctx;
    const reps = snd.rep ?? 1;
    for (let k = 0; k < reps; k++) {
      const t = ctx.currentTime + k * (snd.dur + (snd.gap ?? 0.05));
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = snd.wave;
      o.frequency.setValueAtTime(snd.f, t);
      if (snd.slide) o.frequency.linearRampToValueAtTime(Math.max(20, snd.f + snd.slide), t + snd.dur);
      if (snd.vib) {
        const lfo = ctx.createOscillator();
        const lg = ctx.createGain();
        lfo.frequency.value = snd.vib;
        lg.gain.value = snd.f * 0.04;
        lfo.connect(lg).connect(o.frequency);
        lfo.start(t);
        lfo.stop(t + snd.dur + 0.02);
      }
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(snd.vol, t + Math.min(0.03, snd.dur / 4));
      g.gain.exponentialRampToValueAtTime(0.0001, t + snd.dur);
      o.connect(g).connect(ctx.destination);
      o.start(t);
      o.stop(t + snd.dur + 0.02);
      if (snd.noise) {
        // A breathy layer for growls and roars.
        const n = Math.floor(ctx.sampleRate * snd.dur);
        const buf = ctx.createBuffer(1, n, ctx.sampleRate);
        const d = buf.getChannelData(0);
        for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
        const src = ctx.createBufferSource();
        src.buffer = buf;
        const f = ctx.createBiquadFilter();
        f.type = "lowpass";
        f.frequency.value = snd.f * 4;
        const ng = ctx.createGain();
        ng.gain.value = snd.vol * snd.noise;
        src.connect(f).connect(ng).connect(ctx.destination);
        src.start(t);
      }
    }
  }
  undo() { this.tone(500, 0.08, "triangle", 0.05, -250); }
}

export const synth = new Synth();
