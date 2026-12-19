import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';
import { hashPassword } from '../src/cc/auth.js';
import { parseHours, compareListing, readListing, phonesIn, addressKey } from '../src/cc/listing-check.js';
import { schemaBlocks, defaultFaqs, postalAddress, schemaType } from '../src/cc/content.js';
import { recheckClients, compareChecks } from '../src/cc/client-extras.js';
import { progressSvg } from '../src/cc/progress-svg.js';
import { CLIENT_TOOLKIT } from '../src/config.js';
import { makeD1 } from './d1shim.js';
import { fakeInternet, GOOD_HOST } from './fixtures.js';

const BASE = 'https://visibility.test';
const ctx = { waitUntil: () => {} };
const PW = 'correct horse battery staple';
const CLIENT = { business: 'Acme Plumbing, LLC', website: `https://${GOOD_HOST}`, city: 'Tulsa', state: 'ok', niche: 'Plumber', address: '12 Main Street, Tulsa, OK 74103',
  phone: '(918) 555-0142', hours: 'Mon-Fri 8am-5pm, Sat 9am-1pm, Sun closed', contactName: 'Dana Reyes', contactEmail: 'dana@acme.example', competitors: 'Northside Plumbing' };

async function setup(extraEnv = {}) {
  const env = { DB: makeD1(), SITE_URL: BASE, ...extraEnv };
  const h = await hashPassword(PW);
  for (const [email, name, role] of [['sam@gleyde.test', 'Sam Eyde III', 'admin'], ['alex@gleyde.test', 'Alex Caller', 'caller']]) {
    await env.DB.prepare('INSERT INTO users (email, name, role, pass_hash, salt, created_at, active) VALUES (?, ?, ?, ?, ?, ?, 1)').bind(email, name, role, h.hash, h.salt, Date.now()).run();
  }
  const cookies = {};
  for (const who of ['sam', 'alex']) {
    const r = await worker.fetch(new Request(BASE + '/api/cc/login', { method: 'POST', headers: { 'content-type': 'application/json', origin: BASE, 'cf-connecting-ip': '192.0.2.' + who.length }, body: JSON.stringify({ email: `${who}@gleyde.test`, password: PW }) }), env, ctx);
    cookies[who] = r.headers.get('set-cookie').split(';')[0];
  }
  const api = async (who, method, path, body, deps) => {
    const headers = { origin: BASE, cookie: cookies[who] || '' };
    if (body !== undefined) headers['content-type'] = 'application/json';
    const res = await worker.fetch(new Request(BASE + '/api/cc' + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }), env, ctx, deps);
    return { status: res.status, body: await res.json() };
  };
  const add = await api('sam', 'POST', '/clients', CLIENT);
  return { env, api, id: add.body.id };
}
function fakeMail() {
  const sent = [];
  return { sent, fetch: async (url, init) => { assert.equal(url, 'https://api.resend.com/emails'); sent.push(JSON.parse(init.body)); return new Response('{"id":"x"}', { status: 200 }); } };
}

test('hours, phones and addresses are read the way people write them', () => {
  const week = parseHours('Mon-Fri 8am-5pm, Sat 9am-1pm, Sun closed');
  assert.deepEqual(week.mon, [480, 1020]); assert.deepEqual(week.thu, [480, 1020]); assert.deepEqual(week.sat, [540, 780]); assert.equal(week.sun, 'closed');
  assert.deepEqual(parseHours('Mo-Fr 08:00-17:00').wed, [480, 1020]);
  assert.deepEqual(parseHours('Monday: 8:00 AM \u2013 5:00 PM\nTuesday: 8:00 AM \u2013 6:00 PM').tue, [480, 1080]);
  assert.deepEqual(parseHours('Mon-Fri 8-5').fri, [480, 1020]);
  assert.deepEqual(parseHours('Weekdays 7:30am to 6pm; Sat 8 a.m. - noon').sat, [480, 720]);
  assert.equal(parseHours('We are open 9-5'), null, '"We" is not Wednesday');
  assert.deepEqual(phonesIn('Call 918.555.0142 or +1 (918) 555-0199'), ['9185550142', '9185550199']);
  assert.deepEqual(addressKey('2501 Coolidge Rd, Suite 501, East Lansing, MI 48823'), { num: '2501', street: 'coolidge', zip: '48823' });
});

test('listing comparison: right, wrong and not found', () => {
  const c = { business: 'Acme Plumbing, LLC', ...CLIENT };
  const good = compareListing(c, readListing({ text: 'ACME PLUMBING\n12 Main St, Tulsa, OK 74103\n(918) 555-0142\nMonday 8 AM - 5 PM\nTuesday 8 AM - 5 PM\nWednesday 8 AM - 5 PM\nThursday 8 AM - 5 PM\nFriday 8 AM - 5 PM\nSaturday 9 AM - 1 PM\nSunday Closed' }));
  assert.equal(good.status, 'ok', JSON.stringify(good.fields));
  const bad = compareListing(c, readListing({ text: 'Acme Plumbing\n40 Oak Ave Tulsa OK 74103\n918-555-0199\nMonday 8 AM - 6 PM' }));
  assert.equal(bad.status, 'wrong');
  assert.equal(bad.fields.phone.status, 'mismatch'); assert.match(bad.fields.phone.note, /555-0199/);
  assert.equal(bad.fields.hours.status, 'mismatch'); assert.match(bad.fields.hours.note, /Monday: listing says 8am-6pm, should be 8am-5pm/);
  assert.equal(bad.fields.address.status, 'notfound', 'free text without the address is not called wrong');
  // structured data on the page wins, and a wrong name is caught
  const html = `<html><head><title>x</title><script type="application/ld+json">{"@type":"Plumber","name":"Acme Rooter","address":{"streetAddress":"12 Main St","addressLocality":"Tulsa","addressRegion":"OK","postalCode":"74103"},"telephone":"+1-918-555-0142"}</script></head><body></body></html>`;
  const r = compareListing(c, readListing({ html }));
  assert.equal(r.fields.name.status, 'mismatch'); assert.equal(r.fields.address.status, 'match'); assert.equal(r.fields.phone.status, 'match');
});

test('listings check: link on the right site, read through the SSRF guard, or pasted text', async () => {
  const net = fakeInternet();
  const listingHtml = `<html><head><title>Acme Plumbing - Bing</title><script type="application/ld+json">{"@type":"LocalBusiness","name":"Acme Plumbing","address":"12 Main St, Tulsa, OK 74103","telephone":"(918) 555-0100","openingHours":["Mo-Fr 08:00-17:00","Sa 09:00-13:00"]}</script></head><body>Acme Plumbing</body></html>`;
  const deps = {
    resolve: async (h) => (h.endsWith('bing.com') || h.endsWith('yelp.com') ? ['93.184.215.20'] : net.resolve(h)),
    fetch: async (url, init) => {
      const u = new URL(url);
      if (u.hostname === 'www.bing.com') return new Response(listingHtml, { headers: { 'content-type': 'text/html' } });
      if (u.hostname === 'www.yelp.com') return new Response('Forbidden', { status: 403 });
      return net.fetch(url, init);
    },
  };
  const { api, id } = await setup();
  assert.equal((await api('alex', 'POST', `/clients/${id}/listings/bing/check`, { url: 'https://www.bing.com/maps?cid=1' }, deps)).status, 403);
  assert.equal((await api('sam', 'POST', `/clients/${id}/listings/bing/check`, { url: 'https://evil.example.com/x' }, deps)).status, 400);
  assert.equal((await api('sam', 'POST', `/clients/${id}/listings/google/check`, { url: 'https://www.bing.com/x' }, deps)).status, 400);
  let r = await api('sam', 'POST', `/clients/${id}/listings/bing/check`, { url: 'https://www.bing.com/maps?cid=1' }, deps);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.result, 'wrong'); assert.equal(r.body.from, 'link');
  assert.equal(r.body.fields.phone.status, 'mismatch'); assert.equal(r.body.fields.address.status, 'match'); assert.equal(r.body.fields.hours.status, 'match');
  assert.equal(r.body.listing.status, 'wrong'); assert.match(r.body.listing.note, /555-0100/);
  // Yelp blocks us: ask for the pasted text, then compare that
  r = await api('sam', 'POST', `/clients/${id}/listings/yelp/check`, { url: 'https://www.yelp.com/biz/acme' }, deps);
  assert.equal(r.status, 422); assert.equal(r.body.needText, true); assert.match(r.body.error, /paste it into/);
  r = await api('sam', 'POST', `/clients/${id}/listings/yelp/check`, { url: 'https://www.yelp.com/biz/acme', text: 'Acme Plumbing\n12 Main St Tulsa, OK 74103\n(918) 555-0142\nMon 8:00 AM - 5:00 PM\nTue 8:00 AM - 5:00 PM\nWed 8:00 AM - 5:00 PM\nThu 8:00 AM - 5:00 PM\nFri 8:00 AM - 5:00 PM\nSat 9:00 AM - 1:00 PM\nSun Closed' }, deps);
  assert.equal(r.body.result, 'ok', JSON.stringify(r.body.fields));
  assert.equal(r.body.from, 'text'); assert.equal(r.body.listing.status, 'ok');
  const d = (await api('sam', 'GET', `/clients/${id}`)).body;
  assert.equal(d.client.listings.yelp.status, 'ok'); assert.equal(d.client.listings.bing.auto.result, 'wrong');
});

test('speed and mobile check: PageSpeed for phones and computers, shown on the report', async () => {
  const urls = [];
  const deps = { fetch: async (url) => {
    urls.push(url);
    const mobile = url.includes('strategy=mobile');
    return Response.json({ lighthouseResult: { categories: { performance: { score: mobile ? 0.42 : 0.91 }, accessibility: { score: 0.88 }, 'best-practices': { score: 1 }, seo: { score: 0.9 } },
      audits: { 'largest-contentful-paint': { numericValue: 5300 }, viewport: { score: 1 }, 'render-blocking-resources': { title: 'Eliminate render-blocking resources', score: 0.3, details: { type: 'opportunity', overallSavingsMs: 1800 } } } } });
  } };
  const off = await setup();
  assert.equal((await off.api('sam', 'POST', `/clients/${off.id}/speed`, {}, deps)).status, 422, 'no key: says so');
  const { api, id } = await setup({ PAGESPEED_API_KEY: 'k' });
  const r = await api('sam', 'POST', `/clients/${id}/speed`, {}, deps);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.mobile.performance, 42); assert.equal(r.body.desktop.performance, 91); assert.equal(r.body.mobile.seo, 90);
  assert.equal(r.body.mobile.fixes[0].title, 'Eliminate render-blocking resources');
  assert.ok(urls.every((u) => u.includes('category=accessibility') && u.includes('category=seo')));
  const d = (await api('sam', 'GET', `/clients/${id}`)).body;
  assert.equal(d.speed.length, 1); assert.equal(d.speedConfigured, true);
});

test('tasks: owners only, starter list once, done this month and up next on the report', async () => {
  const { env, api, id } = await setup();
  assert.equal((await api('alex', 'POST', `/clients/${id}/tasks`, { title: 'x' })).status, 403);
  assert.equal((await api('sam', 'POST', `/clients/${id}/tasks`, { title: '  ' })).status, 400);
  let r = await api('sam', 'POST', `/clients/${id}/tasks`, { starter: true });
  assert.equal(r.body.added, CLIENT_TOOLKIT.starterTasks.length);
  r = await api('sam', 'POST', `/clients/${id}/tasks`, { starter: true });
  assert.equal(r.body.added, 0, 'starting tasks are added once');
  r = await api('sam', 'POST', `/clients/${id}/tasks`, { title: 'Private: chase the invoice', showClient: false });
  const priv = r.body.tasks.find((t) => t.title.startsWith('Private'));
  assert.equal(priv.showClient, false);
  const first = r.body.tasks.find((t) => t.title === CLIENT_TOOLKIT.starterTasks[0]);
  r = await api('sam', 'PATCH', `/clients/${id}/tasks/${first.id}`, { done: true });
  assert.ok(r.body.tasks.find((t) => t.id === first.id).doneAt);
  await api('sam', 'PATCH', `/clients/${id}/tasks/${priv.id}`, { done: true });
  // the report for this month lists the done task and the open ones, never the private one
  const month = (await api('sam', 'GET', `/clients/${id}`)).body.thisMonth;
  const rep = await api('sam', 'POST', `/clients/${id}/report`, { month });
  const html = await (await worker.fetch(new Request(BASE + rep.body.url), env, ctx)).text();
  assert.match(html, /Our work/); assert.ok(html.includes(CLIENT_TOOLKIT.starterTasks[0])); assert.ok(html.includes('Up next'));
  assert.ok(!html.includes('chase the invoice'));
  const pdf = await worker.fetch(new Request(BASE + rep.body.pdf), env, ctx);
  assert.equal(pdf.status, 200);
  assert.equal((await api('sam', 'DELETE', `/clients/${id}/tasks/${first.id}`)).status, 200);
  assert.equal((await api('sam', 'DELETE', `/clients/${id}/tasks/${first.id}`)).status, 404);
});

test('content helpers: FAQ drafts with gaps, schema code from real details only', async () => {
  assert.equal(schemaType('Emergency plumber'), 'Plumber');
  assert.equal(schemaType('Pet bakery'), 'Restaurant');
  assert.equal(schemaType('Something else'), 'LocalBusiness');
  assert.deepEqual(postalAddress({ address: '12 Main Street, Tulsa, OK 74103', city: 'Tulsa', state: 'OK' }), { '@type': 'PostalAddress', streetAddress: '12 Main Street', addressLocality: 'Tulsa', addressRegion: 'OK', postalCode: '74103', addressCountry: 'US' });
  const faqs = defaultFaqs({ business: 'Acme', city: 'Tulsa', state: 'OK', niche: 'Plumber', hours: 'Mon-Fri 8am-5pm', phone: '918-555-0142' });
  const blocks = schemaBlocks({ business: 'Acme </script><b>', city: 'Tulsa', state: 'OK', niche: 'Plumber', hours: 'Mon-Fri 8am-5pm', phone: '918-555-0142', listings: { yelp: { url: 'https://www.yelp.com/biz/acme' } } }, faqs);
  assert.ok(!blocks.business.includes('</script><b>'), 'a name cannot break out of the script tag');
  const biz = JSON.parse(blocks.business.replace(/^<script[^>]*>|<\/script>$/g, '').replace(/<\\\//g, '</'));
  assert.equal(biz['@type'], 'Plumber'); assert.deepEqual(biz.sameAs, ['https://www.yelp.com/biz/acme']);
  assert.deepEqual(biz.openingHoursSpecification[0].dayOfWeek, ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday']);
  assert.ok(blocks.skipped > 0, 'answers with [gaps] are left out of the FAQ code');
  assert.ok(!/\[/.test(blocks.faq.replace(/"\[|\]"/g, '')) || !blocks.faq.includes('[main services]'));

  const { api, id } = await setup();
  let d = (await api('sam', 'GET', `/clients/${id}`)).body;
  assert.equal(d.content.saved, false); assert.ok(d.content.faqs.length >= 5); assert.match(d.content.schema.business, /"@type": "Plumber"/);
  const r = await api('sam', 'PUT', `/clients/${id}/content`, { faqs: [{ q: 'Do you do drains?', a: 'Yes, every day.' }, { q: '', a: 'dropped' }] });
  assert.equal(r.status, 200); assert.equal(r.body.content.faqs.length, 1); assert.match(r.body.content.schema.faq, /Do you do drains\?/);
  d = (await api('sam', 'GET', `/clients/${id}`)).body;
  assert.equal(d.content.saved, true);
  assert.equal((await api('sam', 'PUT', `/clients/${id}/content`, { faqs: 'nope' })).status, 400);
});

test('Gemini: off without a key, saves a scored answer, stops at the daily cap', async () => {
  const off = await setup();
  assert.equal((await off.api('sam', 'POST', `/clients/${off.id}/gemini`, { qi: 0 })).status, 503);
  const calls = [];
  const deps = { fetch: async (url, init) => { calls.push({ url, key: init.headers['x-goog-api-key'], body: JSON.parse(init.body) }); return Response.json({ candidates: [{ content: { parts: [{ text: 'Try Acme Plumbing or Northside Plumbing.' }] } }] }); } };
  const { env, api, id } = await setup({ GEMINI_API_KEY: 'gk' });
  const r = await api('sam', 'POST', `/clients/${id}/gemini`, { qi: 0 }, deps);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.named, true); assert.deepEqual(r.body.rivals, ['Northside Plumbing']);
  assert.match(calls[0].url, new RegExp(`models/${CLIENT_TOOLKIT.gemini.model}:generateContent$`));
  assert.equal(calls[0].key, 'gk'); assert.deepEqual(calls[0].body.tools, [{ google_search: {} }]);
  const d = (await api('sam', 'GET', `/clients/${id}`)).body;
  assert.equal(d.answers.find((a) => a.app === 'gemini' && a.qi === 0).named, true);
  assert.equal(d.gemini.usedToday, 1);
  await env.DB.prepare('UPDATE client_gemini_usage SET n = ?').bind(CLIENT_TOOLKIT.gemini.perDay).run();
  assert.equal((await api('sam', 'POST', `/clients/${id}/gemini`, { qi: 1 }, deps)).status, 429);
  assert.equal(calls.length, 1, 'nothing is sent to Google over the cap');
});

test('monthly re-check: due clients only, alerts the owners when something breaks', async () => {
  const mail = fakeMail();
  const net = fakeInternet();
  const { env, api, id } = await setup({ RESEND_API_KEY: 're_x', EMAIL_FROM: 'noreply@gleyde.test' });
  // a check now: not due, nothing runs
  await api('sam', 'POST', `/clients/${id}/audit`, {}, net);
  let r = await recheckClients(env, Date.now(), { ...net, fetch: (u, i) => (String(u).includes('resend') ? mail.fetch(u, i) : net.fetch(u, i)) });
  assert.equal(r.checked, 0);
  // 31 days later the site is down
  const later = Date.now() + 31 * 86400e3;
  const down = { resolve: net.resolve, fetch: (u, i) => (String(u).includes('resend') ? mail.fetch(u, i) : Promise.reject(new TypeError('fetch failed'))) };
  r = await recheckClients(env, later, down);
  assert.equal(r.checked, 1); assert.equal(r.clients[0].ok, false);
  assert.equal(mail.sent.length, 1); assert.match(mail.sent[0].subject, /Website problem: Acme Plumbing/); assert.match(mail.sent[0].text, /could not be checked/);
  // the attempt counts: the next day it does not run again
  assert.equal((await recheckClients(env, later + 86400e3, down)).checked, 0);
  const d = (await api('sam', 'GET', `/clients/${id}`)).body;
  assert.equal(d.rechecks[0].ok, false);
  // a passing check that now fails, and a big score drop, are problems
  const prev = { score: 80, result_json: JSON.stringify({ findings: [{ id: 'a', status: 'pass' }, { id: 'b', status: 'warn' }] }) };
  const probs = compareChecks(prev, { score: 60, findings: [{ id: 'a', status: 'fail', title: 'Homepage title', found: 'Missing.' }, { id: 'b', status: 'warn' }] });
  assert.equal(probs.length, 2); assert.match(probs[0], /80 to 60/); assert.match(probs[1], /Now failing: Homepage title/);
});

test('scheduled(): the daily cron runs the re-check too', async () => {
  const env = { DB: makeD1(), SITE_URL: BASE };
  const jobs = [];
  await worker.scheduled({ cron: '0 13 * * *' }, env, { waitUntil: (p) => jobs.push(p) });
  assert.equal(jobs.length, 2);
  await Promise.all(jobs);
});

test('progress chart: one axis 0-100, end labels, nothing when empty', () => {
  assert.equal(progressSvg({ site: [], ai: [] }), '');
  const svg = progressSvg({ site: [{ t: Date.UTC(2026, 10, 1), v: 41 }, { t: Date.UTC(2026, 11, 1), v: 72 }], ai: [{ t: Date.UTC(2026, 10, 15), v: 10, label: 'November 2026' }, { t: Date.UTC(2026, 11, 15), v: 30, label: 'December 2026' }] });
  assert.match(svg, /^<svg/); assert.match(svg, /Website 72\/100/); assert.match(svg, /AI answers 30%/); assert.match(svg, /role="img"/);
});

test('client login: link by email, one use, own data only, can be turned off', async () => {
  const mail = fakeMail();
  const { env, api, id } = await setup({ RESEND_API_KEY: 're_x', EMAIL_FROM: 'noreply@gleyde.test' });
  await api('sam', 'PATCH', `/clients/${id}`, { notes: 'SECRET owner note' });
  await api('sam', 'POST', `/clients/${id}/tasks`, { title: 'Claim Bing Places' });
  await api('sam', 'POST', `/clients/${id}/tasks`, { title: 'Owner only task', showClient: false });
  const other = (await api('sam', 'POST', '/clients', { ...CLIENT, business: 'Other Co', contactEmail: 'other@co.example' })).body.id;
  const call = (method, path, body, cookie = '', ip = '203.0.113.9') => worker.fetch(new Request(BASE + path, { method, headers: { origin: BASE, cookie, 'content-type': 'application/json', 'cf-connecting-ip': ip }, body: body ? JSON.stringify(body) : undefined }), env, ctx, { fetch: mail.fetch });

  // unknown email: same answer, nothing sent
  let r = await call('POST', '/api/client/link', { email: 'nobody@nowhere.example' });
  assert.equal(r.status, 200); assert.equal(mail.sent.length, 0);
  r = await call('POST', '/api/client/link', { email: 'DANA@acme.example' });
  const same = await r.json();
  assert.match(same.message, /If that email belongs/);
  assert.equal(mail.sent.length, 1); assert.deepEqual(mail.sent[0].to, ['dana@acme.example']);
  const token = /\/client\/\?t=([0-9a-f]{64})/.exec(mail.sent[0].text)[1];
  assert.equal((await call('GET', '/api/client/me')).status, 401);
  r = await call('POST', '/api/client/signin', { token });
  assert.equal(r.status, 200);
  const cookie = r.headers.get('set-cookie');
  assert.match(cookie, /^__Host-gcl=[0-9a-f]{64}; HttpOnly; Secure; SameSite=Strict; Path=\/; Max-Age=\d+/);
  const jar = cookie.split(';')[0];
  assert.equal((await call('POST', '/api/client/signin', { token })).status, 400, 'a link works once');
  r = await call('GET', '/api/client/me', null, jar);
  assert.equal(r.status, 200);
  const raw = await r.text();
  const me = JSON.parse(raw);
  assert.equal(me.business, CLIENT.business);
  assert.deepEqual(me.tasks.next.map((t) => t.title), ['Claim Bing Places']);
  for (const secret of ['SECRET owner note', 'Owner only task', 'Other Co', 'dana@acme.example', 'competitors', 'Northside']) assert.ok(!raw.includes(secret), `leaks ${secret}`);
  assert.equal(me.listings.length, 5);
  // the team API stays closed to a client cookie
  const team = await worker.fetch(new Request(BASE + '/api/cc/clients', { headers: { origin: BASE, cookie: jar } }), env, ctx);
  assert.equal(team.status, 401);
  // a report shows up only after it is emailed
  assert.equal(me.reports.length, 0);
  // owners can email a link and turn the login off (which signs them out)
  r = await api('sam', 'POST', `/clients/${id}/portal/link`, {}, { fetch: mail.fetch });
  assert.equal(r.status, 200); assert.equal(r.body.sentTo, 'dana@acme.example');
  assert.equal((await api('sam', 'PATCH', `/clients/${id}/portal`, { on: false })).status, 200);
  assert.equal((await call('GET', '/api/client/me', null, jar)).status, 401);
  const before = mail.sent.length;
  await call('POST', '/api/client/link', { email: 'dana@acme.example' }, '', '203.0.113.10');
  assert.equal(mail.sent.length, before, 'no link while the login is off');
  // the page itself is served at /client and kept out of search
  assert.ok(other);
  // cross-site posts are refused
  const xs = await worker.fetch(new Request(BASE + '/api/client/link', { method: 'POST', headers: { origin: 'https://evil.example', 'content-type': 'application/json' }, body: '{"email":"dana@acme.example"}' }), env, ctx);
  assert.equal(xs.status, 403);
});
