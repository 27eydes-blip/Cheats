// A glowing glass crystal (an octahedron) built from eight CSS 3D faces: no WebGL, no library,
// about 2 KB. It turns slowly, leans toward the pointer and spins a little with scroll.
// It only animates while the hero is on screen, and stands still with reduced motion.
// Touch screens get a still pose that floats instead: re-drawing eight clipped 3D faces every frame
// caused visible scroll stutter on phones, while moving the finished layer is nearly free.

const RAD = Math.PI / 180;
const TILT = Math.atan(Math.SQRT1_2) / RAD; // 35.26°: how far each face leans in to meet the tip

export function mount(slot, { reducedMotion = false, fine = false } = {}) {
  if (!slot) return;
  const box = document.createElement('div');
  box.className = 'crystal';
  box.setAttribute('aria-hidden', 'true');
  const gem = document.createElement('div');
  gem.className = 'gem';
  box.append(gem);

  const size = Math.min(slot.clientWidth, slot.clientHeight) || 200;
  const r = size * 0.3; // distance from centre to each equator corner
  const w = r * Math.SQRT2, h = r * Math.sqrt(1.5), d = r * Math.SQRT1_2;
  const fills = [
    ['rgba(34,211,238,.92)', 'rgba(37,99,255,.55)'],
    ['rgba(160,235,255,.85)', 'rgba(34,211,238,.4)'],
    ['rgba(37,99,255,.85)', 'rgba(29,79,224,.45)'],
    ['rgba(91,140,255,.8)', 'rgba(34,211,238,.35)'],
  ];
  for (let i = 0; i < 8; i++) {
    const up = i < 4, k = i % 4;
    const f = document.createElement('i');
    f.className = `face ${up ? 'up' : 'dn'}`;
    f.style.width = `${w}px`; f.style.height = `${h}px`;
    f.style.left = `${-w / 2}px`; f.style.top = up ? `${-h}px` : '0px';
    f.style.transformOrigin = up ? '50% 100%' : '50% 0';
    const [a, b] = fills[(k + (up ? 0 : 2)) % 4];
    f.style.background = `linear-gradient(${up ? 180 : 0}deg, ${a}, ${b})`;
    f.style.transform = `rotateY(${k * 90 + 45}deg) translateZ(${d}px) rotateX(${up ? TILT : -TILT}deg)`;
    gem.append(f);
  }
  slot.append(box);

  let ax = -14, ay = 20, tx = 0, ty = 0, px = 0, py = 0, live = true, running = false, t0 = performance.now();
  const set = () => { gem.style.transform = `rotateX(${ax.toFixed(2)}deg) rotateY(${ay.toFixed(2)}deg) scale3d(1, 1.32, 1)`; };
  set();
  if (reducedMotion) return;
  if (!fine) { box.classList.add('float'); return; }

  addEventListener('pointermove', (e) => { tx = (e.clientX / innerWidth - 0.5) * 2; ty = (e.clientY / innerHeight - 0.5) * 2; }, { passive: true });
  const hero = slot.closest('.hero') || slot;
  const kick = () => { if (!running && live && !document.hidden) { running = true; t0 = performance.now(); requestAnimationFrame(loop); } };
  new IntersectionObserver((es) => { live = es[0].isIntersecting; kick(); }).observe(hero);
  function loop(t) {
    if (!live || document.hidden) { running = false; return; }
    const dt = Math.min(50, t - t0); t0 = t;
    px += (tx - px) * 0.05; py += (ty - py) * 0.05;
    ay += dt * 0.022;
    ax = -14 + py * 16;
    gem.style.transform = `rotateX(${ax.toFixed(2)}deg) rotateY(${(ay + px * 35 + scrollY * 0.25).toFixed(2)}deg) scale3d(1, 1.32, 1)`;
    requestAnimationFrame(loop);
  }
  document.addEventListener('visibilitychange', kick);
}
