// Web Worker that draws the live gem on an OffscreenCanvas, so the 3D work never blocks the page.
// Messages in: init, resize, pointer, run. Messages out: ready (first frame drawn) or fail.
import { createGem, STILL_T } from './core.js';

const raf = self.requestAnimationFrame ? (f) => self.requestAnimationFrame(f) : (f) => setTimeout(() => f(performance.now()), 16);
let gem = null, running = false, pending = false, last = 0, clock = STILL_T, introAt = 0;
let size = { width: 1, height: 1, dpr: 1 }, maxDpr = 1, slow = 0, avg = 1 / 60;

function loop(now) {
  pending = false;
  if (!running || !gem) return;
  const dt = Math.max(0, (now - last) / 1000);
  last = now;
  clock += Math.min(dt, 0.05);
  // a gentle glint as the live stone takes over from the still image
  const intro = Math.min(1, 0.55 + (now - introAt) / 2200);
  gem.render(clock, dt, intro);
  adapt(dt);
  pending = true;
  raf(loop);
}

// keep 60 fps: if frames run slower than 50 fps for about 1.5 s, draw fewer pixels
function adapt(dt) {
  if (dt <= 0 || dt > 0.25) return; // a paused or backgrounded tab is not a slow device
  avg += (dt - avg) * 0.1;
  slow = avg > 1 / 50 ? slow + dt : 0;
  if (slow > 1.5 && size.dpr > 0.75) {
    size.dpr = Math.max(0.75, +(size.dpr - 0.25).toFixed(2));
    gem.resize(size.width, size.height, size.dpr);
    slow = 0; avg = 1 / 60;
  }
}

self.onmessage = async ({ data: m }) => {
  if (m.type === 'init') {
    try {
      size = { width: m.width, height: m.height, dpr: m.dpr };
      maxDpr = m.dpr;
      gem = await createGem({ canvas: m.canvas, ...size, makeCanvas: (w, h) => new OffscreenCanvas(w, h) });
      introAt = performance.now();
      gem.render(clock, 0, 0.55);
      self.postMessage({ type: 'ready' });
    } catch (e) {
      self.postMessage({ type: 'fail', error: String(e && e.message || e) });
    }
    return;
  }
  if (!gem) return;
  if (m.type === 'resize') {
    size = { width: m.width, height: m.height, dpr: Math.min(size.dpr, m.dpr, maxDpr) };
    gem.resize(size.width, size.height, size.dpr);
    if (!running) gem.render(clock, 0, 1);
  } else if (m.type === 'pointer') {
    gem.pointer(m.x, m.y);
  } else if (m.type === 'run') {
    running = m.on;
    if (running && !pending) { last = performance.now(); pending = true; raf(loop); }
  }
};
