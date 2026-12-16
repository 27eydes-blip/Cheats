import { synth } from "../audio/synth";
import { NEWS, TIPS } from "../content/flavor";
import { WORLD_SIZES } from "../sim/constants";
import { h, icon } from "./dom";
import { renderPixelText } from "./font";

let open: HTMLElement | null = null;

export function closeModal() {
  open?.remove();
  open = null;
}

export function modal(...children: (Node | string)[]): HTMLElement {
  closeModal();
  const box = h("div", { class: "modal px-panel", role: "dialog", "aria-modal": "true" },
    h("button", { class: "px-btn x", "aria-label": "Close", onclick: () => { synth.click(); closeModal(); } }, icon("close", "icon sm")),
    ...children,
  );
  const back = h("div", { class: "modal-back", onclick: (e: Event) => { if (e.target === back) closeModal(); } }, box);
  document.body.append(back);
  open = back;
  return box;
}

window.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && open) closeModal();
});

export interface MenuActions {
  newWorld: (seed: string, size: number) => void;
  currentSeed: () => string;
  currentSize: () => number;
  showSaves: () => void;
  /** Resume the autosaved world, if any (label shown on the button). */
  continueLabel?: () => string | null;
  continueAutosave?: () => void;
  /** Render toggles shown in the menu. */
  toggles: () => { key: string; label: string; on: boolean; set: (v: boolean) => void }[];
}

export function showWelcome(actions: MenuActions) {
  const logo = h("div", { class: "logo" }, renderPixelText("AEONFALL", 6));
  modal(
    logo,
    h("p", { class: "tagline" }, "Shape the land. Seed the living. Watch the ages fall."),
    h("ul", { class: "tips" }, ...TIPS.slice(0, 4).map((t) => h("li", {}, t))),
    h("div", { class: "buttons" },
      h("button", { class: "px-btn", onclick: () => { synth.click(); showNews(actions); } }, "News"),
      h("button", { class: "px-btn", "data-action": "saves", onclick: () => { synth.click(); actions.showSaves(); } }, "Saves"),
      h("button", { class: "px-btn primary", "data-close": "1", onclick: () => { synth.unlock(); synth.tab(); closeModal(); } }, "Close"),
    ),
  );
  const cont = actions.continueLabel?.();
  if (cont && actions.continueAutosave) {
    open?.querySelector(".buttons")?.append(
      h("button", { class: "px-btn", "data-action": "continue", title: cont, onclick: () => { synth.tab(); closeModal(); actions.continueAutosave!(); } }, "Continue"),
    );
    open?.querySelector(".tips")?.after(h("p", { class: "muted small" }, `Last world: ${cont}`));
  }
  document.body.append(comet());
}

function comet(): HTMLElement {
  const existing = document.querySelector(".comet");
  existing?.remove();
  const c = h("button", {
    class: "px-btn comet", title: "Make a wish", "aria-label": "Make a wish",
    onclick: () => {
      synth.unlock();
      synth.discover();
      c.remove();
      modal(
        h("h2", {}, "A wish, received"),
        h("p", { class: "muted" }, "Somewhere, a small star brightens. Thank you for playing AEONFALL — every world you shape makes the next one better."),
        h("div", { class: "buttons" }, h("button", { class: "px-btn primary", onclick: () => closeModal() }, "Onward")),
      );
    },
  }, icon("star"));
  // The comet only floats while the welcome modal is open.
  const obs = new MutationObserver(() => {
    if (!open && document.body.contains(c)) {
      c.remove();
      obs.disconnect();
    }
  });
  obs.observe(document.body, { childList: true });
  return c;
}

export function showNews(actions: MenuActions) {
  modal(
    h("h2", {}, "News from the heavens"),
    ...NEWS.map((n) => h("div", { class: "news-item" }, h("div", { class: "date" }, n.date), h("h4", {}, n.title), h("p", {}, n.body))),
    h("div", { class: "buttons" }, h("button", { class: "px-btn", onclick: () => showWelcome(actions) }, "Back")),
  );
}

export function randomSeed(): string {
  const a = ["amber", "brine", "cinder", "dusk", "ember", "frost", "gale", "hollow", "iris", "jade", "kelp", "lumen", "moss", "nectar", "onyx", "pale", "quartz", "rust", "sable", "tide", "umber", "vale", "wild", "yarrow"];
  const b = ["crown", "reach", "hollow", "isle", "march", "spire", "fen", "deep", "shore", "vale", "wold", "barrow", "cairn", "dell", "ford", "glen"];
  const pick = <T,>(xs: T[]) => xs[Math.floor(Math.random() * xs.length)];
  return `${pick(a)}-${pick(b)}-${Math.floor(Math.random() * 900 + 100)}`;
}

export function showWorlds(actions: MenuActions) {
  const seedIn = h("input", { class: "px-input", value: actions.currentSeed(), "aria-label": "World seed", maxlength: 40 });
  const sizeSel = h("select", { class: "px-select", "aria-label": "World size" },
    ...WORLD_SIZES.map((s) => h("option", { value: s, selected: s === actions.currentSize() }, `${s}×${s}${s === 1024 ? " (desktop)" : ""}`)),
  );
  modal(
    h("h2", {}, "Worlds"),
    h("p", { class: "muted" }, "Every world grows from a seed. Share a seed and a friend gets the very same world."),
    h("div", { class: "form-row" }, h("label", {}, "Seed"), seedIn,
      h("button", { class: "px-btn", title: "Random seed", onclick: () => { synth.click(); seedIn.value = randomSeed(); } }, "🎲")),
    h("div", { class: "form-row" }, h("label", {}, "Size"), sizeSel),
    h("div", { class: "buttons" },
      h("button", { class: "px-btn primary", onclick: () => {
        synth.tab();
        const seed = seedIn.value.trim() || randomSeed();
        closeModal();
        actions.newWorld(seed, Number(sizeSel.value));
      } }, "Create world"),
      h("button", { class: "px-btn", onclick: async () => {
        synth.click();
        const url = `${location.origin}${location.pathname}?seed=${encodeURIComponent(actions.currentSeed())}&size=${actions.currentSize()}`;
        try {
          await navigator.clipboard.writeText(url);
        } catch {
          /* clipboard may be unavailable; the URL is still shown */
        }
        shareNote.textContent = `Link copied: ${url}`;
      } }, "Share this world"),
    ),
    h("div", { class: "buttons", style: "margin-top:8px" }, h("button", { class: "px-btn", onclick: () => { synth.click(); actions.showSaves(); } }, "Saved worlds")),
  );
  const shareNote = h("p", { class: "muted", style: "word-break:break-all" });
  open?.querySelector(".modal")?.append(shareNote);
}

export function showMenu(actions: MenuActions) {
  modal(
    h("h2", {}, "Menu"),
    h("div", { class: "buttons", style: "flex-direction:column;align-items:stretch" },
      h("button", { class: "px-btn", onclick: () => { synth.click(); showWelcome(actions); } }, "Welcome & tips"),
      h("button", { class: "px-btn", onclick: () => { synth.click(); actions.showSaves(); } }, "Saves / load / import"),
      h("button", { class: "px-btn", onclick: () => { synth.click(); showWorlds(actions); } }, "New world / share seed"),
      h("button", { class: "px-btn", onclick: () => { synth.click(); showNews(actions); } }, "News"),
      h("button", { class: "px-btn", onclick: () => {
        synth.click();
        if (document.fullscreenElement) void document.exitFullscreen();
        else void document.documentElement.requestFullscreen?.().catch(() => {});
      } }, "Toggle fullscreen"),
      h("button", { class: "px-btn", onclick: () => {
        document.body.classList.toggle("reduce-motion");
        localStorage.setItem("aeonfall.reduceMotion", document.body.classList.contains("reduce-motion") ? "1" : "0");
        synth.click();
      } }, "Toggle reduced motion"),
      h("button", { class: "px-btn", "data-action": "party-names", onclick: () => { synth.click(); void import("./govpanel").then((m) => m.showPartyNames()); } }, "Party names (Republic of the Dunes)"),
    ),
    h("h2", { style: "margin-top:16px" }, "Sky & water"),
    ...actions.toggles().map((t) => {
      const box = h("input", { type: "checkbox", checked: t.on, "data-toggle": t.key, "aria-label": t.label }) as HTMLInputElement;
      box.addEventListener("change", () => { synth.click(); t.set(box.checked); });
      return h("label", { class: "toggle-row px-btn", style: "text-transform:none" }, h("span", {}, t.label), box);
    }),
    h("p", { class: "muted" }, "Keys: Space pause · Ctrl+Z undo · WASD pan · +/− zoom · [ ] brush · 1–6 tabs · Esc deselect"),
  );
}
