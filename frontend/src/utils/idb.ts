import { getDeviceId, legacyQueueOwner } from "./storage";

const IDB_NAME = "aaj-pending";
const IDB_STORE = "audio";

export interface PendingAudioRecord {
  /** Doubles as the server client_id, so retries can never duplicate an entry. */
  id: string;
  owner: string; // captured before upload or any identity switch
  blob: Blob;
  durationMs: number;
  createdAt: number;
  entryDate: string;
  writtenAt?: string;
  /** Diary generation the recording belongs to; undefined = needs the user's confirmation. */
  generation?: number;
  /** Nonretryable provider/validation refusal; keep local audio until explicit discard/download. */
  blocked?: boolean;
}

function idbOpen(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("IndexedDB unavailable"));
      return;
    }
    const previousOwner=legacyQueueOwner();
    const req = indexedDB.open(IDB_NAME, 2);
    let blocked=false;
    req.onupgradeneeded = () => {
      const s=req.result.objectStoreNames.contains(IDB_STORE) ? req.transaction!.objectStore(IDB_STORE) : req.result.createObjectStore(IDB_STORE,{keyPath:"id"});
      if(!s.indexNames.contains("owner")) s.createIndex("owner","owner");
      if(previousOwner) {
        const cursor=s.openCursor();
        cursor.onsuccess=()=>{ const c=cursor.result; if(c){ if(!c.value.owner)c.update({...c.value,owner:previousOwner,generation:undefined});c.continue(); } };
      }
    };
    req.onsuccess = () => {
      if(blocked){req.result.close();return;}
      req.result.onversionchange=()=>req.result.close();
      resolve(req.result);
    };
    req.onerror = () => reject(req.error);
    req.onblocked = () => { blocked=true; reject(new Error("IndexedDB is blocked by another tab")); };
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

export async function idbAll(owner = getDeviceId()): Promise<PendingAudioRecord[]> {
  try {
    return (await withStore<PendingAudioRecord[]>("readonly", (s) => s.index("owner").getAll(owner))) || [];
  } catch {
    return [];
  }
}

export async function idbDelete(id: string, owner: string): Promise<void> {
  await withStore("readwrite", s=>{
    const req=s.get(id);
    req.onsuccess=()=>{if(req.result?.owner===owner)s.delete(id)};
    return req;
  });
}
/** Clear only the requested diary. Unowned legacy rows remain untouched. */
export async function idbClear(owner:string): Promise<void> {
  if(typeof indexedDB==="undefined")return;
  await withStore("readwrite", s=>{
    const req=s.index("owner").openKeyCursor(IDBKeyRange.only(owner));
    req.onsuccess=()=>{const c=req.result;if(c){s.delete(c.primaryKey);c.continue();}};
    return req;
  });
}
