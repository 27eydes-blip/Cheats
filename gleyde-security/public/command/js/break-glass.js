/* Break glass: the page works without this file. It only adds a Print button. */
const btn = document.querySelector(".bg-print");
if (btn) {
  btn.hidden = false;
  btn.addEventListener("click", () => window.print());
}
