// Browser end-to-end check (Chromium via Playwright) of the public site, report and Command Center,
// on the test server (real Worker code, node:sqlite D1, fixture websites). Fails on any console
// error, which includes Content-Security-Policy violations. Screenshots go to test-results/.
//   npm run e2e
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { start, seed, SEED_PASSWORD } from './server.mjs';
import { importLeads } from '../src/cc/api.js';

const out = new URL('../test-results/', import.meta.url).pathname;
mkdirSync(out, { recursive: true });
const PORT = 8791;
const { server, env, url } = await start(PORT);
await seed(env);
const browser = await chromium.launch();
const problems = [];
let step = '';
const watch = (page, who) => {
  // expected refusals (400/403/409/422 the UI handles) are logged by the browser too: ignore those
  page.on('console', (m) => { if (m.type() === 'error' && !/status of (400|401|403|409|422)\b/.test(m.text())) problems.push(`${who} @ ${step}: ${m.text()}`); });
  page.on('pageerror', (e) => problems.push(`${who} @ ${step}: ${e.message}`));
};
const log = (s) => { step = s; console.log('  ·', s); };

try {
  // ---------- public site on a phone ----------
  const phone = await browser.newPage({ viewport: { width: 390, height: 844 } });
  watch(phone, 'public');
  log('landing page loads with the hero, schema and no horizontal scroll');
  await phone.goto(url + '/');
  assert.match(await phone.textContent('h1'), /does it say your name\?/);
  assert.equal(await phone.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  const ld = await phone.evaluate(() => JSON.parse(document.querySelector('script[type="application/ld+json"]').textContent));
  assert.ok(ld['@graph'].some((n) => n['@type'] === 'FAQPage'));
  log('unknown address: a real 404 page, not an empty response');
  const nf = await phone.request.get(url + '/no-such-page');
  assert.equal(nf.status(), 404);
  assert.match(await nf.text(), /Page not found/);
  log('keyboard: first Tab lands on the skip link');
  await phone.keyboard.press('Tab');
  assert.equal(await phone.evaluate(() => document.activeElement.className), 'skip');
  log('phone menu: opens with focus inside, Escape closes it and gives focus back');
  await phone.click('.menu-btn');
  await phone.waitForSelector('#menu.open');
  assert.equal(await phone.getAttribute('.menu-btn', 'aria-expanded'), 'true');
  assert.equal(await phone.evaluate(() => document.activeElement.textContent), 'How it works');
  assert.equal(await phone.evaluate(() => document.getElementById('main').inert), true);
  await phone.keyboard.press('Escape');
  await phone.waitForFunction(() => document.getElementById('menu').hidden);
  assert.equal(await phone.evaluate(() => document.activeElement.className), 'menu-btn');
  assert.equal(await phone.evaluate(() => document.getElementById('main').inert), false);
  log('phone menu: a link closes the menu and scrolls to its section');
  await phone.click('.menu-btn');
  await phone.waitForSelector('#menu.open');
  await phone.click('#menu a[href="#faq"]');
  await phone.waitForFunction(() => document.getElementById('menu').hidden);
  // the FAQ is the last section: on a tall screen the page ends before its top can reach the bar
  await phone.waitForFunction(() => Math.abs(document.getElementById('faq').getBoundingClientRect().top) < 140 || innerHeight + scrollY >= document.documentElement.scrollHeight - 4);
  await phone.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }));

  log('desktop nav: links scroll to sections, the active one is marked, the bar turns to glass');
  const desk = await browser.newPage({ viewport: { width: 1366, height: 860 } });
  watch(desk, 'desk');
  await desk.goto(url + '/');
  assert.equal(await desk.isVisible('.menu-btn'), false);
  assert.equal(await desk.evaluate(() => document.getElementById('topbar').classList.contains('scrolled')), false);
  await desk.click('.nav-links a[href="#fix"]');
  await desk.waitForFunction(() => document.querySelector('.nav-links a[href="#fix"]').getAttribute('aria-current') === 'true');
  assert.equal(await desk.evaluate(() => document.getElementById('topbar').classList.contains('scrolled')), true);
  await desk.close();


  log('free check: validation, then a full run');
  await phone.click('#a-submit');
  assert.match(await phone.textContent('#a-name-err'), /business name/);
  await phone.fill('#a-name', 'Acme Plumbing');
  await phone.fill('#a-url', 'acmeplumbing.example.com');
  await phone.fill('#a-city', 'Tulsa');
  await phone.selectOption('#a-state', 'OK');
  await phone.fill('#a-industry', 'Plumber');
  await phone.check('#a-consent');
  await phone.fill('#a-cname', 'Dana Reyes');
  await phone.fill('#a-email', 'dana@acme.example');
  await phone.click('#a-submit');
  await phone.waitForSelector('#scan:not([hidden])');
  assert.equal(await phone.getAttribute('#snd', 'aria-pressed'), 'false', 'sound is off by default');
  assert.equal(await phone.evaluate(() => document.querySelector('main').inert), true, 'the page behind the scan is inert');
  await phone.waitForSelector('#a-results:not([hidden])');
  assert.match(await phone.textContent('#a-status'), /Your score is \d+ out of 100/);
  assert.ok(await phone.locator('.badge.st-skip').count() >= 1, 'checks that could not run are shown as such');

  log('scan takeover: skip to the score reveal, real score and tier');
  await phone.waitForSelector('.scan.scanning');
  await phone.screenshot({ path: out + 'scan-phone.png' });
  await phone.click('#scan-skip');
  await phone.waitForSelector('.reveal-actions.in', { timeout: 15000 });
  const score = Number((await phone.textContent('#a-status')).match(/score is (\d+)/)[1]);
  assert.equal(Number(await phone.textContent('#ring-n')), score, 'the ring shows the real score');
  assert.match(await phone.textContent('#tier'), /^(Invisible|Barely There|Visible|Dominant)$/);
  assert.equal(await phone.isHidden('#scan-skip'), true);
  await phone.screenshot({ path: out + 'reveal-phone.png' });
  await phone.click('#reveal-see');
  await phone.waitForSelector('#scan', { state: 'hidden' });
  assert.equal(await phone.evaluate(() => document.querySelector('main').inert), false);

  log('results: unlock a fix card, score card, booking prefill');
  const unlock = phone.locator('.fcard .unlock').first();
  if (await unlock.count()) {
    await unlock.click();
    assert.equal(await phone.locator('.fcard .body').first().isVisible(), true);
    assert.equal(await unlock.isHidden(), true);
  }
  assert.equal(await phone.locator('.card-share canvas').count(), 1);
  await phone.screenshot({ path: out + 'public-results-phone.png', fullPage: false });
  await phone.locator('.result-cta .btn-mega').click();
  await phone.waitForFunction(() => /I ran the free AI Visibility Check for Acme Plumbing/.test(document.querySelector('#c-message').value));
  assert.equal(await phone.inputValue('#c-business'), 'Acme Plumbing');
  assert.equal(await phone.inputValue('#c-email'), 'dana@acme.example');

  log('private address is refused with a plain reason, and the takeover closes');
  await phone.fill('#a-url', 'http://169.254.169.254/latest/meta-data');
  await phone.click('#a-submit');
  await phone.waitForFunction(() => document.querySelector('#a-url-err').textContent.length > 0);
  assert.match(await phone.textContent('#a-url-err'), /private|reserved/);
  await phone.waitForSelector('#scan', { state: 'hidden' });

  log('a site we cannot check: friendly panel inside the takeover, then "Try another website"');
  await phone.fill('#a-url', 'nowhere.example.com');
  await phone.click('#a-submit');
  await phone.waitForSelector('.scan-fail:not([hidden])', { timeout: 20000 });
  assert.match(await phone.textContent('#fail-msg'), /could not look up/i);
  assert.equal(await phone.evaluate(() => document.activeElement.id), 'fail-retry', 'focus moves to the retry button');
  assert.equal(await phone.isHidden('#scan-skip'), true);
  await phone.screenshot({ path: out + 'scan-fail-phone.png' });
  await phone.click('#fail-retry');
  await phone.waitForSelector('#scan', { state: 'hidden' });
  assert.equal(await phone.evaluate(() => document.activeElement.id), 'a-url', 'back in the address field');
  assert.match(await phone.textContent('#a-status'), /could not look up/i, 'the status line keeps the reason');
  await phone.fill('#a-url', 'acmeplumbing.example.com');

  log('reduced motion: calm page, scan still works');
  const calm = await browser.newPage({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
  watch(calm, 'calm');
  await calm.goto(url + '/');
  assert.equal(await calm.locator('.how.is-sticky').count(), 0, 'no scroll-jacked story with reduced motion');
  assert.equal(await calm.evaluate(() => document.body.classList.contains('has-cursor')), false);
  await calm.fill('#a-name', 'Bad Plumb'); await calm.fill('#a-url', 'badplumb.example.com'); await calm.fill('#a-city', 'Tulsa'); await calm.fill('#a-industry', 'Plumber');
  await calm.click('#a-submit');
  await calm.waitForSelector('.reveal-actions.in', { timeout: 20000 });
  assert.equal(await calm.evaluate(() => document.querySelector('.scan').classList.contains('shake')), false, 'no screen shake');
  await calm.close();

  log('first paint (inline critical CSS only, before the deferred stylesheet and scripts) fits a phone screen');
  const bare = await browser.newPage({ viewport: { width: 360, height: 640 }, isMobile: true, hasTouch: true });
  await bare.route(/\/build\/.*\.(js|css)(\?|$)/, (r) => r.abort());
  await bare.goto(url + '/');
  const widths = await bare.evaluate(() => [document.documentElement.scrollWidth, innerWidth]);
  assert.ok(widths[0] <= 360 && widths[1] <= 360, `page lays out at ${widths.join('/')} px wide on a 360 px phone before the full CSS loads`);
  await bare.close();

  log('report page and PDF');
  await phone.goto(url + '/');
  await phone.fill('#a-name', 'Bad Plumb'); await phone.fill('#a-url', 'badplumb.example.com'); await phone.fill('#a-city', 'Tulsa'); await phone.fill('#a-industry', 'Plumber');
  await phone.click('#a-submit');
  await phone.waitForSelector('#a-results:not([hidden])');
  await phone.click('#scan-close');
  await phone.waitForSelector('#scan', { state: 'hidden' });
  await phone.click('text=Open full report');
  await phone.waitForSelector('#top-h');
  assert.equal(await phone.locator('.r-list > li').count(), 5);
  assert.equal(await phone.locator('.pkg').count(), 3);
  assert.equal(await phone.locator('.pkg.rec').count(), 1);
  const pdfHref = await phone.getAttribute('a[download]', 'href');
  const pdf = await phone.request.get(url + pdfHref);
  assert.equal(pdf.headers()['content-type'], 'application/pdf');
  assert.ok((await pdf.body()).subarray(0, 5).toString() === '%PDF-');
  await phone.screenshot({ path: out + 'report-phone.png' });

  log('book a meeting');
  await phone.goto(url + '/#book');
  await phone.waitForSelector('#slot-times .slot');
  await phone.fill('#c-name', 'Dana Reyes'); await phone.fill('#c-email', 'dana@acme.example'); await phone.fill('#c-message', 'Can we talk about our report?');
  await phone.click('#book-form button[type=submit]');
  await phone.waitForFunction(() => /Pick a time/.test(document.querySelector('#c-slot-err').textContent));
  await phone.click('#slot-times .slot');
  await phone.click('#book-form button[type=submit]');
  await phone.waitForSelector('#book-done:not([hidden])');
  assert.match(await phone.textContent('#book-done'), /You are booked/);
  assert.equal(await env.DB.prepare("SELECT COUNT(*) n FROM meetings WHERE prospect_email = 'dana@acme.example' AND status = 'booked' AND booked_by = 0").first('n'), 1);
  await phone.screenshot({ path: out + 'booked-phone.png' });
  assert.equal(await env.DB.prepare('SELECT COUNT(*) n FROM contact_messages').first('n'), 1);
  const consented = await env.DB.prepare('SELECT business, email, audit_token FROM leads WHERE consent_at IS NOT NULL').all();
  assert.equal(consented.results.length, 1, 'the consented check marked the matching pipeline lead (no duplicate)');
  assert.equal(consented.results[0].email, 'dana@acme.example');

  // ---------- Command Center: caller ----------
  const caller = await (await browser.newContext({ viewport: { width: 1366, height: 900 }, permissions: ['clipboard-read', 'clipboard-write'] })).newPage();
  watch(caller, 'caller');
  log('caller signs in and sees no admin areas');
  await caller.goto(url + '/team/');
  log('create account: a new caller asks for an account');
  await caller.click('#to-signup');
  await caller.fill('#s-name', 'Casey New'); await caller.fill('#s-email', 'casey@example.org'); await caller.fill('#s-pw', 'a long enough password');
  await caller.fill('#s-pw2', 'a long enough passw0rd');
  await caller.click('#signup-form button[type=submit]');
  await caller.waitForFunction(() => /do not match/.test(document.querySelector('#signup-status').textContent));
  await caller.click('#s-pw2 + .pw-eye');
  assert.equal(await caller.getAttribute('#s-pw2', 'type'), 'text', 'the eye shows the password');
  await caller.fill('#s-pw2', 'a long enough password');
  await caller.click('#signup-form button[type=submit]');
  await caller.waitForFunction(() => /account request is in/.test(document.querySelector('#signup-status').textContent));
  await caller.screenshot({ path: out + 'cc-signup.png' });
  assert.equal(await env.DB.prepare("SELECT active FROM users WHERE email = 'casey@example.org'").first('active'), 0);
  await caller.click('#to-login');
  await caller.fill('#l-email', 'alex@gleyde.test'); await caller.fill('#l-pw', SEED_PASSWORD); await caller.click('#login-form button[type=submit]');
  log('caller lands on their home screen, then starts calling');
  await caller.waitForSelector('#start-calling');
  assert.match(await caller.textContent('#view'), /Your niche: Plumber/);
  const nav = await caller.locator('#cc-nav a').allTextContents();
  assert.ok(!nav.includes('Payouts') && !nav.includes('Team') && nav.includes('Call') && nav[0] === 'Home');
  await caller.click('#start-calling');
  await caller.waitForSelector('#lead-name');
  assert.equal(await caller.getAttribute('a.brand', 'href'), '#/home', 'the logo goes to Home');
  log('caller screen: copy phone, run the audit, book a meeting');
  const leadName = await caller.textContent('#lead-name');
  await caller.click('.phone-btn');
  await caller.waitForFunction(() => document.querySelector('.phone-btn small').textContent === 'Copied');
  if (await caller.locator('text=Run the free check on their website').count()) {
    await caller.click('text=Run the free check on their website');
    await caller.waitForSelector('text=Say this (it is true, from the check):');
  }
  await caller.screenshot({ path: out + 'cc-caller.png' });
  await caller.fill('#call-note', 'Owner interested, wants Sam on the call.');
  await caller.click('.outcomes >> text=Meeting booked');
  log('booking uses the same month calendar as the website');
  await caller.waitForSelector('.cal-grid .cal-cell[aria-pressed="true"]');
  await caller.locator('.slot-times .slot').first().click();
  await caller.fill('#bk-email', 'owner@example.org');
  await caller.click('text=Book and send confirmation');
  await caller.waitForSelector('text=Meeting booked');
  assert.match(await caller.textContent('.ok-box'), /Email is not set up/);
  await caller.screenshot({ path: out + 'cc-booked.png' });
  await caller.click('text=Next lead');
  log('game: first call unlocks badges with a level-up card');
  await caller.waitForSelector('.levelup-card');
  await caller.waitForTimeout(700);
  assert.match(await caller.textContent('.levelup-card'), /Badge unlocked: On the board/);
  await caller.screenshot({ path: out + 'cc-levelup.png' });
  await caller.click('.levelup-card >> text=Keep going');
  assert.match(await caller.textContent('.game-strip'), /Lv 2\s*Audits booked/);
  assert.ok(!/Rookie|XP/.test(await caller.textContent('.game-strip')), 'no XP rank on the Call screen');
  await caller.waitForFunction((n) => { const h = document.querySelector('#lead-name'); return h && h.textContent !== n; }, leadName);
  log('caller marks no answer, then the leaderboard shows the calls');
  await Promise.all([caller.waitForResponse((r) => r.url().includes('/outcome') && r.status() === 200), caller.click('.outcomes >> text=No answer')]);
  await caller.goto(url + '/team/#/leaderboard');
  await caller.waitForSelector('.top-caller');
  assert.match(await caller.textContent('.top-caller'), /Alex Rivera/);
  assert.equal(await caller.locator('th', { hasText: 'Revenue' }).count(), 0, 'callers never see revenue');
  log('compliance: add a number to the do-not-call list');
  await caller.goto(url + '/team/#/compliance');
  await caller.fill('#dnc-phone', '(305) 555-0110'); await caller.fill('#dnc-reason', 'Asked by email');
  await caller.click('text=Add to list');
  await caller.waitForSelector('td:has-text("(305) 555-0110")');

  // ---------- Command Center: admin ----------
  const admin = await (await browser.newContext({ viewport: { width: 1366, height: 900 } })).newPage();
  watch(admin, 'admin');
  admin.on('dialog', (d) => d.accept());
  log('admin: leads list (no CSV import), meeting held, deal, payouts');
  await admin.goto(url + '/team/');
  await admin.fill('#l-email', 'sam@gleyde.test'); await admin.fill('#l-pw', SEED_PASSWORD); await admin.click('#login-form button[type=submit]');
  await admin.waitForSelector('text=Team overview');
  await admin.goto(url + '/team/#/leads');
  await admin.waitForSelector('h1:has-text("Leads")');
  assert.equal(await admin.locator('#csv').count(), 0, 'no CSV import on the website');
  await importLeads(env, 'business,owner,phone,website,city,state,industry\nPeak HVAC,Jo,512-555-0188,peakhvac.example.com,Austin,TX,HVAC\n');
  await admin.screenshot({ path: out + 'cc-pipeline.png' });
  await admin.goto(url + '/team/#/calendar');
  await admin.waitForSelector('text=Held');
  const alexMeeting = admin.locator('.panel', { hasText: 'booked by Alex Rivera' });
  await alexMeeting.locator('button:has-text("Held")').click();
  await admin.waitForSelector('.panel:has-text("booked by Alex Rivera") >> text=Record closed deal');
  await admin.locator('.panel', { hasText: 'booked by Alex Rivera' }).locator('text=Record closed deal').click();
  await admin.selectOption('#dl-pkg', 'growth');
  assert.equal(await admin.inputValue('#dl-setup'), '1000', 'package prices fill in');
  assert.equal(await admin.inputValue('#dl-monthly'), '2000');
  await admin.click('dialog button[type=submit]');
  await admin.waitForFunction(() => /Deal recorded/.test(document.querySelector('dialog .form-status').textContent));
  assert.match(await admin.textContent('dialog .form-status'), /Setup fee \$250\.00, Month 1 \$500\.00, Month 2 \$500\.00, Month 3 \$500\.00/);
  await admin.click('#dlg-close');
  log('payouts: commission waits on the client, then is owed, then paid');
  await admin.goto(url + '/team/#/payouts');
  await admin.waitForSelector('.panel tbody tr');
  assert.equal(await admin.locator('.panel tbody tr').count(), 4);
  await admin.locator('button:has-text("Client paid")').first().click();
  await admin.waitForSelector('button:has-text("Mark paid to caller")');
  await admin.click('button:has-text("Mark paid to caller")');
  await admin.waitForFunction(() => document.querySelectorAll('.pill.ok').length === 1);
  await admin.screenshot({ path: out + 'cc-payouts.png', fullPage: true });
  await admin.goto(url + '/team/#/leaderboard');
  await admin.waitForSelector('th:has-text("Revenue")');
  await admin.goto(url + '/team/#/team');
  await admin.waitForSelector('text=Waiting for approval (1)');
  assert.equal(await admin.locator('tr:has-text("Tristan") button').count(), 0, 'owner rows have no buttons');
  log('admin gives Bo the HVAC niche; the imported HVAC lead goes to Bo only');
  await admin.waitForSelector('text=Leads with no caller yet');
  await admin.fill('input[aria-label="Niche for Bo Chen"]', 'HVAC');
  await admin.press('input[aria-label="Niche for Bo Chen"]', 'Tab');
  await admin.waitForFunction(() => /Niche saved\. 1 lead went to Bo Chen/.test(document.querySelector('#view .form-status').textContent));
  await admin.screenshot({ path: out + 'cc-team.png', fullPage: true });
  assert.equal(await env.DB.prepare("SELECT u.name FROM leads l JOIN users u ON u.id = l.assigned_to WHERE l.business = 'Peak HVAC'").first('name'), 'Bo Chen');
  log('Leads: the caller\'s own To call list, and logging a call from it');
  await caller.goto(url + '/team/#/pipeline');
  await caller.waitForSelector('h1:has-text("Leads")');
  await caller.waitForSelector('.chip[aria-pressed="true"]:has-text("To call")');
  const nav2 = await caller.locator('#cc-nav a').allTextContents();
  assert.ok(nav2.includes('Leads') && !nav2.includes('Pipeline'));
  const mine = await caller.locator('.tbl tbody tr').allTextContents();
  assert.ok(mine.length >= 1 && mine.every((t) => /Plumber/.test(t)), 'a caller sees only their own niche');
  await caller.screenshot({ path: out + 'cc-my-leads.png', fullPage: true });
  const before = await caller.locator('.tbl tbody tr').count();
  await caller.locator('.log-call').first().click();
  await caller.waitForSelector('dialog .outcomes');
  await caller.click('dialog .outcomes >> text=Wrong number');
  await caller.waitForFunction((n) => !document.querySelector('#dlg').open && document.querySelectorAll('.tbl tbody tr').length < n || (n === 1 && document.querySelector('#view p.muted')?.textContent.includes('Nobody left')), before);

  log('change password dialog: confirmation and show-password eyes');
  await admin.click('#pw-btn');
  await admin.fill('#pw-cur', SEED_PASSWORD); await admin.fill('#pw-new', 'brand new password 1'); await admin.fill('#pw-new2', 'brand new password 2');
  await admin.click('dialog button[type=submit]');
  await admin.waitForFunction(() => /do not match/.test(document.querySelector('dialog .form-status').textContent));
  assert.equal(await admin.locator('dialog .pw-eye').count(), 3);
  await admin.click('#pw-new2 + .pw-eye');
  assert.equal(await admin.getAttribute('#pw-new2', 'type'), 'text');
  await admin.screenshot({ path: out + 'cc-change-password.png' });
  await admin.click('#dlg-close');

  log('home screens after a day of work: caller and admin');
  await caller.goto(url + '/team/#/home');
  await caller.waitForSelector('#start-calling');
  const ch = await caller.textContent('#view');
  assert.match(ch, /Dials/); assert.match(ch, /Your upcoming audits/); assert.match(ch, /Earnings/); assert.match(ch, /Team goal this week/);
  await caller.screenshot({ path: out + 'cc-home-caller.png', fullPage: true });
  await admin.goto(url + '/team/#/home');
  await admin.waitForSelector('text=Team overview');
  const ah = await admin.textContent('#view');
  assert.match(ah, /Needs you/); assert.match(ah, /Casey New signed up/); assert.match(ah, /New monthly revenue/); assert.match(ah, /Alex Rivera/);
  await admin.screenshot({ path: out + 'cc-home-admin.png', fullPage: true });
  await caller.setViewportSize({ width: 390, height: 844 });
  await caller.reload(); await caller.waitForSelector('#start-calling');
  assert.ok(await caller.evaluate(() => document.documentElement.scrollWidth <= 390), 'caller home fits a phone');
  await caller.screenshot({ path: out + 'cc-home-caller-phone.png', fullPage: true });

  log('approving an account takes a checkbox and the typed name');
  await admin.goto(url + '/team/#/team');
  await admin.click('[data-approve]');
  await admin.waitForSelector('#acct-go');
  assert.ok(await admin.isDisabled('#acct-go'));
  await admin.check('#acct-ack');
  await admin.fill('#acct-confirm', 'Casey');
  assert.ok(await admin.isDisabled('#acct-go'), 'a partial name does not unlock it');
  await admin.fill('#acct-confirm', 'Casey New');
  await admin.screenshot({ path: out + 'cc-approve.png' });
  await admin.click('#acct-go');
  await admin.waitForFunction(() => /Casey New is approved/.test(document.querySelector('#view .form-status').textContent));
  assert.equal(await env.DB.prepare("SELECT active FROM users WHERE email = 'casey@example.org'").first('active'), 1);

  log('owners change one caller\'s commission with the same confirm steps');
  await admin.click('tr:has-text("Bo Chen") [data-commission]');
  await admin.waitForSelector('#cm-go');
  assert.ok(await admin.isDisabled('#cm-go'));
  await admin.fill('#cm-setup', '30');
  await admin.check('#cm-ack');
  await admin.fill('#cm-confirm', 'Bo Chen');
  await admin.screenshot({ path: out + 'cc-commission.png' });
  await admin.click('#cm-go');
  await admin.waitForFunction(() => /Bo Chen's commission is now 30% of setup/.test(document.querySelector('#view .form-status').textContent));
  assert.match(await admin.textContent('tr:has-text("Bo Chen")'), /30% of setup \+ 25% of months 1-3 \(custom\)/);

  log('caller cannot reach admin APIs even by URL');
  const r = await caller.request.get(url + '/api/cc/payouts');
  assert.equal(r.status(), 403);

  assert.deepEqual(problems, [], 'console errors or CSP violations');
  console.log('\ne2e passed');
} catch (e) {
  console.error('\ne2e FAILED at step:', step, '\n', e, '\nconsole problems:', problems);
  process.exitCode = 1;
} finally {
  await browser.close();
  server.close();
}
