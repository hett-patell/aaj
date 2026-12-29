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
  let id = loadJSON<string>("aaj_device_id", "");
  if (!isValidDeviceId(id)) id = loadJSON<string>("bol_device_id", "");
  if (!isValidDeviceId(id)) id = generateUuid();
  memoryDeviceId = id;
  saveJSON("aaj_device_id", id);
  return id;
}

export function setDeviceId(next: string): void {
  const trimmed = next.trim();
  if (!isValidDeviceId(trimmed)) throw new Error("Invalid device id");
  legacyQueueOwner();
  if (!saveJSON("aaj_device_id", trimmed)) throw new Error("Could not save recovery code.");
  memoryDeviceId = trimmed;
}

export function getStoredLang(): UiLang {
  const saved = loadJSON<string>("aaj_lang", loadJSON<string>("bol_lang", "en"));
  return (UI_LANGS as string[]).includes(saved) ? (saved as UiLang) : "en";
}

export function getStoredTheme(): ThemePref {
  const t = loadJSON<string>("aaj_theme", "auto");
  return t === "light" || t === "dark" ? t : "auto";
}

export function getLocalEntries(): DiaryEntry[] {
  if (hasPendingLocalWipe()) return [];
  // v1 never recorded the diary owner. Even with a previous identity on disk
  // require the normal explicit restore/sync consent before uploading old text.
  const items=readDiaryValue<DiaryEntry[]>("aaj_local_entries",[],getDeviceId(),
    rows=>Array.isArray(rows) ? rows.map(e=>({...e, delete_generation:undefined})) : []);
  return Array.isArray(items) ? items : [];
}

export function saveLocalEntries(list: DiaryEntry[]): boolean {
  if (hasPendingLocalWipe()) return false;
  return saveJSON(diaryStorageKey("aaj_local_entries"), list);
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
