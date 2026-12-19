// Command Center > Owner > Taxes (also at gleydemarketing.com/tax). Owners only; the server checks the role
// on every /api/cc/tax route. Planning help for the owners and their CPA, not tax advice; nothing is filed
// from here. Everything is rendered with textContent through el().

let H; // helpers from cc.js: { el, put, api, status, money, shortDay, todayInput, downloadCsv, card }
let YEAR = null;

const pillFor = { missing: 'no', block: 'no', soon: 'maybe', '1099': 'maybe', ok: 'ok' };
const pillText = { missing: 'W-9 missing', block: 'W-9 needed', soon: 'Ask for W-9', '1099': '1099 due', ok: 'OK' };
const dayText = (iso) => new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
const left = (n) => (n < 0 ? `${-n} days ago` : n === 0 ? 'today' : n === 1 ? 'tomorrow' : `in ${n} days`);

export async function viewTax(view, helpers, msg) {
  H = helpers;
  const { el, put, api, status, money } = H;
  const d = await api('GET', `/tax${YEAR ? `?year=${YEAR}` : ''}`);
  YEAR = d.year;
  const st = el('p', { class: 'form-status', role: 'status', 'aria-live': 'polite', id: 'tax-status' });
  if (msg) status(st, msg);
  const reload = (m) => viewTax(view, helpers, m);
  const fail = (e) => status(document.getElementById('tax-status') || st, e.message, false);
  const act = (method, path, body, ok) => async () => { try { const r = await api(method, path, body); await reload(r.message || ok); } catch (e) { fail(e); } };
  const section = (id, title, ...kids) => el('section', { class: 'home-card wide', id }, el('h2', { text: title }), ...kids);
  const line = (label, cents, cls) => el('div', { class: 'money-line' + (cls ? ' ' + cls : '') }, el('span', { text: label }), el('b', { text: typeof cents === 'number' ? (cents < 0 ? '−' + money(-cents) : money(cents || 0)) : cents }));
  const field = (id, label, input, hint) => el('div', { class: 'field' }, el('label', { for: id, text: label }), input, hint ? el('p', { class: 'small muted m-0', text: hint }) : null);
  const s = d.summary, y = d.year, cur = y === d.thisYear;
  const pick = el('select', { id: 'tax-year', class: 'inline', onchange: (e) => { YEAR = Number(e.target.value); reload(); } },
    d.years.map((x) => el('option', { value: String(x), selected: x === y, text: String(x) })));

  // ---- what still needs an answer ----
  const todo = d.todo.length ? section('tax-todo', 'Still to sort out', el('ul', { class: 'plain-list tax-todo' }, d.todo.map((t) => el('li', { text: t })))) : null;

  // ---- set-aside meter ----
  const totalAside = s.people.reduce((a, p) => a + p.setAsideCents, 0), totalPaid = s.people.reduce((a, p) => a + p.paidCents, 0);
  const meter = section('tax-meter', `Money to keep for ${y} taxes${cur ? ' (so far)' : ''}`,
    el('p', { class: 'small muted m-0', text: `How the business is taxed in ${y}: ${modeText(d.mode)}` }),
    el('div', { class: 'mt-1' },
      line('Client payments received', s.receivedCents),
      line('Stripe fees (estimate)', -s.stripeFeesCents),
      line('Expenses', -s.expenseCents),
      line('Caller commission paid out', -s.callerPaidCents),
      s.nonMemberPayCents ? line('Paid to non-owners (contractor pay)', -s.nonMemberPayCents) : null,
      line('Taxable profit', s.profitCents, 'total'),
      s.memberDrawsCents ? el('p', { class: 'small muted m-0 mt-1', text: `Owners took out ${money(s.memberDrawsCents)}. That does not lower the profit: owners are taxed on their share either way.` }) : null),
    el('div', { class: 'tbl-wrap' }, el('table', { class: 'tbl mt-1', id: 'tax-people' }, el('caption', { class: 'sr-only', text: 'Taxes per person' }),
      el('thead', {}, el('tr', {}, ['Person', 'Taxed on', 'Taxable earnings', `Keep (${s.setAsidePct}%)`, 'Tax paid', 'Still to keep'].map((t, i) => el('th', { scope: 'col', class: i >= 2 ? 'num' : null, text: t })))),
      el('tbody', {}, s.people.map((p) => el('tr', {},
        el('td', { text: p.member ? `${p.name} (owner, ${p.pct}%)` : p.name }), el('td', { class: 'small', text: p.why }),
        el('td', { class: 'num', text: money(p.earnedCents) }), el('td', { class: 'num', text: money(p.setAsideCents) }),
        el('td', { class: 'num', text: money(p.paidCents) }), el('td', { class: 'num' + (p.leftCents > 0 ? ' warn' : ''), text: money(Math.max(0, p.leftCents)) })))))),
    el('p', { class: 'small muted m-0 mt-1', text: `Our rule: ${s.setAsidePct}% of profit goes to the tax savings account every month, before owner draws. It covers federal income tax, self-employment tax (15.3%) and Michigan (4.25%), with room to spare at most profit levels. Cash method: money counts in the year it came in or went out.` }));

  // ---- deadlines ----
  const deadlines = section('tax-deadlines', 'Deadlines',
    d.deadlines.length ? el('div', { class: 'tbl-wrap' }, el('table', { class: 'tbl mt-1' }, el('caption', { class: 'sr-only', text: 'Tax deadlines' }),
      el('thead', {}, el('tr', {}, ['Due', 'What', 'Who', 'When', 'Done'].map((t) => el('th', { scope: 'col', text: t })))),
      el('tbody', {}, d.deadlines.map((x) => {
        const box = el('input', { type: 'checkbox', id: `dl-${x.key}`, checked: Boolean(x.doneAt), 'aria-label': `Done: ${x.title}`, onchange: H.askTick((on) => ({ title: on ? 'Mark this deadline done?' : 'Mark this deadline not done?', text: x.title, yes: on ? 'Mark done' : 'Not done' }), (box) => act('POST', `/tax/deadlines/${x.key}`, { done: box.checked }, box.checked ? `${x.title}: marked done.` : `${x.title}: not done.`)()) });
        return el('tr', { class: x.doneAt ? 'tax-done' : null },
          el('td', { text: dayText(x.due) }),
          el('td', {}, el('b', { text: x.title }), el('p', { class: 'small muted m-0', text: x.why })),
          el('td', { text: x.who }),
          el('td', { class: !x.doneAt && x.daysLeft <= 21 ? 'warn' : null, text: x.doneAt ? `Done${x.doneBy ? ` (${x.doneBy.split(' ')[0]})` : ''}` : left(x.daysLeft) }),
          el('td', {}, box));
      })))) : el('p', { class: 'muted m-0', text: 'No deadlines in the next year.' }),
    el('p', { class: 'small muted m-0 mt-1', text: 'Dates already move off weekends and holidays. Confirm each one with your CPA or on irs.gov and michigan.gov.' }));

  // ---- W-9s and 1099s ----
  const who = el('select', { id: 'w9-user' }, el('option', { value: '', text: 'Pick a person' }), d.people.map((p) => el('option', { value: String(p.id), text: `${p.name}${p.role === 'admin' ? ' (owner)' : ''}` })));
  const w9date = el('input', { id: 'w9-date', type: 'date', value: H.todayInput() });
  const w9type = el('select', { id: 'w9-type' }, el('option', { value: '', text: 'Pick one' }), d.config.entityTypes.map((t) => el('option', { value: t, text: t })));
  const w9last = el('input', { id: 'w9-last4', inputmode: 'numeric', maxlength: '4', pattern: '[0-9]{4}', autocomplete: 'off', placeholder: '1234' });
  const w9kept = el('input', { id: 'w9-kept', maxlength: '120', placeholder: 'Google Drive > Taxes > W-9s' });
  const thr = money(d.config.thresholdCents);
  const csv = () => H.downloadCsv(`gleyde-1099-list-${y}.csv`, ['Name', 'Email', 'Role', `Paid in ${y} (USD)`, '1099-NEC needed', 'W-9 received', 'Tax type', 'TIN last 4'],
    d.payees.map((p) => [p.name, p.email || '', p.role, (p.paidCents / 100).toFixed(2), p.paidCents >= d.config.thresholdCents ? 'Yes' : 'No', p.w9 ? H.shortDay(p.w9.receivedAt) : 'No', p.w9?.entityType || '', p.w9?.last4 || '']));
  const forms = section('tax-1099', `W-9s and 1099s (${y})`,
    el('p', { class: 'small muted m-0', text: `Anyone the business pays ${thr} or more in a year (callers, and Tristan while not an owner) gets a 1099-NEC by January 31. Zelle sends no tax forms, so we do. A W-9 must be on file first: Payouts refuses a caller payout that would reach ${thr} without one. Without a W-9 the law asks us to hold back ${d.config.backupPct}%.` }),
    d.payees.length ? el('div', { class: 'tbl-wrap' }, el('table', { class: 'tbl mt-1', id: 'tax-payees' }, el('caption', { class: 'sr-only', text: 'Who was paid this year' }),
      el('thead', {}, el('tr', {}, ['Person', 'Paid', 'Owed now', 'W-9', 'Status', ''].map((t, i) => el('th', { scope: 'col', class: i === 1 || i === 2 ? 'num' : null, text: t })))),
      el('tbody', {}, d.payees.map((p) => el('tr', {},
        el('td', {}, el('b', { text: p.name }), el('span', { class: 'small muted', text: ` ${p.role}` })),
        el('td', { class: 'num', text: money(p.paidCents) }), el('td', { class: 'num', text: money(p.owedCents) }),
        el('td', { text: p.w9 ? `${H.shortDay(p.w9.receivedAt)}${p.w9.last4 ? ` · ••${p.w9.last4}` : ''}${p.w9.entityType ? ` · ${p.w9.entityType}` : ''}` : 'None' }),
        el('td', {}, el('span', { class: `pill ${pillFor[p.state]}`, text: pillText[p.state] }), el('p', { class: 'small muted m-0', text: p.label })),
        el('td', {}, p.w9 ? el('button', { class: 'linkish small', type: 'button', text: 'Remove W-9', 'aria-label': `Remove W-9 for ${p.name}`, onclick: H.askFirst({ title: `Remove ${p.name}'s W-9 record?`, text: 'Use this only for a mistake.', yes: 'Remove W-9', danger: true }, act('DELETE', `/tax/w9/${p.userId}`)) }) : null)))))) : el('p', { class: 'muted m-0 mt-1', text: `Nobody has been paid in ${y} yet.` }),
    d.payees.length ? el('button', { class: 'btn small ghost mt-1', type: 'button', id: 'tax-1099-csv', text: 'Download 1099 list', onclick: csv }) : null,
    el('h3', { class: 'mt-2', text: 'Record a W-9' }),
    el('form', { class: 'tax-form', id: 'w9-form', onsubmit: async (e) => {
      e.preventDefault();
      try { const r = await api('POST', '/tax/w9', { userId: who.value, date: w9date.value, entityType: w9type.value, last4: w9last.value, keptAt: w9kept.value }); await reload(r.message); } catch (err) { fail(err); }
    } },
      field('w9-user', 'Whose', who), field('w9-date', 'Received', w9date), field('w9-type', 'Tax type (box 3)', w9type),
      field('w9-last4', 'Last 4 of SSN or EIN', w9last), field('w9-kept', 'Where the file is kept', w9kept),
      el('button', { class: 'btn', type: 'submit', text: 'Save W-9' })),
    el('p', { class: 'small muted m-0', text: 'Keep the W-9 file itself in a private owners-only folder. Never type a full Social Security number here: only the last 4 digits are saved.' }));

  // ---- tax payments ----
  const names = [...new Set([...s.people.map((p) => p.name), ...d.currentMembers.map((m) => m.name)])];
  const pPerson = el('select', { id: 'tp-person' }, names.map((n) => el('option', { value: n, text: n })));
  const pYear = el('select', { id: 'tp-year' }, [d.thisYear - 1, d.thisYear, d.thisYear + 1].filter((x) => x >= 2026).map((x) => el('option', { value: String(x), selected: x === y, text: String(x) })));
  const pQ = el('select', { id: 'tp-quarter' }, el('option', { value: '', text: 'Year-end payment' }), [1, 2, 3, 4].map((q) => el('option', { value: String(q), text: `Q${q} estimate` })));
  const pKind = el('select', { id: 'tp-kind' }, Object.entries(d.config.paymentKinds).map(([k, t]) => el('option', { value: k, text: t })));
  const pAmt = el('input', { id: 'tp-amount', type: 'number', min: '0.01', step: '0.01', inputmode: 'decimal' });
  const pDate = el('input', { id: 'tp-date', type: 'date', value: H.todayInput() });
  const pConf = el('input', { id: 'tp-conf', maxlength: '80', placeholder: 'IRS Direct Pay confirmation' });
  const pBiz = el('input', { id: 'tp-biz', type: 'checkbox' });
  const payments = section('tax-payments', `Tax payments for ${y}`,
    el('form', { class: 'tax-form', id: 'tp-form', onsubmit: async (e) => {
      e.preventDefault();
      try { const r = await api('POST', '/tax/payments', { person: pPerson.value, year: Number(pYear.value), quarter: pQ.value, kind: pKind.value, amount: pAmt.value, date: pDate.value, confirmation: pConf.value, fromBusiness: pBiz.checked }); YEAR = Number(pYear.value); await reload(r.message); } catch (err) { fail(err); }
    } },
      field('tp-person', 'Whose tax', pPerson), field('tp-year', 'Tax year', pYear), field('tp-quarter', 'For', pQ), field('tp-kind', 'Paid to', pKind),
      field('tp-amount', 'Amount ($)', pAmt), field('tp-date', 'Date paid', pDate), field('tp-conf', 'Confirmation number', pConf),
      el('label', { class: 'check' }, pBiz, el('span', { text: 'Paid from the business account' })),
      el('button', { class: 'btn', type: 'submit', text: 'Record payment' })),
    el('p', { class: 'small muted m-0', text: 'When the business pays someone’s personal tax, it is money paid to that person: also record it as an owner draw on Money so the books match.' }),
    d.payments.length ? el('div', { class: 'tbl-wrap' }, el('table', { class: 'tbl mt-1' }, el('caption', { class: 'sr-only', text: 'Tax payments' }),
      el('thead', {}, el('tr', {}, ['Paid', 'Whose', 'For', 'To', 'Amount', 'Confirmation', ''].map((t, i) => el('th', { scope: 'col', class: i === 4 ? 'num' : null, text: t })))),
      el('tbody', {}, d.payments.map((x) => el('tr', {},
        el('td', { text: H.shortDay(x.paidAt) }), el('td', { text: x.person }), el('td', { text: x.quarter ? `Q${x.quarter} ${x.year}` : `${x.year} year-end` }),
        el('td', { text: `${x.kindLabel}${x.fromBusiness ? ' · from business' : ''}` }), el('td', { class: 'num', text: money(x.amountCents) }), el('td', { text: x.confirmation || '' }),
        el('td', {}, el('button', { class: 'linkish small', type: 'button', text: 'Delete', 'aria-label': `Delete tax payment: ${x.person}, ${money(x.amountCents)}`, onclick: H.askFirst({ title: `Delete this ${money(x.amountCents)} tax payment?`, text: 'Use this only for a mistake.', yes: 'Delete payment', danger: true }, act('DELETE', `/tax/payments/${x.id}`)) }))))))) : el('p', { class: 'muted m-0 mt-1', text: `No tax payments recorded for ${y} yet.` }));

  put(view,
    el('div', { class: 'home-head' }, el('h1', { class: 'm-0', text: 'Taxes' }), el('div', { class: 'row' }, el('label', { for: 'tax-year', text: 'Tax year' }), pick)), st,
    el('p', { class: 'small muted', text: `${d.profile.legalName}, ${d.profile.division} only. Planning help for you and your CPA, not tax advice. Nothing is filed from here.` }),
    el('div', { class: 'stats-strip', id: 'tax-top' },
      tileOf(el, money(s.profitCents), `taxable profit (${y}${cur ? ' so far' : ''})`), tileOf(el, money(totalAside), 'suggested to keep for taxes'),
      tileOf(el, money(totalPaid), `tax paid for ${y}`), tileOf(el, nextDeadline(d.deadlines), 'next deadline')),
    el('div', { class: 'home-grid' }, todo, meter, deadlines, forms, payments, profileCard(d, section, field, act, fail)),
    el('p', { class: 'small muted mt-1', text: 'Only Sam and Tristan see this page. Numbers come from Money (Stripe payments, expenses, caller payouts and draws), so they are only as good as what is recorded there. Months and years are Eastern time.' }));
}

const tileOf = (el, value, label) => el('div', { class: 'stat' }, el('b', { text: String(value) }), el('span', { text: label }));
function nextDeadline(list) {
  const n = list.find((x) => !x.doneAt && x.daysLeft >= 0);
  return n ? `${dayText(n.due).replace(/^\w+, /, '')}` : 'none';
}
function modeText(m) {
  if (m.single && m.partnership) return 'the owners changed during the year: part single-member, part partnership. Ask the CPA how to file.';
  if (m.partnership) return 'a partnership (Form 1065, with a K-1 to each owner).';
  return `a single-member LLC: the profit goes on ${m.singleOwner ? m.singleOwner.split(' ')[0] + '’s' : 'the owner’s'} own return (Schedule C).`;
}

// ---- the tax profile: the facts every number on the page uses ----
function profileCard(d, section, field, act, fail) {
  const { el, api } = H;
  const p = d.profile;
  const input = (id, v, attrs = {}) => el('input', { id, value: v || '', ...attrs });
  const f = {
    legalName: input('tp-legal', p.legalName, { maxlength: '120' }), ein: input('tp-ein', p.ein, { maxlength: '10', placeholder: '12-3456789', inputmode: 'numeric' }),
    michiganEntity: input('tp-mi', p.michiganEntity, { maxlength: '40' }), formedOn: input('tp-formed', p.formedOn, { type: 'date' }),
    businessAddress: input('tp-addr', p.businessAddress, { maxlength: '200' }),
    eastLansingOffice: el('select', { id: 'tp-el' }, [['unknown', 'Not sure yet'], ['yes', 'Yes, work happens there'], ['no', 'No, only the registered office']].map(([v, t]) => el('option', { value: v, selected: p.eastLansingOffice === v, text: t }))),
    cpaName: input('tp-cpa', p.cpaName, { maxlength: '100' }), cpaEmail: input('tp-cpa-email', p.cpaEmail, { type: 'email', maxlength: '200' }), cpaPhone: input('tp-cpa-phone', p.cpaPhone, { type: 'tel', maxlength: '40' }),
    taxMoneyKept: input('tp-kept', p.taxMoneyKept, { maxlength: '200', placeholder: 'Separate savings account at the business bank' }),
    setAsidePct: input('tp-rate', String(p.setAsidePct), { type: 'number', min: '0', max: '60', step: '0.5', inputmode: 'decimal' }),
  };
  const st = el('p', { class: 'form-status', role: 'status' });
  const form = el('form', { class: 'tax-profile', id: 'tax-profile-form', onsubmit: async (e) => {
    e.preventDefault();
    const body = Object.fromEntries(Object.entries(f).map(([k, x]) => [k, x.value]));
    try { await api('PUT', '/tax/profile', body); await act('GET', '/tax', undefined, 'Tax profile saved.')(); } catch (err) { H.status(st, err.message, false); }
  } },
    el('div', { class: 'tax-fields' },
      field('tp-legal', 'Legal name (the taxpayer)', f.legalName), field('tp-ein', 'EIN', f.ein, 'From the IRS letter CP 575.'),
      field('tp-mi', 'Michigan entity number', f.michiganEntity), field('tp-formed', 'Formed on', f.formedOn),
      field('tp-addr', 'Business address', f.businessAddress), field('tp-el', 'Does work happen at the East Lansing address?', f.eastLansingOffice, 'If yes, East Lansing city income tax applies.'),
      field('tp-cpa', 'CPA', f.cpaName), field('tp-cpa-email', 'CPA email', f.cpaEmail), field('tp-cpa-phone', 'CPA phone', f.cpaPhone),
      field('tp-kept', 'Where tax money is kept (no account numbers)', f.taxMoneyKept), field('tp-rate', 'Keep this % for taxes', f.setAsidePct, 'Our rule is 40% of profit (Dec 19, 2026).')),
    el('button', { class: 'btn', type: 'submit', text: 'Save profile' }), st);

  // ownership: every split with the date it started. Changing it changes how the LLC files.
  const own = [...p.ownership].sort((a, b) => a.from.localeCompare(b.from));
  const save = (list, ok) => async () => { try { await api('PUT', '/tax/profile', { ownership: list }); await act('GET', '/tax', undefined, ok)(); } catch (e) { fail(e); } };
  const rows = [0, 1, 2].map((i) => ({ name: el('input', { id: `own-name-${i}`, maxlength: '100', 'aria-label': `Owner ${i + 1} name`, placeholder: i === 0 ? 'Sam Eyde III' : i === 1 ? 'Tristan Kerr' : '' }), pct: el('input', { id: `own-pct-${i}`, type: 'number', min: '0.01', max: '100', step: '0.01', inputmode: 'decimal', 'aria-label': `Owner ${i + 1} percent`, placeholder: '%' }) }));
  const from = el('input', { id: 'own-from', type: 'date' });
  const ownership = el('div', { class: 'mt-2', id: 'tax-ownership' },
    el('h3', { text: 'Who owns the LLC' }),
    el('ul', { class: 'plain-list' }, own.map((o, i) => el('li', {},
      el('b', { text: `From ${dayText(o.from)}: ` }), el('span', { text: o.members.map((m) => `${m.name} ${m.pct}%`).join(', ') }),
      own.length > 1 ? el('span', {}, ' ', el('button', { class: 'linkish small', type: 'button', text: 'Remove', 'aria-label': `Remove ownership from ${o.from}`, onclick: H.askFirst({ title: 'Remove this ownership entry?', text: `The split starting ${dayText(o.from)}.`, yes: 'Remove', danger: true }, save(own.filter((_, j) => j !== i), 'Ownership entry removed.')) })) : null))),
    el('p', { class: 'small muted', text: 'One owner: a single-member LLC, taxed on that owner’s return. Two or more: a partnership, with a Form 1065 and K-1s. Record a change only once it is signed in the operating agreement. Starting it on January 1 keeps each tax year simple.' }),
    el('form', { class: 'tax-form', id: 'own-form', onsubmit: (e) => {
      e.preventDefault();
      const members = rows.filter((r) => r.name.value.trim()).map((r) => ({ name: r.name.value.trim(), pct: Number(r.pct.value) }));
      save([...own, { from: from.value, members }], 'Ownership change saved.')();
    } },
      field('own-from', 'Starts on', from), rows.map((r, i) => el('div', { class: 'field own-row' }, el('label', { for: `own-name-${i}`, text: `Owner ${i + 1}` }), el('div', { class: 'row' }, r.name, r.pct))),
      el('button', { class: 'btn', type: 'submit', text: 'Save ownership change' })));
  return section('tax-profile', 'Tax profile', form, ownership,
    p.updatedAt ? el('p', { class: 'small muted m-0 mt-1', text: `Last saved ${H.shortDay(p.updatedAt)}.` }) : null);
}
