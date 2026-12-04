/* Auto-lock: after 15 minutes without a tap, click or key press the screen locks.
   Unlocking takes one click (Cloudflare Access still holds the sign-in); the server is
   asked again first, so an expired or revoked sign-in can't be unlocked.
   While locked, the page behind is hidden, not just covered. A live call isn't locked. */
import { api } from "./api.js";
import { $, setStatus } from "./dom.js";
import { closeDialogs } from "./shell.js";

export const IDLE_MS = 15 * 60 * 1000;
let last = Date.now();
let locked = false;
let busy = () => false;

export function lockNow(reason) {
  if (locked) return;
  locked = true;
  $("#lock-p").textContent = reason === "idle"
    ? "Locked after 15 minutes without activity. Your work is safe."
    : "Locked. Your work is safe.";
  closeDialogs($("#lock"));
  document.body.classList.add("locked");
  setStatus($("#lock-status"), "");
  const unlock = $("#lock-unlock");
  unlock.textContent = "Unlock";
  unlock.disabled = false;
  $("#lock").showModal();
  unlock.focus();
}

async function unlock() {
  const btn = $("#lock-unlock");
  if (btn.dataset.reload) {
    window.location.reload();
    return;
  }
  btn.disabled = true;
  try {
    await api.get("me");
    locked = false;
    last = Date.now();
    document.body.classList.remove("locked");
    $("#lock").close();
  } catch (err) {
    if (err.status === 401 || err.status === 403) {
      setStatus($("#lock-status"), "Your sign-in has ended. Reload the page to sign in again.", "err");
      btn.textContent = "Reload and sign in";
      btn.dataset.reload = "1";
    } else setStatus($("#lock-status"), err.message, "err");
  } finally {
    btn.disabled = false;
  }
}

function check() {
  if (!locked && !busy() && Date.now() - last >= IDLE_MS) lockNow("idle");
}

export function initLock({ isBusy } = {}) {
  if (isBusy) busy = isBusy;
  const seen = () => {
    if (!locked) last = Date.now();
  };
  for (const ev of ["pointerdown", "keydown", "wheel", "touchstart", "input"]) document.addEventListener(ev, seen, { passive: true, capture: true });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") check();
  });
  setInterval(check, 15_000);
  const dialog = $("#lock");
  dialog.addEventListener("cancel", (e) => e.preventDefault()); // Escape doesn't unlock
  $("#lock-unlock").addEventListener("click", unlock);
}
