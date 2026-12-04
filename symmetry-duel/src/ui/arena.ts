/**
 * The head-to-head duel: two face cards side by side. Choose by tapping a card,
 * swiping towards it, or with the arrow keys (down = too close to call).
 */
import { imageUrl } from "../core/store";
import type { Face } from "../core/types";
import { h, reducedMotion, wait } from "./dom";
import { haptic } from "./haptics";

export type Side = "left" | "right" | "tie";

export interface ArenaOptions {
  left: Face;
  right: Face;
  leftLabel: string;
  rightLabel: string;
  onChoose: (side: Side) => void | Promise<void>;
}

export interface Arena {
  el: HTMLElement;
  /** Programmatically choose (used by the "too close" button). */
  choose: (side: Side) => void;
  destroy: () => void;
}

const SWIPE_PX = 60;

export function createArena(opts: ArenaOptions): Arena {
  let busy = false;
  const card = (face: Face, label: string, side: "left" | "right") =>
    h(
      "button",
      {
        class: `duel-card enter enter-${side}`,
        type: "button",
        "aria-label": `${label} is more symmetrical`,
        onclick: () => choose(side),
      },
      h("img", { src: imageUrl(face), alt: label, draggable: "false" }),
      h("span", { class: "duel-label" }, label),
    );
  const leftCard = card(opts.left, opts.leftLabel, "left");
  const rightCard = card(opts.right, opts.rightLabel, "right");
  const vs = h("div", { class: "vs", "aria-hidden": "true" }, "VS");
  const el = h("div", { class: "arena", role: "group", "aria-label": "Which face is more symmetrical?" }, leftCard, vs, rightCard);

  requestAnimationFrame(() => {
    leftCard.classList.remove("enter", "enter-left");
    rightCard.classList.remove("enter", "enter-right");
  });

  async function choose(side: Side) {
    if (busy) return;
    busy = true;
    haptic.choose();
    resetDrag();
    if (side === "tie") {
      leftCard.classList.add("tie");
      rightCard.classList.add("tie");
    } else {
      (side === "left" ? leftCard : rightCard).classList.add("win");
      (side === "left" ? rightCard : leftCard).classList.add("lose");
    }
    await wait(320);
    await opts.onChoose(side);
  }

  // Swipe towards a card to pick it.
  let startX = 0;
  let startY = 0;
  let dragging = false;
  let pointerId = -1;
  const resetDrag = () => {
    el.style.removeProperty("--drag");
    leftCard.classList.remove("hint");
    rightCard.classList.remove("hint");
  };
  el.addEventListener("pointerdown", (e) => {
    if (busy || e.pointerType === "mouse") return;
    startX = e.clientX;
    startY = e.clientY;
    dragging = true;
    pointerId = e.pointerId;
  });
  el.addEventListener("pointermove", (e) => {
    if (!dragging || e.pointerId !== pointerId) return;
    const dx = e.clientX - startX;
    const dy = e.clientY - startY;
    if (Math.abs(dy) > Math.abs(dx) * 1.2) return;
    if (!reducedMotion()) el.style.setProperty("--drag", `${Math.max(-40, Math.min(40, dx / 3))}px`);
    leftCard.classList.toggle("hint", dx < -SWIPE_PX / 2);
    rightCard.classList.toggle("hint", dx > SWIPE_PX / 2);
  });
  const end = (e: PointerEvent) => {
    if (!dragging || e.pointerId !== pointerId) return;
    dragging = false;
    const dx = e.clientX - startX;
    const dy = e.clientY - startY;
    if (Math.abs(dx) > SWIPE_PX && Math.abs(dx) > Math.abs(dy) * 1.2) {
      // Suppress the click that would follow on the card under the finger.
      el.addEventListener("click", (ev) => ev.stopPropagation(), { capture: true, once: true });
      void choose(dx < 0 ? "left" : "right");
    } else {
      resetDrag();
    }
  };
  el.addEventListener("pointerup", end);
  el.addEventListener("pointercancel", (e) => {
    dragging = false;
    if (e.pointerId === pointerId) resetDrag();
  });

  const onKey = (e: KeyboardEvent) => {
    if (e.target instanceof HTMLInputElement) return;
    if (e.key === "ArrowLeft") void choose("left");
    else if (e.key === "ArrowRight") void choose("right");
    else if (e.key === "ArrowDown") void choose("tie");
  };
  window.addEventListener("keydown", onKey);

  return {
    el,
    choose: (side) => void choose(side),
    destroy: () => window.removeEventListener("keydown", onKey),
  };
}
