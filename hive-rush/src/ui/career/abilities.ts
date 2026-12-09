/**
 * The abilities screen: four slots, everything your bee has learned, and how many are still out
 * there. Equipping is the decision: four slots, more abilities than fit.
 */
import { ABILITIES, ABILITY, abilityName, hooksFor, learnable, TIER_COLOR } from '../../career/abilities';
import { PERSONALITY } from '../../career/bee';
import { h } from './kit';
import type { CareerUI } from './shell';

export function installAbilities(ui: CareerUI): void {
  ui.learnable = learnable;
  ui.abilityName = abilityName;
  ui.abilityHooks = hooksFor;
  ui.extras.push({ id: 'abilities', label: 'ABILITIES', sub: '', run: () => showAbilities(ui) });
}

export function showAbilities(ui: CareerUI): void {
  const b = ui.bee;
  const slots = h('div.grid', {}, ...Array.from({ length: 4 }, (_, i) => {
    const id = b.equipped[i];
    const a = id ? ABILITY.get(id) : undefined;
    return h('div.card.tile', { style: a ? `box-shadow:inset 0 0 0 2px ${TIER_COLOR[a.tier]},0 0 14px ${TIER_COLOR[a.tier]}55` : 'opacity:.5' }, h('b', {}, a ? a.name : `SLOT ${i + 1}`), a ? a.tier.toUpperCase() : 'empty');
  }));
  const known = ABILITIES.filter((a) => b.abilities.includes(a.id));
  const s = ui.screen(
    ui.topBar(),
    h('h1', {}, 'ABILITIES'),
    h('div.sub', {}, `${known.length}/${ABILITIES.length} discovered · 4 slots. Abilities fire on their own in races.`),
    slots,
    known.length
      ? h('div', { style: 'display:flex;flex-direction:column;gap:6px' }, ...known.map((a) => {
          const on = b.equipped.includes(a.id);
          return h('div.card', { 'data-ability': a.id, style: on ? `box-shadow:inset 0 0 0 2px ${TIER_COLOR[a.tier]},0 0 14px ${TIER_COLOR[a.tier]}55` : '' },
            h('div.kv', {}, h('h2', { style: `color:${TIER_COLOR[a.tier]}` }, a.name), h('span.tag', {}, `${a.tier.toUpperCase()}${a.only ? ` · ${PERSONALITY[a.only].name}` : ''}`)),
            h('div.note', { style: 'margin:3px 0 6px' }, a.desc),
            ui.btn(on ? 'UNEQUIP' : b.equipped.length >= 4 ? 'SLOTS FULL' : 'EQUIP', () => {
              if (on) b.equipped = b.equipped.filter((x) => x !== a.id);
              else if (b.equipped.length < 4) b.equipped.push(a.id);
              ui.save();
              showAbilities(ui);
            }, on ? 'alt' : 'go', undefined, !on && b.equipped.length >= 4),
          );
        }))
      : h('div.card', {}, h('div.note', {}, 'No abilities yet. A perfect training run (a breakthrough) can teach one; so can rivals, story moments and your bee\'s parents.')),
    h('div.card', {}, h('h2', {}, 'STILL OUT THERE'), h('div.note', { style: 'margin-top:4px' }, `${ABILITIES.filter((a) => a.tier === 'common' && !b.abilities.includes(a.id)).length} common · ${ABILITIES.filter((a) => a.tier === 'rare' && !b.abilities.includes(a.id)).length} rare · ${ABILITIES.filter((a) => a.tier === 'legendary' && !b.abilities.includes(a.id)).length} legendary`)),
    ui.btn('BACK', () => ui.showHome(), 'alt'),
  );
  s.dataset.screen = 'abilities';
}
