import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { DiaryEntry, HealthResponse, ScreenName, ThemePref } from "../types/aaj";
import type { UiLang } from "../data/i18n";
import { translate } from "../data/i18n";
import type { PromptItem } from "../data/prompts";
import { PROMPTS_EXTRA } from "../data/prompts";
import { embeddedSamples } from "../data/samples";
import { aajApi, ApiError, errorMessage, isTransientError } from "../api/client";
import {
  clearSarvamApiKey,
  generateUuid,
  getKnownGeneration,
  getLocalEntries,
  getSarvamApiKey,
  getStoredLang,
  getStoredTheme,
  hasPendingLocalWipe,
  rememberGeneration,
  saveJSON,
  saveLocalEntries,
  setDeviceId,
  setPendingLocalWipe,
  setSarvamApiKey,
} from "../utils/storage";
import { idbAll, idbClear, idbDelete, idbPut, type PendingAudioRecord } from "../utils/idb";
import { MIN_BLOB_BYTES, MIN_REC_MS, type RecordingResult } from "../utils/audio";
import { diaryDate, greetingKey } from "../utils/dates";
import { clearPrintArea } from "../utils/print";

export interface ToastItem {
  id: number;
  message: string;
}

/** What happened to a finished recording. The diary never loses one silently. */
export interface RecordingOutcome {
  status: "saved" | "queued" | "rejected" | "discarded";
  message?: string;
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
  discardPendingAudio: () => Promise<void>;
  submitRecording: (res: RecordingResult) => Promise<RecordingOutcome>;
  refreshAll: (announce?: boolean) => Promise<void>;
  refreshEntries: () => Promise<void>;
  deleteAllLocalAndRemote: () => Promise<void>;
  restoreDeviceId: (nextId: string) => Promise<void>;
  clearSamples: () => Promise<void>;
  /** Null when the browser refused to store it, so the caller must keep the text on screen. */
  saveLocalOfflineEntry: (transcript: string, extra?: Partial<DiaryEntry>) => DiaryEntry | null;
  updateLocalEntry: (id: string, transcript: string, language: string) => boolean;
  deleteLocalEntry: (id: string) => void;
  retryLocalEntry: (id: string) => Promise<void>;
  /** Fresh delete-generation for something the user is saving right now. */
  fetchGeneration: () => Promise<number>;
  recordingSignal: number;
  consumePendingMic: () => boolean;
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
  const pendingMicRef = useRef(false);
  // Bumped whenever the diary is wiped or switched; async work started before must not write after.
  const wipeEpochRef = useRef(0);
  const syncChainRef = useRef<Promise<void>>(Promise.resolve());
  const retryingRef = useRef(false);
  const inFlightAudioRef = useRef<Set<string>>(new Set());
  const generationDeclinedRef = useRef(false);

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
    setPendingAudioCount(all.filter((r) => !inFlightAudioRef.current.has(r.id)).length);
  }, []);

  /**
   * Finish an interrupted wipe of on-device recordings. False means old recordings are
   * still there, so nothing may be uploaded from (or added to) the queue yet.
   */
  const completePendingLocalWipe = useCallback(async (): Promise<boolean> => {
    if (!hasPendingLocalWipe()) return true;
    try {
      await idbClear();
    } catch {
      return false;
    }
    setPendingLocalWipe(false);
    setPendingAudioCount(0);
    return true;
  }, []);

  const wipeLocalDiary = useCallback(async (): Promise<boolean> => {
    wipeEpochRef.current++;
    generationDeclinedRef.current = false;
    setPendingLocalWipe(true);
    saveLocalEntries([]);
    clearPrintArea();
    return completePendingLocalWipe();
  }, [completePendingLocalWipe]);

  const fetchGeneration = useCallback(async () => {
    const epoch = wipeEpochRef.current;
    const { generation } = await aajApi.generation();
    if (epoch === wipeEpochRef.current) rememberGeneration(generation);
    return generation;
  }, []);

  /**
   * Upload queued typed entries with the generation they were written under. Entries whose
   * generation is unknown (or was refused) are only re-stamped after the user agrees.
   * Pass an id to retry just that entry, including one that failed before.
   */
  const runLocalSync = useCallback(
    async (onlyId?: string) => {
      const epoch = wipeEpochRef.current;
      const pick = () =>
        getLocalEntries().filter((e) => (onlyId ? e.id === onlyId : !e._syncError));
      const patch = (id: string, clientId: string | undefined, next: Partial<DiaryEntry> | null) =>
        saveLocalEntries(
          getLocalEntries().flatMap((e) => {
            // A changed client_id means it was edited mid-upload: leave the new text queued.
            if (e.id !== id || e.client_id !== clientId) return [e];
            return next ? [{ ...e, ...next }] : [];
          })
        );
      try {
        let queue = pick();
        if (!queue.length) return;
        // Entries queued by older versions have no client_id yet.
        for (const e of queue) {
          if (!e.client_id) patch(e.id, undefined, { client_id: generateUuid() });
        }
        if (queue.some((e) => e.delete_generation === undefined)) {
          if (onlyId || !generationDeclinedRef.current) {
            const generation = await fetchGeneration();
            if (epoch !== wipeEpochRef.current) return;
            if (window.confirm(t("offlineGenerationConfirm"))) {
              const ids = new Set(queue.map((e) => e.id));
              saveLocalEntries(
                getLocalEntries().map((e) =>
                  ids.has(e.id) && e.delete_generation === undefined
                    ? { ...e, delete_generation: generation }
                    : e
                )
              );
            } else {
              generationDeclinedRef.current = true;
            }
          }
        }
        queue = pick().filter((e) => e.delete_generation !== undefined);
        let failed = false;
        for (const item of queue) {
          const client_id = item.client_id as string;
          try {
            await aajApi.createTextEntry({
              transcript: item.transcript,
              language: item.language,
              entry_date: item.entry_date,
              clean_copy: item.clean_copy,
              clean_corrections: item.clean_corrections,
              source: item.source === "dictate" ? "dictate" : "text",
              client_id,
              written_at: item.written_at || item.created_at,
              delete_generation: item.delete_generation as number,
            });
            if (epoch !== wipeEpochRef.current) return;
            patch(item.id, client_id, null);
          } catch (err) {
            if (epoch !== wipeEpochRef.current) return;
            if (isTransientError(err)) return; // connection trouble: try everything again later
            failed = true;
            patch(item.id, client_id, {
              _syncError: errorMessage(err, t("syncFailedTag")),
              // 409: the diary was cleared since. Only an explicit retry may re-stamp it.
              ...(err instanceof ApiError && err.status === 409
                ? { delete_generation: undefined }
                : {}),
            });
          }
        }
        if (failed) showToast(t("syncFailedToast"));
      } catch {
        // offline; the queue is untouched
      }
    },
    [fetchGeneration, showToast, t]
  );

  /** One sync at a time: mount and "online" can fire together and must not double-upload. */
  const syncLocalEntries = useCallback(
    (onlyId?: string) => {
      syncChainRef.current = syncChainRef.current.then(() => runLocalSync(onlyId));
      return syncChainRef.current;
    },
    [runLocalSync]
  );

  const refreshEntries = useCallback(async () => {
    setLoadingEntries(true);
    try {
      await completePendingLocalWipe();
      await syncLocalEntries();
      const epoch = wipeEpochRef.current;
      const data = await aajApi.entries();
      if (epoch !== wipeEpochRef.current) return; // the wipe refreshes on its own
      rememberGeneration(data.generation);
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

  const uploadRecording = useCallback(
    (rec: PendingAudioRecord, generation: number) =>
      aajApi.createAudioEntry({
        blob: rec.blob,
        duration_ms: rec.durationMs,
        entry_date: rec.entryDate || diaryDate(0),
        client_id: rec.id,
        written_at: rec.writtenAt || new Date(rec.createdAt).toISOString(),
        delete_generation: generation,
      }),
    []
  );

  /** Store the recording first, then upload it: a crash or dead connection can't lose it. */
  const submitRecording = useCallback(
    async (res: RecordingResult): Promise<RecordingOutcome> => {
      if (res.durationMs < MIN_REC_MS || res.blob.size < MIN_BLOB_BYTES) {
        return { status: "rejected", message: t("noAudio") };
      }
      const epoch = wipeEpochRef.current;
      const gone = () => epoch !== wipeEpochRef.current;
      const now = Date.now();
      let generation = getKnownGeneration();
      const rec: PendingAudioRecord = {
        id: generateUuid(),
        blob: res.blob,
        durationMs: res.durationMs,
        createdAt: now,
        writtenAt: new Date(now).toISOString(),
        entryDate: diaryDate(0),
        generation,
      };
      const note = (patch: Record<string, unknown>) =>
        saveJSON("aaj_last_recording", {
          size: rec.blob.size,
          durationMs: Math.round(rec.durationMs),
          at: now,
          ...patch,
        });
      note({});
      inFlightAudioRef.current.add(rec.id);
      let stored = false;
      const store = async () => {
        try {
          if (!(await completePendingLocalWipe()) || gone()) return;
          await idbPut(rec);
          stored = true;
        } catch {
          // private mode or quota: the upload below is the only copy
        }
      };
      const drop = () => idbDelete(rec.id).catch(() => {});
      try {
        await store();
        try {
          generation = await fetchGeneration();
        } catch {
          // offline: keep the last generation we saw
        }
        if (gone()) {
          await drop();
          return { status: "discarded" };
        }
        if (stored && generation !== rec.generation) {
          rec.generation = generation;
          await store();
        }
        if (generation === undefined) {
          return stored
            ? { status: "queued", message: t("pendingKept") }
            : { status: "rejected", message: t("audioFailed") };
        }
        await uploadRecording(rec, generation);
        await drop();
        note({ status: 200, error: "" });
        return { status: "saved" };
      } catch (err) {
        const reason = errorMessage(err, "");
        note({ status: err instanceof ApiError ? err.status : 0, error: reason || "network error" });
        if (gone()) {
          await drop();
          return { status: "discarded" };
        }
        const status = err instanceof ApiError ? err.status : 0;
        // Silence and oversized clips can never succeed. Anything else is kept.
        if (status === 413 || status === 422) {
          await drop();
          return { status: "rejected", message: reason };
        }
        if (!stored) return { status: "rejected", message: reason || t("audioFailed") };
        if (status === 409) {
          rec.generation = undefined;
          await idbPut(rec).catch(() => {});
        }
        return { status: "queued", message: [reason, t("pendingKept")].filter(Boolean).join(" ") };
      } finally {
        inFlightAudioRef.current.delete(rec.id);
        await refreshPendingAudioCount();
      }
    },
    [completePendingLocalWipe, fetchGeneration, refreshPendingAudioCount, t, uploadRecording]
  );

  const retryPendingAudio = useCallback(async () => {
    if (retryingRef.current) return;
    retryingRef.current = true;
    const epoch = wipeEpochRef.current;
    const gone = () => epoch !== wipeEpochRef.current;
    let uploaded = 0;
    let problem = "";
    try {
      if (!(await completePendingLocalWipe())) return;
      const items = (await idbAll()).filter((r) => !inFlightAudioRef.current.has(r.id));
      if (!items.length || gone()) return;
      if (items.some((r) => r.generation === undefined)) {
        let generation: number;
        try {
          generation = await fetchGeneration();
        } catch {
          problem = t("pendingKept");
          return;
        }
        if (gone()) return;
        if (window.confirm(t("offlineGenerationConfirm"))) {
          for (const rec of items) {
            if (rec.generation === undefined) rec.generation = generation;
          }
        }
      }
      for (const rec of items) {
        if (rec.generation === undefined) continue;
        try {
          await uploadRecording(rec, rec.generation);
          uploaded++;
          await idbDelete(rec.id).catch(() => {});
        } catch (err) {
          if (gone()) return;
          problem = errorMessage(err, t("pendingKept"));
          if (isTransientError(err)) break;
          const status = err instanceof ApiError ? err.status : 0;
          if (status === 413 || status === 422) {
            await idbDelete(rec.id).catch(() => {});
          } else if (status === 409) {
            await idbPut({ ...rec, generation: undefined }).catch(() => {});
          }
        }
        if (gone()) return;
      }
    } finally {
      retryingRef.current = false;
      await refreshPendingAudioCount();
      if (uploaded > 0) {
        showToast(`Uploaded ${uploaded} saved recording${uploaded > 1 ? "s" : ""}.`);
        await refreshEntries();
      }
      if (problem) showToast(problem);
    }
  }, [
    completePendingLocalWipe,
    fetchGeneration,
    refreshPendingAudioCount,
    refreshEntries,
    showToast,
    t,
    uploadRecording,
  ]);

  const discardPendingAudio = useCallback(async () => {
    for (const rec of await idbAll()) {
      if (!inFlightAudioRef.current.has(rec.id)) await idbDelete(rec.id).catch(() => {});
    }
    await refreshPendingAudioCount();
  }, [refreshPendingAudioCount]);

  const saveLocalOfflineEntry = useCallback((transcript: string, extra: Partial<DiaryEntry> = {}) => {
    const clientId = generateUuid();
    const entry: DiaryEntry = {
      id: `local-${clientId}`,
      client_id: clientId,
      written_at: new Date().toISOString(),
      delete_generation: getKnownGeneration(),
      source: "text",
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
    if (!saveLocalEntries([entry, ...getLocalEntries()])) return null;
    setEntries((prev) => [entry, ...prev]);
    return entry;
  }, []);

  /** Reflect a change to the offline queue without waiting for the network. */
  const showLocalEntries = useCallback(() => {
    setEntries((prev) => [...getLocalEntries(), ...prev.filter((e) => !e.is_local)]);
  }, []);

  const updateLocalEntry = useCallback(
    (id: string, transcript: string, language: string) => {
      const ok = saveLocalEntries(
        getLocalEntries().map((e) =>
          e.id === id
            ? {
                ...e,
                transcript,
                language,
                title: transcript.slice(0, 48),
                summary: transcript.slice(0, 140),
                // Same rule as the server: edited words no longer match the clean copy.
                clean_copy: undefined,
                clean_corrections: [],
                // New id: if the old text did reach the server, dedupe would drop this edit.
                client_id: generateUuid(),
                _syncError: undefined,
              }
            : e
        )
      );
      if (ok) showLocalEntries();
      return ok;
    },
    [showLocalEntries]
  );

  const deleteLocalEntry = useCallback(
    (id: string) => {
      saveLocalEntries(getLocalEntries().filter((e) => e.id !== id));
      showLocalEntries();
    },
    [showLocalEntries]
  );

  const retryLocalEntry = useCallback(
    async (id: string) => {
      await syncLocalEntries(id);
      await refreshEntries();
    },
    [refreshEntries, syncLocalEntries]
  );

  const deleteAllLocalAndRemote = useCallback(async () => {
    // Remote first. If it fails we throw here, with every unsynced entry still on the device.
    const { generation } = await aajApi.deleteAllEntries();
    const wiped = await wipeLocalDiary();
    rememberGeneration(generation);
    await refreshEntries();
    if (!wiped) throw new Error(t("deleteAllFailed"));
  }, [refreshEntries, t, wipeLocalDiary]);

  const restoreDeviceId = useCallback(async (nextId: string) => {
    // Wipe the previous diary's offline queues BEFORE switching identity. If recordings
    // can't be cleared yet, the pending-wipe barrier stops them reaching the new diary.
    await wipeLocalDiary();
    try { localStorage.removeItem("aaj_sample_cleared"); } catch { /* ignore */ }
    setDeviceId(nextId);
    await refreshAll(true);
  }, [refreshAll, wipeLocalDiary]);

  const clearSamples = useCallback(async () => {
    await aajApi.clearSamples();
    saveJSON("aaj_sample_cleared", true);
    await refreshEntries();
  }, [refreshEntries]);

  const triggerGlobalMic = useCallback(() => {
    // Kept in a ref so the recorder can pick it up even if it only mounts after navigating.
    pendingMicRef.current = true;
    if (route !== "today") navigate("today");
    setRecordingSignal((n) => n + 1);
  }, [route, navigate]);

  const consumePendingMic = useCallback(() => {
    const pending = pendingMicRef.current;
    pendingMicRef.current = false;
    return pending;
  }, []);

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
    discardPendingAudio,
    submitRecording,
    refreshAll,
    refreshEntries,
    deleteAllLocalAndRemote,
    restoreDeviceId,
    clearSamples,
    saveLocalOfflineEntry,
    updateLocalEntry,
    deleteLocalEntry,
    retryLocalEntry,
    fetchGeneration,
    recordingSignal,
    consumePendingMic,
    triggerGlobalMic,
  };

  return <AajContext.Provider value={value}>{children}</AajContext.Provider>;
};

export function useAaj(): AajContextValue {
  const ctx = useContext(AajContext);
  if (!ctx) throw new Error("useAaj must be used inside AajProvider");
  return ctx;
}
