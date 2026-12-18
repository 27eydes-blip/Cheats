// Command Center > Owner > Clients: the client toolkit (free version). Owners only; the server checks the
// role on every /api/cc/clients route. Everything is rendered with textContent through el().
// Pages: #/clients (the list) and #/clients/<id>/<section>.

let H; // helpers from cc.js: { el, put, api, openDialog, closeDialog, status, errorBox, fmtTime }
const SECTIONS = [['overview', 'Overview'], ['ai', 'AI answers'], ['website', 'Website'], ['listings', 'Listings'], ['reviews', 'Reviews'], ['report', 'Report'], ['settings', 'Settings']];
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
    active.length ? table(active) : el('div', { class: 'panel mt-1' }, el('p', { class: 'm-0', text: 'No clients yet. Press Add client when a business signs up. If they ran the free check before, it becomes their "before" score automatically.' })),
    paused.length ? [el('h2', { text: `Paused (${paused.length})` }), table(paused)] : null);
}

// ---------- add / edit ----------
function field(id, label, input, hint) {
  const { el } = H;
  input.id = id;
  return el('div', { class: 'field' }, el('label', { for: id, text: label }), input, hint ? el('p', { class: 'small muted m-0', text: hint }) : null);
}
function clientDialog(c, done) {
  const { el, api, openDialog, closeDialog, status } = H;
  const v = (k) => (c && c[k] != null ? String(c[k]) : '');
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
  const fn = { overview, ai: aiSection, website, listings, reviews, report, settings }[section];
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
    el('ol', { class: 'plain-list ai-list' }, c.questions.map(item)),
    d.months.length ? [el('h2', { text: 'Month by month' }), el('div', { class: 'tbl-wrap' }, el('table', { class: 'tbl' },
      el('thead', {}, el('tr', {}, ['Month', 'Named', ...c.apps.map((k) => d.apps[k].name)].map((t) => el('th', { scope: 'col', text: t })))),
      el('tbody', {}, d.months.map((m) => el('tr', {}, el('td', { text: monthName(m.month) }), el('td', { text: `${m.pct}% (${m.named} of ${m.answered})` }),
        c.apps.map((k) => el('td', { text: m.byApp[k] ? `${m.byApp[k].named} of ${m.byApp[k].answered}` : 'not checked' })))))))] : null);
}

// ---------- website ----------
function website(box, d, reload) {
  const { el, put, api, status } = H;
  const c = d.client, st = el('p', { class: 'form-status', role: 'status', 'aria-live': 'polite' });
  const run = el('button', { class: 'btn', type: 'button', text: 'Run website check now', disabled: !c.website, onclick: async () => {
    run.disabled = true; status(st, 'Checking the website. This takes about a minute…');
    try { const r = await api('POST', `/clients/${c.id}/audit`); status(st, `Done: ${r.score ?? 'no'} score.`); setTimeout(() => reload(), 600); } catch (e) { status(st, e.message, false); run.disabled = false; }
  } });
  put(box, el('p', { class: 'small muted', text: 'The same check as the free check on the website. The first check (or the free check they ran before signing up) is their "before" score. Each check uses one of the free daily Google lookups.' }),
    c.website ? null : el('p', { class: 'form-status error', text: 'Add the website in Settings first.' }),
    el('div', { class: 'row' }, run), st,
    d.audits.length ? el('div', { class: 'tbl-wrap mt-1' }, el('table', { class: 'tbl' },
      el('thead', {}, el('tr', {}, ['Date', 'Score', '', 'Report'].map((t) => el('th', { scope: 'col', text: t })))),
      el('tbody', {}, d.audits.map((a) => el('tr', {}, el('td', { text: day(a.created_at) }), el('td', { text: a.score == null ? 'not scored' : `${a.score}/100` }),
        el('td', {}, a.token === c.baselineToken ? el('span', { class: 'pill maybe', text: 'Before' }) : null),
        el('td', {}, el('a', { href: `/r/${a.token}`, target: '_blank', rel: 'noopener', text: 'Open report' }))))))) : el('p', { class: 'muted', text: 'No checks yet.' }));
}

// ---------- listings ----------
const LISTING = [['', 'Not checked'], ['ok', 'Correct'], ['wrong', 'Wrong details'], ['missing', 'Not listed']];
function listings(box, d) {
  const { el, put, api, status } = H;
  const c = d.client;
  const facts = [['Name', c.business], ['Address', c.address], ['Phone', c.phone], ['Hours', c.hours], ['Website', c.website]];
  const g = d.google;
  const row = (k) => {
    const site = d.listingSites[k], cur = c.listings[k] || {};
    const sel = el('select', { class: 'inline', 'aria-label': `${site.name} status` }, LISTING.map(([v, t]) => el('option', { value: v, selected: (cur.status || '') === v, text: t })));
    const link = el('input', { class: 'inline', placeholder: 'Listing link', value: cur.url || '', 'aria-label': `${site.name} listing link` });
    const note = el('input', { class: 'inline', placeholder: 'What is wrong (if anything)', value: cur.note || '', 'aria-label': `${site.name} note` });
    const st = el('span', { class: 'form-status small', role: 'status' });
    const q = [c.business, c.city, c.state].filter(Boolean).join(' ');
    return el('tr', {}, el('td', {}, el('b', { text: site.name }), el('br'), el('a', { class: 'small', href: site.search + encodeURIComponent(q), target: '_blank', rel: 'noopener noreferrer', text: 'Search for it' })),
      el('td', {}, sel), el('td', {}, link), el('td', {}, note),
      el('td', {}, el('button', { class: 'btn small', type: 'button', text: 'Save', onclick: async () => {
        try { await api('PUT', `/clients/${c.id}/listings/${k}`, { status: sel.value, url: link.value, note: note.value }); status(st, 'Saved.'); } catch (e) { status(st, e.message, false); }
      } }), st, cur.checkedAt ? el('div', { class: 'small muted', text: `${day(cur.checkedAt)}${cur.by ? `, ${cur.by}` : ''}` }) : null));
  };
  put(box,
    el('div', { class: 'panel' }, el('h2', { class: 'mt-0', text: 'Their correct details' }), el('p', { class: 'small muted', text: 'Every listing should match these exactly. Change them in Settings.' }),
      el('dl', { class: 'kv' }, facts.flatMap(([k, v]) => [el('dt', { text: k }), el('dd', { text: v || 'not set' })]))),
    el('div', { class: 'panel' }, el('h2', { class: 'mt-0', text: 'Google (automatic)' }),
      g ? [el('p', { text: g.listing?.found || 'Not checked.' }), el('p', { class: 'small muted m-0', text: `From the website check on ${day(g.checkedAt)}. Run a new check on the Website tab to refresh it.` })]
        : el('p', { class: 'm-0', text: 'Not checked yet. Run a website check: it reads their Google listing too.' })),
    el('h2', { text: 'Other directories (check by hand)' }),
    el('p', { class: 'small muted', text: 'Press Search for it, find their listing, compare it with the details above, then pick a status and Save. Fix wrong listings by claiming them on each site (free).' }),
    el('div', { class: 'tbl-wrap' }, el('table', { class: 'tbl' }, el('thead', {}, el('tr', {}, ['Directory', 'Status', 'Link', 'Note', ''].map((t) => el('th', { scope: 'col', text: t })))),
      el('tbody', {}, Object.keys(d.listingSites).filter((k) => k !== 'google').map(row)))));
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
        el('td', {}, el('button', { class: 'linkish small', type: 'button', text: 'Remove', onclick: async () => { try { await api('DELETE', `/clients/${c.id}/customers/${x.id}`); reload(); } catch (e) { status(st, e.message, false); } } }))))))) : null);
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
  put(box, el('p', { class: 'small muted', text: 'A branded page and PDF with their AI answer score, website score (now and before), listings and review requests. Send last month\u2019s report early in each month. Nothing here is guessed: anything we did not check says "not checked".' }),
    el('div', { class: 'row' }, el('label', { class: 'small', text: 'Month ' }, pick),
      el('button', { class: 'btn ghost', type: 'button', text: 'Open report', onclick: () => open(false) }),
      el('button', { class: 'btn ghost', type: 'button', text: 'Download PDF', onclick: () => open(true) }),
      el('button', { class: 'btn', type: 'button', text: 'Email to client', disabled: !c.contactEmail || !d.emailConfigured, onclick: email })),
    !c.contactEmail ? el('p', { class: 'form-status error', text: 'Add the client\u2019s email in Settings to send reports.' }) : null, st,
    d.reports.length ? el('div', { class: 'tbl-wrap mt-1' }, el('table', { class: 'tbl' }, el('thead', {}, el('tr', {}, ['Month', 'Sent', 'Link'].map((t) => el('th', { scope: 'col', text: t })))),
      el('tbody', {}, d.reports.map((r) => el('tr', {}, el('td', { text: monthName(r.month) }), el('td', { text: r.sent_at ? `${day(r.sent_at)} to ${r.sent_to}` : 'not sent' }),
        el('td', {}, el('a', { href: `/cr/${r.token}`, target: '_blank', rel: 'noopener', text: 'Open' }))))))) : null);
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
    el('div', { class: 'panel' }, el('h2', { class: 'mt-0', text: 'Notes (only owners see these)' }), el('div', { class: 'field' }, el('label', { for: 'c-notes', class: 'sr-only', text: 'Notes' }), notes),
      el('div', { class: 'actions start mt-1' }, el('button', { class: 'btn ghost', type: 'button', text: 'Save notes', onclick: save(() => ({ notes: notes.value }), 'Notes saved.') }))),
    el('div', { class: 'panel' }, el('h2', { class: 'mt-0', text: c.active ? 'Pause or delete' : 'Paused' }),
      el('div', { class: 'row' }, el('button', { class: 'btn ghost', type: 'button', text: c.active ? 'Pause client' : 'Make active again', onclick: async () => { try { await api('PATCH', `/clients/${c.id}`, { active: !c.active }); reload(); } catch (e) { status(st, e.message, false); } } }),
        el('button', { class: 'btn danger', type: 'button', text: 'Delete…', onclick: () => {
          const conf = el('input', { id: 'del-conf', autocomplete: 'off' });
          const dst = el('p', { class: 'form-status', role: 'status' });
          openDialog('Delete client?', el('div', {}, el('p', { text: `This deletes ${c.business} and all its answers, customers and report links for good. Their website check reports stay. Pausing keeps everything.` }),
            field('del-conf', `Type ${c.business} to confirm`, conf),
            el('div', { class: 'actions start mt-1' }, el('button', { class: 'btn danger', type: 'button', text: 'Delete for good', onclick: async () => { try { await api('DELETE', `/clients/${c.id}`, { confirm: conf.value }); closeDialog(); location.hash = '#/clients'; } catch (e) { status(dst, e.message, false); } } })), dst));
        } }))));
}
