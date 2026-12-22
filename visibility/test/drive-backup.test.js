// The weekly backup copy in the info@ Google Drive (src/cc/drive-backup.js), against a pretend Google.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';
import { hashPassword } from '../src/cc/auth.js';
import { DRIVE_BACKUP, driveBackupIfDue, driveBackupState } from '../src/cc/drive-backup.js';
import { BRAND } from '../src/config.js';
import { makeD1, acceptTerms } from './d1shim.js';

const BASE = 'https://visibility.test', PW = 'correct horse battery staple', ctx = { waitUntil: () => {} }, DAY = 86400e3;
const CAL = 'https://www.googleapis.com/auth/calendar.events', DRIVE = 'https://www.googleapis.com/auth/drive.file';

test('backup copy in Google Drive: off until allowed, weekly, checked, newest 12 kept, failures shown', async (t) => {
  const env = { DB: makeD1(), SITE_URL: BASE, GOOGLE_CLIENT_ID: 'cid', GOOGLE_CLIENT_SECRET: 'csecret' };
  const h = await hashPassword(PW);
  for (const [e, n, r] of [['sam@gleyde.test', 'Sam Eyde III', 'admin'], ['alex@gleyde.test', 'Alex Caller', 'caller']]) await env.DB.prepare('INSERT INTO users (email, name, role, pass_hash, salt, created_at) VALUES (?, ?, ?, ?, ?, ?)').bind(e, n, r, h.hash, h.salt, Date.now()).run();
  await acceptTerms(env);
  const signIn = async (email) => {
    const r = await worker.fetch(new Request(BASE + '/api/cc/login', { method: 'POST', headers: { 'content-type': 'application/json', origin: BASE }, body: JSON.stringify({ email, password: PW }) }), env, ctx);
    const cookie = r.headers.get('set-cookie').split(';')[0];
    return async (method, path, body) => { const res = await worker.fetch(new Request(BASE + '/api/cc' + path, { method, headers: { origin: BASE, cookie, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body && JSON.stringify(body) }), env, ctx); return { status: res.status, body: await res.json() }; };
  };
  const owner = await signIn('sam@gleyde.test'), caller = await signIn('alex@gleyde.test');

  // a pretend Google: sign-in, and a Drive that holds files
  const drive = []; let scope = `openid ${CAL}`, broken = null, shortBy = 0, sent = null, n = 0;
  const real = globalThis.fetch; t.after(() => { globalThis.fetch = real; });
  globalThis.fetch = async (u, init = {}) => {
    const url = new URL(String(u)), method = init.method || 'GET';
    if (url.host === 'oauth2.googleapis.com') return Response.json({ access_token: 'at', refresh_token: 'rt', expires_in: 3599, scope, id_token: `x.${btoa(JSON.stringify({ email: BRAND.meetingHost }))}.x` });
    assert.equal(url.host, 'www.googleapis.com'); assert.equal(init.headers.authorization, 'Bearer at');
    if (broken) return Response.json({ error: { errors: [{ reason: broken }] } }, { status: 403 });
    if (url.pathname === '/upload/drive/v3/files' && method === 'POST') { sent = JSON.parse(init.body); return new Response(null, { status: 200, headers: { location: 'https://www.googleapis.com/upload/session' } }); }
    if (url.pathname === '/upload/session') { const f = { id: `f${++n}`, name: sent.name, parents: sent.parents, text: new TextDecoder().decode(init.body) }; drive.unshift(f); return Response.json({ id: f.id, name: f.name, size: String(init.body.byteLength - shortBy), webViewLink: `https://drive.google.com/file/d/${f.id}/view` }); }
    if (method === 'PATCH') { drive.find((x) => x.id === url.pathname.split('/').pop()).trashed = true; return Response.json({}); }
    if (method === 'POST') { const f = { id: `f${++n}`, folder: true, ...JSON.parse(init.body) }; drive.push(f); return Response.json({ id: f.id }); }
    const q = url.searchParams.get('q');
    return Response.json({ files: drive.filter((x) => !x.trashed && (q.includes('in parents') ? x.parents && q.includes(x.parents[0]) : x.folder && q.includes(x.name))).map(({ id, name }) => ({ id, name })) });
  };
  const connect = async () => {
    const { url } = (await owner('POST', '/google/connect', {})).body;
    assert.deepEqual(new URL(url).searchParams.get('scope').split(' ').slice(2), [CAL, DRIVE], 'calendar events and our own files, nothing wider');
    return (await worker.fetch(new Request(`${BASE}/api/cc/google/callback?code=c&state=${new URL(url).searchParams.get('state')}`), env, ctx)).headers.get('location');
  };

  assert.equal(await driveBackupIfDue(env), null, 'nothing happens before Google is connected');
  assert.equal((await owner('POST', '/backup/drive', {})).status, 409);
  scope = `openid ${DRIVE}`; assert.match(await connect(), /google=nocalendar/, 'a sign-in without the calendar changes nothing');
  scope = `openid ${CAL}`; assert.match(await connect(), /google=ok/);
  assert.equal((await driveBackupState(env)).allowed, false); assert.equal(await driveBackupIfDue(env), null, 'Drive was not ticked');
  scope = `openid ${CAL} ${DRIVE}`; assert.match(await connect(), /google=ok/);
  assert.equal((await caller('POST', '/backup/drive', {})).status, 403);

  const now = Date.now();
  const first = await driveBackupIfDue(env, { now });
  assert.ok(first.rows > 0);
  const file = drive.find((x) => x.text);
  assert.match(file.name, /^gleyde-marketing-backup-\d{4}-\d\d-\d\d\.json$/);
  assert.equal(drive.find((x) => x.folder).name, DRIVE_BACKUP.folder);
  const kept = JSON.parse(file.text);
  assert.ok(kept.tables.leads); assert.equal(kept.tables.google_auth, undefined); assert.doesNotMatch(file.text, /pass_hash|"salt"/);
  assert.equal(await driveBackupIfDue(env, { now: now + 3 * DAY }), null, 'not due yet');
  const home = (await owner('GET', '/home')).body.actions.backup;
  assert.equal(home.due, false, 'a Drive copy counts as the weekly backup'); assert.equal(home.drive.allowed, true);

  for (let w = 1; w <= 13; w++) assert.ok(await driveBackupIfDue(env, { now: now + w * 7 * DAY }));
  assert.equal(drive.filter((x) => x.text && !x.trashed).length, DRIVE_BACKUP.keep);
  assert.equal(drive.filter((x) => x.folder).length, 1, 'one folder, used again');

  broken = 'accessNotConfigured';
  await assert.rejects(driveBackupIfDue(env, { now: now + 100 * DAY }), /not turned on/);
  assert.match((await driveBackupState(env)).failed.why, /not turned on/);
  broken = null; shortBy = 1;
  await assert.rejects(driveBackupIfDue(env, { now: now + 101 * DAY }), /different size/);
  shortBy = 0;
  assert.ok(await driveBackupIfDue(env, { now: now + 102 * DAY }), 'tried again the next day');
  assert.equal((await driveBackupState(env)).failed, null);
  const by = (await owner('POST', '/backup/drive', {}));
  assert.equal(by.status, 200, JSON.stringify(by.body)); assert.match(by.body.link, /^https:\/\/drive\.google\.com\//);
});
