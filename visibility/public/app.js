// Gleyde AI Visibility: free check + contact form. No dependencies. All data is rendered with
// textContent (never innerHTML), so nothing a website or visitor sends can inject markup.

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
      if (out) input.setAttribute('aria-describedby', [input.getAttribute('aria-describedby'), out.id].filter(Boolean).join(' '));
      first = first || input;
    }
  }
  if (first) first.focus();
}

// ---------- free check ----------
const form = $('#audit-form');
if (form) {
  const st = $('#a-state');
  for (const s of STATES) st.append(el('option', { value: s, text: s }));
  const dl = $('#industries');
  for (const i of INDUSTRIES) dl.append(el('option', { value: i }));
  const consent = $('#a-consent'), contact = $('#a-contact');
  consent.addEventListener('change', () => { contact.hidden = !consent.checked; });

  const steps = ['Reading your homepage…', 'Checking robots.txt rules for AI crawlers…', 'Looking for your sitemap…', 'Reading structured data…', 'Checking your service and area pages…',
    'Comparing your name, address and phone across pages…', 'Looking for trust signals…', 'Adding up your score…'];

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

    const btn = $('#a-submit'), prog = $('#a-progress'), status = $('#a-status'), results = $('#a-results');
    btn.disabled = true; prog.hidden = false; status.textContent = ''; status.className = 'form-status'; results.hidden = true;
    let i = 0;
    $('#a-progress-text').textContent = steps[0];
    const timer = setInterval(() => { i = Math.min(i + 1, steps.length - 1); $('#a-progress-text').textContent = steps[i]; }, 2600);
    try {
      const { body } = await postJson('/api/audit', data);
      if (body.errors) { showErrors('a', form, body.errors); status.textContent = 'Please check the highlighted fields.'; status.classList.add('error'); return; }
      if (!body.ok) { status.textContent = body.error || 'The check could not finish.'; status.classList.add('error'); return; }
      renderResults(results, body);
      status.textContent = body.result.score === null ? 'Check finished, but too few checks could run to give a score.' : `Check finished. Your score is ${body.result.score} out of 100.`;
      status.classList.add('ok');
    } catch {
      status.textContent = 'We could not reach our server. Check your connection and try again.';
      status.classList.add('error');
    } finally {
      clearInterval(timer); btn.disabled = false; prog.hidden = true;
    }
  });
}

const LABEL = { pass: 'Pass', warn: 'Warning', fail: 'Fail', skip: 'Not run' };
const ORDER = { fail: 0, warn: 1, pass: 2, skip: 3 };
const CAT_ORDER = ['crawl', 'schema', 'content', 'nap', 'trust'];

function gradeOf(n) {
  if (n == null) return 'Not scored';
  return n >= 85 ? 'Strong' : n >= 65 ? 'Fair' : n >= 40 ? 'Weak' : 'Poor';
}

function renderResults(box, body) {
  const r = body.result;
  box.replaceChildren();
  const counts = { pass: 0, warn: 0, fail: 0, skip: 0 };
  for (const f of r.findings) counts[f.status]++;

  const cats = el('ul', { class: 'cats', 'aria-label': 'Scores by category' });
  for (const k of CAT_ORDER) {
    const c = r.categories[k];
    if (!c) continue;
    const bar = el('span');
    bar.className = 'w';
    const pct = c.score ?? 0;
    const track = el('div', { class: 'bar', 'aria-hidden': 'true' }, bar);
    bar.dataset.w = String(pct);
    cats.append(el('li', { class: 'cat' }, el('span', { text: c.label }), el('span', { text: c.score == null ? 'not run' : `${c.score}/100` }), track));
  }
  box.append(el('div', { class: 'score-head' },
    el('div', { class: 'diamond', role: 'img', 'aria-label': r.score == null ? 'Not scored' : `Score ${r.score} out of 100` },
      el('div', { class: 'num' }, r.score == null ? '—' : String(r.score), el('small', { text: 'OUT OF 100' }))),
    el('div', {},
      el('p', { class: 'eyebrow', text: gradeOf(r.score) }),
      el('h3', { text: `${r.input.name}, ${r.input.city}` }),
      el('p', { class: 'muted small', text: `${counts.pass} passed · ${counts.warn} warnings · ${counts.fail} failed · ${counts.skip} could not run. We read ${r.pagesChecked.length} page${r.pagesChecked.length === 1 ? '' : 's'} of ${new URL(r.finalUrl).host}.` }),
      cats)));
  // widths through CSSOM (allowed by the CSP, unlike inline style attributes)
  for (const b of box.querySelectorAll('.bar span')) b.style.width = `${b.dataset.w}%`;

  const list = el('div', { class: 'findings' });
  for (const k of CAT_ORDER) {
    const fs = r.findings.filter((f) => f.cat === k).sort((a, b) => ORDER[a.status] - ORDER[b.status]);
    if (!fs.length) continue;
    list.append(el('h3', { text: r.categories[k]?.label || k }));
    for (const f of fs) {
      const more = el('div', { class: 'more' });
      if (f.why) more.append(el('p', {}, el('strong', { text: 'Why it matters: ' }), f.why));
      if (f.fix && f.status !== 'pass') more.append(el('p', {}, el('strong', { text: 'How to fix it: ' }), f.fix));
      if (!f.why && !f.fix) more.append(el('p', { class: 'muted', text: 'This check did not run, so it does not count toward your score.' }));
      list.append(el('details', { class: 'finding', open: f.status === 'fail' ? true : null },
        el('summary', {}, el('span', { class: `badge st-${f.status}`, text: LABEL[f.status] }), el('span', { class: 't', text: f.title }), el('span', { class: 'f', text: f.found })),
        more));
    }
  }
  box.append(list);
  box.append(el('div', { class: 'result-cta' },
    el('h3', { text: 'Want this fixed?' }),
    el('p', { class: 'muted', text: 'Your full report has your top problems, quick wins and a 30/60/90-day plan. Share it with your web person, or book a free 15-minute walkthrough with Sam and Tristan.' }),
    el('div', { class: 'actions' },
      el('a', { class: 'btn', href: body.reportUrl, text: 'Open full report' }),
      el('a', { class: 'btn ghost', href: '#contact', text: 'Book a walkthrough' })),
    el('p', { class: 'hint mt-1', text: 'Automated checks of public pages. A score is not a prediction of whether any AI tool will mention you.' })));
  box.hidden = false;
  box.focus({ preventScroll: true });
  box.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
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
