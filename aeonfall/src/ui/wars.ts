import { synth } from "../audio/synth";
import { PEOPLES } from "../content/peoples";
import type { Game } from "../game";
import type { CivEvent, WarView } from "../sim/civ/types";
import { h } from "./dom";

/** "Kingdom of the Saltreavers" → "Saltreavers". */
function shortName(name: string): string {
  const m = name.match(/ of (?:the )?(.+)$/);
  return m ? m[1] : name;
}

/** A nation's colour: its territory colour, else its people's banner. */
function colourOf(game: Game, town: number): string {
  const v = game.civ;
  const c = v?.cities.find((q) => q.id === town);
  if (!c) return "#888";
  const key = c.pol >= 0 ? 1000 + c.pol : c.id;
  return game.renderer?.territory.colorOf.get(key) ?? PEOPLES[c.ruler]?.palette.banner[0] ?? "#888";
}

/** Fly the camera to a war's front and keep it there. */
export function watchWar(game: Game, w: WarView): void {
  game.cam.following = -1;
  game.cam.x = w.fx * 4;
  game.cam.y = w.fy * 4;
  game.cam.zoom = Math.max(game.cam.zoom, 2.4);
}

/**
 * The great moments of a war, centre stage: the declaration (with a war horn), a town falling,
 * and victory. Each holds for a few seconds; "Watch" flies to the front.
 */
export class WarBanner {
  readonly el = h("div", { class: "war-banner", role: "alert", "aria-live": "assertive" });
  private timer = 0;

  constructor(private readonly game: Game) {
    game.eventListeners.add((ev) => this.onEvent(ev));
  }

  private onEvent(ev: CivEvent): void {
    if (ev.kind === "war" && ev.text.startsWith("WAR!")) {
      synth.warHorn();
      this.show("war", "\u2694 WAR \u2694", ev.text.replace(/^WAR!\s*/, ""), ev, 7000);
    } else if (ev.kind === "conquest" && /has fallen/.test(ev.text)) {
      synth.townFalls();
      this.show("fall", "A TOWN FALLS", ev.text, ev, 4500);
    } else if (ev.kind === "conquest" && /won the war/.test(ev.text)) {
      synth.victory();
      this.show("victory", "VICTORY", ev.text, ev, 6500);
    }
  }

  private show(kind: string, title: string, text: string, ev: CivEvent, ms: number): void {
    const watch = h("button", {
      class: "px-btn", onclick: () => {
        synth.click();
        const w = this.game.civ?.wars.find((q) => ev.a !== undefined && (q.townsA.includes(ev.a) || q.townsB.includes(ev.a)));
        if (w) watchWar(this.game, w);
        else if (ev.x !== undefined && ev.y !== undefined) {
          this.game.cam.following = -1;
          this.game.cam.x = ev.x * 4;
          this.game.cam.y = ev.y * 4;
          this.game.cam.zoom = Math.max(this.game.cam.zoom, 2.4);
        }
        this.hide();
      },
    }, kind === "victory" ? "See it" : "Watch the front");
    const close = h("button", { class: "px-btn tiny", "aria-label": "Close", onclick: () => this.hide() }, "\u2715");
    this.el.className = `war-banner px-panel show ${kind}`;
    this.el.replaceChildren(h("div", { class: "wb-title" }, title), h("div", { class: "wb-text" }, text), h("div", { class: "wb-btns" }, watch, close));
    clearTimeout(this.timer);
    this.timer = window.setTimeout(() => this.hide(), ms);
  }

  private hide(): void {
    this.el.classList.remove("show");
  }
}

/**
 * Wars in progress, under the rankings: who is fighting whom, the tug of war between their
 * wills, the siege of the town at the front, towns lost and soldiers fallen. Tap to watch.
 */
export class WarTracker {
  readonly el = h("div", { class: "wars px-panel" });
  private sig: string | null = null; // null: never synced (so a first sync with no wars still hides the panel)

  constructor(private readonly game: Game) {
    game.onChange(() => this.sync());
    this.sync();
  }

  private sync(): void {
    const wars = this.game.civ?.wars ?? [];
    const tick = this.game.state.stats.tick;
    const name = (id: number) => this.game.civ?.cities.find((c) => c.id === id)?.name ?? "";
    const sig = wars.map((w) => `${w.id}:${w.a}:${w.b}:${Math.round(w.ma * 50)}:${Math.round(w.mb * 50)}:${Math.round(w.siege * 50)}:${w.lostA}:${w.lostB}:${w.deadA}:${w.deadB}:${tick < w.arrive}`).join("|");
    if (sig === this.sig) return;
    this.sig = sig;
    this.el.classList.toggle("none", !wars.length);
    if (!wars.length) {
      this.el.replaceChildren();
      document.documentElement.style.setProperty("--wars-h", "0px");
      return;
    }
    const rows = wars.map((w) => {
      const ca = colourOf(this.game, w.a);
      const cb = colourOf(this.game, w.b);
      const share = Math.max(0.04, Math.min(0.96, w.ma / Math.max(0.01, w.ma + w.mb)));
      const bar = h("div", { class: "war-bar", title: "War will of each side" },
        h("span", { style: `width:${(share * 100).toFixed(0)}%;background:${ca}` }),
        h("span", { style: `width:${(100 - share * 100).toFixed(0)}%;background:${cb}` }));
      const front = tick < w.arrive
        ? `${w.naval ? "Fleets sail" : "Armies march"} on ${name(w.b)}`
        : `Siege of ${name(w.b)}: ${Math.min(99, Math.round(w.siege * 100))}%`;
      const chipA = h("span", { class: "chip" });
      chipA.style.background = ca;
      const chipB = h("span", { class: "chip" });
      chipB.style.background = cb;
      return h("button", {
        class: "war-row", title: `${w.nameA} against ${w.nameB}${w.reason ? `, over ${w.reason}` : ""}. Tap to watch the front.`,
        onclick: () => {
          synth.click();
          watchWar(this.game, w);
        },
      },
      h("div", { class: "war-sides" }, chipA, h("b", {}, shortName(w.nameA)), h("span", { class: "vs" }, "vs"), chipB, h("b", {}, shortName(w.nameB))),
      bar,
      h("div", { class: "war-front" }, front),
      h("div", { class: "war-stats" }, `Towns lost ${w.lostA}\u2013${w.lostB} \u00b7 Fallen ${w.deadA}\u2013${w.deadB}`));
    });
    this.el.replaceChildren(h("div", { class: "wars-head" }, "\u2694 Wars"), ...rows);
    requestAnimationFrame(() => document.documentElement.style.setProperty("--wars-h", `${this.el.offsetHeight + 6}px`));
  }
}
