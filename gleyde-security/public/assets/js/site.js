/* Gleyde Technologies — site script.
   Loaded from <head> (no inline scripts anywhere, so the CSP can forbid them). */
(() => {
  "use strict";

  const root = document.documentElement;
  root.classList.remove("no-js");
  root.classList.add("js");

  /* Turnstile calls this once its script has loaded (see contact page). */
  let turnstileReady = false;
  let siteKey = null;
  let widgetId = null;
  /* loading | unavailable | pending | passed | expired | error */
  let tsState = "loading";
  function setTsState(state) {
    tsState = state;
    document.dispatchEvent(new CustomEvent("gleyde:turnstile", { detail: { state } }));
  }

  function renderTurnstile() {
    const slot = document.getElementById("turnstile-slot");
    if (!slot || !turnstileReady || !siteKey || widgetId !== null) return;
    widgetId = window.turnstile.render(slot, {
      sitekey: siteKey,
      theme: "dark",
      action: slot.dataset.action || "contact",
      callback: () => setTsState("passed"),
      "expired-callback": () => setTsState("expired"),
      "timeout-callback": () => setTsState("expired"),
      "error-callback": () => {
        setTsState("error");
        return false; // let Turnstile show and retry its own error state
      },
    });
    setTsState("pending");
  }
  async function initTurnstile() {
    if (!document.getElementById("turnstile-slot")) return;
    try {
      const res = await fetch("/api/config", { headers: { Accept: "application/json" } });
      if (res.ok) {
        siteKey = (await res.json()).turnstileSiteKey || null;
        if (siteKey) {
          if (tsState === "loading") setTsState("pending");
          renderTurnstile();
        } else {
          document.getElementById("turnstile-slot").hidden = true; // not configured yet: no empty gap
          setTsState("unavailable");
        }
      } else setTsState("unavailable");
    } catch {
      setTsState("unavailable"); // the server also refuses requests without a valid check
    }
  }
  /* Shared with security-check.js */
  window.gleydeTurnstile = {
    configured: () => siteKey !== null,
    state: () => tsState,
    token: () => document.querySelector('[name="cf-turnstile-response"]')?.value || "",
    reset: () => {
      if (widgetId !== null && window.turnstile) {
        window.turnstile.reset(widgetId);
        setTsState("pending");
      }
    },
  };
  window.gleydeTurnstileReady = () => {
    turnstileReady = true;
    renderTurnstile();
  };

  function onReady() {
    /* Footer year */
    for (const el of document.querySelectorAll("[data-year]")) {
      el.textContent = String(new Date().getFullYear());
    }

    /* Mobile nav */
    const toggle = document.querySelector(".nav-toggle");
    const menu = document.getElementById("nav-menu");
    if (toggle && menu) {
      const setOpen = (open) => {
        toggle.setAttribute("aria-expanded", String(open));
        menu.classList.toggle("open", open);
      };
      toggle.addEventListener("click", () => {
        setOpen(toggle.getAttribute("aria-expanded") !== "true");
      });
      document.addEventListener("keydown", (e) => {
        if (e.key === "Escape") setOpen(false);
      });
      menu.addEventListener("click", (e) => {
        if (e.target.closest("a")) setOpen(false);
      });
    }

    /* Header border on scroll */
    const header = document.querySelector(".site-header");
    if (header) {
      const onScroll = () => header.classList.toggle("scrolled", window.scrollY > 8);
      onScroll();
      window.addEventListener("scroll", onScroll, { passive: true });
    }

    /* Reveal on scroll */
    const items = document.querySelectorAll(".reveal");
    if ("IntersectionObserver" in window) {
      const io = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            if (entry.isIntersecting) {
              entry.target.classList.add("in");
              io.unobserve(entry.target);
            }
          }
        },
        { rootMargin: "0px 0px -8% 0px", threshold: 0.08 },
      );
      for (const el of items) io.observe(el);
    } else {
      for (const el of items) el.classList.add("in");
    }

    initTurnstile();
    initContactForm();
    initMotion();
    initPolish();
    initSeal();
  }

  /* ---------- Contact form ---------- */
  const LIMITS = { name: 100, email: 254, website: 200, message: 4000 };

  function validate(data) {
    const errors = {};
    if (!data.name || data.name.length < 2) errors.name = "Please enter your name.";
    else if (data.name.length > LIMITS.name) errors.name = "Name is too long.";

    if (!data.email) errors.email = "Please enter your email.";
    else if (data.email.length > LIMITS.email || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(data.email))
      errors.email = "Please enter a valid email address.";

    if (data.website) {
      let ok = false;
      try {
        const u = new URL(/^https?:\/\//i.test(data.website) ? data.website : `https://${data.website}`);
        ok = /^https?:$/.test(u.protocol) && u.hostname.includes(".");
      } catch {
        ok = false;
      }
      if (!ok || data.website.length > LIMITS.website) errors.website = "Please enter a valid website address.";
    }

    if (!data.message || data.message.length < 10) errors.message = "Please tell us a little more (10+ characters).";
    else if (data.message.length > LIMITS.message) errors.message = `Please keep it under ${LIMITS.message} characters.`;

    if (!data.consent) errors.consent = "Please confirm so we can reply to you.";
    return errors;
  }

  function showErrors(form, errors) {
    for (const name of ["name", "email", "website", "message", "consent"]) {
      const input = form.elements[name];
      const slot = form.querySelector(`[data-error-for="${name}"]`);
      const msg = errors[name] || "";
      if (input) input.setAttribute("aria-invalid", msg ? "true" : "false");
      if (slot) slot.textContent = msg;
    }
  }

  /* ---------- Motion: scroll progress, spotlight, count-up ----------
     Decorative only. Nothing here hides content: numbers are already written in the page,
     and with reduced motion (or no JavaScript) everything simply shows its final state. */
  function initMotion() {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const bar = document.querySelector(".scroll-progress");
    if (bar) {
      const update = () => {
        const max = document.documentElement.scrollHeight - window.innerHeight;
        bar.style.transform = `scaleX(${max > 0 ? Math.min(1, Math.max(0, window.scrollY / max)) : 0})`;
      };
      update();
      window.addEventListener("scroll", update, { passive: true });
      window.addEventListener("resize", update, { passive: true });
    }

    if (!reduce && window.matchMedia("(hover: hover) and (pointer: fine)").matches) {
      const SPOT = ".offer-strip, .practices li, .plan, .flow > li:not(.flow-arrow), .facts-list li";
      document.addEventListener("pointermove", (e) => {
        const el = e.target instanceof Element ? e.target.closest(SPOT) : null;
        if (!el) return;
        const r = el.getBoundingClientRect();
        el.style.setProperty("--mx", `${Math.round(e.clientX - r.left)}px`);
        el.style.setProperty("--my", `${Math.round(e.clientY - r.top)}px`);
      }, { passive: true });
    }

    /* 3D tilt: cards lean toward the pointer, with a moving glare (fine pointers only).
       Transform set through the CSSOM (allowed by the CSP), cleared on leave. */
    if (!reduce && window.matchMedia("(hover: hover) and (pointer: fine)").matches) {
      const TILT = ".plan, .offer, .practices li, .facts-list li, .flow > li:not(.flow-arrow), .team-card";
      const MAX = 6;
      document.querySelectorAll(TILT).forEach((el) => {
        el.classList.add("tilt");
        el.addEventListener("pointermove", (e) => {
          const r = el.getBoundingClientRect();
          const px = (e.clientX - r.left) / r.width - 0.5;
          const py = (e.clientY - r.top) / r.height - 0.5;
          el.style.transform = `perspective(1000px) rotateX(${(-py * MAX).toFixed(2)}deg) rotateY(${(px * MAX).toFixed(2)}deg) translateY(-4px)`;
          el.style.setProperty("--gx", `${Math.round((px + 0.5) * 100)}%`);
          el.style.setProperty("--gy", `${Math.round((py + 0.5) * 100)}%`);
        }, { passive: true });
        el.addEventListener("pointerleave", () => {
          el.style.transform = "";
        });
      });
    }

    /* Depth on scroll: hero layers move at different speeds. */
    const hero = document.querySelector(".hero");
    if (!reduce && hero) {
      let ticking = false;
      const apply = () => {
        ticking = false;
        const y = Math.min(window.scrollY, window.innerHeight);
        hero.style.setProperty("--sy", `${y}px`);
      };
      window.addEventListener("scroll", () => {
        if (!ticking) {
          ticking = true;
          requestAnimationFrame(apply);
        }
      }, { passive: true });
      apply();
    }

    const counters = document.querySelectorAll("[data-count]");
    if (!counters.length || reduce || !("IntersectionObserver" in window)) return;
    const fmt = (el, n) => {
      const v = el.dataset.format === "comma" ? n.toLocaleString("en-US") : String(n);
      return `${el.dataset.prefix || ""}${v}${el.dataset.suffix || ""}`;
    };
    const run = (el) => {
      const target = Number(el.dataset.count) || 0;
      const final = el.textContent;
      if (!target) return;
      const start = performance.now();
      const dur = 1400;
      const tick = (t) => {
        const k = Math.min(1, (t - start) / dur);
        const eased = 1 - Math.pow(1 - k, 3);
        el.textContent = k < 1 ? fmt(el, Math.round(target * eased)) : final;
        if (k < 1) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    };
    const io = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        io.unobserve(entry.target);
        run(entry.target);
      }
    }, { threshold: 0.6 });
    counters.forEach((el) => io.observe(el));
  }

  async function initContactForm() {
    const form = document.getElementById("contact-form");
    if (!form) return;

    const status = document.getElementById("form-status");
    const button = form.querySelector('button[type="submit"]');
    form.elements.started_at.value = String(Date.now());

    /* Non-JS fallback redirects back with ?status= */
    const params = new URLSearchParams(window.location.search);
    if (params.get("status") === "sent") {
      status.className = "form-status ok";
      status.textContent = "Thank you. Your message was received and we will reply within one business day.";
    } else if (params.get("status") === "error") {
      status.className = "form-status err";
      status.textContent =
        "Sorry, your message didn't go through. That's a problem on our side, not anything you did. Please try again in a few minutes.";
    }

    /* Arriving from a security check report: prefill the website and a short note. */
    const site = params.get("website");
    const score = Number(params.get("score"));
    if (site && site.length <= 200 && /^[a-z0-9.-]+$/i.test(site)) {
      form.elements.website.value = site;
      if (Number.isInteger(score) && score >= 0 && score <= 100 && !form.elements.message.value) {
        form.elements.message.value =
          `I ran the free Website Security Check on ${site} (score ${score}/100) and would like to book a full security audit.`;
      }
    }

    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      status.className = "form-status";
      status.textContent = "";

      const data = {
        name: form.elements.name.value.trim(),
        email: form.elements.email.value.trim(),
        website: form.elements.website.value.trim(),
        message: form.elements.message.value.trim(),
        consent: form.elements.consent.checked,
        company_fax: form.elements.company_fax.value,
        started_at: form.elements.started_at.value,
        "cf-turnstile-response": form.elements["cf-turnstile-response"]?.value || "",
      };

      const errors = validate(data);
      showErrors(form, errors);
      if (Object.keys(errors).length) {
        form.querySelector('[aria-invalid="true"]')?.focus();
        return;
      }
      if (!data["cf-turnstile-response"]) {
        status.className = "form-status err";
        status.textContent = siteKey
          ? "Please complete the quick verification above the button."
          : "Our contact form is being set up and can't send messages yet. Please try again soon.";
        return;
      }

      button.disabled = true;
      const label = button.querySelector(".label");
      const original = label.textContent;
      label.textContent = "Sending…";

      try {
        const res = await fetch("/api/contact", {
          method: "POST",
          headers: { "Content-Type": "application/json", Accept: "application/json" },
          body: JSON.stringify(data),
        });
        const body = await res.json().catch(() => ({}));
        if (res.ok && body.ok) {
          form.reset();
          form.elements.started_at.value = String(Date.now());
          status.className = "form-status ok";
          status.textContent =
            "Thank you. Your message was received and we will reply within one business day.";
        } else {
          if (body.fields) showErrors(form, body.fields);
          status.className = "form-status err";
          status.textContent = body.error || "Something went wrong. Please try again in a moment.";
        }
      } catch {
        status.className = "form-status err";
        status.textContent = "We could not reach the server. Please check your connection and try again.";
      } finally {
        button.disabled = false;
        label.textContent = original;
        if (widgetId !== null && window.turnstile) window.turnstile.reset(widgetId);
        status.focus();
      }
    });
  }

  /* ---------- The Seal in the footer ----------
     Built here rather than in the HTML so its 26 engraved lines cost no page weight.
     Draws itself in when scrolled into view, then the engraving drifts slowly while visible.
     Same geometry as scripts/seal.mjs. Decorative only (aria-hidden). */
  function initSeal() {
    const host = document.querySelector(".footer-seal");
    if (!host || !("IntersectionObserver" in window)) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const D = (r) => "M60 " + (60 - r) + " " + (60 + r) + " 60 60 " + (60 + r) + " " + (60 - r) + " 60Z";
    const wave = (r, a, m, ph, n) => {
      let d = "";
      for (let i = 0; i <= n; i++) {
        const t = (i / n) * Math.PI * 2, c = Math.cos(t), s = Math.sin(t);
        const k = (r + a * Math.sin(m * t + ph) + a * 0.18 * Math.sin(4 * t - ph)) / (Math.abs(c) + Math.abs(s));
        d += (i ? "L" : "M") + (60 + k * c).toFixed(2) + " " + (60 + k * s).toFixed(2);
      }
      return d + "Z";
    };
    const lines = (drift) => {
      const out = [];
      for (let i = 0; i < 13; i++) {
        const r = 17 + i * 1.95;
        out.push(wave(r, 2.1, 12, i * 0.24 + drift, 200), wave(r, 2.1, 12, Math.PI - i * 0.24 - drift * 1.3, 200));
      }
      return out;
    };
    const G = ["#FFF1CF", "#E2C27F", "#9C7838", "#C9A25A"];
    const T = [60, 50.4], R = [69.6, 60], B = [60, 69.6], L = [50.4, 60], C = [60, 60];
    const gem = [[T, L, C], [T, R, C], [R, B, C], [B, L, C]]
      .map((p, i) => '<polygon points="' + p.map((q) => q.join(" ")).join(" ") + '" fill="' + G[i] + '"/>').join("");
    const ink = "url(#fseal-g)";
    host.innerHTML =
      '<svg viewBox="0 0 120 120" focusable="false"><defs>' +
      '<linearGradient id="fseal-g" gradientUnits="userSpaceOnUse" x1="20" y1="6" x2="100" y2="114"><stop offset="0" stop-color="#F8E9C3"/><stop offset=".3" stop-color="#E9CF96"/><stop offset=".55" stop-color="#D4AF6A"/><stop offset=".8" stop-color="#A8823F"/><stop offset="1" stop-color="#6E5326"/></linearGradient>' +
      '<linearGradient id="fseal-s" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#FFF6DE" stop-opacity="0"/><stop offset=".5" stop-color="#FFF6DE" stop-opacity=".75"/><stop offset="1" stop-color="#FFF6DE" stop-opacity="0"/></linearGradient>' +
      '<mask id="fseal-m" maskUnits="userSpaceOnUse" x="-20" y="-20" width="160" height="160"><path d="' + D(51) + '" fill="#fff"/></mask></defs>' +
      '<g class="seal-all">' +
      '<path class="seal-fr" pathLength="1" d="' + D(50) + '" fill="none" stroke="' + ink + '" stroke-width="2.4"/>' +
      [0, Math.PI].map((p) => '<path class="seal-rope" pathLength="1" d="' + wave(47.6, 1.15, 44, p, 400) + '" fill="none" stroke="' + ink + '" stroke-width=".6"/>').join("") +
      '<path class="seal-fr2" pathLength="1" d="' + D(45) + '" fill="none" stroke="' + ink + '" stroke-width="1"/>' +
      '<g class="seal-lines">' + lines(0).map((d) => '<path class="seal-ln" pathLength="1" d="' + d + '" fill="none" stroke="' + ink + '" stroke-width=".5"/>').join("") + "</g>" +
      '<path class="seal-ring" pathLength="1" d="' + D(12.6) + '" fill="none" stroke="' + ink + '" stroke-width=".9"/>' +
      '<g class="seal-gem">' + gem + "</g></g>" +
      '<path class="seal-ripple" d="' + D(50) + '" fill="none" stroke="#E9CF96" stroke-width="1.4"/>' +
      '<g mask="url(#fseal-m)"><rect class="seal-sweep" x="-40" y="-10" width="34" height="140" fill="url(#fseal-s)"/></g></svg>';
    const svg = host.firstChild;
    const paths = Array.from(svg.querySelectorAll(".seal-ln"));
    paths.forEach((el, i) => { el.style.animationDelay = (0.6 + (i >> 1) * 0.09 + (i & 1) * 0.05).toFixed(2) + "s"; });

    let visible = false, raf = 0, last = 0, drift = 0, start = 0;
    const tick = (now) => {
      raf = visible && !document.hidden ? requestAnimationFrame(tick) : 0;
      if (now - last < 50) return;
      const dt = last ? Math.min(0.1, (now - last) / 1000) : 0;
      last = now;
      if (now < start) return;
      drift += dt * 0.16 * Math.min(1, (now - start) / 2500);
      lines(drift).forEach((d, i) => paths[i].setAttribute("d", d));
    };
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) {
        visible = e.isIntersecting;
        if (visible && !svg.classList.contains("play")) {
          svg.classList.add("play");
          start = performance.now() + 3200;
        }
        if (visible && !reduce && !raf) { last = 0; raf = requestAnimationFrame(tick); }
      }
    }, { threshold: 0.4 });
    io.observe(host);
  }

  /* ---------- Polish: cursor ring and light, connection notice, tracker count ----------
     All decorative or informational. Fine pointers only for the cursor; nothing runs
     while the pointer is still, and reduced motion turns the cursor effects off. */
  function initPolish() {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const fine = window.matchMedia("(hover: hover) and (pointer: fine)").matches;
    if (fine && !reduce) {
      const ring = document.createElement("div");
      ring.className = "cursor-ring";
      ring.setAttribute("aria-hidden", "true");
      document.body.append(ring);
      root.classList.add("has-cursor-light");
      let tx = -100, ty = -100, x = -100, y = -100, raf = 0;
      const HOT = "a, button, summary, label, select, [role='button'], .copy-btn";
      const TEXT = "input:not([type='checkbox']):not([type='radio']), textarea";
      const frame = () => {
        x += (tx - x) * 0.22;
        y += (ty - y) * 0.22;
        ring.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
        raf = Math.abs(tx - x) + Math.abs(ty - y) > 0.3 ? requestAnimationFrame(frame) : 0;
      };
      document.addEventListener("pointermove", (e) => {
        if (e.pointerType !== "mouse") return;
        tx = e.clientX;
        ty = e.clientY;
        root.style.setProperty("--cx", `${tx}px`);
        root.style.setProperty("--cy", `${ty}px`);
        const t = e.target instanceof Element ? e.target : null;
        ring.classList.add("on");
        ring.classList.toggle("text", !!t?.closest(TEXT));
        ring.classList.toggle("hot", !t?.closest(TEXT) && !!t?.closest(HOT));
        if (!raf) raf = requestAnimationFrame(frame);
      }, { passive: true });
      document.documentElement.addEventListener("pointerleave", () => ring.classList.remove("on"));
      document.addEventListener("pointerdown", () => ring.classList.add("press"));
      document.addEventListener("pointerup", () => ring.classList.remove("press"));
    }

    /* Connection notice: say so plainly, and reassure that typed text is kept. */
    let note = null, hideT = 0;
    const say = (text, ok) => {
      if (!note) {
        note = document.createElement("p");
        note.className = "net-note";
        note.setAttribute("role", "status");
        document.body.append(note);
      }
      clearTimeout(hideT);
      note.textContent = text;
      note.classList.toggle("ok", ok);
      requestAnimationFrame(() => note.classList.add("show"));
      if (ok) hideT = setTimeout(() => note.classList.remove("show"), 3200);
    };
    window.addEventListener("offline", () => say("You're offline. Anything you've typed stays on this page.", false));
    window.addEventListener("online", () => say("Back online.", true));

    /* Privacy page: count requests this page made to other sites (it should be zero). */
    const tc = document.querySelector("[data-tracker-count]");
    if (tc && "performance" in window) {
      const show = () => {
        const outside = performance.getEntriesByType("resource").filter((r) => {
          try { return new URL(r.name).origin !== location.origin; } catch { return false; }
        }).length;
        tc.textContent = outside === 0
          ? "Checked live in your browser: this page made 0 requests to other sites."
          : `Checked live in your browser: this page made ${outside} request${outside === 1 ? "" : "s"} to other sites.`;
        tc.hidden = false;
      };
      if (document.readyState === "complete") show();
      else window.addEventListener("load", show, { once: true });
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", onReady);
  } else {
    onReady();
  }
})();
