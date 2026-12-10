// Gleyde AI Visibility: Cloudflare Worker entry.
//   POST /api/audit     free AI Visibility Check (public, rate limited, SSRF-guarded)
//   POST /api/contact   contact form -> D1 + email to the team
//   GET  /api/health    liveness
//   everything else     static site from ./public
// Every response, static or not, leaves with the security headers from http.js.

import { withSecurity, err, HttpError, sameOrigin } from './http.js';
import { handleAudit, handleContact } from './public.js';

export async function route(req, env, ctx, deps) {
  const url = new URL(req.url);
  const p = url.pathname;
  if (p.startsWith('/api/')) {
    if (req.method !== 'GET' && req.method !== 'HEAD' && !sameOrigin(req)) return err(403, 'Cross-site request refused.');
    if (p === '/api/health') return Response.json({ ok: true }, { headers: { 'cache-control': 'no-store' } });
    if (p === '/api/audit' && req.method === 'POST') return handleAudit(req, env, ctx, deps);
    if (p === '/api/contact' && req.method === 'POST') return handleContact(req, env, ctx);
    return err(404, 'Not found.');
  }
  if (!env.ASSETS) return new Response('Not found', { status: 404 });
  const res = await env.ASSETS.fetch(req);
  if (res.status === 404) {
    const nf = await env.ASSETS.fetch(new Request(new URL('/404.html', url), req));
    return new Response(nf.body, { status: 404, headers: nf.headers });
  }
  return res;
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
