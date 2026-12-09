/**
 * Race day screens: the pre-race (field, track, weather, strategy), the race itself (the scene
 * and the broadcast), and the post-race (result, best-moment replay, rewards, standings and
 * Coach's Notes).
 */
import { rating, say, STAT_LABEL, STATS, type Stat } from '../../career/bee';
import { closeSeason, recordRace } from '../../career/career';
import { settleDuel } from '../../career/story';
import { LEAGUES, planRace, POINTS, PURSE } from '../../career/leagues';
import { coachNotes, ord, RaceDay, STRATEGIES, STRATEGY_IDS, type RacePlan } from '../../career/raceday';
import type { Strategy } from '../../career/rivals';
import { RIVALS } from '../../sim/race';
import { SEGMENTS } from '../../world/track';
import { h, lightBurst } from './kit';
import type { CareerUI } from './shell';

const STRAT_FOR: Record<string, Strategy> = { hothead: 'front', calm: 'draft', showoff: 'front', clever: 'draft', scrappy: 'brawler' };

export function showPreRace(ui: CareerUI): void {
  const c = ui.career;
  const b = ui.bee;
  const plan = planRace(c);
  const L = LEAGUES[c.league]!;
  let strat: Strategy = (c.season.strategy as Strategy) || STRAT_FOR[b.personality] || 'draft';
  const spaces = SEGMENTS.filter((g) => g.open && g.start < plan.length).map((g) => g.name ?? g.kind.toUpperCase());
  const forks = SEGMENTS.filter((g) => g.fork && g.start + g.len * 0.5 < plan.length).length;
  const top2 = (st: Record<Stat, number>): string => [...STATS].sort((x, y) => st[y] - st[x]).slice(0, 2).map((k) => `${STAT_LABEL[k].slice(0, 3)} ${st[k]}`).join(' · ');
  const tiles = STRATEGY_IDS.map((id) => {
    const t = h('div.card.tile', {
      'data-strategy': id,
      onclick: () => {
        strat = id;
        ui.host.sfx('tap');
        sync();
      },
    }, h('b', {}, STRATEGIES[id].name), h('div.note', {}, STRATEGIES[id].blurb), h('div.note', { style: 'color:#a6f58a' }, STRATEGIES[id].good));
    return t;
  });
  const sync = (): void => tiles.forEach((t, i) => t.classList.toggle('sel', STRATEGY_IDS[i] === strat));
  sync();
  const row = (name: string, color: string, ovr: number, extra: string, me = false): HTMLElement =>
    h('div.kv', { style: `padding:3px 0;border-bottom:1px solid #3a1604;${me ? 'color:#ffc23a' : ''}` }, h('span', {}, h('i', { style: `display:inline-block;width:8px;height:8px;border-radius:2px;background:${color};margin-right:5px` }), name), h('span', { style: 'text-align:right' }, `OVR ${ovr} · ${extra}`));
  const s = ui.screen(
    ui.topBar(),
    h('div', { style: 'text-align:center' }, h('span.tag', {}, `${L.name} · RACE ${plan.no + 1}/${plan.of}`), plan.finale ? h('span.tag', { style: 'margin-left:4px;color:#ff8a7a' }, plan.league === 6 ? 'THE CROWN · WIN IT ALL' : 'FINALE · TOP 3 PROMOTED') : null, plan.rough ? h('span.tag', { style: 'margin-left:4px;color:#ffb86a' }, 'ROUGH FIELD · GRIT') : null),
    plan.finale && plan.league === 6 ? h('div.bubble', { style: 'border-color:#ffd84a' }, 'AURA: "Show me what my jelly made of you."') : null,
    h('h1', {}, plan.name.toUpperCase()),
    h('div.card', {},
      h('h2', {}, 'THE TRACK'),
      h('div.note', { style: 'margin-top:4px' }, `${plan.length} m · ${spaces.join(' → ')}`),
      h('div.note', {}, `${forks} fork${forks === 1 ? '' : 's'} · ${plan.weather.label}`),
      plan.weather.kind === 'wind' ? h('div.note', { style: 'color:#8fd8ff' }, plan.weather.dir > 0 ? 'A tailwind helps everyone in the Breakout.' : 'A headwind in the Breakout: Grit holds the line.') : null,
      plan.weather.kind === 'fog' ? h('div.note', { style: 'color:#8fd8ff' }, 'Fog in the Pollen Stores: Smarts reads the way through.') : null,
    ),
    h('div.card', {},
      h('h2', {}, 'THE FIELD'),
      row(b.name, '#ffc23a', rating(b.stats), top2(b.stats), true),
      ...plan.field.map((e) => row(e.name, e.color, rating(e.stats), `${STRATEGIES[e.strategy].name.split('-')[0]} · ${top2(e.stats)}${e.abilities.length ? ` · ${e.abilities.map((a) => ui.abilityName(a)).join(', ')}` : ''}`)),
    ),
    h('h2', {}, 'YOUR STRATEGY'),
    h('div.grid', {}, ...tiles),
    ui.btn('TO THE START LINE!', () => {
      c.season.strategy = strat;
      ui.save();
      startRace(ui, plan, strat);
    }, 'go'),
    ui.btn('BACK', () => ui.showHome(), 'alt'),
  );
  s.dataset.screen = 'prerace';
}

function startRace(ui: CareerUI, plan: RacePlan, strat: Strategy): void {
  const day = new RaceDay(plan, ui.bee, strat, ui.abilityHooks(ui.bee), null, true);
  ui.host.runCareerRace(day, (d) => {
    ui.reopen();
    afterRace(ui, d);
  });
}

/** finishing order at the line: everyone ahead of Zip finished; the rest by distance */
function finishOrder(d: RaceDay): string[] {
  const r = d.race;
  const ent = [{ n: d.bee.name, s: r.zipS }];
  for (let i = 0; i < RIVALS; i++) ent.push({ n: d.plan.field[i]!.name, s: r.rivalS[i]! });
  ent.sort((a, b) => b.s - a.s);
  const order = ent.map((e) => e.n);
  // Zip's own place is the race's (ties at the line go his way only if the sim said so)
  const me = order.indexOf(d.bee.name);
  order.splice(me, 1);
  order.splice(r.place - 1, 0, d.bee.name);
  return order;
}

function afterRace(ui: CareerUI, d: RaceDay): void {
  const c = ui.career;
  const L = LEAGUES[c.league]!;
  const order = finishOrder(d);
  const place = order.indexOf(d.bee.name) + 1;
  const purse = Math.round(PURSE[place - 1]! * L.purse);
  const out = recordRace(c, order, purse, L.races, POINTS);
  const duel = settleDuel(c, order);
  const w = ui.host.wallet();
  w.pollen += purse;
  ui.host.saveWallet();
  ui.save();
  showPostRace(ui, d, out, duel);
}

function showPostRace(ui: CareerUI, d: RaceDay, out: ReturnType<typeof recordRace>, duel: string | null = null): void {
  const c = ui.career;
  const b = ui.bee;
  const notes = coachNotes(d);
  if (duel) notes.unshift({ text: duel, good: !duel.startsWith('VEX') });
  const pts = c.season.points ?? {};
  const table = Object.entries(pts).sort((x, y) => y[1] - x[1]);
  const L = LEAGUES[c.league]!;
  const best = d.best();
  const col = out.place === 1 ? '#ffd84a' : out.place <= 3 ? '#a6f58a' : '#e8c48a';
  const s = ui.screen(
    ui.topBar(),
    h('div.grade', { style: `color:${col}` }, out.place === 1 ? '1ST!' : ord(out.place)),
    h('div.sub', {}, `${d.plan.name} · ${out.order.slice(0, 3).join(', ')}`),
    h('div.bubble', {}, say(b, out.place <= 2 ? 'win' : 'lose', c.week)),
    ui.btn(`▶ REPLAY: ${best.label.toUpperCase()}`, () => replay(ui, d, () => showPostRace(ui, d, out, duel)), 'alt'),
    h('div.card', {},
      h('h2', {}, 'COACH\'S NOTES'),
      ...notes.map((n) => h('div.note', { style: `margin-top:5px;${n.good ? 'color:#a6f58a' : n.game ? 'color:#ffe27a' : ''}` }, `${n.good ? '✓' : n.game ? '→' : '•'} ${n.text}`)),
    ),
    h('div.card', {},
      h('div.kv', {}, h('h2', {}, 'REWARDS'), h('span.pollen', {}, `✿ +${out.purse}`)),
      h('div.note', {}, `+${out.points} season points · ${b.name} is ${Math.round(b.fatigue)}% tired`),
    ),
    h('div.card', {},
      h('h2', {}, `${L.name} STANDINGS · ${c.season.race}/${L.races}`),
      ...table.map(([n, p], i) => h('div.kv', { style: n === b.name ? 'color:#ffc23a' : '' }, h('span', {}, `${i + 1}. ${n}`), h('span', {}, `${p} pts`))),
    ),
    ui.btn('CONTINUE', () => {
      if (out.seasonOver) seasonEnd(ui, out.promoted);
      else ui.finishWeek();
    }, 'go'),
  );
  s.dataset.screen = 'postrace';
  ui.host.sfx(out.place === 1 ? 'great' : out.place <= 3 ? 'good' : 'tap');
  if (out.place === 1) lightBurst(ui.root);
}

/** The best moment again: re-run the same race (same seed, bee, calls) and show 6 s of it. */
function replay(ui: CareerUI, d: RaceDay, back: () => void): void {
  const m = d.best();
  const again = new RaceDay(d.plan, d.bee, d.strategy, ui.abilityHooks(d.bee), d.toScript(), true);
  ui.host.runCareerRace(again, () => {
    ui.reopen();
    back();
  }, Math.max(1, m.tick - 200));
}

function seasonEnd(ui: CareerUI, promoted: boolean): void {
  const c = ui.career;
  const L = LEAGUES[c.league]!;
  if (ui.promotion) return ui.promotion(promoted, () => ui.finishWeek());
  closeSeason(c, promoted, L.prize);
  ui.save();
  ui.screen(
    ui.topBar(),
    h('h1', {}, promoted ? 'PROMOTED!' : 'SEASON OVER'),
    h('div.sub', {}, promoted ? `${L.prize} won. On to the ${LEAGUES[c.league]?.name ?? 'Hall of Legends'}!` : `Top 3 in the finale moves you up. Another season in the ${L.name}.`),
    ui.btn('CONTINUE', () => ui.finishWeek(), 'go'),
  );
}
