const IDB_NAME = "aaj-pending";
const IDB_STORE = "audio";

export interface PendingAudioRecord {
  /** Doubles as the server client_id, so retries can never duplicate an entry. */
  id: string;
  blob: Blob;
  durationMs: number;
  createdAt: number;
  entryDate: string;
  writtenAt?: string;
  /** Diary generation the recording belongs to; undefined = needs the user's confirmation. */
  generation?: number;
}

function idbOpen(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("IndexedDB unavailable"));
      return;
    }
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(IDB_STORE)) {
        req.result.createObjectStore(IDB_STORE, { keyPath: "id" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error("IndexedDB is blocked by another tab"));
  });
}

/** Run one transaction and always close its connection. Rejects on error or abort. */
async function withStore<T>(
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore) => IDBRequest<T>
): Promise<T> {
  const db = await idbOpen();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, mode);
      const req = run(tx.objectStore(IDB_STORE));
      tx.oncomplete = () => resolve(req.result);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error || new Error("IndexedDB transaction aborted"));
    });
  } finally {
    db.close();
  }
}

export async function idbPut(record: PendingAudioRecord): Promise<void> {
  await withStore("readwrite", (s) => s.put(record));
}

export async function idbAll(): Promise<PendingAudioRecord[]> {
  try {
    return (await withStore<PendingAudioRecord[]>("readonly", (s) => s.getAll())) || [];
  } catch {
    return [];
  }
}

export async function idbDelete(id: string): Promise<void> {
  await withStore("readwrite", (s) => s.delete(id));
}

/** Throws when recordings could not be wiped, so callers keep the pending-wipe barrier up. */
export async function idbClear(): Promise<void> {
  if (typeof indexedDB === "undefined") return; // nothing can have been stored
  await withStore("readwrite", (s) => s.clear());
}
