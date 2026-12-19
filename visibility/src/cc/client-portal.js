// Client login (gleydemarketing.com/client): a paying client sees their own scores, progress, tasks and
// monthly reports. Sign-in is a one-time link (CLIENT_TOOLKIT.portal.linkMinutes) emailed to the client's
// contact email; no passwords. Tokens are stored only as SHA-256 hashes; the session cookie is HttpOnly,
// Secure and SameSite=Strict. A client only ever gets their own data, and never owner notes, customer
// emails, pasted AI answers or anything about money.

import { json, readJson, HttpError, str, sha256, enforce, EMAIL_RE } from '../http.js';
import { CLIENT_TOOLKIT, BRAND } from '../config.js';
import { sendEmail, emailConfigured } from '../email.js';
import { siteUrl } from '../public.js';
import { ensureClientSchema, shape, scoreMonths, googleFromAudit, monthLabel } from './clients.js';
import { speedRows, taskRows, portalOn } from './client-extras.js';

const P = CLIENT_TOOLKIT.portal;
const SESSION_MS = P.sessionDays * 86400e3;
const LISTING_LABEL = { ok: 'Correct', wrong: 'Being fixed', missing: 'Being set up', '': 'Not checked yet' };

const cookieName = (req) => (new URL(req.url).protocol === 'https:' ? '__Host-gcl' : 'gcl');
function tokenFrom(req) {
  const name = cookieName(req);
  for (const part of (req.headers.get('cookie') || '').split(/;\s*/)) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i) === name) return part.slice(i + 1);
  }
  return null;
}
function cookie(req, token, maxAge) {
  const secure = new URL(req.url).protocol === 'https:' ? '; Secure' : '';
  return `${cookieName(req)}=${token}; HttpOnly${secure}; SameSite=Strict; Path=/; Max-Age=${maxAge}`;
}
const newToken = () => [...crypto.getRandomValues(new Uint8Array(32))].map((x) => x.toString(16).padStart(2, '0')).join('');

// email a sign-in link to the client's contact email. Returns { sent, error }
export async function sendLoginLink(env, req, c, fetchImpl = fetch) {
  if (!c.contact_email) return { sent: false, error: 'This client has no email address.' };
  if (!emailConfigured(env)) return { sent: false, error: 'Email is not set up on the server yet.' };
  const token = newToken(), t = Date.now();
  await env.DB.prepare('DELETE FROM client_login_links WHERE expires < ?').bind(t).run();
  await env.DB.prepare('INSERT INTO client_login_links (token_hash, client_id, expires, created_at) VALUES (?, ?, ?, ?)').bind(await sha256(token), c.id, t + P.linkMinutes * 60e3, t).run();
  const link = `${siteUrl(env, req)}/client/?t=${token}`;
  const first = (c.contact_name || '').split(' ')[0];
  const text = `${first ? `Hi ${first},` : 'Hi,'}

Here is your link to sign in and see ${c.business}'s scores, progress and monthly reports:

${link}

The link works once and only for the next ${P.linkMinutes} minutes. If you did not ask for it, you can ignore this email.

${BRAND.division}`;
  const r = await sendEmail(env, { to: c.contact_email, subject: `Your ${BRAND.division} sign-in link`, text }, fetchImpl);
  return r.sent ? { sent: true } : { sent: false, error: r.error || 'The email did not send.' };
}

export async function currentClient(req, env) {
  const t = tokenFrom(req);
  if (!t || t.length > 100) return null;
  const row = await env.DB.prepare('SELECT c.* FROM client_sessions s JOIN clients c ON c.id = s.client_id WHERE s.token_hash = ? AND s.expires > ? AND c.active = 1').bind(await sha256(t), Date.now()).first();
  if (!row || !(await portalOn(env, row.id))) return null;
  return row;
}

// /api/client/*
export async function handleClientPortal(req, env, path, deps = {}) {
  await ensureClientSchema(env);
  const m = req.method;

  // ask for a sign-in link. The answer never says whether the email belongs to a client.
  if (path === '/api/client/link' && m === 'POST') {
    await enforce(env, req, 'client-link', [[P.linksPerIpPerHour, 3600]]);
    const b = await readJson(req);
    const email = str(b.email, 200).toLowerCase();
    if (!EMAIL_RE.test(email)) throw new HttpError(400, 'Enter your email address.');
    const rows = (await env.DB.prepare('SELECT * FROM clients WHERE lower(contact_email) = ? AND active = 1').bind(email).all()).results;
    for (const c of rows) if (await portalOn(env, c.id)) await sendLoginLink(env, req, c, deps.fetch);
    return json({ ok: true, message: 'If that email belongs to one of our clients, a sign-in link is on its way. It works for ' + P.linkMinutes + ' minutes.' });
  }

  // use a sign-in link (a POST from the page, so email link scanners cannot use it up)
  if (path === '/api/client/signin' && m === 'POST') {
    await enforce(env, req, 'client-signin', [[20, 900]]);
    const b = await readJson(req);
    const token = str(b.token, 100);
    if (!/^[0-9a-f]{64}$/.test(token)) throw new HttpError(400, 'That sign-in link is not valid. Ask for a new one.');
    const h = await sha256(token), t = Date.now();
    const link = await env.DB.prepare('SELECT client_id, expires FROM client_login_links WHERE token_hash = ?').bind(h).first();
    await env.DB.prepare('DELETE FROM client_login_links WHERE token_hash = ?').bind(h).run();
    if (!link || link.expires < t) throw new HttpError(400, 'That sign-in link has expired or was already used. Ask for a new one below.');
    const c = await env.DB.prepare('SELECT id, active FROM clients WHERE id = ?').bind(link.client_id).first();
    if (!c?.active || !(await portalOn(env, c.id))) throw new HttpError(403, 'Your client login is not turned on. Reply to any of our emails and we will help.');
    const session = newToken();
    await env.DB.prepare('DELETE FROM client_sessions WHERE expires < ?').bind(t).run();
    await env.DB.prepare('INSERT INTO client_sessions (token_hash, client_id, expires, created_at) VALUES (?, ?, ?, ?)').bind(await sha256(session), c.id, t + SESSION_MS, t).run();
    return json({ ok: true }, 200, { 'set-cookie': cookie(req, session, SESSION_MS / 1000) });
  }

  if (path === '/api/client/logout' && m === 'POST') {
    const t = tokenFrom(req);
    if (t) await env.DB.prepare('DELETE FROM client_sessions WHERE token_hash = ?').bind(await sha256(t)).run();
    return json({ ok: true }, 200, { 'set-cookie': cookie(req, '', 0) });
  }

  if (path === '/api/client/me' && m === 'GET') {
    const c = await currentClient(req, env);
    if (!c) throw new HttpError(401, 'Please sign in.');
    return json({ ok: true, ...(await portalData(env, c)) });
  }
  throw new HttpError(404, 'Not found.');
}

export async function portalData(env, c) {
  const sh = shape(c);
  const answers = (await env.DB.prepare('SELECT month, app, named, rivals FROM client_answers WHERE client_id = ?').bind(c.id).all()).results;
  const months = Object.entries(scoreMonths(answers)).map(([month, v]) => ({ month, label: monthLabel(month), pct: v.pct, named: v.named, answered: v.answered })).sort((a, b) => a.month.localeCompare(b.month));
  const audits = (await env.DB.prepare('SELECT token, score, created_at FROM client_audits WHERE client_id = ? ORDER BY created_at').bind(c.id).all()).results;
  const baseline = audits.find((a) => a.token === c.baseline_token) || audits[0] || null;
  const latest = audits[audits.length - 1] || null;
  const latestRow = latest ? await env.DB.prepare('SELECT token, created_at, result_json FROM audits WHERE token = ?').bind(latest.token).first() : null;
  const g = googleFromAudit(latestRow);
  const [speed] = await speedRows(env, c.id, 1);
  const tasks = await taskRows(env, c.id, { clientOnly: true });
  const reports = (await env.DB.prepare('SELECT month, token FROM client_reports WHERE client_id = ? AND sent_at IS NOT NULL ORDER BY month DESC').bind(c.id).all()).results;
  const pickSpeed = (s) => (s && !s.error ? { performance: s.performance, accessibility: s.accessibility, seo: s.seo, bestPractices: s.bestPractices, lcpMs: s.lcpMs, cls: s.cls } : null);
  return {
    business: c.business, place: [c.niche, [c.city, c.state].filter(Boolean).join(', ')].filter(Boolean).join(' · '), website: c.website,
    ai: { months },
    site: { checks: audits.map((a) => ({ score: a.score, at: a.created_at, token: a.token })), before: baseline ? { score: baseline.score, at: baseline.created_at } : null, now: latest ? { score: latest.score, at: latest.created_at, token: latest.token } : null },
    speed: speed ? { at: speed.createdAt, mobile: pickSpeed(speed.mobile), desktop: pickSpeed(speed.desktop) } : null,
    listings: [
      { name: 'Google listing', status: g?.listing?.status === 'pass' ? 'ok' : g?.listing ? 'wrong' : '', label: g?.listing ? (g.listing.status === 'pass' ? 'Correct' : 'Being fixed') : 'Not checked yet' },
      ...Object.entries(CLIENT_TOOLKIT.listingSites).filter(([k]) => k !== 'google').map(([k, s]) => { const st = sh.listings[k]?.status || ''; return { name: s.name, status: st, label: LISTING_LABEL[st] || 'Not checked yet', at: sh.listings[k]?.checkedAt || null }; }),
    ],
    tasks: { done: tasks.filter((x) => x.doneAt).slice(0, 30).map((x) => ({ title: x.title, at: x.doneAt })), next: tasks.filter((x) => !x.doneAt).map((x) => ({ title: x.title })) },
    reports: reports.map((r) => ({ month: r.month, label: monthLabel(r.month), url: `/cr/${r.token}`, pdf: `/cr/${r.token}.pdf` })),
    contactEmail: BRAND.contactEmail,
  };
}
