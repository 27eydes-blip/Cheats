/**
 * The career screens' kit: the honey style sheet, a tiny element builder, pixel sprites drawn
 * into DOM canvases (the same painter as the race, so your bee looks the same everywhere), the
 * hexagon stat chart and the evolution light burst.
 */
import type { Sprite } from '../../render/displaylist';
import { bee as beeSprite, larva, type BeeLook } from '../../render/sprites';
import { skinLook, type Skin } from '../../skins';
import { ensureTheme } from '../theme';
import { bodyShades, STAT_SHORT, STATS, type Bee, type Stats } from '../../career/bee';

const CSS = `
#career{position:fixed;inset:0;z-index:25;display:none;flex-direction:column;align-items:center;background:radial-gradient(ellipse at 50% -10%,rgba(56,225,255,.16),transparent 55%),radial-gradient(ellipse at 50% 120%,rgba(255,178,26,.10),transparent 50%),var(--hexbg),linear-gradient(180deg,#071122,#03060d 70%);font:var(--ui-font);color:var(--text);padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left);box-sizing:border-box;-webkit-user-select:none;user-select:none;touch-action:manipulation;overflow:hidden}
#career:before{content:'';position:absolute;inset:0;pointer-events:none;background:repeating-linear-gradient(0deg,rgba(255,255,255,.018) 0 1px,transparent 1px 3px)}
#career *{box-sizing:border-box}
#career .scr{position:relative;flex:1;min-height:0;width:100%;max-width:440px;display:flex;flex-direction:column;padding:10px 12px 14px;gap:10px;overflow-y:auto;touch-action:pan-y;animation:cin .22s ease-out}
@keyframes cin{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:none}}
#career h1{margin:2px 0 0;font:900 24px/1.1 var(--mono);color:#fff;letter-spacing:.14em;text-align:center;text-transform:uppercase;text-shadow:0 0 14px rgba(56,225,255,.55)}
#career h2{margin:0;font:800 12px var(--mono);color:var(--edge);letter-spacing:.22em;text-transform:uppercase;display:flex;align-items:center;gap:7px}
#career h2:before{content:'';flex:none;width:6px;height:6px;background:var(--edge);box-shadow:0 0 6px var(--edge)}
#career .sub{color:var(--muted);font-size:13px;font-weight:500;text-align:center}
#career .row{display:flex;gap:8px;align-items:center}
#career .grid{display:grid;grid-template-columns:1fr 1fr;gap:8px}
#career .grid3{display:grid;grid-template-columns:1fr 1fr 1fr;gap:6px}
#career .card{position:relative;background:linear-gradient(180deg,var(--glass2),var(--glass));border:1px solid rgba(56,225,255,.28);border-radius:3px;padding:11px 12px;box-shadow:inset 0 1px 0 rgba(255,255,255,.05),0 8px 24px rgba(0,0,0,.35);clip-path:polygon(0 0,calc(100% - 10px) 0,100% 10px,100% 100%,10px 100%,0 calc(100% - 10px))}
#career .card:before{content:'';position:absolute;left:0;top:0;width:14px;height:2px;background:var(--edge);box-shadow:0 0 6px var(--edge)}
#career .btn{position:relative;display:block;width:100%;padding:12px 10px;font:800 15px var(--mono);letter-spacing:.14em;text-transform:uppercase;color:var(--text);background:linear-gradient(180deg,rgba(26,52,82,.95),rgba(12,26,44,.95));border:1px solid rgba(56,225,255,.45);border-radius:2px;box-shadow:inset 0 0 0 1px rgba(56,225,255,.06),0 0 14px rgba(56,225,255,.08);cursor:pointer;touch-action:manipulation;clip-path:polygon(9px 0,100% 0,100% calc(100% - 9px),calc(100% - 9px) 100%,0 100%,0 9px);transition:filter .12s,transform .12s}
#career .btn:hover{filter:brightness(1.18)}
#career .btn:active{transform:translateY(1px);filter:brightness(1.3)}
#career .btn.alt{color:var(--muted);background:rgba(10,22,38,.7);border-color:rgba(143,176,200,.3);box-shadow:none}
#career .btn.go{color:#03121c;background:linear-gradient(180deg,#8ff4ff,var(--edge));border-color:#c8fbff;box-shadow:0 0 18px rgba(56,225,255,.4)}
#career .btn.red{color:#fff;background:linear-gradient(180deg,#ff7a90,var(--bad));border-color:#ffc0cb;box-shadow:0 0 16px rgba(255,77,106,.35)}
#career .btn[disabled]{filter:grayscale(1) brightness(.55);cursor:default}
#career .btn small{display:block;font:500 11px/1.3 system-ui,sans-serif;letter-spacing:.02em;text-transform:none;opacity:.8;margin-top:3px}
#career .tile{position:relative;padding:8px 6px;text-align:center;font-size:12px}
#career .tile b{display:block;font-size:13px;margin-bottom:2px}
#career .tag{display:inline-block;padding:2px 7px;border-radius:2px;background:rgba(56,225,255,.1);border:1px solid rgba(56,225,255,.35);color:var(--edge);font:700 10px var(--mono);letter-spacing:.14em;text-transform:uppercase}
#career .bar{height:6px;background:rgba(255,255,255,.07);border-radius:1px;overflow:hidden;flex:1;box-shadow:inset 0 0 0 1px rgba(56,225,255,.12)}
#career .bar i{display:block;height:100%;background:linear-gradient(90deg,var(--edge),#b8f6ff);box-shadow:0 0 8px var(--edge);transition:width .6s}
#career .kv{display:flex;justify-content:space-between;gap:8px;font-size:12px}
#career .kv > span:first-child{color:var(--muted);font-family:var(--mono);letter-spacing:.06em}
#career .pix{image-rendering:pixelated;image-rendering:crisp-edges}
#career .bubble{position:relative;background:rgba(8,20,34,.94);color:var(--text);border:1px solid var(--edge);border-radius:3px;padding:7px 11px;font:600 13px system-ui,sans-serif;box-shadow:0 0 14px rgba(56,225,255,.25);max-width:90%;align-self:center;animation:pop .3s cubic-bezier(.2,1.6,.4,1)}
#career .bubble:after{content:'';position:absolute;left:50%;bottom:-7px;margin-left:-6px;border:6px solid transparent;border-top-color:var(--edge);border-bottom:0}
@keyframes pop{from{transform:scale(.3);opacity:0}to{transform:none;opacity:1}}
#career .top{display:flex;justify-content:space-between;align-items:center;font:700 11px var(--mono);letter-spacing:.12em;text-transform:uppercase;gap:6px;padding:7px 10px;color:var(--muted);background:rgba(8,18,32,.75);border:1px solid rgba(56,225,255,.2);border-radius:2px}
#career .top > *:first-child{color:var(--text)}
#career .pollen{color:var(--honey-hi)}
#career .grade{font:900 76px/1 var(--mono);text-align:center;text-shadow:0 0 22px currentColor;animation:pop .5s cubic-bezier(.2,1.6,.4,1)}
#career .burst{position:fixed;inset:0;pointer-events:none;background:radial-gradient(circle,#ffffff 0,#8ff4ff 16%,rgba(56,225,255,0) 60%);animation:burst 1.4s ease-out forwards;z-index:40}
@keyframes burst{0%{opacity:0;transform:scale(.2)}25%{opacity:1;transform:scale(1.2)}100%{opacity:0;transform:scale(2.4)}}
#career .shake{animation:shk .5s}
@keyframes shk{0%,100%{transform:none}20%{transform:translateX(-4px) rotate(-3deg)}40%{transform:translateX(4px) rotate(3deg)}60%{transform:translateX(-3px)}80%{transform:translateX(3px)}}
#career .float{animation:flt 2.4s ease-in-out infinite}
@keyframes flt{50%{transform:translateY(-6px)}}
#career .up{color:var(--ok)}
#career .down{color:var(--bad)}
#career input[type=text]{width:100%;padding:11px;font:800 18px var(--mono);text-align:center;text-transform:uppercase;letter-spacing:.25em;border:1px solid var(--edge);border-radius:2px;background:rgba(3,10,20,.9);color:#fff;box-shadow:0 0 14px rgba(56,225,255,.2),inset 0 0 12px rgba(56,225,255,.08);outline:none;user-select:text;-webkit-user-select:text}
#career .sel{clip-path:none!important;outline:2px solid var(--honey);outline-offset:2px;box-shadow:0 0 18px rgba(255,178,26,.45)}
#career .callout{position:fixed;left:50%;top:38%;transform:translate(-50%,-50%);z-index:41;font:900 26px var(--mono);letter-spacing:.1em;color:#fff;text-shadow:0 0 18px var(--edge);white-space:nowrap;animation:pop .4s cubic-bezier(.2,1.6,.4,1)}
#career .note{font-size:12px;font-weight:500;color:var(--muted)}
#career .list > *{margin-bottom:6px}
#career .stage{display:flex;justify-content:space-between;font:700 10px var(--mono);letter-spacing:.08em;color:#4d6a82}
#career .stage span.on{color:var(--edge);text-shadow:0 0 6px var(--edge)}
`;

let styled = false;
export function ensureStyle(): void {
  ensureTheme();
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
      c.strokeStyle = f === 1 ? 'rgba(56,225,255,.55)' : 'rgba(56,225,255,.16)';
      c.lineWidth = 1;
      c.stroke();
    }
    c.beginPath();
    for (let i = 0; i < 6; i++) c.lineTo(...pt(i, (R * this.cap) / 100));
    c.closePath();
    c.setLineDash([3, 3]);
    c.strokeStyle = 'rgba(255,178,26,.6)';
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
    g.addColorStop(0, 'rgba(180,250,255,.75)');
    g.addColorStop(1, 'rgba(56,225,255,.38)');
    c.fillStyle = g;
    c.fill();
    c.shadowColor = '#38e1ff';
    c.shadowBlur = 10;
    c.strokeStyle = '#d8fbff';
    c.lineWidth = 2;
    c.stroke();
    c.shadowBlur = 0;
    // labels and values
    c.font = '700 11px ui-monospace,Menlo,monospace';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    const blink = Math.floor(performance.now() / 120) & 1;
    for (let i = 0; i < 6; i++) {
      const [x, y] = pt(i, R + 22);
      const fl = this.flash.has(i);
      c.fillStyle = fl && blink ? '#3dffa0' : '#8fb0c8';
      c.fillText(STAT_SHORT[STATS[i]!], x, y - 6);
      const v = Math.round(this.from[i]! + (this.to[i]! - this.from[i]!) * Math.min(1, k * 1.3));
      c.fillStyle = fl ? '#3dffa0' : '#eaf6ff';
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
