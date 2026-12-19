// The Google reviews check must not say Google lookups are "not set up" when the lookup ran and found
// no listing (our own site's check said that on 2026-12-19, although the Places key is set).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkReviews } from '../src/audit/checks.js';

const snap = (places) => ({ input: { name: 'Gleyde Marketing', city: 'East Lansing' }, places, pages: [], home: { url: 'https://example.com/', html: '' } });

test('reviews check: no listing found, lookup error and no key each say what really happened', () => {
  const none = checkReviews(snap({ match: null }));
  assert.equal(none.status, 'skip');
  assert.match(none.found, /found no Google Business Profile for “Gleyde Marketing” in East Lansing/);
  assert.doesNotMatch(none.found, /not set up/);
  const err = checkReviews(snap({ error: 'timeout' }));
  assert.match(err.found, /Google did not return your listing \(timeout\)/);
  assert.match(checkReviews(snap(null)).found, /not set up on this server/);
});

test('Gemini errors show Google\u2019s reason without the key', async () => {
  const { askGemini } = await import('../src/cc/client-extras.js');
  const fx = async () => new Response(JSON.stringify({ error: { code: 403, message: 'Generative Language API has not been used in project 123 before or it is disabled. key AIzaSyA1234567890abcdefghijklmnop' } }), { status: 403 });
  const r = await askGemini({ GEMINI_API_KEY: 'k' }, 'q', fx);
  assert.match(r.error, /^Gemini answered HTTP 403\. Google says: Generative Language API has not been used/);
  assert.doesNotMatch(r.error, /AIza/);
});
