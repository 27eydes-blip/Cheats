// Dev tool: paint a sheet of sprites to raw RGBA for eyeballing. Bundled with esbuild and run by node.
import { writeFileSync } from 'node:fs';
import { bee, flower, larva, LOOK_NURSE, LOOK_WASP, LOOK_WASP_SIDE, LOOK_WORKER, LOOK_WORKER_SIDE, LOOK_ZIP, queen, RIVAL_LOOKS, shard, sunflowerHead } from '../src/render/sprites';
import type { Sprite } from '../src/render/displaylist';

const W = 400;
const H = 260;
const buf = new Uint32Array(W * H).fill(0xff3a2a20);
let x = 4;
let y = 4;
let rowH = 0;
function put(s: Sprite): void {
  if (x + s.w > W) {
    x = 4;
    y += rowH + 4;
    rowH = 0;
  }
  for (let j = 0; j < s.h; j++) for (let i = 0; i < s.w; i++) {
    const p = s.data[j * s.w + i]!;
    if (p >>> 24) buf[(y + j) * W + x + i] = p;
  }
  x += s.w + 4;
  rowH = Math.max(rowH, s.h);
}
for (const e of ['smile', 'grin', 'wide', 'joy'] as const) put(bee(LOOK_ZIP, 40, 0, e));
for (let f = 0; f < 4; f++) put(bee(LOOK_ZIP, 40, f, 'smile'));
for (const l of RIVAL_LOOKS) put(bee(l, 30, 1));
for (const s of [24, 16, 10, 7, 5]) put(bee(LOOK_WORKER, s, 1));
put(bee(LOOK_WORKER_SIDE, 26, 1));
put(bee(LOOK_NURSE, 30, 1));
put(bee(LOOK_WASP, 30, 1));
put(bee(LOOK_WASP_SIDE, 30, 1));
put(queen(60, false));
put(sunflowerHead(60));
put(flower(20, '#ff4f8a', '#ffd23a'));
put(flower(14, '#7a5cff', '#ffffff'));
put(larva(30, 0));
put(shard(30, 2, ['#3a0a08', '#7a2a1a', '#c4603a']));
writeFileSync(process.argv[2]!, Buffer.from(buf.buffer));
console.log(W, H);
