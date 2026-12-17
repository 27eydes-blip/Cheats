import { exitPhoto, photoActive, togglePhoto } from "../ui/photo";
import { ANIMAL, ANIMAL_CLASSES } from "../content/animals";
import { iconURL } from "../ui/dom";
import { synth } from "../audio/synth";
import type { Game } from "../game";
import { TILE_PX } from "../render/terrain";

type Pt = { x: number; y: number; type: string };

/** Powers that keep acting while the pointer is held still (vs. one-shot paints). */
const CONTINUOUS = new Set(["raise", "lower", "water", "forest"]);
const TOUCH_PAINT_DELAY = 70;

/**
 * Pointer + keyboard input.
 * - No power selected: one finger / left mouse pans.
 * - Power selected: one finger / left mouse applies it; two fingers pan + pinch zoom.
 * - Right/middle mouse always pans; wheel zooms at the cursor.
 */
export class Input {
  private readonly pts = new Map<number, Pt>();
  private mode: "none" | "pan" | "paint" | "pinch" | "pending" = "none";
  private last: { x: number; y: number } | null = null;
  private lastTile: { x: number; y: number } | null = null;
  private pinchDist = 0;
  private pinchMid = { x: 0, y: 0 };
  private pendingTimer = 0;
  private holdTimer = 0;
  private lastSpawn = 0;
  private settled = false;
  onInspect: (tx: number, ty: number) => void = () => {};
  /** A tap (no drag) with no power selected: inspect a person under it, if any. */
  onTap: (tx: number, ty: number) => void = () => {};
  private downAt: { x: number; y: number; t: number } | null = null;
  onDenied: () => void = () => {};

  constructor(private readonly game: Game, private readonly el: HTMLCanvasElement) {
    el.addEventListener("pointerdown", (e) => this.down(e));
    el.addEventListener("pointermove", (e) => this.move(e));
    el.addEventListener("pointerup", (e) => this.up(e));
    el.addEventListener("pointercancel", (e) => this.up(e));
    el.addEventListener("pointerleave", (e) => {
      if (e.pointerType === "mouse" && this.mode === "none" && this.game.renderer) this.game.renderer.cursor = null;
    });
    el.addEventListener("wheel", (e) => this.wheel(e), { passive: false });
    el.addEventListener("contextmenu", (e) => e.preventDefault());
    window.addEventListener("keydown", (e) => this.key(e));
  }

  private tileAt(sx: number, sy: number) {
    const [wx, wy] = this.game.cam.screenToWorld(sx, sy);
    return { x: wx / TILE_PX, y: wy / TILE_PX };
  }

  private down(e: PointerEvent) {
    synth.unlock();
    this.el.setPointerCapture(e.pointerId);
    this.pts.set(e.pointerId, { x: e.clientX, y: e.clientY, type: e.pointerType });
    if (this.pts.size === 2) {
      // Second finger: cancel any pending/active paint and start pinch.
      clearTimeout(this.pendingTimer);
      if (this.mode === "paint") this.endPaint();
      this.startPinch();
      return;
    }
    if (this.pts.size > 2) return;
    const p = this.game.activePower;
    const isPanButton = e.pointerType === "mouse" && (e.button === 1 || e.button === 2);
    if (!p || isPanButton || p.kind === "soon") {
      if (p?.kind === "soon" && !isPanButton) this.onDenied();
      this.mode = "pan";
      this.last = { x: e.clientX, y: e.clientY };
      this.downAt = !p && !isPanButton ? { x: e.clientX, y: e.clientY, t: performance.now() } : null;
      this.el.classList.add("panning");
      return;
    }
    if (e.pointerType === "touch") {
      this.mode = "pending";
      this.last = { x: e.clientX, y: e.clientY };
      this.pendingTimer = window.setTimeout(() => {
        if (this.mode === "pending" && this.last) this.beginPaint(this.last.x, this.last.y);
      }, TOUCH_PAINT_DELAY);
    } else {
      this.beginPaint(e.clientX, e.clientY);
    }
  }

  private forced = false;
  private lastForce = 0;
  private tip: HTMLElement | null = null;
  private hover(cx: number, cy: number) {
    const t = this.tileAt(cx, cy);
    const ent = this.game.nearestEntity(t.x, t.y, 1.2);
    const an = ent && !ent.role ? ANIMAL[ent.species] : undefined;
    if (!this.tip) {
      this.tip = document.createElement("div");
      this.tip.className = "hover-tip px-panel";
      document.body.append(this.tip);
    }
    if (!an) {
      this.tip.style.display = "none";
      return;
    }
    const cls = ANIMAL_CLASSES[an.cls];
    this.tip.innerHTML = `<img src="${iconURL(`cls_${an.cls}`)}" alt=""> <b style="color:${cls.color}">${an.name}</b> <span>${cls.name}</span>`;
    this.tip.style.display = "flex";
    this.tip.style.left = `${cx + 14}px`;
    this.tip.style.top = `${cy + 10}px`;
  }

  private move(e: PointerEvent) {
    const pt = this.pts.get(e.pointerId);
    if (pt) {
      pt.x = e.clientX;
      pt.y = e.clientY;
    }
    const g = this.game;
    const p = g.activePower;
    // Divine Eye: hovering an animal shows its class icon and name.
    if (e.pointerType === "mouse" && p?.id === "inspect" && g.renderer) this.hover(e.clientX, e.clientY);
    else if (this.tip) this.tip.style.display = "none";
    // Mouse hover cursor preview.
    if (e.pointerType === "mouse" && g.renderer && (p?.kind === "brush" || p?.kind === "spawn" || (p?.kind === "force" && p.sized))) {
      const t = this.tileAt(e.clientX, e.clientY);
      g.renderer.cursor = this.cursorFor(t.x, t.y);
    }
    if (this.mode === "pinch") {
      this.updatePinch();
      return;
    }
    if (this.mode === "pending" && this.last) {
      this.last = { x: e.clientX, y: e.clientY };
      return;
    }
    if (this.mode === "pan" && this.last && pt) {
      g.cam.panBy(e.clientX - this.last.x, e.clientY - this.last.y);
      this.last = { x: e.clientX, y: e.clientY };
      return;
    }
    if (this.mode === "paint") {
      this.last = { x: e.clientX, y: e.clientY };
      this.paintTo(e.clientX, e.clientY);
    }
  }

  private up(e: PointerEvent) {
    this.pts.delete(e.pointerId);
    const d = this.downAt;
    this.downAt = null;
    if (d && this.mode === "pan" && this.pts.size === 0 && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 6 && performance.now() - d.t < 400) {
      const t = this.tileAt(e.clientX, e.clientY);
      this.onTap(t.x, t.y);
    }
    if (this.mode === "pending" && this.pts.size === 0 && this.last) {
      // Quick tap: apply once.
      clearTimeout(this.pendingTimer);
      this.beginPaint(this.last.x, this.last.y);
      this.endPaint();
    } else if (this.mode === "paint" && this.pts.size === 0) {
      this.endPaint();
    }
    if (this.mode === "pinch" && this.pts.size < 2) {
      // Remaining finger continues as a pan so the camera doesn't jump.
      const rest = [...this.pts.values()][0];
      this.mode = rest ? "pan" : "none";
      this.last = rest ? { x: rest.x, y: rest.y } : null;
      return;
    }
    if (this.pts.size === 0) {
      this.mode = "none";
      this.last = null;
      this.el.classList.remove("panning");
      if (e.pointerType !== "mouse" && this.game.renderer) this.game.renderer.cursor = null;
    }
  }

  private wheel(e: WheelEvent) {
    e.preventDefault();
    const factor = Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015));
    this.game.cam.zoomSmooth(factor, e.clientX, e.clientY);
  }

  private startPinch() {
    const [a, b] = [...this.pts.values()];
    this.mode = "pinch";
    this.pinchDist = Math.hypot(a.x - b.x, a.y - b.y);
    this.pinchMid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  }

  private updatePinch() {
    const [a, b] = [...this.pts.values()];
    if (!a || !b) return;
    const d = Math.hypot(a.x - b.x, a.y - b.y);
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const cam = this.game.cam;
    cam.panBy(mid.x - this.pinchMid.x, mid.y - this.pinchMid.y);
    if (this.pinchDist > 0) cam.zoomAt(d / this.pinchDist, mid.x, mid.y);
    this.pinchDist = d;
    this.pinchMid = mid;
  }

  private cursorFor(tx: number, ty: number) {
    const g = this.game;
    const p = g.activePower;
    const color = p?.kind === "brush" ? p.color : p?.kind === "force" ? "#ffb23f" : "#ffffff";
    const spawn = p?.kind === "spawn";
    return {
      tx: Math.floor(tx) + 0.5,
      ty: Math.floor(ty) + 0.5,
      radius: spawn ? 1 : g.brushSize,
      shape: spawn ? ("circle" as const) : g.brushShape,
      color,
    };
  }

  private beginPaint(sx: number, sy: number) {
    const g = this.game;
    const p = g.activePower;
    if (!p) return;
    const t = this.tileAt(sx, sy);
    if (p.kind === "tool") {
      this.onInspect(t.x, t.y);
      this.mode = "none";
      return;
    }
    this.mode = "paint";
    this.settled = false;
    this.forced = false;
    g.send({ c: "strokeBegin" });
    this.lastTile = null;
    this.applyAt(t.x, t.y);
    this.lastTile = { x: t.x, y: t.y };
    clearInterval(this.holdTimer);
    this.holdTimer = window.setInterval(() => {
      if (this.mode !== "paint" || !this.last) return;
      const pw = this.game.activePower;
      const cont = pw?.kind === "spawn" || (pw?.kind === "force" && pw.paint) || (pw?.kind === "brush" && (CONTINUOUS.has(pw.brush) || g.brushShape === "spray"));
      if (cont) {
        const tt = this.tileAt(this.last.x, this.last.y);
        this.applyAt(tt.x, tt.y);
      }
    }, 70);
  }

  /** Interpolate between the previous and current tile so fast drags leave no gaps. */
  private paintTo(sx: number, sy: number) {
    const t = this.tileAt(sx, sy);
    const from = this.lastTile ?? t;
    const dist = Math.hypot(t.x - from.x, t.y - from.y);
    const step = Math.max(0.75, this.game.brushSize * 0.6);
    if (dist < step) return;
    const n = Math.ceil(dist / step);
    for (let k = 1; k <= n; k++) {
      this.applyAt(from.x + ((t.x - from.x) * k) / n, from.y + ((t.y - from.y) * k) / n);
    }
    this.lastTile = { x: t.x, y: t.y };
  }

  private applyAt(tx: number, ty: number) {
    const g = this.game;
    const p = g.activePower;
    if (!p) return;
    const cx = Math.floor(tx) + 0.5;
    const cy = Math.floor(ty) + 0.5;
    if (g.renderer) g.renderer.cursor = this.cursorFor(tx, ty);
    if (p.kind === "brush") {
      g.send({ c: "brush", power: p.brush, x: cx, y: cy, radius: g.brushSize, shape: g.brushShape });
      synth.brush(p.brush);
      navigator.vibrate?.(4);
    } else if (p.kind === "settlers") {
      // One band per tap, never a stream of them.
      if (this.settled) return;
      this.settled = true;
      g.send({ c: "settlers", people: p.people, x: cx, y: cy });
      synth.spawn();
    } else if (p.kind === "force") {
      // Strikes and storms: one per press unless the power paints along a drag.
      const now = performance.now();
      if (this.forced && (!p.paint || now - this.lastForce < p.every)) return;
      if (!this.forced && now - this.lastForce < Math.min(p.every, 400)) return;
      this.forced = true;
      this.lastForce = now;
      g.send({ c: "force", f: p.force, x: cx, y: cy, radius: p.sized ? g.brushSize : 2 });
      synth.force(p.force);
      navigator.vibrate?.(p.force === "bomb" || p.force === "meteor" || p.force === "quake" ? 40 : 6);
    } else if (p.kind === "divine") {
      if (this.settled) return;
      this.settled = true;
      g.divineAt(p, cx, cy);
    } else if (p.kind === "spawn") {
      const now = performance.now();
      const an = ANIMAL[p.species];
      // Herd animals arrive as a group (the first one leads); loners one at a time.
      const n = an && an.group.kind !== "solitary" ? an.group.min : 1;
      if (now - this.lastSpawn < (n > 1 ? 400 : 110)) return;
      this.lastSpawn = now;
      g.send({ c: "spawn", species: p.species, x: cx, y: cy, count: n });
      if (an) synth.animal(an.sound);
      else synth.spawn();
    }
  }

  private endPaint() {
    clearInterval(this.holdTimer);
    this.game.send({ c: "strokeEnd" });
    this.mode = "none";
    this.lastTile = null;
  }

  private key(e: KeyboardEvent) {
    const tgt = e.target as HTMLElement | null;
    if (tgt && (tgt.tagName === "INPUT" || tgt.tagName === "SELECT" || tgt.tagName === "TEXTAREA")) return;
    const g = this.game;
    const cam = g.cam;
    const pan = 60;
    switch (e.key) {
      case " ":
        e.preventDefault();
        g.togglePause();
        break;
      case "z":
      case "Z":
        if (e.ctrlKey || e.metaKey) {
          e.preventDefault();
          g.undo();
          synth.undo();
        }
        break;
      case "ArrowLeft": case "a": cam.panBy(pan, 0); break;
      case "ArrowRight": case "d": cam.panBy(-pan, 0); break;
      case "ArrowUp": case "w": cam.panBy(0, pan); break;
      case "ArrowDown": case "s": cam.panBy(0, -pan); break;
      case "+": case "=": cam.zoomSmooth(1.25, cam.viewW / 2, cam.viewH / 2); break;
      case "-": case "_": cam.zoomSmooth(0.8, cam.viewW / 2, cam.viewH / 2); break;
      case "[": g.setBrush(g.brushSize - 1); break;
      case "]": g.setBrush(g.brushSize + 1); break;
      case "p": case "P": togglePhoto(g); break;
      case "Escape":
        if (photoActive()) exitPhoto(g);
        else g.selectPower(null);
        break;
      case "Tab":
        break;
    }
  }
}
