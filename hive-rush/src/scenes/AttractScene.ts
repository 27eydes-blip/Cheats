// Title / attract mode: the camera flies the whole hive on a loop behind the logo.

import Phaser from 'phaser';
import { params } from '../core/params';
import { Course, zoneIndexAt } from '../world/course';
import { ZONES } from '../world/zones';
import { FrameBuffer, packRGBA } from '../render/raster';
import { TunnelRenderer } from '../render/tunnel';
import { drawTextCentered, textWidth } from '../render/font';

export const CREDIT_PUBLISHER = 'Gleyde Technologies, LLC';
export const CREDIT_AUTHOR = 'Created by Sam Eyde III';
export const CREDIT_LINE = `${CREDIT_PUBLISHER} · ${CREDIT_AUTHOR}`;

const WHITE = packRGBA(255, 246, 228);
const INK = packRGBA(16, 7, 2);
const DIM = packRGBA(214, 160, 96);
const LOGO_ROWS = [
  packRGBA(255, 250, 200), packRGBA(255, 238, 150), packRGBA(255, 222, 96),
  packRGBA(255, 206, 64), packRGBA(255, 188, 40), packRGBA(255, 170, 28),
  packRGBA(250, 150, 20), packRGBA(240, 128, 16), packRGBA(226, 108, 12),
  packRGBA(206, 88, 10), packRGBA(186, 70, 8), packRGBA(166, 56, 6),
  packRGBA(150, 46, 6), packRGBA(140, 40, 6), packRGBA(130, 36, 6),
];

export interface HiveDebug {
  fps: number;
  renderMs: number;
  avgRenderMs: number;
  polys: number;
  cells: number;
  width: number;
  height: number;
  scale: number;
  distance: number;
  frames: number;
}

declare global {
  interface Window {
    __hive?: HiveDebug;
    __hiveScale?: number;
  }
}

export class AttractScene extends Phaser.Scene {
  private fb = new FrameBuffer();
  private tunnel!: TunnelRenderer;
  private tex: Phaser.Textures.CanvasTexture | null = null;
  private img: Phaser.GameObjects.Image | null = null;
  private distance = 0;
  private t = 0;
  private roll = 0;
  private frozen = false;
  private speed = 14;
  private showTitle = true;
  private debug = false;
  private fpsAcc = 0;
  private fpsFrames = 0;
  private renderAcc = 0;
  private bannerZone = -1;
  private bannerT = 0;
  readonly dbg: HiveDebug = { fps: 0, renderMs: 0, avgRenderMs: 0, polys: 0, cells: 0, width: 0, height: 0, scale: 1, distance: 0, frames: 0 };

  constructor() {
    super('attract');
  }

  create(): void {
    const seed = params.num('seed', 20261208);
    this.tunnel = new TunnelRenderer(this.fb, new Course(seed));
    this.distance = params.num('d', 0);
    this.t = params.num('t', 0);
    this.frozen = params.has('freeze');
    this.speed = params.num('speed', 14);
    this.showTitle = !params.has('notitle');
    this.debug = params.has('debug');
    this.bannerZone = zoneIndexAt(this.distance);
    this.bannerT = 2.5;
    this.roll = this.lampAngle(this.t);
    this.buildTexture();
    this.scale.on('resize', () => this.buildTexture());
    window.__hive = this.dbg;
  }

  private buildTexture(): void {
    const w = this.scale.gameSize.width | 0;
    const h = this.scale.gameSize.height | 0;
    this.fb.resize(w, h);
    if (this.tex) {
      this.img?.destroy();
      this.textures.remove('world');
    }
    this.tex = this.textures.createCanvas('world', w, h);
    this.img = this.add.image(0, 0, 'world').setOrigin(0, 0);
    this.dbg.width = w;
    this.dbg.height = h;
    this.dbg.scale = window.__hiveScale ?? 1;
  }

  /** Attract-mode "player": wanders around the tube so the camera roll swings. */
  private lampAngle(t: number): number {
    return Math.PI / 2 + Math.sin(t * 0.23) * 2.2 + Math.sin(t * 0.61) * 0.5;
  }

  update(_time: number, deltaMs: number): void {
    const dt = Math.min(0.05, deltaMs / 1000);
    if (!this.frozen) {
      this.t += dt;
      // gentle surges so the flythrough feels alive
      const v = this.speed * (1 + 0.18 * Math.sin(this.t * 0.4));
      this.distance += v * dt;
    }
    const a = this.lampAngle(this.t);
    // camera roll lags the player's angle
    const k = this.frozen ? 1 : 1 - Math.exp(-dt * 2.2);
    this.roll += (a - this.roll) * k;
    const r = 0.45 + 0.25 * Math.sin(this.t * 0.37);

    this.tunnel.render({
      distance: this.distance,
      time: this.t,
      roll: this.roll,
      lampAngle: a,
      lampRadius: r,
      speed: this.frozen ? 0 : this.speed,
    });
    this.drawOverlay(dt);

    const ctx = this.tex!.context;
    ctx.putImageData(this.fb.imageData!, 0, 0);
    this.tex!.refresh();

    const s = this.tunnel.stats;
    this.dbg.renderMs = s.ms;
    this.dbg.polys = s.polys;
    this.dbg.cells = s.cells;
    this.dbg.distance = this.distance;
    this.dbg.frames++;
    this.fpsAcc += deltaMs;
    this.fpsFrames++;
    this.renderAcc += s.ms;
    if (this.fpsAcc >= 500) {
      this.dbg.fps = (this.fpsFrames * 1000) / this.fpsAcc;
      this.dbg.avgRenderMs = this.renderAcc / this.fpsFrames;
      this.fpsAcc = 0;
      this.fpsFrames = 0;
      this.renderAcc = 0;
    }
  }

  private drawOverlay(dt: number): void {
    const fb = this.fb;
    const W = fb.width;
    const H = fb.height;
    if (this.showTitle) {
      const portrait = H > W;
      const logoScale = W >= 300 ? 4 : 3;
      const ly = Math.round(H * (portrait ? 0.14 : 0.1));
      drawTextCentered(fb, 'HIVE RUSH', W / 2, ly, LOGO_ROWS[0], { scale: logoScale, outline: INK, shadow: INK, rows: LOGO_ROWS.slice(0, 5 * logoScale) });
      drawTextCentered(fb, 'RACE THE LIVING HIVE', W / 2, ly + 5 * logoScale + 6, DIM, { outline: INK });
      if (((this.t * 1.6) | 0) % 2 === 0 || this.frozen)
        drawTextCentered(fb, 'TAP TO RACE', W / 2, Math.round(H * (portrait ? 0.7 : 0.72)), WHITE, { outline: INK });
      // Credits: must always be on the title screen (see README / CLAUDE.md). Never remove.
      const oneLine = textWidth(CREDIT_LINE) <= W - 6;
      if (oneLine) {
        drawTextCentered(fb, CREDIT_LINE, W / 2, H - 9, DIM, { outline: INK });
      } else {
        drawTextCentered(fb, CREDIT_PUBLISHER, W / 2, H - 16, DIM, { outline: INK });
        drawTextCentered(fb, CREDIT_AUTHOR, W / 2, H - 9, DIM, { outline: INK });
      }
    }
    // zone banner as the flythrough enters a new zone
    const zi = zoneIndexAt(this.distance);
    if (zi !== this.bannerZone) {
      this.bannerZone = zi;
      this.bannerT = 2.5;
    }
    if (this.bannerT > 0) {
      if (!this.frozen) this.bannerT -= dt;
      const name = ZONES[zi].name;
      const y = Math.round(H * (H > W ? 0.6 : 0.62));
      drawTextCentered(fb, `ZONE ${zi + 1}`, W / 2, y - 8, DIM, { outline: INK });
      drawTextCentered(fb, name, W / 2, y, WHITE, { outline: INK });
    }
    if (this.debug) {
      const d = this.dbg;
      drawTextCentered(fb, `${d.fps.toFixed(0)} FPS ${d.avgRenderMs.toFixed(1)}MS ${d.polys}P ${W}X${H}`, W / 2, 2, WHITE, { outline: INK });
    }
  }
}
