import { synth } from "../audio/synth";
import { POWERS, type PowerDef, TABS, type TabId } from "../content/powers";
import { SPECIES } from "../content/species";
import type { Game } from "../game";
import { h, icon, iconURL, toast } from "./dom";

const RECENT_KEY = "aeonfall.recentPowers";

/** How a power is used, shown under its description. */
function hintFor(p: PowerDef): string {
  switch (p.kind) {
    case "brush": return "Drag to paint · [ ] brush size";
    case "spawn": return "Tap or hold to place";
    case "settlers": return "Tap a spot: a band sets out to found a town";
    case "tool": return "Tap anything to look closer";
    case "force":
      if (p.force === "plague") return "Tap a town";
      return p.paint ? (p.sized ? "Drag to spread · brush size sets reach" : "Tap or drag to strike again and again") : p.sized ? "Tap · brush size sets reach" : "Tap to call it down";
    case "divine": return p.pair ? "Tap one town, then another" : "Tap a town";
    default: return "Awakens in a later age";
  }
}

/** The kind label shown as a chip on the detail card. */
function kindLabel(p: PowerDef): string {
  switch (p.kind) {
    case "brush": return "Terrain";
    case "spawn": return "Creature";
    case "settlers": return "People";
    case "tool": return "Tool";
    case "force": return TABS.find((t) => t.id === p.tab)?.name ?? "Force";
    case "divine": return "Divine act";
    default: return "Sealed";
  }
}

/**
 * The power board: a framed inventory at the bottom of the screen. Labelled tabs with counts,
 * a detail card for the chosen (or hovered) power with its brush controls, a row of recently
 * used powers, and a grid of labelled slots. It folds down to a slim bar.
 */
export class Toolbar {
  readonly el: HTMLElement;
  private tab: TabId = "terrain";
  private readonly tabsEl: HTMLElement;
  private readonly powersEl: HTMLElement;
  private readonly cardEl: HTMLElement;
  private readonly cardIcon: HTMLImageElement;
  private readonly cardName: HTMLElement;
  private readonly cardKind: HTMLElement;
  private readonly cardDesc: HTMLElement;
  private readonly cardHint: HTMLElement;
  private readonly brushEl: HTMLElement;
  private readonly sizeEl: HTMLElement;
  private readonly recentEl: HTMLElement;
  private readonly nameEl: HTMLElement;
  private hovered: PowerDef | null = null;
  private recent: string[] = [];
  private folded = false;

  constructor(private readonly game: Game) {
    try {
      this.recent = JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]").filter((id: string) => POWERS.some((p) => p.id === id)).slice(0, 6);
    } catch {
      this.recent = [];
    }
    this.sizeEl = h("span", { class: "size-val" }, String(game.brushSize));
    this.brushEl = h(
      "div",
      { class: "brushbar" },
      h("span", { class: "label" }, "SIZE"),
      h("button", { class: "px-btn", title: "Smaller brush ([)", "aria-label": "Smaller brush", onclick: () => this.size(-1) }, "−"),
      this.sizeEl,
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
    this.cardIcon = icon("mystery", "card-icon");
    this.cardName = h("div", { class: "card-name" });
    this.cardKind = h("span", { class: "kind-chip" });
    this.cardDesc = h("div", { class: "card-desc" });
    this.cardHint = h("div", { class: "card-hint" });
    this.cardEl = h(
      "div",
      { class: "board-card" },
      h("div", { class: "card-top" }, h("div", { class: "card-frame" }, this.cardIcon), h("div", { class: "card-title" }, this.cardName, this.cardKind)),
      this.cardDesc,
      this.cardHint,
      this.brushEl,
    );
    // Slim line used on phones and when the board is folded.
    this.nameEl = h("div", { class: "power-name" }, "Pick a power");

    this.tabsEl = h("div", { class: "tabs", role: "tablist" });
    for (const t of TABS) {
      const n = POWERS.filter((p) => p.tab === t.id).length;
      this.tabsEl.append(
        h("button", {
          class: "px-btn tab",
          role: "tab",
          "data-tab": t.id,
          title: `${t.name} (${TABS.indexOf(t) + 1})`,
          style: `--tab:${t.color}`,
          onclick: () => {
            synth.tab();
            if (this.folded) this.fold(false);
            this.setTab(t.id);
          },
        }, icon(t.icon), h("span", { class: "tab-name" }, t.name), h("span", { class: "tab-count" }, String(n))),
      );
    }
    const foldBtn = h("button", { class: "px-btn fold", title: "Fold the power board", "aria-label": "Fold the power board", onclick: () => this.fold(!this.folded) }, "▾");
    this.recentEl = h("div", { class: "recent" });
    this.powersEl = h("div", { class: "powers", role: "tabpanel" });
    const body = h("div", { class: "board-body px-panel" }, this.cardEl, h("div", { class: "board-right" }, this.recentEl, this.powersEl));
    this.el = h("div", { class: "toolbar board" }, this.nameEl, h("div", { class: "board-top" }, this.tabsEl, foldBtn), body);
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

  private fold(on: boolean) {
    this.folded = on;
    this.el.classList.toggle("folded", on);
    const b = this.el.querySelector<HTMLElement>(".fold");
    if (b) b.textContent = on ? "▴" : "▾";
    synth.click();
  }

  private size(d: number) {
    synth.click();
    const g = this.game;
    g.setBrush(g.brushSize === 0 && d > 0 ? 1 : g.brushSize + d * (g.brushSize >= 8 ? 2 : 1));
  }

  setTab(id: TabId) {
    this.tab = id;
    const t = TABS.find((q) => q.id === id);
    this.el.style.setProperty("--accent-tab", t?.color ?? "#f2c94c");
    for (const b of this.tabsEl.querySelectorAll<HTMLElement>(".tab")) {
      const on = b.dataset.tab === id;
      b.classList.toggle("active", on);
      b.setAttribute("aria-selected", String(on));
    }
    this.renderPowers();
  }

  private isLocked(p: PowerDef) {
    return (p.kind === "spawn" && p.discoverable && !this.game.discovered.has(SPECIES[p.species].key)) || (p.kind === "soon" && !!p.discoverable);
  }

  private slot(p: PowerDef, small = false): HTMLElement {
    const locked = this.isLocked(p);
    const soon = p.kind === "soon";
    const tabColor = TABS.find((t) => t.id === p.tab)?.color ?? "#f2c94c";
    const b = h("button", {
      class: `px-btn power${small ? " mini" : ""}${soon ? " soon" : ""}${locked ? " locked" : ""}`,
      "data-power": p.id,
      style: `--slot:${tabColor}`,
      title: locked ? "Witness this creature in a world first!" : `${p.name} — ${p.desc}`,
      "aria-label": locked ? "Undiscovered" : p.name,
      onclick: () => this.pick(p),
      onpointerenter: () => {
        this.hovered = p;
        this.showCard();
      },
      onpointerleave: () => {
        if (this.hovered === p) this.hovered = null;
        this.showCard();
      },
    }, icon(p.icon, "icon", locked));
    if (!small) b.append(h("span", { class: "slot-name" }, locked ? "???" : p.name));
    if (soon && !locked) b.append(h("span", { class: "badge" }, `M${p.milestone}`));
    if (locked) b.append(h("span", { class: "lock" }, "?"));
    return b;
  }

  private renderPowers() {
    const list = POWERS.filter((p) => p.tab === this.tab);
    this.powersEl.replaceChildren(...list.map((p) => this.slot(p)));
    this.powersEl.scrollLeft = 0;
    this.renderRecent();
    this.sync();
  }

  private renderRecent() {
    const items = this.recent.map((id) => POWERS.find((p) => p.id === id)).filter((p): p is PowerDef => !!p);
    this.recentEl.replaceChildren(h("span", { class: "label" }, items.length ? "RECENT" : "RECENT · none yet"), ...items.map((p) => this.slot(p, true)));
  }

  private remember(p: PowerDef) {
    this.recent = [p.id, ...this.recent.filter((id) => id !== p.id)].slice(0, 6);
    try {
      localStorage.setItem(RECENT_KEY, JSON.stringify(this.recent));
    } catch {
      /* private mode */
    }
    this.renderRecent();
  }

  private pick(p: PowerDef) {
    const g = this.game;
    if (this.isLocked(p)) {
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
    const on = g.activePower?.id !== p.id;
    g.selectPower(on ? p : null);
    if (on) {
      this.remember(p);
      if (p.tab !== this.tab) this.setTab(p.tab);
    }
  }

  private showCard() {
    const g = this.game;
    const p = this.hovered ?? g.activePower;
    const locked = p ? this.isLocked(p) : false;
    this.cardEl.classList.toggle("empty", !p);
    if (!p) {
      this.cardIcon.src = iconURL("star");
      this.cardName.textContent = "Choose a power";
      this.cardKind.textContent = `${POWERS.length} powers`;
      this.cardDesc.textContent = "Shape the land, call storms and fire, raise peoples, bless or curse their towns.";
      this.cardHint.textContent = "Drag the world to look around · pinch or scroll to zoom";
      return;
    }
    this.cardIcon.src = iconURL(p.icon, locked);
    this.cardName.textContent = locked ? "Unknown creature" : p.name;
    this.cardKind.textContent = kindLabel(p);
    this.cardKind.style.setProperty("--chip", TABS.find((t) => t.id === p.tab)?.color ?? "#f2c94c");
    this.cardDesc.textContent = locked ? "Witness it somewhere in the world to unlock it." : p.desc;
    this.cardHint.textContent = locked ? "" : hintFor(p);
  }

  private sync() {
    const g = this.game;
    const p = g.activePower;
    for (const b of this.el.querySelectorAll<HTMLElement>(".power")) b.classList.toggle("active", b.dataset.power === p?.id);
    for (const b of this.brushEl.querySelectorAll<HTMLElement>(".shape")) b.classList.toggle("active", b.dataset.shape === g.brushShape);
    this.sizeEl.textContent = String(g.brushSize);
    const sized = p?.kind === "brush" || (p?.kind === "force" && !!p.sized);
    this.brushEl.style.display = sized ? "flex" : "none";
    for (const b of this.brushEl.querySelectorAll<HTMLElement>(".shape")) b.style.display = p?.kind === "brush" ? "" : "none";
    this.nameEl.textContent = p ? `${p.name} — ${hintFor(p)}` : "Pick a power · drag to look around";
    this.showCard();
  }
}
