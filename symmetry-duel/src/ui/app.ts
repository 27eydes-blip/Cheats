/** App shell: hash router, bottom tab bar, theme, and the one-time explainer. */
import * as store from "../core/store";
import { h, icon, modal } from "./dom";
import { addScreen } from "./screens/add";
import { detailScreen } from "./screens/detail";
import { duelScreen } from "./screens/duel";
import { placeScreen } from "./screens/place";
import { rankingsScreen } from "./screens/rankings";
import { settingsScreen } from "./screens/settings";
import { shareScreen } from "./screens/share";

export interface Screen {
  el: HTMLElement;
  /** Called when stored data changes. Screens that hold in-progress state can ignore it. */
  update?: () => void;
  destroy?: () => void;
  /** Hide the tab bar (focused flows such as placement). */
  focus?: boolean;
}

type Route = { name: string; param?: string };

function parse(hash: string): Route {
  const parts = hash.replace(/^#\/?/, "").split("/").filter(Boolean);
  return { name: parts[0] ?? "rank", param: parts[1] ? decodeURIComponent(parts[1]) : undefined };
}

export function navigate(path: string): void {
  if (location.hash === `#/${path}`) render();
  else location.hash = `#/${path}`;
}

let current: Screen | null = null;
const view = h("main", { id: "view", tabindex: "-1" });

const tabs = [
  { route: "rank", label: "Ranking", icon: "trophy" as const },
  { route: "duel", label: "Duel", icon: "swords" as const },
  { route: "add", label: "Add", icon: "plus" as const, primary: true },
  { route: "settings", label: "Settings", icon: "gear" as const },
];
const tabbar = h(
  "nav",
  { class: "tabbar", "aria-label": "Main" },
  tabs.map((t) =>
    h(
      "a",
      { href: `#/${t.route}`, class: `tab${t.primary ? " tab-primary" : ""}`, dataset: { route: t.route } },
      icon(t.icon),
      h("span", null, t.label),
    ),
  ),
);

function screenFor(r: Route): Screen {
  switch (r.name) {
    case "add":
      return addScreen();
    case "place":
      return placeScreen();
    case "duel":
      return duelScreen();
    case "face":
      return r.param && store.getFace(r.param) ? detailScreen(r.param) : rankingsScreen();
    case "settings":
      return settingsScreen();
    case "share":
      return shareScreen();
    default:
      return rankingsScreen();
  }
}

function render(): void {
  const r = parse(location.hash);
  current?.destroy?.();
  current = screenFor(r);
  view.replaceChildren(current.el);
  document.body.classList.toggle("focus-mode", !!current.focus);
  for (const a of tabbar.querySelectorAll<HTMLAnchorElement>(".tab")) {
    const active =
      a.dataset.route === r.name ||
      (r.name === "face" && a.dataset.route === "rank") ||
      (r.name === "share" && a.dataset.route === "settings");
    if (active) a.setAttribute("aria-current", "page");
    else a.removeAttribute("aria-current");
  }
  window.scrollTo(0, 0);
}

export function applyTheme(): void {
  const t = store.settings().theme;
  const dark = t === "dark" || (t === "system" && matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", dark ? "#0f0f14" : "#f6f5fb");
}

export const isDark = () => document.documentElement.dataset.theme === "dark";

/** The one-time explainer: what symmetry is and is not, and how privacy works. */
export function showExplainer(): Promise<void> {
  const ok = h("button", { class: "btn btn-primary btn-block", type: "button" }, "I understand");
  const m = modal(
    [
      h("h2", { id: "explainer-title" }, "Before you start"),
      h(
        "ul",
        { class: "explainer" },
        h("li", null, h("strong", null, "Symmetry is not attractiveness or worth. "), "It is one narrow measurement of how closely the left and right sides of a face mirror each other. Every face is asymmetric, and that is normal."),
        h("li", null, h("strong", null, "The score is a rough measurement. "), "It changes with lighting, camera angle, lens distortion and expression. Two photos of the same person can score differently."),
        h("li", null, h("strong", null, "Only use photos of people who agreed. "), "Ask everyone first, and let anyone opt out at any time."),
        h("li", null, h("strong", null, "Everything stays on this device. "), "Photos are processed in your browser and never uploaded. They only leave your phone if you send a duel pack to friends yourself. You can delete all data in Settings."),
      ),
      ok,
    ],
    { labelledBy: "explainer-title", dismissible: false },
  );
  ok.addEventListener("click", () => m.close());
  return m.closed;
}

export async function startApp(root: HTMLElement): Promise<void> {
  root.replaceChildren(view, tabbar);
  await store.init();
  applyTheme();
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", applyTheme);
  store.subscribe(() => current?.update?.());
  window.addEventListener("hashchange", render);
  render();
  if (!store.settings().explainerSeen) {
    await showExplainer();
    await store.updateSettings({ explainerSeen: true });
  }
}
