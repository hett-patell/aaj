import type { DiaryEntry, ThemePref } from "../types/aaj";
import type { UiLang } from "../data/i18n";
import { UI_LANGS } from "../data/i18n";

export const PENDING_WIPE_KEY = "aaj_pending_local_wipe";

export function loadJSON<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

/** Returns false when the browser refused to store it (quota, private mode). */
export function saveJSON(key: string, value: unknown): boolean {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export function generateUuid(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  const bytes = new Uint8Array(16);
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    crypto.getRandomValues(bytes);
  } else {
    throw new Error("Secure random generation is not available in this browser.");
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export const DEVICE_ID_RE = /^[A-Za-z0-9._:-]{32,128}$/;
const RESERVED_DEVICE_IDS = new Set(["sample", "__caps__"]);

export function isValidDeviceId(id: unknown): id is string {
  return typeof id === "string" && DEVICE_ID_RE.test(id) && !RESERVED_DEVICE_IDS.has(id);
}

let memoryDeviceId = "";
const identityListeners = new Set<() => void>();

function storedDeviceId(): string | null {
  const current = loadJSON<string>("aaj_device_id", "");
  if (isValidDeviceId(current)) return current;
  const legacy = loadJSON<string>("bol_device_id", "");
  return isValidDeviceId(legacy) ? legacy : null;
}

/** A stable, readable recovery code, not merely a UUID in this page's memory. */
export function isDeviceIdPersisted(): boolean {
  return Boolean(memoryDeviceId && storedDeviceId() === memoryDeviceId);
}

export function subscribeDeviceIdentity(fn: () => void): () => void {
  identityListeners.add(fn);
  window.addEventListener("storage", fn);
  window.addEventListener("focus", fn);
  return () => {
    identityListeners.delete(fn);
    window.removeEventListener("storage", fn);
    window.removeEventListener("focus", fn);
  };
}

/** Retry the current code if storage has recovered, never overwrite another tab's code. */
export function ensureDeviceIdPersisted(owner = getDeviceId()): boolean {
  let ready = false;
  if (owner === memoryDeviceId) {
    const persisted = storedDeviceId();
    ready = persisted === owner ||
      (!persisted && saveJSON("aaj_device_id", owner) && storedDeviceId() === owner);
  }
  identityListeners.forEach(fn => fn());
  return ready;
}
// An unowned legacy queue must never be claimed by a newly generated/restored diary.
export function legacyQueueOwner(): string | null {
  const key = "aaj_legacy_queue_owner_v2";
  try {
    const bound = localStorage.getItem(key);
    if (bound !== null) return isValidDeviceId(bound) ? bound : null;
    const id = [loadJSON<string>("aaj_device_id",""),loadJSON<string>("bol_device_id","")].find(isValidDeviceId);
    localStorage.setItem(key, id ?? "unassigned");
    return id ?? null;
  } catch { return null; }
}
export function diaryStorageKey(key: string, owner = getDeviceId()) { return key + ":" + owner; }
function readDiaryValue<T>(key: string, fallback: T, owner=getDeviceId(), migrate?: (value:T)=>T): T {
  const scoped=diaryStorageKey(key,owner);
  try {
    let raw=localStorage.getItem(scoped);
    if (raw!==null) return JSON.parse(raw) as T;
    if (legacyQueueOwner()!==owner) return fallback;
    raw=localStorage.getItem(key);
    if (raw===null) return fallback;
    const old=JSON.parse(raw) as T;
    const value=migrate ? migrate(old) : old;
    if (saveJSON(scoped,value)) { try { localStorage.removeItem(key); } catch { /* scoped value wins */ } }
    return value;
  } catch { return fallback; }
}
export function setSamplesCleared(value:boolean) { return saveJSON(diaryStorageKey("aaj_sample_cleared"),value); }
export function samplesCleared() { return readDiaryValue<boolean>("aaj_sample_cleared",false)===true; }

export function getDeviceId(): string {
  if (memoryDeviceId) return memoryDeviceId;
  legacyQueueOwner();
  const id = storedDeviceId() ?? generateUuid();
  memoryDeviceId = id;
  ensureDeviceIdPersisted(id);
  return id;
}

export function setDeviceId(next: string): void {
  const trimmed = next.trim();
  if (!isValidDeviceId(trimmed)) throw new Error("Invalid device id");
  legacyQueueOwner();
  if (storedDeviceId() !== trimmed &&
      (!saveJSON("aaj_device_id", trimmed) || storedDeviceId() !== trimmed)) {
    throw new Error("Could not save recovery code.");
  }
  memoryDeviceId = trimmed;
  identityListeners.forEach(fn => fn());
}

export function getStoredLang(): UiLang {
  const saved = loadJSON<string>("aaj_lang", loadJSON<string>("bol_lang", "en"));
  return (UI_LANGS as string[]).includes(saved) ? (saved as UiLang) : "en";
}

export function getStoredTheme(): ThemePref {
  const t = loadJSON<string>("aaj_theme", "auto");
  return t === "light" || t === "dark" ? t : "auto";
}

// One key per deleted client ID: ordinary queue writes (including another tab)
// and simultaneous deletion of a different note cannot erase deletion intent.
// Only IDs and pending/confirmed flags are persisted, never a deleted transcript.
const deletionPrefix=(owner:string)=>"aaj_deleted_client:"+encodeURIComponent(owner)+":";
const deletionKey=(owner:string,id:string)=>deletionPrefix(owner)+encodeURIComponent(id);
function deletionRecords(owner:string):{id:string;pending:boolean}[] {
  const prefix=deletionPrefix(owner);
  const records:{id:string;pending:boolean}[]=[];
  try {
    for(let i=0;i<localStorage.length;i++){
      const key=localStorage.key(i);
      if(key?.startsWith(prefix)){
        const state=localStorage.getItem(key);
        if(state!==null) records.push({id:decodeURIComponent(key.slice(prefix.length)),pending:state!=="confirmed"});
      }
    }
  }catch{/* Inaccessible storage cannot create or acknowledge a deletion. */}
  return records;
}
function markDeleted(owner:string,id:string):boolean {
  try{
    const key=deletionKey(owner,id);
    if(localStorage.getItem(key)===null)localStorage.setItem(key,"pending");
    return localStorage.getItem(key)!==null;
  }catch{return false;}
}
function rawLocalEntries(owner:string):DiaryEntry[]{
  // v1 never recorded the diary owner. Even with a previous identity on disk
  // require the normal explicit restore/sync consent before uploading old text.
  const items=readDiaryValue<DiaryEntry[]>("aaj_local_entries",[],owner,
    rows=>Array.isArray(rows) ? rows.map(e=>({...e, delete_generation:undefined})) : []);
  return Array.isArray(items)?items:[];
}
export function getDeletedClientIds(owner=getDeviceId()): string[] {
  return deletionRecords(owner).map(d=>d.id);
}
export function getPendingDeletionIds(owner=getDeviceId()): string[] {
  return deletionRecords(owner).filter(d=>d.pending).map(d=>d.id);
}
export function getLocalEntries(owner=getDeviceId()): DiaryEntry[] {
  if (hasPendingLocalWipe(owner)) return [];
  const hidden=new Set(getDeletedClientIds(owner));
  return rawLocalEntries(owner).filter(e=>!e.client_id || !hidden.has(e.client_id));
}
export function saveLocalEntries(list: DiaryEntry[], owner=getDeviceId()): boolean {
  if(hasPendingLocalWipe(owner))return false;
  const hidden=new Set(getDeletedClientIds(owner));
  return saveJSON(diaryStorageKey("aaj_local_entries",owner),list.filter(e=>!e.client_id || !hidden.has(e.client_id)));
}

/** Keep confirmed ID markers too: a delayed acknowledgement or another tab's
 * stale queue write must never reveal them. Remove markers on full local wipe. */
export function confirmClientDeletion(id:string, owner=getDeviceId()): boolean {
  if(hasPendingLocalWipe(owner) || !saveLocalEntries(getLocalEntries(owner),owner))return false;
  try{
    const key=deletionKey(owner,id);
    if(localStorage.getItem(key)!==null)localStorage.setItem(key,"confirmed");
    return true;
  }catch{return false;}
}
export function deleteQueuedEntry(entry:DiaryEntry, owner=getDeviceId()): boolean {
  const rows=rawLocalEntries(owner);
  // An older modal may lack the ID that the sync assigned to this actual row.
  const ids=new Set([entry.client_id,...rows.filter(e=>e.id===entry.id).map(e=>e.client_id)].filter((c):c is string=>Boolean(c)));
  if(hasPendingLocalWipe(owner))return false;
  for(const id of ids) if(!markDeleted(owner,id))return false;
  const cleaned=saveLocalEntries(rows.filter(e=>e.id!==entry.id),owner);
  // The durable tombstone is sufficient to hide and prevent replay even if
  // cleanup is interrupted. Confirmation will retry physically purging the row.
  return cleaned || ids.size>0;
}

export function replaceQueuedEntry(id:string, next:Partial<DiaryEntry>, owner=getDeviceId()): boolean {
  const rows=getLocalEntries(owner);
  const previous=rows.find(e=>e.id===id);
  if(!previous)return false;
  // Persist new text before tombstoning the old key. If either storage write
  // fails, do not claim the edit succeeded or lose the old queued row.
  if(!saveLocalEntries(rows.map(e=>e.id===id?{...e,...next}:e),owner))return false;
  if(previous.client_id && !markDeleted(owner,previous.client_id)){
    saveLocalEntries(rows,owner);return false;
  }
  return true;
}

const GENERATION_KEY = "aaj_delete_generation";

/**
 * Last delete-generation the server told us for THIS diary. Offline entries are
 * stamped with it, so anything written before a Delete All is refused on sync.
 */
export function getKnownGeneration(): number | undefined {
  const saved = loadJSON<{ device?: string; generation?: number } | null>(GENERATION_KEY, null);
  if (!saved || saved.device !== getDeviceId()) return undefined;
  return Number.isSafeInteger(saved.generation) ? saved.generation : undefined;
}

export function rememberGeneration(generation: number | undefined): void {
  if (!Number.isSafeInteger(generation)) return;
  saveJSON(GENERATION_KEY, { device: getDeviceId(), generation });
}

const inMemoryWipes=new Set<string>();
export function setPendingLocalWipe(on:boolean,owner=getDeviceId()): boolean {
  if(on) inMemoryWipes.add(owner);
  const ok=saveJSON(diaryStorageKey(PENDING_WIPE_KEY,owner),on);
  if(!on && ok) inMemoryWipes.delete(owner);
  return ok;
}
export function hasPendingLocalWipe(owner=getDeviceId()): boolean {
  return inMemoryWipes.has(owner) || readDiaryValue<boolean>(PENDING_WIPE_KEY,false,owner)===true;
}
/** Synchronous pre-dispatch test: no await may separate this check from the request. */
export function canSendRecording(owner: string, epoch: number, currentEpoch: number): boolean {
  return owner === getDeviceId() && epoch === currentEpoch && !hasPendingLocalWipe(owner);
}
export function clearLocalEntries(owner:string): boolean {
  try {
    localStorage.removeItem(diaryStorageKey("aaj_local_entries",owner));
    if(legacyQueueOwner()===owner) localStorage.removeItem("aaj_local_entries");
    for(const id of getDeletedClientIds(owner))localStorage.removeItem(deletionKey(owner,id));
    return true;
  } catch { return false; }
}

export const VOICES = ["priya", "ishita", "ritu", "kavya", "ratan", "shubh"] as const;

export function getChosenVoice(): string {
  const v = loadJSON<string>("aaj_voice", "priya");
  return (VOICES as readonly string[]).includes(v) ? v : "priya";
}

export function setChosenVoice(voice: string): void {
  saveJSON("aaj_voice", voice);
}

const USER_SARVAM_STORAGE = "aaj_sarvam_api_key";

export function getSarvamApiKey(): string {
  try {
    return (localStorage.getItem(USER_SARVAM_STORAGE) || "").trim();
  } catch {
    return "";
  }
}

export function setSarvamApiKey(key: string): void {
  const cleaned = key.trim();
  try {
    if (cleaned) localStorage.setItem(USER_SARVAM_STORAGE, cleaned);
    else localStorage.removeItem(USER_SARVAM_STORAGE);
  } catch {
    // ignore storage quota errors
  }
}

export function clearSarvamApiKey(): void {
  try {
    localStorage.removeItem(USER_SARVAM_STORAGE);
  } catch {
    // ignore
  }
}
