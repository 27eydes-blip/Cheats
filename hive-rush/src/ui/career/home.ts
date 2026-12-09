/**
 * The Hive Home: a cosy comb room where your bee lives between races. It flies about, naps in
 * its nest when tired, eats at the nectar garden, bats its toy around, and reacts when you tap
 * it. Trophies line the shelf; upgrades show (a fluffier nest, more flowers, a training hoop).
 * Drawn at 160x150 pixels and scaled up crisp.
 */
import { bodyShades } from '../../career/bee';
import type { Career } from '../../career/career';
import type { Skin } from '../../skins';
import { beeOf, h, spriteImage } from './kit';

const W = 160;
const H = 150;

type Mode = 'fly' | 'sleep' | 'eat' | 'play' | 'cheer';

export class HiveHome {
  readonly el: HTMLCanvasElement;
  private raf = 0;
  private t = 0;
  private last = 0;
  private x = 80;
  private y = 70;
  private tx = 80;
  private ty = 70;
  private mode: Mode = 'fly';
  private modeT = 0;
  private hop = 0;
  private ballX = 120;
  private ballVX = 0;
  private bg: HTMLCanvasElement | null = null;
  private bgKey = '';
  onTapBee: (() => void) | null = null;

  constructor(
    private readonly career: () => Career,
    private readonly skin: () => Skin | null,
  ) {
    this.el = h('canvas.pix', { width: W, height: H, style: 'width:100%;max-width:400px;align-self:center;border:1px solid rgba(56,225,255,.55);border-radius:3px;box-shadow:0 0 22px rgba(56,225,255,.18);touch-action:manipulation;cursor:pointer;aspect-ratio:160/150' }) as HTMLCanvasElement;
    this.el.addEventListener('pointerdown', (e) => {
      const r = this.el.getBoundingClientRect();
      const px = ((e.clientX - r.left) / r.width) * W;
      const py = ((e.clientY - r.top) / r.height) * H;
      if (Math.hypot(px - this.x, py - this.y) < 22) {
        this.hop = 1;
        if (this.mode === 'sleep') this.setMode('fly');
        this.onTapBee?.();
      } else {
        // tap the room: the bee flies over to look
        this.tx = Math.max(20, Math.min(W - 20, px));
        this.ty = Math.max(30, Math.min(H - 30, py));
        if (this.mode !== 'sleep') this.setMode('fly');
      }
    });
  }

  /** a moment to show: after Feed, Play or a win */
  act(m: Mode): void {
    this.setMode(m);
  }

  private setMode(m: Mode): void {
    this.mode = m;
    this.modeT = 0;
    if (m === 'play') this.ballVX = 60;
  }

  start(): void {
    const b = this.career().bee;
    if (b && (b.fatigue >= 65 || b.injury > 0)) this.setMode('sleep');
    this.last = performance.now();
    const tick = (now: number): void => {
      const dt = Math.min(0.05, (now - this.last) / 1000);
      this.last = now;
      this.step(dt);
      this.draw();
      this.raf = requestAnimationFrame(tick);
    };
    this.raf = requestAnimationFrame(tick);
  }

  stop(): void {
    cancelAnimationFrame(this.raf);
  }

  private step(dt: number): void {
    this.t += dt;
    this.modeT += dt;
    this.hop = Math.max(0, this.hop - dt * 2.5);
    const nest = { x: 30, y: 112 };
    const garden = { x: 132, y: 108 };
    switch (this.mode) {
      case 'sleep':
        this.tx = nest.x;
        this.ty = nest.y - 8;
        if (this.modeT > 14 && (this.career().bee?.fatigue ?? 0) < 65) this.setMode('fly');
        break;
      case 'eat':
        this.tx = garden.x - 10;
        this.ty = garden.y - 14;
        if (this.modeT > 4) this.setMode('fly');
        break;
      case 'play':
        this.ballX += this.ballVX * dt;
        if (this.ballX < 50 || this.ballX > 140) this.ballVX *= -1;
        this.tx = this.ballX;
        this.ty = 100 + Math.sin(this.t * 6) * 6;
        if (this.modeT > 5) this.setMode('fly');
        break;
      case 'cheer':
        this.tx = 80;
        this.ty = 60 + Math.sin(this.t * 9) * 10;
        if (this.modeT > 3) this.setMode('fly');
        break;
      default:
        // wander: a new spot every couple of seconds
        if (Math.hypot(this.tx - this.x, this.ty - this.y) < 4 || this.modeT > 3) {
          this.modeT = 0;
          const k = Math.floor(this.t * 7.3);
          this.tx = 30 + ((k * 37) % 100);
          this.ty = 45 + ((k * 53) % 55);
        }
    }
    const sp = this.mode === 'sleep' ? 1.5 : 2.6;
    this.x += (this.tx - this.x) * Math.min(1, dt * sp);
    this.y += (this.ty - this.y) * Math.min(1, dt * sp);
  }

  private background(c: Career): HTMLCanvasElement {
    const key = `${c.home.nest}${c.home.garden}${c.home.wing}${c.bee?.record.trophies.length ?? 0}${c.hall.length}`;
    if (this.bg && this.bgKey === key) return this.bg;
    const cv = document.createElement('canvas');
    cv.width = W;
    cv.height = H;
    const g = cv.getContext('2d')!;
    // comb wall
    g.fillStyle = '#7a3a08';
    g.fillRect(0, 0, W, H);
    for (let row = 0; row < 12; row++)
      for (let col = 0; col < 14; col++) {
        const cx = col * 12 + (row & 1 ? 6 : 0);
        const cy = row * 10;
        const shade = ((row * 7 + col * 3) % 5) / 5;
        g.fillStyle = shade > 0.7 ? '#b8600c' : shade > 0.3 ? '#9a4e0a' : '#a85a10';
        hex(g, cx, cy, 5.2);
        if ((row * 5 + col * 11) % 9 === 0) {
          g.fillStyle = '#ffb32a';
          hex(g, cx, cy, 3.6);
        }
      }
    // a warm window to the meadow
    g.fillStyle = '#1a0802';
    g.fillRect(58, 14, 44, 30);
    g.fillStyle = '#8fd8ff';
    g.fillRect(60, 16, 40, 26);
    g.fillStyle = '#5ac85a';
    g.fillRect(60, 34, 40, 8);
    g.fillStyle = '#fff6a0';
    g.fillRect(90, 19, 5, 5);
    g.fillStyle = '#ff5a8a';
    g.fillRect(66, 31, 3, 3);
    g.fillRect(78, 32, 3, 3);
    // floor
    g.fillStyle = '#5a2400';
    g.fillRect(0, 118, W, 32);
    g.fillStyle = '#6e3006';
    for (let x = 0; x < W; x += 16) g.fillRect(x, 118, 14, 3);
    // trophy shelf
    g.fillStyle = '#3a1604';
    g.fillRect(6, 50, 46, 4);
    const trophies = Math.min(6, c.bee?.record.trophies.length ?? 0);
    for (let i = 0; i < trophies; i++) {
      const x = 9 + i * 7;
      g.fillStyle = '#ffd23a';
      g.fillRect(x, 42, 5, 4);
      g.fillRect(x + 1, 46, 3, 2);
      g.fillRect(x, 48, 5, 2);
      g.fillStyle = '#fff6a8';
      g.fillRect(x + 1, 43, 1, 2);
    }
    // portraits of legends
    for (let i = 0; i < Math.min(3, c.hall.length); i++) {
      g.fillStyle = '#ffd23a';
      g.fillRect(112 + i * 15, 52, 12, 14);
      g.fillStyle = '#3a1604';
      g.fillRect(113 + i * 15, 53, 10, 12);
      g.fillStyle = bodyShades(c.hall[c.hall.length - 1 - i]!.hue)[1];
      g.fillRect(116 + i * 15, 57, 4, 5);
    }
    // the nest: bigger and fluffier with each upgrade
    const n = c.home.nest;
    g.fillStyle = '#8a5a2a';
    g.beginPath();
    g.ellipse(30, 120, 20 + n * 2, 8 + n, 0, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = n ? '#fff2d0' : '#c89a6a';
    g.beginPath();
    g.ellipse(30, 116, 15 + n * 2, 4 + n, 0, 0, Math.PI * 2);
    g.fill();
    // nectar garden: pots of flowers
    const pots = 1 + c.home.garden;
    for (let i = 0; i < pots; i++) {
      const x = 146 - i * 13;
      g.fillStyle = '#a84400';
      g.fillRect(x - 4, 116, 9, 8);
      g.fillStyle = '#2a8a2a';
      g.fillRect(x, 106, 1, 10);
      g.fillStyle = ['#ff5a8a', '#ffd23a', '#8a6aff', '#ffffff'][i % 4]!;
      g.fillRect(x - 2, 103, 5, 4);
      g.fillStyle = '#ffd23a';
      g.fillRect(x, 104, 1, 2);
    }
    // training wing: a hoop and a target on the wall
    if (c.home.wing) {
      g.strokeStyle = '#ffd23a';
      g.lineWidth = 2;
      g.beginPath();
      g.arc(128, 30, 9, 0, Math.PI * 2);
      g.stroke();
      if (c.home.wing > 1) {
        g.fillStyle = '#ff3a2a';
        g.fillRect(16, 20, 10, 10);
        g.fillStyle = '#fff';
        g.fillRect(19, 23, 4, 4);
      }
    }
    this.bg = cv;
    this.bgKey = key;
    return cv;
  }

  private draw(): void {
    const c = this.career();
    const b = c.bee;
    const g = this.el.getContext('2d')!;
    g.imageSmoothingEnabled = false;
    g.drawImage(this.background(c), 0, 0);
    if (!b) return;
    if (this.mode === 'play') {
      g.fillStyle = '#ff5a5a';
      g.beginPath();
      g.arc(this.ballX, 118 - Math.abs(Math.sin(this.t * 6)) * 12, 4, 0, Math.PI * 2);
      g.fill();
    }
    const bob = this.mode === 'sleep' ? 0 : Math.sin(this.t * 5) * 2;
    const hop = -Math.sin(this.hop * Math.PI) * 10;
    const expr = this.hop > 0 || this.mode === 'cheer' ? 'joy' : this.mode === 'eat' ? 'grin' : 'smile';
    const spr = beeOf(b, b.stage ? 30 : 40, this.mode === 'sleep' ? 0 : this.t, this.skin(), expr);
    const img = spriteImage(spr);
    const x = Math.round(this.x - spr.w / 2);
    const y = Math.round(this.y - spr.h / 2 + bob + hop);
    // a soft shadow on the floor
    g.fillStyle = 'rgba(26,8,2,.35)';
    g.beginPath();
    g.ellipse(this.x, 124, 8, 2.5, 0, 0, Math.PI * 2);
    g.fill();
    g.drawImage(img, x, y);
    if (this.mode === 'sleep') {
      g.fillStyle = '#fff6dc';
      g.font = 'bold 8px monospace';
      const k = (this.t * 0.8) % 1;
      g.globalAlpha = 1 - k;
      g.fillText('z', this.x + 10 + k * 6, this.y - 10 - k * 12);
      g.fillText('Z', this.x + 14 + k * 4, this.y - 18 - k * 10);
      g.globalAlpha = 1;
    }
    if (this.mode === 'eat' && Math.floor(this.t * 4) & 1) {
      g.fillStyle = '#ffd84a';
      g.fillRect(this.x + 6, this.y + 4, 2, 2);
    }
  }
}

function hex(g: CanvasRenderingContext2D, x: number, y: number, r: number): void {
  g.beginPath();
  for (let i = 0; i < 6; i++) {
    const a = Math.PI / 6 + (i * Math.PI) / 3;
    g.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
  }
  g.closePath();
  g.fill();
}
