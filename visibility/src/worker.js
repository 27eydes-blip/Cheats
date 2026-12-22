// Gleyde Marketing: Cloudflare Worker entry.
//   POST /api/audit     free AI Visibility Check (public, rate limited, SSRF-guarded)
//   POST /api/contact   contact form -> D1 + email to the team
//   GET  /api/slots     open meeting times; POST /api/book books one (D1 + confirmation emails)
//   GET  /api/health    liveness (?deep=1 also checks the database)
//   GET  /r/<token>     shareable report (and /r/<token>.pdf)
//   GET  /sample-report sample report for a made-up business (and /sample-report.pdf)
//   POST /api/leads-sync  monthly automatic-leads upload from GitHub (OIDC sign-in)
//   POST /api/stripe/webhook  Stripe payment events (signed), mark caller commission owed
//   /api/cc/*           Command Center API (login required), UI at /cc/
//   /tax                forwards to the owners' Tax page, /team/#/tax
//   everything else     static site from ./public
// Every response, static or not, leaves with the security headers from http.js.

import { handleStripeWebhook } from './stripe.js';
import { withSecurity, err, json, HttpError, isWriteLimit, WRITE_LIMIT_MESSAGE, sameOrigin, cacheControl } from './http.js';
import { problemAlert } from './discord.js';
import { handleAudit, handleContact, siteUrl } from './public.js';
import { buildReport, reportHtml } from './report.js';
import { reportPdf } from './pdf.js';
import SAMPLE_RESULT from './sample-result.js';
import { handleCc } from './cc/api.js';
import { handleSync, topUp } from './cc/autofill.js';
import { newYearRateOn, REMINDERS } from './config.js';
import { handleSlots, handleBook } from './booking.js';
import { handleManage, sendDueReminders } from './reminders.js';
import { handleClientReport, handleUnsubscribe } from './cc/clients.js';
import { handleClientPortal } from './cc/client-portal.js';
import { turnstileOn } from './turnstile.js';
import { driveBackupIfDue } from './cc/drive-backup.js';
import { countView, cleanTraffic } from './traffic.js';

// gleydemarketing.com is the only address. www forwards to it; the old addresses
// (marketing.gleyde.com, visibility.gleyde.com) are retired and answer 404 if they ever reach us.
const HOME_HOST = 'gleydemarketing.com';
const WWW_HOST = 'www.gleydemarketing.com';
const RETIRED_HOSTS = new Set(['marketing.gleyde.com', 'visibility.gleyde.com']);
// The Command Center (cold callers' login) lives at /team/. Its files stay in public/cc/.
// The old /cc page address is retired (404); only its CSS and JS files are still served from /cc/.
const TEAM = new Set(['/team', '/team/', '/team/index.html']);
// the client login page (public/portal/)
const CLIENT = new Set(['/client', '/client/', '/client/index.html']);
const RETIRED_PATHS = new Set(['/cc', '/cc/', '/cc/index.html']);

function moved(location, req) {
  // 301 for page loads; 308 keeps the method and body for a form or API call
  const status = req.method === 'GET' || req.method === 'HEAD' ? 301 : 308;
  return new Response(null, { status, headers: { location, 'cache-control': 'public, max-age=86400' } });
}
const gone = () => new Response('Not found', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' } });

export async function route(req, env, ctx, deps) {
  const url = new URL(req.url);
  const p = url.pathname;
  if (RETIRED_HOSTS.has(url.hostname)) return gone();
  if (url.hostname === WWW_HOST) return moved(`https://${HOME_HOST}${p}${url.search}`, req);
  // never serve the real site over plain http (does not rely on a Cloudflare dashboard switch)
  if (url.hostname === HOME_HOST && url.protocol === 'http:') return moved(`https://${HOME_HOST}${p}${url.search}`, req);
  if (RETIRED_PATHS.has(p)) return gone();
  if (p === '/team') return moved(`/team/${url.search}`, req);
  // the owners' Tax page is a page of /team (owners only; callers are sent to their Home)
  if (p === '/tax' || p === '/tax/') return moved('/team/#/tax', req);
  if (p.startsWith('/api/')) {
    // machine-to-machine (Bearer token, no cookies), so it sits before the same-origin check
    if (p === '/api/leads-sync') return handleSync(req, env, deps);
    // Stripe signs its calls (checked in handleStripeWebhook), so it also sits before the same-origin check
    if (p === '/api/stripe/webhook' && req.method === 'POST') return handleStripeWebhook(req, env, ctx);
    if (req.method !== 'GET' && req.method !== 'HEAD' && !sameOrigin(req)) return err(403, 'Cross-site request refused.');
    if (p === '/api/health') {
      // ?deep=1 also asks the database a question that reads nothing, so the outside uptime check
      // (.github/workflows/visibility-uptime.yml) can tell "the site answers" from "the site can save and load"
      if (new URL(req.url).searchParams.get('deep') !== '1') return Response.json({ ok: true }, { headers: { 'cache-control': 'no-store' } });
      let db = false;
      try { db = (await env.DB.prepare('SELECT 1 AS one').first('one')) === 1; } catch { db = false; }
      return Response.json({ ok: db, db }, { status: db ? 200 : 503, headers: { 'cache-control': 'no-store' } });
    }
    // does the page load the person check? (null = switched off, src/turnstile.js)
    if (p === '/api/form-check' && req.method === 'GET') return json({ ok: true, siteKey: turnstileOn(env) ? env.TURNSTILE_SITE_KEY : null });
    if (p === '/api/audit' && req.method === 'POST') return handleAudit(req, env, ctx, deps);
    if (p === '/api/contact' && req.method === 'POST') return handleContact(req, env, ctx);
    if (p === '/api/slots' && req.method === 'GET') return handleSlots(req, env);
    if (p === '/api/book' && req.method === 'POST') return handleBook(req, env, ctx);
    if (p.startsWith('/api/cc/')) return handleCc(req, env, ctx, deps);
    if (p.startsWith('/api/client/')) return handleClientPortal(req, env, p, deps);
    return err(404, 'Not found.');
  }
  // short links for emails and texts: /s/<first 8 characters of the report token> and /book
  const short = /^\/s\/([A-Za-z0-9_-]{8})$/.exec(p);
  if (short && (req.method === 'GET' || req.method === 'HEAD')) return handleShortReport(req, env, short[1]);
  if (p === '/book' || p === '/book/') return moved('/#book', req);
  // the public example report: our own site check of gleydemarketing.com (handleSampleReport)
  if (p === '/sample-report/') return moved('/sample-report', req);
  if ((p === '/sample-report' || p === '/sample-report.pdf') && (req.method === 'GET' || req.method === 'HEAD')) return handleSampleReport(req, env, p.endsWith('.pdf'));
  // a client's monthly report (src/cc/clients.js) and the review email unsubscribe page
  const crep = /^\/cr\/([A-Za-z0-9_-]{20,64})(\.pdf)?$/.exec(p);
  if (crep && (req.method === 'GET' || req.method === 'HEAD')) return handleClientReport(req, env, crep[1], Boolean(crep[2]));
  const unsub = /^\/u\/([A-Za-z0-9_-]{16,64})$/.exec(p);
  if (unsub && (req.method === 'GET' || req.method === 'HEAD' || req.method === 'POST')) return handleUnsubscribe(req, env, unsub[1]);
  // the prospect's own page to move or cancel a booked call (link in the confirmation and reminder emails)
  const mng = /^\/m\/([A-Za-z0-9_-]{20,64})$/.exec(p);
  if (mng && (req.method === 'GET' || req.method === 'HEAD' || req.method === 'POST')) return handleManage(req, env, ctx, mng[1]);
  const rep = /^\/r\/([A-Za-z0-9_-]{20,64})(\.pdf)?$/.exec(p);
  if (rep && (req.method === 'GET' || req.method === 'HEAD')) return handleReport(req, env, rep[1], Boolean(rep[2]));
  if (!env.ASSETS) return new Response('Not found', { status: 404 });
  // after the New Year rate ends, every public page is served without it (the plain file, rewritten)
  const rateOver = !newYearRateOn() && typeof HTMLRewriter !== 'undefined';
  const promoOver = p === '/' && rateOver;
  if (p === '/' && !promoOver && acceptsBrotli(req)) {
    const pre = await homeBrotli(req, env, url);
    if (pre) return pre;
  }
  if (TEAM.has(p)) req = new Request(new URL('/cc/', url), req);
  if (CLIENT.has(p)) req = new Request(new URL('/portal/', url), req);
  const res = p.startsWith('/_br/') ? new Response(null, { status: 404 }) : await env.ASSETS.fetch(req);
  if (res.status === 404) {
    const nf = await env.ASSETS.fetch(new Request(new URL('/404', url), req));
    if (rateOver) return endNewYearRate(req, env, url, '/404', 404);
    return new Response(nf.body, { status: 404, headers: nf.headers });
  }
  if (res.status !== 200 && res.status !== 304) return res;
  if (promoOver) return endNewYearRate(req, env, url);
  // the other public pages (about, services, privacy) carry the same data-promo note
  if (rateOver && !TEAM.has(p) && !CLIENT.has(p) && /(^|\/)$|\.html$/.test(p) && !p.startsWith('/cc/') && !p.startsWith('/portal/')) return endNewYearRate(req, env, url, p);
  const out = new Response(res.body, res);
  out.headers.set('cache-control', cacheControl(p));
  return out;
}

// The home page once the New Year rate is over (NEW_YEAR_RATE.endsAt): the offer lines are removed,
// and the full price loses its strike, so new visitors see only the full price. Fetched without the
// browser's validators, so an old copy is never confirmed as current.
export async function endNewYearRate(req, env, url, path = '/', status = 200) {
  const plain = await env.ASSETS.fetch(new Request(new URL(path, url), { method: 'GET' }));
  const headers = new Headers({ 'content-type': 'text/html; charset=utf-8', 'cache-control': cacheControl(path) });
  const rw = new HTMLRewriter()
    .on('[data-promo]', { element: (e) => e.remove() })
    .on('[data-promo-was]', { element: (e) => e.removeAttribute('data-promo-was') })
    // what is offered from then on (paying ahead) shows only now
    .on('[data-after-promo]', { element: (e) => e.removeAttribute('hidden') })
    .transform(new Response(plain.body, { status, headers }));
  return req.method === 'HEAD' ? new Response(null, { status, headers }) : rw;
}

// The home page, pre-compressed by the build at maximum Brotli quality (public/_br/index.html.br).
// Cloudflare's on-the-fly compression is lighter; the smaller file fits a phone's first network
// round trip. Browsers that do not accept br get the plain file through the normal path.
const HOME_BR = '/_br/index.html.br';
function acceptsBrotli(req) {
  return (req.headers.get('accept-encoding') || '').split(',').some((part) => {
    const [name, ...params] = part.trim().toLowerCase().split(';');
    if (name.trim() !== 'br') return false;
    const q = params.map((s) => s.trim()).find((s) => s.startsWith('q='));
    return !q || Number(q.slice(2)) > 0;
  });
}
async function homeBrotli(req, env, url) {
  const res = await env.ASSETS.fetch(new Request(new URL(HOME_BR, url), { method: req.method, headers: req.headers }));
  if (res.status !== 200 && res.status !== 304) return null;
  const headers = new Headers({ 'content-type': 'text/html; charset=utf-8', 'cache-control': cacheControl('/'), vary: 'accept-encoding' });
  const etag = res.headers.get('etag');
  if (etag) headers.set('etag', etag);
  if (res.status === 304) return new Response(null, { status: 304, headers });
  headers.set('content-encoding', 'br');
  return new Response(req.method === 'HEAD' ? null : res.body, { status: 200, headers, encodeBody: 'manual' });
}

// /s/<code> sends the visitor on to the full report. The code is the first 8 characters of the
// token (48 random bits), so it is still not guessable; if two tokens ever share it, neither opens.
async function handleShortReport(req, env, code) {
  const rows = (await env.DB.prepare('SELECT token FROM audits WHERE substr(token, 1, 8) = ? LIMIT 2').bind(code).all()).results || [];
  if (rows.length !== 1) {
    const nf = env.ASSETS ? await env.ASSETS.fetch(new Request(new URL('/404', req.url))) : new Response('Not found');
    return new Response(nf.body, { status: 404, headers: { 'content-type': 'text/html; charset=utf-8' } });
  }
  return new Response(null, { status: 302, headers: { location: `/r/${rows[0].token}`, 'cache-control': 'no-store' } });
}

// Phase 2: /r/<token> (page) and /r/<token>.pdf. The token is 24 random bytes: unguessable,
// so the link can be sent to a prospect before the meeting. Reports are noindex.
async function handleReport(req, env, token, pdf) {
  const row = await env.DB.prepare('SELECT token, result_json FROM audits WHERE token = ?').bind(token).first();
  if (!row) {
    const nf = env.ASSETS ? await env.ASSETS.fetch(new Request(new URL('/404', req.url))) : new Response('Not found');
    return new Response(nf.body, { status: 404, headers: { 'content-type': 'text/html; charset=utf-8' } });
  }
  const model = buildReport(row);
  if (pdf) {
    const name = model.business.replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'report';
    return new Response(reportPdf(model, `${siteUrl(env, req)}/r/${token}`), { headers: { 'content-type': 'application/pdf', 'content-disposition': `inline; filename="AI-Visibility-Report-${name}.pdf"` } });
  }
  return new Response(reportHtml(model, token), { headers: { 'content-type': 'text/html; charset=utf-8' } });
}

// /sample-report is our OWN report: the newest site check an owner ran on gleydemarketing.com for our
// own client record (Owner > Clients). Only checks linked to a client count, so a visitor who runs the
// public free check on our address cannot change what this page shows. If there is none (or the
// database is unreachable), it shows the real check from December 18, 2026 (src/sample-result.js).
const OWN_HOST = 'gleydemarketing.com';
async function ownReportRow(env) {
  try {
    const rows = (await env.DB.prepare(`SELECT a.result_json, c.website FROM client_audits ca JOIN clients c ON c.id = ca.client_id JOIN audits a ON a.token = ca.token
      WHERE c.website LIKE ? ORDER BY ca.created_at DESC LIMIT 5`).bind(`%${OWN_HOST}%`).all()).results || [];
    for (const r of rows) {
      let host = '';
      try { host = new URL(r.website.includes('://') ? r.website : `https://${r.website}`).hostname.replace(/^www\./, ''); } catch { /* skip */ }
      if (host === OWN_HOST && r.result_json) return { result_json: r.result_json };
    }
  } catch { /* no client tables yet: use the saved check */ }
  return { result: SAMPLE_RESULT };
}
async function handleSampleReport(req, env, pdf) {
  const model = { ...buildReport(await ownReportRow(env)), sample: true };
  if (pdf) {
    return new Response(reportPdf(model, `${siteUrl(env, req)}/sample-report`), { headers: { 'content-type': 'application/pdf', 'content-disposition': 'inline; filename="Gleyde-Marketing-own-AI-Visibility-Report.pdf"', 'cache-control': 'public, max-age=600' } });
  }
  return new Response(reportHtml(model, '', { sample: true }), { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'public, max-age=600' } });
}

// A Worker cannot fetch its own domain over the network (Cloudflare answers HTTP 522), so a site check
// of gleydemarketing.com itself (our own test client) is answered by this Worker directly, with the same
// headers a visitor gets. Every other address goes out over the network as usual.
export function selfAwareFetch(env, ctx, base = fetch) {
  const self = (input, init) => {
    let host = '';
    try { host = new URL(typeof input === 'string' || input instanceof URL ? input : input.url).hostname; } catch { /* let fetch report it */ }
    if (host === HOME_HOST || host === WWW_HOST) return worker.fetch(new Request(input, init), env, ctx, { fetch: self });
    return base(input, init);
  };
  return self;
}

// Something broke while answering: post one alert to the owners' Discord channel (src/discord.js limits how
// often), after the answer has gone out.
function tellOwners(env, ctx, kind, info) {
  const posted = problemAlert(env, kind, info);
  if (ctx?.waitUntil) ctx.waitUntil(posted);
}

const worker = {
  // deps: test seam only (the Workers runtime passes three arguments)
  async fetch(req, env, ctx, deps) {
    deps ||= { fetch: selfAwareFetch(env, ctx) };
    const u = new URL(req.url);
    const p = u.pathname;
    let res;
    try {
      res = await route(req, env, ctx, deps);
    } catch (e) {
      if (e instanceof HttpError) {
        res = err(e.status, e.message, e.extra);
        if (e.extra?.retryAfter) res.headers.set('retry-after', String(e.extra.retryAfter));
      } else if (isWriteLimit(e)) {
        console.error(JSON.stringify({ at: p, error: 'D1 daily write limit' }));
        res = err(503, WRITE_LIMIT_MESSAGE);
        tellOwners(env, ctx, 'writes', { where: p });
      } else {
        console.error(JSON.stringify({ at: p, error: String(e && e.stack || e).slice(0, 600) }));
        res = err(500, 'Something went wrong on our side. Please try again.');
        tellOwners(env, ctx, 'error', { where: p, what: String((e && e.message) || e).slice(0, 140) });
      }
    }
    if (p.startsWith('/api/cc/')) res = withBuild(res, env);
    // the owners' visitor numbers (src/traffic.js): counted after the answer, never in its way
    if (req.method === 'GET' && env.DB) { const counted = countView(req, env, res.status); if (ctx?.waitUntil) ctx.waitUntil(counted); }
    const privatePath = p.startsWith('/api/') || p.startsWith('/r/') || p.startsWith('/cr/') || p.startsWith('/u/') || p.startsWith('/m/') || p.startsWith('/s/') || p.startsWith('/cc') || TEAM.has(p) || CLIENT.has(p) || p === '/tax' || p === '/tax/' || p.startsWith('/portal');
    // the sample report stays out of search results, so a made-up business never shows up there
    const sample = p.startsWith('/sample-report');
    return withSecurity(res, { noindex: privatePath || sample, noStore: privatePath, https: u.protocol === 'https:', turnstile: p === '/' && turnstileOn(env) });
  },
  // daily cron (wrangler.jsonc triggers): top up every caller's To call list from their niche's pool, and
  // delete the day-old visitor hashes. No report runs on a timer: reports (weekly numbers, client website
  // checks, client reports) are made by an owner in /team when needed (Tristan, Dec 19 2026).
  // The 10-minute cron sends booked prospects their meeting reminders (src/reminders.js): reminders for a
  // call they booked, not reports. Only the daily cron tops up callers.
  async scheduled(event, env, ctx) {
    if (event?.cron === REMINDERS.cron) {
      ctx.waitUntil(sendDueReminders(env).then((r) => { if (r.sent || r.failed?.length) console.log(JSON.stringify({ at: 'cron/reminders', ...r })); })
        .catch((e) => { console.error(JSON.stringify({ at: 'cron/reminders', error: String(e && e.stack || e).slice(0, 600) })); return problemAlert(env, 'cron', { where: 'meeting reminders', what: String((e && e.message) || e).slice(0, 140) }); }));
      return;
    }
    ctx.waitUntil(topUp(env).then((r) => console.log(JSON.stringify({ at: 'cron/topUp', added: r.added })))
      .catch((e) => { console.error(JSON.stringify({ at: 'cron/topUp', error: String(e && e.stack || e).slice(0, 600) })); return problemAlert(env, 'cron', { where: 'daily lead top-up', what: String((e && e.message) || e).slice(0, 140) }); }));
    // once a week, a copy of the backup in the info@ Google Drive (off until an owner has allowed Drive)
    ctx.waitUntil(driveBackupIfDue(env).then((r) => { if (r) console.log(JSON.stringify({ at: 'cron/driveBackup', rows: r.rows, bytes: r.bytes })); })
      .catch((e) => { console.error(JSON.stringify({ at: 'cron/driveBackup', error: String(e?.message || e).slice(0, 300) })); return problemAlert(env, 'cron', { where: 'weekly backup copy', what: String(e?.message || e).slice(0, 140) }); }));
    // housekeeping for the visitor counts: yesterday's one-day visitor hashes are deleted (src/traffic.js)
    ctx.waitUntil(cleanTraffic(env).catch((e) => console.error(JSON.stringify({ at: 'cron/traffic', error: String(e && e.stack || e).slice(0, 300) }))));
  },
};
export default worker;

// /team answers say which deploy made them, so an open /team tab can tell it is out of date (public/cc/cc.js)
function withBuild(res, env) {
  const id = env.CF_VERSION_METADATA?.id;
  if (!id) return res;
  try { res.headers.set('x-team-build', id); return res; } catch { const r = new Response(res.body, res); r.headers.set('x-team-build', id); return r; }
}
