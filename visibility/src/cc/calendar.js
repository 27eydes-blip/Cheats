// Shared admin calendar: open slots from the presenters' weekly availability, minus booked meetings.
// All availability is in MEETINGS.timezone. Times are stored as UTC milliseconds.

import { MEETINGS, BRAND } from '../config.js';

// offset (ms) of a time zone at a given instant
export function tzOffset(at, tz) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' })
    .formatToParts(new Date(at)).map((x) => [x.type, x.value]));
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - Math.floor(at / 1000) * 1000;
}

// local wall time in tz -> UTC ms (handles DST)
export function zonedToUtc(y, mo, d, minutes, tz) {
  const guess = Date.UTC(y, mo - 1, d, 0, minutes);
  let t = guess - tzOffset(guess, tz);
  t = guess - tzOffset(t, tz);
  return t;
}

// { y, mo, d, weekday } of the local date of an instant
export function localDate(at, tz) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, year: 'numeric', month: 'numeric', day: 'numeric', weekday: 'short' }).formatToParts(new Date(at)).map((x) => [x.type, x.value]));
  return { y: +p.year, mo: +p.month, d: +p.day, weekday: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(p.weekday) };
}

export const dayKey = (at, tz) => { const { y, mo, d } = localDate(at, tz); return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`; };

// availability: [{ user_id, weekday, start_min, end_min }], admins: [ids], meetings: [{ starts_at, ends_at, status }]
export function openSlots({ availability, admins, meetings, now = Date.now(), days = MEETINGS.daysAhead, tz = MEETINGS.timezone, requires = MEETINGS.requires, step = MEETINGS.slotStepMin, noticeMs = MEETINGS.minNoticeHours * 3600e3, closedDays = MEETINGS.closedDays || [] }) {
  const len = MEETINGS.lengthMin;
  const people = admins.filter((id) => availability.some((a) => a.user_id === id));
  if (!people.length) return [];
  const booked = meetings.filter((m) => m.status === 'booked');
  const out = [];
  const startDay = localDate(now, tz);
  for (let i = 0; i < days; i++) {
    const base = new Date(Date.UTC(startDay.y, startDay.mo - 1, startDay.d + i));
    const y = base.getUTCFullYear(), mo = base.getUTCMonth() + 1, d = base.getUTCDate(), wd = base.getUTCDay();
    if (closedDays.includes(`${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`)) continue; // holidays: no meetings
    const blocks = availability.filter((a) => a.weekday === wd);
    for (let m = 0; m + len <= 1440; m += step) {
      const free = people.filter((id) => blocks.some((b) => b.user_id === id && b.start_min <= m && m + len <= b.end_min));
      if (requires === 'all' ? free.length !== people.length : !free.length) continue;
      const start = zonedToUtc(y, mo, d, m, tz);
      if (start < now + noticeMs || start <= now) continue;
      const end = start + len * 60e3;
      if (booked.some((b) => b.starts_at < start + step * 60e3 && b.ends_at > start)) continue;
      out.push({ start, end, with: free });
    }
  }
  return out;
}

const icsDate = (t) => new Date(t).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
const icsText = (s) => String(s).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
// RFC 5545 lines are folded at 75 octets
const fold = (line) => { const out = []; for (let i = 0; i < line.length; i += 73) out.push((i ? ' ' : '') + line.slice(i, i + 73)); return out.join('\r\n'); };

// Organizer (host) is the joint inbox; the team (info@ and both founders) are CHAIR attendees, the
// calendar-invite word for co-hosts; the prospect, when given, is a required participant.
const cleanAddr = (a) => String(a).replace(/[\r\n;:,"]/g, '').trim();
// sequence: 0 for a new invite; a moved meeting sends the same uid with a higher sequence, so calendars
// update the event they already have instead of adding a second one. method CANCEL removes it.
export function ics({ uid, start, end, summary, description, location, organizerEmail = BRAND.meetingHost, team = BRAND.meetingTeam, prospect, sequence = 0, method = 'REQUEST' }) {
  const attendees = [];
  const seen = new Set();
  const add = (email, role, name) => {
    const a = cleanAddr(email || '');
    if (!a || seen.has(a.toLowerCase())) return;
    seen.add(a.toLowerCase());
    const cn = name ? `;CN=${String(name).replace(/[\r\n;:,"]/g, ' ').trim()}` : '';
    attendees.push(`ATTENDEE${cn};ROLE=${role};PARTSTAT=${role === 'CHAIR' ? 'ACCEPTED' : 'NEEDS-ACTION'};RSVP=${role === 'CHAIR' ? 'FALSE' : 'TRUE'}:mailto:${a}`);
  };
  for (const t of team) add(t, 'CHAIR');
  if (prospect?.email) add(prospect.email, 'REQ-PARTICIPANT', prospect.name);
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Gleyde Technologies//AI Visibility//EN', `METHOD:${method}`, 'BEGIN:VEVENT',
    `UID:${uid}`, `SEQUENCE:${Number(sequence) || 0}`, `DTSTAMP:${icsDate(Date.now())}`, `DTSTART:${icsDate(start)}`, `DTEND:${icsDate(end)}`,
    `SUMMARY:${icsText(summary)}`, `DESCRIPTION:${icsText(description)}`, `LOCATION:${icsText(location)}`, `URL:${icsText(location)}`,
    `ORGANIZER;CN=Gleyde Marketing:mailto:${cleanAddr(organizerEmail)}`, ...attendees, method === 'CANCEL' ? 'STATUS:CANCELLED' : 'STATUS:CONFIRMED', 'END:VEVENT', 'END:VCALENDAR'].map(fold).join('\r\n') + '\r\n';
}
