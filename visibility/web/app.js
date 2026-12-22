// Gleyde Marketing: core page script (nav, forms, buttons). Small on purpose: the scan experience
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

// the person check (off until its keys exist): only loaded once someone starts on a form
let pc = null;
const personCheck = () => (pc ||= import('./person-check.js'));
for (const f of document.querySelectorAll('#audit-form, #book-form')) f.addEventListener('focusin', () => { personCheck().then((m) => m.start(f)).catch(() => {}); }, { once: true });
const withToken = async (form, data) => { const personToken = await personCheck().then((m) => m.personToken(form)).catch(() => ''); return personToken ? { ...data, personToken } : data; };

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
    const req = postJson('/api/audit', await withToken(form, data));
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

// "Book my free walkthrough": fill in the booking form with what we know, then go there
function book(body) {
  const r = body.result;
  const set = (id, v) => { const f = $(id); if (f && !f.value) f.value = v; };
  set('#c-business', r.input.name);
  set('#c-name', ($('#a-cname') || {}).value || '');
  set('#c-email', ($('#a-email') || {}).value || '');
  set('#c-phone', ($('#a-phone') || {}).value || '');
  set('#c-message', `I ran the free AI Visibility Check for ${r.input.name} in ${r.input.city}${r.score === null ? '' : ` (score ${r.score}/100)`}. Report: ${location.origin}${body.reportUrl}`);
  const c = $('#book');
  c.scrollIntoView({ behavior: RM ? 'auto' : 'smooth', block: 'start' });
}

// ---------- New Year rate: once it ends, a page that was cached or left open shows only the full price ----------
// The Worker already strips the offer from fresh pages after the end (src/worker.js, endNewYearRate).
const promoEnds = Date.parse(($('[data-promo-ends]') || { dataset: {} }).dataset.promoEnds || '');
if (promoEnds && Date.now() >= promoEnds) {
  for (const x of document.querySelectorAll('[data-promo]')) x.remove();
  for (const x of document.querySelectorAll('[data-promo-was]')) x.removeAttribute('data-promo-was');
  for (const x of document.querySelectorAll('[data-after-promo]')) x.hidden = false;
}

// ---------- plans on phones and tablets: one plan at a time, picked from three equal buttons ----------
// Built here, so without JavaScript all three plans simply show one under another. On wide screens
// the buttons are hidden by CSS and the three cards sit side by side.
const plansList = $('.plans');
if (plansList) {
  const cards = [...plansList.querySelectorAll(':scope > .plan')];
  const tabs = el('div', { class: 'plan-tabs', role: 'group', 'aria-label': 'Choose a plan to view' });
  const show = (card) => {
    for (const c of cards) c.classList.toggle('on', c === card);
    for (const b of tabs.children) b.setAttribute('aria-pressed', String(b.dataset.plan === card.dataset.plan));
  };
  for (const c of cards) {
    const b = el('button', { type: 'button', class: 'plan-tab', 'data-plan': c.dataset.plan, 'aria-pressed': 'false', text: c.querySelector('h3').textContent });
    b.addEventListener('click', () => show(c));
    tabs.append(b);
  }
  plansList.before(tabs);
  plansList.classList.add('tabbed');
  show(cards.find((c) => c.classList.contains('rec')) || cards[0]);
}

// ---------- book a meeting ----------
const bform = $('#book-form');
if (bform) {
  const note = $('#slot-note'), daysBox = $('#slot-days'), timesBox = $('#slot-times'), status = $('#c-status');
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const dayFmt = new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
  const timeFmt = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit' });
  const longFmt = new Intl.DateTimeFormat('en-US', { weekday: 'long', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' });
  let days = new Map(), chosen = null, requestMode = false, loaded = false;

  // no open times (or they could not be loaded): the form becomes a plain request for a time
  const toRequest = (msg) => {
    requestMode = true; chosen = null;
    bform.classList.add('request');
    $('#slot-picker').classList.add('no-cal');
    cal.hidden = calDay.hidden = timesBox.hidden = true;
    note.textContent = msg;
    $('#book-title').textContent = 'Request a time';
    $('#c-message-label').textContent = 'What days and times work for you?';
    $('#c-message-hint').textContent = '';
    $('#book-btn-label').textContent = 'Request a meeting';
  };
  const cal = $('#slot-cal'), calDay = $('#cal-day');
  const key = (d) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
  const monthFmt = new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric' });
  const fullDayFmt = new Intl.DateTimeFormat('en-US', { weekday: 'long', month: 'long', day: 'numeric' });
  const pick = (btn, box) => { for (const x of box.querySelectorAll('button')) x.setAttribute('aria-pressed', String(x === btn)); };
  const showDay = (k, btn) => {
    pick(btn, daysBox);
    const list = days.get(k);
    calDay.textContent = `Open times on ${fullDayFmt.format(new Date(list[0].start))}`;
    calDay.hidden = false;
    timesBox.replaceChildren(...list.map((s) => {
      const b = el('button', { type: 'button', class: 'slot', 'aria-pressed': String(chosen === s.start), text: timeFmt.format(new Date(s.start)) });
      b.addEventListener('click', () => { chosen = s.start; pick(b, timesBox); $('#c-slot-err').textContent = ''; $('#book-btn-label').textContent = `Book ${dayFmt.format(new Date(s.start))}, ${timeFmt.format(new Date(s.start))}`; });
      return b;
    }));
    timesBox.hidden = false;
  };
  // a real calendar: whole weeks from this week to the last open day; days with no open time are greyed out
  const drawCalendar = () => {
    const all = [...days.values()].flat();
    const first = new Date(all[0].start), last = new Date(all[all.length - 1].start);
    const today = new Date();
    const from = new Date(today.getFullYear(), today.getMonth(), today.getDate() - today.getDay());
    const to = new Date(last.getFullYear(), last.getMonth(), last.getDate() + (6 - last.getDay()));
    const cells = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => el('span', { class: 'cal-head', 'aria-hidden': 'true', text: d }));
    let firstBtn = null, firstKey = null;
    for (let d = new Date(from); d <= to; d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1)) {
      const k = key(d), open = days.has(k);
      const b = el('button', { type: 'button', class: `cal-cell${k === key(today) ? ' today' : ''}`, 'aria-pressed': 'false', disabled: !open, 'aria-label': `${fullDayFmt.format(d)}${open ? '' : ', no open times'}`, text: String(d.getDate()) });
      if (open) { b.addEventListener('click', () => showDay(k, b)); if (!firstBtn) { firstBtn = b; firstKey = k; } }
      cells.push(b);
    }
    daysBox.replaceChildren(...cells);
    const m1 = monthFmt.format(first), m2 = monthFmt.format(last);
    $('#cal-month').textContent = m1 === m2 ? m1 : `${m1} to ${m2}`;
    cal.hidden = false;
    showDay(firstKey, firstBtn);
  };
  const loadSlots = async () => {
    try {
      const r = await fetch('/api/slots', { headers: { accept: 'application/json' } });
      const body = await r.json();
      if (!body.ok) throw new Error();
      days = new Map();
      for (const s of body.slots) { const k = key(new Date(s.start)); if (!days.has(k)) days.set(k, []); days.get(k).push(s); }
      if (!days.size) { toRequest('No open times are showing right now. Tell us what works for you and we will confirm a time by email.'); return; }
      chosen = null;
      note.textContent = `Calls are ${body.lengthMin} minutes, on Google Meet. ${body.minNoticeHours ? `Book at least ${body.minNoticeHours} hours ahead. ` : ''}Times are shown in your time zone${tz ? ` (${tz.replace(/_/g, ' ')})` : ''}.`;
      $('#book-btn-label').textContent = 'Book this time';
      drawCalendar();
    } catch { toRequest('We could not load the open times. Tell us what works for you and we will confirm a time by email.'); }
  };
  // load the open times soon after the page is usable, so the section has its full height
  // before anyone scrolls to it or past it (no jump when the calendar appears)
  const start = () => { if (!loaded) { loaded = true; loadSlots(); } };
  if ('requestIdleCallback' in window) requestIdleCallback(start, { timeout: 1200 }); else setTimeout(start, 400);

  const done = (body, data) => {
    const box = $('#book-done');
    const when = longFmt.format(new Date(body.startsAt));
    const icsUrl = URL.createObjectURL(new Blob([body.ics], { type: 'text/calendar' }));
    box.replaceChildren(
      el('h3', { class: 'form-title', text: 'You are booked.' }),
      el('p', { class: 'book-when', text: when }),
      el('p', {}, 'Join the Google Meet call here at that time: ', el('a', { href: body.videoLink, target: '_blank', rel: 'noopener noreferrer', text: body.videoLink })),
      el('p', { text: body.emailed ? `We sent the details to ${data.email}. Reply to that email if you need a different time.` : 'Please save the link above. Sam or Tristan will also email you to confirm.' }),
      el('div', { class: 'actions start' },
        el('a', { class: 'btn-ghost', href: icsUrl, download: 'gleyde-marketing-call.ics', text: 'Add to calendar' }),
        el('a', { class: 'btn-ghost', href: body.googleCalendar, target: '_blank', rel: 'noopener noreferrer', text: 'Add to Google Calendar' })));
    bform.hidden = true; $('#book-title').hidden = true; box.hidden = false; box.focus({ preventScroll: true });
  };

  bform.addEventListener('submit', async (e) => {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(bform).entries());
    status.className = 'form-status'; status.textContent = '';
    const local = {};
    if ((data.name || '').trim().length < 2) local.name = 'Enter your name.';
    if (!/^\S+@\S+\.\S+$/.test(data.email || '')) local.email = 'Enter a valid email address.';
    if (requestMode && (data.message || '').trim().length < 10) local.message = 'Tell us which days and times work (at least 10 characters).';
    if (!requestMode && !chosen) local.slot = 'Pick a time above.';
    showErrors('c', bform, local);
    if (Object.keys(local).length) return;
    const btn = bform.querySelector('button[type=submit]');
    btn.disabled = true;
    try {
      if (requestMode) {
        const { body } = await postJson('/api/contact', await withToken(bform, { ...data, message: `Meeting request. Times that work: ${data.message}` }));
        if (body.errors) { showErrors('c', bform, body.errors); return; }
        if (!body.ok) { status.textContent = body.error; status.classList.add('error'); return; }
        bform.reset();
        status.textContent = 'Thank you. We got your request and will email you to confirm a time, usually within one business day.';
        status.classList.add('ok');
        return;
      }
      const { body } = await postJson('/api/book', await withToken(bform, { ...data, startsAt: chosen, timezone: tz }));
      if (body.errors) { showErrors('c', bform, body.errors); return; }
      if (!body.ok) {
        status.textContent = body.error; status.classList.add('error');
        if (body.slotGone) await loadSlots();
        return;
      }
      if (body.fake) { bform.reset(); return; }
      done(body, data);
    } catch {
      status.textContent = 'We could not reach our server. Email us at info@gleydetechnologies.com instead.';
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
      // the delay is a CSS variable (--d) so parts inside the card (icons, bars) can follow it
      if (!RM && i) { n.style.setProperty('--d', `${Math.min(i, 6) * 80}ms`); setTimeout(() => { n.style.removeProperty('--d'); }, 1800); }
      n.classList.add('in');
      io.unobserve(n);
    }
  }, { rootMargin: '0px 0px -8% 0px', threshold: 0.12 });
  for (const n of revealables) io.observe(n);
} else {
  for (const n of revealables) n.classList.add('in');
}

// ---------- "What you see" showcase: loaded on its own ----------
const showcase = document.getElementById('showcase');
if (showcase) import('./showcase.js').then((m) => m.initShowcase(showcase, { reducedMotion: RM })).catch(() => {});

// ---------- motion effects: loaded after the page is interactive ----------
if (document.body.classList.contains('home')) {
  import('./fx.js').then((m) => m.start({ reducedMotion: RM })).catch(() => {});
}

// ---------- Core Web Vitals in the console, during development only ----------
if (/^(localhost|127\.0\.0\.1)$/.test(location.hostname)) {
  import('./vitals.js').then((m) => m.report()).catch(() => {});
}
