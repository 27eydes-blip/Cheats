// Command Center > Owner > Clients: the client toolkit (free version). Owners only; the server checks the
// role on every /api/cc/clients route. Everything is rendered with textContent through el().
// Pages: #/clients (the list) and #/clients/<id>/<section>.

import { progressChart, midMonth } from './progress-chart.js?v=2026121901';

let H; // helpers from cc.js: { el, put, api, openDialog, closeDialog, status, errorBox, fmtTime }
const SECTIONS = [['overview', 'Overview'], ['ai', 'AI answers'], ['website', 'Website'], ['listings', 'Listings'], ['reviews', 'Reviews'], ['tasks', 'Tasks'], ['content', 'Content'], ['report', 'Report'], ['settings', 'Settings']];
const monthName = (m) => { const [y, mo] = m.split('-').map(Number); return new Date(Date.UTC(y, mo - 1, 15)).toLocaleString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' }); };
const prevMonth = (m) => { const [y, mo] = m.split('-').map(Number); return mo === 1 ? `${y - 1}-12` : `${y}-${String(mo - 1).padStart(2, '0')}`; };
const day = (t) => (t ? new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : 'never');

export async function viewClients(view, helpers) {
  H = helpers;
  const [, id, section] = location.hash.match(/^#\/clients(?:\/(\d+))?(?:\/(\w+))?/) || [];
  if (id) return viewClient(view, Number(id), SECTIONS.some((s) => s[0] === section) ? section : 'overview');
  return viewList(view);
}

// ---------- the list ----------
async function viewList(view) {
  const { el, put, api } = H;
  const d = await api('GET', '/clients');
  const active = d.clients.filter((c) => c.active), paused = d.clients.filter((c) => !c.active);
  const table = (rows) => el('div', { class: 'tbl-wrap' }, el('table', { class: 'tbl clients-tbl' },
    el('thead', {}, el('tr', {}, ['Client', 'Where', `AI answers (${monthName(d.month)})`, 'Website score', `${monthName(prevMonth(d.month))} report`, ''].map((t) => el('th', { scope: 'col', text: t })))),
    el('tbody', {}, rows.map((c) => el('tr', {},
      el('td', {}, el('a', { href: `#/clients/${c.id}`, text: c.business })),
      el('td', { text: [c.niche, [c.city, c.state].filter(Boolean).join(', ')].filter(Boolean).join(' · ') || 'not set' }),
      el('td', { text: c.ai ? `${c.ai.pct}% named (${c.ai.answered} of ${c.expected} pasted)` : `none pasted yet (0 of ${c.expected})` }),
      el('td', { text: c.siteScore == null ? 'not checked' : `${c.siteScore}/100 (${day(c.siteCheckedAt)})` }),
      el('td', { text: c.lastMonthReportSent ? `sent ${day(c.lastMonthReportSent)}` : 'not sent' }),
      el('td', {}, el('a', { class: 'btn small ghost', href: `#/clients/${c.id}`, text: 'Open' })))))));
  put(view, el('div', { class: 'row' }, el('h1', { class: 'grow m-0', text: 'Clients' }), el('button', { class: 'btn', type: 'button', id: 'add-client', text: 'Add client', onclick: () => clientDialog(null, (id) => { location.hash = `#/clients/${id}`; }) })),
    el('p', { class: 'small muted', text: 'Paying clients and their monthly work: AI answers, website checks, listings, review requests and the monthly report. Only Sam and Tristan see this. Everything here is free to run.' }),
    !d.emailConfigured ? el('p', { class: 'form-status error', text: 'Email is not set up on the server, so review requests and reports cannot be emailed yet.' }) : null,
    (d.signed || []).map((x) => el('div', { class: 'panel mt-1 signed-client' }, el('p', { class: 'm-0' }, el('b', { text: `${x.business} paid the setup fee.` }), ' Send the welcome email with the onboarding form, then add them here. What we know from their lead is filled in for you to check.'),
      el('div', { class: 'row mt-1' }, el('button', { class: 'btn small', type: 'button', text: `Add ${x.business}`, onclick: () => clientDialog(null, (id) => { location.hash = `#/clients/${id}`; }, x) })))),
    active.length ? table(active) : el('div', { class: 'panel mt-1' }, el('p', { class: 'm-0', text: 'No clients yet. Press Add client when a business signs up. If they ran the free check before, it becomes their "before" score automatically.' })),
    paused.length ? [el('h2', { text: `Paused (${paused.length})` }), table(paused)] : null);
}

// ---------- add / edit ----------
function field(id, label, input, hint) {
  const { el } = H;
  input.id = id;
  return el('div', { class: 'field' }, el('label', { for: id, text: label }), input, hint ? el('p', { class: 'small muted m-0', text: hint }) : null);
}
// c: a client to edit, or null to add one; pre: what the site already knows about a new one (its lead)
function clientDialog(c, done, pre = null) {
  const { el, api, openDialog, closeDialog, status } = H;
  const v = (k) => ((c || pre) && (c || pre)[k] != null ? String((c || pre)[k]) : '');
  const inp = (k, attrs = {}) => el('input', { value: v(k), ...attrs });
  const f = {
    business: inp('business', { required: true, maxlength: '120', autocomplete: 'off' }), website: inp('website', { placeholder: 'acmeplumbing.com', autocomplete: 'off' }),
    city: inp('city', { maxlength: '80' }), state: inp('state', { maxlength: '2', placeholder: 'MI' }), niche: inp('niche', { maxlength: '80', placeholder: 'plumber' }),
    address: inp('address', { maxlength: '200' }), phone: inp('phone', { maxlength: '40' }), hours: inp('hours', { maxlength: '300', placeholder: 'Mon-Fri 8am-5pm' }),
    contactName: inp('contactName', { maxlength: '100' }), contactEmail: inp('contactEmail', { type: 'email', maxlength: '200' }),
    reviewUrl: inp('reviewUrl', { placeholder: 'https://g.page/r/.../review' }),
    competitors: el('textarea', { rows: '3' }),
  };
  f.competitors.value = (c?.competitors || []).join('\n');
  const st = el('p', { class: 'form-status', role: 'status' });
  openDialog(c ? 'Edit client' : 'Add client', el('form', { class: 'client-form', novalidate: true, onsubmit: async (e) => {
    e.preventDefault();
    const body = Object.fromEntries(Object.entries(f).map(([k, x]) => [k, x.value]));
    body.competitors = f.competitors.value.split('\n');
    try {
      const r = c ? await api('PATCH', `/clients/${c.id}`, body) : await api('POST', '/clients', body);
      closeDialog();
      done(c ? c.id : r.id, r);
    } catch (err) { status(st, err.message, false); }
  } },
  el('div', { class: 'form-grid' },
    field('c-business', 'Business name', f.business), field('c-website', 'Website', f.website),
    field('c-city', 'City', f.city), field('c-state', 'State (2 letters)', f.state), field('c-niche', 'Niche', f.niche, 'Used in the AI questions, like "plumber" or "dentist".'),
    field('c-address', 'Street address', f.address), field('c-phone', 'Phone', f.phone), field('c-hours', 'Hours', f.hours),
    field('c-contactName', 'Client contact name', f.contactName), field('c-contactEmail', 'Client contact email', f.contactEmail, 'Monthly reports go here. Review emails show it as the reply address.'),
    field('c-reviewUrl', 'Google review link', f.reviewUrl, 'In their Google Business Profile: "Ask for reviews" gives this link.'),
    field('c-competitors', 'Competitors (one per line, up to 5)', f.competitors, 'We count how often AI answers name them too.')),
  el('div', { class: 'actions start mt-2' }, el('button', { class: 'btn', type: 'submit', text: c ? 'Save' : 'Add client' })), st));
  f.business.focus();
}

// ---------- one client ----------
async function viewClient(view, id, section, month) {
  const { el, put, api } = H;
  const q = month ? `?month=${month}` : '';
  const d = await api('GET', `/clients/${id}${q}`);
  const c = d.client;
  const body = el('div', { class: 'client-body' });
  const nav = el('div', { class: 'chips client-tabs', role: 'group', 'aria-label': 'Client sections' }, SECTIONS.map(([k, label]) =>
    el('a', { class: 'chip', href: `#/clients/${id}/${k}`, 'aria-current': k === section ? 'page' : null, text: label })));
  put(view, el('p', { class: 'm-0' }, el('a', { href: '#/clients', class: 'small', text: '‹ All clients' })),
    el('h1', { class: 'm-0 client-title', text: c.business }),
    el('p', { class: 'muted', text: [c.niche, [c.city, c.state].filter(Boolean).join(', '), c.website].filter(Boolean).join(' · ') + (c.active ? '' : ' · paused') }),
    nav, body);
  const reload = (m) => viewClient(view, id, section, m ?? (month || undefined));
  const fn = { overview, ai: aiSection, website, listings, reviews, tasks: tasksSection, content: contentSection, report, settings }[section];
  await fn(body, d, reload);
}

function stat(value, label) { return H.el('div', { class: 'stat' }, H.el('b', { text: String(value) }), H.el('span', { text: label })); }

function overview(box, d) {
  const { el, put } = H;
  const c = d.client, now = d.months.find((m) => m.month === d.thisMonth), last = d.months.find((m) => m.month === prevMonth(d.thisMonth));
  const expected = c.questions.length * c.apps.length;
  const latest = d.audits[0], before = d.audits.find((a) => a.token === c.baselineToken);
  const listed = Object.values(c.listings).filter((l) => l.status).length;
  const lastReport = d.reports.find((r) => r.month === prevMonth(d.thisMonth));
  const todo = [
    [now && now.answered >= expected, `Paste this month's AI answers (${now ? now.answered : 0} of ${expected} done)`, 'ai'],
    [latest && latest.created_at >= Date.now() - 31 * 86400e3, 'Run a website check this month', 'website'],
    [listed >= Object.keys(d.listingSites).length - 1, `Check the listings by hand (${listed} of ${Object.keys(d.listingSites).length - 1} done)`, 'listings'],
    [Boolean(lastReport?.sent_at), `Send the ${monthName(prevMonth(d.thisMonth))} report`, 'report'],
  ];
  put(box,
    el('div', { class: 'stats-strip' },
      stat(now ? `${now.pct}%` : 'not checked', `AI answers naming them (${monthName(d.thisMonth)})`),
      stat(last ? `${last.pct}%` : 'not checked', `Last month`),
      stat(latest ? `${latest.score ?? 'none'}/100` : 'not checked', 'Website score now'),
      stat(before ? `${before.score ?? 'none'}/100` : 'none', 'Website score before'),
      stat(`${d.reviews.asked}`, `Review requests sent (${d.reviews.total} customers)`)),
    el('div', { class: 'panel' }, el('h2', { class: 'mt-0', text: 'This month' }),
      el('ul', { class: 'plain-list todo' }, todo.map(([done, text, k]) => el('li', { class: 'row' }, el('span', { class: `pill ${done ? 'ok' : 'maybe'}`, text: done ? 'Done' : 'To do' }), el('a', { class: 'grow', href: `#/clients/${c.id}/${k}`, text }))))),
    el('div', { class: 'panel' }, el('h2', { class: 'mt-0', text: 'Before and after' }),
      progressChart({ site: [...d.audits].reverse().map((a) => ({ t: a.created_at, v: a.score })), ai: [...d.months].reverse().map((m) => ({ t: midMonth(m.month), v: m.pct, label: monthName(m.month) })) })),
    d.speed[0] ? el('div', { class: 'panel' }, el('h2', { class: 'mt-0', text: 'Speed (Google PageSpeed)' }), speedSummary(d.speed[0])) : null,
    d.tasks.some((t) => !t.doneAt) ? el('div', { class: 'panel' }, el('h2', { class: 'mt-0', text: 'Next tasks' }),
      el('ul', { class: 'plain-list' }, d.tasks.filter((t) => !t.doneAt).slice(0, 5).map((t) => el('li', { text: t.title }))), el('a', { class: 'small', href: `#/clients/${c.id}/tasks`, text: 'All tasks' })) : null,
    d.google ? el('div', { class: 'panel' }, el('h2', { class: 'mt-0', text: 'Google (from the last website check)' }),
      el('p', { text: d.google.listing?.found || 'Not checked.' }), el('p', { class: 'm-0', text: d.google.reviews?.found || '' })) : null,
    c.notes ? el('div', { class: 'panel' }, el('h2', { class: 'mt-0', text: 'Notes' }), el('p', { class: 'pre-line m-0', text: c.notes })) : null);
}

// ---------- AI answers (paste mode) ----------
let aiApp = null;
function aiSection(box, d, reload) {
  const { el, put, api, status } = H;
  const c = d.client;
  if (!c.apps.includes(aiApp)) aiApp = c.apps[0];
  const months = [...new Set([d.thisMonth, prevMonth(d.thisMonth), ...d.months.map((m) => m.month)])].sort().reverse();
  const pick = el('select', { class: 'inline', 'aria-label': 'Month', onchange: () => reload(pick.value) }, months.map((m) => el('option', { value: m, selected: m === d.month, text: monthName(m) })));
  const app = d.apps[aiApp];
  const mine = d.answers.filter((a) => a.app === aiApp);
  const scoreNow = d.months.find((m) => m.month === d.month);
  const result = (a) => (a ? el('span', { class: `pill ${a.named ? 'ok' : 'no'}`, text: a.named ? 'Named' : 'Not named' }) : el('span', { class: 'pill maybe', text: 'Not pasted' }));
  const item = (q, qi) => {
    const a = mine.find((x) => x.qi === qi);
    const ta = el('textarea', { rows: '4', 'aria-label': `${app.name} answer to: ${q}`, placeholder: `Paste ${app.name}'s whole answer here` });
    ta.value = a?.answer || '';
    const st = el('p', { class: 'form-status', role: 'status' });
    const res = el('span', {}, result(a), a?.rivals?.length ? el('span', { class: 'small muted', text: ` · also named: ${a.rivals.join(', ')}` }) : null);
    const save = async () => {
      try {
        const r = await api('PUT', `/clients/${c.id}/answers`, { month: d.month, app: aiApp, qi, answer: ta.value });
        H.put(res, r.removed ? result(null) : result({ named: r.named }), r.rivals?.length ? el('span', { class: 'small muted', text: ` · also named: ${r.rivals.join(', ')}` }) : null);
        status(st, r.removed ? 'Removed.' : 'Saved.');
      } catch (e) { status(st, e.message, false); }
    };
    return el('li', { class: 'ai-q' },
      el('div', { class: 'row' }, el('b', { class: 'grow', text: `${qi + 1}. ${q}` }), res),
      el('div', { class: 'row mt-05' },
        el('button', { class: 'btn small ghost', type: 'button', text: 'Copy question', onclick: async (e) => { try { await navigator.clipboard.writeText(q); e.target.textContent = 'Copied'; } catch { e.target.textContent = 'Copy failed'; } } }),
        app.ask ? el('a', { class: 'btn small ghost', href: app.ask + encodeURIComponent(q), target: '_blank', rel: 'noopener noreferrer', text: `Ask ${app.name}` }) : el('span', { class: 'small muted', text: `Open ${app.name}, paste the question, then paste the answer below.` })),
      ta, el('div', { class: 'row' }, el('button', { class: 'btn small', type: 'button', text: 'Save answer', onclick: save }), st));
  };
  put(box,
    el('div', { class: 'row' }, el('label', { class: 'small', text: 'Month ' }, pick),
      el('span', { class: 'grow small muted', text: scoreNow ? `${monthName(d.month)}: named in ${scoreNow.named} of ${scoreNow.answered} answers (${scoreNow.pct}%).` : `${monthName(d.month)}: nothing pasted yet.` })),
    el('div', { class: 'chips mt-1', role: 'group', 'aria-label': 'AI app' }, c.apps.map((k) => {
      const n = d.answers.filter((a) => a.app === k).length;
      return el('button', { class: 'chip', type: 'button', 'aria-pressed': String(k === aiApp), text: `${d.apps[k].name} (${n}/${c.questions.length})`, onclick: () => { aiApp = k; aiSection(box, d, reload); } });
    })),
    el('p', { class: 'small muted', text: `How it works: for each question, press Ask ${app.name} (it opens in a new tab, signed out is fine), copy the whole answer, paste it here and press Save. We check whether the answer names ${c.business} or its website, and which competitors it names. About 15 minutes per client a month.` }),
    aiApp === 'gemini' ? geminiAuto(c, d, mine, reload) : null,
    el('ol', { class: 'plain-list ai-list' }, c.questions.map(item)),
    d.months.length ? [el('h2', { text: 'Month by month' }), el('div', { class: 'tbl-wrap' }, el('table', { class: 'tbl' },
      el('thead', {}, el('tr', {}, ['Month', 'Named', ...c.apps.map((k) => d.apps[k].name)].map((t) => el('th', { scope: 'col', text: t })))),
      el('tbody', {}, d.months.map((m) => el('tr', {}, el('td', { text: monthName(m.month) }), el('td', { text: `${m.pct}% (${m.named} of ${m.answered})` }),
        c.apps.map((k) => el('td', { text: m.byApp[k] ? `${m.byApp[k].named} of ${m.byApp[k].answered}` : 'not checked' })))))))] : null);
}

// Gemini through Google's free tier: ask every question not answered yet this month, one at a time
function geminiAuto(c, d, mine, reload) {
  const { el, api, status } = H;
  const g = d.gemini;
  if (!g.configured) return el('p', { class: 'small muted', text: 'Automatic Gemini answers are off: the server has no Gemini key yet (Google AI Studio, free tier). Paste answers by hand meanwhile.' });
  if (d.month !== d.thisMonth) return null;
  const left = c.questions.map((q, qi) => qi).filter((qi) => !mine.some((a) => a.qi === qi));
  const st = el('p', { class: 'form-status', role: 'status', 'aria-live': 'polite' });
  let stop = false;
  const go = el('button', { class: 'btn', type: 'button', disabled: !left.length, text: left.length ? `Ask Gemini automatically (${left.length} not done)` : 'All questions answered this month', onclick: H.askFirst({ title: `Ask Gemini ${left.length} question${left.length === 1 ? '' : 's'}?`, text: `About 7 seconds each. It uses ${left.length} of today's ${g.perDay} free Gemini questions (${g.usedToday} used so far) and saves each answer here.`, yes: 'Ask Gemini' }, async () => {
    go.disabled = true; stopBtn.hidden = false;
    let done = 0;
    for (const qi of left) {
      if (stop) break;
      status(st, `Asking Gemini question ${done + 1} of ${left.length}…`);
      try {
        const r = await api('POST', `/clients/${c.id}/gemini`, { qi });
        done++;
        status(st, `${done} of ${left.length} done. Last: ${r.named ? 'named' : 'not named'}. Free questions used today: ${r.usedToday} of ${r.perDay}.`);
      } catch (e) { status(st, `${done} done. Stopped: ${e.message}`, false); break; }
      // Google's free tier allows only a few questions a minute
      if (done < left.length && !stop) await new Promise((res) => setTimeout(res, 7000));
    }
    stopBtn.hidden = true;
    setTimeout(() => reload(), 800);
  }) });
  const stopBtn = el('button', { class: 'btn ghost', type: 'button', text: 'Stop', hidden: true, onclick: () => { stop = true; status(st, 'Stopping after this question…'); } });
  return el('div', { class: 'panel' }, el('h2', { class: 'mt-0', text: 'Gemini, automatically (free)' }),
    el('p', { class: 'small muted', text: `Asks Gemini each question through Google's free tier (with Google Search turned on) and saves the answer here, scored like a pasted one. About 7 seconds a question. ${g.usedToday} of today's ${g.perDay} free questions used. Answers can differ a little from the Gemini app.` }),
    el('div', { class: 'row' }, go, stopBtn), st);
}

// ---------- website ----------
function website(box, d, reload) {
  const { el, put, api, status } = H;
  const c = d.client, st = el('p', { class: 'form-status', role: 'status', 'aria-live': 'polite' });
  const run = el('button', { class: 'btn', type: 'button', text: 'Run website check now', disabled: !c.website, onclick: H.askFirst({ title: 'Run a website check?', text: `This checks ${c.website} now (about a minute) and saves the new score to ${c.business}'s history.`, yes: 'Run the check' }, async () => {
    run.disabled = true; status(st, 'Checking the website. This takes about a minute…');
    try { const r = await api('POST', `/clients/${c.id}/audit`); status(st, `Done: ${r.score ?? 'no'} score.`); setTimeout(() => reload(), 600); } catch (e) { status(st, e.message, false); run.disabled = false; }
  }) });
  const sst = el('p', { class: 'form-status', role: 'status', 'aria-live': 'polite' });
  const speedBtn = el('button', { class: 'btn ghost', type: 'button', text: 'Run speed and mobile check', disabled: !c.website || !d.speedConfigured, onclick: H.askFirst({ title: 'Run a speed and mobile check?', text: `Google PageSpeed checks ${c.website} now (up to a minute) and the result is saved to ${c.business}'s history.`, yes: 'Run the check' }, async () => {
    speedBtn.disabled = true; status(sst, 'Asking Google PageSpeed about phones and computers. This takes up to a minute…');
    try { const r = await api('POST', `/clients/${c.id}/speed`); status(sst, `Done: phones ${r.mobile.performance ?? 'not checked'}, computers ${r.desktop.performance ?? 'not checked'}.`); setTimeout(() => reload(), 600); } catch (e) { status(sst, e.message, false); speedBtn.disabled = false; }
  }) });
  const sp = d.speed[0];
  const speedPanel = el('div', { class: 'panel mt-1' }, el('h2', { class: 'mt-0', text: 'Speed and mobile (Google PageSpeed, free)' }),
    el('p', { class: 'small muted', text: 'Google loads the homepage like a phone on a slow connection and like a computer, and scores it out of 100.' }),
    !d.speedConfigured ? el('p', { class: 'form-status error', text: 'Google PageSpeed is not set up on the server (PAGESPEED_API_KEY).' }) : null,
    el('div', { class: 'row' }, speedBtn), sst,
    sp ? [speedSummary(sp), speedFixes(sp)] : el('p', { class: 'muted m-0', text: 'No speed check yet.' }),
    d.speed.length > 1 ? el('div', { class: 'tbl-wrap mt-1' }, el('table', { class: 'tbl' }, el('thead', {}, el('tr', {}, ['Date', 'Phones', 'Computers', ''].map((t) => el('th', { scope: 'col', text: t })))),
      el('tbody', {}, d.speed.map((r) => el('tr', {}, el('td', { text: day(r.createdAt) }), el('td', { text: r.mobile.error ? 'not checked' : `${r.mobile.performance}/100` }), el('td', { text: r.desktop.error ? 'not checked' : `${r.desktop.performance}/100` }), el('td', { class: 'small muted', text: r.auto ? 'automatic' : '' })))))) : null);
  put(box, el('p', { class: 'small muted', text: 'The same check as the free check on the website. The first check (or the free check they ran before signing up) is their "before" score. Each check uses one of the free daily Google lookups.' }),
    c.website ? null : el('p', { class: 'form-status error', text: 'Add the website in Settings first.' }),
    el('div', { class: 'row' }, run), st,
    d.audits.length ? el('div', { class: 'tbl-wrap mt-1' }, el('table', { class: 'tbl' },
      el('thead', {}, el('tr', {}, ['Date', 'Score', '', 'Report'].map((t) => el('th', { scope: 'col', text: t })))),
      el('tbody', {}, d.audits.map((a) => el('tr', {}, el('td', { text: day(a.created_at) }), el('td', { text: a.score == null ? 'not scored' : `${a.score}/100` }),
        el('td', {}, a.token === c.baselineToken ? el('span', { class: 'pill maybe', text: 'Before' }) : null),
        el('td', {}, el('a', { href: `/r/${a.token}`, target: '_blank', rel: 'noopener', text: 'Open report' }))))))) : el('p', { class: 'muted', text: 'No checks yet.' }),
    speedPanel);
}

const sc = (v) => (typeof v === 'number' ? `${v}` : 'n/a');
function speedSummary(sp) {
  const { el } = H;
  const tile = (label, r) => el('div', { class: 'stat' }, el('b', { text: r.error ? 'n/a' : `${r.performance}/100` }),
    el('span', { text: r.error ? `${label}: ${r.error}` : `${label} speed · accessibility ${sc(r.accessibility)} · SEO basics ${sc(r.seo)}${r.lcpMs ? ` · main content after ${(r.lcpMs / 1000).toFixed(1)} s` : ''}${r.viewport === false ? ' · NOT set up for phones' : ''}` }));
  return el('div', {}, el('div', { class: 'stats-strip' }, tile('Phones', sp.mobile), tile('Computers', sp.desktop)),
    el('p', { class: 'small muted m-0', text: `Checked ${day(sp.createdAt)}${sp.mobile.field ? `. Real Chrome visitors on phones: ${sp.mobile.field.toLowerCase()}` : ''}.` }));
}
function speedFixes(sp) {
  const { el } = H;
  const fixes = sp.mobile.fixes || [];
  if (!fixes.length) return null;
  return el('div', { class: 'mt-1' }, el('h3', { class: 'm-0', text: 'Biggest speed fixes on phones' }),
    el('ul', {}, fixes.map((f) => el('li', { text: `${f.title} (saves about ${(f.savingsMs / 1000).toFixed(1)} s)` }))));
}

// ---------- listings ----------
const LISTING = [['', 'Not checked'], ['ok', 'Correct'], ['wrong', 'Wrong details'], ['missing', 'Not listed']];
function listings(box, d) {
  const { el, put, api, status } = H;
  const c = d.client;
  const facts = [['Name', c.business], ['Address', c.address], ['Phone', c.phone], ['Hours', c.hours], ['Website', c.website]];
  const g = d.google;
  const FIELD = { name: 'Name', address: 'Address', phone: 'Phone', hours: 'Hours' };
  const PILL = { match: ['ok', 'Matches'], mismatch: ['no', 'Wrong'], notfound: ['maybe', 'Not found'], unset: ['maybe', 'Not compared'] };
  const result = (auto) => {
    if (!auto) return null;
    return el('ul', { class: 'plain-list listing-fields mt-05' }, Object.entries(FIELD).map(([k, label]) => {
      const f = auto.fields[k] || { status: 'unset' };
      const [cls, txt] = PILL[f.status];
      return el('li', {}, el('span', { class: `pill ${cls}`, text: txt }), el('b', { text: ` ${label}` }), f.note ? el('span', { class: 'small', text: `: ${f.note}` }) : f.found ? el('span', { class: 'small muted', text: `: ${f.found}` }) : null);
    }));
  };
  const card = (k) => {
    const site = d.listingSites[k], cur = c.listings[k] || {};
    const sel = el('select', { class: 'inline', 'aria-label': `${site.name} status` }, LISTING.map(([v, t]) => el('option', { value: v, selected: (cur.status || '') === v, text: t })));
    const link = el('input', { class: 'grow', type: 'url', placeholder: `Paste the link to their ${site.name} listing`, value: cur.url || '', 'aria-label': `${site.name} listing link` });
    const text = el('textarea', { rows: '5', 'aria-label': `${site.name} listing text`, placeholder: 'Only if the link cannot be read: open the listing, select all its text, copy and paste it here.' });
    const textBox = el('details', { class: 'mt-05' }, el('summary', { class: 'small', text: 'Paste the listing text instead' }), text);
    const note = el('input', { class: 'inline', placeholder: 'What is wrong (if anything)', value: cur.note || '', 'aria-label': `${site.name} note` });
    const st = el('p', { class: 'form-status', role: 'status', 'aria-live': 'polite' });
    const out = el('div', {}, result(cur.auto));
    const q = [c.business, c.city, c.state].filter(Boolean).join(' ');
    const check = el('button', { class: 'btn small', type: 'button', text: 'Check listing', onclick: H.askFirst({ title: `Check the ${site.name} listing?`, text: `We read the listing and save what we find as its ${site.name} status.`, yes: 'Check listing' }, async () => {
      check.disabled = true; status(st, `Reading the ${site.name} listing…`);
      try {
        const r = await api('POST', `/clients/${c.id}/listings/${k}/check`, { url: link.value, text: text.value });
        H.put(out, result({ fields: r.fields }));
        sel.value = r.listing.status || ''; note.value = r.listing.note || '';
        status(st, r.result === 'ok' ? 'Everything we could compare matches.' : r.result === 'wrong' ? 'Some details are wrong. Fix them on the listing, then check again.' : 'Some details were not found. Check those by eye.', r.result !== 'wrong');
      } catch (e) { status(st, e.message, false); if (/paste it into/i.test(e.message)) textBox.open = true; }
      check.disabled = false;
    }) });
    return el('div', { class: 'panel' },
      el('div', { class: 'row' }, el('h3', { class: 'grow m-0', text: site.name }), el('a', { class: 'small', href: site.search + encodeURIComponent(q), target: '_blank', rel: 'noopener noreferrer', text: 'Search for it' })),
      el('div', { class: 'row mt-05' }, link, check), textBox, st, out,
      el('div', { class: 'row mt-05 small' }, el('span', { text: 'Status ' }), sel, note,
        el('button', { class: 'btn small ghost', type: 'button', text: 'Save', onclick: async () => {
          try { await api('PUT', `/clients/${c.id}/listings/${k}`, { status: sel.value, url: link.value, note: note.value }); status(st, 'Saved.'); } catch (e) { status(st, e.message, false); }
        } }),
        cur.checkedAt ? el('span', { class: 'muted', text: `${cur.auto ? 'checked' : 'saved'} ${day(cur.checkedAt)}${cur.by ? `, ${cur.by}` : ''}` }) : null));
  };
  put(box,
    el('div', { class: 'panel' }, el('h2', { class: 'mt-0', text: 'Their correct details' }), el('p', { class: 'small muted', text: 'Every listing should match these exactly. Change them in Settings.' }),
      el('dl', { class: 'kv' }, facts.flatMap(([k, v]) => [el('dt', { text: k }), el('dd', { text: v || 'not set' })]))),
    el('div', { class: 'panel' }, el('h2', { class: 'mt-0', text: 'Google (automatic)' }),
      g ? [el('p', { text: g.listing?.found || 'Not checked.' }), el('p', { class: 'small muted m-0', text: `From the website check on ${day(g.checkedAt)}. Run a new check on the Website tab to refresh it.` })]
        : el('p', { class: 'm-0', text: 'Not checked yet. Run a website check: it reads their Google listing too.' })),
    el('h2', { text: 'Bing, Apple, Facebook and Yelp' }),
    el('p', { class: 'small muted', text: 'Paste each listing link and press Check listing: we read the listing and compare its name, address, phone and hours with the details above. Some sites (often Yelp and Facebook) block automatic readers; then paste the listing text instead. Fix wrong listings by claiming them on each site (free).' }),
    Object.keys(d.listingSites).filter((k) => k !== 'google').map(card));
}

// ---------- reviews ----------
function reviews(box, d, reload) {
  const { el, put, api, status, openDialog, closeDialog } = H;
  const c = d.client, r = d.reviews;
  const waiting = d.customers.filter((x) => !x.requested_at && !x.unsubscribed_at).length;
  const st = el('p', { class: 'form-status', role: 'status', 'aria-live': 'polite' });
  const ta = el('textarea', { id: 'cust-list', rows: '6', placeholder: 'Jane Smith, jane@example.com\nbob@example.com' });
  const consent = el('input', { type: 'checkbox', id: 'cust-consent' });
  const send = el('button', { class: 'btn', type: 'button', text: `Send review requests (${waiting} waiting)`, disabled: !waiting || !c.reviewUrl || !d.emailConfigured, onclick: () => {
    const n = Math.min(waiting, r.batchMax, Math.max(0, r.perDay - r.sentToday));
    openDialog('Send review requests?', el('div', {},
      el('p', { text: `This emails ${n} of ${c.business}'s customers once, asking for a Google review. Each email links to ${c.reviewUrl} and has an unsubscribe link. Customers who already got one are skipped.` }),
      el('p', { class: 'small muted', text: 'Google\u2019s rules: ask every customer the same way (not only happy ones) and never offer anything for a review.' }),
      el('div', { class: 'actions start' }, el('button', { class: 'btn', type: 'button', text: `Send ${n} emails`, onclick: async (e) => {
        e.target.disabled = true;
        try { const res = await api('POST', `/clients/${c.id}/review-requests`); closeDialog(); status(st, `Sent ${res.sent}${res.failed ? `, ${res.failed} failed` : ''}. ${res.left} still waiting.`); setTimeout(() => reload(), 1200); } catch (err) { closeDialog(); status(st, err.message, false); }
      } }), el('button', { class: 'btn ghost', type: 'button', text: 'Cancel', onclick: closeDialog }))));
  } });
  put(box,
    el('div', { class: 'stats-strip' }, stat(r.total, 'Customers'), stat(r.asked, 'Asked for a review'), stat(r.askedSince, 'Asked this month'), stat(r.unsubscribed, 'Unsubscribed'), stat(`${r.sentToday}/${r.perDay}`, 'Review emails sent today (all clients)')),
    !c.reviewUrl ? el('p', { class: 'form-status error', text: 'Add their Google review link in Settings before sending.' }) : null,
    !d.emailConfigured ? el('p', { class: 'form-status error', text: 'Email is not set up on the server, so nothing can be sent yet.' }) : null,
    el('div', { class: 'row' }, send), st,
    el('div', { class: 'panel mt-1' }, el('h2', { class: 'mt-0', text: 'Add customers' }),
      el('p', { class: 'small muted', text: 'Ask the client for a list of recent customers. One per line: a name and email, or just the email. Duplicates are skipped.' }),
      el('div', { class: 'field' }, el('label', { for: 'cust-list', text: 'Customers' }), ta),
      el('label', { class: 'check mt-1' }, consent, ` These are ${c.business}'s own customers, and they gave the business their email.`),
      el('div', { class: 'actions start mt-1' }, el('button', { class: 'btn ghost', type: 'button', text: 'Add customers', onclick: async () => {
        try { const res = await api('POST', `/clients/${c.id}/customers`, { text: ta.value, consent: consent.checked }); status(st, `Added ${res.added}.${res.duplicates ? ` ${res.duplicates} were already on the list.` : ''}${res.skipped.length ? ` Skipped (no valid email): ${res.skipped.join('; ')}` : ''}`); if (res.added) setTimeout(() => reload(), 1200); } catch (e) { status(st, e.message, false); }
      } }))),
    d.customers.length ? el('div', { class: 'tbl-wrap' }, el('table', { class: 'tbl' }, el('thead', {}, el('tr', {}, ['Name', 'Email', 'Added', 'Asked', ''].map((t) => el('th', { scope: 'col', text: t })))),
      el('tbody', {}, d.customers.map((x) => el('tr', {}, el('td', { text: x.name || '' }), el('td', { text: x.email }), el('td', { text: day(x.added_at) }),
        el('td', { text: x.unsubscribed_at ? `unsubscribed ${day(x.unsubscribed_at)}` : x.requested_at ? day(x.requested_at) : 'not yet' }),
        el('td', {}, el('button', { class: 'linkish small', type: 'button', text: 'Remove', onclick: H.askFirst({ title: 'Remove this customer?', text: `${x.name ? `${x.name}, ` : ''}${x.email} comes off ${c.business}'s list.`, yes: 'Remove', danger: true }, async () => { try { await api('DELETE', `/clients/${c.id}/customers/${x.id}`); reload(); } catch (e) { status(st, e.message, false); } }) }))))))) : null);
}

// ---------- tasks ----------
function tasksSection(box, d, reload) {
  const { el, put, api, status } = H;
  const c = d.client, st = el('p', { class: 'form-status', role: 'status', 'aria-live': 'polite' });
  let tasks = d.tasks;
  const list = el('div');
  const call = async (method, path, body) => { try { const r = await api(method, `/clients/${c.id}${path}`, body); tasks = r.tasks; draw(); return r; } catch (e) { status(st, e.message, false); return null; } };
  const item = (t) => {
    const box2 = el('input', { type: 'checkbox', checked: Boolean(t.doneAt), 'aria-label': `Done: ${t.title}`, onchange: H.askTick((on) => ({ title: on ? 'Mark this task done?' : 'Put this task back to do?', text: t.title, yes: on ? 'Mark done' : 'Not done' }), () => call('PATCH', `/tasks/${t.id}`, { done: box2.checked })) });
    const show = el('input', { type: 'checkbox', checked: t.showClient, onchange: H.askTick((on) => ({ title: on ? 'Show this task to the client?' : 'Hide this task from the client?', text: [t.title, on ? 'It shows on their monthly report and in their client login.' : 'It comes off their monthly report and client login.'], yes: on ? 'Show it' : 'Hide it' }), () => call('PATCH', `/tasks/${t.id}`, { showClient: show.checked })) });
    return el('li', { class: 'task row' }, box2,
      el('span', { class: `grow${t.doneAt ? ' muted' : ''}` }, el('span', { text: t.title }), t.doneAt ? el('span', { class: 'small muted', text: ` · done ${day(t.doneAt)}` }) : null),
      el('label', { class: 'check small' }, show, ' Client sees it'),
      el('button', { class: 'linkish small', type: 'button', text: 'Delete', onclick: H.askFirst({ title: 'Delete this task?', text: t.title, yes: 'Delete task', danger: true }, () => call('DELETE', `/tasks/${t.id}`)) }));
  };
  const draw = () => {
    const open = tasks.filter((t) => !t.doneAt), done = tasks.filter((t) => t.doneAt);
    put(list,
      el('h2', { text: `To do (${open.length})` }), open.length ? el('ul', { class: 'plain-list tasks' }, open.map(item)) : el('p', { class: 'muted', text: 'Nothing to do. Add the next task above.' }),
      done.length ? [el('h2', { text: `Done (${done.length})` }), el('ul', { class: 'plain-list tasks' }, done.map(item))] : null);
  };
  const title = el('input', { id: 'task-new', class: 'grow', maxlength: '200', placeholder: 'Claim their Bing Places listing' });
  const add = async (e) => { e.preventDefault(); if (!title.value.trim()) return; if (await call('POST', '/tasks', { title: title.value })) { title.value = ''; status(st, 'Added.'); } };
  put(box,
    el('p', { class: 'small muted', text: 'What we have done for them and what is next. Ticked "Client sees it" tasks show on the monthly report (done that month, and up next) and in their client login. Tick a task when it is done.' }),
    el('form', { class: 'row', onsubmit: add }, el('label', { for: 'task-new', class: 'sr-only', text: 'New task' }), title, el('button', { class: 'btn', type: 'submit', text: 'Add task' })),
    el('div', { class: 'row mt-05' }, el('button', { class: 'btn small ghost', type: 'button', text: 'Add the starting tasks', onclick: H.askFirst({ title: 'Add the starting tasks?', text: `Adds our usual first tasks to ${c.business}'s list.`, yes: 'Add them' }, async () => { const r = await call('POST', '/tasks', { starter: true }); if (r) status(st, r.added ? `Added ${r.added} starting tasks.` : 'The starting tasks are already on the list.'); }) })),
    st, list);
  draw();
}

// ---------- content helpers ----------
function contentSection(box, d) {
  const { el, put, api, status } = H;
  const c = d.client, st = el('p', { class: 'form-status', role: 'status', 'aria-live': 'polite' });
  let content = d.content;
  const out = el('div');
  const copyBtn = (label, get) => el('button', { class: 'btn small ghost', type: 'button', text: label, onclick: async (e) => { try { await navigator.clipboard.writeText(get()); e.target.textContent = 'Copied'; setTimeout(() => { e.target.textContent = label; }, 1500); } catch { e.target.textContent = 'Copy failed'; } } });
  const code = (text) => el('pre', { class: 'code-box' }, el('code', { text }));
  const rows = el('ol', { class: 'plain-list faq-edit' });
  const drawRows = () => put(rows, content.faqs.map((f, i) => {
    const q = el('input', { value: f.q, maxlength: '300', 'aria-label': `Question ${i + 1}` });
    const a = el('textarea', { rows: '3', maxlength: '1500', 'aria-label': `Answer ${i + 1}` });
    a.value = f.a;
    return el('li', { class: 'faq-row' }, el('div', { class: 'row' }, el('b', { text: `${i + 1}.` }), q,
      el('button', { class: 'linkish small', type: 'button', text: 'Remove', onclick: (e) => e.target.closest('li').remove() })), a);
  }));
  const read = () => [...rows.querySelectorAll('li')].map((li) => ({ q: li.querySelector('input').value, a: li.querySelector('textarea').value }));
  const save = async (faqs) => {
    try { const r = await api('PUT', `/clients/${c.id}/content`, { faqs }); content = r.content; drawRows(); drawOut(); status(st, faqs.length ? 'Saved. The code below is updated.' : 'Back to the starting drafts.'); } catch (e) { status(st, e.message, false); }
  };
  const drawOut = () => {
    const sch = content.schema;
    const gaps = content.faqs.filter((f) => /\[[^\]]*\]/.test(f.q + f.a)).length;
    put(out,
      el('div', { class: 'panel' }, el('h2', { class: 'mt-0', text: 'Business schema code' }),
        el('p', { class: 'small muted', text: `Paste into the <head> of every page of ${c.website || 'their site'} (or the site builder's "custom code" box). It tells Google and AI apps their name, address, phone, hours and listings. Listing links come from the Listings tab.` }),
        sch.missing.length ? el('p', { class: 'form-status error', text: `Missing from Settings: ${sch.missing.join(', ')}. Add them and come back.` }) : null,
        el('div', { class: 'row' }, copyBtn('Copy business code', () => sch.business)), code(sch.business)),
      el('div', { class: 'panel' }, el('h2', { class: 'mt-0', text: 'FAQ section for the page' }),
        gaps ? el('p', { class: 'form-status error', text: `${gaps} answer${gaps === 1 ? ' still has' : 's still have'} a [gap] to fill in above. Those are left out of the FAQ code until filled.` }) : null,
        el('p', { class: 'small muted', text: 'Put this on their FAQ or home page (it shows the questions), or copy the plain text into the site builder.' }),
        el('div', { class: 'row' }, copyBtn('Copy FAQ HTML', () => content.faqHtml), copyBtn('Copy plain text', () => content.faqText)), code(content.faqHtml)),
      el('div', { class: 'panel' }, el('h2', { class: 'mt-0', text: 'FAQ schema code' }),
        el('p', { class: 'small muted', text: 'Paste into the <head> of the same page that shows the FAQ. Google only accepts it when the page shows the same questions and answers.' }),
        sch.faq ? [el('div', { class: 'row' }, copyBtn('Copy FAQ code', () => sch.faq)), code(sch.faq)] : el('p', { class: 'muted m-0', text: 'Fill in the [gaps] in at least one answer first.' })));
  };
  put(box,
    el('p', { class: 'small muted', text: 'Ready-to-copy text and code for their own website, made only from their details. Anything we do not know is a [gap] for you to fill in: never publish a guess.' }),
    el('div', { class: 'panel' }, el('h2', { class: 'mt-0', text: `FAQ questions and answers${content.saved ? '' : ' (starting drafts)'}` }), rows,
      el('div', { class: 'row mt-1' },
        el('button', { class: 'btn small ghost', type: 'button', text: 'Add a question', onclick: () => { content = { ...content, faqs: [...read(), { q: '', a: '' }] }; drawRows(); } }),
        el('button', { class: 'btn', type: 'button', text: 'Save and update the code', onclick: () => save(read().filter((f) => f.q.trim() && f.a.trim())) }),
        content.saved ? el('button', { class: 'linkish small', type: 'button', text: 'Start over from the drafts', onclick: H.askFirst({ title: 'Start over from the drafts?', text: 'Your saved questions and answers are replaced by the starting drafts. This cannot be undone.', yes: 'Start over', danger: true }, () => save([])) }) : null), st),
    out);
  drawRows();
  drawOut();
}

// ---------- report ----------
function report(box, d, reload) {
  const { el, put, api, status, openDialog, closeDialog } = H;
  const c = d.client, st = el('p', { class: 'form-status', role: 'status', 'aria-live': 'polite' });
  const months = [prevMonth(d.thisMonth), d.thisMonth];
  const pick = el('select', { class: 'inline', 'aria-label': 'Report month' }, months.map((m) => el('option', { value: m, text: monthName(m) })));
  const open = async (pdf) => {
    try { const r = await api('POST', `/clients/${c.id}/report`, { month: pick.value }); window.open(pdf ? r.pdf : r.url, '_blank', 'noopener'); setTimeout(() => reload(), 400); } catch (e) { status(st, e.message, false); }
  };
  const email = () => openDialog('Email the report?', el('div', {},
    el('p', { text: `This emails the ${monthName(pick.value)} report link to ${c.contactEmail}. Open it first and check it looks right.` }),
    el('div', { class: 'actions start' }, el('button', { class: 'btn', type: 'button', text: 'Send it', onclick: async (e) => {
      e.target.disabled = true;
      try { const r = await api('POST', `/clients/${c.id}/report`, { month: pick.value, send: true }); closeDialog(); status(st, `Sent to ${r.sentTo}.`); setTimeout(() => reload(), 1200); } catch (err) { closeDialog(); status(st, err.message, false); }
    } }), el('button', { class: 'btn ghost', type: 'button', text: 'Cancel', onclick: closeDialog }))));
  // The client's own numbers for the picked month (CLIENT_NUMBERS in config.js): typed in by hand from their
  // Google Business Profile or from the client, and shown first in the report. Empty boxes are left out.
  const nums = d.numbers || { fields: [], values: {} };
  const numSt = el('p', { class: 'form-status', role: 'status', 'aria-live': 'polite' });
  const numRows = el('div', { class: 'num-rows' });
  const inputs = {};
  const drawNums = () => {
    const have = nums.values[pick.value] || {}, before = nums.values[prevMonth(pick.value)] || {};
    put(numRows, nums.fields.map((f) => {
      inputs[f.id] = el('input', { type: 'text', inputmode: 'numeric', class: 'inline num-in', id: `num-${f.id}`, value: have[f.id] != null ? String(have[f.id]) : '', 'aria-describedby': `num-${f.id}-hint` });
      return el('div', { class: 'num-row' }, el('label', { for: `num-${f.id}`, text: f.label }), inputs[f.id],
        el('span', { class: 'small muted', id: `num-${f.id}-hint`, text: `${f.where}.${before[f.id] != null ? ` ${monthName(prevMonth(pick.value))}: ${before[f.id].toLocaleString('en-US')}.` : ''}` }));
    }));
  };
  const saveNums = async (ev) => {
    ev.preventDefault();
    try {
      const r = await api('PUT', `/clients/${c.id}/numbers`, { month: pick.value, values: Object.fromEntries(nums.fields.map((f) => [f.id, inputs[f.id].value.trim()])) });
      nums.values[r.month] = r.values;
      drawNums();
      status(numSt, `Saved for ${monthName(r.month)}. They show at the top of that month's report.`);
    } catch (e) { status(numSt, e.message, false); }
  };
  pick.addEventListener('change', () => { drawNums(); numSt.textContent = ''; });
  drawNums();
  const numbersPanel = nums.fields.length ? el('form', { class: 'panel', id: 'client-numbers', onsubmit: saveNums },
    el('h2', { text: 'Their own numbers' }),
    el('p', { class: 'small muted', text: 'What the business itself counted in the month picked below. Copy them from the client\u2019s Google Business Profile, or ask the client. They open the report, because calls and customers are what an owner cares about. Leave a box empty when you do not have the number: nothing is ever estimated.' }),
    numRows, el('div', { class: 'row mt-1' }, el('button', { class: 'btn', type: 'submit', text: 'Save numbers' })), numSt) : null;
  put(box, el('p', { class: 'small muted', text: 'A branded page and PDF with their own numbers, their AI answer score, website score (now and before), listings and review requests. Send last month\u2019s report early in each month. Nothing here is guessed: anything we did not check says "not checked".' }),
    el('div', { class: 'row' }, el('label', { class: 'small', text: 'Month ' }, pick),
      el('button', { class: 'btn ghost', type: 'button', text: 'Open report', onclick: () => open(false) }),
      el('button', { class: 'btn ghost', type: 'button', text: 'Download PDF', onclick: () => open(true) }),
      el('button', { class: 'btn', type: 'button', text: 'Email to client', disabled: !c.contactEmail || !d.emailConfigured, onclick: email })),
    !c.contactEmail ? el('p', { class: 'form-status error', text: 'Add the client\u2019s email in Settings to send reports.' }) : null, st,
    numbersPanel,
    d.reports.length ? el('div', { class: 'tbl-wrap mt-1' }, el('table', { class: 'tbl' }, el('thead', {}, el('tr', {}, ['Month', 'Sent', 'Link'].map((t) => el('th', { scope: 'col', text: t })))),
      el('tbody', {}, d.reports.map((r) => el('tr', {}, el('td', { text: monthName(r.month) }), el('td', { text: r.sent_at ? `${day(r.sent_at)} to ${r.sent_to}` : 'not sent' }),
        el('td', {}, el('a', { href: `/cr/${r.token}`, target: '_blank', rel: 'noopener', text: 'Open' }))))))) : null);
}

// ---------- client login ----------
function loginPanel(c, d, st) {
  const { el, api, status } = H;
  const p = d.portal;
  const on = el('input', { type: 'checkbox', checked: p.on, onchange: H.askTick((yes) => ({ title: yes ? 'Turn client login on?' : 'Turn client login off?', text: yes ? `${c.business} can then sign in at ${location.origin}${p.path} with an emailed link.` : `${c.business} is signed out and can't sign in until you turn it back on.`, yes: yes ? 'Turn on' : 'Turn off', danger: !yes }), async () => { try { await api('PATCH', `/clients/${c.id}/portal`, { on: on.checked }); status(st, on.checked ? 'Client login turned on.' : 'Client login turned off. They are signed out.'); } catch (e) { status(st, e.message, false); on.checked = !on.checked; } }) });
  return el('div', { class: 'panel' }, el('h2', { class: 'mt-0', text: 'Client login' }),
    el('p', { class: 'small muted', text: `${c.business} can sign in at ${location.origin}${p.path} with ${c.contactEmail || 'their email (add it in Details)'} to see their scores, the before-and-after chart, speed, listings, the tasks marked "Client sees it" and the reports you have emailed them. No password: we email them a one-time link. They never see notes, pasted answers, customers or money.` }),
    el('label', { class: 'check' }, on, ' Client login is on'),
    el('p', { class: 'small muted', text: p.lastSignIn ? `Last signed in ${day(p.lastSignIn)}.` : 'Not signed in yet.' }),
    el('button', { class: 'btn ghost', type: 'button', text: 'Email them a sign-in link', disabled: !c.contactEmail || !d.emailConfigured, onclick: H.askFirst({ title: 'Email a sign-in link?', text: `We email ${c.contactEmail} a link that signs them in. It works for ${p.linkMinutes} minutes.`, yes: 'Send it' }, async (btn) => {
      const e = { target: btn };
      e.target.disabled = true;
      try { const r = await api('POST', `/clients/${c.id}/portal/link`); status(st, `Sign-in link sent to ${r.sentTo}. It works for ${p.linkMinutes} minutes; after that they can ask for a new one at ${location.origin}${p.path}.`); } catch (err) { status(st, err.message, false); }
      e.target.disabled = false;
    }) }));
}

// ---------- settings ----------
function settings(box, d, reload) {
  const { el, put, api, status, openDialog, closeDialog } = H;
  const c = d.client, st = el('p', { class: 'form-status', role: 'status', 'aria-live': 'polite' });
  const qs = el('textarea', { id: 'c-questions', rows: '10' });
  qs.value = c.questions.join('\n');
  const apps = Object.entries(d.apps).map(([k, a]) => el('label', { class: 'check' }, el('input', { type: 'checkbox', value: k, checked: c.apps.includes(k) }), ` ${a.name}`));
  const notes = el('textarea', { id: 'c-notes', rows: '4' });
  notes.value = c.notes || '';
  const save = (body, msg) => async () => { try { await api('PATCH', `/clients/${c.id}`, body()); status(st, msg); } catch (e) { status(st, e.message, false); } };
  put(box, st,
    el('div', { class: 'panel' }, el('h2', { class: 'mt-0', text: 'Details' }),
      el('dl', { class: 'kv' }, [['Website', c.website], ['City', [c.city, c.state].filter(Boolean).join(', ')], ['Niche', c.niche], ['Address', c.address], ['Phone', c.phone], ['Hours', c.hours],
        ['Contact', [c.contactName, c.contactEmail].filter(Boolean).join(', ')], ['Google review link', c.reviewUrl], ['Competitors', c.competitors.join(', ')]].flatMap(([k, v]) => [el('dt', { text: k }), el('dd', { text: v || 'not set' })])),
      el('button', { class: 'btn ghost', type: 'button', text: 'Edit details', onclick: () => clientDialog(c, () => reload()) })),
    el('div', { class: 'panel' }, el('h2', { class: 'mt-0', text: 'AI questions' }),
      el('p', { class: 'small muted', text: `One per line, up to 25. Ask what their customers would really ask. Changing a question starts its count fresh from the next answer you paste.` }),
      el('div', { class: 'field' }, el('label', { for: 'c-questions', text: 'Questions' }), qs),
      el('fieldset', { class: 'mt-1 plain' }, el('legend', { text: 'AI apps to check' }), el('div', { class: 'row' }, apps)),
      el('div', { class: 'actions start mt-1' }, el('button', { class: 'btn', type: 'button', text: 'Save questions', onclick: save(() => ({ questions: qs.value.split('\n'), apps: apps.map((l) => l.firstChild).filter((i) => i.checked).map((i) => i.value) }), 'Questions saved.') }))),
    loginPanel(c, d, st),
    el('div', { class: 'panel' }, el('h2', { class: 'mt-0', text: 'Notes (only owners see these)' }), el('div', { class: 'field' }, el('label', { for: 'c-notes', class: 'sr-only', text: 'Notes' }), notes),
      el('div', { class: 'actions start mt-1' }, el('button', { class: 'btn ghost', type: 'button', text: 'Save notes', onclick: save(() => ({ notes: notes.value }), 'Notes saved.') }))),
    el('div', { class: 'panel' }, el('h2', { class: 'mt-0', text: c.active ? 'Pause or delete' : 'Paused' }),
      el('div', { class: 'row' }, el('button', { class: 'btn ghost', type: 'button', text: c.active ? 'Pause client' : 'Make active again', onclick: H.askFirst(c.active ? { title: `Pause ${c.business}?`, text: 'Everything is kept. You can make them active again any time.', yes: 'Pause client' } : { title: `Make ${c.business} active again?`, yes: 'Make active' }, async () => { try { await api('PATCH', `/clients/${c.id}`, { active: !c.active }); reload(); } catch (e) { status(st, e.message, false); } }) }),
        el('button', { class: 'btn danger', type: 'button', text: 'Delete…', onclick: () => {
          const conf = el('input', { id: 'del-conf', autocomplete: 'off' });
          const dst = el('p', { class: 'form-status', role: 'status' });
          openDialog('Delete client?', el('div', {}, el('p', { text: `This deletes ${c.business} and all its answers, customers and report links for good. Their website check reports stay. Pausing keeps everything.` }),
            field('del-conf', `Type ${c.business} to confirm`, conf),
            el('div', { class: 'actions start mt-1' }, el('button', { class: 'btn danger', type: 'button', text: 'Delete for good', onclick: async () => { try { await api('DELETE', `/clients/${c.id}`, { confirm: conf.value }); closeDialog(); location.hash = '#/clients'; } catch (e) { status(dst, e.message, false); } } })), dst));
        } }))));
}
