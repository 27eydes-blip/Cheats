// Generates the PWA icons (pixel-art planet) as PNGs with no dependencies.
import { writeFileSync, mkdirSync } from "node:fs";
import { deflateSync } from "node:zlib";

const CRC_TABLE = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (buf) => {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function png(w, h, rgba) {
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 4 + 1)] = 0;
    rgba.copy(raw, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0)),
  ]);
}

// 32×32 source art, scaled up with nearest neighbour.
function art(maskable) {
  const N = 32;
  const px = new Uint8Array(N * N * 4);
  const set = (x, y, [r, g, b]) => { const o = (y * N + x) * 4; px[o] = r; px[o + 1] = g; px[o + 2] = b; px[o + 3] = 255; };
  const hash = (x, y) => { let h = (x * 374761393 + y * 668265263) ^ 0x5bd1e995; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    set(x, y, [11, 13, 34]);
    if (hash(x, y) > 0.96) set(x, y, [200, 190, 255]);
  }
  const cx = 15.5, cy = 15.5, R = maskable ? 10 : 12.5;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const dx = x - cx, dy = y - cy, d = Math.hypot(dx, dy);
    if (d > R) continue;
    const light = (-dx - dy) / (R * 1.4) + 0.4;
    const n = Math.sin(x * 0.9 + 1) + Math.cos(y * 0.7 + x * 0.3) + Math.sin((x + y) * 0.45);
    let c = n > 0.6 ? (n > 1.6 ? [130, 122, 110] : [84, 170, 60]) : n > 0.35 ? [230, 210, 150] : [52, 110, 200];
    if (y < 7 && n > -0.5) c = [235, 242, 250];
    const k = light > 0.6 ? 1.15 : light > 0.1 ? 1 : light > -0.3 ? 0.7 : 0.45;
    c = c.map((v) => Math.min(255, v * k));
    if (d > R - 1 && light > 0) c = [240, 200, 144];
    set(x, y, c);
  }
  // A falling star (the "fall" in Aeonfall).
  const trail = [[25, 4, [255, 243, 168]], [24, 5, [242, 201, 76]], [23, 6, [232, 121, 46]], [22, 7, [200, 58, 58]]];
  if (!maskable) for (const [x, y, c] of trail) set(x, y, c);
  return px;
}

function scale(src, n, factor) {
  const out = Buffer.alloc(n * factor * n * factor * 4);
  for (let y = 0; y < n * factor; y++) for (let x = 0; x < n * factor; x++) {
    const s = (((y / factor) | 0) * n + ((x / factor) | 0)) * 4;
    const d = (y * n * factor + x) * 4;
    out[d] = src[s]; out[d + 1] = src[s + 1]; out[d + 2] = src[s + 2]; out[d + 3] = src[s + 3];
  }
  return out;
}

mkdirSync("public/icons", { recursive: true });
const normal = art(false);
const mask = art(true);
for (const [name, size, src] of [["icon-192", 192, normal], ["icon-512", 512, normal], ["apple-touch-icon", 192, normal], ["icon-maskable-512", 512, mask]]) {
  const f = size / 32;
  writeFileSync(`public/icons/${name}.png`, png(size, size, scale(src, 32, f)));
}
console.log("icons written");
