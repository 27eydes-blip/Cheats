// Test server: the real Worker (src/worker.js) on Node, with the node:sqlite D1 shim, files from
// ./public and the fixture "internet" from test/fixtures.js (so audits run without real network).
// Used by the browser tests and Lighthouse. Not used in production.
//   node tests/server.mjs [port]
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { join, extname, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import worker from '../src/worker.js';
import { makeD1 } from '../test/d1shim.js';
import { fakeInternet } from '../test/fixtures.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', 'public');
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8', '.xml': 'application/xml', '.json': 'application/json' };

const ASSETS = {
  async fetch(req) {
    let p = decodeURIComponent(new URL(req.url).pathname);
    if (p.includes('..')) return new Response('bad', { status: 400 });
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

export async function start(port = 8790, extraEnv = {}) {
  const env = { DB: makeD1(), ASSETS, SITE_URL: `http://127.0.0.1:${port}`, ...extraEnv };
  const net = fakeInternet();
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
  console.log('test server on', s.url);
}
