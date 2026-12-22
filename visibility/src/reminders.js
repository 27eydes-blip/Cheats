// Booked-meeting reminders and the prospect's own "Pick a new time" page (Tristan, Dec 20 2026, after
// the first prospect missed her call).
//
//   sendDueReminders(env)   the 10-minute cron: emails each booked prospect 24 hours before and about an
//                           hour before the call, with the Meet link and a reschedule link. It also sends
//                           the caller who booked the meeting one note on the morning of the call, asking
//                           them to confirm it with the business by phone (Dec 21 2026 gaps review).
//   handleManage(...)       /m/<token>: the prospect sees their call, moves it to another open time with
//                           one click, or cancels it. GET only shows the page (link checkers in mail
//                           apps open links on their own), changes need a POST from the page's buttons.
//
// These are reminders for a call the prospect booked, not reports, so Tristan's "no automatic reports"
// rule (Dec 19 2026) does not cover them. Cost: one indexed D1 read every 10 minutes, plus two small
// writes and two emails per meeting.

import { BRAND, LIMITS, MEETINGS, REMINDERS, newYearLine } from './config.js';
import { escapeHtml as e, randomToken, enforce, sameOrigin } from './http.js';
import { sendEmail, emailConfigured } from './email.js';
import { ics, dayKey, localDate, zonedToUtc } from './cc/calendar.js';
import { normPhone, fmtPhone } from './audit/extract.js';
import { slots } from './cc/api.js';
import { deleteMeetEvent, moveMeetEvent } from './google.js';
import { alertLater, clean, fmtAlertTime } from './discord.js';

const HOUR = 3600e3;

// migration 0026, also added here so it works before the migration is applied remotely
let schemaReady = false;
export async function ensureReminderSchema(env) {
  if (schemaReady) return;
  for (const col of ['manage_token TEXT', 'prospect_tz TEXT', 'reminder_day_at INTEGER', 'reminder_hour_at INTEGER', 'reschedules INTEGER NOT NULL DEFAULT 0', 'reminder_booker_at INTEGER']) {
    try { await env.DB.prepare(`ALTER TABLE meetings ADD COLUMN ${col}`).run(); } catch { /* already there */ }
  }
  await env.DB.prepare('CREATE UNIQUE INDEX IF NOT EXISTS meetings_manage_token ON meetings(manage_token)').run();
  schemaReady = true;
}

export const newManageToken = () => randomToken(24);
export const manageUrl = (base, token) => `${String(base).replace(/\/+$/, '')}/m/${token}`;
const siteBase = (env) => env.SITE_URL || BRAND.siteUrl;

const validTz = (tz) => { try { return Boolean(tz) && Boolean(new Intl.DateTimeFormat('en-US', { timeZone: tz })); } catch { return false; } };
// the prospect's time zone: the one their browser gave when they booked on the website, else their
// business's (calls booked from /team), else Eastern
export const meetingTz = (m) => [m.prospect_tz, m.timezone].find(validTz) || MEETINGS.timezone;
export const fmtWhen = (t, tz) => new Intl.DateTimeFormat('en-US', { timeZone: tz, weekday: 'long', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }).format(new Date(t));
const fmtTime = (t, tz) => new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }).format(new Date(t));
const fmtDay = (t, tz) => new Intl.DateTimeFormat('en-US', { timeZone: tz, weekday: 'long', month: 'long', day: 'numeric' }).format(new Date(t));
const firstWord = (name) => String(name || '').trim().split(/\s+/)[0] || '';

// ---------- the two reminder emails ----------

// kind: 'day' (24 hours before) or 'hour' (about an hour before). Returns { subject, text, html }.
export function reminderEmail(kind, m, { now = Date.now(), base = BRAND.siteUrl } = {}) {
  const tz = meetingTz(m);
  const when = fmtWhen(m.starts_at, tz);
  const time = fmtTime(m.starts_at, tz);
  const tomorrow = dayKey(m.starts_at, tz) === dayKey(now + 24 * HOUR, tz);
  const today = dayKey(m.starts_at, tz) === dayKey(now, tz);
  const dayWord = today ? 'today' : tomorrow ? 'tomorrow' : `on ${fmtDay(m.starts_at, tz)}`;
  const manage = manageUrl(base, m.manage_token);
  const video = m.video_link;
  const report = m.audit_token ? `${String(base).replace(/\/+$/, '')}/r/${m.audit_token}` : null;
  const hi = `Hi${firstWord(m.prospect_name) ? ' ' + firstWord(m.prospect_name) : ''},`;
  const subject = kind === 'hour'
    ? `Starting soon: your call with ${BRAND.division} at ${time}`
    : `Reminder: your call with ${BRAND.division} ${dayWord} at ${time}`;
  const lead = kind === 'hour'
    ? `Your ${MEETINGS.lengthMin}-minute call with ${BRAND.meetingWith} starts in about an hour:`
    : `A quick reminder that your ${MEETINGS.lengthMin}-minute call with ${BRAND.meetingWith} is ${dayWord}:`;
  const cantMake = kind === 'hour' ? 'Something came up?' : 'Can’t make it?';
  const ny = newYearLine(now);
  const text = `${hi}

${lead}

${when}

Join the Google Meet call here: ${video}

${cantMake} Pick a new time in one click: ${manage}
${report ? `\nYour free AI Visibility Report, if you would like to look before we talk:\n${report}\n` : ''}${ny ? `\n${ny}\n` : ''}
${BRAND.division}
${BRAND.company}
${BRAND.contactEmail}`;

  // simple HTML with a text twin; inline styles because mail apps drop stylesheets
  const btn = (href, label, primary) => `<a href="${e(href)}" style="display:inline-block;padding:12px 22px;border-radius:4px;font:600 15px/1.2 Inter,Arial,Helvetica,sans-serif;text-decoration:none;${primary ? 'background:#2563FF;color:#ffffff;' : 'background:#ffffff;color:#0F1E3D;border:1px solid #C9D6EC;'}">${e(label)}</a>`;
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${e(subject)}</title></head>
<body style="margin:0;padding:0;background:#EEF5FF;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#EEF5FF;"><tr><td align="center" style="padding:28px 14px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:4px;border:1px solid #D6E2F5;">
<tr><td style="padding:22px 26px 0;font:700 18px/1.2 Inter,Arial,Helvetica,sans-serif;color:#0A1630;">${e(BRAND.division)}</td></tr>
<tr><td style="padding:18px 26px 4px;font:400 16px/1.6 Inter,Arial,Helvetica,sans-serif;color:#0F1E3D;">
<p style="margin:0 0 12px;">${e(hi)}</p>
<p style="margin:0 0 14px;">${e(lead)}</p>
<p style="margin:0 0 20px;padding:14px 16px;background:#EEF5FF;border-radius:4px;font:700 17px/1.4 Inter,Arial,Helvetica,sans-serif;color:#0A1630;">${e(when)}</p>
<p style="margin:0 0 22px;">${btn(video, 'Join the Google Meet call', true)}</p>
<p style="margin:0 0 8px;font-weight:700;">${e(cantMake)}</p>
<p style="margin:0 0 22px;">${btn(manage, 'Pick a new time', false)}</p>
${report ? `<p style="margin:0 0 18px;font-size:15px;color:#3D4F6E;">Your free AI Visibility Report, if you would like to look before we talk: <a href="${e(report)}" style="color:#1D4FE0;">open the report</a>.</p>` : ''}
${ny ? `<p style="margin:0 0 18px;padding:12px 14px;background:#FFF7E6;border-radius:4px;font-size:15px;color:#5A3B00;">${e(ny)}</p>` : ''}
</td></tr>
<tr><td style="padding:16px 26px 22px;border-top:1px solid #D6E2F5;font:400 13px/1.6 Inter,Arial,Helvetica,sans-serif;color:#3D4F6E;">${e(BRAND.division)}<br>${e(BRAND.company)}<br><a href="mailto:${e(BRAND.contactEmail)}" style="color:#3D4F6E;">${e(BRAND.contactEmail)}</a><br>Video link not working? Copy this into your browser: ${e(video)}</td></tr>
</table></td></tr></table></body></html>`;
  return { subject, text, html };
}

// Which reminder (if any) is due for a booked meeting right now. Null when none.
export function dueReminder(m, now = Date.now()) {
  if (m.status !== 'booked' || !m.prospect_email || m.starts_at <= now) return null;
  const left = m.starts_at - now;
  const ahead = m.starts_at - (m.created_at || 0);
  if (!m.reminder_hour_at && left <= REMINDERS.hourBeforeMinutes * 60e3 && ahead >= REMINDERS.hourBeforeMinBookedHours * HOUR) return 'hour';
  // the day-before one is skipped once the hour-before one is close (a late cron never sends both at once)
  if (!m.reminder_day_at && !m.reminder_hour_at && left <= REMINDERS.dayBeforeHours * HOUR && left > 3 * HOUR && ahead >= REMINDERS.dayBeforeMinBookedHours * HOUR) return 'day';
  return null;
}

// ---------- the morning-of note to the caller who booked the meeting ----------

// When the note for a meeting goes out: REMINDERS.bookerMorningHour (Eastern) on the day of the call. A
// call that starts within two hours of that gets it at 6 PM the evening before instead.
export function bookerNoteFrom(m) {
  const tz = MEETINGS.timezone;
  const { y, mo, d } = localDate(m.starts_at, tz);
  const morning = zonedToUtc(y, mo, d, REMINDERS.bookerMorningHour * 60, tz);
  return m.starts_at - morning < 2 * HOUR ? morning - 15 * HOUR : morning;
}
// Is the note due now? Never for a meeting booked after that moment (the caller has just spoken to them),
// and never when the call is about to start.
export function bookerNoteDue(m, now = Date.now()) {
  if (REMINDERS.bookerMorningHour == null || m.status !== 'booked' || m.reminder_booker_at || m.starts_at <= now) return false;
  const from = bookerNoteFrom(m);
  if ((m.created_at || 0) > from) return false;
  return now >= from && m.starts_at - now >= 45 * 60e3;
}
// the best number to reach them: the one the caller wrote in the closing brief, else the lead's own
const briefPhone = (m) => { try { return String(JSON.parse(m.brief || '{}').bestPhone || '').trim(); } catch { return ''; } };
// { subject, text } for the caller. No price, no plan and no owner names: only what the caller already has.
export function bookerNoteEmail(m, { now = Date.now(), base = BRAND.siteUrl } = {}) {
  const tz = meetingTz(m);
  const time = fmtTime(m.starts_at, tz);
  const dayWord = dayKey(m.starts_at, tz) === dayKey(now, tz) ? 'today' : dayKey(m.starts_at, tz) === dayKey(now + 24 * HOUR, tz) ? 'tomorrow' : `on ${fmtDay(m.starts_at, tz)}`;
  const them = firstWord(m.prospect_name);
  const me = firstWord(m.booker_name);
  const phone = briefPhone(m) || fmtPhone(m.phone_norm) || m.phone || '';
  const subject = `${dayWord === 'today' ? 'Today' : dayWord === 'tomorrow' ? 'Tomorrow' : fmtDay(m.starts_at, tz)} at ${time}: confirm your meeting with ${m.business}`;
  const text = `Hi${me ? ' ' + me : ''},

The meeting you booked with ${them ? `${them} at ` : ''}${m.business} is ${dayWord} at ${time} (their time).

Please give them a quick call ${dayWord === 'today' ? 'today' : 'before then'} to confirm. A short personal check-in on the day is the best way we know to prevent a no-show. Something like:

"Hi${them ? ' ' + them : ''}, it's ${me || 'me'} with ${BRAND.division}. Just confirming our ${MEETINGS.lengthMin}-minute video call ${dayWord} at ${time}. The link is in your email. Does that time still work?"
${phone ? `\nBest number: ${phone}\n` : ''}
Call inside the calling hours for their state. Send a text instead only if they told you a text is fine.

If they need another time, they can move the call themselves with the link in their confirmation and reminder emails. Tell us in the team chat if anything changes.

Your meetings: ${String(base).replace(/\/+$/, '')}/team/#/calendar

${BRAND.division}
${BRAND.company}`;
  return { subject, text };
}

// Sends the note for every meeting where it is due. Claimed in D1 first, like the prospect reminders.
async function sendBookerNotes(env, now, fetchImpl, failed) {
  if (REMINDERS.bookerMorningHour == null) return 0;
  // callers only: an owner who booked a call runs it too, and website bookings have no caller
  const { results } = await env.DB.prepare(`SELECT m.id, m.starts_at, m.created_at, m.status, m.prospect_name, m.prospect_tz, m.brief, m.reminder_booker_at,
      l.business, l.phone, l.phone_norm, l.timezone, u.name AS booker_name, u.email AS booker_email
    FROM meetings m JOIN leads l ON l.id = m.lead_id JOIN users u ON u.id = m.booked_by
    WHERE m.status = 'booked' AND m.starts_at > ? AND m.starts_at <= ? AND m.reminder_booker_at IS NULL AND u.role = 'caller' AND u.active = 1
    ORDER BY m.starts_at LIMIT 50`).bind(now, now + 30 * HOUR).all();
  let sent = 0;
  for (const m of results) {
    if (!bookerNoteDue(m, now) || !m.booker_email) continue;
    // a number that went on the do-not-call list after the meeting was booked is never suggested for a call
    const numbers = [...new Set([m.phone_norm, normPhone(briefPhone(m))].filter(Boolean))];
    const blocked = numbers.length ? await env.DB.prepare(`SELECT 1 FROM dnc WHERE phone_norm IN (${numbers.map(() => '?').join(',')}) LIMIT 1`).bind(...numbers).first() : null;
    const claim = await env.DB.prepare("UPDATE meetings SET reminder_booker_at = ? WHERE id = ? AND reminder_booker_at IS NULL AND status = 'booked' AND starts_at = ?").bind(now, m.id, m.starts_at).run();
    if (!claim.meta?.changes || blocked) continue;
    const s = await sendEmail(env, { to: m.booker_email, ownersDirect: true, replyTo: BRAND.contactEmail, ...bookerNoteEmail(m, { now, base: siteBase(env) }) }, fetchImpl);
    if (s.sent) sent++;
    else {
      failed.push({ id: m.id, kind: 'booker', error: s.error });
      await env.DB.prepare('UPDATE meetings SET reminder_booker_at = NULL WHERE id = ? AND reminder_booker_at = ?').bind(m.id, now).run();
    }
  }
  return sent;
}

// The cron. Sends every reminder that is due. Each one is claimed in D1 before it is sent, so two runs
// can never send the same reminder twice; a failed send is un-claimed and tried again on the next run.
export async function sendDueReminders(env, { now = Date.now(), fetchImpl } = {}) {
  if (!emailConfigured(env)) return { sent: 0, skipped: 'email not configured' };
  await ensureReminderSchema(env);
  const { results } = await env.DB.prepare(`SELECT m.id, m.starts_at, m.ends_at, m.created_at, m.status, m.prospect_name, m.prospect_email, m.video_link, m.manage_token, m.prospect_tz,
      m.reminder_day_at, m.reminder_hour_at, l.business, l.timezone, l.audit_token
    FROM meetings m JOIN leads l ON l.id = m.lead_id
    WHERE m.status = 'booked' AND m.starts_at > ? AND m.starts_at <= ? AND m.prospect_email IS NOT NULL AND (m.reminder_day_at IS NULL OR m.reminder_hour_at IS NULL)
    ORDER BY m.starts_at LIMIT 50`).bind(now, now + (REMINDERS.dayBeforeHours + 1) * HOUR).all();
  let sent = 0;
  const failed = [];
  for (const m of results) {
    const kind = dueReminder(m, now);
    if (!kind) continue;
    const col = kind === 'hour' ? 'reminder_hour_at' : 'reminder_day_at';
    if (!m.manage_token) {
      m.manage_token = newManageToken();
      await env.DB.prepare('UPDATE meetings SET manage_token = ? WHERE id = ? AND manage_token IS NULL').bind(m.manage_token, m.id).run();
      m.manage_token = await env.DB.prepare('SELECT manage_token FROM meetings WHERE id = ?').bind(m.id).first('manage_token');
    }
    const claim = await env.DB.prepare(`UPDATE meetings SET ${col} = ? WHERE id = ? AND ${col} IS NULL AND status = 'booked' AND starts_at = ?`).bind(now, m.id, m.starts_at).run();
    if (!claim.meta?.changes) continue;
    const mail = reminderEmail(kind, m, { now, base: siteBase(env) });
    const s = await sendEmail(env, { to: m.prospect_email, replyTo: BRAND.contactEmail, ...mail }, fetchImpl);
    if (s.sent) sent++;
    else {
      failed.push({ id: m.id, kind, error: s.error });
      await env.DB.prepare(`UPDATE meetings SET ${col} = NULL WHERE id = ? AND ${col} = ?`).bind(m.id, now).run();
    }
  }
  // the caller's morning-of note is counted on its own, so "sent" stays the number of prospect reminders
  const bookerNotes = await sendBookerNotes(env, now, fetchImpl, failed);
  return { sent, bookerNotes, failed };
}

// ---------- /m/<token>: the prospect moves or cancels their call ----------

const page = (title, body, status = 200) => new Response(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex, nofollow"><title>${e(title)} | ${e(BRAND.division)}</title><link rel="stylesheet" href="/report.css"><link rel="stylesheet" href="/meeting.css"></head>
<body class="report"><header class="r-top"><div class="wrap"><a class="brand" href="/" aria-label="${e(BRAND.division)}, home"><img class="brand-logo" src="/brand/logo.svg" width="341" height="64" alt=""></a></div></header>
<main id="main" class="wrap r-main mt-page"><section class="mt-card"><h1>${e(title)}</h1>${body}</section>
<p class="muted small center mt-foot">${e(BRAND.division)} · ${e(BRAND.company)} · <a href="mailto:${e(BRAND.contactEmail)}">${e(BRAND.contactEmail)}</a></p></main></body></html>`,
{ status, headers: { 'content-type': 'text/html; charset=utf-8' } });

// after a POST that changed nothing (double click, stale page): show the page again
const back = (req) => new Response(null, { status: 303, headers: { location: new URL(req.url).pathname } });
const bookAgain = '<p><a class="btn" href="/#book">Book a new time</a></p>';
const PAST_GRACE = 7 * 24 * HOUR; // a missed call can be moved from the same link for a week

async function loadMeeting(env, token) {
  return env.DB.prepare(`SELECT m.*, l.business, l.timezone, l.status AS lead_status FROM meetings m JOIN leads l ON l.id = m.lead_id WHERE m.manage_token = ?`).bind(token).first();
}

// what the prospect may do with this meeting now: 'upcoming', 'missed' (time passed, or the team marked
// a no-show), or a closed state with nothing to change
function stateOf(m, now) {
  if (m.status === 'canceled') return 'canceled';
  if (m.status === 'held') return 'held';
  if (m.status === 'no_show' || (m.status === 'booked' && m.ends_at <= now)) return m.starts_at > now - PAST_GRACE ? 'missed' : 'old';
  if (m.status === 'booked' && m.starts_at <= now) return 'live';
  return m.status === 'booked' ? 'upcoming' : 'old';
}

function slotPicker(open, tz, { limitDays = 10 } = {}) {
  if (!open.length) return `<p>There are no open times right now. Reply to your confirmation email or write to <a href="mailto:${e(BRAND.contactEmail)}">${e(BRAND.contactEmail)}</a> and we will find one.</p>`;
  const days = new Map();
  for (const s of open) {
    const k = dayKey(s.start, tz);
    if (!days.has(k)) { if (days.size >= limitDays) break; days.set(k, []); }
    days.get(k).push(s);
  }
  return [...days.values()].map((list) => `<div class="mt-day"><h3>${e(fmtDay(list[0].start, tz))}</h3><div class="mt-slots">${list.map((s) =>
    `<form method="post"><input type="hidden" name="action" value="move"><input type="hidden" name="start" value="${s.start}"><button class="btn ghost mt-slot" type="submit">${e(fmtTime(s.start, tz))}</button></form>`).join('')}</div></div>`).join('');
}

export async function handleManage(req, env, ctx, token, { now = Date.now() } = {}) {
  await ensureReminderSchema(env);
  const m = await loadMeeting(env, token);
  if (!m) return page('Link not found', `<p>This link is not valid any more. To book a call, use the booking form on our site.</p>${bookAgain}`, 404);
  const tz = meetingTz(m);
  if (req.method === 'POST') {
    if (!sameOrigin(req)) return page('Please use the page', '<p>Open the link from your email and pick a time there.</p>', 403);
    await enforce(env, req, 'meeting-change', [[LIMITS.meetingChangesPerIpPerHour, 3600]]);
    const form = await req.formData().catch(() => null);
    const action = String(form?.get('action') || '');
    if (action === 'move') return moveMeeting(req, env, ctx, m, Number(form.get('start')), now);
    if (action === 'cancel') return cancelMeeting(req, env, ctx, m, now);
    return page('Something went wrong', '<p>Please go back and pick a time again.</p>', 400);
  }
  const state = stateOf(m, now);
  if (state === 'canceled') return page('This call is canceled', `<p>Your call for ${e(fmtWhen(m.starts_at, tz))} was canceled. Want to talk after all? Pick a new time on our site.</p>${bookAgain}`);
  if (state === 'held' || state === 'old') return page('This call already took place', `<p>Want to talk again? Reply to any of our emails, or book a new time.</p>${bookAgain}`);
  if (state === 'live') return page('Your call is on now', `<p>Your call started at ${e(fmtTime(m.starts_at, tz))}.</p><p><a class="btn" href="${e(m.video_link)}">Join the Google Meet call</a></p>`);
  const tooMany = (m.reschedules || 0) >= REMINDERS.maxReschedules;
  const open = tooMany ? [] : await slots(env);
  const current = state === 'missed'
    ? `<p class="lead">We missed you on ${e(fmtWhen(m.starts_at, tz))}. No problem: pick a new time below.</p>`
    : `<p class="lead">Your ${MEETINGS.lengthMin}-minute call with ${e(BRAND.meetingWith)} is booked for</p><p class="mt-when">${e(fmtWhen(m.starts_at, tz))}</p><p><a class="btn" href="${e(m.video_link)}">Join the Google Meet call</a></p>`;
  const picker = tooMany
    ? `<p>This call has been moved a few times already. Reply to your confirmation email or write to <a href="mailto:${e(BRAND.contactEmail)}">${e(BRAND.contactEmail)}</a> and we will set a time with you.</p>`
    : `<h2>Pick a new time</h2><p class="muted">Times are in ${e(tzName(tz, m.starts_at))}. One click moves your call, and we email you the new time.</p>${slotPicker(open, tz)}`;
  const cancel = state === 'upcoming' ? `<div class="mt-cancel"><h2>Can’t make any of these?</h2><form method="post"><input type="hidden" name="action" value="cancel"><button class="btn ghost" type="submit">Cancel the call</button></form></div>` : '';
  return page(state === 'missed' ? 'Pick a new time' : 'Your call', current + picker + cancel);
}

const tzName = (tz, at) => new Intl.DateTimeFormat('en-US', { timeZone: tz, timeZoneName: 'long' }).formatToParts(new Date(at)).find((p) => p.type === 'timeZoneName')?.value || tz;

async function logChange(env, business, detail) {
  try { await env.DB.prepare("INSERT INTO activity_log (user_id, action, target, detail, created_at) VALUES (NULL, 'meeting_status', ?, ?, ?)").bind(business, detail, Date.now()).run(); } catch { /* the log table is made by /team; the emails still go */ }
}

async function moveMeeting(req, env, ctx, m, start, now) {
  const tz = meetingTz(m);
  const state = stateOf(m, now);
  if (!['upcoming', 'missed'].includes(state) || (m.reschedules || 0) >= REMINDERS.maxReschedules) return back(req);
  const slot = (await slots(env)).find((s) => s.start === start);
  if (!slot) return page('That time was just taken', '<p>Someone booked it a moment ago. Please go back and pick another time.</p><p><a class="btn" href="">Pick another time</a></p>', 409);
  const seq = (m.reschedules || 0) + 1;
  let changed;
  try {
    changed = await env.DB.prepare("UPDATE meetings SET starts_at = ?, ends_at = ?, status = 'booked', reminder_day_at = NULL, reminder_hour_at = NULL, reminder_booker_at = NULL, reschedules = ? WHERE id = ? AND starts_at = ? AND status = ?")
      .bind(slot.start, slot.end, seq, m.id, m.starts_at, m.status).run();
  } catch { return page('That time was just taken', '<p>Someone booked it a moment ago. Please go back and pick another time.</p><p><a class="btn" href="">Pick another time</a></p>', 409); }
  if (!changed.meta?.changes) return back(req);
  // a missed call that is booked again counts as a booked meeting for the lead again (not for a client or do-not-call)
  await env.DB.prepare("UPDATE leads SET status = CASE WHEN status IN ('Closed Won', 'Do Not Call', 'Closed Lost') THEN status ELSE 'Meeting Booked' END, updated_at = ? WHERE id = ?").bind(now, m.lead_id).run();
  const oldWhen = fmtWhen(m.starts_at, MEETINGS.timezone), newWhen = fmtWhen(slot.start, MEETINGS.timezone);
  await logChange(env, m.business, `${state === 'missed' ? 'missed call rebooked' : 'moved'} by the prospect: ${oldWhen} to ${newWhen}`);
  const after = async () => {
    if (m.google_event_id) await moveMeetEvent(env, m.google_event_id, slot);
    const when = fmtWhen(slot.start, tz);
    const invite = ics({ uid: `meeting-${m.id}@gleyde-visibility`, sequence: seq, start: slot.start, end: slot.end, summary: `Walkthrough with ${BRAND.division}`, description: `${MEETINGS.lengthMin}-minute Google Meet call with ${BRAND.meetingWith}.\nVideo: ${m.video_link}`, location: m.video_link, prospect: { email: m.prospect_email, name: m.prospect_name } });
    const manage = manageUrl(siteBase(env), m.manage_token);
    const s = await sendEmail(env, { to: m.prospect_email, replyTo: BRAND.contactEmail, subject: `New time for your call with ${BRAND.division}: ${when}`,
      text: `Hi${firstWord(m.prospect_name) ? ' ' + firstWord(m.prospect_name) : ''},\n\nYour call with ${BRAND.meetingWith} is now set for:\n\n${when}\n\nJoin the Google Meet call here: ${m.video_link}\n\nNeed to change it again? ${manage}\n\n${newYearLine() ? `${newYearLine()}\n\n` : ''}${BRAND.division}\n${BRAND.company}\n${BRAND.contactEmail}`,
      attachments: [{ filename: 'walkthrough.ics', contentType: 'text/calendar; method=REQUEST', content: invite }] });
    await sendEmail(env, { to: [...BRAND.meetingTeam, ...BRAND.teamInbox], ownersDirect: true, replyTo: m.prospect_email,
      subject: `Meeting ${state === 'missed' ? 'rebooked after a no-show' : 'moved'}: ${m.business}, now ${newWhen}`,
      text: `${m.prospect_name || 'The prospect'} <${m.prospect_email}> picked a new time from the link in their emails.\nWas: ${oldWhen}\nNow: ${newWhen}\nVideo: ${m.video_link}\nCalendar: ${m.google_event_id ? 'the Google event on info@ was moved' : 'update your calendar by hand'}\nNew-time email to prospect: ${s.sent ? 'sent' : 'NOT sent (' + s.error + ')'}`,
      ...(m.google_event_id ? {} : { attachments: [{ filename: 'walkthrough.ics', contentType: 'text/calendar; method=REQUEST', content: invite }] }) });
  };
  alertLater(env, ctx, `🔁 Meeting ${state === 'missed' ? 'rebooked after a no-show' : 'moved by the prospect'}: **${clean(m.business)}**, now ${fmtAlertTime(slot.start)}`);
  if (emailConfigured(env) || m.google_event_id) { const p = after(); if (ctx?.waitUntil) ctx.waitUntil(p); else await p; }
  return page('You’re all set', `<p class="lead">Your call is now booked for</p><p class="mt-when">${e(fmtWhen(slot.start, tz))}</p><p>We emailed the new time and a calendar invite to ${e(m.prospect_email)}. The video link stays the same.</p><p><a class="btn" href="${e(m.video_link)}">Google Meet link</a></p>`);
}

async function cancelMeeting(req, env, ctx, m, now) {
  if (stateOf(m, now) !== 'upcoming') return back(req);
  const r = await env.DB.prepare("UPDATE meetings SET status = 'canceled' WHERE id = ? AND status = 'booked' AND starts_at = ?").bind(m.id, m.starts_at).run();
  if (!r.meta?.changes) return back(req);
  const when = fmtWhen(m.starts_at, MEETINGS.timezone);
  await logChange(env, m.business, `canceled by the prospect (was ${when})`);
  const after = async () => {
    if (m.google_event_id && (await deleteMeetEvent(env, m.google_event_id))) await env.DB.prepare('UPDATE meetings SET google_event_id = NULL WHERE id = ?').bind(m.id).run();
    await sendEmail(env, { to: [...BRAND.meetingTeam, ...BRAND.teamInbox], ownersDirect: true, replyTo: m.prospect_email, subject: `Meeting canceled by the prospect: ${m.business}, ${when}`,
      text: `${m.prospect_name || 'The prospect'} <${m.prospect_email}> canceled from the link in their emails.\nWas: ${when}\nThe time is open again for booking. Reply to this email to reach them.` });
  };
  alertLater(env, ctx, `❌ Meeting canceled by the prospect: **${clean(m.business)}**, was ${fmtAlertTime(m.starts_at)}`);
  if (emailConfigured(env) || m.google_event_id) { const p = after(); if (ctx?.waitUntil) ctx.waitUntil(p); else await p; }
  return page('Your call is canceled', `<p>We let the team know. If you would like to talk later, pick a new time on our site whenever suits you.</p>${bookAgain}`);
}
