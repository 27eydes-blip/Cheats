import * as store from "../core/store";
import { effectiveScore } from "../core/symmetry";
import type { Face } from "../core/types";
import { h, icon } from "./dom";

/** Bold 0-10 pill for the human duel score. */
export function votePill(vote: number, big = false): HTMLElement {
  return h(
    "span",
    { class: `pill pill-vote${big ? " pill-big" : ""}`, title: "Your vote (0-10, from duels)" },
    h("span", { class: "pill-value" }, vote.toFixed(1)),
    big ? h("span", { class: "pill-label" }, "Your vote") : null,
  );
}

/** Pill for the automatic measurement (0-100), or its state if not measured. */
export function measuredPill(face: Face, compact = false): HTMLElement {
  const score = effectiveScore(face.analysis, face.overrideSoftIssues);
  const label = compact ? null : h("span", { class: "pill-label" }, "Measured");
  if (store.isAnalyzing(face.id) || (!face.analysis && !compact)) {
    return h("span", { class: `pill pill-measured pending${compact ? "" : " pill-big"}`, title: "Measuring…" }, h("span", { class: "pill-value" }, "…"), label);
  }
  if (score === null) {
    return h(
      "span",
      { class: `pill pill-measured blocked${compact ? "" : " pill-big"}`, title: face.analysis ? "Not measured: photo check failed" : "Not measured" },
      h("span", { class: "pill-value" }, compact ? icon("warn", "icon icon-sm") : "—"),
      label,
    );
  }
  return h(
    "span",
    { class: `pill pill-measured${compact ? "" : " pill-big"}`, title: "Measured symmetry (0-100)" },
    h("span", { class: "pill-value" }, Math.round(score)),
    label,
  );
}

export function progressBar(fraction: number, label: string): HTMLElement {
  return h(
    "div",
    { class: "progress", role: "progressbar", "aria-valuemin": "0", "aria-valuemax": "100", "aria-valuenow": String(Math.round(fraction * 100)), "aria-label": label },
    h("div", { class: "progress-fill", style: `width:${Math.round(fraction * 100)}%` }),
  );
}
