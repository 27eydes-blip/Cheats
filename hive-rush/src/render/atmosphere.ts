/**
 * Air of the hive: pollen motes and dust (3D, parallax by depth, speed streaks), wing-fan wind
 * gusts that ripple them, honey drips stretching from the ceiling and falling slowly, and
 * god-rays fanning from the far opening. Purely cosmetic (render side), but driven only by the
 * deterministic view clock so captures are reproducible.
 */
import { hash01, Rng } from '../core/rng';
import { APOTHEM, CEILING_WALL, CELL_W, R, ROW, VX, VY } from '../world/geometry';
import { zoneColor, zoneMixAt, zoneScalar, type ZoneMix } from '../world/zones';
import { lerpPacked } from './color';
import { BLEND_ADD, type DisplayList } from './displaylist';
import { Z_FAR, type TunnelRenderer, type View } from './tunnel';

const MAX_MOTES = 120;

export class Atmosphere {
  private readonly mx = new Float32Array(MAX_MOTES);
  private readonly my = new Float32Array(MAX_MOTES);
  /** world track position of each mote */
  private readonly mz = new Float64Array(MAX_MOTES);
  private readonly ph = new Float32Array(MAX_MOTES);
  private readonly sz = new Float32Array(MAX_MOTES);
  private readonly rng = new Rng(0x6d6f7465);
  private lastTime = -1;
  private readonly mix: ZoneMix = { a: 0, b: 0, w: 0 };
  private inited = false;

  private spawn(i: number, s: number, anywhere: boolean): void {
    const a = this.rng.float() * Math.PI * 2;
    const d = Math.sqrt(this.rng.float()) * APOTHEM * 0.82;
    this.mx[i] = Math.cos(a) * d;
    this.my[i] = Math.sin(a) * d;
    this.mz[i] = s + (anywhere ? 0.4 + this.rng.float() * (Z_FAR - 1) : Z_FAR - 1 + this.rng.float() * 1.5);
    this.ph[i] = this.rng.float() * 100;
    this.sz[i] = this.rng.float();
  }

  update(view: View): void {
    if (!this.inited) {
      for (let i = 0; i < MAX_MOTES; i++) this.spawn(i, view.s, true);
      this.inited = true;
      this.lastTime = view.time;
    }
    let dt = view.time - this.lastTime;
    this.lastTime = view.time;
    if (dt < 0 || dt > 0.25) dt = 0;
    const t = view.time;
    // wing-fan gust: a swirl that swells every few seconds
    const g = Math.pow(Math.max(0, Math.sin(t * 0.45)), 6);
    for (let i = 0; i < MAX_MOTES; i++) {
      const x = this.mx[i]!;
      const y = this.my[i]!;
      const p = this.ph[i]!;
      // gentle drift + swirl
      const swirl = 0.05 + g * 0.9;
      let vx = Math.sin(t * 0.7 + p) * 0.05 - y * swirl;
      let vy = Math.cos(t * 0.6 + p * 1.3) * 0.05 + x * swirl - 0.02;
      vx += Math.sin(t * 3 + p) * g * 0.25;
      vy += Math.cos(t * 2.6 + p) * g * 0.25;
      let nx = x + vx * dt;
      let ny = y + vy * dt;
      const rr = Math.hypot(nx, ny);
      const lim = APOTHEM * 0.86;
      if (rr > lim) {
        nx *= lim / rr;
        ny *= lim / rr;
      }
      this.mx[i] = nx;
      this.my[i] = ny;
      this.mz[i] = this.mz[i]! + Math.sin(t * 0.3 + p) * 0.1 * dt;
      if (this.mz[i]! - view.s < 0.35 || this.mz[i]! - view.s > Z_FAR + 3) this.spawn(i, view.s, false);
    }
  }

  draw(tunnel: TunnelRenderer, view: View, glow: DisplayList, decal: DisplayList, reduced: boolean): void {
    zoneMixAt(view.s + 4, this.mix);
    const density = zoneScalar(this.mix, 'moteDensity');
    this.drawRays(tunnel, view, glow, reduced);
    this.drawDrips(tunnel, view, decal, glow);
    this.drawMotes(tunnel, view, glow, density * (reduced ? 0.5 : 1));
  }

  private drawMotes(tunnel: TunnelRenderer, view: View, glow: DisplayList, density: number): void {
    const count = Math.min(MAX_MOTES, Math.round(55 * density));
    const col = zoneColor(this.mix, 'motes');
    // streak length grows with speed: the speed lines of the hive
    const streak = Math.max(0, view.speed - 10) * 0.012 + view.boost * 0.05;
    for (let i = 0; i < count; i++) {
      const z = this.mz[i]! - view.s;
      if (z < 0.35 || z > Z_FAR) continue;
      const fog = Math.min(1, Math.max(0, (z - 4) / (Z_FAR - 4)));
      const a = (1 - fog) * (0.55 + 0.45 * Math.sin(view.time * 2 + this.ph[i]!));
      if (a <= 0.03) continue;
      tunnel.project(this.mx[i]!, this.my[i]!, z);
      const x = tunnel.px;
      const y = tunnel.py;
      if (x < -4 || y < -4 || x > tunnel.W + 4 || y > tunnel.H + 4) continue;
      const big = z < 2.2 ? 1.6 : z < 5 ? 1 : 0.5;
      const alpha = Math.round(200 * a);
      if (streak > 0.02) {
        tunnel.project(this.mx[i]!, this.my[i]!, z + streak * z);
        glow.line(x, y, tunnel.px, tunnel.py, col, BLEND_ADD, Math.round(alpha * 0.6));
      }
      if (big >= 1.6 && this.sz[i]! > 0.5) glow.circle(x, y, 1.5, col, BLEND_ADD, alpha);
      else if (big >= 1) glow.rect(Math.floor(x), Math.floor(y), 1, 1, col, BLEND_ADD, alpha);
      else glow.rect(Math.floor(x), Math.floor(y), 1, 1, col, BLEND_ADD, Math.round(alpha * 0.6));
    }
  }

  private drawRays(tunnel: TunnelRenderer, view: View, glow: DisplayList, reduced: boolean): void {
    if (reduced) return;
    const strength = zoneScalar(this.mix, 'rayStrength');
    if (strength <= 0.01) return;
    const col = zoneColor(this.mix, 'rays');
    const t = view.time;
    const len = Math.hypot(tunnel.W, tunnel.H);
    const xs = [0, 0, 0];
    const ys = [0, 0, 0];
    const n = 7;
    for (let i = 0; i < n; i++) {
      const base = (i / n) * Math.PI * 2 + hash01(i, 3, 17) * 0.6;
      const a = base + t * 0.05 * (i % 2 ? 1 : -0.7) - view.roll;
      const wdt = 0.05 + hash01(i, 5, 17) * 0.08;
      const pulse = 0.5 + 0.5 * Math.sin(t * (0.4 + hash01(i, 9, 17) * 0.5) + i * 2.1);
      const alpha = Math.round(26 * strength * pulse);
      if (alpha < 2) continue;
      xs[0] = tunnel.vpx;
      ys[0] = tunnel.vpy;
      xs[1] = tunnel.vpx + Math.cos(a - wdt) * len;
      ys[1] = tunnel.vpy + Math.sin(a - wdt) * len;
      xs[2] = tunnel.vpx + Math.cos(a + wdt) * len;
      ys[2] = tunnel.vpy + Math.sin(a + wdt) * len;
      glow.poly(xs, ys, 3, col, col, 0, BLEND_ADD, alpha);
    }
  }

  /** Honey drips: anchored to ceiling cells, they stretch, let go, and fall slowly. */
  private drawDrips(tunnel: TunnelRenderer, view: View, decal: DisplayList, glow: DisplayList): void {
    const rMin = Math.ceil((view.s + 1.2) / ROW);
    const rMax = Math.floor((view.s + 14) / ROW);
    const xs = [0, 0, 0, 0, 0];
    const ys = [0, 0, 0, 0, 0];
    const m: ZoneMix = { a: 0, b: 0, w: 0 };
    for (let r = rMin; r <= rMax; r++) {
      if (hash01(r, 0, 31) > 0.16) continue;
      const z = r * ROW - view.s;
      zoneMixAt(r * ROW, m);
      const dripCol = zoneColor(m, 'drip');
      const fog = Math.min(1, Math.max(0, (z - 5) / 9));
      const col = lerpPacked(dripCol, zoneColor(m, 'fogFar'), fog * 0.8);
      const hi = lerpPacked(0xffe8fbff, col, fog);
      // ceiling attach point
      const col3 = 3 + Math.floor(hash01(r, 1, 31) * 3);
      const u = (col3 + 0.5) * CELL_W;
      const t0 = (u - CEILING_WALL * R) / R;
      const ax = VX[CEILING_WALL]! + (VX[CEILING_WALL + 1]! - VX[CEILING_WALL]!) * t0;
      const ay = VY[CEILING_WALL]! + (VY[CEILING_WALL + 1]! - VY[CEILING_WALL]!) * t0;
      const period = 3.8 + hash01(r, 2, 31) * 2.6;
      const phase = (((view.time + hash01(r, 3, 31) * period) % period) + period) % period;
      const grow = 1.7;
      const w = 0.032;
      if (phase < grow) {
        const k = phase / grow;
        const len = 0.03 + k * k * 0.12;
        const bulb = 0.6 + k * 0.6;
        // teardrop hanging from the ceiling
        const pts: [number, number][] = [
          [ax - w * 0.6, ay],
          [ax + w * 0.6, ay],
          [ax + w * bulb, ay - len * 0.8],
          [ax, ay - len - w * bulb],
          [ax - w * bulb, ay - len * 0.8],
        ];
        let ok = true;
        for (let i = 0; i < 5; i++) {
          tunnel.project(pts[i]![0], pts[i]![1], z);
          xs[i] = tunnel.px;
          ys[i] = tunnel.py;
          if (tunnel.px < -20 || tunnel.px > tunnel.W + 20 || tunnel.py < -20 || tunnel.py > tunnel.H + 20) ok = false;
        }
        if (!ok) continue;
        decal.poly(xs, ys, 5, col);
        if (z < 8) decal.rect(Math.floor(xs[2]! - 1), Math.floor(ys[2]!), 1, 1, hi);
      } else {
        const ft = phase - grow;
        const y = ay - 0.15 - 2.2 * ft * ft;
        if (y < -APOTHEM * 0.95) continue;
        tunnel.project(ax, y + 0.07, z);
        const x0 = tunnel.px;
        const y0 = tunnel.py;
        tunnel.project(ax, y - 0.03, z);
        const x1 = tunnel.px;
        const y1 = tunnel.py;
        if (x1 < -10 || x1 > tunnel.W + 10 || y1 < -10 || y1 > tunnel.H + 10) continue;
        const rad = Math.max(0.6, (w * tunnel.F) / z);
        decal.line(x0, y0, x1, y1, col);
        decal.circle(x1, y1, rad, col);
        if (rad > 1.2) decal.rect(Math.floor(x1 - rad * 0.4), Math.floor(y1 - rad * 0.4), 1, 1, hi);
        glow.circle(x1, y1, rad * 2.5, dripCol, BLEND_ADD, Math.round(40 * (1 - fog)));
      }
    }
  }
}
