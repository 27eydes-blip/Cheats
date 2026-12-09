/**
 * The league ladder, the rivals' page, and the promotion ceremony: a trophy, a cheering crowd,
 * confetti, a new skin, and the step up to the next league.
 */
import { BOND_TIERS, STAGES } from '../../career/bee';
import { closeSeason } from '../../career/career';
import { LEAGUES } from '../../career/leagues';
import { rating } from '../../career/bee';
import { RIVAL_DEFS, rivalStats } from '../../career/rivals';
import { beeOf, h, lightBurst } from './kit';
import { paint, type CareerUI } from './shell';

/** the skin each promotion unlocks (cosmetic) */
export const PROMO_SKIN = ['bumble', 'carpenter', 'hornet', 'neon', 'magma', 'ghost', 'royal'];

export function installLeagues(ui: CareerUI, unlockSkin: (id: string) => boolean): void {
  ui.extras.push({ id: 'league', label: 'LEAGUE', sub: '', cls: 'alt', run: () => showLeague(ui) });
  ui.promotion = (promoted, then) => ceremony(ui, promoted, unlockSkin, then);
}

export function relLabel(rel: number): string {
  return rel >= 60 ? 'MENTOR' : rel >= 30 ? 'RESPECT' : rel <= -40 ? 'NEMESIS' : rel <= -15 ? 'RIVALRY' : 'NEUTRAL';
}

export function showLeague(ui: CareerUI): void {
  const c = ui.career;
  const L = LEAGUES[c.league]!;
  const pts = Object.entries(c.season.points ?? {}).sort((a, b) => b[1] - a[1]);
  const s = ui.screen(
    ui.topBar(),
    h('h1', {}, L.name),
    h('div.sub', {}, `${L.blurb} Season ${c.season.tries} · race ${c.season.race + 1} of ${L.races}. Top 3 in the finale is promoted.`),
    h('div.card', {},
      h('h2', {}, 'THE ROAD TO THE CROWN'),
      ...LEAGUES.map((l, i) => h('div.kv', { style: `padding:2px 0;${i === c.league ? 'color:#ffc23a' : i < c.league ? 'color:#a6f58a' : 'color:#a8845a'}` }, h('span', {}, `${i < c.league ? '✓' : i === c.league ? '▶' : '·'} ${l.name}`), h('span', {}, i < c.league ? l.prize : `${l.races} races`))),
    ),
    pts.length ? h('div.card', {}, h('h2', {}, 'STANDINGS'), ...pts.map(([n, p], i) => h('div.kv', { style: n === ui.bee.name ? 'color:#ffc23a' : '' }, h('span', {}, `${i + 1}. ${n}`), h('span', {}, `${p} pts`)))) : null,
    h('div.card', {},
      h('h2', {}, 'RIVALS'),
      ...RIVAL_DEFS.filter((d) => d.from <= c.league || (c.rivals[d.name]?.rel ?? 0) !== 0).map((d) => {
        const r = c.rivals[d.name];
        const rel = r?.rel ?? 0;
        return h('div', { style: 'padding:3px 0;border-bottom:1px solid #3a1604' },
          h('div.kv', {}, h('span', { style: `color:${d.color}` }, d.name), h('span', {}, `OVR ${rating(rivalStats(d.name, c.league, r?.boost ?? 0))} · ${relLabel(rel)}`)),
          h('div.note', {}, d.blurb),
        );
      }),
    ),
    ui.btn('BACK', () => ui.showHome(), 'alt'),
  );
  s.dataset.screen = 'league';
}

/** A pixel trophy for each league: a cup, a shield, a comb, a stinger, a chalice, the crown. */
export function trophyCanvas(league: number, size = 120): HTMLCanvasElement {
  const W = 32;
  const cv = h('canvas.pix', { width: W, height: W, style: `width:${size}px;height:${size}px` }) as HTMLCanvasElement;
  const g = cv.getContext('2d')!;
  const gold = ['#c08a2a', '#ffd23a', '#fff6a8'];
  const silver = ['#8a9aa8', '#d8e0e8', '#ffffff'];
  const m = league >= 5 ? gold : league % 2 ? silver : gold;
  const px = (x: number, y: number, w: number, hh: number, c: string): void => {
    g.fillStyle = c;
    g.fillRect(x, y, w, hh);
  };
  // base
  px(9, 27, 14, 3, '#5a2400');
  px(11, 24, 10, 3, m[0]!);
  px(14, 19, 4, 5, m[1]!);
  if (league === 6) {
    // the crown
    px(6, 10, 20, 9, m[1]!);
    for (const x of [6, 12, 18, 24]) px(x, 5, 2, 5, m[1]!);
    px(6, 16, 20, 3, m[0]!);
    for (const [x, c] of [[9, '#ff3a5a'], [15, '#5ac8ff'], [21, '#a6f58a']] as [number, string][]) px(x, 12, 3, 3, c);
  } else if (league === 1) {
    // a shield
    px(8, 4, 16, 12, m[1]!);
    px(10, 16, 12, 2, m[1]!);
    px(12, 18, 8, 1, m[1]!);
    px(15, 6, 2, 10, m[2]!);
    px(10, 9, 12, 2, m[2]!);
  } else {
    // a cup with handles
    px(8, 4, 16, 3, m[2]!);
    px(9, 7, 14, 8, m[1]!);
    px(11, 15, 10, 4, m[1]!);
    px(5, 7, 3, 6, m[0]!);
    px(24, 7, 3, 6, m[0]!);
    px(11, 8, 2, 6, m[2]!);
    if (league === 2 || league === 3) px(14, 9, 4, 4, '#ff9a0a');
    if (league === 4) px(15, 8, 2, 7, '#2a1004');
  }
  return cv;
}

/** confetti over everything for a few seconds */
export function confetti(root: HTMLElement, n = 60): void {
  const cols = ['#ffd23a', '#ff5a8a', '#5ac8ff', '#a6f58a', '#ffffff', '#c86aff'];
  const box = h('div', { style: 'position:fixed;inset:0;pointer-events:none;z-index:42;overflow:hidden' });
  for (let i = 0; i < n; i++) {
    const d = h('i', { style: `position:absolute;left:${(i * 37) % 100}%;top:-10px;width:6px;height:9px;background:${cols[i % cols.length]};transform:rotate(${i * 47}deg);animation:conf ${1.8 + (i % 7) * 0.25}s ${(i % 11) * 0.08}s ease-in forwards` });
    box.append(d);
  }
  if (!document.getElementById('conf-kf')) {
    const st = h('style#conf-kf', {}, '@keyframes conf{to{transform:translateY(105vh) rotate(720deg)}}');
    document.head.append(st);
  }
  root.append(box);
  setTimeout(() => box.remove(), 4000);
}

/** a cheering crowd: a row of little bees bouncing */
function crowd(): HTMLCanvasElement {
  const W = 160;
  const H = 26;
  const cv = h('canvas.pix', { width: W, height: H, style: 'width:100%;max-width:400px;align-self:center' }) as HTMLCanvasElement;
  const g = cv.getContext('2d')!;
  let raf = 0;
  const t0 = performance.now();
  const tick = (): void => {
    if (!cv.isConnected && performance.now() - t0 > 500) return cancelAnimationFrame(raf);
    const t = (performance.now() - t0) / 1000;
    g.clearRect(0, 0, W, H);
    for (let i = 0; i < 20; i++) {
      const x = 4 + i * 8;
      const y = 14 - Math.abs(Math.sin(t * 6 + i * 1.3)) * 6;
      g.fillStyle = ['#ffb300', '#ffd23a', '#e89a00'][i % 3]!;
      g.fillRect(x, y, 6, 6);
      g.fillStyle = '#2a1004';
      g.fillRect(x, y + 2, 6, 1);
      g.fillStyle = '#ffffffaa';
      g.fillRect(x + 1, y - 2, 2, 2);
      g.fillRect(x + 4, y - 2, 2, 2);
    }
    raf = requestAnimationFrame(tick);
  };
  tick();
  return cv;
}

function ceremony(ui: CareerUI, promoted: boolean, unlockSkin: (id: string) => boolean, then: () => void): void {
  const c = ui.career;
  const b = ui.bee;
  const lg = c.league;
  const L = LEAGUES[lg]!;
  const finale = c.season.places[c.season.places.length - 1] ?? 6;
  const crownWon = lg === 6 && finale === 1;
  const ok = lg === 6 ? crownWon : promoted;
  if (!ok) {
    closeSeason(c, false, L.prize);
    ui.save();
    ui.screen(
      ui.topBar(),
      h('h1', {}, 'SO CLOSE'),
      h('div.sub', {}, lg === 6 ? `Only a win takes the Crown. ${finale}${finale === 2 ? 'nd' : finale === 3 ? 'rd' : 'th'} this time.` : `Top 3 in the finale moves you up; ${b.name} finished ${finale}. Another season in the ${L.name}.`),
      h('div.bubble', {}, b.personality === 'scrappy' ? 'Again. We go again.' : b.personality === 'hothead' ? 'NEXT SEASON IS OURS!' : 'We\'ll be ready next time, coach.'),
      ui.btn('CONTINUE', then, 'go'),
    );
    return;
  }
  // the big moment
  // this league's skin, or the next one you don't own yet
  let skinId = PROMO_SKIN[lg]!;
  let gotSkin = false;
  for (let k = 0; k < PROMO_SKIN.length && !gotSkin; k++) {
    skinId = PROMO_SKIN[(lg + k) % PROMO_SKIN.length]!;
    gotSkin = unlockSkin(skinId);
  }
  const bonus = Math.round(150 * L.purse);
  ui.host.wallet().pollen += bonus;
  ui.host.saveWallet();
  closeSeason(c, lg < 6, L.prize);
  if (lg === 6) b.record.trophies.push(L.prize);
  ui.save();
  const spr = h('canvas.pix.float', { width: 1, height: 1, style: 'width:96px' }) as HTMLCanvasElement;
  paint(spr, beeOf(b, 30, 0.3, ui.host.skin(), 'joy'));
  const s = ui.screen(
    h('div', { style: 'height:10px' }),
    h('h1', { style: 'font-size:26px' }, crownWon ? 'THE QUEEN\'S CROWN!' : 'PROMOTED!'),
    h('div', { style: 'display:flex;justify-content:center;align-items:flex-end;gap:12px' }, trophyCanvas(lg, 110), spr),
    crowd(),
    h('div.card', { style: 'text-align:center' },
      h('h2', {}, L.prize),
      h('div.note', { style: 'margin-top:4px' }, crownWon ? `${b.name} beat AURA for the Crown. The whole hive is chanting.` : `${b.name} moves up to the ${LEAGUES[lg + 1]!.name}.`),
      h('div.note', { style: 'margin-top:4px;color:#ffd84a' }, `✿ +${bonus} prize money${gotSkin ? ` · NEW SKIN: ${skinId.toUpperCase()} (Garage)` : ''}`),
      lg + 1 < LEAGUES.length && [2, 4, 6].includes(lg + 1) ? h('div.note', { style: 'margin-top:4px;color:#a6f58a' }, `Promotion means growth: ${b.name} is ready to become a ${STAGES[Math.min(4, b.stage + 1)]}.`) : null,
    ),
    h('div.bubble', {}, crownWon ? 'We did it... WE DID IT, COACH!' : b.personality === 'showoff' ? 'Did they get my good side?' : 'This is just the start!'),
    crownWon ? h('div.note', { style: 'text-align:center' }, `Bond: ${BOND_TIERS[Math.min(4, Math.floor(b.bond / 22))]!.name}. A legend can retire to the Hall of Legends whenever you choose.`) : null,
    ui.btn('CONTINUE', then, 'go'),
    crownWon && ui.retire ? ui.btn('RETIRE TO THE HALL OF LEGENDS', () => ui.retire!(), 'alt', 'pass the legacy on') : null,
  );
  s.dataset.screen = 'ceremony';
  lightBurst(ui.root);
  confetti(ui.root);
  ui.host.sfx('great');
}
