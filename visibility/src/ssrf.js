// SSRF guard for the audit fetcher. Every URL the tool fetches (the visitor's site, robots.txt,
// sitemap, inner pages, every redirect hop) passes through here:
//   1. only http/https, default ports, no credentials in the URL, no single-label or internal names
//   2. IP literals (any notation the URL parser accepts: decimal, hex, octal, IPv6, IPv4-mapped)
//      must be public
//   3. the hostname is resolved over DNS-over-HTTPS and EVERY A/AAAA answer must be public
//   4. redirects are followed by hand (max LIMITS.maxRedirects) and each hop is checked again
//   5. a timeout and a byte cap on every response body
// Residual risk: DNS can change between our lookup and the runtime's (rebinding). On Cloudflare
// Workers, outbound fetch cannot reach private networks anyway, so this is a second line of defence.

import { LIMITS } from './config.js';

export const UA = 'Mozilla/5.0 (compatible; GleydeAIVisibilityCheck/1.0; +https://visibility.gleyde.com/llms.txt)';

export class BlockedUrlError extends Error {
  constructor(message) { super(message); this.name = 'BlockedUrlError'; }
}

const BLOCKED_SUFFIXES = ['.localhost', '.local', '.internal', '.intranet', '.lan', '.home', '.corp', '.private', '.home.arpa', '.test', '.invalid', '.example', '.onion'];
const BLOCKED_NAMES = new Set(['localhost', 'metadata.google.internal', 'metadata', 'instance-data']);

// "example.com" or "https://example.com/x" -> URL, or throws BlockedUrlError with a plain reason
export function normalizeUrl(input) {
  if (typeof input !== 'string') throw new BlockedUrlError('Enter a website address.');
  let s = input.trim();
  if (!s) throw new BlockedUrlError('Enter a website address.');
  if (s.length > 2048) throw new BlockedUrlError('That address is too long.');
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) s = 'https://' + s.replace(/^\/+/, '');
  let u;
  try { u = new URL(s); } catch { throw new BlockedUrlError('That does not look like a website address.'); }
  checkUrl(u);
  u.hash = '';
  return u;
}

// throws BlockedUrlError when the URL itself (before DNS) is not allowed
export function checkUrl(u) {
  if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new BlockedUrlError('Only http and https websites can be checked.');
  if (u.username || u.password) throw new BlockedUrlError('Website addresses with a username or password are not allowed.');
  const host = u.hostname.toLowerCase().replace(/\.$/, '');
  if (!host) throw new BlockedUrlError('That address has no host name.');
  const ip = ipLiteral(host);
  if (ip) {
    if (!isPublicIp(ip)) throw new BlockedUrlError('That address points to a private or reserved network.');
    checkPort(u);
    return;
  }
  if (BLOCKED_NAMES.has(host) || BLOCKED_SUFFIXES.some((s) => host.endsWith(s))) throw new BlockedUrlError('That address points to a private or local network.');
  if (!host.includes('.')) throw new BlockedUrlError('Enter a full public domain, like example.com.');
  if (!/^[a-z0-9.-]+$/.test(host) || host.split('.').some((l) => !l || l.length > 63 || l.startsWith('-') || l.endsWith('-'))) {
    throw new BlockedUrlError('That host name is not valid.');
  }
  checkPort(u);
}

function checkPort(u) {
  if (u.port && u.port !== '80' && u.port !== '443') throw new BlockedUrlError('Only websites on the standard ports (80 and 443) can be checked.');
}

// host string from URL.hostname -> { v: 4|6, parts } or null when it is a name
export function ipLiteral(host) {
  if (host.startsWith('[') && host.endsWith(']')) {
    const p = parseIPv6(host.slice(1, -1));
    return p ? { v: 6, parts: p } : { v: 6, parts: null };
  }
  const v4 = parseIPv4(host);
  return v4 ? { v: 4, parts: v4 } : null;
}

// dotted quad only (the WHATWG URL parser already turns 0x7f.1, 2130706433, 0177.0.0.1 into this)
export function parseIPv4(s) {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(s);
  if (!m) return null;
  const p = m.slice(1).map(Number);
  return p.every((n) => n >= 0 && n <= 255) ? p : null;
}

// -> 8 numbers (16-bit groups) or null
export function parseIPv6(s) {
  if (!s || s.length > 45 || s.includes('%')) return null;
  const lastColon = s.lastIndexOf(':');
  if (lastColon < 0) return null;
  if (s.slice(lastColon + 1).includes('.')) { // embedded IPv4 -> two hex groups
    const v4 = parseIPv4(s.slice(lastColon + 1));
    if (!v4) return null;
    s = s.slice(0, lastColon + 1) + ((v4[0] << 8) | v4[1]).toString(16) + ':' + ((v4[2] << 8) | v4[3]).toString(16);
  }
  const halves = s.split('::');
  if (halves.length > 2) return null;
  const grp = (x) => (x ? x.split(':') : []);
  const head = grp(halves[0]), back = halves.length === 2 ? grp(halves[1]) : [];
  if (halves.length === 1 && head.length !== 8) return null;
  if (halves.length === 2 && head.length + back.length > 7) return null;
  const fill = halves.length === 2 ? Array(8 - head.length - back.length).fill('0') : [];
  const all = [...head, ...fill, ...back];
  if (all.some((g) => !/^[0-9a-f]{1,4}$/i.test(g))) return null;
  return all.map((g) => parseInt(g, 16));
}

const inV4 = (p, a, b, c, d, bits) => {
  const ip = ((p[0] << 24) | (p[1] << 16) | (p[2] << 8) | p[3]) >>> 0;
  const net = ((a << 24) | (b << 16) | (c << 8) | d) >>> 0;
  const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0;
  return (ip & mask) === (net & mask);
};

const V4_BLOCKED = [
  [0, 0, 0, 0, 8], [10, 0, 0, 0, 8], [100, 64, 0, 0, 10], [127, 0, 0, 0, 8], [169, 254, 0, 0, 16],
  [172, 16, 0, 0, 12], [192, 0, 0, 0, 24], [192, 0, 2, 0, 24], [192, 88, 99, 0, 24], [192, 168, 0, 0, 16],
  [198, 18, 0, 0, 15], [198, 51, 100, 0, 24], [203, 0, 113, 0, 24], [224, 0, 0, 0, 4], [240, 0, 0, 0, 4],
];

export function isPublicIPv4(p) {
  return !V4_BLOCKED.some(([a, b, c, d, bits]) => inV4(p, a, b, c, d, bits));
}

export function isPublicIPv6(g) {
  if (!g || g.length !== 8) return false;
  if (g.every((x) => x === 0)) return false; // ::
  if (g.slice(0, 7).every((x) => x === 0) && g[7] === 1) return false; // ::1
  const v4tail = [g[6] >> 8, g[6] & 255, g[7] >> 8, g[7] & 255];
  if (g.slice(0, 5).every((x) => x === 0) && g[5] === 0xffff) return isPublicIPv4(v4tail); // ::ffff:a.b.c.d
  if (g.slice(0, 6).every((x) => x === 0)) return false; // ::a.b.c.d (deprecated compatible)
  if (g[0] === 0x64 && g[1] === 0xff9b) return isPublicIPv4(v4tail); // NAT64
  if (g[0] === 0x2002) return isPublicIPv4([g[1] >> 8, g[1] & 255, g[2] >> 8, g[2] & 255]); // 6to4
  if ((g[0] & 0xfe00) === 0xfc00) return false; // fc00::/7 unique local
  if ((g[0] & 0xffc0) === 0xfe80) return false; // fe80::/10 link local
  if ((g[0] & 0xffc0) === 0xfec0) return false; // fec0::/10 site local
  if ((g[0] & 0xff00) === 0xff00) return false; // multicast
  if (g[0] === 0x2001 && g[1] === 0x0db8) return false; // documentation
  if (g[0] === 0x0100 && g[1] === 0 && g[2] === 0 && g[3] === 0) return false; // discard
  if (g[0] === 0x2001 && g[1] < 0x0200) return false; // 2001::/23 IETF special (Teredo etc.)
  return true;
}

export function isPublicIp(ip) {
  if (!ip || !ip.parts) return false;
  return ip.v === 4 ? isPublicIPv4(ip.parts) : isPublicIPv6(ip.parts);
}

// string IP from a DNS answer -> public?
export function isPublicAddress(s) {
  const v4 = parseIPv4(s);
  if (v4) return isPublicIPv4(v4);
  const v6 = parseIPv6(s);
  return v6 ? isPublicIPv6(v6) : false;
}

// DNS-over-HTTPS (JSON API). Returns every A and AAAA answer.
export async function resolveDoh(host, fetchImpl = fetch) {
  const out = [];
  for (const type of ['A', 'AAAA']) {
    const r = await fetchImpl(`https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(host)}&type=${type}`, {
      headers: { accept: 'application/dns-json' },
      signal: AbortSignal.timeout(4000),
    });
    if (!r.ok) throw new Error('DNS lookup failed');
    const j = await r.json();
    for (const a of j.Answer || []) if (a.type === 1 || a.type === 28) out.push(String(a.data));
  }
  return out;
}

// Fetch with every guard. deps: { fetch, resolve(host) -> [ips] }. Returns
// { url, status, headers, body, ms, bytes, truncated, hops } or throws (BlockedUrlError for policy).
export async function safeFetch(input, { fetch: fetchImpl = fetch, resolve = (h) => resolveDoh(h, fetchImpl), cache = new Map() } = {}, opts = {}) {
  const timeoutMs = opts.timeoutMs || LIMITS.fetchTimeoutMs;
  const maxBytes = opts.maxBytes || LIMITS.maxBodyBytes;
  let url = input instanceof URL ? new URL(input.href) : normalizeUrl(input);
  const hops = [];
  const t0 = Date.now();
  for (let i = 0; i <= LIMITS.maxRedirects; i++) {
    checkUrl(url);
    await checkDns(url.hostname, resolve, cache);
    const res = await fetchImpl(url.href, {
      method: 'GET',
      redirect: 'manual',
      headers: {
        'user-agent': opts.userAgent || UA,
        accept: opts.accept || 'text/html,application/xhtml+xml,application/xml;q=0.9,text/plain;q=0.8,*/*;q=0.5',
      },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
      hops.push({ url: url.href, status: res.status });
      try { await res.body?.cancel(); } catch { /* ignore */ }
      let next;
      try { next = new URL(res.headers.get('location'), url); } catch { throw new BlockedUrlError('The site redirected to an invalid address.'); }
      url = next;
      continue;
    }
    const { text, bytes, truncated } = await readCapped(res, maxBytes);
    return { url: url.href, status: res.status, headers: res.headers, body: text, ms: Date.now() - t0, bytes, truncated, hops };
  }
  throw new BlockedUrlError('The site redirected too many times.');
}

async function checkDns(hostname, resolve, cache) {
  const host = hostname.toLowerCase();
  if (ipLiteral(host)) return; // literal already checked by checkUrl
  if (!cache.has(host)) cache.set(host, Promise.resolve().then(() => resolve(host)));
  let ips;
  try { ips = await cache.get(host); } catch { throw new BlockedUrlError('We could not look up that domain name.'); }
  if (!ips || !ips.length) throw new BlockedUrlError('That domain name does not resolve to a website.');
  if (!ips.every(isPublicAddress)) throw new BlockedUrlError('That domain points to a private or reserved network address.');
}

async function readCapped(res, maxBytes) {
  if (!res.body) return { text: '', bytes: 0, truncated: false };
  const reader = res.body.getReader();
  const chunks = [];
  let bytes = 0, truncated = false;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    bytes += value.byteLength;
    if (bytes > maxBytes) {
      chunks.push(value.slice(0, value.byteLength - (bytes - maxBytes)));
      truncated = true;
      try { await reader.cancel(); } catch { /* ignore */ }
      break;
    }
    chunks.push(value);
  }
  const all = new Uint8Array(Math.min(bytes, maxBytes));
  let o = 0;
  for (const c of chunks) { all.set(c, o); o += c.byteLength; }
  return { text: new TextDecoder('utf-8', { fatal: false }).decode(all), bytes: Math.min(bytes, maxBytes), truncated };
}
