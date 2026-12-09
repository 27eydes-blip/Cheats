/**
 * Render a world frame without Phaser or a browser: used by golden-image tests and tooling.
 * Same code path as the game (world -> display lists -> software raster), minus the WebGL post-FX.
 */
import { AttractPilot, EXPRS } from '../sim/attract';
import { drawList } from './backends/soft';
import { DisplayList } from './displaylist';
import { SoftRaster } from './raster';
import { fovFor, type View } from './tunnel';
import { World } from './world';

export function viewFromPilot(p: AttractPilot): View {
  const c = p.cur;
  return {
    s: c.s,
    roll: c.viewRoll,
    lampX: c.x,
    lampY: c.y,
    lampZ: 1.3,
    speed: c.speed,
    fov: fovFor(c.speed, c.boost, c.open),
    time: c.tick / 60,
    swayX: 0,
    swayY: 0,
    boost: c.boost,
    camX: c.camX,
    camY: c.camY,
  };
}

export function renderOffline(w: number, h: number, start: number, ticks: number, seed = 1): { pixels: Uint32Array; polys: number; cells: number } {
  const pilot = new AttractPilot(seed, { cruise: 16, boostSpeed: 23, start });
  for (let i = 0; i < ticks; i++) pilot.step();
  const view = viewFromPilot(pilot);
  const world = new World();
  world.resize(w, h);
  const lists = { main: new DisplayList(), decal: new DisplayList(), glow: new DisplayList(), fg: new DisplayList() };
  world.frame(view, lists, false, EXPRS[pilot.cur.expr] ?? 'smile');
  const r = new SoftRaster(w, h);
  r.clear(world.clearColor(view.s));
  drawList(r, lists.main);
  drawList(r, lists.decal);
  drawList(r, lists.glow);
  drawList(r, lists.fg);
  return { pixels: r.buf, polys: world.t.stats.polys, cells: world.t.stats.cells };
}
