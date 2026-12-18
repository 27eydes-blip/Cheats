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
