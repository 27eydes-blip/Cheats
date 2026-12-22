// Owner alerts: a short post in the private #owners channel of the team Discord when something
// important happens (a meeting is booked, someone runs the free check, a Stripe payment comes in,
// a new caller asks for an account). Tristan asked for these on 2026-12-18.
//
// Needs env.DISCORD_OWNERS_WEBHOOK (secret): the webhook URL of #owners
// (Discord > #owners > Edit Channel > Integrations > Webhooks). Without it nothing is posted.
//
// Discord rule: no lead or client contact details in the server. Alerts carry only a business
// name, city, time, amount and a caller's first name. As a second guard, anything that looks like
// an email address or a phone number is blanked out before posting, and no @mention can ping.
// An alert never blocks or breaks the action that caused it.

import { MEETINGS } from './config.js';
import { rateLimit } from './http.js';

const WEBHOOK_RE = /^https:\/\/(?:canary\.|ptb\.)?discord(?:app)?\.com\/api\/webhooks\/\d+\/[\w-]+$/;

export const discordConfigured = (env) => WEBHOOK_RE.test(String(env?.DISCORD_OWNERS_WEBHOOK || ''));

// blank out contact details and stop Discord markdown or mentions from changing the message
export function clean(s) {
  return String(s ?? '')
    .replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, '•••')
    .replace(/(?:\+?1[\s.-]*)?\(?\d{3}\)?[\s.-]*\d{3}[\s.-]*\d{4}\b/g, '•••')
    .replace(/@/g, '@\u200b')
    .replace(/([\\*_~`|>#[\]()])/g, '\\$1')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 150);
}

export const firstName = (name) => clean(String(name || '').trim().split(/\s+/)[0] || 'a caller');

// "Sat, Dec 20, 3:00 PM EST" in the business's own time zone (Detroit)
export const fmtAlertTime = (t) => new Intl.DateTimeFormat('en-US', { timeZone: MEETINGS.timezone, weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }).format(new Date(t));

export const money = (cents) => `$${(Number(cents || 0) / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

// lines: already-cleaned text (build them with clean() around anything that came from a person)
export async function ownerAlert(env, lines, fetchImpl = fetch) {
  if (!discordConfigured(env)) return { sent: false, error: 'not configured' };
  const content = (Array.isArray(lines) ? lines : [lines]).filter(Boolean).join('\n').slice(0, 1900);
  try {
    const r = await fetchImpl(env.DISCORD_OWNERS_WEBHOOK, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ content, username: 'Gleyde Alerts', allowed_mentions: { parse: [] } }),
      signal: AbortSignal.timeout(5000),
    });
    if (!r.ok) { console.log(JSON.stringify({ at: 'discord/alert', status: r.status })); return { sent: false, error: `HTTP ${r.status}` }; }
    return { sent: true };
  } catch (e) {
    console.log(JSON.stringify({ at: 'discord/alert', error: e.name }));
    return { sent: false, error: e.name === 'TimeoutError' ? 'timed out' : 'request failed' };
  }
}

// run the alert after the response when the runtime allows it, so the visitor never waits on Discord
export function alertLater(env, ctx, lines) {
  if (!discordConfigured(env)) return null;
  const p = ownerAlert(env, lines).catch(() => ({ sent: false }));
  if (ctx?.waitUntil) ctx.waitUntil(p);
  return p;
}

// ---------- something broke: tell the owners once, not on every failed request ----------
// (Dec 21 2026 gaps review: nobody would know the site was failing until a caller said so.)
// kind: 'error' (a request failed on our side), 'writes' (the database's daily write limit was reached)
// or 'cron' (a timed job failed). At most one alert per kind every PROBLEM_QUIET_MIN minutes: a counter in
// the database is shared by every running copy of the Worker, and a timer in memory still holds one copy
// back when the database itself is the thing that is down.
export const PROBLEM_QUIET_MIN = 30;
const lastProblem = new Map();
const PROBLEM_TEXT = {
  error: 'The website hit an error and showed someone "Something went wrong on our side".',
  writes: 'The database reached its daily write limit, so the team cannot save changes until it resets (midnight UTC).',
  cron: 'A timed job (lead top-up or meeting reminders) failed.',
};
// an address with any link token taken out, so a report or meeting link never lands in the channel
export const safeWhere = (path) => clean(String(path || '').split('?')[0].replace(/[A-Za-z0-9_-]{16,}/g, '(link)').slice(0, 80));

// Returns a promise that settles when the alert has been posted (or skipped); it never throws. The caller
// hands it to ctx.waitUntil so the visitor's answer never waits on it.
export async function problemAlert(env, kind, { where = '', what = '' } = {}, now = Date.now(), fetchImpl) {
  try {
    if (!discordConfigured(env) || !PROBLEM_TEXT[kind]) return null;
    const last = lastProblem.get(kind) || 0;
    if (now - last < PROBLEM_QUIET_MIN * 60e3) return null;
    lastProblem.set(kind, now);
    let allowed = true;
    try { allowed = (await rateLimit(env, `all:problem:${kind}:${PROBLEM_QUIET_MIN * 60}`, 1, PROBLEM_QUIET_MIN * 60)).ok; } catch { /* the database is down: the timer above is the only guard */ }
    if (!allowed) return null;
    const lines = [`🚨 ${PROBLEM_TEXT[kind]}`, where ? `Where: ${safeWhere(where)}` : null, what ? `What: ${clean(what)}` : null,
      `One alert at most every ${PROBLEM_QUIET_MIN} minutes. Details: Cloudflare > Workers > gleyde-visibility > Logs.`];
    return await ownerAlert(env, lines, fetchImpl);
  } catch { return null; }
}
// tests only: forget the in-memory timers
export const resetProblemAlerts = () => lastProblem.clear();
