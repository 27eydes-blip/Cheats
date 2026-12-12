// Gleyde Command Center: a small single-page app over /api/cc. All data is rendered with
// textContent; nothing from the server or a lead is ever inserted as HTML.

const $ = (s, r = document) => r.querySelector(s);
function el(tag, attrs = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') n.className = v;
    else if (k === 'text') n.textContent = v;
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else n.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kids.flat(3)) if (k != null && k !== false) n.append(k.nodeType ? k : document.createTextNode(String(k)));
  return n;
}
// replace an element's children: flattens arrays, drops null/false (replaceChildren would print them)
const put = (n, ...kids) => { n.replaceChildren(); n.append(...kids.flat(4).filter((k) => k != null && k !== false)); };
const announce = (msg) => { const a = $('#announce'); a.textContent = ''; setTimeout(() => { a.textContent = msg; }, 30); };

let ME = null, CFG = null;
const isAdmin = () => ME && ME.role === 'admin';

async function api(method, path, body) {
  const r = await fetch('/api/cc' + path, { method, headers: body === undefined ? {} : { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body), credentials: 'same-origin' });
  let data;
  try { data = await r.json(); } catch { data = { ok: false, error: 'Unexpected server response.' }; }
  if (r.status === 401 && path !== '/login') { showLogin(); throw new Error(data.error || 'Please sign in.'); }
  if (!r.ok || data.ok === false) throw new Error(data.error || `Request failed (${r.status}).`);
  return data;
}

const TZ = () => CFG?.meetings?.timezone || 'America/Chicago';
const fmtTime = (t, tz = TZ()) => (t ? new Intl.DateTimeFormat('en-US', { timeZone: tz, weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }).format(new Date(t)) : '—');
const fmtDay = (t, tz = TZ()) => new Intl.DateTimeFormat('en-US', { timeZone: tz, weekday: 'long', month: 'long', day: 'numeric' }).format(new Date(t));
const money = (c) => (c == null ? '—' : '$' + (c / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
const pct = (v) => (v == null ? '—' : v + '%');
function errorBox(e) { return el('p', { class: 'form-status error', role: 'alert', text: e.message || String(e) }); }
function status(target, msg, ok = true) { target.textContent = msg; target.className = 'form-status ' + (ok ? 'ok' : 'error'); }

// ---------- boot / auth ----------
function showLogin() { $('#app').hidden = true; $('#login-screen').hidden = false; $('#l-email').focus(); }
$('#login-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const st = $('#login-status');
  try {
    await api('POST', '/login', { email: $('#l-email').value, password: $('#l-pw').value });
    $('#l-pw').value = '';
    await boot();
  } catch (err) { status(st, err.message, false); }
});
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
const authMode = (signup) => { $('#login-form').hidden = signup; $('#to-signup-wrap').hidden = signup; $('#signup-form').hidden = !signup; (signup ? $('#s-name') : $('#l-email')).focus(); };
$('#to-signup').addEventListener('click', () => authMode(true));
$('#to-login').addEventListener('click', () => authMode(false));
$('#signup-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const st = $('#signup-status'), btn = $('#signup-form button[type=submit]');
  btn.disabled = true;
  try {
    if ($('#s-pw').value !== $('#s-pw2').value) { status(st, 'The two passwords do not match.', false); $('#s-pw2').focus(); btn.disabled = false; return; }
    const r = await api('POST', '/signup', { name: $('#s-name').value, email: $('#s-email').value, password: $('#s-pw').value, confirm: $('#s-pw2').value });
    $('#s-pw').value = ''; $('#s-pw2').value = '';
    status(st, r.message);
  } catch (err) { status(st, err.message, false); }
  btn.disabled = false;
});
{
  const v = new URLSearchParams(location.search).get('verify');
  if (v) {
    history.replaceState(null, '', location.pathname + location.hash);
    status($('#login-status'), v === 'ok' ? 'Your email is confirmed and your account is ready. Sign in below.' : 'That confirmation link has expired or was already used. Create your account again to get a new one.', v === 'ok');
  }
}
$('#logout').addEventListener('click', async () => { try { await api('POST', '/logout', {}); } catch { /* ignore */ } location.hash = ''; showLogin(); });
$('#pw-btn').addEventListener('click', () => openDialog('Change password', passwordForm()));

async function boot() {
  try {
    const me = await api('GET', '/me');
    ME = me.user; CFG = me.config; CFG.emailConfigured = me.emailConfigured;
  } catch { showLogin(); return; }
  $('#login-screen').hidden = true; $('#app').hidden = false;
  $('#who').textContent = `${ME.name} · ${ME.role === 'admin' ? 'Admin' : 'Caller'}`;
  renderNav();
  if (!location.hash) location.hash = '#/home';
  route();
}

const VIEWS = [
  ['home', 'Home'], ['call', 'Call'], ['pipeline', 'Pipeline'], ['calendar', 'Calendar'], ['leaderboard', 'Leaderboard'], ['compliance', 'Compliance'],
  ['payouts', 'Payouts', true], ['team', 'Team', true], ['messages', 'Messages', true],
];
const viewLabel = (k, label) => (k === 'pipeline' && !isAdmin() ? 'My leads' : label);
function renderNav() {
  const nav = $('#cc-nav');
  put(nav, ...VIEWS.filter((v) => !v[2] || isAdmin()).map(([k, label]) => el('a', { href: `#/${k}`, 'data-view': k, text: viewLabel(k, label) })));
}
window.addEventListener('hashchange', route);
async function route() {
  if (!ME) return;
  const name = (location.hash.match(/^#\/(\w+)/) || [])[1] || 'home';
  for (const a of document.querySelectorAll('#cc-nav a')) { if (a.dataset.view === name) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); }
  const view = $('#view');
  put(view, el('p', { class: 'muted', text: 'Loading…' }));
  const fn = { home: viewHome, call: viewCall, pipeline: viewPipeline, calendar: viewCalendar, leaderboard: viewLeaderboard, compliance: viewCompliance, payouts: viewPayouts, team: viewTeam, messages: viewMessages }[name] || viewHome;
  try { await fn(view); } catch (e) { put(view, errorBox(e)); }
  const v = VIEWS.find((x) => x[0] === name) || ['home', 'Home'];
  document.title = `${viewLabel(v[0], v[1])} | Command Center`;
}

// ---------- dialog ----------
function openDialog(title, body) {
  const d = $('#dlg');
  $('#dlg-title').textContent = title;
  put($('#dlg-body'), body);
  if (!d.open) d.showModal();
}
$('#dlg-close').addEventListener('click', () => $('#dlg').close());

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

// ---------- home ----------
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const hourLabel = (h) => `${h % 12 || 12} ${h < 12 ? 'am' : 'pm'}`;
function meter(value, goal, label) {
  const pctDone = goal ? Math.min(100, Math.round((100 * value) / goal)) : 0;
  const fill = el('span', { class: 'meter-fill' });
  fill.style.width = pctDone + '%';
  return el('div', { class: 'meter-row' },
    el('div', { class: 'meter-top' }, el('span', { text: label }), el('b', { text: `${value} / ${goal}` })),
    el('div', { class: 'meter', role: 'progressbar', 'aria-label': label, 'aria-valuemin': '0', 'aria-valuemax': String(goal), 'aria-valuenow': String(Math.min(value, goal)) }, fill));
}
function tile(value, label) { return el('div', { class: 'stat' }, el('b', { text: String(value) }), el('span', { text: label })); }
function card(title, ...kids) { return el('section', { class: 'home-card' }, el('h2', { text: title }), ...kids); }
function hoursChart(bh) {
  if (!bh.rows.length) return el('p', { class: 'muted m-0', text: 'Not enough calls yet. This fills in after a few days of dialing.' });
  const max = Math.max(...bh.rows.map((r) => r.rate), 1);
  return el('div', {},
    bh.best != null ? el('p', { class: 'm-0', text: `Best hour lately: ${hourLabel(bh.best)} (${new Intl.DateTimeFormat('en-US', { timeZone: TZ(), timeZoneName: 'short' }).formatToParts(new Date()).find((x) => x.type === 'timeZoneName')?.value || ''}).` }) : null,
    el('ul', { class: 'hours', 'aria-label': 'Conversation rate by hour, last 30 days' }, bh.rows.map((r) => {
      const bar = el('span', { class: 'hours-bar' + (r.hour === bh.best ? ' best' : '') });
      bar.style.height = Math.max(4, Math.round((60 * r.rate) / max)) + 'px';
      return el('li', { title: `${hourLabel(r.hour)}: ${r.rate}% of ${plural(r.dials, 'dial')} reached someone` }, el('span', { class: 'sr-only', text: `${hourLabel(r.hour)}: ${r.rate}% reached someone, ${plural(r.dials, 'dial')}.` }), bar, el('span', { class: 'hours-lbl', 'aria-hidden': 'true', text: hourLabel(r.hour).replace(' ', '') }));
    })));
}
function upcomingList(rows, showBooker) {
  if (!rows.length) return el('p', { class: 'muted m-0', text: 'No audits booked yet.' });
  return el('ul', { class: 'plain-list' }, rows.map((m) => el('li', {}, el('b', { text: m.business }), el('span', { class: 'muted', text: ` · ${fmtTime(m.startsAt)}${showBooker && m.bookedBy ? ` · booked by ${m.bookedBy}` : ''}` }))));
}
async function viewHome(view) {
  const h = await api('GET', '/home');
  const teamGoal = card('Team goal this week', meter(h.team.weekBooked, h.team.weekGoal, 'Audits booked by the team'));
  const hours = card('Best hour to call', hoursChart(h.team.bestHours));
  if (h.role !== 'admin') {
    const t = h.today;
    const e = h.earnings;
    const r = h.rank;
    put(view,
      el('div', { class: 'home-head' }, el('div', {}, el('h1', { class: 'm-0', text: `Hi ${ME.name.split(' ')[0]}` }),
        el('p', { class: 'muted m-0', text: `${h.niche ? `Your niche: ${h.niche}` : 'No niche yet. An admin will set one.'} · ${plural(h.openLeads, 'lead')} left to call` })),
      el('a', { class: 'btn big', href: '#/call', id: 'start-calling', text: 'Start calling' })),
      el('div', { class: 'home-grid' },
        card('Today', meter(t.dials, t.goal, 'Dials'), meter(t.conversations, t.conversationGoal, 'Conversations'),
          el('p', { class: 'm-0 mt-1', text: `${plural(t.booked, 'audit')} booked today` }),
          el('p', { class: 'streak m-0', text: h.streak ? `🔥 ${plural(h.streak, 'day')} in a row at your goal` : 'Hit your dial goal today to start a streak.' })),
        card('Callbacks due today', h.callbacks.length ? el('ul', { class: 'plain-list' }, h.callbacks.map((c) => el('li', { class: c.overdue ? 'overdue' : null },
          el('b', { text: c.business }), el('span', { class: 'muted', text: ` · ${c.phone} · ${c.overdue ? 'overdue, was ' : ''}${fmtTime(c.callbackAt)}` })))) : el('p', { class: 'muted m-0', text: 'No callbacks due today.' })),
        card('Your upcoming audits', upcomingList(h.upcoming, false)),
        card('Earnings', el('div', { class: 'stats-strip tight' }, tile(money(e.monthCents), 'this month'), tile(money(e.pendingCents), 'pending'), tile(money(e.paidCents), 'paid')),
          e.draft ? el('p', { class: 'small muted m-0', text: 'Pay split is still a draft and may change.' }) : null),
        card('Leaderboard', r ? el('div', {}, el('p', { class: 'big-num m-0', text: `#${r.place} of ${r.of}` }),
          el('p', { class: 'm-0', text: r.ahead ? `${plural(r.ahead.gap, 'more audit')} this week to pass ${r.ahead.name}.` : (r.booked ? 'You are in first place this week.' : 'Book an audit to get on the board.') }),
          el('a', { href: '#/leaderboard', class: 'small', text: 'See the leaderboard' })) : el('p', { class: 'muted m-0', text: 'Make your first call to join the leaderboard.' })),
        teamGoal, hours));
    return;
  }
  const a = h.actions;
  const actions = [
    ...a.awaitingApproval.map((u) => ({ text: `${u.name} signed up and is waiting for approval.`, href: '#/team' })),
    ...a.noNiche.map((u) => ({ text: `${u.name} has no niche yet.`, href: '#/team' })),
    ...a.lowOnLeads.map((u) => ({ text: `${u.name} (${u.niche}) has only ${plural(u.callable, 'lead')} left to call.`, href: '#/pipeline' })),
    a.unownedLeads ? { text: `${plural(a.unownedLeads, 'lead')} ${a.unownedLeads === 1 ? 'has' : 'have'} no caller yet.`, href: '#/team' } : null,
    a.payoutsOwed.count ? { text: `${plural(a.payoutsOwed.count, 'payout')} owed, ${money(a.payoutsOwed.cents)} total.`, href: '#/payouts' } : null,
  ].filter(Boolean);
  const totals = (label, s) => card(label, el('div', { class: 'stats-strip tight' }, tile(s.dials, 'dials'), tile(s.conversations, 'conversations'), tile(s.booked, 'audits booked'), tile(pct(s.bookingRate), 'booking rate')));
  const p = h.pipeline;
  put(view,
    el('div', { class: 'home-head' }, el('h1', { class: 'm-0', text: 'Team overview' }), el('a', { class: 'btn', href: '#/pipeline', text: 'Open pipeline' })),
    el('div', { class: 'home-grid' },
      totals('Today', h.today), totals('This week', h.week),
      card('This month', el('ol', { class: 'funnel' }, el('li', {}, el('b', { text: String(p.booked) }), el('span', { text: 'booked' })),
        el('li', {}, el('b', { text: String(p.held) }), el('span', { text: 'held' })), el('li', {}, el('b', { text: String(p.closed) }), el('span', { text: 'closed' }))),
        el('p', { class: 'm-0 mt-1', text: `New monthly revenue: $${p.newMrr.toLocaleString('en-US')}` })),
      card('Needs you', actions.length ? el('ul', { class: 'plain-list' }, actions.map((x) => el('li', {}, el('a', { href: x.href, text: x.text })))) : el('p', { class: 'muted m-0', text: 'Nothing waiting on you.' })),
      el('section', { class: 'home-card wide' }, el('h2', { text: 'Callers' }), h.callers.length ? el('div', { class: 'tbl-wrap' }, el('table', { class: 'tbl' }, el('caption', { class: 'sr-only', text: 'Callers today' }),
        el('thead', {}, el('tr', {}, ['Caller', 'Niche', 'Last active', 'Dials today', 'Booked this week', 'Leads left'].map((c, i) => el('th', { scope: 'col', class: i > 2 ? 'num' : null, text: c })))),
        el('tbody', {}, h.callers.map((c) => el('tr', {}, el('td', { text: c.name }), el('td', { text: c.niche || 'None' }), el('td', { text: c.lastActive ? fmtTime(c.lastActive) : 'Never' }),
          el('td', { class: 'num', text: String(c.dialsToday) }), el('td', { class: 'num', text: String(c.bookedWeek) }), el('td', { class: 'num' + (c.niche && c.callable < 20 ? ' warn' : ''), text: String(c.callable) }))))))
        : el('p', { class: 'muted m-0', text: 'No active callers yet. Approve sign-ups on the Team page.' })),
      card('Upcoming audits', upcomingList(h.upcoming, true)),
      teamGoal, hours));
}

// ---------- caller screen ----------
async function viewCall(view, skip) {
  const [next, stats] = await Promise.all([api('GET', '/caller/next' + (skip ? `?skip=${skip}` : '')), api('GET', '/stats').catch(() => null)]);
  const mine = stats?.me;
  const goal = mine?.dailyGoal || CFG.goals.dailyCalls;
  const today = mine?.callsToday || 0;
  const bar = el('span');
  const strip = el('div', { class: 'stats-strip' },
    el('div', { class: 'stat' }, el('b', { text: `${today} / ${goal}` }), el('span', { text: 'calls today' }), el('div', { class: 'progress-bar', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': String(goal), 'aria-valuenow': String(today), 'aria-label': 'Daily call goal' }, bar)),
    el('div', { class: 'stat' }, el('b', { text: `${mine?.streak || 0} day${mine?.streak === 1 ? '' : 's'}` }), el('span', { text: 'goal streak' })),
    el('div', { class: 'stat' }, el('b', { text: String(mine?.conversations || 0) }), el('span', { text: 'conversations this week' })),
    el('div', { class: 'stat' }, el('b', { text: String(mine?.meetingsBooked || 0) }), el('span', { text: `meetings booked this week (goal ${CFG.goals.weeklyMeetings})` })),
    isAdmin() ? null : el('div', { class: 'stat' }, el('b', { text: ME.niche || 'None yet' }), el('span', { text: 'your niche' })));
  bar.style.width = `${Math.min(100, Math.round((100 * today) / goal))}%`;
  if (!next.lead) { put(view, el('h1', { text: 'Call' }), strip, el('div', { class: 'panel' }, el('p', { text: next.message }))); return; }
  const { lead, window: win, dnc } = next;
  const fill = (s) => s.replace(/\{business\}/g, lead.business).replace(/\{owner\}/g, lead.owner || 'the owner').replace(/\{city\}/g, lead.city || 'your area')
    .replace(/\{industry\}/g, (lead.industry || 'local').toLowerCase()).replace(/\{caller\}/g, ME.name.split(' ')[0]);
  const script = el('aside', { class: 'panel script', 'aria-label': 'Call script' }, el('h2', { text: 'Call script' }), CFG.script.map((s) => [el('h3', { text: s.h }), el('p', { text: fill(s.t) })]));

  const card = el('section', { class: 'panel', 'aria-labelledby': 'lead-name' });
  const winPill = el('span', { class: `pill ${win.ok ? 'ok' : win.unknown ? 'maybe' : 'no'}`, text: win.ok ? `OK to call · ${win.local}` : win.unknown ? 'Time zone unknown' : 'Outside calling hours' });
  card.append(el('div', { class: 'row' }, el('h1', { id: 'lead-name', class: 'grow', text: lead.business }), el('span', { class: 'pill maybe', text: lead.status })),
    el('dl', { class: 'kv' }, el('dt', { text: 'Owner' }), el('dd', { text: lead.owner || '—' }), el('dt', { text: 'Location' }), el('dd', { text: [lead.city, lead.state].filter(Boolean).join(', ') || '—' }),
      el('dt', { text: 'Industry' }), el('dd', { text: lead.industry || '—' }), el('dt', { text: 'Website' }), el('dd', {}, lead.website ? el('a', { href: lead.website, target: '_blank', rel: 'noopener noreferrer', text: lead.website }) : '—'),
      el('dt', { text: 'Calls so far' }), el('dd', { text: String(lead.call_count) }), lead.callback_at ? [el('dt', { text: 'Callback due' }), el('dd', { text: fmtTime(lead.callback_at, lead.timezone || TZ()) })] : null),
    el('p', {}, winPill, ' ', win.ok || win.unknown ? el('span', { class: 'small muted', text: win.reason }) : null, win.split ? el('span', { class: 'small muted', text: ' This state spans two time zones: check the city.' }) : null));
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
  else if (lead.website) {
    const btn = el('button', { class: 'btn ghost small', type: 'button', text: 'Run the free check on their website' });
    const st = el('p', { class: 'form-status', role: 'status' });
    btn.addEventListener('click', async () => { btn.disabled = true; st.textContent = 'Checking their website (about 20 seconds)…'; try { const r = await api('POST', `/leads/${lead.id}/audit`, {}); showAudit(r); } catch (e) { status(st, e.message, false); btn.disabled = false; } });
    auditBox.append(btn, st);
  } else auditBox.append(el('p', { class: 'small muted', text: 'No website on file: add one in the Pipeline to run the check.' }));
  card.append(auditBox);

  // notes + outcomes
  const noteIn = el('textarea', { id: 'call-note', rows: '3', maxlength: '4000' });
  const priv = el('input', { type: 'checkbox', id: 'call-private' });
  const ost = el('p', { class: 'form-status', role: 'status', 'aria-live': 'polite' });
  const extra = el('div');
  const send = async (outcome, more = {}) => {
    try { await api('POST', `/leads/${lead.id}/outcome`, { outcome, note: noteIn.value, private: priv.checked, ...more }); announce('Saved. Loading the next lead.'); await viewCall(view); }
    catch (e) { status(ost, e.message, false); }
  };
  const outcomes = el('div', { class: 'outcomes', role: 'group', 'aria-label': 'Call outcome' });
  for (const [id, o] of Object.entries(CFG.outcomes)) {
    if (dnc && id !== 'dnc') continue;
    outcomes.append(el('button', { class: `btn ${id === 'booked' ? '' : 'ghost'}`, type: 'button', text: o.label, onclick: () => {
      if (id === 'callback') return put(extra, callbackForm(lead, send));
      if (id === 'booked') return put(extra, bookingForm(lead, () => viewCall(view)));
      if (id === 'dnc' && !confirm('Add this number to the do-not-call list?')) return;
      send(id);
    } }));
  }
  card.append(el('h2', { text: 'Notes and outcome' }), el('div', { class: 'field' }, el('label', { for: 'call-note', text: 'Note (saved with the outcome)' }), noteIn),
    el('label', { class: 'check mt-1' }, priv, el('span', { text: 'Private note (only you and admins can see it)' })), outcomes, extra, ost,
    el('div', { class: 'row mt-2' }, el('button', { class: 'btn small ghost', type: 'button', text: 'Skip this lead', onclick: () => viewCall(view, lead.id) })));
  if (next.notes.length) card.append(el('h2', { text: 'Earlier notes' }), next.notes.map(noteEl));
  put(view, el('div', { class: 'split' }, el('div', {}, strip, card), script));
}

const noteEl = (n) => el('div', { class: 'note' }, el('small', { text: `${n.author || 'Someone'} · ${fmtTime(n.created_at)}${n.private ? ' · private' : ''}` }), n.body);

function callbackForm(lead, send) {
  const tz = lead.timezone || TZ();
  const input = el('input', { type: 'datetime-local', id: 'cb-at', class: 'inline' });
  return el('div', { class: 'panel mt-1' }, el('label', { for: 'cb-at', text: `Callback time (your computer’s time zone; the lead is in ${tz})` }), el('div', { class: 'row mt-1' }, input,
    el('button', { class: 'btn small', type: 'button', text: 'Save callback', onclick: () => { const t = new Date(input.value).getTime(); if (!t) { input.focus(); return; } send('callback', { callbackAt: t }); } })));
}

function bookingForm(lead, done) {
  const box = el('div', { class: 'panel mt-1' }, el('p', { class: 'muted', text: 'Loading open times…' }));
  api('GET', '/slots').then(({ slots, timezone }) => {
    if (!slots.length) { put(box, el('p', { text: 'No open times. An admin needs to add availability on the Calendar page.' })); return; }
    const list = el('div', { class: 'slot-list', role: 'radiogroup', 'aria-label': 'Open times' });
    let lastDay = '';
    for (const s of slots.slice(0, 120)) {
      const day = fmtDay(s.start, timezone);
      if (day !== lastDay) { list.append(el('p', { class: 'small muted mt-1', text: day })); lastDay = day; }
      const id = 'slot-' + s.start;
      list.append(el('label', { for: id }, el('input', { type: 'radio', name: 'slot', id, value: String(s.start) }),
        `${new Intl.DateTimeFormat('en-US', { timeZone: timezone, hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }).format(new Date(s.start))}`,
        lead.timezone && lead.timezone !== timezone ? el('span', { class: 'small muted', text: ` (${new Intl.DateTimeFormat('en-US', { timeZone: lead.timezone, hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }).format(new Date(s.start))} for them)` }) : null));
    }
    const name = el('input', { id: 'bk-name', value: lead.owner || '', autocomplete: 'off' });
    const email = el('input', { id: 'bk-email', type: 'email', value: lead.email || '', autocomplete: 'off' });
    const st = el('p', { class: 'form-status', role: 'status' });
    const btn = el('button', { class: 'btn', type: 'button', text: 'Book and send confirmation' });
    btn.addEventListener('click', async () => {
      const pick = list.querySelector('input:checked');
      if (!pick) { status(st, 'Pick a time.', false); return; }
      btn.disabled = true;
      try {
        const r = await api('POST', '/meetings', { leadId: lead.id, startsAt: Number(pick.value), prospectName: name.value, prospectEmail: email.value });
        put(box, el('div', { class: 'ok-box', role: 'status' }, el('h2', { text: 'Meeting booked' }), el('p', { text: r.when }),
          el('p', { text: r.email.sent ? 'The confirmation email with the video link, calendar invite and report link is on its way.' : 'Email is not set up on the server: send this confirmation yourself.' }),
          r.email.sent ? null : el('pre', { class: 'wrap-pre', text: r.confirmationText }),
          el('button', { class: 'btn', type: 'button', text: 'Next lead', onclick: done })));
        announce('Meeting booked.');
      } catch (e) { status(st, e.message, false); btn.disabled = false; }
    });
    put(box, el('h2', { text: 'Book the 15-minute walkthrough' }), list,
      el('div', { class: 'grid-2 mt-1' }, el('div', { class: 'field' }, el('label', { for: 'bk-name', text: 'Prospect name' }), name), el('div', { class: 'field' }, el('label', { for: 'bk-email', text: 'Prospect email' }), email)),
      el('div', { class: 'row mt-2' }, btn), st);
  }).catch((e) => put(box, errorBox(e)));
  return box;
}

// ---------- pipeline ----------
async function viewPipeline(view) {
  let statusFilter = '', q = '', callerFilter = '';
  const callers = isAdmin() ? (await api('GET', '/users')).users.filter((u) => u.role === 'caller' && u.active) : [];
  const callerSel = isAdmin() ? el('select', { id: 'lead-caller', class: 'inline', onchange: (e) => { callerFilter = e.target.value; load(); } },
    el('option', { value: '', text: 'All callers' }), el('option', { value: 'none', text: 'No caller yet' }),
    callers.map((u) => el('option', { value: String(u.id), text: `${u.name}${u.niche ? ' · ' + u.niche : ''}` }))) : null;
  const chips = el('div', { class: 'chips', role: 'group', 'aria-label': 'Filter by status' });
  const table = el('div', { class: 'tbl-wrap' });
  const search = el('input', { type: 'search', id: 'lead-q', class: 'inline grow', placeholder: 'Business, city, owner or phone' });
  const load = async () => {
    const d = await api('GET', `/leads?${new URLSearchParams({ status: statusFilter, q, caller: callerFilter })}`);
    const counts = Object.fromEntries(d.counts.map((c) => [c.status, c.n]));
    const total = d.counts.reduce((s, c) => s + c.n, 0);
    put(chips, ...[['', `All (${total})`], ...CFG.statuses.map((s) => [s, `${s} (${counts[s] || 0})`])].map(([s, label]) =>
      el('button', { class: 'chip', type: 'button', 'aria-pressed': String(statusFilter === s), text: label, onclick: () => { statusFilter = s; load(); } })));
    put(table, d.leads.length ? el('table', { class: 'tbl' }, el('caption', { class: 'sr-only', text: 'Leads' }),
      el('thead', {}, el('tr', {}, ['Business', 'Phone', 'City', 'Industry', 'Status', 'Last call', isAdmin() ? 'Caller' : null, 'Report'].filter(Boolean).map((h) => el('th', { scope: 'col', text: h })))),
      el('tbody', {}, d.leads.map((l) => el('tr', {},
        el('td', {}, el('button', { class: 'linkish', type: 'button', text: l.business, onclick: () => leadDialog(l.id, load) })),
        el('td', { text: l.dnc ? 'DO NOT CALL' : l.phone || '' }), el('td', { text: [l.city, l.state].filter(Boolean).join(', ') }), el('td', { text: l.industry || '' }),
        el('td', { text: l.status }), el('td', { text: l.last_called_at ? fmtTime(l.last_called_at) : '—' }), isAdmin() ? el('td', { text: l.assigned_name || 'No caller yet' }) : null,
        el('td', {}, l.audit_token ? el('a', { href: `/r/${l.audit_token}`, target: '_blank', rel: 'noopener', text: 'Report' }) : '—'))))) : el('p', { class: 'muted', text: 'No leads match.' }));
  };
  search.addEventListener('input', () => { q = search.value; clearTimeout(search._t); search._t = setTimeout(load, 250); });
  const file = el('input', { type: 'file', id: 'csv', accept: '.csv,text/csv', class: 'inline' });
  const ist = el('p', { class: 'form-status', role: 'status', 'aria-live': 'polite' });
  file.addEventListener('change', async () => {
    const f = file.files[0];
    if (!f) return;
    if (f.size > 2_000_000) { status(ist, 'That file is over 2 MB. Split it into smaller files.', false); return; }
    try {
      const r = await api('POST', '/leads/import', { csv: await f.text() });
      status(ist, `Imported ${r.added} lead${r.added === 1 ? '' : 's'}; ${r.assigned} went to the caller who owns that niche. ${r.duplicates} already in the pipeline, ${r.onDncList} on the do-not-call list (kept, never served to callers), ${r.skipped.length} row${r.skipped.length === 1 ? '' : 's'} skipped${r.skipped.length ? ': ' + r.skipped.slice(0, 5).map((s) => `line ${s.line} (${s.reason})`).join('; ') : ''}.`);
      file.value = ''; load();
    } catch (e) { status(ist, e.message, false); }
  });
  const head = isAdmin()
    ? [el('h1', { text: 'Lead pipeline' }),
      el('div', { class: 'panel' }, el('div', { class: 'row' }, el('label', { for: 'csv', text: 'Import leads from CSV' }), file),
        el('p', { class: 'small muted', text: 'Columns: business, owner, phone, website, city, state, industry (email optional). The first row must be the headers. Duplicates by phone number are skipped. Each lead goes to the caller who owns its industry (set niches on the Team page).' }), ist)]
    : [el('h1', { text: 'My leads' }), el('p', { class: 'muted', text: `Only you and the admins can see these.${ME.niche ? ` Your niche: ${ME.niche}.` : ' You do not have a niche yet.'}` })];
  put(view, head,
    el('div', { class: 'row' }, el('label', { for: 'lead-q', class: 'sr-only', text: 'Search leads' }), search, callerSel ? [el('label', { for: 'lead-caller', class: 'sr-only', text: 'Filter by caller' }), callerSel] : null), el('div', { class: 'mt-1' }, chips), table);
  await load();
}

async function leadDialog(id, reload) {
  const d = await api('GET', `/leads/${id}`);
  const l = d.lead;
  const st = el('p', { class: 'form-status', role: 'status' });
  const sel = el('select', { id: 'ld-status', class: 'inline' }, CFG.statuses.filter((s) => isAdmin() || !['Meeting Held', 'Closed Won'].includes(s) || s === l.status).map((s) => el('option', { value: s, selected: s === l.status, text: s })));
  const state = el('input', { id: 'ld-state', class: 'inline', value: l.state || '', maxlength: '2', size: '3' });
  const site = el('input', { id: 'ld-site', class: 'inline grow', value: l.website || '' });
  const email = el('input', { id: 'ld-email', class: 'inline grow', type: 'email', value: l.email || '' });
  const callers = isAdmin() ? (await api('GET', '/users')).users.filter((u) => u.role === 'caller' && (u.active || u.id === l.assigned_to)) : [];
  const owner = isAdmin() ? el('select', { id: 'ld-caller', class: 'inline' }, el('option', { value: '', text: 'No caller' }), callers.map((u) => el('option', { value: String(u.id), selected: u.id === l.assigned_to, text: u.name }))) : null;
  const noteIn = el('textarea', { id: 'ld-note', rows: '2' });
  const priv = el('input', { type: 'checkbox', id: 'ld-priv' });
  const notes = el('div', {}, d.notes.map(noteEl));
  const body = el('div', {},
    el('dl', { class: 'kv' }, el('dt', { text: 'Phone' }), el('dd', { text: d.dnc ? `${l.phone_display} (DO NOT CALL)` : l.phone_display || '' }), el('dt', { text: 'Owner' }), el('dd', { text: l.owner || '—' }),
      el('dt', { text: 'Location' }), el('dd', { text: [l.city, l.state].filter(Boolean).join(', ') }), el('dt', { text: 'Local time' }), el('dd', { text: d.window.reason }),
      el('dt', { text: 'Source' }), el('dd', { text: l.source + (l.consent_at ? ' (asked to be contacted)' : '') }),
      d.audit ? [el('dt', { text: 'Free check' }), el('dd', {}, `${d.audit.score ?? '—'}/100 · `, el('a', { href: d.audit.reportUrl, target: '_blank', rel: 'noopener', text: 'report link' }))] : null),
    el('div', { class: 'grid-2' },
      el('div', { class: 'field' }, el('label', { for: 'ld-status', text: 'Status' }), sel),
      el('div', { class: 'field' }, el('label', { for: 'ld-state', text: 'State (sets the time zone)' }), state),
      el('div', { class: 'field' }, el('label', { for: 'ld-site', text: 'Website' }), site),
      el('div', { class: 'field' }, el('label', { for: 'ld-email', text: 'Email' }), email),
      owner ? el('div', { class: 'field' }, el('label', { for: 'ld-caller', text: 'Caller (normally set by niche)' }), owner) : null),
    el('div', { class: 'row mt-1' }, el('button', { class: 'btn small', type: 'button', text: 'Save', onclick: async () => {
      try { await api('PATCH', `/leads/${id}`, { status: sel.value, state: state.value, website: site.value, email: email.value, ...(owner ? { assignedTo: owner.value ? Number(owner.value) : null } : {}) }); status(st, 'Saved.'); reload && reload(); } catch (e) { status(st, e.message, false); }
    } })), st,
    el('h2', { text: 'Notes' }), el('div', { class: 'field' }, el('label', { for: 'ld-note', text: 'Add a note' }), noteIn), el('label', { class: 'check mt-1' }, priv, el('span', { text: 'Private (only you and admins)' })),
    el('div', { class: 'row mt-1' }, el('button', { class: 'btn small ghost', type: 'button', text: 'Add note', onclick: async () => {
      try { const r = await api('POST', `/leads/${id}/notes`, { body: noteIn.value, private: priv.checked }); noteIn.value = ''; put(notes, ...r.notes.map(noteEl)); } catch (e) { status(st, e.message, false); }
    } })), notes,
    d.calls.length ? [el('h2', { text: 'Call history' }), el('ul', {}, d.calls.map((c) => el('li', { text: `${fmtTime(c.created_at)} · ${c.name || ''} · ${CFG.outcomes[c.outcome]?.label || c.outcome}` })))] : null);
  openDialog(l.business, body);
}

// ---------- calendar ----------
async function viewCalendar(view) {
  const { meetings } = await api('GET', `/meetings?from=${Date.now() - 14 * 86400e3}`);
  const users = isAdmin() ? (await api('GET', '/users')).users : [];
  const list = el('div');
  let lastDay = '';
  if (!meetings.length) list.append(el('p', { class: 'muted', text: 'No meetings booked yet.' }));
  for (const m of meetings) {
    const day = fmtDay(m.starts_at);
    if (day !== lastDay) { list.append(el('h2', { text: day })); lastDay = day; }
    const st = el('p', { class: 'form-status', role: 'status' });
    const row = el('div', { class: 'panel' },
      el('div', { class: 'row' }, el('b', { class: 'grow', text: `${fmtTime(m.starts_at)} · ${m.business}` }), el('span', { class: `pill ${m.status === 'held' ? 'ok' : m.status === 'booked' ? 'maybe' : 'no'}`, text: m.status.replace('_', '-') })),
      el('p', { class: 'small' }, `${m.prospect_name || 'Prospect'} <${m.prospect_email}> · booked by ${m.booked_by_name || (m.booked_by === 0 ? 'the prospect, on the website' : null) || '—'} · `, el('a', { href: m.video_link, target: '_blank', rel: 'noopener noreferrer', text: 'video link' }),
        m.audit_token ? [' · ', el('a', { href: `/r/${m.audit_token}`, target: '_blank', rel: 'noopener', text: 'report' })] : null, m.email_sent ? ' · confirmation sent' : ' · confirmation NOT emailed'));
    if (isAdmin()) {
      const set = (s) => async () => { try { await api('PATCH', `/meetings/${m.id}`, { status: s }); viewCalendar(view); } catch (e) { status(st, e.message, false); } };
      row.append(el('div', { class: 'row' }, el('button', { class: 'btn small ghost', type: 'button', text: 'Held', onclick: set('held') }), el('button', { class: 'btn small ghost', type: 'button', text: 'No-show', onclick: set('no_show') }),
        el('button', { class: 'btn small ghost', type: 'button', text: 'Cancel', onclick: set('canceled') }),
        m.status === 'held' ? el('button', { class: 'btn small', type: 'button', text: 'Record closed deal', onclick: () => openDialog(`Closed deal: ${m.business}`, dealForm(m, users)) }) : null), st);
    }
    list.append(row);
  }
  put(view, el('h1', { text: 'Calendar' }), el('p', { class: 'muted', text: `Walkthroughs are ${CFG.meetings.lengthMin} minutes. Times shown in ${TZ()}.` }), isAdmin() ? await availabilityEditor() : null, list);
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

function dealForm(m, users) {
  const amount = el('input', { id: 'dl-amt', type: 'number', min: '1', step: '0.01', inputmode: 'decimal' });
  const pkg = el('select', { id: 'dl-pkg' }, el('option', { value: '', text: 'Choose' }), CFG.packages.map((p) => el('option', { value: p.id, text: p.name })));
  const auditor = el('select', { id: 'dl-aud' }, el('option', { value: '', text: 'Not assigned yet' }), users.filter((u) => u.active).map((u) => el('option', { value: String(u.id), text: u.name })));
  const st = el('p', { class: 'form-status', role: 'status' });
  return el('form', { onsubmit: async (e) => {
    e.preventDefault();
    try {
      const r = await api('POST', '/deals', { leadId: m.lead_id, meetingId: m.id, amount: Number(amount.value), package: pkg.value, auditorId: auditor.value ? Number(auditor.value) : null });
      status(st, 'Deal recorded. Split: ' + r.split.map((s) => `${s.label} ${money(s.amountCents)}`).join(', ') + '.');
    } catch (err) { status(st, err.message, false); }
  } }, el('div', { class: 'grid-2' },
    el('div', { class: 'field' }, el('label', { for: 'dl-amt', text: 'Deal amount (USD) used for the payout split' }), amount),
    el('div', { class: 'field' }, el('label', { for: 'dl-pkg', text: 'Package' }), pkg),
    el('div', { class: 'field' }, el('label', { for: 'dl-aud', text: 'Auditor (does the fix work)' }), auditor)),
  el('p', { class: 'small muted', text: `The caller share goes to ${m.booked_by_name || 'the person who booked the meeting'}.` }),
  el('div', { class: 'actions start mt-1' }, el('button', { class: 'btn', type: 'submit', text: 'Record deal' })), st);
}

// ---------- leaderboard ----------
async function viewLeaderboard(view, weeksAgo = 0) {
  const s = await api('GET', `/stats?weeksAgo=${weeksAgo}`);
  const pick = el('select', { id: 'lb-week', class: 'inline', onchange: (e) => viewLeaderboard(view, Number(e.target.value)) },
    ['This week', 'Last week', '2 weeks ago', '3 weeks ago', '4 weeks ago'].map((t, i) => el('option', { value: String(i), selected: i === weeksAgo, text: t })));
  const cols = ['Caller', 'Calls', 'Conversations', 'Meetings booked', 'Show rate', 'Close rate', 'Today', 'Streak', ...(isAdmin() ? ['Revenue'] : [])];
  const top = s.top ? el('div', { class: 'top-caller' }, el('p', { class: 'eyebrow', text: weeksAgo ? 'Top caller that week' : 'Top caller this week' }), el('b', { text: s.top.name }),
    el('p', { class: 'm-0', text: `${s.top.meetingsBooked} meetings booked · ${s.top.conversations} conversations · ${s.top.calls} calls` })) : null;
  put(view, el('h1', { text: 'Leaderboard' }), el('div', { class: 'row' }, el('label', { for: 'lb-week', text: 'Week' }), pick), el('div', { class: 'mt-1' }, top),
    isAdmin() ? el('div', { class: 'stats-strip' }, el('div', { class: 'stat' }, el('b', { text: money(s.revenueCents) }), el('span', { text: 'revenue closed in this period' }))) : null,
    el('div', { class: 'tbl-wrap' }, el('table', { class: 'tbl' }, el('caption', { class: 'sr-only', text: 'Caller leaderboard' }),
      el('thead', {}, el('tr', {}, cols.map((c, i) => el('th', { scope: 'col', class: i ? 'num' : null, text: c })))),
      el('tbody', {}, s.rows.map((r) => el('tr', { class: r.userId === ME.id ? 'me' : null },
        el('td', { text: r.name + (r.userId === ME.id ? ' (you)' : '') }), el('td', { class: 'num', text: String(r.calls) }), el('td', { class: 'num', text: String(r.conversations) }),
        el('td', { class: 'num', text: String(r.meetingsBooked) }), el('td', { class: 'num', text: pct(r.showRate) }), el('td', { class: 'num', text: pct(r.closeRate) }),
        el('td', { class: 'num', text: `${r.callsToday}/${r.dailyGoal}${r.callsToday >= r.dailyGoal ? ' ✓' : ''}` }), el('td', { class: 'num', text: r.streak ? `${r.streak} day${r.streak === 1 ? '' : 's'}` : '—' }),
        isAdmin() ? el('td', { class: 'num', text: money(r.revenueCents) }) : null))))),
    el('p', { class: 'small muted mt-1', text: `Conversation = you spoke with someone. Show rate = meetings held ÷ meetings that have happened. Close rate = deals ÷ meetings held. Streak = days in a row at your daily call goal (weekends without calls do not break it). Daily goal: ${CFG.goals.dailyCalls} calls unless an admin set yours.` }));
}

// ---------- compliance ----------
async function viewCompliance(view) {
  const { numbers } = await api('GET', '/dnc');
  const phone = el('input', { id: 'dnc-phone', type: 'tel', class: 'inline' });
  const reason = el('input', { id: 'dnc-reason', class: 'inline grow', maxlength: '200' });
  const st = el('p', { class: 'form-status', role: 'status' });
  const ch = CFG.callingHours;
  const h = (n) => `${n % 12 || 12} ${n < 12 ? 'AM' : 'PM'}`;
  put(view, el('h1', { text: 'Compliance' }),
    el('div', { class: 'panel' }, el('h2', { text: 'Rules for every call' }), el('ul', {},
      el('li', { text: `Call only between ${h(ch.default.start)} and ${h(ch.default.end)} in the lead’s local time (federal rule). Some states are stricter: see below. The caller screen checks this for you.` }),
      el('li', { text: 'Honour every “do not call me” request at once: tap “Do not call”. The number is blocked for everyone.' }),
      el('li', { text: 'Say your name, that you are calling for Gleyde Technologies, and why, at the start of the call.' }),
      el('li', { text: 'Only say things the free check actually found. Never promise rankings, “page one”, or that ChatGPT or Google will recommend them.' }),
      el('li', { text: 'Never say or imply we work for, with, or on behalf of Google, OpenAI or any AI company.' }),
      el('li', { text: 'Call business numbers only, by hand. No robocalls, no prerecorded messages, no auto-dialers, and no texts without written consent.' }),
      el('li', { text: 'If unsure, do not call, and ask Sam or Tristan.' }))),
    el('div', { class: 'panel' }, el('h2', { text: 'Calling hours by state (draft, confirm with counsel)' }), el('table', { class: 'tbl' },
      el('thead', {}, el('tr', {}, el('th', { scope: 'col', text: 'Where' }), el('th', { scope: 'col', text: 'Allowed local time' }))),
      el('tbody', {}, el('tr', {}, el('td', { text: 'All other states (federal)' }), el('td', { text: `${h(ch.default.start)} to ${h(ch.default.end)}` })),
        Object.entries(ch.states).map(([s, r]) => el('tr', {}, el('td', { text: s }), el('td', { text: `${h(r.start)} to ${h(r.end)}${r.sundayStart ? `, Sundays from ${h(r.sundayStart)}` : ''}` })))))),
    el('div', { class: 'panel' }, el('h2', { text: 'Internal do-not-call list' }),
      el('form', { class: 'row', onsubmit: async (e) => { e.preventDefault(); try { await api('POST', '/dnc', { phone: phone.value, reason: reason.value }); viewCompliance(view); } catch (err) { status(st, err.message, false); } } },
        el('label', { for: 'dnc-phone', text: 'Phone' }), phone, el('label', { for: 'dnc-reason', text: 'Reason' }), reason, el('button', { class: 'btn small', type: 'submit', text: 'Add to list' })), st,
      el('p', { class: 'small muted', text: `${numbers.length} number${numbers.length === 1 ? '' : 's'} blocked. Also check the National Do Not Call Registry for consumer numbers before calling them.` }),
      numbers.length ? el('table', { class: 'tbl mt-1' }, el('thead', {}, el('tr', {}, ['Phone', 'Reason', 'Added', 'By', ''].map((t) => el('th', { scope: 'col', text: t })))),
        el('tbody', {}, numbers.map((n) => el('tr', {}, el('td', { text: n.phone }), el('td', { text: n.reason || '' }), el('td', { text: fmtTime(n.created_at) }), el('td', { text: n.added_by || '' }),
          el('td', {}, isAdmin() ? el('button', { class: 'btn small ghost', type: 'button', text: 'Remove', onclick: async () => { if (confirm(`Remove ${n.phone} from the do-not-call list?`)) { await api('DELETE', `/dnc/${n.phone_norm}`); viewCompliance(view); } } }) : null))))) : null));
}

// ---------- admin: payouts ----------
async function viewPayouts(view) {
  const d = await api('GET', '/payouts');
  const totals = {};
  for (const deal of d.deals) for (const p of deal.payouts) { const k = p.user_name || p.label; totals[k] = totals[k] || { owed: 0, paid: 0 }; totals[k][p.paid_at ? 'paid' : 'owed'] += p.amount_cents; }
  put(view, el('h1', { text: 'Payouts' }),
    el('p', { class: 'draft', role: 'note', text: `${d.split.note} Current split: ${d.split.shares.map((s) => `${s.label} ${s.pct}%`).join(', ')}. Change it in src/config.js (PAYOUT_SPLIT). Deals keep the split they were recorded with.` }),
    el('div', { class: 'stats-strip' }, ...Object.entries(totals).map(([k, t]) => el('div', { class: 'stat' }, el('b', { text: money(t.owed) }), el('span', { text: `${k}: owed (${money(t.paid)} paid)` })))),
    d.deals.length ? el('div', {}, d.deals.map((deal) => el('div', { class: 'panel' },
      el('div', { class: 'row' }, el('b', { class: 'grow', text: `${deal.business} · ${money(deal.amount_cents)}${deal.package ? ' · ' + deal.package : ''}` }), el('span', { class: 'small muted', text: fmtTime(deal.closed_at) })),
      el('table', { class: 'tbl mt-1' }, el('thead', {}, el('tr', {}, ['Share', 'Who', '%', 'Amount', 'Paid'].map((t, i) => el('th', { scope: 'col', class: i >= 2 && i < 4 ? 'num' : null, text: t })))),
        el('tbody', {}, deal.payouts.map((p) => el('tr', {}, el('td', { text: p.label }), el('td', { text: p.user_name || (p.role === 'auditor' ? 'not assigned' : '—') }), el('td', { class: 'num', text: `${p.pct}%` }),
          el('td', { class: 'num', text: money(p.amount_cents) }),
          el('td', {}, el('label', { class: 'check' }, el('input', { type: 'checkbox', checked: Boolean(p.paid_at), 'aria-label': `Paid: ${p.label}`, onchange: async (e) => { await api('PATCH', `/payouts/${p.id}`, { paid: e.target.checked }); viewPayouts(view); } }), p.paid_at ? fmtTime(p.paid_at) : 'not paid')))))))))
      : el('p', { class: 'muted', text: 'No closed deals yet. Record one from a held meeting on the Calendar page.' }));
}

// ---------- admin: team ----------
async function viewTeam(view) {
  const [{ users }, niches] = await Promise.all([api('GET', '/users'), api('GET', '/niches')]);
  const list = el('datalist', { id: 'niche-list' }, niches.industries.map((i) => el('option', { value: i })));
  const st = el('p', { class: 'form-status', role: 'status', 'aria-live': 'polite' });
  const f = { niche: el('input', { id: 'u-niche', list: 'niche-list', maxlength: '80' }), name: el('input', { id: 'u-name' }), email: el('input', { id: 'u-email', type: 'email' }), role: el('select', { id: 'u-role' }, el('option', { value: 'caller', text: 'Caller' }), el('option', { value: 'admin', text: 'Admin' })) };
  const patch = (u, body, msg) => async () => { try { const r = await api('PATCH', `/users/${u.id}`, body); status(st, r.temporaryPassword ? `${msg} Temporary password for ${u.name} (shown once, send it privately): ${r.temporaryPassword}` : msg); if (!r.temporaryPassword) viewTeam(view); } catch (e) { status(st, e.message, false); } };
  put(view, el('h1', { text: 'Team' }), st,
    list,
    el('div', { class: 'tbl-wrap' }, el('table', { class: 'tbl' }, el('thead', {}, el('tr', {}, ['Name', 'Email', 'Role', 'Niche', 'Open leads', 'Daily goal', 'Payout share', 'Status', ''].map((t) => el('th', { scope: 'col', text: t })))),
      el('tbody', {}, users.map((u) => {
        const goal = el('input', { type: 'number', class: 'inline', min: '1', max: '500', value: String(u.daily_goal || CFG.goals.dailyCalls), 'aria-label': `Daily goal for ${u.name}` });
        goal.addEventListener('change', patch(u, { dailyGoal: Number(goal.value) }, 'Goal saved.'));
        const share = el('select', { class: 'inline', 'aria-label': `Payout share for ${u.name}` }, [['', '—'], ['sam', 'Sam share'], ['tristan', 'Tristan share']].map(([v, t]) => el('option', { value: v, selected: (u.payout_key || '') === v, text: t })));
        share.addEventListener('change', patch(u, { payoutKey: share.value || null }, 'Payout share saved.'));
        const niche = el('input', { class: 'inline', list: 'niche-list', maxlength: '80', value: u.niche || '', placeholder: 'e.g. Dentist', 'aria-label': `Niche for ${u.name}` });
        niche.addEventListener('change', async () => { try { const r = await api('PATCH', `/users/${u.id}`, { niche: niche.value.trim() || null }); status(st, `Niche saved. ${r.assigned || 0} lead${r.assigned === 1 ? '' : 's'} went to ${u.name}.`); setTimeout(() => viewTeam(view), 1500); } catch (e) { status(st, e.message, false); niche.value = u.niche || ''; } });
        return el('tr', {}, el('td', { text: u.name }), el('td', { text: u.email }), el('td', { text: u.role }), el('td', {}, u.role === 'caller' && u.active ? niche : u.niche || '—'), el('td', { class: 'num', text: u.role === 'caller' ? String(u.open_leads) : '—' }), el('td', {}, goal), el('td', {}, u.role === 'admin' ? share : '—'),
          el('td', { text: u.active ? 'Active' : 'Inactive' }),
          el('td', {}, el('div', { class: 'row' }, el('button', { class: 'btn small ghost', type: 'button', text: 'Reset password', onclick: patch(u, { resetPassword: true }, 'Password reset.') }),
            u.id !== ME.id ? el('button', { class: 'btn small ghost', type: 'button', text: u.active ? 'Deactivate' : 'Activate', onclick: patch(u, { active: !u.active }, 'Saved.') }) : null)));
      })))),
    users.some((u) => !u.active) ? el('p', { class: 'small', text: 'New account requests from the Create account button show as Inactive. Press Activate only for people you know, then give callers a niche.' }) : null,
    el('p', { class: 'small muted', text: 'Each caller owns one niche (an industry, spelled like the Industry column of your lead lists). Their leads are private to them. Changing or clearing a niche hands that caller’s uncalled and callback leads back to the pool.' }),
    el('div', { class: 'panel mt-2' }, el('h2', { text: 'Leads with no caller yet' }),
      niches.unowned.length ? el('ul', { class: 'unowned' }, niches.unowned.map((x) => el('li', {}, el('b', { text: x.industry || '(no industry)' }), ` · ${x.n} lead${x.n === 1 ? '' : 's'}`)))
        : el('p', { class: 'muted', text: 'Every open lead has a caller.' })),
    el('div', { class: 'panel mt-2' }, el('h2', { text: 'Add a team member' }),
      el('form', { onsubmit: async (e) => { e.preventDefault(); try { const r = await api('POST', '/users', { name: f.name.value, email: f.email.value, role: f.role.value, niche: f.role.value === 'caller' ? f.niche.value : '' }); await viewTeam(view); const s2 = $('#view .form-status'); status(s2, `Added. Temporary password (shown once, send it privately): ${r.temporaryPassword}.${r.nicheError ? ' Niche not set: ' + r.nicheError : r.assigned ? ` ${r.assigned} leads went to them.` : ''}`, !r.nicheError); } catch (err) { status(st, err.message, false); } } },
        el('div', { class: 'grid-2' }, el('div', { class: 'field' }, el('label', { for: 'u-name', text: 'Name' }), f.name), el('div', { class: 'field' }, el('label', { for: 'u-email', text: 'Email' }), f.email),
          el('div', { class: 'field' }, el('label', { for: 'u-role', text: 'Role' }), f.role),
          el('div', { class: 'field' }, el('label', { for: 'u-niche', text: 'Niche (callers only)' }), f.niche)),
        el('div', { class: 'actions start mt-1' }, el('button', { class: 'btn', type: 'submit', text: 'Add' })))));
}

// ---------- admin: messages ----------
async function viewMessages(view) {
  const { messages } = await api('GET', '/messages');
  put(view, el('h1', { text: 'Website messages' }), messages.length ? el('div', {}, messages.map((m) => el('div', { class: 'panel' },
    el('div', { class: 'row' }, el('b', { class: 'grow', text: `${m.name}${m.business ? ' · ' + m.business : ''}` }), el('span', { class: 'small muted', text: fmtTime(m.created_at) })),
    el('p', { class: 'small' }, el('a', { href: `mailto:${m.email}`, text: m.email }), m.phone ? ` · ${m.phone}` : '', m.emailed ? ' · emailed to the team inbox' : ' · NOT emailed (check email settings)'),
    el('p', { text: m.message }),
    el('label', { class: 'check' }, el('input', { type: 'checkbox', checked: Boolean(m.handled), onchange: (e) => api('PATCH', `/messages/${m.id}`, { handled: e.target.checked }) }), 'Handled'))))
    : el('p', { class: 'muted', text: 'No messages yet.' }));
}

boot();
