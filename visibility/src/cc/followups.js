// What happens after a meeting (Tristan, Dec 22 2026). Two short lists for the owners:
//   unmarked   the call's time has passed and nobody said whether it was held, missed or canceled
//   due        it was held, no deal yet: which of the three notes from the Selling Plan is next, and when
// The note is written out with what we know, and an owner sends it from their own email. The site never
// sends one by itself: an owner presses "Mark sent" or "Stop". The words match the Selling Plan document.

import { HttpError, readJson } from '../http.js';
import { BRAND, FOLLOW_UPS, MEETINGS, newYearRateOn, NEW_YEAR_RATE } from '../config.js';
import { localDate, zonedToUtc } from './calendar.js';

const DAY = 86400e3;
const ready = new WeakSet();
export async function ensureFollowUps(env) {
  if (ready.has(env.DB)) return;
  const have = new Set((await env.DB.prepare('PRAGMA table_info(meetings)').all()).results.map((c) => c.name));
  for (const [n, type] of [['followup_n', 'INTEGER NOT NULL DEFAULT 0'], ['followup_at', 'INTEGER'], ['followup_off', 'INTEGER']]) {
    if (!have.has(n)) { try { await env.DB.prepare(`ALTER TABLE meetings ADD COLUMN ${n} ${type}`).run(); } catch (e) { if (!/duplicate column/i.test(String(e?.message))) throw e; } }
  }
  ready.add(env.DB);
}

// the start of the day `add` days after a meeting, in the team's time zone
const dayAfter = (at, add) => { const { y, mo, d } = localDate(at, MEETINGS.timezone); const x = new Date(Date.UTC(y, mo - 1, d + add)); return zonedToUtc(x.getUTCFullYear(), x.getUTCMonth() + 1, x.getUTCDate(), 0, MEETINGS.timezone); };

// { subject, text } for note n (0, 1, 2). Anything in [brackets] is for the owner to fill in.
export function followUpNote(n, m, { base = BRAND.siteUrl, now = Date.now() } = {}) {
  const site = String(base).replace(/\/+$/, '');
  const hi = `Hi ${String(m.prospect_name || '').trim().split(/\s+/)[0] || '[first name]'},`;
  const report = m.audit_token ? `${site}/r/${m.audit_token}` : '[report link]';
  const sign = `[Your name], ${BRAND.division}`;
  const ny = newYearRateOn(now);
  if (n === 0) {
    return { subject: 'Your AI visibility walkthrough: what we covered', text: [hi, 'Thank you for your time today. Here is what we looked at.',
      `Your website check: ${m.score ?? '[score]'} out of 100. The full report: ${report}`,
      'The biggest fix: [one line].',
      'What the AI tools said today when asked "[question]": [one line]. Answers change from day to day.',
      `Where I would start: the [plan] plan, $[setup] for setup and then $[monthly] a month, with no minimum term.${ny ? ` Sign by ${NEW_YEAR_RATE.endsLabel} and you keep the ${NEW_YEAR_RATE.name} of $[rate] a month for as long as you stay.` : ''}`,
      `If you would like to go ahead, reply to this email and I will send the sign-up link. To talk it through again, pick a time here: ${site}/#book`,
      'No one can promise a ranking or that an AI tool will name a business. What we promise is the work, and a report of what we did and what changed.', sign].join('\n\n') };
  }
  if (n === 1) {
    return { subject: `One fix for ${m.business} you can make this week`, text: [hi,
      'One thing from your report that you can fix yourself: [finding, for example "your Google profile and your website show different opening hours"]. [How to fix it, in one sentence.] It costs nothing and is worth doing whether or not we work together.', sign].join('\n\n') };
  }
  return { subject: 'Last note from me', text: [hi,
    `This is my last note, so that I do not crowd your inbox. If the timing is wrong, that is no problem at all. If you would like to start, reply and I will send the sign-up link.${ny ? ` The ${NEW_YEAR_RATE.name} ends on ${NEW_YEAR_RATE.endsLabel}.` : ''} Your report stays here: ${report}`, sign].join('\n\n') };
}

export async function followUps(env, { base, now = Date.now() } = {}) {
  await ensureFollowUps(env);
  const unmarked = (await env.DB.prepare(`SELECT m.id, m.starts_at, l.business FROM meetings m JOIN leads l ON l.id = m.lead_id
    WHERE m.status = 'booked' AND m.ends_at < ? AND m.starts_at > ? ORDER BY m.starts_at LIMIT 20`).bind(now - 30 * 60e3, now - 60 * DAY).all()).results
    .map((m) => ({ id: m.id, business: m.business, startsAt: m.starts_at }));
  // only the newest held meeting of each business, while it has not closed, said no or asked not to be contacted
  const { results } = await env.DB.prepare(`SELECT m.id, m.lead_id, m.starts_at, m.prospect_name, m.prospect_email, m.followup_n, m.followup_at, l.business, l.audit_token, a.score
    FROM meetings m JOIN leads l ON l.id = m.lead_id LEFT JOIN audits a ON a.token = l.audit_token
    WHERE m.status = 'held' AND l.status = 'Meeting Held' AND m.followup_off IS NULL AND m.followup_n < ? AND m.starts_at > ?
      AND NOT EXISTS (SELECT 1 FROM deals d WHERE d.lead_id = m.lead_id)
      AND NOT EXISTS (SELECT 1 FROM meetings x WHERE x.lead_id = m.lead_id AND x.starts_at > m.starts_at AND x.status IN ('booked', 'held'))
    ORDER BY m.starts_at LIMIT 50`).bind(FOLLOW_UPS.length, now - 60 * DAY).all();
  const notes = results.map((m) => {
    const n = m.followup_n, dueAt = dayAfter(m.starts_at, FOLLOW_UPS[n].days);
    return { id: m.id, business: m.business, startsAt: m.starts_at, email: m.prospect_email, n: n + 1, of: FOLLOW_UPS.length, label: FOLLOW_UPS[n].label, dueAt, due: dueAt <= now, lastAt: m.followup_at, ...followUpNote(n, m, { base, now }) };
  }).sort((a, b) => a.dueAt - b.dueAt);
  return { unmarked, notes };
}

export async function saveFollowUp(req, env, id, log) {
  await ensureFollowUps(env);
  const b = await readJson(req);
  const m = await env.DB.prepare('SELECT m.id, m.status, m.followup_n, m.followup_off, l.business FROM meetings m JOIN leads l ON l.id = m.lead_id WHERE m.id = ?').bind(id).first();
  if (!m || m.status !== 'held') throw new HttpError(404, 'That meeting has no follow-up.');
  if (b.action === 'stop') {
    await env.DB.prepare('UPDATE meetings SET followup_off = ? WHERE id = ?').bind(Date.now(), id).run();
    await log('followup_stopped', m.business, null);
    return { message: `No more follow-up for ${m.business}.` };
  }
  if (b.action !== 'sent') throw new HttpError(400, 'Unknown action.');
  // n is the note the page showed, so a double press (or the other owner's press) counts once
  const r = await env.DB.prepare('UPDATE meetings SET followup_n = followup_n + 1, followup_at = ? WHERE id = ? AND followup_n = ? AND followup_n < ? AND followup_off IS NULL').bind(Date.now(), id, Number(b.n) - 1, FOLLOW_UPS.length).run();
  if (!r.meta?.changes) throw new HttpError(409, 'That note was already marked. The list is up to date now.');
  await log('followup_sent', m.business, `note ${b.n} of ${FOLLOW_UPS.length}`);
  return { message: `Note ${b.n} to ${m.business} is marked sent.` };
}
