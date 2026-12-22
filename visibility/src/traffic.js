// Visitor counting for the public pages: first-party, no cookies, no outside script (Dec 21 2026 gaps
// review: there was no way to tell whether anyone visits the site).
//
//   countView(req, env)        the Worker calls this after it has answered a page load. It counts one view
//                              when a person (not a known bot, not someone signed in to /team) opened a
//                              public page. It never delays or breaks the page.
//   trafficSummary(env, days)  what the owners see on Owner > Overview.
//   cleanTraffic(env)          the daily cron: forgets earlier days' visitor hashes and very old counts.
//
// What is kept (the privacy notice says the same): one row per day, page and source with two numbers,
// views and visitors. To count a person once a day, a one-way hash of the day, the connection (IP) and
// the browser type is kept until the next day's cleanup. The IP address itself is never stored, and
// nothing is put in the visitor's browser.

import { sha256, clientIp } from './http.js';
import { MEETINGS, TRAFFIC } from './config.js';
import { dayKey, zonedToUtc } from './cc/calendar.js';

// programs, not people: search and AI crawlers, link previews, uptime checks, scripts
const BOT = /bot\b|bot[\/;-]|crawl|spider|slurp|preview|scan|monitor|uptime|pingdom|lighthouse|pagespeed|headless|phantom|curl|wget|python|httpclient|okhttp|go-http|java\/|node-fetch|undici|axios|scrapy|feedfetcher|facebookexternalhit|whatsapp|embedly|validator|checker|gpt|claude|anthropic|perplexity|bytespider|google-|googleother|yandex|baidu|semrush|ahrefs|petal|mediapartners/i;
export const looksLikeBot = (ua) => { const s = String(ua || ''); return s.length < 20 || BOT.test(s); };

// The page name a view is counted under, or null when the address is not a public page.
// Reports opened from a link (/r/<token>) are counted together, never one by one.
export function pageOf(path) {
  if (path === '/' || path === '/index.html') return '/';
  if (/^\/r\/[A-Za-z0-9_-]{20,64}$/.test(path)) return '/r/';
  if (path === '/sample-report') return path;
  if (/^\/(api|cc|team|portal|client|cr|u|m|s|build|fonts|brand|_br|tax)(\/|$)/.test(path)) return null;
  if (!/^\/[a-z0-9/-]{1,60}\/$/.test(path)) return null; // only folder-style page addresses, like /about/
  return path;
}

// Where the visitor came from: a tag on the link (?utm_source= or ?src=), else the site that linked here.
export function sourceOf(req, url) {
  const tag = String(url.searchParams.get('utm_source') || url.searchParams.get('src') || '').toLowerCase().replace(/[^a-z0-9._-]/g, '').slice(0, 40);
  if (tag) return `tag:${tag}`;
  try {
    const host = new URL(req.headers.get('referer') || '').hostname.toLowerCase().replace(/^www\./, '');
    if (!host) return '(direct)';
    return host === url.hostname.toLowerCase().replace(/^www\./, '') ? '(on the site)' : host.slice(0, 60);
  } catch { return '(direct)'; }
}

const ready = new WeakSet();
// migration 0030, also made here so it works before the migration is applied remotely
export async function ensureTraffic(env) {
  if (ready.has(env.DB)) return;
  const have = new Set((await env.DB.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('site_views', 'site_visitors')").all()).results.map((r) => r.name));
  if (!have.has('site_views')) await env.DB.prepare('CREATE TABLE IF NOT EXISTS site_views (day TEXT NOT NULL, path TEXT NOT NULL, source TEXT NOT NULL, views INTEGER NOT NULL DEFAULT 0, visitors INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (day, path, source))').run();
  if (!have.has('site_visitors')) await env.DB.prepare('CREATE TABLE IF NOT EXISTS site_visitors (day TEXT NOT NULL, hash TEXT NOT NULL, views INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (day, hash))').run();
  ready.add(env.DB);
}

// Should this request be counted? A page load by a person: a GET that was answered with a page, not a
// prefetch, not a bot, and not someone signed in to the Command Center on this browser (owners and
// callers looking at their own site would only inflate the numbers).
export function countable(req, status) {
  if (!TRAFFIC.on || req.method !== 'GET' || (status !== 200 && status !== 304)) return null;
  const url = new URL(req.url);
  const page = pageOf(url.pathname);
  if (!page) return null;
  if (looksLikeBot(req.headers.get('user-agent'))) return null;
  if (/prefetch|prerender/i.test(`${req.headers.get('sec-purpose') || ''} ${req.headers.get('purpose') || ''}`)) return null;
  if (/(?:^|;\s*)(?:__Host-)?gcc=/.test(req.headers.get('cookie') || '')) return null; // the /team sign-in cookie (plain "gcc" on http, in tests)
  return { page, url };
}

// how many views this running copy of the Worker has counted today (see TRAFFIC.maxCountedPerDay)
const tallies = new WeakMap();
function underDailyCap(db, day) {
  let t = tallies.get(db);
  if (!t || t.day !== day) { t = { day, n: 0 }; tallies.set(db, t); }
  t.n += 1;
  return t.n <= TRAFFIC.maxCountedPerDay;
}

export async function countView(req, env, status = 200, now = Date.now()) {
  try {
    if (!env.DB) return false;
    const hit = countable(req, status);
    if (!hit) return false;
    const day = dayKey(now, MEETINGS.timezone);
    if (!underDailyCap(env.DB, day)) return false;
    await ensureTraffic(env);
    const hash = (await sha256(`${day}|${env.IP_HASH_SALT || 'gleyde-visibility'}|${clientIp(req)}|${req.headers.get('user-agent') || ''}`)).slice(0, 24);
    const seen = await env.DB.prepare('INSERT INTO site_visitors (day, hash, views) VALUES (?, ?, 1) ON CONFLICT(day, hash) DO UPDATE SET views = views + 1 RETURNING views').bind(day, hash).first();
    // one connection loading page after page all day is a program, whatever it calls itself
    if (seen && seen.views > TRAFFIC.maxViewsPerVisitorPerDay) return false;
    await env.DB.prepare(`INSERT INTO site_views (day, path, source, views, visitors) VALUES (?, ?, ?, 1, ?)
      ON CONFLICT(day, path, source) DO UPDATE SET views = views + 1, visitors = visitors + excluded.visitors`)
      .bind(day, hit.page, sourceOf(req, hit.url), seen && seen.views === 1 ? 1 : 0).run();
    return true;
  } catch (e) {
    // counting must never break a page; say so in the log and carry on
    console.log(JSON.stringify({ at: 'traffic/count', error: String((e && e.message) || e).slice(0, 200) }));
    return false;
  }
}

const dayBack = (now, n) => dayKey(now - n * 86400e3, MEETINGS.timezone);
const startOfDay = (key) => { const [y, m, d] = key.split('-').map(Number); return zonedToUtc(y, m, d, 0, MEETINGS.timezone); };

// The owners' view: the last `days` days (today included), with what happened next on the site.
export async function trafficSummary(env, days = 30, now = Date.now()) {
  await ensureTraffic(env);
  const n = Math.min(Math.max(Number(days) || 30, 1), 90);
  const from = dayBack(now, n - 1), week = dayBack(now, 6);
  const all = (sql, ...a) => env.DB.prepare(sql).bind(...a).all().then((r) => r.results);
  const [byDay, pages, sources] = await Promise.all([
    all('SELECT day, SUM(views) AS views, SUM(visitors) AS visitors FROM site_views WHERE day >= ? GROUP BY day ORDER BY day', from),
    all('SELECT path, SUM(views) AS views FROM site_views WHERE day >= ? GROUP BY path ORDER BY views DESC, path LIMIT 8', from),
    all("SELECT source, SUM(visitors) AS visitors, SUM(views) AS views FROM site_views WHERE day >= ? AND source <> '(on the site)' GROUP BY source ORDER BY views DESC, visitors DESC, source LIMIT 8", from),
  ]);
  const sum = (rows, k) => rows.reduce((s, r) => s + (r[k] || 0), 0);
  const last7 = byDay.filter((r) => r.day >= week);
  // what visitors did next, from the tables that already record it
  const since = startOfDay(from);
  const count = async (sql) => { try { return (await env.DB.prepare(sql).bind(since).first('n')) || 0; } catch { return null; } };
  const next = {
    checks: await count("SELECT COUNT(*) n FROM audits WHERE source = 'public' AND created_at >= ?"),
    leftDetails: await count('SELECT COUNT(*) n FROM leads WHERE consent_at IS NOT NULL AND consent_at >= ?'),
    bookings: await count('SELECT COUNT(*) n FROM meetings WHERE booked_by = 0 AND created_at >= ?'),
    messages: await count('SELECT COUNT(*) n FROM contact_messages WHERE created_at >= ?'),
  };
  const first = (await env.DB.prepare('SELECT MIN(day) AS d FROM site_views').first('d')) || null;
  return {
    days: n, from, since: first,
    total: { views: sum(byDay, 'views'), visitors: sum(byDay, 'visitors') },
    week: { views: sum(last7, 'views'), visitors: sum(last7, 'visitors') },
    byDay, pages, sources, next,
  };
}

// daily cron: the visitor hashes are only needed on the day they were made
export async function cleanTraffic(env, now = Date.now()) {
  await ensureTraffic(env);
  const today = dayKey(now, MEETINGS.timezone);
  const a = await env.DB.prepare('DELETE FROM site_visitors WHERE day < ?').bind(today).run();
  const b = await env.DB.prepare('DELETE FROM site_views WHERE day < ?').bind(dayBack(now, TRAFFIC.keepDays)).run();
  return { visitors: a.meta?.changes || 0, days: b.meta?.changes || 0 };
}
