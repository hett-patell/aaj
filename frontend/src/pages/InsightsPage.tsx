import React, { useMemo, useState } from "react";
import { ArrowUpRight, Clock, Flame, Tag, Trophy, Users } from "lucide-react";
import { useAaj } from "../context/AajContext";
import { YearRecap } from "../components/YearRecap";
import { memoryPool, setNextLens, tagKey } from "../utils/memoryLens";
import { verifiedEvidence, recentDiaryMetrics } from "../utils/yearRecap";
import { diaryDate, fmtDate } from "../utils/dates";
import { computeLocalInsights, firstGrapheme, MOOD_ORDER, MOODS, moodOf, normTags } from "../utils/entries";
import { SpotlightCard } from "../components/bits/SpotlightCard";
import type { UiLang } from "../data/i18n";
import { LANG_INFO, langName } from "../data/languages";
import type { DiaryEntry, InsightsResponse, MoodKey } from "../types/aaj";

const MoodCurveChart: React.FC<{
  series: NonNullable<InsightsResponse["mood_series"]>;
  lang: UiLang;
  t: (key: string, vars?:Record<string,string|number>) => string;
  onOpenDay:(date:string)=>void;
}> = ({ series, lang, t, onOpenDay }) => {
  const [activeDate,setActiveDate]=useState<string|null>(null);
  if (!series.length) {
    return (
      <p className="text-sm py-6 text-center" style={{ color: "var(--ink-faint)" }}>
        {t("moodEmpty")}
      </p>
    );
  }

  const width = 560;
  const height = 180;
  const padX = 20;
  const padY = 20;
  const usableW = width - padX * 2;
  const usableH = height - padY * 2;

  const earliest=Date.parse(series[0].date),span=Date.parse(series[series.length-1].date)-earliest;
  const points = series.map((item) => {
    const x=span>0?padX+(Date.parse(item.date)-earliest)/span*usableW:width/2;
    const clamped = Math.max(-2, Math.min(2, item.mood_score));
    const y = padY + ((2 - clamped) / 4) * usableH;
    return { x, y, ...item };
  });

  const linePath = points.map((p, i) => `${i === 0 ? "M" : "L"}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");
  const areaPath = `${linePath} L${points[points.length - 1].x.toFixed(1)},${height - padY} L${points[0].x.toFixed(1)},${height - padY} Z`;

  const active=points.find(p=>p.date===activeDate);
  return (
    <div className="w-full overflow-x-auto">
      <p className="min-h-6 text-xs" style={{color:"var(--ink-soft)"}}>{active?`${fmtDate(active.date,lang)} · ${t(MOODS[active.mood].labelKey)} · ${t("recapEntryCount",{n:active.count})}`:t("insightsCurveHint")}</p>
      <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-44 sm:h-52" role="group" aria-label={t("moodTitle")}>
        <defs>
          <linearGradient id="moodFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--accent)" stopOpacity="0.22" />
            <stop offset="100%" stopColor="var(--accent)" stopOpacity="0.01" />
          </linearGradient>
        </defs>
        <line
          x1={padX}
          y1={height / 2}
          x2={width - padX}
          y2={height / 2}
          stroke="var(--border)"
          strokeDasharray="4 4"
        />
        {points.length>1&&<path d={areaPath} fill="url(#moodFill)" />}
        <path
          d={linePath}
          fill="none"
          stroke="var(--accent)"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        {points.map((p) => (
          <g key={p.date} role="button" tabIndex={0} aria-label={`${fmtDate(p.date,lang)}: ${t(MOODS[p.mood].labelKey)}`} className="cursor-pointer" onFocus={()=>setActiveDate(p.date)} onBlur={()=>setActiveDate(null)} onMouseEnter={()=>setActiveDate(p.date)} onMouseLeave={()=>setActiveDate(null)} onClick={()=>onOpenDay(p.date)} onKeyDown={e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();onOpenDay(p.date);}}}>
            <circle cx={p.x} cy={p.y} r="13" fill="transparent"/>
            <circle cx={p.x} cy={p.y} r={activeDate===p.date?6.5:4.5} fill="var(--surface)" stroke="var(--accent)" strokeWidth="2.2">
              <title>{`${fmtDate(p.date, lang)}: ${t(MOODS[p.mood].labelKey)}`}</title>
            </circle>
          </g>
        ))}
      </svg>
      <div className="flex justify-between text-[11px] px-1" style={{ color: "var(--ink-faint)" }}>
        <span>{fmtDate(series[0].date, lang, { day: "numeric", month: "short" })}</span>
        <span>{fmtDate(series[series.length - 1].date, lang, { day: "numeric", month: "short" })}</span>
      </div>
    </div>
  );
};

interface TapestryDay {
  iso: string;
  label: string;
  mood: MoodKey | null;
  entry: DiaryEntry | null;
  isToday: boolean;
}

export const InsightsPage: React.FC = () => {
  const { entries, hasOnlySamples, lang, t, navigate, openEntryModal } = useAaj();
  const [hoveredDay, setHoveredDay] = useState<TapestryDay | null>(null);

  const today=diaryDate(0),cutoff=diaryDate(-29);
  const personalEntries=useMemo(()=>memoryPool(entries).filter(e=>e.entry_date<=today).map(e=>({...e,
    people:normTags(e.people).map(tag=>({name:tag.name,quote:verifiedEvidence(e,tag.quote)?.quote})),
    themes:normTags(e.themes).map(tag=>({name:tag.name,quote:verifiedEvidence(e,tag.quote)?.quote})),
    wins:normTags(e.wins).filter(tag=>verifiedEvidence(e,tag.quote||tag.name)).map(tag=>({text:tag.name,quote:tag.quote||tag.name}))
  })),[entries,today]);
  const insights=useMemo(()=>computeLocalInsights(personalEntries),[personalEntries]);
  const week=useMemo(()=>computeLocalInsights(personalEntries,7),[personalEntries]);
  const weekCount=week.entry_count??0,weekPerson=week.top_people?.[0],topPeople=insights.top_people||[],topThemes=insights.top_themes||[],topWins=insights.top_wins||[];
  const maxThemes=Math.max(1,...topThemes.map(th=>th.count));
  const metrics=useMemo(()=>recentDiaryMetrics(personalEntries,cutoff,today),[personalEntries,cutoff,today]);
  const formatMetric=(n:number,d=0)=>new Intl.NumberFormat(LANG_INFO[lang]?.locale||"en-IN",{minimumFractionDigits:d,maximumFractionDigits:d}).format(n);
  const rangeLabel=`${fmtDate(cutoff,lang,{day:"numeric",month:"short"})} – ${fmtDate(today,lang,{day:"numeric",month:"short",year:"numeric"})}`;
  const openDay=(date:string)=>{const entry=personalEntries.find(e=>e.entry_date===date);if(entry)openEntryModal(entry.id);};

  // 30-day Mood Tapestry (woven cotton swatch heatmap)
  const tapestryDays = useMemo<TapestryDay[]>(() => {
    const byDate = new Map<string, DiaryEntry>();
    for (const e of personalEntries) {
      if (!byDate.has(e.entry_date)) byDate.set(e.entry_date, e);
    }
    return Array.from({ length: 30 }, (_, idx) => {
      const offset = idx - 29;
      const iso = diaryDate(offset);
      const entry = byDate.get(iso) || null;
      return {
        iso,
        label: fmtDate(iso, lang, { day: "numeric", month: "short" }),
        mood: entry ? moodOf(entry) : null,
        entry,
        isToday: offset === 0,
      };
    });
  }, [personalEntries, lang]);

  return (
    <div className="space-y-7">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-serif-editorial text-3xl font-normal" style={{ color: "var(--ink)" }}>
            {t("insightsTitle")}
          </h1>
          <p className="text-sm mt-1" style={{ color: "var(--ink-soft)" }}>
            {t(hasOnlySamples?"insightsSampleLede":"insightsPrivateLede")}
          </p>
        </div>
      </div>

      <YearRecap />
      <div className="flex flex-wrap items-end justify-between gap-2 border-b pb-2" style={{borderColor:"var(--border)"}}><div className="flex flex-wrap items-center gap-2.5"><h2 className="font-serif-editorial text-2xl" style={{color:"var(--ink)"}}>{t("insightsRecent")}</h2>{hasOnlySamples&&<span className="rounded-full px-3 py-1 text-xs font-semibold" style={{backgroundColor:"var(--warm-soft)",color:"var(--warm-text)"}}>{t("sampleBadge")}</span>}</div><p className="text-xs font-medium" style={{color:"var(--ink-soft)"}}>{rangeLabel}</p></div>
      {/* Actual figures render immediately, without a visibility-dependent count-up. */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <SpotlightCard className="rounded-2xl border surface-sheet p-4 sm:p-5">
          <p className="text-xs font-medium" style={{ color: "var(--ink-faint)" }}>
            {t("statEntries")}
          </p>
          <p className="font-serif-editorial text-3xl mt-1" style={{ color: "var(--ink)" }}>
            {formatMetric(metrics.entryCount)}
          </p>
        </SpotlightCard>

        <SpotlightCard className="rounded-2xl border surface-sheet p-4 sm:p-5">
          <p className="text-xs font-medium flex items-center gap-1" style={{ color: "var(--ink-faint)" }}>
            <Flame className="w-3.5 h-3.5" style={{ color: "var(--warm-text)" }} />
            {t("statStreak")}
          </p>
          <p className="font-serif-editorial text-3xl mt-1" style={{ color: "var(--ink)" }}>
            {formatMetric(insights.streak??0)}
          </p>
        </SpotlightCard>

        <SpotlightCard className="rounded-2xl border surface-sheet p-4 sm:p-5">
          <p className="text-xs font-medium" style={{ color: "var(--ink-faint)" }}>
            {t("detailPeople")}
          </p>
          <p className="font-serif-editorial text-3xl mt-1" style={{ color: "var(--ink)" }}>
            {formatMetric(metrics.peopleCount)}
          </p>
        </SpotlightCard>

        <SpotlightCard className="rounded-2xl border surface-sheet p-4 sm:p-5">
          <p className="text-xs font-medium flex items-center gap-1" style={{ color: "var(--ink-faint)" }}>
            <Clock className="w-3.5 h-3.5" style={{ color: "var(--accent)" }} />
            {t("statMinutes")}
          </p>
          <p className="font-serif-editorial text-3xl mt-1" style={{ color: "var(--ink)" }}>
            {formatMetric(metrics.minutes,metrics.minutes>0&&metrics.minutes<10?1:0)}
          </p>
        </SpotlightCard>
      </div>

      {/* Editorial Bento: 30-Day Mood Tapestry + Mood Curve */}
      <div className="grid lg:grid-cols-12 gap-5">
        <SpotlightCard
          className="lg:col-span-5 rounded-2xl border surface-sheet p-5 sm:p-6"
          contentClassName="flex flex-col justify-between gap-4 h-full"
        >
          <div className="space-y-1">
            <h2 className="font-serif-editorial text-xl font-normal" style={{ color: "var(--ink)" }}>
              {t("tapestryTitle")}
            </h2>
            <p className="text-xs min-h-[1.25rem]" style={{ color: "var(--ink-soft)" }}>
              {hoveredDay
                ? hoveredDay.entry
                  ? `${hoveredDay.label} · ${t(MOODS[hoveredDay.mood!].labelKey)}${hoveredDay.entry.title ? ` — ${hoveredDay.entry.title}` : ""}`
                  : `${hoveredDay.label} · ${t("calEmptyDay")}`
                : t("tapestryHint")}
            </p>
          </div>

          <div className="grid grid-cols-6 gap-2" role="group" aria-label={t("tapestryTitle")}>
            {tapestryDays.map((day) => {
              const label = day.entry
                ? `${day.label}: ${t(MOODS[day.mood!].labelKey)}${day.entry.title ? ` — ${day.entry.title}` : ""}`
                : `${day.label}: ${t("calEmptyDay")}`;
              return (
                <button
                  key={day.iso}
                  type="button"
                  disabled={!day.entry}
                  onMouseEnter={() => setHoveredDay(day)}
                  onFocus={() => setHoveredDay(day)}
                  onBlur={() => setHoveredDay(null)}
                  onMouseLeave={() => setHoveredDay(null)}
                  onClick={() => day.entry && openEntryModal(day.entry.id)}
                  aria-label={label}
                  title={label}
                  className={`aspect-square rounded-lg transition-transform ${
                    day.entry ? "cursor-pointer hover:scale-110" : "cursor-default"
                  } ${day.mood ? `mood-bar-${day.mood}` : ""}`}
                  style={{
                    backgroundColor: day.mood ? undefined : "var(--surface-well)",
                    opacity: day.mood ? 0.88 : 0.7,
                    boxShadow: day.isToday ? "0 0 0 2px var(--surface), 0 0 0 3.5px var(--warm)" : undefined,
                  }}
                />
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-1 text-[11px]" style={{ color: "var(--ink-faint)" }}>
            {MOOD_ORDER.map((m) => (
              <span key={m} className="inline-flex items-center gap-1.5">
                <span className={`w-2.5 h-2.5 rounded-sm mood-bar-${m}`} aria-hidden="true" />
                {t(MOODS[m].labelKey)}
              </span>
            ))}
          </div>
        </SpotlightCard>

        <SpotlightCard
          className="lg:col-span-7 rounded-2xl border surface-sheet p-5 sm:p-6"
          contentClassName="space-y-3"
        >
          <h2 className="font-serif-editorial text-xl font-normal" style={{ color: "var(--ink)" }}>
            {t("moodTitle")}
          </h2>
          <MoodCurveChart series={insights.mood_series || []} lang={lang} t={t} onOpenDay={openDay} />
        </SpotlightCard>
      </div>

      {/* Weekly insight + languages */}
      {(weekCount > 0 || (insights.languages || []).length > 0) && (
        <div className="grid md:grid-cols-2 gap-5">
          {weekCount > 0 && (
            <section className="rounded-2xl border surface-sheet p-5 sm:p-6 space-y-2">
              <h2 className="font-serif-editorial text-xl font-normal" style={{ color: "var(--ink)" }}>
                {t("weeklyInsightTitle")}
              </h2>
              <p className="text-sm leading-relaxed" style={{ color: "var(--ink-soft)" }}>
                {fmtDate(diaryDate(-6),lang,{day:"numeric",month:"short"})} – {fmtDate(today,lang,{day:"numeric",month:"short"})} · {t("recapEntryCount",{n:weekCount})} · {t("recapDayCount",{n:(week.mood_series||[]).length})}.{" "}
                {weekPerson && t("weeklyInsightPerson", { name: weekPerson.name, k: weekPerson.count })}
              </p>
              {weekPerson?.quote && (
                <p className="text-xs italic" style={{ color: "var(--ink-faint)" }}>“{weekPerson.quote}”</p>
              )}
            </section>
          )}
          {(insights.languages || []).length > 0 && (
            <section className="rounded-2xl border surface-sheet p-5 sm:p-6 space-y-3">
              <h2 className="font-serif-editorial text-xl font-normal" style={{ color: "var(--ink)" }}>{t(hasOnlySamples?"recapLanguageBreakdown":"languagesTitle")}</h2>
              <div className="flex flex-wrap gap-2">
                {(insights.languages || []).map((l) => (
                  <button type="button" key={l.code} onClick={()=>{setNextLens({language:l.code.split("-")[0].toLowerCase()==="or"?"od":l.code.split("-")[0].toLowerCase()});navigate("calendar");}} className="px-3 py-1.5 rounded-full text-xs font-medium border cursor-pointer hover:underline" style={{borderColor:"var(--border)",color:"var(--ink-soft)"}}>{l.code==="unknown"?t("recapUnknownLanguage"):langName(l.code)} · {l.count} <ArrowUpRight className="inline w-3 h-3" aria-hidden /></button>
                ))}
              </div>
            </section>
          )}
        </div>
      )}

      {/* Wins Jar Keepsake Widget */}
      {topWins.length > 0 && (
        <section
          aria-labelledby="winsJarTitle"
          className="rounded-2xl border surface-tinted p-5 sm:p-6 space-y-3.5"
          style={{
            backgroundColor: "color-mix(in srgb, var(--warm-soft) 58%, var(--surface))",
          }}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Trophy className="w-4 h-4" style={{ color: "var(--warm-text)" }} />
              <h2 id="winsJarTitle" className="font-serif-editorial text-xl font-normal" style={{ color: "var(--ink)" }}>
                {t("winsTitle")}
              </h2>
            </div>
            <span className="text-xs font-medium" style={{ color: "var(--ink-faint)" }}>
              {topWins.length}
            </span>
          </div>

          <div className="flex flex-wrap gap-2">
            {topWins.map((win, idx) => (
              <button
                key={`${win.entry_id || idx}-${win.text}`}
                type="button"
                disabled={!win.entry_id}
                onClick={() => win.entry_id && openEntryModal(win.entry_id)}
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border text-left text-xs sm:text-sm transition-transform hover:-translate-y-0.5 cursor-pointer disabled:cursor-default"
                style={{
                  backgroundColor: "var(--surface)",
                  borderColor: "var(--border)",
                  color: "var(--ink)",
                }}
              >
                <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ backgroundColor: "var(--warm)" }} aria-hidden="true" />
                <span className="leading-snug">{win.text}</span>
                {win.date && (
                  <span className="text-[11px] shrink-0" style={{ color: "var(--ink-faint)" }}>
                    {fmtDate(win.date, lang, { day: "numeric", month: "short" })}
                  </span>
                )}
              </button>
            ))}
          </div>
        </section>
      )}

      {/* People Constellation & Themes */}
      <div className="grid md:grid-cols-12 gap-5">
        <section className="md:col-span-7 rounded-2xl border surface-sheet p-5 sm:p-6 space-y-4">
          <div className="flex items-center gap-2">
            <Users className="w-4 h-4" style={{ color: "var(--accent)" }} />
            <h2 className="font-serif-editorial text-xl font-normal" style={{ color: "var(--ink)" }}>
              {t(hasOnlySamples?"detailPeople":"peopleTitle")}
            </h2>
          </div>

          {topPeople.length === 0 ? (
            <p className="text-sm" style={{ color: "var(--ink-faint)" }}>
              {t("peopleEmpty")}
            </p>
          ) : (
            <div className="grid sm:grid-cols-2 gap-3">
              {topPeople.map((p) => (
                <button
                  key={p.name}
                  type="button"
                  onClick={() => navigate("person", p.name)}
                  className="group rounded-xl border p-3.5 text-left transition-all hover:border-[var(--accent)] cursor-pointer flex items-start gap-3"
                  style={{ backgroundColor: "var(--surface-tint)", borderColor: "var(--border)" }}
                >
                  <span
                    className="w-9 h-9 rounded-full shrink-0 flex items-center justify-center font-serif-editorial text-base font-medium border"
                    style={{
                      backgroundColor: "var(--accent-soft)",
                      borderColor: "color-mix(in srgb, var(--accent) 25%, transparent)",
                      color: "var(--accent)",
                    }}
                    aria-hidden="true"
                  >
                    {firstGrapheme(p.name)}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="font-medium text-sm truncate group-hover:underline" style={{ color: "var(--ink)" }}>
                        {p.name}
                      </span>
                      <span className="text-[11px] shrink-0 tabular-nums" style={{ color: "var(--ink-faint)" }}>
                        {p.count}×
                      </span>
                    </div>
                    {p.quote && (
                      <p className="mt-1 text-xs italic line-clamp-2 leading-relaxed" style={{ color: "var(--ink-soft)" }}>
                        “{p.quote}”
                      </p>
                    )}
                  </div>
                </button>
              ))}
            </div>
          )}
        </section>

        <section className="md:col-span-5 rounded-2xl border surface-sheet p-5 sm:p-6 space-y-4">
          <div className="flex items-center gap-2">
            <Tag className="w-4 h-4" style={{ color: "var(--warm-text)" }} />
            <h2 className="font-serif-editorial text-xl font-normal" style={{ color: "var(--ink)" }}>
              {t("themesTitle")}
            </h2>
          </div>

          {topThemes.length === 0 ? (
            <p className="text-sm" style={{ color: "var(--ink-faint)" }}>
              {t("themesEmpty")}
            </p>
          ) : (
            <ul className="space-y-3">
              {topThemes.map((th) => (
                <li key={th.name}>
                  <button type="button" className="flex w-full items-baseline justify-between text-sm mb-1 cursor-pointer hover:underline text-left" onClick={()=>{setNextLens({theme:tagKey(th.name)});navigate("calendar");}}>
                    <span className="font-medium" style={{ color: "var(--ink)" }}>
                      {th.name}
                    </span>
                    <span className="text-xs tabular-nums" style={{ color: "var(--ink-faint)" }}>
                      {th.count}× <ArrowUpRight className="inline w-3 h-3" aria-hidden/>
                    </span>
                  </button>
                  <div className="h-1.5 rounded-full overflow-hidden" style={{ backgroundColor: "var(--surface-well)" }}>
                    <div
                      className="h-full rounded-full"
                      style={{
                        width: `${Math.round((th.count / maxThemes) * 100)}%`,
                        backgroundColor: "var(--warm)",
                      }}
                    />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
};
