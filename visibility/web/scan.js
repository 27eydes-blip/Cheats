// The free check as a full-screen "scan": countdown, a scanner beam over a preview frame, each
// category revealed as a level, then the score reveal. Everything shown comes from the real result
// the server returned; nothing is simulated except the preview frame (labelled as such).
// Sound is off by default (toggle in the corner); phones vibrate lightly where supported.
// prefers-reduced-motion: no shake, no confetti, no flare, quicker reveal.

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
const svgEl = (tag, attrs = {}) => {
  const n = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  return n;
};
const RM = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

const CATS = [
  { key: 'crawl', name: 'Crawlability', says: ['Fetching your homepage…', 'Reading robots.txt rules for 8 crawlers…', 'Looking for your sitemap…', 'Timing the response…'] },
  { key: 'schema', name: 'Structured data', says: ['Reading structured data…', 'Looking for LocalBusiness markup…'] },
  { key: 'content', name: 'Content', says: ['Reading titles and headings…', 'Looking for service and area pages…'] },
  { key: 'nap', name: 'Business info', says: ['Comparing your name, address and phone…'] },
  { key: 'trust', name: 'Trust signals', says: ['Looking for reviews, licenses and contact details…'] },
];
const LABEL = { pass: 'Pass', warn: 'Warning', fail: 'Fail', skip: 'Not run' };
const ORDER = { fail: 0, warn: 1, pass: 2, skip: 3 };
export const TIERS = [
  { min: 85, name: 'Dominant', cls: 't3' },
  { min: 65, name: 'Visible', cls: 't2' },
  { min: 40, name: 'Barely There', cls: 't1' },
  { min: 0, name: 'Invisible', cls: 't0' },
];
export const tierOf = (n) => (n == null ? { name: 'Not scored', cls: 'tn' } : TIERS.find((t) => n >= t.min));

// ---------- sound (Web Audio, synthesized: no files to download). Off unless switched on. ----------
const sound = {
  on: localStorage.getItem('gv-sound') === 'on',
  ctx: null,
  ensure() {
    if (!this.on) return null;
    try {
      this.ctx = this.ctx || new (window.AudioContext || window.webkitAudioContext)();
      if (this.ctx.state === 'suspended') this.ctx.resume();
    } catch { this.ctx = null; }
    return this.ctx;
  },
  tone(freq, dur, { type = 'sine', vol = 0.05, at = 0, slide = 0 } = {}) {
    const c = this.ensure(); if (!c) return;
    const t = c.currentTime + at, o = c.createOscillator(), g = c.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(freq * slide, t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(c.destination); o.start(t); o.stop(t + dur + 0.02);
  },
  tick() { this.tone(1500, 0.04, { vol: 0.03 }); },
  thud() { this.tone(180, 0.18, { type: 'triangle', vol: 0.12, slide: 0.5 }); },
  whoosh() {
    const c = this.ensure(); if (!c) return;
    const len = 0.5, buf = c.createBuffer(1, c.sampleRate * len, c.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length);
    const src = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(), t = c.currentTime;
    src.buffer = buf; f.type = 'bandpass'; f.Q.value = 1.2;
    f.frequency.setValueAtTime(300, t); f.frequency.exponentialRampToValueAtTime(2600, t + len);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.09, t + 0.12); g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    src.connect(f).connect(g).connect(c.destination); src.start(t);
  },
  chime() { [784, 988, 1319, 1568].forEach((f, i) => this.tone(f, 0.7, { type: 'triangle', vol: 0.05, at: i * 0.09 })); },
  // countdown: each beat a step higher (3, 2, 1), with a soft drum under it
  beat(f) { this.thud(); this.tone(f, 0.24, { type: 'triangle', vol: 0.07 }); this.tone(f * 2, 0.12, { vol: 0.02, at: 0.01 }); },
  go() { this.whoosh(); [880, 1109, 1319, 1760].forEach((f, i) => this.tone(f, 0.55, { type: 'triangle', vol: 0.045, at: 0.04 + i * 0.05 })); },
  bonk() { this.tone(330, 0.2, { type: 'triangle', vol: 0.07, slide: 0.75 }); this.tone(247, 0.32, { type: 'triangle', vol: 0.07, at: 0.17, slide: 0.7 }); },
};

// true, plain facts shown while the server works (no claims about the visitor's site)
const FACTS = [
  'Fun fact: robots.txt is a plain text file that tells crawlers where they may go.',
  'Fun fact: ChatGPT search reads the web with its own crawler, OAI-SearchBot.',
  'Fun fact: ChatGPT, Perplexity and Claude each send a crawler with its own name.',
  'Fun fact: structured data is invisible to visitors, but machines read it.',
  'Fun fact: a sitemap is a list of your pages, written for crawlers.',
  'Fun fact: your name, address and phone (“NAP”) should match everywhere they appear.',
];
const buzz = (p) => { try { if (navigator.vibrate && !RM()) navigator.vibrate(p); } catch { /* not supported */ } };

// ---------- the takeover ----------
let current = null;

export function open({ url = '', name = '' } = {}) {
  current?.close({ quiet: true });
  const ov = $('#scan');
  const levels = $('.levels', ov), reveal = $('.reveal', ov), cd = $('.countdown b', ov);
  const live = $('#scan-live');
  const say = (t) => { if (live) live.textContent = t; };
  const sndBtn = $('#snd'), skipBtn = $('#scan-skip'), closeBtn = $('#scan-close');
  const outside = [...document.querySelectorAll('body > header, body > main, body > footer, #mobile-bar')];
  const opener = document.activeElement;
  const timers = new Map(); // timeout id -> resolve, so Skip and Close can end every pending wait at once
  let done = false, skipping = false, closed = false, stopped = false, result = null, onBook = null;
  const wait = (ms) => new Promise((res) => { if (skipping) return res(); const t = setTimeout(() => { timers.delete(t); res(); }, ms); timers.set(t, res); });
  const flush = () => { for (const [t, res] of timers) { clearTimeout(t); res(); } timers.clear(); };

  // reset
  ov.className = 'scan';
  reveal.hidden = true;
  $('.scan-fail', ov).hidden = true;
  $('.reveal-actions', ov).classList.remove('in');
  $('#tier').replaceChildren();
  $('#reveal-sub').textContent = '';
  $('#scan-live').textContent = '';
  $('#ring-n').textContent = '0';
  $('.ring .val', ov).style.strokeDashoffset = '590.6';
  skipBtn.hidden = false;
  let host = url;
  try { host = new URL(/^https?:\/\//i.test(url) ? url : `https://${url}`).host; } catch { /* keep as typed */ }
  $('.b-url', ov).textContent = host;
  levels.replaceChildren(...CATS.map((c, i) => el('li', { class: 'level', 'data-k': c.key },
    el('div', { class: 'lv-head' }, el('span', { class: 'lv-n', text: `Level ${i + 1}` }), el('span', { class: 'lv-name', text: c.name }), el('span', { class: 'lv-score', text: '' })),
    el('p', { class: 'lv-status', text: 'Waiting…' }),
    el('div', { class: 'lv-bar' }, el('span')),
    el('div', { class: 'chips' }))));
  sndBtn.setAttribute('aria-pressed', String(sound.on));
  $('.snd-label', sndBtn).textContent = sound.on ? 'Sound on' : 'Sound off';

  ov.hidden = false;
  if (!RM()) ov.classList.add('enter');
  document.body.classList.add('scan-open');
  for (const n of outside) n.inert = true;
  closeBtn.focus({ preventScroll: true });

  const onKey = (e) => {
    if (e.key === 'Escape') { e.preventDefault(); api.close(); }
    if (e.key === 'Tab') {
      const f = [...ov.querySelectorAll('button:not([hidden]), a[href]')].filter((x) => x.offsetParent !== null);
      if (!f.length) return;
      const i = f.indexOf(document.activeElement);
      if (e.shiftKey && i <= 0) { e.preventDefault(); f[f.length - 1].focus(); }
      else if (!e.shiftKey && i === f.length - 1) { e.preventDefault(); f[0].focus(); }
    }
  };
  const onSound = () => {
    sound.on = !sound.on;
    localStorage.setItem('gv-sound', sound.on ? 'on' : 'off');
    sndBtn.setAttribute('aria-pressed', String(sound.on));
    $('.snd-label', sndBtn).textContent = sound.on ? 'Sound on' : 'Sound off';
    if (sound.on) sound.chime();
  };
  const onSkip = () => { skipping = true; flush(); };
  const onClose = () => api.close();
  const onSee = () => { api.close({ to: '#a-results' }); };
  const onBookClick = (e) => { e.preventDefault(); api.close({ quiet: true }); onBook?.(); };
  document.addEventListener('keydown', onKey);
  sndBtn.addEventListener('click', onSound);
  skipBtn.addEventListener('click', onSkip);
  closeBtn.addEventListener('click', onClose);
  $('#reveal-see').addEventListener('click', onSee);
  $('#reveal-book').addEventListener('click', onBookClick);

  // phase 1: countdown, while the server works. Each beat: the number punches in (tilting left,
  // right, then straight), a shockwave rolls out, the ring fills a third and the tone steps up;
  // "GO!" bursts into sparks. One beat every 0.7 s, so the glow pulses well under 3 times a second.
  const cdBox = $('.countdown', ov), cdLine = $('.cd-line', ov), orb = $('.cd-orb', ov), arc = $('.cd-arc', ov);
  const ARC = 578; // 2πr for r = 92
  arc.style.strokeDashoffset = String(ARC);
  const BEATS = [
    { t: '3', line: 'Waking up the crawlers…', f: 523, cls: 'b3' },
    { t: '2', line: `Pointing them at ${host}…`, f: 659, cls: 'b2' },
    { t: '1', line: 'Deep breath…', f: 784, cls: 'b1' },
    { t: 'GO!', line: 'Here we go!', f: 0, cls: 'bgo' },
  ];
  const wave = (big) => {
    const w = el('i', { class: `cd-wave${big ? ' big' : ''}` });
    orb.append(w); w.addEventListener('animationend', () => w.remove(), { once: true });
  };
  const sparks = (n) => {
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + Math.random() * 0.4, d = 130 + Math.random() * 120;
      const s = el('i', { class: `cd-spark${i % 3 ? '' : ' w'}` });
      s.style.setProperty('--dx', `${Math.cos(a) * d}px`); s.style.setProperty('--dy', `${Math.sin(a) * d}px`);
      orb.append(s); s.addEventListener('animationend', () => s.remove(), { once: true });
    }
  };
  const countdown = (async () => {
    cdBox.classList.add('on');
    for (let i = 0; i < BEATS.length; i++) {
      if (skipping || closed) break;
      const b = BEATS[i];
      cd.textContent = b.t;
      cd.className = b.t.length > 1 ? 'word' : '';
      cdBox.dataset.beat = b.cls;
      cdLine.textContent = b.line;
      cdBox.classList.remove('pulse'); cdLine.classList.remove('in');
      void cd.offsetWidth;
      cd.classList.add('go'); cdBox.classList.add('pulse'); cdLine.classList.add('in');
      arc.style.strokeDashoffset = String(ARC * (1 - Math.min(i + 1, 3) / 3));
      if (!RM()) { wave(i === 3); if (i === 3) sparks(18); }
      if (i === 3) { sound.go(); buzz([20, 30, 40]); } else { sound.beat(b.f); buzz(12); }
      await wait(i === 3 ? 640 : 700);
    }
    cd.className = ''; cd.textContent = ''; cdLine.textContent = '';
    cdBox.classList.remove('on', 'pulse'); delete cdBox.dataset.beat;
    if (!closed && !stopped) { ov.classList.add('scanning'); say(`Scanning ${host}. This takes about 30 seconds.`); startClock(); }
  })();

  // while waiting: a running clock and a rotating fun fact, so the screen never sits still
  const elapsedEl = $('.elapsed', ov), factEl = $('.fact', ov);
  let clock = 0, t0 = 0, factN = Math.floor(Math.random() * FACTS.length);
  elapsedEl.textContent = '0 s'; factEl.textContent = '';
  function startClock() {
    t0 = performance.now();
    const showFact = () => { factEl.classList.remove('in'); void factEl.offsetWidth; factEl.textContent = FACTS[factN++ % FACTS.length]; factEl.classList.add('in'); };
    showFact();
    let n = 0;
    clock = setInterval(() => {
      elapsedEl.textContent = `${Math.round((performance.now() - t0) / 1000)} s`;
      if (++n % 5 === 0) showFact();
    }, 1000);
  }
  const stopClock = () => { clearInterval(clock); clock = 0; };

  // phase 2a: while waiting for the answer, say what the server is doing, level by level
  const lvs = [...levels.children];
  // keep the level being worked on in view (phones stack the preview above the list)
  const follow = (lv) => { const r = lv.getBoundingClientRect(); if (r.bottom > innerHeight - 20 || r.top < 70) lv.scrollIntoView({ block: 'center', behavior: RM() || skipping ? 'auto' : 'smooth' }); };
  const sks = [...ov.querySelectorAll('.b-page .sk')];
  const waiting = (async () => {
    await countdown;
    for (let i = 0; i < CATS.length && !result && !closed && !skipping; i++) {
      const lv = lvs[i];
      lv.classList.add('active');
      follow(lv);
      for (const s of CATS[i].says) {
        if (result || closed || skipping) break;
        $('.lv-status', lv).textContent = s;
        await wait(900);
      }
      if (!result && i < CATS.length - 1) { lv.classList.remove('active'); $('.lv-status', lv).textContent = 'Queued for scoring…'; }
    }
    // the server is still working: say so honestly, and keep the last level alive until it answers
    let told = false;
    while (!result && !closed && !skipping && !stopped) {
      if (!told && performance.now() - t0 > 14000) { told = true; $('.lv-status', lvs[lvs.length - 1]).textContent = 'Still reading… bigger sites take a little longer.'; }
      await wait(400);
    }
  })();

  // phase 2b + 3: reveal the real results, then the score
  async function play(body, opts = {}) {
    result = body.result; onBook = opts.onBook;
    await waiting;
    stopClock();
    if (closed || stopped) return;
    const r = result;
    for (const lv of lvs) lv.classList.remove('active');
    for (let i = 0; i < CATS.length; i++) {
      if (closed) return;
      const c = CATS[i], lv = lvs[i], cat = r.categories[c.key];
      const fs = r.findings.filter((f) => f.cat === c.key).sort((a, b) => ORDER[a.status] - ORDER[b.status]);
      lv.classList.add('active');
      follow(lv);
      const ran = fs.filter((f) => f.status !== 'skip').length;
      $('.lv-status', lv).textContent = `${ran} of ${fs.length} checks ran`;
      const chips = $('.chips', lv);
      for (const f of fs) {
        chips.append(el('span', { class: `chk st-${f.status}`, text: f.title, title: LABEL[f.status] }));
        if (!skipping) { sound.tick(); await wait(RM() ? 20 : 70); }
      }
      if (sks.length) sks[i % sks.length].classList.add('hit');
      $('.lv-bar span', lv).style.transform = `scaleX(${(cat?.score ?? 0) / 100})`;
      $('.lv-score', lv).textContent = cat?.score == null ? 'not run' : `${cat.score}`;
      lv.classList.remove('active'); lv.classList.add('done');
      say(`Level ${i + 1}, ${c.name}: ${cat?.score == null ? 'could not run' : `${cat.score} out of 100`}.`);
      if (!RM() && !skipping) { lv.classList.remove('pop'); void lv.offsetWidth; lv.classList.add('pop'); }
      buzz(15);
      await wait(320);
    }
    if (closed) return;
    ov.classList.add('done');
    await wait(450);
    // the scan slides away, then the score stage comes in (no hard cut)
    ov.classList.add('leaving');
    await wait(RM() ? 0 : 380);
    // the score
    ov.classList.add('revealing');
    skipBtn.hidden = true;
    reveal.hidden = false;
    const sub = $('#reveal-sub'), num = $('#ring-n'), ring = $('.ring .val', ov);
    ov.scrollTop = 0;
    sub.textContent = 'Adding up your score…';
    await wait(RM() ? 200 : 900);
    const target = r.score ?? 0;
    const C = 590.6;
    if (r.score == null) {
      num.textContent = '—';
    } else if (skipping || RM()) {
      num.textContent = String(target); ring.style.strokeDashoffset = String(C * (1 - target / 100));
    } else {
      await new Promise((res) => {
        const t0 = performance.now(), dur = 600 + target * 16;
        let lastTick = -1;
        const step = (t) => {
          if (closed) return res();
          const p = clamp((t - t0) / dur, 0, 1), e = 1 - (1 - p) ** 3, v = Math.round(target * e);
          num.textContent = String(v);
          ring.style.strokeDashoffset = String(C * (1 - (target * e) / 100));
          if (Math.floor(v / 4) !== lastTick) { lastTick = Math.floor(v / 4); sound.tick(); }
          p < 1 ? requestAnimationFrame(step) : res();
        };
        requestAnimationFrame(step);
      });
    }
    if (closed) return;
    const tier = tierOf(r.score);
    $('#tier').replaceChildren(el('span', { class: `tier-badge ${tier.cls}`, text: tier.name }));
    sound.chime(); buzz([30, 40, 60]);
    say(r.score == null ? 'Check finished. Too few checks could run to give a score.' : `Your score is ${r.score} out of 100. Level: ${tier.name}.`);
    if (!RM() && r.score != null) {
      ov.classList.remove('shake'); void ov.offsetWidth; ov.classList.add('shake');
      const fl = el('div', { class: 'flare', 'aria-hidden': 'true' });
      ov.append(fl); setTimeout(() => fl.remove(), 1300);
      if (r.score >= 65) confetti($('.confetti', ov), r.score >= 85 ? 160 : 90);
    }
    const pot = r.potential;
    sub.textContent = r.score == null
      ? 'Too few checks could run to give a fair score. See exactly what we found and what could not run.'
      : pot && pot.score > r.score
        ? `Fix your top ${pot.fixes.length === 1 ? 'problem' : `${pot.fixes.length} problems`} and your score could reach about ${pot.score} (an estimate using the same scoring, not a promise of rankings).`
        : 'Strong foundations. See your results for anything left to tighten.';
    $('.reveal-actions', ov).classList.add('in');
    done = true;
    $('#reveal-book').focus({ preventScroll: true });
  }

  // the site could not be checked (blocked, unreadable, unreachable): say so inside the takeover
  const failBox = $('.scan-fail', ov);
  function fail(message) {
    if (closed || stopped) return;
    stopped = true; skipping = true; flush(); stopClock();
    ov.classList.add('done', 'leaving');
    skipBtn.hidden = true;
    setTimeout(() => {
      if (closed) return;
      ov.classList.add('failed');
      $('#fail-msg').textContent = message;
      failBox.hidden = false;
      sound.bonk(); buzz([20, 60, 20]);
      say(`We could not check this website. ${message}`);
      $('#fail-retry').focus({ preventScroll: true });
    }, RM() ? 0 : 420);
  }
  const onRetry = () => { api.close({ quiet: true }); const u = $('#a-url'); if (u) { u.focus(); u.select?.(); } };
  const onTalk = (e) => { e.preventDefault(); api.close({ quiet: true }); const c = $('#book'); c?.scrollIntoView({ behavior: RM() ? 'auto' : 'smooth', block: 'start' }); };
  $('#fail-retry').addEventListener('click', onRetry);
  $('#fail-talk').addEventListener('click', onTalk);

  const api = {
    play,
    fail,
    close({ quiet = false, to = null } = {}) {
      if (closed) return;
      closed = true;
      flush(); stopClock();
      $('#fail-retry').removeEventListener('click', onRetry);
      $('#fail-talk').removeEventListener('click', onTalk);
      failBox.hidden = true;
      document.removeEventListener('keydown', onKey);
      sndBtn.removeEventListener('click', onSound);
      skipBtn.removeEventListener('click', onSkip);
      closeBtn.removeEventListener('click', onClose);
      $('#reveal-see').removeEventListener('click', onSee);
      $('#reveal-book').removeEventListener('click', onBookClick);
      ov.hidden = true;
      ov.className = 'scan';
      document.body.classList.remove('scan-open');
      for (const n of outside) n.inert = false;
      const cv = $('.confetti', ov); cv.getContext('2d').clearRect(0, 0, cv.width, cv.height);
      if (current === api) current = null;
      if (quiet) return;
      const res = $('#a-results');
      const goto = to ? $(to) : (result && res && !res.hidden ? res : null);
      if (goto) {
        goto.scrollIntoView({ behavior: RM() ? 'auto' : 'smooth', block: 'start' });
        goto.focus({ preventScroll: true });
      } else if (opener && opener.focus) opener.focus({ preventScroll: true });
    },
    get done() { return done; },
  };
  current = api;
  return api;
}

// ---------- confetti: soft paper bits, ~2.5 s, never a flash ----------
function confetti(cv, n) {
  const ctx = cv.getContext('2d');
  const dpr = Math.min(2, devicePixelRatio || 1);
  const W = cv.clientWidth, H = cv.clientHeight;
  cv.width = W * dpr; cv.height = H * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const colors = ['#22D3EE', '#2563FF', '#FFFFFF', '#34D399', '#9EC2FF', '#5B8CFF'];
  const ps = Array.from({ length: n }, () => ({
    x: W / 2 + (Math.random() - 0.5) * 120, y: H * 0.42,
    vx: (Math.random() - 0.5) * 16, vy: -Math.random() * 15 - 6,
    w: 6 + Math.random() * 7, h: 8 + Math.random() * 10, a: Math.random() * 6, va: (Math.random() - 0.5) * 0.35,
    c: colors[(Math.random() * colors.length) | 0],
  }));
  const t0 = performance.now();
  const step = (t) => {
    const p = (t - t0) / 2600;
    ctx.clearRect(0, 0, W, H);
    if (p >= 1 || cv.closest('[hidden]')) return;
    for (const q of ps) {
      q.vy += 0.42; q.vx *= 0.985; q.x += q.vx; q.y += q.vy; q.a += q.va;
      ctx.save(); ctx.globalAlpha = 1 - Math.max(0, p - 0.6) / 0.4;
      ctx.translate(q.x, q.y); ctx.rotate(q.a); ctx.fillStyle = q.c;
      ctx.fillRect(-q.w / 2, -q.h / 2, q.w, q.h * Math.abs(Math.cos(q.a * 1.7)) + 1);
      ctx.restore();
    }
    requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

// ---------- results on the page ----------
export function renderResults(box, body, { onBook } = {}) {
  const r = body.result;
  const counts = { pass: 0, warn: 0, fail: 0, skip: 0 };
  for (const f of r.findings) counts[f.status]++;
  const tier = tierOf(r.score);
  let host = r.finalUrl;
  try { host = new URL(r.finalUrl).host; } catch { /* keep */ }
  const anim = []; // run once the results are on screen

  // 1. score, tier, categories, level meter
  const C = 2 * Math.PI * 70;
  const val = svgEl('circle', { cx: 80, cy: 80, r: 70, class: 'val', stroke: 'url(#rg2)', 'stroke-dasharray': C.toFixed(1), 'stroke-dashoffset': C.toFixed(1) });
  const ringSvg = svgEl('svg', { viewBox: '0 0 160 160', 'aria-hidden': 'true' });
  const defs = svgEl('defs'), lg = svgEl('linearGradient', { id: 'rg2', x1: 0, y1: 0, x2: 1, y2: 1 });
  lg.append(svgEl('stop', { offset: 0, 'stop-color': '#22D3EE' }), svgEl('stop', { offset: 1, 'stop-color': '#2563FF' }));
  defs.append(lg);
  ringSvg.append(defs, svgEl('circle', { cx: 80, cy: 80, r: 70, class: 'trk' }), val);
  anim.push(() => { val.style.transition = 'stroke-dashoffset 1.4s cubic-bezier(.2,.8,.2,1)'; val.style.strokeDashoffset = String(C * (1 - (r.score ?? 0) / 100)); });

  const cats = el('ul', { class: 'cats', 'aria-label': 'Scores by category' });
  for (const c of CATS) {
    const cat = r.categories[c.key];
    if (!cat) continue;
    const fill = el('span');
    cats.append(el('li', { class: 'cat' }, el('span', { text: cat.label }), el('b', { text: cat.score == null ? 'not run' : `${cat.score}/100` }), el('div', { class: 'bar', 'aria-hidden': 'true' }, fill)));
    anim.push(() => { fill.style.transform = `scaleX(${(cat.score ?? 0) / 100})`; });
  }

  const meter = el('div', { class: 'meter', role: 'img', 'aria-label': r.score == null ? 'Visibility level: not scored' : `Visibility level: ${tier.name}` });
  const segs = [0, 1, 2, 3].map(() => el('i'));
  const ti = r.score == null ? -1 : 3 - TIERS.findIndex((t) => r.score >= t.min);
  const pin = el('b', { text: r.score == null ? '—' : `You: ${r.score}` });
  meter.append(el('div', { class: 'meter-pin', 'aria-hidden': 'true' }, pin), el('div', { class: 'meter-track', 'aria-hidden': 'true' }, segs),
    el('div', { class: 'meter-labels', 'aria-hidden': 'true' }, ['Invisible', 'Barely There', 'Visible', 'Dominant'].map((t, i) => el('span', { class: i === ti ? 'on' : null, text: t }))));
  pin.style.left = '0%';
  anim.push(() => { segs.forEach((s, i) => s.classList.toggle('lit', i <= ti)); if (r.score != null) pin.style.left = `${clamp(r.score, 4, 96)}%`; });

  box.replaceChildren();
  box.append(el('div', { class: 'glass-panel res-head' },
    el('div', { class: 'mini-ring', role: 'img', 'aria-label': r.score == null ? 'Not scored' : `Score ${r.score} out of 100` }, ringSvg,
      el('div', { class: 'num' }, el('span', { text: r.score == null ? '—' : String(r.score) }), el('small', { text: 'out of 100' }))),
    el('div', {},
      el('span', { class: `tier-badge ${tier.cls}`, text: tier.name }),
      el('h3', { class: 'res-title', text: `${r.input.name}, ${r.input.city}` }),
      el('p', { class: 'res-meta', text: `${counts.pass} passed · ${counts.warn} warning${counts.warn === 1 ? '' : 's'} · ${counts.fail} failed · ${counts.skip} could not run. We read ${r.pagesChecked.length} page${r.pagesChecked.length === 1 ? '' : 's'} of ${host}.` }),
      cats, meter)));

  // 2. the upside: potential score if the top problems are fixed (an estimate)
  const pot = r.potential;
  if (pot && r.score != null && pot.score > r.score) {
    const a = el('span'), b = el('span');
    box.append(el('section', { class: 'glass-panel', 'aria-labelledby': 'pot-h' },
      el('h3', { class: 'panel-h', id: 'pot-h', text: 'Your upside' }),
      el('p', { class: 'panel-sub', text: `Estimate: your score if the top ${pot.fixes.length === 1 ? 'problem below is' : `${pot.fixes.length} problems below are`} fixed, worked out with the same scoring. It is not a prediction of rankings or AI mentions.` }),
      el('div', { class: 'pot-bars' },
        el('div', { class: 'pot-row' }, el('span', { text: 'Today' }), el('div', { class: 'bar', 'aria-hidden': 'true' }, a), el('b', { text: String(r.score) })),
        el('div', { class: 'pot-row up' }, el('span', { text: 'If fixed (est.)' }), el('div', { class: 'bar', 'aria-hidden': 'true' }, b), el('b', { text: String(pot.score) })))));
    anim.push(() => { a.style.transform = `scaleX(${r.score / 100})`; setTimeout(() => { b.style.transform = `scaleX(${pot.score / 100})`; }, 500); });
  }

  // 3. unlockable fix cards for the top problems
  const gains = new Map((pot?.fixes || []).map((f) => [f.id, f.gain]));
  const top = (pot?.fixes?.length ? pot.fixes.map((f) => r.findings.find((x) => x.id === f.id)) : r.findings.filter((f) => f.status === 'fail' || f.status === 'warn').sort((x, y) => ORDER[x.status] - ORDER[y.status] || y.weight - x.weight).slice(0, 5)).filter(Boolean);
  if (top.length) {
    const list = el('ol', { class: 'fix-cards' });
    top.forEach((f, i) => {
      const id = `fix-${i + 1}`;
      const bodyBox = el('div', { class: 'body', id, hidden: true },
        f.why ? el('p', {}, el('strong', { text: 'Why it matters: ' }), f.why) : null,
        f.fix ? el('p', {}, el('strong', { text: 'How to fix it: ' }), f.fix) : null);
      const btn = el('button', { type: 'button', class: 'btn unlock', 'aria-expanded': 'false', 'aria-controls': id },
        lockIcon(), el('span', { text: 'Unlock the fix' }));
      const card = el('li', { class: 'fcard locked' },
        el('div', { class: 'fcard-top' }, el('span', { class: 'fnum', text: `Fix ${i + 1} · ${LABEL[f.status]}` }),
          gains.get(f.id) > 0 ? el('span', { class: 'gain', text: `+${gains.get(f.id)} pts (est.)` }) : null),
        el('h4', { text: f.title }), el('p', { class: 'found', text: f.found }), btn, bodyBox);
      btn.addEventListener('click', () => {
        card.classList.remove('locked'); card.classList.add('opened');
        bodyBox.hidden = false; btn.hidden = true; btn.setAttribute('aria-expanded', 'true');
        bodyBox.setAttribute('tabindex', '-1'); bodyBox.focus({ preventScroll: true });
        sound.tick(); sound.tone(1200, 0.25, { type: 'triangle', vol: 0.04, at: 0.05 }); buzz(12);
        import('./fx.js').then((m) => m.burst(card.querySelector('h4'), 10)).catch(() => {});
      });
      list.append(card);
    });
    box.append(el('section', { class: 'glass-panel', 'aria-labelledby': 'fix-h' },
      el('h3', { class: 'panel-h', id: 'fix-h', text: 'Unlock your top fixes' }),
      el('p', { class: 'panel-sub', text: 'Your biggest problems first. Tap each card for why it matters and exactly how to fix it.' }), list));
  }

  // 4. shareable score card (drawn from the real result)
  const cv = el('canvas', { width: 1080, height: 1350, role: 'img', 'aria-label': `Score card: ${r.input.name}, ${r.score == null ? 'not scored' : `${r.score} out of 100`}, ${tier.name}` });
  const save = el('button', { type: 'button', class: 'btn' }, 'Save image');
  const share = el('button', { type: 'button', class: 'btn-ghost' }, 'Send it');
  const date = new Date(r.checkedAt || Date.now());
  const slug = r.input.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'business';
  const blob = () => new Promise((res) => cv.toBlob(res, 'image/png'));
  save.addEventListener('click', async () => {
    const b = await blob(); if (!b) return;
    const u = URL.createObjectURL(b);
    const a = el('a', { href: u, download: `ai-visibility-score-${slug}.png` });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(u), 4000);
  });
  share.addEventListener('click', async () => {
    const b = await blob(); if (!b) return;
    const file = new File([b], `ai-visibility-score-${slug}.png`, { type: 'image/png' });
    const data = { files: [file], title: 'My AI Visibility score', text: `${r.input.name}: ${r.score ?? 'not scored'}/100 on the free AI Visibility Check.` };
    try {
      if (navigator.canShare && navigator.canShare(data)) await navigator.share(data);
      else save.click();
    } catch { /* cancelled */ }
  });
  box.append(el('section', { class: 'glass-panel card-share', 'aria-labelledby': 'card-h' }, cv,
    el('div', {},
      el('h3', { class: 'panel-h', id: 'card-h', text: 'Your score card' }),
      el('p', { class: 'panel-sub', text: `Made from your real results on ${date.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })}. Save it, or send it to your web person or business partner.` }),
      el('div', { class: 'actions start' }, save, share))));
  drawCard(cv, r, tier, host, date);

  // 5. every finding
  const list = el('div', { class: 'findings glass-panel' }, el('h3', { class: 'panel-h', text: 'Every check, explained' }));
  for (const c of CATS) {
    const fs = r.findings.filter((f) => f.cat === c.key).sort((a, b) => ORDER[a.status] - ORDER[b.status]);
    if (!fs.length) continue;
    list.append(el('h3', { text: r.categories[c.key]?.label || c.name }));
    for (const f of fs) {
      const more = el('div', { class: 'more' });
      if (f.why) more.append(el('p', {}, el('strong', { text: 'Why it matters: ' }), f.why));
      if (f.fix && f.status !== 'pass') more.append(el('p', {}, el('strong', { text: 'How to fix it: ' }), f.fix));
      if (!f.why && !f.fix) more.append(el('p', { text: 'This check did not run, so it does not count toward your score.' }));
      list.append(el('details', { class: 'finding' },
        el('summary', {}, el('span', { class: `badge st-${f.status}`, text: LABEL[f.status] }), el('span', { class: 't', text: f.title }), el('span', { class: 'f', text: f.found })),
        more));
    }
  }
  box.append(list);

  // 6. the big ask
  const bookBtn = el('a', { class: 'btn-mega pulse', href: '#book', 'data-ripple': '' }, el('span', { class: 'sheen', 'aria-hidden': 'true' }), el('span', { class: 'ripple-box', 'aria-hidden': 'true' }), el('span', { text: 'Book my free 15-minute walkthrough' }));
  bookBtn.addEventListener('click', (e) => { e.preventDefault(); onBook?.(); });
  box.append(el('div', { class: 'glass-panel result-cta' },
    el('h3', { text: 'Want this fixed?' }),
    el('p', { text: 'Our team of trained professionals will walk you through your report on a 15-minute video call: what matters, what doesn’t, and what a fix involves. Your full report also has quick wins and a 30/60/90-day plan to share with your web person.' }),
    el('div', { class: 'actions' }, bookBtn, el('a', { class: 'btn-ghost', href: body.reportUrl, text: 'Open full report' })),
    el('p', { class: 'hint mt-1', text: 'Automated checks of public pages. A score is not a prediction of whether any AI tool will mention you.' })));

  box.hidden = false;
  // play the bar and meter animations when the results come into view
  const io = new IntersectionObserver((es) => {
    if (!es.some((e) => e.isIntersecting)) return;
    io.disconnect();
    for (const f of anim) f();
  }, { rootMargin: '0px 0px -20% 0px' });
  io.observe(box.firstElementChild);
}

function lockIcon() {
  const s = svgEl('svg', { viewBox: '0 0 24 24', class: 'lock-ico', 'aria-hidden': 'true' });
  s.append(svgEl('rect', { x: 5, y: 11, width: 14, height: 10, rx: 2 }), svgEl('path', { d: 'M8 11V8a4 4 0 0 1 8 0' }));
  return s;
}

// ---------- the score card image ----------
async function drawCard(cv, r, tier, host, date) {
  try { await document.fonts.load('800 100px Sora'); } catch { /* falls back to system font */ }
  const W = 1080, H = 1350, ctx = cv.getContext('2d');
  const F = (w, s) => `${w} ${s}px Sora, system-ui, sans-serif`;
  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, '#0A1630'); bg.addColorStop(1, '#0F2147');
  ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
  const glow = (x, y, rad, c) => { const g = ctx.createRadialGradient(x, y, 0, x, y, rad); g.addColorStop(0, c); g.addColorStop(1, 'rgba(0,0,0,0)'); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H); };
  glow(200, 120, 700, 'rgba(37,99,255,.45)'); glow(980, 560, 600, 'rgba(34,211,238,.25)');
  // brand
  ctx.save(); ctx.translate(90, 92);
  const gem = ctx.createLinearGradient(0, 0, 50, 60); gem.addColorStop(0, '#22D3EE'); gem.addColorStop(1, '#2563FF');
  ctx.fillStyle = gem; ctx.beginPath(); ctx.moveTo(25, 0); ctx.lineTo(50, 20); ctx.lineTo(25, 56); ctx.lineTo(0, 20); ctx.closePath(); ctx.fill();
  ctx.restore();
  ctx.fillStyle = '#fff'; ctx.font = F(800, 40); ctx.textBaseline = 'alphabetic'; ctx.fillText('Gleyde', 160, 128);
  ctx.fillStyle = '#22D3EE'; ctx.font = F(700, 22); ctx.fillText('AI VISIBILITY CHECK', 160, 160);
  // ring
  const cx = W / 2, cy = 520, R = 250;
  ctx.lineCap = 'round'; ctx.lineWidth = 34;
  ctx.strokeStyle = 'rgba(199,210,232,.14)'; ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.stroke();
  if (r.score != null) {
    const rg = ctx.createLinearGradient(cx - R, cy - R, cx + R, cy + R); rg.addColorStop(0, '#22D3EE'); rg.addColorStop(1, '#2563FF');
    ctx.strokeStyle = rg; ctx.shadowColor = 'rgba(34,211,238,.7)'; ctx.shadowBlur = 30;
    ctx.beginPath(); ctx.arc(cx, cy, R, -Math.PI / 2, -Math.PI / 2 + (Math.PI * 2 * r.score) / 100); ctx.stroke();
    ctx.shadowBlur = 0;
  }
  ctx.textAlign = 'center'; ctx.fillStyle = '#fff';
  ctx.font = F(800, 210); ctx.fillText(r.score == null ? '—' : String(r.score), cx, cy + 70);
  ctx.fillStyle = '#A9B8D6'; ctx.font = F(700, 30); ctx.fillText('OUT OF 100', cx, cy + 130);
  // tier pill
  const pillC = { t0: ['#FF8FA3', '#FFC2CC'], t1: ['#FBBF24', '#FDE68A'], t2: ['#22D3EE', '#9EC2FF'], t3: ['#34D399', '#22D3EE'], tn: ['#A9B8D6', '#A9B8D6'] }[tier.cls];
  ctx.font = F(800, 36);
  const label = tier.name.toUpperCase(), tw = ctx.measureText(label).width + 80;
  const pg = ctx.createLinearGradient(cx - tw / 2, 0, cx + tw / 2, 0); pg.addColorStop(0, pillC[0]); pg.addColorStop(1, pillC[1]);
  ctx.fillStyle = pg; roundRect(ctx, cx - tw / 2, 820, tw, 76, 38); ctx.fill();
  ctx.fillStyle = '#0A1630'; ctx.fillText(label, cx, 871);
  // name, place
  ctx.fillStyle = '#fff'; ctx.font = F(800, 54);
  ctx.fillText(fit(ctx, r.input.name, W - 160), cx, 980);
  ctx.fillStyle = '#C7D2E8'; ctx.font = F(600, 30);
  ctx.fillText(fit(ctx, `${r.input.city}${r.input.state ? `, ${r.input.state}` : ''} · ${host}`, W - 160), cx, 1028);
  // category bars
  ctx.textAlign = 'left';
  const keys = ['crawl', 'schema', 'content', 'nap', 'trust'], names = ['Crawl', 'Schema', 'Content', 'NAP', 'Trust'];
  const bw = (W - 180 - 4 * 24) / 5;
  keys.forEach((k, i) => {
    const x = 90 + i * (bw + 24), s = r.categories[k]?.score;
    ctx.fillStyle = '#A9B8D6'; ctx.font = F(700, 22); ctx.fillText(names[i].toUpperCase(), x, 1098);
    ctx.fillStyle = 'rgba(199,210,232,.16)'; roundRect(ctx, x, 1114, bw, 14, 7); ctx.fill();
    if (s != null) { const g = ctx.createLinearGradient(x, 0, x + bw, 0); g.addColorStop(0, '#22D3EE'); g.addColorStop(1, '#5B8CFF'); ctx.fillStyle = g; roundRect(ctx, x, 1114, Math.max(14, (bw * s) / 100), 14, 7); ctx.fill(); }
    ctx.fillStyle = '#fff'; ctx.font = F(800, 28); ctx.fillText(s == null ? '–' : String(s), x, 1168);
  });
  // honest footer
  ctx.textAlign = 'center'; ctx.fillStyle = '#A9B8D6'; ctx.font = F(600, 22);
  ctx.fillText(`${r.findings.length} automated checks of public pages · ${date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}`, cx, 1250);
  ctx.fillText(`Not a prediction of AI mentions · ${location.host}`, cx, 1286);
}
function roundRect(ctx, x, y, w, h, r) { ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); }
function fit(ctx, s, max) { if (ctx.measureText(s).width <= max) return s; while (s.length > 3 && ctx.measureText(`${s}…`).width > max) s = s.slice(0, -1); return `${s}…`; }
