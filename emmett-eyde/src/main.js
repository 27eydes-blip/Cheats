// Small progressive enhancements. The page works and is fully indexable without this file.
(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  document.documentElement.classList.add("js");

  // iPhone Safari: media that started muted counts as "ambient" sound, which the silent switch mutes.
  // Marking it as "playback" (like a video app) lets the sound through once the visitor asks for it.
  const loudAudio = () => {
    try { if (navigator.audioSession) navigator.audioSession.type = "playback"; } catch {}
  };

  // iPhones play web video sound reliably only in their own full-screen player (in-page video can stay
  // silent), so on iPhone "sound on" hands the video to that player.
  const iPhone = /iP(hone|od)/.test(navigator.userAgent);
  const nativeFull = (v) => {
    if (!iPhone || typeof v.webkitEnterFullscreen !== "function") return false;
    try { v.webkitEnterFullscreen(); return true; } catch { return false; }
  };

  // ---- Intro video: plays full screen when the site opens (once per visit/tab), then reveals the page.
  // Browsers only allow autoplay when muted, so there's a "Tap for sound" button. Add ?intro to the
  // address to always show it (for testing).
  let introPlayed = false;
  const introDone = new Promise((done) => {
    const intro = $("#intro");
    if (!intro) return done();
    const video = $("video", intro);
    const forced = new URLSearchParams(location.search).has("intro");
    let seen = false;
    try { seen = sessionStorage.getItem("introSeen") === "1"; } catch {}
    if ((seen && !forced) || !video) {
      intro.remove();
      return done();
    }
    introPlayed = true;
    intro.style.animation = "none"; // JS is in charge now (the CSS fallback would hide it at 9s)
    const root = document.documentElement;
    root.classList.add("intro-on");
    const bar = $(".intro-bar i", intro);
    const btn = $(".intro-sound", intro);
    const label = $("span", btn);
    let closed = false;
    let started = false; // playback has begun (autoplay or a tap)
    let heard = false; // sound has been turned on once
    const close = () => {
      if (closed) return;
      closed = true;
      try { sessionStorage.setItem("introSeen", "1"); } catch {}
      intro.classList.add("out");
      root.classList.remove("intro-on");
      setTimeout(() => { video.pause(); intro.remove(); }, 950);
      done();
    };
    video.addEventListener("playing", () => {
      if (calm && !heard) return; // reduced motion: only the visitor's tap starts it
      started = true;
      intro.classList.remove("wait");
    });
    video.addEventListener("timeupdate", () => {
      if (video.duration) bar.style.transform = `scaleX(${video.currentTime / video.duration})`;
    });
    video.addEventListener("ended", () => {
      try { if (video.webkitDisplayingFullscreen) video.webkitExitFullscreen(); } catch {}
      close();
    });
    // Left the iPhone player early: keep playing (with sound) in the page until the end
    video.addEventListener("webkitendfullscreen", () => { if (!video.ended) video.play()?.catch(() => {}); });
    video.addEventListener("error", close);

    // Waiting for a tap: the phone blocked autoplay (iPhone Low Power Mode) or the visitor prefers
    // reduced motion. Shows a big "Tap to play"; reduced-motion visitors also get a Skip button.
    const wait = () => {
      intro.classList.add("wait");
      label.textContent = "Tap to play";
      if (calm && !$(".intro-skip", intro)) {
        const skip = document.createElement("button");
        skip.type = "button";
        skip.className = "intro-skip";
        skip.textContent = "Skip";
        skip.addEventListener("click", (e) => { e.stopPropagation(); close(); });
        intro.appendChild(skip);
      }
    };

    // A tap anywhere on the intro (not just the button) plays it with sound, or toggles the sound
    intro.addEventListener("click", () => {
      const soundOn = video.muted || !started;
      if (soundOn) loudAudio();
      video.muted = !soundOn;
      video.volume = 1;
      if (soundOn && !heard) {
        // First time sound goes on: hear the announcer from the top. Starting playback inside the tap
        // makes Safari treat it as the visitor's own playback, so the sound is allowed.
        heard = true;
        video.currentTime = 0;
        video.play()?.catch(() => {});
        nativeFull(video);
        setTimeout(close, 30000); // safety: never stuck for long after the tap
      } else if (video.paused) video.play()?.catch(() => {});
      btn.classList.toggle("on", !video.muted);
      label.textContent = video.muted ? "Tap for sound" : "Sound on";
    });

    if (calm) {
      // The autoplay attribute may already have started it: stop and wait for a tap instead
      video.autoplay = false;
      video.pause();
      video.currentTime = 0;
      return wait();
    }
    video.play()?.catch(wait);
    // A video that is trying to play but never starts (bad connection): don't trap anyone on it
    setTimeout(() => { if (!started && !intro.classList.contains("wait")) close(); }, 8000);
  });

  // ---- Top bar gets a background once you scroll past the top
  const bar = $(".topbar");
  const onScroll = () => bar?.classList.toggle("scrolled", window.scrollY > 40);
  onScroll();
  window.addEventListener("scroll", onScroll, { passive: true });

  // ---- Reveal sections as they scroll into view; count stats up once
  const countUp = (el) => {
    const target = Number.parseFloat(el.dataset.count);
    if (!Number.isFinite(target) || calm) return;
    const decimals = (el.dataset.count.split(".")[1] || "").length;
    const start = performance.now();
    const step = (t) => {
      const p = Math.min(1, (t - start) / 1400);
      el.textContent = (target * (1 - (1 - p) ** 3)).toFixed(decimals);
      if (p < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  };
  if ("IntersectionObserver" in window) {
    const seen = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (!e.isIntersecting) continue;
          e.target.classList.add("in");
          for (const n of $$("[data-count]", e.target)) countUp(n);
          seen.unobserve(e.target);
        }
      },
      { rootMargin: "0px 0px -10% 0px" },
    );
    for (const el of $$(".rv")) seen.observe(el);
  } else {
    for (const el of $$(".rv")) el.classList.add("in");
  }

  // ---- Video player: intro and highlight clips, with sound and normal controls
  // (on iPhone they open in the phone's own full-screen player, the one that reliably plays sound)
  const player = $("#videoPlayer");
  if (player?.showModal) {
    const pv = $("video", player);
    const fit = (ratio) => {
      const [w, h] = ratio.split("/").map(Number);
      const r = w / h || 16 / 9;
      const width = Math.min(innerWidth * 0.94, innerHeight * 0.86 * r);
      pv.style.width = `${Math.round(width)}px`;
      pv.style.height = `${Math.round(width / r)}px`;
    };
    for (const b of $$("[data-play-video]")) {
      b.addEventListener("click", (e) => {
        e.preventDefault();
        loudAudio();
        const src = b.dataset.playVideo;
        if (pv.getAttribute("src") !== src) {
          pv.src = src;
          pv.poster = b.dataset.poster || "";
        }
        fit(b.dataset.ratio || "16/9");
        player.showModal();
        pv.muted = false;
        pv.volume = 1;
        pv.currentTime = 0;
        pv.play()?.catch(() => {});
        nativeFull(pv);
      });
    }
    player.addEventListener("click", (e) => {
      if (e.target === player || e.target.closest(".lb-close")) player.close();
    });
    player.addEventListener("close", () => { pv.pause(); player.classList.remove("loading"); });
    // Spinner while the clip loads or buffers
    for (const ev of ["loadstart", "waiting", "seeking"]) pv.addEventListener(ev, () => player.open && player.classList.add("loading"));
    for (const ev of ["playing", "canplay", "seeked", "pause", "error"]) pv.addEventListener(ev, () => player.classList.remove("loading"));
    pv.addEventListener("webkitendfullscreen", () => player.close()); // iPhone player closed: close the dialog too
  }

  // ---- Photo viewer
  const box = $("#lightbox");
  if (box?.showModal) {
    const img = $("img", box);
    for (const shot of $$(".shot[data-full]")) {
      $(".shot-btn", shot)?.addEventListener("click", () => {
        img.src = shot.dataset.full;
        img.alt = $("img", shot)?.alt || "";
        box.showModal();
      });
    }
    box.addEventListener("click", (e) => {
      if (e.target === box || e.target.closest(".lb-close")) box.close();
    });
  }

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
          const on = navLinks.get(e.target.id);
          if (!on) continue;
          on.classList.add("on");
          // On phones the menu scrolls sideways: keep the current section's link in view
          const nav = on.parentElement;
          if (nav.scrollWidth > nav.clientWidth + 2) {
            const left = on.getBoundingClientRect().left - nav.getBoundingClientRect().left + nav.scrollLeft - (nav.clientWidth - on.offsetWidth) / 2;
            nav.scrollTo({ left: Math.max(0, left), behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
          }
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
  (() => {
    const form = $("#contact-form");
    if (!form) return;
    const tsBox = $("#turnstile", form);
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
        widgetId = window.turnstile.render(tsBox, { sitekey: tsBox.dataset.sitekey, theme: "dark", action: "contact" });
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

  // ---- The ball in the hero photo leaves his hands and swishes through a hoop, once per visit.
  // Without JS, or with reduced motion, the ball just stays in the photo.
  const ball = $(".hero-ball .ball");
  const heroEl = $(".hero");
  if (ball && heroEl && !calm && "animate" in ball) {
    const NS = "http://www.w3.org/2000/svg";
    const el = (tag, attrs, parent) => {
      const n = document.createElementNS(NS, tag);
      for (const k in attrs) n.setAttribute(k, attrs[k]);
      parent?.appendChild(n);
      return n;
    };
    // Hoop drawn in a 170 x 195 box, rim 100 units wide, rim centre at (85, 104).
    const makeHoop = (front) => {
      const svg = el("svg", { viewBox: "0 0 170 195", class: front ? "hoop front" : "hoop", "aria-hidden": "true" });
      if (!front) {
        el("rect", { x: 1, y: 1, width: 168, height: 104, rx: 5, fill: "rgba(244,247,251,.13)", stroke: "rgba(244,247,251,.85)", "stroke-width": 2.5 }, svg);
        el("rect", { x: 57, y: 52, width: 56, height: 42, fill: "none", stroke: "rgba(244,247,251,.85)", "stroke-width": 2.5 }, svg);
        el("rect", { x: 79, y: 94, width: 12, height: 9, fill: "#c9d2de" }, svg);
        el("path", { d: "M35 104 A50 9 0 0 1 135 104", fill: "none", stroke: "#c2410c", "stroke-width": 4 }, svg);
        return svg;
      }
      const net = el("g", { fill: "none", stroke: "rgba(244,247,251,.9)", "stroke-width": 1.6, "stroke-linecap": "round" }, svg);
      const n = 8;
      const top = (i) => [35 + (i * 100) / n, 104 + 8 * Math.sin((Math.PI * i) / n)];
      const mid = (i) => [47 + (i * 76) / n, 146 + 5 * Math.sin((Math.PI * i) / n)];
      const bot = (i) => [57 + (i * 56) / n, 186 + 3 * Math.sin((Math.PI * i) / n)];
      let d = "";
      for (let i = 0; i < n; i++) {
        const [a, b, c, e] = [top(i), mid(i + 1), top(i + 1), mid(i)];
        d += `M${a}L${b}M${c}L${e}`;
        const [f, g, h, k] = [mid(i), bot(i + 1), mid(i + 1), bot(i)];
        d += `M${f}L${g}M${h}L${k}`;
      }
      el("path", { d }, net);
      el("path", { d: "M35 104 A50 9 0 0 0 135 104", fill: "none", stroke: "#f97316", "stroke-width": 4.5, "stroke-linecap": "round" }, svg);
      return [svg, net];
    };

    const run = () => {
      if (window.scrollY > heroEl.offsetHeight * 0.4) return;
      const H = heroEl.getBoundingClientRect();
      const B = ball.getBoundingClientRect();
      const d = B.width;
      if (!d) return;
      const cx = B.left + d / 2 - H.left;
      const cy = B.top + d / 2 - H.top;
      const k = (d * 1.9) / 100; // rim is ~1.9 ball diameters wide
      const half = 85 * k;
      const margin = 10;
      const topLimit = ($(".topbar")?.offsetHeight || 60) + 12;
      // Put the hoop on whichever side has room, about three ball-widths away and a little higher.
      let dir = cx + 3.2 * d + half + margin <= H.width ? 1 : -1;
      let hx = cx + dir * 3.2 * d;
      hx = Math.min(H.width - half - margin, Math.max(half + margin, hx));
      if (Math.abs(hx - cx) < 1.8 * d) { dir = -dir; hx = Math.min(H.width - half - margin, Math.max(half + margin, cx + dir * 3.2 * d)); }
      const ry = Math.max(topLimit + 104 * k, cy - 0.9 * d);

      const back = makeHoop(false);
      const [front, net] = makeHoop(true);
      for (const svg of [back, front]) {
        Object.assign(svg.style, { left: `${hx - half}px`, top: `${ry - 104 * k}px`, width: `${170 * k}px`, height: `${195 * k}px` });
        heroEl.appendChild(svg);
        svg.animate([{ opacity: 0, transform: "translateY(-12px) scale(.92)" }, { opacity: 1, transform: "none" }], { duration: 450, easing: "cubic-bezier(.2,.8,.2,1)", fill: "both" });
      }
      net.style.transformOrigin = "85px 104px";
      net.style.transformBox = "view-box";

      // Flight: a quadratic curve with constant sideways speed is a true projectile arc.
      const x0 = cx, y0 = cy, x2 = hx, y2 = ry - 0.35 * d;
      const x1 = x0 + 0.72 * (x2 - x0);
      const y1 = Math.max(-d, Math.min(y0, y2) - Math.max(3.2 * d, 0.55 * Math.abs(x2 - x0)));
      const yEnd = ry + 85 * k + 0.5 * d;
      const flight = 1050, drop = 420, spin = -dir * 600;
      const at = (dx, dy, rot, sc = 1) => `translate(${dx}px, ${dy}px) rotate(${rot}deg) scale(${sc})`;

      // A small "wind-up" pulse, then the shot.
      ball.animate([{ transform: "none" }, { transform: "scale(1.14)" }, { transform: "none" }], { duration: 320, easing: "ease-in-out" });
      let t0 = 0;
      const fly = (now) => {
        if (!t0) t0 = now;
        const t = now - t0;
        if (t < flight) {
          const p = t / flight, q = 1 - p;
          const x = q * q * x0 + 2 * q * p * x1 + p * p * x2;
          const y = q * q * y0 + 2 * q * p * y1 + p * p * y2;
          ball.style.transform = at(x - x0, y - y0, spin * p, 1 - 0.08 * p);
        } else if (t < flight + drop) {
          const p = (t - flight) / drop;
          const y = y2 + (yEnd - y2) * p * p;
          ball.style.transform = at(x2 - x0, y - y0, spin + -dir * 60 * p, 0.92 - 0.06 * p);
          ball.style.opacity = String(p < 0.55 ? 1 : 1 - (p - 0.55) / 0.45);
        } else {
          ball.style.opacity = "0";
          ball.style.transform = "";
          for (const svg of [back, front]) svg.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 500, delay: 650, fill: "forwards" }).finished.then(() => svg.remove());
          // The ball comes back to his hands so the photo looks like the photo again.
          setTimeout(() => {
            ball.animate([{ opacity: 0, transform: "scale(.6)" }, { opacity: 1, transform: "none" }], { duration: 500, easing: "cubic-bezier(.2,.8,.2,1)" }).finished.then(() => (ball.style.opacity = ""));
            ball.style.opacity = "1";
          }, 1250);
          return;
        }
        requestAnimationFrame(fly);
      };
      setTimeout(() => {
        requestAnimationFrame(fly);
        // Net snaps down as the ball goes through: swish.
        setTimeout(() => net.animate(
          [{ transform: "none" }, { transform: "scaleY(1.28) scaleX(.9)" }, { transform: "scaleY(.94)" }, { transform: "scaleY(1.05)" }, { transform: "none" }],
          { duration: 750, easing: "ease-out" }), flight + 40);
      }, 330);
    };

    const ready = (img) => (img.complete ? Promise.resolve() : new Promise((r) => { img.addEventListener("load", r, { once: true }); img.addEventListener("error", r, { once: true }); }));
    const bg = $(".hero-bg img");
    Promise.all([ready(ball), bg ? ready(bg) : 0, introDone]).then(() => {
      // Wait until the photo's own entrance has finished (it restarts when the intro video ends).
      setTimeout(run, introPlayed ? 1700 : Math.max(400, 1700 - performance.now()));
    });
  }
})();
