// Client toolkit (owners only): /api/cc/clients/*, the monthly client report (/cr/<token>, .pdf) and the
// review email unsubscribe page (/u/<token>). The free version (CLIENT_TOOLKIT in config.js): nothing here
// calls a paid API. AI answers are pasted in by an owner and scored here; the site check is the free check;
// Google's listing comes from that check; the other directories are a checklist an owner fills in by hand.
// Honesty rules apply: a number we did not measure is shown as "not checked", never guessed.

import { json, readJson, HttpError, str, EMAIL_RE, randomToken, escapeHtml as e } from '../http.js';
import { CLIENT_TOOLKIT, MEETINGS, BRAND } from '../config.js';
import { runAudit } from '../audit/index.js';
import { saveAudit, siteUrl } from '../public.js';
import { recentAuditFor } from './checks.js';
import { sendEmail, emailConfigured } from '../email.js';
import { Pdf, wrap } from '../pdf.js';
import { EXTRA_TABLES, EXTRA_CLIENT_TABLES, extrasDetail, handleClientExtras, speedRows, taskRows, numbersForReport } from './client-extras.js';
import { syncClientNeeds } from './client-needs.js';
import { sendLoginLink } from './client-portal.js';
import { ensureStripeSchema } from '../stripe.js';
import { normPhone } from '../audit/extract.js';
import { progressSvg, midMonth } from './progress-svg.js';

const T = CLIENT_TOOLKIT;
const APP_IDS = Object.keys(T.apps);
const SITE_IDS = Object.keys(T.listingSites);
const LISTING_STATUS = { ok: 'Correct', wrong: 'Wrong details', missing: 'Not listed', '': 'Not checked' };
const int = (v) => Number.parseInt(v, 10);
const parse = (s, d) => { try { return JSON.parse(s); } catch { return d; } };

let ready = false;
export async function ensureClientSchema(env) {
  if (ready) return;
  const sql = [
    `CREATE TABLE IF NOT EXISTS clients (id INTEGER PRIMARY KEY AUTOINCREMENT, business TEXT NOT NULL, website TEXT, city TEXT, state TEXT, niche TEXT, address TEXT, phone TEXT, hours TEXT,
      contact_name TEXT, contact_email TEXT, review_url TEXT, competitors TEXT NOT NULL DEFAULT '[]', questions TEXT NOT NULL DEFAULT '[]', apps TEXT NOT NULL DEFAULT '[]',
      listings TEXT NOT NULL DEFAULT '{}', baseline_token TEXT, notes TEXT, active INTEGER NOT NULL DEFAULT 1, created_by INTEGER, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)`,
    `CREATE TABLE IF NOT EXISTS client_answers (client_id INTEGER NOT NULL, month TEXT NOT NULL, app TEXT NOT NULL, qi INTEGER NOT NULL, question TEXT NOT NULL, answer TEXT NOT NULL,
      named INTEGER NOT NULL, rivals TEXT NOT NULL DEFAULT '[]', user_id INTEGER, created_at INTEGER NOT NULL, PRIMARY KEY (client_id, month, app, qi))`,
    'CREATE TABLE IF NOT EXISTS client_audits (client_id INTEGER NOT NULL, token TEXT NOT NULL, score INTEGER, created_at INTEGER NOT NULL, PRIMARY KEY (client_id, token))',
    `CREATE TABLE IF NOT EXISTS client_customers (id INTEGER PRIMARY KEY AUTOINCREMENT, client_id INTEGER NOT NULL, name TEXT, email TEXT NOT NULL, token TEXT NOT NULL UNIQUE,
      added_at INTEGER NOT NULL, requested_at INTEGER, unsubscribed_at INTEGER, UNIQUE (client_id, email))`,
    'CREATE INDEX IF NOT EXISTS client_customers_requested ON client_customers (requested_at)',
    `CREATE TABLE IF NOT EXISTS client_reports (client_id INTEGER NOT NULL, month TEXT NOT NULL, token TEXT NOT NULL UNIQUE, sent_to TEXT, sent_at INTEGER, created_at INTEGER NOT NULL,
      PRIMARY KEY (client_id, month))`,
  ];
  for (const s of [...sql, ...EXTRA_TABLES]) await env.DB.prepare(s).run();
  ready = true;
}

// ---------- months (the team's months follow MEETINGS.timezone) ----------
export function monthOf(t = Date.now()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: MEETINGS.timezone, year: 'numeric', month: '2-digit' }).formatToParts(new Date(t)).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}`;
}
export function prevMonth(m) {
  const [y, mo] = m.split('-').map(Number);
  return mo === 1 ? `${y - 1}-12` : `${y}-${String(mo - 1).padStart(2, '0')}`;
}
const MONTH_RE = /^20\d\d-(0[1-9]|1[0-2])$/;
export const monthLabel = (m) => { const [y, mo] = m.split('-').map(Number); return new Date(Date.UTC(y, mo - 1, 15)).toLocaleString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' }); };

// ---------- does an AI answer name the business? ----------
const GENERIC = new Set(['the', 'and', 'llc', 'inc', 'co', 'corp', 'company', 'ltd', 'pllc', 'pc', 'dds', 'dmd', 'md', 'of']);
export function normText(s) {
  return String(s || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/&/g, ' and ').replace(/['’]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
}
function coreName(name) {
  const words = normText(name).split(' ').filter((w) => w && !GENERIC.has(w));
  return words.join(' ');
}
function hostOf(url) {
  try { return new URL(/^https?:\/\//i.test(url) ? url : `https://${url}`).hostname.replace(/^www\./, '').toLowerCase(); } catch { return ''; }
}
// true when the answer names the business (its name without LLC/Inc etc., or its website address)
export function mentions(answer, name, website = '') {
  const a = ` ${normText(answer)} `;
  const core = coreName(name);
  if (core && core.length >= 3 && a.includes(` ${core} `)) return true;
  // "Acme Plumbing" written as one word ("AcmePlumbing") in a link or handle
  if (core && core.includes(' ') && a.replace(/ /g, '').includes(core.replace(/ /g, ''))) return true;
  const host = hostOf(website);
  if (host && String(answer || '').toLowerCase().includes(host)) return true;
  return false;
}

// ---------- validation ----------
function cleanUrl(v, field) {
  const s = str(v, 500);
  if (!s) return null;
  let u;
  try { u = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`); } catch { throw new HttpError(400, `${field}: enter a web address.`); }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') throw new HttpError(400, `${field}: enter a web address.`);
  return u.toString();
}
function cleanList(v, max, each = 200) {
  const arr = Array.isArray(v) ? v : String(v || '').split('\n');
  return [...new Set(arr.map((x) => str(String(x ?? ''), each)).filter(Boolean))].slice(0, max);
}
function clientFields(b, partial) {
  const out = {};
  const set = (k, v) => { if (!partial || b[k] !== undefined) out[k] = v; };
  if (!partial || b.business !== undefined) {
    const business = str(b.business, 120);
    if (!business) throw new HttpError(400, 'Enter the business name.');
    out.business = business;
  }
  set('website', b.website !== undefined ? cleanUrl(b.website, 'Website') : null);
  set('city', str(b.city, 80) || null);
  const state = str(b.state, 20).toUpperCase();
  if (state && !/^[A-Z]{2}$/.test(state)) throw new HttpError(400, 'State: use the 2-letter code, like MI.');
  set('state', state || null);
  set('niche', str(b.niche, 80) || null);
  set('address', str(b.address, 200) || null);
  set('phone', str(b.phone, 40) || null);
  set('hours', str(b.hours, 300) || null);
  set('contact_name', str(b.contactName, 100) || null);
  const email = str(b.contactEmail, 200).toLowerCase();
  if (email && !EMAIL_RE.test(email)) throw new HttpError(400, 'Check the client\u2019s email address.');
  if (!partial || b.contactEmail !== undefined) out.contact_email = email || null;
  if (!partial || b.reviewUrl !== undefined) {
    const r = b.reviewUrl ? cleanUrl(b.reviewUrl, 'Google review link') : null;
    if (r && !r.startsWith('https://')) throw new HttpError(400, 'Google review link: it must start with https://');
    out.review_url = r;
  }
  if (!partial || b.competitors !== undefined) out.competitors = JSON.stringify(cleanList(b.competitors, T.maxCompetitors, 120));
  if (b.questions !== undefined) {
    const q = cleanList(b.questions, T.maxQuestions, 300);
    if (!q.length) throw new HttpError(400, 'Keep at least one question.');
    out.questions = JSON.stringify(q);
  }
  if (b.apps !== undefined) {
    const a = (Array.isArray(b.apps) ? b.apps : []).filter((x) => APP_IDS.includes(x));
    if (!a.length) throw new HttpError(400, 'Pick at least one AI app.');
    out.apps = JSON.stringify([...new Set(a)]);
  }
  if (b.notes !== undefined) out.notes = str(b.notes, 2000) || null;
  if (b.active !== undefined) out.active = b.active ? 1 : 0;
  return out;
}
export function defaultQuestions(c) {
  const niche = (c.niche || 'local business').toLowerCase(), city = c.city || 'my city', state = c.state || '';
  return T.questionTemplates.map((t) => t.replace(/\{niche\}/g, niche).replace(/\{city\}/g, city).replace(/, \{state\}/g, state ? `, ${state}` : '').replace(/\{state\}/g, state).trim());
}

export function shape(c) {
  return {
    id: c.id, business: c.business, website: c.website, city: c.city, state: c.state, niche: c.niche, address: c.address, phone: c.phone, hours: c.hours,
    contactName: c.contact_name, contactEmail: c.contact_email, reviewUrl: c.review_url, notes: c.notes, active: Boolean(c.active),
    competitors: parse(c.competitors, []), questions: parse(c.questions, []), apps: parse(c.apps, []).filter((a) => APP_IDS.includes(a)).sort((a, b) => APP_IDS.indexOf(a) - APP_IDS.indexOf(b)), listings: parse(c.listings, {}),
    baselineToken: c.baseline_token, createdAt: c.created_at, updatedAt: c.updated_at,
  };
}
async function getClient(env, id) {
  const c = await env.DB.prepare('SELECT * FROM clients WHERE id = ?').bind(id).first();
  if (!c) throw new HttpError(404, 'Client not found.');
  return c;
}

// ---------- AI answer scores ----------
// rows: client_answers for one client. Returns { month: { answered, named, byApp: { app: { answered, named } }, rivals: { name: n } } }
export function scoreMonths(rows) {
  const out = {};
  for (const r of rows) {
    const m = (out[r.month] ||= { answered: 0, named: 0, byApp: {}, rivals: {} });
    const a = (m.byApp[r.app] ||= { answered: 0, named: 0 });
    m.answered++; a.answered++;
    if (r.named) { m.named++; a.named++; }
    for (const name of parse(r.rivals, [])) m.rivals[name] = (m.rivals[name] || 0) + 1;
  }
  for (const m of Object.values(out)) m.pct = m.answered ? Math.round((100 * m.named) / m.answered) : null;
  return out;
}

// Google listing and reviews, as the latest site check found them (only what Google returned)
export function googleFromAudit(row) {
  if (!row) return null;
  const r = parse(row.result_json, null);
  if (!r) return null;
  const pick = (id) => { const f = (r.findings || []).find((x) => x.id === id); return f ? { status: f.status, found: f.found, fix: f.fix } : null; };
  return { checkedAt: row.created_at, token: row.token, listing: pick('nap-google'), reviews: pick('trust-reviews') };
}

async function auditsFor(env, clientId) {
  return (await env.DB.prepare('SELECT a.token, a.score, a.created_at FROM client_audits a WHERE a.client_id = ? ORDER BY a.created_at DESC LIMIT 24').bind(clientId).all()).results;
}
async function latestAuditRow(env, clientId) {
  return env.DB.prepare('SELECT au.token, au.created_at, au.result_json FROM client_audits ca JOIN audits au ON au.token = ca.token WHERE ca.client_id = ? ORDER BY ca.created_at DESC LIMIT 1').bind(clientId).first();
}
async function reviewStats(env, clientId, since) {
  const r = await env.DB.prepare(`SELECT COUNT(*) AS total, SUM(CASE WHEN requested_at IS NOT NULL THEN 1 ELSE 0 END) AS asked,
      SUM(CASE WHEN unsubscribed_at IS NOT NULL THEN 1 ELSE 0 END) AS unsubscribed, SUM(CASE WHEN requested_at >= ? THEN 1 ELSE 0 END) AS askedSince
    FROM client_customers WHERE client_id = ?`).bind(since, clientId).first();
  return { total: r?.total || 0, asked: r?.asked || 0, unsubscribed: r?.unsubscribed || 0, askedSince: r?.askedSince || 0 };
}
const sentToday = async (env, t) => (await env.DB.prepare('SELECT COUNT(*) AS n FROM client_customers WHERE requested_at > ?').bind(t - 86_400_000).first('n')) || 0;

function monthStart(m) {
  // first moment of the month in the team's time zone (good to within the hour, enough for counting)
  const [y, mo] = m.split('-').map(Number);
  const guess = Date.UTC(y, mo - 1, 1, 12);
  const off = guess - Date.parse(new Date(guess).toLocaleString('en-US', { timeZone: MEETINGS.timezone }) + ' UTC');
  return Date.UTC(y, mo - 1, 1) + off;
}

// Businesses that paid the setup fee and are not on Clients yet (Dec 22 2026: nothing on /team said so, and
// an owner had to type everything again). Matched on name, website, phone or email, so one already added by
// hand under a slightly different name does not come back.
export async function signedNotAdded(env) {
  await ensureClientSchema(env); await ensureStripeSchema(env);
  const { results } = await env.DB.prepare(`SELECT d.id AS dealId, l.business, l.website, l.city, l.state, l.industry AS niche, l.phone, l.phone_norm, l.owner, COALESCE(p.customer_email, l.email) AS email
    FROM deals d JOIN leads l ON l.id = d.lead_id JOIN deal_payments p ON p.deal_id = d.id
    WHERE EXISTS (SELECT 1 FROM stripe_invoices i WHERE i.deal_id = d.id) ORDER BY d.id`).all();
  if (!results.length) return [];
  const have = (await env.DB.prepare('SELECT business, website, phone, contact_email FROM clients').all()).results;
  const word = (x) => String(x || '').toLowerCase().replace(/[^a-z0-9]/g, ''), host = (x) => String(x || '').toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').split('/')[0];
  const same = (a, b) => Boolean(a) && a === b;
  return results.filter((d) => !have.some((c) => same(word(d.business), word(c.business)) || same(host(d.website), host(c.website)) || same(d.phone_norm, normPhone(c.phone || '')) || same(word(d.email), word(c.contact_email))))
    .map((d) => ({ dealId: d.dealId, business: d.business, website: d.website || '', city: d.city || '', state: d.state || '', niche: d.niche || '', phone: d.phone || '', contactName: d.owner || '', contactEmail: d.email || '' }));
}

// ---------- the API ----------
export async function handleClients(req, env, me, path, deps = {}, log = async () => {}) {
  await ensureClientSchema(env);
  const m = req.method, url = new URL(req.url), t = Date.now();
  let p;
  const at = (re) => (p = re.exec(path));

  if (path === '/clients' && m === 'GET') {
    const signed = await signedNotAdded(env);
    const rows = (await env.DB.prepare('SELECT * FROM clients ORDER BY active DESC, business COLLATE NOCASE').all()).results;
    const month = monthOf(t), prev = prevMonth(month);
    const ans = (await env.DB.prepare('SELECT client_id, month, app, named, rivals FROM client_answers WHERE month IN (?, ?)').bind(month, prev).all()).results;
    const audits = (await env.DB.prepare(`SELECT client_id, score, created_at FROM client_audits ORDER BY created_at DESC`).all()).results;
    const reports = (await env.DB.prepare('SELECT client_id, sent_at FROM client_reports WHERE month = ?').bind(prev).all()).results;
    return json({ ok: true, month, emailConfigured: emailConfigured(env), signed, clients: rows.map((c) => {
      const mine = ans.filter((a) => a.client_id === c.id);
      const s = scoreMonths(mine);
      const au = audits.filter((a) => a.client_id === c.id);
      const sh = shape(c);
      return { id: c.id, business: c.business, city: c.city, state: c.state, niche: c.niche, active: Boolean(c.active),
        ai: s[month] ? { pct: s[month].pct, answered: s[month].answered } : null, aiPrev: s[prev] ? { pct: s[prev].pct } : null,
        expected: sh.questions.length * sh.apps.length, siteScore: au[0]?.score ?? null, siteCheckedAt: au[0]?.created_at ?? null,
        lastMonthReportSent: reports.find((r) => r.client_id === c.id)?.sent_at || null };
    }) });
  }

  if (path === '/clients' && m === 'POST') {
    const b = await readJson(req);
    const f = clientFields(b, false);
    const questions = JSON.stringify(defaultQuestions(f));
    const r = await env.DB.prepare(`INSERT INTO clients (business, website, city, state, niche, address, phone, hours, contact_name, contact_email, review_url, competitors, questions, apps, listings, notes, active, created_by, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '{}', ?, 1, ?, ?, ?)`)
      .bind(f.business, f.website, f.city, f.state, f.niche, f.address, f.phone, f.hours, f.contact_name, f.contact_email, f.review_url, f.competitors, questions, JSON.stringify(T.defaultApps), f.notes ?? null, me.id, t, t).run();
    const id = r.meta.last_row_id;
    // the free check they ran before signing up becomes their "before" score (any age)
    let baseline = null;
    if (f.website) {
      const old = await recentAuditFor(env, f.website, t, 3650);
      if (old) {
        baseline = { token: old.token, score: old.score, createdAt: old.created_at };
        await env.DB.batch([
          env.DB.prepare('UPDATE clients SET baseline_token = ? WHERE id = ?').bind(old.token, id),
          env.DB.prepare('INSERT OR IGNORE INTO client_audits (client_id, token, score, created_at) VALUES (?, ?, ?, ?)').bind(id, old.token, old.score, old.created_at),
        ]);
      }
    }
    await log('client_added', f.business, baseline ? `before score ${baseline.score ?? 'none'}` : null);
    return json({ ok: true, id, baseline }, 201);
  }

  if (!at(/^\/clients\/(\d+)(\/.*)?$/)) throw new HttpError(404, 'Not found.');
  const c = await getClient(env, int(p[1]));
  const sub = p[2] || '';

  if (sub === '' && m === 'GET') {
    if (c.active) await syncClientNeeds(env, t, c.id); // this month's work shows on the Tasks tab too
    const month = MONTH_RE.test(url.searchParams.get('month') || '') ? url.searchParams.get('month') : monthOf(t);
    const answers = (await env.DB.prepare('SELECT month, app, qi, question, answer, named, rivals, created_at FROM client_answers WHERE client_id = ? ORDER BY month').bind(c.id).all()).results;
    const months = scoreMonths(answers);
    const latest = await latestAuditRow(env, c.id);
    const customers = (await env.DB.prepare('SELECT id, name, email, added_at, requested_at, unsubscribed_at FROM client_customers WHERE client_id = ? ORDER BY id DESC LIMIT 300').bind(c.id).all()).results;
    const reports = (await env.DB.prepare('SELECT month, token, sent_to, sent_at FROM client_reports WHERE client_id = ? ORDER BY month DESC').bind(c.id).all()).results;
    return json({ ok: true, client: shape(c), month, thisMonth: monthOf(t), months: Object.entries(months).map(([k, v]) => ({ month: k, ...v })).sort((a, b) => b.month.localeCompare(a.month)),
      answers: answers.filter((a) => a.month === month).map((a) => ({ app: a.app, qi: a.qi, question: a.question, answer: a.answer, named: Boolean(a.named), rivals: parse(a.rivals, []), savedAt: a.created_at })),
      audits: await auditsFor(env, c.id), google: googleFromAudit(latest), customers, reviews: { ...(await reviewStats(env, c.id, monthStart(monthOf(t)))), sentToday: await sentToday(env, t), perDay: T.reviewEmailsPerDay, batchMax: T.reviewBatchMax },
      reports, emailConfigured: emailConfigured(env), apps: T.apps, listingSites: T.listingSites, ...(await extrasDetail(env, c, shape(c))) });
  }

  if (sub === '' && m === 'PATCH') {
    const f = clientFields(await readJson(req), true);
    const keys = Object.keys(f);
    if (!keys.length) return json({ ok: true });
    await env.DB.prepare(`UPDATE clients SET ${keys.map((k) => `${k} = ?`).join(', ')}, updated_at = ? WHERE id = ?`).bind(...keys.map((k) => f[k]), t, c.id).run();
    await log('client_changed', c.business, keys.join(', '));
    return json({ ok: true, client: shape(await getClient(env, c.id)) });
  }

  if (sub === '' && m === 'DELETE') {
    const b = await readJson(req);
    if (str(b.confirm, 120) !== c.business) throw new HttpError(400, 'Type the business name exactly to delete it.');
    await env.DB.batch(['client_answers', 'client_audits', 'client_customers', 'client_reports', ...EXTRA_CLIENT_TABLES].map((tbl) => env.DB.prepare(`DELETE FROM ${tbl} WHERE client_id = ?`).bind(c.id))
      .concat(env.DB.prepare('DELETE FROM clients WHERE id = ?').bind(c.id)));
    await log('client_deleted', c.business, null);
    return json({ ok: true });
  }

  // paste one AI answer (an empty answer removes it)
  if (sub === '/answers' && m === 'PUT') {
    const b = await readJson(req, 65_536);
    const month = String(b.month || '');
    if (!MONTH_RE.test(month)) throw new HttpError(400, 'Pick a month.');
    if (month > monthOf(t)) throw new HttpError(400, 'That month has not started yet.');
    if (!APP_IDS.includes(b.app)) throw new HttpError(400, 'Pick an AI app.');
    const questions = parse(c.questions, []);
    const qi = int(b.qi);
    if (!(qi >= 0 && qi < questions.length)) throw new HttpError(400, 'Pick a question.');
    const answer = str(b.answer, 20_000);
    if (!answer) {
      await env.DB.prepare('DELETE FROM client_answers WHERE client_id = ? AND month = ? AND app = ? AND qi = ?').bind(c.id, month, b.app, qi).run();
      return json({ ok: true, removed: true });
    }
    const named = mentions(answer, c.business, c.website);
    const rivals = parse(c.competitors, []).filter((name) => mentions(answer, name));
    await env.DB.prepare(`INSERT INTO client_answers (client_id, month, app, qi, question, answer, named, rivals, user_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (client_id, month, app, qi) DO UPDATE SET question = excluded.question, answer = excluded.answer, named = excluded.named, rivals = excluded.rivals, user_id = excluded.user_id, created_at = excluded.created_at`)
      .bind(c.id, month, b.app, qi, questions[qi], answer, named ? 1 : 0, JSON.stringify(rivals), me.id, t).run();
    return json({ ok: true, named, rivals });
  }

  // run the free site check for this client (counts toward the free daily Google lookup limit)
  if (sub === '/audit' && m === 'POST') {
    if (!c.website) throw new HttpError(400, 'Add the client\u2019s website first.');
    if (!c.city) throw new HttpError(400, 'Add the client\u2019s city first.');
    const result = await runAudit({ name: c.business, city: c.city, state: c.state || '', industry: c.niche || 'local business', url: c.website }, { env, ...deps });
    if (!result.ok) return json({ ok: false, error: result.error || Object.values(result.errors || {})[0] || 'The check could not run.' }, 422);
    const token = await saveAudit(env, result, { source: 'client', runBy: me.id });
    const stmts = [env.DB.prepare('INSERT OR IGNORE INTO client_audits (client_id, token, score, created_at) VALUES (?, ?, ?, ?)').bind(c.id, token, result.score, t)];
    if (!c.baseline_token) stmts.push(env.DB.prepare('UPDATE clients SET baseline_token = ? WHERE id = ?').bind(token, c.id));
    await env.DB.batch(stmts);
    await log('client_site_check', c.business, `score ${result.score ?? 'none'}`);
    return json({ ok: true, token, score: result.score, baseline: !c.baseline_token });
  }

  // listings checklist: one directory
  const lm = /^\/listings\/(\w+)$/.exec(sub);
  if (lm && m === 'PUT') {
    if (!SITE_IDS.includes(lm[1])) throw new HttpError(400, 'Unknown directory.');
    const b = await readJson(req);
    const status = String(b.status || '');
    if (!(status in LISTING_STATUS)) throw new HttpError(400, 'Pick a status.');
    const listings = parse(c.listings, {});
    listings[lm[1]] = { ...(listings[lm[1]] || {}), status, url: b.url ? cleanUrl(b.url, 'Listing link') : null, note: str(b.note, 500) || null, checkedAt: t, by: me.name };
    await env.DB.prepare('UPDATE clients SET listings = ?, updated_at = ? WHERE id = ?').bind(JSON.stringify(listings), t, c.id).run();
    return json({ ok: true, listing: listings[lm[1]] });
  }

  // customers for review requests: one per line, "Name, email" or just the email
  if (sub === '/customers' && m === 'POST') {
    const b = await readJson(req, 131_072);
    if (b.consent !== true) throw new HttpError(400, 'Tick the box to confirm these are the client\u2019s own customers who gave them their email.');
    const lines = String(b.text || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    if (!lines.length) throw new HttpError(400, 'Paste at least one customer.');
    if (lines.length > T.maxCustomersPerAdd) throw new HttpError(400, `Add up to ${T.maxCustomersPerAdd} at a time.`);
    const good = [], bad = [];
    for (const l of lines) {
      const mm = /([^\s<>,;]+@[^\s<>,;]+)/.exec(l);
      const email = mm ? mm[1].toLowerCase() : '';
      if (!EMAIL_RE.test(email)) { bad.push(l.slice(0, 80)); continue; }
      const name = str(l.replace(mm[1], '').replace(/[<>,;"]+/g, ' ').replace(/\s+/g, ' '), 100) || null;
      good.push({ name, email });
    }
    let added = 0;
    for (let i = 0; i < good.length; i += 50) {
      const res = await env.DB.batch(good.slice(i, i + 50).map((g) => env.DB.prepare('INSERT OR IGNORE INTO client_customers (client_id, name, email, token, added_at) VALUES (?, ?, ?, ?, ?)').bind(c.id, g.name, g.email, randomToken(18), t)));
      added += res.reduce((n, r) => n + (r.meta?.changes || 0), 0);
    }
    await log('client_customers_added', c.business, `${added} added`);
    return json({ ok: true, added, duplicates: good.length - added, skipped: bad });
  }
  const cm = /^\/customers\/(\d+)$/.exec(sub);
  if (cm && m === 'DELETE') {
    await env.DB.prepare('DELETE FROM client_customers WHERE id = ? AND client_id = ?').bind(int(cm[1]), c.id).run();
    return json({ ok: true });
  }

  // send the review request email to customers who have not had one yet
  if (sub === '/review-requests' && m === 'POST') {
    if (!emailConfigured(env)) throw new HttpError(503, 'Email is not set up on the server yet, so nothing can be sent.');
    if (!c.review_url) throw new HttpError(400, 'Add the client\u2019s Google review link first.');
    const room = Math.min(T.reviewBatchMax, T.reviewEmailsPerDay - (await sentToday(env, t)));
    if (room <= 0) throw new HttpError(429, `Today\u2019s limit of ${T.reviewEmailsPerDay} review emails is used up. Try again tomorrow.`);
    const list = (await env.DB.prepare('SELECT id, name, email, token FROM client_customers WHERE client_id = ? AND requested_at IS NULL AND unsubscribed_at IS NULL ORDER BY id LIMIT ?').bind(c.id, room).all()).results;
    if (!list.length) return json({ ok: true, sent: 0, failed: 0, left: 0 });
    const base = siteUrl(env, req);
    let sent = 0, failed = 0;
    for (const cu of list) {
      const r = await sendEmail(env, reviewEmail(c, cu, base), deps.fetch);
      if (r.sent) { sent++; await env.DB.prepare('UPDATE client_customers SET requested_at = ? WHERE id = ?').bind(Date.now(), cu.id).run(); } else failed++;
    }
    const left = (await env.DB.prepare('SELECT COUNT(*) AS n FROM client_customers WHERE client_id = ? AND requested_at IS NULL AND unsubscribed_at IS NULL').bind(c.id).first('n')) || 0;
    await log('client_review_requests', c.business, `${sent} sent, ${failed} failed`);
    return json({ ok: true, sent, failed, left });
  }

  // the monthly report: make (or reuse) its link, and email it to the client
  if (sub === '/report' && m === 'POST') {
    const b = await readJson(req);
    const month = MONTH_RE.test(String(b.month || '')) ? b.month : prevMonth(monthOf(t));
    const token = await reportToken(env, c.id, month, t);
    let sentTo = null;
    if (b.send) {
      if (!c.contact_email) throw new HttpError(400, 'Add the client\u2019s email first.');
      if (!emailConfigured(env)) throw new HttpError(503, 'Email is not set up on the server yet, so nothing can be sent.');
      const model = await buildClientReport(env, c, month);
      const r = await sendEmail(env, reportEmail(model, `${siteUrl(env, req)}/cr/${token}`, c), deps.fetch);
      if (!r.sent) throw new HttpError(502, `The email did not send (${r.error}).`);
      sentTo = c.contact_email;
      await env.DB.prepare('UPDATE client_reports SET sent_to = ?, sent_at = ? WHERE client_id = ? AND month = ?').bind(sentTo, Date.now(), c.id, month).run();
      await log('client_report_sent', c.business, `${monthLabel(month)} to ${sentTo}`);
    }
    return json({ ok: true, month, token, url: `/cr/${token}`, pdf: `/cr/${token}.pdf`, sentTo });
  }

  // client login: email them a sign-in link
  if (sub === '/portal/link' && m === 'POST') {
    const r = await sendLoginLink(env, req, c, deps.fetch);
    if (!r.sent) throw new HttpError(r.error?.startsWith('This client') ? 400 : 503, r.error);
    await log('client_login_link', c.business, `to ${c.contact_email}`);
    return json({ ok: true, sentTo: c.contact_email });
  }

  const extra = await handleClientExtras(req, env, me, c, sub, deps, log, shape);
  if (extra) return extra;
  throw new HttpError(404, 'Not found.');
}

async function reportToken(env, clientId, month, t) {
  const old = await env.DB.prepare('SELECT token FROM client_reports WHERE client_id = ? AND month = ?').bind(clientId, month).first('token');
  if (old) return old;
  const token = randomToken(24);
  await env.DB.prepare('INSERT OR IGNORE INTO client_reports (client_id, month, token, created_at) VALUES (?, ?, ?, ?)').bind(clientId, month, token, t).run();
  return (await env.DB.prepare('SELECT token FROM client_reports WHERE client_id = ? AND month = ?').bind(clientId, month).first('token')) || token;
}

// ---------- emails ----------
export function reviewEmail(c, cu, base) {
  const first = (cu.name || '').split(' ')[0];
  const unsub = `${base}/u/${cu.token}`;
  const from = [c.business, c.address].filter(Boolean).join(', ');
  const text = `${first ? `Hi ${first},` : 'Hi,'}

Thank you for choosing ${c.business}. If you have a minute, would you share how it went? A short review helps people nearby find a business they can trust.

Leave a review: ${c.review_url}

Thank you,
${c.business}

--
Sent by ${BRAND.division} for ${from}. You got this because you are a customer of ${c.business}.
Don't want these emails? ${unsub}`;
  const html = `<p>${first ? `Hi ${e(first)},` : 'Hi,'}</p>
<p>Thank you for choosing ${e(c.business)}. If you have a minute, would you share how it went? A short review helps people nearby find a business they can trust.</p>
<p><a href="${e(c.review_url)}">Leave a review</a></p>
<p>Thank you,<br>${e(c.business)}</p>
<hr><p style="font-size:12px;color:#55647d">Sent by ${e(BRAND.division)} for ${e(from)}. You got this because you are a customer of ${e(c.business)}. <a href="${e(unsub)}">Unsubscribe</a></p>`;
  return { to: cu.email, subject: `${c.business}: how did we do?`, text, html, replyTo: c.contact_email || undefined };
}

// "+12", "-3" or "no change" between two months of one of the client's own numbers ('' when one is missing)
export const numberChange = (n) => (n.now == null || n.prev == null ? '' : n.now === n.prev ? 'no change' : `${n.now > n.prev ? '+' : '-'}${Math.abs(n.now - n.prev).toLocaleString('en-US')}`);
const num = (v) => (v == null ? 'not entered' : v.toLocaleString('en-US'));
// the client's own numbers at the top of the report email (nothing when none were entered for the month)
function numberLines(m) {
  const have = (m.numbers || []).filter((n) => n.now != null);
  if (!have.length) return [];
  return ['Your own numbers this month:', ...have.map((n) => `- ${n.label}: ${num(n.now)}${n.prev != null ? ` (${num(n.prev)} the month before)` : ''}`), ''];
}
function reportEmail(m, link, c) {
  const lines = [
    `Hi${c.contact_name ? ` ${c.contact_name.split(' ')[0]}` : ''},`, '',
    `Here is your ${monthLabel(m.month)} report from ${BRAND.division}.`, '',
    ...numberLines(m),
    `AI answers: ${m.ai.now.answered ? `named in ${m.ai.now.named} of ${m.ai.now.answered} answers (${m.ai.now.pct}%)` : 'not checked this month'}${m.ai.prev.answered ? `, ${m.ai.prev.pct}% the month before` : ''}.`,
    `Website score: ${m.site.now ? `${m.site.now.score ?? 'not scored'}/100` : 'not checked yet'}${m.site.before ? ` (before we started: ${m.site.before.score ?? 'not scored'}/100)` : ''}.`,
    `Review requests sent this month: ${m.reviews.askedInMonth}.`, '',
    `Full report: ${link}`, '',
    `Questions? Just reply to this email.`, '', BRAND.division,
  ];
  return { to: c.contact_email, subject: `Your ${monthLabel(m.month)} report: ${c.business}`, text: lines.join('\n') };
}

// ---------- the monthly report ----------
export async function buildClientReport(env, c, month) {
  const sh = shape(c);
  const prev = prevMonth(month);
  const ans = (await env.DB.prepare('SELECT month, app, qi, question, named, rivals FROM client_answers WHERE client_id = ? AND month IN (?, ?)').bind(c.id, month, prev).all()).results;
  const s = scoreMonths(ans);
  const empty = { answered: 0, named: 0, pct: null, byApp: {}, rivals: {} };
  const now = s[month] || empty, before = s[prev] || empty;
  const end = monthStart(nextMonth(month));
  const audits = (await env.DB.prepare('SELECT token, score, created_at FROM client_audits WHERE client_id = ? ORDER BY created_at').bind(c.id).all()).results;
  const baseline = audits.find((a) => a.token === c.baseline_token) || audits[0] || null;
  const inRange = audits.filter((a) => a.created_at < end);
  const latest = inRange[inRange.length - 1] || null;
  const latestRow = latest ? await env.DB.prepare('SELECT token, created_at, result_json FROM audits WHERE token = ?').bind(latest.token).first() : null;
  const r = await env.DB.prepare('SELECT SUM(CASE WHEN requested_at >= ? AND requested_at < ? THEN 1 ELSE 0 END) AS n, COUNT(*) AS total FROM client_customers WHERE client_id = ?').bind(monthStart(month), end, c.id).first();
  // progress over time (up to the end of this report's month), the speed check and the tasks
  const allAns = (await env.DB.prepare('SELECT month, app, named, rivals FROM client_answers WHERE client_id = ? AND month <= ?').bind(c.id, month).all()).results;
  const aiHistory = Object.entries(scoreMonths(allAns)).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => ({ t: midMonth(k), v: v.pct, label: monthLabel(k) }));
  const [speed] = await speedRows(env, c.id, 1, end);
  const tasks = (await taskRows(env, c.id, { clientOnly: true }));
  const start = monthStart(month);
  const questions = sh.questions.map((q, qi) => ({ q, apps: sh.apps.map((app) => { const a = ans.find((x) => x.month === month && x.app === app && x.qi === qi); return { app, named: a ? Boolean(a.named) : null }; }) }));
  return {
    month, business: c.business, city: c.city, state: c.state, niche: c.niche, website: c.website,
    // the client's own numbers (calls, clicks, enquiries), typed in by an owner; empty when none were entered
    numbers: await numbersForReport(env, c.id, month, prev),
    ai: { now, prev: before, apps: sh.apps.map((id) => ({ id, name: T.apps[id]?.name || id, now: now.byApp[id] || null, prev: before.byApp[id] || null })), questions,
      rivals: sh.competitors.map((name) => ({ name, now: now.rivals[name] || 0 })) },
    site: { before: baseline && (!latest || baseline.token !== latest.token) ? baseline : null, now: latest, google: googleFromAudit(latestRow) },
    listings: SITE_IDS.filter((id) => id !== 'google').map((id) => ({ id, name: T.listingSites[id].name, ...(sh.listings[id] || { status: '' }) })),
    reviews: { askedInMonth: r?.n || 0, customers: r?.total || 0 },
    progress: { site: inRange.map((a) => ({ t: a.created_at, v: a.score })), ai: aiHistory },
    speed: speed ? { at: speed.createdAt, mobile: speed.mobile, desktop: speed.desktop } : null,
    tasks: { done: tasks.filter((x) => x.doneAt && x.doneAt >= start && x.doneAt < end).map((x) => x.title), next: tasks.filter((x) => !x.doneAt).map((x) => x.title) },
  };
}
function nextMonth(m) {
  const [y, mo] = m.split('-').map(Number);
  return mo === 12 ? `${y + 1}-01` : `${y}-${String(mo + 1).padStart(2, '0')}`;
}
const fmtDay = (t) => new Date(t).toLocaleDateString('en-US', { timeZone: MEETINGS.timezone, month: 'long', day: 'numeric', year: 'numeric' });
const statusBadge = (s) => (s === 'pass' ? ['pass', 'Good'] : s === 'warn' ? ['warn', 'Needs work'] : s === 'fail' ? ['fail', 'Problem'] : ['skip', 'Not checked']);
const listingBadge = (s) => (s === 'ok' ? ['pass', 'Correct'] : s === 'wrong' ? ['fail', 'Wrong details'] : s === 'missing' ? ['warn', 'Not listed'] : ['skip', 'Not checked']);

const sc = (v) => (typeof v === 'number' ? `${v}/100` : 'not checked');
function speedRowsHtml(sp) {
  return [['Phones', sp.mobile], ['Computers', sp.desktop]].map(([k, s]) => `<tr><td>${k}</td>${s && !s.error ? `<td>${sc(s.performance)}</td><td>${sc(s.accessibility)}</td><td>${sc(s.seo)}</td>` : '<td colspan="3">not checked</td>'}</tr>`).join('');
}
function progressSection(m) {
  const svg = progressSvg(m.progress);
  if (!svg) return '';
  return `<section aria-labelledby="prog-h"><h2 id="prog-h">Progress since we started</h2>
    <p class="section-intro">Each dot is one website check (blue) or one month of AI answers (orange). Higher is better.</p>
    <div class="cr-chart">${svg}</div>
    <ul class="cr-legend"><li><span class="key key-site"></span>Website score (out of 100)</li><li><span class="key key-ai"></span>AI answers naming you (%)</li></ul>
  </section>`;
}

// "Your numbers": what the business itself counted, first in the report. Left out when nothing was entered.
function numbersSection(m) {
  if (!m.numbers?.length) return '';
  const rows = m.numbers.map((n) => `<tr><td>${e(n.label)}</td><td>${e(num(n.now))}</td><td>${e(num(n.prev))}</td><td>${e(numberChange(n))}</td></tr>`).join('');
  return `<section aria-labelledby="num-h"><h2 id="num-h">Your numbers</h2>
    <p class="section-intro">What your own business counted. These come from your Google Business Profile and from you. We enter them by hand each month and never estimate them.</p>
    <div class="tbl"><table><thead><tr><th scope="col">What</th><th scope="col">${e(monthLabel(m.month))}</th><th scope="col">${e(monthLabel(prevMonth(m.month)))}</th><th scope="col">Change</th></tr></thead><tbody>${rows}</tbody></table></div>
  </section>`;
}
export function clientReportHtml(m, token) {
  const pct = (x) => (x && x.answered ? `${x.pct}%` : 'not checked');
  const appRows = m.ai.apps.map((a) => `<tr><td>${e(a.name)}</td><td>${a.now ? `${a.now.named} of ${a.now.answered}` : 'not checked'}</td><td>${a.prev ? `${a.prev.named} of ${a.prev.answered}` : 'not checked'}</td></tr>`).join('');
  const qRows = m.ai.questions.map((q) => `<tr><td>${e(q.q)}</td>${q.apps.map((a) => `<td>${a.named === null ? '<span class="badge st-skip">Not checked</span>' : a.named ? '<span class="badge st-pass">Named</span>' : '<span class="badge st-fail">Not named</span>'}</td>`).join('')}</tr>`).join('');
  const g = m.site.google;
  const gRow = (label, f) => { const [cls, txt] = statusBadge(f?.status); return `<tr><td>${e(label)}</td><td><span class="badge st-${cls}">${txt}</span></td><td>${e(f?.found || 'Not checked yet.')}</td></tr>`; };
  const lRows = m.listings.map((l) => { const [cls, txt] = listingBadge(l.status); return `<tr><td>${e(l.name)}</td><td><span class="badge st-${cls}">${txt}</span></td><td>${e(l.note || '')}${l.checkedAt ? ` <span class="muted">(checked ${e(fmtDay(l.checkedAt))})</span>` : ''}</td></tr>`; }).join('');
  const rivals = m.ai.rivals.length ? `<h3>Competitors named in the same answers</h3><ul>${m.ai.rivals.map((r) => `<li>${e(r.name)}: ${r.now} time${r.now === 1 ? '' : 's'}</li>`).join('')}</ul>` : '';
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>${e(monthLabel(m.month))} report: ${e(m.business)} | Gleyde Marketing</title>
<link rel="icon" href="/favicon.ico" sizes="48x48">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="stylesheet" href="/report.css">
</head>
<body class="report">
<a class="skip" href="#main">Skip to content</a>
<header class="r-top no-print"><div class="wrap"><a class="brand" href="/" aria-label="Gleyde Marketing, home"><img class="brand-logo" src="/brand/logo.svg" width="341" height="64" alt=""></a>
<div class="actions"><a class="btn" href="/cr/${e(token)}.pdf" download aria-label="Download PDF"><span><span class="btn-long">Download </span>PDF</span></a><button class="btn ghost" type="button" id="print">Print</button></div></div></header>
<main id="main" class="wrap r-main">
  <section class="r-cover">
    <p class="eyebrow">Monthly report · ${e(monthLabel(m.month))}</p>
    <h1>${e(m.business)}</h1>
    <p class="lead">${e([m.niche, [m.city, m.state].filter(Boolean).join(', ')].filter(Boolean).join(' · '))}</p>
  </section>
  ${numbersSection(m)}
  <section aria-labelledby="ai-h"><h2 id="ai-h">AI answers</h2>
    <p class="section-intro">We asked AI apps the questions your customers ask and checked whether the answer named you. This month: <strong>${m.ai.now.answered ? `named in ${m.ai.now.named} of ${m.ai.now.answered} answers (${pct(m.ai.now)})` : 'not checked'}</strong>${m.ai.prev.answered ? `. Last month: ${pct(m.ai.prev)}.` : '.'}</p>
    <div class="tbl"><table><thead><tr><th scope="col">AI app</th><th scope="col">This month</th><th scope="col">Last month</th></tr></thead><tbody>${appRows}</tbody></table></div>
    ${rivals}
    <h3>Question by question</h3>
    <div class="tbl cr-q"><table><thead><tr><th scope="col">Question</th>${m.ai.apps.map((a) => `<th scope="col">${e(a.name)}</th>`).join('')}</tr></thead><tbody>${qRows}</tbody></table></div>
  </section>
  <section aria-labelledby="site-h"><h2 id="site-h">Website</h2>
    <p class="section-intro">${m.site.now ? `Website score <strong>${m.site.now.score ?? 'not scored'}/100</strong> (checked ${e(fmtDay(m.site.now.created_at))})` : 'Not checked yet.'}${m.site.before ? `. Before we started: ${m.site.before.score ?? 'not scored'}/100 (${e(fmtDay(m.site.before.created_at))}).` : ''}</p>
    ${m.site.now ? `<p><a href="/r/${e(m.site.now.token)}">See the full website check</a></p>` : ''}
    <h3>Speed on phones and computers</h3>
    ${m.speed ? `<div class="tbl"><table><thead><tr><th scope="col"></th><th scope="col">Speed</th><th scope="col">Accessibility</th><th scope="col">Google basics (SEO)</th></tr></thead><tbody>${speedRowsHtml(m.speed)}</tbody></table></div><p class="muted small">From Google PageSpeed on ${e(fmtDay(m.speed.at))}. Scores are out of 100.</p>` : '<p>Not checked yet.</p>'}
  </section>
  ${progressSection(m)}
  ${m.tasks.done.length || m.tasks.next.length ? `<section aria-labelledby="work-h"><h2 id="work-h">Our work</h2>
    ${m.tasks.done.length ? `<h3>Done in ${e(monthLabel(m.month))}</h3><ul>${m.tasks.done.map((x) => `<li>${e(x)}</li>`).join('')}</ul>` : ''}
    ${m.tasks.next.length ? `<h3>Up next</h3><ul>${m.tasks.next.map((x) => `<li>${e(x)}</li>`).join('')}</ul>` : ''}
  </section>` : ''}
  <section aria-labelledby="li-h"><h2 id="li-h">Listings and reviews</h2>
    <div class="tbl"><table><thead><tr><th scope="col">Where</th><th scope="col">Status</th><th scope="col">Details</th></tr></thead><tbody>${gRow('Google listing (automatic)', g?.listing)}${gRow('Google reviews (automatic)', g?.reviews)}${lRows}</tbody></table></div>
    <p>Review requests sent this month: <strong>${m.reviews.askedInMonth}</strong>.</p>
  </section>
  <p class="muted small mt-1">How this report was made: AI answers were collected by our team from each app and checked for your business name; answers change from day to day and differ between people. The website score comes from our automated check of your public pages. We cannot promise rankings or that any AI tool will name you. ${e(BRAND.division)} · ${e(BRAND.company)} · ${e(BRAND.contactEmail)}</p>
</main>
<script src="/report.js" type="module"></script>
</body>
</html>`;
}

export function clientReportPdf(m, link) {
  const d = new Pdf();
  d.title = `${monthLabel(m.month)} report: ${m.business}`;
  d.footerText = `${BRAND.division} · ${BRAND.company} · ${link}`;
  d.logoMark(d.M, d.y, 34);
  d.text(d.M + 46, d.y - 14, 'Gleyde Marketing', { font: 'F3', size: 14 });
  d.text(d.M + 46, d.y - 29, `Monthly report · ${monthLabel(m.month)}`, { size: 10, color: '#55647d' });
  d.y -= 60;
  d.para(m.business, { font: 'F3', size: 22, after: 2 });
  d.para([m.niche, [m.city, m.state].filter(Boolean).join(', ')].filter(Boolean).join(' · '), { color: '#55647d', after: 4 });
  const row = (cells, widths, opts = {}) => {
    const lines = cells.map((s, i) => wrap(String(s), opts.font || 'F1', 9.5, widths[i] - 8));
    const h = Math.max(...lines.map((l) => l.length)) * 13 + 6;
    d.ensure(h);
    let x = d.M;
    lines.forEach((ls, i) => { ls.forEach((ln, j) => d.text(x + 4, d.y - 12 - j * 13, ln, { font: opts.font || 'F1', size: 9.5 })); x += widths[i]; });
    d.y -= h;
    d.line(d.M, d.y, d.W - d.M, d.y, '#dfe9f6');
  };
  const W = d.W - 2 * d.M;
  if (m.numbers?.length) {
    d.heading('Your numbers');
    d.para('What your own business counted. These come from your Google Business Profile and from you. We enter them by hand each month and never estimate them.');
    const nw = [W * 0.46, W * 0.18, W * 0.18, W * 0.18];
    row(['What', monthLabel(m.month), monthLabel(prevMonth(m.month)), 'Change'], nw, { font: 'F2' });
    for (const n of m.numbers) row([n.label, num(n.now), num(n.prev), numberChange(n)], nw);
  }
  d.heading('AI answers');
  d.para(m.ai.now.answered ? `This month your business was named in ${m.ai.now.named} of ${m.ai.now.answered} AI answers (${m.ai.now.pct}%).${m.ai.prev.answered ? ` Last month: ${m.ai.prev.pct}%.` : ''}` : 'AI answers were not checked this month.');
  row(['AI app', 'This month', 'Last month'], [W * 0.4, W * 0.3, W * 0.3], { font: 'F2' });
  for (const a of m.ai.apps) row([a.name, a.now ? `${a.now.named} of ${a.now.answered}` : 'not checked', a.prev ? `${a.prev.named} of ${a.prev.answered}` : 'not checked'], [W * 0.4, W * 0.3, W * 0.3]);
  if (m.ai.rivals.length) { d.y -= 8; d.para(`Competitors named in the same answers: ${m.ai.rivals.map((r) => `${r.name} (${r.now})`).join(', ')}.`); }
  d.y -= 6;
  const qW = W * 0.46, aW = (W - qW) / Math.max(1, m.ai.apps.length);
  row(['Question', ...m.ai.apps.map((a) => a.name)], [qW, ...m.ai.apps.map(() => aW)], { font: 'F2' });
  for (const q of m.ai.questions) row([q.q, ...q.apps.map((a) => (a.named === null ? 'not checked' : a.named ? 'Named' : 'Not named'))], [qW, ...m.ai.apps.map(() => aW)]);
  d.heading('Website');
  d.para(m.site.now ? `Website score: ${m.site.now.score ?? 'not scored'}/100 (checked ${fmtDay(m.site.now.created_at)}).${m.site.before ? ` Before we started: ${m.site.before.score ?? 'not scored'}/100 (${fmtDay(m.site.before.created_at)}).` : ''}` : 'The website has not been checked yet.');
  if (m.speed) {
    const sp = (s) => (s && !s.error ? `speed ${sc(s.performance)}, accessibility ${sc(s.accessibility)}, SEO basics ${sc(s.seo)}` : 'not checked');
    d.para(`Google PageSpeed (${fmtDay(m.speed.at)}): phones ${sp(m.speed.mobile)}; computers ${sp(m.speed.desktop)}.`);
  }
  if (m.progress.site.length > 1 || m.progress.ai.length > 1) {
    d.heading('Progress since we started');
    if (m.progress.site.length) d.para(`Website score: ${m.progress.site.map((p) => `${p.v ?? 'n/a'} (${fmtDay(p.t)})`).join(', ')}.`);
    if (m.progress.ai.length) d.para(`AI answers naming you: ${m.progress.ai.map((p) => `${p.v}% (${p.label})`).join(', ')}.`);
  }
  if (m.tasks.done.length || m.tasks.next.length) {
    d.heading('Our work');
    if (m.tasks.done.length) d.para(`Done in ${monthLabel(m.month)}: ${m.tasks.done.join('; ')}.`);
    if (m.tasks.next.length) d.para(`Up next: ${m.tasks.next.join('; ')}.`);
  }
  d.heading('Listings and reviews');
  const g = m.site.google;
  row(['Where', 'Status', 'Details'], [W * 0.28, W * 0.18, W * 0.54], { font: 'F2' });
  row(['Google listing (automatic)', statusBadge(g?.listing?.status)[1], g?.listing?.found || 'Not checked yet.'], [W * 0.28, W * 0.18, W * 0.54]);
  row(['Google reviews (automatic)', statusBadge(g?.reviews?.status)[1], g?.reviews?.found || 'Not checked yet.'], [W * 0.28, W * 0.18, W * 0.54]);
  for (const l of m.listings) row([l.name, listingBadge(l.status)[1], [l.note, l.checkedAt ? `checked ${fmtDay(l.checkedAt)}` : ''].filter(Boolean).join(' · ')], [W * 0.28, W * 0.18, W * 0.54]);
  d.y -= 8;
  d.para(`Review requests sent this month: ${m.reviews.askedInMonth}.`);
  d.y -= 6;
  d.para('How this report was made: AI answers were collected by our team from each app and checked for your business name; answers change from day to day and differ between people. The website score comes from our automated check of your public pages. We cannot promise rankings or that any AI tool will name you.', { size: 8.5, color: '#55647d' });
  return d.bytes();
}

// GET /cr/<token> and /cr/<token>.pdf (public, unguessable link, noindex)
export async function handleClientReport(req, env, token, pdf) {
  await ensureClientSchema(env);
  const row = await env.DB.prepare('SELECT r.month, c.* FROM client_reports r JOIN clients c ON c.id = r.client_id WHERE r.token = ?').bind(token).first();
  if (!row) {
    const nf = env.ASSETS ? await env.ASSETS.fetch(new Request(new URL('/404', req.url))) : new Response('Not found');
    return new Response(nf.body, { status: 404, headers: { 'content-type': 'text/html; charset=utf-8' } });
  }
  const m = await buildClientReport(env, row, row.month);
  if (pdf) {
    const name = row.business.replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'report';
    return new Response(clientReportPdf(m, `${siteUrl(env, req)}/cr/${token}`), { headers: { 'content-type': 'application/pdf', 'content-disposition': `inline; filename="${name}-${row.month}-report.pdf"` } });
  }
  return new Response(clientReportHtml(m, token), { headers: { 'content-type': 'text/html; charset=utf-8' } });
}

// GET /u/<token>: a page with one button; POST /u/<token>: unsubscribe (a button, so link scanners do not unsubscribe people)
export async function handleUnsubscribe(req, env, token) {
  await ensureClientSchema(env);
  const row = await env.DB.prepare('SELECT cu.id, cu.unsubscribed_at, c.business FROM client_customers cu JOIN clients c ON c.id = cu.client_id WHERE cu.token = ?').bind(token).first();
  const page = (title, body, status = 200) => new Response(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex, nofollow"><title>${e(title)} | Gleyde Marketing</title><link rel="stylesheet" href="/report.css"></head>
<body class="report"><main class="wrap r-main"><section class="r-cover"><h1>${e(title)}</h1>${body}</section></main></body></html>`, { status, headers: { 'content-type': 'text/html; charset=utf-8' } });
  if (!row) return page('Link not found', '<p>This unsubscribe link is not valid.</p>', 404);
  if (req.method === 'POST') {
    if (!row.unsubscribed_at) await env.DB.prepare('UPDATE client_customers SET unsubscribed_at = ? WHERE id = ?').bind(Date.now(), row.id).run();
    return page('You are unsubscribed', `<p>You will not get any more review emails for ${e(row.business)}.</p>`);
  }
  if (row.unsubscribed_at) return page('You are unsubscribed', `<p>You will not get any more review emails for ${e(row.business)}.</p>`);
  return page('Unsubscribe', `<p>Stop review emails for ${e(row.business)}?</p><form method="post"><button class="btn" type="submit">Unsubscribe</button></form>`);
}
