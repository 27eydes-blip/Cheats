import { canvasToBlob, loadImage } from "../../core/image";
import { rankingToCsv, type RankedRow, renderShareCard } from "../../core/exporters";
import { anonLabel } from "../../core/ranking";
import * as store from "../../core/store";
import type { Screen } from "../app";
import { isDark } from "../app";
import { h, icon, toast } from "../dom";
import { haptic } from "../haptics";
import { measuredPill, votePill } from "../widgets";

/** In class mode, names stay hidden on the results page until revealed. */
let revealed = false;

export function rankingsScreen(): Screen {
  const el = h("section", { class: "screen" });
  const render = () => el.replaceChildren(...content(render));
  render();
  return { el, update: render };
}

export function rankedRows(): RankedRow[] {
  const scores = store.voteScores();
  return store.ranked().map((face, i) => ({ rank: i + 1, face, vote: scores.get(face.id) ?? 5 }));
}

function content(rerender: () => void): Node[] {
  const s = store.settings();
  const rows = rankedRows();
  const waiting = store.unplaced();
  const hideNames = s.classMode && !revealed;
  const title = s.groupName || "Rankings";
  const duels = rows.reduce((n, r) => n + r.face.wins, 0);

  const header = h(
    "header",
    { class: "screen-head" },
    h("div", null, h("h1", null, title), h("p", { class: "muted" }, `${rows.length} ranked · ${duels} duels`)),
  );

  const out: Node[] = [header];

  if (waiting.length) {
    out.push(
      h(
        "a",
        { class: "banner", href: "#/place" },
        h("strong", null, `${waiting.length} ${waiting.length === 1 ? "photo" : "photos"} to place`),
        h("span", null, "Start duels →"),
      ),
    );
  }

  if (!rows.length) {
    out.push(
      h(
        "div",
        { class: "empty" },
        h("div", { class: "empty-art", "aria-hidden": "true" }, "◐"),
        h("h2", null, "No faces ranked yet"),
        h("p", { class: "muted" }, "Add photos of people who agreed to take part. Each new face is placed with a few quick duels."),
        h("a", { class: "btn btn-primary", href: "#/add" }, icon("plus"), "Add photos"),
      ),
    );
    return out;
  }

  const actions = h(
    "div",
    { class: "actions-row" },
    rows.length >= 2 ? h("a", { class: "btn btn-primary", href: "#/duel" }, icon("swords"), "Duel") : null,
    h("button", { class: "btn", type: "button", onclick: () => void sharePng(named(rows, hideNames)) }, icon("share"), "Share card"),
    h("button", { class: "btn", type: "button", onclick: () => exportCsv(named(rows, hideNames)) }, icon("table"), "CSV"),
  );
  out.push(actions);

  if (s.classMode) {
    out.push(
      h(
        "button",
        {
          class: `btn btn-block ${revealed ? "" : "btn-accent"}`,
          type: "button",
          onclick: () => {
            revealed = !revealed;
            haptic.placed();
            rerender();
          },
        },
        icon("eye"),
        revealed ? "Hide names" : "Reveal names",
      ),
    );
  }

  out.push(
    h(
      "ol",
      { class: "rank-list" },
      rows.map((r) => rankRow(r, hideNames)),
    ),
  );
  return out;
}

function rankRow(r: RankedRow, hideName: boolean): HTMLElement {
  const f = r.face;
  const name = hideName ? anonLabel(r.rank - 1) : f.name;
  return h(
    "li",
    null,
    h(
      "a",
      { class: `rank-row${r.rank <= 3 ? ` top top-${r.rank}` : ""}`, href: `#/face/${encodeURIComponent(f.id)}` },
      h("span", { class: "rank-num" }, r.rank),
      h("img", { class: "thumb", src: store.imageUrl(f), alt: "", loading: "lazy" }),
      h(
        "span",
        { class: "rank-info" },
        h("span", { class: "rank-name" }, name),
        h("span", { class: "rank-meta" }, `${f.wins}W · ${f.losses}L`),
      ),
      h("span", { class: "rank-pills" }, votePill(r.vote), measuredPill(f, true)),
    ),
  );
}

/** Rows with names swapped for "Face A/B" labels while names are hidden. */
function named(rows: RankedRow[], hide: boolean): RankedRow[] {
  return hide ? rows.map((r) => ({ ...r, face: { ...r.face, name: anonLabel(r.rank - 1) } })) : rows;
}

async function sharePng(rows: RankedRow[]) {
  try {
    toast("Making share card…");
    const images = new Map<string, CanvasImageSource>();
    await Promise.all(
      rows.slice(0, 8).map(async (r) => images.set(r.face.id, await loadImage(r.face.blob))),
    );
    const s = store.settings();
    const canvas = await renderShareCard(rows, images, { title: s.groupName || "Symmetry ranking", dark: isDark() });
    const blob = await canvasToBlob(canvas, "image/png");
    const file = new File([blob], "symmetry-ranking.png", { type: "image/png" });
    if (navigator.canShare?.({ files: [file] })) {
      await navigator.share({ files: [file], title: "Symmetry ranking" }).catch(() => download(blob, file.name));
    } else {
      download(blob, file.name);
    }
    haptic.placed();
  } catch (err) {
    console.error(err);
    toast("Could not make the share card.");
  }
}

function exportCsv(rows: RankedRow[]) {
  const csv = rankingToCsv(rows, store.settings().groupName);
  download(new Blob([csv], { type: "text/csv;charset=utf-8" }), "symmetry-ranking.csv");
  haptic.tap();
}

function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = h("a", { href: url, download: name });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
  toast(`Saved ${name}`);
}
