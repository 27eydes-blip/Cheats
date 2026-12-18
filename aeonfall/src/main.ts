import "./ui/styles.css";
import { synth } from "./audio/synth";
import { SPECIES } from "./content/species";
import { Game } from "./game";
import { Input } from "./input/input";
import { DEFAULT_WORLD_SIZE, WORLD_SIZES } from "./sim/constants";
import { toast } from "./ui/dom";
import { Hud } from "./ui/hud";
import { InspectPanel } from "./ui/inspect";
import { EventFeed, showCodex } from "./ui/peoples";
import { LoadingScreen } from "./ui/loading";
import { type MenuActions, randomSeed, showMenu, showWelcome, showWorlds } from "./ui/modals";
import { autosave, latestAutosave, showSaves } from "./ui/saves";
import { loadSaveData } from "./save/db";
import { calendar } from "./sim/calendar";
import type { WorldSource } from "./game";
import { SideColumn } from "./ui/side";
import { WarBanner, WarTracker } from "./ui/wars";
import { RankingsPanel } from "./ui/rankings";
import { Toolbar } from "./ui/toolbar";

async function boot() {
  const styles = new URLSearchParams(location.search).get("styles");
  const bestiary = new URLSearchParams(location.search).get("bestiary");
  if (bestiary) {
    const { showBestiary } = await import("./ui/bestiary");
    showBestiary(bestiary === "gray");
    return;
  }
  const sprites = new URLSearchParams(location.search).get("sprites");
  if (sprites) {
    const { showSpriteSheet } = await import("./ui/spritesheet");
    showSpriteSheet(sprites === "gray");
    return;
  }
  const dunes = new URLSearchParams(location.search).get("dunes");
  const lod = new URLSearchParams(location.search).get("lod");
  if (styles || dunes || lod) {
    const sheets = await import("./ui/stylesheet");
    if (styles) sheets.showStyleSheet(styles === "gray");
    else if (dunes) sheets.showDunesSheet(dunes === "gray");
    else sheets.showLodSheet();
    return;
  }
  if (localStorage.getItem("aeonfall.reduceMotion") === "1") document.body.classList.add("reduce-motion");
  const params = new URLSearchParams(location.search);
  const seed = params.get("seed") || randomSeed();
  const sizeParam = Number(params.get("size"));
  const defaultSize = DEFAULT_WORLD_SIZE;
  const size = (WORLD_SIZES as readonly number[]).includes(sizeParam) ? sizeParam : defaultSize;

  const loading = new LoadingScreen();
  loading.show();

  const canvas = document.getElementById("world") as HTMLCanvasElement;
  const game = new Game(canvas);
  const ui = document.getElementById("ui")!;

  const loadWorld = async (src: WorldSource) => {
    loading.show();
    loading.setProgress(0);
    try {
      await game.load(src, (f) => loading.setProgress(f));
    } catch (e) {
      toast(`That world could not be loaded: ${(e as Error).message}`);
      await game.load({ seed: randomSeed(), size }, (f) => loading.setProgress(f));
    }
    const url = new URL(location.href);
    url.searchParams.set("seed", game.state.seed);
    url.searchParams.set("size", String(game.state.size));
    history.replaceState(null, "", url);
    await loading.hide(900);
    toast(src.data ? `Welcome back to ${game.state.seed}` : `A new world: ${game.state.seed}`, "gold");
  };

  const last = await latestAutosave();
  const actions: MenuActions = {
    currentSeed: () => game.state.seed,
    currentSize: () => game.state.size,
    newWorld: (s, sz) => void loadWorld({ seed: s, size: sz }),
    showSaves: () => void showSaves({ game, loadWorld, showWorlds: () => showWorlds(actions) }),
    continueLabel: () => {
      if (!last) return null;
      const c = calendar(last.tick);
      return `${last.seed}, Year ${c.year} ${c.seasonName}`;
    },
    continueAutosave: async () => {
      if (!last) return;
      await loadWorld({ seed: last.seed, size: last.size, data: await loadSaveData(last.id) });
    },
    toggles: () => [
      { key: "dayNight", label: "Day & night cycle", on: game.renderOptions.dayNight, set: (v) => game.setRenderOption("dayNight", v) },
      { key: "clouds", label: "Drifting clouds", on: game.renderOptions.clouds, set: (v) => game.setRenderOption("clouds", v) },
      { key: "borders", label: "Country borders", on: game.renderOptions.borders !== false, set: (v) => game.setRenderOption("borders", v) },
      { key: "animateWater", label: "Animated water", on: game.renderOptions.animateWater, set: (v) => game.setRenderOption("animateWater", v) },
    ],
  };

  const inspect = new InspectPanel(game, (p) => showCodex(game, p));
  const input = new Input(game, canvas);
  input.onInspect = (tx, ty) => inspect.show(tx, ty);
  input.onTap = (tx, ty) => inspect.tap(tx, ty);
  input.onDenied = () => {
    synth.deny();
    toast("That power awakens in a later age.");
  };
  const hud = new Hud(game, () => showMenu(actions));
  const feed = new EventFeed(game, (ev) => {
    if (ev.x === undefined || ev.y === undefined || !game.renderer) return;
    game.cam.x = ev.x * 4;
    game.cam.y = ev.y * 4;
    game.cam.zoom = Math.max(game.cam.zoom, 2);
  });
  const ranks = new RankingsPanel(game, (x, y) => {
    game.cam.following = -1;
    game.cam.x = x * 4;
    game.cam.y = y * 4;
    game.cam.zoom = Math.max(game.cam.zoom, 2);
  });
  const toolbar = new Toolbar(game);
  const wars = new WarTracker(game);
  const warBanner = new WarBanner(game);
  ui.append(hud.el, hud.perf, new SideColumn(game).el, ranks.el, wars.el, toolbar.el, inspect.el, feed.el, warBanner.el);
  // The ticker, events panel and left column keep clear of the toolbar, whatever its height.
  const setBar = () => document.documentElement.style.setProperty("--toolbar-h", `${Math.ceil(toolbar.el.getBoundingClientRect().height)}px`);
  new ResizeObserver(setBar).observe(toolbar.el);
  setBar();

  game.discoveryListeners.add((key) => {
    const sp = SPECIES.find((s) => s.key === key);
    synth.discover();
    const what = sp?.kind === "folk" ? "New people met" : sp?.kind === "creature" || !sp ? "New creature witnessed" : "First sighting";
    toast(`${what}: ${sp?.name ?? key} \u2014 added to the Codex`, "good", 2600);
  });

  try {
    await game.load({ seed, size }, (f) => loading.setProgress(f));
  } catch (e) {
    document.getElementById("loading-status")!.textContent = `The world failed to form: ${(e as Error).message}`;
    throw e;
  }
  await loading.hide();
  if (!params.has("nowelcome")) showWelcome(actions);

  // Autosave every two minutes and whenever the app is backgrounded (phones kill PWAs).
  let saving = false;
  const doAutosave = async () => {
    if (saving || !game.renderer) return;
    saving = true;
    try {
      await autosave(game);
    } catch (e) {
      console.warn("Autosave failed", e);
    } finally {
      saving = false;
    }
  };
  setInterval(() => void doAutosave(), 120_000);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") void doAutosave();
  });

  // Expose a tiny debug handle for tests / the console.
  (window as unknown as { aeon: unknown }).aeon = { game, autosave: doAutosave, inspect, codex: (tab: "peoples" | "creatures") => showCodex(game, 0, tab) };

  if (import.meta.env.PROD && "serviceWorker" in navigator) {
    navigator.serviceWorker.register("./sw.js").catch((err) => console.warn("SW registration failed", err));
  }
}

void boot();
