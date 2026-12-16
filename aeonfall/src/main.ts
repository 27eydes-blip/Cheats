import "./ui/styles.css";
import { synth } from "./audio/synth";
import { SPECIES } from "./content/species";
import { Game } from "./game";
import { Input } from "./input/input";
import { WORLD_SIZES } from "./sim/constants";
import { toast } from "./ui/dom";
import { Hud } from "./ui/hud";
import { InspectPanel } from "./ui/inspect";
import { LoadingScreen } from "./ui/loading";
import { type MenuActions, randomSeed, showMenu, showWelcome } from "./ui/modals";
import { SideColumn } from "./ui/side";
import { Toolbar } from "./ui/toolbar";

async function boot() {
  if (localStorage.getItem("aeonfall.reduceMotion") === "1") document.body.classList.add("reduce-motion");
  const params = new URLSearchParams(location.search);
  const seed = params.get("seed") || randomSeed();
  const sizeParam = Number(params.get("size"));
  const defaultSize = window.innerWidth < 700 ? 192 : 256;
  const size = (WORLD_SIZES as readonly number[]).includes(sizeParam) ? sizeParam : defaultSize;

  const loading = new LoadingScreen();
  loading.show();

  const canvas = document.getElementById("world") as HTMLCanvasElement;
  const game = new Game(canvas);
  const ui = document.getElementById("ui")!;

  const actions: MenuActions = {
    currentSeed: () => game.state.seed,
    currentSize: () => game.state.size,
    newWorld: async (s, sz) => {
      loading.show();
      loading.setProgress(0);
      await game.load(s, sz, (f) => loading.setProgress(f));
      const url = new URL(location.href);
      url.searchParams.set("seed", s);
      url.searchParams.set("size", String(sz));
      history.replaceState(null, "", url);
      await loading.hide(900);
      toast(`A new world: ${s}`, "gold");
    },
  };

  const inspect = new InspectPanel(game);
  const input = new Input(game, canvas);
  input.onInspect = (tx, ty) => inspect.show(tx, ty);
  input.onDenied = () => {
    synth.deny();
    toast("That power awakens in a later age.");
  };
  const hud = new Hud(game, () => showMenu(actions));
  ui.append(hud.el, hud.perf, new SideColumn(game).el, new Toolbar(game).el, inspect.el);

  game.discoveryListeners.add((key) => {
    const sp = SPECIES.find((s) => s.key === key);
    synth.discover();
    toast(`New creature witnessed: ${sp?.name ?? key}! Added to the Codex.`, "good", 3200);
  });

  try {
    await game.load(seed, size, (f) => loading.setProgress(f));
  } catch (e) {
    document.getElementById("loading-status")!.textContent = `The world failed to form: ${(e as Error).message}`;
    throw e;
  }
  await loading.hide();
  if (!params.has("nowelcome")) showWelcome(actions);

  // Expose a tiny debug handle for tests / the console.
  (window as unknown as { aeon: unknown }).aeon = { game };

  if (import.meta.env.PROD && "serviceWorker" in navigator) {
    navigator.serviceWorker.register("./sw.js").catch((err) => console.warn("SW registration failed", err));
  }
}

void boot();
