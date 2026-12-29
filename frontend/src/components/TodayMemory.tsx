import React, { useMemo, useState } from "react";
import { ArrowDownRight, ArrowRight, BookOpen, Feather, Quote, Search, X } from "lucide-react";
import { useAaj } from "../context/AajContext";
import type { DiaryEntry } from "../types/aaj";
import { fmtDate } from "../utils/dates";
import { buildLocalLetter } from "../utils/entries";
import { groundedMemory, sampleTourEntries } from "../utils/today";
import { EntryCard } from "./EntryCard";

export const TodayMemory: React.FC<{ entry?: DiaryEntry; loading: boolean }> = ({ entry, loading }) => {
  const { t, openEntryModal, navigate } = useAaj();
  const quote = entry ? groundedMemory(entry) : undefined;
  const openAsk = () => {
    // LetterPage consumes the flag on mount, after its lazy bundle is ready.
    try { sessionStorage.setItem("aaj_focus_ask", "1"); } catch { /* navigation still works */ }
    navigate("letter");
  };
  return (
    <aside className="today-memory" aria-labelledby="memoryPreviewTitle">
      <section className="memory-preview surface-sheet rounded-3xl border">
        <div className="flex items-start justify-between gap-3 mb-4">
          <div className="min-w-0">
            <p className="editorial-kicker"><BookOpen className="w-3.5 h-3.5" aria-hidden="true" />{t("uiMemoryKicker")}</p>
            <h2 id="memoryPreviewTitle" className="font-serif-editorial text-[1.9rem] leading-tight mt-2" style={{ color: "var(--ink)" }}>{t("uiMemoryTitle")}</h2>
          </div>
          <span className="memory-bookmark" aria-hidden="true"><Feather className="w-5 h-5" strokeWidth={1.6} /></span>
        </div>
        {loading ? (
          <div role="status" aria-label={t("uiLoading")} className="route-skeleton space-y-3">
            <span className="block h-5 rounded w-2/3" /><span className="block h-3 rounded w-full" /><span className="block h-3 rounded w-4/5" />
          </div>
        ) : entry ? (
          <>
            <EntryCard entry={entry} compact />
            {quote && (
              <button type="button" className="memory-evidence group" onClick={() => openEntryModal(entry.id, quote.quote)}>
                <Quote size={17} strokeWidth={1.5} aria-hidden="true" className="shrink-0 mt-0.5" />
                <span className="min-w-0 flex-1">
                  <span className="block text-xs font-semibold mb-1">{t("uiExactWords")} · {quote.name}</span>
                  <span className="block text-sm font-serif-editorial italic leading-relaxed line-clamp-2">“{quote.quote}”</span>
                </span>
                <ArrowDownRight className="w-4 h-4 shrink-0" aria-hidden="true" />
              </button>
            )}
          </>
        ) : (
          <div className="memory-empty rounded-2xl border p-5 flex gap-3 items-start" style={{ borderColor: "var(--border)" }}>
            <Feather className="w-5 h-5 shrink-0 mt-0.5" style={{ color: "var(--accent)" }} aria-hidden="true" />
            <p className="text-sm leading-relaxed" style={{ color: "var(--ink-soft)" }}>{t("uiMemoryEmpty")}</p>
          </div>
        )}
      </section>
      <button type="button" onClick={openAsk} className="memory-ask group w-full rounded-2xl text-left">
        <span className="memory-ask-icon"><Search className="w-5 h-5" strokeWidth={1.7} aria-hidden="true" /></span>
        <span className="flex-1 min-w-0">
          <span className="block font-semibold text-base leading-snug">{t("uiAskDiary")}</span>
          <span className="block text-xs leading-relaxed mt-1 opacity-85">{t("uiAskLede")}</span>
        </span>
        <ArrowRight className="w-5 h-5 shrink-0" aria-hidden="true" />
      </button>
    </aside>
  );
};

const TOUR_STORAGE = "aaj_sample_tour_dismissed_v1";
const TOUR_STEPS = ["uiTourCapture", "uiTourMemory", "uiTourLetter"] as const;

/** Guide runs locally on explicitly labeled stored examples, never invoking AI services. */
export const SampleJourney: React.FC<{ entries: DiaryEntry[] }> = ({ entries }) => {
  const { t, lang, openEntryModal, navigate } = useAaj();
  const [dismissed, setDismissed] = useState(() => {
    try { return localStorage.getItem(TOUR_STORAGE) === "1"; } catch { return false; }
  });
  const [step, setStep] = useState(0);
  const { samples, memory } = useMemo(() => sampleTourEntries(entries), [entries]);
  if (!memory) return null;
  const grounded = groundedMemory(memory);
  const localLetter = buildLocalLetter(samples, lang, { includeSample: true, force: true });
  const toggleDismissed = (value: boolean) => {
    setDismissed(value);
    try { localStorage.setItem(TOUR_STORAGE, value ? "1" : "0"); } catch { /* private mode */ }
    if (!value) setStep(0);
  };
  if (dismissed) return (
    <button id="sampleTourJump" type="button" onClick={() => toggleDismissed(false)} className="inline-flex items-center gap-2 text-sm font-semibold py-2 cursor-pointer" style={{ color: "var(--accent)" }}>
      <BookOpen className="w-4 h-4" aria-hidden="true" /> {t("uiSampleTour")} <ArrowRight className="w-4 h-4" aria-hidden="true" />
    </button>
  );
  return (
    <section id="sampleTourJump" tabIndex={-1} aria-labelledby="sampleTourTitle" className="sample-journey rounded-3xl border p-4 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="editorial-kicker"><span className="sample-dot" aria-hidden="true" />{t("sampleTag")} · {t("uiTourLocal")}</p>
          <h2 id="sampleTourTitle" className="mt-1.5 font-serif-editorial text-2xl" style={{ color: "var(--ink)" }}>{t("uiSampleTour")}</h2>
          <p className="mt-1 text-sm" style={{ color: "var(--ink-soft)" }}>{t("uiTourLede")}</p>
        </div>
        <button type="button" aria-label={t("uiTourDismiss")} title={t("uiTourDismiss")} onClick={() => toggleDismissed(true)} className="journal-icon-button"><X size={18} aria-hidden="true" /></button>
      </div>
      <div className="sample-tour-steps grid grid-cols-3 gap-1.5 mt-4" role="group" aria-label={t("uiSampleTour")}>
        {TOUR_STEPS.map((key, index) => (
          <button key={key} type="button" onClick={() => setStep(index)} aria-pressed={step === index} className="sample-tour-step">
            <span className="sample-tour-num" aria-hidden="true">0{index + 1}</span><span>{t(key)}</span>
          </button>
        ))}
      </div>
      <div className="sample-tour-sheet mt-3 rounded-xl border p-3 sm:p-4" aria-live="polite">
        <p className="text-[11px] font-semibold mb-2 flex flex-wrap items-center gap-1.5" style={{ color: "var(--warm-text)" }}>
          {t("sampleTag")} · {step === 2 ? t("uiTourLetterPreview") : fmtDate(memory.entry_date, lang)}
        </p>
        {step === 0 && <p className="font-serif-editorial text-base leading-relaxed" style={{ color: "var(--ink)" }}>“{memory.transcript}”</p>}
        {step === 1 && <>
          <p className="font-serif-editorial text-lg" style={{ color: "var(--ink)" }}>{memory.title}</p>
          <p className="text-sm leading-relaxed mt-1" style={{ color: "var(--ink-soft)" }}>{grounded ? `“${grounded.quote}”` : memory.transcript}</p>
          {grounded && <span className="memory-tag mt-2 inline-block">{grounded.name}</span>}
          <button type="button" className="sample-source-link mt-3" onClick={() => openEntryModal(memory.id, grounded?.quote)}>{t("uiOpenSource")} <ArrowRight size={14} aria-hidden="true" /></button>
        </>}
        {step === 2 && <>
          <p className="font-serif-editorial text-lg" style={{ color: "var(--ink)" }}>{localLetter.letter || t("uiTourLetterLead")}</p>
          <button type="button" className="sample-source-link mt-3" onClick={() => { try { sessionStorage.setItem("aaj_focus_letter", "1"); } catch {} navigate("letter"); }}>{t("uiTourLetterPreview")} <ArrowRight size={14} aria-hidden="true" /></button>
          <div className="space-y-2 mt-2">
            {samples.slice(0, 2).map((entry) => (
              <button type="button" key={entry.id} className="w-full text-left rounded-lg p-2 border hover:border-[var(--border-strong)]" onClick={() => openEntryModal(entry.id, groundedMemory(entry)?.quote)} style={{ borderColor: "var(--border)" }}>
                <span className="block text-xs mb-0.5" style={{ color: "var(--accent)" }}>{fmtDate(entry.entry_date, lang)} · {entry.title}</span>
                <span className="block text-sm leading-relaxed line-clamp-2" style={{ color: "var(--ink)" }}>“{groundedMemory(entry)?.quote || entry.transcript}”</span>
              </button>
            ))}
          </div>
        </>}
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs" style={{ color: "var(--ink-faint)" }}>{t("uiTourStep", { n: step + 1 })}</span>
        {step < 2 ? <button type="button" onClick={() => setStep(step + 1)} className="sample-source-link">{t("uiTourNext")} <ArrowRight size={16} aria-hidden="true" /></button> : <button type="button" onClick={() => toggleDismissed(true)} className="sample-source-link">{t("uiTourDone")} <ArrowRight size={16} aria-hidden="true" /></button>}
      </div>
    </section>
  );
};
