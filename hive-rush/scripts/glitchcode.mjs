// Decode a #debug glitch code:  node scripts/glitchcode.mjs 'HR4....'
// (mirrors decodeGlitchCode in src/core/trace.ts)
export function decodeGlitchCode(code) {
  const [tag, h, f] = code.trim().split('.');
  if (tag !== 'HR4' || !h || f === undefined) throw new Error('not a Hive Rush glitch code');
  const un = (s) => Uint8Array.from(Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/'), 'base64'));
  const head = JSON.parse(Buffer.from(un(h)).toString('utf8'));
  const b = un(f);
  const frames = [];
  for (let j = 0; j + 3 < b.length; j += 4) frames.push({ raw: b[j] / 4, cpu: b[j + 1] / 4, ticks: b[j + 2] & 15, q: (b[j + 2] >> 4) & 3, flags: b[j + 3] });
  return { head, frames };
}

if (process.argv[1]?.endsWith('glitchcode.mjs') && process.argv[2]) {
  const { head, frames } = decodeGlitchCode(process.argv[2]);
  const raw = frames.map((f) => f.raw).sort((a, b) => a - b);
  const cpu = frames.map((f) => f.cpu).sort((a, b) => a - b);
  const p = (a, q) => a[Math.min(a.length - 1, Math.floor(q * a.length))];
  console.log(head);
  console.log(`frames ${frames.length}  interval p50 ${p(raw, 0.5)} p95 ${p(raw, 0.95)} max ${raw.at(-1)} ms  cpu p50 ${p(cpu, 0.5)} p95 ${p(cpu, 0.95)} max ${cpu.at(-1)} ms`);
  const med = p(raw, 0.5);
  frames.forEach((f, i) => {
    if (f.raw > med * 2 || f.flags) console.log(`#${i} interval ${f.raw} cpu ${f.cpu} ticks ${f.ticks} q${f.q}${f.flags & 1 ? ' RESIZE' : ''}${f.flags & 2 ? ' TOUCH-DOWN' : ''}${f.flags & 4 ? ' TOUCH-UP' : ''}${f.flags & 8 ? ' RESUME' : ''}`);
  });
}
