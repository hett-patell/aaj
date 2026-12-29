import React, { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import {
  Camera,
  Check,
  ChevronDown,
  Flame,
  Keyboard,
  Languages,
  Mic,
  RefreshCw,
  Sparkles,
  Square,
  Upload,
} from "lucide-react";
import { useAaj, type CaptureSession } from "../context/AajContext";
import { aajApi, ApiError, errorMessage, isTransientError } from "../api/client";
import { computeStreak, diaryDate, fmtDate, greetingKey } from "../utils/dates";
import { MOODS, moodOf } from "../utils/entries";
import { playRecordTap, playSaveChime } from "../utils/sounds";
import { BlurText } from "./bits/BlurText";
import { ClickSpark } from "./bits/ClickSpark";
import { Counter } from "./bits/Counter";
import { Magnet } from "./bits/Magnet";
import { getPromptText } from "../data/prompts";
import {
  API_LANG_OPTIONS,
  isDevanagariDominant,
  typedEntryLanguage,
} from "../data/languages";
import {
  audioFilename,
  fmtAudioTime,
  MAX_DICTATE_SECONDS,
  MAX_REC_SECONDS,
  MIN_BLOB_BYTES,
  MIN_REC_MS,
  startAudioRecording,
  type ActiveRecording,
  type RecordingResult,
} from "../utils/audio";
import { generateUuid } from "../utils/storage";
import type { PhotoPreviewResponse } from "../types/aaj";

type CaptureTab = "none" | "type" | "dictate" | "photo" | "dub";
type SaveStep = null | "listening" | "understanding" | "saved";

const MAX_PHOTO_BYTES = 8 * 1024 * 1024;
const MAX_DUB_BYTES = 4 * 1024 * 1024;
// Each status check costs one unit of the daily limit, so poll slowly.
const DUB_POLL_MS = 10_000;
const DUB_POLL_LIMIT = 24;

function micErrorMessage(err: unknown, t: (key: string) => string): string {
  const name = err instanceof Error ? err.name : "";
  if (name === "NotAllowedError" || name === "SecurityError") return t("micDenied");
  if (name === "NotFoundError") return t("noMic");
  return err instanceof Error && err.message ? err.message : "Could not access microphone.";
}

export const VoiceRecorderStage: React.FC = () => {
  const {
    lang,
    t,
    entries,
    hasOnlySamples,
    prompts,
    promptIdx,
    nextPrompt,
    health, offline, hasSarvamKey,
    ensurePrivacy,
    refreshEntries, applyDiaryWrite,
    showToast,
    submitRecording, captureDraft, startCaptureSession, captureSessionCurrent,
    saveLocalOfflineEntry,
    fetchGeneration,
    recordingSignal,
    consumePendingMic,
  } = useAaj();

  const [recording, setRecording] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [levels, setLevels] = useState<number[]>(() => Array(20).fill(0.18));
  const [saveStep, setSaveStep] = useState<SaveStep>(null);
  const [micMsg, setMicMsg] = useState("");
  const recRef = useRef<ActiveRecording | null>(null);
  const recordingSessionRef = useRef<CaptureSession | null>(null);
  // Covers the gap while the browser is still opening the mic (permission prompt etc.).
  const [micStarting, setMicStarting] = useState(false);
  const micBusyRef = useRef(false);
  const mountedRef = useRef(true);

  const draftState = useSyncExternalStore(captureDraft.subscribe, captureDraft.read, captureDraft.read);
  const { text: typedText, devaLang, saving: savingTyped, cleanCopy, corrections: dictateCorrections, note: dictateNote } = draftState;

  // Secondary capture tray
  const [activeTab, setActiveTab] = useState<CaptureTab>(() => captureDraft.hasWork() ? "type" : "none");
  const [otherWaysOpen, setOtherWaysOpen] = useState(captureDraft.hasWork);

  // Dictation output shares the typed draft.
  const [dictating, setDictating] = useState(false);
  const [dictateMsg, setDictateMsg] = useState("");
  const [dictateElapsed, setDictateElapsed] = useState(0);
  const [dictateBusy, setDictateBusy] = useState(false);
  const dictateRecRef = useRef<ActiveRecording | null>(null);
  const dictateSessionRef = useRef<CaptureSession | null>(null);

  // Photo OCR state
  const [photoLang, setPhotoLang] = useState("gu-IN");
  const [photoReading, setPhotoReading] = useState(false);
  const [photoPreview, setPhotoPreview] = useState<PhotoPreviewResponse | null>(null);
  const [photoEditText, setPhotoEditText] = useState("");
  const [photoSaving, setPhotoSaving] = useState(false);
  const [photoMsg, setPhotoMsg] = useState("");
  // One identity per scanned page, so retrying Confirm can't save it twice.
  const photoIdRef = useRef({ client_id: "", written_at: "", entry_date: "" });

  // Dubbing state (feature-flagged)
  const [dubFile, setDubFile] = useState<File | null>(null);
  const [dubSrc, setDubSrc] = useState("en-IN");
  const [dubDst, setDubDst] = useState("gu-IN");
  const [dubConsent, setDubConsent] = useState(false);
  const [dubBusy, setDubBusy] = useState(false);
  const [dubMsg, setDubMsg] = useState("");
  const [dubUrl, setDubUrl] = useState<string | null>(null);
  const [dubJobId, setDubJobId] = useState<string | null>(null);

  const streak = computeStreak(entries);
  const currentPrompt = prompts[promptIdx] ? getPromptText(prompts[promptIdx], lang) : "";
  const showDevaPicker = isDevanagariDominant(typedText);
  const dubEnabled = Boolean(health?.features?.dub);
  const dictateEnabled = health?.features?.dictate !== false;
  const photoEnabled = health?.features?.document_ai !== false;
  const micDisabled = micStarting || saveStep === "understanding" || dictating || dictateBusy;

  // These two captures are component-local. Never silently abandon an unfinished dictation
  // or reviewed OCR. The main mic deliberately auto-finishes on in-app navigation instead.
  const warnCaptureLeave = dictating || dictateBusy || photoReading || Boolean(photoPreview);
  const warnTabClose = warnCaptureLeave || recording || micStarting;
  useEffect(() => {
    if (!warnTabClose) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [warnTabClose]);

  // 7-day rhythm strip (trailing 7 diary days ending today)
  const rhythmDays = useMemo(() => {
    const pool = hasOnlySamples ? entries : entries.filter((e) => !e.is_sample);
    const byDate = new Map<string, (typeof entries)[number]>();
    for (const e of pool) {
      if (!byDate.has(e.entry_date)) byDate.set(e.entry_date, e);
    }
    return Array.from({ length: 7 }, (_, i) => {
      const offset = i - 6;
      const iso = diaryDate(offset);
      const entry = byDate.get(iso);
      const mood = entry ? moodOf(entry) : null;
      return {
        iso,
        isToday: offset === 0,
        label: fmtDate(iso, lang, { weekday: "narrow" }),
        fullDate: fmtDate(iso, lang, { weekday: "short", day: "numeric", month: "short" }),
        mood,
      };
    });
  }, [entries, hasOnlySamples, lang]);

  const finishMainRecording = async (res: RecordingResult, session: CaptureSession) => {
    recRef.current = null;
    micBusyRef.current = true;
    setRecording(false);
    setSaveStep("understanding");
    setMicMsg("");
    if (res.interrupted) showToast(t("interrupted"));
    try {
      const outcome = await submitRecording(res, session);
      if (outcome.status === "saved") {
        setSaveStep("saved");
        playSaveChime();
        await refreshEntries();
        showToast(t("entrySaved") || "Saved to today's diary");
        window.setTimeout(() => setSaveStep((s) => (s === "saved" ? null : s)), 1600);
      } else {
        setSaveStep(null);
        const msg = outcome.message || "";
        setMicMsg(msg);
        // The stage may be gone (the user moved to another screen): still tell them.
        if (msg && !mountedRef.current) showToast(msg);
      }
    } finally {
      micBusyRef.current = false;
    }
  };

  const toggleMainRecording = async () => {
    if (recRef.current) {
      const handle = recRef.current;
      recRef.current = null;
      micBusyRef.current = true; // a second tap while the tail flushes must not start again
      const session = recordingSessionRef.current;
      if (session) await finishMainRecording(await handle.stop(), session);
      else handle.cancel();
      return;
    }
    if (micBusyRef.current || dictateRecRef.current) return;
    if (!offline && navigator.onLine!==false && health && (health.demo_kill_switch || (health.sarvam_configured===false && !(hasSarvamKey && health.byok_enabled!==false)))) {
      setMicMsg(t(health.demo_kill_switch?"voicePaused":"byokBannerText"));
      setActiveTab("type"); return; // no microphone permission for unavailable online transcription
    }

    ensurePrivacy(async () => {
      if (micBusyRef.current || recRef.current || !mountedRef.current) return;
      micBusyRef.current = true;
      setMicStarting(true);
      setMicMsg("");
      setElapsed(0);
      // Before capture starts, so the tap isn't part of the recording.
      playRecordTap();
      const session = startCaptureSession();
      if (!session) { micBusyRef.current=false; setMicStarting(false); return; }
      recordingSessionRef.current = session;
      try {
        const handle = await startAudioRecording({
          maxSeconds: MAX_REC_SECONDS,
          onTick: (sec) => setElapsed(sec),
          onLevels: (bars) => setLevels(bars),
          onAutoStop: (res) => void finishMainRecording(res, session),
        });
        if (!mountedRef.current || !captureSessionCurrent(session)) {
          handle.cancel();
          return;
        }
        recRef.current = handle;
        setRecording(true);
        setSaveStep("listening");
      } catch (err) {
        setMicMsg(micErrorMessage(err, t));
      } finally {
        micBusyRef.current = false;
        setMicStarting(false);
      }
    });
  };

  // Runs on mount too, so the dock mic works from any screen.
  useEffect(() => {
    if (consumePendingMic()) void toggleMainRecording();
  }, [recordingSignal]);

  const finishMainRef = useRef(finishMainRecording);
  finishMainRef.current = finishMainRecording;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      // Leaving the screen mid-sentence saves what was said rather than dropping it.
      const handle = recRef.current;
      recRef.current = null;
      const session = recordingSessionRef.current;
      if (handle && session) void handle.stop().then((res) => finishMainRef.current(res, session));
      else handle?.cancel();
      dictateRecRef.current?.cancel();
      dictateRecRef.current = null;
    };
  }, []);

  const handleTypedSubmit = async (ev: React.FormEvent) => {
    ev.preventDefault();
    const submitted = captureDraft.read();
    const text = submitted.text.trim();
    if (!text || submitted.saving) return;
    ensurePrivacy(async () => {
      const ticket = captureDraft.begin(submitted);
      if (!ticket) return;
      let saved = false;
      const draft = {
        language: typedEntryLanguage(text, submitted.devaLang),
        clean_copy: submitted.cleanCopy.trim() || undefined,
        clean_corrections: submitted.cleanCopy.trim() ? submitted.corrections : [],
        source: submitted.fromDictate ? ("dictate" as const) : ("text" as const),
        client_id: generateUuid(),
        written_at: new Date().toISOString(),
        entry_date: diaryDate(0),
      };
      try {
        const delete_generation = await fetchGeneration();
        if (!captureDraft.isCurrent(ticket)) return;
        await applyDiaryWrite(()=>aajApi.createTextEntry({transcript:text,...draft,delete_generation}));
        if (!captureDraft.isCurrent(ticket)) return;
        saved = true;
        playSaveChime();
        showToast(t("entrySaved") || "Saved to today's diary");
        await refreshEntries();
      } catch (err) {
        if (!captureDraft.isCurrent(ticket)) return;
        if (!isTransientError(err)) {
          showToast(errorMessage(err, t("genericError")));
        } else if (saveLocalOfflineEntry(text, draft)) {
          saved = true;
          showToast(t("savedOnPhone"));
        } else {
          showToast(t("captureStorageFull"));
        }
      } finally {
        if (captureDraft.finish(ticket, saved) && saved && mountedRef.current) setActiveTab("none");
      }
    });
  };

  const finishDictate = async (res: RecordingResult) => {
    dictateRecRef.current = null;
    setDictating(false);
    if (!mountedRef.current) return;
    if (res.durationMs < MIN_REC_MS || res.blob.size < MIN_BLOB_BYTES) {
      setDictateMsg(t("noAudio"));
      return;
    }
    const session = dictateSessionRef.current;
    if (!session || !captureSessionCurrent(session)) return;
    const epoch = captureDraft.epoch;
    setDictateBusy(true);
    setDictateMsg(t("dictateProcessing"));
    try {
      const form = new FormData();
      form.append("audio", res.blob, audioFilename(res.mimeType));
      form.append("duration_ms", String(Math.round(res.durationMs)));
      const data = await aajApi.dictateAudio(form);
      // Exact words go in the box. Without them the edited text is only a draft to check.
      const exact = data.verbatim_available;
      if (!captureSessionCurrent(session) || epoch !== captureDraft.epoch || captureDraft.read().saving) return;
      if (captureDraft.hasWork() && (!mountedRef.current || !window.confirm(t("dictateReplaceDraft")))) return;
      captureDraft.edit({
        text: exact ? data.transcript : data.clean_copy,
        cleanCopy: exact ? data.clean_copy : "",
        corrections: exact ? data.corrections : [],
        note: !exact ? data.degraded || t("dictateDegraded") : data.degraded ? t("dictateDegraded") : t("dictateNote"),
        devaLang: data.language === "mr-IN" ? "mr-IN" : "hi-IN",
        fromDictate: true,
      });
      setDictateMsg("");
      setActiveTab("type");
    } catch (err) {
      setDictateMsg(errorMessage(err, t("genericError")));
    } finally {
      setDictateBusy(false);
    }
  };

  const toggleDictate = async () => {
    if (dictateRecRef.current) {
      const handle = dictateRecRef.current;
      dictateRecRef.current = null;
      micBusyRef.current = true;
      const res = await handle.stop();
      micBusyRef.current = false;
      await finishDictate(res);
      return;
    }
    if (micBusyRef.current || recRef.current || dictateBusy) return;

    ensurePrivacy(async () => {
      if (micBusyRef.current || !mountedRef.current) return;
      micBusyRef.current = true;
      setMicStarting(true);
      setDictateMsg("");
      setDictateElapsed(0);
      const session = startCaptureSession();
      if (!session) { micBusyRef.current=false; setMicStarting(false); return; }
      dictateSessionRef.current = session;
      try {
        const handle = await startAudioRecording({
          maxSeconds: MAX_DICTATE_SECONDS,
          onTick: (sec) => setDictateElapsed(sec),
          onAutoStop: (res) => void finishDictate(res),
        });
        if (!mountedRef.current || !captureSessionCurrent(session)) {
          handle.cancel();
          return;
        }
        dictateRecRef.current = handle;
        setDictating(true);
      } catch (err) {
        setDictateMsg(micErrorMessage(err, t));
      } finally {
        micBusyRef.current = false;
        setMicStarting(false);
      }
    });
  };

  const handlePhotoChange = async (ev: React.ChangeEvent<HTMLInputElement>) => {
    const file = ev.target.files?.[0];
    ev.target.value = "";
    if (!file || photoReading || photoSaving) return;
    if (file.size > MAX_PHOTO_BYTES) {
      setPhotoMsg(t("photoTooBig"));
      return;
    }
    ensurePrivacy(async () => {
      setPhotoReading(true);
      setPhotoMsg(t("photoReading"));
      const session = startCaptureSession();
      if (!session) { setPhotoReading(false); setPhotoMsg(""); return; }
      try {
        const generation = await session.generation;
        if (!mountedRef.current || !captureSessionCurrent(session)) return;
        if (generation === undefined) throw new Error(t("genericError"));
        const res = await aajApi.photoPreview({
          photo: file,
          language: photoLang,
          delete_generation: generation,
        });
        if (!mountedRef.current || !captureSessionCurrent(session)) return;
        if (photoPreview && !window.confirm(t("photoReplaceConfirm"))) { setPhotoMsg(""); return; }
        photoIdRef.current = {
          client_id: generateUuid(),
          written_at: new Date().toISOString(),
          entry_date: diaryDate(0),
        };
        setPhotoPreview(res);
        setPhotoEditText(res.text || "");
        setPhotoMsg("");
      } catch (err) {
        setPhotoMsg(errorMessage(err, "Could not read that image. Check your connection and try again."));
      } finally {
        setPhotoReading(false);
      }
    });
  };

  const handlePhotoConfirm = async () => {
    if (!photoPreview || !photoEditText.trim() || photoSaving || photoReading) return;
    setPhotoSaving(true);
    setPhotoMsg("");
    try {
      await applyDiaryWrite(()=>aajApi.photoConfirm({
        preview_token: photoPreview.preview_token,
        delete_generation: photoPreview.delete_generation,
        transcript: photoEditText.trim(),
        language: photoPreview.language || photoLang,
        ...photoIdRef.current,
      }));
      setPhotoPreview(null);
      setPhotoEditText("");
      setActiveTab("none");
      playSaveChime();
      await refreshEntries();
      showToast(t("entrySaved") || "Saved handwritten entry");
    } catch (err) {
      setPhotoMsg(errorMessage(err, "Could not save this page. Check your connection and try again."));
    } finally {
      setPhotoSaving(false);
    }
  };

  /** Poll a dubbing job until it settles, the time limit passes, or the user leaves. */
  const pollDub = async (jobId: string) => {
    setDubMsg("Dubbing in progress. This can take a few minutes…");
    for (let i = 0; i < DUB_POLL_LIMIT; i++) {
      await new Promise((r) => window.setTimeout(r, DUB_POLL_MS));
      if (!mountedRef.current) return;
      let status: Awaited<ReturnType<typeof aajApi.dubStatus>>;
      try {
        status = await aajApi.dubStatus(jobId);
      } catch (err) {
        // A blip is fine; a refusal or the daily limit is not worth hammering.
        if (isTransientError(err) && !(err instanceof ApiError && err.status === 429)) continue;
        throw err;
      }
      if (!mountedRef.current) return;
      if (status.status === "completed" || status.status === "partially_completed") {
        if (status.download_url) {
          setDubUrl(status.download_url);
          setDubMsg("Ready to listen or download.");
          setDubJobId(null);
          return;
        }
        continue; // finished, but the audio export isn't ready yet
      }
      if (["failed", "error", "cancelled", "canceled"].includes(status.status)) {
        setDubJobId(null);
        throw new Error(status.error || "Dubbing failed. Please try another recording.");
      }
    }
    setDubMsg("This is taking longer than usual. You can check again in a minute.");
  };

  const runDub = async (work: () => Promise<void>) => {
    setDubBusy(true);
    try {
      await work();
    } catch (err) {
      setDubMsg(err instanceof Error ? err.message : "Could not dub recording.");
    } finally {
      setDubBusy(false);
    }
  };

  const dubSameLang = dubSrc === dubDst;

  const handleDub = async () => {
    if (!dubFile || !dubConsent || dubBusy || dubSameLang) return;
    if (dubFile.size > MAX_DUB_BYTES) {
      setDubMsg("That recording is larger than 4MB. Please choose a shorter one.");
      return;
    }
    ensurePrivacy(() => {
      void runDub(async () => {
        setDubMsg("Uploading recording for dubbing…");
        setDubUrl(null);
        setDubJobId(null);
        const form = new FormData();
        form.append("audio", dubFile, dubFile.name);
        form.append("source_lang", dubSrc);
        form.append("target_lang", dubDst);
        form.append("consent", "true");
        const start = await aajApi.dubStart(form);
        setDubJobId(start.job_id);
        await pollDub(start.job_id);
      });
    });
  };

  // SVG progress circle math
  const radius = 56;
  const circumference = 2 * Math.PI * radius;
  const progress = Math.min(1, elapsed / MAX_REC_SECONDS);
  const dashOffset = circumference * (1 - progress);

  return (
    <section
      className="capture-stage rounded-3xl border surface-sheet"
      aria-labelledby="todayTitle"
      data-capture-leave={warnCaptureLeave ? t("captureLeave") : undefined}
      data-busy={
        micStarting || recording || saveStep === "understanding" || dictating || dictateBusy ||
        savingTyped || photoReading || photoSaving || photoPreview !== null || dubBusy
      }
    >
      {/* Top date + greeting + streak */}
      <div className="capture-header flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="editorial-kicker mb-1.5">
            {fmtDate(diaryDate(0), lang)}
          </p>
          <h1
            id="todayTitle"
            className="font-serif-editorial text-[2.1rem] sm:text-[2.65rem] leading-tight font-normal tracking-tight"
            style={{ color: "var(--ink)" }}
          >
            <BlurText text={t(greetingKey())} delay={30} />
          </h1>
          <p className="mt-1 text-sm sm:text-base max-w-[52ch]" style={{ color: "var(--ink-soft)" }}>
            {t("heroLede")}
          </p>
        </div>

        {streak > 0 && (
          <ClickSpark sparkColor="var(--warm)" sparkCount={6} sparkRadius={18}>
            <div
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-semibold border cursor-default select-none"
              style={{
                backgroundColor: "var(--warm-soft)",
                borderColor: "color-mix(in srgb, var(--warm) 30%, transparent)",
                color: "var(--warm-text)",
              }}
            >
              <Flame className="w-3.5 h-3.5" />
              <Counter value={streak} className="font-semibold" />
              <span>{hasOnlySamples && `${t("sampleTag")} · `}{t("statStreak")}</span>
            </div>
          </ClickSpark>
        )}
      </div>

      {/* 7-Day Rhythm Strip Widget */}
      <div
        className="mt-4 capture-rhythm inline-flex flex-wrap items-center gap-1 rounded-full border surface-well px-2.5 py-1"
        role="group"
        aria-label={`${hasOnlySamples ? `${t("sampleTag")} · ` : ""}${t("moodTitle")}`}
      >
        {hasOnlySamples && <span className="text-[10px] font-semibold mr-1" style={{ color: "var(--warm-text)" }}>{t("sampleTag")}</span>}
        {rhythmDays.map((d) => {
          const title = d.mood
            ? `${d.fullDate} — ${t(MOODS[d.mood].labelKey)}`
            : `${d.fullDate} — ${t("calEmptyDay")}`;
          return (
            <div
              key={d.iso}
              role="img"
              title={title}
              aria-label={title}
              className="flex items-center gap-1.5 px-1.5 py-0.5 rounded-full text-[11px] font-medium"
              style={
                d.isToday
                  ? {
                      backgroundColor: "var(--surface)",
                      boxShadow: "0 0 0 1.5px var(--warm)",
                      color: "var(--ink)",
                    }
                  : { color: "var(--ink-faint)" }
              }
            >
              <span>{d.label}</span>
              <span
                className={`w-2 h-2 rounded-full ${d.mood ? `mood-bar-${d.mood}` : ""}`}
                style={
                  d.mood
                    ? undefined
                    : {
                        border: "1.5px solid var(--border-strong)",
                        backgroundColor: "transparent",
                      }
                }
                aria-hidden="true"
              />
            </div>
          );
        })}
      </div>

      {/* Centerpiece: The Tactile Sindoor Voice Instrument */}
      <div className="capture-instrument flex flex-col items-center text-center">
        <div className="capture-orb relative flex items-center justify-center">
          {/* Slow breathing warm brass halo when idle */}
          {!recording && saveStep !== "saved" && (
            <span
              className="voice-orb-idle-halo absolute inset-2 rounded-full pointer-events-none"
              style={{ background: "radial-gradient(circle, var(--orb-halo) 0%, transparent 72%)" }}
              aria-hidden="true"
            />
          )}

          {recording && (
            <span
              className="voice-orb-pulse absolute inset-0 rounded-full"
              style={{ backgroundColor: "var(--record-soft)" }}
              aria-hidden="true"
            />
          )}

          {/* Radial timer ring */}
          <svg className="absolute inset-0 w-full h-full -rotate-90 pointer-events-none" viewBox="0 0 128 128" aria-hidden="true">
            <circle
              cx="64"
              cy="64"
              r={radius}
              fill="none"
              stroke="var(--border)"
              strokeWidth="2.5"
            />
            <circle
              cx="64"
              cy="64"
              r={radius}
              fill="none"
              stroke={saveStep === "saved" ? "var(--sage)" : "var(--record)"}
              strokeWidth="3.5"
              strokeLinecap="round"
              strokeDasharray={circumference}
              strokeDashoffset={recording ? dashOffset : saveStep === "saved" ? 0 : circumference}
              style={{ transition: "stroke-dashoffset 180ms linear, stroke 200ms ease" }}
            />
          </svg>

          <Magnet padding={48} magnetStrength={4} disabled={recording}>
            <button
              id="micBtn"
              type="button"
              onClick={toggleMainRecording}
              disabled={micDisabled}
              aria-pressed={recording}
              aria-label={t(recording ? "micStop" : "micAria")}
              className="capture-mic relative z-10 rounded-full flex flex-col items-center justify-center gap-1 transition-transform active:scale-95 cursor-pointer disabled:cursor-default disabled:opacity-70"
              style={{
                background: saveStep === "saved" ? "var(--sage)" : "var(--orb-grad)",
                boxShadow: saveStep === "saved" ? "var(--shadow-subtle)" : "var(--orb-shadow)",
                color: "#FFFFFF",
              }}
            >
              {saveStep === "saved" ? (
                <Check className="w-8 h-8" strokeWidth={2.5} />
              ) : recording ? (
                <Square className="w-6 h-6 fill-current" />
              ) : (
                <Mic className="w-9 h-9" strokeWidth={1.75} />
              )}
              <span className="text-[11px] font-semibold tracking-tight tabular-nums">
                {recording ? fmtAudioTime(elapsed) : saveStep === "saved" ? t("stepSaved") : t("micTap") || "Speak"}
              </span>
            </button>
          </Magnet>
        </div>

        {/* Live acoustic waveform bars when recording */}
        {recording && (
          <div className="mt-4 h-9 flex items-center justify-center gap-1.5" aria-hidden="true">
            {levels.map((lv, i) => (
              <span
                key={i}
                className="w-1.5 rounded-full transition-[height] duration-100 ease-out"
                style={{
                  height: `${Math.max(5, Math.round(lv * 32))}px`,
                  background: "var(--orb-grad)",
                  opacity: 0.9,
                }}
              />
            ))}
          </div>
        )}

        {/* 3-step live progress indicator */}
        {saveStep && (
          <ol className="mt-4 flex items-center gap-4 text-xs font-medium" aria-live="polite">
            {(["listening", "understanding", "saved"] as const).map((step) => {
              const active = saveStep === step;
              // "Saved" is an end state, so it is done as soon as it is reached.
              const done =
                saveStep === "saved" ||
                (step === "listening" && saveStep !== "listening");
              return (
                <li
                  key={step}
                  className="flex items-center gap-1.5"
                  style={{ color: active || done ? "var(--ink)" : "var(--ink-faint)" }}
                >
                  <span
                    className="w-2 h-2 rounded-full"
                    style={{
                      backgroundColor: done
                        ? "var(--sage)"
                        : active
                        ? "var(--record)"
                        : "var(--border-strong)",
                    }}
                  />
                  <span>
                    {step === "listening"
                      ? t("stepListening")
                      : step === "understanding"
                      ? t("stepUnderstanding")
                      : t("stepSaved")}
                  </span>
                </li>
              );
            })}
          </ol>
        )}

        <p className="mt-1.5 text-[11px] font-semibold" style={{ color: "var(--accent)" }}>Sarvam Saaras</p>
        <p className="mt-1 text-xs" style={{ color: "var(--ink-faint)" }}>{t("micConsent")}
        </p>

        {micMsg && (
          <p role="status" className="mt-2 text-sm font-medium" style={{ color: "var(--danger)" }}>
            {micMsg}
          </p>
        )}
      </div>

      {/* Quiet prompt whisper (recessed cotton well) */}
      {currentPrompt && (
        <div className="capture-prompt flex flex-wrap items-center justify-between gap-2 rounded-2xl px-3.5 py-2.5 border surface-well">
          <p className="flex-1 min-w-[12ch] font-serif-editorial italic text-base leading-snug" style={{ color: "var(--ink)" }}>
            “{currentPrompt}”
          </p>
          <button
            type="button"
            onClick={nextPrompt}
            className="inline-flex items-center gap-1.5 text-xs font-medium px-2.5 py-1 rounded-full border transition-colors cursor-pointer shrink-0"
            style={{ borderColor: "var(--border)", color: "var(--ink-soft)", backgroundColor: "var(--surface)" }}
          >
            <RefreshCw className="w-3 h-3" />
            {t("promptNext")}
          </button>
        </div>
      )}

      {/* Segmented secondary capture tray */}
      <div className="capture-alternates">
        <button type="button" className="capture-alternate-toggle" aria-expanded={otherWaysOpen} aria-controls="alternateCaptureOptions" onClick={() => setOtherWaysOpen((value) => !value)}>
          <span>{t("uiOtherCapture")}</span><span className="flex items-center gap-2">
          <Keyboard size={15} aria-hidden="true" />{dictateEnabled && <Sparkles size={15} aria-hidden="true" />}
          {photoEnabled && <Camera size={15} aria-hidden="true" />}{dubEnabled && <Languages size={15} aria-hidden="true" />}
          <ChevronDown size={17} aria-hidden="true" className={otherWaysOpen ? "rotate-180" : ""} /></span>
        </button>
        <div id="alternateCaptureOptions" hidden={!otherWaysOpen} className="capture-options">
          <button
            type="button"
            onClick={() => setActiveTab(activeTab === "type" ? "none" : "type")}
            aria-expanded={activeTab === "type"}
              className="capture-option"
            style={{
              backgroundColor: activeTab === "type" ? "var(--accent-soft)" : "var(--bg)",
              borderColor: activeTab === "type" ? "var(--accent)" : "var(--border)",
              color: activeTab === "type" ? "var(--accent)" : "var(--ink-soft)",
            }}
          >
            <Keyboard className="w-4 h-4" />
            <span>{t("typedToggle")}</span>
          </button>

          {dictateEnabled && (
            <button
              type="button"
              onClick={() => setActiveTab(activeTab === "dictate" ? "none" : "dictate")}
              aria-expanded={activeTab === "dictate"}
              className="capture-option"
              style={{
                backgroundColor: activeTab === "dictate" ? "var(--accent-soft)" : "var(--bg)",
                borderColor: activeTab === "dictate" ? "var(--accent)" : "var(--border)",
                color: activeTab === "dictate" ? "var(--accent)" : "var(--ink-soft)",
              }}
            >
              <Sparkles className="w-4 h-4" />
              <span>{t("dictateBtn")}<small>Sarvam Dictate</small></span>
            </button>
          )}

          {photoEnabled && (
            <button
              type="button"
              onClick={() => setActiveTab(activeTab === "photo" ? "none" : "photo")}
              aria-expanded={activeTab === "photo"}
              className="capture-option"
              style={{
                backgroundColor: activeTab === "photo" ? "var(--accent-soft)" : "var(--bg)",
                borderColor: activeTab === "photo" ? "var(--accent)" : "var(--border)",
                color: activeTab === "photo" ? "var(--accent)" : "var(--ink-soft)",
              }}
            >
              <Camera className="w-4 h-4" />
              <span>{t("photoBtn")}<small>Document AI</small></span>
            </button>
          )}

          {dubEnabled && (
            <button
              type="button"
              onClick={() => setActiveTab(activeTab === "dub" ? "none" : "dub")}
              aria-expanded={activeTab === "dub"}
              className="capture-option"
              style={{
                backgroundColor: activeTab === "dub" ? "var(--accent-soft)" : "var(--bg)",
                borderColor: activeTab === "dub" ? "var(--accent)" : "var(--border)",
                color: activeTab === "dub" ? "var(--accent)" : "var(--ink-soft)",
              }}
            >
              <Languages className="w-4 h-4" />
              <span>{t("uiDub")}<small>Sarvam Dubbing</small></span>
            </button>
          )}
        </div>

        {/* Type panel */}
        {activeTab === "type" && (
          <form
            onSubmit={handleTypedSubmit}
            className="mt-4 rounded-2xl p-4 sm:p-5 border space-y-3"
            style={{ backgroundColor: "var(--bg)", borderColor: "var(--border)" }}
          >
            <textarea
              id="typedInput"
              rows={3}
              maxLength={12000}
              aria-label={t("typedLabel")}
              value={typedText} readOnly={savingTyped}
              onChange={(e) => {
                const text = e.target.value;
                captureDraft.edit({ text, ...(text.trim() ? {} : { cleanCopy: "", corrections: [], note: "", fromDictate: false }) });
              }}
              onKeyDown={(e) => { if ((e.metaKey || e.ctrlKey) && e.key === "Enter") { e.preventDefault(); void handleTypedSubmit(e as unknown as React.FormEvent); } }}
              placeholder={t("typedPlaceholder")}
              className="w-full rounded-xl border p-3.5 text-sm leading-relaxed"
              style={{ backgroundColor: "var(--surface)", borderColor: "var(--border)", color: "var(--ink)" }}
            />

            {showDevaPicker && (
              <div className="flex items-center gap-2 text-sm">
                <label htmlFor="devanagariLangSelect" style={{ color: "var(--ink-soft)" }}>
                  हिन्दी / मराठी?
                </label>
                <select
                  id="devanagariLangSelect"
                  value={devaLang} disabled={savingTyped}
                  onChange={(e) => captureDraft.edit({ devaLang: e.target.value })}
                  className="rounded-lg border px-2.5 py-1 text-sm"
                  style={{ backgroundColor: "var(--surface)", borderColor: "var(--border)", color: "var(--ink)" }}
                >
                  <option value="hi-IN">हिन्दी</option>
                  <option value="mr-IN">मराठी</option>
                </select>
              </div>
            )}

            {dictateNote && (
              <p className="text-xs" style={{ color: "var(--ink-soft)" }}>
                {dictateNote}
              </p>
            )}

            {cleanCopy && (
              <div className="space-y-2 pt-1">
                <label className="block text-xs font-semibold" style={{ color: "var(--accent)" }}>
                  {t("cleanCopyLabel") || "Clean copy"}
                </label>
                <textarea
                  rows={2}
                  aria-label={t("cleanCopyLabel")}
                  value={cleanCopy} readOnly={savingTyped}
                  onChange={(e) => captureDraft.edit({ cleanCopy: e.target.value })}
                  className="w-full rounded-xl border p-3 text-sm"
                  style={{ backgroundColor: "var(--surface)", borderColor: "var(--border)", color: "var(--ink)" }}
                />
                {dictateCorrections.length > 0 && (
                  <ul className="flex flex-wrap items-center gap-1.5 text-xs">
                    <li style={{ color: "var(--ink-soft)" }}>{t("dictateCorrections")}</li>
                    {dictateCorrections.map((c, idx) => (
                      <li
                        key={idx}
                        className="px-2 py-0.5 rounded-md"
                        style={{ backgroundColor: "var(--surface-2)", color: "var(--ink-soft)" }}
                      >
                        <span className="line-through opacity-70">{c.heard}</span> {c.wrote}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={savingTyped || !typedText.trim()}
                className="px-5 py-2 rounded-full text-sm font-semibold cursor-pointer disabled:opacity-50"
                style={{ backgroundColor: "var(--accent)", color: "var(--accent-ink)" }}
              >
                {savingTyped ? t("saving") : t("saveEntry") || "Save entry"}
              </button>
            </div>
          </form>
        )}

        {/* Dictate panel */}
        {activeTab === "dictate" && dictateEnabled && (
          <div
            className="mt-4 rounded-2xl p-4 sm:p-5 border space-y-3"
            style={{ backgroundColor: "var(--bg)", borderColor: "var(--border)" }}
          >
            <p className="text-sm" style={{ color: "var(--ink-soft)" }}>
              {t("dictateHint")}
            </p>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={toggleDictate}
                disabled={recording || micStarting || dictateBusy || saveStep === "understanding"}
                aria-pressed={dictating}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-full text-sm font-semibold tabular-nums cursor-pointer disabled:opacity-50"
                style={{
                  backgroundColor: dictating ? "var(--record)" : "var(--accent)",
                  color: dictating ? "#FFFFFF" : "var(--accent-ink)",
                }}
              >
                {dictating ? <Square className="w-4 h-4 fill-current" /> : <Mic className="w-4 h-4" />}
                {dictating ? `${t("dictateStop")} · ${fmtAudioTime(dictateElapsed)} / 0:30` : t("dictateBtn")}
              </button>
              {dictateMsg && (
                <span className="text-xs font-medium" style={{ color: "var(--ink-soft)" }}>
                  {dictateMsg}
                </span>
              )}
            </div>
          </div>
        )}

        {/* Photo OCR panel */}
        {activeTab === "photo" && photoEnabled && (
          <div
            className="mt-4 rounded-2xl p-4 sm:p-5 border space-y-3"
            style={{ backgroundColor: "var(--bg)", borderColor: "var(--border)" }}
          >
            <div className="flex flex-wrap items-center gap-2.5">
              <label
                aria-disabled={photoReading || photoSaving}
                className={`relative inline-flex items-center gap-2 px-4 py-2 rounded-full text-sm font-semibold focus-within:ring-2 focus-within:ring-[var(--accent)] focus-within:ring-offset-2 focus-within:ring-offset-[var(--bg)] ${
                  photoReading || photoSaving ? "opacity-50" : "cursor-pointer"
                }`}
                style={{ backgroundColor: "var(--accent)", color: "var(--accent-ink)" }}
              >
                <Upload className="w-4 h-4" />
                <span>{photoReading ? t("photoReading") : t("photoBtn")}</span>
                <input
                  type="file"
                  accept="image/jpeg,image/png"
                  capture="environment"
                  disabled={photoReading || photoSaving}
                  onChange={handlePhotoChange}
                  className="sr-only"
                />
              </label>

              <select
                value={photoLang}
                disabled={photoReading}
                onChange={(e) => setPhotoLang(e.target.value)}
                aria-label={t("photoLangAria") || "Page language"}
                className="rounded-lg border px-3 py-2 text-sm"
                style={{ backgroundColor: "var(--surface)", borderColor: "var(--border)", color: "var(--ink)" }}
              >
                {API_LANG_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <p className="text-xs leading-relaxed" style={{ color: "var(--ink-faint)" }}>
              {t("photoPrivacy")}
            </p>

            {photoPreview && (
              <div className="space-y-3 pt-2">
                {photoPreview.partial && (
                  <p role="status" className="text-xs font-medium" style={{ color: "var(--danger)" }}>
                    {t("photoPartial")}
                  </p>
                )}
                <label className="block text-xs font-semibold" style={{ color: "var(--ink)" }}>
                  {t("photoPreviewLabel")}
                </label>
                <textarea
                  rows={5}
                  maxLength={12000}
                  aria-label={t("photoPreviewLabel")}
                  value={photoEditText} readOnly={photoSaving || photoReading}
                  onChange={(e) => setPhotoEditText(e.target.value)}
                  className="w-full rounded-xl border p-3 text-sm leading-relaxed"
                  style={{ backgroundColor: "var(--surface)", borderColor: "var(--border)", color: "var(--ink)" }}
                />
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={photoSaving || photoReading || !photoEditText.trim()}
                    onClick={handlePhotoConfirm}
                    className="px-4 py-2 rounded-full text-sm font-semibold cursor-pointer disabled:opacity-50"
                    style={{ backgroundColor: "var(--accent)", color: "var(--accent-ink)" }}
                  >
                    {photoSaving ? t("saving") : t("photoConfirm")}
                  </button>
                  <button
                    type="button"
                    disabled={photoSaving || photoReading}
                    onClick={() => {
                      setPhotoPreview(null);
                      setPhotoEditText("");
                    }}
                    className="px-4 py-2 rounded-full text-sm font-medium border cursor-pointer"
                    style={{ borderColor: "var(--border)", color: "var(--ink-soft)" }}
                  >
                    {t("photoDiscard")}
                  </button>
                </div>
              </div>
            )}

            {photoMsg && (
              <p role="status" className="text-xs font-medium" style={{ color: "var(--ink-soft)" }}>
                {photoMsg}
              </p>
            )}
          </div>
        )}

        {/* Voice-cloned dubbing panel */}
        {activeTab === "dub" && dubEnabled && (
          <div
            className="mt-4 rounded-2xl p-4 sm:p-5 border space-y-3"
            style={{ backgroundColor: "var(--bg)", borderColor: "var(--border)" }}
          >
            <p className="text-sm font-medium" style={{ color: "var(--ink)" }}>
              Hear a short recording in another language in your own voice
            </p>
            <p className="text-xs leading-relaxed" style={{ color: "var(--ink-soft)" }}>
              Costs about ₹40 per minute of audio. Aaj does not store your recording. Sarvam keeps dubbing
              content for 30 days after it was last opened by default, and voice samples until 30 days after
              you withdraw consent.
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <label
                className="relative inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-semibold border cursor-pointer focus-within:ring-2 focus-within:ring-[var(--accent)]"
                style={{ backgroundColor: "var(--surface)", borderColor: "var(--border)", color: "var(--ink)" }}
              >
                <Upload className="w-3.5 h-3.5" />
                {dubFile ? dubFile.name : "Choose recording (1–60s)"}
                <input
                  type="file"
                  accept="audio/*"
                  onChange={(e) => setDubFile(e.target.files?.[0] || null)}
                  className="sr-only"
                />
              </label>
              <select
                value={dubSrc}
                onChange={(e) => setDubSrc(e.target.value)}
                aria-label="Recording language"
                className="rounded-lg border px-2.5 py-1.5 text-xs"
                style={{ backgroundColor: "var(--surface)", borderColor: "var(--border)", color: "var(--ink)" }}
              >
                {API_LANG_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
              <span className="text-xs" style={{ color: "var(--ink-faint)" }}>
                to
              </span>
              <select
                value={dubDst}
                onChange={(e) => setDubDst(e.target.value)}
                aria-label="Dub language"
                className="rounded-lg border px-2.5 py-1.5 text-xs"
                style={{ backgroundColor: "var(--surface)", borderColor: "var(--border)", color: "var(--ink)" }}
              >
                {API_LANG_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <label className="flex items-start gap-2 text-xs leading-relaxed" style={{ color: "var(--ink-soft)" }}>
              <input
                type="checkbox"
                checked={dubConsent}
                onChange={(e) => setDubConsent(e.target.checked)}
                className="mt-0.5"
              />
              <span>
                I consent to Sarvam cloning my voice from this recording to dub it. This is my own voice or I have the speaker&apos;s permission.
              </span>
            </label>

            <div className="flex items-center gap-3">
              <button
                type="button"
                disabled={dubBusy || !dubFile || !dubConsent || dubSameLang}
                onClick={handleDub}
                className="px-4 py-2 rounded-full text-xs font-semibold cursor-pointer disabled:opacity-50"
                style={{ backgroundColor: "var(--accent)", color: "var(--accent-ink)" }}
              >
                {dubBusy ? "Dubbing…" : "Dub my recording"}
              </button>
              {dubJobId && !dubBusy && (
                <button
                  type="button"
                  onClick={() => void runDub(() => pollDub(dubJobId))}
                  className="px-4 py-2 rounded-full text-xs font-medium border cursor-pointer"
                  style={{ borderColor: "var(--border)", color: "var(--ink)" }}
                >
                  Check again
                </button>
              )}
              {(dubSameLang || dubMsg) && (
                <span role="status" className="text-xs" style={{ color: "var(--ink-soft)" }}>
                  {dubSameLang ? "Choose two different languages." : dubMsg}
                </span>
              )}
            </div>

            {dubUrl && (
              <div className="pt-2">
                <a
                  href={dubUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-sm font-medium underline"
                  style={{ color: "var(--accent)" }}
                >
                  Download dubbed audio
                </a>
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
};
