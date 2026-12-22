// The QR code maker behind the 2-step sign-in setup screen (public/cc/qr.js). Every code is read back by
// an independent decoder (jsQR, a test-only package), so a code that looks right but does not scan fails here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import jsQR from 'jsqr';
import { qrMatrix, qrCapacity, QR_MAX_VERSION } from '../public/cc/qr.js';

// the picture a camera would see: black modules on white, with the white border
function pixels(m, scale = 4, border = 4) {
  const side = (m.length + border * 2) * scale, px = new Uint8ClampedArray(side * side * 4).fill(255);
  m.forEach((row, y) => row.forEach((dark, x) => {
    if (!dark) return;
    for (let dy = 0; dy < scale; dy++) for (let dx = 0; dx < scale; dx++) {
      const i = (((y + border) * scale + dy) * side + (x + border) * scale + dx) * 4;
      px[i] = px[i + 1] = px[i + 2] = 0;
    }
  }));
  return { px, side };
}
const read = (m) => { const { px, side } = pixels(m); return jsQR(px, side, side)?.data ?? null; };
const versionOf = (m) => (m.length - 17) / 4;
// text of an exact length that looks like what the setup screen encodes
const sample = (n) => ('otpauth://totp/Gleyde%20Marketing:owner%40example.com?secret=JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP&issuer=Gleyde%20Marketing&x=' + 'abcdefghijklmnopqrstuvwxyz0123456789'.repeat(12)).slice(0, n);

test('QR: a sign-in key link scans back exactly', () => {
  const uri = 'otpauth://totp/Gleyde%20Marketing:owner%40example.com?secret=JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP&issuer=Gleyde%20Marketing';
  const m = qrMatrix(uri);
  assert.equal(m.length, m[0].length, 'square');
  assert.equal(read(m), uri);
  assert.ok(versionOf(m) <= 8, 'a normal key link stays a small, easy to scan code');
});

test('QR: every version from 1 to 15 scans back, at its largest and its smallest text', () => {
  for (let v = 1; v <= QR_MAX_VERSION; v++) {
    const most = qrCapacity(v), least = v === 1 ? 1 : qrCapacity(v - 1) + 1;
    for (const n of [least, most]) {
      const text = sample(n), m = qrMatrix(text);
      assert.equal(versionOf(m), v, `${n} characters use version ${v}`);
      assert.equal(read(m), text, `version ${v}, ${n} characters`);
    }
  }
  // what the standard says fits at level M (byte mode)
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(qrCapacity), [14, 26, 42, 62, 84, 106, 122, 152, 180, 213]);
});

test('QR: each of the eight masks scans back, and the chosen one is among them', () => {
  for (const text of [sample(20), sample(130), sample(300)]) {
    const auto = JSON.stringify(qrMatrix(text));
    const forced = [];
    for (let mask = 0; mask < 8; mask++) {
      const m = qrMatrix(text, { mask });
      assert.equal(read(m), text, `mask ${mask}, ${text.length} characters`);
      forced.push(JSON.stringify(m));
    }
    assert.ok(forced.includes(auto));
    assert.equal(new Set(forced).size, 8, 'the eight masks really differ');
  }
});

test('QR: other characters, and text that is too long', () => {
  const odd = 'Zoë & Søn, 100% "quoted" <tags> ünïcödé ✓';
  assert.equal(read(qrMatrix(odd)), odd);
  assert.throws(() => qrMatrix('x'.repeat(qrCapacity(QR_MAX_VERSION) + 1)), /too long/);
  assert.equal(read(qrMatrix('x'.repeat(qrCapacity(QR_MAX_VERSION)))), 'x'.repeat(qrCapacity(QR_MAX_VERSION)));
});
