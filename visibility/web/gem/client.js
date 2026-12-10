// Upgrades the hero's static gem image to the live 3D gem, drawn by a Web Worker on an
// OffscreenCanvas. Any failure (no OffscreenCanvas, no WebGL 2, a worker error) leaves the still
// image in place, which already looks right. The canvas sits exactly over the image, so the
// crossfade moves nothing (no layout shift).
import { tick } from '../ticker.js';

/* global __GEM_WORKER__ */
export function mountGem(slot) {
  if (!slot || !('OffscreenCanvas' in window) || !HTMLCanvasElement.prototype.transferControlToOffscreen || !window.Worker) return;
  const cv = document.createElement('canvas');
  cv.className = 'gem-canvas';
  cv.setAttribute('aria-hidden', 'true');
  slot.append(cv);
  let worker;
  const fail = () => { worker?.terminate(); cv.remove(); };
  try {
    worker = new Worker(__GEM_WORKER__, { type: 'module' });
  } catch { fail(); return; }
  const measure = () => ({ width: Math.max(1, Math.round(slot.clientWidth)), height: Math.max(1, Math.round(slot.clientHeight)), dpr: Math.min(2, devicePixelRatio || 1) });
  const off = cv.transferControlToOffscreen();
  worker.postMessage({ type: 'init', canvas: off, ...measure() }, [off]);
  worker.onerror = fail;

  let onScreen = false, live = false;
  const run = () => worker.postMessage({ type: 'run', on: live && onScreen && !document.hidden });
  worker.onmessage = ({ data }) => {
    if (data.type === 'fail') { fail(); return; }
    if (data.type !== 'ready') return;
    live = true;
    slot.classList.add('live');
    run();
  };
  new IntersectionObserver((es) => { onScreen = es[0].isIntersecting; run(); }).observe(slot);
  document.addEventListener('visibilitychange', run);
  new ResizeObserver(() => worker.postMessage({ type: 'resize', ...measure() })).observe(slot);

  // tilt toward the pointer (mouse) or the device's tilt (phones that report it without asking)
  let px = 0, py = 0, sent = true;
  const send = () => { sent = true; worker.postMessage({ type: 'pointer', x: px, y: py }); return false; };
  const queue = (x, y) => {
    px = Math.max(-1, Math.min(1, x)); py = Math.max(-1, Math.min(1, y));
    if (sent && onScreen) { sent = false; tick(send); }
  };
  addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse') return;
    const r = slot.getBoundingClientRect();
    queue((e.clientX - (r.left + r.width / 2)) / (innerWidth / 2), (e.clientY - (r.top + r.height / 2)) / (innerHeight / 2));
  }, { passive: true });
  document.documentElement.addEventListener('pointerleave', () => queue(0, 0));
  addEventListener('deviceorientation', (e) => {
    if (e.gamma == null || e.beta == null) return;
    queue(e.gamma / 30, (e.beta - 45) / 30);
  }, { passive: true });
}
