import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeUrl, isPublicAddress, parseIPv6, safeFetch, BlockedUrlError } from '../src/ssrf.js';

const blocked = (u) => assert.throws(() => normalizeUrl(u), BlockedUrlError, u);

test('normalizeUrl adds https and keeps public sites', () => {
  assert.equal(normalizeUrl('example.com').href, 'https://example.com/');
  assert.equal(normalizeUrl('  http://Example.com/path#x ').href, 'http://example.com/path');
  assert.equal(normalizeUrl('https://example.com:443/').href, 'https://example.com/');
});

test('blocks localhost, internal names and odd schemes', () => {
  for (const u of ['localhost', 'http://localhost:8080', 'http://foo.localhost', 'http://router.local', 'http://db.internal', 'http://intranet',
    'file:///etc/passwd', 'ftp://example.com', 'gopher://example.com', 'javascript:alert(1)', 'data:text/html,hi',
    'http://user:pass@example.com', 'https://example.com:8443/', 'http://metadata.google.internal/', 'http://printer.home.arpa', '']) blocked(u);
});

test('blocks private and reserved IPv4 in every notation the URL parser accepts', () => {
  for (const u of ['http://127.0.0.1', 'http://127.1', 'http://2130706433', 'http://0x7f000001', 'http://0177.0.0.1', 'http://0x7f.1',
    'http://10.0.0.5', 'http://172.16.3.4', 'http://172.31.255.255', 'http://192.168.1.1', 'http://169.254.169.254', 'http://0.0.0.0',
    'http://100.64.0.1', 'http://198.18.0.1', 'http://224.0.0.1', 'http://255.255.255.255', 'http://192.0.2.10']) blocked(u);
});

test('blocks private IPv6 literals, including IPv4-mapped forms', () => {
  for (const u of ['http://[::1]', 'http://[::]', 'http://[fd00::1]', 'http://[fe80::1]', 'http://[::ffff:127.0.0.1]', 'http://[::ffff:7f00:1]',
    'http://[::ffff:10.0.0.1]', 'http://[64:ff9b::a9fe:a9fe]', 'http://[2002:c0a8:0101::1]', 'http://[ff02::1]', 'http://[2001:db8::1]']) blocked(u);
});

test('allows public IP literals', () => {
  assert.equal(normalizeUrl('http://93.184.215.14').hostname, '93.184.215.14');
  assert.equal(normalizeUrl('http://[2606:4700::6810:84e5]').hostname, '[2606:4700::6810:84e5]');
  assert.ok(isPublicAddress('8.8.8.8'));
  assert.ok(isPublicAddress('2606:4700:4700::1111'));
  assert.ok(!isPublicAddress('172.20.0.1'));
  assert.ok(!isPublicAddress('::ffff:192.168.0.1'));
  assert.ok(!isPublicAddress('not-an-ip'));
});

test('parseIPv6 expands forms', () => {
  assert.deepEqual(parseIPv6('::1'), [0, 0, 0, 0, 0, 0, 0, 1]);
  assert.deepEqual(parseIPv6('::ffff:1.2.3.4'), [0, 0, 0, 0, 0, 0xffff, 0x102, 0x304]);
  assert.deepEqual(parseIPv6('2001:db8::'), [0x2001, 0xdb8, 0, 0, 0, 0, 0, 0]);
  assert.equal(parseIPv6('1::2::3'), null);
  assert.equal(parseIPv6('12345::'), null);
});

// a fake internet for safeFetch
function fakeNet(routes, dns) {
  const calls = [];
  return {
    calls,
    resolve: async (h) => { if (!(h in dns)) throw new Error('NXDOMAIN'); return dns[h]; },
    fetch: async (url, init) => {
      calls.push({ url, init });
      const r = routes[url];
      if (!r) return new Response('not found', { status: 404 });
      return typeof r === 'function' ? r(init) : new Response(r.body ?? '', { status: r.status ?? 200, headers: r.headers ?? { 'content-type': 'text/html' } });
    },
  };
}

test('safeFetch rejects a domain that resolves to a private address (DNS check)', async () => {
  const net = fakeNet({ 'https://evil.example.org/': { body: 'secret' } }, { 'evil.example.org': ['10.0.0.7'] });
  await assert.rejects(safeFetch('https://evil.example.org/', net), BlockedUrlError);
  assert.equal(net.calls.length, 0, 'never fetched');
});

test('safeFetch rejects when ANY DNS answer is private (mixed records)', async () => {
  const net = fakeNet({}, { 'mixed.example.org': ['93.184.215.14', '127.0.0.1'] });
  await assert.rejects(safeFetch('https://mixed.example.org/', net), /private/);
});

test('safeFetch re-checks every redirect hop', async () => {
  const net = fakeNet({
    'https://shop.example.org/': { status: 302, headers: { location: 'http://169.254.169.254/latest/meta-data/' } },
  }, { 'shop.example.org': ['93.184.215.14'] });
  await assert.rejects(safeFetch('https://shop.example.org/', net), BlockedUrlError);
  assert.equal(net.calls.length, 1);
});

test('safeFetch blocks a redirect to a name that resolves privately', async () => {
  const net = fakeNet({
    'https://a.example.org/': { status: 301, headers: { location: 'https://b.example.org/' } },
  }, { 'a.example.org': ['93.184.215.14'], 'b.example.org': ['192.168.0.10'] });
  await assert.rejects(safeFetch('https://a.example.org/', net), /private/);
});

test('safeFetch follows safe redirects, caps them, and caps body size', async () => {
  const net = fakeNet({
    'http://ok.example.org/': { status: 301, headers: { location: 'https://ok.example.org/' } },
    'https://ok.example.org/': { body: 'x'.repeat(5000) },
  }, { 'ok.example.org': ['93.184.215.14'] });
  const r = await safeFetch('http://ok.example.org/', net, { maxBytes: 1000 });
  assert.equal(r.url, 'https://ok.example.org/');
  assert.equal(r.body.length, 1000);
  assert.ok(r.truncated);
  assert.equal(r.hops.length, 1);
  for (const c of net.calls) assert.equal(c.init.redirect, 'manual');

  const loop = fakeNet({ 'https://loop.example.org/': { status: 302, headers: { location: '/' } } }, { 'loop.example.org': ['93.184.215.14'] });
  await assert.rejects(safeFetch('https://loop.example.org/', loop), /too many/);
});

test('safeFetch reports unresolvable names plainly', async () => {
  const net = fakeNet({}, {});
  await assert.rejects(safeFetch('https://nope.example.org/', net), /could not look up/);
});
