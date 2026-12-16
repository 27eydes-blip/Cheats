/** IndexedDB persistence for saved worlds. Metadata and blobs live in separate stores. */

export interface SaveMeta {
  id: string;
  name: string;
  seed: string;
  size: number;
  tick: number;
  created: number;
  updated: number;
  /** Small PNG data URL of the map. */
  thumb: string;
  /** Compressed byte size. */
  bytes: number;
  autosave?: boolean;
}

const DB_NAME = "aeonfall";
const DB_VERSION = 1;
export const AUTOSAVE_ID = "autosave";

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains("meta")) db.createObjectStore("meta", { keyPath: "id" });
        if (!db.objectStoreNames.contains("blobs")) db.createObjectStore("blobs");
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => {
        dbPromise = null;
        reject(req.error ?? new Error("IndexedDB unavailable"));
      };
    });
  }
  return dbPromise;
}

function done(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error("Transaction aborted (storage full?)"));
  });
}

export async function listSaves(): Promise<SaveMeta[]> {
  const db = await openDb();
  const tx = db.transaction("meta", "readonly");
  const req = tx.objectStore("meta").getAll();
  await done(tx);
  return (req.result as SaveMeta[]).sort((a, b) => Number(!!b.autosave) - Number(!!a.autosave) || b.updated - a.updated);
}

export async function putSave(meta: SaveMeta, data: Uint8Array): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(["meta", "blobs"], "readwrite");
  tx.objectStore("meta").put(meta);
  tx.objectStore("blobs").put(data, meta.id);
  await done(tx);
}

export async function loadSaveData(id: string): Promise<Uint8Array> {
  const db = await openDb();
  const tx = db.transaction("blobs", "readonly");
  const req = tx.objectStore("blobs").get(id);
  await done(tx);
  if (!req.result) throw new Error("Save data missing");
  return req.result as Uint8Array;
}

export async function deleteSave(id: string): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(["meta", "blobs"], "readwrite");
  tx.objectStore("meta").delete(id);
  tx.objectStore("blobs").delete(id);
  await done(tx);
}

export function newSaveId(): string {
  return `w${Date.now().toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`;
}
