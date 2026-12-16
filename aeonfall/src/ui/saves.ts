import { synth } from "../audio/synth";
import type { Game, WorldSource } from "../game";
import { GROUND_RGB } from "../render/palette";
import { fromShareString, inflate, toShareString } from "../save/codec";
import { AUTOSAVE_ID, type SaveMeta, deleteSave, listSaves, loadSaveData, newSaveId, putSave } from "../save/db";
import { readHeader } from "../save/snapshot";
import { calendar } from "../sim/calendar";
import { Ground } from "../sim/constants";
import { Cover } from "../sim/seasons";
import { h, toast } from "./dom";
import { closeModal, modal } from "./modals";

export interface SavesContext {
  game: Game;
  loadWorld: (src: WorldSource) => Promise<void>;
  showWorlds: () => void;
}

/** A tiny map image of the current world for the save list. */
export function makeThumb(game: Game, size = 64): string {
  const r = game.renderer;
  if (!r) return "";
  const p = r.painter;
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const ctx = c.getContext("2d")!;
  const img = ctx.createImageData(size, size);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const i = Math.floor((y * p.h) / size) * p.w + Math.floor((x * p.w) / size);
      let col = GROUND_RGB[p.ground[i]][0];
      if (p.river[i]) col = GROUND_RGB[Ground.Shallow][0];
      else if (p.cover[i] === Cover.Snow) col = GROUND_RGB[Ground.Snow][0];
      const o = (y * size + x) * 4;
      img.data[o] = col[0];
      img.data[o + 1] = col[1];
      img.data[o + 2] = col[2];
      img.data[o + 3] = 255;
    }
  ctx.putImageData(img, 0, 0);
  return c.toDataURL("image/png");
}

/** Snapshot the running world into IndexedDB. */
export async function saveWorld(game: Game, id: string, name: string, autosave = false): Promise<SaveMeta> {
  const { data, tick } = await game.snapshot();
  const now = Date.now();
  const existing = (await listSaves()).find((s) => s.id === id);
  const meta: SaveMeta = {
    id,
    name,
    seed: game.state.seed,
    size: game.state.size,
    tick,
    created: existing?.created ?? now,
    updated: now,
    thumb: makeThumb(game),
    bytes: data.byteLength,
    autosave,
  };
  await putSave(meta, data);
  return meta;
}

const kb = (n: number) => (n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

function describe(m: SaveMeta) {
  const c = calendar(m.tick);
  return `Year ${c.year}, ${c.seasonName} · ${m.size}² · ${kb(m.bytes)} · ${new Date(m.updated).toLocaleString()}`;
}

function download(name: string, data: Uint8Array) {
  const url = URL.createObjectURL(new Blob([data as BlobPart], { type: "application/octet-stream" }));
  const a = h("a", { href: url, download: `${name.replace(/[^\w.-]+/g, "_")}.aeon` });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

/** Validate compressed bytes and pull the seed label out of the header. */
async function inspectWorld(data: Uint8Array): Promise<WorldSource> {
  const header = readHeader(await inflate(data));
  return { seed: header.label || `world-${header.seed}`, size: header.w, data };
}

export async function showSaves(ctx: SavesContext) {
  const { game } = ctx;
  const list = h("div", { class: "save-list" }, h("p", { class: "muted" }, "Reading the archives…"));
  const nameIn = h("input", { class: "px-input", value: `${game.state.seed}`, maxlength: 40, "aria-label": "Save name" });
  const importIn = h("textarea", { class: "px-input share-box", rows: 3, placeholder: "Paste an AEON1: world string…", "aria-label": "World string to import" });
  const fileIn = h("input", { type: "file", accept: ".aeon,application/octet-stream", style: "display:none" }) as HTMLInputElement;

  const refresh = async () => {
    let saves: SaveMeta[] = [];
    try {
      saves = await listSaves();
    } catch (e) {
      list.replaceChildren(h("p", { class: "muted" }, `Saving is unavailable here: ${(e as Error).message}`));
      return;
    }
    if (!saves.length) {
      list.replaceChildren(h("p", { class: "muted" }, "No saved worlds yet. Your world also autosaves every two minutes."));
      return;
    }
    list.replaceChildren(...saves.map((m) => row(m)));
  };

  const row = (m: SaveMeta) => {
    let armed = false;
    const del = h("button", { class: "px-btn", title: "Delete", onclick: async () => {
      if (!armed) {
        armed = true;
        del.textContent = "Sure?";
        synth.deny();
        return;
      }
      await deleteSave(m.id);
      synth.click();
      void refresh();
    } }, "Del");
    return h("div", { class: "save-row", "data-save": m.id },
      h("img", { class: "save-thumb", src: m.thumb || "", alt: "" }),
      h("div", { class: "save-info" },
        h("div", { class: "save-name" }, m.autosave ? `⟳ ${m.name}` : m.name),
        h("div", { class: "muted small" }, describe(m))),
      h("div", { class: "save-actions" },
        h("button", { class: "px-btn primary", onclick: async () => {
          synth.tab();
          const data = await loadSaveData(m.id);
          closeModal();
          await ctx.loadWorld({ seed: m.seed, size: m.size, data });
        } }, "Load"),
        h("button", { class: "px-btn", title: "Copy as a share string", onclick: async () => {
          const data = await loadSaveData(m.id);
          const str = toShareString(data);
          try {
            await navigator.clipboard.writeText(str);
            toast(`World string copied (${kb(str.length)})`, "good");
          } catch {
            importIn.value = str;
            toast("Clipboard unavailable — the string is in the box below.");
          }
        } }, "Share"),
        h("button", { class: "px-btn", title: "Download as a file", onclick: async () => download(m.name, await loadSaveData(m.id)) }, "File"),
        del,
      ),
    );
  };

  const doImport = async (data: Uint8Array) => {
    try {
      const src = await inspectWorld(data);
      closeModal();
      await ctx.loadWorld(src);
      toast("World imported. Save it to keep it.", "good");
    } catch (e) {
      synth.deny();
      toast(`Could not import: ${(e as Error).message}`);
    }
  };
  fileIn.addEventListener("change", async () => {
    const f = fileIn.files?.[0];
    if (f) await doImport(new Uint8Array(await f.arrayBuffer()));
  });

  modal(
    h("h2", {}, "Saves"),
    h("div", { class: "form-row" }, nameIn,
      h("button", { class: "px-btn primary", "data-action": "save", onclick: async () => {
        synth.click();
        try {
          await saveWorld(game, newSaveId(), nameIn.value.trim() || game.state.seed);
          toast("World saved.", "good");
          void refresh();
        } catch (e) {
          toast(`Save failed: ${(e as Error).message}`);
        }
      } }, "Save world")),
    list,
    h("h2", {}, "Import"),
    importIn,
    h("div", { class: "buttons" },
      h("button", { class: "px-btn", onclick: async () => {
        try {
          await doImport(fromShareString(importIn.value));
        } catch (e) {
          synth.deny();
          toast((e as Error).message);
        }
      } }, "Import string"),
      h("button", { class: "px-btn", onclick: () => fileIn.click() }, "Open file"),
      h("button", { class: "px-btn", onclick: () => { synth.click(); ctx.showWorlds(); } }, "New world"),
    ),
    fileIn,
  );
  await refresh();
}

/** Autosave the current world (silently) into its own slot. */
export async function autosave(game: Game): Promise<void> {
  if (!game.renderer) return;
  await saveWorld(game, AUTOSAVE_ID, `Autosave — ${game.state.seed}`, true);
}

export async function latestAutosave(): Promise<SaveMeta | undefined> {
  try {
    return (await listSaves()).find((s) => s.id === AUTOSAVE_ID);
  } catch {
    return undefined;
  }
}
