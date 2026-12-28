import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Download,
  Mail,
  Mic,
  Pause,
  Play,
  Printer,
  RefreshCw,
  Search,
  Share2,
  Square,
} from "lucide-react";
import { useAaj } from "../context/AajContext";
import { aajApi } from "../api/client";
import { API_LANG_OPTIONS } from "../data/languages";
import { getChosenVoice } from "../utils/storage";
import { buildLocalLetter, runLocalAsk } from "../utils/entries";
import {
  audioFilename,
  chunkSrc,
  fmtAudioTime,
  MIN_BLOB_BYTES,
  MIN_REC_MS,
  startAudioRecording,
  wavDurationFromBase64,
  type ActiveRecording,
} from "../utils/audio";
import { canvasToBlob, drawShareCard, hideNamesIn, letterSentences } from "../utils/shareCard";
import { printWeeklyLetter } from "../utils/print";
import { diaryDate, fmtDate } from "../utils/dates";
import { ClickSpark } from "../components/bits/ClickSpark";
import { ElasticSlider } from "../components/bits/ElasticSlider";
import type { AskResponse } from "../types/aaj";

const STARTER_QUESTIONS = [
  "What was the best part of this week?",
  "When did I last talk to family?",
  "What gave me energy recently?",
];

export const LetterPage: React.FC = () => {
  const { entries, hasOnlySamples, lang, t, resolvedTheme, openEntryModal, showToast, ensurePrivacy } = useAaj();

  // Letter state
  const [letterLang, setLetterLang] = useState(() => { try { return localStorage.getItem("aaj_letter_lang") || "auto"; } catch { return "auto"; } });
  const [generating, setGenerating] = useState(false);
  const [letterText, setLetterText] = useState("");
  const [letterCount, setLetterCount] = useState(0);
  const [letterMsg, setLetterMsg] = useState("");
  const [notEnough, setNotEnough] = useState(false);
  const [audioChunks, setAudioChunks] = useState<string[]>([]);
  const [chunkIndex, setChunkIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [totalDuration, setTotalDuration] = useState(0);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  // Share card state
  const [shareOpen, setShareOpen] = useState(false);
  const [shareLineIdx, setShareLineIdx] = useState(0);
  const [shareHideNames, setShareHideNames] = useState(true);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  // Ask state
  const [askQuery, setAskQuery] = useState("");
  const [asking, setAsking] = useState(false);
  const [askResult, setAskResult] = useState<AskResponse | null>(null);
  const [askRecording, setAskRecording] = useState(false);
  const askRecRef = useRef<ActiveRecording | null>(null);

  const sentences = useMemo(() => letterSentences(letterText), [letterText]);
  const selectedRawLine = sentences[shareLineIdx] || letterText.slice(0, 180);
  const shareExcerpt = useMemo(
    () => (shareHideNames ? hideNamesIn(selectedRawLine, entries) : selectedRawLine),
    [selectedRawLine, shareHideNames, entries]
  );

  useEffect(() => {
    if (!shareOpen || !canvasRef.current || !shareExcerpt) return;
    drawShareCard(
      canvasRef.current,
      shareExcerpt,
      `From ${letterCount || entries.length} entries this week`,
      resolvedTheme === "dark"
    );
  }, [shareOpen, shareExcerpt, letterCount, entries.length, resolvedTheme]);

  useEffect(() => {
    return () => {
      askRecRef.current?.cancel();
    };
  }, []);

  const handleGenerateLetter = (force = false) => {
    ensurePrivacy(async () => {
      setGenerating(true);
      setLetterMsg("");
      setNotEnough(false);
      setPlaying(false);
      setChunkIndex(0);
      setCurrentTime(0);
      try {
        const res = await aajApi.letter({
          language: letterLang === "auto" ? undefined : letterLang,
          voice: getChosenVoice(),
          force,
          allow_sample: hasOnlySamples,
        });
        if (res.not_enough || !res.letter.trim()) {
          setLetterText("");
          setLetterCount(res.entry_count || 0);
          setAudioChunks([]);
          setTotalDuration(0);
          setLetterMsg(t("letterNotEnough"));
          setNotEnough(!force && res.entry_count > 0);
          return;
        }
        setNotEnough(false);
        setLetterText(res.letter);
        setLetterCount(res.entry_count || 0);
        const chunks =
          res.audio_chunks && res.audio_chunks.length
            ? res.audio_chunks
            : res.audio_base64
            ? [res.audio_base64]
            : [];
        setAudioChunks(chunks);
        const est = chunks.reduce((acc, c) => acc + wavDurationFromBase64(c), 0);
        setTotalDuration(est);
        if (res.audio_error) {
          setLetterMsg(res.audio_error);
        } else if (chunks.length === 0) {
          setLetterMsg(t("letterNoAudio"));
        }
      } catch {
        const local = buildLocalLetter(entries, lang);
        setLetterText(local.letter);
        setLetterCount(local.entry_count);
        setAudioChunks([]);
        setTotalDuration(0);
        setLetterMsg("Generated locally while offline.");
      } finally {
        setGenerating(false);
      }
    });
  };

  const togglePlay = async () => {
    const audio = audioRef.current;
    if (!audio || !audioChunks.length) return;
    if (playing) {
      audio.pause();
      setPlaying(false);
      return;
    }
    if (!audio.src || audio.src !== chunkSrc(audioChunks[chunkIndex])) {
      audio.src = chunkSrc(audioChunks[chunkIndex]);
    }
    try {
      await audio.play();
      setPlaying(true);
    } catch {
      showToast("Could not play audio.");
    }
  };

  const handleAudioEnded = () => {
    const nextIdx = chunkIndex + 1;
    if (nextIdx < audioChunks.length && audioRef.current) {
      setChunkIndex(nextIdx);
      audioRef.current.src = chunkSrc(audioChunks[nextIdx]);
      audioRef.current.play().catch(() => setPlaying(false));
    } else {
      setPlaying(false);
      setChunkIndex(0);
    }
  };

  const handleDownloadCard = async () => {
    if (!canvasRef.current) return;
    const blob = await canvasToBlob(canvasRef.current);
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "aaj-letter-card.png";
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast("Downloaded PNG card");
  };

  const handleNativeShare = async () => {
    if (!canvasRef.current) return;
    const blob = await canvasToBlob(canvasRef.current);
    if (!blob) return;
    const file = new File([blob], "aaj-letter-card.png", { type: "image/png" });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({ files: [file], title: "Aaj — Weekly Letter" });
        return;
      } catch {
        // user canceled
      }
    }
    await handleDownloadCard();
  };

  const handleAskSubmit = (ev?: React.FormEvent, overrideQ?: string) => {
    ev?.preventDefault();
    const q = (overrideQ ?? askQuery).trim();
    if (!q) return;
    ensurePrivacy(async () => {
      setAsking(true);
      try {
        const res = await aajApi.ask(q, hasOnlySamples);
        setAskResult(res);
      } catch {
        setAskResult(runLocalAsk(entries, q));
      } finally {
        setAsking(false);
      }
    });
  };

  const toggleAskMic = async () => {
    if (askRecording && askRecRef.current) {
      setAskRecording(false);
      const res = await askRecRef.current.stop();
      askRecRef.current = null;
      if (res.durationMs < MIN_REC_MS || res.blob.size < MIN_BLOB_BYTES) {
        showToast("Recording was too short.");
        return;
      }
      setAsking(true);
      try {
        const form = new FormData();
        form.append("audio", res.blob, audioFilename(res.mimeType));
        form.append("duration_ms", String(Math.round(res.durationMs)));
        const data = await aajApi.askAudio(form, hasOnlySamples);
        if (data.question || data.transcript) setAskQuery(data.question || data.transcript || "");
        setAskResult(data);
      } catch (err) {
        showToast(err instanceof Error ? err.message : "Could not process voice question.");
      } finally {
        setAsking(false);
      }
      return;
    }

    ensurePrivacy(async () => {
      try {
        const handle = await startAudioRecording({ maxSeconds: 30 });
        askRecRef.current = handle;
        setAskRecording(true);
      } catch (err) {
        showToast(err instanceof Error ? err.message : "Could not access microphone.");
      }
    });
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h1 className="font-serif-editorial text-3xl font-normal" style={{ color: "var(--ink)" }}>
          {t("letterTitle")}
        </h1>
      </div>

      {/* Sunday Weekly Letter Heirloom Stationery Card */}
      <section className="letter-stationery rounded-3xl p-6 sm:p-9 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b" style={{ borderColor: "var(--border)" }}>
          <div className="flex items-center gap-2.5">
            <Mail className="w-4 h-4" style={{ color: "var(--accent)" }} />
            <label htmlFor="letterLangSelect" className="text-sm font-medium" style={{ color: "var(--ink-soft)" }}>
              {t("letterLangLabel")}
            </label>
          </div>
          <div className="flex items-center gap-3">
            <span
              className="hidden sm:inline-flex items-center px-2.5 py-1 rounded-md border border-dashed text-[10px] font-mono-code uppercase tracking-widest"
              style={{ borderColor: "var(--border-strong)", color: "var(--ink-faint)" }}
            >
              {fmtDate(diaryDate(0), lang, { day: "2-digit", month: "short", year: "numeric" })}
            </span>
            <select
              id="letterLangSelect"
              value={letterLang}
              onChange={(e) => { setLetterLang(e.target.value); try { localStorage.setItem("aaj_letter_lang", e.target.value); } catch { /* ignore */ } }}
              className="rounded-xl border px-3 py-1.5 text-sm"
              style={{ backgroundColor: "var(--bg)", borderColor: "var(--border)", color: "var(--ink)" }}
            >
              <option value="auto">{t("letterLangAuto")}</option>
              {API_LANG_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        {!letterText ? (
          <div className="py-8 text-center space-y-4">
            <p className="text-sm sm:text-base max-w-md mx-auto leading-relaxed" style={{ color: "var(--ink-soft)" }}>
              {t("letterEmpty")}
            </p>
            <div className="flex flex-wrap items-center justify-center gap-3">
              <ClickSpark sparkColor="var(--warm)" sparkCount={6} sparkRadius={18}>
                <button
                  type="button"
                  disabled={generating}
                  onClick={() => handleGenerateLetter(false)}
                  className="px-6 py-2.5 rounded-full text-sm font-semibold cursor-pointer disabled:opacity-50"
                  style={{ backgroundColor: "var(--accent)", color: "var(--accent-ink)" }}
                >
                  {generating ? "Writing your letter…" : t("letterGen")}
                </button>
              </ClickSpark>
              {notEnough && (
                <button
                  type="button"
                  disabled={generating}
                  onClick={() => handleGenerateLetter(true)}
                  className="px-5 py-2.5 rounded-full text-sm font-medium border cursor-pointer disabled:opacity-50"
                  style={{ borderColor: "var(--border-strong)", color: "var(--ink)" }}
                >
                  {t("letterMakeNow")}
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="space-y-6">
            <div className="flex items-center justify-between gap-3">
              <p className="text-xs font-medium" style={{ color: "var(--ink-faint)" }}>
                Gathered from {letterCount} {letterCount === 1 ? "entry" : "entries"}
              </p>
              <img src="/logo.png" alt="" width={34} height={34} className="rounded-lg opacity-85" aria-hidden="true" />
            </div>

            <div className="font-serif-editorial text-lg sm:text-[1.18rem] leading-[1.8] max-w-[64ch] space-y-4" style={{ color: "var(--ink)" }}>
              {letterText.split(/\n{2,}/).map((para, idx) => {
                const isLatinStart = idx === 0 && /^[A-Za-z]/.test(para.trim());
                return (
                  <p key={idx} className={`whitespace-pre-wrap ${isLatinStart ? "letter-dropcap" : ""}`}>
                    {para}
                  </p>
                );
              })}
            </div>

            {/* Tactile Read-aloud player with ElasticSlider */}
            {audioChunks.length > 0 && (
              <div className="rounded-2xl border surface-well p-4 flex flex-wrap items-center gap-3.5">
                <button
                  type="button"
                  onClick={togglePlay}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-full text-sm font-semibold cursor-pointer"
                  style={{ backgroundColor: "var(--accent)", color: "var(--accent-ink)" }}
                >
                  {playing ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
                  {playing ? t("letterPause") || "Pause" : t("letterPlay") || "Listen"}
                </button>
                <ElasticSlider
                  min={0}
                  max={Math.max(1, totalDuration || 100)}
                  value={currentTime}
                  onChange={(next) => {
                    setCurrentTime(next);
                    if (audioRef.current) audioRef.current.currentTime = next;
                  }}
                  ariaLabel={t("letterSeekAria") || "Playback progress"}
                />
                <span className="text-xs font-medium tabular-nums" style={{ color: "var(--ink-faint)" }}>
                  {fmtAudioTime(currentTime)}
                  {totalDuration > 0 ? ` / ${fmtAudioTime(totalDuration)}` : ""}
                </span>
                <audio
                  ref={audioRef}
                  preload="none"
                  onLoadedMetadata={() => {
                    if (audioRef.current && Number.isFinite(audioRef.current.duration)) {
                      setTotalDuration(audioRef.current.duration);
                    }
                  }}
                  onTimeUpdate={() => {
                    if (audioRef.current) setCurrentTime(audioRef.current.currentTime);
                  }}
                  onEnded={handleAudioEnded}
                />
              </div>
            )}

            {/* Letter action row */}
            <div className="flex flex-wrap items-center gap-2 pt-2">
              <button
                type="button"
                disabled={generating}
                onClick={() => handleGenerateLetter(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-medium border cursor-pointer"
                style={{ borderColor: "var(--border)", color: "var(--ink)" }}
              >
                <RefreshCw className="w-3.5 h-3.5" />
                {generating ? "Writing…" : t("letterRegen")}
              </button>
              <button
                type="button"
                onClick={() => setShareOpen((v) => !v)}
                aria-expanded={shareOpen}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-medium border cursor-pointer"
                style={{
                  borderColor: shareOpen ? "var(--accent)" : "var(--border)",
                  backgroundColor: shareOpen ? "var(--accent-soft)" : "transparent",
                  color: shareOpen ? "var(--accent)" : "var(--ink)",
                }}
              >
                <Share2 className="w-3.5 h-3.5" />
                {t("shareBtn")}
              </button>
              <button
                type="button"
                onClick={() => printWeeklyLetter(letterText, `From ${letterCount} entries`, lang)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-medium border cursor-pointer"
                style={{ borderColor: "var(--border)", color: "var(--ink)" }}
              >
                <Printer className="w-3.5 h-3.5" />
                {t("exportPdf")}
              </button>
            </div>

            {/* Shareable PNG Card Studio */}
            {shareOpen && (
              <div
                className="rounded-2xl border p-5 space-y-4"
                style={{ backgroundColor: "var(--bg)", borderColor: "var(--border)" }}
              >
                <h3 className="font-serif-editorial text-xl font-normal" style={{ color: "var(--ink)" }}>
                  {t("shareTitle")}
                </h3>

                {sentences.length > 0 && (
                  <div className="space-y-1.5">
                    <label htmlFor="shareLineSelect" className="block text-xs font-medium" style={{ color: "var(--ink-soft)" }}>
                      {t("sharePickLine")}
                    </label>
                    <select
                      id="shareLineSelect"
                      value={shareLineIdx}
                      onChange={(e) => setShareLineIdx(Number(e.target.value))}
                      className="w-full rounded-xl border px-3 py-2 text-sm"
                      style={{ backgroundColor: "var(--surface)", borderColor: "var(--border)", color: "var(--ink)" }}
                    >
                      {sentences.map((s, idx) => (
                        <option key={idx} value={idx}>
                          {s.slice(0, 90)}
                          {s.length > 90 ? "…" : ""}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <label className="inline-flex items-center gap-2 text-sm cursor-pointer" style={{ color: "var(--ink)" }}>
                  <input
                    id="shareHideNames"
                    type="checkbox"
                    checked={shareHideNames}
                    onChange={(e) => setShareHideNames(e.target.checked)}
                  />
                  <span>{t("shareHideNames")}</span>
                </label>

                <div className="max-w-xs mx-auto">
                  <canvas
                    ref={canvasRef}
                    width={1080}
                    height={1350}
                    className="w-full h-auto rounded-xl border shadow-sm"
                    style={{ borderColor: "var(--border)" }}
                  />
                </div>

                <p className="text-xs text-center" style={{ color: "var(--ink-faint)" }}>
                  {t("sharePreviewNote")}
                </p>

                <div className="flex flex-wrap justify-center gap-2.5">
                  <button
                    type="button"
                    onClick={handleDownloadCard}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-sm font-semibold cursor-pointer"
                    style={{ backgroundColor: "var(--accent)", color: "var(--accent-ink)" }}
                  >
                    <Download className="w-4 h-4" />
                    {t("shareDownload")}
                  </button>
                  <button
                    type="button"
                    onClick={handleNativeShare}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-sm font-medium border cursor-pointer"
                    style={{ borderColor: "var(--border)", color: "var(--ink)" }}
                  >
                    <Share2 className="w-4 h-4" />
                    {t("shareShare")}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {letterMsg && (
          <p role="status" className="text-xs" style={{ color: "var(--ink-soft)" }}>
            {letterMsg}
          </p>
        )}
      </section>

      {/* Ask your diary */}
      <section
        className="rounded-3xl border p-6 sm:p-8 space-y-5"
        style={{ backgroundColor: "var(--surface)", borderColor: "var(--border)" }}
      >
        <div>
          <h2 className="font-serif-editorial text-2xl font-normal" style={{ color: "var(--ink)" }}>
            {t("askTitle")}
          </h2>
          <p className="text-sm mt-1" style={{ color: "var(--ink-soft)" }}>
            Ask in any language. Every answer cites the exact entry it came from.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          {STARTER_QUESTIONS.map((q) => (
            <button
              key={q}
              type="button"
              onClick={() => {
                setAskQuery(q);
                handleAskSubmit(undefined, q);
              }}
              className="px-3 py-1.5 rounded-full text-xs font-medium border transition-colors cursor-pointer"
              style={{ backgroundColor: "var(--bg)", borderColor: "var(--border)", color: "var(--ink-soft)" }}
            >
              {q}
            </button>
          ))}
        </div>

        <form onSubmit={(e) => handleAskSubmit(e)} className="flex flex-wrap sm:flex-nowrap items-center gap-2">
          <div className="relative flex-1 min-w-[200px]">
            <Search
              className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
              style={{ color: "var(--ink-faint)" }}
            />
            <input
              type="text"
              maxLength={500}
              value={askQuery}
              onChange={(e) => setAskQuery(e.target.value)}
              placeholder={t("askPlaceholder")}
              aria-label={t("askLabel")}
              className="w-full h-11 pl-10 pr-4 rounded-xl border text-sm"
              style={{ backgroundColor: "var(--bg)", borderColor: "var(--border)", color: "var(--ink)" }}
            />
          </div>
          <button
            type="submit"
            disabled={asking || !askQuery.trim()}
            className="h-11 px-5 rounded-xl text-sm font-semibold cursor-pointer disabled:opacity-50"
            style={{ backgroundColor: "var(--accent)", color: "var(--accent-ink)" }}
          >
            {asking ? "Checking…" : t("askBtn")}
          </button>
          <button
            type="button"
            onClick={toggleAskMic}
            aria-pressed={askRecording}
            className="h-11 px-4 rounded-xl text-sm font-medium inline-flex items-center gap-1.5 border cursor-pointer"
            style={{
              backgroundColor: askRecording ? "var(--record)" : "var(--bg)",
              borderColor: askRecording ? "var(--record)" : "var(--border)",
              color: askRecording ? "#FFFFFF" : "var(--ink)",
            }}
          >
            {askRecording ? <Square className="w-4 h-4 fill-current" /> : <Mic className="w-4 h-4" />}
            <span>{askRecording ? "Stop" : "Voice"}</span>
          </button>
        </form>

        {askResult && (
          <div
            className="rounded-2xl border p-5 space-y-3"
            style={{ backgroundColor: "var(--bg)", borderColor: "var(--border)" }}
          >
            {hasOnlySamples && (
              <span
                className="inline-flex px-2.5 py-0.5 rounded-full text-[11px] font-medium"
                style={{ backgroundColor: "var(--warm-soft)", color: "var(--warm)" }}
              >
                {t("sampleTag")}
              </span>
            )}
            <p className="text-sm sm:text-base leading-relaxed" style={{ color: "var(--ink)" }}>
              {askResult.answer}
            </p>
            {askResult.citations && askResult.citations.length > 0 && (
              <div className="pt-2 border-t flex flex-wrap gap-2" style={{ borderColor: "var(--border)" }}>
                {askResult.citations.map((c) => (
                  <button
                    key={`${c.entry_id}-${c.entry_date}`}
                    type="button"
                    onClick={() => openEntryModal(c.entry_id)}
                    className="px-3 py-1 rounded-full text-xs font-medium border cursor-pointer hover:underline"
                    style={{ backgroundColor: "var(--surface)", borderColor: "var(--border)", color: "var(--accent)" }}
                  >
                    {c.entry_date} {c.title ? `— ${c.title}` : ""}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
};
