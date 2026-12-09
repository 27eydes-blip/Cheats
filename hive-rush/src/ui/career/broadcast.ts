/**
 * Race day as a TV broadcast: a LIVE bug, the position tower, the pixel announcer's ticker,
 * ability callouts, the coach-call card (the race freezes until you choose) and the Cheer
 * button. A DOM layer over the canvas; it only touches the DOM when something changes.
 */
import { RIVALS } from '../../sim/race';
import { ord, type CallId, type RaceDay } from '../../career/raceday';
import { ensureStyle, h } from './kit';

const CSS = `
#bcast{position:fixed;inset:0;z-index:22;pointer-events:none;font:bold 12px/1.2 ui-monospace,Menlo,Consolas,monospace;color:#fff2d0;padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)}
#bcast .live{position:absolute;top:calc(env(safe-area-inset-top) + 64px);left:8px;display:flex;gap:6px;align-items:center}
#bcast .live b{background:#ff2a2a;color:#fff;padding:2px 6px;border-radius:4px;letter-spacing:1px;animation:blink 1.2s steps(2) infinite}
#bcast .live span{background:#1a0802cc;padding:2px 6px;border-radius:4px}
@keyframes blink{50%{opacity:.55}}
#bcast .tower{position:absolute;top:calc(env(safe-area-inset-top) + 88px);left:8px;display:flex;flex-direction:column;gap:2px}
#bcast .tower div{display:flex;gap:5px;align-items:center;background:#1a0802cc;padding:2px 7px 2px 4px;border-radius:4px;min-width:92px;transition:transform .3s}
#bcast .tower div i{display:inline-block;width:4px;height:12px;border-radius:2px}
#bcast .tower div.me{background:#ff9a0a;color:#1a0802}
#bcast .tick{position:absolute;left:8px;right:8px;bottom:calc(env(safe-area-inset-bottom) + 96px);text-align:center}
#bcast .tick span{display:inline-block;background:#1a0802dd;border:2px solid #ffc23a;border-radius:8px;padding:5px 10px;font-size:14px;color:#ffe27a;animation:pop .3s cubic-bezier(.2,1.6,.4,1)}
#bcast .tick span.drama{color:#fff;border-color:#ff5a3a}
#bcast .tick span.ability{color:#a6f58a;border-color:#a6f58a;font-size:18px}
#bcast .callout{position:absolute;left:50%;top:34%;transform:translate(-50%,-50%);font-size:30px;color:#a6f58a;text-shadow:3px 3px 0 #1a0802,0 0 18px #a6f58a;white-space:nowrap;animation:cpop 1.6s ease-out forwards}
@keyframes cpop{0%{transform:translate(-50%,-50%) scale(.3);opacity:0}15%{transform:translate(-50%,-50%) scale(1.15);opacity:1}75%{opacity:1}100%{transform:translate(-50%,-60%) scale(1);opacity:0}}
@keyframes pop{from{transform:scale(.3);opacity:0}to{transform:none;opacity:1}}
#bcast .cheer{position:absolute;right:12px;bottom:calc(env(safe-area-inset-bottom) + 20px);pointer-events:auto;width:84px;height:84px;border-radius:50%;border:3px solid #1a0802;background:radial-gradient(#ff9ad0,#ff3a8a);color:#fff;font:bold 15px ui-monospace,monospace;text-shadow:1px 1px 0 #7a0a3a;box-shadow:0 5px 0 #7a0a3a,0 0 20px #ff7ab8;animation:pulse 1s ease-in-out infinite;touch-action:manipulation}
@keyframes pulse{50%{transform:scale(1.07)}}
#bcast .card{position:absolute;left:50%;bottom:calc(env(safe-area-inset-bottom) + 18px);transform:translateX(-50%);width:min(94vw,400px);pointer-events:auto;background:linear-gradient(#5a2400,#2a0e02);border:3px solid #1a0802;box-shadow:0 0 0 2px #ff9a0a,0 6px 0 #1a0802;border-radius:12px;padding:10px;animation:pop .3s cubic-bezier(.2,1.6,.4,1)}
#bcast .card h3{margin:0 0 2px;color:#ffc23a;font-size:17px;text-align:center;letter-spacing:1px}
#bcast .card p{margin:0 0 8px;text-align:center;color:#e8c48a;font-size:11px}
#bcast .card button{display:block;width:100%;margin-top:6px;padding:9px 8px;font:bold 15px ui-monospace,monospace;color:#fff;background:linear-gradient(#ffc23a 50%,#ff9a0a 50%);border:2px solid #1a0802;border-radius:9px;box-shadow:0 4px 0 #a84400;text-shadow:1px 1px 0 #7a3000;touch-action:manipulation;cursor:pointer}
#bcast .card button small{display:block;font-size:10px;font-weight:normal;opacity:.9}
#bcast .freeze{position:absolute;inset:0;background:#1a080288}
#bcast .tag{position:absolute;top:calc(env(safe-area-inset-top) + 64px);right:8px;background:#1a0802cc;padding:2px 6px;border-radius:4px}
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
