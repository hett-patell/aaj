import React, { useMemo, useState } from "react";
import { Compass, History, Mic, Sparkles, Trophy } from "lucide-react";
import { useAaj } from "../context/AajContext";
import { VoiceRecorderStage } from "../components/VoiceRecorderStage";
import { EntryCard } from "../components/EntryCard";
import { AnimatedList } from "../components/bits/AnimatedList";
import { diaryDate, fmtDate } from "../utils/dates";
import { normTags, onThisDayPick } from "../utils/entries";

export const TodayPage: React.FC = () => {
  const {
    lang,
    t,
    entries,
    loadingEntries,
    hasOnlySamples,
    hasSamples,
    clearSamples,
    showToast,
    triggerGlobalMic,
    openEntryModal,
  } = useAaj();

  const [clearing, setClearing] = useState(false);

  const todayIso = diaryDate(0);
  const personalEntries = useMemo(
    () => (hasOnlySamples ? entries : entries.filter((e) => !e.is_sample)),
    [entries, hasOnlySamples]
  );
  const todayEntries = useMemo(
    () => personalEntries.filter((e) => e.entry_date === todayIso),
    [personalEntries, todayIso]
  );
  const recentIfEmpty = todayEntries.length === 0 ? personalEntries.slice(0, 4) : [];
  const resurface = useMemo(() => onThisDayPick(entries), [entries]);

  // Most recent intention from an earlier day (or latest entry if none earlier)
  const latestIntention = useMemo(() => {
    const prior = personalEntries.filter((e) => e.entry_date < todayIso);
    const pool = prior.length ? prior : personalEntries;
    for (const entry of pool) {
      const ints = normTags(entry.intentions);
      if (ints.length > 0) {
        return { text: ints[0].name, entryId: entry.id, date: entry.entry_date };
      }
    }
    return null;
  }, [personalEntries, todayIso]);

  // Today's wins (or most recent wins if today has none yet)
  const todayWins = useMemo(() => {
    const out: Array<{ text: string; entryId: string }> = [];
    for (const entry of todayEntries) {
      for (const w of normTags(entry.wins)) {
        out.push({ text: w.name, entryId: entry.id });
      }
    }
    return out.slice(0, 4);
  }, [todayEntries]);

  const handleClearSamples = async () => {
    setClearing(true);
    try {
      await clearSamples();
      showToast(t("sampleCleared"));
    } catch {
      showToast(t("genericError"));
    } finally {
      setClearing(false);
    }
  };

  return (
    <div className="space-y-8">
      <VoiceRecorderStage />

      {/* Yesterday's Intention & Today's Wins Cotton Slip */}
      {(latestIntention || todayWins.length > 0) && (
        <section
          aria-label={`${t("detailIntention")} · ${t("detailWin")}`}
          className="rounded-2xl border surface-well px-4 sm:px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          {latestIntention && (
            <button
              type="button"
              onClick={() => openEntryModal(latestIntention.entryId)}
              className="flex items-start gap-2.5 text-left group cursor-pointer"
            >
              <Compass
                className="w-4 h-4 mt-0.5 shrink-0"
                style={{ color: "var(--accent)" }}
                aria-hidden="true"
              />
              <span className="text-xs sm:text-sm leading-snug" style={{ color: "var(--ink-soft)" }}>
                <span className="font-semibold" style={{ color: "var(--ink)" }}>
                  {t("meantTo")}{" "}
                </span>
                <span className="font-serif-editorial italic text-[0.96rem] group-hover:underline" style={{ color: "var(--ink)" }}>
                  {latestIntention.text}
                </span>
              </span>
            </button>
          )}

          {todayWins.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 sm:justify-end">
              {todayWins.map((win, idx) => (
                <button
                  key={`${win.entryId}-${idx}`}
                  type="button"
                  onClick={() => openEntryModal(win.entryId)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium cursor-pointer transition-transform hover:scale-[1.02]"
                  style={{ backgroundColor: "var(--warm-soft)", color: "var(--warm-text)" }}
                >
                  <Trophy className="w-3 h-3 shrink-0" aria-hidden="true" />
                  <span className="max-w-[26ch] truncate">{win.text}</span>
                </button>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Sample bar */}
      {hasSamples && (
        <div
          className="rounded-2xl border px-5 py-3.5 flex flex-wrap items-center justify-between gap-3"
          style={{ backgroundColor: "var(--warm-soft)", borderColor: "var(--border)" }}
        >
          <div className="flex items-center gap-2 text-sm font-medium" style={{ color: "var(--ink)" }}>
            <Sparkles className="w-4 h-4 shrink-0" style={{ color: "var(--warm-text)" }} />
            <span>{t("sampleBarTitle")}</span>
          </div>
          <button
            type="button"
            disabled={clearing}
            onClick={handleClearSamples}
            className="px-3.5 py-1.5 rounded-full text-xs font-semibold border cursor-pointer"
            style={{ backgroundColor: "var(--surface)", borderColor: "var(--border)", color: "var(--ink)" }}
          >
            {t("clearSample")}
          </button>
        </div>
      )}

      {/* Today's entries */}
      <section aria-labelledby="todayEntriesTitle" className="space-y-4">
        <div className="flex items-baseline justify-between gap-3">
          <h2 id="todayEntriesTitle" className="font-serif-editorial text-2xl font-normal" style={{ color: "var(--ink)" }}>
            {t("todayEntriesTitle")}
          </h2>
          {personalEntries.length > 0 && (
            <span className="text-xs font-medium" style={{ color: "var(--ink-faint)" }}>
              {personalEntries.length === 1 ? t("totalChipOne") : t("totalChip", { n: personalEntries.length })}
            </span>
          )}
        </div>

        {loadingEntries ? (
          <div className="space-y-3" aria-hidden="true">
            {[0, 1].map((i) => (
              <div
                key={i}
                className="h-28 rounded-2xl border animate-pulse"
                style={{ backgroundColor: "var(--surface)", borderColor: "var(--border)" }}
              />
            ))}
          </div>
        ) : todayEntries.length > 0 ? (
          <AnimatedList
            items={todayEntries}
            keyExtractor={(e) => e.id}
            renderItem={(entry) => <EntryCard entry={entry} />}
          />
        ) : (
          <div className="space-y-5">
            <div className="rounded-2xl border surface-sheet px-6 py-8 text-center space-y-3">
              <p className="text-sm sm:text-base max-w-md mx-auto" style={{ color: "var(--ink-soft)" }}>
                {t("todayEmpty")}
              </p>
              <button
                type="button"
                onClick={triggerGlobalMic}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-full text-sm font-semibold cursor-pointer"
                style={{ background: "var(--orb-grad)", boxShadow: "var(--orb-shadow)", color: "#FFFFFF" }}
              >
                <Mic className="w-4 h-4" />
                {t("emptyMicAction")}
              </button>
            </div>

            {recentIfEmpty.length > 0 && (
              <div className="space-y-3">
                <h3 className="text-sm font-medium" style={{ color: "var(--ink-faint)" }}>
                  {t("recentTitle")}
                </h3>
                <AnimatedList
                  items={recentIfEmpty}
                  keyExtractor={(e) => e.id}
                  renderItem={(entry) => <EntryCard entry={entry} highlightDate />}
                />
              </div>
            )}
          </div>
        )}
      </section>

      {/* Stacked-Paper "On This Day" Keepsake Card */}
      {resurface && (
        <section
          aria-labelledby="resurfaceTitle"
          className="stacked-keepsake rounded-3xl border surface-tinted p-5 sm:p-6 space-y-3"
        >
          <div className="flex items-center gap-2">
            <History className="w-4 h-4" style={{ color: "var(--accent)" }} />
            <h2 id="resurfaceTitle" className="font-serif-editorial text-xl font-normal" style={{ color: "var(--ink)" }}>
              {t("onThisDayTitle")} — {fmtDate(resurface.entry_date, lang, { day: "numeric", month: "long" })}
            </h2>
          </div>
          <EntryCard entry={resurface} compact />
        </section>
      )}
    </div>
  );
};
