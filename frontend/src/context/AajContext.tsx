import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { DiaryEntry, HealthResponse, ScreenName, ThemePref } from "../types/aaj";
import type { UiLang } from "../data/i18n";
import { translate } from "../data/i18n";
import type { PromptItem } from "../data/prompts";
import { PROMPTS_EXTRA } from "../data/prompts";
import { embeddedSamples } from "../data/samples";
import { aajApi } from "../api/client";
import {
  clearSarvamApiKey,
  getLocalEntries,
  getSarvamApiKey,
  getStoredLang,
  getStoredTheme,
  hasPendingLocalWipe,
  loadJSON,
  saveJSON,
  saveLocalEntries,
  setDeviceId,
  setPendingLocalWipe,
  setSarvamApiKey,
} from "../utils/storage";
import { idbAll, idbClear, idbDelete, idbPut, type PendingAudioRecord } from "../utils/idb";
import { audioFilename } from "../utils/audio";
import { diaryDate, greetingKey } from "../utils/dates";
import { clearPrintArea } from "../utils/print";

export interface ToastItem {
  id: number;
  message: string;
}

interface AajContextValue {
  lang: UiLang;
  setLang: (next: UiLang) => void;
  t: (key: string, vars?: Record<string, string | number>) => string;
  themePref: ThemePref;
  resolvedTheme: "light" | "dark";
  cycleTheme: () => void;
  route: ScreenName;
  personName: string;
  navigate: (screen: ScreenName, person?: string) => void;
  entries: DiaryEntry[];
  setEntries: React.Dispatch<React.SetStateAction<DiaryEntry[]>>;
  loadingEntries: boolean;
  offline: boolean;
  health: HealthResponse | null;
  hasSarvamKey: boolean;
  saveSarvamKey: (key: string) => Promise<void>;
  removeSarvamKey: () => Promise<void>;
  prompts: PromptItem[];
  promptIdx: number;
  nextPrompt: () => void;
  hasOnlySamples: boolean;
  hasSamples: boolean;
  selectedEntryId: string | null;
  openEntryModal: (id: string) => void;
  closeEntryModal: () => void;
  privacyOpen: boolean;
  openPrivacyModal: () => void;
  closePrivacyModal: (accepted: boolean) => void;
  ensurePrivacy: (onReady?: () => void) => boolean;
  toasts: ToastItem[];
  showToast: (msg: string) => void;
  pendingAudioCount: number;
  retryPendingAudio: () => Promise<void>;
  queuePendingAudio: (blob: Blob, durationMs: number) => Promise<void>;
  refreshAll: (announce?: boolean) => Promise<void>;
  refreshEntries: () => Promise<void>;
  deleteAllLocalAndRemote: () => Promise<void>;
  restoreDeviceId: (nextId: string) => Promise<void>;
  clearSamples: () => Promise<void>;
  saveLocalOfflineEntry: (transcript: string, extra?: Partial<DiaryEntry>) => DiaryEntry;
  recordingSignal: number;
  triggerGlobalMic: () => void;
}

const AajContext = createContext<AajContextValue | null>(null);

function isFlagSet(key: string): boolean {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return false;
    const trimmed = raw.trim().toLowerCase();
    return trimmed === "true" || trimmed === "1" || JSON.parse(raw) === true;
  } catch {
    return false;
  }
}

function isSampleClearedLocal(): boolean {
  return isFlagSet("aaj_sample_cleared");
}

function isPrivacyAccepted(): boolean {
  return isFlagSet("aaj_privacy_accepted") || isFlagSet("aaj_privacy_ok");
}

function parseHash(): { screen: ScreenName; person: string } {
  const raw = window.location.hash.replace(/^#\/?/, "");
  if (!raw) return { screen: "today", person: "" };
  const [head, ...rest] = raw.split("/");
  if (head === "person") {
    return { screen: "person", person: decodeURIComponent(rest.join("/") || "") };
  }
  const valid: ScreenName[] = ["today", "calendar", "insights", "letter", "person", "settings"];
  if (valid.includes(head as ScreenName)) {
    return { screen: head as ScreenName, person: "" };
  }
  return { screen: "today", person: "" };
}

export const AajProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [lang, setLangState] = useState<UiLang>(getStoredLang);
  const [themePref, setThemePref] = useState<ThemePref>(getStoredTheme);
  const [systemDark, setSystemDark] = useState<boolean>(
    () => typeof window !== "undefined" && window.matchMedia?.("(prefers-color-scheme: dark)").matches
  );
  const initialHash = useMemo(parseHash, []);
  const [route, setRoute] = useState<ScreenName>(initialHash.screen);
  const [personName, setPersonName] = useState<string>(initialHash.person);
  const [entries, setEntries] = useState<DiaryEntry[]>([]);
  const [loadingEntries, setLoadingEntries] = useState<boolean>(true);
  const [offline, setOffline] = useState<boolean>(false);
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [hasSarvamKey, setHasSarvamKey] = useState<boolean>(() => Boolean(getSarvamApiKey()));
  const [prompts, setPrompts] = useState<PromptItem[]>([]);
  const [promptIdx, setPromptIdx] = useState<number>(0);
  const [selectedEntryId, setSelectedEntryId] = useState<string | null>(null);
  const [privacyOpen, setPrivacyOpen] = useState<boolean>(false);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [pendingAudioCount, setPendingAudioCount] = useState<number>(0);
  const [recordingSignal, setRecordingSignal] = useState<number>(0);

  const privacyAfterRef = useRef<(() => void) | null>(null);
  const toastSeqRef = useRef<number>(1);

  const resolvedTheme: "light" | "dark" =
    themePref === "dark" || (themePref === "auto" && systemDark) ? "dark" : "light";

  const t = useCallback((key: string, vars?: Record<string, string | number>) => translate(lang, key, vars), [lang]);

  const showToast = useCallback((message: string) => {
    const id = toastSeqRef.current++;
    setToasts((prev) => [...prev.slice(-2), { id, message }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((item) => item.id !== id));
    }, 3400);
  }, []);

  // Theme sync with documentElement & meta theme-color (Dhoop & Syaahi)
  useEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = resolvedTheme;
    root.dataset.themePref = themePref;
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", resolvedTheme === "dark" ? "#120F0D" : "#F3ECE1");
    saveJSON("aaj_theme", themePref);
  }, [resolvedTheme, themePref]);

  // Subtle time-of-day sunlight shift synced with IST greeting window
  useEffect(() => {
    const applyTime = () => {
      const map = {
        greetMorning: "morning",
        greetAfternoon: "afternoon",
        greetEvening: "evening",
        greetNight: "night",
      } as const;
      document.documentElement.dataset.time = map[greetingKey()];
    };
    applyTime();
    const id = window.setInterval(applyTime, 10 * 60 * 1000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    const mq = window.matchMedia?.("(prefers-color-scheme: dark)");
    if (!mq) return;
    const onChange = (e: MediaQueryListEvent) => setSystemDark(e.matches);
    mq.addEventListener?.("change", onChange);
    return () => mq.removeEventListener?.("change", onChange);
  }, []);

  // Language sync with documentElement & body script class
  useEffect(() => {
    const root = document.documentElement;
    root.lang = lang === "od" ? "or" : lang;
    root.dataset.lang = lang;
    document.body.className = document.body.className
      .split(/\s+/)
      .filter((c) => c && !c.startsWith("lang-"))
      .concat(`lang-${lang}`)
      .join(" ");
    saveJSON("aaj_lang", lang);
  }, [lang]);

  const setLang = useCallback((next: UiLang) => {
    setLangState(next);
  }, []);

  const cycleTheme = useCallback(() => {
    setThemePref((prev) => (prev === "auto" ? "dark" : prev === "dark" ? "light" : "auto"));
  }, []);

  // Hash routing
  useEffect(() => {
    const onHash = () => {
      const parsed = parseHash();
      setRoute(parsed.screen);
      setPersonName(parsed.person);
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  const navigate = useCallback((screen: ScreenName, person?: string) => {
    const targetHash =
      screen === "person" && person
        ? `#/person/${encodeURIComponent(person)}`
        : `#/${screen}`;
    if (window.location.hash !== targetHash) {
      window.location.hash = targetHash;
    } else {
      setRoute(screen);
      if (person !== undefined) setPersonName(person);
    }
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, []);

  const refreshPendingAudioCount = useCallback(async () => {
    const all = await idbAll();
    setPendingAudioCount(all.length);
  }, []);

  const completePendingLocalWipe = useCallback(async () => {
    if (!hasPendingLocalWipe()) return;
    saveLocalEntries([]);
    await idbClear();
    setPendingLocalWipe(false);
    setPendingAudioCount(0);
  }, []);

  const syncLocalEntries = useCallback(async () => {
    const locals = getLocalEntries();
    if (!locals.length) return;
    const remaining: DiaryEntry[] = [];
    for (const item of locals) {
      try {
        await aajApi.createTextEntry({
          transcript: item.transcript,
          language: item.language || "en-IN",
          entry_date: item.entry_date,
          clean_copy: item.clean_copy,
        });
      } catch {
        remaining.push({ ...item, _syncFailed: true });
      }
    }
    saveLocalEntries(remaining);
  }, []);

  const refreshEntries = useCallback(async () => {
    setLoadingEntries(true);
    try {
      await completePendingLocalWipe();
      await syncLocalEntries();
      const data = await aajApi.entries();
      const locals = getLocalEntries();
      const merged = [...locals, ...(data.entries || [])];
      setEntries(merged);
      setOffline(false);
    } catch {
      setOffline(true);
      const locals = getLocalEntries();
      const samples = isSampleClearedLocal() ? [] : embeddedSamples();
      setEntries([...locals, ...samples]);
    } finally {
      setLoadingEntries(false);
    }
  }, [completePendingLocalWipe, syncLocalEntries]);

  const loadHealthAndPrompts = useCallback(async () => {
    try {
      const h = await aajApi.health();
      setHealth(h);
    } catch {
      // ignore offline
    }
    try {
      const p = await aajApi.prompts();
      const enriched = (p.prompts || []).map((item, idx) => {
        const next: PromptItem = { ...item };
        for (const [code, list] of Object.entries(PROMPTS_EXTRA)) {
          if (!next[code] && list[idx]) next[code] = list[idx];
        }
        return next;
      });
      if (enriched.length) setPrompts(enriched);
    } catch {
      const count = PROMPTS_EXTRA.hi?.length || 0;
      const fallback: PromptItem[] = Array.from({ length: count }, (_, idx) => {
        const item: PromptItem = { id: String(idx) };
        for (const [code, list] of Object.entries(PROMPTS_EXTRA)) {
          if (list[idx]) item[code] = list[idx];
        }
        return item;
      });
      setPrompts(fallback);
    }
  }, []);

  const refreshAll = useCallback(
    async (announce = false) => {
      await Promise.all([refreshEntries(), loadHealthAndPrompts(), refreshPendingAudioCount()]);
      if (announce) showToast(t("refreshed") || "Updated");
    },
    [refreshEntries, loadHealthAndPrompts, refreshPendingAudioCount, showToast, t]
  );

  // Initial load + Service Worker registration + online listener
  useEffect(() => {
    refreshAll(false);
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    }
    const onOnline = () => {
      refreshAll(false);
    };
    window.addEventListener("online", onOnline);
    return () => window.removeEventListener("online", onOnline);
  }, [refreshAll]);

  const nextPrompt = useCallback(() => {
    setPromptIdx((prev) => (prompts.length ? (prev + 1) % prompts.length : 0));
  }, [prompts.length]);

  const hasOnlySamples = useMemo(
    () => entries.length > 0 && entries.every((e) => Boolean(e.is_sample)),
    [entries]
  );

  const hasSamples = useMemo(
    () => entries.some((e) => Boolean(e.is_sample)),
    [entries]
  );

  const ensurePrivacy = useCallback((onReady?: () => void) => {
    if (isPrivacyAccepted()) {
      onReady?.();
      return true;
    }
    privacyAfterRef.current = onReady || null;
    setPrivacyOpen(true);
    return false;
  }, []);

  const closePrivacyModal = useCallback((accepted: boolean) => {
    if (accepted) {
      saveJSON("aaj_privacy_accepted", true);
      saveJSON("aaj_privacy_ok", true);
    }
    setPrivacyOpen(false);
    const next = privacyAfterRef.current;
    privacyAfterRef.current = null;
    if (accepted && next) next();
  }, []);

  const queuePendingAudio = useCallback(
    async (blob: Blob, durationMs: number) => {
      let gen: number | undefined;
      try {
        const g = await aajApi.generation();
        gen = g.generation;
      } catch {
        // offline
      }
      const rec: PendingAudioRecord = {
        id: `rec-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        blob,
        durationMs,
        createdAt: Date.now(),
        entryDate: diaryDate(0),
        generation: gen,
      };
      await idbPut(rec);
      await refreshPendingAudioCount();
    },
    [refreshPendingAudioCount]
  );

  const retryPendingAudio = useCallback(async () => {
    const items = await idbAll();
    if (!items.length) return;
    let uploaded = 0;
    for (const item of items) {
      const form = new FormData();
      form.append("audio", item.blob, audioFilename(item.blob.type || "audio/webm"));
      form.append("duration_ms", String(Math.round(item.durationMs || 0)));
      form.append("tz_date", item.entryDate || diaryDate(0));
      if (item.generation !== undefined) {
        form.append("delete_generation", String(item.generation));
      }
      try {
        await aajApi.createAudioEntry(form);
        await idbDelete(item.id);
        uploaded++;
      } catch {
        // leave in queue
      }
    }
    await refreshPendingAudioCount();
    if (uploaded > 0) {
      showToast(`Uploaded ${uploaded} saved recording${uploaded > 1 ? "s" : ""}.`);
      await refreshEntries();
    }
  }, [refreshPendingAudioCount, refreshEntries, showToast]);

  const saveLocalOfflineEntry = useCallback((transcript: string, extra: Partial<DiaryEntry> = {}) => {
    const entry: DiaryEntry = {
      id: `local-${Date.now()}`,
      entry_date: diaryDate(0),
      created_at: new Date().toISOString(),
      title: transcript.slice(0, 48),
      transcript,
      summary: transcript.slice(0, 140),
      language: extra.language || "en-IN",
      mood: "mixed",
      mood_score: 0,
      people: [],
      themes: [],
      wins: [],
      intentions: [],
      is_local: true,
      ...extra,
    };
    const next = [entry, ...getLocalEntries()];
    saveLocalEntries(next);
    setEntries((prev) => [entry, ...prev]);
    return entry;
  }, []);

  const deleteAllLocalAndRemote = useCallback(async () => {
    setPendingLocalWipe(true);
    try {
      await aajApi.deleteAllEntries();
    } finally {
      saveLocalEntries([]);
      clearPrintArea();
      await idbClear();
      setPendingLocalWipe(false);
      setPendingAudioCount(0);
    }
    await refreshEntries();
  }, [refreshEntries]);

  const restoreDeviceId = useCallback(async (nextId: string) => {
    // Wipe previous diary's offline queues BEFORE switching identity, with a
    // pending-wipe barrier so a crash mid-restore still clears them.
    setPendingLocalWipe(true);
    saveLocalEntries([]);
    clearPrintArea();
    await idbClear();
    try { localStorage.removeItem("aaj_sample_cleared"); } catch { /* ignore */ }
    setPendingAudioCount(0);
    setDeviceId(nextId);
    setPendingLocalWipe(false);
    await refreshAll(true);
  }, [refreshAll]);

  const clearSamples = useCallback(async () => {
    await aajApi.clearSamples();
    saveJSON("aaj_sample_cleared", true);
    await refreshEntries();
  }, [refreshEntries]);

  const triggerGlobalMic = useCallback(() => {
    if (route !== "today") navigate("today");
    setRecordingSignal((n) => n + 1);
  }, [route, navigate]);

  const saveSarvamKey = useCallback(async (key: string) => {
    const cleaned = key.trim();
    setSarvamApiKey(cleaned);
    setHasSarvamKey(Boolean(cleaned));
    await Promise.all([
      aajApi.health().then(setHealth).catch(() => {}),
      refreshEntries(),
    ]);
  }, [refreshEntries]);

  const removeSarvamKey = useCallback(async () => {
    clearSarvamApiKey();
    setHasSarvamKey(false);
    await Promise.all([
      aajApi.health().then(setHealth).catch(() => {}),
      refreshEntries(),
    ]);
  }, [refreshEntries]);

  const value: AajContextValue = {
    lang,
    setLang,
    t,
    themePref,
    resolvedTheme,
    cycleTheme,
    route,
    personName,
    navigate,
    entries,
    setEntries,
    loadingEntries,
    offline,
    health,
    hasSarvamKey,
    saveSarvamKey,
    removeSarvamKey,
    prompts,
    promptIdx,
    nextPrompt,
    hasOnlySamples,
    hasSamples,
    selectedEntryId,
    openEntryModal: setSelectedEntryId,
    closeEntryModal: () => setSelectedEntryId(null),
    privacyOpen,
    openPrivacyModal: () => setPrivacyOpen(true),
    closePrivacyModal,
    ensurePrivacy,
    toasts,
    showToast,
    pendingAudioCount,
    retryPendingAudio,
    queuePendingAudio,
    refreshAll,
    refreshEntries,
    deleteAllLocalAndRemote,
    restoreDeviceId,
    clearSamples,
    saveLocalOfflineEntry,
    recordingSignal,
    triggerGlobalMic,
  };

  return <AajContext.Provider value={value}>{children}</AajContext.Provider>;
};

export function useAaj(): AajContextValue {
  const ctx = useContext(AajContext);
  if (!ctx) throw new Error("useAaj must be used inside AajProvider");
  return ctx;
}
