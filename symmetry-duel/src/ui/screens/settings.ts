import * as store from "../../core/store";
import type { Theme } from "../../core/types";
import type { Screen } from "../app";
import { applyTheme, navigate, showExplainer } from "../app";
import { h, icon, toast } from "../dom";
import { haptic } from "../haptics";

export function settingsScreen(): Screen {
  const el = h("section", { class: "screen" });

  function render() {
    const s = store.settings();
    const themeSeg = h(
      "div",
      { class: "segmented", role: "radiogroup", "aria-label": "Theme" },
      (["system", "light", "dark"] as Theme[]).map((t) =>
        h(
          "button",
          {
            type: "button",
            role: "radio",
            "aria-checked": String(s.theme === t),
            onclick: async () => {
              await store.updateSettings({ theme: t });
              applyTheme();
              haptic.tap();
            },
          },
          t[0].toUpperCase() + t.slice(1),
        ),
      ),
    );

    const toggle = (label: string, hint: string, checked: boolean, onChange: (v: boolean) => void) =>
      h(
        "label",
        { class: "switch setting" },
        h("input", {
          type: "checkbox",
          checked,
          onchange: (e: Event) => onChange((e.target as HTMLInputElement).checked),
        }),
        h("span", { class: "switch-track", "aria-hidden": "true" }),
        h("span", null, h("strong", null, label), h("br"), h("span", { class: "muted small" }, hint)),
      );

    const count = store.totalFaces();
    el.replaceChildren(
      h("header", { class: "screen-head" }, h("h1", null, "Settings")),
      h(
        "div",
        { class: "card" },
        h("h2", null, "Appearance"),
        themeSeg,
        toggle("Haptic feedback", "Short vibrations when you choose (on supported phones).", s.haptics, (v) => void store.updateSettings({ haptics: v })),
      ),
      h(
        "div",
        { class: "card" },
        h("h2", null, "Groups & friends"),
        h("p", { class: "muted" }, "Class mode, group names, and sending photos to friends so they can vote on their own phones."),
        h("a", { class: "btn", href: "#/share" }, icon("users"), "Open Groups & friends"),
      ),
      h(
        "div",
        { class: "card" },
        h("h2", null, "About the scores"),
        h(
          "p",
          { class: "muted" },
          h("strong", null, "Your vote"),
          " (0-10) comes from your duels. ",
          h("strong", null, "Measured"),
          " (0-100) is computed from 478 face landmarks: matching points on both sides are mirrored across the midline between the eyes, and the leftover distance is scored. Neither number says anything about attractiveness or worth.",
        ),
        h("button", { class: "btn", type: "button", onclick: () => void showExplainer() }, icon("info"), "Show the explainer again"),
      ),
      h(
        "div",
        { class: "card" },
        h("h2", null, "Privacy"),
        h(
          "p",
          { class: "muted" },
          "Photos and scores are stored only in this browser (IndexedDB). Face detection runs on this device with MediaPipe; no photo or result is ever uploaded. ",
          `${count} ${count === 1 ? "photo" : "photos"} stored.`,
        ),
        h(
          "button",
          {
            class: "btn btn-danger btn-block",
            type: "button",
            onclick: async () => {
              if (!confirm("Delete all photos, rankings and settings from this device? This cannot be undone.")) return;
              await store.deleteEverything();
              applyTheme();
              haptic.warn();
              toast("All data deleted");
              navigate("rank");
              await showExplainer();
              await store.updateSettings({ explainerSeen: true });
            },
          },
          icon("trash"),
          "Delete all data",
        ),
      ),
      h("p", { class: "muted small center" }, "Symmetry Duel · a school project · works offline"),
    );
  }

  render();
  return { el, update: render };
}
