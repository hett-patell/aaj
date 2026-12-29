import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { DiaryEntry, HealthResponse, ScreenName, ThemePref } from "../types/aaj";
import type { UiLang } from "../data/i18n";
import { loadLang, translate } from "../data/i18n";
import type { PromptItem } from "../data/prompts";
import { PROMPTS_EXTRA } from "../data/prompts";
import { embeddedSamples } from "../data/samples";
import { aajApi, ApiError, errorMessage, isTransientError } from "../api/client";
import {
  clearSarvamApiKey,
  generateUuid,
  canSendRecording, getDeviceId, clearLocalEntries, samplesCleared, setSamplesCleared,
  getKnownGeneration,
  getLocalEntries,
  getSarvamApiKey,
  getStoredLang,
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
import { CaptureDraft, guardDraftUnload } from "../utils/captureDraft";
import { DiarySnapshot } from "../utils/diarySnapshot";
import { diaryDate } from "../utils/dates";
import { clearLetterReceipts } from "../utils/letterReceipts";
import { clearPrintArea } from "../utils/print";
import { canInstall, promptInstall, startServiceWorker, subscribeInstall } from "../utils/pwa";
import { checkReminder } from "../utils/reminder";
import { useTheme } from "../hooks/useTheme";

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
  captureDraft: CaptureDraft;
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
  applyDiaryWrite: (request: () => Promise<DiaryEntry | { removedId: string }>) => Promise<void>;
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
  selectedEntryQuote: string | null;
  openEntryModal: (id: string, quote?: string) => void;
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
  restoreSamples: () => Promise<void>;
  /** Null when the browser refused to store it, so the caller must keep the text on screen. */
  saveLocalOfflineEntry: (transcript: string, extra?: Partial<DiaryEntry>) => DiaryEntry | null;
  updateLocalEntry: (id: string, transcript: string, language: string) => boolean;
  deleteLocalEntry: (id: string) => boolean;
  retryLocalEntry: (id: string) => Promise<void>;
  /** Fresh delete-generation for something the user is saving right now. */
  fetchGeneration: () => Promise<number>;
  recordingSignal: number;
  consumePendingMic: () => boolean;
  triggerGlobalMic: () => void;
  /** True once the browser has offered to install the app. */
  installAvailable: boolean;
  promptInstall: () => Promise<void>;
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


function isPrivacyAccepted(): boolean {
  return isFlagSet("aaj_privacy_accepted") || isFlagSet("aaj_privacy_ok");
}

function parseHash(): { screen: ScreenName; person: string } {
  const raw = window.location.hash.replace(/^#\/?/, "");
  if (!raw) return { screen: "today", person: "" };
  const [head, ...rest] = raw.split("/");
  if (head === "person") {
    const name = rest.join("/");
    try {
      return { screen: "person", person: decodeURIComponent(name) };
    } catch {
      return { screen: "person", person: name }; // malformed link: show it as typed
    }
  }
  const valid: ScreenName[] = ["today", "calendar", "insights", "letter", "person", "settings"];
  if (valid.includes(head as ScreenName)) {
    return { screen: head as ScreenName, person: "" };
  }
  return { screen: "today", person: "" };
}

// A typed draft lives in the provider. Only captures that cannot survive this route need a decision.
function permitCaptureLeave(screen: ScreenName): boolean {
  if (screen === "today") return true;
  const message = document.querySelector<HTMLElement>("[data-capture-leave]")?.dataset.captureLeave;
  return !message || window.confirm(message);
}

export const AajProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [lang, setLangState] = useState<UiLang>(getStoredLang);
  const { themePref, resolvedTheme, cycleTheme } = useTheme();
  const installAvailable = useSyncExternalStore(subscribeInstall, canInstall);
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
  const [selection, setSelection] = useState<{id:string;quote?:string}|null>(null);
  const [privacyOpen, setPrivacyOpen] = useState<boolean>(false);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [pendingAudioCount, setPendingAudioCount] = useState<number>(0);
  const [recordingSignal, setRecordingSignal] = useState<number>(0);

  const privacyAfterRef = useRef<(() => void) | null>(null);
  const toastSeqRef = useRef<number>(1);
  const pendingMicRef = useRef(false);
  // Bumped whenever the diary is wiped or switched; async work started before must not write after.
  const wipeEpochRef = useRef(0);
  const [snapshot]=useState(()=>new DiarySnapshot());
  const [captureDraft] = useState(() => new CaptureDraft());
  useEffect(() => guardDraftUnload(captureDraft), [captureDraft]);
  const syncChainRef = useRef<Promise<void>>(Promise.resolve());
  const retryingRef = useRef(false);
  const inFlightAudioRef = useRef<Set<string>>(new Set());
  const generationDeclinedRef = useRef(false);

  const t = useCallback((key: string, vars?: Record<string, string | number>) => translate(lang, key, vars), [lang]);
  // For background work: same strings, but a language switch must not restart a sync or refetch.
  const langRef = useRef(lang);
  langRef.current = lang;
  const tNow = useCallback(
    (key: string, vars?: Record<string, string | number>) => translate(langRef.current, key, vars),
    []
  );

  const showToast = useCallback((message: string) => {
    const id = toastSeqRef.current++;
    setToasts((prev) => [...prev.slice(-2), { id, message }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((item) => item.id !== id));
    }, 3400);
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    root.lang = lang === "od" ? "or" : lang;
    root.dataset.lang = lang;
    document.title = translate(lang, "docTitle");
    (window as { aajLoadFonts?: (code: string) => void }).aajLoadFonts?.(lang);
    saveJSON("aaj_lang", lang);
  }, [lang]);

  const wantedLangRef = useRef(lang);
  const setLang = useCallback(
    (next: UiLang) => {
      wantedLangRef.current = next;
      loadLang(next)
        .then(() => {
          // Ignore a slow download if another language was picked meanwhile.
          if (wantedLangRef.current === next) setLangState(next);
        })
        .catch(() => showToast(tNow("genericError")));
    },
    [showToast, tNow]
  );

  // First-party navigation asks before modifying history. Back/forward and direct hash
  // navigation pass the same guard; restore the previous URL on cancel without firing it twice.
  const approvedRouteHash = useRef<string | null>(null);
  useEffect(() => {
    const onHash = (event: HashChangeEvent) => {
      const parsed = parseHash();
      const approved = approvedRouteHash.current === window.location.hash;
      approvedRouteHash.current = null;
      if (!approved && !permitCaptureLeave(parsed.screen)) {
        window.history.replaceState(window.history.state, "", event.oldURL);
        return;
      }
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
      if (!permitCaptureLeave(screen)) return;
      approvedRouteHash.current = targetHash;
      window.location.hash = targetHash;
    } else {
      setRoute(screen);
      if (person !== undefined) setPersonName(person);
    }
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, []);

  const refreshPendingAudioCount = useCallback(async () => {
    const owner=getDeviceId(), epoch=wipeEpochRef.current;
    const all=await idbAll(owner);
    if(owner!==getDeviceId() || epoch!==wipeEpochRef.current)return;
    setPendingAudioCount(all.filter((r) => !inFlightAudioRef.current.has(r.id)).length);
  }, []);

  /**
   * Finish an interrupted wipe of on-device recordings. False means old recordings are
   * still there, so nothing may be uploaded from (or added to) the queue yet.
   */
  const completePendingLocalWipe = useCallback(async (owner=getDeviceId()): Promise<boolean> => {
    if (!hasPendingLocalWipe(owner)) return true;
    try {
      if(!clearLocalEntries(owner))return false;
      await idbClear(owner);
    } catch {
      return false;
    }
    if(owner===getDeviceId())setPendingAudioCount(0);
    return setPendingLocalWipe(false,owner);
  }, []);

  const showSnapshot = useCallback(() => {
    setEntries(snapshot.visible(getLocalEntries(),samplesCleared(),embeddedSamples));
  },[snapshot]);
  const applyDiaryWrite = useCallback(async (write:()=>Promise<DiaryEntry|{removedId:string}>)=>{
    const epoch=wipeEpochRef.current;
    let result: DiaryEntry|{removedId:string};
    try{result=await write();}catch(e){if(epoch!==wipeEpochRef.current)throw new ApiError("Diary changed during this save.",409);throw e;}
    if(epoch!==wipeEpochRef.current)throw new ApiError("Diary changed during this save.",409);
    snapshot.confirm(result);showSnapshot();
  },[snapshot,showSnapshot]);

  const resetSessionState = useCallback(() => {
    wipeEpochRef.current++;
    captureDraft.reset();
    snapshot.reset();setEntries([]);setSelection(null);
    generationDeclinedRef.current = false;
    setPendingAudioCount(0);privacyAfterRef.current=null;setPrivacyOpen(false);
    clearPrintArea();
  }, [snapshot, captureDraft]);

  const wipeLocalDiary = useCallback(async (owner:string): Promise<boolean> => {
    if (owner===getDeviceId()) resetSessionState();
    setPendingLocalWipe(true,owner);
    return completePendingLocalWipe(owner);
  }, [completePendingLocalWipe, resetSessionState]);

  const fetchGeneration = useCallback(async () => {
    const epoch = wipeEpochRef.current;
    const {generation}=await aajApi.generation().catch(e=>{if(epoch!==wipeEpochRef.current)throw new ApiError("Diary changed.",409);throw e;});
    if(epoch!==wipeEpochRef.current)throw new ApiError("Diary changed.",409);
    rememberGeneration(generation);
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
            if (window.confirm(tNow("offlineGenerationConfirm"))) {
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
            const saved=await aajApi.createTextEntry({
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
            snapshot.confirm(saved);showSnapshot();
          } catch (err) {
            if (epoch !== wipeEpochRef.current) return;
            if (isTransientError(err)) return; // connection trouble: try everything again later
            failed = true;
            patch(item.id, client_id, {
              _syncError: errorMessage(err, tNow("syncFailedTag")),
              // 409: the diary was cleared since. Only an explicit retry may re-stamp it.
              ...(err instanceof ApiError && err.status === 409
                ? { delete_generation: undefined }
                : {}),
            });
          }
        }
        if (failed) showToast(tNow("syncFailedToast"));
      } catch {
        // offline; the queue is untouched
      }
    },
    [fetchGeneration, showSnapshot, snapshot, showToast, tNow]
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
    const ticket=snapshot.startRefresh();setLoadingEntries(true);
    try{
      const ready=await completePendingLocalWipe();if(!snapshot.isCurrent(ticket))return;
      if(ready) await syncLocalEntries();if(!snapshot.isCurrent(ticket))return;
      const version=snapshot.revision, data=await aajApi.entries();
      if(!snapshot.accept(ticket,version,data.entries||[]))return;
      rememberGeneration(data.generation);
      if (typeof data.sample_cleared === "boolean") setSamplesCleared(data.sample_cleared);
      showSnapshot();setOffline(false);
    }catch{if(snapshot.isCurrent(ticket)){setOffline(true);showSnapshot();}}
    finally{if(snapshot.isCurrent(ticket))setLoadingEntries(false);}
  },[completePendingLocalWipe,showSnapshot,snapshot,syncLocalEntries]);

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
      if (announce) showToast(tNow("refreshed"));
    },
    [refreshEntries, loadHealthAndPrompts, refreshPendingAudioCount, showToast, tNow]
  );

  // Initial load + online listener. refreshAll never changes, so this runs once.
  useEffect(() => {
    void refreshAll(false);
    const onOnline = () => void refreshAll(false);
    window.addEventListener("online", onOnline);
    return () => window.removeEventListener("online", onOnline);
  }, [refreshAll]);

  useEffect(() => startServiceWorker(captureDraft.hasWork), [captureDraft]);

  // Nightly reminder, while the app is open or installed and running
  const reminderStateRef = useRef({ entries, loadingEntries });
  reminderStateRef.current = { entries, loadingEntries };
  useEffect(() => {
    const id = window.setInterval(() => {
      const state = reminderStateRef.current;
      if (state.loadingEntries) return;
      const today = diaryDate(0);
      const spokeToday = state.entries.some((e) => !e.is_sample && e.entry_date === today);
      void checkReminder(spokeToday, tNow("reminderNotifTitle"), tNow("reminderNotifBody"));
    }, 30_000);
    return () => window.clearInterval(id);
  }, [tNow]);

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
    async (rec: PendingAudioRecord, generation: number, epoch: number) => {
      if (!canSendRecording(rec.owner, epoch, wipeEpochRef.current)) throw new ApiError("Diary changed before upload.", 409);
      return applyDiaryWrite(() => aajApi.createAudioEntry({
        blob: rec.blob,
        duration_ms: rec.durationMs,
        entry_date: rec.entryDate || diaryDate(0),
        client_id: rec.id,
        written_at: rec.writtenAt || new Date(rec.createdAt).toISOString(),
        delete_generation: generation,
      }));
    },
    [applyDiaryWrite]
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
        owner: getDeviceId(),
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
      const drop = () => idbDelete(rec.id, rec.owner).catch(() => {});
      const interrupted = async (): Promise<RecordingOutcome> => {
        if (rec.owner === getDeviceId()) { await drop(); return {status:"discarded"}; }
        return stored ? {status:"queued", message:t("pendingPriorDiary")} : {status:"discarded"};
      };
      try {
        await store();
        if (gone()) return interrupted();
        try {
          generation = await fetchGeneration();
        } catch {
          // offline: keep the last generation we saw
        }
        if (gone()) return interrupted();
        if (stored && generation !== rec.generation) {
          rec.generation = generation;
          await store();
          if (gone()) return interrupted();
        }
        if (generation === undefined) {
          return stored
            ? { status: "queued", message: t("pendingKept") }
            : {status:"rejected",message:t("audioNotStored")};
        }
        await uploadRecording(rec, generation, epoch);
        await drop();
        note({ status: 200, error: "" });
        return { status: "saved" };
      } catch (err) {
        const reason = errorMessage(err, "");
        note({ status: err instanceof ApiError ? err.status : 0, error: reason || "network error" });
        if (gone()) return interrupted();
        const status = err instanceof ApiError ? err.status : 0;
        // Silence and oversized clips can never succeed. Anything else is kept.
        if (status === 413 || status === 422) {
          await drop();
          return { status: "rejected", message: reason };
        }
        if (!stored) return {status:"rejected", message:[reason,t("audioNotStored")].filter(Boolean).join(" ")};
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
        if (gone()) return;
        if (rec.generation === undefined) continue;
        try {
          await uploadRecording(rec, rec.generation, epoch);
          uploaded++;
          await idbDelete(rec.id, rec.owner).catch(() => {});
        } catch (err) {
          if (gone()) return;
          problem = errorMessage(err, t("pendingKept"));
          const status = err instanceof ApiError ? err.status : 0;
          if (isTransientError(err) || status===401 || status===402 || status===403) break;
          if (status === 413 || status === 422) {
            await idbDelete(rec.id, rec.owner).catch(() => {});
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
        showToast(`${t("synced")} (${uploaded})`);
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
      if (!inFlightAudioRef.current.has(rec.id)) await idbDelete(rec.id, rec.owner).catch(() => {});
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
      const ok=saveLocalEntries(getLocalEntries().filter((e) => e.id !== id));
      if(ok) showLocalEntries();
      return ok;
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
    const owner=getDeviceId();
    const { generation } = await aajApi.deleteAllEntries();
    clearLetterReceipts(false, owner);
    const wiped = await wipeLocalDiary(owner);
    if(owner===getDeviceId()){rememberGeneration(generation);await refreshEntries();}
    if (!wiped) throw new Error(t("deleteAllFailed"));
  }, [refreshEntries, t, wipeLocalDiary]);

  const restoreDeviceId = useCallback(async (nextId: string) => {
    // Switching diaries is not deletion. The former code keeps its own offline work.
    if(getDeviceId()!==nextId){setDeviceId(nextId);resetSessionState();}
    await refreshAll(true);
  }, [refreshAll, resetSessionState]);

  const clearSamples = useCallback(async () => {
    const epoch=wipeEpochRef.current, owner=getDeviceId();
    await aajApi.clearSamples();
    clearLetterReceipts(true, owner);
    if(epoch!==wipeEpochRef.current || getDeviceId()!==owner)return;
    snapshot.hideSamples();setSelection(null);
    setSamplesCleared(true);showSnapshot();
    await refreshEntries();
  }, [refreshEntries,showSnapshot,snapshot]);

  const restoreSamples = useCallback(async () => {
    const epoch = wipeEpochRef.current;
    await aajApi.restoreSamples();
    if (epoch !== wipeEpochRef.current) throw new ApiError("Diary changed.", 409);
    setSamplesCleared(false);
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
    captureDraft,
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
    applyDiaryWrite,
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
    selectedEntryId: selection?.id ?? null,
    selectedEntryQuote: selection?.quote ?? null,
    openEntryModal: (id,quote) => setSelection({id,quote}),
    closeEntryModal: () => setSelection(null),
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
    restoreSamples,
    saveLocalOfflineEntry,
    updateLocalEntry,
    deleteLocalEntry,
    retryLocalEntry,
    fetchGeneration,
    recordingSignal,
    consumePendingMic,
    triggerGlobalMic,
    installAvailable,
    promptInstall,
  };

  return <AajContext.Provider value={value}>{children}</AajContext.Provider>;
};

export function useAaj(): AajContextValue {
  const ctx = useContext(AajContext);
  if (!ctx) throw new Error("useAaj must be used inside AajProvider");
  return ctx;
}
