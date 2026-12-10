// Motion effects for the landing page. Loaded after app.js, so nothing here blocks the hero.
// Rules: animate transform and opacity only; run requestAnimationFrame loops only while something
// is moving or in view; with prefers-reduced-motion, do only the calm parts (no parallax, no
// cursor effects, no typing).

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const onIdle = (fn) => ('requestIdleCallback' in window ? requestIdleCallback(fn, { timeout: 2500 }) : setTimeout(fn, 1200));
const visible = (node, cb, opts = {}) => {
  const io = new IntersectionObserver((es) => { for (const e of es) cb(e.isIntersecting, e); }, opts);
  io.observe(node);
  return io;
};

export function start({ reducedMotion: RM = false } = {}) {
  const FINE = matchMedia('(hover: hover) and (pointer: fine)').matches;
  chat(RM);
  counters(RM);
  howSteps(RM);
  mobileBar();
  if (!RM) { sparkles(); parallax(); }
  if (FINE && !RM) { cursor(); magnetic(); tilt(); gridRipple(); }
  onIdle(() => import('./crystal.js').then((m) => m.mount($('.crystal-slot'), { reducedMotion: RM, fine: FINE })).catch(() => {}));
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
        if (p < 1) requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    }, { threshold: 0.6 });
  }
}

// ---------- how it works: a sticky stage that steps through 1, 2, 3 as you scroll ----------
function howSteps(RM) {
  const sec = $('.how'), track = $('.how-track');
  if (!sec || !track || RM) return;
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
  const onScroll = () => { if (live && !ticking) { ticking = true; requestAnimationFrame(update); } };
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
  addEventListener('scroll', () => { if (live && !ticking) { ticking = true; requestAnimationFrame(update); } }, { passive: true });
}

// ---------- cursor: a glowing ring with a short trail, and a soft spotlight ----------
function cursor() {
  document.body.classList.add('has-cursor');
  const layer = $('.fx-layer'), ring = $('.cur-ring'), spot = $('.spot');
  const N = 7, trail = [];
  for (let i = 0; i < N; i++) {
    const d = document.createElement('span');
    d.className = 'trail';
    d.style.opacity = String((1 - i / N) * 0.5);
    d.style.scale = String(1 - i / (N + 2));
    layer.append(d);
    trail.push({ el: d, x: -100, y: -100 });
  }
  let mx = -100, my = -100, rx = -100, ry = -100, sx = -100, sy = -100, last = 0, running = false;
  const loop = (t) => {
    rx += (mx - rx) * 0.28; ry += (my - ry) * 0.28;
    sx += (mx - sx) * 0.1; sy += (my - sy) * 0.1;
    ring.style.transform = `translate3d(${rx}px, ${ry}px, 0)`;
    spot.style.transform = `translate3d(${sx}px, ${sy}px, 0)`;
    let px = mx, py = my;
    for (const p of trail) {
      p.x += (px - p.x) * 0.45; p.y += (py - p.y) * 0.45;
      p.el.style.transform = `translate3d(${p.x}px, ${p.y}px, 0)`;
      px = p.x; py = p.y;
    }
    if (t - last < 1200) requestAnimationFrame(loop); else running = false;
  };
  addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse') return;
    mx = e.clientX; my = e.clientY; last = performance.now();
    layer.style.opacity = '1';
    if (!running) { running = true; requestAnimationFrame(loop); }
  }, { passive: true });
  document.addEventListener('pointerover', (e) => {
    ring.classList.toggle('big', !!e.target.closest?.('a, button, [data-magnetic], summary, label.check'));
  });
  document.documentElement.addEventListener('pointerleave', () => { layer.style.opacity = '0'; });
}

// ---------- magnetic buttons: they lean toward the pointer ----------
function magnetic() {
  const els = $$('[data-magnetic]');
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
  addEventListener('pointermove', (e) => { ex = e.clientX; ey = e.clientY; if (!frame) frame = requestAnimationFrame(apply); }, { passive: true });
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

// ---------- hero grid: points near the pointer light up and ripple outward ----------
function gridRipple() {
  const hero = $('.hero'), cv = $('.grid-canvas');
  if (!hero || !cv) return;
  const ctx = cv.getContext('2d');
  const G = 44, R = 190;
  let w = 0, h = 0, dpr = 1, mx = -999, my = -999, last = -1e9, running = false, live = true;
  const waves = [];
  const size = () => {
    dpr = Math.min(2, devicePixelRatio || 1);
    w = cv.clientWidth; h = cv.clientHeight;
    cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };
  size();
  addEventListener('resize', size, { passive: true });
  const draw = (t) => {
    ctx.clearRect(0, 0, w, h);
    const fade = clamp(1 - (t - last) / 1400, 0, 1);
    for (let i = waves.length - 1; i >= 0; i--) if (t - waves[i].t0 > 1300) waves.splice(i, 1);
    if (fade > 0 || waves.length) {
      const x0 = Math.max(0, Math.floor((mx - R) / G)) * G, x1 = Math.min(w, mx + R);
      const y0 = Math.max(0, Math.floor((my - R) / G)) * G, y1 = Math.min(h, my + R);
      for (let x = x0; x <= x1; x += G) {
        for (let y = y0; y <= y1; y += G) {
          const dx = x - mx, dy = y - my, d = Math.hypot(dx, dy);
          if (d > R) continue;
          const f = (1 - d / R) * fade;
          const wob = Math.sin(d / 22 - t / 160) * 5 * f;
          const ux = d ? dx / d : 0, uy = d ? dy / d : 0;
          ctx.globalAlpha = 0.25 + f * 0.75;
          ctx.fillStyle = f > 0.55 ? '#ffffff' : '#22D3EE';
          ctx.beginPath(); ctx.arc(x + ux * wob, y + uy * wob, 1 + f * 2.2, 0, Math.PI * 2); ctx.fill();
        }
      }
      for (const wv of waves) {
        const p = (t - wv.t0) / 1300;
        ctx.globalAlpha = (1 - p) * 0.6;
        ctx.strokeStyle = '#22D3EE'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(wv.x, wv.y, 20 + p * 260, 0, Math.PI * 2); ctx.stroke();
      }
      ctx.globalAlpha = 1;
      requestAnimationFrame(draw);
    } else { running = false; }
  };
  const kick = () => { if (!running && live) { running = true; requestAnimationFrame(draw); } };
  hero.addEventListener('pointermove', (e) => {
    const r = cv.getBoundingClientRect();
    mx = e.clientX - r.left; my = e.clientY - r.top; last = performance.now();
    kick();
  }, { passive: true });
  hero.addEventListener('pointerdown', (e) => {
    const r = cv.getBoundingClientRect();
    waves.push({ x: e.clientX - r.left, y: e.clientY - r.top, t0: performance.now() });
    last = performance.now(); kick();
  });
  visible(hero, (on) => { live = on; });
}
