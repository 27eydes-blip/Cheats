/** IndexedDB persistence: faces (with their image blobs) and settings. Nothing leaves the device. */
import { type DBSchema, type IDBPDatabase, openDB } from "idb";
import { DEFAULT_SETTINGS, type Face, type Settings } from "./types";

interface SymmetryDB extends DBSchema {
  faces: { key: string; value: Face };
  meta: { key: string; value: unknown };
}

const DB_NAME = "symmetry-duel";
let dbp: Promise<IDBPDatabase<SymmetryDB>> | null = null;

function db() {
  dbp ??= openDB<SymmetryDB>(DB_NAME, 1, {
    upgrade(d) {
      d.createObjectStore("faces", { keyPath: "id" });
      d.createObjectStore("meta");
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

export async function loadSettings(): Promise<Settings> {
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
