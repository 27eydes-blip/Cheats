// Measures every sound's loudest 50 ms RMS against the music's (offline WebAudio in Chromium).
// node scripts/audio-levels.mjs  -> prints a table; exits 1 if any sound is > music peak + 3 dB.
import { build } from 'esbuild';
import { chromium } from 'playwright';
const out = await build({ entryPoints: ['src/audio/sfx.ts'], bundle: true, format: 'iife', globalName: 'HiveAudio', write: false });
const code = out.outputFiles[0].text;
const browser = await chromium.launch();
const page = await browser.newPage();
await page.setContent('<html><body></body></html>');
await page.addScriptTag({ content: code });
const res = await page.evaluate(async () => {
  const { Sfx } = globalThis.HiveAudio;
  const SR = 44100;
  async function measure(fn, secs, mix) {
    const ctx = new OfflineAudioContext(2, Math.ceil(SR * secs), SR);
    const s = new Sfx();
    s.attachOffline(ctx);
    s.setMix(mix[0], mix[1], false);
    fn(s, ctx);
    const buf = await ctx.startRendering();
    const a = buf.getChannelData(0), b = buf.getChannelData(1);
    const win = Math.round(SR * 0.05);
    let peak = 0, acc = 0;
    for (let i = 0; i < a.length; i++) {
      acc += (a[i] * a[i] + b[i] * b[i]) / 2;
      if (i >= win) acc -= (a[i - win] * a[i - win] + b[i - win] * b[i - win]) / 2;
      if (i >= win - 1) peak = Math.max(peak, acc / win);
    }
    return 10 * Math.log10(Math.max(1e-12, peak)) ; // dBFS (RMS power)
  }
  const mix = [1, 1]; // equal faders: the +3 dB rule is about the sounds themselves, not the user's sliders
  const r = {};
  r.music = await measure((s) => { s.layers(1, false, 'racing'); s.music.prime(8); }, 8, mix);
  r['music+surge'] = await measure((s) => { s.layers(1, true, 'racing'); s.music.prime(8); }, 8, mix);
  r.title = await measure((s) => { s.layers(0, false, 'title'); s.music.prime(8); }, 8, mix);
  const shots = {
    pollen: (s) => s.pollen(3), ring: (s) => s.ring(), hit: (s) => s.hit(1), hitHard: (s) => s.hit(1.4), unwind: (s) => s.unwind(),
    shortcut: (s) => s.shortcut(), count: (s) => s.count(1), go: (s) => s.count(0), pass: (s) => s.pass(), close: (s) => s.close(),
    whoomp: (s) => s.whoomp(), overtake: (s) => s.overtake(), slingshot: (s) => s.slingshot(), warn: (s) => s.warn(0.5),
    surge: (s) => s.surge(), finish1: (s) => s.finish(1), finish5: (s) => s.finish(5), tap: (s) => s.tap(),
    beds: (s) => s.beds(30, 1, 1, 1),
    box: (s) => s.box(true), bonk: (s) => s.bonk(), combo5: (s) => s.combo(5), dash: (s) => s.item(1), bomb: (s) => s.item(2),
    shield: (s) => s.item(3), trap: (s) => s.item(4), swarm: (s) => s.item(5), queen: (s) => s.item(6), zap: (s) => s.zap(),
    block: (s) => s.block(), roll: (s) => s.roll(), trick: (s) => s.trick(),
  };
  for (const [k, f] of Object.entries(shots)) r[k] = await measure(f, 4, mix);
  return r;
}, undefined);
await browser.close();
const ref = Math.max(res.music, res['music+surge'], res.title);
let bad = 0;
for (const [k, v] of Object.entries(res)) {
  const over = v - ref;
  if (over > 3) bad++;
  console.log(`${k.padEnd(12)} ${v.toFixed(1).padStart(6)} dBFS  ${over >= 0 ? '+' : ''}${over.toFixed(1)} dB vs music peak${over > 3 ? '  <-- TOO LOUD' : ''}`);
}
process.exit(bad ? 1 : 0);
