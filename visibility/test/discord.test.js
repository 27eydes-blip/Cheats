import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clean, firstName, money, ownerAlert, discordConfigured } from '../src/discord.js';

test('clean: no emails, phone numbers, mentions or markdown get through', () => {
  assert.equal(clean('Call (517) 555-0142 or 517.555.0142 now'), 'Call ••• or ••• now');
  assert.equal(clean('Mail bob@shop.example.com'), 'Mail •••');
  assert.equal(clean('@everyone free stuff'), '@\u200beveryone free stuff');
  assert.equal(clean('**bold** _x_'), '\\*\\*bold\\*\\* \\_x\\_');
  assert.equal(clean('Smith\n\nPlumbing'), 'Smith Plumbing');
  assert.equal(clean('x'.repeat(500)).length, 150);
  assert.equal(firstName('  Alex   Caller '), 'Alex');
  assert.equal(firstName(''), 'a caller');
  assert.equal(money(150000), '$1,500.00');
});

test('ownerAlert: only a real Discord webhook URL, never throws', async () => {
  assert.equal(discordConfigured({}), false);
  assert.equal(discordConfigured({ DISCORD_OWNERS_WEBHOOK: 'https://evil.example/api/webhooks/1/x' }), false);
  assert.equal(discordConfigured({ DISCORD_OWNERS_WEBHOOK: 'https://discord.com/api/webhooks/1/x-Y_z' }), true);
  assert.deepEqual(await ownerAlert({}, 'hi'), { sent: false, error: 'not configured' });
  const env = { DISCORD_OWNERS_WEBHOOK: 'https://discord.com/api/webhooks/1/x' };
  let body;
  assert.deepEqual(await ownerAlert(env, ['a', null, 'b'], async (_u, init) => { body = JSON.parse(init.body); return new Response(null, { status: 204 }); }), { sent: true });
  assert.equal(body.content, 'a\nb');
  assert.deepEqual(body.allowed_mentions, { parse: [] });
  assert.equal((await ownerAlert(env, 'x', async () => { throw new TypeError('down'); })).sent, false);
});
