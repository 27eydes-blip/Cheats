import { synth } from "../audio/synth";
import { POWER_BY_ID } from "../content/powers";
import type { Game } from "../game";
import { h, icon, iconURL, toast } from "./dom";

/** Left column: undo, pause/play, time speed, inspect, and placeholders for later panels. */
export class SideColumn {
  readonly el: HTMLElement;
  private readonly pauseImg: HTMLImageElement;
  private readonly speedLabel: HTMLElement;
  private readonly undoBtn: HTMLButtonElement;
  private readonly inspectBtn: HTMLButtonElement;

  constructor(private readonly game: Game) {
    this.pauseImg = icon("pause");
    this.speedLabel = h("span", { class: "speed-label" }, "×1");
    this.undoBtn = h("button", {
      class: "px-btn", title: "Undo (Ctrl+Z)", "aria-label": "Undo",
      onclick: () => {
        synth.undo();
        game.undo();
      },
    }, icon("undo"));
    this.inspectBtn = h("button", {
      class: "px-btn", title: "Divine Eye — inspect", "aria-label": "Inspect",
      onclick: () => {
        synth.click();
        const p = POWER_BY_ID.get("inspect")!;
        game.selectPower(game.activePower?.id === "inspect" ? null : p);
      },
    }, icon("inspect"));
    const soon = (name: string, label: string, m: number) =>
      h("button", {
        class: "px-btn", title: `${label} (coming in milestone ${m})`, "aria-label": label,
        onclick: () => {
          synth.deny();
          toast(`${label} opens in a later age (milestone ${m}).`);
        },
      }, h("img", { class: "icon", src: iconURL(name), alt: "", style: "opacity:.45" }));

    this.el = h(
      "div",
      { class: "side" },
      this.undoBtn,
      h("button", {
        class: "px-btn", title: "Pause / play (Space)", "aria-label": "Pause or play",
        onclick: () => {
          synth.click();
          game.togglePause();
        },
      }, this.pauseImg),
      h("button", {
        class: "px-btn", title: "Time speed", "aria-label": "Time speed",
        onclick: () => {
          synth.click();
          game.cycleSpeed();
        },
      }, icon("speed"), this.speedLabel),
      h("div", { class: "sep" }),
      this.inspectBtn,
      soon("stats", "World stats", 3),
      soon("diplomacy", "Diplomacy", 5),
      soon("war", "Wars", 5),
      soon("atlas", "Atlas", 7),
    );
    game.onChange(() => this.sync());
    this.sync();
  }

  private sync() {
    const s = this.game.state;
    this.pauseImg.src = iconURL(s.paused ? "play" : "pause");
    this.speedLabel.textContent = `×${s.speed}`;
    this.undoBtn.disabled = s.stats.undoDepth === 0;
    this.inspectBtn.classList.toggle("active", this.game.activePower?.id === "inspect");
  }
}
