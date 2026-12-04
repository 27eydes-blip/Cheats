/** Refinement duels: random matchups between ranked faces, Elo K = 32. */
import { pickDuelPair } from "../../core/ranking";
import * as store from "../../core/store";
import type { Face } from "../../core/types";
import type { Screen } from "../app";
import { type Arena, createArena, type Side } from "../arena";
import { h, icon } from "../dom";

export function duelScreen(): Screen {
  const el = h("section", { class: "screen screen-duel" });
  let arena: Arena | null = null;
  let last: [string, string] | undefined;
  let count = 0;

  function next() {
    const ranked = store.ranked();
    arena?.destroy();
    if (ranked.length < 2) {
      el.replaceChildren(
        h("header", { class: "screen-head" }, h("h1", null, "Duel")),
        h(
          "div",
          { class: "empty" },
          h("div", { class: "empty-art", "aria-hidden": "true" }, "⚔"),
          h("h2", null, "Need at least two ranked faces"),
          h("p", { class: "muted" }, "Add photos and place them first. Duels then fine-tune the order."),
          h("a", { class: "btn btn-primary", href: store.unplaced().length ? "#/place" : "#/add" }, store.unplaced().length ? "Place photos" : "Add photos"),
        ),
      );
      return;
    }
    const pair = pickDuelPair(ranked, Math.random, last) as [Face, Face];
    last = [pair[0].id, pair[1].id];
    const classMode = store.activeGroup().classMode;
    arena = createArena({
      left: pair[0],
      right: pair[1],
      leftLabel: classMode ? "Face A" : pair[0].name,
      rightLabel: classMode ? "Face B" : pair[1].name,
      onChoose: (side) => choose(pair, side),
    });
    el.replaceChildren(
      h(
        "header",
        { class: "duel-head" },
        h(
          "div",
          { class: "duel-title" },
          h("p", { class: "eyebrow" }, count ? `${count} ${count === 1 ? "duel" : "duels"} this session` : "Refine the ranking"),
          h("h1", null, "Which is more symmetrical?"),
        ),
      ),
      arena.el,
      h("p", { class: "hint-text muted" }, "Tap or swipe toward your pick. Each duel nudges the ratings (Elo)."),
      h(
        "div",
        { class: "duel-actions" },
        h("button", { class: "btn", type: "button", onclick: () => arena?.choose("tie") }, "Too close"),
        h("button", { class: "btn btn-ghost", type: "button", onclick: next, "aria-label": "New pair" }, icon("refresh"), "Skip"),
        h("a", { class: "btn btn-ghost", href: "#/rank" }, "Done"),
      ),
    );
  }

  async function choose(pair: [Face, Face], side: Side) {
    await store.recordDuel(pair[0].id, pair[1].id, side === "left" ? "a" : side === "right" ? "b" : "tie");
    count++;
    if (el.isConnected) next();
  }

  next();
  return { el, destroy: () => arena?.destroy() };
}
