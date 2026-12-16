/** Peoples codex, chronicle modal and the live events feed. */
import { synth } from "../audio/synth";
import { PEOPLES, SKILL_KEYS, VALUE_KEYS } from "../content/peoples";
import { SPECIES } from "../content/species";
import type { Game } from "../game";
import { CITY_ICONS, cityArt } from "../render/citygen";
import { calendar } from "../sim/calendar";
import type { CivEvent } from "../sim/civ/types";
import { relabel } from "./govpanel";
import { h, icon } from "./dom";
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
  const renderCreatures = () => {
    body.replaceChildren(h("div", { class: "creature-list" }, ...SPECIES.filter((s) => (s.kind ?? "creature") !== "folk").map((s) => {
      const known = game.discovered.has(s.key) || s.kind === "vehicle";
      return h("div", { class: "creature" }, icon(known ? s.key : "mystery", "icon big", !known),
        h("div", {}, h("b", {}, known ? s.name : "???"), h("p", { class: "muted small" }, known ? s.lore : "Not yet witnessed.")));
    })));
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

/** Live feed of the latest chronicle lines (fade out after a while). */
export class EventFeed {
  readonly el = h("div", { class: "feed", "aria-live": "polite" });
  constructor(game: Game, onClick: (ev: CivEvent) => void) {
    const important = new Set(["war", "conquest", "peace", "rival", "friend", "raid", "found", "divine", "grievance", "marriage", "rumor", "oath", "abandon", "aid",
      "election", "coup", "revolution", "movement", "regime", "emergency", "purge", "resist", "civilwar", "warning", "impeach", "scandal", "crash", "plague", "succession", "reform"]);
    game.eventListeners.add((ev) => {
      if (!important.has(ev.kind)) return;
      const line = eventLine(ev);
      line.addEventListener("click", () => onClick(ev));
      this.el.append(line);
      while (this.el.children.length > 4) this.el.firstElementChild?.remove();
      setTimeout(() => {
        line.classList.add("out");
        setTimeout(() => line.remove(), 600);
      }, 14000);
    });
  }
}
