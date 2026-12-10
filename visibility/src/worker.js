// Gleyde AI Visibility: Cloudflare Worker entry.
//   POST /api/audit     free AI Visibility Check (public, rate limited, SSRF-guarded)
//   POST /api/contact   contact form -> D1 + email to the team
//   GET  /api/health    liveness
//   GET  /r/<token>     shareable report (and /r/<token>.pdf)
//   /api/cc/*           Command Center API (login required), UI at /cc/
//   everything else     static site from ./public
// Every response, static or not, leaves with the security headers from http.js.

import { withSecurity, err, HttpError, sameOrigin, cacheControl } from './http.js';
import { handleAudit, handleContact, siteUrl } from './public.js';
import { buildReport, reportHtml } from './report.js';
import { reportPdf } from './pdf.js';
import { handleCc } from './cc/api.js';

export async function route(req, env, ctx, deps) {
  const url = new URL(req.url);
  const p = url.pathname;
  if (p.startsWith('/api/')) {
    if (req.method !== 'GET' && req.method !== 'HEAD' && !sameOrigin(req)) return err(403, 'Cross-site request refused.');
    if (p === '/api/health') return Response.json({ ok: true }, { headers: { 'cache-control': 'no-store' } });
    if (p === '/api/audit' && req.method === 'POST') return handleAudit(req, env, ctx, deps);
    if (p === '/api/contact' && req.method === 'POST') return handleContact(req, env, ctx);
    if (p.startsWith('/api/cc/')) return handleCc(req, env, ctx, deps);
    return err(404, 'Not found.');
  }
  const rep = /^\/r\/([A-Za-z0-9_-]{20,64})(\.pdf)?$/.exec(p);
  if (rep && (req.method === 'GET' || req.method === 'HEAD')) return handleReport(req, env, rep[1], Boolean(rep[2]));
  if (!env.ASSETS) return new Response('Not found', { status: 404 });
  const res = await env.ASSETS.fetch(req);
  if (res.status === 404) {
    const nf = await env.ASSETS.fetch(new Request(new URL('/404', url), req));
    return new Response(nf.body, { status: 404, headers: nf.headers });
  }
  if (res.status !== 200 && res.status !== 304) return res;
  const out = new Response(res.body, res);
  out.headers.set('cache-control', cacheControl(p));
  return out;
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

export default {
  // deps: test seam only (the Workers runtime passes three arguments)
  async fetch(req, env, ctx, deps) {
    const u = new URL(req.url);
    const p = u.pathname;
    let res;
    try {
      res = await route(req, env, ctx, deps);
    } catch (e) {
      if (e instanceof HttpError) {
        res = err(e.status, e.message, e.extra);
        if (e.extra?.retryAfter) res.headers.set('retry-after', String(e.extra.retryAfter));
      } else {
        console.error(JSON.stringify({ at: p, error: String(e && e.stack || e).slice(0, 600) }));
        res = err(500, 'Something went wrong on our side. Please try again.');
      }
    }
    const privatePath = p.startsWith('/api/') || p.startsWith('/r/') || p.startsWith('/cc');
    return withSecurity(res, { noindex: privatePath, noStore: privatePath, https: u.protocol === 'https:' });
  },
};
