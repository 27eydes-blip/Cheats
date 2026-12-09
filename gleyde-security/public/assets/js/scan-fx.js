/* Security Check page: "live current" effects. The check feels switched on: a charge runs
   round the engraved dial and now and then arcs across it, the form's focus ring carries a
   current, the button hums once it is ready, each scan step arcs to the next, and the grade
   ring throws sparks when it lands.

   Rules this file keeps:
   - Decorative only. Everything it adds is aria-hidden; nothing hides, delays or replaces content.
   - CSP-safe: no inline styles (CSSOM only), nothing loaded from outside the site.
   - Off entirely with prefers-reduced-motion (the page looks exactly as before).
   - Cheap: canvases draw only while on screen and the tab is visible, at most 2x pixel ratio,
     and the spark overlay stops drawing as soon as its last spark has faded. */
(() => {
  "use strict";
  if (!window.matchMedia || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  if (!document.querySelector(".scan-hero")) return;

  document.documentElement.classList.add("fx-on");
  const DPR = Math.min(2, window.devicePixelRatio || 1);
  const FINE = window.matchMedia("(hover: hover) and (pointer: fine)").matches;
  const GOLD = "226,201,147";
  const HOT = "255,243,214";
  const RED = "255,110,96";
  const rand = (a, b) => a + Math.random() * (b - a);

  /* ---------- lightning geometry ---------- */
  /* Midpoint displacement: a jagged path from A to B, `rough` as a share of its length. */
  function boltPath(x1, y1, x2, y2, rough = 0.18, depth = 5) {
    let pts = [[x1, y1], [x2, y2]];
    let off = Math.hypot(x2 - x1, y2 - y1) * rough;
    for (let d = 0; d < depth; d++) {
      const next = [pts[0]];
      for (let i = 1; i < pts.length; i++) {
        const [ax, ay] = pts[i - 1];
        const [bx, by] = pts[i];
        const len = Math.hypot(bx - ax, by - ay) || 1;
        const n = rand(-off, off);
        next.push([(ax + bx) / 2 + (-(by - ay) / len) * n, (ay + by) / 2 + ((bx - ax) / len) * n], pts[i]);
      }
      pts = next;
      off /= 2;
    }
    return pts;
  }

  /* Three passes with additive blending: wide soft glow, mid glow, white-hot core. */
  function strokeBolt(ctx, pts, rgb, alpha, width = 1.2) {
    if (alpha <= 0.01) return;
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    ctx.strokeStyle = `rgba(${rgb},${alpha * 0.12})`;
    ctx.lineWidth = width * 7;
    ctx.stroke();
    ctx.strokeStyle = `rgba(${rgb},${alpha * 0.4})`;
    ctx.lineWidth = width * 2.6;
    ctx.stroke();
    ctx.strokeStyle = `rgba(${HOT},${alpha})`;
    ctx.lineWidth = width;
    ctx.stroke();
  }

  function glowDot(ctx, x, y, r, rgb, alpha) {
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(${HOT},${alpha})`);
    g.addColorStop(0.25, `rgba(${rgb},${alpha * 0.6})`);
    g.addColorStop(1, `rgba(${rgb},0)`);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  /* ---------- 1. the energised dial behind the title ---------- */
  function heroDial() {
    const hero = document.querySelector(".scan-hero");
    const c = document.createElement("canvas");
    c.className = "fx-dial";
    c.setAttribute("aria-hidden", "true");
    hero.prepend(c);
    const ctx = c.getContext("2d");
    let W = 0;
    let raf = 0;
    let last = 0;
    let onScreen = true;
    let nextArc = 450;
    let ignite = 3; /* on load the dial fires a quick volley, then settles into its rhythm */
    const arcs = [];
    /* plasma: with a fine pointer over the dial, arcs reach out to it */
    let ptr = null;
    let nextReach = 0;
    const t0 = performance.now();

    const size = () => {
      W = c.getBoundingClientRect().width;
      c.width = Math.round(W * DPR);
      c.height = Math.round(W * DPR);
    };

    function spawnArc(cx, cy, R) {
      const th = rand(0, Math.PI * 2);
      const kind = Math.random();
      let a;
      let b;
      if (kind < 0.55) {
        /* rim to inner ring, along a spoke: the dial "fires" */
        const th2 = th + rand(-0.12, 0.12);
        a = [cx + Math.cos(th) * R * 0.6, cy + Math.sin(th) * R * 0.6];
        b = [cx + Math.cos(th2) * R * 0.385, cy + Math.sin(th2) * R * 0.385];
      } else {
        /* a short flash between two points on the rim */
        const th2 = th + rand(0.22, 0.5) * (Math.random() < 0.5 ? -1 : 1);
        a = [cx + Math.cos(th) * R * 0.62, cy + Math.sin(th) * R * 0.62];
        b = [cx + Math.cos(th2) * R * 0.62, cy + Math.sin(th2) * R * 0.62];
      }
      arcs.push({ a, b, age: 0, life: rand(320, 520), pts: null, branch: null, regen: 0 });
    }

    function reach(cx, cy, R) {
      const dx = ptr.x - cx;
      const dy = ptr.y - cy;
      const d = Math.hypot(dx, dy);
      const r0 = R * 0.385; /* arcs leave the inner ring, inward or outward, toward the pointer */
      if (d > R * 0.92 || Math.abs(d - r0) < 14) return;
      const th = (d < 1 ? rand(0, Math.PI * 2) : Math.atan2(dy, dx)) + rand(-0.45, 0.45);
      arcs.push({ a: [cx + Math.cos(th) * r0, cy + Math.sin(th) * r0], b: [ptr.x + rand(-4, 4), ptr.y + rand(-4, 4)], age: 0, life: rand(180, 300), pts: null, branch: null, regen: 0 });
    }

    function frame(now) {
      raf = 0;
      const dt = Math.min(64, now - (last || now));
      last = now;
      const cx = W / 2;
      const cy = W / 2;
      const R = W / 2;
      ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
      ctx.clearRect(0, 0, W, W);
      ctx.globalCompositeOperation = "lighter";

      /* a charge running round the rim, and a slower one the other way on the inner ring */
      const s = (now - t0) / 1000;
      const runners = [
        { r: R * 0.623, a: s * ((Math.PI * 2) / 7), dir: 1, w: 2, alpha: 0.95 },
        { r: R * 0.385, a: -s * ((Math.PI * 2) / 11), dir: -1, w: 1.3, alpha: 0.55 },
      ];
      for (const run of runners) {
        const TAIL = 46;
        const STEP = 0.016;
        for (let i = 0; i < TAIL; i++) {
          const k = 1 - i / TAIL;
          const from = run.a - run.dir * (i + 1) * STEP;
          const to = run.a - run.dir * i * STEP;
          ctx.beginPath();
          ctx.arc(cx, cy, run.r, Math.min(from, to), Math.max(from, to));
          ctx.strokeStyle = `rgba(${GOLD},${run.alpha * k * k})`;
          ctx.lineWidth = run.w;
          ctx.stroke();
        }
        glowDot(ctx, cx + Math.cos(run.a) * run.r, cy + Math.sin(run.a) * run.r, run.w * 9, GOLD, run.alpha);
      }

      /* now and then the dial arcs */
      nextArc -= dt;
      if (nextArc <= 0) {
        spawnArc(cx, cy, R);
        if (Math.random() < 0.35) spawnArc(cx, cy, R);
        nextArc = ignite > 0 ? rand(110, 220) : rand(900, 2400);
        ignite--;
      }
      if (ptr) {
        nextReach -= dt;
        if (nextReach <= 0) {
          reach(cx, cy, R);
          nextReach = rand(120, 260);
        }
      }
      for (let i = arcs.length - 1; i >= 0; i--) {
        const arc = arcs[i];
        arc.age += dt;
        arc.regen -= dt;
        if (arc.age >= arc.life) {
          arcs.splice(i, 1);
          continue;
        }
        if (arc.regen <= 0 || !arc.pts) {
          /* re-jag every few frames: real arcs flicker and wander */
          arc.pts = boltPath(arc.a[0], arc.a[1], arc.b[0], arc.b[1], 0.22, 5);
          const m = arc.pts[Math.floor(arc.pts.length * rand(0.3, 0.6))];
          arc.branch = Math.random() < 0.6 ? boltPath(m[0], m[1], m[0] + rand(-1, 1) * R * 0.12, m[1] + rand(-1, 1) * R * 0.12, 0.3, 4) : null;
          arc.regen = 55;
        }
        const k = arc.age / arc.life;
        const flicker = 0.65 + Math.random() * 0.35;
        const alpha = (k < 0.12 ? k / 0.12 : 1 - (k - 0.12) / 0.88) * flicker;
        strokeBolt(ctx, arc.pts, GOLD, alpha, 1.1);
        if (arc.branch) strokeBolt(ctx, arc.branch, GOLD, alpha * 0.6, 0.8);
        glowDot(ctx, arc.a[0], arc.a[1], 14, GOLD, alpha * 0.8);
        glowDot(ctx, arc.b[0], arc.b[1], 10, GOLD, alpha * 0.6);
      }
      ctx.globalCompositeOperation = "source-over";
      if (onScreen && !document.hidden) raf = requestAnimationFrame(frame);
    }

    const start = () => {
      if (!raf && onScreen && !document.hidden) {
        last = 0;
        raf = requestAnimationFrame(frame);
      }
    };
    size();
    window.addEventListener("resize", size, { passive: true });
    document.addEventListener("visibilitychange", start);
    if (FINE) {
      hero.addEventListener("pointermove", (e) => {
        const r = c.getBoundingClientRect();
        ptr = { x: e.clientX - r.left, y: e.clientY - r.top };
      }, { passive: true });
      hero.addEventListener("pointerleave", () => { ptr = null; });
    }
    if ("IntersectionObserver" in window) {
      new IntersectionObserver(([e]) => {
        onScreen = e.isIntersecting;
        start();
      }).observe(hero);
    }
    start();
  }

  /* ---------- the spark overlay: short-lived arcs, bursts and shockwaves anywhere ---------- */
  const sparks = (() => {
    let c = null;
    let ctx = null;
    let raf = 0;
    let last = 0;
    const items = [];
    const ensure = () => {
      if (c) return;
      c = document.createElement("canvas");
      c.className = "fx-sparks";
      c.setAttribute("aria-hidden", "true");
      document.body.appendChild(c);
      ctx = c.getContext("2d");
      const size = () => {
        c.width = Math.round(window.innerWidth * DPR);
        c.height = Math.round(window.innerHeight * DPR);
      };
      size();
      window.addEventListener("resize", size, { passive: true });
    };
    function frame(now) {
      raf = 0;
      const dt = Math.min(64, now - (last || now));
      last = now;
      ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
      ctx.clearRect(0, 0, c.width, c.height);
      ctx.globalCompositeOperation = "lighter";
      for (let i = items.length - 1; i >= 0; i--) {
        const it = items[i];
        it.age += dt;
        if (it.age >= it.life) {
          items.splice(i, 1);
          continue;
        }
        const k = it.age / it.life;
        if (it.type === "ring") {
          const r = it.r0 + (it.r1 - it.r0) * (1 - Math.pow(1 - k, 3));
          ctx.beginPath();
          ctx.ellipse(it.x, it.y, r * it.sx, r, 0, 0, Math.PI * 2);
          ctx.strokeStyle = `rgba(${it.rgb},${(1 - k) * 0.55})`;
          ctx.lineWidth = 1.5;
          ctx.stroke();
          continue;
        }
        it.regen -= dt;
        if (it.regen <= 0 || !it.pts) {
          it.pts = boltPath(it.x1, it.y1, it.x2, it.y2, it.rough, 4);
          it.regen = 50;
        }
        const alpha = (k < 0.1 ? k / 0.1 : 1 - (k - 0.1) / 0.9) * (0.7 + Math.random() * 0.3);
        strokeBolt(ctx, it.pts, it.rgb, alpha, it.w);
        if (it.dot) glowDot(ctx, it.x2, it.y2, 9, it.rgb, alpha * 0.7);
      }
      ctx.globalCompositeOperation = "source-over";
      if (items.length) raf = requestAnimationFrame(frame);
      else ctx.clearRect(0, 0, c.width, c.height);
    }
    const kick = () => {
      if (!raf && !document.hidden) {
        last = 0;
        raf = requestAnimationFrame(frame);
      }
    };
    return {
      arc(x1, y1, x2, y2, o = {}) {
        ensure();
        items.push({ type: "arc", x1, y1, x2, y2, age: 0, life: o.life || 420, rgb: o.rgb || GOLD, w: o.w || 1, rough: o.rough ?? 0.2, dot: o.dot !== false, regen: 0, pts: null });
        kick();
      },
      burst(x, y, o = {}) {
        const n = o.n || 6;
        const len = o.len || 46;
        for (let i = 0; i < n; i++) {
          const th = (i / n) * Math.PI * 2 + rand(-0.3, 0.3);
          const L = len * rand(0.55, 1.1);
          const sx = o.sx || 1;
          this.arc(x + Math.cos(th) * (o.r || 0) * sx, y + Math.sin(th) * (o.r || 0), x + Math.cos(th) * ((o.r || 0) + L) * sx, y + Math.sin(th) * ((o.r || 0) + L), {
            life: rand(260, 460), rgb: o.rgb, w: 0.9, rough: 0.28,
          });
        }
      },
      ring(x, y, r0, r1, o = {}) {
        ensure();
        items.push({ type: "ring", x, y, r0, r1, sx: o.sx || 1, age: 0, life: o.life || 700, rgb: o.rgb || GOLD });
        kick();
      },
    };
  })();

  const centre = (el) => {
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height };
  };

  /* ---------- 2. the form: the domain locks on, the button arms and fires ---------- */
  function form() {
    const domain = document.getElementById("domain");
    if (domain) {
      const LOOKS_OK = /^(?:https?:\/\/)?(?:[a-z0-9-]+\.)+[a-z]{2,}(?:[/:?#].*)?$/i;
      domain.addEventListener("input", () => {
        const ok = LOOKS_OK.test(domain.value.trim());
        if (ok && !domain.classList.contains("fx-valid")) {
          domain.classList.add("fx-valid");
          const r = domain.getBoundingClientRect();
          sparks.arc(r.left + 12, r.bottom, r.right - 12, r.bottom, { life: 520, rough: 0.04, w: 0.9, dot: false });
        } else if (!ok) {
          domain.classList.remove("fx-valid");
        }
      });
    }

    const btn = document.getElementById("scan-submit");
    if (!btn) return;
    let armed = false;
    const sync = () => {
      const now = btn.getAttribute("aria-disabled") === "false";
      btn.classList.toggle("fx-armed", now);
      if (now && !armed) {
        /* the moment it arms: one charge crackles along the button */
        btn.classList.remove("fx-charge");
        void btn.offsetWidth;
        btn.classList.add("fx-charge");
        const r = btn.getBoundingClientRect();
        if (r.width) sparks.arc(r.left, r.top + r.height / 2, r.right, r.top + r.height / 2, { life: 480, rough: 0.12, w: 1, dot: true });
      }
      armed = now;
    };
    new MutationObserver(sync).observe(btn, { attributes: true, attributeFilter: ["aria-disabled"] });
    sync();

    /* On a real start the form is swapped for the progress list in the same tick, so the
       launch fires where the eye goes next: a current runs along the list and the first
       step bursts. If the button is still there (nothing started), it fires from the button. */
    btn.addEventListener("click", () => {
      if (!armed) return;
      requestAnimationFrame(() => {
        const panel = document.getElementById("scan-progress");
        const list = panel && !panel.hidden ? panel.querySelector(".progress-steps") : null;
        const dot = list?.querySelector("li .dot");
        if (list && dot) {
          const r = list.getBoundingClientRect();
          const d = centre(dot);
          sparks.arc(r.left, r.top, r.right, r.top, { life: 650, rough: 0.05, w: 1 });
          sparks.burst(d.x, d.y, { n: 7, r: 6, len: 30 });
          return;
        }
        const p = centre(btn);
        if (!p.w) return;
        const sx = Math.min(4, (p.w / p.h) * 0.55);
        sparks.ring(p.x, p.y, p.h * 0.5, p.h * 1.6, { sx, life: 760 });
        sparks.burst(p.x, p.y, { n: 9, r: p.h * 0.5, len: 40, sx });
      });
    });

    if (FINE) {
      let lastSpark = 0;
      btn.addEventListener("pointerenter", (e) => {
        if (!armed || performance.now() - lastSpark < 700) return;
        lastSpark = performance.now();
        sparks.burst(e.clientX, e.clientY, { n: 4, r: 4, len: 22 });
      });
    }
  }

  /* ---------- 3. scan progress: each step arcs to the next ---------- */
  function progress() {
    const items = [...document.querySelectorAll("#progress-steps li")];
    if (!items.length) return;
    const dotOf = (li) => li.querySelector(".dot");
    const mo = new MutationObserver((records) => {
      for (const rec of records) {
        const li = rec.target;
        if (li.dataset.state !== "active") continue;
        const i = items.indexOf(li);
        const dot = centre(dotOf(li));
        if (!dot.w) continue;
        if (i > 0) {
          const prev = centre(dotOf(items[i - 1]));
          sparks.arc(prev.x, prev.y, dot.x, dot.y, { life: 520, rough: 0.35, w: 1 });
        }
        sparks.ring(dot.x, dot.y, 4, 26, { life: 620 });
      }
    });
    for (const li of items) mo.observe(li, { attributes: true, attributeFilter: ["data-state"] });
  }

  /* ---------- 4. the result: the grade ring throws sparks when it lands ---------- */
  function results() {
    const box = document.getElementById("scan-results");
    if (!box) return;
    const fired = new WeakSet();
    new MutationObserver(() => {
      const ring = box.querySelector(".grade-ring.landed");
      if (!ring || fired.has(ring)) return;
      fired.add(ring);
      const p = centre(ring);
      if (!p.w) return;
      const grade = (ring.textContent || "").trim().charAt(0).toUpperCase();
      const rgb = grade === "D" || grade === "F" ? RED : GOLD;
      sparks.ring(p.x, p.y, p.w * 0.5, p.w * 1.05, { life: 900, rgb });
      sparks.burst(p.x, p.y, { n: 12, r: p.w * 0.52, len: p.w * 0.35, rgb });
    }).observe(box, { subtree: true, attributes: true, attributeFilter: ["class"], childList: true });
  }

  /* ---------- 5. the sample report and the checks list come alive as they scroll in ---------- */
  function aside() {
    const card = document.querySelector(".example-card");
    const checks = [...document.querySelectorAll(".checks-included li")];
    checks.forEach((li, i) => li.style.setProperty("--i", String(i)));
    if (!("IntersectionObserver" in window)) {
      card?.classList.add("fx-live");
      checks.forEach((li) => li.classList.add("fx-in"));
      return;
    }
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        io.unobserve(e.target);
        if (e.target === card) {
          card.classList.add("fx-live");
          /* when the sample ring finishes filling, it sparks once */
          const grade = card.querySelector(".example-grade");
          setTimeout(() => {
            const p = centre(grade);
            if (p.w && p.y > 0 && p.y < window.innerHeight) sparks.burst(p.x, p.y, { n: 8, r: p.w * 0.5, len: 26 });
          }, 1500);
        } else {
          e.target.classList.add("fx-in");
        }
      }
    }, { threshold: 0.35 });
    if (card) io.observe(card);
    checks.forEach((li) => io.observe(li));

    if (FINE && card) {
      card.addEventListener("pointermove", (e) => {
        const r = card.getBoundingClientRect();
        card.style.setProperty("--mx", `${Math.round(e.clientX - r.left)}px`);
        card.style.setProperty("--my", `${Math.round(e.clientY - r.top)}px`);
      }, { passive: true });
    }
  }

  const go = () => {
    heroDial();
    form();
    progress();
    results();
    aside();
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", go);
  else go();
})();
