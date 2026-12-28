import React from "react";
import { User } from "lucide-react";
import type { DiaryEntry, MoodKey } from "../types/aaj";
import { useAaj } from "../context/AajContext";
import { fmtDate } from "../utils/dates";
import { MOODS, moodOf, normTags } from "../utils/entries";
import { langName } from "../data/languages";

interface EntryCardProps {
  entry: DiaryEntry;
  compact?: boolean;
  highlightDate?: boolean;
}

const MOOD_PILL_STYLE: Record<MoodKey, { bg: string; color: string; dot: string }> = {
  happy: { bg: "var(--sage-soft)", color: "var(--sage)", dot: "var(--sage)" },
  calm: { bg: "var(--accent-soft)", color: "var(--accent)", dot: "var(--accent)" },
  mixed: { bg: "var(--warm-soft)", color: "var(--warm-text)", dot: "var(--warm)" },
  tired: { bg: "var(--tired-soft)", color: "var(--tired-text)", dot: "var(--tired)" },
  stressed: { bg: "var(--stressed-soft)", color: "var(--stressed-text)", dot: "var(--stressed)" },
  sad: { bg: "var(--heavy-soft)", color: "var(--heavy)", dot: "var(--heavy)" },
};

export const EntryCard: React.FC<EntryCardProps> = ({ entry, compact = false, highlightDate = false }) => {
  const { lang, t, openEntryModal, navigate } = useAaj();
  const mood = moodOf(entry);
  const moodLabel = t(MOODS[mood].labelKey);
  const moodStyle = MOOD_PILL_STYLE[mood];
  const people = normTags(entry.people);
  const themes = normTags(entry.themes);
  const snippet = (entry.summary || entry.transcript || "").trim();

  const dayNum = fmtDate(entry.entry_date, lang, { day: "2-digit" });
  const monthShort = fmtDate(entry.entry_date, lang, { month: "short" });
  const weekdayShort = fmtDate(entry.entry_date, lang, { weekday: "short" });

  return (
    <article className="group relative rounded-2xl border surface-sheet transition-all overflow-hidden hover:border-[var(--border-strong)]">
      {/* Slim mood ribbon on mobile only; desktop uses the editorial date spine */}
      <div className={`sm:hidden absolute inset-y-0 left-0 w-1 mood-bar-${mood}`} aria-hidden="true" />

      <div className="flex items-stretch">
        {/* Editorial Date Spine (sm+) */}
        {!compact && (
          <div
            className="hidden sm:flex flex-col items-center justify-start w-[4.6rem] shrink-0 py-4 px-2 border-r text-center select-none"
            style={{
              borderColor: "var(--border)",
              backgroundColor: "color-mix(in srgb, var(--surface-tint) 55%, transparent)",
            }}
            aria-hidden="true"
          >
            <span
              className="font-serif-editorial text-2xl leading-none font-normal tabular-nums"
              style={{ color: highlightDate ? "var(--accent)" : "var(--ink)" }}
            >
              {dayNum}
            </span>
            <span
              className="mt-1 text-[10px] font-semibold uppercase tracking-wider"
              style={{ color: "var(--ink-faint)" }}
            >
              {monthShort}
            </span>
            <span className="text-[10px]" style={{ color: "var(--ink-faint)" }}>
              {weekdayShort}
            </span>
            <span
              className={`mt-2.5 w-2 h-2 rounded-full mood-bar-${mood}`}
              title={moodLabel}
            />
          </div>
        )}

        <div className={`flex-1 min-w-0 ${compact ? "px-4 sm:px-5 py-3.5" : "pl-4 sm:pl-5 pr-4 sm:pr-5 py-4"}`}>
          <button
            type="button"
            onClick={() => openEntryModal(entry.id)}
            className="entry-card-main w-full text-left cursor-pointer"
          >
            <div className="flex flex-wrap items-baseline justify-between gap-2 mb-1.5">
              <h3
                className="font-serif-editorial text-lg sm:text-[1.2rem] font-medium leading-snug group-hover:underline decoration-1 underline-offset-4"
                style={{ color: "var(--ink)" }}
              >
                {entry.title || fmtDate(entry.entry_date, lang, { day: "numeric", month: "short" })}
              </h3>
              <div className="flex items-center gap-1.5 text-xs shrink-0">
                {entry.is_sample && (
                  <span
                    className="px-2 py-0.5 rounded-full font-medium"
                    style={{ backgroundColor: "var(--warm-soft)", color: "var(--warm-text)" }}
                  >
                    {t("sampleTag") || "Sample"}
                  </span>
                )}
                {entry.is_local && (
                  <span
                    className="px-2 py-0.5 rounded-full font-medium"
                    style={{ backgroundColor: "var(--accent-soft)", color: "var(--accent)" }}
                  >
                    {entry._syncError ? t("syncFailedTag") : t("savedOnPhone")}
                  </span>
                )}
                <span
                  className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full font-medium"
                  style={{ backgroundColor: moodStyle.bg, color: moodStyle.color }}
                >
                  <span
                    className="w-1.5 h-1.5 rounded-full"
                    style={{ backgroundColor: moodStyle.dot }}
                    aria-hidden="true"
                  />
                  {moodLabel}
                </span>
              </div>
            </div>

            <p
              className={`text-sm sm:text-[0.94rem] leading-relaxed max-w-[68ch] ${
                compact ? "line-clamp-2" : "line-clamp-3"
              }`}
              style={{ color: "var(--ink-soft)" }}
            >
              {snippet}
            </p>

            <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs" style={{ color: "var(--ink-faint)" }}>
              <span
                className={`${compact ? "" : "sm:hidden"} ${highlightDate ? "font-medium" : ""}`}
                style={highlightDate ? { color: "var(--accent)" } : undefined}
              >
                {fmtDate(entry.entry_date, lang, { weekday: "short", day: "numeric", month: "short" })}
              </span>
              <span>{langName(entry.language)}</span>
              {typeof entry.similarity === "number" && (
                <span>{Math.round(entry.similarity * 100)}% match</span>
              )}
            </div>
          </button>

          {(people.length > 0 || themes.length > 0) && !compact && (
            <div className="mt-3 pt-2.5 border-t flex flex-wrap items-center gap-1.5" style={{ borderColor: "var(--border)" }}>
              {people.map((p) => (
                <button
                  key={`p-${p.name}`}
                  type="button"
                  data-person={p.name}
                  onClick={(ev) => {
                    ev.stopPropagation();
                    navigate("person", p.name);
                  }}
                  className="person-chip cursor-pointer"
                >
                  <User className="w-3 h-3" />
                  {p.name}
                </button>
              ))}
              {themes.slice(0, 4).map((th) => (
                <span
                  key={`t-${th.name}`}
                  className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs"
                  style={{ backgroundColor: "var(--surface-well)", color: "var(--ink-soft)" }}
                >
                  {th.name}
                </span>
              ))}
            </div>
          )}
        </div>
      </div>
    </article>
  );
};
