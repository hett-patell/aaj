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

export function getDeviceId(): string {
  if (memoryDeviceId) return memoryDeviceId;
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
  memoryDeviceId = trimmed;
  saveJSON("aaj_device_id", trimmed);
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
  return loadJSON<DiaryEntry[]>("aaj_local_entries", []);
}

export function saveLocalEntries(list: DiaryEntry[]): boolean {
  return saveJSON("aaj_local_entries", list);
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

export function setPendingLocalWipe(on: boolean): void {
  if (on) saveJSON(PENDING_WIPE_KEY, true);
  else {
    try {
      localStorage.removeItem(PENDING_WIPE_KEY);
    } catch {
      // ignore
    }
  }
}

export function hasPendingLocalWipe(): boolean {
  return Boolean(loadJSON<boolean>(PENDING_WIPE_KEY, false));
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
