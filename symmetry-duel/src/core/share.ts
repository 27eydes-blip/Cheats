/**
 * Sharing without a server: a "duel pack" file carries a group's photos to friends, and
 * a "votes" file carries their duel answers back. Both are plain JSON. Files come from
 * other people, so everything is validated before use; images are re-encoded on import.
 *
 * Pure functions only (no DOM), so they are unit tested in Node.
 */
import { eloUpdate } from "./ranking";
import type { DuelRecord, DuelResult } from "./types";

export const PACK_TYPE = "symmetry-duel-pack";
export const VOTES_TYPE = "symmetry-duel-votes";
export const SHARE_VERSION = 1;

export const SHARE_LIMITS = {
  maxFaces: 200,
  maxNameLength: 40,
  /** Per image, as a data URL. A 640px JPEG is usually 40-150 KB. */
  maxImageChars: 3_000_000,
  maxDuels: 20_000,
  maxFileBytes: 120 * 1024 * 1024,
};

export interface PackFace {
  id: string;
  name: string;
  /** data:image/jpeg;base64,... */
  image: string;
}

export interface DuelPack {
  type: typeof PACK_TYPE;
  version: number;
  groupId: string;
  groupName: string;
  classMode: boolean;
  from: string;
  createdAt: number;
  faces: PackFace[];
}

export interface SharedDuel {
  id: string;
  a: string;
  b: string;
  result: DuelResult;
  at: number;
}

export interface VotesFile {
  type: typeof VOTES_TYPE;
  version: number;
  groupId: string;
  voterId: string;
  voterName: string;
  createdAt: number;
  duels: SharedDuel[];
}

export type ShareFile = { kind: "pack"; pack: DuelPack } | { kind: "votes"; votes: VotesFile };

export class ShareError extends Error {}

const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const IMAGE_RE = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+=*$/;

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function id(v: unknown, what: string): string {
  if (typeof v !== "string" || !ID_RE.test(v)) throw new ShareError(`The file has an invalid ${what}.`);
  return v;
}

/** Trims and shortens untrusted text, dropping control characters. */
export function cleanText(v: unknown, max = SHARE_LIMITS.maxNameLength): string {
  if (typeof v !== "string") return "";
  return v
    .replace(/[\u0000-\u001f\u007f‪-‮⁦-⁩]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

/** Reads a file's text as a duel pack or a votes file, or throws a ShareError with a friendly message. */
export function parseShareFile(text: string): ShareFile {
  if (text.length > SHARE_LIMITS.maxFileBytes) throw new ShareError("This file is too big.");
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new ShareError("This isn't a Symmetry Duel file.");
  }
  if (!isObj(data)) throw new ShareError("This isn't a Symmetry Duel file.");
  if (data.type === PACK_TYPE) return { kind: "pack", pack: parsePack(data) };
  if (data.type === VOTES_TYPE) return { kind: "votes", votes: parseVotes(data) };
  throw new ShareError("This isn't a Symmetry Duel file.");
}

function checkVersion(data: Record<string, unknown>) {
  if (typeof data.version !== "number" || data.version > SHARE_VERSION) {
    throw new ShareError("This file was made by a newer version of Symmetry Duel. Update the app and try again.");
  }
}

function parsePack(data: Record<string, unknown>): DuelPack {
  checkVersion(data);
  if (!Array.isArray(data.faces) || data.faces.length === 0) throw new ShareError("This duel pack has no photos.");
  if (data.faces.length > SHARE_LIMITS.maxFaces) throw new ShareError("This duel pack has too many photos.");
  const seen = new Set<string>();
  const faces: PackFace[] = data.faces.map((f, i) => {
    if (!isObj(f)) throw new ShareError("This duel pack is damaged.");
    const fid = id(f.id, "photo id");
    if (seen.has(fid)) throw new ShareError("This duel pack is damaged.");
    seen.add(fid);
    const image = f.image;
    if (typeof image !== "string" || image.length > SHARE_LIMITS.maxImageChars || !IMAGE_RE.test(image)) {
      throw new ShareError("A photo in this duel pack can't be read.");
    }
    return { id: fid, name: cleanText(f.name) || `Face ${i + 1}`, image };
  });
  return {
    type: PACK_TYPE,
    version: data.version as number,
    groupId: id(data.groupId, "group id"),
    groupName: cleanText(data.groupName) || "Shared group",
    classMode: data.classMode === true,
    from: cleanText(data.from),
    createdAt: typeof data.createdAt === "number" ? data.createdAt : 0,
    faces,
  };
}

function parseVotes(data: Record<string, unknown>): VotesFile {
  checkVersion(data);
  if (!Array.isArray(data.duels)) throw new ShareError("This votes file is damaged.");
  if (data.duels.length > SHARE_LIMITS.maxDuels) throw new ShareError("This votes file is too big.");
  const duels: SharedDuel[] = data.duels.map((d) => {
    if (!isObj(d) || (d.result !== "a" && d.result !== "b" && d.result !== "tie")) {
      throw new ShareError("This votes file is damaged.");
    }
    const a = id(d.a, "photo id");
    const b = id(d.b, "photo id");
    if (a === b) throw new ShareError("This votes file is damaged.");
    return { id: id(d.id, "vote id"), a, b, result: d.result, at: typeof d.at === "number" ? d.at : 0 };
  });
  return {
    type: VOTES_TYPE,
    version: data.version as number,
    groupId: id(data.groupId, "group id"),
    voterId: id(data.voterId, "voter id"),
    voterName: cleanText(data.voterName) || "A friend",
    createdAt: typeof data.createdAt === "number" ? data.createdAt : 0,
    duels,
  };
}

export function buildVotes(
  groupId: string,
  voterId: string,
  voterName: string,
  records: DuelRecord[],
  now = Date.now(),
): VotesFile {
  return {
    type: VOTES_TYPE,
    version: SHARE_VERSION,
    groupId,
    voterId,
    voterName: cleanText(voterName),
    createdAt: now,
    duels: records
      .filter((r) => r.groupId === groupId && r.voterId === null)
      .map(({ id: rid, a, b, result, at }) => ({ id: rid, a, b, result, at })),
  };
}

export interface Ratable {
  elo: number;
  wins: number;
  losses: number;
}

export interface MergeResult {
  /** Duels that were applied, in the order they were applied. */
  applied: SharedDuel[];
  /** Already merged before (same vote id), so not counted twice. */
  duplicates: number;
  /** Mention a photo that is not in this group (e.g. deleted since). */
  unknown: number;
}

/**
 * Applies a friend's votes to the ratings with the same Elo update (K = 32) used for
 * local duels, oldest first. Votes already merged (by id) are skipped, so importing the
 * same file twice, or a newer file that repeats older votes, never double-counts.
 * Mutates the entries of `faces`.
 */
export function mergeVotes(
  faces: Map<string, Ratable>,
  knownDuelIds: Set<string>,
  votes: VotesFile,
): MergeResult {
  const out: MergeResult = { applied: [], duplicates: 0, unknown: 0 };
  const ordered = votes.duels.slice().sort((x, y) => x.at - y.at);
  for (const d of ordered) {
    if (knownDuelIds.has(d.id)) {
      out.duplicates++;
      continue;
    }
    const a = faces.get(d.a);
    const b = faces.get(d.b);
    if (!a || !b) {
      out.unknown++;
      continue;
    }
    const s = d.result === "a" ? 1 : d.result === "b" ? 0 : 0.5;
    [a.elo, b.elo] = eloUpdate(a.elo, b.elo, s);
    if (d.result === "a") {
      a.wins++;
      b.losses++;
    } else if (d.result === "b") {
      b.wins++;
      a.losses++;
    }
    knownDuelIds.add(d.id);
    out.applied.push(d);
  }
  return out;
}

/** A file name made from a group name: "Biology 2B" -> "biology-2b". */
export function slug(name: string): string {
  return (
    name
      .toLowerCase()
      .normalize("NFKD")
      .replace(/\p{M}/gu, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40) || "group"
  );
}
