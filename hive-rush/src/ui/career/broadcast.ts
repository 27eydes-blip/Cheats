/**
 * Race day as a TV broadcast: a LIVE bug, the position tower, the pixel announcer's ticker,
 * ability callouts, the coach-call card (the race freezes until you choose) and the Cheer
 * button. A DOM layer over the canvas; it only touches the DOM when something changes.
 */
import { RIVALS } from '../../sim/race';
import { ord, type CallId, type RaceDay } from '../../career/raceday';
import { ensureStyle, h } from './kit';

const CSS = `
#bcast{position:fixed;inset:0;z-index:22;pointer-events:none;font:700 12px/1.2 var(--mono);color:var(--text);padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)}
#bcast .live{position:absolute;top:calc(env(safe-area-inset-top) + 64px);left:8px;display:flex;gap:4px;align-items:center;letter-spacing:.12em}
#bcast .live b{background:var(--bad);color:#fff;padding:3px 7px;border-radius:1px;box-shadow:0 0 10px rgba(255,77,106,.6);animation:blink 1.2s steps(2) infinite}
#bcast .live span{background:rgba(6,14,26,.82);border:1px solid rgba(56,225,255,.3);padding:2px 7px;border-radius:1px}
@keyframes blink{50%{opacity:.55}}
#bcast .tower{position:absolute;top:calc(env(safe-area-inset-top) + 90px);left:8px;display:flex;flex-direction:column;gap:2px}
#bcast .tower div{display:flex;gap:6px;align-items:center;background:rgba(6,14,26,.8);border-left:1px solid rgba(56,225,255,.35);padding:3px 8px 3px 5px;min-width:96px;transition:transform .3s;letter-spacing:.06em}
#bcast .tower div i{display:inline-block;width:3px;height:12px;box-shadow:0 0 6px currentColor}
#bcast .tower div.me{background:linear-gradient(90deg,var(--edge),rgba(56,225,255,.55));color:#03121c;border-left-color:#fff}
#bcast .tick{position:absolute;left:8px;right:8px;bottom:calc(env(safe-area-inset-bottom) + 96px);text-align:center}
#bcast .tick span{display:inline-block;background:rgba(6,14,26,.88);border:1px solid rgba(56,225,255,.55);border-radius:2px;padding:6px 12px;font-size:13px;letter-spacing:.06em;color:#d8fbff;box-shadow:0 0 14px rgba(56,225,255,.2);animation:pop .3s cubic-bezier(.2,1.6,.4,1)}
#bcast .tick span.drama{color:#fff;border-color:var(--bad);box-shadow:0 0 14px rgba(255,77,106,.35)}
#bcast .tick span.ability{color:var(--ok);border-color:var(--ok);font-size:16px;box-shadow:0 0 16px rgba(61,255,160,.35)}
#bcast .callout{position:absolute;left:50%;top:34%;transform:translate(-50%,-50%);font:900 28px var(--mono);letter-spacing:.08em;color:var(--ok);text-shadow:0 0 4px #000,0 0 18px var(--ok);white-space:nowrap;animation:cpop 1.6s ease-out forwards}
@keyframes cpop{0%{transform:translate(-50%,-50%) scale(.3);opacity:0}15%{transform:translate(-50%,-50%) scale(1.15);opacity:1}75%{opacity:1}100%{transform:translate(-50%,-60%) scale(1);opacity:0}}
@keyframes pop{from{transform:scale(.3);opacity:0}to{transform:none;opacity:1}}
#bcast .cheer{position:absolute;right:12px;bottom:calc(env(safe-area-inset-bottom) + 20px);pointer-events:auto;width:82px;height:82px;border-radius:50%;border:2px solid #ffc0ea;background:radial-gradient(circle at 50% 35%,#ff9ad8,var(--pink) 60%,#8a1a6a);color:#fff;font:900 14px var(--mono);letter-spacing:.1em;text-shadow:0 0 6px #6a0a4a;box-shadow:0 0 0 4px rgba(255,90,200,.18),0 0 24px rgba(255,90,200,.6);animation:pulse 1s ease-in-out infinite;touch-action:manipulation}
@keyframes pulse{50%{transform:scale(1.07)}}
#bcast .card{position:absolute;left:50%;bottom:calc(env(safe-area-inset-bottom) + 18px);transform:translateX(-50%);width:min(94vw,400px);pointer-events:auto;background:linear-gradient(180deg,rgba(16,34,58,.96),rgba(8,18,32,.96));border:1px solid rgba(56,225,255,.55);border-radius:3px;box-shadow:0 0 30px rgba(56,225,255,.2),0 14px 30px rgba(0,0,0,.6);padding:12px;animation:pop .3s cubic-bezier(.2,1.6,.4,1);clip-path:polygon(0 0,calc(100% - 12px) 0,100% 12px,100% 100%,12px 100%,0 calc(100% - 12px))}
#bcast .card h3{margin:0 0 4px;color:var(--edge);font:900 15px var(--mono);text-align:center;letter-spacing:.16em;text-transform:uppercase}
#bcast .card p{margin:0 0 8px;text-align:center;color:var(--muted);font:500 12px/1.35 system-ui,sans-serif}
#bcast .card button{display:block;width:100%;margin-top:7px;padding:10px 8px;font:800 14px var(--mono);letter-spacing:.12em;text-transform:uppercase;color:var(--text);background:linear-gradient(180deg,rgba(28,56,88,.95),rgba(12,26,44,.95));border:1px solid rgba(56,225,255,.5);border-radius:2px;touch-action:manipulation;cursor:pointer;clip-path:polygon(8px 0,100% 0,100% calc(100% - 8px),calc(100% - 8px) 100%,0 100%,0 8px)}
#bcast .card button:active{filter:brightness(1.3)}
#bcast .card button small{display:block;font:500 11px system-ui,sans-serif;letter-spacing:0;text-transform:none;color:var(--muted);margin-top:2px}
#bcast .freeze{position:absolute;inset:0;background:rgba(3,6,13,.55);backdrop-filter:saturate(.5)}
#bcast .tag{position:absolute;top:calc(env(safe-area-inset-top) + 64px);right:8px;background:rgba(6,14,26,.82);border:1px solid rgba(56,225,255,.3);padding:2px 7px;border-radius:1px;letter-spacing:.1em}
#bcast .bars:before,#bcast .bars:after{content:'';position:absolute;left:0;right:0;height:7vh;background:#000}
#bcast .bars:before{top:0}#bcast .bars:after{bottom:0}
`;

let styled = false;

export class Broadcast {
  readonly el: HTMLElement;
  private readonly tower: HTMLElement;
  private readonly tick: HTMLElement;
  private readonly cheerBtn: HTMLElement;
  private readonly cam: HTMLElement;
  private readonly bars: HTMLElement;
  private card: HTMLElement | null = null;
  private order = '';
  private lineN = 0;
  private firedN = 0;
  private rivalN = 0;
  private lineAt = 0;

  constructor(
    private readonly day: RaceDay,
    private readonly onAnswer: (id: CallId) => void,
    private readonly onCheer: () => void,
    readonly replay = false,
  ) {
    if (!styled) {
      styled = true;
      ensureStyle();
      const st = document.createElement('style');
      st.textContent = CSS;
      document.head.append(st);
    }
    this.bars = h('div.bars', { style: 'position:absolute;inset:0;display:none' });
    this.tower = h('div.tower');
    this.tick = h('div.tick');
    this.cam = h('span', {}, 'CAM 1');
    this.cheerBtn = h('button.cheer', {
      onclick: (e: Event) => {
        e.stopPropagation();
        this.onCheer();
      },
      onpointerdown: (e: Event) => e.stopPropagation(),
    }, 'CHEER!');
    this.cheerBtn.style.display = 'none';
    this.el = h('div#bcast', {},
      this.bars,
      h('div.live', {}, h('b', {}, replay ? 'REPLAY' : 'LIVE'), h('span', {}, `${day.plan.name.toUpperCase()}`), this.cam),
      this.tower,
      this.tick,
      this.cheerBtn,
    );
    document.body.append(this.el);
  }

  destroy(): void {
    this.el.remove();
  }

  setShot(name: string, bars: boolean): void {
    this.cam.textContent = name;
    this.bars.style.display = bars ? 'block' : 'none';
  }

  /** Per frame: cheap checks, DOM only on change. */
  update(): void {
    const d = this.day;
    const r = d.race;
    // the tower
    const ent: { name: string; s: number; me: boolean; color: string }[] = [{ name: d.bee.name, s: r.zipS, me: true, color: '#ffc23a' }];
    for (let i = 0; i < RIVALS; i++) ent.push({ name: d.plan.field[i]!.name, s: r.rivalS[i]!, me: false, color: d.plan.field[i]!.color });
    ent.sort((a, b) => b.s - a.s);
    const key = ent.map((e) => e.name).join();
    if (key !== this.order) {
      this.order = key;
      this.tower.replaceChildren(...ent.map((e, i) => h(e.me ? 'div.me' : 'div', {}, h('i', { style: `background:${e.color}` }), `${i + 1} ${e.name}`)));
    }
    // the announcer
    if (d.lines.length > this.lineN) {
      const l = d.lines[d.lines.length - 1]!;
      this.lineN = d.lines.length;
      this.tick.replaceChildren(h(`span.${l.kind}`, {}, l.text));
      this.lineAt = performance.now();
    } else if (this.lineAt && performance.now() - this.lineAt > 3200) {
      this.tick.replaceChildren();
      this.lineAt = 0;
    }
    // ability callouts
    while (d.fired.length > this.firedN) {
      const f = d.fired[this.firedN++]!;
      const c = h('div.callout', {}, `${f.name.toUpperCase()}!`);
      this.el.append(c);
      setTimeout(() => c.remove(), 1700);
    }
    while (d.rivalFired.length > this.rivalN) {
      const f = d.rivalFired[this.rivalN++]!;
      const c = h('div.callout', { style: `color:${d.plan.field[f.who]!.color};font-size:22px;top:26%;text-shadow:3px 3px 0 #1a0802` }, `${d.plan.field[f.who]!.name}: ${f.name.toUpperCase()}!`);
      this.el.append(c);
      setTimeout(() => c.remove(), 1700);
    }
    this.cheerBtn.style.display = !this.replay && d.canCheer && !d.pending ? 'block' : 'none';
    // the coach's call
    if (d.pending && !this.card && !this.replay) this.showCard();
    if (!d.pending && this.card) {
      this.card.remove();
      this.card = null;
    }
  }

  private showCard(): void {
    const d = this.day;
    const c = d.pending!;
    const pct = Math.round(d.callChance() * 100);
    this.card = h('div', {},
      h('div.freeze'),
      h('div.card', { onpointerdown: (e: Event) => e.stopPropagation() },
        h('h3', {}, `COACH'S CALL ${c.idx + 1}/3 · ${c.title}`),
        h('p', {}, `${ord(d.race.place)} place · ${Math.round(d.race.progress * 100)}% done · ${d.bee.name} carries out calls ${pct}% of the time (Smarts + bond)`),
        ...c.options.map((o) => h('button', {
          'data-call': o.id,
          onclick: (e: Event) => {
            e.stopPropagation();
            this.onAnswer(o.id);
          },
        }, o.label, h('small', {}, o.hint))),
      ),
    );
    this.el.append(this.card);
  }
}
