/** Peoples codex, chronicle modal and the live events feed. */
import { synth } from "../audio/synth";
import { ANIMAL_BY_KEY, ANIMAL_CLASSES, ANIMAL_LIST, predatorsOf, type AnimalDef } from "../content/animals";
import { PEOPLES, SKILL_KEYS, VALUE_KEYS } from "../content/peoples";
import { SPECIES } from "../content/species";
import type { Game } from "../game";
import { CITY_ICONS, cityArt } from "../render/citygen";
import { calendar } from "../sim/calendar";
import type { CivEvent } from "../sim/civ/types";
import { relabel } from "./govpanel";
import { animalIconURL, h, icon } from "./dom";
import { modal } from "./modals";

function artImg(style: Parameters<typeof cityArt>[0], tier: number, scale = 2): HTMLCanvasElement {
  const a = cityArt(style, tier, 1, 0);
  const c = document.createElement("canvas");
  c.width = a.w;
  c.height = a.h;
  const ctx = c.getContext("2d")!;
  const img = ctx.createImageData(a.w, a.h);
  new Uint32Array(img.data.buffer).set(a.px);
  ctx.putImageData(img, 0, 0);
  c.className = "city-art";
  c.style.width = `${a.w * scale}px`;
  c.style.height = `${a.h * scale}px`;
  return c;
}

function iconCanvas(people: number, scale = 4): HTMLCanvasElement {
  const rows = CITY_ICONS[PEOPLES[people].cityStyle];
  const [b1, b2] = PEOPLES[people].palette.banner;
  const c = document.createElement("canvas");
  c.width = rows[0].length;
  c.height = rows.length;
  const ctx = c.getContext("2d")!;
  rows.forEach((r, y) => [...r].forEach((ch, x) => {
    if (ch === ".") return;
    ctx.fillStyle = ch === "B" ? b1 : ch === "b" ? b2 : "#140f1c";
    ctx.fillRect(x, y, 1, 1);
  }));
  c.className = "city-icon";
  c.style.width = `${c.width * scale}px`;
  c.style.height = `${c.height * scale}px`;
  return c;
}

const meter = (label: string, v: number, max: number, color: string) =>
  h("div", { class: "meter" }, h("span", {}, label), h("div", { class: "bar" }, Object.assign(h("div", { class: "fill" }), { style: `width:${(v / max) * 100}%;background:${color}` })), h("span", { class: "num" }, max === 1 ? v.toFixed(1) : `×${v.toFixed(1)}`));

/** The Codex: the five peoples (and the creatures). */
export function showCodex(game: Game, focus = 0, tab: "peoples" | "creatures" = "peoples") {
  const body = h("div", { class: "codex" });
  const tabs = h("div", { class: "codex-tabs" });
  const renderPeople = (p: number) => {
    const P = PEOPLES[p];
    const live = game.civ?.cities.filter((c) => c.ruler === p) ?? [];
    const pop = live.reduce((s, c) => s + c.pop, 0);
    body.replaceChildren(
      h("div", { class: "people-tabs" }, ...PEOPLES.map((q, k) => h("button", {
        class: `px-btn small${k === p ? " active" : ""}`, "data-people": q.key,
        onclick: () => { synth.tab(); renderPeople(k); },
      }, icon(`folk_${q.key}`, "icon sm"), q.name))),
      h("div", { class: "people-head" },
        icon(`folk_${P.key}`, "icon big"),
        iconCanvas(p),
        artImg(P.cityStyle, 3),
        h("div", {},
          h("h2", {}, P.name),
          h("p", { class: "lore" }, P.lore),
          h("p", { class: "muted small" }, `In this world: ${live.length} ${live.length === 1 ? "city" : "cities"}, ${pop} souls. Homeland: ${P.homeland.join(", ")}. War: ${P.war.style}.`),
        ),
      ),
      h("div", { class: "cols" },
        h("div", {}, h("h4", {}, "Skills"), ...SKILL_KEYS.map((s) => meter(s, P.skills[s], 2, P.skills[s] >= 1.5 ? "#5af06e" : P.skills[s] < 0.8 ? "#f07a50" : "#f2c94c")),
          ...Object.entries(P.extraSkills).map(([s, v]) => meter(s, v, 2, v >= 1.5 ? "#5af06e" : v < 0.8 ? "#f07a50" : "#f2c94c"))),
        h("div", {}, h("h4", {}, "Values"), ...VALUE_KEYS.map((v) => meter(v, P.values[v], 1, "#9ac8ff")),
          h("h4", {}, "Likes"), h("ul", {}, ...P.likes.map((l) => h("li", {}, `${l.tag} (+${l.weight})`))),
          h("h4", {}, "Dislikes"), h("ul", {}, ...P.dislikes.map((l) => h("li", {}, `${l.tag} (−${l.weight})`))),
          h("h4", {}, "Weaknesses"), h("ul", {}, ...P.weaknesses.map((w) => h("li", {}, w))),
          h("h4", {}, "Leaders"), h("ul", {}, ...P.leaders.map((l) => h("li", {}, l.title))),
        ),
      ),
    );
  };
  let clsFilter = "";
  const renderCreatures = () => {
    const filter = h("div", { class: "creature-filter" }, h("button", { class: `px-btn${clsFilter ? "" : " active"}`, onclick: () => { clsFilter = ""; renderCreatures(); } }, "All"),
      ...Object.entries(ANIMAL_CLASSES).map(([k, c]) => h("button", { class: `px-btn${clsFilter === k ? " active" : ""}`, title: c.name, onclick: () => { clsFilter = k; renderCreatures(); } },
        icon(`cls_${k}`), c.name)));
    const known = ANIMAL_LIST.filter((a) => game.discovered.has(a.key)).length;
    const list = h("div", { class: "creature-list" }, ...ANIMAL_LIST.filter((a) => !clsFilter || a.cls === clsFilter).map((a) => animalCard(a, game.discovered.has(a.key))),
      ...(clsFilter ? [] : SPECIES.filter((s) => s.kind === "vehicle").map((s) =>
        h("div", { class: "creature" }, icon(s.key, "icon big"), h("div", {}, h("b", {}, s.name), h("p", { class: "muted small" }, s.lore))))));
    body.replaceChildren(h("p", { class: "muted small" }, `${known} of ${ANIMAL_LIST.length} species witnessed.`), filter, list);
  };
  for (const [id, label] of [["peoples", "Peoples"], ["creatures", "Creatures"]] as const) {
    tabs.append(h("button", { class: `px-btn${id === tab ? " active" : ""}`, "data-codex": id, onclick: () => {
      synth.tab();
      for (const b of tabs.children) b.classList.toggle("active", (b as HTMLElement).dataset.codex === id);
      if (id === "peoples") renderPeople(focus);
      else renderCreatures();
    } }, label));
  }
  modal(h("h2", {}, "Codex"), tabs, body).classList.add("wide");
  if (tab === "peoples") renderPeople(focus);
  else renderCreatures();
}

const ACTIVE: Record<string, string> = { day: "Active by day", night: "Active by night", dusk: "Active at dusk and dawn", any: "Active at all hours" };
const WINTER: Record<string, string> = { migrate: "Migrates in winter", hibernate: "Hibernates in winter", coat: "Grows a winter coat", none: "Unchanged by winter" };
const GROUP: Record<string, string> = { herd: "Herd", pack: "Pack", flock: "Flock", school: "School", swarm: "Swarm", solitary: "Solitary" };

export function animalFacts(a: AnimalDef): string[] {
  const g = a.group.kind === "solitary" ? "Solitary" : `${GROUP[a.group.kind]} of ${a.group.min}\u2013${a.group.max}`;
  const prey = (a.prey ?? []).map((k) => ANIMAL_BY_KEY.get(k)?.name ?? k);
  const preds = predatorsOf(a.key).map((p) => p.name);
  return [
    `${a.size[0].toUpperCase()}${a.size.slice(1)} \u00b7 ${a.diet} \u00b7 ${g}`,
    `${ACTIVE[a.active]} \u00b7 ${WINTER[a.winter]}`,
    `Lives in: ${a.habitat.join(", ")}${a.fireproof ? " \u00b7 fireproof" : ""}`,
    ...(prey.length ? [`Hunts: ${prey.join(", ")}`] : []),
    ...(preds.length ? [`Hunted by: ${preds.join(", ")}`] : []),
    ...(a.keptBy?.length ? [`Kept by: ${a.keptBy.map((k) => PEOPLES.find((p) => p.key === k)?.name ?? k).join(", ")}`] : []),
  ];
}

export function classBadge(a: AnimalDef): HTMLElement {
  const c = ANIMAL_CLASSES[a.cls];
  return h("span", { class: "cls-badge", style: `color:${c.color}` }, icon(`cls_${a.cls}`), c.name);
}

function animalCard(a: AnimalDef, known: boolean): HTMLElement {
  if (!known) return h("div", { class: "creature" }, icon(a.key, "icon big", true),
    h("div", {}, h("b", {}, "???"), " ", classBadge(a), h("p", { class: "muted small" }, "Not yet witnessed.")));
  const variants = h("div", { class: "variants" }, ...a.variants.map((v, i) =>
    h("img", { class: "icon", src: animalIconURL(a.id, false, i), title: `${v.name}${v.rare ? " (rare)" : ""}`, alt: v.name })));
  return h("div", { class: "creature" }, icon(a.key, "icon big"),
    h("div", {}, h("b", {}, a.name), " ", classBadge(a), " ",
      h("button", { class: "px-btn tiny", title: "Hear it", onclick: () => synth.animal(a.sound) }, "\u266a"),
      h("div", { class: "facts" }, ...animalFacts(a).map((t) => h("div", {}, t))), variants,
      h("p", { class: "muted small" }, a.lore)));
}

function eventLine(ev: CivEvent): HTMLElement {
  const c = calendar(ev.tick);
  return h("div", { class: `ev ev-${ev.kind}` }, h("span", { class: "when" }, `Y${c.year} ${c.seasonName.slice(0, 3)}`), relabel(ev.text));
}

/** The chronicle: every line written since the world loaded. */
export function showChronicle(game: Game) {
  const list = h("div", { class: "chronicle" }, ...game.chronicle.slice().reverse().map(eventLine));
  if (!game.chronicle.length) list.append(h("p", { class: "muted" }, "Nothing has been written yet."));
  modal(h("h2", {}, "Chronicle"), list).classList.add("wide");
}

/**
 * Events: a one-line ticker above the toolbar with the latest important line, and a slide-up
 * panel with the recent ones. The panel opens from the ticker and closes with its button.
 * Both sit right of the left column and above the toolbar, so they never cover either.
 */
export class EventFeed {
  readonly el = h("div", { class: "feed" });
  private readonly ticker = h("button", { class: "ticker px-panel", "aria-expanded": "false", title: "Recent events" });
  private readonly list = h("div", { class: "feed-list", "aria-live": "polite" });
  private readonly panel = h("div", { class: "feed-panel px-panel", role: "dialog", "aria-label": "Recent events" });
  private count = 0;
  constructor(game: Game, onClick: (ev: CivEvent) => void) {
    const important = new Set(["war", "conquest", "peace", "rival", "friend", "raid", "found", "divine", "grievance", "marriage", "rumor", "oath", "abandon", "aid",
      "election", "coup", "revolution", "movement", "regime", "emergency", "purge", "resist", "civilwar", "warning", "impeach", "scandal", "crash", "plague", "succession", "reform", "wonder", "cruelty", "dread", "parade"]);
    const close = h("button", { class: "px-btn tiny", "aria-label": "Close events", onclick: () => this.toggle(false) }, "\u2715");
    const all = h("button", { class: "px-btn tiny", onclick: () => { this.toggle(false); showChronicle(game); } }, "Chronicle");
    this.panel.append(h("div", { class: "feed-head" }, h("b", {}, "Recent events"), h("span", { class: "grow" }), all, close), this.list);
    this.ticker.append(h("span", { class: "tick-badge" }, "0"), h("span", { class: "tick-text" }, "No news yet"));
    this.ticker.addEventListener("click", () => this.toggle());
    this.el.append(this.panel, this.ticker);
    game.eventListeners.add((ev) => {
      if (!important.has(ev.kind)) return;
      const line = eventLine(ev);
      line.addEventListener("click", () => onClick(ev));
      this.list.prepend(line);
      while (this.list.children.length > 30) this.list.lastElementChild?.remove();
      this.count++;
      const text = this.ticker.querySelector(".tick-text")!;
      text.textContent = relabel(ev.text);
      text.className = `tick-text ev-${ev.kind}`;
      this.ticker.querySelector(".tick-badge")!.textContent = String(Math.min(99, this.count));
      this.ticker.classList.remove("flash");
      void this.ticker.offsetWidth;
      this.ticker.classList.add("flash");
    });
  }

  toggle(open = !this.el.classList.contains("open")) {
    this.el.classList.toggle("open", open);
    this.ticker.setAttribute("aria-expanded", String(open));
    if (open) {
      this.count = 0;
      this.ticker.querySelector(".tick-badge")!.textContent = "0";
    }
  }
}
