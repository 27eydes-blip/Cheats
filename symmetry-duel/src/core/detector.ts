/**
 * MediaPipe Face Landmarker, loaded lazily and run fully in the browser. The WASM
 * runtime and model are served by this app (public/mediapipe, public/models), so no
 * image or request ever goes to another server.
 */
import type { FaceLandmarker } from "@mediapipe/tasks-vision";
import { analyzeFace, rgbaToGray } from "./symmetry";
import type { Analysis } from "./types";

const BASE = import.meta.env.BASE_URL;
let landmarkerP: Promise<FaceLandmarker> | null = null;

async function create(delegate: "GPU" | "CPU"): Promise<FaceLandmarker> {
  const { FaceLandmarker, FilesetResolver } = await import("@mediapipe/tasks-vision");
  const fileset = await FilesetResolver.forVisionTasks(new URL(`${BASE}mediapipe`, location.href).href.replace(/\/$/, ""));
  return FaceLandmarker.createFromOptions(fileset, {
    baseOptions: {
      modelAssetPath: new URL(`${BASE}models/face_landmarker.task`, location.href).href,
      delegate,
    },
    runningMode: "IMAGE",
    numFaces: 2,
    outputFaceBlendshapes: true,
    outputFacialTransformationMatrixes: false,
  });
}

export function getLandmarker(): Promise<FaceLandmarker> {
  landmarkerP ??= create("GPU").catch(() => create("CPU"));
  landmarkerP.catch(() => {
    landmarkerP = null;
  });
  return landmarkerP;
}

/** Detects the face in an image and returns the full analysis (quality checks and score). */
export async function analyzeImage(img: HTMLImageElement | HTMLCanvasElement, width: number, height: number): Promise<Analysis> {
  const landmarker = await getLandmarker();
  // Draw to a canvas once: MediaPipe reads it, and the occlusion checks need its pixels.
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("Canvas is not available");
  ctx.drawImage(img, 0, 0, width, height);
  const res = landmarker.detect(canvas);
  const blend: Record<string, number> = {};
  for (const c of res.faceBlendshapes?.[0]?.categories ?? []) blend[c.categoryName] = c.score;
  const pixels = ctx.getImageData(0, 0, width, height);
  return analyzeFace({
    faces: res.faceLandmarks ?? [],
    width,
    height,
    blendshapes: blend,
    gray: rgbaToGray(pixels.data, width, height),
  });
}
