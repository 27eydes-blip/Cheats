// More free client toolkit features (owners only, /api/cc/clients/<id>/...), added Dec 19 2026:
// - listings check: read a Bing, Apple, Facebook or Yelp listing (or its pasted text) and compare it
// - speed and mobile check: Google PageSpeed for phones and computers (free, PAGESPEED_API_KEY)
// - tasks: what we did and what is next, shown on the monthly report and the client login
// - content helpers: FAQ text and schema code for the client's site
// - Gemini answers through Google's free tier (GEMINI_API_KEY; off without it)
// - the monthly automatic re-check (daily cron) that emails the owners when something breaks
// Honesty rules apply: anything we could not check says so, with the reason.

import { json, readJson, HttpError, str, escapeHtml as e } from '../http.js';
import { CLIENT_TOOLKIT, MEETINGS, BRAND } from '../config.js';
import { safeFetch, BlockedUrlError } from '../ssrf.js';
import { runAudit } from '../audit/index.js';
import { saveAudit } from '../public.js';
import { sendEmail } from '../email.js';
import { ownerAlert, clean } from '../discord.js';
import { mentions, monthOf } from './clients.js';
import { readListing, compareListing, onSite } from './listing-check.js';
import { defaultFaqs, cleanFaqs, schemaBlocks, faqHtml, faqText } from './content.js';

const T = CLIENT_TOOLKIT;
const int = (v) => Number.parseInt(v, 10);
const parse = (s, d) => { try { return JSON.parse(s); } catch { return d; } };

export const EXTRA_TABLES = [
  'CREATE TABLE IF NOT EXISTS client_speed (id INTEGER PRIMARY KEY AUTOINCREMENT, client_id INTEGER NOT NULL, url TEXT NOT NULL, mobile TEXT NOT NULL, desktop TEXT NOT NULL, auto INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL)',
  'CREATE INDEX IF NOT EXISTS client_speed_client ON client_speed (client_id, created_at)',
  'CREATE TABLE IF NOT EXISTS client_tasks (id INTEGER PRIMARY KEY AUTOINCREMENT, client_id INTEGER NOT NULL, title TEXT NOT NULL, detail TEXT, done_at INTEGER, show_client INTEGER NOT NULL DEFAULT 1, created_by INTEGER, created_at INTEGER NOT NULL)',
  'CREATE INDEX IF NOT EXISTS client_tasks_client ON client_tasks (client_id)',
  'CREATE TABLE IF NOT EXISTS client_extras (client_id INTEGER PRIMARY KEY, faqs TEXT, portal_on INTEGER NOT NULL DEFAULT 1, updated_at INTEGER NOT NULL)',
  "CREATE TABLE IF NOT EXISTS client_rechecks (id INTEGER PRIMARY KEY AUTOINCREMENT, client_id INTEGER NOT NULL, ok INTEGER NOT NULL, score INTEGER, problems TEXT NOT NULL DEFAULT '[]', created_at INTEGER NOT NULL)",
  'CREATE INDEX IF NOT EXISTS client_rechecks_client ON client_rechecks (client_id, created_at)',
  'CREATE TABLE IF NOT EXISTS client_gemini_usage (day TEXT PRIMARY KEY, n INTEGER NOT NULL)',
  'CREATE TABLE IF NOT EXISTS client_login_links (token_hash TEXT PRIMARY KEY, client_id INTEGER NOT NULL, expires INTEGER NOT NULL, created_at INTEGER NOT NULL)',
  'CREATE TABLE IF NOT EXISTS client_sessions (token_hash TEXT PRIMARY KEY, client_id INTEGER NOT NULL, expires INTEGER NOT NULL, created_at INTEGER NOT NULL)',
];
export const EXTRA_CLIENT_TABLES = ['client_speed', 'client_tasks', 'client_extras', 'client_rechecks', 'client_login_links', 'client_sessions'];

export const dayOf = (t = Date.now()) => new Intl.DateTimeFormat('en-CA', { timeZone: MEETINGS.timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(t));

// ---------- speed and mobile (Google PageSpeed) ----------
const CATS = ['performance', 'accessibility', 'best-practices', 'seo'];
export async function pagespeedRun(url, key, strategy, fetchImpl = fetch) {
  try {
    const q = `url=${encodeURIComponent(url)}&strategy=${strategy}&${CATS.map((c) => `category=${c}`).join('&')}&key=${encodeURIComponent(key)}`;
    const r = await fetchImpl(`https://www.googleapis.com/pagespeedonline/v5/runPagespeed?${q}`, { signal: AbortSignal.timeout(T.speedTimeoutMs) });
    if (!r.ok) return { error: r.status === 429 ? 'Google\u2019s free PageSpeed limit was reached; try again later' : `Google PageSpeed answered HTTP ${r.status}` };
    const j = await r.json();
    const lh = j.lighthouseResult;
    if (!lh?.categories?.performance) return { error: 'Google PageSpeed returned no score' };
    const sc = (k) => (typeof lh.categories[k]?.score === 'number' ? Math.round(lh.categories[k].score * 100) : null);
    const num = (k) => (typeof lh.audits?.[k]?.numericValue === 'number' ? lh.audits[k].numericValue : null);
    const fixes = Object.values(lh.audits || {})
      .filter((a) => a?.details?.type === 'opportunity' && typeof a.score === 'number' && a.score < 0.9 && (a.details.overallSavingsMs || 0) >= 100)
      .sort((a, b) => (b.details.overallSavingsMs || 0) - (a.details.overallSavingsMs || 0)).slice(0, 5)
      .map((a) => ({ title: String(a.title || '').slice(0, 150), savingsMs: Math.round(a.details.overallSavingsMs) }));
    return {
      performance: sc('performance'), accessibility: sc('accessibility'), bestPractices: sc('best-practices'), seo: sc('seo'),
      lcpMs: num('largest-contentful-paint'), cls: num('cumulative-layout-shift'), tbtMs: num('total-blocking-time'), fcpMs: num('first-contentful-paint'),
      viewport: typeof lh.audits?.viewport?.score === 'number' ? lh.audits.viewport.score === 1 : null,
      // real visitors' speed from Chrome users (only for busy sites)
      field: j.loadingExperience?.overall_category || null,
      fixes,
    };
  } catch (err) {
    return { error: err.name === 'TimeoutError' ? `Google PageSpeed did not answer within ${Math.round(T.speedTimeoutMs / 1000)} seconds` : 'Google PageSpeed could not be reached' };
  }
}
export async function runSpeed(env, c, { auto = false, fetch: fx = fetch } = {}) {
  if (!env.PAGESPEED_API_KEY) return { error: 'Google PageSpeed is not set up on the server (PAGESPEED_API_KEY).' };
  const [mobile, desktop] = await Promise.all([pagespeedRun(c.website, env.PAGESPEED_API_KEY, 'mobile', fx), pagespeedRun(c.website, env.PAGESPEED_API_KEY, 'desktop', fx)]);
  if (mobile.error && desktop.error) return { error: mobile.error };
  const t = Date.now();
  await env.DB.prepare('INSERT INTO client_speed (client_id, url, mobile, desktop, auto, created_at) VALUES (?, ?, ?, ?, ?, ?)').bind(c.id, c.website, JSON.stringify(mobile), JSON.stringify(desktop), auto ? 1 : 0, t).run();
  return { mobile, desktop, createdAt: t };
}
export async function speedRows(env, clientId, limit = 12, before = null) {
  const rows = (await env.DB.prepare(`SELECT id, url, mobile, desktop, auto, created_at FROM client_speed WHERE client_id = ?${before ? ' AND created_at < ?' : ''} ORDER BY created_at DESC LIMIT ?`)
    .bind(...(before ? [clientId, before, limit] : [clientId, limit])).all()).results;
  return rows.map((r) => ({ id: r.id, url: r.url, auto: Boolean(r.auto), createdAt: r.created_at, mobile: parse(r.mobile, {}), desktop: parse(r.desktop, {}) }));
}

// ---------- tasks ----------
export async function taskRows(env, clientId, { clientOnly = false } = {}) {
  return (await env.DB.prepare(`SELECT id, title, detail, done_at, show_client, created_at FROM client_tasks WHERE client_id = ?${clientOnly ? ' AND show_client = 1' : ''} ORDER BY (done_at IS NOT NULL), done_at DESC, id`).bind(clientId).all()).results
    .map((t) => ({ id: t.id, title: t.title, detail: t.detail, doneAt: t.done_at, showClient: Boolean(t.show_client), createdAt: t.created_at }));
}

// ---------- extras row ----------
async function extrasRow(env, clientId) {
  return (await env.DB.prepare('SELECT faqs, portal_on FROM client_extras WHERE client_id = ?').bind(clientId).first()) || { faqs: null, portal_on: 1 };
}
async function saveExtras(env, clientId, patch) {
  const cur = await extrasRow(env, clientId);
  const next = { faqs: patch.faqs !== undefined ? patch.faqs : cur.faqs, portal_on: patch.portal_on !== undefined ? patch.portal_on : cur.portal_on };
  await env.DB.prepare('INSERT INTO client_extras (client_id, faqs, portal_on, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT (client_id) DO UPDATE SET faqs = excluded.faqs, portal_on = excluded.portal_on, updated_at = excluded.updated_at')
    .bind(clientId, next.faqs, next.portal_on, Date.now()).run();
}
export async function portalOn(env, clientId) { return Boolean((await extrasRow(env, clientId)).portal_on); }

// ---------- Gemini (free tier) ----------
export const geminiConfigured = (env) => Boolean(env.GEMINI_API_KEY);
async function geminiUsedToday(env, t) { return (await env.DB.prepare('SELECT n FROM client_gemini_usage WHERE day = ?').bind(dayOf(t)).first('n')) || 0; }
export async function askGemini(env, question, fetchImpl = fetch) {
  try {
    const r = await fetchImpl(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(T.gemini.model)}:generateContent`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': env.GEMINI_API_KEY },
      body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: question }] }], tools: [{ google_search: {} }] }),
      signal: AbortSignal.timeout(T.gemini.timeoutMs),
    });
    if (r.status === 429) return { error: 'Google\u2019s free Gemini limit is used up for now. Try again later or tomorrow.', limit: true };
    if (!r.ok) {
      // Google's own reason (e.g. "API has not been used in project ..."), so owners know what to fix
      const why = await r.json().then((j) => String(j?.error?.message || '').replace(/AIza[\w-]{20,}/g, '[key]').slice(0, 300)).catch(() => '');
      return { error: `Gemini answered HTTP ${r.status}.${why ? ` Google says: ${why}` : ''}` };
    }
    const j = await r.json();
    const text = (j.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('').trim();
    if (!text) return { error: 'Gemini gave no answer to that question.' };
    return { text };
  } catch (err) {
    return { error: err.name === 'TimeoutError' ? 'Gemini did not answer in time.' : 'Gemini could not be reached.' };
  }
}

// ---------- what the client page adds (GET /clients/<id>) ----------
export async function extrasDetail(env, c, sh) {
  const ex = await extrasRow(env, c.id);
  const faqs = cleanFaqs(parse(ex.faqs, null)) || defaultFaqs(sh);
  const rechecks = (await env.DB.prepare('SELECT ok, score, problems, created_at FROM client_rechecks WHERE client_id = ? ORDER BY created_at DESC LIMIT 6').bind(c.id).all()).results
    .map((r) => ({ ok: Boolean(r.ok), score: r.score, problems: parse(r.problems, []), createdAt: r.created_at }));
  const lastLogin = await env.DB.prepare('SELECT MAX(created_at) AS t FROM client_sessions WHERE client_id = ?').bind(c.id).first('t');
  return {
    speed: await speedRows(env, c.id, 12), speedConfigured: Boolean(env.PAGESPEED_API_KEY),
    tasks: await taskRows(env, c.id), starterTasks: T.starterTasks,
    content: { faqs, saved: Boolean(ex.faqs), schema: schemaBlocks(sh, faqs), faqHtml: faqHtml(faqs), faqText: faqText(faqs) },
    rechecks, recheck: T.recheck,
    gemini: { configured: geminiConfigured(env), usedToday: await geminiUsedToday(env, Date.now()), perDay: T.gemini.perDay },
    portal: { on: Boolean(ex.portal_on), lastSignIn: lastLogin || null, path: '/client', linkMinutes: T.portal.linkMinutes },
    listingHosts: T.listingHosts,
  };
}

// ---------- the routes ----------
// returns a Response, or null when the path is not one of these
export async function handleClientExtras(req, env, me, c, sub, deps = {}, log = async () => {}, shape) {
  const m = req.method, t = Date.now();
  const fx = deps.fetch || fetch;

  // listings check: read one directory listing (its link, or its pasted text) and compare it
  const lc = /^\/listings\/(\w+)\/check$/.exec(sub);
  if (lc && m === 'POST') {
    const k = lc[1];
    if (!T.listingHosts[k]) throw new HttpError(400, 'Unknown directory.');
    const b = await readJson(req, 131_072);
    const name = T.listingSites[k].name;
    const pasted = str(b.text, 60_000);
    let url = str(b.url, 500);
    if (url && !/^https?:\/\//i.test(url)) url = `https://${url}`;
    if (url) {
      try { url = new URL(url).toString(); } catch { throw new HttpError(400, 'Listing link: paste the whole link.'); }
      if (!onSite(url, T.listingHosts[k])) throw new HttpError(400, `That link is not on ${name}. Paste the link to their ${name} listing.`);
    }
    if (!url && !pasted) throw new HttpError(400, `Paste the link to their ${name} listing.`);
    let got = null, readFrom = 'text', fetchProblem = null;
    if (pasted) got = readListing({ text: pasted });
    else {
      try {
        const res = await safeFetch(url, { fetch: fx, resolve: deps.resolve }, { maxBytes: 2_000_000 });
        if (res.status >= 400) fetchProblem = `${name} answered with an error (HTTP ${res.status}); it often blocks automatic readers`;
        else {
          got = readListing({ html: res.body });
          readFrom = 'link';
          // a login wall or an empty app shell: nothing to compare
          if (!got.structured && got.phones.length === 0 && !got.hours && got.text.length < 400) { fetchProblem = `${name} did not show the listing details to our reader (it may need a login)`; got = null; }
        }
      } catch (err) {
        fetchProblem = err instanceof BlockedUrlError ? err.message : `We could not open that ${name} page`;
      }
    }
    if (!got) return json({ ok: false, needText: true, error: `${fetchProblem}. Open the listing, select all of its text (Ctrl+A or Cmd+A), copy it, paste it into "Listing text" and press Check again.` }, 422);
    const result = compareListing(shape(c), got);
    const listings = parse(c.listings, {});
    const status = result.status === 'ok' ? 'ok' : result.status === 'wrong' ? 'wrong' : (listings[k]?.status || '');
    const wrongNotes = Object.entries(result.fields).filter(([, f]) => f.status === 'mismatch').map(([, f]) => f.note);
    listings[k] = { ...(listings[k] || {}), status, url: url || listings[k]?.url || null,
      note: result.status === 'ok' ? null : wrongNotes.join(' ') || listings[k]?.note || null,
      checkedAt: t, by: me.name, auto: { fields: result.fields, result: result.status, from: readFrom, at: t } };
    await env.DB.prepare('UPDATE clients SET listings = ?, updated_at = ? WHERE id = ?').bind(JSON.stringify(listings), t, c.id).run();
    await log('client_listing_check', c.business, `${name}: ${result.status}`);
    return json({ ok: true, result: result.status, fields: result.fields, from: readFrom, listing: listings[k] });
  }

  // speed and mobile check
  if (sub === '/speed' && m === 'POST') {
    if (!c.website) throw new HttpError(400, 'Add the client\u2019s website first.');
    const r = await runSpeed(env, c, { fetch: fx });
    if (r.error) return json({ ok: false, error: r.error }, 422);
    await log('client_speed_check', c.business, `phone ${r.mobile.performance ?? 'n/a'}, computer ${r.desktop.performance ?? 'n/a'}`);
    return json({ ok: true, ...r });
  }

  // tasks
  if (sub === '/tasks' && m === 'POST') {
    const b = await readJson(req);
    const titles = b.starter ? T.starterTasks : [str(b.title, 200)];
    if (!titles[0]) throw new HttpError(400, 'Write the task.');
    const have = (await env.DB.prepare('SELECT title FROM client_tasks WHERE client_id = ?').bind(c.id).all()).results.map((x) => x.title.toLowerCase());
    const add = b.starter ? titles.filter((x) => !have.includes(x.toLowerCase())) : titles;
    if (have.length + add.length > T.maxTasks) throw new HttpError(400, `Up to ${T.maxTasks} tasks per client. Delete some old ones first.`);
    if (add.length) await env.DB.batch(add.map((title) => env.DB.prepare('INSERT INTO client_tasks (client_id, title, detail, show_client, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?)')
      .bind(c.id, title, b.starter ? null : str(b.detail, 1000) || null, b.showClient === false ? 0 : 1, me.id, t)));
    return json({ ok: true, added: add.length, tasks: await taskRows(env, c.id) }, 201);
  }
  const tm = /^\/tasks\/(\d+)$/.exec(sub);
  if (tm && (m === 'PATCH' || m === 'DELETE')) {
    const task = await env.DB.prepare('SELECT * FROM client_tasks WHERE id = ? AND client_id = ?').bind(int(tm[1]), c.id).first();
    if (!task) throw new HttpError(404, 'Task not found.');
    if (m === 'DELETE') {
      await env.DB.prepare('DELETE FROM client_tasks WHERE id = ?').bind(task.id).run();
      return json({ ok: true, tasks: await taskRows(env, c.id) });
    }
    const b = await readJson(req);
    const title = b.title !== undefined ? str(b.title, 200) : task.title;
    if (!title) throw new HttpError(400, 'Write the task.');
    const detail = b.detail !== undefined ? str(b.detail, 1000) || null : task.detail;
    const doneAt = b.done === undefined ? task.done_at : b.done ? task.done_at || t : null;
    const show = b.showClient === undefined ? task.show_client : b.showClient ? 1 : 0;
    await env.DB.prepare('UPDATE client_tasks SET title = ?, detail = ?, done_at = ?, show_client = ? WHERE id = ?').bind(title, detail, doneAt, show, task.id).run();
    if (b.done === true && !task.done_at) await log('client_task_done', c.business, title);
    return json({ ok: true, tasks: await taskRows(env, c.id) });
  }

  // content helpers: save the FAQ drafts (an empty list goes back to the starting drafts)
  if (sub === '/content' && m === 'PUT') {
    const b = await readJson(req, 65_536);
    const faqs = cleanFaqs(b.faqs);
    if (!faqs) throw new HttpError(400, 'Send the questions and answers.');
    await saveExtras(env, c.id, { faqs: faqs.length ? JSON.stringify(faqs) : null });
    const sh = shape(await env.DB.prepare('SELECT * FROM clients WHERE id = ?').bind(c.id).first());
    const list = faqs.length ? faqs : defaultFaqs(sh);
    return json({ ok: true, content: { faqs: list, saved: faqs.length > 0, schema: schemaBlocks(sh, list), faqHtml: faqHtml(list), faqText: faqText(list) } });
  }

  // Gemini: ask one question through the free tier and save it like a pasted answer
  if (sub === '/gemini' && m === 'POST') {
    if (!geminiConfigured(env)) throw new HttpError(503, 'Gemini is not set up on the server (GEMINI_API_KEY), so paste its answers by hand.');
    const b = await readJson(req);
    const month = monthOf(t);
    const questions = parse(c.questions, []);
    const qi = int(b.qi);
    if (!(qi >= 0 && qi < questions.length)) throw new HttpError(400, 'Pick a question.');
    // count first, so two tabs at once can never go over the daily cap
    const used = await env.DB.prepare('INSERT INTO client_gemini_usage (day, n) VALUES (?, 1) ON CONFLICT (day) DO UPDATE SET n = n + 1 RETURNING n').bind(dayOf(t)).first('n');
    if (used > T.gemini.perDay) throw new HttpError(429, `Today\u2019s ${T.gemini.perDay} free Gemini questions are used up. Try again tomorrow, or paste answers by hand.`);
    const r = await askGemini(env, questions[qi], fx);
    if (r.error) return json({ ok: false, error: r.error, limit: Boolean(r.limit) }, r.limit ? 429 : 502);
    const named = mentions(r.text, c.business, c.website);
    const rivals = parse(c.competitors, []).filter((name) => mentions(r.text, name));
    await env.DB.prepare(`INSERT INTO client_answers (client_id, month, app, qi, question, answer, named, rivals, user_id, created_at) VALUES (?, ?, 'gemini', ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (client_id, month, app, qi) DO UPDATE SET question = excluded.question, answer = excluded.answer, named = excluded.named, rivals = excluded.rivals, user_id = excluded.user_id, created_at = excluded.created_at`)
      .bind(c.id, month, qi, questions[qi], r.text, named ? 1 : 0, JSON.stringify(rivals), me.id, t).run();
    return json({ ok: true, month, qi, answer: r.text, named, rivals, usedToday: used, perDay: T.gemini.perDay });
  }

  // client login: turn it on or off
  if (sub === '/portal' && m === 'PATCH') {
    const b = await readJson(req);
    await saveExtras(env, c.id, { portal_on: b.on ? 1 : 0 });
    if (!b.on) await env.DB.prepare('DELETE FROM client_sessions WHERE client_id = ?').bind(c.id).run();
    await log('client_portal', c.business, b.on ? 'login on' : 'login off');
    return json({ ok: true, on: Boolean(b.on) });
  }

  return null;
}

// ---------- the monthly re-check (daily cron) ----------
function findingMap(resultJson) {
  const r = parse(resultJson, null);
  return new Map((r?.findings || []).map((f) => [f.id, f]));
}
export function compareChecks(prev, next, { scoreDrop = T.recheck.scoreDropAlert } = {}) {
  const problems = [];
  if (prev && typeof prev.score === 'number' && typeof next.score === 'number' && prev.score - next.score >= scoreDrop) {
    problems.push(`Website score fell from ${prev.score} to ${next.score}.`);
  }
  if (prev) {
    const before = findingMap(prev.result_json);
    for (const f of next.findings || []) {
      const old = before.get(f.id);
      if (f.status === 'fail' && old && (old.status === 'pass' || old.status === 'warn')) problems.push(`Now failing: ${f.title}. ${f.found || ''}`.trim());
    }
  }
  return problems;
}
export async function recheckClients(env, now = Date.now(), deps = {}) {
  const fx = deps.fetch || fetch;
  const cutoff = now - T.recheck.everyDays * 86400e3;
  const due = (await env.DB.prepare(`SELECT c.*, MAX(COALESCE((SELECT MAX(created_at) FROM client_audits a WHERE a.client_id = c.id), 0),
        COALESCE((SELECT MAX(created_at) FROM client_rechecks r WHERE r.client_id = c.id), 0)) AS last
      FROM clients c WHERE c.active = 1 AND c.website IS NOT NULL AND c.city IS NOT NULL ORDER BY last LIMIT 50`).all()).results
    .filter((c) => c.last < cutoff).slice(0, T.recheck.perDay);
  const out = [];
  for (const c of due) {
    const problems = [];
    let score = null;
    const prev = await env.DB.prepare('SELECT au.token, au.score, au.result_json FROM client_audits ca JOIN audits au ON au.token = ca.token WHERE ca.client_id = ? ORDER BY ca.created_at DESC LIMIT 1').bind(c.id).first();
    let result;
    try { result = await runAudit({ name: c.business, city: c.city, state: c.state || '', industry: c.niche || 'local business', url: c.website }, { env, ...deps }); } catch (err) { result = { ok: false, error: String(err?.message || err).slice(0, 200) }; }
    if (!result.ok) problems.push(`The website could not be checked: ${result.error || Object.values(result.errors || {})[0] || 'no answer'}. It may be down.`);
    else {
      score = result.score;
      const token = await saveAudit(env, result, { source: 'client-auto', runBy: null });
      await env.DB.prepare('INSERT OR IGNORE INTO client_audits (client_id, token, score, created_at) VALUES (?, ?, ?, ?)').bind(c.id, token, result.score, now).run();
      if (!c.baseline_token) await env.DB.prepare('UPDATE clients SET baseline_token = ? WHERE id = ?').bind(token, c.id).run();
      problems.push(...compareChecks(prev, result));
    }
    if (env.PAGESPEED_API_KEY && result.ok) {
      const [old] = await speedRows(env, c.id, 1);
      const sp = await runSpeed(env, c, { auto: true, fetch: fx });
      const a = old?.mobile?.performance, b2 = sp.mobile?.performance;
      if (typeof a === 'number' && typeof b2 === 'number' && a - b2 >= T.recheck.speedDropAlert) problems.push(`Phone speed score fell from ${a} to ${b2}.`);
    }
    await env.DB.prepare('INSERT INTO client_rechecks (client_id, ok, score, problems, created_at) VALUES (?, ?, ?, ?, ?)').bind(c.id, problems.length ? 0 : 1, score, JSON.stringify(problems), now).run();
    if (problems.length) await alertOwners(env, c, problems, fx);
    out.push({ id: c.id, ok: !problems.length, problems: problems.length });
  }
  return { checked: out.length, clients: out };
}
async function alertOwners(env, c, problems, fx) {
  const link = `${(env.SITE_URL || BRAND.siteUrl).replace(/\/$/, '')}/team#/clients/${c.id}/website`;
  const text = [`The monthly website re-check found ${problems.length === 1 ? 'a problem' : `${problems.length} problems`} on ${c.business} (${c.website}):`, '',
    ...problems.map((p) => `- ${p}`), '', `Open the client: ${link}`, '', `${BRAND.division} client toolkit`].join('\n');
  const html = `<p>The monthly website re-check found ${problems.length === 1 ? 'a problem' : `${problems.length} problems`} on <b>${e(c.business)}</b> (${e(c.website)}):</p><ul>${problems.map((p) => `<li>${e(p)}</li>`).join('')}</ul><p><a href="${e(link)}">Open the client</a></p>`;
  await sendEmail(env, { to: BRAND.contactEmail, subject: `Website problem: ${c.business}`, text, html }, fx).catch(() => null);
  await ownerAlert(env, [`🔧 Website re-check: ${problems.length} problem${problems.length === 1 ? '' : 's'} on **${clean(c.business)}**`, ...problems.slice(0, 3).map((p) => `- ${clean(p)}`), link], fx).catch(() => null);
}
