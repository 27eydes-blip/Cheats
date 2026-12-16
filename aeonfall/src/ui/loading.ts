import { QUOTES, STATUS_LINES } from "../content/flavor";
import { renderPixelText } from "./font";
import { PlanetView } from "./planet";

/** Loading screen: rotating planet, whimsical status lines, quote and real progress. */
export class LoadingScreen {
  private readonly el = document.getElementById("loading")!;
  private readonly statusEl = document.getElementById("loading-status")!;
  private readonly fill = document.getElementById("loading-fill")!;
  private readonly pct = document.getElementById("loading-pct")!;
  private readonly planet = new PlanetView(document.getElementById("planet") as HTMLCanvasElement);
  private timer = 0;
  private shown = 0;
  private order: number[];
  private k = 0;

  constructor() {
    const title = document.getElementById("loading-title")!;
    title.replaceChildren(renderPixelText("AEONFALL", 5));
    // Shuffle once per load so returning players see different lines.
    this.order = STATUS_LINES.map((_, i) => i).sort(() => Math.random() - 0.5);
    const q = QUOTES[Math.floor(Math.random() * QUOTES.length)];
    const quote = document.getElementById("loading-quote")!;
    quote.textContent = `“${q.text}”`;
    const cite = document.createElement("cite");
    cite.textContent = `— ${q.by}`;
    quote.append(cite);
  }

  show() {
    this.el.classList.remove("done");
    this.el.style.display = "";
    this.shown = performance.now();
    this.planet.start();
    this.nextLine();
    this.timer = window.setInterval(() => this.nextLine(), 900);
  }

  private nextLine() {
    this.statusEl.textContent = STATUS_LINES[this.order[this.k++ % this.order.length]];
  }

  setProgress(f: number) {
    const p = Math.round(Math.max(0, Math.min(1, f)) * 100);
    this.fill.style.width = `${p}%`;
    this.pct.textContent = `${p}%`;
  }

  /** Hide, but keep the screen up for a minimum time so it never just flickers. */
  async hide(minMs = 1600) {
    const wait = minMs - (performance.now() - this.shown);
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    this.setProgress(1);
    clearInterval(this.timer);
    this.el.classList.add("done");
    await new Promise((r) => setTimeout(r, 500));
    this.planet.stop();
    this.el.style.display = "none";
  }
}
