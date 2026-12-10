// The floating nav: sliding glass highlight, active-section dot, shrink on scroll, scroll progress,
// hide on fast scroll down, and the phone menu. Scroll work runs in the shared frame loop and
// reads one number (scrollY); everything visual moves with transform or opacity.
import { tick } from './ticker.js';

export function initNav({ reducedMotion: RM = false } = {}) {
  const bar = document.getElementById('topbar');
  if (!bar) return;
  const pill = bar.querySelector('.nav-pill');
  const links = [...bar.querySelectorAll('.nav-links a')];
  const glide = bar.querySelector('.nav-glide');
  const [gl, gm, gr] = glide ? glide.children : [];

  // ---- sliding highlight: glides to the hovered or focused link, rests on the active one ----
  let active = null, shown = null;
  const moveTo = (a) => {
    if (!glide) return;
    if (!a) { glide.classList.remove('on'); shown = null; return; }
    const x = a.offsetLeft, w = a.offsetWidth, cap = 20;
    glide.style.transform = `translateX(${x}px)`;
    gm.style.transform = `scaleX(${Math.max(0, w - 2 * cap + 2) / 100})`;
    gr.style.transform = `translateX(${w - cap}px)`;
    if (!shown) {
      // first appearance: place it without sliding in from the left edge
      for (const n of [glide, gm, gr]) n.style.transition = 'none';
      void glide.offsetWidth;
      for (const n of [glide, gm, gr]) n.style.transition = '';
    }
    glide.classList.add('on');
    shown = a;
  };
  for (const a of links) {
    a.addEventListener('pointerenter', () => moveTo(a));
    a.addEventListener('focus', () => moveTo(a));
  }
  const nav = bar.querySelector('.nav-links');
  nav?.addEventListener('pointerleave', () => moveTo(active));
  nav?.addEventListener('focusout', (e) => { if (!nav.contains(e.relatedTarget)) moveTo(active); });

  // ---- active section ----
  const byId = new Map(links.map((a) => [a.hash.slice(1), a]));
  const sections = [...byId.keys()].map((id) => document.getElementById(id)).filter(Boolean);
  const inView = new Set();
  const setActive = () => {
    // the visible section that is highest on the page wins
    const id = sections.find((s) => inView.has(s))?.id;
    const a = id ? byId.get(id) : null;
    if (a === active) return;
    active?.classList.remove('on'); active?.removeAttribute('aria-current');
    active = a;
    if (a) { a.classList.add('on'); a.setAttribute('aria-current', 'true'); }
    if (!nav?.matches(':hover') && !nav?.contains(document.activeElement)) moveTo(active);
  };
  if ('IntersectionObserver' in window && sections.length) {
    const io = new IntersectionObserver((es) => {
      for (const e of es) e.isIntersecting ? inView.add(e.target) : inView.delete(e.target);
      setActive();
    }, { rootMargin: '-35% 0px -60% 0px' });
    sections.forEach((s) => io.observe(s));
  }

  // ---- scroll: shrink into denser glass, progress fallback, hide on fast scroll down ----
  const progress = bar.querySelector('.nav-progress i');
  const cssProgress = CSS.supports?.('animation-timeline: scroll()');
  let lastY = scrollY, queued = false, hidden = false, jumpUntil = 0;
  // a scroll the visitor started from an in-page link is not a reason to hide the bar
  document.addEventListener('click', (e) => { if (e.target.closest?.('a[href^="#"]')) jumpUntil = performance.now() + 1600; });
  const onFrame = () => {
    queued = false;
    const y = scrollY, dy = y - lastY;
    lastY = y;
    bar.classList.toggle('scrolled', y > 24);
    if (!cssProgress && progress) {
      const max = document.documentElement.scrollHeight - innerHeight;
      progress.style.setProperty('--p', max > 0 ? (y / max).toFixed(4) : '0');
    }
    const busy = document.body.classList.contains('menu-open') || bar.contains(document.activeElement);
    // hide only on a quick move down, well past the hero; any move up brings it back
    if (!busy && dy > 14 && y > innerHeight * 0.6 && performance.now() > jumpUntil) hidden = true;
    else if (dy < -4 || y < 80 || busy) hidden = false;
    bar.classList.toggle('away', hidden && !RM);
    return false;
  };
  addEventListener('scroll', () => { if (!queued) { queued = true; tick(onFrame); } }, { passive: true });
  bar.addEventListener('focusin', () => bar.classList.remove('away'));
  onFrame();

  // ---- magnetic "Free check" (fine pointers only) ----
  const cta = bar.querySelector('.nav-cta');
  if (cta && !RM && matchMedia('(hover: hover) and (pointer: fine)').matches) {
    let mx = 0, my = 0, q = false;
    const pull = () => {
      q = false;
      const r = cta.getBoundingClientRect();
      const dx = mx - (r.left + r.width / 2), dy = my - (r.top + r.height / 2);
      const near = Math.hypot(dx, dy) < r.width / 2 + 50;
      cta.style.translate = near ? `${(dx * 0.2).toFixed(1)}px ${(dy * 0.28).toFixed(1)}px` : '';
      return false;
    };
    pill.addEventListener('pointermove', (e) => { mx = e.clientX; my = e.clientY; if (!q) { q = true; tick(pull); } }, { passive: true });
    pill.addEventListener('pointerleave', () => { cta.style.translate = ''; });
  }

  // ---- phone menu ----
  const btn = bar.querySelector('.menu-btn'), sheet = document.getElementById('menu');
  if (!btn || !sheet) return;
  btn.hidden = false;
  const outside = [document.getElementById('main'), document.querySelector('.site-footer'), document.getElementById('mobile-bar')].filter(Boolean);
  // After the next paint: lets a tap answer at once (the X and the sheet appear in the very next
  // frame), and does the heavier page-wide work (inert, scroll lock) right after.
  const afterPaint = (fn) => requestAnimationFrame(() => setTimeout(fn, 0));
  let gen = 0;
  const setOpen = (open, { focus = true } = {}) => {
    const my = ++gen;
    btn.setAttribute('aria-expanded', String(open));
    btn.querySelector('.sr-only').textContent = open ? 'Close menu' : 'Menu';
    if (open) {
      sheet.hidden = false;
      if (focus) sheet.querySelector('a')?.focus({ preventScroll: true });
      // the closed state paints first, then the links stagger in
      requestAnimationFrame(() => requestAnimationFrame(() => { if (my === gen) sheet.classList.add('open'); }));
    } else {
      sheet.classList.remove('open');
      setTimeout(() => { if (my === gen) sheet.hidden = true; }, RM ? 0 : 360);
      if (focus) btn.focus({ preventScroll: true });
    }
    afterPaint(() => {
      if (my !== gen) return;
      document.body.classList.toggle('menu-open', open);
      for (const n of outside) n.inert = open;
    });
  };
  btn.addEventListener('click', () => setOpen(btn.getAttribute('aria-expanded') !== 'true'));
  sheet.addEventListener('click', (e) => {
    const a = e.target.closest('a');
    if (!a) return;
    const target = a.hash && document.getElementById(a.hash.slice(1));
    setOpen(false, { focus: false });
    if (!target) return;
    // close now, jump on the next frame: the tap answers at once instead of waiting for the scroll
    e.preventDefault();
    afterPaint(() => {
      history.pushState(null, '', a.hash);
      target.scrollIntoView({ behavior: RM ? 'auto' : 'smooth', block: 'start' });
    });
  });
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && btn.getAttribute('aria-expanded') === 'true') setOpen(false); });
  // keep keyboard focus inside the open menu (its links, then the close button)
  sheet.addEventListener('keydown', (e) => {
    if (e.key !== 'Tab') return;
    const items = [...sheet.querySelectorAll('a')];
    if (e.shiftKey && document.activeElement === items[0]) { e.preventDefault(); btn.focus(); }
    else if (!e.shiftKey && document.activeElement === items.at(-1)) { e.preventDefault(); btn.focus(); }
  });
  matchMedia('(min-width: 900px)').addEventListener('change', (m) => { if (m.matches) setOpen(false, { focus: false }); });
}
