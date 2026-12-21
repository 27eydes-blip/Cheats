// Owners' Future page (src/cc/future.js): an ordered to-do list, split into Free and Paid, with steps.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';
import { hashPassword } from '../src/cc/auth.js';
import { makeD1, acceptTerms } from './d1shim.js';

const BASE = 'https://visibility.test';
const ctx = { waitUntil: () => {} };
const PW = 'correct horse battery staple';

async function setup() {
  const env = { DB: makeD1(), SITE_URL: BASE };
  const h = await hashPassword(PW);
  const add = (email, name, role) => env.DB.prepare('INSERT INTO users (email, name, role, pass_hash, salt, created_at) VALUES (?, ?, ?, ?, ?, ?)').bind(email, name, role, h.hash, h.salt, Date.now()).run();
  await add('sam@gleyde.test', 'Sam Eyde III', 'admin');
  await add('tristan@gleyde.test', 'Tristan Kerr', 'admin');
  await add('alex@gleyde.test', 'Alex Caller', 'caller');
  const cookies = {};
  for (const who of ['sam', 'tristan', 'alex']) {
    const r = await worker.fetch(new Request(BASE + '/api/cc/login', { method: 'POST', headers: { 'content-type': 'application/json', origin: BASE, 'cf-connecting-ip': '192.0.2.' + who.length }, body: JSON.stringify({ email: `${who}@gleyde.test`, password: PW }) }), env, ctx);
    assert.equal(r.status, 200, who);
    cookies[who] = r.headers.get('set-cookie').split(';')[0];
  }
  const api = async (who, method, path, body) => {
    const headers = { origin: BASE, cookie: cookies[who] || '' };
    if (body !== undefined) headers['content-type'] = 'application/json';
    const res = await worker.fetch(new Request(BASE + '/api/cc' + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }), env, ctx);
    return { status: res.status, body: await res.json() };
  };
  return { env, api };
}
const names = async (api, kind) => (await api('sam', 'GET', '/future')).body.tasks.filter((t) => !t.doneAt && (!kind || t.kind === kind)).map((t) => t.name);

test('future: callers never reach the list', async () => {
  const { api } = await setup();
  const made = await api('sam', 'POST', '/future', { name: 'Secret plan' });
  const id = made.body.id;
  for (const [m, path, body] of [['GET', '/future'], ['GET', '/future?as=caller'], ['POST', '/future', { name: 'x' }], ['PATCH', `/future/${id}`, { name: 'y' }], ['POST', `/future/${id}/move`, { dir: 'up' }], ['DELETE', `/future/${id}`], ['POST', `/future/${id}/steps`, { name: 's' }]]) {
    assert.equal((await api('alex', m, path, body)).status, 403, `${m} ${path}`);
  }
  assert.equal((await api('nobody', 'GET', '/future')).status, 401);
});

test('future: only the name is required; free or paid; every other box optional', async () => {
  const { api } = await setup();
  assert.equal((await api('sam', 'POST', '/future', { name: '  ' })).status, 400);
  assert.equal((await api('sam', 'POST', '/future', { name: 'X', kind: 'cheap' })).status, 400);
  assert.equal((await api('sam', 'POST', '/future', { name: 'X', cost: 5 })).status, 400);
  const a = await api('sam', 'POST', '/future', { name: 'Make a Google Business Profile' });
  assert.equal(a.status, 200);
  const b = await api('tristan', 'POST', '/future', { name: 'Hire a CPA', kind: 'paid', details: 'Year-end taxes', why: 'Partnership return', cost: '$1,500 once', who: 'Tristan', timing: 'January', timeNeeded: '2 weeks', needs: 'Bank statements', tools: 'QuickBooks', links: 'https://example.com', notes: 'Ask Sam' });
  assert.equal(b.status, 200);
  const d = (await api('sam', 'GET', '/future')).body;
  assert.deepEqual(d.tasks.map((t) => [t.name, t.kind]), [['Make a Google Business Profile', 'free'], ['Hire a CPA', 'paid']]);
  const cpa = d.tasks[1];
  assert.equal(cpa.cost, '$1,500 once'); assert.equal(cpa.timeNeeded, '2 weeks'); assert.equal(cpa.createdBy, 'Tristan Kerr');
  assert.ok(d.fields.length >= 8 && d.fields.every((f) => f.key && f.label));
  // edit, and blanking a box clears it
  assert.equal((await api('sam', 'PATCH', `/future/${cpa.id}`, { kind: 'free', notes: '' })).status, 200);
  const after = (await api('sam', 'GET', '/future')).body.tasks[1];
  assert.equal(after.kind, 'free'); assert.equal(after.notes, ''); assert.equal(after.cost, '$1,500 once');
  assert.equal((await api('sam', 'PATCH', `/future/${cpa.id}`, { name: '' })).status, 400);
});

test('future: order, top, moving within Free or Paid keeps every list in step', async () => {
  const { api } = await setup();
  for (const [name, kind] of [['A', 'free'], ['B', 'paid'], ['C', 'free'], ['D', 'paid']]) await api('sam', 'POST', '/future', { name, kind });
  await api('sam', 'POST', '/future', { name: 'Z', kind: 'free', top: true });
  assert.deepEqual(await names(api), ['Z', 'A', 'B', 'C', 'D']);
  const id = async (n) => (await api('sam', 'GET', '/future')).body.tasks.find((t) => t.name === n).id;
  await api('sam', 'POST', `/future/${await id('C')}/move`, { dir: 'up', kind: 'free' }); // past B (paid) to swap with A
  assert.deepEqual(await names(api, 'free'), ['Z', 'C', 'A']);
  assert.deepEqual(await names(api, 'paid'), ['B', 'D']);
  await api('sam', 'POST', `/future/${await id('D')}/move`, { dir: 'up' });
  assert.deepEqual(await names(api), ['Z', 'C', 'B', 'D', 'A']);
  const before = await names(api);
  assert.equal((await api('sam', 'POST', `/future/${await id(before[0])}/move`, { dir: 'up' })).body.message, 'Already first.');
  assert.equal((await api('sam', 'POST', `/future/${await id('A')}/move`, { dir: 'sideways' })).status, 400);
  // done tasks leave the lists and come back
  await api('sam', 'PATCH', `/future/${await id('Z')}`, { done: true });
  assert.ok(!(await names(api)).includes('Z'));
  const z = (await api('sam', 'GET', '/future')).body.tasks.find((t) => t.name === 'Z');
  assert.ok(z.doneAt); assert.equal(z.doneBy, 'Sam Eyde III');
  await api('sam', 'PATCH', `/future/${z.id}`, { done: false });
  assert.equal((await names(api))[0], 'Z');
});

test('future: a bigger task holds its own steps', async () => {
  const { api, env } = await setup();
  const r = await api('sam', 'POST', '/future', { name: 'Launch ads', kind: 'paid', steps: ['Pick a budget', '', 'Write the ads'] });
  const tid = r.body.id;
  let t = (await api('sam', 'GET', '/future')).body.tasks[0];
  assert.deepEqual(t.steps.map((s) => s.name), ['Pick a budget', 'Write the ads']);
  assert.equal((await api('sam', 'POST', `/future/${tid}/steps`, { name: '  ' })).status, 400);
  await api('tristan', 'POST', `/future/${tid}/steps`, { name: 'Check results' });
  t = (await api('sam', 'GET', '/future')).body.tasks[0];
  const [s1, s2, s3] = t.steps;
  assert.equal(s3.name, 'Check results');
  await api('sam', 'PATCH', `/future/${tid}/steps/${s1.id}`, { done: true });
  await api('sam', 'POST', `/future/${tid}/steps/${s3.id}/move`, { dir: 'up' });
  await api('sam', 'PATCH', `/future/${tid}/steps/${s2.id}`, { name: 'Write three ads' });
  t = (await api('sam', 'GET', '/future')).body.tasks[0];
  assert.deepEqual(t.steps.map((s) => [s.name, Boolean(s.doneAt)]), [['Pick a budget', true], ['Check results', false], ['Write three ads', false]]);
  // a step can't be reached through another task
  const other = (await api('sam', 'POST', '/future', { name: 'Other' })).body.id;
  assert.equal((await api('sam', 'DELETE', `/future/${other}/steps/${s1.id}`)).status, 404);
  assert.equal((await api('sam', 'DELETE', `/future/${tid}/steps/${s1.id}`)).status, 200);
  assert.equal((await api('sam', 'POST', '/future', { name: 'Too many', steps: Array.from({ length: 101 }, (_, i) => `s${i}`) })).status, 400);
  // deleting a task deletes its steps
  assert.equal((await api('sam', 'DELETE', `/future/${tid}`)).status, 200);
  assert.equal((await env.DB.prepare('SELECT COUNT(*) AS n FROM future_steps WHERE task_id = ?').bind(tid).first()).n, 0);
  assert.equal((await api('sam', 'DELETE', `/future/${tid}`)).status, 404);
});

// ---------- Clients need (src/cc/client-needs.js) ----------
import { needsFor, syncClientNeeds } from '../src/cc/client-needs.js';
import { monthOf, prevMonth } from '../src/cc/clients.js';

test('clients need: callers never reach it', async () => {
  const { api } = await setup();
  assert.equal((await api('alex', 'GET', '/future/clients')).status, 403);
  assert.equal((await api('nobody', 'GET', '/future/clients')).status, 401);
});

test('clients need: this month\'s work is added by itself, once, for owners only, and ticked off when done', async () => {
  const { env, api } = await setup();
  const add = await api('sam', 'POST', '/clients', { business: 'Acme Plumbing', website: 'acme.example', city: 'Lansing', state: 'MI', niche: 'plumber' });
  assert.equal(add.status, 201);
  const id = add.body.id;
  // a client since last month, so last month's report is due
  const lastMonth = Date.now() - 40 * 86400e3;
  await env.DB.prepare('UPDATE clients SET created_at = ? WHERE id = ?').bind(lastMonth, id).run();
  let d = (await api('sam', 'GET', '/future/clients')).body;
  assert.equal(d.ok, true);
  const titles = () => d.clients[0].tasks.map((t) => t.title);
  assert.ok(titles().some((t) => /run the website check/.test(t)), titles().join(' | '));
  assert.ok(titles().some((t) => /^Send the .* report$/.test(t)));
  assert.ok(titles().some((t) => /contact email/.test(t)));
  // a Starter-style client (no AI answers or listings tracked yet) gets neither of those tasks
  assert.ok(!titles().some((t) => /AI answers|listings/.test(t)));
  assert.ok(d.clients[0].tasks.every((t) => t.auto && !t.clientSees), 'added tasks are owners-only');
  // once AI answers are pasted for them, this month's AI answers are on the list too
  assert.equal((await api('sam', 'PUT', `/clients/${id}/answers`, { month: monthOf(), app: 'chatgpt', qi: 0, answer: 'Acme Plumbing is great.' })).status, 200);
  d = (await api('sam', 'GET', '/future/clients')).body;
  assert.ok(titles().some((t) => /paste the AI answers/.test(t)), titles().join(' | '));
  const n = d.open;
  // asking again adds nothing new
  d = (await api('sam', 'GET', '/future/clients')).body;
  assert.equal(d.open, n);
  // the work gets done: contact email added, last month's report sent -> ticked off by themselves
  await api('sam', 'PATCH', `/clients/${id}`, { business: 'Acme Plumbing', website: 'acme.example', city: 'Lansing', state: 'MI', niche: 'plumber', contactEmail: 'owner@acme.example' });
  await env.DB.prepare('INSERT INTO client_reports (client_id, month, token, sent_to, sent_at, created_at) VALUES (?, ?, ?, ?, ?, ?)').bind(id, prevMonth(monthOf()), 'tok', 'owner@acme.example', Date.now(), Date.now()).run();
  d = (await api('sam', 'GET', '/future/clients')).body;
  assert.ok(!titles().some((t) => /contact email|^Send the/.test(t)), titles().join(' | '));
  // an owner deletes an added task: it does not come back
  const check = d.clients[0].tasks.find((t) => /website check/.test(t.title));
  assert.equal((await api('sam', 'DELETE', `/clients/${id}/tasks/${check.id}`)).status, 200);
  d = (await api('sam', 'GET', '/future/clients')).body;
  assert.ok(!titles().some((t) => /website check/.test(t)));
  // an owner's own task shows too, and Done ticks it off
  const own = await api('tristan', 'POST', `/clients/${id}/tasks`, { title: 'Ask for new photos', showClient: false });
  assert.equal(own.status, 201);
  d = (await api('sam', 'GET', '/future/clients')).body;
  const mine = d.clients[0].tasks.find((t) => t.title === 'Ask for new photos');
  assert.equal(mine.auto, false);
  assert.equal((await api('sam', 'PATCH', `/clients/${id}/tasks/${mine.id}`, { done: true })).status, 200);
  d = (await api('sam', 'GET', '/future/clients')).body;
  assert.ok(!titles().includes('Ask for new photos'));
  // paused clients drop off the list
  await api('sam', 'PATCH', `/clients/${id}`, { active: false });
  d = (await api('sam', 'GET', '/future/clients')).body;
  assert.equal(d.clients.length, 0);
  assert.deepEqual(await syncClientNeeds(env), { added: 0, ticked: 0 });
});

test('clients need: AI answers and listings only for clients we track them for', () => {
  const now = Date.now(), m = monthOf(now);
  const base = { id: 1, business: 'A', website: 'a.example', contact_email: 'a@a.example', questions: '["q1","q2"]', apps: '["chatgpt"]', listings: '{}', competitors: '[]', created_at: now };
  const facts = { now, auditMonths: new Set(), answered: 0, everAnswered: false, reportSent: false };
  const keys = (c, f) => needsFor(c, f).filter((x) => !x.done).map((x) => x.key.split(':')[0]);
  assert.deepEqual(keys(base, facts), ['check']);
  assert.deepEqual(keys(base, { ...facts, everAnswered: true }), ['check', 'ai']);
  const listed = { ...base, listings: JSON.stringify({ bing: { status: 'ok', checkedAt: now - 40 * 86400e3 } }) };
  assert.deepEqual(keys(listed, facts), ['check', 'listings']);
  assert.ok(needsFor(base, { ...facts, auditMonths: new Set([m]) }).find((x) => x.key === `check:${m}`).done);
  assert.ok(needsFor({ ...base, questions: '["q1","q2"]' }, { ...facts, everAnswered: true, answered: 2 }).find((x) => x.key.startsWith('ai:')).done);
});
