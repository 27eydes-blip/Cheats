// node scripts/audio-test.mjs — sound without a speaker: the audio graph builds and never throws; every weapon
// kind synthesizes in every environment; the voice cap holds under a burst of 80 shots; the mix sliders reach
// their buses; a shot near the Hollows sends them looking; rain makes creatures hear less; a dead audio
// context doesn't stop the game.
import { createServer } from 'vite';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const server = await createServer({ server: { port: 5202, hmr: false, watch: { ignored: ['**/*'] } }, logLevel: 'error' });
await server.listen();
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'] });
const page = await browser.newPage({ viewport: { width: 400, height: 240 } });
const errs = []; page.on('pageerror', (e) => errs.push(e.message));
await page.goto(server.resolvedUrls.local[0] + '?skipintro&noassets&nohumans&quality=laptop&agegate=off&time=12&freeze=1');
await page.waitForFunction(() => window.__game?.worldLoaded, null, { timeout: 200000 });
const results = await page.evaluate(async () => {
  const g = window.__game, c = g.ctx, A = c.audio, V = c.player.position.constructor, out = {};
  c.renderer.setAnimationLoop(null);
  const tick = async (n = 1) => { for (let i = 0; i < n; i++) { g.update(1 / 30); g.frame++; if (i % 15 === 0) await new Promise((r) => setTimeout(r, 0)); } };
  A.start(); await tick(5);
  out.started = { pass: A.started && !!A.busFx && !!A.busAmb && !!A.busVoice, detail: `context ${A.ac?.state}; buses fx/amb/voice ${!!A.busFx}/${!!A.busAmb}/${!!A.busVoice}` };
  // every kind, every environment
  let threw = 0; const kinds = ['pistol', 'rifle', 'shotgun', 'nail', 'bow', 'flare'];
  for (const k of kinds) for (const env of ['indoor', 'water', 'open']) { try { A.synth.gunshot(A.busFx, k, env); } catch (e) { threw++; } }
  for (const [id, d] of Object.entries(c.data.weapons.ranged)) { try { A.gunshot(c.player.position.clone().add(new V(5, 0, 0)), d); } catch (e) { threw++; } }
  try { A.synth.reload(A.busFx, 1); A.synth.jam(A.busFx); A.synth.swing(A.busFx, true); A.synth.maskBreath(A.busFx); A.hollowBreath(c.player.position); A.chatter(c.player.position); } catch (e) { threw++; }
  out.synth = { pass: threw === 0, detail: `${kinds.length} kinds × 3 environments + every ranged weapon + reload/jam/swing/breath/chatter: ${threw} errors` };
  // the voice cap: 80 shots in one burst
  A.recent = []; A.dropped = 0; for (let i = 0; i < 80; i++) A.gunshot(c.player.position.clone().add(new V(i % 10, 0, 0)), c.data.weapons.ranged.bolt_rifle);
  const capN = c.settings.quality === 'laptop' ? 14 : 24;
  out.voiceCap = { pass: A.recent.length <= capN && A.dropped >= 80 - capN, detail: `${A.recent.length} voices kept, ${A.dropped} dropped (cap ${capN} per 1.2 s on ${c.settings.quality})` };
  // sliders reach the buses
  A.setMix('sfx', 0.3); A.setMix('amb', 0.4); A.setMix('voice', 0.5);
  out.mix = { pass: Math.abs(A.busFx.gain.value - 0.3) < 1e-6 && Math.abs(A.busAmb.gain.value - 0.4) < 1e-6 && Math.abs(A.busVoice.gain.value - 0.5) < 1e-6, detail: `fx ${A.busFx.gain.value.toFixed(2)}, ambience ${A.busAmb.gain.value.toFixed(2)}, voices ${A.busVoice.gain.value.toFixed(2)}` };
  // a shot near a Hollow squad: they come to where it was
  const H = c.hollowForce; c.player.teleport(new V(318, 1, 250)); await tick(3);
  c.heat.value = 70; H.disband(); H.deploy(4); H.flush(); H.lastSeen = null;
  for (const u of H.units) u.pos.copy(c.player.position).add(new V(20, 0, 0));
  c.weather.cur.rain = 0; c.weather.cur.wind = 0;
  c.events.emit('weapon:fire', { id: 'bolt_rifle', noise: 90 });
  const heard = !!H.lastSeen && H.lastSeen.distanceTo(c.player.position) < 1;
  H.disband(); c.heat.value = 0;
  // creatures: rain makes the same noise quieter
  const S = c.creatures?.senses; let dry = 0, wet = 0;
  if (S) { S.burst = 0; c.weather.cur.rain = 0; S.push(0.8, c.player.position); dry = S.burst; S.burst = 0; c.weather.cur.rain = 1; c.weather.cur.wind = 0.8; S.push(0.8, c.player.position); wet = S.burst; c.weather.cur.rain = 0; c.weather.cur.wind = 0; }
  out.noise = { pass: heard && (!S || wet < dry), detail: `Hollows 20 m away heard the shot and came: ${heard}; creature hearing of the same noise dry ${dry.toFixed(2)} vs storm ${wet.toFixed(2)}` };
  // a closed context: the game carries on
  try { await A.ac.close(); } catch { /**/ }
  let ok = true; try { A.gunshot(c.player.position, c.data.weapons.ranged.bolt_rifle); await tick(10); } catch (e) { ok = false; }
  out.deadContext = { pass: ok, detail: ok ? 'closed audio context: game kept running' : 'threw' };
  return out;
});
let fails = 0;
for (const [k, r] of Object.entries(results)) { console.log(`${r.pass ? 'PASS' : 'FAIL'} ${k}: ${r.detail}`); if (!r.pass) fails++; }
if (errs.length) { console.log('PAGE ERRORS:', errs.slice(0, 5).join(' | ')); fails++; }
await browser.close(); await server.close();
process.exit(fails ? 1 : 0);
