/**
 * The training week: 3 actions, then race day. Train (one of six games, played by hand or
 * simmed), Rest, Feed, Play or Spar. Grades count up into the stat chart; a perfect run is a
 * breakthrough; a worn-out bee trains badly and can get hurt.
 */
import { Rng } from '../../core/rng';
import { MOODS, PERSONALITY, rating, say, STAT_LABEL, STATS, statCap, type Bee, type Stat, type Stats } from '../../career/bee';
import { ACTIONS_PER_WEEK, FAVORITE, feed, GAMES, GAME_INFO, NECTARS, nectarCost, play, quickScore, rest, spar, takeAction, train, type ActionResult, type Game } from '../../career/career';
import { DRILLS, drillLine, drillScore, type DrillStats } from '../../career/drills';
import { rivalDef, rivalStats } from '../../career/rivals';
import { h, HexChart, lightBurst } from './kit';
import type { CareerUI } from './shell';
import { eventById, rollEvent } from '../../career/story';
import { showEvent } from './story';

const GRADE_COL: Record<string, string> = { S: '#ffd84a', A: '#a6f58a', B: '#8fd8ff', C: '#e8c48a' };
const ICON: Record<string, string> = { train: '🏋', rest: '💤', feed: '🍯', play: '🎾', spar: '⚔', event: '✦' };

/** the seeded stream for this action (same career, same week, same slot = same dice) */
export function actionRng(ui: CareerUI, salt = 0): Rng {
  const c = ui.career;
  return new Rng((c.seed ^ Math.imul(c.week + 1, 0x9e37) ^ Math.imul(c.actions.length + 1, 0x85eb) ^ salt) >>> 0);
}

export function showWeek(ui: CareerUI): void {
  const c = ui.career;
  const b = ui.bee;
  const done = c.actions.length;
  // this week's story comes first
  if (done === 0 && rollEvent(c)) ui.save();
  if (c.event && eventById(c.event)) return showEvent(ui, () => showWeek(ui));
  const slots = h('div.grid3', {}, ...Array.from({ length: ACTIONS_PER_WEEK }, (_, i) => {
    const a = c.actions[i];
    return h('div.card.tile', { style: a ? '' : 'opacity:.55' }, h('b', {}, a ? ICON[a.kind] ?? '' : `${i + 1}`), a ? (a.grade ? h('span', { style: `color:${GRADE_COL[a.grade]}` }, `${GAME_INFO[a.game!].name.split(' ')[0]} ${a.grade}`) : a.kind.toUpperCase()) : 'ACTION');
  }));
  const hurt = b.injury > 0;
  const kids: (Node | null)[] = [
    ui.topBar(),
    h('h1', {}, `WEEK ${c.week + 1}`),
    h('div.sub', {}, done < ACTIONS_PER_WEEK ? `${ACTIONS_PER_WEEK - done} action${ACTIONS_PER_WEEK - done > 1 ? 's' : ''} before race day.` : 'Training is done. It\'s RACE DAY.'),
    slots,
    h('div.card', { style: 'padding:7px 10px;display:flex;flex-direction:column;gap:4px' },
      ui.meter('MOOD', (b.mood + 1) * 20, ['#ff6a4a', '#9aa8c8', '#fff2d0', '#a6f58a', '#ffc23a'][b.mood]!, MOODS[b.mood]!),
      ui.meter('FATIGUE', b.fatigue, b.fatigue > 60 ? '#ff6a4a' : '#9aa8c8', b.injury ? 'INJURED' : `${Math.round(b.fatigue)}%`),
    ),
  ];
  if (hurt) kids.push(h('div.bubble', {}, `My wing still hurts... (injured: Rest, Feed or Play only this week)`));
  else if (b.fatigue >= 60) kids.push(h('div.bubble', {}, say(b, 'tired', c.week)));
  if (done < ACTIONS_PER_WEEK) {
    kids.push(
      h('div.grid', {},
        ui.btn('TRAIN', () => showGames(ui), hurt ? 'alt' : 'go', hurt ? 'injured' : 'play or sim a drill', hurt),
        ui.btn('REST', () => commit(ui, rest(c), 'sleep'), '', `fatigue −${38 + 10 * c.home.nest}`),
        ui.btn('FEED', () => showFeed(ui), '', 'nectar · costs Pollen'),
        ui.btn('PLAY', () => commit(ui, play(c), 'play'), '', 'mood + bond'),
        ui.btn('SPAR', () => showSpar(ui), hurt ? 'alt' : '', hurt ? 'injured' : 'vs a rival · 2 stats', hurt),
        ui.btn('HOME', () => ui.showHome(), 'alt'),
      ),
    );
  } else {
    const rd = ui.extras.find((x) => x.id === 'raceday');
    kids.push(rd ? ui.btn(rd.label, rd.run, 'go', rd.sub) : ui.btn('END WEEK', () => ui.finishWeek(), 'go'));
    kids.push(ui.btn('HOME', () => ui.showHome(), 'alt'));
  }
  const s = ui.screen(...kids);
  s.dataset.screen = 'week';
}

// ---------------------------------------------------------------------------------------------
// training

function showGames(ui: CareerUI): void {
  const b = ui.bee;
  const fav = FAVORITE[b.personality];
  ui.screen(
    ui.topBar(),
    h('h1', {}, 'TRAINING'),
    h('div.sub', {}, 'Play it yourself for the best grades (S and breakthroughs), or sim it (A at best).'),
    ...GAMES.map((g) => {
      const info = GAME_INFO[g];
      const card = h('div.card', { 'data-game': g },
        h('div.kv', {}, h('h2', {}, info.name), h('span.tag', {}, `${STAT_LABEL[info.stat]} +${STAT_LABEL[info.also].slice(0, 3)}`)),
        h('div.note', { style: 'margin:3px 0 6px' }, `${info.blurb} ${DRILLS[g].limit} s.${g === fav ? ` ♥ ${b.name} loves this one.` : ''}`),
        h('div.grid', {}, ui.btn('PLAY IT', () => playDrill(ui, g), 'go'), ui.btn('SIM IT', () => simDrill(ui, g), 'alt')),
      );
      return card;
    }),
    ui.btn('BACK', () => showWeek(ui), 'alt'),
  );
}

function playDrill(ui: CareerUI, g: Game): void {
  const c = ui.career;
  const seed = (c.seed ^ Math.imul(c.week * 3 + c.actions.length + 1, 0x2545f491)) >>> 0;
  ui.host.runDrill(g, seed, (st: DrillStats) => {
    ui.reopen();
    finishTraining(ui, g, drillScore(g, st), drillLine(g, st));
  });
}

function simDrill(ui: CareerUI, g: Game): void {
  const s = quickScore(ui.bee, g, actionRng(ui, 1));
  finishTraining(ui, g, s, 'simulated session');
}

function finishTraining(ui: CareerUI, g: Game, score: number, line: string): void {
  const b = ui.bee;
  const prev = { ...b.stats };
  const r = train(ui.career, g, score, actionRng(ui, 2), (bee, rng) => ui.learnable(bee, rng));
  r.line = line;
  takeAction(ui.career, r);
  ui.save();
  showResult(ui, r, prev);
}

/** The result: a big grade, gains counting up on the chart, breakthroughs and injuries. */
function showResult(ui: CareerUI, r: ActionResult, prev: Stats): void {
  const b = ui.bee;
  const chart = new HexChart(200);
  const gains = h('div', { style: 'display:flex;flex-direction:column;gap:3px' });
  const kids: (Node | null)[] = [ui.topBar()];
  if (r.grade) {
    kids.push(h('h2', { style: 'text-align:center' }, GAME_INFO[r.game!].name), h('div.grade', { style: `color:${GRADE_COL[r.grade]}` }, r.grade), h('div.sub', {}, r.line));
    if (r.breakthrough) kids.push(h('h1', { style: 'color:#a6f58a' }, 'BREAKTHROUGH!'));
  } else kids.push(h('h1', {}, r.kind.toUpperCase()));
  if (r.learned) kids.push(h('div.card', { style: 'text-align:center' }, h('span.tag', {}, 'NEW ABILITY'), h('h2', { style: 'margin-top:4px' }, ui.abilityName(r.learned))));
  kids.push(chart.el, gains);
  if (r.injured) kids.push(h('div.card', { style: 'border-color:#ff3a2a' }, h('h2', { style: 'color:#ff8a7a' }, 'OUCH! A MINOR INJURY'), h('div.note', {}, `${b.name} trained while worn out and tweaked a wing. Rest, Feed or Play only until next week.`)));
  kids.push(h('div.bubble', {}, r.injured ? 'Ow... I pushed too hard.' : say(b, r.grade === 'C' ? 'tired' : 'train', ui.career.actions.length)));
  kids.push(ui.btn('NEXT', () => afterAction(ui), 'go'));
  ui.screen(...kids);
  chart.set(b.stats, statCap(b), prev);
  // stat gains count up, one line each
  const ups = STATS.filter((s) => b.stats[s] > prev[s]);
  ups.forEach((s, i) => {
    const row = h('div.kv.up', { style: 'opacity:0' }, h('span', {}, STAT_LABEL[s]), h('span', {}, `${prev[s]} → ${b.stats[s]}  (+${b.stats[s] - prev[s]})`));
    gains.append(row);
    setTimeout(() => {
      row.style.opacity = '1';
      ui.host.sfx('tap');
    }, 350 + i * 260);
  });
  if (r.breakthrough) {
    lightBurst(ui.root);
    ui.host.sfx('great');
  } else if (r.injured) ui.host.sfx('bad');
  else if (r.grade) ui.host.sfx(r.grade === 'S' || r.grade === 'A' ? 'good' : 'tap');
}

function afterAction(ui: CareerUI): void {
  showWeek(ui);
}

/** Rest, Feed and Play: show the effect then go back to the week. */
function commit(ui: CareerUI, r: ActionResult, act: 'sleep' | 'play' | 'eat'): void {
  const prev = { ...ui.bee.stats };
  takeAction(ui.career, r);
  ui.save();
  const b = ui.bee;
  const kids: (Node | null)[] = [ui.topBar(), h('h1', {}, r.kind === 'rest' ? 'A GOOD REST' : r.kind === 'play' ? 'PLAYTIME!' : 'YUM!')];
  kids.push(h('div.card', {}, ui.meter('MOOD', (b.mood + 1) * 20, '#a6f58a', MOODS[b.mood]!), ui.meter('BOND', b.bond, '#ff7ab8', `${Math.round(b.bond)}`), ui.meter('FATIGUE', b.fatigue, '#9aa8c8', `${Math.round(b.fatigue)}%`)));
  const g = STATS.filter((s) => b.stats[s] > prev[s]);
  if (g.length) kids.push(h('div.sub.up', {}, g.map((s) => `${STAT_LABEL[s]} +${b.stats[s] - prev[s]}`).join(' · ')));
  kids.push(h('div.bubble', {}, act === 'sleep' ? 'zzz... much better.' : act === 'play' ? 'Again! Throw it again!' : 'Mmm, nectar!'));
  kids.push(ui.btn('NEXT', () => afterAction(ui), 'go'));
  ui.screen(...kids);
  ui.host.sfx('good');
}

function showFeed(ui: CareerUI): void {
  const w = ui.host.wallet();
  ui.screen(
    ui.topBar(),
    h('h1', {}, 'FEED'),
    h('div.sub', {}, 'Nectar takes fatigue off and lifts the mood. Royal nectar adds a stat point or two.'),
    ...NECTARS.map((n, i) => {
      const cost = nectarCost(ui.career, i);
      return h('div.card', {}, h('div.kv', {}, h('h2', {}, n.name), h('span.pollen', {}, `✿ ${cost}`)), h('div.note', { style: 'margin:3px 0 6px' }, `Fatigue ${n.fatigue} · mood +${n.mood}${n.stat ? ` · +${n.stat} to a random stat` : ''}`), ui.btn('FEED', () => {
        const r = feed(ui.career, i, w, actionRng(ui, 3));
        if (!r) return;
        ui.host.saveWallet();
        commit(ui, r, 'eat');
      }, w.pollen >= cost ? 'go' : 'alt', undefined, w.pollen < cost));
    }),
    w.pollen < nectarCost(ui.career, 0) ? h('div.note', { style: 'text-align:center' }, 'Not enough Pollen. Races pay Pollen.') : null,
    ui.btn('BACK', () => showWeek(ui), 'alt'),
  );
}

// ---------------------------------------------------------------------------------------------
// sparring

function showSpar(ui: CareerUI): void {
  const c = ui.career;
  const b = ui.bee;
  const names = ['VEX', 'TANK', 'JINX', 'RONIN', 'GLITCH', 'WRAITH', 'NOVA'].filter((n) => rivalDef(n).from <= c.league);
  ui.screen(
    ui.topBar(),
    h('h1', {}, 'SPAR'),
    h('div.sub', {}, 'A practice duel: small gains in the two stats your rival is best at, and a step in your story with them.'),
    ...names.map((n) => {
      const d = rivalDef(n);
      const rs = rivalStats(n, c.league, c.rivals[n]?.boost ?? 0);
      const odds = sparOdds(b, rs);
      const rel = c.rivals[n]?.rel ?? 0;
      return h('div.card', {},
        h('div.kv', {}, h('h2', { style: `color:${d.color}` }, n), h('span.tag', {}, `OVR ${rating(rs)} · ${Math.round(odds * 100)}% win`)),
        h('div.note', { style: 'margin:3px 0 6px' }, `${d.blurb} Trains ${STAT_LABEL[d.lean[0]!]} + ${STAT_LABEL[d.lean[1]!]}. ${rel >= 30 ? 'Respects you.' : rel <= -30 ? 'Can\'t stand you.' : ''}`),
        ui.btn(`SPAR ${n}`, () => doSpar(ui, n, odds)),
      );
    }),
    ui.btn('BACK', () => showWeek(ui), 'alt'),
  );
}

export function sparOdds(b: Bee, rs: Stats): number {
  const d = rating(b.stats) - rating(rs) + (b.mood - 2) * 2;
  return Math.max(0.08, Math.min(0.92, 1 / (1 + Math.exp(-d / 5))));
}

function doSpar(ui: CareerUI, n: string, odds: number): void {
  const prev = { ...ui.bee.stats };
  const won = actionRng(ui, 4).float() < odds;
  const d = rivalDef(n);
  const r = spar(ui.career, n, [d.lean[0]!, d.lean[1]!] as [Stat, Stat], won);
  takeAction(ui.career, r);
  ui.save();
  ui.host.sfx(won ? 'good' : 'tap');
  const b = ui.bee;
  const chart = new HexChart(180);
  ui.screen(
    ui.topBar(),
    h('h1', {}, won ? `BEAT ${n}!` : `${n} WINS THIS ONE`),
    chart.el,
    h('div.sub.up', {}, STATS.filter((s) => b.stats[s] > prev[s]).map((s) => `${STAT_LABEL[s]} +${b.stats[s] - prev[s]}`).join(' · ') || 'No gain: at the cap.'),
    h('div.bubble', {}, won ? say(b, 'win', 1) : say(b, 'lose', 1)),
    ui.btn('NEXT', () => afterAction(ui), 'go'),
  );
  chart.set(b.stats, statCap(b), prev);
}

export { PERSONALITY };
