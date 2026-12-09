/**
 * Legacy: retire your bee into the Hall of Legends, pass one ability, a head start and a trace of
 * colour to the next egg, and browse the gallery of every bee you raised.
 */
import { PERSONALITY, STAGES, STATS, STAT_LABEL } from '../../career/bee';
import { legacyHead, retire, type Legend } from '../../career/career';
import { ABILITY, abilityName, TIER_COLOR } from '../../career/abilities';
import { LEAGUES } from '../../career/leagues';
import { beeOf, h, lightBurst } from './kit';
import { paint, type CareerUI } from './shell';
import { confetti } from './leagues';

/** races before a bee may retire (a career, not a whim) */
export const RETIRE_AFTER = 4;

export function installLegacy(ui: CareerUI): void {
  ui.extras.push({ id: 'hall', label: 'HALL OF LEGENDS', sub: '', cls: 'alt', run: () => showHall(ui) });
  ui.retire = () => showRetire(ui);
}

/** a gold-framed portrait */
export function portrait(L: Pick<Legend, 'hue' | 'stage'>, size = 84): HTMLElement {
  const cv = h('canvas.pix', { width: 1, height: 1, style: `width:${size - 20}px` }) as HTMLCanvasElement;
  paint(cv, beeOf(L, 30, 0.35, null, 'joy'));
  return h('div', { style: `width:${size}px;height:${size}px;display:flex;align-items:center;justify-content:center;background:radial-gradient(#5a2a08,#2a1004);border:4px solid #ffd23a;box-shadow:0 0 0 2px #8a5a10,inset 0 0 0 2px #fff6a8;flex:none` }, cv);
}

function legendCard(L: Legend): HTMLElement {
  return h('div.card', { style: 'display:flex;gap:10px;align-items:center', 'data-legend': L.name },
    portrait(L),
    h('div', { style: 'flex:1;min-width:0' },
      h('h2', { style: 'margin:0' }, `${L.crown ? '♛ ' : ''}${L.name}`),
      h('div.note', {}, `GEN ${L.gen} · ${PERSONALITY[L.personality].name} · ${STAGES[L.stage]} · ${L.weeks} weeks`),
      h('div.note', {}, `${L.record.wins} wins · ${L.record.podiums} podiums · ${L.record.races} races · reached the ${LEAGUES[L.league]!.short}`),
      L.record.trophies.length ? h('div.note', { style: 'color:#ffd84a' }, `🏆 ${L.record.trophies.join(' · ')}`) : null,
      L.abilities.length ? h('div.note', {}, ...L.abilities.map((a, i) => h('span', { style: `color:${TIER_COLOR[ABILITY.get(a)?.tier ?? 'common']}` }, `${i ? ' · ' : ''}${abilityName(a)}`))) : null,
    ),
  );
}

export function showHall(ui: CareerUI): void {
  const c = ui.career;
  const b = c.bee;
  const can = !!b && b.record.races >= RETIRE_AFTER;
  const s = ui.screen(
    ui.topBar(),
    h('h1', {}, 'HALL OF LEGENDS'),
    h('div.sub', {}, c.hall.length ? `${c.hall.length} legend${c.hall.length > 1 ? 's' : ''} of your hive${c.flags.crowns ? `, ${c.flags.crowns} crown${c.flags.crowns > 1 ? 's' : ''}` : ''}.` : 'Empty for now. When your bee retires, its portrait hangs here forever, and its legacy hatches into the next egg.'),
    ...[...c.hall].reverse().map(legendCard),
    b ? ui.btn(`RETIRE ${b.name}`, () => showRetire(ui), can ? '' : 'alt', can ? `pass on a legacy: +${legacyHead(c)} to every stat` : `after ${RETIRE_AFTER} races (${b.record.races} so far)`, !can) : null,
    ui.btn('BACK', () => ui.showHome(), 'alt'),
  );
  s.dataset.screen = 'hall';
}

export function showRetire(ui: CareerUI): void {
  const c = ui.career;
  const b = ui.bee;
  let pick: string | null = b.equipped[0] ?? b.abilities[0] ?? null;
  const tiles = b.abilities.map((a) => {
    const t = h('div.card.tile', { 'data-pass': a, style: `cursor:pointer;color:${TIER_COLOR[ABILITY.get(a)?.tier ?? 'common']}` }, h('b', {}, abilityName(a)), ABILITY.get(a)?.tier.toUpperCase() ?? '');
    t.addEventListener('click', () => {
      pick = a;
      for (const x of s.querySelectorAll('[data-pass]')) x.classList.toggle('sel', x === t);
    });
    return t;
  });
  const best = [...STATS].sort((x, y) => b.stats[y] - b.stats[x])[0]!;
  const s = ui.screen(
    ui.topBar(),
    h('h1', {}, `RETIRE ${b.name}?`),
    h('div', { style: 'display:flex;justify-content:center' }, portrait(b, 110)),
    h('div.sub', {}, `${b.name} hangs up his racing wings and takes his place in the Hall of Legends. His best: ${STAT_LABEL[best]} ${b.stats[best]}. ${b.record.wins} wins in ${b.record.races} races.`),
    h('div.card', {},
      h('h2', {}, 'THE LEGACY'),
      h('div.note', {}, `The next egg hatches with +${legacyHead(c)} to every stat, a trace of ${b.name}'s colour, and one ability of your choice:`),
      tiles.length ? h('div.grid3', { style: 'margin-top:6px' }, ...tiles) : h('div.note', {}, '(no abilities learned to pass on)'),
    ),
    h('div.bubble', {}, b.personality === 'hothead' ? 'Retire? ...Fine. But my kid beats VEX. Promise.' : b.personality === 'calm' ? 'It was a good flight, coach.' : b.personality === 'showoff' ? 'Make sure the portrait gets my good side.' : b.personality === 'clever' ? 'I already wrote my kid a map.' : 'I never quit. I\'m just... passing it on.'),
    ui.btn(`RETIRE ${b.name}`, () => doRetire(ui, pick), 'go'),
    ui.btn('NOT YET', () => ui.showHome(), 'alt'),
  );
  s.dataset.screen = 'retire';
  tiles[0]?.classList.add('sel');
}

function doRetire(ui: CareerUI, ability: string | null): void {
  const c = ui.career;
  const L = retire(c, ability);
  ui.save();
  const s = ui.screen(
    h('div', { style: 'height:12px' }),
    h('h1', {}, 'A LEGEND'),
    h('div', { style: 'display:flex;justify-content:center' }, portrait(L, 140)),
    h('div.sub', {}, `${L.name}'s portrait now hangs in the Hall of Legends.`),
    legendCard(L),
    c.legacy?.ability ? h('div.note', { style: 'text-align:center;color:#a6f58a' }, `Passing on: ${abilityName(c.legacy.ability)} · +${c.legacy.head} to every stat`) : h('div.note', { style: 'text-align:center' }, `Passing on: +${c.legacy?.head ?? 0} to every stat`),
    ui.btn('THE NEXT GENERATION', () => ui.showHatch(), 'go'),
  );
  s.dataset.screen = 'legend';
  lightBurst(ui.root);
  confetti(ui.root, 40);
  ui.host.sfx('great');
}
