/**
 * A story moment: a portrait of who is in it, the scene, the choices, and what came of it.
 */
import { rivalDef } from '../../career/rivals';
import { abilityName } from '../../career/abilities';
import { takeAction } from '../../career/career';
import { answerEvent, eventById, gainText } from '../../career/story';
import { beeOf, h, lightBurst } from './kit';
import { paint, type CareerUI } from './shell';

export function showEvent(ui: CareerUI, back: () => void): void {
  const c = ui.career;
  const e = eventById(c.event ?? '');
  if (!e) return back();
  const col = e.who && e.who !== 'AURA' ? rivalDef(e.who).color : e.who === 'AURA' ? '#ffd84a' : '#ffc23a';
  const s = ui.screen(
    ui.topBar(),
    h('div.sub', { style: `letter-spacing:2px;color:${col}` }, e.who ? `STORY · ${e.who}` : 'STORY'),
    h('h1', {}, e.title),
    h('div.card', { style: `border-color:${col}` }, h('div', { style: 'line-height:1.5' }, e.text(c))),
    ...e.choices(c).map((ch, i) => {
      const btn = ui.btn(ch.label, () => resolve(ui, i, back), i ? '' : 'go', ch.hint);
      btn.dataset.choice = String(i);
      return btn;
    }),
  );
  s.dataset.screen = 'event';
}

function resolve(ui: CareerUI, i: number, back: () => void): void {
  const c = ui.career;
  const e = eventById(c.event ?? '')!;
  const prev = { ...ui.bee.stats };
  const out = answerEvent(c, i);
  if (!out) return back();
  const b = ui.bee;
  if (out.pollen) {
    ui.host.wallet().pollen += out.pollen;
    ui.host.saveWallet();
  }
  if (out.usedAction) takeAction(c, { kind: 'event', gains: out.gains, mood: b.mood, bond: b.bond, fatigue: b.fatigue, line: e.title, injured: out.injured, learned: out.learned });
  ui.save();
  const spr = h('canvas.pix', { width: 1, height: 1, style: 'width:64px;align-self:center' }) as HTMLCanvasElement;
  paint(spr, beeOf(b, 22, 0.3, ui.host.skin(), out.injured ? 'wide' : 'smile'));
  const g = gainText(Object.fromEntries(Object.keys(prev).map((k) => [k, b.stats[k as keyof typeof prev] - prev[k as keyof typeof prev]])));
  const s = ui.screen(
    ui.topBar(),
    h('h1', {}, e.title),
    h('div.card', {}, h('div', { style: 'line-height:1.5' }, out.text)),
    spr,
    out.say ? h('div.bubble', {}, out.say) : null,
    g ? h('div.sub.up', {}, g) : null,
    out.learned ? h('div.card', { style: 'text-align:center;border-color:#a6f58a' }, h('h2', { style: 'color:#a6f58a' }, `NEW ABILITY: ${abilityName(out.learned)}`)) : null,
    out.pollen ? h('div.sub', { style: 'color:#ffd84a' }, `✿ +${out.pollen}`) : null,
    out.injured ? h('div.sub', { style: 'color:#ff6a4a' }, 'INJURED: training and sparring are off until next week.') : null,
    out.usedAction ? h('div.note', { style: 'text-align:center' }, 'That took one of this week\'s actions.') : null,
    ui.btn('NEXT', back, 'go'),
  );
  s.dataset.screen = 'eventresult';
  if (out.learned) lightBurst(ui.root);
  ui.host.sfx(out.learned ? 'great' : out.injured ? 'bad' : 'good');
}
