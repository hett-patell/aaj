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
  ensureDeviceIdPersisted,
  isDeviceIdPersisted,
  subscribeDeviceIdentity,
  generateUuid, loadJSON,

  canSendRecording, getDeviceId, clearLocalEntries, samplesCleared, setSamplesCleared,
  getKnownGeneration,
  getLocalEntries, getDeletedClientIds, getPendingDeletionIds,
  deleteQueuedEntry, replaceQueuedEntry, confirmClientDeletion,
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
import { MIN_BLOB_BYTES, MIN_REC_MS, audioFilename, type RecordingResult } from "../utils/audio";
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
/** Immutable capture ownership and diary day, fixed before acquiring the microphone. */
export interface CaptureSession {
  owner: string;
  epoch: number;
  wipeVersion: string;
  createdAt: number;
  entryDate: string;
  generation: Promise<number | undefined>;
}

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
  startCaptureSession: () => CaptureSession | null;
  captureSessionCurrent: (session: CaptureSession) => boolean;
  submitRecording: (res: RecordingResult, session: CaptureSession) => Promise<RecordingOutcome>;
  pendingAudioFiles: { id: string; createdAt: number; owner: string; blocked?: boolean }[];
  downloadPendingAudio: (id: string, owner: string) => Promise<void>;
  refreshAll: (announce?: boolean) => Promise<void>;
  refreshEntries: () => Promise<void>;
  /** Confirmation is valid only for its starting diary and session. */
  deleteAllLocalAndRemote: (owner: string, epoch: number) => Promise<void>;
  restoreDeviceId: (nextId: string) => Promise<boolean>;
  diarySessionEpoch: number;
  diaryTransitionBusy: boolean;
  identityPersisted: boolean;
  retryIdentityPersistence: () => void;
  clearSamples: () => Promise<void>;
  restoreSamples: () => Promise<void>;
  /** Null when the browser refused to store it, so the caller must keep the text on screen. */
  saveLocalOfflineEntry: (transcript: string, extra?: Partial<DiaryEntry>) => DiaryEntry | null;
  updateLocalEntry: (id: string, transcript: string, language: string) => boolean;
  deleteDiaryEntry: (entry: DiaryEntry) => Promise<"deleted"|"pending">;
  pendingDeletionCount: number;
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
  const [pendingDeletionCount,setPendingDeletionCount] = useState(0);
  const [pendingAudioFiles, setPendingAudioFiles] = useState<{ id: string; createdAt: number; owner: string; blocked?: boolean }[]>([]);
  const [recordingSignal, setRecordingSignal] = useState<number>(0);

  const privacyAfterRef = useRef<(() => void) | null>(null);
  const toastSeqRef = useRef<number>(1);
  const pendingMicRef = useRef(false);
  // Bumped whenever the diary is wiped or switched; async work started before must not write after.
  const wipeEpochRef = useRef(0);
  const [diarySessionEpoch, setDiarySessionEpoch] = useState(0);
  const [diaryTransitionBusy, setDiaryTransitionBusy] = useState(false);
  const diaryTransition = useRef(false);
  const foregroundWrites = useRef(0);
  // Initialize the identity before subscribing to its durable-storage state.
  useState(getDeviceId);
  const identityPersisted = useSyncExternalStore(subscribeDeviceIdentity, isDeviceIdPersisted);
  const ownerWipesRef = useRef(new Map<string, string>());
  const captureWipeVersion = useCallback((owner: string) => JSON.stringify([
    ownerWipesRef.current.get(owner) || "", loadJSON<string>("aaj_capture_wipe:" + owner, ""),
  ]), []);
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
    const pending = all.filter((r) => !inFlightAudioRef.current.has(r.id));
    setPendingAudioCount(pending.length);
    setPendingAudioFiles(pending.map(({id, createdAt, owner, blocked}) => ({id, createdAt, owner, blocked})));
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
    if(owner===getDeviceId()){setPendingAudioCount(0);setPendingAudioFiles([]);}
    return setPendingLocalWipe(false,owner);
  }, []);

  const showSnapshot = useCallback(() => {
    const owner=getDeviceId();
    const hidden=new Set(getDeletedClientIds(owner));
    const local=getLocalEntries(owner);
    setEntries(snapshot.visible(local,samplesCleared(),embeddedSamples).filter(e=>!e.client_id || !hidden.has(e.client_id)));
    setPendingDeletionCount(getPendingDeletionIds(owner).length);
  },[snapshot]);
  useEffect(()=>{
    const onStorage=(event:StorageEvent)=>{
      const owner=getDeviceId();
      if(event.key!=="aaj_local_entries:"+owner && !event.key?.startsWith("aaj_deleted_client:"+encodeURIComponent(owner)+":"))return;
      for(const id of getDeletedClientIds()) snapshot.hideClient(id);
      showSnapshot();
    };
    window.addEventListener("storage",onStorage);
    return ()=>window.removeEventListener("storage",onStorage);
  },[showSnapshot,snapshot]);
  const applyDiaryWrite = useCallback(async (write:()=>Promise<DiaryEntry|{removedId:string}>)=>{
    if (diaryTransition.current) throw new ApiError(tNow("recoveryWaitForSave"), 409);
    const epoch=wipeEpochRef.current;
    foregroundWrites.current++;
    try {
      const result=await write();
      if(epoch!==wipeEpochRef.current)throw new ApiError("Diary changed during this save.",409);
      if(!("removedId" in result) && result.client_id && getDeletedClientIds().includes(result.client_id))
        throw new ApiError("This entry was deleted.",409);
      snapshot.confirm(result);showSnapshot();
    } catch(e) {
      if(epoch!==wipeEpochRef.current)throw new ApiError("Diary changed during this save.",409);
      throw e;
    } finally { foregroundWrites.current--; }
  },[snapshot,showSnapshot,tNow]);

  const resetSessionState = useCallback(() => {
    wipeEpochRef.current++;
    setDiarySessionEpoch(wipeEpochRef.current);
    pendingMicRef.current = false;
    captureDraft.reset();
    snapshot.reset();setEntries([]);setSelection(null);
    generationDeclinedRef.current = false;
    setPendingAudioCount(0);setPendingAudioFiles([]);setPendingDeletionCount(getPendingDeletionIds().length);privacyAfterRef.current=null;setPrivacyOpen(false);
    clearPrintArea();
  }, [snapshot, captureDraft]);

  const wipeLocalDiary = useCallback(async (owner:string): Promise<boolean> => {
    // Invalidate even captures from this owner that have not delivered their stop event.
    const marker = generateUuid();
    ownerWipesRef.current.set(owner, marker);
    // Also invalidate a late stop in another tab sharing the same local recording store.
    saveJSON("aaj_capture_wipe:" + owner, marker);
    if (owner===getDeviceId()) resetSessionState();
    setPendingLocalWipe(true,owner);
    return completePendingLocalWipe(owner);
  }, [completePendingLocalWipe, resetSessionState]);

  const fetchGeneration = useCallback(async () => {
    if (!ensureDeviceIdPersisted()) throw new ApiError(tNow("recoveryStorageBlocked"), 428);
    const epoch = wipeEpochRef.current;
    const {generation}=await aajApi.generation().catch(e=>{if(epoch!==wipeEpochRef.current)throw new ApiError("Diary changed.",409);throw e;});
    if(epoch!==wipeEpochRef.current)throw new ApiError("Diary changed.",409);
    rememberGeneration(generation);
    return generation;
  }, [tNow]);

  const reconcilePendingDeletes = useCallback(async (owner:string, epoch:number):Promise<boolean>=>{
    const current=()=>owner===getDeviceId() && epoch===wipeEpochRef.current && !hasPendingLocalWipe(owner);
    for(const id of getPendingDeletionIds(owner)){
      if(!current() || !ensureDeviceIdPersisted(owner))return false;
      try {
        const result=await aajApi.deleteEntryByClient(id);
        if(result.ok!==true || !confirmClientDeletion(id,owner))return false;
      }catch{return false;}
      if(!current())return false;
      snapshot.hideClient(id);showSnapshot();
    }
    return current();
  },[snapshot,showSnapshot]);

  /**
   * Upload the latest durable queue for the diary that scheduled the work.
   * A copied queue is only a list of candidates, never authority to dispatch.
   */
  const runLocalSync = useCallback(
    async (owner:string, epoch:number, onlyId?:string) => {
      const current=()=>owner===getDeviceId() && epoch===wipeEpochRef.current && !hasPendingLocalWipe(owner);
      if(!current() || !ensureDeviceIdPersisted(owner))return;
      const pick = () =>
        getLocalEntries(owner).filter((e) => (onlyId ? e.id === onlyId : !e._syncError));
      const patch = (id: string, clientId: string | undefined, next: Partial<DiaryEntry> | null) =>
        saveLocalEntries(
          getLocalEntries(owner).flatMap((e) => {
            if (e.id !== id || e.client_id !== clientId) return [e];
            return next ? [{ ...e, ...next }] : [];
          }),owner
        );
      try {
        if(!current() || !await reconcilePendingDeletes(owner,epoch) || !current())return;
        let queue = pick();
        if (!queue.length) return;
        for (const e of queue) {
          if (!e.client_id && !patch(e.id, undefined, { client_id: generateUuid() })) return;
        }
        queue=pick();
        if (queue.some((e) => e.delete_generation === undefined)) {
          if (onlyId || !generationDeclinedRef.current) {
            const generation = await fetchGeneration();
            if (!current()) return;
            if (window.confirm(tNow("offlineGenerationConfirm"))) {
              const keys = new Set(queue.map(e=>e.client_id));
              if(!saveLocalEntries(getLocalEntries(owner).map(e=>
                keys.has(e.client_id) && e.delete_generation === undefined
                  ? {...e,delete_generation:generation}:e),owner))return;
            } else {
              generationDeclinedRef.current = true;
            }
          }
        }
        let failed = false;
        for (const candidate of pick()) {
          if(!current())return;
          // Deletion/edit can occur while an earlier network request is pending.
          const item=pick().find(e=>e.id===candidate.id && e.client_id===candidate.client_id);
          if(!item?.client_id || item.delete_generation===undefined)continue;
          const client_id=item.client_id;
          const stillQueued=()=>getLocalEntries(owner).some(e=>e.id===item.id && e.client_id===client_id);
          try {
            if(!current() || !ensureDeviceIdPersisted(owner))return;
            const saved=await aajApi.createTextEntry({
              transcript:item.transcript,language:item.language,entry_date:item.entry_date,
              clean_copy:item.clean_copy,clean_corrections:item.clean_corrections,
              source:item.source==="dictate"?"dictate":"text",client_id,
              written_at:item.written_at||item.created_at,delete_generation:item.delete_generation,
            });
            if (!current()) return;
            if(!stillQueued())continue; // never acknowledge a removed/replaced row
            if(patch(item.id,client_id,null)) { snapshot.confirm(saved);showSnapshot(); }
          } catch (err) {
            if (!current()) return;
            if(!stillQueued())continue;
            if(err instanceof ApiError && err.status===410){
              // Another tab/device may have confirmed deletion of this key.
              if(deleteQueuedEntry(item,owner)){
                confirmClientDeletion(client_id,owner);
                snapshot.hideClient(client_id);showSnapshot();
              }
              continue;
            }
            if (isTransientError(err) || (err instanceof ApiError && err.status===428)) return;
            failed = true;
            patch(item.id, client_id, {
              _syncError: errorMessage(err, tNow("syncFailedTag")),
              ...(err instanceof ApiError && err.status === 409
                ? { delete_generation: undefined }
                : {}),
            });
          }
        }
        if (failed) showToast(tNow("syncFailedToast"));
      } catch {
        // offline; persistent deletion intent and queued work remain.
      }
    },
    [fetchGeneration, showSnapshot, snapshot, showToast, tNow, reconcilePendingDeletes]
  );

  /** Capture owner when scheduled, not when another diary finishes its sync. */
  const syncLocalEntries = useCallback(
    (onlyId?: string) => {
      const owner=getDeviceId(),epoch=wipeEpochRef.current;
      syncChainRef.current=syncChainRef.current.then(()=>runLocalSync(owner,epoch,onlyId));
      return syncChainRef.current;
    },
    [runLocalSync]
  );

  const refreshEntries = useCallback(async () => {
    const ticket=snapshot.startRefresh();setLoadingEntries(true);
    setPendingDeletionCount(getPendingDeletionIds().length);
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

  const captureSessionCurrent = useCallback((session: CaptureSession) =>
    canSendRecording(session.owner, session.epoch, wipeEpochRef.current) &&
    session.wipeVersion === captureWipeVersion(session.owner), [captureWipeVersion]);

  const startCaptureSession = useCallback((): CaptureSession | null => {
    const owner = getDeviceId();
    if (diaryTransition.current || !ensureDeviceIdPersisted(owner)) {
      showToast(tNow(diaryTransition.current ? "recoveryWaitForSave" : "recoveryStorageBlocked"));
      return null;
    }
    const createdAt = Date.now(), epoch = wipeEpochRef.current;
    const known = getKnownGeneration();
    // Resolve an unknown generation at capture start, not when the microphone stops.
    // apiFetch binds the current owner synchronously before its first await.
    const generation = known !== undefined ? Promise.resolve(known) :
      aajApi.generation().then(r => r.generation, () => undefined);
    return {owner, epoch, createdAt, entryDate: diaryDate(0), generation,
      wipeVersion: captureWipeVersion(owner)};
  }, [captureWipeVersion, showToast, tNow]);

  /** Keep the original diary assignment even if the MediaRecorder's stop event is delayed. */
  const submitRecording = useCallback(
    async (res: RecordingResult, session: CaptureSession): Promise<RecordingOutcome> => {
      if (res.durationMs < MIN_REC_MS || res.blob.size < MIN_BLOB_BYTES) {
        return { status: "rejected", message: t("noAudio") };
      }
      const invalidated = () => session.wipeVersion !== captureWipeVersion(session.owner) ||
        hasPendingLocalWipe(session.owner);
      const gone = () => !captureSessionCurrent(session);
      if (invalidated()) return {status:"discarded"};
      const {owner, epoch, createdAt, entryDate} = session;
      const rec: PendingAudioRecord = {
        id: generateUuid(), owner, blob: res.blob, durationMs: res.durationMs,
        createdAt, writtenAt: new Date(createdAt).toISOString(), entryDate,
      };
      const note = (patch: Record<string, unknown>) => {
        if (!gone()) saveJSON("aaj_last_recording", {
          size: rec.blob.size, durationMs: Math.round(rec.durationMs), at: createdAt, ...patch,
        });
      };
      note({});
      inFlightAudioRef.current.add(rec.id);
      let stored = false;
      const drop = () => idbDelete(rec.id, owner).catch(() => {});
      const store = async () => {
        try {
          if (invalidated()) return;
          await idbPut(rec);
          stored = true;
          if (invalidated()) { await drop(); stored = false; }
        } catch {
          // The upload or a user-initiated download of this copy may be the only recovery.
        }
      };
      const interrupted = async (): Promise<RecordingOutcome> => {
        if (invalidated()) { await drop(); return {status:"discarded"}; }
        return stored ? {status:"queued",message:t("pendingPriorDiary")} :
          {status:"rejected",message:t("audioNotStored")};
      };
      try {
        await store();
        if (invalidated()) return interrupted();
        const generation = await session.generation;
        if (invalidated()) return interrupted();
        if (stored && generation !== rec.generation) {
          rec.generation = generation;
          await store();
        }
        if (gone()) return interrupted();
        if (generation === undefined) return stored
          ? {status:"queued",message:t("pendingKept")} : {status:"rejected",message:t("audioNotStored")};
        await uploadRecording(rec, generation, epoch);
        await drop();
        note({status:200,error:""});
        return {status:"saved"};
      } catch (err) {
        const reason = errorMessage(err, "");
        note({status:err instanceof ApiError ? err.status : 0,error:reason || "network error"});
        if (gone()) return interrupted();
        if (!stored) return {status:"rejected",message:[reason,t("audioNotStored")].filter(Boolean).join(" ")};
        // Refusals do not prove the local recording is worthless. Preserve it, but
        // do not resubmit permanent validation errors or a known stale generation.
        const status = err instanceof ApiError ? err.status : 0;
        if (status === 409 || status === 413 || status === 422) {
          rec.blocked = true;
          await store();
        }
        return {status:"queued",message:[reason,t(rec.blocked ? "pendingAudioBlocked" : "pendingKept")].filter(Boolean).join(" ")};
      } finally {
        inFlightAudioRef.current.delete(rec.id);
        await refreshPendingAudioCount();
      }
    },
    [captureSessionCurrent, captureWipeVersion, refreshPendingAudioCount, t, uploadRecording]
  );

  const retryPendingAudio = useCallback(async () => {
    if (retryingRef.current) return;
    retryingRef.current = true;
    const epoch = wipeEpochRef.current, owner = getDeviceId(), wipeVersion = captureWipeVersion(owner);
    const gone = () => epoch !== wipeEpochRef.current || getDeviceId() !== owner ||
      wipeVersion !== captureWipeVersion(owner);
    let uploaded = 0;
    let problem = "";
    try {
      if (!(await completePendingLocalWipe(owner)) || gone()) return;
      const items = (await idbAll(owner)).filter((r) => !r.blocked && !inFlightAudioRef.current.has(r.id));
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
            if (gone()) return;
            if (rec.generation === undefined) {
              rec.generation = generation;
              await idbPut(rec).catch(() => {});
            }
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
          // Retain recordings when a server refuses them, even 413/422. Do not
          // re-stamp old known generations after a deletion or send them repeatedly.
          if (status === 409 || status === 413 || status === 422) {
            await idbPut({...rec, blocked:true}).catch(() => {});
            if (gone()) {
              if (wipeVersion !== captureWipeVersion(owner)) await idbDelete(rec.id, owner).catch(() => {});
              return;
            }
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
    captureWipeVersion,
    completePendingLocalWipe,
    fetchGeneration,
    refreshPendingAudioCount,
    refreshEntries,
    showToast,
    t,
    uploadRecording,
  ]);

  const downloadPendingAudio = useCallback(async (id: string, owner: string) => {
    const epoch = wipeEpochRef.current;
    if (owner !== getDeviceId()) return;
    const record = (await idbAll(owner)).find(rec => rec.id === id);
    if (!record || owner !== getDeviceId() || epoch !== wipeEpochRef.current || hasPendingLocalWipe(owner)) return;
    const href = URL.createObjectURL(record.blob);
    const link = document.createElement("a");
    link.href = href;
    link.download = "aaj-" + record.entryDate + "-" + new Date(record.createdAt).getTime() + "-" + audioFilename(record.blob.type);
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(href), 30_000);
  }, []);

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
    if (!ensureDeviceIdPersisted() || diaryTransition.current || !saveLocalEntries([entry, ...getLocalEntries()])) return null;
    setEntries((prev) => [entry, ...prev]);
    return entry;
  }, []);

  const updateLocalEntry = useCallback(
    (id: string, transcript: string, language: string) => {
      const ok=replaceQueuedEntry(id,{
        transcript,language,title:transcript.slice(0,48),summary:transcript.slice(0,140),
        clean_copy:undefined,clean_corrections:[],
        client_id:generateUuid(),_syncError:undefined,
      });
      if(ok) {
        for(const id of getDeletedClientIds()) snapshot.hideClient(id);
        showSnapshot();
        void reconcilePendingDeletes(getDeviceId(),wipeEpochRef.current);
      }
      return ok;
    },[showSnapshot,snapshot,reconcilePendingDeletes]
  );

  const deleteDiaryEntry = useCallback(async (entry:DiaryEntry):Promise<"deleted"|"pending">=>{
    const owner=getDeviceId(),epoch=wipeEpochRef.current;
    if(entry.is_sample || (!entry.is_local && !entry.client_id)){
      // Old remote entries lack an idempotency key; ordinary numeric delete suffices.
      await applyDiaryWrite(async()=>{
        try{await aajApi.deleteEntry(entry.id);}
        catch(err){if(!(err instanceof ApiError && err.status===404))throw err;}
        return {removedId:entry.id};
      });
      if(owner===getDeviceId()&&epoch===wipeEpochRef.current){setSelection(null);showToast(tNow("deleteDone"));}
      return "deleted";
    }
    // Durable intent first. If storage denies it, leave the entry visibly intact.
    if(!deleteQueuedEntry(entry,owner))throw new Error(tNow("genericError"));
    for(const id of getDeletedClientIds(owner)) snapshot.hideClient(id);
    showSnapshot();setSelection(null);
    const done=await reconcilePendingDeletes(owner,epoch);
    if(owner===getDeviceId()&&epoch===wipeEpochRef.current)showToast(tNow(done?"deleteDone":"deletePending"));
    return done?"deleted":"pending";
  },[applyDiaryWrite,showSnapshot,snapshot,tNow,reconcilePendingDeletes,showToast]);

  const retryLocalEntry = useCallback(
    async (id: string) => {
      await syncLocalEntries(id);
      await refreshEntries();
    },
    [refreshEntries, syncLocalEntries]
  );

  const beginDiaryTransition = useCallback(() => {
    if (diaryTransition.current || captureDraft.read().saving || foregroundWrites.current ||
        inFlightAudioRef.current.size || retryingRef.current) {
      throw new Error(tNow("recoveryWaitForSave"));
    }
    diaryTransition.current = true;
    setDiaryTransitionBusy(true);
  }, [captureDraft, tNow]);

  const finishDiaryTransition = useCallback(() => {
    diaryTransition.current = false;
    setDiaryTransitionBusy(false);
  }, []);

  const deleteAllLocalAndRemote = useCallback(async (owner: string, epoch: number) => {
    // Never use a confirmation that was armed in another diary or before a wipe.
    if (owner !== getDeviceId() || epoch !== wipeEpochRef.current) throw new Error(tNow("recoveryWaitForSave"));
    beginDiaryTransition();
    try {
      // Remote first. If it fails, every unsynced entry remains on this device.
      const { generation } = await aajApi.deleteAllEntries();
      clearLetterReceipts(false, owner);
      const wiped = await wipeLocalDiary(owner);
      if(owner===getDeviceId()){rememberGeneration(generation);await refreshEntries();}
      if (!wiped) throw new Error(tNow("deleteAllFailed"));
    } finally { finishDiaryTransition(); }
  }, [beginDiaryTransition, finishDiaryTransition, refreshEntries, tNow, wipeLocalDiary]);

  const restoreDeviceId = useCallback(async (nextId: string) => {
    beginDiaryTransition();
    try {
      if (getDeviceId() !== nextId) {
        if (captureDraft.hasWork() && !window.confirm(tNow("recoveryDiscardDraft"))) return false;
        // Switching is not deletion. Queues stay with the old diary.
        try { setDeviceId(nextId); } catch { throw new Error(tNow("recoveryStoreFailed")); }
        resetSessionState();
      } else if (!ensureDeviceIdPersisted(nextId)) {
        throw new Error(tNow("recoveryStoreFailed"));
      }
      await refreshAll(true);
      return true;
    } finally { finishDiaryTransition(); }
  }, [beginDiaryTransition, captureDraft, finishDiaryTransition, refreshAll, resetSessionState, tNow]);

  const retryIdentityPersistence = useCallback(() => {
    showToast(tNow(ensureDeviceIdPersisted() ? "recoveryCodeStored" : "recoveryStorageBlocked"));
  }, [showToast, tNow]);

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
    pendingAudioFiles,
    downloadPendingAudio,
    retryPendingAudio,
    discardPendingAudio,
    submitRecording,
    startCaptureSession, captureSessionCurrent,
    refreshAll,
    refreshEntries,
    deleteAllLocalAndRemote,
    restoreDeviceId,
    diarySessionEpoch,
    diaryTransitionBusy,
    identityPersisted,
    retryIdentityPersistence,
    clearSamples,
    restoreSamples,
    saveLocalOfflineEntry,
    updateLocalEntry,
    deleteDiaryEntry, pendingDeletionCount,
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
