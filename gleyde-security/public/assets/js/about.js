/* About page: read this page's own security headers live and show what the browser received.
   Same-origin HEAD request only (allowed by connect-src 'self'). If anything fails, the list
   keeps its static text, which describes the headers in public/_headers. */
(() => {
  "use strict";
  const list = document.querySelector("[data-live-headers]");
  if (!list || !window.fetch) return;
  const note = document.querySelector("[data-live-headers-note]");
  fetch(location.pathname, { method: "HEAD", cache: "no-store" })
    .then((res) => {
      let seen = 0;
      for (const li of list.querySelectorAll("li")) {
        const name = li.firstElementChild.textContent.trim();
        const value = res.headers.get(name);
        const out = li.lastElementChild;
        if (value) {
          seen++;
          const age = name === "Strict-Transport-Security" ? value.match(/max-age=(\d+)/) : null;
          out.textContent = age ? `on, ${Math.round(Number(age[1]) / 86400)} days` : "on";
        } else {
          out.textContent = "not sent here";
          out.className = "";
        }
      }
      if (note) note.textContent = seen ? `Read just now by your browser: ${seen} of ${list.children.length} protections present on this response.` : note.textContent;
    })
    .catch(() => {});
})();
