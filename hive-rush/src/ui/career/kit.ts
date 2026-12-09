/**
 * The career screens' kit: the honey style sheet, a tiny element builder, pixel sprites drawn
 * into DOM canvases (the same painter as the race, so your bee looks the same everywhere), the
 * hexagon stat chart and the evolution light burst.
 */
import type { Sprite } from '../../render/displaylist';
import { bee as beeSprite, larva, type BeeLook } from '../../render/sprites';
import { skinLook, type Skin } from '../../skins';
import { bodyShades, STAT_SHORT, STATS, type Bee, type Stats } from '../../career/bee';

const CSS = `
#career{position:fixed;inset:0;z-index:25;display:none;flex-direction:column;align-items:center;background:radial-gradient(circle at 50% 30%,#4a1c04,#1a0802 70%);font:bold 14px/1.25 ui-monospace,Menlo,Consolas,monospace;color:#fff2d0;padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left);box-sizing:border-box;-webkit-user-select:none;user-select:none;touch-action:manipulation;overflow:hidden}
#career *{box-sizing:border-box}
#career .scr{flex:1;min-height:0;width:100%;max-width:440px;display:flex;flex-direction:column;padding:8px 10px 10px;gap:8px;overflow-y:auto;touch-action:pan-y;animation:cin .22s ease-out}
@keyframes cin{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:none}}
#career h1{margin:0;font-size:22px;color:#ffc23a;text-shadow:2px 2px 0 #1a0802;letter-spacing:2px;text-align:center}
#career h2{margin:0;font-size:15px;color:#ffe27a;text-shadow:1px 1px 0 #1a0802;letter-spacing:1px}
#career .sub{color:#e8c48a;font-size:12px;text-align:center}
#career .row{display:flex;gap:8px;align-items:center}
#career .grid{display:grid;grid-template-columns:1fr 1fr;gap:8px}
#career .grid3{display:grid;grid-template-columns:1fr 1fr 1fr;gap:6px}
#career .card{background:linear-gradient(#5a2400,#2a0e02);border:3px solid #1a0802;box-shadow:0 0 0 2px #ff9a0a,0 5px 0 #1a0802;border-radius:10px;padding:10px}
#career .btn{display:block;width:100%;padding:10px 8px;font:bold 16px ui-monospace,Menlo,monospace;color:#fff;background:linear-gradient(#ffc23a 50%,#ff9a0a 50%);border:2px solid #1a0802;border-radius:9px;box-shadow:0 4px 0 #a84400;cursor:pointer;text-shadow:1px 1px 0 #7a3000;letter-spacing:1px;touch-action:manipulation}
#career .btn:active{transform:translateY(3px);box-shadow:0 1px 0 #a84400}
#career .btn.alt{background:linear-gradient(#6a3a14 50%,#4a240a 50%);box-shadow:0 4px 0 #2a1004;color:#fff2d0;text-shadow:1px 1px 0 #1a0802}
#career .btn.go{background:linear-gradient(#a6f58a 50%,#3fd65e 50%);box-shadow:0 4px 0 #1a7a2a;text-shadow:1px 1px 0 #1a5a1a}
#career .btn.red{background:linear-gradient(#ff8a7a 50%,#ff3a2a 50%);box-shadow:0 4px 0 #8a1a10;text-shadow:1px 1px 0 #6a0a00}
#career .btn[disabled]{filter:grayscale(.8) brightness(.6);cursor:default}
#career .btn small{display:block;font-size:11px;opacity:.85;margin-top:2px;letter-spacing:0}
#career .tile{position:relative;padding:8px 6px;text-align:center;font-size:12px}
#career .tile b{display:block;font-size:13px;margin-bottom:2px}
#career .tag{display:inline-block;padding:1px 6px;border-radius:6px;background:#1a0802;color:#ffc23a;font-size:11px;letter-spacing:1px}
#career .bar{height:8px;background:#1a0802;border-radius:4px;overflow:hidden;flex:1}
#career .bar i{display:block;height:100%;background:linear-gradient(90deg,#ff9a0a,#ffd84a);transition:width .6s}
#career .kv{display:flex;justify-content:space-between;gap:8px;font-size:12px}
#career .pix{image-rendering:pixelated;image-rendering:crisp-edges}
#career .bubble{position:relative;background:#fff6dc;color:#2a1004;border:2px solid #1a0802;border-radius:10px;padding:6px 9px;font-size:13px;box-shadow:0 3px 0 #1a0802;max-width:90%;align-self:center;animation:pop .3s cubic-bezier(.2,1.6,.4,1)}
#career .bubble:after{content:'';position:absolute;left:50%;bottom:-9px;margin-left:-7px;border:7px solid transparent;border-top-color:#1a0802;border-bottom:0}
@keyframes pop{from{transform:scale(.3);opacity:0}to{transform:none;opacity:1}}
#career .top{display:flex;justify-content:space-between;align-items:center;font-size:12px;gap:6px}
#career .pollen{color:#ffd84a}
#career .grade{font-size:72px;line-height:1;text-align:center;text-shadow:4px 4px 0 #1a0802;animation:pop .5s cubic-bezier(.2,1.6,.4,1)}
#career .burst{position:fixed;inset:0;pointer-events:none;background:radial-gradient(circle,#fffbe0 0,#ffd84a 18%,rgba(255,154,10,0) 60%);animation:burst 1.4s ease-out forwards;z-index:40}
@keyframes burst{0%{opacity:0;transform:scale(.2)}25%{opacity:1;transform:scale(1.2)}100%{opacity:0;transform:scale(2.4)}}
#career .shake{animation:shk .5s}
@keyframes shk{0%,100%{transform:none}20%{transform:translateX(-4px) rotate(-3deg)}40%{transform:translateX(4px) rotate(3deg)}60%{transform:translateX(-3px)}80%{transform:translateX(3px)}}
#career .float{animation:flt 2.4s ease-in-out infinite}
@keyframes flt{50%{transform:translateY(-6px)}}
#career .up{color:#a6f58a}
#career .down{color:#ff8a7a}
#career input[type=text]{width:100%;padding:9px;font:bold 18px ui-monospace,monospace;text-align:center;text-transform:uppercase;letter-spacing:3px;border:3px solid #1a0802;border-radius:8px;background:#fff6dc;color:#2a1004;user-select:text;-webkit-user-select:text}
#career .sel{outline:3px solid #ffd84a;outline-offset:1px}
#career .callout{position:fixed;left:50%;top:38%;transform:translate(-50%,-50%);z-index:41;font-size:26px;color:#ffd84a;text-shadow:3px 3px 0 #1a0802;white-space:nowrap;animation:pop .4s cubic-bezier(.2,1.6,.4,1)}
#career .note{font-size:12px;color:#e8c48a}
#career .list > *{margin-bottom:6px}
#career .stage{display:flex;justify-content:space-between;font-size:10px;color:#a8845a}
#career .stage span.on{color:#ffd84a}
`;

let styled = false;
export function ensureStyle(): void {
  if (styled) return;
  styled = true;
  const st = document.createElement('style');
  st.textContent = CSS;
  document.head.append(st);
}

type Child = Node | string | null | undefined | false;
/** h('div.card.row', {onclick}, ...children) */
export function h<K extends keyof HTMLElementTagNameMap>(sel: K | string, props: Record<string, unknown> = {}, ...kids: Child[]): HTMLElement {
  const [head, ...cls] = sel.split('.');
  const [tag, id] = head!.split('#');
  const el = document.createElement(tag || 'div');
  if (id) el.id = id;
  if (cls.length) el.className = cls.join(' ');
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'style') el.style.cssText = String(v);
    else if (k.startsWith('on') && typeof v === 'function') (el as unknown as Record<string, unknown>)[k] = v;
    else if (k === 'text') el.textContent = String(v);
    else if (k === 'html') el.innerHTML = String(v);
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  for (const c of kids) if (c !== null && c !== undefined && c !== false) el.append(c);
  return el;
}

// ---------------------------------------------------------------------------------------------
// sprites in the DOM

const imgCache = new WeakMap<Sprite, HTMLCanvasElement>();
/** A sprite as a little canvas (cached per sprite). */
export function spriteImage(s: Sprite): HTMLCanvasElement {
  let c = imgCache.get(s);
  if (!c) {
    c = document.createElement('canvas');
    c.width = s.w;
    c.height = s.h;
    const ctx = c.getContext('2d')!;
    const id = ctx.createImageData(s.w, s.h);
    new Uint32Array(id.data.buffer).set(s.data);
    ctx.putImageData(id, 0, 0);
    imgCache.set(s, c);
  }
  return c;
}

const STAGE_ACC: (BeeLook['accessory'] | undefined)[] = [undefined, 'none', 'scarf', 'goggles', 'crown'];
const STAGE_WING: BeeLook['wingStyle'][] = ['round', 'round', 'long', 'swept', 'crystal'];
const lookCache = new Map<string, BeeLook>();

/** Your bee's look at its growth stage (a skin, if worn, keeps its own colours). */
export function beeLook(b: Pick<Bee, 'hue' | 'stage'>, skin?: Skin | null, view: BeeLook['view'] = 'face'): BeeLook {
  const key = `${b.hue}:${b.stage}:${skin?.id ?? ''}:${view}`;
  let l = lookCache.get(key);
  if (!l) {
    const st = Math.max(1, b.stage);
    if (skin && skin.id !== 'honey') {
      const s = skinLook(skin, view);
      l = { ...s, id: `${s.id}~${st}`, accessory: st === 4 ? 'crown' : s.accessory, wingStyle: s.wingStyle };
    } else {
      l = {
        id: `bee${b.hue}~${st}`,
        body: bodyShades(b.hue),
        stripe: '#2b1638',
        view,
        scarf: st === 2 ? ['#ff3d6e', '#c4124a'] : undefined,
        accessory: STAGE_ACC[st],
        accent: ['#ff3d6e', '#c4124a'],
        wingStyle: STAGE_WING[st],
        pattern: st >= 3 ? 'gloss' : 'fuzzy',
        glow: st === 4 ? '#ffe27a' : undefined,
      };
    }
    lookCache.set(key, l);
  }
  return l;
}

/** Sprite size by stage: a Young Bee is small, a Legend is big. */
export const STAGE_SIZE = [0.8, 0.7, 0.85, 0.95, 1.05];

export function beeOf(b: Pick<Bee, 'hue' | 'stage'>, px: number, t: number, skin?: Skin | null, expr: 'smile' | 'grin' | 'wide' | 'joy' = 'smile'): Sprite {
  const size = Math.round(px * STAGE_SIZE[b.stage]!);
  if (b.stage === 0) return larva(size, t);
  return beeSprite(beeLook(b, skin), size, Math.floor(t * 20) & 3, expr, t);
}

// ---------------------------------------------------------------------------------------------
// the hexagon stat chart

export class HexChart {
  readonly el: HTMLCanvasElement;
  private from: number[] = [0, 0, 0, 0, 0, 0];
  private to: number[] = [0, 0, 0, 0, 0, 0];
  private t0 = 0;
  private raf = 0;
  private cap = 100;
  private flash = new Set<number>();
  constructor(private readonly size = 220) {
    this.el = h('canvas.pix', { width: size, height: size, style: `width:${size}px;height:${size}px;max-width:100%;align-self:center` }) as HTMLCanvasElement;
  }
  /** Show stats; animate from `prev` (a juicy grow with a flash on every stat that rose). */
  set(s: Stats, cap: number, prev?: Stats): void {
    this.cap = cap;
    this.to = STATS.map((k) => s[k]);
    this.from = prev ? STATS.map((k) => prev[k]) : this.to.slice();
    this.flash = new Set(STATS.map((k, i) => (prev && s[k] > prev[k] ? i : -1)).filter((i) => i >= 0));
    this.t0 = performance.now();
    cancelAnimationFrame(this.raf);
    const tick = (): void => {
      const k = Math.min(1, (performance.now() - this.t0) / 900);
      this.draw(k);
      if (k < 1 || this.flash.size) this.raf = requestAnimationFrame(tick);
      if (k >= 1 && performance.now() - this.t0 > 1600) this.flash.clear();
    };
    tick();
  }
  stop(): void {
    cancelAnimationFrame(this.raf);
  }
  private draw(k: number): void {
    const c = this.el.getContext('2d')!;
    const S = this.size;
    c.clearRect(0, 0, S, S);
    const cx = S / 2;
    const cy = S / 2 + 4;
    const R = S * 0.33;
    const e = 1 - Math.pow(1 - k, 3) * Math.cos(k * 7);
    const pt = (i: number, r: number): [number, number] => {
      const a = -Math.PI / 2 + (i * Math.PI) / 3;
      return [cx + Math.cos(a) * r, cy + Math.sin(a) * r];
    };
    // rings: 25/50/75/100 and the stage cap
    for (const f of [0.25, 0.5, 0.75, 1]) {
      c.beginPath();
      for (let i = 0; i < 6; i++) c.lineTo(...pt(i, R * f));
      c.closePath();
      c.strokeStyle = f === 1 ? '#a85a10' : '#5a2a08';
      c.lineWidth = f === 1 ? 2 : 1;
      c.stroke();
    }
    c.beginPath();
    for (let i = 0; i < 6; i++) c.lineTo(...pt(i, (R * this.cap) / 100));
    c.closePath();
    c.setLineDash([3, 3]);
    c.strokeStyle = '#ffc23a88';
    c.stroke();
    c.setLineDash([]);
    // the bee's shape
    c.beginPath();
    for (let i = 0; i < 6; i++) {
      const v = this.from[i]! + (this.to[i]! - this.from[i]!) * Math.min(1.08, e);
      c.lineTo(...pt(i, (R * v) / 100));
    }
    c.closePath();
    const g = c.createRadialGradient(cx, cy, 0, cx, cy, R);
    g.addColorStop(0, '#fff4a8cc');
    g.addColorStop(1, '#ff9a0acc');
    c.fillStyle = g;
    c.fill();
    c.strokeStyle = '#fff6dc';
    c.lineWidth = 2;
    c.stroke();
    // labels and values
    c.font = 'bold 11px ui-monospace,monospace';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    const blink = Math.floor(performance.now() / 120) & 1;
    for (let i = 0; i < 6; i++) {
      const [x, y] = pt(i, R + 22);
      const fl = this.flash.has(i);
      c.fillStyle = fl && blink ? '#a6f58a' : '#ffe27a';
      c.fillText(STAT_SHORT[STATS[i]!], x, y - 6);
      const v = Math.round(this.from[i]! + (this.to[i]! - this.from[i]!) * Math.min(1, k * 1.3));
      c.fillStyle = fl ? '#a6f58a' : '#fff2d0';
      c.fillText(String(v), x, y + 7);
      if (fl && k < 1) {
        const [px, py] = pt(i, (R * this.to[i]!) / 100);
        c.beginPath();
        c.arc(px, py, 4 + 8 * k, 0, Math.PI * 2);
        c.strokeStyle = `rgba(166,245,138,${1 - k})`;
        c.stroke();
      }
    }
  }
}

/** A white-gold light burst over everything (evolutions, breakthroughs, promotions). */
export function lightBurst(root: HTMLElement): void {
  const b = h('div.burst');
  root.append(b);
  setTimeout(() => b.remove(), 1500);
}

/** An egg drawn in its colour, with speckles. */
export function eggCanvas(hue: number, seed: number, size = 72): HTMLCanvasElement {
  const W = 24;
  const H = 30;
  const c = h('canvas.pix', { width: W, height: H, style: `width:${size}px;height:${Math.round((size * H) / W)}px` }) as HTMLCanvasElement;
  const ctx = c.getContext('2d')!;
  const sh = bodyShades(hue);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const u = (x + 0.5 - W / 2) / (W / 2 - 1);
      const v = (y + 0.5 - H * 0.56) / (H / 2 - 1);
      const vv = v < 0 ? v * 0.82 : v;
      const d = u * u + vv * vv;
      if (d > 1) continue;
      let col = d > 0.82 ? '#2a1004' : sh[1];
      if (d <= 0.82) {
        const lit = -u * 0.5 - v * 0.6;
        col = lit > 0.35 ? sh[3] : lit > 0 ? sh[2] : lit < -0.45 ? sh[0] : sh[1];
        const n = Math.sin(x * 12.9898 + y * 78.233 + seed) * 43758.5453;
        if (n - Math.floor(n) > 0.93) col = sh[0];
      }
      ctx.fillStyle = col;
      ctx.fillRect(x, y, 1, 1);
    }
  return c;
}
