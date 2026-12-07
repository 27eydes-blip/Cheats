// Preview-only: wires the demo tabs and the shared helpers.
import { glassInit, enter, tabPill } from "../../public/assets/js/glass.js";
glassInit();
const list = document.querySelector(".g-tabs");
const place = tabPill(list);
const panel = document.getElementById("tab-panel");
const text = { today: "Today: 3 callbacks due before 4pm.", week: "This week: 41 dials, 9 connects, 3 audits booked.", month: "This month: 162 dials, 34 connects, 11 audits booked." };
list.addEventListener("click", (e) => {
  const tab = e.target.closest(".g-tab");
  if (!tab) return;
  list.querySelectorAll(".g-tab").forEach((t) => t.setAttribute("aria-selected", String(t === tab)));
  place();
  panel.textContent = text[tab.dataset.k];
  enter(panel);
});
document.getElementById("theme").addEventListener("click", (e) => {
  const dark = document.documentElement.dataset.theme !== "dark";
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  e.currentTarget.setAttribute("aria-pressed", String(dark));
});
