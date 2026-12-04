/** App state: groups, faces, votes and settings in memory, mirrored to IndexedDB on every change. */
import * as db from "./db";
import { downscale, loadImage } from "./image";
import { eloForPosition, eloUpdate, sortByRating, voteScore } from "./ranking";
import {
  buildVotes,
  type DuelPack,
  mergeVotes,
  PACK_TYPE,
  SHARE_VERSION,
  ShareError,
  type VotesFile,
} from "./share";
import { ANALYSIS_VERSION } from "./symmetry";
import { DEFAULT_SETTINGS, type DuelRecord, type DuelResult, type Face, type Group, type Settings } from "./types";

type Listener = () => void;

const state = {
  faces: [] as Face[],
  groups: [] as Group[],
  duels: [] as DuelRecord[],
  settings: { ...DEFAULT_SETTINGS } as Settings,
  analyzing: new Set<string>(),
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

function newId(): string {
  return crypto.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

function makeGroup(name: string, classMode = false): Group {
  return { id: newId(), name, classMode, role: "host", createdAt: Date.now() };
}

export async function init(): Promise<void> {
  const [faces, settings, groups, duels] = await Promise.all([
    db.loadFaces(),
    db.loadSettings(),
    db.loadGroups(),
    db.loadDuels(),
  ]);
  const { groupName, classMode, ...rest } = settings;
  state.faces = faces;
  state.groups = groups;
  state.duels = duels;
  state.settings = rest;

  // Version 1 had a single ranking: move it into a group of its own.
  if (!state.groups.length) {
    const g = makeGroup(groupName || "My group", !!classMode);
    state.groups.push(g);
    await db.saveGroup(g);
  }
  const orphans = state.faces.filter((f) => !f.groupId || !state.groups.some((g) => g.id === f.groupId));
  if (orphans.length) {
    for (const f of orphans) f.groupId = state.groups[0].id;
    await db.saveFaces(orphans);
  }
  if (!state.settings.deviceId) state.settings.deviceId = newId();
  if (!state.groups.some((g) => g.id === state.settings.activeGroupId)) {
    state.settings.activeGroupId = state.groups[0].id;
  }
  await db.saveSettings(state.settings);
  emit();
  // Re-run measurement for faces analysed by an older version of the math (or never).
  for (const f of faces) {
    if (!f.analysis || f.analysis.version !== ANALYSIS_VERSION) void analyze(f.id);
  }
}

export const settings = () => state.settings;
export const groups = () => state.groups.slice().sort((a, b) => a.createdAt - b.createdAt);
export const activeGroup = (): Group =>
  state.groups.find((g) => g.id === state.settings.activeGroupId) ?? state.groups[0];
/** Faces in the active group. */
export const allFaces = () => state.faces.filter((f) => f.groupId === activeGroup()?.id);
export const totalFaces = () => state.faces.length;
export const facesIn = (groupId: string) => state.faces.filter((f) => f.groupId === groupId);
export const getFace = (id: string) => state.faces.find((f) => f.id === id);
export const isAnalyzing = (id: string) => state.analyzing.has(id);

/** Placed faces of the active group, best first. */
export function ranked(): Face[] {
  return sortByRating(allFaces().filter((f) => f.placed));
}

/** Faces of the active group still waiting for placement, oldest first. */
export function unplaced(): Face[] {
  return allFaces()
    .filter((f) => !f.placed)
    .sort((a, b) => a.createdAt - b.createdAt);
}

export function voteScores(): Map<string, number> {
  const list = ranked();
  const elos = list.map((f) => f.elo);
  return new Map(list.map((f) => [f.id, voteScore(f.elo, elos)]));
}

/** Votes made on this device in the active group. */
export function myVoteCount(groupId = activeGroup().id): number {
  return state.duels.filter((d) => d.groupId === groupId && d.voterId === null).length;
}

/** Friends whose votes were merged into the active group, with how many votes each. */
export function voters(groupId = activeGroup().id): { id: string; name: string; votes: number }[] {
  const by = new Map<string, { id: string; name: string; votes: number }>();
  for (const d of state.duels) {
    if (d.groupId !== groupId || d.voterId === null) continue;
    const v = by.get(d.voterId) ?? { id: d.voterId, name: d.voterName || "A friend", votes: 0 };
    v.votes++;
    v.name = d.voterName || v.name;
    by.set(d.voterId, v);
  }
  return [...by.values()].sort((a, b) => b.votes - a.votes);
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

// ---------------------------------------------------------------------------
// Groups
// ---------------------------------------------------------------------------

export async function updateGroup(patch: Partial<Pick<Group, "name" | "classMode">>) {
  const g = activeGroup();
  Object.assign(g, patch);
  await db.saveGroup(g);
  emit();
}

export async function createGroup(name: string): Promise<Group> {
  const g = makeGroup(name.trim() || `Group ${state.groups.length + 1}`);
  state.groups.push(g);
  await db.saveGroup(g);
  await updateSettings({ activeGroupId: g.id });
  return g;
}

export async function switchGroup(id: string) {
  if (state.groups.some((g) => g.id === id)) await updateSettings({ activeGroupId: id });
}

/** Deletes a group with all its photos and votes. Keeps at least one (empty) group. */
export async function deleteGroup(id: string) {
  const faceIds = facesIn(id).map((f) => f.id);
  const duelIds = state.duels.filter((d) => d.groupId === id).map((d) => d.id);
  await db.deleteGroup(id, faceIds, duelIds);
  for (const f of faceIds) dropUrl(f);
  state.faces = state.faces.filter((f) => f.groupId !== id);
  state.duels = state.duels.filter((d) => d.groupId !== id);
  state.groups = state.groups.filter((g) => g.id !== id);
  if (!state.groups.length) {
    const g = makeGroup("My group");
    state.groups.push(g);
    await db.saveGroup(g);
  }
  if (state.settings.activeGroupId === id) state.settings.activeGroupId = groups()[0].id;
  await db.saveSettings(state.settings);
  emit();
}

// ---------------------------------------------------------------------------
// Photos and measurement
// ---------------------------------------------------------------------------

/** Downscales and stores photos in the active group, then measures them in the background. */
export async function addPhotos(
  files: { file: Blob; name: string }[],
  onProgress?: (done: number, total: number) => void,
): Promise<Face[]> {
  const group = activeGroup();
  if (group.role !== "host") return [];
  const added: Face[] = [];
  let i = 0;
  for (const { file, name } of files) {
    try {
      const face = await makeFace(file, name.trim() || `Face ${allFaces().length + 1}`, group.id, newId(), i);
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

async function makeFace(file: Blob, name: string, groupId: string, id: string, order: number): Promise<Face> {
  const small = await downscale(file);
  return {
    id,
    groupId,
    name,
    blob: small.blob,
    width: small.width,
    height: small.height,
    createdAt: Date.now() + order,
    elo: 1500,
    wins: 0,
    losses: 0,
    placed: false,
    analysis: null,
    overrideSoftIssues: false,
  };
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

// ---------------------------------------------------------------------------
// Ranking
// ---------------------------------------------------------------------------

function logDuel(groupId: string, a: string, b: string, result: DuelResult): DuelRecord {
  const r: DuelRecord = { id: newId(), groupId, a, b, result, at: Date.now(), voterId: null };
  state.duels.push(r);
  return r;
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
  const records: DuelRecord[] = [];
  for (const d of duels) {
    const opp = getFace(d.opponentId);
    if (!opp) continue;
    records.push(logDuel(face.groupId, face.id, opp.id, d.choice === "new" ? "a" : d.choice === "existing" ? "b" : "tie"));
    if (d.choice === "tie") continue;
    if (d.choice === "new") {
      face.wins++;
      opp.losses++;
    } else {
      face.losses++;
      opp.wins++;
    }
    changed.push(opp);
  }
  await Promise.all([db.saveFaces(changed), db.saveDuels(records)]);
  emit();
}

/** Records a refinement duel with the Elo update (K = 32). */
export async function recordDuel(aId: string, bId: string, result: DuelResult): Promise<void> {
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
  const r = logDuel(a.groupId, a.id, b.id, result);
  await Promise.all([db.saveFaces([a, b]), db.saveDuels([r])]);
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
  for (const id of [...urls.keys()]) dropUrl(id);
  state.faces = [];
  state.groups = [];
  state.duels = [];
  state.settings = { ...DEFAULT_SETTINGS };
  await db.deleteAllData();
  await init();
}

// ---------------------------------------------------------------------------
// Sharing with friends (files, no server)
// ---------------------------------------------------------------------------

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}

function dataUrlToBlob(url: string): Blob {
  const [head, b64] = url.split(",", 2);
  const type = head.slice(5, head.indexOf(";"));
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type });
}

/** The active group's photos and names as a duel pack for friends. */
export async function exportPack(fromName: string): Promise<DuelPack> {
  const g = activeGroup();
  const faces = await Promise.all(
    allFaces()
      .sort((a, b) => a.createdAt - b.createdAt)
      .map(async (f) => ({ id: f.id, name: f.name, image: await blobToDataUrl(f.blob) })),
  );
  return {
    type: PACK_TYPE,
    version: SHARE_VERSION,
    groupId: g.id,
    groupName: g.name,
    classMode: g.classMode,
    from: fromName.trim(),
    createdAt: Date.now(),
    faces,
  };
}

/** Opens a friend's duel pack as a guest group (or adds new photos to it if already open). */
export async function importPack(
  pack: DuelPack,
  onProgress?: (done: number, total: number) => void,
): Promise<{ group: Group; added: number }> {
  let group = state.groups.find((g) => g.id === pack.groupId);
  if (group?.role === "host") throw new ShareError("This is your own group's duel pack. Send it to your friends instead.");
  if (!group) {
    group = {
      id: pack.groupId,
      name: pack.groupName,
      classMode: pack.classMode,
      role: "guest",
      createdAt: Date.now(),
      hostName: pack.from || undefined,
    };
    state.groups.push(group);
    await db.saveGroup(group);
  }
  const added: Face[] = [];
  let i = 0;
  for (const pf of pack.faces) {
    // Skip photos already here (re-opened pack), or an id clash with another group.
    if (!getFace(pf.id)) {
      try {
        // Re-encode: never store an image exactly as it came from a file.
        const face = await makeFace(dataUrlToBlob(pf.image), pf.name, group.id, pf.id, i);
        await db.saveFace(face);
        state.faces.push(face);
        added.push(face);
      } catch (err) {
        console.warn("Could not read a photo from the pack", err);
      }
    }
    onProgress?.(++i, pack.faces.length);
  }
  await updateSettings({ activeGroupId: group.id });
  for (const f of added) void analyze(f.id);
  return { group, added: added.length };
}

/** Your votes in the active (guest) group, to send back to the organizer. */
export function exportVotes(): VotesFile {
  const g = activeGroup();
  return buildVotes(g.id, state.settings.deviceId, state.settings.myName, state.duels);
}

/** Merges a friend's votes into your own group. */
export async function importVotes(votes: VotesFile) {
  const group = state.groups.find((g) => g.id === votes.groupId);
  if (!group) throw new ShareError("These votes are for a group that isn't on this phone.");
  if (group.role !== "host") throw new ShareError("These votes belong to the person who sent you this group.");
  if (votes.voterId === state.settings.deviceId) throw new ShareError("These are your own votes.");
  const faces = new Map(facesIn(group.id).map((f) => [f.id, f]));
  const known = new Set(state.duels.map((d) => d.id));
  const res = mergeVotes(faces, known, votes);
  const touched = new Set<string>();
  const records: DuelRecord[] = res.applied.map((d) => {
    touched.add(d.a);
    touched.add(d.b);
    return { ...d, groupId: group.id, voterId: votes.voterId, voterName: votes.voterName };
  });
  state.duels.push(...records);
  await Promise.all([
    db.saveFaces([...touched].map((id) => faces.get(id)).filter((f): f is Face => !!f)),
    db.saveDuels(records),
  ]);
  if (state.settings.activeGroupId !== group.id) await updateSettings({ activeGroupId: group.id });
  else emit();
  return { ...res, voterName: votes.voterName, group };
}
