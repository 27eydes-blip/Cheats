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
    root.dispatchEvent(new CustomEvent('sc-show', { detail: cur }));
  };
  tabs.forEach((t, k) => t.addEventListener('click', () => show(k)));
  root.querySelector('.sc-tabs').addEventListener('keydown', (e) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (step) { e.preventDefault(); show(cur + step, true); }
    else if (e.key === 'Home') { e.preventDefault(); show(0, true); }
    else if (e.key === 'End') { e.preventDefault(); show(tabs.length - 1, true); }
  });

  // ---------- before / after: two buttons (only when the page has a .cmp) ----------
  const cmp = root.querySelector('.cmp');
  if (cmp) {
    const btns = [...cmp.querySelectorAll('.cmp-btn')];
    let touched = false;
    const pick = (which) => {
      cmp.classList.toggle('show-after', which === 'after');
      for (const b of btns) b.setAttribute('aria-pressed', String(b.dataset.show === which));
    };
    for (const b of btns) b.addEventListener('click', () => { touched = true; pick(b.dataset.show); });
    pick('before');
    // the first time its tab is opened, flip to "after" once so people see the change
    const home = cmp.closest('.sc-panel');
    let flipped = false;
    const flip = () => {
      if (flipped || RM) return;
      flipped = true;
      setTimeout(() => { if (!touched && home?.classList.contains('active')) pick('after'); }, 1200);
    };
    root.addEventListener('sc-show', () => { if (home?.classList.contains('active')) flip(); });
    if (home?.classList.contains('active') && 'IntersectionObserver' in window) {
      const io = new IntersectionObserver((es) => { if (es.some((x) => x.isIntersecting)) { io.disconnect(); flip(); } }, { threshold: 0.55 });
      io.observe(cmp);
    }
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
