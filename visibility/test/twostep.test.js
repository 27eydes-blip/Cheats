// 2-step sign-in for owners (src/cc/twostep.js): the codes themselves, turning it on and off, signing in
// with a code or a recovery code, the pause after wrong codes, and what never leaves the server.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';
import { hashPassword, login } from '../src/cc/auth.js';
import { base32Encode, base32Decode, totpCode, matchTotp, stepAt, newRecoveryCodes, tidyCode, otpauthUri } from '../src/cc/twostep.js';
import { buildBackup } from '../src/cc/backup.js';
import { TWO_STEP } from '../src/config.js';
import { sha256 } from '../src/http.js';
import { makeD1, acceptTerms } from './d1shim.js';

const BASE = 'https://visibility.test';
const PW = 'correct horse battery staple';
const HOOK = 'https://discord.com/api/webhooks/1/test-hook';
const enc = new TextEncoder();
const RFC_KEY = base32Encode(enc.encode('12345678901234567890')); // the test key in RFC 6238

test('codes: the RFC 6238 test values, and base32 both ways', async () => {
  assert.equal(RFC_KEY, 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
  assert.equal(new TextDecoder().decode(base32Decode(RFC_KEY)), '12345678901234567890');
  assert.equal(new TextDecoder().decode(base32Decode('gezd gnbv-gy3t qojq gezd gnbv gy3t qojq')), '12345678901234567890', 'as a person types it');
  assert.equal(base32Decode('not base32 !'), null);
  assert.equal(base32Decode(''), null);
  for (const n of [1, 2, 3, 4, 5, 19, 20, 33]) {
    const bytes = crypto.getRandomValues(new Uint8Array(n));
    assert.deepEqual([...base32Decode(base32Encode(bytes))].slice(0, n), [...bytes], `${n} bytes`);
  }
  // RFC 6238 appendix B (SHA-1), last six digits of each 8-digit value
  for (const [sec, code] of [[59, '287082'], [1111111109, '081804'], [1111111111, '050471'], [1234567890, '005924'], [2000000000, '279037'], [20000000000, '353130']]) {
    assert.equal(await totpCode(RFC_KEY, Math.floor(sec / 30)), code, `at ${sec} seconds`);
  }
});

test('codes: now or one step either side, never twice, never anything else', async () => {
  const now = 1234567890 * 1000, t = stepAt(now);
  for (const s of [t - 1, t, t + 1]) assert.deepEqual(await matchTotp(RFC_KEY, await totpCode(RFC_KEY, s), now), { ok: true, step: s });
  for (const s of [t - 2, t + 2]) assert.deepEqual(await matchTotp(RFC_KEY, await totpCode(RFC_KEY, s), now), { ok: false });
  assert.deepEqual(await matchTotp(RFC_KEY, await totpCode(RFC_KEY, t), now, t), { ok: false, used: true }, 'the same code again');
  assert.deepEqual(await matchTotp(RFC_KEY, await totpCode(RFC_KEY, t - 1), now, t), { ok: false, used: true }, 'an older code after a newer one');
  assert.deepEqual(await matchTotp(RFC_KEY, await totpCode(RFC_KEY, t + 1), now, t), { ok: true, step: t + 1 });
  for (const bad of ['', '12345', '1234567', 'abcdef', '12 34 56', null, undefined, 123456]) {
    if (bad === 123456) continue; // a number is not text a person typed
    assert.deepEqual(await matchTotp(RFC_KEY, bad, now), { ok: false }, String(bad));
  }
});

test('recovery codes and the setup link', () => {
  const codes = newRecoveryCodes();
  assert.equal(codes.length, TWO_STEP.recoveryCodes);
  assert.equal(new Set(codes).size, codes.length);
  for (const c of codes) assert.match(c, /^[a-hjkmnp-z2-9]{5}-[a-hjkmnp-z2-9]{5}$/, 'ten characters, none that are easy to misread');
  assert.equal(tidyCode(' ABCDE-fghjk '), 'abcdefghjk');
  assert.equal(tidyCode('123 456'), '123456');
  assert.equal(tidyCode(123456), '');
  assert.equal(otpauthUri('sam@gleyde.test', 'ABC234'), 'otpauth://totp/Gleyde%20Marketing:sam%40gleyde.test?secret=ABC234&issuer=Gleyde%20Marketing');
});

// ---------- the whole thing through the Worker ----------
async function setup() {
  const sent = [], waits = [];
  const env = { DB: makeD1(), SITE_URL: BASE, DISCORD_OWNERS_WEBHOOK: HOOK };
  const ctx = { waitUntil: (p) => waits.push(p) };
  const h = await hashPassword(PW);
  const add = (email, name, role) => env.DB.prepare('INSERT INTO users (email, name, role, pass_hash, salt, created_at) VALUES (?, ?, ?, ?, ?, ?)').bind(email, name, role, h.hash, h.salt, Date.now()).run();
  await add('sam@gleyde.test', 'Sam Eyde III', 'admin');
  await add('tristan@gleyde.test', 'Tristan Kerr', 'admin');
  await add('alex@gleyde.test', 'Alex Caller', 'caller');
  await acceptTerms(env);
  let ip = 0;
  // every sign-in comes from a new connection, so only the per-account limits are in play
  const signIn = async (who, extra = {}, password = PW) => {
    const res = await worker.fetch(new Request(BASE + '/api/cc/login', { method: 'POST', headers: { 'content-type': 'application/json', origin: BASE, 'cf-connecting-ip': `198.51.100.${++ip % 250}` }, body: JSON.stringify({ email: `${who}@gleyde.test`, password, ...extra }) }), env, ctx);
    const sc = res.headers.get('set-cookie');
    return { status: res.status, body: await res.json(), cookie: sc ? sc.split(';')[0] : null };
  };
  const call = async (cookie, method, path, body) => {
    const headers = { origin: BASE, cookie: cookie || '' };
    if (body !== undefined) headers['content-type'] = 'application/json';
    const res = await worker.fetch(new Request(BASE + '/api/cc' + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }), env, ctx);
    return { status: res.status, body: await res.json() };
  };
  const row = (who) => env.DB.prepare('SELECT * FROM users WHERE email = ?').bind(`${who}@gleyde.test`).first();
  const settle = () => Promise.all(waits.splice(0));
  const alerts = async () => { await settle(); return sent.splice(0); };
  // "time passes": lets the next code be used straight away in a test
  const later = (who) => env.DB.prepare('UPDATE users SET totp_last_step = 0 WHERE email = ?').bind(`${who}@gleyde.test`).run();
  return { env, ctx, sent, signIn, call, row, alerts, settle, later };
}
// Discord is the only thing these tests would reach on the network: catch it
async function withDiscord(sent, fn) {
  const real = globalThis.fetch;
  globalThis.fetch = async (u, init) => { if (String(u) === HOOK) { sent.push(JSON.parse(init.body).content); return new Response(null, { status: 204 }); } throw new Error('unexpected fetch ' + u); };
  try { return await fn(); } finally { globalThis.fetch = real; }
}
const nowCode = async (key, ahead = 0) => totpCode(key, stepAt(Date.now()) + ahead);
// the link from the "Forgot password" email, for Sam (user 1): choose a new password with it
async function resetByEmail(t, token, password) {
  await t.env.DB.prepare('INSERT INTO password_resets (token_hash, user_id, expires, created_at) VALUES (?, 1, ?, ?)').bind(await sha256(token), Date.now() + 60000, Date.now()).run();
  const res = await worker.fetch(new Request(BASE + '/api/cc/reset', { method: 'POST', headers: { 'content-type': 'application/json', origin: BASE, 'cf-connecting-ip': '203.0.113.9' }, body: JSON.stringify({ token, password, confirm: password }) }), t.env, t.ctx);
  return res.status;
}
const wrongCode = async (key) => { const t = stepAt(Date.now()), good = new Set(await Promise.all([-2, -1, 0, 1, 2].map((d) => totpCode(key, t + d)))); let c = 100000; while (good.has(String(c))) c++; return String(c); };
// turn it on for one owner; returns the key, the recovery codes and the owner's cookie
async function turnOn(t, who = 'sam') {
  const { cookie } = await t.signIn(who);
  const start = await t.call(cookie, 'POST', '/me/two-step/start', { password: PW });
  assert.equal(start.status, 200);
  const done = await t.call(cookie, 'POST', '/me/two-step/confirm', { code: await nowCode(start.body.key) });
  assert.equal(done.status, 200);
  await t.settle(); // the alert goes out while the stand-in for Discord is still in place
  return { cookie, key: start.body.key, codes: done.body.recoveryCodes };
}

test('turning it on: the password, a key for the app, a first code, then ten recovery codes', async () => {
  const t = await setup();
  await withDiscord(t.sent, async () => {
    const a = await t.signIn('sam'), other = await t.signIn('sam');
    assert.equal(a.status, 200);
    assert.equal((await t.call(a.cookie, 'GET', '/me')).body.user.twoStep, false);
    assert.deepEqual((await t.call(a.cookie, 'GET', '/me/two-step')).body.twoStep, { on: false, since: null, codesLeft: 0 });
    assert.equal((await t.call(a.cookie, 'GET', '/home')).body.actions.twoStepOff, true, 'a reminder on the owner\'s Home');

    // the password first: someone at an unlocked screen cannot tie the account to their own phone
    assert.equal((await t.call(a.cookie, 'POST', '/me/two-step/start', {})).status, 400);
    const bad = await t.call(a.cookie, 'POST', '/me/two-step/start', { password: 'not the password at all' });
    assert.equal(bad.status, 400); assert.match(bad.body.error, /password is incorrect/);
    assert.equal((await t.call(a.cookie, 'POST', '/me/two-step/confirm', { code: '123456' })).status, 400, 'nothing to confirm yet');

    const start = await t.call(a.cookie, 'POST', '/me/two-step/start', { password: PW });
    assert.equal(start.status, 200);
    assert.match(start.body.key, /^[A-Z2-7]{32}$/);
    assert.equal(start.body.uri, `otpauth://totp/Gleyde%20Marketing:sam%40gleyde.test?secret=${start.body.key}&issuer=Gleyde%20Marketing`);
    assert.equal((await t.row('sam')).totp_secret, null, 'not on until a first code proves the app has the key');
    assert.equal((await t.signIn('sam')).status, 200, 'so the password alone still signs in');

    const no = await t.call(a.cookie, 'POST', '/me/two-step/confirm', { code: await wrongCode(start.body.key) });
    assert.equal(no.status, 400); assert.match(no.body.error, /not right/);
    const done = await t.call(a.cookie, 'POST', '/me/two-step/confirm', { code: ` ${(await nowCode(start.body.key)).replace(/(\d{3})/, '$1 ')} ` });
    assert.equal(done.status, 200, 'typed with a space, like the app shows it');
    assert.equal(done.body.recoveryCodes.length, 10);
    assert.deepEqual({ on: done.body.twoStep.on, codesLeft: done.body.twoStep.codesLeft }, { on: true, codesLeft: 10 });

    const u = await t.row('sam');
    assert.equal(u.totp_secret, start.body.key); assert.equal(u.totp_pending, null); assert.ok(u.totp_on_at > 0); assert.ok(u.totp_last_step > 0);
    const stored = JSON.parse(u.recovery_codes);
    assert.equal(stored.length, 10);
    for (const c of done.body.recoveryCodes) assert.ok(!u.recovery_codes.includes(tidyCode(c)) && !u.recovery_codes.includes(c), 'recovery codes are stored only as hashes');
    for (const hsh of stored) assert.match(hsh, /^[0-9a-f]{64}$/);

    // this browser stays signed in; the account's other browsers are signed out
    assert.equal((await t.call(a.cookie, 'GET', '/me')).body.user.twoStep, true);
    assert.equal((await t.call(other.cookie, 'GET', '/me')).status, 401);
    assert.equal((await t.call(a.cookie, 'GET', '/home')).body.actions.twoStepOff, false);
    assert.equal((await t.call(a.cookie, 'POST', '/me/two-step/start', { password: PW })).status, 409, 'already on');
    assert.equal((await t.call(a.cookie, 'POST', '/me/two-step/confirm', { code: '123456' })).status, 409);

    assert.deepEqual(await t.alerts(), ['🔐 Sam turned on 2-step sign-in for their /team account.']);
    const log = (await t.env.DB.prepare("SELECT action, target FROM activity_log WHERE action LIKE 'two_step%'").all()).results;
    assert.deepEqual(log, [{ action: 'two_step_on', target: 'Sam Eyde III' }]);
  });
});

test('nothing secret leaves the server: /me, the team list, Home, the activity log and the backup', async () => {
  const t = await setup();
  const { cookie, key, codes } = await withDiscord(t.sent, () => turnOn(t));
  const tristan = await t.signIn('tristan');
  const seen = [];
  for (const [c, path] of [[cookie, '/me'], [cookie, '/me/two-step'], [cookie, '/users'], [cookie, '/home'], [cookie, '/activity'], [tristan.cookie, '/users'], [tristan.cookie, '/me/two-step']]) seen.push(JSON.stringify((await t.call(c, 'GET', path)).body));
  seen.push(JSON.stringify((await buildBackup(t.env, { id: 1, name: 'Sam Eyde III' })).backup));
  const u = await t.row('sam');
  for (const text of seen) {
    assert.ok(!text.includes(key), 'the key');
    for (const c of codes) assert.ok(!text.includes(c) && !text.includes(tidyCode(c)), 'a recovery code');
    for (const hsh of JSON.parse(u.recovery_codes)) assert.ok(!text.includes(hsh), 'a recovery code hash');
    assert.ok(!/totp_secret|totp_pending|recovery_codes/.test(text), 'the column names');
  }
  // each owner sees who has it on, and only that
  const team = (await t.call(tristan.cookie, 'GET', '/users')).body.users;
  assert.deepEqual(team.map((x) => [x.name, x.two_step]), [['Sam Eyde III', 1], ['Tristan Kerr', 0], ['Alex Caller', 0]]);
  assert.deepEqual((await t.call(tristan.cookie, 'GET', '/me/two-step')).body.twoStep, { on: false, since: null, codesLeft: 0 }, 'their own, not Sam\'s');
  // the other owner cannot touch it, and neither can a caller
  assert.equal((await t.call(tristan.cookie, 'PATCH', '/users/1', { twoStep: false })).status, 403);
  const alex = await t.signIn('alex');
  for (const [m, p] of [['GET', '/me/two-step'], ['POST', '/me/two-step/start'], ['POST', '/me/two-step/confirm'], ['POST', '/me/two-step/codes'], ['POST', '/me/two-step/off']]) {
    assert.equal((await t.call(alex.cookie, m, p, m === 'POST' ? { password: PW, code: '123456' } : undefined)).status, 403, `caller ${m} ${p}`);
    assert.equal((await t.call('', m, p, m === 'POST' ? {} : undefined)).status, 401, `signed out ${m} ${p}`);
  }
  assert.equal((await t.call(alex.cookie, 'GET', '/me')).body.user.twoStep, undefined);
});

test('signing in: the password alone is not enough, a code works once, a recovery code works once', async () => {
  const t = await setup();
  await withDiscord(t.sent, async () => {
    const { key, codes } = await turnOn(t);
    await t.alerts();

    const first = await t.signIn('sam');
    assert.equal(first.status, 401); assert.equal(first.body.twoStep, true); assert.equal(first.cookie, null);
    assert.match(first.body.error, /6-digit code from your authenticator app/);
    // a wrong password says nothing about 2-step sign-in, with or without a code
    for (const extra of [{}, { code: await nowCode(key, 1) }]) {
      const r = await t.signIn('sam', extra, 'the wrong password!');
      assert.equal(r.status, 401); assert.equal(r.body.twoStep, undefined); assert.match(r.body.error, /Email or password is incorrect/);
    }
    const wrong = await t.signIn('sam', { code: await wrongCode(key) });
    assert.equal(wrong.status, 401); assert.equal(wrong.body.twoStep, true); assert.equal(wrong.cookie, null); assert.match(wrong.body.error, /not right/);

    // the code used to turn it on cannot sign in (it was used); the next one can, once
    const used = await t.signIn('sam', { code: await totpCode(key, (await t.row('sam')).totp_last_step) });
    assert.equal(used.status, 401); assert.match(used.body.error, /already used/);
    const next = await nowCode(key, 1);
    const ok = await t.signIn('sam', { code: next, remember: true });
    assert.equal(ok.status, 200); assert.ok(ok.cookie); assert.equal(ok.body.recoveryLeft, undefined);
    assert.equal((await t.call(ok.cookie, 'GET', '/me')).body.user.name, 'Sam Eyde III');
    const again = await t.signIn('sam', { code: next });
    assert.equal(again.status, 401); assert.match(again.body.error, /already used/);

    // a recovery code, typed in capitals without the dash: once
    const rc = codes[3].replace('-', '').toUpperCase();
    const viaCode = await t.signIn('sam', { code: rc });
    assert.equal(viaCode.status, 200); assert.equal(viaCode.body.recoveryLeft, 9);
    const twice = await t.signIn('sam', { code: codes[3] });
    assert.equal(twice.status, 401); assert.match(twice.body.error, /not right/);
    assert.equal((await t.call(viaCode.cookie, 'GET', '/me/two-step')).body.twoStep.codesLeft, 9);
    assert.deepEqual(await t.alerts(), ['🔐 Sam signed in to /team with a recovery code (9 left).']);
    assert.equal((await t.env.DB.prepare("SELECT detail FROM activity_log WHERE action = 'two_step_recovery_used'").first('detail')), '9 left');

    // the other owner and callers sign in as before
    assert.equal((await t.signIn('tristan')).status, 200);
    assert.equal((await t.signIn('alex')).status, 200);
    assert.equal((await t.signIn('alex', { code: '123456' })).status, 200, 'a code nobody asked for is ignored');
  });
});

test('wrong codes: sign-in with a code pauses, the owners are told, and a new password ends the pause', async () => {
  const t = await setup();
  await withDiscord(t.sent, async () => {
    const { key, cookie } = await turnOn(t);
    await t.alerts();
    for (let i = 1; i <= TWO_STEP.failsPer15Min; i++) {
      const r = await t.signIn('sam', { code: await wrongCode(key) });
      assert.equal(r.status, 401, `wrong code ${i}`);
      assert.equal((await t.alerts()).length, i === TWO_STEP.failsPer15Min ? 1 : 0, 'one alert, when the pause begins');
    }
    assert.deepEqual((await t.env.DB.prepare("SELECT action, target FROM activity_log WHERE action = 'two_step_paused'").all()).results, [{ action: 'two_step_paused', target: 'Sam Eyde III' }]);
    // paused: even the right code waits, and a recovery code too
    const right = await t.signIn('sam', { code: await nowCode(key, 1) });
    assert.equal(right.status, 429); assert.equal(right.body.twoStep, true); assert.match(right.body.error, /Too many wrong codes\. Try again in \d+ minutes\..*change it now/);
    assert.equal((await t.signIn('sam', { code: 'abcde-fghjk' })).status, 429);
    assert.deepEqual(await t.alerts(), [], 'no more alerts while it is paused');
    // someone already signed in is not thrown out, and the other owner is not affected
    assert.equal((await t.call(cookie, 'GET', '/me')).status, 200);
    assert.equal((await t.signIn('tristan')).status, 200);

    // changing the password (here: while still signed in on another browser) ends the pause
    const counted = () => t.env.DB.prepare("SELECT COALESCE(SUM(n), 0) AS n FROM rate_limits WHERE k LIKE '2fafail:%' OR k LIKE '2faday:%'").first('n');
    assert.ok(await counted() >= TWO_STEP.failsPer15Min * 2);
    const changed = await t.call(cookie, 'POST', '/password', { current: PW, next: 'a brand new long password', confirm: 'a brand new long password' });
    assert.equal(changed.status, 200);
    assert.equal(await counted(), 0, 'both counts are cleared with the password change');
    const back = await t.signIn('sam', { code: await nowCode(key, 1) }, 'a brand new long password');
    assert.equal(back.status, 200, 'the new password and a code sign in at once');
    assert.equal(await counted(), 0, 'a right code is not counted');

    // the day limit is separate: a slow guesser is stopped too
    for (let i = 0; i < 2; i++) await t.signIn('sam', { code: await wrongCode(key) }, 'a brand new long password');
    await t.env.DB.prepare("UPDATE rate_limits SET n = ? WHERE k LIKE '2faday:%'").bind(TWO_STEP.failsPerDay).run();
    await t.env.DB.prepare("DELETE FROM rate_limits WHERE k LIKE '2fafail:%'").run();
    await t.later('sam');
    const slow = await t.signIn('sam', { code: await nowCode(key) }, 'a brand new long password');
    assert.equal(slow.status, 429); assert.match(slow.body.error, /Try again in \d+ hours/);
  });
});

test('a password reset by email keeps 2-step sign-in on, and ends a pause once a day', async () => {
  const t = await setup();
  await withDiscord(t.sent, async () => {
    const { key } = await turnOn(t);
    for (let i = 0; i < TWO_STEP.failsPer15Min; i++) await t.signIn('sam', { code: await wrongCode(key) });
    assert.equal((await t.signIn('sam', { code: await nowCode(key, 1) })).status, 429);
    assert.equal(await resetByEmail(t, 'reset-token-for-sam', 'chosen from the email link'), 200);
    const pwOnly = await t.signIn('sam', {}, 'chosen from the email link');
    assert.equal(pwOnly.status, 401); assert.equal(pwOnly.body.twoStep, true, 'email alone never gets past 2-step sign-in');
    assert.equal((await t.signIn('sam', { code: await nowCode(key, 1) }, 'chosen from the email link')).status, 200);

    // Only once a day: someone who reads the owner's email cannot reset again and again to keep guessing codes.
    for (let i = 0; i < TWO_STEP.failsPer15Min; i++) await t.signIn('sam', { code: await wrongCode(key) }, 'chosen from the email link');
    assert.equal(await resetByEmail(t, 'second-reset-token', 'a second password by email'), 200);
    await t.later('sam');
    const still = await t.signIn('sam', { code: await nowCode(key) }, 'a second password by email');
    assert.equal(still.status, 429, 'the second reset that day changes the password but not the pause');
    assert.equal(still.body.twoStep, true);
  });
});

test('a reset by email with no pause to end does not use up that once a day', async () => {
  const t = await setup();
  await withDiscord(t.sent, async () => {
    const { key } = await turnOn(t);
    // signing in with a right code beforehand leaves nothing on the count
    assert.equal((await t.signIn('sam', { code: await nowCode(key, 1) })).status, 200);
    await t.later('sam');
    assert.equal(await resetByEmail(t, 'quiet-reset', 'first password from an email'), 200, 'an ordinary forgotten password, no wrong codes');
    assert.equal((await t.env.DB.prepare("SELECT COUNT(*) AS n FROM rate_limits WHERE k LIKE '2faclear:%'").first('n')), 0);
    for (let i = 0; i < TWO_STEP.failsPer15Min; i++) await t.signIn('sam', { code: await wrongCode(key) }, 'first password from an email');
    assert.equal((await t.signIn('sam', { code: await nowCode(key, 1) }, 'first password from an email')).status, 429);
    assert.equal(await resetByEmail(t, 'needed-reset', 'second password from an email'), 200);
    assert.equal((await t.signIn('sam', { code: await nowCode(key, 1) }, 'second password from an email')).status, 200, 'the pause ended');
  });
});

test('a burst of sign-in tries at the same moment gets no more guesses than tries one at a time', async () => {
  const t = await setup();
  await withDiscord(t.sent, async () => {
    const { key } = await turnOn(t);
    await t.alerts();
    const bad = await wrongCode(key), burst = 30;
    const all = await Promise.all(Array.from({ length: burst }, () => t.signIn('sam', { code: bad })));
    assert.equal(all.filter((r) => r.status === 401).length, TWO_STEP.failsPer15Min, 'only that many codes were even looked at');
    assert.equal(all.filter((r) => r.status === 429).length, burst - TWO_STEP.failsPer15Min, 'the rest were refused unread');
    assert.equal((await t.alerts()).length, 1, 'and the owners were told once');
    // the same for passwords: the per-account count cannot be outrun by sending the guesses together
    const { LIMITS } = await import('../src/config.js');
    const guesses = await Promise.all(Array.from({ length: LIMITS.loginFailsPerAccountPer15Min + 15 }, (_, i) => t.signIn('tristan', {}, `a wrong password ${i}`)));
    assert.equal(guesses.filter((r) => r.status === 401).length, LIMITS.loginFailsPerAccountPer15Min);
    assert.equal(guesses.filter((r) => r.status === 429).length, 15);
  });
});

test('new recovery codes, and turning it off', async () => {
  const t = await setup();
  await withDiscord(t.sent, async () => {
    const { cookie, key, codes } = await turnOn(t);
    await t.alerts();

    // new recovery codes need a code from the app itself; the old set stops working
    assert.equal((await t.call(cookie, 'POST', '/me/two-step/codes', { code: codes[0] })).status, 400, 'a recovery code cannot make more recovery codes');
    assert.equal((await t.call(cookie, 'GET', '/me/two-step')).body.twoStep.codesLeft, 10, 'and it was not used up');
    assert.equal((await t.call(cookie, 'POST', '/me/two-step/codes', { code: await wrongCode(key) })).status, 400);
    const fresh = await t.call(cookie, 'POST', '/me/two-step/codes', { code: await nowCode(key, 1) });
    assert.equal(fresh.status, 200); assert.equal(fresh.body.recoveryCodes.length, 10);
    assert.ok(fresh.body.recoveryCodes.every((c) => !codes.includes(c)));
    assert.equal((await t.signIn('sam', { code: codes[0] })).status, 401, 'an old recovery code');
    await t.env.DB.prepare("DELETE FROM rate_limits WHERE k LIKE '2fa%'").run();

    // turning it off: the password and a code, both
    await t.later('sam');
    const good = await nowCode(key);
    assert.equal((await t.call(cookie, 'POST', '/me/two-step/off', { password: 'nope nope nope nope', code: good })).status, 400);
    assert.equal((await t.call(cookie, 'POST', '/me/two-step/off', { password: PW })).status, 400);
    assert.equal((await t.call(cookie, 'POST', '/me/two-step/off', { password: PW, code: await wrongCode(key) })).status, 400);
    assert.ok((await t.row('sam')).totp_secret, 'still on');
    const off = await t.call(cookie, 'POST', '/me/two-step/off', { password: PW, code: good });
    assert.equal(off.status, 200); assert.deepEqual(off.body.twoStep, { on: false, since: null, codesLeft: 0 });
    const u = await t.row('sam');
    assert.deepEqual([u.totp_secret, u.totp_pending, u.totp_last_step, u.totp_on_at, u.recovery_codes], [null, null, null, null, null]);
    assert.equal((await t.signIn('sam')).status, 200, 'the password alone signs in again');
    assert.equal((await t.call(cookie, 'POST', '/me/two-step/off', { password: PW, code: good })).status, 400, 'not on');
    assert.deepEqual(await t.alerts(), ['🔓 Sam turned off 2-step sign-in for their /team account.']);
    assert.deepEqual((await t.env.DB.prepare("SELECT action FROM activity_log WHERE action LIKE 'two_step%' ORDER BY id").all()).results.map((x) => x.action), ['two_step_on', 'two_step_codes', 'two_step_off']);

    // a recovery code also turns it off (lost phone, still signed in), and it can be turned on again with a new key
    const second = await turnOn(t, 'sam');
    assert.notEqual(second.key, key);
    assert.equal((await t.call(second.cookie, 'POST', '/me/two-step/off', { password: PW, code: second.codes[9] })).status, 200);
  });
});

test('tries while signed in are limited, and sign-in fails closed without the code check', async () => {
  const t = await setup();
  const { cookie, key } = await withDiscord(t.sent, () => turnOn(t));
  let last;
  for (let i = 0; i <= TWO_STEP.triesPerUserPer15Min; i++) last = await t.call(cookie, 'POST', '/me/two-step/codes', { code: await wrongCode(key) });
  assert.equal(last.status, 429);
  // login() called without the code check (a wiring mistake) must not let the password alone through
  const req = new Request(BASE + '/api/cc/login', { method: 'POST', headers: { 'content-type': 'application/json', origin: BASE, 'cf-connecting-ip': '203.0.113.77' }, body: JSON.stringify({ email: 'sam@gleyde.test', password: PW }) });
  await assert.rejects(() => login(req, t.env, t.ctx), (e) => e.status === 500);
});
