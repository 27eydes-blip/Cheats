// Test server: the real Worker (src/worker.js) on Node, with the node:sqlite D1 shim, files from
// ./public and the fixture "internet" from test/fixtures.js (so audits run without real network).
// Used by the browser tests and Lighthouse. Not used in production.
//   node tests/server.mjs [port]
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { join, extname, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import worker from '../src/worker.js';
import { makeD1, acceptTerms } from '../test/d1shim.js';
import { fakeInternet, GOOD_HOST, BAD_HOST } from '../test/fixtures.js';
import { hashPassword } from '../src/cc/auth.js';
import { assignByNiche } from '../src/cc/api.js';
import { LIMITS } from '../src/config.js';

// the browser tests run many public free checks from one address (127.0.0.1); the real visitor
// limit (LIMITS.auditsPerIpPerDay) is covered by the unit tests in test/worker.test.js
LIMITS.auditsPerIpPerDay = 1000;
// the same for signing in: every browser in the tests is one address, and they sign in more often than
// LIMITS.loginPerIpPer15Min allows one person (the real limit is covered in test/security.test.js)
LIMITS.loginPerIpPer15Min = 200;

export const SEED_PASSWORD = 'test-password-123';

// two admins with full-week availability, two callers, a few leads
export async function seed(env) {
  const h = await hashPassword(SEED_PASSWORD);
  const users = [['sam@gleyde.test', 'Sam Eyde III', 'admin', 'sam'], ['tristan@gleyde.test', 'Tristan Kerr', 'admin', 'tristan'], ['alex@gleyde.test', 'Alex Rivera', 'caller', null], ['bo@gleyde.test', 'Bo Chen', 'caller', null]];
  for (const [e, n, r, k] of users) await env.DB.prepare('INSERT INTO users (email, name, role, pass_hash, salt, payout_key, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)').bind(e, n, r, h.hash, h.salt, k, Date.now()).run();
  // the seeded callers have already agreed to the caller terms (the browser test signs a new caller up through the form)
  await acceptTerms(env);
  for (const uid of [1, 2]) for (let d = 0; d < 7; d++) await env.DB.prepare('INSERT INTO availability (user_id, weekday, start_min, end_min) VALUES (?, ?, 0, 1440)').bind(uid, d).run();
  const t = Date.now();
  const leads = [['Acme Plumbing', 'Dana Reyes', '9185550142', `https://${GOOD_HOST}`, 'Tulsa', 'OK', 'Plumber'], ['Bad Plumb', 'Rick Hall', '9185550100', `https://${BAD_HOST}`, 'Tulsa', 'OK', 'Plumber'],
    ['Sunrise Dental', 'Lee Park', '2125550123', 'https://sunrise-dental.example', 'New York', 'NY', 'Dentist'], ['Coastline Roofing', 'Sam Ortiz', '3055550110', 'https://coastline-roofing.example', 'Miami', 'FL', 'Roofer'],
    ['Northside Plumbing', 'Jo Banks', '9185550163', 'https://northside-plumbing.example', 'Tulsa', 'OK', 'Plumber'],
    ['Riverbend Pipe Co', 'Ana Cruz', '9185550177', 'https://riverbend-pipe.example', 'Broken Arrow', 'OK', 'Plumber'],
    ['Southside Drains', 'Ty Moore', '9185550188', 'https://southside-drains.example', 'Owasso', 'OK', 'Plumber']];
  for (const [b, o, ph, w, c, st, ind] of leads) await env.DB.prepare(`INSERT INTO leads (created_at, updated_at, source, business, owner, phone, phone_norm, website, city, state, timezone, industry, status) VALUES (?, ?, 'import', ?, ?, ?, ?, ?, ?, ?, ?, ?, 'New')`)
    .bind(t, t, b, o, ph, ph, w || null, c, st, { OK: 'America/Chicago', NY: 'America/New_York', FL: 'America/New_York' }[st], ind).run();
  // each caller owns one niche: Alex has the plumbers, Bo the dentists, roofers have no owner yet
  for (const [uid, niche] of [[3, 'Plumber'], [4, 'Dentist']]) await env.DB.prepare('INSERT INTO caller_niches (user_id, niche) VALUES (?, ?)').bind(uid, niche).run();
  await assignByNiche(env);
}

const root = join(dirname(fileURLToPath(import.meta.url)), '..', 'public');
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8', '.xml': 'application/xml', '.json': 'application/json', '.webp': 'image/webp' };

const ASSETS = {
  async fetch(req) {
    let p = decodeURIComponent(new URL(req.url).pathname);
    if (p.includes('..')) return new Response('bad', { status: 400 });
    // like Cloudflare's html_handling "auto-trailing-slash": a direct .html address redirects, with no body
    if (p.endsWith('.html')) return new Response(null, { status: 307, headers: { location: p.replace(/(index)?\.html$/, '') } });
    if (p.endsWith('/')) p += 'index.html';
    for (const cand of [p, p + '.html', p + '/index.html']) {
      try {
        const body = await readFile(join(root, cand));
        return new Response(body, { headers: { 'content-type': TYPES[extname(cand)] || 'application/octet-stream', 'cache-control': cand.includes('/fonts/') ? 'public, max-age=31536000, immutable' : 'public, max-age=0, must-revalidate' } });
      } catch { /* next */ }
    }
    return new Response('Not found', { status: 404 });
  },
};

// outside(url, init): answers a request to an outside service (Stripe, Google) before the fixture websites do
export async function start(port = 8790, extraEnv = {}, outside = null) {
  const env = { DB: makeD1(), ASSETS, SITE_URL: `http://127.0.0.1:${port}`, ...extraEnv };
  const net = fakeInternet();
  if (outside) { const sites = net.fetch; net.fetch = async (u, init) => (await outside(u, init)) || sites(u, init); }
  const ctx = { waitUntil: (p) => p.catch(() => {}) };
  const server = createServer(async (nreq, nres) => {
    const chunks = [];
    for await (const c of nreq) chunks.push(c);
    const headers = new Headers();
    for (const [k, v] of Object.entries(nreq.headers)) if (typeof v === 'string') headers.set(k, v);
    headers.set('cf-connecting-ip', nreq.socket.remoteAddress || '127.0.0.1');
    const req = new Request(`http://127.0.0.1:${port}${nreq.url}`, { method: nreq.method, headers, body: ['GET', 'HEAD'].includes(nreq.method) ? undefined : Buffer.concat(chunks) });
    // same wrapper as production, with the fake internet passed to the audit
    const res = await worker.fetch(req, env, ctx, net);
    nres.writeHead(res.status, Object.fromEntries(res.headers));
    nres.end(Buffer.from(await res.arrayBuffer()));
  });
  await new Promise((r) => server.listen(port, '127.0.0.1', r));
  return { server, env, url: `http://127.0.0.1:${port}` };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const s = await start(Number(process.argv[2]) || 8790);
  if (process.argv.includes('--seed')) { await seed(s.env); console.log('seeded: sam@gleyde.test / alex@gleyde.test, password', SEED_PASSWORD); }
  console.log('test server on', s.url);
}
