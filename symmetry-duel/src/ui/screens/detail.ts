/** Face detail: mirror tools, landmark overlay, Measured vs Your vote, per-feature breakdown. */
import { FEATURE_PAIRS, PUPILS } from "../../core/landmarks";
import { alignTransform, loadImage, type MirrorView, renderMirrorView } from "../../core/image";
import * as store from "../../core/store";
import { effectiveScore, frameFromLandmarks, landmarkPoints } from "../../core/symmetry";
import type { Face, FeatureKey, Point } from "../../core/types";
import type { Screen } from "../app";
import { navigate } from "../app";
import { h, icon, toast } from "../dom";
import { haptic } from "../haptics";
import { measuredPill, votePill } from "../widgets";

type ViewKey = "original" | "left" | "right" | "mirror";
const VIEWS: { key: ViewKey; label: string }[] = [
  { key: "original", label: "Original" },
  { key: "left", label: "L + L" },
  { key: "right", label: "R + R" },
  { key: "mirror", label: "Mirror" },
];

// Remember viewer choices across re-renders and faces.
let view: ViewKey = "original";
let overlayOn = false;
let mirrorMode: "blend" | "wipe" = "blend";
let mirrorAmount = 50;

export function detailScreen(id: string): Screen {
  const el = h("section", { class: "screen" });
  let img: HTMLImageElement | null = null;
  let lastAnalysis: unknown = undefined;
  let lastAnalyzing = false;

  const base = h("canvas", { class: "viewer-base" });
  const top = h("canvas", { class: "viewer-top" });
  const overlay = h("canvas", { class: "viewer-overlay" });
  const stage = h("div", { class: "viewer-stage" }, base, top, overlay);
  const controls = h("div", { class: "viewer-controls" });
  const viewer = h("div", { class: "viewer" }, stage, controls);
  const panel = h("div", { class: "detail-panel" });

  const face = () => store.getFace(id);

  function drawViewer() {
    const f = face();
    if (!f || !img) return;
    const pts = f.analysis?.landmarks ? landmarkPoints(f.analysis) : [];
    const canMirror = pts.length > PUPILS[1];
    const v: ViewKey = canMirror ? view : "original";
    const mv: MirrorView = v === "mirror" ? "aligned" : v;
    renderMirrorView(img, f.width, f.height, pts, mv, base);
    top.hidden = v !== "mirror";
    if (v === "mirror") {
      renderMirrorView(img, f.width, f.height, pts, "mirror", top);
      if (mirrorMode === "blend") {
        top.style.opacity = String(mirrorAmount / 100);
        top.style.clipPath = "";
      } else {
        top.style.opacity = "1";
        top.style.clipPath = `inset(0 0 0 ${mirrorAmount}%)`;
      }
    }
    stage.style.aspectRatio = `${f.width} / ${f.height}`;
    drawOverlay(f, pts, v);
    renderControls(canMirror, v);
  }

  function drawOverlay(f: Face, pts: Point[], v: ViewKey) {
    overlay.width = f.width * 2;
    overlay.height = f.height * 2;
    const ctx = overlay.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, overlay.width, overlay.height);
    overlay.hidden = !overlayOn || pts.length <= PUPILS[1];
    if (overlay.hidden) return;
    ctx.scale(2, 2);
    const frame = frameFromLandmarks(pts);
    const t = v === "original" ? null : alignTransform(pts, f.width, f.height);
    const map = (p: Point) => (t ? t.apply(p) : p);
    const line = (a: Point, b: Point) => {
      const p = map(a);
      const q = map(b);
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(q.x, q.y);
      ctx.stroke();
    };
    const lw = Math.max(1, frame.ipd / 60);
    // Midline (perpendicular to the eye line, through the point between the pupils) and eye line.
    ctx.setLineDash([6, 5]);
    ctx.lineWidth = lw * 1.5;
    ctx.strokeStyle = "rgba(255,255,255,0.9)";
    line(frame.fromAligned({ x: 0, y: -1.6 }), frame.fromAligned({ x: 0, y: 2.2 }));
    ctx.strokeStyle = "rgba(255,214,10,0.9)";
    line(frame.fromAligned({ x: -0.9, y: 0 }), frame.fromAligned({ x: 0.9, y: 0 }));
    ctx.setLineDash([]);
    if (v !== "original") return;

    // Pairs: each landmark (teal), its partner (pink), and where the teal one lands when
    // mirrored across the midline (ring). The pink line is the asymmetry for that pair.
    const r = Math.max(1.5, frame.ipd / 45);
    for (const key of Object.keys(FEATURE_PAIRS) as FeatureKey[]) {
      for (const [i, j] of FEATURE_PAIRS[key]) {
        const a = pts[i];
        const b = pts[j];
        const al = frame.toAligned(a);
        const mirrored = frame.fromAligned({ x: -al.x, y: al.y });
        ctx.strokeStyle = "rgba(255,92,138,0.95)";
        ctx.lineWidth = lw;
        line(mirrored, b);
        dot(ctx, map(a), r, "#2dd4bf");
        dot(ctx, map(b), r, "#ff5c8a");
        ring(ctx, map(mirrored), r * 1.4, "#2dd4bf", lw);
      }
    }
  }

  function renderControls(canMirror: boolean, v: ViewKey) {
    const seg = h(
      "div",
      { class: "segmented", role: "tablist", "aria-label": "Mirror view" },
      VIEWS.map((x) =>
        h(
          "button",
          {
            type: "button",
            role: "tab",
            "aria-selected": String(v === x.key),
            title: x.key === "left" ? "Left + left" : x.key === "right" ? "Right + right" : x.label,
            "aria-label": x.key === "left" ? "Left + left" : x.key === "right" ? "Right + right" : x.label,
            disabled: !canMirror && x.key !== "original",
            onclick: () => {
              view = x.key;
              haptic.tap();
              drawViewer();
            },
          },
          x.label,
        ),
      ),
    );
    const overlayToggle = h(
      "label",
      { class: "switch" },
      h("input", {
        type: "checkbox",
        checked: overlayOn,
        disabled: !canMirror,
        onchange: (e: Event) => {
          overlayOn = (e.target as HTMLInputElement).checked;
          drawViewer();
        },
      }),
      h("span", { class: "switch-track", "aria-hidden": "true" }),
      h("span", null, "Midline & landmark pairs"),
    );
    const parts: Node[] = [seg];
    if (v === "mirror") {
      const slider = h("input", {
        type: "range",
        min: "0",
        max: "100",
        value: String(mirrorAmount),
        "aria-label": mirrorMode === "blend" ? "Mirror image opacity" : "Wipe position",
        oninput: (e: Event) => {
          mirrorAmount = Number((e.target as HTMLInputElement).value);
          if (mirrorMode === "blend") top.style.opacity = String(mirrorAmount / 100);
          else top.style.clipPath = `inset(0 0 0 ${mirrorAmount}%)`;
        },
      });
      parts.push(
        h(
          "div",
          { class: "slider-row" },
          h("span", { class: "muted small" }, "Face"),
          slider,
          h("span", { class: "muted small" }, "Mirror"),
        ),
        h(
          "div",
          { class: "segmented segmented-sm" },
          (["blend", "wipe"] as const).map((m) =>
            h(
              "button",
              {
                type: "button",
                "aria-pressed": String(mirrorMode === m),
                onclick: () => {
                  mirrorMode = m;
                  drawViewer();
                },
              },
              m === "blend" ? "Blend" : "Wipe",
            ),
          ),
        ),
      );
    }
    parts.push(overlayToggle);
    if (!canMirror) parts.push(h("p", { class: "muted small" }, "Mirror tools need a detected face."));
    if (v === "left" || v === "right") {
      parts.push(h("p", { class: "muted small" }, `${v === "left" ? "Left + left" : "Right + right"}: the ${v} half of the photo (as you see it), joined with its own mirror image.`));
    }
    controls.replaceChildren(...parts);
  }

  function renderPanel() {
    const f = face();
    if (!f) return;
    const ranked = store.ranked();
    const rank = ranked.findIndex((x) => x.id === f.id);
    const vote = store.voteScores().get(f.id);
    const a = f.analysis;
    const measured = effectiveScore(a, f.overrideSoftIssues);
    const analyzing = store.isAnalyzing(f.id);

    const nameInput = h("input", { class: "name-input", type: "text", value: f.name, maxlength: "40", "aria-label": "Name" });
    nameInput.addEventListener("change", () => {
      const v = nameInput.value.trim();
      if (v) void store.updateFace(f.id, { name: v });
    });

    const scores = h(
      "div",
      { class: "score-compare" },
      measuredPill(f),
      h("span", { class: "vs-small", "aria-hidden": "true" }, "vs"),
      vote !== undefined ? votePill(vote, true) : h("span", { class: "pill pill-vote pill-big pending" }, h("span", { class: "pill-value" }, "—"), h("span", { class: "pill-label" }, "Your vote")),
    );

    const facts = h(
      "p",
      { class: "muted center" },
      rank >= 0 ? `#${rank + 1} of ${ranked.length} · ${f.wins}W · ${f.losses}L` : "Not placed in the ranking yet",
    );

    const breakdown: Node[] = [];
    if (a && a.features.length && measured !== null) {
      breakdown.push(
        h("h2", null, "Breakdown"),
        h(
          "ul",
          { class: "bars" },
          a.features.map((x) =>
            h(
              "li",
              null,
              h("span", { class: "bar-label" }, x.label),
              h("span", { class: "bar" }, h("span", { class: "bar-fill", style: `width:${Math.max(2, x.score)}%` })),
              h("span", { class: "bar-value" }, Math.round(x.score)),
            ),
          ),
        ),
        h(
          "p",
          { class: "muted small" },
          "Each pair of matching points (like the two mouth corners) is mirrored across the midline between the eyes. The closer they land, the higher the score. Distances are measured relative to the distance between the pupils.",
        ),
      );
    }

    const issues: Node[] = [];
    if (analyzing) {
      issues.push(h("p", { class: "notice" }, "Measuring… (the face model loads on first use)"));
    } else if (a && a.issues.length) {
      const softOnly = a.issues.every((i) => i.severity === "soft");
      issues.push(
        h(
          "div",
          { class: `notice ${measured === null ? "notice-warn" : ""}` },
          h("strong", null, icon("warn", "icon icon-sm"), measured === null ? " Not measured: photo check" : " Photo check (overridden)"),
          h("ul", null, a.issues.map((i) => h("li", null, i.message))),
          softOnly
            ? h(
                "button",
                {
                  class: "btn btn-sm",
                  type: "button",
                  onclick: () => void store.updateFace(f.id, { overrideSoftIssues: !f.overrideSoftIssues }),
                },
                f.overrideSoftIssues ? "Undo: don't measure this photo" : "I checked: nothing covers the face",
              )
            : h("p", { class: "muted small" }, "Try a straight-on photo with the head level and the face filling more of the frame."),
        ),
      );
    } else if (!a) {
      issues.push(h("p", { class: "notice" }, "Not measured yet."));
    }

    panel.replaceChildren(
      nameInput,
      scores,
      facts,
      ...issues,
      ...breakdown,
      h(
        "div",
        { class: "actions-col" },
        f.placed
          ? h(
              "button",
              {
                class: "btn btn-block",
                type: "button",
                onclick: async () => {
                  await store.resetPlacement(f.id);
                  navigate("place");
                },
              },
              icon("refresh"),
              "Place again from scratch",
            )
          : h("a", { class: "btn btn-primary btn-block", href: "#/place" }, "Place in ranking"),
        h(
          "button",
          {
            class: "btn btn-block",
            type: "button",
            disabled: analyzing,
            onclick: () => void store.analyze(f.id),
          },
          icon("refresh"),
          "Measure again",
        ),
        h(
          "button",
          {
            class: "btn btn-block btn-danger",
            type: "button",
            onclick: async () => {
              if (!confirm(`Delete this photo of ${f.name}? This cannot be undone.`)) return;
              await store.removeFace(f.id);
              toast("Photo deleted");
              navigate("rank");
            },
          },
          icon("trash"),
          "Delete photo",
        ),
      ),
    );
  }

  el.append(
    h(
      "header",
      { class: "duel-head" },
      h("a", { class: "icon-btn", href: "#/rank", "aria-label": "Back to ranking" }, icon("back")),
      h("div", { class: "duel-title" }, h("p", { class: "eyebrow" }, "Face detail")),
    ),
    viewer,
    panel,
  );

  const f0 = face();
  if (f0) {
    lastAnalysis = f0.analysis;
    lastAnalyzing = store.isAnalyzing(id);
    void loadImage(f0.blob).then((i) => {
      img = i;
      drawViewer();
    });
  }
  renderPanel();

  return {
    el,
    update: () => {
      const f = face();
      if (!f) return navigate("rank");
      const analyzing = store.isAnalyzing(id);
      // Only redraw the canvases when the measurement changed; keep the name field focused otherwise.
      if (f.analysis !== lastAnalysis || analyzing !== lastAnalyzing) {
        lastAnalysis = f.analysis;
        lastAnalyzing = analyzing;
        drawViewer();
      }
      if (document.activeElement?.classList.contains("name-input")) return;
      renderPanel();
    },
  };
}

function dot(ctx: CanvasRenderingContext2D, p: Point, r: number, color: string) {
  ctx.beginPath();
  ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();
}

function ring(ctx: CanvasRenderingContext2D, p: Point, r: number, color: string, lw: number) {
  ctx.beginPath();
  ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
  ctx.strokeStyle = color;
  ctx.lineWidth = lw;
  ctx.stroke();
}
