import { synth } from "../audio/synth";
import { POWER_BY_ID } from "../content/powers";
import type { Game } from "../game";
import { showChronicle, showCodex } from "./peoples";
import { togglePhoto } from "./photo";
import { h, icon, iconURL, toast } from "./dom";

/** Left column: undo, pause/play, time speed, inspect, and placeholders for later panels. */
export class SideColumn {
  readonly el: HTMLElement;
  private readonly pauseImg: HTMLImageElement;
  private readonly speedLabel: HTMLElement;
  private readonly undoBtn: HTMLButtonElement;
  private readonly inspectBtn: HTMLButtonElement;
  private readonly relBtn: HTMLButtonElement;
  private readonly polBtn: HTMLButtonElement;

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
        class: "px-btn soon", title: `${label} (coming in milestone ${m})`, "aria-label": label,
        onclick: () => {
          synth.deny();
          toast(`${label} opens in a later age (milestone ${m}).`);
        },
      }, h("img", { class: "icon", src: iconURL(name), alt: "", style: "opacity:.45" }));

    this.relBtn = h("button", {
      class: "px-btn", title: "Relations overlay — lines between cities (green friends, red foes)", "aria-label": "Relations overlay",
      "data-side": "relations",
      onclick: () => {
        synth.click();
        game.setRenderOption("relations", !game.renderOptions.relations);
        toast(game.renderOptions.relations ? "Relations overlay on" : "Relations overlay off");
      },
    }, icon("diplomacy"));
    this.polBtn = h("button", {
      class: "px-btn", title: "Politics overlay — states, federations, legitimacy and backsliding warnings", "aria-label": "Politics overlay",
      "data-side": "politics",
      onclick: () => {
        synth.click();
        game.setRenderOption("politics", !game.renderOptions.politics);
        toast(game.renderOptions.politics ? "Politics overlay on" : "Politics overlay off");
      },
    }, icon("crown"));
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
      this.relBtn,
      this.polBtn,
      h("button", {
        class: "px-btn", title: "Chronicle — everything that happened", "aria-label": "Chronicle", "data-side": "chronicle",
        onclick: () => { synth.click(); showChronicle(game); },
      }, icon("scroll")),
      h("button", {
        class: "px-btn", title: "Codex — peoples and creatures", "aria-label": "Codex", "data-side": "codex",
        onclick: () => { synth.click(); showCodex(game); },
      }, icon("codex")),
      h("button", {
        class: "px-btn", title: "Photo mode (P): hide the interface, pause, frame a shot and save a 2× PNG", "aria-label": "Photo mode", "data-side": "photo",
        onclick: () => { synth.click(); togglePhoto(game); },
      }, icon("camera")),
      soon("stats", "World stats", 3),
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
    this.relBtn.classList.toggle("active", !!this.game.renderOptions.relations);
    this.polBtn.classList.toggle("active", !!this.game.renderOptions.politics);
  }
}
