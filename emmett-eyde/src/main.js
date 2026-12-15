// Small progressive enhancements. The page works and is fully indexable without this file.
(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];

  // ---- Schedule: mark past games and highlight the next one (uses the visitor's date, not the build date)
  const d = new Date();
  const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  let nextMarked = false;
  for (const g of $$(".game")) {
    const date = g.dataset.date;
    const res = $(".res", g);
    if (date < today) {
      g.classList.add("past");
      if (!g.dataset.final && res) {
        res.textContent = "Final";
        res.className = "res";
      }
    } else if (!g.dataset.final && !nextMarked) {
      g.classList.add("next");
      if (res) res.textContent = "Next game";
      nextMarked = true;
    }
  }

  // ---- YouTube: load the player only when someone clicks play (keeps the page fast)
  for (const a of $$("a[data-yt]")) {
    a.addEventListener("click", (e) => {
      e.preventDefault();
      const f = document.createElement("iframe");
      f.src = `https://www.youtube-nocookie.com/embed/${a.dataset.yt}?autoplay=1&rel=0&playsinline=1`;
      f.title = a.getAttribute("aria-label")?.replace(/^Play video: /, "") || "Highlight video";
      f.allow = "accelerometer; autoplay; encrypted-media; gyroscope; picture-in-picture; fullscreen";
      f.allowFullscreen = true;
      a.replaceChildren(f);
      a.removeAttribute("href");
    });
  }

  // ---- Highlight the current section in the nav
  const navLinks = new Map($$(".topbar nav a").map((a) => [a.getAttribute("href").slice(1), a]));
  if ("IntersectionObserver" in window) {
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (!e.isIntersecting) continue;
          for (const a of navLinks.values()) a.classList.remove("on");
          navLinks.get(e.target.id)?.classList.add("on");
        }
      },
      { rootMargin: "-45% 0px -50% 0px" },
    );
    for (const id of navLinks.keys()) {
      const el = document.getElementById(id);
      if (el) io.observe(el);
    }
  }

  // ---- Contact form with Cloudflare Turnstile (script loads only when the form is near the screen)
  const form = $("#contact-form");
  if (!form) return;
  const box = $("#turnstile", form);
  const status = $(".status", form);
  const button = $("button[type=submit]", form);
  let widgetId = null;
  let loading = false;

  const say = (msg, kind = "") => {
    status.textContent = msg;
    status.className = `status ${kind}`;
  };

  const loadTurnstile = () => {
    if (loading) return;
    loading = true;
    window.onTurnstileLoad = () => {
      widgetId = window.turnstile.render(box, { sitekey: box.dataset.sitekey, theme: "dark", action: "contact" });
    };
    const s = document.createElement("script");
    s.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit&onload=onTurnstileLoad";
    s.async = true;
    s.defer = true;
    document.head.append(s);
  };

  if ("IntersectionObserver" in window) {
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          loadTurnstile();
          io.disconnect();
        }
      },
      { rootMargin: "600px 0px" },
    );
    io.observe(form);
  } else {
    loadTurnstile();
  }
  form.addEventListener("focusin", loadTurnstile, { once: true });

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!form.checkValidity()) {
      form.reportValidity();
      return;
    }
    const data = new FormData(form);
    if (!data.get("cf-turnstile-response")) {
      say("Please complete the verification check above the button.", "err");
      return;
    }
    button.disabled = true;
    say("Sending…");
    try {
      const res = await fetch(form.action, { method: "POST", body: data, headers: { Accept: "application/json" } });
      const out = await res.json().catch(() => ({}));
      if (res.ok && out.ok) {
        form.reset();
        say("Thanks! Your message was sent. Emmett's family will be in touch.", "ok");
      } else {
        say(out.error || "Something went wrong. Please try again.", "err");
      }
    } catch {
      say("Network error. Please try again.", "err");
    } finally {
      button.disabled = false;
      if (widgetId !== null) window.turnstile?.reset(widgetId);
    }
  });
})();
