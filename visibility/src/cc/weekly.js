// The owners' weekly numbers email (Tristan, 2026-12-17). Sent only by hand (Tristan, 2026-12-19: no
// automatic reports): an owner presses "Email the numbers" on the owners' Home page, and the Worker emails
// the owners that week's numbers: dials, conversations, meetings booked and held, closes,
// new monthly revenue and money in, each next to the week before, plus one row per caller.
// Owners only: it goes to WEEKLY_REPORT.to (info@ and both founders' own addresses),
// and the routes (GET and POST /api/cc/weekly-report) check for an owner first. Callers never get it.
//
// The week is Monday 00:00 to the next Monday 00:00 in the team time zone (Eastern).
// Where the numbers come from:
// - Dials and conversations: logged calls (calls table), by when they were logged.
// - Meetings booked: meetings created that week (by a caller, an owner or the website), not counting canceled
//   ones (same as the Leaderboard); canceled ones are listed in a note.
// - Meetings held / no-shows: meetings whose time fell in the week, by the result an owner marked.
// - Closes and new monthly revenue: deals closed that week (the deal's monthly price, else its package's).
// - Test accounts (LEADERBOARD.hiddenFromCallers) are left out of every number.
// - Money in: client payments that week, the same list the Money tab uses (Stripe plus "Client paid (by hand)").

import { BRAND, MEETINGS, PACKAGES, WEEKLY_REPORT } from '../config.js';
import { escapeHtml as e } from '../http.js';
import { sendEmail } from '../email.js';
import { weekStart } from './stats.js';
import { localDate, zonedToUtc } from './calendar.js';
import { moneyData } from './money.js';
import { isHiddenFromCallers } from './board.js';

const TZ = MEETINGS.timezone;
const WEEK = 7 * 86400e3;

// Monday 00:00 of the week `add` weeks from the week holding `at` (DST-safe: built from the local date)
export function weekFrom(at, add = 0) {
  const start = weekStart(at, TZ);
  const { y, mo, d } = localDate(start + 12 * 3600e3, TZ);
  return zonedToUtc(y, mo, d + 7 * add, 0, TZ);
}
const dayLabel = (t) => new Intl.DateTimeFormat('en-US', { timeZone: TZ, weekday: 'short', month: 'short', day: 'numeric' }).format(new Date(t));
const usd = (cents) => (cents < 0 ? '-' : '') + '$' + (Math.abs(cents) / 100).toLocaleString('en-US', { minimumFractionDigits: Math.abs(cents) % 100 ? 2 : 0, maximumFractionDigits: 2 });

// the numbers for one week [from, to), from plain rows (so tests can feed rows directly)
export function weekNumbers({ users, calls, meetings, deals, payments }, from, to) {
  const inW = (t) => t != null && t >= from && t < to;
  const c = calls.filter((x) => inW(x.created_at));
  const bookedAll = meetings.filter((m) => inW(m.created_at));
  const booked = bookedAll.filter((m) => m.status !== 'canceled');
  const happened = meetings.filter((m) => inW(m.starts_at));
  const closed = deals.filter((d) => inW(d.closed_at));
  const paid = payments.filter((p) => inW(p.at));
  const conversations = c.filter((x) => x.conversation).length;
  const n = {
    dials: c.length,
    conversations,
    booked: booked.length,
    bookedWebsite: booked.filter((m) => m.booked_by === 0).length,
    canceled: bookedAll.filter((m) => m.status === 'canceled').length,
    held: happened.filter((m) => m.status === 'held').length,
    noShows: happened.filter((m) => m.status === 'no_show').length,
    // meetings whose time has passed but nobody marked held or no-show yet
    unmarked: happened.filter((m) => m.status === 'booked' && m.ends_at <= to).length,
    closes: closed.length,
    newMrrCents: closed.reduce((s, d) => s + (d.monthly_cents ?? (PACKAGES.find((p) => p.id === d.package)?.monthly || 0) * 100), 0),
    newSetupCents: closed.reduce((s, d) => s + (d.setup_cents ?? (PACKAGES.find((p) => p.id === d.package)?.setup || 0) * 100), 0),
    moneyInCents: paid.reduce((s, p) => s + p.cents, 0),
    payments: paid.length,
    connectRate: c.length ? Math.round((100 * conversations) / c.length) : null,
    bookRate: conversations ? Math.round((100 * booked.filter((m) => m.booked_by > 0).length) / conversations) : null,
  };
  // one row per caller who was active or dialed that week (owners are not callers here, like the leaderboard)
  const callerIds = new Set(users.filter((u) => u.role === 'caller' && u.active).map((u) => u.id));
  for (const x of c) if (users.find((u) => u.id === x.user_id)?.role === 'caller') callerIds.add(x.user_id);
  n.callers = [...callerIds].map((id) => {
    const mine = c.filter((x) => x.user_id === id);
    const theirMeetings = new Set(meetings.filter((m) => m.booked_by === id).map((m) => m.id));
    return {
      name: users.find((u) => u.id === id)?.name || 'Unknown',
      dials: mine.length,
      conversations: mine.filter((x) => x.conversation).length,
      booked: booked.filter((m) => m.booked_by === id).length,
      held: happened.filter((m) => m.status === 'held' && theirMeetings.has(m.id)).length,
      closes: closed.filter((d) => d.caller_id === id).length,
    };
  }).sort((a, b) => b.closes - a.closes || b.booked - a.booked || b.dials - a.dials || a.name.localeCompare(b.name));
  return n;
}

// last full week (Monday to Sunday) before `now`, and the week before it
export async function weeklyData(env, now = Date.now()) {
  const from = weekFrom(now, -1), to = weekFrom(now, 0), prevFrom = weekFrom(now, -2);
  const all = (sql, ...a) => env.DB.prepare(sql).bind(...a).all().then((r) => r.results);
  const money = await moneyData(env, { period: 'all', now }); // also makes sure the money tables exist
  const [users, calls, meetings, deals] = await Promise.all([
    all('SELECT id, email, name, role, active FROM users'),
    all('SELECT user_id, conversation, created_at FROM calls WHERE created_at >= ? AND created_at < ?', prevFrom, to),
    all('SELECT id, booked_by, starts_at, ends_at, status, created_at FROM meetings WHERE (created_at >= ? AND created_at < ?) OR (starts_at >= ? AND starts_at < ?)', prevFrom, to, prevFrom, to),
    all('SELECT d.id, d.caller_id, d.package, d.closed_at, t.setup_cents, t.monthly_cents FROM deals d LEFT JOIN deal_terms t ON t.deal_id = d.id WHERE d.closed_at >= ? AND d.closed_at < ?', prevFrom, to),
  ]);
  const payments = money.ledger.filter((x) => x.type === 'payment');
  // test accounts (LEADERBOARD.hiddenFromCallers) are left out, so practice calls do not count
  const test = new Set();
  for (const u of users) if (await isHiddenFromCallers(u.email)) test.add(u.id);
  const rows = {
    users: users.filter((u) => !test.has(u.id)).map(({ email, ...u }) => u),
    calls: calls.filter((c) => !test.has(c.user_id)),
    meetings: meetings.filter((m) => !test.has(m.booked_by)),
    deals, payments,
  };
  return {
    from, to,
    label: `${dayLabel(from)} to ${dayLabel(to - 1)}`,
    week: weekNumbers(rows, from, to),
    prev: weekNumbers(rows, prevFrom, from),
    mrrCents: money.recurring.mrrCents,
    payingClients: money.recurring.counts.billing,
    owedToCallersCents: money.owedToCallersCents,
  };
}

// subject, plain text and HTML for the email. All text is escaped; names come from the database.
export function weeklyEmail(d, siteUrl = BRAND.siteUrl) {
  const w = d.week, p = d.prev;
  const diff = (a, b, money = false) => {
    if (a === b) return 'same as the week before';
    const delta = a - b;
    return `${delta > 0 ? 'up' : 'down'} ${money ? usd(Math.abs(delta)) : Math.abs(delta)} from ${money ? usd(b) : b}`;
  };
  const lines = [
    ['Dials', String(w.dials), diff(w.dials, p.dials)],
    ['Conversations', String(w.conversations), diff(w.conversations, p.conversations)],
    ['Meetings booked', String(w.booked), diff(w.booked, p.booked)],
    ['Meetings held', String(w.held), diff(w.held, p.held)],
    ['Closes', String(w.closes), diff(w.closes, p.closes)],
    ['New monthly revenue', usd(w.newMrrCents), diff(w.newMrrCents, p.newMrrCents, true)],
    ['Money in', usd(w.moneyInCents), diff(w.moneyInCents, p.moneyInCents, true)],
  ];
  const notes = [
    w.connectRate != null ? `${w.connectRate}% of dials became a conversation.` : null,
    w.bookRate != null ? `${w.bookRate}% of conversations booked a meeting.` : null,
    w.bookedWebsite ? `${w.bookedWebsite} of the meetings booked came from the website.` : null,
    w.canceled ? `${w.canceled} more meeting${w.canceled === 1 ? ' was' : 's were'} booked that week and then canceled (not counted above).` : null,
    w.noShows ? `${w.noShows} no-show${w.noShows === 1 ? '' : 's'}.` : null,
    w.unmarked ? `${w.unmarked} past meeting${w.unmarked === 1 ? ' still needs' : 's still need'} held or no-show marked on /team.` : null,
    w.closes ? `New setup fees signed: ${usd(w.newSetupCents)}.` : null,
    `Monthly revenue billing now: ${usd(d.mrrCents)} from ${d.payingClients} client${d.payingClients === 1 ? '' : 's'}.`,
    d.owedToCallersCents ? `Commission owed to callers right now: ${usd(d.owedToCallersCents)}.` : null,
  ].filter(Boolean);
  const subject = `Weekly numbers, ${d.label}: ${w.dials} dials, ${w.booked} booked, ${w.closes} closed, ${usd(w.moneyInCents)} in`;
  const link = `${siteUrl}/team/`;

  const text = [
    `${BRAND.division} weekly numbers`,
    `${d.label} (Monday to Sunday, Eastern)`,
    '',
    ...lines.map(([k, v, c]) => `${k}: ${v} (${c})`),
    '',
    ...notes,
    '',
    'Callers',
    ...(w.callers.length
      ? w.callers.map((c) => `${c.name}: ${c.dials} dials, ${c.conversations} conversations, ${c.booked} booked, ${c.held} held, ${c.closes} closed`)
      : ['No active callers last week.']),
    '',
    `Details: ${link}`,
    '',
    `For the owners only. Sent from the Command Center by ${BRAND.division}, ${BRAND.company}.`,
  ].join('\n');

  const ink = '#0f172a', muted = '#64748b', line = '#e2e8f0', blue = '#2563eb';
  const cell = `padding:8px 10px;border-bottom:1px solid ${line};`;
  const sm = `padding:8px 5px;border-bottom:1px solid ${line};text-align:right;`; // narrow number cells, so 6 columns fit a phone
  const html = `<!doctype html><html><body style="margin:0;-webkit-text-size-adjust:100%;background:#f8fafc;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:${ink}">
<div style="max-width:600px;margin:0 auto;padding:24px 16px">
<p style="margin:0;color:${blue};font-weight:700;font-size:13px;letter-spacing:.04em;text-transform:uppercase">${e(BRAND.division)} weekly numbers</p>
<h1 style="margin:4px 0 16px;font-size:22px">${e(d.label)}</h1>
<table role="presentation" style="width:100%;border-collapse:collapse;background:#fff;border:1px solid ${line};border-radius:12px">
${lines.map(([k, v, c]) => `<tr><td style="${cell}">${e(k)}</td><td style="${cell}text-align:right;font-weight:700;font-size:18px">${e(v)}</td><td style="${cell}color:${muted};font-size:13px">${e(c)}</td></tr>`).join('\n')}
</table>
<ul style="margin:16px 0;padding-left:20px;line-height:1.6">${notes.map((x) => `<li>${e(x)}</li>`).join('')}</ul>
<h2 style="margin:24px 0 8px;font-size:16px">Callers</h2>
${w.callers.length ? `<table style="width:100%;border-collapse:collapse;background:#fff;border:1px solid ${line};font-size:13px">
<tr style="color:${muted};text-align:left"><th style="${cell}">Caller</th><th style="${sm}">Dials</th><th style="${sm}">Convos</th><th style="${sm}">Booked</th><th style="${sm}">Held</th><th style="${sm}">Closed</th></tr>
${w.callers.map((c) => `<tr><td style="${cell}">${e(c.name)}</td><td style="${sm}">${c.dials}</td><td style="${sm}">${c.conversations}</td><td style="${sm}">${c.booked}</td><td style="${sm}">${c.held}</td><td style="${sm}">${c.closes}</td></tr>`).join('\n')}
</table>` : `<p style="color:${muted}">No active callers last week.</p>`}
<p style="margin:24px 0"><a href="${e(link)}" style="background:${blue};color:#fff;text-decoration:none;padding:10px 16px;border-radius:8px;font-weight:600">Open the Command Center</a></p>
<p style="color:${muted};font-size:12px">For the owners only. Sent from the Command Center by ${e(BRAND.division)}, ${e(BRAND.company)}.</p>
</div></body></html>`;
  return { subject, text, html };
}

// migration 0017 (a log of when each week's email went out); also made here
const ensureSchema = (env) => env.DB.prepare('CREATE TABLE IF NOT EXISTS weekly_reports (week_start INTEGER PRIMARY KEY, sent_at INTEGER NOT NULL)').run();

// an owner pressed "Email the numbers": build the email for the week holding `now` and send it now.
// Sending the same week again is allowed (the numbers may have changed); the log keeps the latest time.
export async function sendWeeklyReport(env, now = Date.now(), { siteUrl, fetchImpl, sentAt = Date.now() } = {}) {
  await ensureSchema(env);
  const d = await weeklyData(env, now);
  const msg = weeklyEmail(d, siteUrl || env.SITE_URL || BRAND.siteUrl);
  const r = await sendEmail(env, { to: WEEKLY_REPORT.to, ownersDirect: WEEKLY_REPORT.ownersDirect, ...msg }, fetchImpl);
  if (r.sent) await env.DB.prepare('INSERT INTO weekly_reports (week_start, sent_at) VALUES (?, ?) ON CONFLICT (week_start) DO UPDATE SET sent_at = excluded.sent_at').bind(d.from, sentAt).run();
  return { ...r, week: d.label };
}

// when the email for the week starting `from` was last sent (null if never)
export async function weeklySentAt(env, from) {
  await ensureSchema(env);
  return (await env.DB.prepare('SELECT sent_at FROM weekly_reports WHERE week_start = ?').bind(from).first('sent_at')) || null;
}
