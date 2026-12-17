import { synth } from "../audio/synth";
import type { Game } from "../game";
import { SEASONS, calendar } from "../sim/calendar";
import { DAY_TICKS, sunElevation } from "../render/sky";
import { h, icon } from "./dom";

/** Top bar: calendar, population, sound / menu buttons, and a small perf readout. */
export class Hud {
  readonly el: HTMLElement;
  readonly perf: HTMLElement;
  private readonly yearEl = h("span", {}, "Year 1");
  private readonly seasonEl = h("span", {}, "");
  private readonly popEl = h("span", { class: "pop" }, "");
  private readonly todEl = h("span", {}, "");
  /** Widest pop readout seen so far: the clock only ever grows, so it never jitters or rewraps. */
  private popW = 0;
  private readonly soundBtn: HTMLButtonElement;

  constructor(private readonly game: Game, onMenu: () => void) {
    this.soundBtn = h("button", {
      class: "px-btn", title: "Sound", "aria-label": "Toggle sound",
      onclick: () => {
        synth.unlock();
        synth.setMuted(!synth.muted);
        this.sync();
        synth.click();
      },
    });
    this.el = h(
      "div",
      { class: "hud" },
      h(
        "div",
        { class: "hud-clock px-panel" },
        this.yearEl,
        fixedWidth("season", this.seasonEl, SEASONS),
        fixedWidth("tod", this.todEl, ["☀ day", "◐ dawn", "◑ dusk", "☾ night"]),
        this.popEl,
      ),
      h(
        "div",
        { class: "hud-right" },
        this.soundBtn,
        h("button", {
          class: "px-btn", title: "Menu", "aria-label": "Menu",
          onclick: () => {
            synth.click();
            onMenu();
          },
        }, icon("settings")),
      ),
    );
    this.perf = h("div", { class: "perf" });
    game.onChange(() => this.sync());
    this.sync();
  }

  private sync() {
    const s = this.game.state;
    const c = calendar(s.stats.tick);
    this.yearEl.textContent = `Year ${c.year}`;
    this.seasonEl.textContent = c.seasonName;
    // Time of day as drawn (the renderer may shift the light for photos and screenshots).
    const lt = s.stats.tick + (this.game.renderer?.lightOffset ?? 0);
    const e = sunElevation(lt);
    this.todEl.textContent = e > 0.35 ? "☀ day" : e > -0.1 ? (Math.sin((2 * Math.PI * ((lt + DAY_TICKS * 0.3) % DAY_TICKS)) / DAY_TICKS) > 0 ? "◐ dawn" : "◑ dusk") : "☾ night";
    const wild = s.stats.entities - s.stats.folk;
    this.popEl.textContent = `⌂ ${s.stats.cities} · ☺ ${(this.game.civ?.cities.reduce((a, c) => a + c.pop, 0) ?? 0).toLocaleString()} · ♦ ${wild.toLocaleString()}`;
    this.popEl.title = "Cities · people · creatures";
    const pw = this.popEl.offsetWidth;
    if (pw > this.popW) {
      this.popW = pw;
      this.popEl.style.minWidth = `${pw}px`;
    }
    this.soundBtn.replaceChildren(icon(synth.muted ? "sound_off" : "sound_on", "icon"));
    this.soundBtn.title = synth.muted ? "Sound off" : "Sound on";
    const r = this.game.renderer;
    this.perf.textContent =
      `${s.fps} fps · sim ${s.stats.tickMs.toFixed(2)} ms · ${s.stats.ticksPerSec} t/s\n` +
      `seed ${s.seed} · ${s.size}² · chunks ${r?.chunksRepaintedLastFrame ?? 0}`;
  }
}

/**
 * A label that always takes the width of its widest possible text: every candidate sits
 * invisibly in the same grid cell, so a season or time-of-day change never resizes the HUD.
 */
function fixedWidth(cls: string, live: HTMLElement, options: readonly string[]): HTMLElement {
  live.className = "fw-live";
  return h("span", { class: `fw ${cls}` }, ...options.map((o) => h("span", { class: "fw-ghost", "aria-hidden": "true" }, o)), live);
}
