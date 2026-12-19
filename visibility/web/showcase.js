// "What you see" showcase on the home page (#showcase): tabs, a before/after slider, screenshots that
// open zoomed, and numbers that count up. Without this script the section still shows everything
// (all panels stacked, before and after side by side). Loaded on its own by app.js.
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const ease = (t) => 1 - (1 - t) ** 3;

export function initShowcase(root, { reducedMotion: RM = false } = {}) {
  if (!root || root.classList.contains('on')) return;
  root.classList.add('on');
  const tabs = [...root.querySelectorAll('.sc-tab')];
  const panels = [...root.querySelectorAll('.sc-panel')];
  const pill = root.querySelector('.sc-pill');
  const path = root.querySelector('.sc-path');
  let cur = 0;

  // ---------- tabs ----------
  const placePill = () => {
    const t = tabs[cur];
    pill.style.setProperty('--x', `${t.offsetLeft}px`);
    pill.style.setProperty('--w', `${t.offsetWidth}px`);
  };
  const show = (i, focus = false) => {
    cur = (i + tabs.length) % tabs.length;
    tabs.forEach((t, k) => { t.setAttribute('aria-selected', String(k === cur)); t.tabIndex = k === cur ? 0 : -1; });
    panels.forEach((p, k) => { p.classList.toggle('active', k === cur); p.inert = k !== cur; });
    placePill();
    if (path) {
      path.textContent = panels[cur].dataset.path || '';
      path.classList.remove('swap'); void path.offsetWidth; path.classList.add('swap');
    }
    if (focus) tabs[cur].focus();
    measure();
  };
  tabs.forEach((t, k) => t.addEventListener('click', () => show(k)));
  root.querySelector('.sc-tabs').addEventListener('keydown', (e) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (step) { e.preventDefault(); show(cur + step, true); }
    else if (e.key === 'Home') { e.preventDefault(); show(0, true); }
    else if (e.key === 'End') { e.preventDefault(); show(tabs.length - 1, true); }
  });

  // ---------- before / after ----------
  const cmp = root.querySelector('.cmp');
  const range = root.querySelector('.cmp-range');
  let sweep = 0;
  const setPos = (v) => {
    v = clamp(v, 0, 100);
    cmp.style.setProperty('--pos', `${v}%`);
    range.value = String(Math.round(v));
    range.setAttribute('aria-valuetext', `${Math.round(100 - v)}% December showing`);
    cmp.classList.toggle('near-l', v < 18);
    cmp.classList.toggle('near-r', v > 82);
  };
  const stopSweep = () => { if (sweep) cancelAnimationFrame(sweep); sweep = 0; };
  const fromPointer = (e) => { const r = cmp.getBoundingClientRect(); setPos(((e.clientX - r.left) / r.width) * 100); };
  let drag = false, startX = 0, startY = 0, decided = false;
  cmp.addEventListener('pointerdown', (e) => {
    stopSweep(); drag = true; decided = e.pointerType === 'mouse'; startX = e.clientX; startY = e.clientY;
    if (decided) { cmp.setPointerCapture(e.pointerId); cmp.classList.add('dragging'); fromPointer(e); }
  });
  cmp.addEventListener('pointermove', (e) => {
    if (!drag) return;
    if (!decided) {
      const dx = Math.abs(e.clientX - startX), dy = Math.abs(e.clientY - startY);
      if (dx < 6 && dy < 6) return;
      decided = true;
      if (dy > dx) { drag = false; return; } // a vertical swipe scrolls the page
      cmp.setPointerCapture(e.pointerId); cmp.classList.add('dragging');
    }
    fromPointer(e);
  });
  const end = (e) => {
    if (drag && !decided && e.type === 'pointerup') fromPointer(e); // a tap jumps there
    drag = false; cmp.classList.remove('dragging');
  };
  cmp.addEventListener('pointerup', end);
  cmp.addEventListener('pointercancel', end);
  range.addEventListener('input', () => { stopSweep(); setPos(Number(range.value)); });
  setPos(50);
  // a short hint the first time it comes into view: the line glides across and back
  if (!RM && 'IntersectionObserver' in window) {
    const io = new IntersectionObserver((es) => {
      if (!es.some((x) => x.isIntersecting)) return;
      io.disconnect();
      const keys = [[0, 50], [700, 80], [1500, 22], [2200, 50]];
      let t0 = 0;
      const tick = (now) => {
        t0 ||= now;
        const t = now - t0;
        const k = keys.findIndex(([at]) => at > t);
        if (k === -1) { setPos(50); sweep = 0; return; }
        const [a, va] = keys[k - 1], [b, vb] = keys[k];
        const f = (t - a) / (b - a);
        setPos(va + (vb - va) * (f < .5 ? 4 * f * f * f : 1 - (-2 * f + 2) ** 3 / 2));
        sweep = requestAnimationFrame(tick);
      };
      setTimeout(() => { if (panels[0].classList.contains('active')) sweep = requestAnimationFrame(tick); }, 500);
    }, { threshold: 0.55 });
    io.observe(cmp);
  }

  // ---------- long screenshots: how far to scroll on hover ----------
  function measure() {
    for (const a of root.querySelectorAll('.sc-shot')) {
      const img = a.querySelector('img');
      if (!a.clientHeight || !img.offsetHeight) continue;
      a.style.setProperty('--shift', `${Math.min(0, a.clientHeight - img.offsetHeight)}px`);
    }
  }
  for (const img of root.querySelectorAll('.sc-shot img')) img.addEventListener('load', measure);
  addEventListener('resize', () => { placePill(); measure(); }, { passive: true });

  // ---------- open a screenshot zoomed ----------
  for (const a of root.querySelectorAll('[data-zoom]')) {
    a.addEventListener('click', (e) => {
      if (e.metaKey || e.ctrlKey || e.shiftKey || typeof HTMLDialogElement !== 'function') return;
      e.preventDefault();
      const d = document.createElement('dialog');
      d.className = 'sc-zoom';
      d.setAttribute('aria-label', 'Example screenshot');
      const close = document.createElement('button');
      close.type = 'button'; close.className = 'sc-close'; close.setAttribute('aria-label', 'Close');
      const ns = 'http://www.w3.org/2000/svg';
      const svg = document.createElementNS(ns, 'svg'); svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('aria-hidden', 'true');
      const pth = document.createElementNS(ns, 'path'); pth.setAttribute('d', 'M6 6l12 12M18 6 6 18'); svg.append(pth); close.append(svg);
      const src = a.querySelector('img');
      const img = document.createElement('img');
      img.src = a.href; img.alt = src.alt; img.width = src.width; img.height = src.height;
      d.append(close, img);
      document.body.append(d);
      const shut = () => {
        if (d.classList.contains('closing')) return;
        if (RM) { d.close(); return; }
        d.classList.add('closing');
        setTimeout(() => d.close(), 210);
      };
      close.addEventListener('click', shut);
      d.addEventListener('click', (ev) => { if (ev.target === d) shut(); });
      d.addEventListener('cancel', (ev) => { ev.preventDefault(); shut(); });
      d.addEventListener('close', () => { d.remove(); a.focus({ preventScroll: true }); });
      d.showModal();
      close.focus();
    });
  }

  // ---------- numbers count up when they come into view ----------
  const nums = [...root.querySelectorAll('[data-count-to]')];
  if (!RM && nums.length && 'IntersectionObserver' in window) {
    for (const n of nums) n.textContent = n.dataset.countFrom;
    const io = new IntersectionObserver((es) => {
      for (const x of es) {
        if (!x.isIntersecting) continue;
        io.unobserve(x.target);
        const n = x.target, from = Number(n.dataset.countFrom), to = Number(n.dataset.countTo);
        const delay = nums.indexOf(n) * 150;
        let t0 = 0;
        const tick = (now) => {
          t0 ||= now + delay;
          const f = clamp((now - t0) / 1400, 0, 1);
          n.textContent = String(Math.round(from + (to - from) * ease(f)));
          if (f < 1) requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      }
    }, { threshold: 0.3 });
    for (const n of nums) io.observe(n);
  }

  show(0);
  // the pill needs the final font sizes: place it again once the web fonts are in
  document.fonts?.ready.then(placePill).catch(() => {});
}
