/**
 * The training week: 3 actions, then race day. Train (one of six games, played by hand or
 * simmed), Rest, Feed, Play or Spar. Grades count up into the stat chart; a perfect run is a
 * breakthrough; a worn-out bee trains badly and can get hurt.
 */
import { Rng } from '../../core/rng';
import { MOODS, PERSONALITY, rating, say, STAT_LABEL, STATS, statCap, type Bee, type Stat, type Stats } from '../../career/bee';
import { ACTIONS_PER_WEEK, claimGoal, crossTrain, FAVORITE, feed, forage, GAMES, GAME_INFO, NECTARS, nectarCost, play, quickScore, rest, spar, study, takeAction, train, weeklyGoal, type ActionResult, type Career, type Game } from '../../career/career';
import { LEAGUES, planRace } from '../../career/leagues';
import { DRILLS, drillLine, drillScore, type DrillStats } from '../../career/drills';
import { rivalDef, rivalStats } from '../../career/rivals';
import { beeOf, h, HexChart, lightBurst, spriteImage } from './kit';
import type { CareerUI } from './shell';
import { eventById, rollEvent } from '../../career/story';
import { showEvent } from './story';

const GRADE_COL: Record<string, string> = { S: '#ffd84a', A: '#a6f58a', B: '#8fd8ff', C: '#e8c48a' };
const ICON: Record<string, string> = { train: '🏋', rest: '💤', feed: '🍯', play: '🎾', spar: '⚔', forage: '🌼', study: '📼', cross: '🔀', event: '✦' };
const KIND_NAME: Record<string, string> = { train: 'TRAIN', rest: 'REST', feed: 'FEED', play: 'PLAY', spar: 'SPAR', forage: 'FORAGE', study: 'STUDY', cross: 'CROSS-TRAIN', event: 'STORY' };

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
    return h('div.card.tile', { style: a ? '' : 'opacity:.6' }, h('b', {}, a ? ICON[a.kind] ?? '' : `SLOT ${i + 1}`), a ? (a.grade ? h('span', { style: `color:${GRADE_COL[a.grade]}` }, `${GAME_INFO[a.game!].name.split(' ')[0]} ${a.grade}`) : KIND_NAME[a.kind] ?? a.kind.toUpperCase()) : h('span', { style: 'color:var(--edge)' }, 'OPEN'));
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
        ui.btn('FORAGE', () => doForage(ui), '', 'earn Pollen · lucky finds'),
        ui.btn('STUDY', () => doStudy(ui), '', focusStat(c) === 'smarts' ? 'race tapes · Smarts' : `race tapes · Smarts + ${STAT_LABEL[focusStat(c)]}`),
        ui.btn('CROSS-TRAIN', () => doCross(ui), hurt ? 'alt' : '', hurt ? 'injured' : `weakest: ${weakest(ui.bee).map((x) => STAT_LABEL[x]).join(' + ')}`, hurt),
      ),
    );
    const g = goalCard(ui);
    if (g) kids.push(g);
    kids.push(nextRaceCard(ui), beeCard(ui));
    if (done) kids.push(logCard(ui));
    kids.push(ui.btn('HOME', () => ui.showHome(), 'alt'));
  } else {
    const rd = ui.extras.find((x) => x.id === 'raceday');
    kids.push(rd ? ui.btn(rd.label, rd.run, 'go', rd.sub) : ui.btn('END WEEK', () => ui.finishWeek(), 'go'));
    kids.push(nextRaceCard(ui), logCard(ui));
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
  record(ui, r);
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
  kids.push(bonusCard());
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
  record(ui, r);
  const b = ui.bee;
  const kids: (Node | null)[] = [ui.topBar(), h('h1', {}, r.kind === 'rest' ? 'A GOOD REST' : r.kind === 'play' ? 'PLAYTIME!' : 'YUM!'), bonusCard()];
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
  record(ui, r);
  ui.host.sfx(won ? 'good' : 'tap');
  const b = ui.bee;
  const chart = new HexChart(180);
  ui.screen(
    ui.topBar(),
    h('h1', {}, won ? `BEAT ${n}!` : `${n} WINS THIS ONE`),
    bonusCard(),
    chart.el,
    h('div.sub.up', {}, STATS.filter((s) => b.stats[s] > prev[s]).map((s) => `${STAT_LABEL[s]} +${b.stats[s] - prev[s]}`).join(' · ') || 'No gain: at the cap.'),
    h('div.bubble', {}, won ? say(b, 'win', 1) : say(b, 'lose', 1)),
    ui.btn('NEXT', () => afterAction(ui), 'go'),
  );
  chart.set(b.stats, statCap(b), prev);
}

// ---------------------------------------------------------------------------------------------
// recording an action, the weekly challenge, forage and study

let lastBonus = 0;

/** Take the action, pay the weekly challenge if this met it, save. */
function record(ui: CareerUI, r: ActionResult): void {
  takeAction(ui.career, r);
  const w = ui.host.wallet();
  lastBonus = claimGoal(ui.career, r, w);
  if (lastBonus) ui.host.saveWallet();
  ui.save();
}

/** "Challenge complete" on a result screen, once. */
function bonusCard(): HTMLElement | null {
  if (!lastBonus) return null;
  const el = h('div.card', { style: 'text-align:center;border-color:var(--ok)', 'data-challenge': 'done' }, h('span.tag', { style: 'color:var(--ok);border-color:var(--ok)' }, 'WEEKLY CHALLENGE COMPLETE'), h('h2', { style: 'justify-content:center;margin-top:5px;color:var(--honey-hi)' }, `+✿${lastBonus} POLLEN`));
  lastBonus = 0;
  return el;
}

/** The stat the next race's field is strongest in, against yours (what to work on). */
export function focusStat(c: Career): Stat {
  const b = c.bee!;
  const plan = planRace(c);
  let best: Stat = 'speed';
  let gap = -1e9;
  for (const s of STATS) {
    const top = Math.max(...plan.field.map((e) => e.stats[s]));
    const g = top - b.stats[s] + (s === 'speed' ? 2 : 0);
    if (g > gap) {
      gap = g;
      best = s;
    }
  }
  return best;
}

function goalCard(ui: CareerUI): HTMLElement | null {
  const c = ui.career;
  const g = weeklyGoal(c);
  if (!g) return null;
  const done = c.flags.goalWeek === c.week + 1;
  return h('div.card', { 'data-goal': g.kind, style: done ? 'opacity:.75' : '' },
    h('div.kv', {}, h('h2', {}, 'WEEKLY CHALLENGE'), h('span.pollen', {}, done ? '✓ DONE' : `✿ +${g.reward}`)),
    h('div.note', { style: 'margin-top:4px;color:var(--text)' }, g.text),
  );
}

function nextRaceCard(ui: CareerUI): HTMLElement {
  const c = ui.career;
  const b = ui.bee;
  const p = planRace(c);
  const L = LEAGUES[c.league]!;
  const threat = [...p.field].sort((x, y) => rating(y.stats) - rating(x.stats))[0]!;
  const pts = c.season.points ?? {};
  const table = Object.entries(pts).sort((x, y) => y[1] - x[1]);
  const mine = pts[b.name] ?? 0;
  const pos = table.findIndex(([n]) => n === b.name);
  return h('div.card', { 'data-next': 'race' },
    h('div.kv', {}, h('h2', {}, 'NEXT RACE'), h('span.tag', {}, `${L.short ?? L.name} · ${p.no + 1}/${p.of}`)),
    h('div', { style: 'font:800 17px var(--mono);letter-spacing:.08em;margin:6px 0 2px;color:#fff' }, p.name.toUpperCase() + (p.no === p.of - 1 ? ' · FINALE' : '')),
    h('div.note', {}, `${p.length} m · ${p.weather.label}`),
    h('div.kv', { style: 'margin-top:6px' }, h('span', {}, 'BIGGEST THREAT'), h('span', { style: `color:${threat.color}` }, `${threat.name} · OVR ${rating(threat.stats)}`)),
    h('div.kv', {}, h('span', {}, `${b.name}`), h('span', {}, `OVR ${rating(b.stats)}`)),
    h('div.kv', {}, h('span', {}, 'SEASON'), h('span', {}, table.length ? `${pos >= 0 ? `#${pos + 1}` : '—'} · ${mine} pts` : 'first race')),
  );
}

function beeCard(ui: CareerUI): HTMLElement {
  const c = ui.career;
  const b = ui.bee;
  const cap = statCap(b);
  const f = focusStat(c);
  const pic = spriteImage(beeOf(b, 34, 0.4, ui.host.skin()));
  pic.className = 'pix';
  pic.style.cssText = 'width:64px;height:auto;flex:none;align-self:center';
  const rows = STATS.map((s) =>
    h('div.row', { style: 'font-size:11px;gap:6px' },
      h('span', { style: `width:64px;font-family:var(--mono);letter-spacing:.06em;color:${s === f ? 'var(--honey-hi)' : 'var(--muted)'}` }, STAT_LABEL[s].toUpperCase()),
      h('div.bar', {}, h('i', { style: `width:${(b.stats[s] / cap) * 100}%;${s === f ? 'background:linear-gradient(90deg,var(--honey),var(--honey-hi));box-shadow:0 0 8px var(--honey)' : ''}` })),
      h('span', { style: 'width:44px;text-align:right;font-family:var(--mono)' }, `${b.stats[s]}/${cap}`),
    ));
  return h('div.card', { 'data-bee': 'stats' },
    h('div.kv', {}, h('h2', {}, `${b.name} · OVR ${rating(b.stats)}`), h('span.tag', {}, PERSONALITY[b.personality].name)),
    h('div.row', { style: 'margin-top:8px;gap:10px;align-items:stretch' }, pic, h('div', { style: 'flex:1;display:flex;flex-direction:column;gap:4px' }, ...rows)),
    h('div.note', { style: 'margin-top:7px' }, `Train next: `, h('b', { style: 'color:var(--honey-hi)' }, STAT_LABEL[f]), ` — the field's best ${STAT_LABEL[f]} is ${Math.max(...planRace(c).field.map((e) => e.stats[f]))}.`),
  );
}

function logCard(ui: CareerUI): HTMLElement {
  const c = ui.career;
  return h('div.card', { 'data-log': 'week' },
    h('h2', {}, 'THIS WEEK'),
    ...c.actions.map((a, i) => {
      const g = Object.entries(a.gains).filter(([, v]) => (v ?? 0) > 0).map(([k, v]) => `${STAT_LABEL[k as Stat].slice(0, 3).toUpperCase()} +${v}`).join(' · ');
      const what = a.grade ? `${GAME_INFO[a.game!].name} · ${a.grade}` : a.kind === 'spar' ? `Spar ${a.line} · ${a.won ? 'won' : 'lost'}` : a.kind === 'forage' ? `Forage · ✿${a.pollen ?? 0}` : KIND_NAME[a.kind] ?? a.kind;
      return h('div.kv', { style: 'margin-top:5px' }, h('span', {}, `${i + 1}. ${ICON[a.kind] ?? ''} ${what}`), h('span.up', {}, g || (Object.keys(a.gains).length ? 'small gain' : '—')));
    }),
  );
}

function doForage(ui: CareerUI): void {
  const prev = { ...ui.bee.stats };
  const w = ui.host.wallet();
  const r = forage(ui.career, w, actionRng(ui, 5));
  ui.host.saveWallet();
  record(ui, r);
  const b = ui.bee;
  const g = STATS.filter((s) => b.stats[s] > prev[s]);
  ui.screen(
    ui.topBar(),
    h('h1', {}, 'FORAGING'),
    bonusCard(),
    h('div.grade', { style: 'color:var(--honey-hi);font-size:54px' }, `+✿${r.pollen}`),
    h('div.sub', {}, r.line),
    g.length ? h('div.sub.up', {}, g.map((s) => `${STAT_LABEL[s]} +${b.stats[s] - prev[s]}`).join(' · ')) : null,
    h('div.card', {}, ui.meter('FATIGUE', b.fatigue, '#8fb0c8', `${Math.round(b.fatigue)}%`)),
    h('div.bubble', {}, g.length ? 'Look what I found!' : 'Flowers everywhere!'),
    ui.btn('NEXT', () => afterAction(ui), 'go'),
  );
  ui.host.sfx('good');
}

function doStudy(ui: CareerUI): void {
  const prev = { ...ui.bee.stats };
  const c = ui.career;
  const f = focusStat(c);
  const p = planRace(c);
  const threat = [...p.field].sort((x, y) => y.stats[f] - x.stats[f])[0]!;
  const r = study(c, f);
  record(ui, r);
  const b = ui.bee;
  const chart = new HexChart(180);
  ui.screen(
    ui.topBar(),
    h('h1', {}, 'RACE TAPES'),
    bonusCard(),
    chart.el,
    h('div.sub.up', {}, STATS.filter((s) => b.stats[s] > prev[s]).map((s) => `${STAT_LABEL[s]} +${b.stats[s] - prev[s]}`).join(' · ') || 'Small steps: the gain shows next session.'),
    h('div.card', {}, h('h2', {}, 'SCOUTING REPORT'), h('div.note', { style: 'margin-top:4px;color:var(--text)' }, `${threat.name} has the field's best ${STAT_LABEL[f]} (${threat.stats[f]}) and runs as a ${threat.strategy.toUpperCase()}. ${p.weather.kind === 'fog' ? 'Fog is forecast: Smarts will matter.' : p.weather.kind === 'wind' ? 'Wind in the Breakout: Grit holds the line.' : 'Clear skies: a pure speed race.'}`)),
    h('div.bubble', {}, 'Ohh, so THAT\'s how they do it.'),
    ui.btn('NEXT', () => afterAction(ui), 'go'),
  );
  chart.set(b.stats, statCap(b), prev);
  ui.host.sfx('good');
}

const weakest = (b: Bee): Stat[] => [...STATS].sort((x, y) => b.stats[x] - b.stats[y]).slice(0, 2);

function doCross(ui: CareerUI): void {
  const prev = { ...ui.bee.stats };
  const r = crossTrain(ui.career);
  record(ui, r);
  const b = ui.bee;
  const chart = new HexChart(180);
  ui.screen(
    ui.topBar(),
    h('h1', {}, 'CROSS-TRAINING'),
    bonusCard(),
    chart.el,
    h('div.sub.up', {}, STATS.filter((s) => b.stats[s] > prev[s]).map((s) => `${STAT_LABEL[s]} +${b.stats[s] - prev[s]}`).join(' · ') || 'Small steps: the gain shows next session.'),
    h('div.card', {}, ui.meter('FATIGUE', b.fatigue, b.fatigue > 60 ? '#ff4d6a' : '#8fb0c8', `${Math.round(b.fatigue)}%`)),
    h('div.bubble', {}, 'Ugh, my weak spots... but I feel it working.'),
    ui.btn('NEXT', () => afterAction(ui), 'go'),
  );
  chart.set(b.stats, statCap(b), prev);
  ui.host.sfx('good');
}

export { PERSONALITY };
