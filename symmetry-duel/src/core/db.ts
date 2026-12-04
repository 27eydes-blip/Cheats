/** IndexedDB persistence: faces (with their image blobs), groups, the vote log and settings. Nothing leaves the device. */
import { type DBSchema, type IDBPDatabase, openDB } from "idb";
import { DEFAULT_SETTINGS, type DuelRecord, type Face, type Group, type Settings } from "./types";

interface SymmetryDB extends DBSchema {
  faces: { key: string; value: Face };
  meta: { key: string; value: unknown };
  groups: { key: string; value: Group };
  duels: { key: string; value: DuelRecord };
}

const DB_NAME = "symmetry-duel";
let dbp: Promise<IDBPDatabase<SymmetryDB>> | null = null;

function db() {
  dbp ??= openDB<SymmetryDB>(DB_NAME, 2, {
    upgrade(d, oldVersion) {
      if (oldVersion < 1) {
        d.createObjectStore("faces", { keyPath: "id" });
        d.createObjectStore("meta");
      }
      if (oldVersion < 2) {
        d.createObjectStore("groups", { keyPath: "id" });
        d.createObjectStore("duels", { keyPath: "id" });
      }
    },
  });
  return dbp;
}

export async function loadFaces(): Promise<Face[]> {
  return (await db()).getAll("faces");
}

export async function saveFace(face: Face): Promise<void> {
  await (await db()).put("faces", face);
}

export async function saveFaces(faces: Face[]): Promise<void> {
  const tx = (await db()).transaction("faces", "readwrite");
  await Promise.all([...faces.map((f) => tx.store.put(f)), tx.done]);
}

export async function deleteFace(id: string): Promise<void> {
  await (await db()).delete("faces", id);
}

export async function loadGroups(): Promise<Group[]> {
  return (await db()).getAll("groups");
}

export async function saveGroup(g: Group): Promise<void> {
  await (await db()).put("groups", g);
}

export async function loadDuels(): Promise<DuelRecord[]> {
  return (await db()).getAll("duels");
}

export async function saveDuels(records: DuelRecord[]): Promise<void> {
  if (!records.length) return;
  const tx = (await db()).transaction("duels", "readwrite");
  await Promise.all([...records.map((r) => tx.store.put(r)), tx.done]);
}

/** Deletes a group with its faces and votes in one transaction. */
export async function deleteGroup(id: string, faceIds: string[], duelIds: string[]): Promise<void> {
  const tx = (await db()).transaction(["groups", "faces", "duels"], "readwrite");
  await Promise.all([
    tx.objectStore("groups").delete(id),
    ...faceIds.map((f) => tx.objectStore("faces").delete(f)),
    ...duelIds.map((d) => tx.objectStore("duels").delete(d)),
    tx.done,
  ]);
}

/** Settings, including legacy fields from version 1 (groupName, classMode) for migration. */
export async function loadSettings(): Promise<Settings & { groupName?: string; classMode?: boolean }> {
  const s = (await (await db()).get("meta", "settings")) as Partial<Settings> | undefined;
  return { ...DEFAULT_SETTINGS, ...s };
}

export async function saveSettings(s: Settings): Promise<void> {
  await (await db()).put("meta", s, "settings");
}

/** Deletes the whole database. */
export async function deleteAllData(): Promise<void> {
  if (dbp) {
    (await dbp).close();
    dbp = null;
  }
  await new Promise<void>((resolve, reject) => {
    const req = indexedDB.deleteDatabase(DB_NAME);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
    req.onblocked = () => resolve();
  });
}
