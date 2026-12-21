import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';
import { hashPassword } from '../src/cc/auth.js';
import { mentions, monthOf, prevMonth, defaultQuestions } from '../src/cc/clients.js';
import { CLIENT_TOOLKIT } from '../src/config.js';
import { makeD1, acceptTerms } from './d1shim.js';
import { fakeInternet, GOOD_HOST } from './fixtures.js';

const BASE = 'https://visibility.test';
const ctx = { waitUntil: () => {} };
const PW = 'correct horse battery staple';

async function setup(extraEnv = {}) {
  const env = { DB: makeD1(), SITE_URL: BASE, ...extraEnv };
  const h = await hashPassword(PW);
  for (const [email, name, role] of [['sam@gleyde.test', 'Sam Eyde III', 'admin'], ['alex@gleyde.test', 'Alex Caller', 'caller']]) {
    await env.DB.prepare('INSERT INTO users (email, name, role, pass_hash, salt, created_at, active) VALUES (?, ?, ?, ?, ?, ?, 1)').bind(email, name, role, h.hash, h.salt, Date.now()).run();
  }
  const cookies = {};
  for (const who of ['sam', 'alex']) {
    const r = await worker.fetch(new Request(BASE + '/api/cc/login', { method: 'POST', headers: { 'content-type': 'application/json', origin: BASE, 'cf-connecting-ip': '192.0.2.' + who.length }, body: JSON.stringify({ email: `${who}@gleyde.test`, password: PW }) }), env, ctx);
    assert.equal(r.status, 200, who);
    cookies[who] = r.headers.get('set-cookie').split(';')[0];
  }
  const api = async (who, method, path, body, deps) => {
    const headers = { origin: BASE, cookie: cookies[who] || '' };
    if (body !== undefined) headers['content-type'] = 'application/json';
    const res = await worker.fetch(new Request(BASE + '/api/cc' + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }), env, ctx, deps);
    return { status: res.status, body: await res.json() };
  };
  const page = (method, path, body) => worker.fetch(new Request(BASE + path, { method, headers: { origin: BASE }, body }), env, ctx);
  return { env, api, page };
}

// Resend stand-in: records every email
function fakeMail() {
  const sent = [];
  return { sent, fetch: async (url, init) => { assert.equal(url, 'https://api.resend.com/emails'); sent.push(JSON.parse(init.body)); return new Response('{"id":"x"}', { status: 200 }); } };
}

const NEW_CLIENT = { business: 'Acme Plumbing, LLC', website: `https://${GOOD_HOST}`, city: 'Tulsa', state: 'ok', niche: 'Plumber', contactName: 'Dana Reyes', contactEmail: 'dana@acme.example', competitors: 'Northside Plumbing\nRiverbend Pipe Co\n' };

test('name matching: business name without LLC, website address, not a different business', () => {
  assert.equal(mentions('Try ACME Plumbing or Northside.', 'Acme Plumbing, LLC'), true);
  assert.equal(mentions(`see ${GOOD_HOST} for prices`, 'Zed Co', `https://www.${GOOD_HOST}/`), true);
  assert.equal(mentions('**AcmePlumbing** has great reviews', 'Acme Plumbing'), true);
  assert.equal(mentions('Acme Roofing is good', 'Acme Plumbing'), false);
  assert.equal(mentions('Café Rouge', 'Cafe Rouge'), true);
  assert.equal(prevMonth('2027-01'), '2026-12');
  assert.match(monthOf(Date.UTC(2026, 11, 31, 12)), /^2026-12$/);
  const q = defaultQuestions({ niche: 'Dentist', city: 'Troy', state: 'MI' });
  assert.equal(q.length, CLIENT_TOOLKIT.questionTemplates.length);
  assert.equal(q[0], 'Who is the best dentist in Troy, MI?');
});

test('clients: owners only; add, before score from the free check, answers, listings', async () => {
  const { api } = await setup();
  assert.equal((await api('alex', 'GET', '/clients')).status, 403);
  assert.equal((await api('alex', 'POST', '/clients', NEW_CLIENT)).status, 403);
  assert.equal((await api('sam', 'POST', '/clients', { business: '' })).status, 400);
  assert.equal((await api('sam', 'POST', '/clients', { ...NEW_CLIENT, state: 'Oklahoma' })).status, 400);

  const add = await api('sam', 'POST', '/clients', NEW_CLIENT);
  assert.equal(add.status, 201);
  const id = add.body.id;
  let d = (await api('sam', 'GET', `/clients/${id}`)).body;
  assert.equal(d.client.state, 'OK');
  assert.deepEqual(d.client.competitors, ['Northside Plumbing', 'Riverbend Pipe Co']);
  assert.deepEqual(d.client.apps, CLIENT_TOOLKIT.defaultApps);
  // the AI apps, most to least important (Tristan, Dec 19 2026), and a client's apps always list in that order
  assert.deepEqual(Object.keys(CLIENT_TOOLKIT.apps), ['chatgpt', 'google', 'gemini', 'claude', 'copilot', 'perplexity']);
  assert.deepEqual(CLIENT_TOOLKIT.defaultApps, ['chatgpt', 'google', 'gemini']);
  assert.equal((await api('sam', 'PATCH', `/clients/${id}`, { apps: ['perplexity', 'copilot', 'chatgpt', 'claude', 'google', 'gemini'] })).status, 200);
  assert.deepEqual((await api('sam', 'GET', `/clients/${id}`)).body.client.apps, ['chatgpt', 'google', 'gemini', 'claude', 'copilot', 'perplexity']);
  assert.equal((await api('sam', 'PATCH', `/clients/${id}`, { apps: ['chatgpt', 'perplexity', 'google'] })).status, 200);
  assert.equal(d.client.questions[0], 'Who is the best plumber in Tulsa, OK?');

  // paste answers
  const month = d.thisMonth;
  let r = await api('sam', 'PUT', `/clients/${id}/answers`, { month, app: 'chatgpt', qi: 0, answer: 'Top picks: 1. Acme Plumbing 2. Northside Plumbing' });
  assert.equal(r.status, 200); assert.equal(r.body.named, true); assert.deepEqual(r.body.rivals, ['Northside Plumbing']);
  r = await api('sam', 'PUT', `/clients/${id}/answers`, { month, app: 'perplexity', qi: 0, answer: 'Riverbend Pipe Co is well reviewed.' });
  assert.equal(r.body.named, false);
  assert.equal((await api('sam', 'PUT', `/clients/${id}/answers`, { month, app: 'nope', qi: 0, answer: 'x' })).status, 400);
  assert.equal((await api('sam', 'PUT', `/clients/${id}/answers`, { month, app: 'chatgpt', qi: 99, answer: 'x' })).status, 400);
  assert.equal((await api('sam', 'PUT', `/clients/${id}/answers`, { month: '2099-01', app: 'chatgpt', qi: 0, answer: 'x' })).status, 400);
  d = (await api('sam', 'GET', `/clients/${id}`)).body;
  assert.equal(d.months[0].answered, 2); assert.equal(d.months[0].named, 1); assert.equal(d.months[0].pct, 50);
  const list = (await api('sam', 'GET', '/clients')).body.clients;
  assert.equal(list[0].ai.pct, 50); assert.equal(list[0].expected, 30);
  // an empty answer removes it
  r = await api('sam', 'PUT', `/clients/${id}/answers`, { month, app: 'perplexity', qi: 0, answer: '' });
  assert.equal(r.body.removed, true);

  // listings checklist
  assert.equal((await api('sam', 'PUT', `/clients/${id}/listings/myspace`, { status: 'ok' })).status, 400);
  assert.equal((await api('sam', 'PUT', `/clients/${id}/listings/yelp`, { status: 'great' })).status, 400);
  r = await api('sam', 'PUT', `/clients/${id}/listings/yelp`, { status: 'wrong', url: 'yelp.com/biz/acme', note: 'old phone number' });
  assert.equal(r.status, 200); assert.equal(r.body.listing.url, 'https://yelp.com/biz/acme');

  // questions and apps
  assert.equal((await api('sam', 'PATCH', `/clients/${id}`, { questions: '' })).status, 400);
  assert.equal((await api('sam', 'PATCH', `/clients/${id}`, { apps: ['nope'] })).status, 400);
  r = await api('sam', 'PATCH', `/clients/${id}`, { questions: 'One?\nTwo?\nOne?', apps: ['chatgpt', 'gemini'] });
  assert.deepEqual(r.body.client.questions, ['One?', 'Two?']); assert.deepEqual(r.body.client.apps, ['chatgpt', 'gemini']);

  // delete needs the exact name
  assert.equal((await api('sam', 'DELETE', `/clients/${id}`, { confirm: 'acme' })).status, 400);
  assert.equal((await api('sam', 'DELETE', `/clients/${id}`, { confirm: NEW_CLIENT.business })).status, 200);
  assert.equal((await api('sam', 'GET', `/clients/${id}`)).status, 404);
});

test('website check: first one is the before score; the free check is reused as before', async () => {
  const s = await setup();
  const { api } = s;
  const pub = await worker.fetch(new Request(BASE + '/api/audit', { method: 'POST', headers: { 'content-type': 'application/json', origin: BASE, 'cf-connecting-ip': '198.51.100.8' }, body: JSON.stringify({ name: 'Acme Plumbing', city: 'Tulsa', state: 'OK', industry: 'Plumber', url: GOOD_HOST }) }), s.env, ctx, fakeInternet());
  const before = (await pub.json()).token;
  const add = await api('sam', 'POST', '/clients', NEW_CLIENT);
  assert.equal(add.body.baseline.token, before);
  const id = add.body.id;
  const run = await api('sam', 'POST', `/clients/${id}/audit`, {}, fakeInternet());
  assert.equal(run.status, 200); assert.equal(run.body.baseline, false);
  const d = (await api('sam', 'GET', `/clients/${id}`)).body;
  assert.equal(d.audits.length, 2); assert.equal(d.client.baselineToken, before);
  assert.ok(d.google && d.google.listing, 'Google listing from the latest check');
  // no website: a clear error, no check
  const bare = await api('sam', 'POST', '/clients', { business: 'No Site Co', city: 'Tulsa' });
  assert.equal((await api('sam', 'POST', `/clients/${bare.body.id}/audit`, {}, fakeInternet())).status, 400);
});

test('review requests: consent, duplicates, sends once, unsubscribe, daily cap', async () => {
  const mail = fakeMail();
  const { api, page, env } = await setup({ RESEND_API_KEY: 're_test', EMAIL_FROM: 'Gleyde <noreply@gleyde.test>' });
  const id = (await api('sam', 'POST', '/clients', { ...NEW_CLIENT, address: '1200 Main St, Tulsa OK' })).body.id;
  assert.equal((await api('sam', 'POST', `/clients/${id}/customers`, { text: 'a@x.example' })).status, 400); // no consent
  const add = await api('sam', 'POST', `/clients/${id}/customers`, { consent: true, text: 'Jane Smith, jane@x.example\nbob@x.example\nnot an email\nJANE@x.example' });
  assert.equal(add.body.added, 2); assert.equal(add.body.duplicates, 1); assert.deepEqual(add.body.skipped, ['not an email']);
  // needs the Google review link first
  assert.equal((await api('sam', 'POST', `/clients/${id}/review-requests`, {}, mail)).status, 400);
  await api('sam', 'PATCH', `/clients/${id}`, { reviewUrl: 'https://g.page/r/abc/review' });
  assert.equal((await api('sam', 'PATCH', `/clients/${id}`, { reviewUrl: 'javascript:alert(1)' })).status, 400);
  let r = await api('sam', 'POST', `/clients/${id}/review-requests`, {}, mail);
  assert.equal(r.status, 200); assert.equal(r.body.sent, 2); assert.equal(r.body.left, 0);
  assert.equal(mail.sent.length, 2);
  const jane = mail.sent.find((m) => m.to[0] === 'jane@x.example');
  assert.match(jane.text, /^Hi Jane,/); assert.match(jane.text, /https:\/\/g\.page\/r\/abc\/review/); assert.match(jane.text, /1200 Main St/);
  assert.equal(jane.reply_to, 'dana@acme.example');
  assert.doesNotMatch(jane.text, /\b(gift|discount|reward)\b/i);
  // sent once only
  r = await api('sam', 'POST', `/clients/${id}/review-requests`, {}, mail);
  assert.equal(r.body.sent, 0); assert.equal(mail.sent.length, 2);
  // unsubscribe: GET shows a button, POST unsubscribes
  const link = /(\/u\/[A-Za-z0-9_-]+)/.exec(jane.text)[1];
  let res = await page('GET', link);
  assert.equal(res.status, 200); assert.match(await res.text(), /<form method="post">/);
  assert.equal(await env.DB.prepare("SELECT unsubscribed_at FROM client_customers WHERE email = 'jane@x.example'").first('unsubscribed_at'), null);
  res = await page('POST', link);
  assert.match(await res.text(), /You are unsubscribed/);
  assert.ok(await env.DB.prepare("SELECT unsubscribed_at FROM client_customers WHERE email = 'jane@x.example'").first('unsubscribed_at'));
  assert.equal((await page('GET', '/u/' + 'x'.repeat(24))).status, 404);
  // daily cap across all clients
  const many = Array.from({ length: CLIENT_TOOLKIT.reviewEmailsPerDay }, (_, i) => `c${i}@x.example`).join('\n');
  await api('sam', 'POST', `/clients/${id}/customers`, { consent: true, text: many });
  r = await api('sam', 'POST', `/clients/${id}/review-requests`, {}, mail);
  assert.equal(r.body.sent, Math.min(CLIENT_TOOLKIT.reviewBatchMax, CLIENT_TOOLKIT.reviewEmailsPerDay - 2));
  if (CLIENT_TOOLKIT.reviewBatchMax >= CLIENT_TOOLKIT.reviewEmailsPerDay - 2) assert.equal((await api('sam', 'POST', `/clients/${id}/review-requests`, {}, mail)).status, 429);
});

test('monthly report: page, PDF, honest "not checked", emailed to the client', async () => {
  const mail = fakeMail();
  const { api, page, env } = await setup({ RESEND_API_KEY: 're_test', EMAIL_FROM: 'Gleyde <noreply@gleyde.test>' });
  const id = (await api('sam', 'POST', '/clients', NEW_CLIENT)).body.id;
  const month = monthOf();
  await api('sam', 'PUT', `/clients/${id}/answers`, { month, app: 'chatgpt', qi: 0, answer: 'Acme Plumbing is the best <script>x</script>' });
  const r = await api('sam', 'POST', `/clients/${id}/report`, { month });
  assert.equal(r.status, 200);
  // same link again for the same month
  assert.equal((await api('sam', 'POST', `/clients/${id}/report`, { month })).body.token, r.body.token);
  let res = await page('GET', r.body.url);
  assert.equal(res.status, 200);
  assert.match(res.headers.get('x-robots-tag') || '', /noindex/);
  const html = await res.text();
  assert.match(html, /Acme Plumbing, LLC/); assert.match(html, /named in 1 of 1 answers \(100%\)/); assert.match(html, /Not checked/);
  assert.doesNotMatch(html, /<script>x/);
  assert.match(html, /cannot promise rankings/);
  res = await page('GET', r.body.pdf);
  assert.equal(res.headers.get('content-type'), 'application/pdf');
  assert.match(new TextDecoder('latin1').decode(new Uint8Array(await res.arrayBuffer())).slice(0, 8), /^%PDF-1\.4/);
  assert.equal((await page('GET', '/cr/' + 'y'.repeat(32))).status, 404);
  // email it
  const sent = await api('sam', 'POST', `/clients/${id}/report`, { month, send: true }, mail);
  assert.equal(sent.status, 200); assert.equal(sent.body.sentTo, 'dana@acme.example');
  assert.equal(mail.sent.length, 1); assert.match(mail.sent[0].text, new RegExp(r.body.url.replace(/\//g, '\\/')));
  assert.ok(await env.DB.prepare('SELECT sent_at FROM client_reports WHERE client_id = ?').bind(id).first('sent_at'));
  // callers never see it from the API
  assert.equal((await api('alex', 'POST', `/clients/${id}/report`, { month })).status, 403);
});

test('the client\'s own numbers: typed in by an owner, first in the report, never estimated (Dec 21 2026)', async () => {
  const { CLIENT_NUMBERS, CLIENT_NUMBER_MAX } = await import('../src/config.js');
  const { numberChange } = await import('../src/cc/clients.js');
  const mail = fakeMail();
  const { api, page, env } = await setup({ RESEND_API_KEY: 're_test', EMAIL_FROM: 'Gleyde <noreply@gleyde.test>' });
  const id = (await api('sam', 'POST', '/clients', NEW_CLIENT)).body.id;
  const month = monthOf(), prev = prevMonth(month);

  // the client page lists the boxes; nothing is entered yet, so the report has no "Your numbers" part
  let d = (await api('sam', 'GET', `/clients/${id}`)).body;
  assert.deepEqual(d.numbers.fields.map((f) => f.id), CLIENT_NUMBERS.map((n) => n.id));
  assert.ok(d.numbers.fields.every((f) => f.label && f.where));
  assert.deepEqual(d.numbers.values, {});
  const first = await api('sam', 'POST', `/clients/${id}/report`, { month });
  assert.doesNotMatch(await (await page('GET', first.body.url)).text(), /Your numbers/);

  // save this month and last month
  assert.equal((await api('sam', 'PUT', `/clients/${id}/numbers`, { month: prev, values: { calls: 31, enquiries: '9' } })).status, 200);
  const saved = await api('sam', 'PUT', `/clients/${id}/numbers`, { month, values: { calls: '42', site_clicks: '1,250', enquiries: 9, from_ai: 2, directions: '', unknown_thing: 5 } });
  assert.equal(saved.status, 200);
  assert.deepEqual(saved.body.values, { calls: 42, site_clicks: 1250, enquiries: 9, from_ai: 2 });
  d = (await api('sam', 'GET', `/clients/${id}`)).body;
  assert.deepEqual(d.numbers.values[prev], { calls: 31, enquiries: 9 });
  assert.equal(await env.DB.prepare("SELECT COUNT(*) n FROM client_numbers WHERE key = 'unknown_thing'").first('n'), 0, 'only the numbers listed in config are kept');

  // bad input is refused with the box named, and nothing changes
  const bad = await api('sam', 'PUT', `/clients/${id}/numbers`, { month, values: { calls: 'lots', site_clicks: -4, enquiries: 1.5, from_ai: CLIENT_NUMBER_MAX + 1 } });
  assert.equal(bad.status, 400);
  assert.deepEqual(Object.keys(bad.body.errors).sort(), ['calls', 'enquiries', 'from_ai', 'site_clicks']);
  assert.equal((await api('sam', 'GET', `/clients/${id}`)).body.numbers.values[month].calls, 42);
  assert.equal((await api('sam', 'PUT', `/clients/${id}/numbers`, { month: '2099-01', values: { calls: 1 } })).status, 400, 'not a month that has not started');
  assert.equal((await api('sam', 'PUT', `/clients/${id}/numbers`, { month: 'soon', values: {} })).status, 400);
  // owners only
  assert.equal((await api('alex', 'PUT', `/clients/${id}/numbers`, { month, values: { calls: 1 } })).status, 403);

  // the report: "Your numbers" comes first, with last month and the change
  const html = await (await page('GET', first.body.url)).text();
  assert.ok(html.indexOf('<h2 id="num-h">Your numbers</h2>') > 0 && html.indexOf('id="num-h"') < html.indexOf('id="ai-h"'), 'before the AI answers');
  assert.match(html, /<td>Phone calls from the Google listing<\/td><td>42<\/td><td>31<\/td><td>\+11<\/td>/);
  assert.match(html, /<td>New enquiries the business counted<\/td><td>9<\/td><td>9<\/td><td>no change<\/td>/);
  assert.match(html, /<td>Website clicks from the Google listing<\/td><td>1,250<\/td><td>not entered<\/td><td><\/td>/);
  assert.doesNotMatch(html, /Direction requests/, 'a number nobody entered is left out');
  assert.match(html, /We enter them by hand each month and never estimate them/);
  const pdf = await page('GET', first.body.pdf);
  assert.equal(pdf.headers.get('content-type'), 'application/pdf');
  // the email carries this month's numbers
  await api('sam', 'POST', `/clients/${id}/report`, { month, send: true }, mail);
  assert.match(mail.sent[0].text, /Your own numbers this month:\n- Phone calls from the Google listing: 42 \(31 the month before\)\n- Website clicks from the Google listing: 1,250\n/);

  // an empty box removes a number; when a month has none, last month's still show as "not entered" now
  await api('sam', 'PUT', `/clients/${id}/numbers`, { month, values: { calls: '', site_clicks: '', enquiries: '', from_ai: '' } });
  assert.equal((await api('sam', 'GET', `/clients/${id}`)).body.numbers.values[month], undefined);
  const html2 = await (await page('GET', first.body.url)).text();
  assert.match(html2, /<td>Phone calls from the Google listing<\/td><td>not entered<\/td><td>31<\/td><td><\/td>/);

  assert.equal(numberChange({ now: 5, prev: 12 }), '-7');
  assert.equal(numberChange({ now: 1200, prev: 100 }), '+1,100');
  assert.equal(numberChange({ now: null, prev: 3 }), '');

  // deleting the client deletes its numbers
  await api('sam', 'DELETE', `/clients/${id}`, { confirm: NEW_CLIENT.business });
  assert.equal(await env.DB.prepare('SELECT COUNT(*) n FROM client_numbers').first('n'), 0);
});
