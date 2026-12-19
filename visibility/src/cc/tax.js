// Owners' Tax page (GET /api/cc/tax and the routes below, owners only; UI at /tax and /team/#/tax).
// Planning help for the owners and their CPA, not tax advice. Nothing is filed from here.
//
// What it keeps track of (Tristan, Dec 19 2026):
// - the tax profile: who owns Gleyde Technologies, LLC and since when, EIN, CPA, the East Lansing question
// - a set-aside meter: taxable earnings this year for each person the business pays (owners on their share
//   of profit, a non-owner on what they were paid), and a suggested amount to keep for taxes
// - deadlines (estimated tax, 1099-NEC, the business return, Michigan's annual statement), ticked off when done
// - tax payments made (federal, Michigan, city), per person and quarter
// - W-9s and 1099-NECs: who was paid how much this year, and who needs a W-9 or a 1099
// Callers never reach this file: every route checks for an owner first (api.js), and checkPayout only
// answers yes or no with a message.
//
// Never store a full Social Security number or taxpayer id here: only the last 4 digits.
// Money follows the cash method: a payment counts in the year it was received or paid.

import { HttpError, readJson, str, json, EMAIL_RE } from '../http.js';
import { MEETINGS, TAX } from '../config.js';
import { localDate, zonedToUtc } from './calendar.js';
import { ensureMoneySchema, clientPayments, stripeFeeCents, expenseCharges } from './money.js';

const TZ = MEETINGS.timezone;
const DAY = 86400e3;

let ready = false;
export async function ensureTaxSchema(env) {
  if (ready) return;
  await ensureMoneySchema(env);
  const run = (sql) => env.DB.prepare(sql).run();
  await run('CREATE TABLE IF NOT EXISTS tax_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_by INTEGER, updated_at INTEGER NOT NULL)');
  await run('CREATE TABLE IF NOT EXISTS tax_w9 (user_id INTEGER PRIMARY KEY, received_at INTEGER NOT NULL, entity_type TEXT, tin_last4 TEXT, kept_at TEXT, created_by INTEGER, created_at INTEGER NOT NULL)');
  await run('CREATE TABLE IF NOT EXISTS tax_payments (id INTEGER PRIMARY KEY AUTOINCREMENT, person TEXT NOT NULL, tax_year INTEGER NOT NULL, quarter INTEGER, kind TEXT NOT NULL, amount_cents INTEGER NOT NULL, paid_at INTEGER NOT NULL, confirmation TEXT, from_business INTEGER NOT NULL DEFAULT 0, created_by INTEGER, created_at INTEGER NOT NULL)');
  await run('CREATE INDEX IF NOT EXISTS tax_payments_year ON tax_payments (tax_year)');
  await run('CREATE TABLE IF NOT EXISTS tax_deadlines_done (key TEXT PRIMARY KEY, done_at INTEGER NOT NULL, done_by INTEGER, note TEXT)');
  ready = true;
}

// ---------- dates ----------
const iso = (y, m, d) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
const parts = (s) => s.split('-').map(Number);
const utcDay = (s) => { const [y, m, d] = parts(s); return Date.UTC(y, m - 1, d); };
const fromUtc = (t) => { const x = new Date(t); return iso(x.getUTCFullYear(), x.getUTCMonth() + 1, x.getUTCDate()); };
export const todayIso = (now = Date.now()) => { const { y, mo, d } = localDate(now, TZ); return iso(y, mo, d); };
const yearOf = (at) => localDate(at, TZ).y;
export const yearRange = (y) => ({ from: zonedToUtc(y, 1, 1, 0, TZ), to: zonedToUtc(y + 1, 1, 1, 0, TZ) });

// the nth weekday (0 = Sunday) of a month, or the last one when n is -1
function nthWeekday(y, m, weekday, n) {
  if (n < 0) { const last = new Date(Date.UTC(y, m, 0)); return iso(y, m, last.getUTCDate() - ((last.getUTCDay() - weekday + 7) % 7)); }
  const first = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
  return iso(y, m, 1 + ((weekday - first + 7) % 7) + 7 * (n - 1));
}
// Washington, DC legal holidays, as observed (Saturday -> Friday, Sunday -> Monday). A tax deadline that
// falls on a weekend or one of these moves to the next business day.
function holidays(y) {
  const fixed = [[1, 1], [4, 16], [6, 19], [7, 4], [11, 11], [12, 25]].map(([m, d]) => {
    const t = Date.UTC(y, m - 1, d), wd = new Date(t).getUTCDay();
    return fromUtc(wd === 6 ? t - DAY : wd === 0 ? t + DAY : t);
  });
  return new Set([...fixed, nthWeekday(y, 1, 1, 3), nthWeekday(y, 2, 1, 3), nthWeekday(y, 5, 1, -1), nthWeekday(y, 9, 1, 1), nthWeekday(y, 10, 1, 2), nthWeekday(y, 11, 4, 4), iso(y + 1, 1, 1)]);
}
export function businessDay(s) {
  let t = utcDay(s);
  for (let i = 0; i < 10; i++) {
    const day = fromUtc(t), wd = new Date(t).getUTCDay();
    if (wd !== 0 && wd !== 6 && !holidays(new Date(t).getUTCFullYear()).has(day)) return day;
    t += DAY;
  }
  return fromUtc(t);
}

// ---------- the profile ----------
export async function getProfile(env) {
  const row = await env.DB.prepare("SELECT value, updated_at FROM tax_settings WHERE key = 'profile'").first();
  let saved = {};
  try { saved = row ? JSON.parse(row.value) : {}; } catch { saved = {}; }
  return { ...TAX.profile, ...saved, updatedAt: row?.updated_at || null };
}

const cleanName = (v) => String(v || '').trim().toLowerCase();
// is this person a member? full name, or the same first name (as OWNER_MONEY.ownerPay matches owners)
export function memberOf(name, members) {
  const n = cleanName(name);
  if (!n) return null;
  return members.find((m) => cleanName(m.name) === n) || members.find((m) => cleanName(m.name).split(' ')[0] === n.split(' ')[0]) || null;
}
// the members on a day (YYYY-MM-DD): the last ownership entry that started on or before it
export function membersOn(profile, day) {
  const list = [...(profile.ownership || [])].sort((a, b) => a.from.localeCompare(b.from));
  let cur = null;
  for (const o of list) if (o.from <= day) cur = o;
  return cur ? cur.members : [];
}
// how the LLC files for a tax year: single-member (Schedule C), partnership (Form 1065), or both when the
// owners changed during the year
export function taxMode(profile, year) {
  const start = iso(year, 1, 1), end = iso(year, 12, 31);
  const list = [...(profile.ownership || [])].sort((a, b) => a.from.localeCompare(b.from));
  const seen = [];
  list.forEach((o, i) => {
    const next = list[i + 1]?.from || '9999-12-31';
    if (o.from <= end && next > start) seen.push(o);
  });
  const single = seen.some((o) => o.members.length === 1), partnership = seen.some((o) => o.members.length > 1);
  return { single, partnership, changed: seen.length > 1, singleOwner: seen.find((o) => o.members.length === 1)?.members[0]?.name || null };
}

function checkProfile(b) {
  const out = {};
  const text = (k, max) => { if (b[k] !== undefined) out[k] = str(b[k], max).trim(); };
  for (const [k, max] of [['legalName', 120], ['division', 120], ['michiganEntity', 40], ['accountingMethod', 40], ['businessAddress', 200], ['cpaName', 100], ['cpaPhone', 40], ['taxMoneyKept', 200]]) text(k, max);
  if (b.ein !== undefined) {
    const e = str(b.ein, 20).replace(/\s/g, '');
    if (e && !/^\d{2}-?\d{7}$/.test(e)) throw new HttpError(400, 'An EIN is 9 digits, like 12-3456789.');
    out.ein = e ? `${e.replace('-', '').slice(0, 2)}-${e.replace('-', '').slice(2)}` : '';
  }
  if (b.cpaEmail !== undefined) {
    const e = str(b.cpaEmail, 200).trim();
    if (e && !EMAIL_RE.test(e)) throw new HttpError(400, 'That CPA email does not look right.');
    out.cpaEmail = e;
  }
  if (b.formedOn !== undefined) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(b.formedOn))) throw new HttpError(400, 'Pick the date the LLC was formed.');
    out.formedOn = String(b.formedOn);
  }
  if (b.eastLansingOffice !== undefined) {
    if (!['yes', 'no', 'unknown'].includes(b.eastLansingOffice)) throw new HttpError(400, 'Pick yes, no or not sure for the East Lansing office.');
    out.eastLansingOffice = b.eastLansingOffice;
  }
  if (b.setAsidePct !== undefined) {
    const v = Number(b.setAsidePct);
    if (!(v >= 0 && v <= 60)) throw new HttpError(400, 'The set-aside percent must be between 0 and 60.');
    out.setAsidePct = Math.round(v * 10) / 10;
  }
  if (b.ownership !== undefined) {
    if (!Array.isArray(b.ownership) || !b.ownership.length || b.ownership.length > 10) throw new HttpError(400, 'Ownership needs at least one entry.');
    const seen = new Set();
    out.ownership = b.ownership.map((o) => {
      const from = String(o?.from || '');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || Number.isNaN(utcDay(from))) throw new HttpError(400, 'Each ownership entry needs the date it started.');
      if (seen.has(from)) throw new HttpError(400, 'Two ownership entries start on the same day.');
      seen.add(from);
      if (!Array.isArray(o.members) || !o.members.length || o.members.length > 10) throw new HttpError(400, 'Each ownership entry needs at least one owner.');
      const members = o.members.map((x) => {
        const name = str(x?.name, 100).trim(), pct = Math.round(Number(x?.pct) * 100) / 100;
        if (!name) throw new HttpError(400, 'Give each owner a name.');
        if (!(pct > 0 && pct <= 100)) throw new HttpError(400, `Give ${name} a percent between 0 and 100.`);
        return { name, pct };
      });
      const total = members.reduce((s, x) => s + x.pct, 0);
      if (Math.abs(total - 100) > 0.01) throw new HttpError(400, `The owners starting ${from} add up to ${total}%, not 100%.`);
      return { from, members };
    }).sort((a, b2) => a.from.localeCompare(b2.from));
  }
  return out;
}

// ---------- money for one tax year (cash method) ----------
async function loadMoney(env) {
  const all = (sql) => env.DB.prepare(sql).all().then((r) => r.results);
  const [deals, invoices, commissions, expenses, draws, users] = await Promise.all([
    all('SELECT d.id, t.setup_cents FROM deals d LEFT JOIN deal_terms t ON t.deal_id = d.id'),
    all('SELECT deal_id, months, amount_cents, paid_at FROM stripe_invoices'),
    all('SELECT deal_id, user_id, month, base_cents, amount_cents, client_paid_at, paid_at FROM commissions'),
    all('SELECT * FROM expenses'),
    all('SELECT user_id, amount_cents, drawn_at FROM owner_draws'),
    all("SELECT id, name, email, role, active FROM users WHERE role IN ('admin', 'caller') OR id IN (SELECT user_id FROM commissions)"),
  ]);
  const payments = clientPayments({ invoices, commissions, terms: new Map(deals.map((d) => [d.id, d])) });
  return { payments, commissions, expenses, draws, users };
}

// what each person was paid in a year: callers by their commission payouts, owners who are not members by
// their draws (a member's draws are not pay, so they never count toward a 1099)
function paidIn(m, profile, year, now) {
  const { from, to } = yearRange(year);
  const inY = (t) => t != null && t >= from && t < to;
  const byUser = new Map();
  const add = (id, cents) => byUser.set(id, (byUser.get(id) || 0) + cents);
  for (const c of m.commissions) if (inY(c.paid_at)) add(c.user_id, c.amount_cents);
  const admins = new Map(m.users.filter((u) => u.role === 'admin').map((u) => [u.id, u]));
  let memberDraws = 0;
  for (const d of m.draws) {
    if (!inY(d.drawn_at)) continue;
    const u = admins.get(d.user_id);
    if (u && memberOf(u.name, membersOn(profile, todayIso(d.drawn_at)))) memberDraws += d.amount_cents;
    else add(d.user_id, d.amount_cents);
  }
  const owed = new Map();
  if (year === yearOf(now)) for (const c of m.commissions) if (c.client_paid_at && !c.paid_at) owed.set(c.user_id, (owed.get(c.user_id) || 0) + c.amount_cents);
  return { byUser, owed, memberDraws, inY };
}

export function yearSummary(m, profile, year, now = Date.now()) {
  const { byUser, owed, memberDraws, inY } = paidIn(m, profile, year, now);
  const sum = (rows, f) => rows.reduce((s, r) => s + f(r), 0);
  const got = m.payments.filter((p) => inY(p.at));
  const receivedCents = sum(got, (p) => p.cents);
  const stripeFeesCents = sum(got.filter((p) => p.via === 'stripe'), (p) => stripeFeeCents(p.cents));
  const until = Math.min(now, yearRange(year).to - 1);
  const expenseCents = sum(m.expenses, (e) => e.amount_cents * expenseCharges(e, until).filter(inY).length);
  const callerIds = new Set(m.users.filter((u) => u.role !== 'admin').map((u) => u.id));
  let callerPaidCents = 0, nonMemberPayCents = 0;
  for (const [id, cents] of byUser) { if (callerIds.has(id)) callerPaidCents += cents; else nonMemberPayCents += cents; }
  const profitCents = receivedCents - stripeFeesCents - expenseCents - callerPaidCents - nonMemberPayCents;
  // the people this year's taxes fall on: members on their share of profit, owners who are not members on their pay
  const asOf = year === yearOf(now) ? todayIso(now) : iso(year, 12, 31);
  const members = membersOn(profile, asOf);
  const rate = Number(profile.setAsidePct) || 0;
  const people = members.map((x) => ({ name: x.name, member: true, pct: x.pct, earnedCents: Math.round((Math.max(0, profitCents) * x.pct) / 100), why: `${x.pct}% of the business’s taxable profit, whether or not it was taken out` }));
  for (const u of m.users.filter((x) => x.role === 'admin' && !memberOf(x.name, members))) {
    people.push({ name: u.name, member: false, pct: null, earnedCents: byUser.get(u.id) || 0, why: 'what the business paid them this year (not an owner, so this is contractor pay)' });
  }
  for (const p of people) p.setAsideCents = Math.round((p.earnedCents * rate) / 100);
  return {
    receivedCents, stripeFeesCents, expenseCents, callerPaidCents, nonMemberPayCents, memberDrawsCents: memberDraws, profitCents,
    setAsidePct: rate, people, asOf, payByUser: byUser, owedByUser: owed,
  };
}

// ---------- W-9s and 1099s ----------
export function payees(m, w9s, summary, year) {
  const thr = TAX.form1099.thresholdCents, warn = TAX.form1099.warnWithinCents;
  const ids = new Set([...summary.payByUser.keys(), ...summary.owedByUser.keys()]);
  const due = businessDay(iso(year + 1, 1, 31));
  return [...ids].map((id) => {
    const u = m.users.find((x) => x.id === id) || { name: 'Unknown', email: null, role: 'caller' };
    const w9 = w9s.find((x) => x.user_id === id) || null;
    const paid = summary.payByUser.get(id) || 0, owed = summary.owedByUser.get(id) || 0;
    let state, label;
    if (paid >= thr && !w9) { state = 'missing'; label = `1099-NEC needed by ${due}, and the W-9 is missing. Ask for it now.`; }
    else if (paid >= thr) { state = '1099'; label = `Send a 1099-NEC by ${due}.`; }
    else if (!w9 && paid + owed >= thr) { state = 'block'; label = 'Get a W-9 before the next payout: it reaches $2,000 this year.'; }
    else if (!w9 && paid >= thr - warn) { state = 'soon'; label = 'Close to $2,000 this year. Ask for a W-9 now.'; }
    else { state = 'ok'; label = w9 ? 'W-9 on file. No 1099 needed yet.' : 'No 1099 needed yet.'; }
    return {
      userId: id, name: u.name, email: u.email, role: u.role === 'admin' ? 'Owner (not a member)' : 'Caller',
      paidCents: paid, owedCents: owed, state, label,
      w9: w9 ? { receivedAt: w9.received_at, entityType: w9.entity_type, last4: w9.tin_last4, keptAt: w9.kept_at } : null,
    };
  }).sort((a, b) => b.paidCents - a.paidCents || a.name.localeCompare(b.name));
}

// Before a caller's commission is marked paid: refuse when this payout takes them to $2,000 or more paid this
// calendar year and no W-9 is on file (Tristan, Dec 15 2026). Returns null when the payout may go ahead.
export async function payoutProblem(env, userId, addCents, at = Date.now()) {
  await ensureTaxSchema(env);
  const user = await env.DB.prepare('SELECT name, role FROM users WHERE id = ?').bind(userId).first();
  if (!user || user.role === 'admin') return null;
  if (await env.DB.prepare('SELECT 1 FROM tax_w9 WHERE user_id = ?').bind(userId).first()) return null;
  const { from, to } = yearRange(yearOf(at));
  const paid = await env.DB.prepare('SELECT COALESCE(SUM(amount_cents), 0) n FROM commissions WHERE user_id = ? AND paid_at >= ? AND paid_at < ?').bind(userId, from, to).first('n');
  if (paid + addCents < TAX.form1099.thresholdCents) return null;
  return `This payout takes ${user.name} to $${((paid + addCents) / 100).toLocaleString('en-US', { minimumFractionDigits: 2 })} paid this year, over $2,000. Get their W-9 and record it on Owner > Taxes first.`;
}

// ---------- deadlines ----------
export function deadlines(profile, people, now = Date.now()) {
  const today = todayIso(now), thisYear = yearOf(now);
  const formed = parts(profile.formedOn || TAX.profile.formedOn);
  const names = people.map((p) => p.name.split(' ')[0]).join(', ') || 'Each owner';
  const out = [];
  const add = (key, date, title, who, why) => out.push({ key, due: businessDay(date), title, who, why });
  for (let y = Math.max(formed[0], thisYear - 1); y <= thisYear + 1; y++) {
    const mode = taxMode(profile, y);
    add(`${y}-q1`, iso(y, 4, 15), `Q1 ${y} estimated tax`, names, 'Federal (1040-ES) and Michigan (MI-1040ES). Nobody withholds tax from business pay, so it is paid four times a year.');
    add(`${y}-q2`, iso(y, 6, 15), `Q2 ${y} estimated tax`, names, 'Federal and Michigan, for April and May earnings.');
    add(`${y}-q3`, iso(y, 9, 15), `Q3 ${y} estimated tax`, names, 'Federal and Michigan, for June to August earnings.');
    add(`${y}-q4`, iso(y + 1, 1, 15), `Q4 ${y} estimated tax`, names, 'Federal and Michigan, for September to December earnings.');
    add(`${y}-1099nec`, iso(y + 1, 1, 31), `1099-NEC forms for ${y}`, 'The business', 'Send one to each caller (and any non-owner) paid $2,000+ in the year, and file them with the IRS. Zelle does not do this for us.');
    if (mode.partnership) add(`${y}-1065`, iso(y + 1, 3, 15), `Form 1065 and K-1s for ${y}`, 'The business (CPA)', `A partnership return, with a K-1 to each owner.${mode.changed ? ' The owners changed during the year: ask the CPA how to split it.' : ''}`);
    if (mode.single) add(`${y}-schc`, iso(y + 1, 4, 15), `${y} business results on ${mode.singleOwner ? mode.singleOwner.split(' ')[0] + '’s' : 'the owner’s'} return (Schedule C)`, mode.singleOwner || 'The owner', 'A single-member LLC files no business return of its own: its profit goes on the owner’s 1040.');
    add(`${y}-1040`, iso(y + 1, 4, 15), `${y} personal returns (1040 and MI-1040)`, names, 'Each person reports what the business paid or passed to them. Ask the CPA about an extension if needed (it does not extend the time to pay).');
    if (profile.eastLansingOffice === 'yes') add(`${y}-eastlansing`, iso(y + 1, 4, 30), `${y} East Lansing city income tax`, 'The business and each person', 'Work done at the East Lansing office is taxed by the city (1% residents, 0.5% nonresidents).');
  }
  // Michigan LLC annual statement ($25), every Feb 15; an LLC formed after Sept 30 skips the first one
  const firstStatement = formed[0] + (formed[1] >= 10 ? 2 : 1);
  for (let y = Math.max(firstStatement, thisYear); y <= thisYear + 2; y++) add(`${y}-mi-annual`, iso(y, 2, 15), `Michigan LLC annual statement (${y})`, 'The business', 'Filed with Michigan LARA online, $25. Keeps the LLC in good standing. Not a tax, but due every year.');
  // from 45 days ago to 14 months ahead, soonest first
  const lo = fromUtc(utcDay(today) - 45 * DAY), hi = fromUtc(utcDay(today) + 425 * DAY);
  return out.filter((d) => d.due >= lo && d.due <= hi && d.due >= (profile.formedOn || '0')).sort((a, b) => a.due.localeCompare(b.due) || a.title.localeCompare(b.title))
    .map((d) => ({ ...d, daysLeft: Math.round((utcDay(d.due) - utcDay(today)) / DAY) }));
}

// what still needs an answer before the numbers can be trusted
function todo(profile, list) {
  const out = [];
  if (!profile.ein) out.push('Add the LLC’s EIN (on the IRS letter CP 575).');
  if (!profile.cpaName) out.push('Hire a CPA before February and add their name: first jobs are the 2026 return and the ownership change.');
  if (profile.eastLansingOffice === 'unknown') out.push('Find out whether work happens at the East Lansing address. If it does, East Lansing city income tax applies.');
  if (!profile.taxMoneyKept) out.push('Say where tax money is kept (a separate savings account is best). No account numbers.');
  const missing = list.filter((p) => p.state === 'missing' || p.state === 'block').length;
  if (missing) out.push(`${missing} ${missing === 1 ? 'person needs' : 'people need'} a W-9 before they can be paid more (see W-9s and 1099s).`);
  return out;
}

// ---------- the page's data ----------
export async function taxData(env, { year, now = Date.now() } = {}) {
  await ensureTaxSchema(env);
  const profile = await getProfile(env);
  const thisYear = yearOf(now), firstYear = Math.min(parts(profile.formedOn || TAX.profile.formedOn)[0], thisYear);
  const years = [];
  for (let y = thisYear; y >= firstYear; y--) years.push(y);
  year = years.includes(Number(year)) ? Number(year) : thisYear;
  const m = await loadMoney(env);
  const summary = yearSummary(m, profile, year, now);
  const w9s = (await env.DB.prepare('SELECT * FROM tax_w9').all()).results;
  const list = payees(m, w9s, summary, year);
  const done = new Map((await env.DB.prepare('SELECT d.*, u.name AS by_name FROM tax_deadlines_done d LEFT JOIN users u ON u.id = d.done_by').all()).results.map((r) => [r.key, r]));
  // deadlines name the people of the current year
  const current = year === thisYear ? summary : yearSummary(m, profile, thisYear, now);
  const dl = deadlines(profile, current.people, now).map((d) => ({ ...d, doneAt: done.get(d.key)?.done_at || null, doneBy: done.get(d.key)?.by_name || null }));
  const pays = (await env.DB.prepare('SELECT p.*, u.name AS added_by FROM tax_payments p LEFT JOIN users u ON u.id = p.created_by WHERE p.tax_year = ? ORDER BY p.paid_at DESC, p.id DESC').bind(year).all()).results;
  for (const p of summary.people) {
    p.paidCents = pays.filter((x) => cleanName(x.person) === cleanName(p.name)).reduce((s, x) => s + x.amount_cents, 0);
    p.leftCents = p.setAsideCents - p.paidCents;
  }
  const mode = taxMode(profile, year);
  const { payByUser, owedByUser, ...sum } = summary;
  return {
    year, years, thisYear, today: todayIso(now),
    profile, mode, currentMembers: membersOn(profile, todayIso(now)),
    summary: sum, payees: list, deadlines: dl, todo: todo(profile, list),
    payments: pays.map((x) => ({ id: x.id, person: x.person, year: x.tax_year, quarter: x.quarter, kind: x.kind, kindLabel: TAX.paymentKinds[x.kind] || x.kind, amountCents: x.amount_cents, paidAt: x.paid_at, confirmation: x.confirmation, fromBusiness: Boolean(x.from_business), addedBy: x.added_by })),
    people: m.users.filter((u) => u.active !== 0).map((u) => ({ id: u.id, name: u.name, role: u.role })).sort((a, b) => a.name.localeCompare(b.name)),
    config: { thresholdCents: TAX.form1099.thresholdCents, backupPct: TAX.form1099.backupPct, entityTypes: TAX.entityTypes, paymentKinds: TAX.paymentKinds },
  };
}

// a YYYY-MM-DD date in the past (or today), as the start of that day in the team time zone
function pastDay(v, msg, now) {
  const s = String(v || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) throw new HttpError(400, msg);
  const [y, mo, d] = parts(s);
  const t = zonedToUtc(y, mo, d, 0, TZ);
  if (!(t > Date.UTC(2020, 0, 1) && t <= now + DAY)) throw new HttpError(400, 'Pick a date between 2020 and today.');
  return t;
}

// ---------- routes (api.js has already checked the user is an owner) ----------
export async function handleTax(req, env, path, method, me, url, log) {
  await ensureTaxSchema(env);
  const t = Date.now();
  if (path === '/tax' && method === 'GET') return json({ ok: true, ...(await taxData(env, { year: url.searchParams.get('year') })) });
  if (path === '/tax/profile' && method === 'PUT') {
    const b = await readJson(req);
    const changes = checkProfile(b || {});
    if (!Object.keys(changes).length) throw new HttpError(400, 'Nothing to save.');
    const cur = await getProfile(env);
    delete cur.updatedAt;
    const next = { ...cur, ...changes };
    await env.DB.prepare("INSERT INTO tax_settings (key, value, updated_by, updated_at) VALUES ('profile', ?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_by = excluded.updated_by, updated_at = excluded.updated_at")
      .bind(JSON.stringify(next), me.id, t).run();
    await log('tax_profile', 'Tax profile', Object.keys(changes).join(', '));
    return json({ ok: true });
  }
  let p;
  if (path === '/tax/w9' && method === 'POST') {
    const b = await readJson(req);
    const user = await env.DB.prepare('SELECT id, name FROM users WHERE id = ?').bind(Number(b.userId) || 0).first();
    if (!user) throw new HttpError(400, 'Pick whose W-9 it is.');
    const receivedAt = pastDay(b.date, 'Pick the date the W-9 came in.', t);
    const entity = b.entityType ? TAX.entityTypes.find((x) => x === b.entityType) : null;
    if (b.entityType && !entity) throw new HttpError(400, 'Pick the tax type from the list.');
    const last4 = String(b.last4 || '').trim();
    // never the full number: refuse anything but exactly 4 digits
    if (last4 && !/^\d{4}$/.test(last4)) throw new HttpError(400, 'Only the last 4 digits of the SSN or EIN. Never type the full number here.');
    const keptAt = str(b.keptAt, 120).trim() || null;
    if (keptAt && /\d{3}-?\d{2}-?\d{4}|\d{9}/.test(keptAt)) throw new HttpError(400, 'That looks like a full taxpayer number. Say only where the W-9 file is kept.');
    await env.DB.prepare('INSERT INTO tax_w9 (user_id, received_at, entity_type, tin_last4, kept_at, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(user_id) DO UPDATE SET received_at = excluded.received_at, entity_type = excluded.entity_type, tin_last4 = excluded.tin_last4, kept_at = excluded.kept_at, created_by = excluded.created_by, created_at = excluded.created_at')
      .bind(user.id, receivedAt, entity, last4 || null, keptAt, me.id, t).run();
    await log('w9_recorded', user.name, entity || null);
    return json({ ok: true, message: `W-9 recorded for ${user.name}.` });
  }
  if ((p = /^\/tax\/w9\/(\d+)$/.exec(path)) && method === 'DELETE') {
    const user = await env.DB.prepare('SELECT u.name FROM tax_w9 w JOIN users u ON u.id = w.user_id WHERE w.user_id = ?').bind(Number(p[1])).first();
    if (!user) throw new HttpError(404, 'No W-9 on file for that person.');
    await env.DB.prepare('DELETE FROM tax_w9 WHERE user_id = ?').bind(Number(p[1])).run();
    await log('w9_removed', user.name, null);
    return json({ ok: true, message: `W-9 removed for ${user.name}.` });
  }
  if (path === '/tax/payments' && method === 'POST') {
    const b = await readJson(req);
    const person = str(b.person, 100).trim();
    if (!person) throw new HttpError(400, 'Say whose tax this payment is.');
    const year = Number(b.year);
    if (!(Number.isInteger(year) && year >= 2026 && year <= yearOf(t) + 1)) throw new HttpError(400, 'Pick the tax year the payment is for.');
    const quarter = b.quarter === '' || b.quarter == null ? null : Number(b.quarter);
    if (quarter !== null && ![1, 2, 3, 4].includes(quarter)) throw new HttpError(400, 'Pick the quarter (1 to 4), or none for a year-end payment.');
    if (!TAX.paymentKinds[b.kind]) throw new HttpError(400, 'Pick federal, Michigan or city.');
    const cents = Math.round(Number(b.amount) * 100);
    if (!(cents > 0 && cents < 100_000_000)) throw new HttpError(400, 'Enter the amount in dollars.');
    const paidAt = pastDay(b.date, 'Pick the date it was paid.', t);
    const r = await env.DB.prepare('INSERT INTO tax_payments (person, tax_year, quarter, kind, amount_cents, paid_at, confirmation, from_business, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(person, year, quarter, b.kind, cents, paidAt, str(b.confirmation, 80).trim() || null, b.fromBusiness ? 1 : 0, me.id, t).run();
    await log('tax_payment', person, `${TAX.paymentKinds[b.kind]} ${year}${quarter ? ` Q${quarter}` : ''}: $${(cents / 100).toFixed(2)}`);
    return json({ ok: true, id: r.meta.last_row_id, message: 'Tax payment recorded.' });
  }
  if ((p = /^\/tax\/payments\/(\d+)$/.exec(path)) && method === 'DELETE') {
    const row = await env.DB.prepare('SELECT * FROM tax_payments WHERE id = ?').bind(Number(p[1])).first();
    if (!row) throw new HttpError(404, 'Payment not found.');
    await env.DB.prepare('DELETE FROM tax_payments WHERE id = ?').bind(row.id).run();
    await log('tax_payment_deleted', row.person, `$${(row.amount_cents / 100).toFixed(2)}`);
    return json({ ok: true, message: 'Tax payment deleted.' });
  }
  if ((p = /^\/tax\/deadlines\/([a-z0-9-]{4,40})$/.exec(path)) && method === 'POST') {
    const b = await readJson(req);
    if (b.done) await env.DB.prepare('INSERT INTO tax_deadlines_done (key, done_at, done_by, note) VALUES (?, ?, ?, ?) ON CONFLICT(key) DO UPDATE SET done_at = excluded.done_at, done_by = excluded.done_by').bind(p[1], t, me.id, null).run();
    else await env.DB.prepare('DELETE FROM tax_deadlines_done WHERE key = ?').bind(p[1]).run();
    await log(b.done ? 'tax_deadline_done' : 'tax_deadline_undone', p[1], null);
    return json({ ok: true });
  }
  throw new HttpError(404, 'Not found.');
}
