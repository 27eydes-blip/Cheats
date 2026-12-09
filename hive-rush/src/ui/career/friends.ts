/**
 * FRIENDS: share your bee as a code, add a friend's, and race it (watch it live, with your coach
 * calls; the friend's bee runs its own strategy). The weekly HIVE TOURNAMENT: enter your bee, and
 * after your next race day (or next week) the 8-bee bracket has been raced.
 */
import { cardOf, bracketSteps, friendPlan, localHive, weekKey, type BeeCard, type Bracket } from '../../career/friends';
import { abilityName } from '../../career/abilities';
import { PERSONALITY, rating, STATS } from '../../career/bee';
import { ord, RaceDay } from '../../career/raceday';
import { LEAGUES } from '../../career/leagues';
import { addLook } from '../../render/sprites';
import { resetField } from '../../sim/rivals';
import { beeLook, h, lightBurst } from './kit';
import type { CareerUI } from './shell';
import { confetti } from './leagues';

/** the Pollen prize for winning the Hive Tournament (cosmetic shop money only) */
export const CUP_PRIZE = 120;

export function installFriends(ui: CareerUI): void {
  ui.extras.push({ id: 'friends', label: 'FRIENDS & CUP', sub: 'share codes · weekly tournament', cls: 'alt', run: () => showFriends(ui) });
}

const now = (): string => weekKey(new Date());

function cardRow(ui: CareerUI, f: BeeCard, i: number): HTMLElement {
  return h('div.card', { 'data-friend': f.name, style: 'display:flex;gap:8px;align-items:center' },
    h('div', { style: `width:18px;height:18px;border-radius:9px;background:hsl(${f.hue},85%,55%);flex:none;border:2px solid #2a1004` }),
    h('div', { style: 'flex:1;min-width:0' },
      h('b', {}, f.name),
      h('div.note', {}, `${PERSONALITY[f.personality].name} · OVR ${rating(f.stats)} · ${LEAGUES[f.league]!.short} · ${f.wins} wins${f.abilities.length ? ` · ${f.abilities.map(abilityName).join(', ')}` : ''}`),
    ),
    ui.btn('RACE', () => friendly(ui, f), 'go'),
    ui.btn('✕', () => {
      ui.career.friends.splice(i, 1);
      ui.save();
      showFriends(ui);
    }, 'alt'),
  );
}

export function showFriends(ui: CareerUI, msg = ''): void {
  const c = ui.career;
  const code = localHive.publish(cardOf(c));
  const mine = h('textarea', { readOnly: true, rows: 3, style: 'width:100%;font:11px monospace;background:#1a0a02;color:#ffe9b0;border:2px solid #5a2a08;border-radius:6px;padding:6px;resize:none;word-break:break-all', 'aria-label': 'your share code' }, code) as HTMLTextAreaElement;
  const paste = h('input', { type: 'text', placeholder: 'paste a friend\'s HIVE- code', 'aria-label': 'friend code', style: 'width:100%' }) as HTMLInputElement;
  const s = ui.screen(
    ui.topBar(),
    h('h1', {}, 'FRIENDS'),
    h('div.sub', {}, 'Send your code to a friend. They paste it in their game and race your bee: its stats, abilities and strategy, coached by the AI. No need to be online together.'),
    h('div.card', {},
      h('h2', {}, `${ui.bee.name}'S CODE`),
      mine,
      ui.btn('COPY CODE', () => {
        mine.select();
        void navigator.clipboard?.writeText(code).catch(() => undefined);
        showFriends(ui, 'Copied! Send it to a friend.');
      }, ''),
    ),
    h('div.card', {},
      h('h2', {}, 'ADD A FRIEND\'S BEE'),
      paste,
      ui.btn('ADD', () => {
        const f = localHive.lookup(paste.value);
        if (!f) return showFriends(ui, 'That code doesn\'t look right. Check it and try again.');
        const i = c.friends.findIndex((x) => x.name === f.name);
        if (i >= 0) c.friends.splice(i, 1);
        c.friends.unshift(f);
        c.friends.length = Math.min(c.friends.length, 12);
        ui.save();
        showFriends(ui, `${f.name} joined your friends!`);
      }, 'go'),
    ),
    msg ? h('div.sub', { style: 'color:#a6f58a', 'data-msg': '1' }, msg) : null,
    ...c.friends.map((f, i) => cardRow(ui, f, i)),
    tournamentCard(ui),
    ui.btn('BACK', () => ui.showHome(), 'alt'),
  );
  s.dataset.screen = 'friends';
}

// --- a friendly ------------------------------------------------------------------------------

function friendly(ui: CareerUI, f: BeeCard): void {
  const c = ui.career;
  const b = ui.bee;
  const plan = friendPlan(f, Math.max(c.league, f.league), (c.seed ^ Math.imul(c.week + 3, 0x45d9f3b) ^ f.hue * 131) >>> 0, b.name);
  const fn = plan.field[0]!.name;
  addLook(fn, beeLook(f, null, 'back'), `hsl(${f.hue},85%,60%)`);
  const day = new RaceDay(plan, b, (c.season.strategy as BeeCard['strategy']) ?? 'draft', ui.abilityHooks(b));
  ui.hide();
  ui.host.runCareerRace(day, (d) => {
    ui.reopen();
    const order = d.finishNames();
    const me = order.indexOf(b.name) + 1;
    const them = order.indexOf(fn) + 1;
    const won = me < them;
    const s = ui.screen(
      ui.topBar(),
      h('h1', {}, won ? `YOU BEAT ${fn}!` : `${fn} WINS THIS ONE`),
      h('div.sub', {}, `${b.name} ${ord(me)} · ${fn} ${ord(them)}`),
      h('div.card', {}, ...order.map((n, i) => h('div.kv', { style: n === b.name ? 'color:#ffc23a' : n === fn ? `color:hsl(${f.hue},85%,65%)` : '' }, h('span', {}, `${i + 1}. ${n}`)))),
      h('div.bubble', {}, won ? 'Tell your friend I said hi. From the front.' : 'Rematch. Right now.'),
      ui.btn('REMATCH', () => friendly(ui, f), 'go'),
      ui.btn('BACK', () => showFriends(ui), 'alt'),
    );
    s.dataset.screen = 'friendly';
    if (won) lightBurst(ui.root);
    resetField();
  });
}

// --- the Hive Tournament -----------------------------------------------------------------------

function ready(ui: CareerUI): boolean {
  const cup = ui.career.cup;
  return !!cup && !cup.result && (ui.career.week > cup.at || now() !== cup.week);
}

function tournamentCard(ui: CareerUI): HTMLElement {
  const c = ui.career;
  const cup = c.cup;
  const wk = now();
  const kids: (Node | null)[] = [h('h2', {}, `HIVE TOURNAMENT · ${wk}`)];
  if (cup?.result) {
    kids.push(h('div.note', {}, `${cup.week}: champion ${cup.result.champion}${cup.result.champion === cup.entry.name ? ' (YOU!)' : ''}.`));
    kids.push(ui.btn('SEE THE BRACKET', () => showBracket(ui, cup.result!), ''));
  }
  if (cup && !cup.result) {
    if (ready(ui)) kids.push(ui.btn('RESULTS ARE IN!', () => runCup(ui), 'go', `${cup.entry.name}'s bracket has been raced`));
    else kids.push(h('div.note', { 'data-cup': 'entered' }, `${cup.entry.name} is entered. Eight bees, three rounds, two legs a match. The results are in after your next race day.`));
  } else if (!cup || cup.week !== wk) {
    kids.push(h('div.note', {}, `Your best bee against your friends and the hive's best, raced automatically. Winner takes ✿${CUP_PRIZE}. ${c.cupWins ? `Cups won: ${c.cupWins}.` : ''}`));
    kids.push(ui.btn(`ENTER ${ui.bee.name}`, () => {
      c.cup = { week: wk, entry: cardOf(c), at: c.week, result: null };
      ui.save();
      showFriends(ui, `${ui.bee.name} is entered in the ${wk} Hive Tournament.`);
    }, 'go'));
  }
  return h('div.card', { style: 'border-color:#ffd84a' }, ...kids);
}

function runCup(ui: CareerUI): void {
  const c = ui.career;
  const cup = c.cup!;
  const bar = h('div', { style: 'height:10px;background:#ffd84a;width:0%;transition:width .2s;border-radius:5px' });
  const log = h('div.note', { style: 'min-height:3em' }, 'The hive is racing...');
  const s = ui.screen(ui.topBar(), h('h1', {}, 'HIVE TOURNAMENT'), h('div.card', {}, bar), log);
  s.dataset.screen = 'cuprun';
  const it = bracketSteps(cup.week, cup.entry, c.friends, (b) => ui.abilityHooks(b));
  let n = 0;
  const tick = (): void => {
    const r = it.next();
    if (r.done) {
      resetField();
      finishCup(ui, r.value);
      return;
    }
    n++;
    bar.style.width = `${Math.round((n / 7) * 100)}%`;
    log.textContent = `${r.value.a} vs ${r.value.b}: ${r.value.winner} goes through.`;
    setTimeout(tick, 0);
  };
  setTimeout(tick, 0);
}

function finishCup(ui: CareerUI, br: Bracket): void {
  const c = ui.career;
  c.cup!.result = br;
  const won = br.champion === c.cup!.entry.name;
  if (won) {
    c.cupWins++;
    ui.host.wallet().pollen += CUP_PRIZE;
    ui.host.saveWallet();
  }
  ui.save();
  showBracket(ui, br);
  if (won) {
    confetti(ui.root);
    lightBurst(ui.root);
    ui.host.sfx('great');
  }
}

export function showBracket(ui: CareerUI, br: Bracket): void {
  const you = ui.career.cup?.entry.name;
  const names = ['QUARTER-FINALS', 'SEMI-FINALS', 'THE FINAL'];
  const s = ui.screen(
    ui.topBar(),
    h('h1', {}, br.champion === you ? 'HIVE CHAMPION!' : 'HIVE TOURNAMENT'),
    h('div.sub', {}, `${br.week} · champion: ${br.champion}${br.champion === you ? ` (+✿${CUP_PRIZE})` : ''}`),
    ...br.rounds.map((r, i) => h('div.card', {},
      h('h2', {}, names[i] ?? `ROUND ${i + 1}`),
      ...r.map((m) => h('div.kv', { 'data-match': `${m.a}-${m.b}` },
        h('span', {}, h('span', { style: m.winner === m.a ? 'color:#a6f58a' : 'opacity:.6' }, m.a), ' vs ', h('span', { style: m.winner === m.b ? 'color:#a6f58a' : 'opacity:.6' }, m.b)),
        h('span', { style: m.a === you || m.b === you ? 'color:#ffc23a' : '' }, `${m.score[0]}–${m.score[1]}`),
      )),
    )),
    h('div.note', {}, `Score: the two bees' finishing places added over two legs; lower wins. Entry stats: ${STATS.map((k) => br.entrants[0]!.stats[k]).join('/')}.`),
    ui.btn('BACK', () => showFriends(ui), 'alt'),
  );
  s.dataset.screen = 'bracket';
}
