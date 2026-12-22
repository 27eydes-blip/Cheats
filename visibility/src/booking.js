// Public booking: a website visitor picks an open time and books the 15-minute walkthrough.
// Open times are the same ones callers see in the Command Center (the presenters' weekly hours,
// minus booked meetings). A booking is always saved in D1 first; emails are a bonus on top.

import { checkPerson } from './turnstile.js';
import { readJson, json, enforce, enforceSiteWide, looksLikeLink, randomToken, str, EMAIL_RE, HttpError } from './http.js';
import { normPhone, fmtPhone } from './audit/extract.js';
import { sendEmail, emailConfigured } from './email.js';
import { ics } from './cc/calendar.js';
import { meetingRoom } from './google.js';
import { slots } from './cc/api.js';
import { siteUrl } from './public.js';
import { alertLater, clean, fmtAlertTime } from './discord.js';
import { BRAND, LIMITS, MEETINGS, newYearLine } from './config.js';
import { ensureReminderSchema, newManageToken, manageUrl } from './reminders.js';

// booked_by for a meeting the prospect booked on the website (no caller gets credit for it)
export const WEBSITE_BOOKER = 0;

const validTz = (tz) => { try { new Intl.DateTimeFormat('en-US', { timeZone: tz }); return true; } catch { return false; } };
const fmtWhen = (t, tz) => new Intl.DateTimeFormat('en-US', { timeZone: tz, weekday: 'long', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }).format(new Date(t));

export async function handleSlots(req, env) {
  await enforce(env, req, 'slots', [[LIMITS.slotsPerIpPer10Min, 600]]);
  const open = await slots(env);
  return json({ ok: true, lengthMin: MEETINGS.lengthMin, minNoticeHours: MEETINGS.minNoticeHours, slots: open.map((s) => ({ start: s.start, end: s.end })) });
}

export async function handleBook(req, env, ctx) {
  const b = await readJson(req);
  if (str(b.company_website, 200)) return json({ ok: true, fake: true }); // honeypot: pretend success
  const m = { name: str(b.name, 100), email: str(b.email, 200).toLowerCase(), phone: str(b.phone, 40), business: str(b.business, 120), note: str(b.message, 2000) };
  const errors = {};
  if (m.name.length < 2) errors.name = 'Enter your name.';
  else if (looksLikeLink(m.name)) errors.name = 'Enter just your name, with no links or email addresses.';
  if (!EMAIL_RE.test(m.email)) errors.email = 'Enter a valid email address, so we can send the video link.';
  if (m.phone && !normPhone(m.phone)) errors.phone = 'Enter a 10-digit US phone number, or leave it empty.';
  const start = Number(b.startsAt);
  if (!Number.isInteger(start)) errors.slot = 'Pick a time.';
  if (Object.keys(errors).length) return json({ ok: false, errors }, 400);
  await checkPerson(req, env, b.personToken);
  await enforce(env, req, 'book', [[LIMITS.bookingsPerIpPerHour, 3600]]);
  await enforceSiteWide(env, 'book', LIMITS.websiteBookingsPerDay, 86400, 'Online booking is busy right now. Please email us and we will set up a time.');

  const slot = (await slots(env)).find((s) => s.start === start);
  if (!slot) throw new HttpError(409, 'That time was just taken. Please pick another one.', { slotGone: true });
  const tz = validTz(str(b.timezone, 60)) && str(b.timezone, 60) ? str(b.timezone, 60) : MEETINGS.timezone;
  const shared = env.MEETING_VIDEO_URL || MEETINGS.jitsiBase + randomToken(9).replace(/[-_]/g, 'x');
  let video = shared;
  const t = Date.now();
  const phoneNorm = normPhone(m.phone);
  const business = m.business || m.name;

  // one lead per person: match on phone or email, otherwise create a website lead
  let lead = await env.DB.prepare('SELECT id, audit_token FROM leads WHERE (phone_norm IS NOT NULL AND phone_norm = ?) OR (email IS NOT NULL AND lower(email) = ?) ORDER BY id LIMIT 1').bind(phoneNorm, m.email).first();
  if (!lead) {
    const r = await env.DB.prepare(`INSERT INTO leads (created_at, updated_at, source, business, owner, phone, phone_norm, email, status, consent_at) VALUES (?, ?, 'website', ?, ?, ?, ?, ?, 'New', ?)`)
      .bind(t, t, business, m.name, m.phone || null, phoneNorm, m.email, t).run();
    lead = { id: r.meta.last_row_id, audit_token: null };
  }
  let meetingId;
  await ensureReminderSchema(env);
  const manageToken = newManageToken();
  try {
    const r = await env.DB.prepare("INSERT INTO meetings (lead_id, booked_by, starts_at, ends_at, prospect_name, prospect_email, video_link, status, created_at, manage_token, prospect_tz) VALUES (?, ?, ?, ?, ?, ?, ?, 'booked', ?, ?, ?)")
      .bind(lead.id, WEBSITE_BOOKER, slot.start, slot.end, m.name, m.email, shared, t, manageToken, tz).run();
    meetingId = r.meta.last_row_id;
  } catch { throw new HttpError(409, 'That time was just taken. Please pick another one.', { slotGone: true }); }
  // A stranger only needs a business's phone or email to land on its lead here, so a booking from the
  // website never reopens a client (Closed Won) or takes a number off do-not-call. Owners still see the meeting.
  await env.DB.prepare("UPDATE leads SET status = CASE WHEN status IN ('Closed Won', 'Do Not Call') THEN status ELSE 'Meeting Booked' END, email = COALESCE(email, ?), owner = COALESCE(owner, ?), consent_at = COALESCE(consent_at, ?), updated_at = ? WHERE id = ?")
    .bind(m.email, m.name, t, t, lead.id).run();

  const when = fmtWhen(slot.start, tz);
  const report = lead.audit_token ? `${siteUrl(env, req)}/r/${lead.audit_token}` : null;
  const summary = `Walkthrough with ${BRAND.division}`;
  const room = await meetingRoom(env, { meetingId, start: slot.start, end: slot.end, summary: `Walkthrough: ${business}`, description: `${MEETINGS.lengthMin}-minute call with ${BRAND.meetingWith}.${report ? `\nReport: ${report}` : ''}\nBooked on the website.`, prospect: { email: m.email, name: m.name } }, shared);
  video = room.video;
  const description = `${MEETINGS.lengthMin}-minute Google Meet call with ${BRAND.meetingWith}.\nVideo: ${video}${report ? `\nReport: ${report}` : ''}`;
  const invite = ics({ uid: `meeting-${meetingId}@gleyde-visibility`, start: slot.start, end: slot.end, summary, description, location: video, prospect: { email: m.email, name: m.name } });
  const text = `Hi ${m.name.split(' ')[0]},

Thanks for booking. Your ${MEETINGS.lengthMin}-minute call with ${BRAND.meetingWith} is set for:

${when}

Join the Google Meet call here: ${video}

${report ? `Your free AI Visibility Report is here, if you would like to look before we talk:\n${report}\n\n` : ''}On the call we will go through what we found on your site, what matters most for your business, and what fixing it would involve. There is no obligation, and we will not promise rankings or that any AI tool will name you: results depend on your business and your market.

We will send you a reminder the day before and an hour before the call.

Need a different time? Pick one here: ${manageUrl(siteUrl(env, req), manageToken)}

${newYearLine() ? `${newYearLine()}\n\n` : ''}${BRAND.division}
${BRAND.company}
${BRAND.contactEmail}`;

  const send = async () => {
    const s = await sendEmail(env, { to: m.email, replyTo: BRAND.contactEmail, subject: `Your call with ${BRAND.division}: ${when}`, text,
      attachments: [{ filename: 'walkthrough.ics', contentType: 'text/calendar; method=REQUEST', content: invite }] });
    if (s.sent) await env.DB.prepare('UPDATE meetings SET email_sent = 1 WHERE id = ?').bind(meetingId).run();
    await sendEmail(env, { to: [...BRAND.meetingTeam, ...BRAND.teamInbox], ownersDirect: true, replyTo: m.email, subject: `Meeting booked on the website: ${business}, ${fmtWhen(slot.start, MEETINGS.timezone)}`,
      text: `Booked by the prospect on the website.\nName: ${m.name}\nEmail: ${m.email}\nPhone: ${fmtPhone(phoneNorm) || m.phone || '-'}\nBusiness: ${m.business || '-'}\nNote: ${m.note || '-'}\nVideo: ${video}${room.google ? ' (its own Google Meet, on the info@ calendar)' : ` (shared room${room.note ? `: ${room.note}` : ''})`}\nReport: ${report || 'no audit yet'}\nConfirmation email to prospect: ${s.sent ? 'sent' : 'NOT sent (' + s.error + ')'}`,
      ...(room.google ? {} : { attachments: [{ filename: 'walkthrough.ics', contentType: 'text/calendar; method=REQUEST', content: invite }] }) });
  };
  if (m.note) await env.DB.prepare('INSERT INTO contact_messages (created_at, name, email, phone, business, website, message) VALUES (?, ?, ?, ?, ?, NULL, ?)')
    .bind(t, m.name, m.email, m.phone || null, m.business || null, `[Booked a meeting for ${fmtWhen(slot.start, MEETINGS.timezone)}] ${m.note}`).run();
  const stamp = (x) => new Date(x).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const googleCalendar = `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${encodeURIComponent(summary)}&dates=${stamp(slot.start)}/${stamp(slot.end)}&details=${encodeURIComponent('Google Meet: ' + video)}&location=${encodeURIComponent(video)}`;
  alertLater(env, ctx, `📅 New meeting booked: **${clean(business)}**, ${fmtAlertTime(slot.start)}, booked on the website`);
  const configured = emailConfigured(env);
  if (configured) { const pr = send(); if (ctx?.waitUntil) ctx.waitUntil(pr); else await pr; }
  return json({ ok: true, meetingId, startsAt: slot.start, endsAt: slot.end, videoLink: video, emailed: configured, ics: invite, googleCalendar });
}
