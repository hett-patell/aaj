import React, { useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Search, Sparkles, X } from "lucide-react";
import { useAaj } from "../context/AajContext";
import { EntryCard } from "../components/EntryCard";
import { AnimatedList } from "../components/bits/AnimatedList";
import { aajApi } from "../api/client";
import { diaryDate, fmtDate } from "../utils/dates";
import { MOOD_ORDER, MOODS, moodOf } from "../utils/entries";
import type { DiaryEntry, MoodKey } from "../types/aaj";
import { LANG_INFO } from "../data/languages";

export const CalendarPage: React.FC = () => {
  const { entries, hasOnlySamples, ensurePrivacy, lang, t, health } = useAaj();
  const todayIso = diaryDate(0);
  const [todayY, todayM] = todayIso.split("-").map(Number);

  const [viewYear, setViewYear] = useState(todayY);
  const [viewMonth, setViewMonth] = useState(todayM); // 1-12
  const [selectedDate, setSelectedDate] = useState<string | null>(null);

  const [query, setQuery] = useState("");
  const [semantic, setSemantic] = useState(false);
  const [searching, setSearching] = useState(false);
  const [searchHits, setSearchHits] = useState<DiaryEntry[] | null>(null);
  const [searchedFor, setSearchedFor] = useState("");
  // Entries that existed when the search ran: one missing now has been deleted.
  const knownIdsRef = useRef<Set<string>>(new Set());

  const semanticAvailable = health?.features?.semantic_search !== false;

  const entriesByDate = useMemo(() => {
    const map = new Map<string, DiaryEntry[]>();
    for (const e of entries) {
      const list = map.get(e.entry_date) || [];
      list.push(e);
      map.set(e.entry_date, list);
    }
    return map;
  }, [entries]);

  const monthLabel = useMemo(() => {
    const dt = new Date(Date.UTC(viewYear, viewMonth - 1, 15));
    const locale = LANG_INFO[lang]?.locale || "en-IN";
    try {
      return new Intl.DateTimeFormat(locale, { month: "long", year: "numeric", timeZone: "UTC" }).format(dt);
    } catch {
      return `${viewYear}-${String(viewMonth).padStart(2, "0")}`;
    }
  }, [viewYear, viewMonth, lang]);

  const calendarCells = useMemo(() => {
    const firstDow = new Date(Date.UTC(viewYear, viewMonth - 1, 1)).getUTCDay();
    const daysInMonth = new Date(Date.UTC(viewYear, viewMonth, 0)).getUTCDate();
    const cells: Array<{ iso: string | null; day: number | null }> = [];
    for (let i = 0; i < firstDow; i++) cells.push({ iso: null, day: null });
    for (let d = 1; d <= daysInMonth; d++) {
      const iso = `${viewYear}-${String(viewMonth).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
      cells.push({ iso, day: d });
    }
    return cells;
  }, [viewYear, viewMonth]);

  const shiftMonth = (delta: number) => {
    let m = viewMonth + delta;
    let y = viewYear;
    if (m < 1) {
      m = 12;
      y--;
    } else if (m > 12) {
      m = 1;
      y++;
    }
    setViewMonth(m);
    setViewYear(y);
  };

  const handleSearch = async (ev: React.FormEvent) => {
    ev.preventDefault();
    const q = query.trim();
    if (!q) {
      setSearchHits(null);
      return;
    }
    const runSearch = async () => {
      setSearching(true);
      knownIdsRef.current = new Set(entries.map((e) => e.id));
      setSearchedFor(q);
      try {
        if (semantic && semanticAvailable) {
          const res = await aajApi.semanticSearch(q, hasOnlySamples);
          setSearchHits(res.entries || []);
        } else {
          const res = await aajApi.entries(q);
          setSearchHits(res.entries || []);
        }
      } catch {
        // Local fallback search
        const low = q.toLowerCase();
        const pool = hasOnlySamples ? entries : entries.filter((e) => !e.is_sample);
        setSearchHits(
          pool.filter((e) =>
            `${e.title || ""} ${e.transcript} ${e.summary || ""}`.toLowerCase().includes(low)
          )
        );
      } finally {
        setSearching(false);
      }
    };
    if (semantic && semanticAvailable) {
      ensurePrivacy(() => {
        void runSearch();
      });
      return;
    }
    await runSearch();
  };

  const clearSearch = () => {
    setQuery("");
    setSearchHits(null);
  };

  // Results follow edits and deletes made while they are on screen.
  const searchResults = useMemo(() => {
    if (!searchHits) return null;
    const live = new Map(entries.map((e) => [e.id, e]));
    return searchHits.flatMap((hit) => {
      const now = live.get(hit.id);
      if (now) return [{ ...now, similarity: hit.similarity }];
      return knownIdsRef.current.has(hit.id) ? [] : [hit];
    });
  }, [searchHits, entries]);

  const displayedEntries = useMemo(() => {
    if (searchResults !== null) return searchResults;
    if (selectedDate) return entriesByDate.get(selectedDate) || [];
    return entries;
  }, [searchResults, selectedDate, entriesByDate, entries]);

  const listHeading =
    searchResults !== null
      ? searchResults.length === 1
        ? t("calSearchTitleOne", { q: searchedFor })
        : t("calSearchTitle", { n: searchResults.length, q: searchedFor })
      : selectedDate
      ? t("calDayTitle", { date: fmtDate(selectedDate, lang) })
      : t("calAllTitle");

  // 1 Jan 2023 was a Sunday, matching the first column.
  const weekdays = Array.from({ length: 7 }, (_, i) => fmtDate(`2023-01-0${i + 1}`, lang, { weekday: "short" }));

  const isCurrentMonth = viewYear === todayY && viewMonth === todayM;

  // Monthly Mood Ribbon counts for the viewed month
  const monthMoodCounts = useMemo(() => {
    const prefix = `${viewYear}-${String(viewMonth).padStart(2, "0")}-`;
    const counts: Record<MoodKey, number> = {
      happy: 0,
      calm: 0,
      mixed: 0,
      tired: 0,
      stressed: 0,
      sad: 0,
    };
    let total = 0;
    for (const e of entries) {
      if (e.entry_date.startsWith(prefix)) {
        counts[moodOf(e)]++;
        total++;
      }
    }
    return { counts, total };
  }, [entries, viewYear, viewMonth]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h1 className="font-serif-editorial text-3xl font-normal" style={{ color: "var(--ink)" }}>
          {t("calendarTitle")}
        </h1>
      </div>

      {/* Search bar */}
      <form onSubmit={handleSearch} role="search" className="space-y-2.5">
        <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
          <div className="relative flex-1 min-w-[200px]">
            <Search
              className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
              style={{ color: "var(--ink-faint)" }}
            />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t("searchPlaceholder")}
              aria-label={t("searchLabel")}
              className="w-full h-11 pl-10 pr-9 rounded-xl border text-sm"
              style={{ backgroundColor: "var(--surface)", borderColor: "var(--border)", color: "var(--ink)" }}
            />
            {query && (
              <button
                type="button"
                onClick={clearSearch}
                aria-label={t("searchClear")}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-full cursor-pointer"
                style={{ color: "var(--ink-faint)" }}
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
          <button
            type="submit"
            disabled={searching}
            aria-busy={searching}
            className="h-11 px-5 rounded-xl text-sm font-semibold cursor-pointer disabled:opacity-50"
            style={{ backgroundColor: "var(--accent)", color: "var(--accent-ink)" }}
          >
            {t("searchBtn")}
          </button>
        </div>

        {semanticAvailable && (
          <label className="inline-flex items-center gap-2 text-xs cursor-pointer" style={{ color: "var(--ink-soft)" }}>
            <input
              type="checkbox"
              checked={semantic}
              onChange={(e) => setSemantic(e.target.checked)}
            />
            <Sparkles className="w-3.5 h-3.5" style={{ color: "var(--accent)" }} />
            <span>{t("searchMeaning")}</span>
          </label>
        )}
      </form>

      {/* Two-column desktop layout: Calendar sheet + Entry ledger */}
      <div className="grid lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-5 rounded-2xl border surface-sheet p-5">
          <div className="flex items-center justify-between mb-3">
            <button
              type="button"
              onClick={() => shiftMonth(-1)}
              aria-label={t("calPrev")}
              className="w-8 h-8 rounded-lg border inline-flex items-center justify-center cursor-pointer"
              style={{ borderColor: "var(--border)", color: "var(--ink-soft)" }}
            >
              <ChevronLeft className="w-4 h-4" />
            </button>

            <div className="flex items-center gap-2">
              <h2 className="font-serif-editorial text-lg font-medium" style={{ color: "var(--ink)" }}>
                {monthLabel}
              </h2>
              {!isCurrentMonth && (
                <button
                  type="button"
                  onClick={() => {
                    setViewYear(todayY);
                    setViewMonth(todayM);
                  }}
                  className="text-xs font-medium px-2 py-0.5 rounded-full cursor-pointer"
                  style={{ backgroundColor: "var(--accent-soft)", color: "var(--accent)" }}
                >
                  {t("calToday")}
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={() => shiftMonth(1)}
              aria-label={t("calNext")}
              className="w-8 h-8 rounded-lg border inline-flex items-center justify-center cursor-pointer"
              style={{ borderColor: "var(--border)", color: "var(--ink-soft)" }}
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          {/* Monthly Mood Ribbon */}
          {monthMoodCounts.total > 0 && (
            <div className="mb-4 space-y-1.5">
              <div
                className="h-2 w-full rounded-full overflow-hidden flex gap-0.5"
                style={{ backgroundColor: "var(--surface-well)" }}
                role="img"
                aria-label={`${t("moodTitle")}, ${monthLabel}: ${MOOD_ORDER
                  .filter((m) => monthMoodCounts.counts[m] > 0)
                  .map((m) => `${monthMoodCounts.counts[m]} ${t(MOODS[m].labelKey)}`)
                  .join(", ")}`}
              >
                {MOOD_ORDER.map((m) => {
                  const c = monthMoodCounts.counts[m];
                  if (!c) return null;
                  const pct = (c / monthMoodCounts.total) * 100;
                  return (
                    <span
                      key={m}
                      className={`h-full mood-bar-${m}`}
                      style={{ width: `${pct}%` }}
                      title={`${t(MOODS[m].labelKey)}: ${c}`}
                    />
                  );
                })}
              </div>
              <div className="flex flex-wrap items-center justify-end gap-2 text-[10px]" style={{ color: "var(--ink-faint)" }}>
                <div className="flex items-center gap-2">
                  {MOOD_ORDER.map((m) =>
                    monthMoodCounts.counts[m] > 0 ? (
                      <span key={m} className="inline-flex items-center gap-1">
                        <span className={`w-1.5 h-1.5 rounded-full mood-bar-${m}`} aria-hidden="true" />
                        {monthMoodCounts.counts[m]}
                      </span>
                    ) : null
                  )}
                </div>
              </div>
            </div>
          )}

          <div className="grid grid-cols-7 text-center text-[11px] font-medium mb-2" style={{ color: "var(--ink-faint)" }} aria-hidden="true">
            {weekdays.map((d) => (
              <div key={d} className="py-1">
                {d}
              </div>
            ))}
          </div>

          <div className="grid grid-cols-7 gap-1" role="group" aria-label={monthLabel}>
            {calendarCells.map((cell, idx) => {
              if (!cell.iso || !cell.day) {
                return <div key={`blank-${idx}`} className="h-10" />;
              }
              const dayEntries = entriesByDate.get(cell.iso) || [];
              const isToday = cell.iso === todayIso;
              const isSelected = cell.iso === selectedDate;
              const topMood = dayEntries.length ? moodOf(dayEntries[0]) : null;

              return (
                <button
                  key={cell.iso}
                  type="button"
                  aria-label={
                    fmtDate(cell.iso, lang, { weekday: "long", day: "numeric", month: "long", year: "numeric" }) +
                    (topMood ? `, ${t(MOODS[topMood].labelKey)}` : "")
                  }
                  aria-pressed={isSelected}
                  aria-current={isToday ? "date" : undefined}
                  onClick={() => {
                    setSearchHits(null);
                    setSelectedDate(isSelected ? null : cell.iso);
                  }}
                  className="h-10 rounded-xl flex flex-col items-center justify-center gap-0.5 text-sm transition-colors cursor-pointer relative"
                  style={{
                    backgroundColor: isSelected
                      ? "var(--accent)"
                      : dayEntries.length
                      ? "var(--bg)"
                      : "transparent",
                    color: isSelected ? "var(--accent-ink)" : "var(--ink)",
                    boxShadow: isToday && !isSelected ? "inset 0 0 0 1.5px var(--accent)" : undefined,
                  }}
                >
                  <span className="leading-none">{cell.day}</span>
                  {topMood && (
                    <span
                      className={`w-1.5 h-1.5 rounded-full ${isSelected ? "bg-white" : `mood-bar-${topMood}`}`}
                    />
                  )}
                </button>
              );
            })}
          </div>
        </div>

        <div className="lg:col-span-7 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-serif-editorial text-xl font-normal" style={{ color: "var(--ink)" }}>
              {listHeading}
            </h2>
            {(selectedDate || searchResults !== null) && (
              <button
                type="button"
                onClick={() => {
                  setSelectedDate(null);
                  clearSearch();
                }}
                className="text-xs font-medium px-3 py-1 rounded-full border cursor-pointer"
                style={{ borderColor: "var(--border)", color: "var(--ink-soft)" }}
              >
                {t("calShowAll")}
              </button>
            )}
          </div>

          {displayedEntries.length > 0 ? (
            <AnimatedList
              items={displayedEntries}
              keyExtractor={(e) => e.id}
              enableArrowNavigation
              renderItem={(entry) => <EntryCard entry={entry} highlightDate />}
            />
          ) : (
            <div
              className="rounded-2xl border p-8 text-center text-sm"
              style={{ backgroundColor: "var(--surface)", borderColor: "var(--border)", color: "var(--ink-soft)" }}
            >
              {searchResults !== null
                ? t("calEmptySearch", { q: searchedFor })
                : selectedDate
                ? t("calEmptyDay")
                : t("calEmptyAll")}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
