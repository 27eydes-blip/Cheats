/**
 * HIVE OS: the one high-tech look for every screen. Dark glass panels with thin neon edges,
 * cyan for interface and information, honey amber kept for the brand and the main action,
 * green for good, red for danger. The canvas UI (title, HUD, garage) uses the packed colours;
 * the DOM screens (career, settings, daily, ranks, broadcast) use the CSS variables.
 */
import { packHex } from '../render/color';
import { BLEND_ADD, BLEND_ALPHA, type DisplayList } from '../render/displaylist';

export const HEX = {
  void: '#03060d',
  glass: '#0a1626',
  glass2: '#10223a',
  edge: '#38e1ff',
  edgeDim: '#1b5f80',
  text: '#eaf6ff',
  muted: '#8fb0c8',
  honey: '#ffb21a',
  honeyHi: '#ffd866',
  ok: '#3dffa0',
  bad: '#ff4d6a',
  pink: '#ff5ac8',
};

export const C = {
  void: packHex(HEX.void),
  glass: packHex(HEX.glass),
  glass2: packHex(HEX.glass2),
  edge: packHex(HEX.edge),
  edgeDim: packHex(HEX.edgeDim),
  text: packHex(HEX.text),
  muted: packHex(HEX.muted),
  honey: packHex(HEX.honey),
  honeyHi: packHex(HEX.honeyHi),
  ok: packHex(HEX.ok),
  bad: packHex(HEX.bad),
  white: packHex('#ffffff'),
};

/** chrome to honey: the logo and big headings */
export const CHROME = ['#ffffff', '#e8fbff', '#a8ecff', '#46c2ff', '#ffd866', '#ff9a0a'].map(packHex);
/** cool chrome for big numbers and banners */
export const ICE = ['#ffffff', '#d8f6ff', '#7fdcff', '#38b6ff'].map(packHex);

/** A glass panel: dark translucent fill, a 1 px neon edge and bright corner ticks. */
export function panel(ui: DisplayList, x: number, y: number, w: number, h: number, edge = C.edge, alpha = 200, tick = 3): void {
  x = Math.round(x);
  y = Math.round(y);
  w = Math.round(w);
  h = Math.round(h);
  ui.rect(x, y, w, h, C.glass, BLEND_ALPHA, alpha);
  ui.rect(x, y, w, 1, edge, BLEND_ALPHA, 110);
  ui.rect(x, y + h - 1, w, 1, edge, BLEND_ALPHA, 110);
  ui.rect(x, y, 1, h, edge, BLEND_ALPHA, 110);
  ui.rect(x + w - 1, y, 1, h, edge, BLEND_ALPHA, 110);
  brackets(ui, x, y, w, h, edge, tick);
}

/** Bright corner brackets, the HUD-frame look. */
export function brackets(ui: DisplayList, x: number, y: number, w: number, h: number, col = C.edge, t = 3): void {
  ui.rect(x, y, t, 1, col);
  ui.rect(x, y, 1, t, col);
  ui.rect(x + w - t, y, t, 1, col);
  ui.rect(x + w - 1, y, 1, t, col);
  ui.rect(x, y + h - 1, t, 1, col);
  ui.rect(x, y + h - t, 1, t, col);
  ui.rect(x + w - t, y + h - 1, t, 1, col);
  ui.rect(x + w - 1, y + h - t, 1, t, col);
}

/** The main action: a solid honey bar with chamfered corners and bracket ticks round it. */
export function actionButton(ui: DisplayList, x: number, y: number, w: number, h: number, pulse: number): void {
  const c = 4;
  ui.circle(x + w / 2, y + h / 2, w * 0.55, C.honey, BLEND_ADD, Math.round(18 + 22 * pulse));
  ui.poly([x + c, x + w, x + w, x + w - c, x, x], [y, y, y + h - c, y + h, y + h, y + c], 6, C.honey);
  ui.poly([x + c, x + w, x + w, x, x], [y, y, y + (h >> 1), y + (h >> 1), y + c], 5, C.honeyHi);
  ui.rect(x + c, y, w - c, 1, C.white, BLEND_ALPHA, 170);
  const o = 3 + Math.round(pulse * 2);
  brackets(ui, x - o, y - o, w + o * 2, h + o * 2, C.edge, 5);
}

/** A soft vertical fade (top or bottom) to calm a busy background behind the interface. */
export function fade(ui: DisplayList, W: number, y0: number, y1: number, alphaAtY0: number, alphaAtY1: number, steps = 10): void {
  // bands that tile exactly: overlapping by a pixel doubled the alpha there, which showed as
  // dark lines once the picture was smoothed (Round 42); and fine steps, no visible banding
  const n = Math.max(steps, Math.ceil(Math.abs(y1 - y0) / 8));
  const h = (y1 - y0) / n;
  for (let i = 0; i < n; i++) {
    const a = alphaAtY0 + ((alphaAtY1 - alphaAtY0) * (i + 0.5)) / n;
    const ya = Math.round(y0 + i * h);
    const yb = Math.round(y0 + (i + 1) * h);
    if (yb > ya) ui.rect(0, ya, W, yb - ya, C.void, BLEND_ALPHA, Math.round(a));
  }
}

/** A faint moving scan line and a thin frame of corner brackets round the whole screen. */
export function hudFrame(ui: DisplayList, W: number, H: number, time: number): void {
  const sy = Math.round(((time * 26) % (H + 40)) - 20);
  ui.rect(0, sy, W, 1, C.edge, BLEND_ADD, 34);
  ui.rect(0, sy + 1, W, 2, C.edge, BLEND_ADD, 12);
  brackets(ui, 2, 2, W - 4, H - 4, C.edgeDim, 8);
}

/** Shared DOM style: tokens, the hex-grid backdrop and the glass/neon building blocks. */
export const THEME_CSS = `
:root{--void:${HEX.void};--glass:rgba(10,22,38,.82);--glass2:rgba(16,34,58,.9);--edge:${HEX.edge};--edge-dim:${HEX.edgeDim};--text:${HEX.text};--muted:${HEX.muted};--honey:${HEX.honey};--honey-hi:${HEX.honeyHi};--ok:${HEX.ok};--bad:${HEX.bad};--pink:${HEX.pink};
--ui-font:600 14px/1.3 system-ui,-apple-system,'Segoe UI',Roboto,'Helvetica Neue',sans-serif;--mono:ui-monospace,'SF Mono',Menlo,Consolas,monospace;
--hexbg:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='28' height='48.5' viewBox='0 0 28 48.5'%3E%3Cpath d='M14 0l14 8.08v16.17L14 32.33 0 24.25V8.08z M14 32.33V48.5' fill='none' stroke='%2338e1ff' stroke-opacity='.07' stroke-width='1'/%3E%3C/svg%3E")}
.hx-sheet{position:fixed;inset:0;z-index:30;display:none;align-items:center;justify-content:center;background:rgba(3,6,13,.72);backdrop-filter:blur(3px);-webkit-backdrop-filter:blur(3px);font:var(--ui-font);color:var(--text);padding:env(safe-area-inset-top) 12px env(safe-area-inset-bottom)}
.hx-card{position:relative;width:min(92vw,380px);max-height:86vh;display:flex;flex-direction:column;background:linear-gradient(180deg,var(--glass2),var(--glass)),var(--hexbg);border:1px solid rgba(56,225,255,.45);border-radius:4px;padding:18px 18px 16px;box-shadow:0 0 0 1px rgba(56,225,255,.08),0 0 32px rgba(56,225,255,.14),0 18px 40px rgba(0,0,0,.6);clip-path:polygon(0 0,calc(100% - 14px) 0,100% 14px,100% 100%,14px 100%,0 calc(100% - 14px))}
.hx-card label{font:700 13px var(--mono);letter-spacing:.12em}
.hx-h{margin:0 0 12px;font:800 13px var(--mono);letter-spacing:.28em;color:var(--edge);text-transform:uppercase;display:flex;align-items:center;gap:8px}
.hx-h:before{content:'';width:8px;height:8px;background:var(--edge);box-shadow:0 0 8px var(--edge)}
.hx-btn{display:block;width:100%;margin-top:14px;padding:12px;font:800 15px var(--mono);letter-spacing:.18em;text-transform:uppercase;color:#04101a;background:linear-gradient(180deg,var(--honey-hi),var(--honey));border:0;border-radius:2px;cursor:pointer;box-shadow:0 0 18px rgba(255,178,26,.35);clip-path:polygon(10px 0,100% 0,100% calc(100% - 10px),calc(100% - 10px) 100%,0 100%,0 10px);touch-action:manipulation}
.hx-btn:active{filter:brightness(1.15);transform:translateY(1px)}
`;

let themed = false;
export function ensureTheme(): void {
  if (themed || typeof document === 'undefined') return;
  themed = true;
  const st = document.createElement('style');
  st.textContent = THEME_CSS;
  document.head.append(st);
}
