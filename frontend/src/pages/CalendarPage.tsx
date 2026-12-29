import React, { useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Search, SlidersHorizontal, Sparkles, X } from "lucide-react";
import { useAaj } from "../context/AajContext";
import { EntryCard } from "../components/EntryCard";
import { AnimatedList } from "../components/bits/AnimatedList";
import { aajApi } from "../api/client";
import { diaryDate, fmtDate } from "../utils/dates";
import { MOOD_ORDER, MOODS, moodOf } from "../utils/entries";
import type { DiaryEntry, MoodKey } from "../types/aaj";
import { LANG_INFO, langName } from "../data/languages";
import { getDeviceId, hasPendingLocalWipe } from "../utils/storage";

import { EMPTY_LENS, lensCorpus, lensOptions, matchesLens, memoryLanguage, memoryPool, resolveLensResults, resolveMeaningMode, takeNextLens, type LensFilters, type LensResolution } from "../utils/memoryLens";

const PAGE_SIZE = 24;

export const CalendarPage: React.FC = () => {
  const { entries, hasOnlySamples, ensurePrivacy, lang, t, health, hasSarvamKey, offline } = useAaj();
  const todayIso = diaryDate(0);
  const [todayY, todayM] = todayIso.split("-").map(Number);

  const [viewYear, setViewYear] = useState(todayY);
  const [viewMonth, setViewMonth] = useState(todayM); // 1-12
  const [selectedDate, setSelectedDate] = useState<string | null>(null);

  const [query, setQuery] = useState("");
  const [semantic,setSemantic] = useState(false);
  const [consentOwner,setConsentOwner] = useState<string | null>(null);
  const [pageIndex,setPageIndex] = useState(0);
  const [searching,setSearching] = useState(false);
  const [searchRun,setSearchRun] = useState<{mode:LensResolution;corpus:string;ids:string[]} | null>(null);
  const [searchedFor,setSearchedFor] = useState("");
  const [filters,setFilters] = useState<LensFilters>(EMPTY_LENS);
  const requestId = useRef(0);
  const owner = getDeviceId();
  const meaningConsent = consentOwner === owner;
  const semanticAvailable = !offline && !hasOnlySamples && entries.some(e=>!e.is_sample) &&
    Boolean(health?.sarvam_enabled || hasSarvamKey) && !health?.demo_kill_switch &&
    health?.features?.semantic_search !== false && !entries.some(e=>e.is_local) && !hasPendingLocalWipe(owner);
  const pool = useMemo(()=>memoryPool(entries),[entries]);
  const people = useMemo(()=>lensOptions(pool,"people"),[pool]);
  const themes = useMemo(()=>lensOptions(pool,"themes"),[pool]);
  const languages = useMemo(()=>[...new Set(pool.map(memoryLanguage))],[pool]);
  const filteredPool = useMemo(()=>pool.filter(e=>matchesLens(e,filters)),[pool,filters]);
  const hasFilters = Object.values(filters).some(Boolean);
  useEffect(()=>{const next=takeNextLens();if(next)setFilters({...EMPTY_LENS,...next});},[]);
  useEffect(()=>()=>{requestId.current++;},[]);
  const entriesByDate = useMemo(()=>{
    const map=new Map<string,DiaryEntry[]>();
    for(const e of filteredPool){const list=map.get(e.entry_date)||[];list.push(e);map.set(e.entry_date,list);}
    return map;
  },[filteredPool]);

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

  const clearSearch=()=>{requestId.current++;setQuery("");setConsentOwner(null);setSearchRun(null);setSearchedFor("");setSearching(false);};
  const changeMode=(meaning:boolean)=>{requestId.current++;setSemantic(meaning);setConsentOwner(null);setSearchRun(null);setSearchedFor("");setSearching(false);};
  const updateQuery=(value:string)=>{
    if(!value){clearSearch();return;}
    requestId.current++;setConsentOwner(null);setSearching(false);setQuery(value);
  };
  const handleSearch=(ev:React.FormEvent)=>{
    ev.preventDefault();const q=query.trim();if(!q){clearSearch();return;}
    // Each networked meaning search needs a fresh, user-visible opt-in.
    // On-device keyword matching needs neither consent nor a provider call.
    if(semantic&&semanticAvailable&&!meaningConsent)return;
    setConsentOwner(null);
    const id=++requestId.current,corpus=lensCorpus(pool);setSearchedFor(q);setSearchRun(null);
    if(!semantic||!semanticAvailable){setSearching(false);setSearchRun({mode:semantic?"fallback":"keyword",corpus,ids:[]});return;}
    const current=()=>id===requestId.current&&getDeviceId()===owner&&!hasPendingLocalWipe(owner);
    ensurePrivacy(()=>{if(!current())return;setSearching(true);void (async()=>{
      try{const res=await aajApi.semanticSearch(q,false,true);if(current())setSearchRun({mode:resolveMeaningMode(res.mode),corpus,ids:(res.entries||[]).map(e=>e.id)});}
      catch{if(current())setSearchRun({mode:"fallback",corpus,ids:[]});}
      finally{if(current())setSearching(false);}
    })();});
  };
  const searchResults=useMemo(()=>searchRun?resolveLensResults(pool,searchedFor,searchRun):null,[pool,searchedFor,searchRun]);
  const displayedEntries=useMemo(()=>(searchResults?searchResults.entries:filteredPool).filter(e=>matchesLens(e,filters)&&(!selectedDate||e.entry_date===selectedDate)),[searchResults,filteredPool,filters,selectedDate]);
  useEffect(()=>{setPageIndex(0);},[filters,selectedDate,searchRun,searchedFor,owner]);
  const pageCount=Math.max(1,Math.ceil(displayedEntries.length/PAGE_SIZE));
  const currentPage=Math.min(pageIndex,pageCount-1);
  useEffect(()=>{if(pageIndex!==currentPage)setPageIndex(currentPage);},[pageIndex,currentPage]);
  const start=currentPage*PAGE_SIZE;
  const visibleEntries=displayedEntries.slice(start,start+PAGE_SIZE);
  const listHeading=searchResults?displayedEntries.length===1?t("calSearchTitleOne",{q:searchedFor}):t("calSearchTitle",{n:displayedEntries.length,q:searchedFor}):selectedDate?t("calDayTitle",{date:fmtDate(selectedDate,lang)}):hasFilters?t("lensMatches",{n:displayedEntries.length}):t("calAllTitle");
  const languageLabel=(code:string)=>code==="unknown"?t("recapUnknownLanguage"):langName(code);
  const resetAll=()=>{setFilters(EMPTY_LENS);setSelectedDate(null);clearSearch();};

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
    for (const e of filteredPool) {
      if (e.entry_date.startsWith(prefix)) {
        counts[moodOf(e)]++;
        total++;
      }
    }
    return { counts, total };
  }, [filteredPool, viewYear, viewMonth]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h1 className="font-serif-editorial text-3xl font-normal" style={{ color: "var(--ink)" }}>
          {t("calendarTitle")}
        </h1>
        {hasOnlySamples && <span className="rounded-full px-3 py-1 text-xs font-medium" style={{backgroundColor:"var(--warm-soft)",color:"var(--warm-text)"}}>{t("sampleBadge")}</span>}
      </div>

      {/* Search bar */}
      <form onSubmit={handleSearch} role="search" className="rounded-3xl border surface-sheet p-4 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-serif-editorial text-xl flex items-center gap-2" style={{color:"var(--ink)"}}><SlidersHorizontal className="w-4 h-4" style={{color:"var(--accent)"}} aria-hidden />{t("lensTitle")}</h2>
          {(hasFilters||selectedDate||query||searchResults)&&<button type="button" onClick={resetAll} className="text-xs font-medium px-3 py-2 rounded-full border cursor-pointer" style={{borderColor:"var(--border)",color:"var(--accent)"}}>{t("lensReset")}</button>}
        </div>
        <div className="grid grid-cols-2 gap-2" role="group" aria-label={t("searchLabel")}>
          {([[false,"lensKeyword","lensKeywordHint",Search],[true,"lensMeaning","lensMeaningHint",Sparkles]] as const).map(([meaning,label,hint,Icon])=><button type="button" key={label} aria-pressed={semantic===meaning} onClick={()=>changeMode(meaning)} className="rounded-xl border p-3 text-left cursor-pointer min-w-0" style={{borderColor:semantic===meaning?"var(--accent)":"var(--border)",backgroundColor:semantic===meaning?"var(--accent-soft)":"var(--surface)",color:"var(--ink)"}}><span className="flex items-center gap-2 text-sm font-semibold"><Icon className="w-4 h-4 shrink-0" style={{color:"var(--accent)"}} aria-hidden />{t(label)}</span><span className="block mt-1 text-xs" style={{color:"var(--ink-soft)"}}>{t(hint)}</span></button>)}
        </div>
        <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
          <div className="relative flex-1 min-w-[200px]">
            <Search
              className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
              style={{ color: "var(--ink-faint)" }}
            />
            <input
              type="search"
              value={query}
              onChange={(e) => updateQuery(e.target.value)}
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
            disabled={searching || (semantic && semanticAvailable && !meaningConsent)}
            aria-busy={searching}
            className="h-11 px-5 rounded-xl text-sm font-semibold cursor-pointer disabled:opacity-50"
            style={{ backgroundColor: "var(--accent)", color: "var(--accent-ink)" }}
          >
            {t("searchBtn")}
          </button>
        </div>

        {semantic&&semanticAvailable&&<div className="rounded-xl border p-3 space-y-3" style={{color:"var(--ink-soft)",backgroundColor:"var(--surface)",borderColor:"var(--border)"}}>
          <p id="meaningSearchDisclosure" className="text-xs leading-relaxed">{t("lensConsentBody")}</p>
          <label className="flex gap-2.5 items-start cursor-pointer text-sm font-medium" style={{color:"var(--ink)"}}>
            <input type="checkbox" checked={meaningConsent} onChange={event=>setConsentOwner(event.target.checked?owner:null)}
              aria-describedby="meaningSearchDisclosure" className="mt-0.5 w-4 h-4 shrink-0" style={{accentColor:"var(--accent)"}} />
            <span>{t("lensConsentCheck")}</span>
          </label>
        </div>}
        {semantic&&!semanticAvailable&&<p className="text-xs rounded-lg border px-3 py-2" style={{color:"var(--ink-soft)",backgroundColor:"var(--warm-soft)",borderColor:"var(--border)"}}>{t("lensFallback")}</p>}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
          {([["mood",t("lensMood"),MOOD_ORDER.map(value=>({value,label:t(MOODS[value].labelKey)}))],["language",t("lensLanguage"),languages.map(value=>({value,label:languageLabel(value)}))],["person",t("detailPeople"),people],["theme",t("detailThemes"),themes]] as const).map(([key,label,options])=><label className="min-w-0 space-y-1.5" key={key}><span className="block text-xs font-medium" style={{color:"var(--ink-soft)"}}>{label}</span><select aria-label={label} value={filters[key]} onChange={event=>setFilters(previous=>({...previous,[key]:event.target.value}))} className="w-full rounded-xl border px-2.5 py-2.5 text-sm" style={{backgroundColor:"var(--surface)",color:"var(--ink)",borderColor:filters[key]?"var(--accent)":"var(--border)"}}><option value="">{t("lensAny")}</option>{filters[key]&&!options.some(o=>o.value===filters[key])&&<option value={filters[key]}>{filters[key]}</option>}{options.map(o=><option value={o.value} key={o.value}>{o.label}</option>)}</select></label>)}
        </div>
        {selectedDate&&<button type="button" onClick={()=>setSelectedDate(null)} className="inline-flex items-center gap-2 rounded-full text-xs px-3 py-2 border cursor-pointer" style={{borderColor:"var(--border)",color:"var(--ink-soft)"}}>{fmtDate(selectedDate,lang)}<X className="w-3.5 h-3.5" aria-hidden /></button>}
        {searchResults&&<p role="status" className="text-xs rounded-lg px-3 py-2" style={{backgroundColor:searchResults.mode==="fallback"?"var(--warm-soft)":"var(--accent-soft)",color:"var(--ink)"}}>{t(searchResults.mode==="fallback"?"lensFallback":searchResults.mode==="semantic"?"lensMeaningResults":"lensKeywordResults")}</p>}
      </form>

      {/* Two-column desktop layout: Calendar sheet + Entry ledger */}
      <div className="grid lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-5 rounded-2xl border surface-sheet p-5">
          <div className="flex items-center justify-between mb-3">
            <button
              type="button"
              onClick={() => shiftMonth(-1)}
              aria-label={t("calPrev")}
              className="w-11 h-11 rounded-lg border inline-flex items-center justify-center cursor-pointer"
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
              className="w-11 h-11 rounded-lg border inline-flex items-center justify-center cursor-pointer"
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
            {weekdays.map((d,index) => (
              <div key={index} className="py-1 min-w-0">
                <span className="sm:hidden">{fmtDate(`2023-01-0${index+1}`,lang,{weekday:"narrow"})}</span><span className="hidden sm:inline">{d}</span>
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
            {(selectedDate || searchResults !== null || hasFilters) && (
              <button
                type="button"
                onClick={resetAll}
                className="text-xs font-medium px-3 py-1 rounded-full border cursor-pointer"
                style={{ borderColor: "var(--border)", color: "var(--ink-soft)" }}
              >
                {t("calShowAll")}
              </button>
            )}
          </div>

          {searching ? <p role="status" className="rounded-2xl border surface-sheet p-8 text-center">{t("askThinking")}</p> : displayedEntries.length > 0 ? (
            <>
              {pageCount>1&&<nav aria-label={t("calPageNav")} className="flex flex-wrap items-center justify-between gap-2">
                <p role="status" className="text-xs tabular-nums" style={{color:"var(--ink-soft)"}}>
                  {t("calPageRange",{start:start+1,end:Math.min(start+PAGE_SIZE,displayedEntries.length),total:displayedEntries.length})}
                </p>
                <div className="flex items-center gap-2">
                  <button type="button" aria-label={t("calPreviousPage")} aria-controls="calendarEntries"
                    onClick={()=>setPageIndex(currentPage-1)} disabled={currentPage===0} className="inline-flex items-center justify-center gap-1 min-h-11 rounded-lg border px-3 text-xs font-medium cursor-pointer disabled:opacity-40" style={{borderColor:"var(--border)",color:"var(--ink-soft)"}}>
                    <ChevronLeft className="w-4 h-4" aria-hidden />{t("calPreviousPage")}
                  </button>
                  <button type="button" aria-label={t("calNextPage")} aria-controls="calendarEntries"
                    onClick={()=>setPageIndex(currentPage+1)} disabled={currentPage===pageCount-1} className="inline-flex items-center justify-center gap-1 min-h-11 rounded-lg border px-3 text-xs font-medium cursor-pointer disabled:opacity-40" style={{borderColor:"var(--border)",color:"var(--ink-soft)"}}>
                    {t("calNextPage")}<ChevronRight className="w-4 h-4" aria-hidden />
                  </button>
                </div>
              </nav>}
              <div id="calendarEntries">
                <AnimatedList
                  items={visibleEntries}
                  keyExtractor={(e) => e.id}
                  enableArrowNavigation
                  renderItem={(entry) => <EntryCard entry={entry} highlightDate />}
                />
              </div>
            </>
          ) : (
            <div
              className="rounded-2xl border p-8 text-center text-sm"
              style={{ backgroundColor: "var(--surface)", borderColor: "var(--border)", color: "var(--ink-soft)" }}
            >
              {hasFilters || (selectedDate && searchResults) ? t("lensEmpty") : searchResults !== null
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
