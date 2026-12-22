import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';
import { hashPassword } from '../src/cc/auth.js';
import { topUp, returnToPool, poolRow, poolRank, githubJobOk } from '../src/cc/autofill.js';
import { LEAD_AUTOFILL } from '../src/config.js';
import { makeD1, acceptTerms } from './d1shim.js';

const BASE = 'https://visibility.test';
const TOKEN = 'x'.repeat(40);
const ctx = { waitUntil: (p) => p };
const PW = 'correct horse battery staple';

async function setup() {
  const env = { DB: makeD1(), SITE_URL: BASE, LEADS_SYNC_TOKEN: TOKEN };
  const h = await hashPassword(PW);
  const add = (email, name, role) => env.DB.prepare('INSERT INTO users (email, name, role, pass_hash, salt, created_at) VALUES (?, ?, ?, ?, ?, ?)').bind(email, name, role, h.hash, h.salt, Date.now()).run();
  await add('sam@gleyde.test', 'Sam Eyde III', 'admin');
  await add('alex@gleyde.test', 'Alex Caller', 'caller');
  await add('bo@gleyde.test', 'Bo Caller', 'caller');
  await acceptTerms(env);
  const cookies = {};
  for (const who of ['sam', 'alex', 'bo']) {
    const r = await worker.fetch(new Request(BASE + '/api/cc/login', { method: 'POST', headers: { 'content-type': 'application/json', origin: BASE, 'cf-connecting-ip': '192.0.2.' + who.length }, body: JSON.stringify({ email: `${who}@gleyde.test`, password: PW }) }), env, ctx);
    cookies[who] = r.headers.get('set-cookie').split(';')[0];
  }
  const api = async (who, method, path, body) => {
    const headers = { origin: BASE, cookie: cookies[who] || '' };
    if (body !== undefined) headers['content-type'] = 'application/json';
    const res = await worker.fetch(new Request(BASE + '/api/cc' + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }), env, ctx);
    return { status: res.status, body: await res.json() };
  };
  const sync = async (body, token = TOKEN) => {
    const res = await worker.fetch(new Request(BASE + '/api/leads-sync', { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: JSON.stringify(body) }), env, ctx);
    return { status: res.status, body: await res.json() };
  };
  return { env, api, sync };
}

const biz = (i, niche = 'dentists', extra = {}) => ({ id: `p${i}`, niche, business: `Smile ${i}`, phone: `+1313555${String(1000 + i).slice(-4)}`, city: 'Detroit', state: 'MI', confidence: 0.9 - i / 1000, website: `https://smile${i}.example`, ...extra });

test('pool rows: bad niche, phone or name are dropped; websites must be http(s)', () => {
  const t = 1;
  assert.equal(poolRow(biz(1, 'Astronauts'), t), null);
  assert.equal(poolRow(biz(1, 'Dentists', { phone: '+44 20 7946 0000' }), t), null);
  assert.equal(poolRow(biz(1, 'Dentists', { business: ' ' }), t), null);
  const r = poolRow(biz(1, 'dentists', { website: 'javascript:alert(1)' }), t);
  assert.equal(r.niche, 'Dentists'); assert.equal(r.phone_norm, '3135551001'); assert.equal(r.website, null); assert.equal(r.ext_id, 'overture:p1');
});

test('sync needs the token; top-up fills each niche caller to perCaller, skips DNC and known numbers, never repeats', async () => {
  const { env, api, sync } = await setup();
  assert.equal((await sync({ businesses: [] }, 'wrong'.repeat(10))).status, 401);
  assert.equal((await sync({ businesses: [] }, '')).status, 401);
  assert.equal((await worker.fetch(new Request(BASE + '/api/leads-sync', { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${TOKEN}` }, body: '{}' }), { ...env, LEADS_SYNC_TOKEN: undefined }, ctx)).status, 401);

  const n = LEAD_AUTOFILL.perCaller + 15;
  const list = Array.from({ length: n }, (_, i) => biz(i));
  list.push(biz(900, 'Plumbers'), { ...biz(901), phone: 'nope' });
  const s = await sync({ businesses: list });
  assert.equal(s.status, 200); assert.equal(s.body.saved, n + 1); assert.equal(s.body.skipped, 1);
  // a resend updates, it does not duplicate
  assert.equal((await sync({ businesses: list.slice(0, 3) })).status, 200);
  assert.equal(await env.DB.prepare('SELECT COUNT(*) n FROM lead_pool').first('n'), n + 1);

  // one pool number is on the DNC list, another is already a lead
  await env.DB.prepare("INSERT INTO dnc (phone_norm, reason, created_at) VALUES ('3135551000', 'test', 1)").run();
  await env.DB.prepare("INSERT INTO leads (created_at, updated_at, business, phone, phone_norm, status) VALUES (1, 1, 'Known', 'x', '3135551001', 'Called')").run();

  // giving Alex the niche fills the list right away
  const set = await api('sam', 'PATCH', '/users/2', { niche: 'Dentists' });
  assert.equal(set.status, 200); assert.equal(set.body.assigned, LEAD_AUTOFILL.perCaller);
  const mine = await env.DB.prepare("SELECT phone_norm, industry, source, timezone FROM leads WHERE assigned_to = 2 AND status = 'New'").all();
  assert.equal(mine.results.length, LEAD_AUTOFILL.perCaller);
  assert.ok(mine.results.every((l) => l.industry === 'Dentists' && l.source === 'auto' && l.timezone === 'America/Detroit'));
  assert.ok(!mine.results.some((l) => l.phone_norm === '3135551000' || l.phone_norm === '3135551001'), 'DNC and known numbers skipped');

  // nothing more while the list is full; after calls, the caller's next visit tops it up again
  assert.equal((await topUp(env)).added, 0);
  await env.DB.prepare("UPDATE leads SET status = 'Called' WHERE id IN (SELECT id FROM leads WHERE assigned_to = 2 AND status = 'New' LIMIT 5)").run();
  assert.equal((await api('alex', 'GET', '/leads')).status, 200);
  assert.equal(await env.DB.prepare("SELECT COUNT(*) n FROM leads WHERE assigned_to = 2 AND status = 'New'").first('n'), LEAD_AUTOFILL.perCaller);
  const phones = (await env.DB.prepare('SELECT phone_norm FROM leads WHERE phone_norm IS NOT NULL').all()).results.map((r) => r.phone_norm);
  assert.equal(new Set(phones).size, phones.length, 'no number is handed out twice');

  // a caller with a niche outside the list gets nothing automatic; admins see the pool summary
  await api('sam', 'PATCH', '/users/3', { niche: 'Astronauts' });
  assert.equal(await env.DB.prepare('SELECT COUNT(*) n FROM leads WHERE assigned_to = 3').first('n'), 0);
  const ni = await api('sam', 'GET', '/niches');
  assert.equal(ni.body.autofill.niches.find((x) => x.name === 'Plumbers').waiting, 1);
  assert.equal((await api('alex', 'GET', '/niches')).status, 403);

  // removing businesses the new pull no longer lists forgets unused ones but keeps ones already handed out
  const used = (await env.DB.prepare('SELECT ext_id FROM lead_pool WHERE used_at IS NOT NULL LIMIT 1').first('ext_id'));
  const rm = await sync({ remove: ['overture:p900', used, 'overture:nope'] });
  assert.equal(rm.status, 200); assert.equal(rm.body.removed, 1);
  assert.ok(await env.DB.prepare('SELECT 1 FROM lead_pool WHERE ext_id = ?').bind(used).first());
  assert.equal((await api('sam', 'GET', '/niches')).body.autofill.niches.find((x) => x.name === 'Plumbers').waiting, 0, 'counts follow removals');
  assert.equal((await sync({ remove: 'x' })).status, 400);
  const done = await sync({ done: true });
  assert.equal(done.status, 200); assert.equal(done.body.added, 0);
});

test('nationwide pool: nearest to home first, then best listing; counts kept without recounting; list pages', async (t) => {
  // this test is about the order across the whole country, so every state is handed out while it runs
  const states = LEAD_AUTOFILL.handOutStates;
  LEAD_AUTOFILL.handOutStates = null;
  t.after(() => { LEAD_AUTOFILL.handOutStates = states; });
  const { env, api, sync } = await setup();
  const ring = LEAD_AUTOFILL.ringMiles;
  assert.ok(poolRank(0, 0.95) < poolRank(0, 0.75), 'same ring: better listing first');
  assert.ok(poolRank(ring - 1, 0.7) < poolRank(ring, 0.99), 'nearer ring wins over a better listing');
  assert.ok(poolRank(500, 0.7) < poolRank(NaN, 1), 'no distance goes last');
  const far = Array.from({ length: LEAD_AUTOFILL.perCaller }, (_, i) => biz(i, 'Dentists', { state: 'CA', city: 'Fresno', miles: 2000 + i, confidence: 0.99 }));
  const near = Array.from({ length: 10 }, (_, i) => biz(100 + i, 'Dentists', { miles: 3 + i, confidence: 0.71, h: `h${i}` }));
  const s = await sync({ businesses: [...far, ...near, biz(300, 'Dentists', { state: 'M' })] });
  assert.equal(s.body.saved, far.length + near.length, 'a state must be two letters');
  assert.ok('dbBytes' in s.body);
  assert.equal((await api('sam', 'GET', '/niches')).body.autofill.niches.find((x) => x.name === 'Dentists').waiting, far.length + near.length);
  await sync({ businesses: near.slice(0, 2) }); // a resend is not counted twice
  assert.equal((await api('sam', 'GET', '/leads?niche=Dentists')).body.waiting, far.length + near.length);

  await api('sam', 'PATCH', '/users/2', { niche: 'Dentists' });
  const mine = (await env.DB.prepare('SELECT business, state, timezone FROM leads WHERE assigned_to = 2 ORDER BY id').all()).results;
  assert.equal(mine.length, LEAD_AUTOFILL.perCaller);
  assert.deepEqual(mine.slice(0, 10).map((l) => l.business), near.map((b) => b.business), 'the 10 nearby ones come first');
  assert.equal(mine[10].timezone, 'America/Los_Angeles');
  assert.equal((await api('sam', 'GET', '/niches')).body.autofill.niches.find((x) => x.name === 'Dentists').waiting, 10);
  const pool = await api('sam', 'GET', '/pool?niche=dentists');
  assert.equal(pool.body.total, 10); assert.equal(pool.body.businesses[0].miles, 2040);

  // the job reads what the pool holds, with fingerprints, in id order
  const page = await sync({ list: true, after: '' });
  assert.equal(page.status, 200); assert.equal(page.body.rows.length, far.length + near.length); assert.equal(page.body.more, false);
  assert.deepEqual(page.body.rows.find(([id]) => id === 'overture:p100'), ['overture:p100', 'h0']);
  assert.deepEqual((await sync({ list: true, after: 'overture:p1' })).body.rows.map(([id]) => id).slice(0, 2), ['overture:p10', 'overture:p100']);

  // a full recount agrees with the running counts
  await env.DB.prepare('DELETE FROM lead_pool_stats').run();
  await sync({ done: true, recount: true });
  assert.equal(await env.DB.prepare("SELECT waiting FROM lead_pool_stats WHERE niche = 'Dentists'").first('waiting'), 10);
});

test('only businesses in the hand-out states reach a caller; a niche on hold hands out nothing and cannot be picked', async () => {
  const { env, api, sync } = await setup();
  assert.deepEqual(LEAD_AUTOFILL.handOutStates, ['MI', 'OH', 'IN', 'IL', 'WI'], 'Michigan and the states around it');
  // nearest first would hand out the two Pennsylvania businesses before the Ohio and Wisconsin ones
  const s = await sync({ businesses: [
    biz(1, 'Plumbers', { state: 'PA', city: 'Erie', miles: 5 }), biz(2, 'Plumbers', { state: 'OH', city: 'Toledo', miles: 60 }),
    biz(3, 'Plumbers', { state: 'pa', city: 'Erie', miles: 6 }), biz(4, 'Plumbers', { state: 'WI', city: 'Racine', miles: 250 }),
    biz(5, 'Plumbers', { miles: 10 }), // biz() makes Michigan businesses by default
    biz(6, 'Barbers', { miles: 1 }), biz(7, 'Barbers', { miles: 2 }),
  ] });
  assert.equal(s.body.saved, 7, 'the pool itself still takes every state');
  assert.equal((await api('alex', 'PUT', '/me/niche', { niche: 'Plumbers' })).status, 200);
  const mine = (await env.DB.prepare('SELECT state FROM leads WHERE assigned_to = 2 ORDER BY id').all()).results.map((l) => l.state).sort();
  assert.deepEqual(mine, ['MI', 'OH', 'WI'], 'no Pennsylvania business was handed out');
  assert.equal(await env.DB.prepare("SELECT COUNT(*) n FROM lead_pool WHERE used_at IS NULL AND upper(state) = 'PA'").first('n'), 2, 'they wait in the pool');

  // Barbers is on hold: callers and owners cannot pick it, and its businesses stay in the pool
  const hold = LEAD_AUTOFILL.niches.find((n) => n.name === 'Barbers').hold;
  assert.match(hold, /On hold/);
  const pick = await api('bo', 'PUT', '/me/niche', { niche: 'Barbers' });
  assert.equal(pick.status, 409); assert.match(pick.body.error, /on hold/);
  assert.doesNotMatch(pick.body.error, /config\.js/, 'callers are not told about the code');
  const own = await api('sam', 'PATCH', '/users/3', { niche: 'Barbers' });
  assert.equal(own.status, 409); assert.match(own.body.error, /on hold/);
  // someone already in a niche that is put on hold: nothing more is handed out and nothing is called
  await env.DB.prepare("INSERT INTO caller_niches (user_id, niche) VALUES (3, 'Barbers')").run();
  const { topUp } = await import('../src/cc/autofill.js');
  assert.equal((await topUp(env, 3)).added, 0);
  assert.equal(await env.DB.prepare('SELECT COUNT(*) n FROM leads WHERE assigned_to = 3').first('n'), 0);
  const me = (await api('bo', 'GET', '/me')).body.user;
  assert.equal(me.niche, null, 'the page sends them to the niche picker');
  assert.equal(me.heldNiche, 'Barbers');
  const next = await api('bo', 'GET', '/caller/next');
  assert.equal(next.body.lead, null); assert.match(next.body.message, /on hold/);
  const list = (await api('bo', 'GET', '/me/niches')).body;
  assert.equal(list.held, true);
  const barbers = list.niches.find((n) => n.name === 'Barbers');
  assert.equal(barbers.open, false); assert.equal(barbers.hold, true);
  // recommended niches are listed first, niches on hold last
  assert.equal(list.niches[0].recommended, true);
  assert.equal(list.niches.at(-1).hold, true);
  assert.ok(list.niches.findIndex((n) => n.hold) > list.niches.findLastIndex((n) => !n.hold), 'every niche on hold comes after every open one');
  // a lead in a niche on hold that someone gave up is not passed to another person still in that niche
  const { assignByNiche } = await import('../src/cc/api.js');
  await env.DB.prepare("INSERT INTO leads (created_at, updated_at, source, business, phone, phone_norm, industry, status) VALUES (0, 0, 'manual', 'Held Barber Shop', '517-555-0199', '5175550199', 'Barbers', 'Callback')").run();
  assert.equal(await assignByNiche(env), 0);
  assert.equal(await env.DB.prepare("SELECT assigned_to FROM leads WHERE business = 'Held Barber Shop'").first('assigned_to'), null);
  // they move to an open niche and carry on
  assert.equal((await api('bo', 'PUT', '/me/niche', { niche: 'Roofers' })).status, 200);
  assert.equal((await api('bo', 'GET', '/me')).body.user.niche, 'Roofers');
  // owners see both flags and the states on the Team page
  const auto = (await api('sam', 'GET', '/niches')).body.autofill;
  assert.deepEqual(auto.handOutStates, LEAD_AUTOFILL.handOutStates);
  assert.equal(auto.niches.find((n) => n.name === 'Barbers').hold, hold);
  assert.equal(auto.niches.find((n) => n.name === 'Dentists').recommended, true);
});

test('the daily cron tops up callers', async () => {
  const { env, sync } = await setup();
  await sync({ businesses: [biz(1, 'Plumbers'), biz(2, 'Plumbers')] });
  await env.DB.prepare("INSERT INTO caller_niches (user_id, niche) VALUES (3, 'plumbers')").run();
  const jobs = []; // the cron starts several jobs: wait for every one
  await worker.scheduled({ cron: '0 13 * * *' }, env, { waitUntil: (p) => { jobs.push(p); } });
  await Promise.all(jobs);
  assert.equal(await env.DB.prepare('SELECT COUNT(*) n FROM leads WHERE assigned_to = 3').first('n'), 2);
});

test('GitHub job sign-in: only this repo leads workflow on main, signed by GitHub, not expired', async () => {
  const { privateKey, publicKey } = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
  const jwk = { ...(await crypto.subtle.exportKey('jwk', publicKey)), kid: 'k1' };
  const fakeFetch = async (u) => { assert.equal(u, 'https://token.actions.githubusercontent.com/.well-known/jwks'); return new Response(JSON.stringify({ keys: [jwk] })); };
  const b64 = (o) => Buffer.from(typeof o === 'string' ? o : JSON.stringify(o)).toString('base64url');
  const g = LEAD_AUTOFILL.github;
  const now = Math.floor(Date.now() / 1000);
  const good = { iss: 'https://token.actions.githubusercontent.com', aud: g.audience, repository: g.repository, ref: 'refs/heads/main', workflow_ref: `${g.repository}/${g.workflow}@refs/heads/main`, iat: now, nbf: now, exp: now + 300 };
  const sign = async (claims, key = privateKey, kid = 'k1') => {
    const body = `${b64({ alg: 'RS256', kid, typ: 'JWT' })}.${b64(claims)}`;
    return `${body}.${Buffer.from(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(body))).toString('base64url')}`;
  };
  assert.equal(await githubJobOk(await sign(good), fakeFetch), true);
  for (const bad of [{ repository: 'someone/else' }, { ref: 'refs/heads/feature' }, { workflow_ref: `${g.repository}/.github/workflows/other.yml@refs/heads/main` }, { aud: 'x' }, { exp: now - 1 }, { iss: 'https://evil.example' }]) {
    assert.equal(await githubJobOk(await sign({ ...good, ...bad }), fakeFetch), false, JSON.stringify(bad));
  }
  const other = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
  assert.equal(await githubJobOk(await sign(good, other.privateKey), fakeFetch), false, 'wrong signer');

  // end to end through the Worker: no LEADS_SYNC_TOKEN needed
  const env = { DB: makeD1(), SITE_URL: BASE };
  const res = await worker.fetch(new Request(BASE + '/api/leads-sync', { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${await sign(good)}` }, body: JSON.stringify({ businesses: [biz(1)] }) }), env, ctx, { fetch: fakeFetch });
  assert.equal(res.status, 200); assert.equal((await res.json()).saved, 1);
});

test('only complete leads reach callers; owners see everything, filter by niche and see the pool', async () => {
  const { env, api, sync } = await setup();
  await sync({ businesses: [biz(1, 'Roofers'), biz(2, 'Roofers', { website: null }), biz(3, 'Roofers', { city: '' }), biz(4, 'Plumbers')] });
  // an older lead with no website, assigned to Alex
  await env.DB.prepare("INSERT INTO leads (created_at, updated_at, business, phone, phone_norm, city, state, industry, status, assigned_to) VALUES (1, 1, 'No Site Roofing', 'x', '3135559999', 'Detroit', 'MI', 'Roofers', 'New', 2)").run();
  await api('sam', 'PATCH', '/users/2', { niche: 'Roofers' });
  const mine = (await env.DB.prepare('SELECT business FROM leads WHERE assigned_to = 2 ORDER BY id').all()).results.map((r) => r.business);
  assert.deepEqual(mine, ['No Site Roofing', 'Smile 1'], 'pool businesses without a website or city are not handed out');

  const toCall = await api('alex', 'GET', '/leads?status=To+call');
  assert.deepEqual(toCall.body.leads.map((l) => l.business), ['Smile 1']); assert.equal(toCall.body.toCall, 1);
  const next = await api('alex', 'GET', '/caller/next');
  assert.equal(next.body.lead.business, 'Smile 1');
  await api('alex', 'GET', `/caller/next?skip=${next.body.lead.id}`);
  const again = await api('alex', 'GET', `/caller/next?skip=${next.body.lead.id}`);
  assert.equal(again.body.lead, null, 'the incomplete lead never comes up to call');

  // owners: All still shows the incomplete lead; niche filter; the pool view
  const all = await api('sam', 'GET', '/leads?niche=roofers');
  assert.equal(all.body.leads.length, 2); assert.equal(all.body.waiting, 2);
  assert.equal((await api('sam', 'GET', '/leads?niche=Plumbers')).body.leads.length, 0);
  const pool = await api('sam', 'GET', '/pool?niche=Plumbers');
  assert.equal(pool.status, 200); assert.equal(pool.body.total, 1); assert.equal(pool.body.businesses[0].phone, '(313) 555-1004');
  assert.equal((await api('sam', 'GET', '/pool?q=smile+2')).body.businesses[0].business, 'Smile 2');
  assert.equal((await api('sam', 'GET', `/pool?${new URLSearchParams({ q: '+1 (313) 555-1004' })}`)).body.total, 1, 'a leading 1 is ignored');
  assert.equal((await api('alex', 'GET', '/pool')).status, 403);
});

test('daily sync limit: the Worker counts adds, changes and removals per UTC day and refuses past maxPerDay', async () => {
  const { env, sync } = await setup();
  const max = LEAD_AUTOFILL.maxPerDay;
  assert.equal((await sync({ quota: true })).body.left, max);
  assert.equal((await sync({ businesses: [biz(1), biz(2)] })).status, 200);
  assert.equal((await sync({ remove: ['overture:p2'] })).status, 200);
  assert.equal((await sync({ quota: true })).body.left, max - 3);
  await env.DB.prepare('UPDATE lead_sync_days SET n = ?').bind(max - 1).run();
  const over = await sync({ businesses: [biz(3), biz(4)] });
  assert.equal(over.status, 429);
  assert.equal(await env.DB.prepare("SELECT COUNT(*) n FROM lead_pool WHERE ext_id IN ('overture:p3', 'overture:p4')").first('n'), 0, 'nothing written past the limit');
  assert.equal((await sync({ businesses: [biz(3)] })).status, 200);
  assert.equal((await sync({ quota: true })).body.left, 0);
  // yesterday's count does not carry over
  await env.DB.prepare("UPDATE lead_sync_days SET day = '2000-01-01'").run();
  assert.equal((await sync({ quota: true })).body.left, max);
});

test('two callers in one niche never get the same business, even when both top up at the same moment', async () => {
  const { env, sync } = await setup();
  const n = LEAD_AUTOFILL.perCaller * 3;
  await sync({ businesses: Array.from({ length: n }, (_, i) => biz(i, 'Dentists')) });
  await env.DB.prepare("INSERT INTO caller_niches (user_id, niche) VALUES (2, 'Dentists'), (3, 'dentists')").run();
  // both open Start calling at once while the morning job runs: all three pick from the same nearest businesses
  await Promise.all([topUp(env, 2), topUp(env, 3), topUp(env)]);
  const rows = (await env.DB.prepare("SELECT assigned_to, phone_norm FROM leads WHERE industry = 'Dentists'").all()).results;
  assert.equal(new Set(rows.map((r) => r.phone_norm)).size, rows.length, 'no number is on two lists');
  // whoever lost the race gets fresh businesses on the next top-up
  await Promise.all([topUp(env, 2), topUp(env, 3)]);
  const after = (await env.DB.prepare("SELECT assigned_to, phone_norm FROM leads WHERE industry = 'Dentists'").all()).results;
  assert.equal(new Set(after.map((r) => r.phone_norm)).size, after.length);
  for (const id of [2, 3]) assert.equal(after.filter((r) => r.assigned_to === id).length, LEAD_AUTOFILL.perCaller);
  // the pool count matches what is really left
  assert.equal(await env.DB.prepare("SELECT waiting FROM lead_pool_stats WHERE niche = 'Dentists'").first('waiting'), n - after.length);
});

test('one business listed twice (two numbers, same name or same website in the same city) goes to one caller only', async () => {
  const { env, sync } = await setup();
  await sync({ businesses: [
    biz(1, 'Dentists', { business: 'Bright Smile Dental', website: 'https://brightsmile.example' }),
    biz(2, 'Dentists', { business: 'Bright Smile Dental, PLLC'.replace(', PLLC', '').toUpperCase(), website: 'https://other.example' }), // same name, other number
    biz(3, 'Dentists', { business: 'Dr. Lee at Bright Smile', website: 'http://www.brightsmile.example/' }), // same website, other name and number
    biz(4, 'Dentists', { business: 'Bright Smile Dental', city: 'Troy', website: 'https://brightsmile-troy.example' }), // same name, other city: a different office
    biz(5, 'Dentists'),
  ] });
  await env.DB.prepare("INSERT INTO caller_niches (user_id, niche) VALUES (2, 'Dentists')").run();
  await topUp(env, 2);
  await env.DB.prepare("INSERT INTO caller_niches (user_id, niche) VALUES (3, 'Dentists')").run();
  await topUp(env, 3);
  const got = (await env.DB.prepare("SELECT business, city FROM leads WHERE industry = 'Dentists' ORDER BY id").all()).results.map((r) => `${r.business} / ${r.city}`);
  assert.deepEqual(got.sort(), ['Bright Smile Dental / Detroit', 'Bright Smile Dental / Troy', 'Smile 5 / Detroit']);
  // the copies are used up, so no later top-up offers them
  assert.equal(await env.DB.prepare('SELECT COUNT(*) n FROM lead_pool WHERE used_at IS NULL').first('n'), 0);
});

// Cloudflare's free plan: past 100,000 row writes in a UTC day every write fails, reads still work
function writesBlocked(db) {
  const LIMIT = 'D1_ERROR: Your account has exceeded D1\'s free tier daily row write limit. Upgrade to a paid plan or wait until tomorrow (midnight UTC) to continue.';
  const writes = (sql) => /^\s*(INSERT|UPDATE|DELETE|REPLACE|CREATE|ALTER|DROP)\b/i.test(sql);
  const wrap = (s) => ({
    bind: (...a) => wrap(s.bind(...a)), first: (c) => s.first(c), all: () => s.all(), raw: () => s.raw(),
    run: async () => { if (writes(s.sql)) throw new Error(LIMIT); return s.run(); }, sql: s.sql, runNow: () => s.runNow(),
  });
  return { ...db, prepare: (sql) => wrap(db.prepare(sql)), batch: async (stmts) => { if (stmts.some((s) => writes(s.sql))) throw new Error(LIMIT); return db.batch(stmts); } };
}

test('out of D1 writes for the day: Leads and Call still open, a save says when saving works again', async () => {
  const { env, api, sync } = await setup();
  await sync({ businesses: Array.from({ length: 5 }, (_, i) => biz(i)) });
  assert.equal((await api('sam', 'PUT', '/me/niche', { niche: 'Dentists' })).status, 200);
  const sam = (await api('sam', 'GET', '/leads?status=To+call')).body.leads.length;
  assert.ok(sam > 0);
  env.DB = writesBlocked(env.DB); // a fresh database handle, like a new Worker instance after the limit is hit
  const leads = await api('sam', 'GET', '/leads?status=To+call');
  assert.equal(leads.status, 200); assert.equal(leads.body.leads.length, sam);
  const next = await api('sam', 'GET', '/caller/next');
  assert.equal(next.status, 200); assert.ok(next.body.lead, 'the best lead still shows');
  assert.match(next.body.saveWarning, /7 PM Eastern/);
  assert.equal((await api('sam', 'GET', '/niches')).status, 200);
  const save = await api('sam', 'POST', `/leads/${next.body.lead.id}/notes`, { body: 'hi' });
  assert.equal(save.status, 503); assert.match(save.body.error, /free daily saves/);
});

test('daily sync limit also counts the rows D1 really wrote (maxWritesPerDay), leaving the rest for the team', async () => {
  const { env, sync } = await setup();
  assert.equal((await sync({ businesses: [biz(1), biz(2)] })).status, 200);
  const w = await env.DB.prepare('SELECT w FROM lead_sync_days').first('w');
  assert.ok(w > 0, 'writes are counted');
  await env.DB.prepare('UPDATE lead_sync_days SET w = ?').bind(LEAD_AUTOFILL.maxWritesPerDay - 10).run();
  assert.equal((await sync({ quota: true })).body.left, 2);
  assert.equal((await sync({ businesses: [biz(3), biz(4), biz(5)] })).status, 429);
  assert.ok(LEAD_AUTOFILL.maxWritesPerDay * 31 <= 25_000_000, 'the lead job stays under half of the 50M row writes a month Workers Paid includes');
  assert.ok(LEAD_AUTOFILL.maxDbMB <= 2500, 'the pool stays under half of the 5 GB stored the plan includes');
});

test('50 at a time: each logged call puts a fresh lead in its place, never more than perCaller uncalled', async () => {
  const { env, api, sync } = await setup();
  const per = LEAD_AUTOFILL.perCaller;
  assert.equal(per, 50);
  await sync({ businesses: Array.from({ length: per * 3 }, (_, i) => biz(i)) });
  assert.equal((await api('sam', 'PATCH', '/users/2', { niche: 'Dentists' })).status, 200);
  const fresh = () => env.DB.prepare("SELECT COUNT(*) n FROM leads WHERE assigned_to = 2 AND status = 'New'").first('n');
  assert.equal(await fresh(), per);
  for (let i = 0; i < per + 5; i++) {
    const id = await env.DB.prepare("SELECT id FROM leads WHERE assigned_to = 2 AND status = 'New' ORDER BY id LIMIT 1").first('id');
    const r = await api('alex', 'POST', `/leads/${id}/outcome`, { outcome: 'no_answer' });
    assert.equal(r.status, 200);
    assert.equal(r.body.refilled, undefined, 'no "new leads" pop-up any more');
    assert.equal(await fresh(), per, 'always exactly 50 uncalled, never more');
  }
  // no extra batch on the 50th call, and topping up again adds nothing
  assert.equal((await topUp(env, 2)).added, 0);
  assert.equal(await env.DB.prepare("SELECT COUNT(*) n FROM leads WHERE assigned_to = 2 AND status = 'No Answer'").first('n'), per + 5, 'follow-ups stay on the list');
});

test('leaving a niche: uncalled automatic leads go back to the pool, not to a "no caller" pile; worked ones stay', async () => {
  const { env, api, sync } = await setup();
  const per = LEAD_AUTOFILL.perCaller;
  await sync({ businesses: [...Array.from({ length: per }, (_, i) => biz(i)), ...Array.from({ length: per }, (_, i) => biz(500 + i, 'Roofers'))] });
  const waiting = async (n) => (await api('sam', 'GET', '/niches')).body.autofill.niches.find((x) => x.name === n).waiting;
  assert.equal((await api('sam', 'PATCH', '/users/2', { niche: 'Dentists' })).status, 200);
  assert.equal(await waiting('Dentists'), 0);
  // one lead called, one with a note: both stay real leads
  const [a, b] = (await env.DB.prepare("SELECT id FROM leads WHERE assigned_to = 2 ORDER BY id LIMIT 2").all()).results.map((r) => r.id);
  assert.equal((await api('alex', 'POST', `/leads/${a}/outcome`, { outcome: 'no_answer' })).status, 200);
  await env.DB.prepare('INSERT INTO notes (lead_id, user_id, body, private, created_at) VALUES (?, 2, ?, 0, ?)').bind(b, 'call back Tuesday', Date.now()).run();
  // switch to Roofers: the untouched dentists go back to the pool
  const r = await api('sam', 'PATCH', '/users/2', { niche: 'Roofers' });
  assert.equal(r.status, 200);
  const dentLeads = (await env.DB.prepare("SELECT id, assigned_to FROM leads WHERE industry = 'Dentists'").all()).results;
  assert.deepEqual(dentLeads.map((l) => l.id).sort((x, y) => x - y), [a, b].sort((x, y) => x - y), 'only the worked ones are still leads');
  assert.ok(dentLeads.every((l) => l.assigned_to === null));
  assert.equal(await waiting('Dentists'), per - 2, 'the rest wait in the pool again');
  assert.equal(await env.DB.prepare("SELECT COUNT(*) n FROM lead_pool WHERE niche = 'Dentists' AND used_at IS NULL").first('n'), per - 2);
  const home = (await api('sam', 'GET', '/home')).body;
  assert.equal(home.actions.unownedLeads, 2, 'only the two worked leads count as "no caller yet"');
  // the next dentist gets those businesses back from the pool
  assert.equal((await api('sam', 'PATCH', '/users/3', { niche: 'Dentists' })).status, 200);
  assert.equal(await env.DB.prepare("SELECT COUNT(*) n FROM leads WHERE assigned_to = 3 AND status = 'New'").first('n'), per - 1, 'the uncalled one with a note plus all 48 back in the pool');
  // a leftover "no caller" pile from before is cleared the same way
  await env.DB.prepare("UPDATE leads SET assigned_to = NULL WHERE assigned_to = 3 AND status = 'New' AND id NOT IN (?)").bind(b).run();
  assert.ok((await returnToPool(env, null)) > 0);
  assert.equal(await env.DB.prepare("SELECT COUNT(*) n FROM leads WHERE assigned_to IS NULL AND status = 'New'").first('n'), 0);
});

test('pool ceiling: a day cap lands the pool exactly on it, and once poolCap is reached the job stops for good', async () => {
  const { env, sync } = await setup();
  assert.equal(LEAD_AUTOFILL.maxPerDay, 100000, 'Tristan 2026-12-18: 100,000 a day');
  assert.equal(LEAD_AUTOFILL.poolCap, 1300000, 'every US business in our niches, rounded down to 100,000');
  assert.equal(LEAD_AUTOFILL.poolCapByDay['2026-12-19'], 300000);
  const saved = { cap: LEAD_AUTOFILL.poolCap, byDay: LEAD_AUTOFILL.poolCapByDay };
  const today = new Date().toISOString().slice(0, 10);
  try {
    LEAD_AUTOFILL.poolCapByDay = { [today]: 3 };
    assert.equal((await sync({ businesses: [biz(1), biz(2)] })).status, 200);
    let q = (await sync({ quota: true })).body;
    assert.deepEqual([q.total, q.room, q.finished], [2, 1, false]);
    // 3 sent, only 1 fits under today's ceiling; a known one (a change) still goes through
    const res = await sync({ businesses: [biz(1), biz(3), biz(4), biz(5)] });
    assert.equal(res.status, 200); assert.equal(res.body.saved, 2); assert.equal(res.body.full, true);
    assert.equal(await env.DB.prepare('SELECT COUNT(*) n FROM lead_pool').first('n'), 3, 'exactly on the day cap');
    assert.equal((await sync({ quota: true })).body.room, 0);
    // a later day without its own ceiling grows again, up to poolCap; at poolCap the job is finished
    LEAD_AUTOFILL.poolCapByDay = {};
    LEAD_AUTOFILL.poolCap = 4;
    assert.equal((await sync({ businesses: [biz(4), biz(5)] })).body.saved, 1);
    q = (await sync({ quota: true })).body;
    assert.deepEqual([q.total, q.left, q.room, q.finished], [4, 0, 0, true]);
    assert.equal((await sync({ businesses: [biz(6)] })).status, 409);
  } finally {
    LEAD_AUTOFILL.poolCap = saved.cap; LEAD_AUTOFILL.poolCapByDay = saved.byDay;
  }
});
