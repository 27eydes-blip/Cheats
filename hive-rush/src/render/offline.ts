/**
 * Render a tunnel frame without Phaser or a browser: used by golden-image tests and tooling.
 * Same code path as the game (tunnel -> atmosphere -> display lists -> software raster), minus
 * the WebGL post-FX.
 */
import { AttractPilot } from '../sim/attract';
import { APOTHEM } from '../world/geometry';
import { zoneColor, zoneMixAt, type ZoneMix } from '../world/zones';
import { Atmosphere } from './atmosphere';
import { drawList } from './backends/soft';
import { DisplayList } from './displaylist';
import { SoftRaster } from './raster';
import { TunnelRenderer, type View } from './tunnel';

export function viewFromPilot(p: AttractPilot): View {
  const c = p.cur;
  return {
    s: c.s,
    roll: -Math.PI / 2 - c.roll,
    lampX: Math.cos(c.theta) * c.rho * APOTHEM,
    lampY: Math.sin(c.theta) * c.rho * APOTHEM,
    lampZ: 1.3,
    speed: c.speed,
    fov: 1 / (1 + 0.1 * c.boost),
    time: c.tick / 60,
    swayX: 0,
    swayY: 0,
    boost: c.boost,
  };
}

export function renderOffline(w: number, h: number, start: number, ticks: number, seed = 1): { pixels: Uint32Array; polys: number; cells: number } {
  const pilot = new AttractPilot(seed, { cruise: 16, boostSpeed: 23, start });
  for (let i = 0; i < ticks; i++) pilot.step();
  const view = viewFromPilot(pilot);
  const tunnel = new TunnelRenderer();
  tunnel.resize(w, h);
  const lists = { main: new DisplayList(), decal: new DisplayList(), glow: new DisplayList() };
  tunnel.beginFrame(view);
  tunnel.build(lists, false);
  const atmos = new Atmosphere();
  atmos.update(view);
  atmos.draw(tunnel, view, lists.glow, lists.decal, false);
  const r = new SoftRaster(w, h);
  const m: ZoneMix = { a: 0, b: 0, w: 0 };
  r.clear(zoneColor(zoneMixAt(view.s + 17, m), 'fogFar'));
  drawList(r, lists.main);
  drawList(r, lists.decal);
  drawList(r, lists.glow);
  return { pixels: r.buf, polys: tunnel.stats.polys, cells: tunnel.stats.cells };
}
