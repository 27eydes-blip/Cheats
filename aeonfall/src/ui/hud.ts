import { synth } from "../audio/synth";
import type { Game } from "../game";
import { calendar } from "../sim/calendar";
import { h, icon } from "./dom";

/** Top bar: calendar, population, sound / menu buttons, and a small perf readout. */
export class Hud {
  readonly el: HTMLElement;
  readonly perf: HTMLElement;
  private readonly yearEl = h("span", {}, "Year 1");
  private readonly seasonEl = h("span", { class: "season" }, "");
  private readonly popEl = h("span", { class: "pop" }, "");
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
      h("div", { class: "hud-clock px-panel" }, this.yearEl, this.seasonEl, this.popEl),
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
    this.popEl.textContent = `♦ ${s.stats.entities.toLocaleString()} creatures`;
    this.soundBtn.replaceChildren(icon(synth.muted ? "sound_off" : "sound_on", "icon"));
    this.soundBtn.title = synth.muted ? "Sound off" : "Sound on";
    const r = this.game.renderer;
    this.perf.textContent =
      `${s.fps} fps · sim ${s.stats.tickMs.toFixed(2)} ms · ${s.stats.ticksPerSec} t/s\n` +
      `seed ${s.seed} · ${s.size}² · chunks ${r?.chunksRepaintedLastFrame ?? 0}`;
  }
}
