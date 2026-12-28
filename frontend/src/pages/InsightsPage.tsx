import React, { useEffect, useMemo, useState } from "react";
import { Clock, Flame, Tag, Trophy, Users } from "lucide-react";
import { useAaj } from "../context/AajContext";
import { aajApi } from "../api/client";
import { diaryDate, fmtDate } from "../utils/dates";
import { computeLocalInsights, firstGrapheme, MOOD_ORDER, MOODS, moodOf } from "../utils/entries";
import { Counter } from "../components/bits/Counter";
import { SpotlightCard } from "../components/bits/SpotlightCard";
import type { DiaryEntry, InsightsResponse, MoodKey } from "../types/aaj";

const MoodCurveChart: React.FC<{
  series: NonNullable<InsightsResponse["mood_series"]>;
  t: (key: string) => string;
}> = ({ series, t }) => {
  if (series.length < 2) {
    return (
      <p className="text-sm py-6 text-center" style={{ color: "var(--ink-faint)" }}>
        Speak on a couple more days to see your mood rhythm unfold here.
      </p>
    );
  }

  const width = 560;
  const height = 150;
  const padX = 20;
  const padY = 20;
  const usableW = width - padX * 2;
  const usableH = height - padY * 2;

  const points = series.map((item, idx) => {
    const x = padX + (idx / (series.length - 1)) * usableW;
    const clamped = Math.max(-2, Math.min(2, item.mood_score));
    const y = padY + ((2 - clamped) / 4) * usableH;
    return { x, y, ...item };
  });

  const linePath = points.map((p, i) => `${i === 0 ? "M" : "L"}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");
  const areaPath = `${linePath} L${points[points.length - 1].x.toFixed(1)},${height - padY} L${points[0].x.toFixed(1)},${height - padY} Z`;

  return (
    <div className="w-full overflow-x-auto">
      <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-36" role="img" aria-label="Recent mood curve">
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
        <path d={areaPath} fill="url(#moodFill)" />
        <path
          d={linePath}
          fill="none"
          stroke="var(--accent)"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        {points.map((p) => (
          <g key={p.date}>
            <circle cx={p.x} cy={p.y} r="4.5" fill="var(--surface)" stroke="var(--accent)" strokeWidth="2.2">
              <title>{`${p.date}: ${t(MOODS[p.mood].labelKey)}`}</title>
            </circle>
          </g>
        ))}
      </svg>
      <div className="flex justify-between text-[11px] px-1" style={{ color: "var(--ink-faint)" }}>
        <span>{series[0].date}</span>
        <span>{series[series.length - 1].date}</span>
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
  const [data, setData] = useState<InsightsResponse | null>(null);
  const [hoveredDay, setHoveredDay] = useState<TapestryDay | null>(null);

  const personalEntries = useMemo(
    () => (hasOnlySamples ? entries : entries.filter((e) => !e.is_sample)),
    [entries, hasOnlySamples]
  );

  useEffect(() => {
    let active = true;
    aajApi
      .insights(30, hasOnlySamples)
      .then((res) => {
        if (active) setData(res);
      })
      .catch(() => {
        if (active) setData(computeLocalInsights(personalEntries));
      });
    return () => {
      active = false;
    };
  }, [personalEntries, hasOnlySamples]);

  const localFallback = useMemo(() => computeLocalInsights(personalEntries), [personalEntries]);
  const insights = data || localFallback;
  const topPeople = insights.top_people || [];
  const topThemes = insights.top_themes || [];
  const topWins = insights.top_wins?.length ? insights.top_wins : localFallback.top_wins || [];
  const maxThemes = Math.max(1, ...topThemes.map((th) => th.count));

  // Total minutes spoken over the trailing 30-day window
  const totalMinutesSpoken = useMemo(() => {
    const cutoff = diaryDate(-29);
    const ms = personalEntries.reduce(
      (sum, e) =>
        (!e.entry_date || e.entry_date >= cutoff) &&
        typeof e.duration_ms === "number" &&
        e.duration_ms > 0
          ? sum + e.duration_ms
          : sum,
      0
    );
    return ms / 60000;
  }, [personalEntries]);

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
            Patterns drawn only from what you actually said over the last 30 days.
          </p>
        </div>
      </div>

      {/* Animated Editorial KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <SpotlightCard className="rounded-2xl border surface-sheet p-4 sm:p-5">
          <p className="text-xs font-medium" style={{ color: "var(--ink-faint)" }}>
            Entries recorded
          </p>
          <p className="font-serif-editorial text-3xl mt-1" style={{ color: "var(--ink)" }}>
            <Counter value={insights.entry_count ?? personalEntries.length} />
          </p>
        </SpotlightCard>

        <SpotlightCard className="rounded-2xl border surface-sheet p-4 sm:p-5">
          <p className="text-xs font-medium flex items-center gap-1" style={{ color: "var(--ink-faint)" }}>
            <Flame className="w-3.5 h-3.5" style={{ color: "var(--warm)" }} />
            Current streak
          </p>
          <p className="font-serif-editorial text-3xl mt-1" style={{ color: "var(--ink)" }}>
            <Counter value={insights.streak ?? 0} />{" "}
            <span className="text-base font-sans font-normal" style={{ color: "var(--ink-faint)" }}>
              {insights.streak === 1 ? "day" : "days"}
            </span>
          </p>
        </SpotlightCard>

        <SpotlightCard className="rounded-2xl border surface-sheet p-4 sm:p-5">
          <p className="text-xs font-medium" style={{ color: "var(--ink-faint)" }}>
            People mentioned
          </p>
          <p className="font-serif-editorial text-3xl mt-1" style={{ color: "var(--ink)" }}>
            <Counter value={topPeople.length} />
          </p>
        </SpotlightCard>

        <SpotlightCard className="rounded-2xl border surface-sheet p-4 sm:p-5">
          <p className="text-xs font-medium flex items-center gap-1" style={{ color: "var(--ink-faint)" }}>
            <Clock className="w-3.5 h-3.5" style={{ color: "var(--accent)" }} />
            Minutes spoken
          </p>
          <p className="font-serif-editorial text-3xl mt-1" style={{ color: "var(--ink)" }}>
            <Counter
              value={totalMinutesSpoken}
              decimals={totalMinutesSpoken > 0 && totalMinutesSpoken < 10 ? 1 : 0}
            />{" "}
            <span className="text-base font-sans font-normal" style={{ color: "var(--ink-faint)" }}>
              min
            </span>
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
              30-day mood tapestry
            </h2>
            <p className="text-xs min-h-[1.25rem]" style={{ color: "var(--ink-soft)" }}>
              {hoveredDay
                ? hoveredDay.entry
                  ? `${hoveredDay.label} · ${t(MOODS[hoveredDay.mood!].labelKey)}${hoveredDay.entry.title ? ` — ${hoveredDay.entry.title}` : ""}`
                  : `${hoveredDay.label} · No entry`
                : "Tap or hover a swatch to inspect a day."}
            </p>
          </div>

          <div className="grid grid-cols-6 gap-2" role="group" aria-label="Last 30 days mood tapestry">
            {tapestryDays.map((day) => {
              const label = day.entry
                ? `${day.label}: ${t(MOODS[day.mood!].labelKey)}${day.entry.title ? ` — ${day.entry.title}` : ""}`
                : `${day.label}: no entry`;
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
            How your days felt
          </h2>
          <MoodCurveChart series={insights.mood_series || []} t={t} />
        </SpotlightCard>
      </div>

      {/* Weekly insight + languages */}
      {(topPeople.length > 0 || topThemes.length > 0 || (insights.languages || []).length > 0) && (
        <div className="grid md:grid-cols-2 gap-5">
          <section className="rounded-2xl border surface-sheet p-5 sm:p-6 space-y-2">
            <h2 className="font-serif-editorial text-xl font-normal" style={{ color: "var(--ink)" }}>This week, in a sentence</h2>
            <p className="text-sm leading-relaxed" style={{ color: "var(--ink-soft)" }}>
              {topPeople[0] ? <>You kept mentioning <strong>{topPeople[0].name}</strong> ({topPeople[0].count}×)</> : "Your days are taking shape"}
              {topThemes[0] ? <>, and <strong>{topThemes[0].name}</strong> ran through them ({topThemes[0].count}×).</> : "."}
            </p>
            {(topPeople[0]?.quote || topThemes[0]?.quote) && (
              <p className="text-xs italic" style={{ color: "var(--ink-faint)" }}>“{topPeople[0]?.quote || topThemes[0]?.quote}”</p>
            )}
          </section>
          {(insights.languages || []).length > 0 && (
            <section className="rounded-2xl border surface-sheet p-5 sm:p-6 space-y-3">
              <h2 className="font-serif-editorial text-xl font-normal" style={{ color: "var(--ink)" }}>Languages spoken</h2>
              <div className="flex flex-wrap gap-2">
                {(insights.languages || []).map((l) => (
                  <span key={l.code} className="px-3 py-1.5 rounded-full text-xs font-medium border" style={{ borderColor: "var(--border)", color: "var(--ink-soft)" }}>
                    {l.code} · {l.count}
                  </span>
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
              <Trophy className="w-4 h-4" style={{ color: "var(--warm)" }} />
              <h2 id="winsJarTitle" className="font-serif-editorial text-xl font-normal" style={{ color: "var(--ink)" }}>
                Small wins jar
              </h2>
            </div>
            <span className="text-xs font-medium" style={{ color: "var(--ink-faint)" }}>
              {topWins.length} {topWins.length === 1 ? "highlight" : "highlights"}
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
              People in your days
            </h2>
          </div>

          {topPeople.length === 0 ? (
            <p className="text-sm" style={{ color: "var(--ink-faint)" }}>
              Names you mention in your entries will appear here.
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
            <Tag className="w-4 h-4" style={{ color: "var(--warm)" }} />
            <h2 className="font-serif-editorial text-xl font-normal" style={{ color: "var(--ink)" }}>
              Recurring themes
            </h2>
          </div>

          {topThemes.length === 0 ? (
            <p className="text-sm" style={{ color: "var(--ink-faint)" }}>
              Topics that keep coming up will gather here.
            </p>
          ) : (
            <ul className="space-y-3">
              {topThemes.map((th) => (
                <li key={th.name}>
                  <div className="flex items-baseline justify-between text-sm mb-1">
                    <span className="font-medium" style={{ color: "var(--ink)" }}>
                      {th.name}
                    </span>
                    <span className="text-xs tabular-nums" style={{ color: "var(--ink-faint)" }}>
                      {th.count} {th.count === 1 ? "entry" : "entries"}
                    </span>
                  </div>
                  <div className="h-1.5 rounded-full overflow-hidden" style={{ backgroundColor: "var(--surface-well)" }}>
                    <div
                      className="h-full rounded-full"
                      style={{
                        width: `${Math.max(10, Math.round((th.count / maxThemes) * 100))}%`,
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
