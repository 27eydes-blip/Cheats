// Gleyde Command Center: a small single-page app over /api/cc. All data is rendered with
// textContent; nothing from the server or a lead is ever inserted as HTML.

const $ = (s, r = document) => r.querySelector(s);
const SAFE_HREF = /^(?:https?:\/\/|mailto:|tel:|blob:|#|\/(?!\/))/i;
function el(tag, attrs = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') n.className = v;
    else if (k === 'text') n.textContent = v;
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    // links made from saved data open only ordinary addresses (never javascript:, data: and the like)
    else if (k === 'href' && !SAFE_HREF.test(String(v))) continue;
    else n.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kids.flat(3)) if (k != null && k !== false) n.append(k.nodeType ? k : document.createTextNode(String(k)));
  return n;
}
import { viewClients } from './clients.js?v=2026122201';
import { viewTax } from './tax.js?v=2026121903';
import { viewFuture } from './future.js?v=2026121904';
import { registryPanel } from './registry.js?v=2026122201';

// replace an element's children: flattens arrays, drops null/false (replaceChildren would print them)
const put = (n, ...kids) => { n.replaceChildren(); n.append(...kids.flat(4).filter((k) => k != null && k !== false)); };
const fill = (n, ...kids) => { put(n, ...kids); return n; };
const announce = (msg) => { const a = $('#announce'); a.textContent = ''; setTimeout(() => { a.textContent = msg; }, 30); };

let ME = null, CFG = null;
// a status as /team shows it (the stored name 'Called' is shown as "Maybe Later")
const statusLabel = (s) => CFG?.statusLabels?.[s] || s;
const isAdmin = () => ME && ME.role === 'admin';
// Owners get the same tabs as callers, plus an Owner tab on the far right. LENS says which one is showing:
// 'caller' for the caller-style tabs (an owner sees their own leads, meetings and numbers, like a caller),
// 'owner' inside the Owner tab (the whole team, money and settings).
let LENS = 'caller';
const ownerView = () => isAdmin() && LENS === 'owner';
// Reads for the caller-style tabs: an owner asks for the caller version of the page (?as=caller).
const mine = (path) => (isAdmin() && LENS === 'caller' ? path + (path.includes('?') ? '&' : '?') + 'as=caller' : path);

// A tab left open across a deploy still runs the old page and the old settings (statuses, buttons).
// Every API answer names the deploy that made it (x-team-build). When it changes, the page offers a
// refresh at once and reloads itself on the next page switch, so nothing typed is lost (Dec 18 2026).
let BUILD = null, STALE = false;
function noteBuild(r) {
  const b = r.headers.get('x-team-build');
  if (!b) return;
  if (!BUILD) { BUILD = b; return; }
  if (b === BUILD || STALE) return;
  STALE = true;
  if (document.getElementById('update-banner')) return;
  const bar = el('div', { id: 'update-banner', class: 'update-banner', role: 'status' }, el('span', { text: 'The team site was just updated.' }),
    el('button', { class: 'btn small', type: 'button', text: 'Refresh now', onclick: () => location.reload() }));
  document.getElementById('view').before(bar);
}

async function api(method, path, body) {
  const r = await fetch('/api/cc' + path, { method, headers: body === undefined ? {} : { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body), credentials: 'same-origin' });
  noteBuild(r);
  let data;
  try { data = await r.json(); } catch { data = { ok: false, error: 'Unexpected server response.' }; }
  // the answer travels with the error (the sign-in page reads `twoStep` from it)
  const fail = (msg) => Object.assign(new Error(msg), { status: r.status, data });
  if (r.status === 401 && path !== '/login') { showLogin(); throw fail(data.error || 'Please sign in.'); }
  if (!r.ok || data.ok === false) throw fail(data.error || `Request failed (${r.status}).`);
  return data;
}

const TZ = () => CFG?.meetings?.timezone || 'America/New_York';
const fmtTime = (t, tz = TZ()) => (t ? new Intl.DateTimeFormat('en-US', { timeZone: tz, weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }).format(new Date(t)) : '—');
const fmtDay = (t, tz = TZ()) => new Intl.DateTimeFormat('en-US', { timeZone: tz, weekday: 'long', month: 'long', day: 'numeric' }).format(new Date(t));
const money = (c) => (c == null ? '—' : '$' + (c / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
const pct = (v) => (v == null ? '—' : v + '%');
function errorBox(e) { return el('p', { class: 'form-status error', role: 'alert', text: e.message || String(e) }); }
function status(target, msg, ok = true) { target.textContent = msg; target.className = 'form-status ' + (ok ? 'ok' : 'error'); }

// ---------- boot / auth ----------
function showLogin() { $('#app').hidden = true; $('#login-screen').hidden = false; if (RESET_TOKEN) authMode('reset'); else if (SRC_IN_LINK) authMode('signup'); else $('#l-email').focus(); }
// 2-step sign-in (an owner who turned it on): the server asks for a code only once the password is right.
// The code box then shows, and the next press of Sign in sends the email, the password and the code together.
const CODE_BOX = {
  app: { label: '6-digit code from your authenticator app', keys: 'numeric', fill: 'one-time-code', swap: 'Use a recovery code instead' },
  recovery: { label: 'Recovery code', keys: 'text', fill: 'off', swap: 'Use a code from your authenticator app' },
};
function codeBox(kind) { // 'app', 'recovery', or null to put it away
  const wrap = $('#l-code-wrap'), input = $('#l-code');
  wrap.hidden = !kind; input.value = '';
  if (!kind) return;
  const k = CODE_BOX[kind];
  wrap.dataset.kind = kind; $('#l-code-label').textContent = k.label; $('#l-code-swap').textContent = k.swap;
  input.setAttribute('inputmode', k.keys); input.setAttribute('autocomplete', k.fill);
  input.focus();
}
$('#l-code-swap').addEventListener('click', () => codeBox($('#l-code-wrap').dataset.kind === 'recovery' ? 'app' : 'recovery'));
$('#login-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const st = $('#login-status'), asked = !$('#l-code-wrap').hidden;
  try {
    saveKeep($('#l-keep').checked);
    const r = await api('POST', '/login', { email: $('#l-email').value, password: $('#l-pw').value, remember: $('#l-keep').checked, ...(asked ? { code: $('#l-code').value } : {}) });
    $('#l-pw').value = ''; codeBox(null); status(st, '');
    await boot();
    if (r.recoveryLeft != null && ME && !$('#app').hidden) recoveryUsed(r.recoveryLeft);
  } catch (err) {
    const wantsCode = Boolean(err.data?.twoStep);
    // the password was right and the account has 2-step sign-in on: not a mistake, just the next step
    if (wantsCode && !asked && err.status === 401) { codeBox('app'); status(st, err.message); return; }
    if (wantsCode && !asked) codeBox('app');
    // the email or the password is wrong now (it was changed after the code box came up): start over
    if (!wantsCode && err.status === 401) codeBox(null);
    status(st, err.message, false);
    if (wantsCode) $('#l-code').select();
  }
});
// "Keep me signed in": the box on sign-in and on Create account (which does not sign anyone in: callers wait
// for approval). Both remember the last choice on this device, so the box is set the same way next time.
const KEEP_KEY = 'gcc-keep-signed-in';
function saveKeep(on) { try { localStorage.setItem(KEEP_KEY, on ? '1' : '0'); } catch { /* private mode */ } }
{
  let saved = null;
  try { saved = localStorage.getItem(KEEP_KEY); } catch { /* private mode */ }
  if (saved === '0') { $('#l-keep').checked = false; $('#s-keep').checked = false; }
  $('#s-keep').addEventListener('change', (e) => { $('#l-keep').checked = e.target.checked; saveKeep(e.target.checked); });
}
// show / hide password (the eye button next to each password box)
function wireEye(b) {
  b.addEventListener('click', () => {
    const input = b.parentElement.querySelector('input');
    const show = input.type === 'password';
    input.type = show ? 'text' : 'password';
    b.setAttribute('aria-pressed', String(show));
    b.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
  });
}
for (const b of document.querySelectorAll('.pw-eye')) wireEye(b);
// a password input wrapped with its own eye button (same markup as the sign-in page)
const SVGNS = 'http://www.w3.org/2000/svg';
function svgIcon(cls, paths, circle) {
  const svg = document.createElementNS(SVGNS, 'svg');
  svg.setAttribute('class', cls); svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('aria-hidden', 'true');
  for (const d of paths) { const p = document.createElementNS(SVGNS, 'path'); p.setAttribute('d', d); svg.append(p); }
  if (circle) { const c = document.createElementNS(SVGNS, 'circle'); c.setAttribute('cx', '12'); c.setAttribute('cy', '12'); c.setAttribute('r', '3'); svg.append(c); }
  return svg;
}
function pwBox(input) {
  const b = el('button', { class: 'pw-eye', type: 'button', 'aria-label': 'Show password', 'aria-pressed': 'false' },
    svgIcon('eye-open', ['M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z'], true),
    svgIcon('eye-shut', ['M3 3l18 18M10.6 5.1A10.6 10.6 0 0 1 12 5c6.4 0 10 7 10 7a17.6 17.6 0 0 1-3.2 4.1M6.6 6.6C3.9 8.4 2 12 2 12s3.6 7 10 7a10 10 0 0 0 5.4-1.6M9.9 9.9a3 3 0 0 0 4.2 4.2']));
  wireEye(b);
  return el('div', { class: 'pw-wrap' }, input, b);
}
// create account
// one of: login, signup, forgot, reset
// The caller terms on Create account (CALLER_TERMS in src/config.js, from GET /api/cc/terms). The version
// shown goes back with the sign-up, so the server knows which text the person agreed to.
let TERMS = null;
function termsList(t) {
  return [el('h3', { class: 'terms-h', text: 'Caller terms' }), el('ol', { class: 'terms-list' }, t.points.map((x) => el('li', { text: x })))];
}
async function loadSignupTerms() {
  const box = $('#s-terms');
  try {
    TERMS = (await api('GET', '/terms')).terms;
    put(box, termsList(TERMS));
  } catch { TERMS = null; put(box, el('p', { class: 'small form-status error m-0', text: 'The caller terms did not load. Check your connection and open Create account again.' })); }
}
const authMode = (mode) => {
  const m = mode === true ? 'signup' : mode || 'login';
  if (m === 'signup') loadSignupTerms();
  $('#login-form').hidden = m !== 'login'; $('#to-signup-wrap').hidden = m !== 'login';
  $('#signup-form').hidden = m !== 'signup'; $('#forgot-form').hidden = m !== 'forgot'; $('#reset-form').hidden = m !== 'reset';
  ({ login: $('#l-email'), signup: $('#s-name'), forgot: $('#f-email'), reset: $('#r-pw') })[m].focus();
};
$('#to-signup').addEventListener('click', () => authMode('signup'));
$('#to-forgot').addEventListener('click', () => { $('#f-email').value = $('#l-email').value; authMode('forgot'); });
for (const b of document.querySelectorAll('[data-to-login]')) b.addEventListener('click', () => authMode('login'));
$('#forgot-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const st = $('#forgot-status'), btn = $('#forgot-form button[type=submit]');
  btn.disabled = true;
  try { const r = await api('POST', '/forgot', { email: $('#f-email').value }); status(st, r.message); } catch (err) { status(st, err.message, false); }
  btn.disabled = false;
});
// the emailed reset link opens /team/?reset=TOKEN: keep the token in memory only and take it out of the address bar
let RESET_TOKEN = null;
{
  const q = new URLSearchParams(location.search);
  if (q.get('reset')) { RESET_TOKEN = q.get('reset'); history.replaceState(null, '', location.pathname + location.hash); }
}
$('#reset-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const st = $('#reset-status');
  if ($('#r-pw').value !== $('#r-pw2').value) { status(st, 'The two passwords do not match.', false); $('#r-pw2').focus(); return; }
  try {
    const r = await api('POST', '/reset', { token: RESET_TOKEN, password: $('#r-pw').value, confirm: $('#r-pw2').value });
    RESET_TOKEN = null; $('#r-pw').value = ''; $('#r-pw2').value = '';
    authMode('login'); status($('#login-status'), r.message);
  } catch (err) { status(st, err.message, false); }
});
// a recruiting link (/team/?src=sef) opens Create account and sends the tag with the sign-up
let SIGNUP_SOURCE = null, SRC_IN_LINK = false;
{
  const q = new URLSearchParams(location.search);
  const src = (q.get('src') || '').toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 40);
  if (src) {
    SIGNUP_SOURCE = src; SRC_IN_LINK = true;
    try { sessionStorage.setItem('cc-signup-source', src); } catch { /* private mode */ }
    q.delete('src'); history.replaceState(null, '', location.pathname + (q.toString() ? `?${q}` : '') + location.hash);
  } else { try { SIGNUP_SOURCE = sessionStorage.getItem('cc-signup-source'); } catch { /* private mode */ } }
}
// ticking the terms box clears the "tick the box" message
$('#s-agree').addEventListener('change', () => { const st = $('#signup-status'); if ($('#s-agree').checked && /Tick the box/.test(st.textContent)) status(st, ''); });
$('#signup-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const st = $('#signup-status'), btn = $('#signup-form button[type=submit]');
  btn.disabled = true;
  try {
    if ($('#s-pw').value !== $('#s-pw2').value) { status(st, 'The two passwords do not match.', false); $('#s-pw2').focus(); btn.disabled = false; return; }
    if (!$('#s-agree').checked) { status(st, 'Tick the box to agree to the caller terms.', false); $('#s-agree').focus(); btn.disabled = false; return; }
    const r = await api('POST', '/signup', { name: $('#s-name').value, email: $('#s-email').value, password: $('#s-pw').value, confirm: $('#s-pw2').value, source: SIGNUP_SOURCE, agree: true, termsVersion: TERMS?.version || null });
    $('#s-pw').value = ''; $('#s-pw2').value = ''; $('#s-agree').checked = false;
    saveKeep($('#s-keep').checked); $('#l-keep').checked = $('#s-keep').checked; $('#l-email').value = $('#s-email').value;
    status(st, r.message);
  } catch (err) {
    status(st, err.message, false);
    // the terms changed while the form was open: show the new text and ask for the tick again
    if (/terms were just updated/.test(err.message)) { $('#s-agree').checked = false; loadSignupTerms(); }
  }
  btn.disabled = false;
});
{
  const v = new URLSearchParams(location.search).get('verify');
  if (v) {
    history.replaceState(null, '', location.pathname + location.hash);
    status($('#login-status'), v === 'ok' ? 'Your email is confirmed and your account is ready. Sign in below.' : 'That confirmation link has expired or was already used. Create your account again to get a new one.', v === 'ok');
  }
}
$('#logout').addEventListener('click', askFirst({ title: 'Sign out?', text: 'You will need your email and password to sign back in.', yes: 'Sign out' }, async () => { try { await api('POST', '/logout', {}); } catch { /* ignore */ } location.hash = ''; showLogin(); }));
// The Password box. Owners: it also holds their own 2-step sign-in (not while a temporary password must be
// changed first). toTwoStep: open it at that part.
function openPassword(toTwoStep = false) {
  if (!isAdmin() || ME.mustChangePassword) { openDialog('Change password', passwordForm()); return; }
  openDialog('Password and 2-step sign-in', el('div', {}, el('h3', { text: 'Change password' }), passwordForm(), twoStepSection()));
  if (toTwoStep) document.getElementById('two-step').scrollIntoView({ block: 'start' });
}
$('#pw-btn').addEventListener('click', () => openPassword());

async function boot() {
  try {
    const me = await api('GET', '/me');
    ME = me.user; CFG = me.config; CFG.emailConfigured = me.emailConfigured;
  } catch { showLogin(); return; }
  $('#login-screen').hidden = true; $('#app').hidden = false;
  $('#who').textContent = `${ME.name} · ${ME.role === 'admin' ? 'Owner' : 'Caller'}`;
  if (RESET_TOKEN) { authMode('reset'); $('#app').hidden = true; $('#login-screen').hidden = false; return; }
  if (ME.mustChangePassword) {
    // a temporary password: nothing else opens until they choose their own (the server enforces this too)
    clearNav();
    put($('#view'), el('div', { class: 'panel narrow' }, el('h1', { text: 'Choose your own password' }),
      el('p', { text: 'You signed in with a temporary password. Choose a new one that only you know. After saving, sign in again with it.' }), passwordForm()));
    return;
  }
  if (ME.needsTerms) { clearNav(); viewTerms($('#view')); return; }
  if (needsNiche()) { clearNav(); viewNiche($('#view'), true); return; }
  renderNav();
  if (!location.hash) location.hash = '#/home';
  route();
}
// A caller who joined before the current caller terms reads and accepts them once; nothing else opens
// until they do (the server enforces this too).
function viewTerms(view) {
  const t = CFG.callerTerms;
  const ack = el('input', { type: 'checkbox', id: 'terms-agree' });
  const st = el('p', { class: 'form-status', role: 'status' });
  const go = el('button', { class: 'btn', type: 'submit', id: 'terms-go', text: 'Agree and continue' });
  put(view, el('form', { class: 'panel narrow', id: 'terms-form', onsubmit: async (e) => {
    e.preventDefault();
    if (!ack.checked) { status(st, 'Tick the box to agree to the caller terms.', false); ack.focus(); return; }
    go.disabled = true;
    try { await api('POST', '/me/terms', { agree: true, version: t.version }); await boot(); }
    catch (err) { status(st, err.message, false); go.disabled = false; if (/just updated/.test(err.message)) setTimeout(boot, 1500); }
  } }, el('h1', { text: 'Caller terms' }),
  el('p', { class: 'muted', text: `Hi ${ME.name.split(' ')[0]}. Before you carry on, please read how calling for us works and agree to it. It takes a minute, and you only do it once.` }),
  el('div', { class: 'terms-box' }, el('ol', { class: 'terms-list' }, t.points.map((x) => el('li', { text: x })))),
  el('label', { class: 'check mt-1' }, ack, el('span', { text: 'I am 18 or older and I agree to these caller terms.' })),
  el('div', { class: 'actions start mt-2' }, go), st,
  el('p', { class: 'small muted', text: 'Questions first? Ask Sam or Tristan before you agree.' })));
  ack.focus();
}
// Callers pick their own niche right after they are approved: nothing else opens until they have one.
const needsNiche = () => ME && !isAdmin() && !ME.niche;

// The tabs. Everyone sees the caller tabs; owners also get Owner, last (far right).
const VIEWS = [
  ['home', 'Home'], ['call', 'Call'], ['leads', 'Leads'], ['calendar', 'Calendar'], ['leaderboard', 'Leaderboard'], ['stats', 'My stats'], ['compliance', 'Compliance'],
  ['niche', 'Niche'], ['mypay', 'My pay'], ['owner', 'Owner', true],
];
// Inside the Owner tab: everything only Sam and Tristan see, each on its own page.
const OWNER_PAGES = [
  ['owner', 'Overview'], ['clients', 'Clients'], ['allleads', 'All leads'], ['meetings', 'Meetings'], ['teamstats', 'Team stats'], ['money', 'Money'], ['payouts', 'Payouts'], ['tax', 'Taxes'],
  ['team', 'Team'], ['messages', 'Messages'], ['activity', 'Activity'], ['dnc', 'Do not call'], ['future', 'Future'],
];
const viewLabel = (k, label) => label;
const myViews = () => VIEWS.filter((v) => !v[2] || isAdmin());
// Looks only. One small line icon per page, drawn from fixed path data (never from server data).
const ICONS = {
  home: 'M3 11l9-7 9 7v8a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z',
  call: 'M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a1 1 0 0 1-1 1A16 16 0 0 1 4 5a1 1 0 0 1 1-1z',
  leads: 'M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01',
  calendar: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4',
  owner: 'M4 18h16M5 18L3.5 8l5 4L12 5l3.5 7 5-4L19 18z',
  leaderboard: 'M8 4h8v5a4 4 0 0 1-8 0zM8 6H5a3 3 0 0 0 3 4M16 6h3a3 3 0 0 1-3 4M12 13v4M8.5 20h7M10 17h4v3h-4z',
  stats: 'M5 20V10M12 20V4M19 20v-7',
  compliance: 'M12 3l7 3v6c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V6zM9 12l2 2 4-4',
  mypay: 'M12 3v18M16.5 7.5C15.5 6 14 5.5 12 5.5c-2.5 0-4 1.2-4 3 0 4 8.5 2 8.5 6.5 0 1.8-1.7 3-4.5 3-2.2 0-3.8-.8-4.7-2.3',
  money: 'M12 3v18M16.5 7.5C15.5 6 14 5.5 12 5.5c-2.5 0-4 1.2-4 3 0 4 8.5 2 8.5 6.5 0 1.8-1.7 3-4.5 3-2.2 0-3.8-.8-4.7-2.3',
  payouts: 'M3 7h18v12H3zM3 11h18M7 15h3',
  team: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2.5 20c.5-3.5 3-5.5 6.5-5.5s6 2 6.5 5.5M16 4.3a3.5 3.5 0 0 1 0 6.5M18 14.8c2 .7 3.2 2.5 3.5 5.2',
  messages: 'M3 6h18v12H3zM3 7l9 6 9-6',
  clients: 'M4 20V8l8-4 8 4v12M9 20v-6h6v6M8 10h.01M12 10h.01M16 10h.01',
  activity: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3.5 2',
  niche: 'M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21zM12 12a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  password: 'M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3',
  signout: 'M10 4H5v16h5M15 8l4 4-4 4M19 12H9',
};
function icon(name) {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('aria-hidden', 'true'); svg.setAttribute('class', 'ico');
  const path = document.createElementNS(NS, 'path');
  path.setAttribute('d', ICONS[name] || ICONS.more);
  svg.append(path);
  return svg;
}
// Phones and tablets: the four pages used most sit in a bar at the bottom, in thumb reach, and "More" opens the rest.
// Owners get Owner in place of My pay (Tristan, Dec 18: five buttons, Call in the middle); My pay moves to More.
const BAR = () => ['home', 'leads', 'call', isAdmin() ? 'owner' : 'mypay'];
function renderNav() {
  const nav = $('#cc-nav');
  put(nav, ...myViews().map(([k, label]) => el('a', { href: `#/${k}`, 'data-view': k, text: viewLabel(k, label) })));
  const mine = myViews(), bar = BAR().map((k) => mine.find((v) => v[0] === k)).filter(Boolean);
  const tab = ([k, label]) => el('a', { href: `#/${k}`, 'data-view': k, class: k === 'call' ? 'main' : null }, icon(k), el('span', { text: viewLabel(k, label) }));
  put($('#cc-tabbar'), bar.slice(0, 2).map(tab), bar.slice(2).map(tab),
    el('button', { type: 'button', id: 'more-btn', 'aria-haspopup': 'dialog', onclick: openMore }, icon('more'), el('span', { text: 'More' })));
  document.body.classList.add('has-tabs');
}
function clearNav() { put($('#cc-nav')); put($('#cc-tabbar')); document.body.classList.remove('has-tabs'); }
function openMore() {
  const d = $('#dlg'), bar = BAR(), now = (location.hash.match(/^#\/(\w+)/) || [])[1] || 'home';
  const tile = (name, label, attrs) => el(attrs.href ? 'a' : 'button', { class: 'more-tile', ...attrs }, icon(name), el('span', { text: label }));
  openDialog('More', el('div', { class: 'more-sheet' },
    el('nav', { class: 'more-grid', 'aria-label': 'More pages' }, myViews().filter((v) => !bar.includes(v[0])).map(([k, label]) =>
      tile(k, viewLabel(k, label), { href: `#/${k}`, 'data-view': k, 'aria-current': k === now ? 'page' : null, onclick: () => d.close() }))),
    el('p', { class: 'more-who', text: $('#who').textContent }),
    el('div', { class: 'more-grid' },
      tile('password', 'Password', { type: 'button', onclick: () => $('#pw-btn').click() }),
      tile('signout', 'Sign out', { type: 'button', onclick: () => { d.close(); $('#logout').click(); } }))));
}
// Looks only. Mark the current page in the top tabs and the bottom bar, and keep it in sight.
function showTab(name) {
  let inBar = false;
  for (const a of document.querySelectorAll('#cc-nav a, #cc-tabbar a')) {
    if (a.dataset.view === name) { a.setAttribute('aria-current', 'page'); inBar = inBar || !!a.closest('#cc-tabbar'); } else a.removeAttribute('aria-current');
  }
  const more = $('#more-btn');
  if (more) more.classList.toggle('on', !inBar);
  const nav = $('#cc-nav'), a = nav.querySelector('[aria-current="page"]');
  if (a && nav.scrollWidth > nav.clientWidth) nav.scrollLeft = a.offsetLeft - (nav.clientWidth - a.offsetWidth) / 2;
}
// Looks only. On a phone each table row is shown as a small card (theme.css), so every cell
// needs its column name: copy it from the table's header row into data-label.
function labelTables(root) {
  for (const t of root.querySelectorAll('table.tbl')) {
    const heads = [...t.querySelectorAll('thead th')].map((th) => th.textContent.trim());
    if (!heads.length) continue;
    for (const tr of t.querySelectorAll('tbody tr')) [...tr.children].forEach((td, i) => { if (heads[i] && td.dataset.label !== heads[i]) td.dataset.label = heads[i]; });
  }
}
for (const id of ['view', 'dlg-body']) new MutationObserver(() => labelTables(document.getElementById(id))).observe(document.getElementById(id), { childList: true, subtree: true });
window.addEventListener('hashchange', route);
async function route() {
  if (STALE) { location.reload(); return; } // a newer deploy is live: load it on this page switch
  if (!ME || ME.mustChangePassword || ME.needsTerms) return;
  if (needsNiche()) { clearNav(); viewNiche($('#view'), true); return; }
  let name = (location.hash.match(/^#\/(\w+)/) || [])[1] || 'home';
  if (name === 'pipeline') name = 'leads'; // old bookmarks
  // coming back from connecting Google Calendar (an owner setting) opens the owner Meetings page
  if (name === 'calendar' && isAdmin() && /[?&]google=/.test(location.hash)) name = 'meetings';
  const ownerPage = OWNER_PAGES.find((x) => x[0] === name);
  if (ownerPage && !isAdmin()) name = 'home';
  LENS = ownerPage && isAdmin() ? 'owner' : 'caller';
  showTab(LENS === 'owner' ? 'owner' : name);
  const view = $('#view');
  const fn = { home: viewHome, call: viewCall, leads: viewLeads, calendar: viewCalendar, leaderboard: viewBoard, stats: viewLeaderboard, compliance: viewCompliance, mypay: viewMyPay, niche: viewNiche,
    owner: viewHome, allleads: viewLeads, meetings: viewCalendar, teamstats: viewLeaderboard, dnc: viewCompliance, money: viewMoney, payouts: viewPayouts, team: viewTeam, messages: viewMessages, activity: viewActivity, clients: (v) => viewClients(v, CLIENT_HELPERS), tax: (v) => viewTax(v, { el, put, api, status, money, shortDay, todayInput, downloadCsv, ask, askFirst, askTick }), future: (v) => viewFuture(v, { el, put, api, status, openDialog, closeDialog: () => $('#dlg').close(), fmtTime, ask, askFirst, askTick }) }[name] || viewHome;
  // Each page gets its own box: when someone switches pages before the last one finished loading,
  // the slower page fills a box that is no longer on screen instead of replacing the new page.
  const target = el('div', { class: 'cc-page' }, el('p', { class: 'muted', text: 'Loading…' }));
  if (LENS === 'owner') {
    // the Owner tab: its own row of page buttons, then the page
    put(view, el('nav', { class: 'chips owner-nav', 'aria-label': 'Owner pages' },
      OWNER_PAGES.map(([k, label]) => el('a', { class: 'chip', href: `#/${k}`, 'aria-current': k === name ? 'page' : null, text: label }))), target);
    const cur = view.querySelector('.owner-nav [aria-current]');
    if (cur) cur.scrollIntoView({ block: 'nearest', inline: 'center' });
  } else put(view, target);
  try { await fn(target); } catch (e) { put(target, errorBox(e)); }
  const v = ownerPage && isAdmin() ? ['owner', `Owner: ${ownerPage[1]}`] : VIEWS.find((x) => x[0] === name) || ['home', 'Home'];
  if (target.isConnected) document.title = `${v[1]} | Command Center`;
}

// ---------- dialog ----------
// DLG_HOLD: set (to what ask() should say) while the pop-up shows something that cannot be shown again,
// such as new recovery codes. Close and Esc then ask first.
let DLG_HOLD = null;
function openDialog(title, body) {
  const d = $('#dlg');
  DLG_HOLD = null;
  $('#dlg-title').textContent = title;
  put($('#dlg-body'), body);
  if (!d.open) d.showModal();
}
async function closeDialogAsking() { if (DLG_HOLD && !(await ask(DLG_HOLD))) return; $('#dlg').close(); }
$('#dlg-close').addEventListener('click', closeDialogAsking);
$('#dlg').addEventListener('cancel', (e) => { if (DLG_HOLD) { e.preventDefault(); closeDialogAsking(); } });
$('#dlg').addEventListener('close', () => {
  DLG_HOLD = null;
  // an owner's Password box can hold typed passwords, a sign-in key or recovery codes: none of it stays in the page
  if (document.getElementById('two-step')) put($('#dlg-body'));
});

// ---------- ask first ----------
// Every one-tap button, tick box or drop-down that saves, changes, sends or deletes something asks
// here first, so nothing happens by accident (Tristan, Dec 19 2026: "confirm or submit buttons on
// everything that does something"). Forms that already have their own Save, Add or Submit button
// don't ask twice. Cancel has the focus, so a stray Enter does nothing. Resolves true only when the
// yes button is pressed; Cancel, Esc or a tap outside the box resolve false. Its own <dialog>, so
// it can open on top of the main pop-up without wiping what was typed there.
function ask({ title, text, yes, danger = false }) {
  const d = $('#ask');
  if (d.open) d.close('no');
  return new Promise((resolve) => {
    const no = el('button', { class: 'btn ghost', type: 'button', id: 'ask-no', text: 'Cancel', onclick: () => d.close('no') });
    const ok = el('button', { class: `btn${danger ? ' danger' : ''}`, type: 'button', id: 'ask-yes', text: yes, onclick: () => d.close('yes') });
    $('#ask-title').textContent = title;
    put($('#ask-body'), [].concat(text || []).map((t) => el('p', { text: t })), el('div', { class: 'actions start mt-1' }, ok, no));
    d.returnValue = '';
    d.addEventListener('close', () => resolve(d.returnValue === 'yes'), { once: true });
    d.showModal();
    no.focus();
  });
}
$('#ask').addEventListener('click', (e) => { if (e.target === e.currentTarget) e.currentTarget.close('no'); });
// onclick handler: ask, then run fn only on yes. opts may be a function (read when pressed).
// Function declarations, so the sign-out button near the top of this file can use them.
function askFirst(opts, fn) { return async (e) => { const btn = e?.currentTarget; if (await ask(typeof opts === 'function' ? opts() : opts)) return fn(btn); }; }
// A tick box that saves the moment it changes: ask first, and untick it again on no.
function askTick(opts, fn) {
  return async (e) => {
    const box = e.target;
    if (await ask(typeof opts === 'function' ? opts(box.checked) : opts)) return fn(box);
    box.checked = !box.checked;
  };
}
// A drop-down or number box that saves on change: ask first, and put the old value back on no.
function askChange(input, opts, fn) {
  let before = input.value;
  input.addEventListener('change', async () => {
    if (await ask(typeof opts === 'function' ? opts(input.value, before) : opts)) { before = input.value; fn(input); } else input.value = before;
  });
}
// what the Clients pages (clients.js) borrow from this file
const CLIENT_HELPERS = { el, put, api, openDialog, closeDialog: () => $('#dlg').close(), status, errorBox, fmtTime, ask, askFirst, askTick };

function passwordForm() {
  const st = el('p', { class: 'form-status', role: 'status' });
  const cur = el('input', { type: 'password', id: 'pw-cur', autocomplete: 'current-password' });
  const nxt = el('input', { type: 'password', id: 'pw-new', autocomplete: 'new-password', minlength: '12' });
  const nxt2 = el('input', { type: 'password', id: 'pw-new2', autocomplete: 'new-password', minlength: '12' });
  return el('form', { onsubmit: async (e) => {
    e.preventDefault();
    if (nxt.value !== nxt2.value) { status(st, 'The two new passwords do not match.', false); nxt2.focus(); return; }
    try { await api('POST', '/password', { current: cur.value, next: nxt.value, confirm: nxt2.value }); $('#dlg').close(); showLogin(); status($('#login-status'), 'Password changed. Sign in with your new password.'); } catch (err) { status(st, err.message, false); }
  } }, el('div', { class: 'field' }, el('label', { for: 'pw-cur', text: 'Current password' }), pwBox(cur)),
  el('div', { class: 'field mt-1' }, el('label', { for: 'pw-new', text: 'New password (at least 12 characters)' }), pwBox(nxt)),
  el('div', { class: 'field mt-1' }, el('label', { for: 'pw-new2', text: 'Confirm new password' }), pwBox(nxt2)),
  el('div', { class: 'actions start mt-2' }, el('button', { class: 'btn', type: 'submit', text: 'Change password' })), st);
}

// ---------- 2-step sign-in (owners): the section under Change password ----------
// On top of the password, sign-in asks for a 6-digit code from an authenticator app (src/cc/twostep.js on
// the server). Each owner turns it on for their own account here. The key and the recovery codes are shown
// once, by this code, and are never kept in the page after the box closes.
const copyButton = (text, label) => {
  const b = el('button', { class: 'btn small ghost', type: 'button', text: label, onclick: async () => {
    try { await navigator.clipboard.writeText(text); b.textContent = 'Copied'; } catch { b.textContent = 'Copy did not work: select the text'; }
    setTimeout(() => { b.textContent = label; }, 2500);
  } });
  return b;
};
const CODES_HOLD = { title: 'Close without saving your recovery codes?', text: ['They are shown only this once.', 'If you close now, you can make a new set later with a code from your authenticator app.'], yes: 'Close anyway' };
function twoStepSection() {
  const box = el('section', { class: 'two-step', id: 'two-step', 'aria-labelledby': 'two-step-h' });
  const body = (...kids) => put(box, el('h3', { id: 'two-step-h', text: '2-step sign-in' }), ...kids);
  const note = () => el('p', { class: 'form-status', role: 'status', 'aria-live': 'polite' });
  // a box for a code: the number keys for a 6-digit code, every key where a recovery code is welcome too
  const codeInput = (lettersToo) => el('input', { id: 'ts-code', class: 'code-in', type: 'text', inputmode: lettersToo ? 'text' : 'numeric', autocomplete: lettersToo ? 'off' : 'one-time-code', autocapitalize: 'none', autocorrect: 'off', spellcheck: 'false', maxlength: '24' });
  const reload = async () => { try { show((await api('GET', '/me/two-step')).twoStep); } catch (e) { body(errorBox(e)); } };
  const back = () => el('button', { class: 'btn small ghost', type: 'button', text: 'Cancel', onclick: reload });
  // The page behind the box shows whether it is on (Home's "Needs you", the Team list): redraw it when a
  // change is finished. Never while recovery codes are on screen, and never when a newer version of the
  // site is waiting, because route() would then reload the page and take the codes with it.
  const settle = (s) => { if (ME.twoStep === s.on) return; ME.twoStep = s.on; if (!STALE && /^#\/(home|owner|team)\b/.test(location.hash)) route(); };

  function show(s, msg) {
    DLG_HOLD = null;
    settle(s);
    const st = note();
    if (msg) status(st, msg);
    if (!s.on) {
      body(el('p', { class: 'm-0', id: 'two-step-state' }, el('span', { class: 'pill muted', text: 'Off' }), ' Your password alone signs you in.'),
        el('p', { class: 'small muted', text: 'With it on, signing in also asks for a 6-digit code from an authenticator app on your phone (Google Authenticator, Microsoft Authenticator, 1Password and others all work). A stolen or guessed password then opens nothing. Setting it up takes about two minutes, and a browser you keep signed in is not asked again until that sign-in ends.' }),
        el('div', { class: 'actions start' }, el('button', { class: 'btn small', type: 'button', id: 'two-step-on', text: 'Turn on 2-step sign-in', onclick: askPassword })), st);
      return;
    }
    body(el('p', { class: 'm-0', id: 'two-step-state' }, el('span', { class: 'pill ok', text: 'On' }), ` ${s.since ? `Since ${fmtTime(s.since)}. ` : ''}${plural(s.codesLeft, 'recovery code')} left.`),
      s.codesLeft <= 3 ? el('p', { class: 'small form-status error m-0 mt-05', text: s.codesLeft ? 'You are running low on recovery codes. Make a new set while you still have your phone.' : 'You have no recovery codes left. Make a new set now: without them, a lost phone locks you out.' }) : null,
      el('p', { class: 'small muted', text: 'Signing in asks for your password and then a 6-digit code from your authenticator app. A recovery code works in place of the 6-digit code, once each, if you lose your phone.' }),
      el('div', { class: 'actions start' }, el('button', { class: 'btn small ghost', type: 'button', id: 'two-step-codes', text: 'Make new recovery codes', onclick: newCodes }),
        el('button', { class: 'btn small ghost', type: 'button', id: 'two-step-off', text: 'Turn off…', onclick: turnOff })), st);
  }

  // step 1: the password, so nobody at an unlocked screen can tie the account to their own phone
  function askPassword() {
    const st = note(), pw = el('input', { type: 'password', id: 'ts-pw', autocomplete: 'current-password' });
    const go = el('button', { class: 'btn small', type: 'submit', text: 'Continue' });
    body(el('form', { id: 'two-step-start', onsubmit: async (e) => {
      e.preventDefault(); go.disabled = true;
      try { await scan(await api('POST', '/me/two-step/start', { password: pw.value })); } catch (err) { status(st, err.message, false); go.disabled = false; pw.select(); }
    } }, el('p', { class: 'm-0', text: 'Step 1 of 3. Type your password, so nobody at an unlocked screen can do this in your name.' }),
    el('div', { class: 'field mt-1' }, el('label', { for: 'ts-pw', text: 'Your password' }), pwBox(pw)),
    el('div', { class: 'actions start mt-1' }, go, back()), st));
    pw.focus();
  }

  // step 2: the key goes into the authenticator app (QR code, link or typed), and a first code proves it arrived
  async function scan(k) {
    const st = note(), code = codeInput(false);
    const canvas = el('canvas', { class: 'qr', id: 'ts-qr', role: 'img', 'aria-label': 'QR code for your authenticator app' });
    const go = el('button', { class: 'btn small', type: 'submit', text: 'Turn it on' });
    // el() writes only ordinary web links; this one is made by our own server and checked here
    const open = el('a', { id: 'ts-open', text: 'open it in an authenticator app on this device' });
    if (/^otpauth:\/\/totp\/[^\s<>"']+$/.test(k.uri)) open.setAttribute('href', k.uri);
    body(el('form', { id: 'two-step-confirm', onsubmit: async (e) => {
      e.preventDefault(); go.disabled = true;
      try { codes(await api('POST', '/me/two-step/confirm', { code: code.value }), '2-step sign-in is on. Every other browser that was signed in to your account has been signed out.'); }
      catch (err) { status(st, err.message, false); go.disabled = false; code.select(); }
    } }, el('p', { class: 'm-0', text: 'Step 2 of 3. In your authenticator app, add an account and scan this code.' }),
    el('div', { class: 'qr-box mt-1' }, canvas),
    el('p', { class: 'small m-0 mt-1' }, 'No camera to hand? You can ', open, ', or type this key into the app:'),
    el('p', { class: 'key-text m-0 mt-05' }, el('code', { id: 'ts-key', text: k.key.replace(/(.{4})(?=.)/g, '$1 ') }), ' ', copyButton(k.key, 'Copy key')),
    el('p', { class: 'small muted m-0 mt-05', text: `If the app asks: the account is ${k.account}, the type is time based, with 6 digits.` }),
    el('div', { class: 'field mt-1' }, el('label', { for: 'ts-code', text: 'Then type the 6-digit code the app shows' }), code),
    el('div', { class: 'actions start mt-1' }, go, back()), st));
    try { (await import('./qr.js?v=2026122103')).drawQr(canvas, k.uri, { atLeast: 720 }); }
    catch { canvas.parentElement.replaceWith(el('p', { class: 'small form-status error m-0 mt-1', text: 'The QR code could not be drawn here. Use the key below instead.' })); }
    code.focus();
  }

  // step 3 (and after "Make new recovery codes"): the codes, shown once
  function codes(r, msg) {
    const saved = el('input', { type: 'checkbox', id: 'ts-saved' });
    const done = el('button', { class: 'btn small', type: 'button', id: 'ts-done', text: 'Done', disabled: true, onclick: () => show(r.twoStep) });
    saved.addEventListener('change', () => { done.disabled = !saved.checked; DLG_HOLD = saved.checked ? null : CODES_HOLD; });
    const file = ['Gleyde Marketing /team: recovery codes for 2-step sign-in', `For: ${ME.name}`, `Made: ${fmtTime(Date.now())}`, '', ...r.recoveryCodes, '',
      'Each code works once, in place of the 6-digit code, if you lose your phone.', 'Keep this somewhere safe that is not your email, such as a password manager or a printed page.', ''].join('\n');
    DLG_HOLD = CODES_HOLD;
    // closed with "Close anyway" instead of Done: the page behind still learns that it is on
    $('#dlg').addEventListener('close', () => settle(r.twoStep), { once: true });
    body(el('p', { class: 'form-status ok m-0', role: 'status', text: msg }),
      el('p', { class: 'm-0 mt-1', text: 'Save these recovery codes now. Each one works once, in place of the 6-digit code, if you lose your phone. They are shown only this once.' }),
      el('ol', { class: 'codes-grid', id: 'ts-codes' }, r.recoveryCodes.map((c) => el('li', {}, el('code', { text: c })))),
      el('div', { class: 'actions start mt-1' }, copyButton(r.recoveryCodes.join('\n'), 'Copy codes'),
        el('button', { class: 'btn small ghost', type: 'button', id: 'ts-download', text: 'Download as a file', onclick: () => downloadFile('gleyde-marketing-recovery-codes.txt', file, 'text/plain') })),
      el('p', { class: 'small muted m-0 mt-1', text: 'Keep them somewhere that is not your email: a password manager, or a printed page in a safe place.' }),
      el('label', { class: 'check mt-1' }, saved, el('span', { text: 'I saved these codes somewhere safe.' })),
      el('div', { class: 'actions start mt-1' }, done));
  }

  function newCodes() {
    const st = note(), code = codeInput(false);
    const go = el('button', { class: 'btn small', type: 'submit', text: 'Make new codes' });
    body(el('form', { id: 'two-step-newcodes', onsubmit: async (e) => {
      e.preventDefault(); go.disabled = true;
      try { codes(await api('POST', '/me/two-step/codes', { code: code.value }), 'Your new recovery codes are ready. The old set no longer works.'); } catch (err) { status(st, err.message, false); go.disabled = false; code.select(); }
    } }, el('p', { class: 'm-0', text: 'A new set of ten recovery codes replaces the old set, which stops working at once. This needs a code from the app itself.' }),
    el('div', { class: 'field mt-1' }, el('label', { for: 'ts-code', text: '6-digit code from your authenticator app' }), code),
    el('div', { class: 'actions start mt-1' }, go, back()), st));
    code.focus();
  }

  function turnOff() {
    const st = note(), pw = el('input', { type: 'password', id: 'ts-pw', autocomplete: 'current-password' }), code = codeInput(true);
    const go = el('button', { class: 'btn small danger', type: 'submit', text: 'Turn off 2-step sign-in' });
    body(el('form', { id: 'two-step-off-form', onsubmit: async (e) => {
      e.preventDefault(); go.disabled = true;
      try { show((await api('POST', '/me/two-step/off', { password: pw.value, code: code.value })).twoStep, '2-step sign-in is off. Your password alone signs you in again.'); }
      catch (err) { status(st, err.message, false); go.disabled = false; }
    } }, el('p', { class: 'm-0', text: 'After this, your password alone signs you in, and your recovery codes stop working. Moving to a new phone? Turn it off here, then turn it on again with the new phone.' }),
    el('div', { class: 'field mt-1' }, el('label', { for: 'ts-pw', text: 'Your password' }), pwBox(pw)),
    el('div', { class: 'field mt-1' }, el('label', { for: 'ts-code', text: 'A code from your authenticator app, or a recovery code' }), code),
    el('div', { class: 'actions start mt-1' }, go, back()), st));
    pw.focus();
  }

  body(el('p', { class: 'muted m-0', text: 'Loading…' }));
  reload();
  return box;
}
// right after signing in with a recovery code: say so, and point at what to do next
function recoveryUsed(left) {
  openDialog('You signed in with a recovery code', el('div', { id: 'recovery-used' },
    el('p', { class: 'm-0', text: `That code is now used up. You have ${plural(left, 'recovery code')} left.` }),
    el('p', { text: 'If your phone is lost or replaced, turn 2-step sign-in off and on again to set it up on the new phone. If you still have the phone, make a new set of recovery codes when you are running low.' }),
    el('div', { class: 'actions start mt-1' }, el('button', { class: 'btn small', type: 'button', text: 'Open 2-step sign-in', onclick: () => openPassword(true) }),
      el('button', { class: 'btn small ghost', type: 'button', text: 'Not now', onclick: () => $('#dlg').close() }))));
}

// ---------- game: daily levels and the level-up pop-up (no ranks or badges on screen) ----------
const num = (n) => Number(n || 0).toLocaleString('en-US');
const LEVEL_NAMES = { dials: 'Dials', conversations: 'Conversations', booked: 'Meetings booked' };
function levelMeter(key, lv) {
  const span = Math.max(1, lv.to - lv.from);
  const done = lv.maxed ? 100 : Math.min(100, Math.round((100 * (lv.value - lv.from)) / span));
  const fill = el('span', { class: 'meter-fill' + (lv.maxed ? ' maxed' : '') });
  fill.style.width = done + '%';
  return el('div', { class: 'meter-row level' },
    el('div', { class: 'meter-top' }, el('span', {}, el('span', { class: 'lvl-badge', text: lv.maxed ? 'MAX' : `Lv ${lv.level + 1}` }), ' ', LEVEL_NAMES[key]),
      el('b', { text: lv.maxed ? `${num(lv.value)} · max level` : `${num(lv.value)} / ${num(lv.to)}` })),
    el('div', { class: 'meter', role: 'progressbar', 'aria-label': `${LEVEL_NAMES[key]}, level ${lv.level + 1}`, 'aria-valuemin': String(lv.from), 'aria-valuemax': String(lv.to), 'aria-valuenow': String(Math.min(lv.value, lv.to)) }, fill),
    lv.maxed ? null : el('p', { class: 'small muted m-0', text: `${num(lv.to - lv.value)} more to reach level ${lv.level + 2}` }));
}
function levelMeters(g) { return ['dials', 'conversations', 'booked'].map((k) => levelMeter(k, g.levels[k])); }
// remember the last levels seen today; when one goes up, celebrate
function celebrate(g) {
  if (!g || !ME) return;
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: TZ() }).format(new Date());
  const key = `gcc-game-${ME.id}`;
  let prev = null;
  try { prev = JSON.parse(localStorage.getItem(key) || 'null'); } catch { prev = null; }
  const cur = { day, dials: g.levels.dials.level, conversations: g.levels.conversations.level, booked: g.levels.booked.level };
  try { localStorage.setItem(key, JSON.stringify(cur)); } catch { /* private mode */ }
  if (!prev) return;
  const wins = [];
  if (prev.day === day) for (const k of ['dials', 'conversations', 'booked']) if (cur[k] > prev[k]) { const lv = g.levels[k]; wins.push(lv.maxed ? `${LEVEL_NAMES[k]}: max level today!` : `${LEVEL_NAMES[k]}: level ${lv.level + 1}! Next target: ${num(lv.to)}.`); }
  if (wins.length) levelUp(wins);
}
function levelUp(lines, title = 'Level up!') {
  document.querySelector('.levelup')?.remove();
  const colors = ['#2F6BD6', '#7FAEF0', '#F5B83D', '#15803D', '#C2334A'];
  const burst = el('div', { class: 'confetti', 'aria-hidden': 'true' });
  for (let i = 0; i < 36; i++) {
    const c = el('i');
    c.style.left = `${Math.round(Math.random() * 100)}%`;
    c.style.background = colors[i % colors.length];
    c.style.animationDelay = `${(Math.random() * 0.4).toFixed(2)}s`;
    c.style.transform = `rotate(${Math.round(Math.random() * 360)}deg)`;
    burst.append(c);
  }
  const box = el('div', { class: 'levelup', role: 'status' }, burst,
    el('div', { class: 'levelup-card' }, el('p', { class: 'levelup-h', text: title }), lines.map((t) => el('p', { class: 'm-0', text: t })),
      el('button', { class: 'btn small mt-1', type: 'button', text: 'Keep going', onclick: () => box.remove() })));
  document.body.append(box);
  setTimeout(() => box.remove(), 6000);
}

// ---------- home ----------
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
function meter(value, goal, label) {
  const pctDone = goal ? Math.min(100, Math.round((100 * value) / goal)) : 0;
  const fill = el('span', { class: 'meter-fill' });
  fill.style.width = pctDone + '%';
  return el('div', { class: 'meter-row' },
    el('div', { class: 'meter-top' }, el('span', { text: label }), el('b', { text: `${value} / ${goal}` })),
    el('div', { class: 'meter', role: 'progressbar', 'aria-label': label, 'aria-valuemin': '0', 'aria-valuemax': String(goal), 'aria-valuenow': String(Math.min(value, goal)) }, fill));
}
function tile(value, label) { return el('div', { class: 'stat' }, el('b', { text: String(value) }), el('span', { text: label })); }
// The team's Discord: a card at the top of Home until the person says they have joined (remembered on this
// device), then a quiet link at the bottom. The invite comes from /me, so only signed-in users ever get it.
const discordUrl = () => (/^https:\/\/(discord\.gg|discord\.com)\//.test(CFG?.discordUrl || '') ? CFG.discordUrl : null);
const discordKey = () => `cc-discord-joined-${ME.id}`;
const discordJoined = () => { try { return localStorage.getItem(discordKey()) === '1'; } catch { return false; } };
function discordCard() {
  if (!discordUrl() || discordJoined()) return null;
  const box = el('section', { class: 'join-card', id: 'join-discord', 'aria-labelledby': 'join-discord-h' },
    el('div', { class: 'join-text' }, el('h2', { id: 'join-discord-h', text: 'Join our Discord' }),
      el('p', { class: 'muted m-0', text: 'The team chat: questions, wins and updates from Sam and Tristan.' })),
    el('div', { class: 'join-actions' },
      el('a', { class: 'btn', href: discordUrl(), target: '_blank', rel: 'noopener noreferrer', text: 'Join Discord' }),
      el('button', { class: 'btn ghost', type: 'button', text: 'I\u2019ve joined', onclick: () => {
        try { localStorage.setItem(discordKey(), '1'); } catch { /* private mode: it just shows again next time */ }
        box.remove(); const g = $('#view .home-grid'); if (g && !$('#discord-link')) g.after(discordLink(true)); announce('Hidden. The Discord link stays at the bottom of Home.');
      } })));
  return box;
}
function discordLink(force) {
  if (!discordUrl() || !(force || discordJoined())) return null;
  return el('p', { class: 'small muted', id: 'discord-link' }, 'Team chat: ', el('a', { href: discordUrl(), target: '_blank', rel: 'noopener noreferrer', text: 'open our Discord' }));
}
function card(title, ...kids) { return el('section', { class: 'home-card' }, el('h2', { text: title }), ...kids); }
function upcomingList(rows, showBooker) {
  if (!rows.length) return el('p', { class: 'muted m-0', text: 'No meetings booked yet.' });
  return el('ul', { class: 'plain-list' }, rows.map((m) => el('li', {}, el('b', { text: m.business }), el('span', { class: 'muted', text: ` · ${fmtTime(m.startsAt)}${showBooker && m.bookedBy ? ` · booked by ${m.bookedBy}` : ''}` }))));
}
async function viewHome(view) {
  const h = await api('GET', mine('/home'));
  const caller = h.role !== 'admin';
  const teamGoal = card(caller ? 'Your goal this week' : 'Team goal this week', meter(h.team.weekBooked, h.team.weekGoal, caller ? 'Meetings you booked' : 'Meetings booked by the team'));
  if (caller) {
    const t = h.today;
    const e = h.earnings;
    const w = h.week;
    put(view,
      el('div', { class: 'home-head' }, el('div', {}, el('h1', { class: 'm-0', text: `Hi ${ME.name.split(' ')[0]}` }),
        el('p', { class: 'muted m-0' }, `${h.niche ? `Your niche: ${h.niche}` : 'No niche yet.'} · ${plural(h.openLeads, 'lead')} left to call · `, el('a', { href: '#/niche', id: 'change-niche', text: h.niche ? 'Change niche' : 'Pick a niche' }))),
      el('a', { class: 'btn big', href: '#/call', id: 'start-calling', text: 'Start calling' })),
      discordCard(),
      newYearCard(),
      firstWeekCard(h),
      el('div', { class: 'home-grid' },
        card('Today\u2019s levels', levelMeters(h.game),
          el('p', { class: 'streak m-0', text: h.streak ? `🔥 ${plural(h.streak, 'day')} in a row at your goal (${t.goal} dials)` : `Make ${t.goal} dials today to start a streak.` })),
        card('Your callbacks', h.callbacks.length ? el('ul', { class: 'plain-list' }, h.callbacks.map((c) => el('li', { class: c.overdue ? 'overdue' : null },
          el('b', { text: c.business }), el('span', { class: 'muted', text: ` · ${c.phone} · ${c.callbackAt == null ? 'no time set' : `${c.overdue ? 'overdue, was ' : ''}${fmtTime(c.callbackAt)}`}` })))) : el('p', { class: 'muted m-0', text: 'No callbacks due today.' })),
        card('Your upcoming meetings', upcomingList(h.upcoming, false)),
        card('Earnings', el('div', { class: 'stats-strip tight' }, tile(money(e.owedCents), 'owed to you'), tile(money(e.upcomingCents), 'coming as clients pay'), tile(money(e.paidCents), 'paid so far')),
          el('p', { class: 'small muted m-0', text: `You earn ${e.rates} for each client from a meeting you booked, paid once the client pays. If a client cancels before month ${e.months}, you are not paid for the months they don't pay.` }),
          h.w9 == null ? null : el('p', { class: 'small muted m-0', id: 'w9-line', text: h.w9 ? 'Tax form (W-9): on file.' : 'Tax form (W-9): not on file yet. Send it in your first week so nothing holds up your pay later. Ask us how to send it, and never post it in a chat.' }),
          el('a', { href: '#/mypay', class: 'small', text: 'See every payment' })),
        card('Your week', el('div', { class: 'stats-strip tight' }, tile(w.calls, 'calls'), tile(w.conversations, 'conversations'), tile(w.booked, 'meetings booked')),
          el('a', { href: '#/stats', class: 'small', text: 'See your stats' })),
        teamGoal), discordLink());
    celebrate(h.game);
    return;
  }
  const a = h.actions;
  const actions = [
    ...a.awaitingApproval.map((u) => ({ text: `${u.name} signed up and is waiting for approval.`, href: '#/team' })),
    ...a.noNiche.map((u) => ({ text: `${u.name} has no niche yet.`, href: '#/team' })),
    ...a.lowOnLeads.map((u) => ({ text: `${u.name} (${u.niche}) has only ${plural(u.callable, 'lead')} left to call.`, href: '#/allleads' })),
    a.unownedLeads ? { text: `${plural(a.unownedLeads, 'lead')} ${a.unownedLeads === 1 ? 'has' : 'have'} no caller yet.`, href: '#/team' } : null,
    a.payoutsOwed.count ? { text: `${plural(a.payoutsOwed.count, 'payout')} owed, ${money(a.payoutsOwed.cents)} total.`, href: '#/payouts' } : null,
    ...(a.noCallsYet || []).map((u) => ({ text: `${u.name} has made no calls in ${plural(u.days, 'day')}. Send a reminder or deactivate the account.`, href: '#/team' })),
    ...(a.noHours || []).map((u) => ({ text: `${u.name} has not saved meeting hours, so the calendar offers times without checking with them.`, href: '#/meetings' })),
    a.wrongNumbers?.warn ? { text: `${a.wrongNumbers.wrong} of ${a.wrongNumbers.calls} calls (${a.wrongNumbers.pct}%) reached a wrong number. The lead list needs a phone check.`, href: '#/teamstats' } : null,
    ...(a.signedNotAdded || []).map((x) => ({ text: `${x.business} paid the setup fee. Send the welcome email and add them to Clients.`, href: '#/clients' })),
    ...(a.unmarkedMeetings || []).map((x) => ({ text: `${x.business}, ${fmtTime(x.startsAt)}: mark the meeting held, no-show or canceled.`, href: '#/meetings' })),
    ...(a.followUpsDue || []).map((x) => ({ text: `Send ${x.business} ${x.label} (note ${x.n} of ${x.of} after the meeting).`, href: '#/meetings' })),
    a.registry?.due ? { text: !a.registry.loaded ? 'Numbers are not checked against the Do Not Call registry yet. Load the free list for five area codes.'
      : a.registry.expired ? 'A Do Not Call registry list is more than 31 days old. Load a new one.' : `Load a new Do Not Call registry list by ${shortDay(a.registry.goodUntil)}.`, href: '#/dnc' } : null,
    a.backup?.due ? { text: a.backup.lastAt ? (a.backup.drive?.failed ? `The weekly backup copy to Google Drive did not work: ${a.backup.drive.failed.why}` : `The newest backup outside Cloudflare is from ${fmtTime(a.backup.lastAt)}. Download a new one this week.`) : 'No backup has been downloaded yet. Keep a copy outside Cloudflare.', href: '#/owner', jump: 'backup-card' } : null,
    // about this owner's own account only; the line opens the Password box, where it is turned on
    a.twoStepOff ? { text: '2-step sign-in is off for your account. Turn it on under Password (about two minutes).', href: '#/owner', open: () => openPassword(true) } : null,
  ].filter(Boolean);
  // a line about something on this same page scrolls to it instead of opening another page
  const jumpTo = (id) => (e) => { const t = document.getElementById(id); if (!t) return; e.preventDefault(); t.scrollIntoView({ behavior: 'smooth', block: 'center' }); t.querySelector('button')?.focus({ preventScroll: true }); };
  const totals = (label, s) => card(label, el('div', { class: 'stats-strip tight' }, tile(s.dials, 'dials'), tile(s.conversations, 'conversations'), tile(s.booked, 'meetings booked'), tile(pct(s.bookingRate), 'booking rate')));
  const p = h.pipeline;
  put(view,
    el('div', { class: 'home-head' }, el('h1', { class: 'm-0', text: 'Team overview' }), el('a', { class: 'btn', href: '#/allleads', text: 'Open all leads' })),
    discordCard(),
    newYearCard(),
    el('div', { class: 'home-grid' },
      totals('Today', h.today), totals('This week', h.week),
      card('This month', el('ol', { class: 'funnel' }, el('li', {}, el('b', { text: String(p.booked) }), el('span', { text: 'booked' })),
        el('li', {}, el('b', { text: String(p.held) }), el('span', { text: 'held' })), el('li', {}, el('b', { text: String(p.closed) }), el('span', { text: 'closed' }))),
        el('p', { class: 'm-0 mt-1', text: `New monthly revenue: $${p.newMrr.toLocaleString('en-US')}` })),
      card('Needs you', actions.length ? el('ul', { class: 'plain-list' }, actions.map((x) => el('li', {}, el('a', { href: x.href, text: x.text, ...(x.jump ? { onclick: jumpTo(x.jump) } : x.open ? { onclick: (e) => { e.preventDefault(); x.open(); } } : {}) })))) : el('p', { class: 'muted m-0', text: 'Nothing waiting on you.' })),
      el('section', { class: 'home-card wide' }, el('h2', { text: 'Callers' }), h.callers.length ? el('div', { class: 'tbl-wrap' }, el('table', { class: 'tbl' }, el('caption', { class: 'sr-only', text: 'Callers today' }),
        el('thead', {}, el('tr', {}, ['Caller', 'Niche', 'Last active', 'Dials today', 'Booked this week', 'Leads left'].map((c, i) => el('th', { scope: 'col', class: i > 2 ? 'num' : null, text: c })))),
        el('tbody', {}, h.callers.map((c) => el('tr', {}, el('td', { text: c.name }), el('td', { text: c.niche || 'None' }), el('td', { text: c.lastActive ? fmtTime(c.lastActive) : 'Never' }),
          el('td', { class: 'num', text: String(c.dialsToday) }), el('td', { class: 'num', text: String(c.bookedWeek) }), el('td', { class: 'num' + (c.niche && c.callable < 20 ? ' warn' : ''), text: String(c.callable) }))))))
        : el('p', { class: 'muted m-0', text: 'No active callers yet. Approve sign-ups on the Team page.' }),
        a.wrongNumbers?.calls ? el('p', { class: 'small muted m-0 mt-1', id: 'wrong-numbers', text: `Wrong numbers so far: ${a.wrongNumbers.wrong} of ${a.wrongNumbers.calls} calls (${a.wrongNumbers.pct}%).` }) : null),
      card('Upcoming meetings', upcomingList(h.upcoming, true)),
      teamGoal, weeklyCard(), visitorsCard(), backupCard(a.backup)), discordLink());
}

// Owners: one file with the business records, to keep outside Cloudflare (src/cc/backup.js on the server).
// The file is made on the server and saved by the browser; every download is written to the activity log.
function downloadFile(name, text, type) {
  const a = el('a', { href: URL.createObjectURL(new Blob([text], { type })), download: name });
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
function backupCard(b) {
  const st = el('p', { class: 'form-status', role: 'status', 'aria-live': 'polite' });
  const d = b?.drive || {};
  const when = el('p', { class: 'm-0', id: 'backup-last', text: b?.lastAt ? `Newest copy outside Cloudflare: ${fmtTime(b.lastAt)}.` : 'No backup has been downloaded yet.' });
  const btn = el('button', { class: 'btn small', type: 'button', id: 'backup-go', text: 'Download backup', onclick: async () => {
    btn.disabled = true; status(st, 'Making the file…');
    try {
      const r = await api('GET', '/backup');
      downloadFile(r.filename, JSON.stringify(r.backup, null, 1), 'application/json');
      const rows = Object.values(r.backup.counts).reduce((x, y) => x + y, 0);
      when.textContent = 'Newest copy outside Cloudflare: just now.';
      status(st, `Saved ${r.filename} (${rows.toLocaleString('en-US')} rows). Move it somewhere private outside Cloudflare, such as the company Google Drive.`);
    } catch (e) { status(st, e.message, false); }
    btn.disabled = false;
  } });
  const toDrive = d.allowed ? el('button', { class: 'btn small ghost', type: 'button', id: 'backup-drive', text: 'Save to Google Drive now', onclick: askFirst({ title: 'Save a copy to Google Drive?', text: `It goes into the folder "${d.folder}" in the Drive of ${d.account}.`, yes: 'Save copy' }, async () => {
    toDrive.disabled = true; status(st, 'Saving to Google Drive…');
    try {
      const r = await api('POST', '/backup/drive', {});
      when.textContent = 'Newest copy outside Cloudflare: just now.';
      status(st, `Saved ${r.name} to Google Drive (${r.rows.toLocaleString('en-US')} rows).`);
    } catch (e) { status(st, e.message, false); }
    toDrive.disabled = false;
  }) }) : null;
  const driveLine = d.allowed
    ? (d.failed ? `The last try to save to Google Drive did not work (${fmtTime(d.failed.at)}): ${d.failed.why}` : `A copy goes to the Google Drive of ${d.account} by itself every ${d.everyDays} days, in the folder "${d.folder}". The newest ${d.keep} are kept.${d.lastAt ? ` Last one: ${fmtTime(d.lastAt)}.` : ' The first one is made within a day.'}`)
    : `To have a copy saved to the company Google Drive every week, open the Calendar page, press ${d.connected ? 'Reconnect' : 'Connect Google'} and allow Google Drive.`;
  return el('section', { class: 'home-card backup-card', id: 'backup-card' }, el('h2', { text: 'Backup' }), when,
    el('p', { class: 'small m-0 mt-1', id: 'backup-drive-line', text: driveLine }),
    el('p', { class: 'small muted m-0 mt-1', text: `One file with the business records: leads, calls, notes, meetings, clients, money, taxes and the team list. Passwords and sign-in links are never in it, and neither is the pool of businesses not handed out yet. It holds names, emails and phone numbers, so keep it private.${d.allowed ? '' : ` Download one every ${b?.everyDays || 7} days.`}` }),
    el('div', { class: 'row mt-1' }, btn, toDrive), st);
}

// Owners: visitors to the public site, from our own count (src/traffic.js on the server: no cookies, known
// bots and anyone signed in to /team left out). Loaded after the page, so Home never waits on it.
const PAGE_NAMES = { '/': 'Home page', '/r/': 'Free check reports', '/sample-report': 'Example report', '/about/': 'About', '/services/': 'Services', '/privacy/': 'Privacy notice', '/agreement/': 'Client agreement' };
const sourceName = (s) => (s === '(direct)' ? 'Typed the address or used a saved link' : s.startsWith('tag:') ? `Link tagged "${s.slice(4)}"` : s);
function visitorsCard() {
  const body = el('div', {}, el('p', { class: 'muted m-0', text: 'Loading…' }));
  const box = el('section', { class: 'home-card wide', id: 'visitors-card' }, el('h2', { text: 'Website visitors' }), body);
  const list = (title, rows) => el('div', { class: 'visit-col' }, el('h3', { text: title }),
    rows.length ? el('ul', { class: 'plain-list visit-list' }, rows.map(([label, n]) => el('li', {}, el('span', { text: label }), el('b', { text: n.toLocaleString('en-US') }))))
      : el('p', { class: 'small muted m-0', text: 'Nothing yet.' }));
  const count = (n, word, span, after = '') => tile(n.toLocaleString('en-US'), `${word}${n === 1 ? '' : 's'}${after}, ${span}`);
  api('GET', '/traffic?days=30').then((d) => {
    if (!d.on) { put(body, el('p', { class: 'muted m-0', text: 'Visitor counting is switched off (TRAFFIC in config.js).' })); return; }
    if (!d.since) { put(body, el('p', { class: 'muted m-0', text: 'No visits counted yet. Counting starts the day this version goes live, and shows people only: search engines, AI crawlers and anyone signed in to /team are left out.' })); return; }
    const n = d.next;
    const did = [['Ran the free check', n.checks], ['Left their contact details', n.leftDetails], ['Booked a meeting on the site', n.bookings], ['Sent a message', n.messages]].filter(([, v]) => v != null);
    put(body,
      el('div', { class: 'stats-strip tight visit-tiles' }, count(d.week.visitors, 'visitor', 'last 7 days'), count(d.total.visitors, 'visitor', 'last 30 days'), count(d.total.views, 'page', 'last 30 days', ' opened')),
      el('div', { class: 'visit-grid' },
        list('Where visits came from', d.sources.map((x) => [sourceName(x.source), x.views])),
        list('Pages opened', d.pages.map((x) => [PAGE_NAMES[x.path] || x.path, x.views])),
        list('What they did', did)),
      el('p', { class: 'small muted m-0 mt-1', text: `Last 30 days. Our own count, with no cookies: a visitor is one person on one day, and the lists count pages opened. Search engines, AI crawlers and anyone signed in to /team are left out. Counting started ${shortDay(Date.parse(d.since + 'T12:00:00Z'))}.` }));
  }).catch((e) => put(body, el('p', { class: 'form-status error m-0', text: e.message })));
  return box;
}

// A new caller's first week (CALLER_RULES in config.js): shown on Home until their first call is logged.
function firstWeekCard(h) {
  const f = h.firstWeek;
  if (!f) return null;
  const left = f.daysLeft === 0 ? 'Your first week is up, so make your first calls today.' : `${plural(f.daysLeft, 'day')} left in your first week.`;
  return el('section', { class: 'home-card wide first-week', id: 'first-week' }, el('h2', { text: 'Your first week' }),
    el('ol', { class: 'first-week-list' },
      el('li', {}, el('b', { text: 'Kickoff call (20 minutes). ' }), 'Reply to your welcome email, or message us in the team chat, with two times that work. We do one practice call together, then your first real calls.'),
      el('li', {}, el('b', { text: 'Make your first calls. ' }), `${left} After ${f.days} days with no calls, your leads may go back to the pool.`),
      el('li', {}, el('b', { text: 'Send your W-9. ' }), 'It is the IRS form for contractors (search "IRS Form W-9"). Ask us how to send it, and never post it in a chat.')),
    el('a', { class: 'btn', href: '#/call', text: 'Make a first call' }));
}

// Owners only, while the New Year rate is on: the deadline and the rate, so the closing call quotes it
// right. Callers never see it (they never mention a price, a plan or a deal).
function newYearCard() {
  const ny = CFG.newYear;
  if (!ny) return null;
  const left = ny.daysLeft === 0 ? 'last day today' : plural(ny.daysLeft, 'day') + ' left';
  return el('section', { class: 'home-card wide promo-card', id: 'new-year-card' }, el('h2', { text: `${ny.name}: sign by ${ny.endsLabel} (${left})` }),
    el('p', { class: 'm-0', text: `${ny.plans.map((x) => `${x.name} $${x.rate.toLocaleString('en-US')} (full $${x.full.toLocaleString('en-US')})`).join(' · ')} a month, plus the setup fee. Clients who sign by ${ny.endsLabel} keep that rate for as long as they stay. From the next day new clients pay full price.` }));
}

// The owners' weekly numbers email: sent only when an owner presses a button here, never on a timer
// (Tristan, Dec 19 2026). It goes to info@ and both owners (WEEKLY_REPORT in config.js).
function weeklyCard() {
  const st = el('p', { class: 'form-status', role: 'status', 'aria-live': 'polite' });
  const send = (week, label) => el('button', { class: week ? 'btn ghost' : 'btn', type: 'button', text: label, onclick: askFirst({ title: `${label}?`, text: 'The email goes to info@ and both owners now.', yes: 'Send it' }, async (btn) => {
    btn.disabled = true;
    try { const r = await api('POST', `/weekly-report${week ? `?week=${week}` : ''}`); status(st, r.message); } catch (e) { status(st, e.message, false); } finally { btn.disabled = false; }
  }) });
  return el('section', { class: 'home-card', id: 'weekly-email' }, el('h2', { text: 'Weekly numbers email' }),
    el('p', { class: 'small muted', text: 'Dials, meetings, closes and money in, next to the week before. It only goes out when you press a button.' }),
    el('div', { class: 'row' }, send('', "Email last week's numbers"), send('this', 'Email this week so far')), st);
}

// One-tap results: all start unselected; the one tapped shows as pressed, and a form it opens
// (callback time, booking calendar) scrolls into view so it is seen on the first tap.
function pick(btn, box) {
  for (const b of btn.parentElement.querySelectorAll('button')) b.setAttribute('aria-pressed', String(b === btn));
  if (box) requestAnimationFrame(() => box.scrollIntoView({ block: 'nearest', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }));
}

// The call script beside the lead card: steps in call order, then tap-to-open objection answers.
// Lines are filled in from the lead and its niche (src/cc/script.js); text only, never HTML.
function scriptPanel(lead) {
  const sc = CFG.script;
  const key = String(lead.industry || '').trim().toLowerCase();
  const talk = sc.niches[key] || sc.niches[key + 's'] || sc.fallback;
  const vals = { business: lead.business, owner: lead.owner || 'there', city: lead.city || 'your area', caller: ME.name.split(' ')[0], fromPrice: sc.fromPrice, callback: sc.callback || '', ...talk };
  const fill = (s) => s.replace(/\{(\w+)\}/g, (m, k) => (k in vals ? fill(String(vals[k])) : m));
  const lines = (arr, tip) => arr.map((t) => el('p', { class: tip ? 'say-tip' : null, text: fill(t) }));
  return el('aside', { class: 'panel script', 'aria-label': 'Call script' }, el('h2', { text: 'Call script' }),
    lead.industry && talk !== sc.fallback ? el('p', { class: 'small muted', text: `Lines are written for ${lead.industry.toLowerCase()}. Read them out loud until they sound like you.` }) : null,
    sc.steps.map((s) => [el('h3', { text: s.h }), lines(s.t, s.tip)]),
    el('h2', { class: 'mt-2', text: 'If they say…' }),
    el('p', { class: 'small muted', text: 'Agree, answer in one or two sentences, ask one question. Two no’s means no.' }),
    sc.objections.map((o) => el('details', { class: 'objection' }, el('summary', { text: fill(o.q) }), lines(o.a))));
}

// ---------- caller screen ----------
// One lead at a time, best to close first (the server ranks them). Saving a result returns the next
// lead in the same request, so it shows right away. No timer: callers take as long as they need.
async function viewCall(view, skip, preloaded) {
  const [next, game] = await Promise.all([preloaded ? Promise.resolve(preloaded) : api('GET', mine('/caller/next' + (skip ? `?skip=${skip}` : ''))), api('GET', '/game').catch(() => null)]);
  const strip = game ? el('section', { class: 'game-strip', 'aria-label': 'Your levels today' },
    el('div', { class: 'game-levels' }, levelMeters(game))) : null;
  celebrate(game);
  if (!next.lead) { put(view, el('h1', { text: 'Call' }), strip, el('div', { class: 'panel' }, el('p', { text: next.message }))); return; }
  const { lead, window: win, dnc } = next;
  const script = scriptPanel(lead);

  const card = el('section', { class: 'panel', 'aria-labelledby': 'lead-name' });
  const winPill = el('span', { class: `pill ${win.ok ? 'ok' : win.unknown ? 'maybe' : 'no'}`, text: win.ok ? `OK to call · ${win.local}` : win.unknown ? 'Time zone unknown' : 'Outside calling hours' });
  card.append(el('div', { class: 'row' }, el('h1', { id: 'lead-name', class: 'grow', text: lead.business }), el('span', { class: 'pill maybe', text: statusLabel(lead.status) })),
    next.why?.length ? el('p', { class: 'why-lead', 'aria-label': 'Why this lead is next' }, next.why.map((w) => el('span', { class: 'pill', text: w }))) : null,
    Number.isFinite(next.left) ? el('p', { class: 'small muted m-0', text: next.left ? `${next.left} more ready to call after this one.` : 'This is the last lead ready to call right now.' }) : null,
    el('dl', { class: 'kv' }, el('dt', { text: 'Owner' }), el('dd', { text: lead.owner || '—' }), el('dt', { text: 'Location' }), el('dd', { text: [lead.city, lead.state].filter(Boolean).join(', ') || '—' }),
      el('dt', { text: 'Industry' }), el('dd', { text: lead.industry || '—' }), el('dt', { text: 'Website' }), el('dd', {}, lead.website ? el('a', { href: lead.website, target: '_blank', rel: 'noopener noreferrer', text: lead.website }) : '—'),
      el('dt', { text: 'Calls so far' }), el('dd', { text: String(lead.call_count) }), lead.callback_at ? [el('dt', { text: 'Callback due' }), el('dd', { text: fmtTime(lead.callback_at, lead.timezone || TZ()) })] : null),
    el('p', {}, winPill, ' ', win.ok || win.unknown ? el('span', { class: 'small muted', text: win.reason }) : null, win.split ? el('span', { class: 'small muted', text: ' This state spans two time zones: check the city.' }) : null));
  if (next.saveWarning) card.append(el('p', { class: 'blocked', role: 'alert', text: next.saveWarning }));
  if (dnc) card.append(el('p', { class: 'blocked', role: 'alert', text: 'On the do-not-call list. Do not call this number.' }));
  else {
    const phone = el('button', { class: 'phone-btn', type: 'button', 'aria-describedby': 'phone-hint' }, lead.phone_display, el('small', { id: 'phone-hint', text: 'Click to copy the number' }));
    phone.addEventListener('click', async () => { try { await navigator.clipboard.writeText(lead.phone_display); announce('Phone number copied.'); phone.querySelector('small').textContent = 'Copied'; } catch { phone.querySelector('small').textContent = 'Select and copy: ' + lead.phone_display; } });
    if (!win.ok) card.append(el('p', { class: 'blocked', role: 'alert', text: win.reason }));
    card.append(phone, el('p', { class: 'small' }, el('a', { href: `tel:+1${lead.phone_norm}`, text: 'Call from this device' })));
  }

  // audit
  const auditBox = el('div', { class: 'mt-1' });
  const showAudit = (a) => put(auditBox, el('h2', { text: `Free check: ${a.score ?? 'not scored'}/100` }),
    a.talkingPoints?.length ? [el('p', { class: 'small muted', text: 'Say this (it is true, from the check):' }), el('ul', { class: 'say' }, a.talkingPoints.map((t) => el('li', { text: t.said })))] : el('p', { text: 'No problems found.' }),
    el('p', { class: 'small' }, el('a', { href: a.reportUrl, target: '_blank', rel: 'noopener', text: 'Open the report (the link you can send)' })));
  if (next.audit) showAudit(next.audit);
  else if (lead.website) checkButton(auditBox, lead.id, next.check, showAudit);
  else auditBox.append(el('p', { class: 'small muted', text: 'No website on file: add one on the Leads page to run the check.' }));
  card.append(auditBox);

  // notes + outcomes
  const noteIn = el('textarea', { id: 'call-note', rows: '3', maxlength: '4000' });
  const cName = el('input', { id: 'ct-name', value: lead.owner || '', autocomplete: 'off', maxlength: '100' });
  const cRole = el('input', { id: 'ct-role', value: lead.contact_role || '', autocomplete: 'off', maxlength: '60' });
  const cEmail = el('input', { id: 'ct-email', type: 'email', value: lead.email || '', autocomplete: 'off', maxlength: '200' });
  const contact = () => ({ contactName: cName.value.trim(), contactRole: cRole.value.trim(), contactEmail: cEmail.value.trim() });
  const need = CFG.required || {};
  // the fields a result needs, checked before sending (the server checks again)
  const missing = (outcome) => {
    for (const f of need[outcome] || []) {
      if (f === 'contactName' && !cName.value.trim()) return [cName, 'Enter the name of the person you spoke with.'];
      if (f === 'note' && !noteIn.value.trim()) return [noteIn, 'Add a note: why were they not interested?'];
    }
    return null;
  };
  const ost = el('p', { class: 'form-status', role: 'status', 'aria-live': 'polite' });
  const send = async (outcome, more = {}) => {
    const gap = missing(outcome);
    if (gap) { status(ost, gap[1], false); gap[0].focus(); return false; }
    try { const r = await api('POST', `/leads/${lead.id}/outcome?next=1`, { outcome, note: noteIn.value, ...contact(), ...more }); announce('Saved. Here is your next lead.'); await viewCall(view, 0, r.next); window.scrollTo(0, 0); return true; }
    catch (e) { status(ost, e.message, false); return false; }
  };
  // Tristan, 2026-12-18: Meeting booked has its own form (everything from the call + the closing
  // brief + notes), so the Log the call boxes hide while it is picked and nothing is asked twice.
  const logBox = el('div', {});
  const results = resultPicker(dnc, ost, (id) => {
    logBox.hidden = id === 'booked';
    if (id === 'callback') { const cb = callbackForm(lead); return { box: cb.box, submit: () => send('callback', cb.time() ? { callbackAt: cb.time() } : {}) }; }
    if (id === 'booked') { const box = bookingForm(lead, () => viewCall(view), () => ({ ...contact(), note: noteIn.value })); return { box, submit: () => box.submit() }; }
    return { submit: () => send(id) };
  });
  const { outcomes } = results;
  card.append(el('h2', { text: 'Log the call' }),
    el('p', { class: 'small muted', text: 'Pick what happened, then press Submit. The boxes below are optional. Meeting booked opens its own form with everything Sam and Tristan need.' }),
    fill(logBox, el('div', { class: 'grid-3' }, el('div', { class: 'field' }, el('label', { for: 'ct-name', text: 'Who you spoke with (optional)' }), cName),
      el('div', { class: 'field' }, el('label', { for: 'ct-role', text: 'Their role (optional)' }), cRole),
      el('div', { class: 'field' }, el('label', { for: 'ct-email', text: 'Their email (optional)' }), cEmail)),
    el('div', { class: 'field mt-1' }, el('label', { for: 'call-note', text: 'Notes: how the call went (optional)' }), noteIn),
    el('p', { class: 'small muted mt-1 m-0', text: 'Only you, Sam and Tristan see your notes.' })), outcomes, results.extra, results.submitRow, ost,
    el('div', { class: 'row mt-2' }, el('button', { class: 'btn small ghost', type: 'button', text: 'Skip this lead', onclick: () => viewCall(view, lead.id) }),
      el('span', { class: 'small muted', text: 'Skipping keeps it in your list for later.' })));
  if (next.notes.length) card.append(el('h2', { text: 'Earlier notes' }), next.notes.map(noteEl));
  put(view, el('div', { class: 'split' }, el('div', {}, strip, card), script));
}

const noteEl = (n) => el('div', { class: 'note' }, el('small', { text: `${n.author || 'Someone'} · ${fmtTime(n.created_at)}` }), n.body);

function callbackForm(lead) {
  const tz = lead.timezone || TZ();
  const input = el('input', { type: 'datetime-local', id: 'cb-at', class: 'inline' });
  const box = el('div', { class: 'panel mt-1' }, el('label', { for: 'cb-at', text: `Callback time, optional (your computer’s time zone; the lead is in ${tz}). Leave it empty if they didn't give one: the lead comes back to you tomorrow.` }), el('div', { class: 'row mt-1' }, input));
  return { box, input, time: () => new Date(input.value).getTime() || 0 };
}

// Tristan (2026-12-18): tapping one of the 8 results only picks it. A Submit button then shows under
// it (below the callback time or booking form, if the result has one) and nothing is saved until
// Submit is pressed. forms(id) -> { box?, submit() } where submit resolves true once saved.
function resultPicker(dnc, st, forms) {
  const outcomes = el('div', { class: 'outcomes', role: 'group', 'aria-label': 'Call outcome' });
  const extra = el('div');
  const btn = el('button', { class: 'btn submit-result', type: 'button', text: 'Submit' });
  const what = el('p', { class: 'small muted m-0', 'aria-live': 'polite' });
  const submitRow = el('div', { class: 'submit-row', hidden: true }, btn, what);
  let current = null;
  const lock = (on) => { btn.disabled = on; for (const b of outcomes.querySelectorAll('button')) b.disabled = on; };
  for (const [id, o] of Object.entries(CFG.outcomes)) {
    if (dnc && id !== 'dnc') continue;
    outcomes.append(el('button', { class: 'btn ghost', type: 'button', 'aria-pressed': 'false', 'data-outcome': id, text: o.label, onclick: (e) => {
      current = forms(id);
      put(extra, current.box || null);
      st.textContent = ''; st.classList.remove('error');
      what.textContent = id === 'dnc' ? 'Saves as Do not call: this number goes on the do-not-call list.' : `Saves as ${o.label}.`;
      submitRow.hidden = false;
      pick(e.currentTarget, current.box ? extra : submitRow);
    } }));
  }
  btn.addEventListener('click', async () => {
    if (!current) return;
    lock(true);
    let ok = false;
    try { ok = await current.submit(); } finally { if (ok) submitRow.hidden = true; if (!ok || outcomes.isConnected) lock(Boolean(ok)); }
  });
  return { outcomes, extra, submitRow };
}

// Same open times and the same month calendar as the public "Book a meeting" section: both come
// from slots() on the server, so callers can only book when Sam and Tristan can take the call.
function bookingForm(lead, done, extra = () => ({})) {
  const box = el('div', { class: 'panel mt-1' }, el('p', { class: 'muted', text: 'Loading open times…' }));
  box.submit = async () => { announce('Open times are still loading.'); return false; }; // until the open times load (or when there are none)
  api('GET', '/slots').then(({ slots, owner }) => {
    if (!slots.length) { put(box, el('p', { text: 'No open times right now. Sam and Tristan set their hours on the Calendar page.' })); return; }
    const tz = TZ();
    const dkey = (t) => new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(new Date(t));
    const days = new Map();
    for (const x of slots) { const k = dkey(x.start); if (!days.has(k)) days.set(k, []); days.get(k).push(x); }
    let chosen = null;
    const times = el('div', { class: 'slot-times', role: 'group', 'aria-label': 'Open times' });
    const dayH = el('p', { class: 'cal-day' });
    const theirs = el('p', { class: 'small muted m-0', 'aria-live': 'polite' });
    const timeFmt = new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: 'numeric', minute: '2-digit' });
    const showDay = (k, btn) => {
      for (const c of box.querySelectorAll('.cal-cell')) c.setAttribute('aria-pressed', String(c === btn));
      dayH.textContent = new Intl.DateTimeFormat('en-US', { timeZone: tz, weekday: 'long', month: 'long', day: 'numeric' }).format(new Date(days.get(k)[0].start));
      chosen = null;
      put(times, days.get(k).map((x) => el('button', { type: 'button', class: 'slot', 'aria-pressed': 'false', text: timeFmt.format(new Date(x.start)), onclick: (e) => {
        chosen = x.start; for (const b of times.querySelectorAll('.slot')) b.setAttribute('aria-pressed', String(b === e.currentTarget));
        theirs.textContent = lead.timezone && lead.timezone !== tz ? `That is ${new Intl.DateTimeFormat('en-US', { timeZone: lead.timezone, hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }).format(new Date(x.start))} for the business.` : '';
      } })));
    };
    // month grid: Sunday of this week to Saturday after the last open day (dates in the lead's zone)
    const [y0, m0, d0] = dkey(Date.now()).split('-').map(Number);
    const lastK = [...days.keys()].pop();
    const [y1, m1, d1] = lastK.split('-').map(Number);
    const start = new Date(Date.UTC(y0, m0 - 1, d0)); start.setUTCDate(start.getUTCDate() - start.getUTCDay());
    const end = new Date(Date.UTC(y1, m1 - 1, d1)); end.setUTCDate(end.getUTCDate() + (6 - end.getUTCDay()));
    const cells = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => el('span', { class: 'cal-head', 'aria-hidden': 'true', text: d }));
    let firstBtn = null, firstK = null;
    for (let d = new Date(start); d <= end; d.setUTCDate(d.getUTCDate() + 1)) {
      const k = d.toISOString().slice(0, 10), open = days.has(k);
      const label = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'long', month: 'long', day: 'numeric' }).format(d);
      const b = el('button', { type: 'button', class: 'cal-cell', 'aria-pressed': 'false', disabled: !open, 'aria-label': `${label}${open ? '' : ', no open times'}`, text: String(d.getUTCDate()) });
      if (open) { b.addEventListener('click', () => showDay(k, b)); if (!firstBtn) { firstBtn = b; firstK = k; } }
      cells.push(b);
    }
    const monthFmt = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'long', year: 'numeric' });
    const mA = monthFmt.format(new Date(Date.UTC(y0, m0 - 1, 1))), mB = monthFmt.format(new Date(Date.UTC(y1, m1 - 1, 1)));
    const x0 = extra();
    const ownerName = lead.owner && lead.owner.trim().toLowerCase() !== String(lead.business || '').trim().toLowerCase() ? lead.owner : '';
    const name = el('input', { id: 'bk-name', value: x0.contactName || ownerName, autocomplete: 'off', maxlength: '100' });
    const email = el('input', { id: 'bk-email', type: 'email', value: x0.contactEmail || lead.email || '', autocomplete: 'off', maxlength: '200' });
    const role = el('input', { id: 'bk-role', value: x0.contactRole || lead.contact_role || '', autocomplete: 'off', maxlength: '60' });
    const brief = closingBriefFields(lead);
    const callNote = el('textarea', { id: 'bk-note', rows: '3', maxlength: '4000' });
    // Tristan, Dec 20 2026: read the booking back and book only after a spoken yes (src/cc/brief.js checks it too).
    const said = el('input', { id: 'bk-confirmed', type: 'checkbox' });
    callNote.value = x0.note || '';
    const st = el('p', { class: 'form-status', role: 'status' });
    box.submit = async () => {
      if (!chosen) { status(st, 'Pick a day and a time.', false); return false; }
      for (const [inp, msg] of [[name, 'Enter their first name, as they said it on the call.'], [email, 'Enter the prospect’s email.']]) {
        if (!inp.value.trim()) { status(st, msg, false); inp.focus(); return false; }
      }
      const gap = brief.missing();
      if (gap) { status(st, gap[1], false); gap[0].focus(); return false; }
      if (!said.checked) { status(st, 'Read the day, time, their first name and email back to them, and tick the box once they say yes.', false); said.focus(); return false; }
      try {
        const r = await api('POST', '/meetings', { leadId: lead.id, startsAt: chosen, prospectName: name.value, prospectEmail: email.value, contactRole: role.value, note: callNote.value, brief: brief.values(), confirmedLive: said.checked });
        put(box, el('div', { class: 'ok-box', role: 'status' }, el('h2', { text: 'Meeting booked' }), el('p', { text: r.when }),
          el('p', { text: r.email.sent ? 'The confirmation email with the video link, calendar invite and report link is on its way.' : 'Email is not set up on the server: send this confirmation yourself.' }),
          r.email.sent ? null : el('pre', { class: 'wrap-pre', text: r.confirmationText }),
          el('button', { class: 'btn', type: 'button', text: 'Next lead', onclick: done })));
        announce('Meeting booked.');
        return true;
      } catch (e) { status(st, e.message, false); return false; }
    };
    put(box, el('h2', { text: 'Book the 15-minute call with Sam and Tristan' }),
      el('p', { class: 'small muted', text: `${owner ? `As an owner you can book any 30-minute slot, any day, any hour (Google Meet, 15 minutes). Callers and the website only see your saved hours, at least ${CFG.meetings.minNoticeHours} hours ahead.` : `Same open times as the Book a meeting calendar on the website (Google Meet, at least ${CFG.meetings.minNoticeHours} hours ahead).`} Times are Eastern time.${lead.timezone && lead.timezone !== tz ? ` The business is in ${lead.timezone.replace(/^.*\//, '').replace(/_/g, ' ')} time, so tell them their local time.` : ''}` }),
      el('div', { class: 'cal' }, el('p', { class: 'cal-month', text: mA === mB ? mA : `${mA} to ${mB}` }), el('div', { class: 'cal-grid' }, cells)),
      dayH, times, theirs,
      el('h3', { class: 'mt-2', text: 'Closing brief' }),
      el('p', { class: 'small muted', text: 'What Sam and Tristan need for the closing meeting. Boxes marked (optional) can be left empty.' }),
      el('div', { class: 'grid-3' }, el('div', { class: 'field' }, el('label', { for: 'bk-name', text: 'Their first name (who will be on the call)' }), name), el('div', { class: 'field' }, el('label', { for: 'bk-email', text: 'Prospect email' }), email),
        el('div', { class: 'field' }, el('label', { for: 'bk-role', text: 'Their role (optional)' }), role)),
      brief.box,
      el('div', { class: 'field mt-1' }, el('label', { for: 'bk-note', text: 'Notes: how the call went and anything else Sam and Tristan should know (optional)' }), callNote),
      el('p', { class: 'small muted m-0', text: 'Only you, Sam and Tristan see your notes.' }),
      el('label', { class: 'check mt-1 confirm-live' }, said, el('span', { text: 'I read back the day, time, their first name and email, and they said yes.' })),
      el('p', { class: 'small muted mt-1 m-0', text: 'Press Submit below to book it and send the confirmation.' }), st);
    showDay(firstK, firstBtn);
  }).catch((e) => put(box, errorBox(e)));
  return box;
}

// The closing brief questions (MEETINGS.closingBrief in config.js; the server checks them again).
function closingBriefFields(lead) {
  const fields = CFG.meetings?.brief || [];
  const inputs = {};
  const wraps = {};
  const box = el('div', { class: 'brief-grid' });
  for (const f of fields) {
    const id = `bk-${f.id}`;
    const inp = f.type === 'choice'
      ? el('select', { id }, el('option', { value: '', text: 'Choose' }), f.options.map((o) => el('option', { value: o, text: o })))
      : f.type === 'textarea' ? el('textarea', { id, rows: '2', maxlength: String(f.max || 600) })
      : el('input', { id, type: f.type === 'tel' ? 'tel' : 'text', autocomplete: 'off', maxlength: String(f.max || 200) });
    if (f.id === 'bestPhone') inp.value = lead.phone_display || lead.phone || '';
    inputs[f.id] = inp;
    wraps[f.id] = el('div', { class: `field${f.type === 'textarea' ? ' wide' : ''}` }, el('label', { for: id, text: f.label + (f.required === false ? ' (optional)' : '') }), inp);
    box.append(wraps[f.id]);
  }
  const values = () => Object.fromEntries(fields.map((f) => [f.id, inputs[f.id].value.trim()]));
  const shown = (f, v) => !f.whenNot || (Boolean(v[f.whenNot.field]) && v[f.whenNot.field] !== f.whenNot.value);
  const sync = () => { const v = values(); for (const f of fields) wraps[f.id].hidden = !shown(f, v); };
  for (const f of fields) inputs[f.id].addEventListener('change', sync);
  sync();
  return {
    box,
    values: () => { const v = values(); for (const f of fields) if (!shown(f, v)) delete v[f.id]; return v; },
    missing: () => {
      const v = values();
      const f = fields.find((x) => x.required !== false && shown(x, v) && !v[x.id]);
      return f ? [inputs[f.id], `${f.type === 'choice' ? 'Pick an answer for' : 'Fill in'}: ${f.label}`] : null;
    },
  };
}

// The saved closing brief on a meeting (Calendar), as a fold-out list.
function briefDetails(m) {
  let b = null;
  try { b = m.brief ? JSON.parse(m.brief) : null; } catch { b = null; }
  if (!b) return el('p', { class: 'small muted', text: 'No closing brief (booked before the brief was added, or on the website).' });
  const rows = [...(CFG.meetings?.brief || []), ...(CFG.meetings?.briefRetired || [])].filter((f) => b[f.id]);
  return el('details', { class: 'brief' }, el('summary', { text: 'Closing brief' }),
    el('dl', { class: 'kv' }, m.prospect_name ? [el('dt', { text: 'Who' }), el('dd', { text: m.prospect_name })] : null,
      rows.map((f) => [el('dt', { text: f.label }), el('dd', { text: b[f.id] })])));
}

// ---------- pipeline ----------
async function viewLeads(view) {
  const POOL = 'pool'; // owners only: loaded businesses no caller has been given yet
  let statusFilter = ownerView() ? '' : 'To call', q = '', callerFilter = '', nicheFilter = '', page = 0;
  const [callers, niches] = ownerView()
    ? await Promise.all([api('GET', '/users').then((r) => r.users.filter((u) => u.role === 'caller' && u.active)), api('GET', '/niches')])
    : [[], null];
  const callerSel = ownerView() ? el('select', { id: 'lead-caller', class: 'inline', onchange: (e) => { callerFilter = e.target.value; page = 0; load(); } },
    el('option', { value: '', text: 'All callers' }), el('option', { value: 'none', text: 'No caller yet' }),
    callers.map((u) => el('option', { value: String(u.id), text: `${u.name}${u.niche ? ' · ' + u.niche : ''}` }))) : null;
  const nicheNames = niches ? [...new Set([...niches.autofill.niches.map((n) => n.name), ...niches.industries])] : [];
  const nicheSel = ownerView() ? el('select', { id: 'lead-niche', class: 'inline', onchange: (e) => { nicheFilter = e.target.value; page = 0; load(); } },
    el('option', { value: '', text: 'All niches' }), nicheNames.map((n) => el('option', { value: n, text: n }))) : null;
  const chips = el('div', { class: 'chips', role: 'group', 'aria-label': 'Filter by status' });
  const table = el('div', { class: 'tbl-wrap' });
  const pager = el('div', { class: 'row mt-1' });
  const note = el('p', { class: 'small muted', id: 'lead-q-note', role: 'status', hidden: true });
  const search = el('input', { type: 'search', id: 'lead-q', class: 'inline grow', placeholder: 'Business, city, owner or phone' });
  const chip = (s, label) => el('button', { class: 'chip', type: 'button', 'aria-pressed': String(statusFilter === s), text: label, onclick: () => { statusFilter = s; page = 0; load(); } });
  const loadPool = async () => {
    const d = await api('GET', `/pool?${new URLSearchParams({ niche: nicheFilter, q, page: String(page) })}`);
    put(table, d.businesses.length ? el('table', { class: 'tbl' }, el('caption', { class: 'sr-only', text: 'Businesses not handed out yet' }),
      el('thead', {}, el('tr', {}, ['Business', 'Phone', 'City', 'Niche', 'Website'].map((h) => el('th', { scope: 'col', text: h })))),
      el('tbody', {}, d.businesses.map((b) => el('tr', {}, el('td', { text: b.business }), el('td', { text: b.dnc ? 'DO NOT CALL' : b.phone }),
        el('td', { text: [b.city, b.state].filter(Boolean).join(', ') }), el('td', { text: b.niche }),
        el('td', {}, b.website ? el('a', { href: b.website, target: '_blank', rel: 'noopener noreferrer', text: b.website.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '').slice(0, 40) }) : '—')))))
      : el('p', { class: 'muted', text: 'No businesses waiting match.' }));
    const last = Math.max(0, Math.ceil(d.total / 100) - 1);
    put(pager, d.total > 100 ? [
      el('button', { class: 'btn small ghost', type: 'button', text: 'Previous 100', disabled: page === 0, onclick: () => { page--; load(); } }),
      el('span', { class: 'small muted', text: `${(page * 100 + 1).toLocaleString()}-${Math.min(d.total, page * 100 + 100).toLocaleString()} of ${d.total.toLocaleString()}${d.capped ? '+' : ''}` }),
      el('button', { class: 'btn small ghost', type: 'button', text: 'Next 100', disabled: page >= last, onclick: () => { page++; load(); } })] : []);
  };
  const load = async () => {
    const d = await api('GET', mine(`/leads?${new URLSearchParams({ status: statusFilter === POOL ? '' : statusFilter, q, caller: callerFilter, niche: nicheFilter })}`));
    const counts = Object.fromEntries(d.counts.map((c) => [c.status, c.n]));
    const total = d.counts.reduce((s, c) => s + c.n, 0);
    // Tristan's order and wording: All, To Call, then each status after New
    put(chips, ...[['', `All (${total})`], ['To call', `To Call (${d.toCall})`], ...CFG.statuses.filter((s) => s !== 'New').map((s) => [s, `${statusLabel(s)} (${counts[s] || 0})`])].map(([s, label]) => chip(s, label)),
      ownerView() ? chip(POOL, `Not handed out yet (${(d.waiting || 0).toLocaleString()})`) : null);
    if (callerSel) callerSel.disabled = statusFilter === POOL;
    if (statusFilter === POOL) { note.hidden = true; return loadPool(); }
    put(pager);
    // a phone number searches every status, whichever chip is on; say so above the results
    note.textContent = d.phoneSearch && statusFilter ? `Phone number search: showing matches in every status, not just ${statusFilter === 'To call' ? 'To Call' : statusLabel(statusFilter)}.` : '';
    note.hidden = !note.textContent;
    put(table, d.leads.length ? el('table', { class: 'tbl' }, el('caption', { class: 'sr-only', text: 'Leads' }),
      el('thead', {}, el('tr', {}, ['Business', 'Phone', 'City', 'Industry', 'Status', 'Last call', ownerView() ? 'Caller' : null, 'Report', 'Log a call'].filter(Boolean).map((h) => el('th', { scope: 'col', text: h })))),
      el('tbody', {}, d.leads.map((l) => el('tr', { class: l.status === 'Callback' && l.callback_at && l.callback_at <= Date.now() ? 'due' : null },
        el('td', {}, el('button', { class: 'linkish', type: 'button', text: l.business, onclick: () => leadDialog(l.id, load) })),
        el('td', { text: l.dnc ? 'DO NOT CALL' : l.phone || '' }), el('td', { text: [l.city, l.state].filter(Boolean).join(', ') }), el('td', { text: l.industry || '' }),
        el('td', { text: statusLabel(l.status) }), el('td', { text: l.last_called_at ? fmtTime(l.last_called_at) : '—' }), ownerView() ? el('td', { text: l.assigned_name || 'No caller yet' }) : null,
        el('td', {}, l.audit_token ? el('a', { href: `/r/${l.audit_token}`, target: '_blank', rel: 'noopener', text: 'Report' }) : '—'),
        el('td', {}, l.dnc ? '—' : el('button', { class: 'btn small log-call', type: 'button', text: 'Log call', 'aria-label': `Log a call to ${l.business}`, onclick: () => logCallDialog(l.id, load) })))))) 
      : el('p', { class: 'muted', text: d.phoneSearch ? `No lead has that number.${isAdmin() ? ' Tap "Not handed out yet" to look through the businesses no caller has been given.' : ''}` : statusFilter === 'To call' ? 'Nobody left to call right now. New businesses in your niche are added automatically every morning. You can also switch to another open niche from the Niche page.' : 'No leads match.' }));
  };
  search.addEventListener('input', () => { q = search.value; page = 0; clearTimeout(search._t); search._t = setTimeout(load, 250); });
  const head = ownerView()
    ? [el('h1', { text: 'Leads' }), el('p', { class: 'muted', text: 'Every lead, for every caller. Filter by niche, caller or status. "Not handed out yet" shows the businesses loaded for automatic leads that no caller has been given yet.' })]
    : [el('h1', { text: 'Leads' }), el('p', { class: 'muted', text: `Your own list: new businesses and callbacks to call, best first. Only you and the owners can see it.${ME.niche ? ` Your niche: ${ME.niche}.` : ' You have not picked a niche yet.'}` })];
  put(view, head,
    el('div', { class: 'row' }, el('label', { for: 'lead-q', class: 'sr-only', text: 'Search leads' }), search,
      nicheSel ? [el('label', { for: 'lead-niche', class: 'sr-only', text: 'Filter by niche' }), nicheSel] : null,
      callerSel ? [el('label', { for: 'lead-caller', class: 'sr-only', text: 'Filter by caller' }), callerSel] : null),
    el('div', { class: 'mt-1' }, chips), note, table, pager);
  await load();
}

// log a call from the Leads list: same outcomes as the Call screen
async function logCallDialog(id, reload) {
  const d = await api('GET', `/leads/${id}`);
  const lead = { ...d.lead, phone_display: d.lead.phone_display };
  const noteIn = el('textarea', { id: 'lc-note', rows: '2', maxlength: '4000' });
  const st = el('p', { class: 'form-status', role: 'status', 'aria-live': 'polite' });
  const finish = async () => { $('#dlg').close(); announce('Saved.'); await reload(); const g = await api('GET', '/game').catch(() => null); celebrate(g); };
  const send = async (outcome, more = {}) => {
    try { await api('POST', `/leads/${id}/outcome`, { outcome, note: noteIn.value, ...more }); await finish(); return true; } catch (e) { status(st, e.message, false); return false; }
  };
  const noteBox = el('div', {});
  const results = resultPicker(d.dnc, st, (oid) => {
    noteBox.hidden = oid === 'booked'; // the booking form has its own notes box
    if (oid === 'callback') { const cb = callbackForm(lead); return { box: cb.box, submit: () => send('callback', cb.time() ? { callbackAt: cb.time() } : {}) }; }
    if (oid === 'booked') { const box = bookingForm(lead, finish, () => ({ note: noteIn.value })); return { box, submit: () => box.submit() }; }
    return { submit: () => send(oid) };
  });
  openDialog(`Log a call: ${lead.business}`, el('div', {},
    el('p', {}, d.dnc ? el('b', { text: 'On the do-not-call list. Do not call.' }) : [el('a', { href: `tel:+1${lead.phone_norm}`, class: 'phone-link', text: lead.phone_display || '' }), el('span', { class: 'small muted', text: ` · ${d.window.reason}` })]),
    fill(noteBox, el('div', { class: 'field' }, el('label', { for: 'lc-note', text: 'Notes: how the call went (optional)' }), noteIn),
      el('p', { class: 'small muted m-0', text: 'Only you, Sam and Tristan see your notes.' })),
    el('p', { class: 'small muted mt-1 m-0', text: 'What happened? Pick one, then press Submit.' }), results.outcomes, results.extra, results.submitRow, st));
}

// The free check button, or why it isn't there. check: { ok, reason } from the server
// (CALLER_CHECKS in config.js: owners only on /team).
function checkButton(box, leadId, check, onDone) {
  if (check && !check.ok) { box.append(el('p', { class: 'small muted', text: check.reason })); return; }
  const btn = el('button', { class: 'btn ghost small', type: 'button', text: 'Run the free check on their website' });
  const st = el('p', { class: 'form-status', role: 'status' });
  btn.addEventListener('click', askFirst({ title: 'Run the free check?', text: 'This checks their website now (about 20 seconds) and saves the report to this lead.', yes: 'Run the check' }, async () => { btn.disabled = true; st.textContent = 'Checking their website (about 20 seconds)…'; try { const r = await api('POST', `/leads/${leadId}/audit`, {}); onDone(r); } catch (e) { status(st, e.message, false); btn.disabled = false; } }));
  box.append(btn, st);
}

async function leadDialog(id, reload) {
  const d = await api('GET', `/leads/${id}`);
  const l = d.lead;
  const st = el('p', { class: 'form-status', role: 'status' });
  const sel = el('select', { id: 'ld-status', class: 'inline' }, CFG.statuses.filter((s) => ownerView() || !CFG.ownerStatuses.includes(s) || s === l.status).map((s) => el('option', { value: s, selected: s === l.status, text: statusLabel(s) })));
  const state = el('input', { id: 'ld-state', class: 'inline', value: l.state || '', maxlength: '2', size: '3' });
  const site = el('input', { id: 'ld-site', class: 'inline grow', value: l.website || '' });
  const email = el('input', { id: 'ld-email', class: 'inline grow', type: 'email', value: l.email || '' });
  const callers = ownerView() ? (await api('GET', '/users')).users.filter((u) => u.role === 'caller' && (u.active || u.id === l.assigned_to)) : [];
  const owner = ownerView() ? el('select', { id: 'ld-caller', class: 'inline' }, el('option', { value: '', text: 'No caller' }), callers.map((u) => el('option', { value: String(u.id), selected: u.id === l.assigned_to, text: u.name }))) : null;
  const noteIn = el('textarea', { id: 'ld-note', rows: '2' });
  const notes = el('div', {}, d.notes.map(noteEl));
  const body = el('div', {},
    el('dl', { class: 'kv' }, el('dt', { text: 'Phone' }), el('dd', { text: d.dnc ? `${l.phone_display} (DO NOT CALL)` : l.phone_display || '' }), el('dt', { text: 'Owner' }), el('dd', { text: l.owner || '—' }),
      el('dt', { text: 'Location' }), el('dd', { text: [l.city, l.state].filter(Boolean).join(', ') }), el('dt', { text: 'Local time' }), el('dd', { text: d.window.reason }),
      el('dt', { text: 'Source' }), el('dd', { text: l.source + (l.consent_at ? ' (asked to be contacted)' : '') }),
      d.audit ? [el('dt', { text: 'Free check' }), el('dd', {}, `${d.audit.score ?? '—'}/100 · `, el('a', { href: d.audit.reportUrl, target: '_blank', rel: 'noopener', text: 'report link' }))] : null),
    !d.audit && l.website ? (() => { const box = el('div', { class: 'mt-1' }); checkButton(box, id, d.check, (r) => put(box, el('p', {}, `Free check: ${r.score ?? 'not scored'}/100 · `, el('a', { href: r.reportUrl, target: '_blank', rel: 'noopener', text: 'report link' })))); return box; })() : null,
    el('div', { class: 'grid-2' },
      el('div', { class: 'field' }, el('label', { for: 'ld-status', text: 'Status' }), sel),
      el('div', { class: 'field' }, el('label', { for: 'ld-state', text: 'State (sets the time zone)' }), state),
      el('div', { class: 'field' }, el('label', { for: 'ld-site', text: 'Website' }), site),
      el('div', { class: 'field' }, el('label', { for: 'ld-email', text: 'Email' }), email),
      owner ? el('div', { class: 'field' }, el('label', { for: 'ld-caller', text: 'Caller (normally set by niche)' }), owner) : null),
    el('div', { class: 'row mt-1' }, el('button', { class: 'btn small', type: 'button', text: 'Save', onclick: async () => {
      try { await api('PATCH', `/leads/${id}`, { status: sel.value, state: state.value, website: site.value, email: email.value, ...(owner ? { assignedTo: owner.value ? Number(owner.value) : null } : {}) }); status(st, 'Saved.'); reload && reload(); } catch (e) { status(st, e.message, false); }
    } })), st,
    el('h2', { text: 'Notes' }), el('div', { class: 'field' }, el('label', { for: 'ld-note', text: 'Add a note' }), noteIn), el('p', { class: 'small muted m-0', text: 'Only you, Sam and Tristan see your notes.' }),
    el('div', { class: 'row mt-1' }, el('button', { class: 'btn small ghost', type: 'button', text: 'Add note', onclick: async () => {
      try { const r = await api('POST', `/leads/${id}/notes`, { body: noteIn.value }); noteIn.value = ''; put(notes, ...r.notes.map(noteEl)); } catch (e) { status(st, e.message, false); }
    } })), notes,
    d.calls.length ? [el('h2', { text: 'Call history' }), el('ul', {}, d.calls.map((c) => el('li', { text: `${fmtTime(c.created_at)} · ${c.name || ''} · ${CFG.outcomes[c.outcome]?.label || c.outcome}` })))] : null);
  openDialog(l.business, body);
}

// ---------- calendar ----------
// Month view: each day shows the meetings this person can see (callers: only their own, the server
// filters) and the open times callers and the website can book. Tap a day for its meetings and times.
// Owners: the notes to send after a held meeting that did not close (src/cc/followups.js). The site writes the
// note; the owner sends it from their own email and presses "Mark sent".
async function followUpPanel(reload) {
  const { notes } = await api('GET', '/followups');
  const st = el('p', { class: 'form-status', role: 'status', 'aria-live': 'polite' });
  const save = (x, body) => async () => { try { await api('POST', `/meetings/${x.id}/followup`, body); reload(); } catch (e) { status(st, e.message, false); } };
  return el('div', { class: 'panel', id: 'followups' }, el('h2', { class: 'mt-0', text: 'After the meeting' }),
    el('p', { class: 'small muted', text: 'Three notes for a prospect who has not decided: the recap the same day, one useful finding four days later, and a last check-in after ten days. Fill in the [brackets] and send it from your own email. Nothing is sent from here.' }),
    notes.length ? notes.map((x) => el('details', { class: 'followup', open: x.due }, el('summary', {}, el('b', { text: x.business }), ` · note ${x.n} of ${x.of}, ${x.label} · `, el('span', { class: `pill ${x.due ? 'maybe' : 'ok'}`, text: x.due ? 'Due now' : `Due ${shortDay(x.dueAt)}` })),
      el('p', { class: 'small' }, el('b', { text: 'Subject: ' }), x.subject), el('p', { class: 'small pre', text: x.text }),
      el('div', { class: 'row' },
        x.email ? el('a', { class: 'btn small', href: `mailto:${encodeURIComponent(x.email)}?cc=${encodeURIComponent(CFG.contactEmail)}&subject=${encodeURIComponent(x.subject)}&body=${encodeURIComponent(x.text)}`, text: 'Open in email' }) : null,
        el('button', { class: 'btn small ghost', type: 'button', text: 'Copy note', onclick: async () => { try { await navigator.clipboard.writeText(x.text); status(st, 'Note copied.'); } catch { status(st, 'Your browser did not allow copying. Select the text instead.', false); } } }),
        el('button', { class: 'btn small ghost', type: 'button', text: 'Mark sent', onclick: askFirst({ title: 'Mark this note sent?', text: `Note ${x.n} of ${x.of} to ${x.business}. Do this once you have sent it.`, yes: 'Mark sent' }, save(x, { action: 'sent', n: x.n })) }),
        el('button', { class: 'btn small ghost', type: 'button', text: 'Stop', onclick: askFirst({ title: 'Stop the follow-up?', text: `${x.business} comes off this list. Use this when they said no or asked for no more emails.`, yes: 'Stop', danger: true }, save(x, { action: 'stop' })) }))))
      : el('p', { class: 'muted m-0', text: 'Nobody to follow up with right now.' }), st);
}

async function viewCalendar(view, keep = {}) {
  const [{ meetings }, { slots }] = await Promise.all([api('GET', mine(`/meetings?from=${Date.now() - 14 * 86400e3}`)), api('GET', '/slots?view=callers')]);
  const tz = TZ();
  const dkey = (t) => new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(new Date(t));
  const timeFmt = new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: 'numeric', minute: '2-digit' });
  const byDay = new Map();
  const day = (k) => { if (!byDay.has(k)) byDay.set(k, { meetings: [], open: [] }); return byDay.get(k); };
  for (const m of meetings) day(dkey(m.starts_at)).meetings.push(m);
  for (const x of slots) day(dkey(x.start)).open.push(x);
  const todayK = dkey(Date.now());
  const keys = [...byDay.keys()].sort();
  const monthOf = (k) => k.slice(0, 7);
  const months = [];
  {
    const first = [todayK, ...keys][0] < todayK ? keys[0] : todayK;
    const last = keys.length && keys[keys.length - 1] > todayK ? keys[keys.length - 1] : todayK;
    let [y, mo] = first.split('-').map(Number);
    const end = monthOf(last);
    for (;;) { const mk = `${y}-${String(mo).padStart(2, '0')}`; months.push(mk); if (mk >= end) break; mo++; if (mo > 12) { mo = 1; y++; } }
  }
  const upcoming = keys.find((k) => k >= todayK && (byDay.get(k).meetings.length || byDay.get(k).open.length));
  let selected = keep.day && byDay.has(keep.day) ? keep.day : byDay.has(todayK) ? todayK : upcoming || todayK;
  let monthIdx = Math.max(0, months.indexOf(monthOf(selected)));

  const list = el('div');
  let lastDay = '';
  if (!meetings.length) list.append(el('p', { class: 'muted', text: ownerView() ? 'No meetings booked yet.' : 'You have not booked any meetings yet. Book one from the Call tab.' }));
  for (const m of meetings) {
    const d = fmtDay(m.starts_at);
    if (d !== lastDay) { list.append(el('h3', { text: d })); lastDay = d; }
    const st = el('p', { class: 'form-status', role: 'status' });
    const row = el('div', { class: 'panel', id: `mt-${m.id}` },
      el('div', { class: 'row' }, el('b', { class: 'grow', text: `${fmtTime(m.starts_at)} · ${m.business}` }), el('span', { class: `pill ${m.status === 'held' ? 'ok' : m.status === 'booked' ? 'maybe' : 'no'}`, text: m.status.replace('_', '-') })),
      el('p', { class: 'small' }, `${m.prospect_name || 'Prospect'} <${m.prospect_email}> · booked by ${m.booked_by_name || (m.booked_by === 0 ? 'the prospect, on the website' : null) || '—'} · `, el('a', { href: m.video_link, target: '_blank', rel: 'noopener noreferrer', text: 'video link' }),
        m.audit_token ? [' · ', el('a', { href: `/r/${m.audit_token}`, target: '_blank', rel: 'noopener', text: 'report' })] : null, m.email_sent ? ' · confirmation sent' : ' · confirmation NOT emailed'), briefDetails(m));
    if (ownerView()) {
      const ASK = {
        held: { title: 'Mark this meeting held?', text: `${m.business}, ${fmtTime(m.starts_at)}. Use this once the meeting happened.`, yes: 'Mark held' },
        no_show: { title: 'Mark this meeting a no-show?', text: `${m.business}, ${fmtTime(m.starts_at)}. The lead goes back to Callback.`, yes: 'Mark no-show' },
        canceled: { title: 'Cancel this meeting?', text: [`${m.business}, ${fmtTime(m.starts_at)}. The lead goes back to Callback.`, m.google_event_id ? 'Its Google Meet event is removed from the calendar too.' : null].filter(Boolean), yes: 'Cancel meeting', danger: true },
      };
      const set = (s) => askFirst(ASK[s], async () => { try { await api('PATCH', `/meetings/${m.id}`, { status: s }); viewCalendar(view, { day: selected }); } catch (e) { status(st, e.message, false); } });
      row.append(el('div', { class: 'row' }, el('button', { class: 'btn small ghost', type: 'button', text: 'Held', onclick: set('held') }), el('button', { class: 'btn small ghost', type: 'button', text: 'No-show', onclick: set('no_show') }),
        el('button', { class: 'btn small ghost', type: 'button', text: 'Cancel', onclick: set('canceled') }),
        m.status === 'held' ? el('button', { class: 'btn small', type: 'button', text: 'Record closed deal', onclick: () => openDialog(`Closed deal: ${m.business}`, dealForm(m)) }) : null), st);
    }
    list.append(row);
  }

  const monthLabel = el('p', { class: 'mc-month', 'aria-live': 'polite' });
  const prev = el('button', { class: 'btn small ghost mc-nav', type: 'button', 'aria-label': 'Previous month', text: '‹' });
  const next = el('button', { class: 'btn small ghost mc-nav', type: 'button', 'aria-label': 'Next month', text: '›' });
  const grid = el('div', { class: 'mc-grid', id: 'mc-grid' });
  const detail = el('div', { class: 'panel mc-day', id: 'mc-day' });
  const plural = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;

  const showDay = (k) => {
    selected = k;
    for (const c of grid.querySelectorAll('.mc-cell')) c.setAttribute('aria-pressed', String(c.dataset.day === k));
    const d = byDay.get(k) || { meetings: [], open: [] };
    const [y, mo, dd] = k.split('-').map(Number);
    const title = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'long', month: 'long', day: 'numeric' }).format(new Date(Date.UTC(y, mo - 1, dd)));
    put(detail, el('h2', { class: 'mt-0', text: title }),
      el('h3', { text: ownerView() ? 'Meetings' : 'Your meetings' }),
      d.meetings.length ? el('ul', { class: 'mc-meetings' }, d.meetings.map((m) => el('li', {}, el('a', { href: `#mt-${m.id}`, onclick: (e) => { e.preventDefault(); const r = $(`#mt-${m.id}`); r.scrollIntoView({ block: 'center' }); r.classList.remove('mc-flash'); void r.offsetWidth; r.classList.add('mc-flash'); } },
        el('b', { text: timeFmt.format(new Date(m.starts_at)) }), ` ${m.business}`), ' ', el('span', { class: `pill ${m.status === 'held' ? 'ok' : m.status === 'booked' ? 'maybe' : 'no'}`, text: m.status.replace('_', '-') }))))
        : el('p', { class: 'muted small', text: 'No meetings this day.' }),
      el('h3', { text: 'Open times to book' }),
      d.open.length ? [el('div', { class: 'mc-open', role: 'list', 'aria-label': 'Open times' }, d.open.map((x) => el('span', { class: 'mc-time', role: 'listitem', text: timeFmt.format(new Date(x.start)) }))),
        el('p', { class: 'small muted', text: ownerView() ? `These are the times callers and the website can book (your saved hours, at least ${CFG.meetings.minNoticeHours} hours ahead). You can still book any time from the Call tab.` : 'Offer these times on your calls, then book the one they pick from the Call tab.' })]
        : el('p', { class: 'muted small', text: k < todayK ? 'This day has passed.' : 'No open times this day.' }));
  };

  const drawMonth = () => {
    const mk = months[monthIdx];
    const [y, mo] = mk.split('-').map(Number);
    monthLabel.textContent = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'long', year: 'numeric' }).format(new Date(Date.UTC(y, mo - 1, 1)));
    prev.disabled = monthIdx === 0; next.disabled = monthIdx === months.length - 1;
    const cells = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => el('span', { class: 'cal-head', 'aria-hidden': 'true', text: d }));
    const lead = new Date(Date.UTC(y, mo - 1, 1)).getUTCDay();
    for (let i = 0; i < lead; i++) cells.push(el('span', { class: 'mc-blank', 'aria-hidden': 'true' }));
    const daysIn = new Date(Date.UTC(y, mo, 0)).getUTCDate();
    for (let n = 1; n <= daysIn; n++) {
      const k = `${mk}-${String(n).padStart(2, '0')}`;
      const d = byDay.get(k) || { meetings: [], open: [] };
      const live = d.meetings.filter((m) => m.status !== 'canceled').length;
      const label = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'long', month: 'long', day: 'numeric' }).format(new Date(Date.UTC(y, mo - 1, n)));
      const b = el('button', { type: 'button', class: `mc-cell${k === todayK ? ' today' : ''}${k < todayK ? ' past' : ''}${d.open.length ? ' has-open' : ''}`, 'data-day': k, 'aria-pressed': String(k === selected),
        'aria-label': `${label}${k === todayK ? ', today' : ''}: ${plural(live, 'meeting')}, ${plural(d.open.length, 'open time')}`, onclick: () => showDay(k) },
        el('span', { class: 'mc-n', text: String(n) }),
        live ? el('span', { class: 'mc-badge', 'aria-hidden': 'true', text: String(live) }) : null,
        d.open.length ? el('span', { class: 'mc-free', 'aria-hidden': 'true' }, String(d.open.length), el('span', { class: 'mc-free-lbl', text: ' open' })) : null);
      cells.push(b);
    }
    put(grid, cells);
  };
  prev.addEventListener('click', () => { monthIdx--; drawMonth(); });
  next.addEventListener('click', () => { monthIdx++; drawMonth(); });
  drawMonth(); showDay(selected);

  const totals = { mine: meetings.filter((m) => m.status === 'booked' && m.starts_at > Date.now()).length, open: slots.length };
  put(view, el('h1', { text: 'Calendar' }),
    el('p', { class: 'muted', text: `${ownerView() ? 'Every meeting on the team, and the open times callers can book.' : 'The meetings you booked, and the open times you can book.'} Walkthroughs are ${CFG.meetings.lengthMin} minutes. Times shown in ${tz}.` }),
    el('div', { class: 'stats-strip mt-1 mc-stats' }, tile(totals.mine, ownerView() ? 'upcoming meetings' : 'your upcoming meetings'), tile(totals.open, `open times in the next ${CFG.meetings.daysAhead} days`)),
    el('div', { class: 'mc-wrap' },
      el('div', { class: 'panel mc-cal' }, el('div', { class: 'mc-head' }, prev, monthLabel, next), grid,
        el('p', { class: 'mc-legend small muted' }, el('span', { class: 'mc-badge', 'aria-hidden': 'true', text: '1' }), ' meetings', el('span', { class: 'mc-key-open', 'aria-hidden': 'true' }), ' has open times')),
      detail),
    ownerView() ? await followUpPanel(() => viewCalendar(view, { day: selected })) : null,
    ownerView() ? await googlePanel() : null,
    ownerView() ? await availabilityEditor() : null,
    el('h2', { text: ownerView() ? 'Every meeting' : 'All your meetings' }), list);
}

// Owners: connect the info@ Google Calendar so each booked meeting gets its own Google Meet,
// which lets the invited business in without knocking (src/google.js).
const GOOGLE_RESULT = {
  ok: ['Google Calendar is connected. New meetings get their own Google Meet on the info@ calendar.', true],
  wrongaccount: ['That was not the info@ account. Press Connect again and choose info@gleydetechnologies.com.', false],
  expired: ['That sign-in took too long or was already used. Press Connect again.', false],
  cancelled: ['Google sign-in was cancelled. Nothing changed.', false],
  failed: ['Google did not give the site access. Press Connect again; if it repeats, check the Google Cloud setup.', false],
  notsetup: ['Google is not set up on the site yet.', false],
  nocalendar: ['Google was not allowed to use the calendar, so nothing changed. Press Connect again and tick both boxes.', false],
};
async function googlePanel() {
  let g;
  try { ({ google: g } = await api('GET', '/google')); } catch (e) {
    // never let this panel take the Calendar page down with it
    return el('div', { class: 'panel' }, el('h2', { text: 'Google Meet for booked meetings' }), el('p', { class: 'small muted', text: `Could not load the Google status: ${e.message}` }));
  }
  const st = el('p', { class: 'form-status', role: 'status' });
  const r = (location.hash.match(/[?&]google=(\w+)/) || [])[1];
  if (r && GOOGLE_RESULT[r]) { status(st, ...GOOGLE_RESULT[r]); history.replaceState(null, '', '#/meetings'); }
  const connect = el('button', { class: 'btn small', type: 'button', text: g.connected ? 'Reconnect' : 'Connect Google', onclick: async () => {
    connect.disabled = true;
    try { location.href = (await api('POST', '/google/connect', {})).url; } catch (e) { status(st, e.message, false); connect.disabled = false; }
  } });
  const off = g.connected ? el('button', { class: 'btn small ghost', type: 'button', text: 'Disconnect', onclick: askFirst({ title: 'Disconnect Google?', text: 'New meetings then use the shared Google Meet room until you connect again.', yes: 'Disconnect', danger: true }, async () => {
    try { await api('DELETE', '/google'); route(); } catch (e) { status(st, e.message, false); }
  }) }) : null;
  const text = !g.configured ? 'Not set up yet. Until it is, every meeting uses the shared Google Meet room, and businesses knock to be let in.'
    : g.connected ? `Connected as ${g.email}. Each new meeting gets its own Google Meet on that calendar: the business, Tristan and Sam are invited and go straight in; anyone else knocks.${g.drive ? ' The weekly backup copy goes to the same Google Drive.' : ' To also save a weekly backup copy to that Google Drive, press Reconnect and allow Google Drive. The site can only see files it made itself.'}`
      : `Ready to connect. Press Connect Google and sign in as ${g.host}. Until then, meetings use the shared room.`;
  return el('div', { class: 'panel' }, el('h2', { text: 'Google Meet for booked meetings' }), el('p', { class: 'small', text }),
    g.configured ? el('div', { class: 'row' }, connect, off) : null, st);
}

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const toHHMM = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const fromHHMM = (s) => { const [h, m] = s.split(':').map(Number); return h * 60 + (m || 0); };
async function availabilityEditor() {
  const { availability, timezone } = await api('GET', '/availability');
  const mine = availability.filter((a) => a.user_id === ME.id);
  const rows = el('div');
  let n = 0;
  const addRow = (b = { weekday: 1, start_min: 540, end_min: 1020 }) => {
    const i = n++;
    const day = el('select', { class: 'inline', id: `av-d-${i}`, 'aria-label': 'Day' }, DAYS.map((d, k) => el('option', { value: String(k), selected: k === b.weekday, text: d })));
    const s = el('input', { type: 'time', class: 'inline', value: toHHMM(b.start_min), 'aria-label': 'From', step: '900' });
    const e = el('input', { type: 'time', class: 'inline', value: toHHMM(b.end_min), 'aria-label': 'To', step: '900' });
    const r = el('div', { class: 'row mt-1 av-row' }, day, s, el('span', { text: 'to' }), e, el('button', { class: 'btn small ghost', type: 'button', text: 'Remove', onclick: () => r.remove() }));
    rows.append(r);
  };
  mine.forEach(addRow);
  const st = el('p', { class: 'form-status', role: 'status' });
  const others = availability.filter((a) => a.user_id !== ME.id);
  return el('details', { class: 'panel', open: mine.length ? null : true }, el('summary', { text: `Your weekly availability (${timezone})` }), rows,
    el('div', { class: 'row mt-1' }, el('button', { class: 'btn small ghost', type: 'button', text: 'Add a time block', onclick: () => addRow() }),
      el('button', { class: 'btn small', type: 'button', text: 'Save availability', onclick: async () => {
        const blocks = [...rows.querySelectorAll('.av-row')].map((r) => { const [d, s, e] = r.querySelectorAll('select, input'); return { weekday: Number(d.value), start: fromHHMM(s.value), end: fromHHMM(e.value) }; });
        try { await api('PUT', '/availability', { blocks }); status(st, 'Saved. Callers now see the new open times.'); } catch (e) { status(st, e.message, false); }
      } })), st,
    others.length ? el('p', { class: 'small muted', text: 'Others: ' + others.map((a) => `${a.name} ${DAYS[a.weekday].slice(0, 3)} ${toHHMM(a.start_min)}–${toHHMM(a.end_min)}`).join(' · ') }) : null);
}

function dealForm(m) {
  const pkgs = CFG.packages;
  const pkg = el('select', { id: 'dl-pkg' }, el('option', { value: '', text: 'Choose' }), pkgs.map((p) => el('option', { value: p.id, text: p.name })));
  const setup = el('input', { id: 'dl-setup', type: 'number', min: '0', step: '0.01', inputmode: 'decimal' });
  const monthly = el('input', { id: 'dl-monthly', type: 'number', min: '0', step: '0.01', inputmode: 'decimal' });
  const rateNote = el('p', { class: 'muted', id: 'dl-rate', hidden: true });
  // from February 1: 10% off for paying 3 or 12 months at a time (PAY_AHEAD in config.js)
  const ahead = CFG.payAhead ? el('select', { id: 'dl-ahead' }, el('option', { value: '1', text: 'Every month' }), CFG.payAhead.months.map((n) => el('option', { value: String(n), text: `${n} months at a time, ${CFG.payAhead.pct}% off` }))) : null;
  const aheadNote = el('p', { class: 'muted', id: 'dl-ahead-note', hidden: true });
  const showAhead = () => {
    const n = ahead ? Number(ahead.value) : 1, full = Math.round(Number(monthly.value) * 100);
    aheadNote.hidden = !(n > 1 && full > 0);
    if (aheadNote.hidden) return;
    const each = Math.round((full * (100 - CFG.payAhead.pct)) / 100);
    aheadNote.textContent = `${money(each)} a month after the discount, so ${money(each * n)} every ${n} months. Leave the full price in the box: the discount is taken off when you save.`;
  };
  if (ahead) { ahead.addEventListener('change', showAhead); monthly.addEventListener('input', showAhead); }
  pkg.addEventListener('change', () => {
    const p = pkgs.find((x) => x.id === pkg.value);
    if (p) { setup.value = String(p.setup); monthly.value = String(p.monthly); }
    // New Year rate: the lower monthly price is filled in; the full price is shown so it can be typed instead
    rateNote.hidden = !(p && p.rate);
    if (p && p.rate) rateNote.textContent = `${p.rate} filled in ($${p.monthly.toLocaleString('en-US')}/mo, kept as long as they stay). Full price is $${p.fullMonthly.toLocaleString('en-US')}/mo.`;
    showAhead();
  });
  const st = el('p', { class: 'form-status', role: 'status' });
  const submit = el('button', { class: 'btn', type: 'submit', id: 'dl-go', text: 'Record deal' });
  return el('form', { onsubmit: async (e) => {
    e.preventDefault();
    if (submit.disabled) return;
    submit.disabled = true; submit.textContent = 'Recording...';
    try {
      const r = await api('POST', '/deals', { leadId: m.lead_id, meetingId: m.id, package: pkg.value, setup: setup.value, monthly: monthly.value, ...(ahead ? { payMonths: Number(ahead.value) } : {}) });
      const msg = r.commissions.length ? `Deal recorded. ${r.caller}'s commission (${rateText(r.rates)}): ${r.commissions.map((c) => `${c.label} ${money(c.amountCents)}`).join(', ')}. See Payouts.` : 'Deal recorded. No caller commission (no caller booked this meeting).';
      // the form closes and a confirmation pops up, so nobody presses twice
      openDialog('Deal recorded', el('div', { id: 'deal-done' }, el('p', { text: `${m.business}: ${msg}` }),
        el('div', { class: 'row mt-1' }, el('a', { class: 'btn', href: '#/payouts', text: 'Go to Payouts', onclick: () => $('#dlg').close() }),
          el('button', { class: 'btn ghost', type: 'button', text: 'Close', onclick: () => $('#dlg').close() }))));
    } catch (err) { status(st, err.message, false); submit.disabled = false; submit.textContent = 'Record deal'; }
  } }, el('div', { class: 'grid-2' },
    el('div', { class: 'field' }, el('label', { for: 'dl-pkg', text: 'Package' }), pkg),
    el('div', { class: 'field' }, el('label', { for: 'dl-setup', text: 'Setup fee (USD)' }), setup),
    el('div', { class: 'field' }, el('label', { for: 'dl-monthly', text: 'Monthly price (USD)' }), monthly),
    ahead ? el('div', { class: 'field' }, el('label', { for: 'dl-ahead', text: 'How they pay' }), ahead) : null), rateNote, aheadNote,
  el('p', { class: 'small muted', text: `The caller commission goes to ${m.booked_by_name || 'the person who booked the meeting'}.` }),
  el('div', { class: 'actions start mt-1' }, submit), st);
}

// ---------- leaderboard (everyone sees it; only callers are on it) ----------
// Ranked by revenue produced, then meetings booked, then dials. Never commission, earnings or rates.
const BOARD_TABS = [['week', 'Weekly'], ['month', 'Monthly'], ['all', 'All time']]; // Monthly in the middle (the default)
let boardPeriod = null;
async function viewBoard(view) {
  const s = await api('GET', `/board?${new URLSearchParams({ ...(boardPeriod ? { period: boardPeriod } : {}) })}`);
  boardPeriod = s.period;
  const tz = TZ();
  const fmt = (t, o) => new Date(t).toLocaleDateString('en-US', { timeZone: tz, ...o });
  // three buttons, Monthly in the middle; the one picked is solid blue. Always the current month or week.
  const tabs = el('div', { class: 'chips board-tabs', role: 'group', 'aria-label': 'Leaderboard period' },
    BOARD_TABS.map(([k, label]) => el('button', { class: 'chip', type: 'button', 'aria-pressed': String(s.period === k), text: label, onclick: () => { boardPeriod = k; viewBoard(view); } })));
  const span = s.period === 'all' ? 'All time' : `${fmt(s.from, { month: 'short', day: 'numeric' })} to ${fmt(s.to - 1, { month: 'short', day: 'numeric', year: 'numeric' })}`;
  const ranked = s.rows.filter((r) => r.rank);
  const podium = ranked.filter((r) => r.rank <= 3 && (r.revenueCents || r.meetingsBooked || r.dials)).slice(0, 3);
  const medal = (rank) => el('span', { class: `board-rank r${Math.min(rank, 4)}`, text: String(rank) });
  const top = podium.length ? el('div', { class: 'board-podium', id: 'board-podium' }, podium.map((r) => el('div', { class: `board-top r${r.rank}${r.userId === ME.id ? ' me' : ''}` },
    medal(r.rank), el('b', { text: r.name }), el('span', { class: 'board-rev', text: money(r.revenueCents) }),
    el('span', { class: 'small muted', text: `${plural(r.meetingsBooked, 'meeting')} · ${plural(r.dials, 'dial')}` })))) : null;
  const cols = ['Rank', 'Name', 'Dials', 'Meetings booked', 'Revenue produced'];
  const table = el('div', { class: 'tbl-wrap' }, el('table', { class: 'tbl board-tbl', id: 'board-table' }, el('caption', { class: 'sr-only', text: 'Caller leaderboard' }),
    el('thead', {}, el('tr', {}, cols.map((c, i) => el('th', { scope: 'col', class: i > 1 ? 'num' : null, text: c })))),
    el('tbody', {}, s.rows.length ? s.rows.map((r) => el('tr', { class: r.userId === ME.id ? 'me' : r.hidden ? 'board-hidden' : null },
      el('td', {}, r.rank ? medal(r.rank) : el('span', { class: 'muted', text: '–' })),
      el('td', { text: r.name + (r.userId === ME.id ? ' (you)' : '') + (r.hidden && isAdmin() ? ' · test account, only owners see it' : '') }),
      el('td', { class: 'num', text: String(r.dials) }), el('td', { class: 'num', text: String(r.meetingsBooked) }), el('td', { class: 'num', text: money(r.revenueCents) })))
      : el('tr', {}, el('td', { colspan: '5', class: 'muted', text: 'No callers yet.' })))));
  put(view, el('div', { class: 'board-page' },
    el('h1', { text: 'Leaderboard' }), tabs, el('p', { class: 'muted board-span', id: 'board-span', text: `${span} · Eastern time` }), top, table,
    el('p', { class: 'small muted mt-1', text: 'Ranked by revenue produced, then meetings booked, then dials. Revenue produced = what the clients you brought in paid during this time. Meetings booked does not count canceled meetings. Owners are not on the leaderboard.' })));
}

// ---------- stats (callers: their own numbers; owners: the whole team) ----------
async function viewLeaderboard(view, weeksAgo = 0) {
  const s = await api('GET', mine(`/stats?weeksAgo=${weeksAgo}`));
  const pick = el('select', { id: 'lb-week', class: 'inline', onchange: (e) => viewLeaderboard(view, Number(e.target.value)) },
    ['This week', 'Last week', '2 weeks ago', '3 weeks ago', '4 weeks ago'].map((t, i) => el('option', { value: String(i), selected: i === weeksAgo, text: t })));
  if (!ownerView()) {
    // callers see only their own numbers (the server sends nothing about anyone else)
    const r = s.me || { calls: 0, conversations: 0, meetingsBooked: 0, showRate: null, closeRate: null, callsToday: 0, dailyGoal: CFG.goals.dailyCalls, streak: 0 };
    put(view, el('h1', { text: 'My stats' }), el('div', { class: 'row' }, el('label', { for: 'lb-week', text: 'Week' }), pick),
      el('div', { class: 'stats-strip mt-1', id: 'my-stats' }, tile(r.calls, 'calls'), tile(r.conversations, 'conversations'), tile(r.meetingsBooked, 'meetings booked'),
        tile(pct(r.showRate), 'show rate'), tile(pct(r.closeRate), 'close rate'), tile(`${r.callsToday}/${r.dailyGoal}`, 'calls today'), tile(r.streak ? plural(r.streak, 'day') : '—', 'streak')),
      el('p', { class: 'small muted mt-1', text: `Only you and the owners see your numbers. Conversation = you spoke with someone. Show rate = meetings held ÷ meetings that have happened. Close rate = deals ÷ meetings held. Streak = days in a row at your daily call goal (weekends without calls do not break it). Daily goal: ${r.dailyGoal} calls.` }));
    return;
  }
  const cols = ['Caller', 'Calls', 'Conversations', 'Meetings booked', 'Show rate', 'Close rate', 'Today', 'Streak', ...(ownerView() ? ['Revenue'] : [])];
  const top = s.top ? el('div', { class: 'top-caller' }, el('p', { class: 'eyebrow', text: weeksAgo ? 'Top caller that week' : 'Top caller this week' }), el('b', { text: s.top.name }),
    el('p', { class: 'm-0', text: `${s.top.meetingsBooked} meetings booked · ${s.top.conversations} conversations · ${s.top.calls} calls` })) : null;
  put(view, el('h1', { text: 'Team stats' }), el('div', { class: 'row' }, el('label', { for: 'lb-week', text: 'Week' }), pick), el('div', { class: 'mt-1' }, top),
    ownerView() ? el('div', { class: 'stats-strip' }, el('div', { class: 'stat' }, el('b', { text: money(s.revenueCents) }), el('span', { text: 'revenue closed in this period' }))) : null,
    el('div', { class: 'tbl-wrap' }, el('table', { class: 'tbl' }, el('caption', { class: 'sr-only', text: 'Caller leaderboard' }),
      el('thead', {}, el('tr', {}, cols.map((c, i) => el('th', { scope: 'col', class: i ? 'num' : null, text: c })))),
      el('tbody', {}, s.rows.map((r) => el('tr', { class: r.userId === ME.id ? 'me' : null },
        el('td', { text: r.name + (r.userId === ME.id ? ' (you)' : '') }), el('td', { class: 'num', text: String(r.calls) }), el('td', { class: 'num', text: String(r.conversations) }),
        el('td', { class: 'num', text: String(r.meetingsBooked) }), el('td', { class: 'num', text: pct(r.showRate) }), el('td', { class: 'num', text: pct(r.closeRate) }),
        el('td', { class: 'num', text: `${r.callsToday}/${r.dailyGoal}${r.callsToday >= r.dailyGoal ? ' ✓' : ''}` }), el('td', { class: 'num', text: r.streak ? `${r.streak} day${r.streak === 1 ? '' : 's'}` : '—' }),
        ownerView() ? el('td', { class: 'num', text: money(r.revenueCents) }) : null))))),
    el('p', { class: 'small muted mt-1', text: `Conversation = you spoke with someone. Show rate = meetings held ÷ meetings that have happened. Close rate = deals ÷ meetings held. Streak = days in a row at your daily call goal (weekends without calls do not break it). Daily goal: ${CFG.goals.dailyCalls} calls unless an admin set yours.` }));
}

// ---------- compliance ----------
async function viewCompliance(view) {
  const { numbers } = await api('GET', mine('/dnc'));
  const registry = ownerView() ? await registryPanel({ el, put, api, status, shortDay, todayInput, ask, askFirst }) : null;
  const phone = el('input', { id: 'dnc-phone', type: 'tel', class: 'inline' });
  const reason = el('input', { id: 'dnc-reason', class: 'inline grow', maxlength: '200' });
  const st = el('p', { class: 'form-status', role: 'status' });
  const ch = CFG.callingHours;
  const h = (n) => `${n % 12 || 12} ${n < 12 ? 'AM' : 'PM'}`;
  put(view, el('h1', { text: 'Compliance' }),
    el('div', { class: 'panel' }, el('h2', { text: 'Rules for every call' }), el('ul', {},
      el('li', { text: `Call only between ${h(ch.default.start)} and ${h(ch.default.end)} in the lead’s local time (federal rule). Some states are stricter: see below. The caller screen checks this for you.` }),
      el('li', { text: 'Honour every “do not call me” request at once: tap “Do not call”. The number is blocked for everyone.' }),
      el('li', { text: 'Say your name, that you are calling for Gleyde Marketing, and why, at the start of the call.' }),
      el('li', { text: 'Never say you checked, tested or found a problem with their website. Never promise rankings, “page one”, or that ChatGPT or Google will recommend them.' }),
      el('li', { text: 'Never say a price, a plan or a deal: that is covered on the 15-minute call. Never name the owners: say “our team”.' }),
      el('li', { text: 'Never say or imply we work for, with, or on behalf of Google, OpenAI or any AI company.' }),
      el('li', { text: 'Call business numbers only, by hand. No robocalls, no prerecorded messages, no auto-dialers, and no texts without written consent.' }),
      el('li', { text: 'On a voicemail, never leave your own cell number.' }),
      el('li', { text: 'If unsure, do not call, and ask Sam or Tristan.' }))),
    CFG.callerTerms ? el('div', { class: 'panel', id: 'caller-terms' }, el('h2', { text: ownerView() ? 'Caller terms (what every caller agrees to)' : 'Your caller terms' }),
      el('p', { class: 'small muted', text: ownerView() ? `Version ${CFG.callerTerms.version}. Callers tick "I agree" to these when they create an account; anyone who joined earlier is asked at their next sign-in. The words live in CALLER_TERMS in config.js. They have not been reviewed by a lawyer.` : 'You agreed to these when you joined.' }),
      el('ol', { class: 'terms-list' }, CFG.callerTerms.points.map((x) => el('li', { text: x })))) : null,
    el('div', { class: 'panel' }, el('h2', { text: 'Calling hours by state (draft, confirm with counsel)' }), el('table', { class: 'tbl' },
      el('thead', {}, el('tr', {}, el('th', { scope: 'col', text: 'Where' }), el('th', { scope: 'col', text: 'Allowed local time' }))),
      el('tbody', {}, el('tr', {}, el('td', { text: 'All other states (federal)' }), el('td', { text: `${h(ch.default.start)} to ${h(ch.default.end)}` })),
        Object.entries(ch.states).map(([s, r]) => el('tr', {}, el('td', { text: s }), el('td', { text: `${h(r.start)} to ${h(r.end)}${r.sundayStart ? `, Sundays from ${h(r.sundayStart)}` : ''}` })))))),
    registry,
    el('div', { class: 'panel' }, el('h2', { text: 'Internal do-not-call list' }),
      el('form', { class: 'row', onsubmit: async (e) => { e.preventDefault(); try { await api('POST', '/dnc', { phone: phone.value, reason: reason.value }); viewCompliance(view); } catch (err) { status(st, err.message, false); } } },
        el('label', { for: 'dnc-phone', text: 'Phone' }), phone, el('label', { for: 'dnc-reason', text: 'Reason' }), reason, el('button', { class: 'btn small', type: 'submit', text: 'Add to list' })), st,
      el('p', { class: 'small muted', text: `${ownerView() ? `${numbers.length} number${numbers.length === 1 ? '' : 's'} blocked.` : `You added ${numbers.length} number${numbers.length === 1 ? '' : 's'}. Numbers anyone adds are blocked for everyone; you see only your own.`}` }),
      numbers.length ? el('table', { class: 'tbl mt-1' }, el('thead', {}, el('tr', {}, ['Phone', 'Reason', 'Added', 'By', ''].map((t) => el('th', { scope: 'col', text: t })))),
        el('tbody', {}, numbers.map((n) => el('tr', {}, el('td', { text: n.phone }), el('td', { text: n.reason || '' }), el('td', { text: fmtTime(n.created_at) }), el('td', { text: n.added_by || '' }),
          el('td', {}, ownerView() ? el('button', { class: 'btn small ghost', type: 'button', text: 'Remove', onclick: askFirst({ title: 'Remove from do-not-call?', text: `${n.phone} can then be called again.`, yes: 'Remove', danger: true }, async () => { try { await api('DELETE', `/dnc/${n.phone_norm}`); viewCompliance(view); } catch (e) { status(st, e.message, false); } }) }) : null))))) : null));
}

// ---------- owners: money ----------
// Every number about the business's money in one place. Owners only (the server refuses callers).
const todayInput = () => new Intl.DateTimeFormat('en-CA', { timeZone: TZ(), year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const monthName = (t) => new Intl.DateTimeFormat('en-US', { timeZone: TZ(), month: 'short', year: 'numeric' }).format(new Date(t));
const shortDay = (t) => new Intl.DateTimeFormat('en-US', { timeZone: TZ(), month: 'short', day: 'numeric', year: 'numeric' }).format(new Date(t));
const dollars = (c) => '$' + Math.round((c || 0) / 100).toLocaleString('en-US');
const signed = (c) => (c < 0 ? '−' + money(-c) : money(c || 0)); // c || 0 turns -0 into 0
const LEDGER_TYPES = { payment: 'Client payment', payout: 'Caller payout', expense: 'Expense', draw: 'Owner draw', fee: 'Stripe fee' };
let MONEY_PERIOD = 'month';
// a spreadsheet file (CSV) built in the browser from rows already on screen
function downloadCsv(name, head, rows) {
  const q = (v) => { const s = String(v ?? ''); const safe = /^[=+\-@]/.test(s) ? `'${s}` : s; return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe; };
  const blob = new Blob([[head, ...rows].map((r) => r.map(q).join(',')).join('\n')], { type: 'text/csv' });
  const a = el('a', { href: URL.createObjectURL(blob), download: name });
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
async function viewMoney(view, msg) {
  const d = await api('GET', `/money?period=${MONEY_PERIOD}`);
  const st = el('p', { class: 'form-status', role: 'status', 'aria-live': 'polite', id: 'money-status' });
  if (msg) status(st, msg);
  const pick = el('select', { id: 'money-period', class: 'inline', onchange: (e) => { MONEY_PERIOD = e.target.value; viewMoney(view); } },
    Object.entries(d.periods).map(([k, t]) => el('option', { value: k, selected: k === d.period, text: t })));
  const per = d.periodLabel.toLowerCase();
  const r = d.revenue, c = d.costs, rec = d.recurring, s = d.stats, cash = d.cash;
  const line = (label, cents, cls) => el('div', { class: 'money-line' + (cls ? ' ' + cls : '') }, el('span', { text: label }), el('b', { text: typeof cents === 'number' ? signed(cents) : cents }));
  const pctTxt = (v) => (v == null ? 'n/a' : `${v}%`);
  const section = (id, title, ...kids) => el('section', { class: 'home-card wide', id }, el('h2', { text: title }), ...kids);
  const reload = (m) => viewMoney(view, m);
  const fail = (e) => status($('#money-status') || st, e.message, false);

  // ---- overview ----
  const sp = d.split;
  const flow = card(`Where the money went (${per})`,
    line('Client payments', r.cents),
    line('Caller commission', -sp.callerCents),
    sp.owners.map((o) => line(`${o.name} (${o.pct}%)`, -o.cents)),
    line('To the business account', sp.businessCents, 'total'),
    line(`Stripe fees (estimate, ${d.stripeFee.pct}% + ${money(d.stripeFee.fixedCents)} each)`, -sp.stripeFeeCents),
    line('Expenses', -sp.expenseCents),
    line('Business keeps', sp.businessKeepsCents, 'total'),
    el('p', { class: 'small muted m-0 mt-1', text: `${money(r.setupCents)} setup fees + ${money(r.monthlyCents)} monthly. ${money(r.stripeCents)} through Stripe, ${money(r.handCents)} marked paid by hand.` }));
  const cashCard = card(`Cash in and out (${per})`,
    line('Came in from clients', cash.inCents),
    line('Paid to callers', -cash.callerPaidCents),
    line('Stripe fees (estimate)', -cash.stripeFeeCents),
    line('Expenses', -cash.expenseCents),
    line('Owner draws', -cash.drawCents),
    line('Net cash', cash.netCents, 'total'),
    el('h3', { class: 'mt-2', text: 'In the business account now (estimate)' }),
    line('Everything in minus everything out, since the start', cash.balanceCents),
    line('Owner pay not drawn yet', -cash.ownersLeftCents),
    line('Commission owed to callers', -cash.callersOwedCents),
    line('The business’s own money', cash.businessOwnCents, 'total'),
    el('p', { class: 'small muted m-0 mt-1', text: 'Cash counts caller pay and owner pay when they are paid out, not when they are earned.' }));
  const monthly = card('Monthly revenue right now',
    el('div', { class: 'stats-strip tight' }, tile(dollars(rec.mrrCents), `a month from ${plural(rec.counts.billing, 'client')}`), tile(dollars(rec.arrCents), 'a year at this pace')),
    line(`On hold, starts when you press Start billing (${rec.counts.hold})`, rec.holdCents),
    line(`Signed, setup not paid yet (${rec.counts.waiting + rec.counts.nolink})`, rec.waitingCents),
    rec.setupWaitingCents ? line('Setup fees still to collect', rec.setupWaitingCents) : null,
    rec.counts.ended ? line(`Ended plans (${rec.counts.ended})`, rec.endedCents) : null);
  const keys = card(`Key numbers (${per})`,
    line('Business keeps, share of payments', pctTxt(s.marginPct)),
    line('Caller commission, share of payments', pctTxt(s.commissionPct)),
    line('Owner pay, share of payments', pctTxt(s.ownerPayPct)),
    line('Expenses, share of payments', pctTxt(s.expensePct)),
    line('Client payments', String(s.payments)),
    line('Average payment', s.avgPaymentCents == null ? 'n/a' : money(s.avgPaymentCents)),
    line('New clients', String(s.newClients)),
    s.newClients ? line('Their monthly + setup', `${dollars(s.newMrrCents)}/mo + ${dollars(s.newSetupCents)}`) : null,
    line('Plans ended', `${s.ended}${s.endedMrrCents ? ` (${dollars(s.endedMrrCents)}/mo)` : ''}`),
    line('Churn (plans ended ÷ plans that billed)', pctTxt(s.churnPct)));
  const lifetime = card('Since the start',
    line('Clients signed', String(s.clientsTotal)),
    line('Clients paid in total', s.lifetimeCents),
    line('Average paid per client', s.avgPerClientCents == null ? 'n/a' : money(s.avgPerClientCents)),
    line('Average monthly price (billing clients)', s.avgMonthlyCents == null ? 'n/a' : money(s.avgMonthlyCents)),
    line('Setup fees collected of signed', pctTxt(s.setupCollectedPct)),
    line('Caller commission earned', s.commissionEarnedAllCents),
    line('Caller commission paid', s.callerPaidAllCents),
    line('Owner pay earned', s.ownerPayAllCents),
    line('Stripe fees (estimate)', s.stripeFeeAllCents),
    line('Expenses', s.expenseAllCents),
    line('Owner draws', s.drawsAllCents),
    line('Business kept', s.lifetimeProfitCents, 'total'));
  const cc = d.callerCommission, ownPct = sp.owners.reduce((a, o) => a + o.pct, 0);
  const rule = card('How each payment splits',
    line(`Caller commission (setup and months 1-${cc.months})`, `${cc.minPct}% to ${cc.maxPct}%`),
    sp.owners.map((o) => line(o.name, `${o.pct}%`)),
    line('Business account', 'the rest', 'total'),
    el('p', { class: 'small muted m-0 mt-1', text: `So setup and months 1-${cc.months}: caller ${cc.minPct}% to ${cc.maxPct}%, owners ${ownPct}%, business ${100 - cc.minPct - ownPct}% to ${100 - cc.maxPct - ownPct}%. From month ${cc.months + 1}: business ${100 - ownPct}%. Owner pay is ${ownPct}% of what the client paid. Change one caller's rate on Team. Stripe fees and expenses come out of the business share.` }));

  // ---- every transaction ----
  let typeFilter = '', q = '';
  const ledgerBox = el('div');
  const chips = el('div', { class: 'chips', role: 'group', 'aria-label': 'Show only' });
  const search = el('input', { type: 'search', id: 'ledger-q', class: 'inline grow', placeholder: 'Search: client, caller, expense, note' });
  const splitText = (p) => [p.callerCents ? `Caller ${money(p.callerCents)}` : null, ...p.owners.map((o) => `${o.name.split(' ')[0]} ${money(o.cents)}`), `Business ${money(p.businessCents)}`].filter(Boolean).join(' · ');
  const shownRows = () => d.ledger.filter((x) => (!typeFilter || x.type === typeFilter) && (!q || `${x.what} ${x.how}`.toLowerCase().includes(q)));
  const drawLedger = () => {
    put(chips, [['', 'All'], ...Object.entries(LEDGER_TYPES)].map(([k, t]) => el('button', { class: 'chip', type: 'button', 'aria-pressed': String(typeFilter === k), text: `${t} (${d.ledger.filter((x) => !k || x.type === k).length})`, onclick: () => { typeFilter = k; drawLedger(); } })));
    const rows = shownRows();
    put(ledgerBox, rows.length ? [
      el('p', { class: 'small muted m-0', id: 'ledger-total', text: `${rows.length} ${rows.length === 1 ? 'entry' : 'entries'} · in ${money(rows.filter((x) => x.cents > 0).reduce((a, x) => a + x.cents, 0))} · out ${money(-rows.filter((x) => x.cents < 0).reduce((a, x) => a + x.cents, 0))} · net ${signed(rows.reduce((a, x) => a + x.cents, 0))}` }),
      el('div', { class: 'tbl-wrap' }, el('table', { class: 'tbl mt-1 ledger' }, el('caption', { class: 'sr-only', text: 'Every money entry' }),
        el('thead', {}, el('tr', {}, ['Date', 'Type', 'What', 'How', 'Amount'].map((t, i) => el('th', { scope: 'col', class: i === 4 ? 'num' : null, text: t })))),
        el('tbody', {}, rows.slice(0, 500).map((x) => el('tr', {}, el('td', { text: shortDay(x.at) }), el('td', {}, el('span', { class: `pill ${x.cents > 0 ? 'ok' : ''}`, text: LEDGER_TYPES[x.type] })),
          el('td', {}, x.what, x.split ? el('span', { class: 'small muted client-sub', text: splitText(x.split) }) : null), el('td', { text: x.how }), el('td', { class: 'num' + (x.cents < 0 ? ' neg' : ''), text: signed(x.cents) })))))),
      rows.length > 500 ? el('p', { class: 'small muted', text: 'Showing the newest 500. Download the spreadsheet for all of them.' }) : null,
    ] : el('p', { class: 'muted m-0 mt-1', text: `Nothing ${typeFilter ? 'of this type ' : ''}${per}.` }));
  };
  search.addEventListener('input', () => { q = search.value.trim().toLowerCase(); drawLedger(); });
  drawLedger();
  const ledger = section('money-ledger', `Every transaction (${per})`,
    el('div', { class: 'row' }, search, el('button', { class: 'btn small ghost', type: 'button', id: 'ledger-csv', text: 'Download spreadsheet', onclick: () => downloadCsv(`gleyde-money-${d.period}-${todayInput()}.csv`, ['Date', 'Type', 'What', 'How', 'Amount (USD)', 'Caller commission', ...sp.owners.map((o) => o.name), 'Business'], shownRows().map((x) => [new Intl.DateTimeFormat('en-CA', { timeZone: TZ() }).format(new Date(x.at)), LEDGER_TYPES[x.type], x.what, x.how, (x.cents / 100).toFixed(2), ...(x.split ? [x.split.callerCents, ...x.split.owners.map((o) => o.cents), x.split.businessCents].map((v) => (v / 100).toFixed(2)) : sp.owners.map(() => '').concat(['', '']))])) })),
    chips, ledgerBox,
    el('p', { class: 'small muted m-0 mt-1', text: 'Client payments: every paid Stripe invoice and every payment marked paid by hand on Payouts, with who gets what from it. Caller payouts: commission marked paid to the caller. Stripe fees are estimates.' }));

  // ---- owners: share, draws ----
  const dOwner = el('select', { id: 'draw-owner' }, d.owners.map((o) => el('option', { value: String(o.id), selected: o.id === ME.id, text: o.name })));
  const dAmount = el('input', { id: 'draw-amount', type: 'number', min: '0.01', step: '0.01', inputmode: 'decimal' });
  const dDate = el('input', { id: 'draw-date', type: 'date', value: todayInput() });
  const dNote = el('input', { id: 'draw-note', maxlength: '200', placeholder: 'Optional' });
  const dSt = el('p', { class: 'form-status', role: 'status' });
  const ownersCard = section('money-owners', 'Owners and draws',
    el('div', { class: 'tbl-wrap' }, el('table', { class: 'tbl' }, el('caption', { class: 'sr-only', text: 'Each owner: share of profit and draws' }),
      el('thead', {}, el('tr', {}, ['Owner', 'Owner pay earned, all time', `Earned (${per})`, 'Drawn so far', 'Left to draw', `Drawn (${per})`].map((t, i) => el('th', { scope: 'col', class: i ? 'num' : null, text: t })))),
      el('tbody', {}, d.owners.map((o) => el('tr', {}, el('td', { text: `${o.name} (${o.pct}%)` }), el('td', { class: 'num', text: money(o.shareCents) }), el('td', { class: 'num', text: money(o.periodShareCents) }), el('td', { class: 'num', text: money(o.drawnCents) }),
        el('td', { class: 'num' + (o.leftCents < 0 ? ' neg' : ''), text: signed(o.leftCents) }), el('td', { class: 'num', text: money(o.periodDrawnCents) })))))),
    el('p', { class: 'small muted m-0 mt-1', text: 'Each owner earns their percent of every client payment. Record a draw when you pay yourself from the business account. "Left to draw" is pay earned but not taken yet; a negative number means that owner took more than they earned so far.' }),
    el('h3', { class: 'mt-2', text: 'Record a draw' }),
    el('form', { class: 'exp-form draw-form', onsubmit: async (e) => {
      e.preventDefault();
      try { await api('POST', '/draws', { ownerId: Number(dOwner.value), amount: dAmount.value, date: dDate.value, note: dNote.value }); await reload(`Draw recorded for ${dOwner.selectedOptions[0].textContent}.`); }
      catch (err) { status(dSt, err.message, false); }
    } },
      el('div', { class: 'field' }, el('label', { for: 'draw-owner', text: 'Owner' }), dOwner),
      el('div', { class: 'field' }, el('label', { for: 'draw-amount', text: 'Amount ($)' }), dAmount),
      el('div', { class: 'field' }, el('label', { for: 'draw-date', text: 'Date' }), dDate),
      el('div', { class: 'field' }, el('label', { for: 'draw-note', text: 'Note' }), dNote),
      el('button', { class: 'btn', type: 'submit', text: 'Record draw' })), dSt,
    d.draws.length ? el('div', { class: 'tbl-wrap' }, el('table', { class: 'tbl mt-1' }, el('caption', { class: 'sr-only', text: 'Every owner draw' }),
      el('thead', {}, el('tr', {}, ['Date', 'Owner', 'Amount', 'Note', 'Recorded by', ''].map((t, i) => el('th', { scope: 'col', class: i === 2 ? 'num' : null, text: t })))),
      el('tbody', {}, d.draws.map((x) => el('tr', {}, el('td', { text: shortDay(x.drawnAt) }), el('td', { text: x.owner }), el('td', { class: 'num', text: money(x.amountCents) }), el('td', { text: x.note || '' }), el('td', { text: x.addedBy || '' }),
        el('td', {}, el('button', { class: 'linkish small', type: 'button', text: 'Delete', 'aria-label': `Delete draw: ${x.owner}, ${money(x.amountCents)}`, onclick: askFirst({ title: 'Delete this draw?', text: [`${x.owner}, ${money(x.amountCents)}.`, 'Use this only for a mistake.'], yes: 'Delete draw', danger: true }, async () => { try { await api('DELETE', `/draws/${x.id}`); await reload('Draw deleted.'); } catch (e) { fail(e); } }) }))))))) : el('p', { class: 'muted m-0 mt-1', text: 'No draws recorded yet.' }));

  // ---- callers ----
  const callerPay = section('money-callers', 'Caller pay',
    d.callers.length ? el('div', { class: 'tbl-wrap' }, el('table', { class: 'tbl' }, el('caption', { class: 'sr-only', text: 'Caller pay' }),
      el('thead', {}, el('tr', {}, ['Caller', 'Owed now', 'Coming as clients pay', `Paid (${per})`, 'Paid since the start'].map((t, i) => el('th', { scope: 'col', class: i ? 'num' : null, text: t })))),
      el('tbody', {}, d.callers.map((x) => el('tr', {}, el('td', { text: x.name }), el('td', { class: 'num', text: money(x.owedCents) }), el('td', { class: 'num', text: money(x.waitingCents) }), el('td', { class: 'num', text: money(x.paidCents) }), el('td', { class: 'num', text: money(x.paidAllCents) }))))))
      : el('p', { class: 'muted m-0', text: 'No caller commission yet.' }),
    d.owedToCallersCents ? el('a', { href: '#/payouts', class: 'small', text: `Pay ${money(d.owedToCallersCents)} owed on Payouts` }) : null);

  // ---- by month: one bar per month (client payments) next to the numbers, so the table is the chart's data ----
  const first = d.months.findIndex((m) => m.revenueCents || m.commissionCents || m.expenseCents || m.drawCents || m.newClients);
  const shown = d.months.slice(first < 0 ? d.months.length - 1 : first);
  const max = Math.max(1, ...shown.map((m) => m.revenueCents));
  const monthCols = ['Month', 'Client payments', 'Setup fees', 'Caller pay earned', 'Caller pay paid', 'Owner pay', 'Stripe fees', 'Expenses', 'Business keeps', 'Owner draws', 'New clients', 'Plans ended', 'Monthly revenue'];
  const monthsCard = section('money-months', shown.length === 12 ? 'Last 12 months' : 'By month',
    el('div', { class: 'row' }, el('button', { class: 'btn small ghost', type: 'button', text: 'Download spreadsheet', onclick: () => downloadCsv(`gleyde-money-by-month-${todayInput()}.csv`, monthCols, shown.map((m) => [m.key, ...[m.revenueCents, m.setupCents, m.commissionCents, m.callerPaidCents, m.ownerPayCents, m.stripeFeeCents, m.expenseCents, m.profitCents, m.drawCents].map((x) => (x / 100).toFixed(2)), m.newClients, m.ended, (m.mrrCents / 100).toFixed(2)])) })),
    el('div', { class: 'tbl-wrap' }, el('table', { class: 'tbl dense money-months mt-1' }, el('caption', { class: 'sr-only', text: 'Money by month' }),
      el('thead', {}, el('tr', {}, monthCols.map((t, i) => el('th', { scope: 'col', class: i ? 'num' : null, text: t })))),
      el('tbody', {}, [...shown].reverse().map((m) => {
        const bar = el('span', { class: 'money-bar', 'aria-hidden': 'true' });
        bar.style.width = Math.round((100 * m.revenueCents) / max) + '%';
        return el('tr', { title: `${monthName(m.start)}: ${money(m.revenueCents)} from clients, ${signed(m.profitCents)} kept by the business` },
          el('td', { text: monthName(m.start) }),
          el('td', { class: 'num' }, el('span', { class: 'money-cell' }, el('span', { class: 'money-track' }, bar), el('span', { text: money(m.revenueCents) }))),
          [m.setupCents, m.commissionCents, m.callerPaidCents, m.ownerPayCents, m.stripeFeeCents, m.expenseCents].map((x) => el('td', { class: 'num', text: money(x) })),
          el('td', { class: 'num' + (m.profitCents < 0 ? ' neg' : ''), text: signed(m.profitCents) }),
          el('td', { class: 'num', text: money(m.drawCents) }), el('td', { class: 'num', text: String(m.newClients) }), el('td', { class: 'num', text: String(m.ended) }),
          el('td', { class: 'num', text: money(m.mrrCents) }));
      })))),
    el('p', { class: 'small muted m-0 mt-1', text: 'Monthly revenue = what billing clients pay each month, as of the end of that month (today for this month).' }));

  // ---- clients ----
  const pill = (k) => ({ billing: 'pill ok', hold: 'pill maybe', ended: 'pill no' }[k] || 'pill');
  const clients = section('money-clients', 'Clients',
    d.clients.length ? el('div', { class: 'tbl-wrap' }, el('table', { class: 'tbl dense' }, el('caption', { class: 'sr-only', text: 'Clients and what each has paid' }),
      el('thead', {}, el('tr', {}, ['Client', 'Plan', 'Status', 'Setup', 'Monthly', 'Payments', 'Paid so far', 'Commission', 'Owner pay', 'Business'].map((t, i) => el('th', { scope: 'col', class: i > 2 ? 'num' : null, text: t })))),
      el('tbody', {}, d.clients.map((x) => el('tr', {},
        el('td', {}, el('b', { text: x.business }), el('span', { class: 'small muted client-sub', text: `Closed ${shortDay(x.closedAt)}${x.caller ? ` · ${x.caller}` : ''}${x.startedAt ? ` · billing since ${shortDay(x.startedAt)}` : ''}${x.endedAt ? ` · ended ${shortDay(x.endedAt)}` : ''}` })),
        el('td', { text: x.package || 'n/a' }), el('td', {}, el('span', { class: pill(x.state), text: x.stateLabel })),
        el('td', { class: 'num', text: x.setupCents == null ? 'n/a' : money(x.setupCents) }), el('td', { class: 'num', text: x.monthlyCents == null ? 'n/a' : money(x.monthlyCents) }),
        el('td', { class: 'num', text: String(x.payments) }), el('td', { class: 'num', text: money(x.collectedCents) }),
        el('td', { class: 'num', text: money(x.commissionCents) }), el('td', { class: 'num', text: money(x.ownerPayCents) }), el('td', { class: 'num', text: signed(x.keptCents) }))))))
      : el('p', { class: 'muted m-0', text: 'No clients yet. Deals you record from a held meeting show up here.' }),
    d.clients.length ? el('p', { class: 'small muted m-0 mt-1', text: 'Commission = caller commission earned on what the client paid. Owner pay = both owners\u2019 percent of it. Business = paid so far minus commission, owner pay and Stripe fees.' }) : null);

  // ---- expenses: add (one-time or every month, with a category), stop a monthly one, delete a mistake ----
  const label = el('input', { id: 'exp-label', maxlength: '120', placeholder: 'Google Workspace' });
  const amount = el('input', { id: 'exp-amount', type: 'number', min: '0.01', step: '0.01', inputmode: 'decimal' });
  const cat = el('select', { id: 'exp-cat' }, el('option', { value: '', text: 'Pick one' }), d.expenseCategories.map((x) => el('option', { value: x, text: x })));
  const date = el('input', { id: 'exp-date', type: 'date', value: todayInput() });
  const every = el('input', { id: 'exp-monthly', type: 'checkbox' });
  const est = el('p', { class: 'form-status', role: 'status' });
  const expAct = (path, method, body, ok) => async () => { try { await api(method, path, body); await reload(ok); } catch (e) { fail(e); } };
  const expenses = section('money-expenses', 'Expenses',
    el('form', { class: 'exp-form', onsubmit: async (e) => {
      e.preventDefault();
      try { await api('POST', '/expenses', { label: label.value, amount: amount.value, category: cat.value, date: date.value, monthly: every.checked }); await reload(`${label.value.trim()} added.`); }
      catch (err) { status(est, err.message, false); }
    } },
      el('div', { class: 'field' }, el('label', { for: 'exp-label', text: 'What for' }), label),
      el('div', { class: 'field' }, el('label', { for: 'exp-amount', text: 'Amount ($)' }), amount),
      el('div', { class: 'field' }, el('label', { for: 'exp-cat', text: 'Category' }), cat),
      el('div', { class: 'field' }, el('label', { for: 'exp-date', text: 'Date paid' }), date),
      el('label', { class: 'check' }, every, el('span', { text: 'Every month' })),
      el('button', { class: 'btn', type: 'submit', text: 'Add expense' })), est,
    d.expensesByCategory.length ? el('div', { class: 'mt-1' }, el('h3', { text: `By category (${per})` }), d.expensesByCategory.map((x) => line(x.name, x.cents))) : null,
    d.expenses.length ? el('div', { class: 'tbl-wrap' }, el('table', { class: 'tbl mt-1' }, el('caption', { class: 'sr-only', text: 'Expenses' }),
      el('thead', {}, el('tr', {}, ['What for', 'Category', 'Amount', 'How often', 'From', `Counted (${per})`, ''].map((t, i) => el('th', { scope: 'col', class: i === 2 || i === 5 ? 'num' : null, text: t })))),
      el('tbody', {}, d.expenses.map((x) => el('tr', {},
        el('td', { text: x.label }), el('td', { text: x.category || 'n/a' }), el('td', { class: 'num', text: money(x.amountCents) }),
        el('td', { text: x.monthly ? (x.endedAt ? `Monthly, stopped ${shortDay(x.endedAt)}` : 'Every month') : 'Once' }),
        el('td', { text: shortDay(x.spentAt) }), el('td', { class: 'num', text: money(x.periodCents) }),
        el('td', {}, x.monthly && !x.endedAt ? el('button', { class: 'linkish small', type: 'button', text: 'Stop', 'aria-label': `Stop monthly expense: ${x.label}`, onclick: askFirst({ title: `Stop ${x.label}?`, text: 'It stops counting from this month. Past months still count.', yes: 'Stop it' }, expAct(`/expenses/${x.id}`, 'PATCH', { stop: true }, `${x.label} stopped. Past months still count.`)) }) : null, ' ',
          el('button', { class: 'linkish small', type: 'button', text: 'Delete', 'aria-label': `Delete expense: ${x.label}`, onclick: askFirst({ title: `Delete ${x.label}?`, text: 'Use this only for a mistake: it disappears from every month.', yes: 'Delete expense', danger: true }, expAct(`/expenses/${x.id}`, 'DELETE', undefined, `${x.label} deleted.`)) })))))))
      : el('p', { class: 'muted m-0 mt-1', text: 'No expenses yet. Add what the business pays for (tools, phone, domain, lawyer) so profit is real.' }),
    d.monthlyExpenseCents ? el('p', { class: 'small muted m-0 mt-1', text: `Running monthly expenses: ${money(d.monthlyExpenseCents)} a month.` }) : null);

  const jump = el('nav', { class: 'chips money-jump', 'aria-label': 'Jump to' }, [['money-overview', 'Overview'], ['money-ledger', 'Every transaction'], ['money-owners', 'Owners and draws'], ['money-callers', 'Caller pay'], ['money-months', 'By month'], ['money-clients', 'Clients'], ['money-expenses', 'Expenses']]
    .map(([id, t]) => el('a', { class: 'chip', href: `#/money`, text: t, onclick: (e) => { e.preventDefault(); document.getElementById(id)?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); } })));
  put(view,
    el('div', { class: 'home-head' }, el('h1', { class: 'm-0', text: 'Money' }), el('div', { class: 'row' }, el('label', { for: 'money-period', text: 'Show' }), pick)), st, jump,
    el('div', { class: 'stats-strip', id: 'money-top' },
      tile(money(r.cents), `clients paid (${per})`), tile(signed(d.profitCents), `business keeps (${per})`),
      tile(money(rec.mrrCents), 'monthly revenue now'), tile(money(d.owedToCallersCents), 'owed to callers now'), tile(signed(cash.businessOwnCents), 'business\u2019s own money (estimate)')),
    el('div', { class: 'home-grid', id: 'money-overview' }, flow, rule, cashCard, monthly, keys, lifetime, ledger, ownersCard, callerPay, monthsCard, clients, expenses),
    el('p', { class: 'small muted mt-1', text: 'Only Sam and Tristan see this page. Client payments are every paid Stripe invoice plus payments marked “Client paid (by hand)” on Payouts (a by-hand payment on a deal with no caller is not recorded, so it is not counted). Refunds are not taken off: check Stripe. Stripe fees are an estimate at the card rate. Caller commission counts when the client’s matching payment comes in. A monthly plan cancelled in Stripe stops counting on its own. Months are Eastern time.' }));
}

// ---------- admin: payouts ----------
// Delete a deal (a mistake or a test): read what goes, tick, type the business name, confirm.
function deleteDealDialog(deal, done) {
  const typed = el('input', { id: 'deal-del-confirm', autocomplete: 'off', spellcheck: 'false' });
  const st = el('p', { class: 'form-status', role: 'status' });
  const ack = el('input', { type: 'checkbox', id: 'deal-del-ack' });
  const go = el('button', { class: 'btn danger', type: 'button', id: 'deal-del-go', disabled: true, text: 'Delete deal' });
  const check = () => { go.disabled = !(ack.checked && typed.value.trim().toLowerCase() === deal.business.trim().toLowerCase()); };
  typed.addEventListener('input', check); ack.addEventListener('change', check);
  go.addEventListener('click', async () => {
    go.disabled = true;
    try { const r = await api('DELETE', `/deals/${deal.id}`, { confirmName: typed.value }); $('#dlg').close(); done(r.message); }
    catch (e) { status(st, e.message, false); check(); }
  });
  openDialog('Delete this deal?', el('div', {},
    el('p', { text: `${deal.business}${deal.package ? ' · ' + deal.package : ''}, closed ${fmtTime(deal.closed_at)}.` }),
    el('p', { text: `This removes the deal and its caller commission rows from Payouts, My pay and the leaderboard, and puts the lead back to Meeting Held.${deal.payment ? ' Its Stripe payment link is turned off. A subscription the client already started keeps running: cancel it in Stripe.' : ''} It cannot be undone.` }),
    el('label', { class: 'check' }, ack, el('span', { text: 'I understand this deal and its commission will be gone.' })),
    el('label', { for: 'deal-del-confirm', text: 'Type the business name exactly as shown above' }), typed, st,
    el('div', { class: 'row mt-1' }, go)));
}
// "$750.00 a month", or for a client who pays ahead "$2,025.00 every 3 months ($675.00 a month)"
const priceText = (d) => (d.pay_months > 1 ? `${money(d.monthly_cents * d.pay_months)} every ${d.pay_months} months (${money(d.monthly_cents)} a month)` : `${money(d.monthly_cents)} a month`);
// Start the monthly subscription once the work is delivered: charges month 1 today, then every month from today.
function startBillingDialog(deal, done) {
  const st = el('p', { class: 'form-status', role: 'status' });
  const ack = el('input', { type: 'checkbox', id: 'bill-ack' });
  const go = el('button', { class: 'btn', type: 'button', id: 'bill-go', disabled: true, text: 'Start billing' });
  ack.addEventListener('change', () => { go.disabled = !ack.checked; });
  go.addEventListener('click', async () => {
    go.disabled = true; go.textContent = 'Starting...';
    try { const r = await api('POST', `/deals/${deal.id}/start-billing`, {}); $('#dlg').close(); done(r.message); }
    catch (e) { status(st, e.message, false); go.disabled = !ack.checked; go.textContent = 'Start billing'; }
  });
  openDialog('Start monthly billing?', el('div', {},
    el('p', { text: `${deal.business}: ${priceText(deal)}.` }),
    el('p', { text: (deal.pay_months > 1 ? `Stripe charges the client ${money(deal.monthly_cents * deal.pay_months)} today, then again every ${deal.pay_months} months.` : 'Stripe charges the client month 1 today, then on this date every month.') + ' Press this when their work is delivered. It cannot be undone here: to stop billing later, cancel the subscription in Stripe.' }),
    el('label', { class: 'check' }, ack, el('span', { text: 'The work is delivered. Charge the client now.' })), st,
    el('div', { class: 'row mt-1' }, go)));
}
const rateText = (r) => `${r.setupPct}% of setup + ${r.monthlyPct}% of months 1-${r.months}`;
// The cancellation rule, said the same way everywhere a caller reads about pay (Tristan, Dec 15 2026).
const cancelRule = (r) => `You are paid only for payments the client actually makes. If a client cancels before month ${r.months}, you are not paid for the months they don't pay.`;
// Team table: "25%" when setup and monthly match, else both numbers.
const shortRate = (r) => (r.setupPct === r.monthlyPct ? `${r.setupPct}%` : `${r.setupPct}% setup, ${r.monthlyPct}% monthly`);
// Owners only (Tristan, Dec 15 2026): commission is a range with a default. Callers never see this.
const rangeText = (c) => `${c.minPct}% to ${c.maxPct}%`;
async function viewPayouts(view) {
  const d = await api('GET', '/payouts');
  const st = el('p', { class: 'form-status', role: 'status', 'aria-live': 'polite', id: 'payouts-status' });
  const totals = {};
  for (const deal of d.deals) for (const c of deal.commissions) {
    const t = totals[c.user_name || 'Unknown'] = totals[c.user_name || 'Unknown'] || { waiting: 0, owed: 0, paid: 0 };
    t[c.paid_at ? 'paid' : c.client_paid_at ? 'owed' : 'waiting'] += c.amount_cents;
  }
  const payLink = (deal) => {
    if (deal.payment) {
      const pay = deal.payment;
      const copy = el('button', { class: 'btn small ghost', type: 'button', text: 'Copy link', onclick: async () => { try { await navigator.clipboard.writeText(pay.url); status(st, 'Payment link copied. Send it to the client.'); } catch { status(st, pay.url); } } });
      const received = pay.paid_invoices ? `${pay.paid_invoices} payment${pay.paid_invoices === 1 ? '' : 's'} received${pay.customer_email ? ` from ${pay.customer_email}` : ''}. Commission is marked owed on its own. ` : '';
      let billing = null;
      if (pay.billing === 'on_start') {
        if (pay.billing_started_at) billing = el('span', { class: 'pill ok', text: `Monthly billing started ${fmtTime(pay.billing_started_at)}` });
        else if (pay.subscription_id) billing = el('span', {}, el('span', { class: 'pill maybe', text: 'Monthly billing on hold' }), ' ',
          el('button', { class: 'btn small', type: 'button', text: 'Start billing', 'aria-label': `Start monthly billing: ${deal.business}`, onclick: () => startBillingDialog(deal, async (msg) => { await viewPayouts(view); status($('#payouts-status') || st, msg); }) }));
        else billing = el('span', { class: 'muted', text: 'The client pays only the setup fee now. Monthly billing waits until you press Start billing. ' });
      }
      // the client agreement is accepted at checkout (a required "I agree" box), so no separate signature is needed
      const agreement = pay.terms_accepted_at
        ? el('span', { class: 'pill ok long', text: `Agreement accepted ${fmtTime(pay.terms_accepted_at)}${pay.agreement_version ? ` (version ${pay.agreement_version})` : ''}${pay.client_legal_name ? ` by ${pay.client_legal_name}` : ''}` })
        : pay.agreement_version ? el('span', { class: 'muted', text: 'The client agrees to the Client Service Agreement at checkout. ' }) : null;
      return el('p', { class: 'small m-0 mt-1' }, el('b', { text: 'Stripe: ' }),
        received || (pay.billing === 'on_start' ? 'Waiting for the client to pay the setup fee. ' : 'Waiting for the client to pay. '),
        el('a', { href: pay.url, target: '_blank', rel: 'noopener noreferrer', text: 'Payment link' }), ' ', copy, billing ? ' ' : null, billing, agreement ? ' ' : null, agreement);
    }
    if (deal.setup_cents == null) return null;
    if (!d.stripe) return el('p', { class: 'small muted m-0 mt-1', text: 'Stripe is not set up yet, so mark client payments by hand below.' });
    return el('p', { class: 'small m-0 mt-1' }, el('button', { class: 'btn small', type: 'button', text: 'Make Stripe payment link', onclick: askFirst({ title: 'Make a Stripe payment link?', text: `${deal.business}: ${money(deal.setup_cents)} setup now, then ${priceText(deal)} once you press Start billing. Nothing is charged until the client pays. The client must tick that they agree to the Client Service Agreement before paying.`, yes: 'Make the link' }, async (btn) => {
      btn.disabled = true;
      try { await api('POST', `/deals/${deal.id}/payment-link`, {}); await viewPayouts(view); status($('#payouts-status') || st, 'Payment link made. Copy it and send it to the client.'); } catch (err) { status(st, err.message, false); btn.disabled = false; }
    }) }), el('span', { class: 'small muted', text: ' The client pays the setup fee now. The monthly price starts only when you press Start billing (when the work is delivered). Each payment marks the caller\u2019s matching commission owed on its own.' }));
  };
  const ACT_ASK = {
    paid: [true, (c) => ({ title: 'Mark paid to caller?', text: `${money(c.amount_cents)} to ${c.user_name || 'the caller'} for ${c.label}. Do this once the money has actually gone out.`, yes: 'Mark paid' })],
    paidUndo: [false, (c) => ({ title: 'Undo this payout?', text: `${money(c.amount_cents)} to ${c.user_name || 'the caller'} goes back to owed.`, yes: 'Undo payout', danger: true })],
    clientPaid: [true, (c) => ({ title: 'Mark the client payment received?', text: `${c.label}. ${money(c.amount_cents)} commission becomes owed to ${c.user_name || 'the caller'}.`, yes: 'Client paid' })],
    clientPaidUndo: [false, (c) => ({ title: 'Undo the client payment?', text: `${c.label} goes back to waiting on the client.`, yes: 'Undo', danger: true })],
  };
  const act = (c, body) => { const k = 'paid' in body ? (body.paid ? 'paid' : 'paidUndo') : (body.clientPaid ? 'clientPaid' : 'clientPaidUndo');
    return askFirst(ACT_ASK[k][1](c), async () => { try { await api('PATCH', `/commissions/${c.id}`, body); await viewPayouts(view); } catch (e) { status(st, e.message, false); } }); };
  const stateCell = (c) => c.paid_at ? el('span', {}, el('span', { class: 'pill ok', text: 'Paid' }), ' ', el('span', { class: 'small muted', text: fmtTime(c.paid_at) }), ' ', el('button', { class: 'linkish small', type: 'button', text: 'Undo', onclick: act(c, { paid: false }) }))
    : c.client_paid_at ? el('span', {}, el('span', { class: 'pill maybe', text: 'Owed to caller' }), ' ', el('button', { class: 'btn small', type: 'button', text: 'Mark paid to caller', onclick: act(c, { paid: true }) }), ' ', el('button', { class: 'linkish small', type: 'button', text: 'Undo client payment', onclick: act(c, { clientPaid: false }) }))
      : el('span', {}, el('span', { class: 'pill', text: 'Waiting on client' }), ' ', el('button', { class: 'btn small ghost', type: 'button', text: 'Client paid (by hand)', onclick: act(c, { clientPaid: true }) }));
  put(view, el('h1', { text: 'Payouts' }), st,
    el('p', { class: 'muted', text: `Caller commission is ${rangeText(CFG.commission)} of the setup fee and months 1-${d.defaults.months} the client pays. Set a caller's rate on the Team page. Each part is owed once the client's matching payment comes in; if a client cancels before month ${d.defaults.months}, the caller gets nothing for the months the client never pays. ${d.stripe ? 'Make a Stripe payment link for each deal: the client pays the setup fee, and monthly billing starts when you press Start billing. Each payment marks the matching commission owed on its own. Use "Client paid (by hand)" only for payments outside Stripe.' : 'Stripe is not set up yet, so mark "Client paid (by hand)".'}` }),
    Object.keys(totals).length ? el('div', { class: 'stats-strip' }, ...Object.entries(totals).map(([k, t]) => el('div', { class: 'stat' }, el('b', { text: money(t.owed) }), el('span', { text: `owed to ${k} · ${money(t.paid)} paid · ${money(t.waiting)} waiting on clients` })))) : null,
    d.deals.length ? el('div', {}, d.deals.map((deal) => el('div', { class: 'panel' },
      el('div', { class: 'row' }, el('b', { class: 'grow', text: `${deal.business}${deal.package ? ' · ' + deal.package : ''}` }), el('span', { class: 'small muted', text: fmtTime(deal.closed_at) }),
        el('button', { class: 'linkish small', type: 'button', text: 'Delete deal', 'aria-label': `Delete deal: ${deal.business}`, onclick: () => deleteDealDialog(deal, async (msg) => { await viewPayouts(view); status($('#payouts-status') || st, msg); }) })),
      el('p', { class: 'small muted m-0', text: deal.setup_cents != null ? `Client pays ${money(deal.setup_cents)} setup + ${priceText(deal)}. Caller: ${deal.caller_name || 'none'}.` : `Recorded before commissions (${money(deal.amount_cents)}).` }),
      payLink(deal),
      deal.commissions.length ? el('div', { class: 'tbl-wrap' }, el('table', { class: 'tbl mt-1' }, el('thead', {}, el('tr', {}, ['Payment', 'Caller', 'Rate', 'Commission', 'Status'].map((t, i) => el('th', { scope: 'col', class: i === 2 || i === 3 ? 'num' : null, text: t })))),
        el('tbody', {}, deal.commissions.map((c) => el('tr', {}, el('td', { text: c.label }), el('td', { text: c.user_name || '—' }), el('td', { class: 'num', text: `${c.pct}% of ${money(c.base_cents)}` }),
          el('td', { class: 'num', text: money(c.amount_cents) }), el('td', {}, stateCell(c)))))))
        : el('p', { class: 'small muted', text: 'No caller commission on this deal.' }))))
      : el('p', { class: 'muted', text: 'No closed deals yet. Record one from a held meeting on the Calendar page.' }));
}

// ---------- caller: my pay (only their own commission) ----------
// Callers: pick a niche (first sign-in after approval) or switch to another open one.
// The list shows only whether each niche is open. It never says who has a taken one.
async function viewNiche(view, first = false) {
  const d = await api('GET', '/me/niches');
  const st = el('p', { class: 'form-status', role: 'status' });
  const choose = async (name, btns) => {
    for (const b of btns) b.disabled = true;
    try {
      const r = await api('PUT', '/me/niche', { niche: name });
      $('#dlg').open && $('#dlg').close();
      const wasFirst = !ME.niche;
      ME.niche = r.niche;
      if (wasFirst) renderNav();
      announce(`Your niche is now ${r.niche}.`);
      if (location.hash !== '#/home') location.hash = '#/home'; else route();
    } catch (e) { status(st, e.message, false); for (const b of btns) b.disabled = false; setTimeout(() => viewNiche(view, first), 1500); }
  };
  const confirmSwitch = (name) => {
    const go = el('button', { class: 'btn', type: 'button', id: 'niche-go', text: `Switch to ${name}` });
    go.addEventListener('click', () => choose(name, [go]));
    openDialog(`Switch to ${name}?`, el('div', {},
      el('p', { text: d.releasable
        ? `Your ${d.releasable === 1 ? 'one uncalled or callback lead' : `${d.releasable} uncalled and callback leads`} in ${d.niche} ${d.held ? 'go back to the pool' : `go back to the pool and are shared out to the others working ${d.niche}`}. Meetings you already booked stay yours, and so does your pay for them.`
        : `Meetings you already booked stay yours, and so does your pay for them.` }),
      // a niche on hold has no spot to give back
      el('p', { text: `Your list then fills with up to ${d.perCaller} new ${name} businesses.${d.held ? '' : ` Your spot in ${d.niche} opens up for someone else, so it may be full if you want it back.`}` }),
      el('div', { class: 'actions start mt-2' }, go, el('button', { class: 'btn ghost', type: 'button', text: 'Cancel', onclick: () => $('#dlg').close() }))));
    go.focus();
  };
  const btns = [];
  const card = (n) => {
    const b = el('button', { type: 'button', class: 'niche-pick' + (n.mine ? ' mine' : n.open ? '' : ' taken') + (n.recommended ? ' rec' : '') + (n.hold ? ' hold' : ''), 'data-niche': n.name, disabled: !n.open || null, 'aria-current': n.mine && !n.hold ? 'true' : null },
      el('b', { text: n.name }), n.recommended ? el('span', { class: 'niche-tag', text: 'Recommended' }) : null,
      el('span', { text: n.hold ? 'On hold for now' : n.mine ? 'Your niche' : n.open ? `Open \u00b7 ${n.spotsLeft} ${n.spotsLeft === 1 ? 'spot' : 'spots'} left` : 'Full' }));
    if (n.open) { btns.push(b); b.addEventListener('click', d.niche ? () => confirmSwitch(n.name) : askFirst({ title: `Pick ${n.name}?`, text: `You call only ${n.name} businesses. You can switch to another open niche later.`, yes: `Pick ${n.name}` }, () => choose(n.name, btns))); }
    return b;
  };
  const open = d.niches.filter((n) => n.open).length;
  // The Niche section looks like the picker people see right after they are approved: the same
  // welcome-style explanation and the same cards, with their own niche marked at the top.
  const how = [
    ['Pick a kind of business', 'Each niche is one kind of local business, like Plumbers or Roofers. You call only that kind.'],
    [`Up to ${d.cap} people per niche`, 'Every business goes to one of you only, so your list is yours alone. Nobody sees who else is in a niche.'],
    [`${d.perCaller} new leads at a time`, `Your list always holds ${d.perCaller} businesses you have not called yet. Each call you log puts a fresh one in its place, so you never run out.`],
    ['Switch any time', 'Pick any open niche. Your uncalled leads go back to the pool; meetings you booked stay yours.'],
  ];
  // their niche was put on hold (config.js): they pick another one before anything else opens
  const held = d.held ? d.niche : null;
  const anyRec = d.niches.some((n) => n.recommended);
  put(view, el('div', { class: 'panel niche-page' },
    el('h1', { text: held ? 'Pick a new niche' : first ? 'Pick your niche' : 'Niche' }),
    held ? el('p', { class: 'form-status error', id: 'niche-held', role: 'status', text: `${held} is on hold for now, because the phone numbers listed for these businesses are often personal cells. Pick another niche below. Your ${held} businesses that have not been called go back to the pool, and meetings you booked stay yours.` }) : null,
    held ? null : el('p', { class: 'muted', text: first
      ? `Welcome to the team, ${ME.name.split(' ')[0]}. Pick the kind of business you want to call. Up to ${d.cap} people can work each niche, and every business goes to one of you only, so your list is yours alone. Your list holds ${d.perCaller} new businesses at a time, and each call you log puts a fresh one in its place. You can switch to another open niche later.`
      : 'The kind of business you call. You picked it when you joined, and you can switch to any open niche here whenever you like.' }),
    anyRec ? el('p', { class: 'small muted', id: 'niche-rec-note', text: 'Niches marked Recommended are a good place to start: one new customer is worth a lot to those businesses, so their owners are more willing to take a meeting.' }) : null,
    !first && d.niche && !held ? el('div', { class: 'niche-now', role: 'status' }, el('span', { class: 'small muted', text: 'Your niche' }), el('b', { text: d.niche }),
      el('span', { class: 'small muted', text: `${plural(d.releasable, 'open lead')} on your list` })) : null,
    first ? null : el('ol', { class: 'niche-how' }, how.map(([t, x]) => el('li', {}, el('b', { text: t }), el('span', { text: x })))),
    open ? null : el('p', { class: 'form-status error', text: 'Every niche is full right now. Ask an owner to free up a spot.' }),
    first ? null : el('h2', { class: 'niche-sub', text: d.niche ? 'Switch to another niche' : 'Pick a niche' }),
    el('div', { class: 'niche-grid', role: 'list' }, d.niches.map((n) => el('div', { role: 'listitem' }, card(n)))), st));
}

async function viewMyPay(view) {
  const d = await api('GET', '/my/commission');
  const sum = (f) => d.commissions.filter(f).reduce((s, c) => s + c.amount_cents, 0);
  const state = (c) => c.paid_at ? el('span', {}, el('span', { class: 'pill ok', text: 'Paid' }), ' ', el('span', { class: 'small muted', text: fmtTime(c.paid_at) }))
    : c.client_paid_at ? el('span', { class: 'pill maybe', text: 'Owed to you' })
    : c.ended ? el('span', { class: 'pill muted', text: 'Not owed: client cancelled' }) : el('span', { class: 'pill', text: 'Waiting on client' });
  const deals = [];
  for (const c of d.commissions) { let g = deals.find((x) => x.id === c.deal_id); if (!g) deals.push(g = { id: c.deal_id, business: c.business, package: c.package, closed_at: c.closed_at, rows: [] }); g.rows.push(c); }
  put(view, el('h1', { text: 'My pay' }),
    el('p', { class: 'muted', text: `You earn ${rateText(d.rates)} on every client you book who signs up: the setup fee and their first ${d.rates.months} monthly payments. ${cancelRule(d.rates)} Each part is owed once the client's matching payment comes in. Only you and the owners can see this.` }),
    isAdmin() ? el('p', { class: 'small muted', id: 'owner-pay-note' }, 'This is the caller pay page, as callers see it. Your owner share of every client payment is on ', el('a', { href: '#/money', text: 'Owner > Money' }), '.') : null,
    el('div', { class: 'stats-strip' },
      el('div', { class: 'stat' }, el('b', { text: money(sum((c) => c.client_paid_at && !c.paid_at)) }), el('span', { text: 'owed to you' })),
      el('div', { class: 'stat' }, el('b', { text: money(sum((c) => !c.client_paid_at && !c.ended)) }), el('span', { text: 'coming as clients pay' })),
      el('div', { class: 'stat' }, el('b', { text: money(sum((c) => c.paid_at)) }), el('span', { text: 'paid so far' }))),
    deals.length ? el('div', {}, deals.map((g) => el('div', { class: 'panel' },
      el('div', { class: 'row' }, el('b', { class: 'grow', text: `${g.business}${g.package ? ' · ' + g.package : ''}` }), el('span', { class: 'small muted', text: fmtTime(g.closed_at) })),
      el('div', { class: 'tbl-wrap' }, el('table', { class: 'tbl mt-1' }, el('thead', {}, el('tr', {}, ['Payment', 'Rate', 'You earn', 'Status'].map((t, i) => el('th', { scope: 'col', class: i === 1 || i === 2 ? 'num' : null, text: t })))),
        el('tbody', {}, g.rows.map((c) => el('tr', {}, el('td', { text: c.label }), el('td', { class: 'num', text: `${c.pct}%` }), el('td', { class: 'num', text: money(c.amount_cents) }), el('td', {}, state(c))))))))))
      : el('p', { class: 'muted', text: 'No commission yet. Book meetings, and when a client you booked signs up, your commission shows here.' }));
}

// ---------- admin: team ----------
const roleLabel = (r) => (r === 'admin' ? 'Owner' : 'Caller');
// Approve or deactivate in three steps: open, read what will happen, type the name, confirm.
function accountDialog(u, done) {
  const approve = !u.active;
  const typed = el('input', { id: 'acct-confirm', autocomplete: 'off', spellcheck: 'false' });
  const st = el('p', { class: 'form-status', role: 'status' });
  const go = el('button', { class: `btn${approve ? '' : ' danger'}`, type: 'button', id: 'acct-go', disabled: true, text: approve ? `Approve ${u.name}` : `Deactivate ${u.name}` });
  const ack = el('input', { type: 'checkbox', id: 'acct-ack' });
  const check = () => { go.disabled = !(ack.checked && typed.value.trim().toLowerCase() === u.name.trim().toLowerCase()); };
  typed.addEventListener('input', check); ack.addEventListener('change', check);
  go.addEventListener('click', async () => {
    go.disabled = true;
    try { await api('PATCH', `/users/${u.id}`, { active: approve, confirmName: typed.value }); $('#dlg').close(); done(approve ? `${u.name} is approved. They pick their own niche the next time they sign in.` : `${u.name} is deactivated and signed out. Their uncalled leads went back to the pool.`); }
    catch (e) { status(st, e.message, false); check(); }
  });
  openDialog(approve ? 'Approve this account?' : 'Deactivate this account?', el('div', {},
    el('dl', { class: 'kv' }, el('dt', { text: 'Name' }), el('dd', { text: u.name }), el('dt', { text: 'Email' }), el('dd', { text: u.email }), el('dt', { text: 'Signed up' }), el('dd', { text: fmtTime(u.created_at) }), el('dt', { text: 'Came from' }), el('dd', { text: u.signup_source || 'No link tag' })),
    el('p', { text: approve ? 'They will be able to sign in. First they pick an open niche (they only see which niches are open, never who has the others), then their own leads fill in and they can log calls.' : 'They will be signed out right away and cannot sign in. Their uncalled and callback leads go back to the pool. You can approve them again later.' }),
    approve ? el('p', { class: 'small', id: 'acct-kickoff', text: 'The approval email tells them one of you will set up a 20-minute kickoff call in the next two days (a practice call, then their first real calls), that first calls should happen in their first 7 days, and that you will ask for a W-9. Plan the kickoff before you approve.' }) : null,
    el('p', { class: 'small muted', text: 'Step 1 of 2: tick the box. Step 2 of 2: type their name exactly as shown above.' }),
    el('label', { class: 'check' }, ack, el('span', { text: approve ? 'I know this person and want them on the team.' : 'I understand what deactivating does.' })),
    el('div', { class: 'field mt-1' }, el('label', { for: 'acct-confirm', text: `Type "${u.name}" to confirm` }), typed),
    el('div', { class: 'actions start mt-2' }, go, el('button', { class: 'btn ghost', type: 'button', text: 'Cancel', onclick: () => $('#dlg').close() })), st));
  ack.focus();
}

// Change one caller's commission: needs a checkbox and their typed name, like approve/deactivate.
function commissionDialog(u, done) {
  const d = CFG.commission;
  const cur = u.setup_pct != null ? { setupPct: u.setup_pct, monthlyPct: u.monthly_pct, months: u.commission_months } : d;
  const sp = el('input', { id: 'cm-setup', type: 'number', min: String(d.minPct), max: String(d.maxPct), step: '0.5', value: String(cur.setupPct) });
  const mp = el('input', { id: 'cm-monthly', type: 'number', min: String(d.minPct), max: String(d.maxPct), step: '0.5', value: String(cur.monthlyPct) });
  const mo = el('input', { id: 'cm-months', type: 'number', min: '0', max: '24', step: '1', value: String(cur.months) });
  const typed = el('input', { id: 'cm-confirm', autocomplete: 'off', spellcheck: 'false' });
  const ack = el('input', { type: 'checkbox', id: 'cm-ack' });
  const st = el('p', { class: 'form-status', role: 'status' });
  const ok = () => ack.checked && typed.value.trim().toLowerCase() === u.name.trim().toLowerCase();
  const save = el('button', { class: 'btn', type: 'button', id: 'cm-go', disabled: true, text: 'Save commission' });
  const reset = u.setup_pct != null ? el('button', { class: 'btn ghost', type: 'button', disabled: true, text: 'Back to default' }) : null;
  const check = () => { save.disabled = !ok(); if (reset) reset.disabled = !ok(); };
  typed.addEventListener('input', check); ack.addEventListener('change', check);
  const send = (body, msg) => async () => {
    try { await api('PUT', `/users/${u.id}/commission`, { ...body, confirmName: typed.value }); $('#dlg').close(); done(msg); } catch (e) { status(st, e.message, false); check(); }
  };
  save.addEventListener('click', () => send({ setupPct: Number(sp.value), monthlyPct: Number(mp.value), months: Number(mo.value) }, `${u.name}'s commission is now ${rateText({ setupPct: Number(sp.value), monthlyPct: Number(mp.value), months: Number(mo.value) })}.`)());
  reset?.addEventListener('click', () => send({ useDefault: true }, `${u.name} is back on the default commission (${shortRate(d)}).`)());
  openDialog(`Commission for ${u.name}`, el('div', {},
    el('p', { text: `Commission is ${d.minPct}% to ${d.maxPct}%. A change applies to deals recorded from now on; deals already recorded keep their rates.` }),
    el('div', { class: 'grid-2' }, el('div', { class: 'field' }, el('label', { for: 'cm-setup', text: `% of the setup fee (${d.minPct}-${d.maxPct})` }), sp),
      el('div', { class: 'field' }, el('label', { for: 'cm-monthly', text: `% of each monthly payment (${d.minPct}-${d.maxPct})` }), mp),
      el('div', { class: 'field' }, el('label', { for: 'cm-months', text: 'For how many months' }), mo)),
    el('p', { class: 'small muted mt-1', text: 'Step 1 of 2: tick the box. Step 2 of 2: type their name.' }),
    el('label', { class: 'check' }, ack, el('span', { text: `I want to change what ${u.name} earns.` })),
    el('div', { class: 'field mt-1' }, el('label', { for: 'cm-confirm', text: `Type "${u.name}" to confirm` }), typed),
    el('div', { class: 'actions start mt-2' }, save, reset, el('button', { class: 'btn ghost', type: 'button', text: 'Cancel', onclick: () => $('#dlg').close() })), st));
  sp.focus();
}

// Recruiting: how many caller sign-ups came from each /team/?src= link tag, to compare recruiting plays
function sourceSummary(users) {
  const counts = {};
  for (const u of users) if (u.role === 'caller') { const k = u.signup_source || 'no link tag'; counts[k] = (counts[k] || 0) + 1; }
  const parts = Object.entries(counts).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k}: ${n}`);
  return parts.length ? el('p', { class: 'small muted', 'data-sources': '', text: `Caller sign-ups by link tag: ${parts.join(' · ')}` }) : null;
}
async function viewTeam(view, msg) {
  const [{ users, rules }, niches] = await Promise.all([api('GET', '/users'), api('GET', '/niches')]);
  const auto = niches.autofill;
  const names = [...new Set([...auto.niches.map((n) => n.name), ...niches.industries])];
  const inNiche = (name) => users.filter((u) => u.active && u.niche && u.niche.trim().toLowerCase() === name.toLowerCase()).map((u) => u.name);
  const st = el('p', { class: 'form-status', role: 'status', 'aria-live': 'polite' });
  if (msg) status(st, msg);
  const patch = (u, body, okMsg) => async () => { try { await api('PATCH', `/users/${u.id}`, body); status(st, okMsg); } catch (e) { status(st, e.message, false); } };
  const pending = users.filter((u) => !u.active && u.role === 'caller' && !u.deactivated_at);
  // the first-week rule: active callers with no calls yet, longest wait first
  const idle = users.filter((u) => u.idle_days != null).sort((a, b) => b.idle_days - a.idle_days);
  const late = idle.filter((u) => u.idle_days >= rules.firstCallDays);
  const nudge = (u) => el('button', { class: 'btn small ghost', type: 'button', 'data-nudge': String(u.id), text: 'Send reminder', onclick: askFirst({ title: `Send ${u.name} a reminder?`, text: ['They get one email from the company address now. It asks for two times for a quick call with one of you, and says that leads may go back to the pool after 7 days with no calls.', u.nudged_at ? `Last reminder: ${fmtTime(u.nudged_at)}.` : 'No reminder sent yet.'], yes: 'Send reminder' }, async (btn) => {
    btn.disabled = true;
    try { const r = await api('POST', `/users/${u.id}/nudge`, {}); await viewTeam(view, r.message); } catch (e) { status(st, e.message, false); btn.disabled = false; }
  }) });
  put(view, el('h1', { text: 'Team' }), st,
    pending.length ? el('div', { class: 'panel' }, el('h2', { text: `Waiting for approval (${pending.length})` }),
      el('ul', { class: 'plain-list' }, pending.map((u) => el('li', { class: 'row' }, el('span', { class: 'grow' }, el('b', { text: u.name }), el('span', { class: 'muted', text: ` · ${u.email} · signed up ${fmtTime(u.created_at)}${u.signup_source ? ` · from "${u.signup_source}"` : ''}` })),
        el('button', { class: 'btn small', type: 'button', text: 'Review…', 'data-approve': String(u.id), onclick: () => accountDialog(u, (m) => viewTeam(view, m)) }))))) : null,
    idle.length ? el('div', { class: 'panel', id: 'first-calls' }, el('h2', { text: `No calls yet (${idle.length})` }),
      el('p', { class: 'small muted', text: `The first-week rule: a caller should log a first call within ${rules.firstCallDays} days of being approved. ${late.length ? `${late.length === 1 ? 'One caller is' : `${late.length} callers are`} past that.` : 'Nobody is past that yet.'} Nothing happens on its own: send a reminder, or pause the account with Deactivate (their uncalled leads go back to the pool, and you can approve them again later).` }),
      el('ul', { class: 'plain-list' }, idle.map((u) => el('li', { class: 'row' + (u.idle_days >= rules.firstCallDays ? ' overdue' : '') },
        el('span', { class: 'grow' }, el('b', { text: u.name }), el('span', { class: 'muted', text: ` · ${u.niche || 'no niche yet'} · ${plural(u.idle_days, 'day')} with no calls${u.nudged_at ? ` · reminded ${fmtTime(u.nudged_at)}` : ''}` })),
        nudge(u), el('button', { class: 'btn small ghost', type: 'button', 'data-pause': String(u.id), text: 'Deactivate…', onclick: () => accountDialog(u, (m) => viewTeam(view, m)) }))))) : null,
    sourceSummary(users),
    el('div', { class: 'tbl-wrap' }, el('table', { class: 'tbl' }, el('thead', {}, el('tr', {}, ['Name', 'Email', 'Role', 'Niche', 'Open leads', 'Daily goal', 'Commission', 'Status', ''].map((t) => el('th', { scope: 'col', text: t })))),
      el('tbody', {}, users.map((u) => {
        const owner = u.role === 'admin';
        const goal = el('input', { type: 'number', class: 'inline', min: '1', max: '500', value: String(u.daily_goal || CFG.goals.dailyCalls), 'aria-label': `Daily goal for ${u.name}` });
        askChange(goal, (v, was) => ({ title: `Change ${u.name}'s daily goal?`, text: `From ${was} to ${v} calls a day.`, yes: 'Change goal' }), () => patch(u, { dailyGoal: Number(goal.value) }, 'Goal saved.')());
        // a real drop-down (the type-ahead list did not open on some phones); a niche typed in the past stays pickable
        const niche = el('select', { class: 'inline', 'aria-label': `Niche for ${u.name}` }, el('option', { value: '', text: 'No niche' }),
          [...new Set([...names, ...(u.niche ? [u.niche] : [])])].map((n) => el('option', { value: n, selected: n === u.niche, text: n })));
        const self = owner && u.id === ME.id;
        askChange(niche, (v, was) => ({ title: `Change ${u.name}'s niche?`, text: [`From ${was || 'no niche'} to ${v || 'no niche'}.`, 'Their uncalled and callback leads in the old niche are handed back out, and the new niche fills their list.'], yes: 'Change niche' }), async () => { try { const r = self ? await api('PUT', '/me/niche', { niche: niche.value.trim() }) : await api('PATCH', `/users/${u.id}`, { niche: niche.value.trim() || null }); status(st, `Niche saved. ${r.assigned || 0} lead${r.assigned === 1 ? '' : 's'} went to ${u.name}.`); setTimeout(() => { if (/^#\/team\b/.test(location.hash)) viewTeam(view); /* only if still on Team, never over another tab */ }, 1500); } catch (e) { status(st, e.message, false); niche.value = u.niche || ''; } });
        return el('tr', {}, el('td', { text: u.name }), el('td', { text: u.email }), el('td', { text: roleLabel(u.role) }),
          el('td', {}, u.active ? niche : u.niche || '—'), el('td', { class: 'num', text: owner && !u.niche ? '—' : String(u.open_leads) }),
          el('td', {}, owner ? '—' : goal),
          el('td', {}, owner ? '—' : el('div', { class: 'commission-cell' }, el('span', { class: 'small', text: u.setup_pct != null ? `${rateText({ setupPct: u.setup_pct, monthlyPct: u.monthly_pct, months: u.commission_months })} (custom)` : shortRate(CFG.commission) }),
            el('button', { class: 'linkish small', type: 'button', 'data-commission': String(u.id), text: 'Change…', onclick: () => commissionDialog(u, (m) => viewTeam(view, m)) }))),
          el('td', { text: u.active ? (owner ? `Active · 2-step sign-in ${u.two_step ? 'on' : 'off'}` : u.terms_version ? 'Active' : 'Active · terms not accepted yet') : u.deactivated_at ? 'Deactivated' : 'Waiting for approval' }),
          el('td', {}, owner ? el('span', { class: 'small muted', text: u.id === ME.id ? 'You' : 'Protected' })
            : el('button', { class: `btn small ${u.active ? 'ghost' : ''}`, type: 'button', text: u.active ? 'Deactivate…' : u.deactivated_at ? 'Approve again…' : 'Approve…', onclick: () => accountDialog(u, (m) => viewTeam(view, m)) })));
      })))),
    el('p', { class: 'small muted', text: `Caller commission is ${rangeText(CFG.commission)}, of the setup fee and months 1-${CFG.commission.months}. Press Change… to set one caller's rate. Callers see only their own rate, never the range.` }),
    el('p', { class: 'small muted', text: 'Owner accounts (Sam and Tristan) are protected: nobody can change them from here, not even the other owner. Only the person who owns an account can change its password (the Password button at the top). New callers sign up with Create account on the sign-in page; approve only people you know.' }),
    el('p', { class: 'small muted', text: `Each person works one niche, and up to ${auto.callersPerNiche} people can share a niche; every lead goes to one of them only, so lists stay private. New and handed-back leads go to whoever in that niche has the fewest open leads. Callers pick their own open niche when they are approved and can switch to any open one later; you can still change a caller\u2019s niche here. Owners can set their own niche and each other\u2019s, then call from the Call tab like a caller; everything else on an owner account stays locked. Pick one from the list so automatic leads can fill it. Their leads are private to them. Changing or clearing a niche hands that person\u2019s uncalled and callback leads back to the pool; booked meetings stay with them.` }),
    el('div', { class: 'panel mt-2' }, el('h2', { text: `Automatic leads (${auto.area})` }),
      el('p', { class: 'small muted', text: `Give a caller one of these niches and their To call list fills itself: every morning (and whenever they run low) each person has ${auto.perCaller} new businesses at a time, nearest to ${auto.home || 'home'} first, and every call they log puts a fresh one in its place. When someone leaves a niche, their uncalled businesses go back to the pool for the next person. Numbers on the do-not-call list and numbers already in your leads are skipped. ${auto.lastSync ? `Business list last refreshed ${fmtTime(auto.lastSync)}.` : 'The business list has not been loaded yet.'}` }),
      el('div', { class: 'tbl-wrap' }, el('table', { class: 'tbl' }, el('thead', {}, el('tr', {}, ['Niche', 'Businesses waiting', 'Working it'].map((t) => el('th', { scope: 'col', text: t })))),
        el('tbody', {}, auto.niches.map((n) => el('tr', {}, el('td', { class: 'niche-name' }, n.name, n.recommended ? el('span', { class: 'pill ok', text: 'Recommended' }) : null, n.hold ? el('span', { class: 'pill muted', text: 'On hold' }) : null), el('td', { class: 'num', text: n.waiting.toLocaleString() }), el('td', { text: inNiche(n.name).length ? `${inNiche(n.name).join(', ')} (${inNiche(n.name).length} of ${auto.callersPerNiche})` : 'Nobody yet' })))))),
      el('p', { class: 'small muted', id: 'niche-steer-note', text: `Recommended niches are where one new customer is worth $1,000 or more to the owner; callers see them first. Niches on hold cannot be picked and hand out no businesses: their listed phone is often a personal cell, so they wait until numbers are checked against the national Do Not Call registry. ${auto.handOutStates ? `Callers are only given businesses in ${auto.handOutStates.join(', ')} until the other states' calling rules have been checked.` : ''} All three are set in LEAD_AUTOFILL in config.js.` }),
      el('p', { class: 'small muted', text: auto.credit })),
    el('div', { class: 'panel mt-2' }, el('h2', { text: 'Leads with no caller yet' }),
      niches.unowned.length ? el('ul', { class: 'unowned' }, niches.unowned.map((x) => el('li', {}, el('b', { text: x.industry || '(no industry)' }), ` · ${x.n} lead${x.n === 1 ? '' : 's'}`)))
        : el('p', { class: 'muted', text: 'Every open lead has a caller.' })));
}

// ---------- admin: activity log ----------
const ACTIVITY = {
  account_approved: 'Approved account', account_deactivated: 'Deactivated account', niche_changed: 'Changed niche', goal_changed: 'Changed daily goal',
  commission_changed: 'Changed commission', commission_default: 'Commission back to default', dnc_added: 'Added to do-not-call', dnc_removed: 'Removed from do-not-call',
  meeting_status: 'Meeting status', deal_recorded: 'Recorded deal', deal_deleted: 'Deleted deal', client_paid: 'Client paid', client_paid_undone: 'Undid client payment',
  commission_paid: 'Paid commission', commission_paid_undone: 'Undid commission payment', lead_reassigned: 'Moved lead', lead_status: 'Lead status',
  availability_saved: 'Saved availability', stripe_link: 'Made Stripe payment link', stripe_signed_up: 'Client signed up on Stripe', stripe_paid: 'Stripe payment received', billing_started: 'Started monthly billing',
  terms_accepted: 'Agreed to the caller terms', caller_nudged: 'Sent a first-calls reminder', backup_downloaded: 'Downloaded a backup', backup_drive: 'Saved a backup to Google Drive', backup_drive_failed: 'A backup copy to Google Drive failed', followup_sent: 'Marked a follow-up note sent', followup_stopped: 'Stopped a follow-up', registry_loaded: 'Loaded a Do Not Call registry list', client_numbers_saved: 'Saved a client\u2019s own numbers',
  stripe_failed: 'Stripe payment failed', stripe_refund: 'Stripe refund', password_changed: 'Changed own password', password_reset_requested: 'Asked for a reset link', password_reset: 'Reset password by email link',
  two_step_on: 'Turned on 2-step sign-in', two_step_off: 'Turned off 2-step sign-in', two_step_codes: 'Made new recovery codes', two_step_recovery_used: 'Signed in with a recovery code', two_step_paused: 'Wrong 2-step codes: sign-in paused',
};
async function viewActivity(view, before) {
  const { activity } = await api('GET', `/activity${before ? `?before=${before}` : ''}`);
  const filter = el('select', { id: 'act-filter', class: 'inline' }, el('option', { value: '', text: 'Everything' }),
    Object.entries(ACTIVITY).map(([k, v]) => el('option', { value: k, text: v })));
  const body = el('tbody');
  const draw = () => put(body, activity.filter((a) => !filter.value || a.action === filter.value).map((a) => el('tr', {},
    el('td', { text: fmtTime(a.created_at) }), el('td', { text: a.who || 'Someone' }), el('td', { text: ACTIVITY[a.action] || a.action }),
    el('td', { text: a.target || '' }), el('td', { text: a.detail || '' }))));
  filter.addEventListener('change', draw);
  draw();
  const last = activity[activity.length - 1];
  put(view, el('h1', { text: 'Activity' }),
    el('p', { class: 'muted', text: 'Who changed what, and when: approvals, niches, goals, commission, do-not-call numbers, meetings, deals and payouts. Owners only. Times are Eastern.' }),
    el('div', { class: 'row' }, el('label', { for: 'act-filter', text: 'Show' }), filter, before ? el('a', { href: '#/activity', class: 'small', text: 'Back to newest' }) : null),
    activity.length ? el('div', { class: 'tbl-wrap mt-1' }, el('table', { class: 'tbl' }, el('caption', { class: 'sr-only', text: 'Activity log' }),
      el('thead', {}, el('tr', {}, ['When', 'Who', 'What', 'On', 'Details'].map((t) => el('th', { scope: 'col', text: t })))), body))
      : el('p', { class: 'muted', text: 'Nothing logged yet. Changes show here from now on.' }),
    activity.length === 200 ? el('div', { class: 'row mt-1' }, el('button', { class: 'btn small ghost', type: 'button', text: 'Older', onclick: () => viewActivity(view, last.created_at) })) : null);
}

// ---------- admin: messages ----------
async function viewMessages(view) {
  const { messages } = await api('GET', '/messages');
  put(view, el('h1', { text: 'Website messages' }), messages.length ? el('div', {}, messages.map((m) => el('div', { class: 'panel' },
    el('div', { class: 'row' }, el('b', { class: 'grow', text: `${m.name}${m.business ? ' · ' + m.business : ''}` }), el('span', { class: 'small muted', text: fmtTime(m.created_at) })),
    el('p', { class: 'small' }, el('a', { href: `mailto:${m.email}`, text: m.email }), m.phone ? ` · ${m.phone}` : '', m.emailed ? ' · emailed to the team inbox' : ' · NOT emailed (check email settings)'),
    el('p', { text: m.message }),
    el('label', { class: 'check' }, el('input', { type: 'checkbox', checked: Boolean(m.handled), onchange: askTick((on) => ({ title: on ? 'Mark this message handled?' : 'Mark this message not handled?', text: `From ${m.name}.`, yes: on ? 'Mark handled' : 'Mark not handled' }), (box) => api('PATCH', `/messages/${m.id}`, { handled: box.checked }).catch(() => { box.checked = !box.checked; })) }), 'Handled'))))
    : el('p', { class: 'muted', text: 'No messages yet.' }));
}

boot();
