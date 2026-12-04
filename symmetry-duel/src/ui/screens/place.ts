/** Beli-style placement: binary-search duels to slot each new face into the ranking. */
import { InsertionSession } from "../../core/ranking";
import * as store from "../../core/store";
import type { Face } from "../../core/types";
import type { Screen } from "../app";
import { navigate } from "../app";
import { type Arena, createArena, type Side } from "../arena";
import { h, icon } from "../dom";
import { haptic } from "../haptics";
import { progressBar } from "../widgets";

export function placeScreen(): Screen {
  const el = h("section", { class: "screen screen-duel" });
  let arena: Arena | null = null;
  let session: InsertionSession<Face> | null = null;
  let face: Face | null = null;
  let duels: store.PlacementDuel[] = [];
  /** Which side the new face is on for the current duel (randomised to avoid position bias). */
  let newOnLeft = true;
  const skipped = new Set<string>();

  const close = () => {
    arena?.destroy();
    navigate("rank");
  };

  function nextFace() {
    face = store.unplaced().find((f) => !skipped.has(f.id)) ?? null;
    if (!face) {
      close();
      return;
    }
    session = new InsertionSession(store.ranked(), face);
    duels = [];
    if (session.done) void finish();
    else renderDuel();
  }

  function labels(): [string, string] {
    if (store.activeGroup().classMode) return ["Face A", "Face B"];
    const opp = session?.opponent;
    const n = face?.name ?? "";
    const o = opp?.name ?? "";
    return newOnLeft ? [n, o] : [o, n];
  }

  function renderDuel() {
    if (!session || !face) return;
    const opp = session.opponent;
    if (!opp) return;
    newOnLeft = Math.random() < 0.5;
    const [leftLabel, rightLabel] = labels();
    arena?.destroy();
    arena = createArena({
      left: newOnLeft ? face : opp,
      right: newOnLeft ? opp : face,
      leftLabel,
      rightLabel,
      onChoose: (side) => answer(side),
    });
    const remaining = store.unplaced().filter((f) => !skipped.has(f.id)).length;
    const shown = store.activeGroup().classMode ? "new face" : face.name;
    el.replaceChildren(
      h(
        "header",
        { class: "duel-head" },
        h("button", { class: "icon-btn", type: "button", "aria-label": "Stop placing", onclick: close }, icon("back")),
        h(
          "div",
          { class: "duel-title" },
          h("p", { class: "eyebrow" }, `Placing ${shown}${remaining > 1 ? ` · ${remaining - 1} more after this` : ""}`),
          h("h1", null, "Which is more symmetrical?"),
        ),
      ),
      h(
        "div",
        { class: "progress-wrap" },
        progressBar(session.progress, "Placement progress"),
        h("span", { class: "progress-text" }, `Duel ${session.step + 1} of up to ${session.maxSteps}`),
      ),
      arena.el,
      h("p", { class: "hint-text muted" }, "Tap or swipe toward the face that mirrors itself best."),
      h(
        "div",
        { class: "duel-actions" },
        h(
          "button",
          { class: "btn", type: "button", disabled: !session.canUndo, onclick: undo },
          icon("undo"),
          "Undo",
        ),
        h("button", { class: "btn", type: "button", onclick: () => arena?.choose("tie") }, "Too close"),
        h("button", { class: "btn btn-ghost", type: "button", onclick: skip }, "Skip"),
      ),
    );
  }

  async function answer(side: Side) {
    if (!session) return;
    const opp = session.opponent;
    if (!opp) return;
    const choice = side === "tie" ? "tie" : (side === "left") === newOnLeft ? "new" : "existing";
    session.answer(choice);
    duels.push({ opponentId: opp.id, choice });
    if (session.done) await finish();
    else renderDuel();
  }

  function undo() {
    if (!session?.canUndo) return;
    session.undo();
    duels.pop();
    haptic.tap();
    renderDuel();
  }

  function skip() {
    if (face) skipped.add(face.id);
    haptic.tap();
    nextFace();
  }

  async function finish() {
    if (!session || !face) return;
    const index = session.insertIndex;
    const total = session.ranked.length + 1;
    await store.commitPlacement(face.id, index, duels);
    haptic.placed();
    const name = store.activeGroup().classMode ? "New face" : face.name;
    arena?.destroy();
    arena = null;
    el.replaceChildren(
      h(
        "div",
        { class: "placed-card pop" },
        h("img", { class: "placed-img", src: store.imageUrl(face), alt: "" }),
        h("p", { class: "eyebrow" }, total === 1 ? "First face in the ranking" : "Placed"),
        h("div", { class: "placed-rank" }, `#${index + 1}`),
        h("p", null, `${name} is #${index + 1} of ${total}${duels.length ? ` after ${duels.length} ${duels.length === 1 ? "duel" : "duels"}` : ""}.`),
      ),
    );
    await new Promise((r) => setTimeout(r, 1100));
    if (el.isConnected) nextFace();
  }

  nextFace();
  return { el, focus: true, destroy: () => arena?.destroy() };
}
