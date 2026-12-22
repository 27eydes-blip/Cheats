// The first client's whole path in a real browser, on the test server with a pretend Stripe and a pretend
// Google: meeting held, follow-up note, deal, payment link, agreement ticked, payment, setup tasks, Start
// billing, first report. Plus the owner screens around it: the Do Not Call Registry lists and the backup copy.
//   node --no-warnings tests/e2e-client1.mjs   (npm run e2e runs it after tests/e2e.mjs)
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { start, seed, SEED_PASSWORD } from './server.mjs';
import { signPayload } from '../src/stripe.js';
import { AGREEMENT, BRAND, PAY_AHEAD, REGISTRY } from '../src/config.js';

const out = new URL('../test-results/', import.meta.url).pathname;
mkdirSync(out, { recursive: true });
// pretend Stripe and Google
const real = globalThis.fetch, stripe = [], drive = []; let sent = null;
const outside = async (u, init = {}) => {
  const a = new URL(String(u));
  if (a.host === 'api.stripe.com') { stripe.push({ path: a.pathname, body: new URLSearchParams(init.body) }); return Response.json({ id: `x_${stripe.length}`, url: 'https://buy.stripe.com/test_first_client' }); }
  if (a.host === 'oauth2.googleapis.com') return Response.json({ access_token: 'at', refresh_token: 'rt', expires_in: 3599, scope: 'openid https://www.googleapis.com/auth/calendar.events https://www.googleapis.com/auth/drive.file', id_token: `x.${btoa(JSON.stringify({ email: BRAND.meetingHost }))}.x` });
  if (a.host === 'www.googleapis.com') {
    if (a.pathname === '/upload/session') { drive.push(sent.name); return Response.json({ id: 'f1', name: sent.name, size: String(init.body.byteLength) }); }
    if (a.pathname.startsWith('/upload/')) { sent = JSON.parse(init.body); return new Response(null, { headers: { location: 'https://www.googleapis.com/upload/session' } }); }
    return Response.json(init.method === 'POST' ? { id: 'folder' } : { files: [] });
  }
  return null;
};
globalThis.fetch = async (u, init) => (await outside(u, init)) || real(u, init);
const { server, env, url } = await start(8792, { STRIPE_SECRET_KEY: 'rk_test_x', STRIPE_WEBHOOK_SECRET: 'whsec_test', GOOGLE_CLIENT_ID: 'cid', GOOGLE_CLIENT_SECRET: 'cs' }, outside);
await seed(env);
const webhook = async (type, object) => {
  const raw = JSON.stringify({ id: `evt_${Math.random()}`, type, data: { object } }), s = Math.floor(Date.now() / 1000);
  assert.equal((await real(url + '/api/stripe/webhook', { method: 'POST', headers: { 'stripe-signature': `t=${s},v1=${await signPayload('whsec_test', s, raw)}` }, body: raw })).status, 200, type);
};

const browser = await chromium.launch(), problems = [];
let step = '';
const log = (s) => { step = s; console.log('  ·', s); };
try {
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true })).newPage();
  page.on('console', (m) => { if (m.type() === 'error' && !/status of (400|401|403|409)\b/.test(m.text())) problems.push(`${step}: ${m.text()}`); });
  page.on('pageerror', (e) => problems.push(`${step}: ${e.message}`));
  page.setDefaultTimeout(10000);
  const yes = async () => { await page.waitForSelector('#ask[open]'); await page.click('#ask-yes'); };
  const shot = async (name) => { await page.waitForTimeout(700); await page.screenshot({ path: out + name, fullPage: true }); };
  const fits = async (what) => { await page.setViewportSize({ width: 390, height: 844 }); await page.waitForTimeout(500); assert.deepEqual(await page.evaluate(() => (document.documentElement.scrollWidth <= 390 ? [] : [...document.querySelectorAll('#view *')].filter((x) => x.getBoundingClientRect().right > 391).slice(-3).map((x) => x.outerHTML.slice(0, 200)))), [], `${what} fits a phone`); await shot(`c1-${what.replace(/\W+/g, '-')}-phone.png`); await page.setViewportSize({ width: 1280, height: 900 }); };
  const leadId = await env.DB.prepare("SELECT id FROM leads WHERE business = 'Acme Plumbing'").first('id');
  const t = Date.now();
  await env.DB.prepare("INSERT INTO meetings (lead_id, booked_by, starts_at, ends_at, prospect_name, prospect_email, video_link, status, created_at) VALUES (?, 3, ?, ?, 'Dana Reyes', 'dana@acme.example', 'https://meet.google.com/x', 'booked', ?)").bind(leadId, t - 3600e3, t - 2700e3, t).run();
  await env.DB.prepare("UPDATE leads SET status = 'Meeting Booked' WHERE id = ?").bind(leadId).run();

  log('Home tells an owner that a past meeting has no result yet');
  await page.goto(url + '/team/');
  await page.fill('#l-email', 'sam@gleyde.test'); await page.fill('#l-pw', SEED_PASSWORD); await page.click('#login-form button[type=submit]');
  await page.waitForSelector('#start-calling');
  await page.goto(url + '/team/#/owner');
  await page.waitForSelector('text=mark the meeting held, no-show or canceled');
  await page.waitForSelector('#backup-card');
  await shot('c1-overview.png');

  log('after the meeting: marked held, the recap is written out, Mark sent moves to the next note');
  await page.goto(url + '/team/#/meetings');
  await page.locator('.panel', { hasText: 'Acme Plumbing' }).locator('button:has-text("Held")').click(); await yes();
  await page.waitForSelector('#followups details.followup[open]');
  const note = await page.textContent('#followups');
  assert.match(note, /note 1 of 3, the recap/); assert.match(note, /Hi Dana,/); assert.match(note, /Due now/);
  assert.match(await page.getAttribute('#followups a:has-text("Open in email")', 'href'), /^mailto:dana%40acme\.example\?cc=/);
  await shot('c1-followups.png'); await fits('follow ups');
  await page.click('#followups button:has-text("Mark sent")'); await yes();
  await page.waitForSelector('#followups >> text=note 2 of 3');

  log('deal: from February 1 the form offers paying ahead, and shows the sum before saving');
  const from = PAY_AHEAD.from; PAY_AHEAD.from = 0;
  await page.reload(); await page.waitForSelector('text=Record closed deal');
  await page.click('text=Record closed deal');
  await page.selectOption('#dl-pkg', 'starter'); await page.fill('#dl-monthly', '750'); await page.selectOption('#dl-ahead', '3');
  assert.match(await page.textContent('#dl-ahead-note'), /\$675\.00 a month after the discount, so \$2,025\.00 every 3 months/);
  await shot('c1-deal-form.png');
  await page.click('dialog button[type=submit]');
  await page.waitForSelector('#deal-done'); await page.click('#deal-done button:has-text("Close")');
  PAY_AHEAD.from = from;

  log('payment link: the client must tick the agreement, and the page says what is charged and when');
  await page.goto(url + '/team/#/payouts');
  await page.click('button:has-text("payment link")'); await yes();
  await page.waitForSelector('text=Payment link made');
  const link = stripe.find((c) => c.path === '/v1/payment_links').body, consent = link.get('custom_text[terms_of_service_acceptance][message]');
  assert.equal(link.get('consent_collection[terms_of_service]'), 'required');
  assert.match(consent, /\/agreement\//); assert.match(consent, /\$2,025(\.00)? for every 3 months/);
  assert.match(await page.textContent('#view'), /3 months/);
  await shot('c1-payouts-link.png');
  assert.equal((await real(url + '/agreement/')).status, 200);

  log('the client pays: the accepted agreement version and the setup fee show on Payouts');
  const dealId = await env.DB.prepare('SELECT id FROM deals').first('id');
  await webhook('checkout.session.completed', { id: 'cs_1', subscription: 'sub_1', customer: 'cus_1', metadata: { deal_id: String(dealId), agreement: AGREEMENT.version }, consent: { terms_of_service: 'accepted' }, customer_details: { email: 'dana@acme.example' }, payment_status: 'paid' });
  await webhook('invoice.paid', { id: 'in_1', amount_paid: 50000, billing_reason: 'subscription_create', subscription: 'sub_1', metadata: { deal_id: String(dealId) } });
  await page.goto(url + '/team/#/owner'); await page.goto(url + '/team/#/payouts');
  await page.waitForSelector('button:has-text("Start billing")');
  assert.match(await page.textContent('#view'), /Agreement accepted/);
  await shot('c1-payouts-paid.png'); await fits('payouts');

  log('setup: Home and Clients say who paid; adding them fills in what the lead already holds');
  await page.goto(url + '/team/#/owner'); await page.waitForSelector('text=Acme Plumbing paid the setup fee');
  await page.goto(url + '/team/#/clients'); await page.waitForSelector('.signed-client');
  await shot('c1-clients.png');
  await page.click('.signed-client button');
  for (const [id, v] of [['c-business', 'Acme Plumbing'], ['c-city', 'Tulsa'], ['c-state', 'OK'], ['c-niche', 'Plumber'], ['c-contactName', 'Dana Reyes'], ['c-contactEmail', 'dana@acme.example']]) assert.equal(await page.inputValue('#' + id), v, id);
  await page.click('#dlg button[type=submit]'); await page.waitForSelector('.client-title');
  await page.click('.client-tabs a:has-text("Tasks")'); await page.click('button:has-text("Add the starting tasks")'); await yes(); await page.waitForSelector('.tasks .task');
  await shot('c1-client-tasks.png');
  await page.goto(url + '/team/#/clients'); await page.waitForSelector('#add-client'); await page.waitForTimeout(300);
  assert.equal(await page.locator('.signed-client').count(), 0, 'once added, the reminder goes away');

  log('Start billing: says exactly what is charged, once, after setup is delivered');
  await page.goto(url + '/team/#/payouts'); await page.click('button:has-text("Start billing")');
  assert.match(await page.locator('dialog[open]').last().innerText(), /charges the client \$2,025\.00 today, then again every 3 months/);
  await page.waitForTimeout(400); await page.screenshot({ path: out + 'c1-start-billing.png' });
  await page.locator('dialog[open] input[type=checkbox]').check(); await page.locator('dialog[open] button:has-text("Start billing")').click();
  await page.waitForSelector('text=Monthly billing started');
  await webhook('invoice.paid', { id: 'in_2', amount_paid: 202500, billing_reason: 'subscription_update', subscription: 'sub_1', metadata: { deal_id: String(dealId) } });
  assert.equal(await env.DB.prepare('SELECT COUNT(*) n FROM commissions WHERE client_paid_at IS NOT NULL').first('n'), 4, 'the setup fee and months 1 to 3');

  log('first report: the client\'s own numbers open it, and an owner sends it');
  const cid = await env.DB.prepare('SELECT id FROM clients').first('id');
  await page.goto(`${url}/team/#/clients/${cid}/report`); await page.waitForSelector('#client-numbers #num-calls');
  await page.fill('#num-calls', '42'); await page.click('#client-numbers button[type=submit]'); await page.waitForSelector('#client-numbers .form-status.ok');
  await shot('c1-report-tab.png');

  log('Do Not Call Registry: an owner loads a list, and a listed business number is blocked');
  await page.goto(url + '/team/#/dnc'); await page.waitForSelector('#registry-panel');
  const nums = []; for (let i = 0; i < REGISTRY.minNumbers + 50; i++) nums.push(`918,${String(2000000 + i * 97).slice(0, 7)}`); nums.push('918,5550163');
  writeFileSync('/tmp/918.txt', nums.sort().join('\r\n'));
  await page.setInputFiles('#registry-file', '/tmp/918.txt'); await page.click('#registry-go'); await yes();
  await page.waitForSelector('#registry-status.ok', { timeout: 20000 });
  assert.equal(await env.DB.prepare("SELECT COUNT(*) n FROM dnc WHERE phone_norm = '9185550163' AND source = 'registry'").first('n'), 1);
  await shot('c1-registry.png'); await fits('registry');

  log('backup: connect Google once, then a copy goes to Drive');
  const { url: go } = await page.evaluate(() => fetch('/api/cc/google/connect', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }).then((r) => r.json()));
  await page.goto(`${url}/api/cc/google/callback?code=c&state=${new URL(go).searchParams.get('state')}`);
  await page.waitForSelector('text=Google Calendar is connected');
  await page.goto(url + '/team/#/owner'); await page.waitForSelector('#backup-drive');
  await page.click('#backup-drive'); await yes(); await page.waitForSelector('#backup-card .form-status.ok');
  assert.equal(drive.length, 1);
  await page.locator('#backup-card').screenshot({ path: out + 'c1-backup.png' });

  assert.deepEqual(problems, []);
  console.log('\ne2e-client1 passed');
} catch (e) { console.error('e2e-client1 FAILED at step:', step, '\n', e, '\nconsole problems:', problems); process.exitCode = 1; } finally { await browser.close(); server.close(); }
