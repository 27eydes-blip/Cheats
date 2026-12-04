/** Image helpers that need a browser canvas. */
import { frameFromLandmarks } from "./symmetry";
import type { Point } from "./types";

export const MAX_SIDE = 640;

export interface Downscaled {
  blob: Blob;
  width: number;
  height: number;
}

/** Decodes a photo (respecting EXIF rotation), shrinks it so the longer side is at most 640px, re-encodes as JPEG. */
export async function downscale(file: Blob, maxSide = MAX_SIDE): Promise<Downscaled> {
  const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
  const scale = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
  const width = Math.max(1, Math.round(bmp.width * scale));
  const height = Math.max(1, Math.round(bmp.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas is not available");
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(bmp, 0, 0, width, height);
  bmp.close();
  const blob = await canvasToBlob(canvas, "image/jpeg", 0.9);
  return { blob, width, height };
}

export function canvasToBlob(canvas: HTMLCanvasElement, type: string, quality?: number): Promise<Blob> {
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Could not encode image"))), type, quality),
  );
}

export async function loadImage(blob: Blob): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(blob);
  const img = new Image();
  img.src = url;
  try {
    await img.decode();
  } finally {
    // The decoded image keeps its pixels; the URL is no longer needed.
    URL.revokeObjectURL(url);
  }
  return img;
}

export type MirrorView = "original" | "aligned" | "mirror" | "left" | "right";

/**
 * Renders a view of the face aligned on its midline (eyes level, midline at the canvas
 * centre). "left" and "right" are the two halves joined with their own mirror image,
 * named from the viewer's side of the photo.
 */
export function renderMirrorView(
  img: CanvasImageSource,
  width: number,
  height: number,
  landmarks: Point[],
  view: MirrorView,
  canvas: HTMLCanvasElement,
): void {
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.clearRect(0, 0, width, height);
  if (view === "original" || landmarks.length === 0) {
    ctx.drawImage(img, 0, 0, width, height);
    return;
  }
  const t = alignTransform(landmarks, width, height);
  const drawAligned = (c: CanvasRenderingContext2D) => {
    c.save();
    c.setTransform(t.a, t.b, t.c, t.d, t.e, t.f);
    c.drawImage(img, 0, 0, width, height);
    c.restore();
  };
  const cx = width / 2;
  if (view === "aligned") {
    drawAligned(ctx);
    return;
  }
  if (view === "mirror") {
    ctx.save();
    ctx.translate(width, 0);
    ctx.scale(-1, 1);
    drawAligned(ctx);
    ctx.restore();
    return;
  }
  // Half faces: draw the kept half, then its mirror on the other side.
  const keepLeft = view === "left";
  ctx.save();
  ctx.beginPath();
  if (keepLeft) ctx.rect(0, 0, cx, height);
  else ctx.rect(cx, 0, width - cx, height);
  ctx.clip();
  drawAligned(ctx);
  ctx.restore();
  ctx.save();
  ctx.beginPath();
  if (keepLeft) ctx.rect(cx, 0, width - cx, height);
  else ctx.rect(0, 0, cx, height);
  ctx.clip();
  ctx.translate(width, 0);
  ctx.scale(-1, 1);
  drawAligned(ctx);
  ctx.restore();
}

/** Affine transform (canvas setTransform order) that levels the eyes and centres the midline. */
export function alignTransform(landmarks: Point[], width: number, height: number) {
  const f = frameFromLandmarks(landmarks);
  const cos = Math.cos(-f.angle);
  const sin = Math.sin(-f.angle);
  // Rotate about the eye midpoint, then move that point to (width/2, its own y).
  const ox = f.origin.x;
  const oy = f.origin.y;
  const tx = width / 2;
  const ty = Math.min(Math.max(oy, height * 0.3), height * 0.6);
  return {
    a: cos,
    b: sin,
    c: -sin,
    d: cos,
    e: tx - (cos * ox - sin * oy),
    f: ty - (sin * ox + cos * oy),
    apply(p: Point): Point {
      return { x: cos * p.x - sin * p.y + this.e, y: sin * p.x + cos * p.y + this.f };
    },
  };
}
