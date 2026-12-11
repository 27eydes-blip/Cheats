// Motion effects for the landing page. Loaded after app.js, so nothing here blocks the hero.
// Rules: animate transform and opacity only; every per-frame job runs in the one shared frame loop
// (ticker.js) and only while something is moving or in view; with prefers-reduced-motion, do only
// the calm parts (no parallax, no typing).
import { tick } from './ticker.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const visible = (node, cb, opts = {}) => {
  const io = new IntersectionObserver((es) => { for (const e of es) cb(e.isIntersecting, e); }, opts);
  io.observe(node);
  return io;
};

export function start({ reducedMotion: RM = false } = {}) {
  // pause the hero's CSS animations while it is off screen
  const hero = $('.hero');
  if (hero) visible(hero, (on) => hero.classList.toggle('off', !on));
  const FINE = matchMedia('(hover: hover) and (pointer: fine)').matches;
  chat(RM);
  // counters(RM): the count-up is off, so the real numbers are always in the page (crawlers and
  // screen readers used to read "0" until the strip scrolled into view).
  howSteps(RM);
  mobileBar();
  if (!RM) { sparkles(); parallax(); }
  if (FINE && !RM) { magnetic(); tilt(); }
}

// ---------- the illustrated AI chat: types the question, streams the answer ----------
function chat(RM) {
  const q = $('.type-q'), streams = $$('.chat .stream');
  if (!q || RM) return;
  // keep every line at full size (an invisible copy holds the space), so nothing shifts
  const prep = (node) => {
    const full = node.textContent;
    const shown = document.createElement('span'), ghost = document.createElement('span');
    ghost.className = 'ghost'; ghost.textContent = full;
    node.replaceChildren(shown, ghost);
    return { full, shown, ghost };
  };
  const Q = prep(q), S = streams.map(prep);
  const intro = $('.ai-intro'), box = $('.chat'), me = $('.msg.me');
  box.classList.add('pending');
  // start when the window is on screen (below the fold on phones), at least 0.9 s after load
  const ready = Promise.all([sleep(900), new Promise((res) => { const io = visible(box, (on) => { if (on) { io.disconnect(); res(); } }, { threshold: 0.4 }); })]);
  (async () => {
    await ready;
    me.classList.add('show');
    await sleep(250);
    Q.shown.classList.add('caret');
    for (let i = 1; i <= Q.full.length; i++) {
      Q.shown.textContent = Q.full.slice(0, i); Q.ghost.textContent = Q.full.slice(i);
      await sleep(Q.full[i - 1] === ' ' ? 18 : 30);
    }
    Q.shown.classList.remove('caret');
    const dots = document.createElement('span');
    dots.className = 'thinking'; dots.setAttribute('aria-hidden', 'true');
    dots.append(document.createElement('i'), document.createElement('i'), document.createElement('i'));
    intro.prepend(dots);
    await sleep(700);
    dots.remove();
    for (const s of S) {
      s.shown.closest('li')?.classList.add('show');
      const words = s.full.split(/(\s+)/);
      let out = '';
      s.shown.classList.add('caret');
      for (let i = 0; i < words.length; i++) {
        out += words[i];
        s.shown.textContent = out; s.ghost.textContent = s.full.slice(out.length);
        if (words[i].trim()) await sleep(42);
      }
      s.shown.classList.remove('caret');
      await sleep(160);
    }
    const you = $('.ai-list .you');
    if (you) burst(you, 14);
  })();
}

// ---------- counters: count up the real facts when they scroll into view ----------
// eslint-disable-next-line no-unused-vars
function counters(RM) {
  for (const n of $$('.count[data-to]')) {
    const to = Number(n.dataset.to);
    if (RM || !to) continue;
    n.textContent = '0';
    const io = visible(n, (on) => {
      if (!on) return;
      io.disconnect();
      const t0 = performance.now(), dur = 1100;
      const step = (t) => {
        const p = clamp((t - t0) / dur, 0, 1);
        n.textContent = String(Math.round(to * (1 - (1 - p) ** 3)));
        return p < 1;
      };
      tick(step);
    }, { threshold: 0.6 });
  }
}

// ---------- how it works: a sticky stage that steps through 1, 2, 3 as you scroll ----------
function howSteps(RM) {
  const sec = $('.how'), track = $('.how-track');
  // Off since the light redesign: the pinned stage left two screens of blank space on desktop.
  // The three steps now show side by side (site.css). Kept here so it can be switched back on.
  if (!sec || !track || RM || !sec.hasAttribute('data-sticky')) return;
  const steps = $$('.how-steps li'), num = $('.how-num'), ring = $('.how-ring .val'), bar = $('.how-bar i');
  sec.classList.add('is-sticky');
  const C = 326.7;
  let cur = -1, ticking = false, live = false;
  const update = () => {
    ticking = false;
    const r = track.getBoundingClientRect();
    const span = r.height - innerHeight;
    const p = clamp(-r.top / (span || 1), 0, 1);
    const i = Math.min(steps.length - 1, Math.floor(p * steps.length * 0.999));
    ring.style.strokeDashoffset = String(C * (1 - p));
    bar.style.transform = `scaleX(${p})`;
    if (i !== cur) {
      steps.forEach((s, k) => { s.classList.toggle('on', k === i); s.classList.toggle('past', k < i); });
      num.textContent = String(i + 1);
      num.classList.remove('bump'); void num.offsetWidth; num.classList.add('bump');
      if (cur !== -1 && i > cur) burst(steps[i].querySelector('h3'), 8);
      cur = i;
    }
  };
  const onScroll = () => { if (live && !ticking) { ticking = true; tick(() => { update(); return false; }); } };
  visible(track, (on) => { live = on; if (on) update(); }, { rootMargin: '100px' });
  addEventListener('scroll', onScroll, { passive: true });
  addEventListener('resize', onScroll, { passive: true });
  update();
}

// ---------- sticky phone button: away while a main button or the form is already on screen ----------
function mobileBar() {
  const bar = $('#mobile-bar');
  if (!bar) return;
  const seen = new Set();
  const targets = [$('.hero-cta'), $('#check .form-panel'), $('#a-results'), $('#contact')].filter(Boolean);
  const io = new IntersectionObserver((es) => {
    for (const e of es) e.isIntersecting ? seen.add(e.target) : seen.delete(e.target);
    bar.classList.toggle('away', seen.size > 0);
  });
  targets.forEach((t) => io.observe(t));
}

// ---------- sparkle bursts: when a section is finished, and on small wins ----------
export function burst(anchor, n = 12) {
  if (!anchor || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const r = anchor.getBoundingClientRect();
  const x0 = r.left + scrollX + r.width / 2, y0 = r.top + scrollY + r.height / 2;
  for (let i = 0; i < n; i++) {
    const s = document.createElement('span');
    s.className = 'sparkle'; s.setAttribute('aria-hidden', 'true');
    const a = (Math.PI * 2 * i) / n + Math.random() * 0.5, d = 40 + Math.random() * 60;
    s.style.left = `${x0}px`; s.style.top = `${y0}px`;
    s.style.setProperty('--dx', `${Math.cos(a) * d}px`);
    s.style.setProperty('--dy', `${Math.sin(a) * d}px`);
    document.body.append(s);
    setTimeout(() => s.remove(), 950);
  }
}
function sparkles() {
  for (const sec of $$('.how, .fix, .proof, .faq-sec')) {
    const end = document.createElement('div');
    end.setAttribute('aria-hidden', 'true');
    sec.append(end);
    const io = visible(end, (on) => {
      if (!on) return;
      io.disconnect();
      const h = sec.querySelector('h2');
      const hr = h && h.getBoundingClientRect();
      burst(hr && hr.bottom > 0 && hr.top < innerHeight ? h : end, 12);
    }, { threshold: 1 });
  }
}

// ---------- parallax depth for hero layers (transform only, only while the hero is on screen) ----------
function parallax() {
  const layers = $$('[data-parallax]');
  const hero = $('.hero');
  if (!layers.length || !hero) return;
  let live = true, ticking = false;
  const update = () => {
    ticking = false;
    const y = scrollY;
    for (const l of layers) l.style.translate = `0 ${(y * Number(l.dataset.parallax)).toFixed(1)}px`;
    $$('.mesh', hero).forEach((m, i) => { m.style.translate = `0 ${(y * (0.12 + i * 0.06)).toFixed(1)}px`; });
  };
  visible(hero, (on) => { live = on; });
  addEventListener('scroll', () => { if (live && !ticking) { ticking = true; tick(() => { update(); return false; }); } }, { passive: true });
}

// ---------- magnetic buttons: they lean toward the pointer ----------
function magnetic() {
  const els = $$('[data-magnetic]').filter((b) => !b.closest('#topbar')); // the nav button has its own
  let frame = 0, ex = 0, ey = 0;
  const apply = () => {
    frame = 0;
    for (const b of els) {
      if (b.closest('[hidden]')) continue;
      const r = b.getBoundingClientRect();
      if (r.bottom < -100 || r.top > innerHeight + 100) continue;
      const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      const dx = ex - cx, dy = ey - cy;
      const reach = Math.max(r.width, r.height) / 2 + 70;
      const d = Math.hypot(dx, dy);
      b.style.translate = d < reach ? `${(dx * 0.22).toFixed(1)}px ${(dy * 0.3).toFixed(1)}px` : '';
    }
  };
  addEventListener('pointermove', (e) => { ex = e.clientX; ey = e.clientY; if (!frame) { frame = 1; tick(() => { apply(); return false; }); } }, { passive: true });
}

// ---------- tilt cards: lean toward the pointer, with a soft glare ----------
function tilt() {
  for (const c of $$('[data-tilt]')) {
    const glare = document.createElement('span');
    glare.className = 'glare'; glare.setAttribute('aria-hidden', 'true');
    c.append(glare);
    c.addEventListener('pointermove', (e) => {
      const r = c.getBoundingClientRect();
      const px = (e.clientX - r.left) / r.width - 0.5, py = (e.clientY - r.top) / r.height - 0.5;
      c.style.transform = `perspective(900px) rotateX(${(-py * 7).toFixed(2)}deg) rotateY(${(px * 7).toFixed(2)}deg) translateY(-4px)`;
      glare.style.transform = `translate(${(px * 60).toFixed(1)}%, ${(py * 60).toFixed(1)}%)`;
    });
    c.addEventListener('pointerleave', () => { c.style.transform = ''; glare.style.transform = ''; });
  }
}
