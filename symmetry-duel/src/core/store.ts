/** App state: faces and settings in memory, mirrored to IndexedDB on every change. */
import * as db from "./db";
import { downscale, loadImage } from "./image";
import { eloForPosition, eloUpdate, sortByRating, voteScore } from "./ranking";
import { ANALYSIS_VERSION } from "./symmetry";
import { DEFAULT_SETTINGS, type Face, type Settings } from "./types";

type Listener = () => void;

const state = {
  faces: [] as Face[],
  settings: { ...DEFAULT_SETTINGS } as Settings,
  analyzing: new Set<string>(),
  ready: false,
};
const listeners = new Set<Listener>();
const urls = new Map<string, string>();

export function subscribe(fn: Listener): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function emit() {
  for (const fn of listeners) fn();
}

export async function init(): Promise<void> {
  const [faces, settings] = await Promise.all([db.loadFaces(), db.loadSettings()]);
  state.faces = faces;
  state.settings = settings;
  state.ready = true;
  emit();
  // Re-run measurement for faces analysed by an older version of the math (or never).
  for (const f of faces) {
    if (!f.analysis || f.analysis.version !== ANALYSIS_VERSION) void analyze(f.id);
  }
}

export const settings = () => state.settings;
export const allFaces = () => state.faces;
export const getFace = (id: string) => state.faces.find((f) => f.id === id);
export const isAnalyzing = (id: string) => state.analyzing.has(id);

/** Placed faces, best first. */
export function ranked(): Face[] {
  return sortByRating(state.faces.filter((f) => f.placed));
}

/** Faces still waiting for placement, oldest first. */
export function unplaced(): Face[] {
  return state.faces.filter((f) => !f.placed).sort((a, b) => a.createdAt - b.createdAt);
}

export function voteScores(): Map<string, number> {
  const list = ranked();
  const elos = list.map((f) => f.elo);
  return new Map(list.map((f) => [f.id, voteScore(f.elo, elos)]));
}

export function imageUrl(face: Face): string {
  let u = urls.get(face.id);
  if (!u) {
    u = URL.createObjectURL(face.blob);
    urls.set(face.id, u);
  }
  return u;
}

function dropUrl(id: string) {
  const u = urls.get(id);
  if (u) URL.revokeObjectURL(u);
  urls.delete(id);
}

export async function updateSettings(patch: Partial<Settings>): Promise<void> {
  state.settings = { ...state.settings, ...patch };
  await db.saveSettings(state.settings);
  emit();
}

function newId(): string {
  return crypto.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

/** Downscales and stores photos, then measures them in the background. */
export async function addPhotos(
  files: { file: Blob; name: string }[],
  onProgress?: (done: number, total: number) => void,
): Promise<Face[]> {
  const added: Face[] = [];
  let i = 0;
  for (const { file, name } of files) {
    try {
      const small = await downscale(file);
      const face: Face = {
        id: newId(),
        name: name.trim() || `Face ${state.faces.length + 1}`,
        blob: small.blob,
        width: small.width,
        height: small.height,
        createdAt: Date.now() + i,
        elo: 1500,
        wins: 0,
        losses: 0,
        placed: false,
        analysis: null,
        overrideSoftIssues: false,
      };
      await db.saveFace(face);
      state.faces.push(face);
      added.push(face);
    } catch (err) {
      console.warn("Could not read photo", err);
    }
    onProgress?.(++i, files.length);
  }
  emit();
  for (const f of added) void analyze(f.id);
  return added;
}

/** Runs automatic measurement for a face. Failures leave analysis empty with a message. */
export async function analyze(id: string): Promise<void> {
  const face = getFace(id);
  if (!face || state.analyzing.has(id)) return;
  state.analyzing.add(id);
  emit();
  try {
    const { analyzeImage } = await import("./detector");
    const img = await loadImage(face.blob);
    face.analysis = await analyzeImage(img, face.width, face.height);
    await db.saveFace(face);
  } catch (err) {
    console.warn("Measurement failed", err);
  } finally {
    state.analyzing.delete(id);
    emit();
  }
}

export interface PlacementDuel {
  opponentId: string;
  choice: "new" | "existing" | "tie";
}

/** Puts a face into the ranking at `index` (0 = best) after placement duels. */
export async function commitPlacement(id: string, index: number, duels: PlacementDuel[]): Promise<void> {
  const face = getFace(id);
  if (!face) return;
  const list = ranked().filter((f) => f.id !== id);
  face.elo = eloForPosition(list[index - 1]?.elo, list[index]?.elo);
  face.placed = true;
  const changed = [face];
  for (const d of duels) {
    const opp = getFace(d.opponentId);
    if (!opp || d.choice === "tie") continue;
    if (d.choice === "new") {
      face.wins++;
      opp.losses++;
    } else {
      face.losses++;
      opp.wins++;
    }
    changed.push(opp);
  }
  await db.saveFaces(changed);
  emit();
}

/** Records a refinement duel with the Elo update (K = 32). */
export async function recordDuel(aId: string, bId: string, result: "a" | "b" | "tie"): Promise<void> {
  const a = getFace(aId);
  const b = getFace(bId);
  if (!a || !b) return;
  const s = result === "a" ? 1 : result === "b" ? 0 : 0.5;
  [a.elo, b.elo] = eloUpdate(a.elo, b.elo, s);
  if (result === "a") {
    a.wins++;
    b.losses++;
  } else if (result === "b") {
    b.wins++;
    a.losses++;
  }
  await db.saveFaces([a, b]);
  emit();
}

export async function updateFace(id: string, patch: Partial<Pick<Face, "name" | "overrideSoftIssues">>) {
  const face = getFace(id);
  if (!face) return;
  Object.assign(face, patch);
  await db.saveFace(face);
  emit();
}

/** Takes a face out of the ranking so it can be placed again from scratch. */
export async function resetPlacement(id: string) {
  const face = getFace(id);
  if (!face) return;
  face.placed = false;
  face.elo = 1500;
  await db.saveFace(face);
  emit();
}

export async function removeFace(id: string) {
  state.faces = state.faces.filter((f) => f.id !== id);
  dropUrl(id);
  await db.deleteFace(id);
  emit();
}

export async function deleteEverything() {
  for (const id of urls.keys()) dropUrl(id);
  state.faces = [];
  state.settings = { ...DEFAULT_SETTINGS };
  await db.deleteAllData();
  emit();
}
