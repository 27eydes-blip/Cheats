// Gleyde AI Visibility: core page script (nav, forms, buttons). Small on purpose: the scan experience
// (scan.js), the motion effects (fx.js) and the 3D gem (gem/client.js, which starts a Web Worker)
// load on their own, after the page is interactive, so the hero is usable at once.
// All data is rendered with textContent (never innerHTML), so nothing a website or visitor sends can
// inject markup. Built into public/build/ by scripts/build.mjs.
import { initNav } from './nav.js';
import { isLite } from './quality.js';

const root = document.documentElement;
// switch on the deferred stylesheet (loaded with media="print" so it never blocks the first paint)
for (const l of document.querySelectorAll('link[data-defer]')) l.media = 'all';
root.classList.add('fx');
const RM = matchMedia('(prefers-reduced-motion: reduce)').matches;
const LITE = isLite();
root.classList.toggle('lite', LITE);
initNav({ reducedMotion: RM });

const $ = (s, r = document) => r.querySelector(s);
const el = (tag, attrs = {}, ...kids) => {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'class') n.className = v; else if (k === 'text') n.textContent = v; else n.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kids.flat()) if (k != null) n.append(k.nodeType ? k : document.createTextNode(String(k)));
  return n;
};

const STATES = 'AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY'.split(' ');
const INDUSTRIES = ['Plumber', 'HVAC', 'Electrician', 'Roofer', 'General contractor', 'Landscaping', 'Pest control', 'Cleaning service', 'Garage door repair', 'Pool service',
  'Dentist', 'Chiropractor', 'Med spa', 'Physical therapy', 'Veterinarian', 'Law firm', 'Accountant', 'Insurance agency', 'Real estate agent', 'Auto repair', 'Restaurant', 'Hair salon', 'Gym', 'Moving company'];

const year = $('#year');
if (year) year.textContent = String(new Date().getFullYear());

// ---------- buttons: shine layer, click ripple ----------
for (const b of document.querySelectorAll('.btn-mega')) {
  b.prepend(el('span', { class: 'sheen', 'aria-hidden': 'true' }), el('span', { class: 'ripple-box', 'aria-hidden': 'true' }));
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-ripple], .btn, .btn-mega, .nav-cta');
  if (!b || RM) return;
  const r = b.getBoundingClientRect();
  const host = b.querySelector(':scope > .ripple-box') || b;
  const dot = el('span', { class: 'ripple', 'aria-hidden': 'true' });
  // keyboard clicks have no pointer position: ripple from the centre
  const x = e.clientX || r.left + r.width / 2, y = e.clientY || r.top + r.height / 2;
  dot.style.left = `${x - r.left}px`; dot.style.top = `${y - r.top}px`;
  host.append(dot);
  setTimeout(() => dot.remove(), 750);
  if (b.classList.contains('btn-mega')) {
    const ring = el('span', { class: 'ring-burst', 'aria-hidden': 'true' });
    b.append(ring);
    setTimeout(() => ring.remove(), 650);
  }
});

async function postJson(url, data) {
  const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) });
  let body = null;
  try { body = await r.json(); } catch { /* not JSON */ }
  return { status: r.status, body: body || { ok: false, error: 'The server did not answer properly. Please try again.' } };
}

function showErrors(prefix, form, errors) {
  for (const f of form.querySelectorAll('[aria-invalid]')) f.removeAttribute('aria-invalid');
  for (const p of form.querySelectorAll('.field-error')) p.textContent = '';
  let first = null;
  for (const [k, msg] of Object.entries(errors || {})) {
    const input = form.querySelector(`[name="${k}"]`);
    const out = $(`#${prefix}-${k}-err`);
    if (out) out.textContent = msg;
    if (input) {
      input.setAttribute('aria-invalid', 'true');
      if (out && !(input.getAttribute('aria-describedby') || '').includes(out.id)) input.setAttribute('aria-describedby', [input.getAttribute('aria-describedby'), out.id].filter(Boolean).join(' '));
      first = first || input;
    }
  }
  if (first) first.focus();
}

// ---------- the free check ----------
const form = $('#audit-form');
const loadScan = () => import('./scan.js');
if (form) {
  const st = $('#a-state');
  for (const s of STATES) st.append(el('option', { value: s, text: s }));
  const dl = $('#industries');
  for (const i of INDUSTRIES) dl.append(el('option', { value: i }));
  const consent = $('#a-consent'), contact = $('#a-contact');
  consent.addEventListener('change', () => { contact.hidden = !consent.checked; });

  // fetch the scan module early, as soon as the form is close or touched
  const warm = () => { loadScan().catch(() => {}); };
  form.addEventListener('focusin', warm, { once: true });
  if ('IntersectionObserver' in window) {
    const io = new IntersectionObserver((es) => { if (es.some((x) => x.isIntersecting)) { warm(); io.disconnect(); } }, { rootMargin: '600px' });
    io.observe(form);
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    const data = Object.fromEntries(fd.entries());
    data.consent = consent.checked;
    const local = {};
    if ((data.name || '').trim().length < 2) local.name = 'Enter your business name.';
    if ((data.city || '').trim().length < 2) local.city = 'Enter the city you serve.';
    if ((data.industry || '').trim().length < 2) local.industry = 'Enter your industry.';
    if ((data.url || '').trim().length < 4) local.url = 'Enter your website address.';
    showErrors('a', form, local);
    if (Object.keys(local).length) return;

    const btn = $('#a-submit'), status = $('#a-status'), results = $('#a-results');
    btn.disabled = true;
    status.className = 'form-status';
    status.textContent = 'Scanning your website. This takes about 30 seconds.';
    const req = postJson('/api/audit', data);
    let mod = null, ui = null;
    try { mod = await loadScan(); ui = mod.open({ url: data.url, name: data.name }); } catch { /* the plain status line still works */ }
    let res;
    try { res = await req; } catch {
      ui?.fail('We could not reach our server. Check your connection and try again.');
      status.textContent = 'We could not reach our server. Check your connection and try again.';
      status.classList.add('error');
      btn.disabled = false;
      return;
    }
    btn.disabled = false;
    const body = res.body;
    if (body.errors) {
      ui?.close();
      showErrors('a', form, body.errors);
      status.textContent = 'Please check the highlighted fields.'; status.classList.add('error');
      return;
    }
    if (!body.ok || !mod) {
      // the site could not be checked (blocked, unreadable, unreachable, rate limit): explain it in
      // the takeover, with a way to try another address; the status line keeps the same message
      ui?.fail(body.error || 'The check could not finish. Please try again.');
      status.textContent = body.error || 'The check could not finish. Please try again.'; status.classList.add('error');
      return;
    }
    results.hidden = true;
    mod.renderResults(results, body, { onBook: () => book(body) });
    status.textContent = body.result.score === null ? 'Check finished, but too few checks could run to give a score.' : `Check finished. Your score is ${body.result.score} out of 100.`;
    status.classList.add('ok');
    ui?.play(body, { onBook: () => book(body) });
  });
}

// "Book my free walkthrough": fill in the contact form with what we know, then go there
function book(body) {
  const r = body.result;
  const set = (id, v) => { const f = $(id); if (f && !f.value) f.value = v; };
  set('#c-business', r.input.name);
  set('#c-name', ($('#a-cname') || {}).value || '');
  set('#c-email', ($('#a-email') || {}).value || '');
  set('#c-phone', ($('#a-phone') || {}).value || '');
  set('#c-message', `Hi Sam and Tristan, I ran the free AI Visibility Check for ${r.input.name} in ${r.input.city}${r.score === null ? '' : ` (score ${r.score}/100)`}. I'd like to book the free 15-minute walkthrough. Report: ${location.origin}${body.reportUrl}`);
  const c = $('#contact');
  c.scrollIntoView({ behavior: RM ? 'auto' : 'smooth', block: 'start' });
  const first = ['#c-name', '#c-email', '#c-message'].map((s) => $(s)).find((f) => f && !f.value) || $('#c-message');
  setTimeout(() => first.focus({ preventScroll: true }), RM ? 0 : 500);
}

// ---------- contact ----------
const cform = $('#contact-form');
if (cform) {
  cform.addEventListener('submit', async (e) => {
    e.preventDefault();
    const status = $('#c-status');
    const data = Object.fromEntries(new FormData(cform).entries());
    status.className = 'form-status';
    const local = {};
    if ((data.name || '').trim().length < 2) local.name = 'Enter your name.';
    if (!/^\S+@\S+\.\S+$/.test(data.email || '')) local.email = 'Enter a valid email address.';
    if ((data.message || '').trim().length < 10) local.message = 'Tell us a little more (at least 10 characters).';
    showErrors('c', cform, local);
    if (Object.keys(local).length) return;
    const btn = cform.querySelector('button');
    btn.disabled = true;
    try {
      const { body } = await postJson('/api/contact', data);
      if (body.errors) { showErrors('c', cform, body.errors); return; }
      if (!body.ok) { status.textContent = body.error; status.classList.add('error'); return; }
      cform.reset();
      status.textContent = 'Thank you. Your message is on its way, and we usually reply within one business day.';
      status.classList.add('ok');
    } catch {
      status.textContent = 'We could not reach our server. Email us at gleydetech@gmail.com instead.';
      status.classList.add('error');
    } finally { btn.disabled = false; }
  });
}

// ---------- scroll reveals (here, not in fx.js, so content can never stay hidden) ----------
const revealables = document.querySelectorAll('[data-reveal], .mask');
if ('IntersectionObserver' in window) {
  const io = new IntersectionObserver((es) => {
    for (const x of es) {
      if (!x.isIntersecting) continue;
      const n = x.target;
      // stagger siblings that arrive together
      const sibs = [...n.parentElement.children].filter((c) => c.hasAttribute('data-reveal'));
      const i = Math.max(0, sibs.indexOf(n));
      if (!RM && i) { n.style.transitionDelay = `${Math.min(i, 6) * 70}ms`; setTimeout(() => { n.style.transitionDelay = ''; }, 1400); }
      n.classList.add('in');
      io.unobserve(n);
    }
  }, { rootMargin: '0px 0px -8% 0px', threshold: 0.12 });
  for (const n of revealables) io.observe(n);
} else {
  for (const n of revealables) n.classList.add('in');
}

// ---------- motion effects and the live gem: loaded after the page is interactive ----------
const afterLoad = (fn) => {
  const idle = () => ('requestIdleCallback' in window ? requestIdleCallback(fn, { timeout: 3000 }) : setTimeout(fn, 400));
  document.readyState === 'complete' ? idle() : addEventListener('load', idle, { once: true });
};
if (document.body.classList.contains('home')) {
  import('./fx.js').then((m) => m.start({ reducedMotion: RM })).catch(() => {});
  // the still gem image is already showing; the live 3D stone replaces it only where it will run
  // smoothly (not in light mode, and not with reduced motion, where a still stone is the point)
  if (!RM && !LITE) afterLoad(() => import('./gem/client.js').then((m) => m.mountGem(document.querySelector('.gem-slot'))).catch(() => {}));
}

// ---------- Core Web Vitals in the console, during development only ----------
if (/^(localhost|127\.0\.0\.1)$/.test(location.hostname)) {
  import('./vitals.js').then((m) => m.report()).catch(() => {});
}
