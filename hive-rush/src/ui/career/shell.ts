/**
 * The career shell: a DOM layer over the game for everything between races. Hatching, the Hive
 * Home, your bee's sheet, home upgrades, the week planner, race day's pre-race and post-race
 * screens. The 3D world stops drawing while this covers the screen (it costs nothing).
 */
import { Rng } from '../../core/rng';
import { BOND_TIERS, bondTier, greeting, MOODS, MOOD_COLOR, PERSONALITY, rating, STAGES, STAGE_CAP, statCap, STAT_LABEL, STATS, type Bee, type Stats } from '../../career/bee';
import { chooseEgg, endWeek, evolve, HOME_UPGRADES, newCareer, type Career, type Game, type HomeId } from '../../career/career';
import type { Rng as RngT } from '../../core/rng';
import { showWeek } from './week';
import { LocalCareerStore } from '../../career/store';
import type { DrillStats } from '../../career/drills';
import type { AbilityHook, RaceDay } from '../../career/raceday';
import { showPreRace } from './raceday';
import { installAbilities } from './abilities';
import { installLeagues } from './leagues';
import { installLegacy } from './legacy';
import { installFriends } from './friends';
import type { Skin } from '../../skins';
import { HiveHome } from './home';
import { beeOf, eggCanvas, ensureStyle, h, HexChart, lightBurst, spriteImage } from './kit';

export interface CareerHost {
  /** the shared Pollen wallet (the profile) */
  wallet(): { pollen: number };
  saveWallet(): void;
  /** the equipped skin, worn by your bee at every stage */
  skin(): Skin | null;
  freeRace(): void;
  /** fly a training game by hand; `done` gets what it measured */
  runDrill(game: Game, seed: number, done: (s: DrillStats) => void): void;
  /** race day: the scene runs the race (from a tick: a replay) */
  runCareerRace(day: RaceDay, done: (d: RaceDay) => void, from?: number): void;
  /** back to the title */
  exit(): void;
  sfx(kind: 'tap' | 'good' | 'great' | 'bad' | 'evolve'): void;
  /** add a skin to the garage; false if already owned */
  unlockSkin?(id: string): boolean;
}

/** A screen plug-in (week planner, race day, legacy...) registered by later modules. */
export type Screen = (ui: CareerUI) => HTMLElement;

export class CareerUI {
  readonly root: HTMLElement;
  readonly store = new LocalCareerStore();
  career: Career;
  private home: HiveHome | null = null;
  private chart: HexChart | null = null;
  private talkK = 0;
  open = false;
  /** extra home buttons from later build steps */
  readonly extras: { id: string; label: string; sub?: string; cls?: string; run: () => void }[] = [];

  constructor(readonly host: CareerHost) {
    ensureStyle();
    this.root = h('div#career');
    this.root.addEventListener('pointerdown', (e) => e.stopPropagation());
    this.root.addEventListener('keydown', (e) => e.stopPropagation());
    document.body.append(this.root);
    this.career = this.store.load() ?? newCareer(seedNow());
    this.extras.push({ id: 'week', label: 'THIS WEEK', sub: 'train · rest · feed · play', cls: 'go', run: () => showWeek(this) });
    installAbilities(this);
    installLeagues(this, (id) => this.host.unlockSkin?.(id) ?? false);
    installLegacy(this);
    installFriends(this);
    this.extras.push({ id: 'raceday', label: 'RACE DAY!', sub: 'see the field, pick a strategy', cls: 'go', run: () => showPreRace(this) });
  }

  /** ability hooks (the abilities module replaces these) */
  learnable: (b: Bee, rng: RngT) => string | null = () => null;
  abilityName: (id: string) => string = (id) => id.toUpperCase();
  abilityHooks: (b: Bee) => AbilityHook[] = () => [];
  /** the promotion ceremony (leagues module); without it a plain screen */
  promotion: ((promoted: boolean, then: () => void) => void) | null = null;
  /** the retirement flow (legacy module) */
  retire: (() => void) | null = null;

  /** Race day is over (or skipped): the week ends, maybe an evolution, back home. */
  finishWeek(then?: () => void): void {
    endWeek(this.career);
    this.save();
    this.maybeEvolve(() => (then ? then() : this.showHome()));
  }

  get bee(): Bee {
    return this.career.bee!;
  }

  save(): void {
    this.store.save(this.career);
  }

  /** Uncover the shell without changing screen (back from a drill or a race). */
  reopen(): void {
    this.open = true;
    this.root.style.display = 'flex';
  }

  show(): void {
    this.reopen();
    if (this.career.bee) this.showHome();
    else this.showHatch();
  }

  hide(): void {
    this.open = false;
    this.cleanup();
    this.root.style.display = 'none';
    this.root.replaceChildren();
  }

  private cleanup(): void {
    this.home?.stop();
    this.home = null;
    this.chart?.stop();
    this.chart = null;
  }

  /** Swap in a new screen. */
  screen(...kids: (Node | string | null | false)[]): HTMLElement {
    this.cleanup();
    const s = h('div.scr', {}, ...kids);
    this.root.replaceChildren(s);
    return s;
  }

  btn(label: string, run: () => void, cls = '', sub?: string, disabled = false): HTMLElement {
    const b = h(`button.btn${cls ? '.' + cls.split(' ').join('.') : ''}`, {
      onclick: () => {
        if (disabled) return;
        this.host.sfx('tap');
        run();
      },
    }, label, sub ? h('small', {}, sub) : null);
    if (disabled) b.setAttribute('disabled', '');
    return b;
  }

  /** A top bar: name, stage, week, league and Pollen. */
  topBar(): HTMLElement {
    const c = this.career;
    const b = c.bee;
    return h('div.top', {}, h('span', {}, b ? `${b.name} · ${STAGES[b.stage]}` : 'NEW BEE'), h('span', {}, `WEEK ${c.week + 1}`), h('span.pollen', {}, `✿ ${this.host.wallet().pollen}`));
  }

  meter(label: string, v: number, color: string, txt: string): HTMLElement {
    return h('div.row', { style: 'font-size:11px' }, h('span', { style: 'width:62px' }, label), h('div.bar', {}, h('i', { style: `width:${Math.max(0, Math.min(100, v))}%;background:${color}` })), h('span', { style: 'width:74px;text-align:right' }, txt));
  }

  // -------------------------------------------------------------------------------------------
  // hatching

  showHatch(): void {
    const c = this.career;
    if (!c.eggs) c.eggs = newCareer(seedNow()).eggs;
    let pick = 0;
    const L = c.legacy;
    const name = h('input', { type: 'text', maxLength: 8, value: c.hall.length ? '' : 'ZIP', placeholder: 'NAME', 'aria-label': 'bee name' }) as HTMLInputElement;
    name.addEventListener('pointerdown', (e) => e.stopPropagation());
    const hint = h('div.note', { style: 'text-align:center;min-height:32px' });
    const eggs = c.eggs!.map((egg, i) => {
      const t = h('div.card.tile', {
        onclick: () => {
          pick = i;
          this.host.sfx('tap');
          refresh();
        },
      }, h('div.float', { style: `animation-delay:${i * 0.4}s` }, eggCanvas(L ? Math.round(egg.hue * 0.5 + L.hue * 0.5) : egg.hue, egg.seed, 64)), h('b', {}, `EGG ${i + 1}`));
      t.dataset.egg = String(i);
      return t;
    });
    const refresh = (): void => {
      eggs.forEach((e, i) => e.classList.toggle('sel', i === pick));
      const egg = c.eggs![pick]!;
      hint.textContent = `“${egg.hint}”  Leans to ${egg.lean.map((s) => STAT_LABEL[s]).join(' + ')}.`;
    };
    refresh();
    this.screen(
      h('h1', {}, L ? 'A NEW GENERATION' : 'CHOOSE YOUR EGG'),
      h('div.sub', {}, L ? `${L.parent}'s legacy lives on: +${L.head} to every stat, ${L.ability ? 'one ability, ' : ''}and a trace of colour.` : 'Three eggs. Each one is a different bee. Pick the one that speaks to you.'),
      h('div.grid3', {}, ...eggs),
      hint,
      h('div.card', {}, h('h2', {}, 'NAME YOUR BEE'), h('div', { style: 'height:6px' }), name),
      this.btn('HATCH!', () => this.doHatch(pick, name.value), 'go'),
      c.hall.length ? null : this.btn('BACK', () => this.host.exit(), 'alt'),
    );
  }

  private doHatch(i: number, name: string): void {
    const c = this.career;
    const egg = c.eggs![i]!;
    const b = chooseEgg(c, i, name);
    this.save();
    // the egg cracks, light bursts, the larva and its personality appear
    const shell = eggCanvas(egg.hue, egg.seed, 110);
    const stage = h('div', { style: 'display:flex;flex-direction:column;align-items:center;gap:10px;margin-top:40px' }, h('div.shake', {}, shell));
    this.screen(h('h1', {}, 'IT\'S HATCHING!'), stage);
    this.host.sfx('good');
    setTimeout(() => {
      lightBurst(this.root);
      this.host.sfx('evolve');
      const p = PERSONALITY[b.personality];
      const spr = h('canvas.pix.float', { width: 1, height: 1, style: 'width:120px' }) as HTMLCanvasElement;
      paint(spr, beeOf(b, 30, 0.3));
      stage.replaceChildren(
        spr,
        h('h1', {}, `HELLO, ${b.name}!`),
        h('div.card', { style: 'text-align:center;width:100%' }, h('span.tag', {}, p.name), h('div', { style: 'margin-top:6px' }, p.blurb), h('div.note', { style: 'margin-top:4px' }, `Loves ${p.likes === 'boost' ? 'Boost Lab' : p.likes} training.`)),
        h('div.bubble', {}, greeting(b)),
        this.btn('TO THE HIVE HOME', () => this.showHome(), 'go'),
      );
    }, 1100);
  }

  // -------------------------------------------------------------------------------------------
  // the Hive Home

  showHome(): void {
    const c = this.career;
    const b = c.bee!;
    const room = new HiveHome(() => this.career, () => this.host.skin());
    const bubble = h('div.bubble', {}, greeting(b, this.talkK));
    room.onTapBee = (): void => {
      this.talkK++;
      bubble.textContent = greeting(b, this.talkK);
      bubble.style.animation = 'none';
      void bubble.offsetWidth;
      bubble.style.animation = '';
      this.host.sfx('tap');
    };
    const tier = BOND_TIERS[bondTier(b.bond)]!;
    const s = this.screen(
      this.topBar(),
      bubble,
      room.el,
      h('div.card', { style: 'padding:7px 10px;display:flex;flex-direction:column;gap:4px' },
        this.meter('MOOD', (b.mood + 1) * 20, MOOD_COLOR[b.mood]!, MOODS[b.mood]!),
        this.meter('BOND', b.bond, '#ff7ab8', tier.name),
        this.meter('FATIGUE', b.fatigue, b.fatigue > 60 ? '#ff6a4a' : '#9aa8c8', b.injury ? 'INJURED' : `${Math.round(b.fatigue)}%`),
      ),
      h('div.grid', {},
        ...this.extras.filter((x) => x.id === 'week').map((x) => this.btn(x.label, x.run, x.cls ?? 'go', `${c.actions.length}/3 done · ${x.sub}`)),
        this.btn('MY BEE', () => this.showBee(), '', `${PERSONALITY[b.personality].name} · OVR ${rating(b.stats)}`),
        ...this.extras.filter((x) => x.id !== 'week' && x.id !== 'raceday').map((x) => this.btn(x.label, x.run, x.cls ?? '', x.sub)),
        this.btn('UPGRADES', () => this.showUpgrades(), 'alt', 'nest · garden · wing'),
        this.btn('FREE RACE', () => this.host.freeRace(), 'alt', 'fly it yourself'),
        this.btn('MENU', () => this.host.exit(), 'alt'),
      ),
    );
    s.dataset.screen = 'home';
    this.home = room;
    room.start();
  }

  /** Let the room show a moment (eat, play, cheer) next time it is open. */
  homeAct(m: 'eat' | 'play' | 'cheer' | 'sleep'): void {
    this.home?.act(m);
  }

  // -------------------------------------------------------------------------------------------
  // the bee's sheet: stat chart, personality, mood, bond, growth

  showBee(prev?: Stats): void {
    const b = this.bee;
    const chart = new HexChart(230);
    const p = PERSONALITY[b.personality];
    const t = bondTier(b.bond);
    const next = BOND_TIERS[t + 1];
    const spr = h('canvas.pix.float', { width: 1, height: 1, style: 'width:72px' }) as HTMLCanvasElement;
    paint(spr, beeOf(b, 30, 0.2, this.host.skin()));
    const s = this.screen(
      this.topBar(),
      h('div.card.row', {}, spr, h('div', { style: 'flex:1' }, h('h2', {}, b.name), h('div', {}, h('span.tag', {}, p.name), ' ', h('span.tag', {}, STAGES[b.stage]!)), h('div.note', { style: 'margin-top:4px' }, p.blurb), h('div.note', {}, `Gen ${b.gen}${b.parent ? ` · child of ${b.parent}` : ''} · ${b.record.races} races · ${b.record.wins} wins`))),
      h('div.card', { style: 'display:flex;flex-direction:column;align-items:center' }, h('div.kv', { style: 'width:100%' }, h('span', {}, 'STATS'), h('span', {}, `OVR ${rating(b.stats)} · CAP ${statCap(b)}`)), chart.el),
      h('div.card', {},
        h('h2', {}, 'GROWTH'),
        h('div.stage', { style: 'margin:6px 0' }, ...STAGES.map((n, i) => h(i <= b.stage ? 'span.on' : 'span', {}, n))),
        h('div.note', {}, b.stage < 4 ? `Next: ${STAGES[b.stage + 1]} (cap ${STAGE_CAP[b.stage + 1]}). ${['Finish your first week.', 'Win promotion out of the Meadow Circuit.', 'Win promotion out of the Honey Masters.', 'Win promotion out of the Royal Grand Prix.'][b.stage]}` : 'A LEGEND. Nothing left to prove, except the Crown.'),
      ),
      h('div.card', {},
        h('h2', {}, `BOND · ${BOND_TIERS[t]!.name}`),
        h('div', { style: 'margin:6px 0' }, this.meter('', b.bond, '#ff7ab8', `${Math.round(b.bond)}/100`)),
        h('div.note', {}, next ? `At ${next.at}: ${next.unlock}.` : 'You and your bee think as one.'),
      ),
      this.btn('BACK', () => this.showHome(), 'alt'),
    );
    s.dataset.screen = 'bee';
    chart.set(b.stats, statCap(b), prev);
    this.chart = chart;
  }

  // -------------------------------------------------------------------------------------------
  // upgrades (Pollen)

  showUpgrades(): void {
    const c = this.career;
    const w = this.host.wallet();
    this.screen(
      this.topBar(),
      h('h1', {}, 'HIVE UPGRADES'),
      h('div.sub', {}, 'Spend Pollen on your home. Each upgrade helps every week.'),
      ...HOME_UPGRADES.map((u) => {
        const lv = c.home[u.id];
        const cost = u.costs[lv];
        return h('div.card', {},
          h('div.kv', {}, h('h2', {}, u.name), h('span.tag', {}, `LV ${lv}/${u.costs.length}`)),
          h('div.note', { style: 'margin:4px 0 8px' }, u.blurb),
          cost === undefined ? h('div.sub', {}, 'MAXED') : this.btn(`BUY · ✿ ${cost}`, () => this.buy(u.id, cost), w.pollen >= cost ? 'go' : 'alt', undefined, w.pollen < cost),
        );
      }),
      this.btn('BACK', () => this.showHome(), 'alt'),
    );
  }

  private buy(id: HomeId, cost: number): void {
    const w = this.host.wallet();
    if (w.pollen < cost) return;
    w.pollen -= cost;
    this.career.home[id]++;
    this.host.saveWallet();
    this.save();
    this.host.sfx('great');
    lightBurst(this.root);
    this.showUpgrades();
  }

  // -------------------------------------------------------------------------------------------
  // evolution

  /** Check for a growth stage; play the evolution moment, then `then()`. */
  maybeEvolve(then: () => void): void {
    const b = this.bee;
    const before = { ...b.stats };
    const old = b.stage;
    const s = evolve(this.career);
    if (s < 0) return then();
    this.save();
    const spr = h('canvas.pix', { width: 1, height: 1, style: 'width:140px' }) as HTMLCanvasElement;
    paint(spr, beeOf({ ...b, stage: old }, 30, 0));
    const title = h('h1', {}, `${b.name} IS EVOLVING...`);
    const body = h('div', { style: 'display:flex;flex-direction:column;align-items:center;gap:10px' }, h('div.shake', {}, spr));
    this.screen(h('div', { style: 'height:40px' }), title, body);
    this.host.sfx('good');
    let k = 0;
    const flick = setInterval(() => {
      k++;
      paint(spr, beeOf({ ...b, stage: k & 1 ? s : old }, 30, k * 0.1));
      if (k >= 9) {
        clearInterval(flick);
        lightBurst(this.root);
        this.host.sfx('evolve');
        paint(spr, beeOf(b, 30, 0.4, this.host.skin(), 'joy'));
        title.textContent = `${STAGES[s]}!`;
        const chart = new HexChart(200);
        body.append(
          h('div.sub', {}, `Stat cap ${STAGE_CAP[old]} → ${STAGE_CAP[s]} · +2 to every stat${s >= 2 ? ' · bigger wings' : ''}`),
          chart.el,
          this.btn('AMAZING!', then, 'go'),
        );
        chart.set(b.stats, statCap(b), before);
        this.chart = chart;
      }
    }, 140);
  }
}

/** Paint a sprite into a canvas (resizing it). */
export function paint(cv: HTMLCanvasElement, spr: { w: number; h: number; data: Uint32Array }): void {
  const img = spriteImage(spr as never);
  cv.width = img.width;
  cv.height = img.height;
  const g = cv.getContext('2d')!;
  g.clearRect(0, 0, cv.width, cv.height);
  g.drawImage(img, 0, 0);
}

/** A fresh career seed. Career randomness is seeded; only the very first seed comes from the clock. */
export function seedNow(): number {
  return new Rng(Date.now() >>> 0).nextU32();
}

export { STATS };
