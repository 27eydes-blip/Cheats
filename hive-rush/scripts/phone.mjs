// Phone-setup glitch hunt: WebKit with iPhone emulation (390x844, dpr 3, touch, mobile), the
// game inside an iframe like the artifact viewer, the host page scrolled, the phone rotated,
// the tab backgrounded and resumed, a 120 Hz frame cadence, and (Chromium only, the one engine
// with CPU throttling) a 4x slower CPU. Every frame is logged in the page; this prints the
// glitches it finds and writes the raw log.
//   npm run build && node scripts/phone.mjs [webkit|chromium] [direct|iframe] [60|120] [throttle]
import { chromium, webkit } from 'playwright';
import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync } from 'node:fs';

const [engineName = 'webkit', host = 'iframe', hz = '60', throttle = '1'] = process.argv.slice(2);
const PORT = 4331;
const OUT = process.env.OUT ?? 'docs/art/run4';
mkdirSync(OUT, { recursive: true });
const server = spawn('npx', ['vite', 'preview', '--host', '127.0.0.1', '--port', String(PORT), '--strictPort'], { stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 2500));

// in every frame (top page and iframe): a fixed-cadence rAF when asked, a freeze switch for
// "backgrounded", and a per-frame geometry log of the game canvas
const init = `(() => {
  const HZ = ${Number(hz)};
  const raf0 = window.requestAnimationFrame.bind(window);
  let frozenUntil = 0;
  window.__freeze = (ms) => {
    frozenUntil = performance.now() + ms;
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
    document.dispatchEvent(new Event('visibilitychange'));
    setTimeout(() => {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
      document.dispatchEvent(new Event('visibilitychange'));
    }, ms);
  };
  if (HZ === 120) {
    // a ProMotion display: every real 60 Hz frame runs the game twice, with timestamps exactly
    // 8.33 ms apart (the second frame's picture is never shown here, but the game's pacing,
    // ticks and interpolation see a true 120 Hz cadence; setTimeout-driven frames jittered)
    let q = [];
    const tick = (t) => {
      if (performance.now() < frozenUntil) return raf0(tick);
      for (const half of [0, 1000 / 120]) {
        const cbs = q;
        q = [];
        for (const cb of cbs) cb(t + half);
      }
      raf0(tick);
    };
    raf0(tick);
    window.requestAnimationFrame = (cb) => (q.push(cb), q.length);
  } else {
    window.requestAnimationFrame = (cb) => raf0((t) => (performance.now() < frozenUntil ? window.requestAnimationFrame(cb) : cb(t)));
  }
  window.__geo = [];
  // geometry is read after the frame's rendering steps (a message posted from rAF arrives after
  // resize observers and layout), so it is what was painted, not the pre-layout state
  const mc = new MessageChannel();
  mc.port1.onmessage = () => {
    const c = document.querySelector('#game canvas');
    if (c) {
      const r = c.getBoundingClientRect();
      const d = window.devicePixelRatio;
      window.__geo.push([performance.now(), c.width, c.height, r.width * d, r.height * d, r.left * d, r.top * d]);
    }
  };
  const watch = () => {
    mc.port2.postMessage(0);
    raf0(watch);
  };
  raf0(watch);
})();`;

const engine = engineName === 'chromium' ? chromium : webkit;
const browser = await engine.launch();
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: Number(process.env.DPR ?? 3), isMobile: engineName !== 'firefox', hasTouch: true });
await ctx.addInitScript(init);
const page = await ctx.newPage();
if (throttle !== '1' && engineName === 'chromium') {
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: Number(throttle) });
}

// the artifact viewer: a header, the game in an iframe with a fractional top, a scrollable page
const url = `http://127.0.0.1:${PORT}/?seed=7#debug`;
if (host === 'iframe') {
  await page.setContent(`<!doctype html><meta name=viewport content="width=device-width,initial-scale=1">
    <body style="margin:0;background:#222;height:1400px"><div style="height:57.33px;background:#333;color:#ccc;font:14px sans-serif;padding:0 12px">Hive Rush · artifact</div>
    <iframe id=f src="${url}" style="border:0;display:block;width:100%;height:calc(100vh - 57.33px)" allow="autoplay"></iframe></body>`);
} else await page.goto(url);
const frame = host === 'iframe' ? await (await page.waitForSelector('#f')).contentFrame() : page.mainFrame();
await frame.waitForFunction(() => window.__hive?.ready, null, { timeout: 30000 });

const log = [];
const note = (t, what) => log.push({ t: Number(t.toFixed(2)), what });
const t0 = Date.now();
const now = () => (Date.now() - t0) / 1000;
const tap = async (x, y) => {
  // a real touch: touchstart / touchend and the pointer events the browser derives from them
  await page.touchscreen.tap(x, y);
};
// a finger drag across the canvas as pointer events (pointerType touch)
const drag = (dx, steps) =>
  frame.evaluate(
    async ([dx, steps]) => {
      const c = document.querySelector('#game canvas');
      const r = c.getBoundingClientRect();
      let x = r.left + r.width * 0.3;
      const y = r.top + r.height * 0.6;
      const ev = (type, x) => c.dispatchEvent(new PointerEvent(type, { pointerId: 7, pointerType: 'touch', isPrimary: true, clientX: x, clientY: y, bubbles: true, cancelable: true }));
      ev('pointerdown', x);
      for (let i = 0; i < steps; i++) {
        x += dx / steps;
        ev('pointermove', x);
        await new Promise((res) => requestAnimationFrame(res));
      }
      ev('pointerup', x);
    },
    [dx, steps],
  );

await page.waitForTimeout(2500);
note(now(), 'title settled');
await tap(195, 520);
note(now(), 'tap PLAY');
await page.waitForTimeout(4500);
await frame.evaluate(() => window.__hive.autopilot?.(0.9, 7));
for (let i = 0; i < 4; i++) {
  await drag(i % 2 ? -120 : 120, 20);
  await page.waitForTimeout(500);
}
note(now(), 'drags done');
if (host === 'iframe') {
  await page.evaluate(() => window.scrollTo(0, 37.5));
  note(now(), 'host page scrolled 37.5 px');
  await page.waitForTimeout(1500);
  await page.evaluate(() => window.scrollTo(0, 0));
}
await page.setViewportSize({ width: 844, height: 390 });
note(now(), 'rotated to landscape');
await page.waitForTimeout(1500);
await page.setViewportSize({ width: 390, height: 844 });
note(now(), 'rotated back');
await page.waitForTimeout(1500);
await frame.evaluate(() => window.__freeze(1500));
note(now(), 'backgrounded 1.5 s');
await page.waitForTimeout(3000);
note(now(), 'resumed');
await page.waitForTimeout(4000);

const dump = await frame.evaluate(() => ({ code: window.__hive.glitchCode(), hitches: window.__hive.hitches(), geo: window.__geo, stats: window.__hive.stats() }));
await page.screenshot({ path: `${OUT}/phone_${engineName}_${host}_${hz}.png` });
await browser.close();
server.kill();

// --- analysis -------------------------------------------------------------------------------
const { decodeGlitchCode } = await import('./glitchcode.mjs');
const { frames } = decodeGlitchCode(dump.code);
const raws = frames.map((f) => f.raw).filter((r) => r > 0);
const med = [...raws].sort((a, b) => a - b)[raws.length >> 1] ?? 16.7;
const hitchFrames = frames.filter((f) => f.raw > med * 2 && !(f.flags & 8));
// geometry: canvas backing size changes, CSS size not an integer multiple of the backing, and
// a canvas origin off the device-pixel grid (uneven pixel widths: shimmer)
const issues = [];
let prev = null;
for (const g of dump.geo) {
  const [t, w, h, cw, ch, l, top] = g;
  if (prev && (prev[1] !== w || prev[2] !== h)) issues.push(`${t.toFixed(0)} ms: backing ${prev[1]}x${prev[2]} -> ${w}x${h}`);
  const sx = cw / w;
  const sy = ch / h;
  if (Math.abs(sx - Math.round(sx)) > 0.01 || Math.abs(sy - Math.round(sy)) > 0.01) issues.push(`${t.toFixed(0)} ms: css ${cw.toFixed(2)}x${ch.toFixed(2)} dev px is not an integer multiple of ${w}x${h} (x${sx.toFixed(3)})`);
  if (Math.abs(l - Math.round(l)) > 0.01 || Math.abs(top - Math.round(top)) > 0.01) issues.push(`${t.toFixed(0)} ms: canvas origin ${l.toFixed(2)},${top.toFixed(2)} dev px is off the pixel grid`);
  if (prev && (prev[3] !== cw || prev[4] !== ch) && prev[1] === w) issues.push(`${t.toFixed(0)} ms: css size changed without a backing change`);
  prev = g;
}
const uniq = [...new Set(issues.map((s) => s.replace(/^\d+ ms: /, '')))];
const summary = {
  setup: { engine: engineName, host, hz, throttle },
  frames: frames.length,
  medianMs: med,
  hitches: hitchFrames.length,
  hitchMs: hitchFrames.map((f) => f.raw),
  gameHitchCounter: dump.hitches,
  cpu: { p50: dump.stats.cpuP50, p95: dump.stats.cpuP95 },
  phases: dump.stats.phases,
  geometryIssues: uniq.slice(0, 20),
  geometryIssueFrames: issues.length,
  events: log,
};
console.log(JSON.stringify(summary, null, 1));
writeFileSync(`${OUT}/phone_${engineName}_${host}_${hz}${throttle !== '1' ? `_x${throttle}` : ''}.json`, JSON.stringify({ summary, geo: dump.geo.slice(-400), code: dump.code }, null, 0));
