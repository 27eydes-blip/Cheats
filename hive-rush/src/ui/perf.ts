/** In-game performance overlay (toggle: P key or ?perf). DOM, so it never pollutes captures. */
export class FrameStats {
  private readonly n = 240;
  private readonly frame = new Float32Array(this.n);
  private readonly cpu = new Float32Array(this.n);
  private i = 0;
  private count = 0;
  readonly last = { sim: 0, build: 0, raster: 0, upload: 0, render: 0, post: 0, cpu: 0, frame: 0 };
  private readonly phases: Record<string, Float32Array> = {
    sim: new Float32Array(this.n),
    build: new Float32Array(this.n),
    raster: new Float32Array(this.n),
    upload: new Float32Array(this.n),
    render: new Float32Array(this.n),
  };

  push(frameMs: number, cpuMs: number): void {
    this.frame[this.i] = frameMs;
    this.cpu[this.i] = cpuMs;
    for (const k of Object.keys(this.phases)) this.phases[k]![this.i] = this.last[k as keyof typeof this.last];
    this.i = (this.i + 1) % this.n;
    this.count = Math.min(this.n, this.count + 1);
  }

  /** p50 / p95 of each CPU phase over the window */
  phaseSummary(): Record<string, { p50: number; p95: number }> {
    const out: Record<string, { p50: number; p95: number }> = {};
    for (const [k, arr] of Object.entries(this.phases)) out[k] = { p50: this.pct(arr, 0.5), p95: this.pct(arr, 0.95) };
    return out;
  }

  reset(): void {
    this.i = 0;
    this.count = 0;
  }

  private pct(arr: Float32Array, p: number): number {
    if (this.count === 0) return 0;
    const a = Array.from(arr.subarray(0, this.count)).sort((x, y) => x - y);
    return a[Math.min(a.length - 1, Math.floor(p * a.length))]!;
  }

  summary(): { fps: number; frameP50: number; frameP95: number; cpuP50: number; cpuP95: number; cpuP99: number } {
    const f50 = this.pct(this.frame, 0.5);
    return {
      fps: f50 > 0 ? 1000 / f50 : 0,
      frameP50: f50,
      frameP95: this.pct(this.frame, 0.95),
      cpuP50: this.pct(this.cpu, 0.5),
      cpuP95: this.pct(this.cpu, 0.95),
      cpuP99: this.pct(this.cpu, 0.99),
    };
  }
}

export class PerfOverlay {
  private el: HTMLDivElement | null = null;
  private acc = 0;

  constructor(visible: boolean) {
    if (visible) this.toggle();
  }

  toggle(): void {
    if (this.el) {
      this.el.remove();
      this.el = null;
      return;
    }
    const el = document.createElement('div');
    el.id = 'perf';
    el.style.cssText =
      'position:fixed;left:4px;top:4px;z-index:10;font:11px/1.3 ui-monospace,Menlo,monospace;color:#ffe9a0;background:rgba(20,8,0,.72);padding:4px 6px;border-radius:3px;pointer-events:none;white-space:pre';
    document.body.appendChild(el);
    this.el = el;
  }

  update(dt: number, stats: FrameStats, extra: () => string): void {
    if (!this.el) return;
    this.acc += dt;
    if (this.acc < 0.25) return;
    this.acc = 0;
    const s = stats.summary();
    const l = stats.last;
    this.el.textContent =
      `${s.fps.toFixed(0)} fps  frame p50 ${s.frameP50.toFixed(1)} p95 ${s.frameP95.toFixed(1)} ms\n` +
      `cpu p50 ${s.cpuP50.toFixed(2)} p95 ${s.cpuP95.toFixed(2)} ms\n` +
      `sim ${l.sim.toFixed(2)} build ${l.build.toFixed(2)} raster ${l.raster.toFixed(2)}\n` +
      `upload ${l.upload.toFixed(2)} render ${l.render.toFixed(2)} post ${l.post.toFixed(2)}\n` +
      extra();
  }
}
