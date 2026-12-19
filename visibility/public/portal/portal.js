// Client login page (gleydemarketing.com/client). Everything is drawn with textContent; the server only ever
// sends this client's own data (src/cc/client-portal.js).
import { progressChart, midMonth } from '/cc/progress-chart.js?v=2026121901';

const $ = (s) => document.querySelector(s);
function el(tag, attrs = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') n.className = v; else if (k === 'text') n.textContent = v; else n.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kids.flat(3)) if (k != null && k !== false) n.append(k.nodeType ? k : document.createTextNode(String(k)));
  return n;
}
const day = (t) => new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
async function call(method, path, body) {
  const r = await fetch(path, { method, headers: body ? { 'content-type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined, credentials: 'same-origin' });
  let j = {};
  try { j = await r.json(); } catch { /* not JSON */ }
  if (!r.ok) { const e = new Error(j.error || 'Something went wrong. Please try again.'); e.status = r.status; throw e; }
  return j;
}
const setStatus = (msg, ok = true) => { const s = $('#signin-status'); s.textContent = msg; s.classList.toggle('error', !ok); };

function showSignin(msg, ok) {
  $('#loading').hidden = true; $('#dash').hidden = true; $('#signout').hidden = true; $('#signin').hidden = false;
  if (msg) setStatus(msg, ok);
}

$('#signin-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const btn = e.target.querySelector('button');
  btn.disabled = true;
  try { const r = await call('POST', '/api/client/link', { email: $('#s-email').value }); setStatus(r.message); } catch (err) { setStatus(err.message, false); }
  btn.disabled = false;
});
$('#signout').addEventListener('click', async () => { try { await call('POST', '/api/client/logout'); } catch { /* signed out anyway */ } showSignin('You are signed out.'); });

function tile(value, label) { return el('div', { class: 'p-tile' }, el('b', { text: value }), el('span', { text: label })); }

function draw(d) {
  const lastAi = d.ai.months[d.ai.months.length - 1];
  const sp = d.speed?.mobile;
  const dash = $('#dash');
  dash.replaceChildren(
    el('section', { class: 'r-cover' }, el('p', { class: 'eyebrow', text: 'Your progress' }), el('h1', { text: d.business }), el('p', { class: 'lead', text: d.place || d.website || '' }),
      el('div', { class: 'p-tiles' },
        tile(d.site.now?.score != null ? `${d.site.now.score}/100` : 'not checked', d.site.before && d.site.before.at !== d.site.now?.at ? `Website score now (${d.site.before.score ?? 'n/a'} when we started)` : 'Website score'),
        tile(lastAi ? `${lastAi.pct}%` : 'not checked', lastAi ? `AI answers naming you (${lastAi.label})` : 'AI answers naming you'),
        tile(sp ? `${sp.performance}/100` : 'not checked', d.speed ? `Speed on phones (${day(d.speed.at)})` : 'Speed on phones'))),
    el('section', { 'aria-labelledby': 'p-prog' }, el('h2', { id: 'p-prog', text: 'Before and after' }),
      el('p', { class: 'section-intro', text: 'Each dot is one website check or one month of AI answers. Higher is better. Hover or tap a dot for its number.' }),
      el('div', { class: 'p-card' }, progressChart({ site: d.site.checks.map((c) => ({ t: c.at, v: c.score })), ai: d.ai.months.map((m) => ({ t: midMonth(m.month), v: m.pct, label: m.label })) }, { ai: 'AI answers naming you' })),
      d.site.now ? el('p', {}, el('a', { href: `/r/${d.site.now.token}`, text: 'See your latest full website check' })) : null),
    el('div', { class: 'p-two' },
      el('section', { 'aria-labelledby': 'p-list' }, el('h2', { id: 'p-list', text: 'Your listings' }),
        el('div', { class: 'p-card' }, el('ul', { class: 'p-list' }, d.listings.map((l) => el('li', {}, el('span', { text: l.name }), el('span', { class: `p-badge ${l.status === 'ok' ? 'ok' : l.status === 'wrong' ? 'wrong' : ''}`, text: l.label })))))),
      el('section', { 'aria-labelledby': 'p-speed' }, el('h2', { id: 'p-speed', text: 'Speed (Google PageSpeed)' }),
        el('div', { class: 'p-card' }, d.speed ? el('table', { class: 'p-tbl' },
          el('thead', {}, el('tr', {}, ['', 'Speed', 'Accessibility', 'SEO'].map((t) => el('th', { scope: 'col', text: t })))),
          el('tbody', {}, [['Phones', d.speed.mobile], ['Computers', d.speed.desktop]].map(([k, s]) => el('tr', {}, el('td', { text: k }),
            s ? [el('td', { text: `${s.performance ?? 'n/a'}` }), el('td', { text: `${s.accessibility ?? 'n/a'}` }), el('td', { text: `${s.seo ?? 'n/a'}` })] : el('td', { colspan: '3', text: 'not checked' })))))
          : el('p', { class: 'm-0 muted', text: 'Not checked yet.' })))),
    el('section', { 'aria-labelledby': 'p-work' }, el('h2', { id: 'p-work', text: 'Our work for you' }),
      el('div', { class: 'p-two' },
        el('div', { class: 'p-card' }, el('h3', { class: 'mt-0', text: 'Done' }), d.tasks.done.length ? el('ul', { class: 'p-list' }, d.tasks.done.map((t) => el('li', {}, el('span', { text: t.title }), el('span', { class: 'muted small', text: day(t.at) })))) : el('p', { class: 'muted', text: 'Nothing here yet.' })),
        el('div', { class: 'p-card' }, el('h3', { class: 'mt-0', text: 'Up next' }), d.tasks.next.length ? el('ul', { class: 'p-list' }, d.tasks.next.map((t) => el('li', { text: t.title }))) : el('p', { class: 'muted', text: 'Nothing here yet.' })))),
    el('section', { 'aria-labelledby': 'p-rep' }, el('h2', { id: 'p-rep', text: 'Monthly reports' }),
      el('div', { class: 'p-card' }, d.reports.length ? el('ul', { class: 'p-list' }, d.reports.map((r) => el('li', {}, el('a', { href: r.url, text: r.label }), el('a', { class: 'small', href: r.pdf, text: 'PDF' }))))
        : el('p', { class: 'm-0 muted', text: 'Your first monthly report will show here after we send it.' }))),
    el('p', { class: 'muted small', text: 'AI answers change from day to day and differ between people. We cannot promise rankings or that any AI tool will name you.' }));
  $('#loading').hidden = true; $('#signin').hidden = true; dash.hidden = false; $('#signout').hidden = false;
}

async function start() {
  const t = new URLSearchParams(location.search).get('t');
  if (t) {
    history.replaceState(null, '', location.pathname);
    try { await call('POST', '/api/client/signin', { token: t }); } catch (err) { showSignin(err.message, false); return; }
  }
  try { draw(await call('GET', '/api/client/me')); } catch (err) { showSignin(err.status === 401 ? '' : err.message, false); }
}
start();
