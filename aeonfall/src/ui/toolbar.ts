import { synth } from "../audio/synth";
import { POWERS, type PowerDef, TABS, type TabId } from "../content/powers";
import { SPECIES } from "../content/species";
import type { Game } from "../game";
import { h, icon, toast } from "./dom";

/** Bottom toolbar: brush bar, current power name, 6 tabs and the power strip. */
export class Toolbar {
  readonly el: HTMLElement;
  private tab: TabId = "terrain";
  private readonly tabsEl: HTMLElement;
  private readonly powersEl: HTMLElement;
  private readonly nameEl: HTMLElement;
  private readonly brushEl: HTMLElement;
  private readonly sizeEl: HTMLElement;

  constructor(private readonly game: Game) {
    this.nameEl = h("div", { class: "power-name" }, "Pick a power");
    this.sizeEl = h("span", {}, String(game.brushSize));
    this.brushEl = h(
      "div",
      { class: "brushbar" },
      h("span", { class: "label" }, "BRUSH"),
      h("button", { class: "px-btn", title: "Smaller brush ([)", "aria-label": "Smaller brush", onclick: () => this.size(-1) }, "−"),
      h("button", { class: "px-btn", title: "Brush size", disabled: true }, this.sizeEl),
      h("button", { class: "px-btn", title: "Bigger brush (])", "aria-label": "Bigger brush", onclick: () => this.size(1) }, "+"),
      ...(["circle", "square", "spray"] as const).map((s) =>
        h("button", {
          class: "px-btn shape",
          "data-shape": s,
          title: `${s} brush`,
          "aria-label": `${s} brush`,
          onclick: () => {
            synth.click();
            game.setBrush(undefined, s);
          },
        }, icon(`brush_${s}`, "icon sm")),
      ),
    );
    this.tabsEl = h("div", { class: "tabs", role: "tablist" });
    for (const t of TABS) {
      this.tabsEl.append(
        h("button", {
          class: "px-btn tab",
          role: "tab",
          "data-tab": t.id,
          title: t.name,
          onclick: () => {
            synth.tab();
            this.setTab(t.id);
          },
        }, icon(t.icon), h("span", {}, t.name)),
      );
    }
    this.powersEl = h("div", { class: "powers px-panel", role: "tabpanel" });
    this.el = h("div", { class: "toolbar" }, this.brushEl, this.nameEl, this.tabsEl, this.powersEl);
    game.onChange(() => this.sync());
    game.discoveryListeners.add(() => this.renderPowers());
    window.addEventListener("keydown", (e) => {
      const tgt = e.target as HTMLElement | null;
      if (tgt && (tgt.tagName === "INPUT" || tgt.tagName === "SELECT")) return;
      const n = Number(e.key);
      if (n >= 1 && n <= TABS.length && !e.ctrlKey && !e.metaKey) this.setTab(TABS[n - 1].id);
    });
    this.setTab("terrain");
  }

  private size(d: number) {
    synth.click();
    const g = this.game;
    g.setBrush(g.brushSize === 0 && d > 0 ? 1 : g.brushSize + d * (g.brushSize >= 8 ? 2 : 1));
  }

  setTab(id: TabId) {
    this.tab = id;
    for (const b of this.tabsEl.querySelectorAll<HTMLElement>(".tab")) {
      const on = b.dataset.tab === id;
      b.classList.toggle("active", on);
      b.setAttribute("aria-selected", String(on));
    }
    this.renderPowers();
  }

  private isLocked(p: PowerDef) {
    return p.kind === "spawn" && p.discoverable && !this.game.discovered.has(SPECIES[p.species].key);
  }

  private renderPowers() {
    const list = POWERS.filter((p) => p.tab === this.tab);
    this.powersEl.replaceChildren(
      ...list.map((p) => {
        const locked = this.isLocked(p) || (p.kind === "soon" && p.discoverable);
        const soon = p.kind === "soon";
        const b = h("button", {
          class: `px-btn power${soon ? " soon" : ""}${locked ? " locked" : ""}`,
          "data-power": p.id,
          title: locked ? "Witness this creature in a world first!" : `${p.name} — ${p.desc}`,
          "aria-label": locked ? "Undiscovered creature" : p.name,
          onclick: () => this.pick(p),
        }, icon(p.icon, "icon", locked));
        if (soon && !locked) b.append(h("span", { class: "badge" }, `M${p.milestone}`));
        return b;
      }),
    );
    this.sync();
  }

  private pick(p: PowerDef) {
    const g = this.game;
    if (this.isLocked(p) || (p.kind === "soon" && p.discoverable)) {
      synth.deny();
      toast("Witness this creature in a world first!", "gold");
      return;
    }
    if (p.kind === "soon") {
      synth.deny();
      toast(`${p.name} awakens in a later age (milestone ${p.milestone}).`);
      return;
    }
    synth.click();
    g.selectPower(g.activePower?.id === p.id ? null : p);
  }

  private sync() {
    const g = this.game;
    const p = g.activePower;
    for (const b of this.powersEl.querySelectorAll<HTMLElement>(".power")) b.classList.toggle("active", b.dataset.power === p?.id);
    for (const b of this.brushEl.querySelectorAll<HTMLElement>(".shape")) b.classList.toggle("active", b.dataset.shape === g.brushShape);
    this.sizeEl.textContent = String(g.brushSize);
    this.brushEl.style.visibility = p?.kind === "brush" ? "visible" : "hidden";
    this.nameEl.textContent = p ? `${p.name} — ${p.desc}` : "Pick a power · drag to look around";
  }
}
