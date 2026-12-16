/**
 * Photo mode: hides the interface, pauses the world, keeps the free camera (drag, wheel, pinch,
 * arrow keys) and exports the current view as a PNG at twice the screen resolution.
 */
import { synth } from "../audio/synth";
import type { Game } from "../game";
import { h, toast } from "./dom";

let active = false;
let wasPaused = false;
let bar: HTMLElement | null = null;

export function photoActive(): boolean {
  return active;
}

export function togglePhoto(game: Game): void {
  if (active) exitPhoto(game);
  else enterPhoto(game);
}

export function enterPhoto(game: Game): void {
  if (active) return;
  active = true;
  wasPaused = game.state.paused;
  if (!wasPaused) game.togglePause();
  game.selectPower(null);
  document.body.classList.add("photo-mode");
  if (game.renderer) game.renderer.hideCursor = true;
  bar = h("div", { class: "photo-bar px-panel" },
    h("span", { class: "muted" }, "Photo mode: drag and zoom to frame"),
    h("button", { class: "px-btn", onclick: () => void exportPhoto(game) }, "Save PNG (2×)"),
    h("button", { class: "px-btn", onclick: () => { game.setRenderOption("labels", game.renderOptions.labels === false); } }, "Labels"),
    h("button", { class: "px-btn", onclick: () => exitPhoto(game) }, "Exit"));
  document.body.append(bar);
}

export function exitPhoto(game: Game): void {
  if (!active) return;
  active = false;
  document.body.classList.remove("photo-mode");
  if (game.renderer) game.renderer.hideCursor = false;
  bar?.remove();
  bar = null;
  if (!wasPaused && game.state.paused) game.togglePause();
}

export async function exportPhoto(game: Game, scale = 2): Promise<string | null> {
  const url = game.renderPhoto(scale);
  if (!url) return null;
  synth.click();
  const a = document.createElement("a");
  a.href = url;
  a.download = `aeonfall-${game.seedLabel}-${Date.now()}.png`;
  a.click();
  toast("Photo saved");
  return url;
}
