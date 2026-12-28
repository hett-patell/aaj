import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Camera,
  Check,
  Flame,
  Keyboard,
  Languages,
  Mic,
  RefreshCw,
  Sparkles,
  Square,
  Upload,
} from "lucide-react";
import { useAaj } from "../context/AajContext";
import { aajApi } from "../api/client";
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
  MAX_REC_SECONDS,
  MIN_BLOB_BYTES,
  MIN_REC_MS,
  startAudioRecording,
  type ActiveRecording,
} from "../utils/audio";
import type { DictateCorrection, PhotoPreviewResponse } from "../types/aaj";

type CaptureTab = "none" | "type" | "dictate" | "photo" | "dub";
type SaveStep = null | "listening" | "understanding" | "saved";

export const VoiceRecorderStage: React.FC = () => {
  const {
    lang,
    t,
    entries,
    hasOnlySamples,
    prompts,
    promptIdx,
    nextPrompt,
    health,
    ensurePrivacy,
    refreshEntries,
    showToast,
    queuePendingAudio,
    saveLocalOfflineEntry,
    recordingSignal,
  } = useAaj();

  const [recording, setRecording] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [levels, setLevels] = useState<number[]>(() => Array(20).fill(0.18));
  const [saveStep, setSaveStep] = useState<SaveStep>(null);
  const [micMsg, setMicMsg] = useState("");
  const recRef = useRef<ActiveRecording | null>(null);
  const lastSignalRef = useRef(recordingSignal);

  // Secondary capture tray
  const [activeTab, setActiveTab] = useState<CaptureTab>("none");

  // Typed entry state
  const [typedText, setTypedText] = useState("");
  const [devaLang, setDevaLang] = useState("hi-IN");
  const [savingTyped, setSavingTyped] = useState(false);

  // Dictate clean copy state
  const [dictating, setDictating] = useState(false);
  const [cleanCopy, setCleanCopy] = useState("");
  const [dictateNote, setDictateNote] = useState("");
  const [dictateCorrections, setDictateCorrections] = useState<DictateCorrection[]>([]);
  const [dictateMsg, setDictateMsg] = useState("");
  const dictateRecRef = useRef<ActiveRecording | null>(null);

  // Photo OCR state
  const [photoLang, setPhotoLang] = useState("gu-IN");
  const [photoReading, setPhotoReading] = useState(false);
  const [photoPreview, setPhotoPreview] = useState<PhotoPreviewResponse | null>(null);
  const [photoEditText, setPhotoEditText] = useState("");
  const [photoSaving, setPhotoSaving] = useState(false);
  const [photoMsg, setPhotoMsg] = useState("");

  // Dubbing state (feature-flagged)
  const [dubFile, setDubFile] = useState<File | null>(null);
  const [dubSrc, setDubSrc] = useState("en-IN");
  const [dubDst, setDubDst] = useState("gu-IN");
  const [dubConsent, setDubConsent] = useState(false);
  const [dubBusy, setDubBusy] = useState(false);
  const [dubMsg, setDubMsg] = useState("");
  const [dubUrl, setDubUrl] = useState<string | null>(null);

  const streak = computeStreak(entries);
  const currentPrompt = prompts[promptIdx] ? getPromptText(prompts[promptIdx], lang) : "";
  const showDevaPicker = isDevanagariDominant(typedText);
  const dubEnabled = Boolean(health?.features?.dub);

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

  const uploadAudioBlob = async (blob: Blob, durationMs: number, mimeType: string) => {
    if (durationMs < MIN_REC_MS || blob.size < MIN_BLOB_BYTES) {
      setMicMsg(t("noAudio") || "That was too short — hold or speak for at least a second.");
      setSaveStep(null);
      return;
    }
    try { localStorage.setItem("aaj_last_recording", JSON.stringify({ size: blob.size, durationMs: Math.round(durationMs), at: Date.now() })); } catch { /* ignore */ }
    setSaveStep("understanding");
    setMicMsg("");
    try {
      let gen: number | undefined;
      try {
        const g = await aajApi.generation();
        gen = g.generation;
      } catch {
        // offline
      }
      const form = new FormData();
      form.append("audio", blob, audioFilename(mimeType));
      form.append("duration_ms", String(Math.round(durationMs)));
      form.append("tz_date", diaryDate(0));
      if (gen !== undefined) form.append("delete_generation", String(gen));
      await aajApi.createAudioEntry(form);
      try { const r = JSON.parse(localStorage.getItem("aaj_last_recording") || "{}"); r.status = 200; r.error = ""; localStorage.setItem("aaj_last_recording", JSON.stringify(r)); } catch { /* ignore */ }
      setSaveStep("saved");
      playSaveChime();
      await refreshEntries();
      showToast(t("entrySaved") || "Saved to today's diary");
      window.setTimeout(() => setSaveStep(null), 1600);
    } catch (err) {
      try { const r = JSON.parse(localStorage.getItem("aaj_last_recording") || "{}"); r.error = err instanceof Error ? err.message : "upload failed"; localStorage.setItem("aaj_last_recording", JSON.stringify(r)); } catch { /* ignore */ }
      await queuePendingAudio(blob, durationMs);
      setSaveStep(null);
      setMicMsg(
        err instanceof Error
          ? `${err.message} Saved locally to retry when ready.`
          : "Saved recording locally to retry."
      );
    }
  };

  const toggleMainRecording = async () => {
    if (recording && recRef.current) {
      setRecording(false);
      const res = await recRef.current.stop();
      recRef.current = null;
      await uploadAudioBlob(res.blob, res.durationMs, res.mimeType);
      return;
    }

    ensurePrivacy(async () => {
      setMicMsg("");
      setElapsed(0);
      try {
        const handle = await startAudioRecording({
          maxSeconds: MAX_REC_SECONDS,
          onTick: (sec) => setElapsed(sec),
          onLevels: (bars) => setLevels(bars),
          onAutoStop: async (res) => {
            setRecording(false);
            recRef.current = null;
            await uploadAudioBlob(res.blob, res.durationMs, res.mimeType);
          },
        });
        recRef.current = handle;
        playRecordTap();
        setRecording(true);
        setSaveStep("listening");
      } catch (err) {
        setMicMsg(err instanceof Error ? err.message : "Could not access microphone.");
      }
    });
  };

  useEffect(() => {
    if (recordingSignal !== lastSignalRef.current) {
      lastSignalRef.current = recordingSignal;
      toggleMainRecording();
    }
  }, [recordingSignal]);

  useEffect(() => {
    return () => {
      recRef.current?.cancel();
      dictateRecRef.current?.cancel();
    };
  }, []);

  const handleTypedSubmit = async (ev: React.FormEvent) => {
    ev.preventDefault();
    const text = typedText.trim();
    if (!text) return;
    ensurePrivacy(async () => {
      setSavingTyped(true);
      const entryLang = typedEntryLanguage(text, devaLang);
      try {
        await aajApi.createTextEntry({
          transcript: text,
          language: entryLang,
          entry_date: diaryDate(0),
          clean_copy: cleanCopy.trim() || undefined,
        });
        setTypedText("");
        setCleanCopy("");
        setDictateCorrections([]);
        setDictateNote("");
        setActiveTab("none");
        playSaveChime();
        await refreshEntries();
        showToast(t("entrySaved") || "Saved to today's diary");
      } catch {
        saveLocalOfflineEntry(text, { language: entryLang, clean_copy: cleanCopy.trim() || undefined });
        setTypedText("");
        setCleanCopy("");
        showToast("Saved locally (offline)");
      } finally {
        setSavingTyped(false);
      }
    });
  };

  const toggleDictate = async () => {
    if (dictating && dictateRecRef.current) {
      setDictating(false);
      const res = await dictateRecRef.current.stop();
      dictateRecRef.current = null;
      if (res.durationMs < MIN_REC_MS || res.blob.size < MIN_BLOB_BYTES) {
        setDictateMsg("Too short — try speaking a full sentence.");
        return;
      }
      setDictateMsg("Cleaning up your note…");
      try {
        const form = new FormData();
        form.append("audio", res.blob, audioFilename(res.mimeType));
        form.append("duration_ms", String(Math.round(res.durationMs)));
        const data = await aajApi.dictateAudio(form);
        setTypedText(data.transcript || "");
        setCleanCopy(data.clean_copy || "");
        setDictateCorrections(data.corrections || []);
        setDictateNote(data.note || "");
        setDictateMsg("");
        setActiveTab("type");
      } catch (err) {
        setDictateMsg(err instanceof Error ? err.message : "Could not dictate right now.");
      }
      return;
    }

    ensurePrivacy(async () => {
      setDictateMsg("");
      try {
        const handle = await startAudioRecording({ maxSeconds: 35 });
        dictateRecRef.current = handle;
        setDictating(true);
      } catch (err) {
        setDictateMsg(err instanceof Error ? err.message : "Could not access microphone.");
      }
    });
  };

  const handlePhotoChange = async (ev: React.ChangeEvent<HTMLInputElement>) => {
    const file = ev.target.files?.[0];
    ev.target.value = "";
    if (!file) return;
    ensurePrivacy(async () => {
      setPhotoReading(true);
      setPhotoMsg("Reading your handwritten page…");
      setPhotoPreview(null);
      try {
        const form = new FormData();
        form.append("photo", file, file.name);
        form.append("language", photoLang);
        const res = await aajApi.photoPreview(form);
        setPhotoPreview(res);
        setPhotoEditText(res.text || "");
        setPhotoMsg("");
      } catch (err) {
        setPhotoMsg(err instanceof Error ? err.message : "Could not read that image.");
      } finally {
        setPhotoReading(false);
      }
    });
  };

  const handlePhotoConfirm = async () => {
    if (!photoPreview || !photoEditText.trim()) return;
    setPhotoSaving(true);
    try {
      await aajApi.photoConfirm({
        preview_token: photoPreview.preview_token || photoPreview.preview_id,
        delete_generation: photoPreview.delete_generation,
        transcript: photoEditText.trim(),
        language: photoLang,
        entry_date: diaryDate(0),
      });
      setPhotoPreview(null);
      setPhotoEditText("");
      setActiveTab("none");
      await refreshEntries();
      showToast(t("entrySaved") || "Saved handwritten entry");
    } catch (err) {
      setPhotoMsg(err instanceof Error ? err.message : "Could not save handwritten entry.");
    } finally {
      setPhotoSaving(false);
    }
  };

  const handleDub = async () => {
    if (!dubFile || !dubConsent) return;
    ensurePrivacy(async () => {
      setDubBusy(true);
      setDubMsg("Uploading recording for dubbing…");
      setDubUrl(null);
      try {
        const form = new FormData();
        form.append("audio", dubFile, dubFile.name);
        form.append("source_lang", dubSrc);
        form.append("target_lang", dubDst);
        form.append("consent", "true");
        const start = await aajApi.dubStart(form);
        setDubMsg("Dubbing in progress…");
        for (let i = 0; i < 30; i++) {
          await new Promise((r) => window.setTimeout(r, 2500));
          const status = await aajApi.dubStatus(start.job_id);
          if (status.status === "completed" && status.download_url) {
            setDubUrl(status.download_url);
            setDubMsg("Ready to listen or download.");
            break;
          }
          if (status.status === "failed") {
            throw new Error(status.error || "Dubbing failed.");
          }
        }
      } catch (err) {
        setDubMsg(err instanceof Error ? err.message : "Could not dub recording.");
      } finally {
        setDubBusy(false);
      }
    });
  };

  // SVG progress circle math
  const radius = 56;
  const circumference = 2 * Math.PI * radius;
  const progress = Math.min(1, elapsed / MAX_REC_SECONDS);
  const dashOffset = circumference * (1 - progress);

  return (
    <section className="rounded-3xl border surface-sheet px-5 sm:px-9 py-7 sm:py-10">
      {/* Top date + greeting + streak */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-xs sm:text-sm font-medium uppercase tracking-wider mb-1" style={{ color: "var(--ink-faint)" }}>
            {fmtDate(diaryDate(0), lang)}
          </p>
          <h1
            id="todayTitle"
            className="font-serif-editorial text-3xl sm:text-4xl font-normal tracking-tight"
            style={{ color: "var(--ink)" }}
          >
            <BlurText text={t(greetingKey())} delay={55} />
          </h1>
          <p className="mt-1.5 text-sm sm:text-base max-w-[52ch]" style={{ color: "var(--ink-soft)" }}>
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
                color: "var(--warm)",
              }}
            >
              <Flame className="w-3.5 h-3.5" />
              <Counter value={streak} className="font-semibold" />
              <span>{streak === 1 ? "day" : "days"}</span>
            </div>
          </ClickSpark>
        )}
      </div>

      {/* 7-Day Rhythm Strip Widget */}
      <div
        className="mt-5 inline-flex flex-wrap items-center gap-1.5 sm:gap-2 rounded-full border surface-well px-3 py-1.5"
        role="group"
        aria-label="Last 7 days recording rhythm"
      >
        {rhythmDays.map((d) => {
          const title = d.mood
            ? `${d.fullDate} — ${t(MOODS[d.mood].labelKey)}`
            : `${d.fullDate} — no entry yet`;
          return (
            <div
              key={d.iso}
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

      {/* Quiet prompt whisper (recessed cotton well) */}
      {currentPrompt && (
        <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl px-4 py-3 border surface-well">
          <p className="font-serif-editorial italic text-base sm:text-[1.06rem]" style={{ color: "var(--ink)" }}>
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

      {/* Centerpiece: The Tactile Sindoor Voice Instrument */}
      <div className="mt-8 mb-6 flex flex-col items-center text-center">
        <div className="relative w-36 h-36 flex items-center justify-center">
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
              aria-pressed={recording}
              aria-label={t("micAria")}
              className="relative z-10 w-24 h-24 rounded-full flex flex-col items-center justify-center gap-1 transition-transform active:scale-95 cursor-pointer"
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
                <Mic className="w-8 h-8" strokeWidth={1.9} />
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
              const done =
                (step === "listening" && saveStep !== "listening") ||
                (step === "understanding" && saveStep === "saved");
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

        <p className="mt-3 text-xs" style={{ color: "var(--ink-faint)" }}>
          {t("micConsent")}
        </p>

        {micMsg && (
          <p role="status" className="mt-2 text-sm font-medium" style={{ color: "var(--record)" }}>
            {micMsg}
          </p>
        )}
      </div>

      {/* Segmented secondary capture tray */}
      <div className="pt-5 border-t" style={{ borderColor: "var(--border)" }}>
        <div className="flex flex-wrap items-center justify-center gap-2">
          <button
            type="button"
            onClick={() => setActiveTab(activeTab === "type" ? "none" : "type")}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs sm:text-sm font-medium border transition-colors cursor-pointer"
            style={{
              backgroundColor: activeTab === "type" ? "var(--accent-soft)" : "var(--bg)",
              borderColor: activeTab === "type" ? "var(--accent)" : "var(--border)",
              color: activeTab === "type" ? "var(--accent)" : "var(--ink-soft)",
            }}
          >
            <Keyboard className="w-4 h-4" />
            {t("typedToggle") || "Type a note"}
          </button>

          <button
            type="button"
            onClick={() => setActiveTab(activeTab === "dictate" ? "none" : "dictate")}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs sm:text-sm font-medium border transition-colors cursor-pointer"
            style={{
              backgroundColor: activeTab === "dictate" ? "var(--accent-soft)" : "var(--bg)",
              borderColor: activeTab === "dictate" ? "var(--accent)" : "var(--border)",
              color: activeTab === "dictate" ? "var(--accent)" : "var(--ink-soft)",
            }}
          >
            <Sparkles className="w-4 h-4" />
            {t("dictateBtn") || "Dictate clean copy"}
          </button>

          <button
            type="button"
            onClick={() => setActiveTab(activeTab === "photo" ? "none" : "photo")}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs sm:text-sm font-medium border transition-colors cursor-pointer"
            style={{
              backgroundColor: activeTab === "photo" ? "var(--accent-soft)" : "var(--bg)",
              borderColor: activeTab === "photo" ? "var(--accent)" : "var(--border)",
              color: activeTab === "photo" ? "var(--accent)" : "var(--ink-soft)",
            }}
          >
            <Camera className="w-4 h-4" />
            {t("photoBtn") || "Scan notebook page"}
          </button>

          {dubEnabled && (
            <button
              type="button"
              onClick={() => setActiveTab(activeTab === "dub" ? "none" : "dub")}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs sm:text-sm font-medium border transition-colors cursor-pointer"
              style={{
                backgroundColor: activeTab === "dub" ? "var(--accent-soft)" : "var(--bg)",
                borderColor: activeTab === "dub" ? "var(--accent)" : "var(--border)",
                color: activeTab === "dub" ? "var(--accent)" : "var(--ink-soft)",
              }}
            >
              <Languages className="w-4 h-4" />
              Dub recording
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
              maxLength={4000}
              value={typedText}
              onChange={(e) => setTypedText(e.target.value)}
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
                  value={devaLang}
                  onChange={(e) => setDevaLang(e.target.value)}
                  className="rounded-lg border px-2.5 py-1 text-sm"
                  style={{ backgroundColor: "var(--surface)", borderColor: "var(--border)", color: "var(--ink)" }}
                >
                  <option value="hi-IN">हिन्दी</option>
                  <option value="mr-IN">मराठी</option>
                </select>
              </div>
            )}

            {cleanCopy && (
              <div className="space-y-2 pt-1">
                <label className="block text-xs font-semibold" style={{ color: "var(--accent)" }}>
                  {t("cleanCopyLabel") || "Clean copy"}
                </label>
                <textarea
                  rows={2}
                  value={cleanCopy}
                  onChange={(e) => setCleanCopy(e.target.value)}
                  className="w-full rounded-xl border p-3 text-sm"
                  style={{ backgroundColor: "var(--surface)", borderColor: "var(--border)", color: "var(--ink)" }}
                />
                {dictateNote && (
                  <p className="text-xs" style={{ color: "var(--ink-faint)" }}>
                    {dictateNote}
                  </p>
                )}
                {dictateCorrections.length > 0 && (
                  <ul className="flex flex-wrap gap-1.5 text-xs">
                    {dictateCorrections.map((c, idx) => (
                      <li
                        key={idx}
                        className="px-2 py-0.5 rounded-md"
                        style={{ backgroundColor: "var(--surface-2)", color: "var(--ink-soft)" }}
                      >
                        <span className="line-through opacity-70">{c.from}</span> {c.to}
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
                {savingTyped ? "Saving…" : t("saveEntry") || "Save entry"}
              </button>
            </div>
          </form>
        )}

        {/* Dictate panel */}
        {activeTab === "dictate" && (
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
                className="inline-flex items-center gap-2 px-4 py-2 rounded-full text-sm font-semibold cursor-pointer"
                style={{
                  backgroundColor: dictating ? "var(--record)" : "var(--accent)",
                  color: dictating ? "#FFFFFF" : "var(--accent-ink)",
                }}
              >
                {dictating ? <Square className="w-4 h-4 fill-current" /> : <Mic className="w-4 h-4" />}
                {dictating ? "Stop dictating" : t("dictateBtn")}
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
        {activeTab === "photo" && (
          <div
            className="mt-4 rounded-2xl p-4 sm:p-5 border space-y-3"
            style={{ backgroundColor: "var(--bg)", borderColor: "var(--border)" }}
          >
            <div className="flex flex-wrap items-center gap-2.5">
              <label
                className="inline-flex items-center gap-2 px-4 py-2 rounded-full text-sm font-semibold cursor-pointer"
                style={{ backgroundColor: "var(--accent)", color: "var(--accent-ink)" }}
              >
                <Upload className="w-4 h-4" />
                <span>{photoReading ? "Reading page…" : t("photoBtn")}</span>
                <input
                  type="file"
                  accept="image/jpeg,image/png"
                  capture="environment"
                  onChange={handlePhotoChange}
                  className="hidden"
                />
              </label>

              <select
                value={photoLang}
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
                <label className="block text-xs font-semibold" style={{ color: "var(--ink)" }}>
                  {t("photoPreviewLabel")}
                </label>
                <textarea
                  rows={5}
                  maxLength={4000}
                  value={photoEditText}
                  onChange={(e) => setPhotoEditText(e.target.value)}
                  className="w-full rounded-xl border p-3 text-sm leading-relaxed"
                  style={{ backgroundColor: "var(--surface)", borderColor: "var(--border)", color: "var(--ink)" }}
                />
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={photoSaving}
                    onClick={handlePhotoConfirm}
                    className="px-4 py-2 rounded-full text-sm font-semibold cursor-pointer"
                    style={{ backgroundColor: "var(--accent)", color: "var(--accent-ink)" }}
                  >
                    {photoSaving ? "Saving…" : t("photoConfirm")}
                  </button>
                  <button
                    type="button"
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
            <div className="flex flex-wrap items-center gap-2">
              <label
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-semibold border cursor-pointer"
                style={{ backgroundColor: "var(--surface)", borderColor: "var(--border)", color: "var(--ink)" }}
              >
                <Upload className="w-3.5 h-3.5" />
                {dubFile ? dubFile.name : "Choose recording (1–60s)"}
                <input
                  type="file"
                  accept="audio/*"
                  onChange={(e) => setDubFile(e.target.files?.[0] || null)}
                  className="hidden"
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
                disabled={dubBusy || !dubFile || !dubConsent}
                onClick={handleDub}
                className="px-4 py-2 rounded-full text-xs font-semibold cursor-pointer disabled:opacity-50"
                style={{ backgroundColor: "var(--accent)", color: "var(--accent-ink)" }}
              >
                {dubBusy ? "Dubbing…" : "Dub my recording"}
              </button>
              {dubMsg && (
                <span className="text-xs" style={{ color: "var(--ink-soft)" }}>
                  {dubMsg}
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
