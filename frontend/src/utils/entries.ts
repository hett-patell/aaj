import type { AskResponse, DiaryEntry, GroundedTag, InsightsResponse, MoodKey } from "../types/aaj";
import type { UiLang } from "../data/i18n";
import { LOCAL_LETTER } from "../data/prompts";
import { computeStreak, daysAgo, diaryDate } from "./dates";

export const MOODS: Record<MoodKey, { score: number; labelKey: string }> = {
  good: { score: 0.7, labelKey: "moodGood" },
  calm: { score: 0.4, labelKey: "moodCalm" },
  mixed: { score: 0.0, labelKey: "moodMixed" },
  heavy: { score: -0.6, labelKey: "moodHeavy" },
};

export function moodOf(entry: DiaryEntry): MoodKey {
  if (entry.mood && entry.mood in MOODS) return entry.mood;
  const s = typeof entry.mood_score === "number" ? entry.mood_score : 0;
  if (s >= 0.45) return "good";
  if (s >= 0.1) return "calm";
  if (s <= -0.25) return "heavy";
  return "mixed";
}

export function normTags(list?: Array<string | GroundedTag | { text: string; quote?: string }>): GroundedTag[] {
  if (!Array.isArray(list)) return [];
  const out: GroundedTag[] = [];
  for (const item of list) {
    if (typeof item === "string" && item.trim()) {
      out.push({ name: item.trim() });
    } else if (item && typeof item === "object") {
      const name = ("name" in item ? item.name : "text" in item ? item.text : "") || "";
      if (name.trim()) out.push({ name: name.trim(), quote: item.quote });
    }
  }
  return out;
}

export function personMentions(entries: DiaryEntry[], name: string): Array<{ entry: DiaryEntry; quote?: string }> {
  const lower = name.trim().toLowerCase();
  const out: Array<{ entry: DiaryEntry; quote?: string }> = [];
  for (const entry of entries) {
    const people = normTags(entry.people);
    const hit = people.find((p) => p.name.toLowerCase() === lower);
    if (hit) out.push({ entry, quote: hit.quote });
  }
  return out.sort((a, b) => b.entry.entry_date.localeCompare(a.entry.entry_date));
}

export function onThisDayPick(entries: DiaryEntry[]): DiaryEntry | null {
  const own = entries.filter((e) => !e.is_sample);
  const pool = own.length ? own : entries;
  const sorted = [...pool].sort((a, b) => b.entry_date.localeCompare(a.entry_date));
  const today = diaryDate(0);
  const [, tm, td] = today.split("-").map(Number);
  // Exact anniversaries first: same month/day in earlier years (leap-safe:
  // Feb 29 matches Feb 28 in non-leap years), then ~30d, then 7d.
  const anniversary = sorted.find((e) => {
    const [, m, d] = e.entry_date.split("-").map(Number);
    const leapMatch = tm === 2 && td === 28 && m === 2 && d === 29;
    return daysAgo(e.entry_date) >= 300 && ((m === tm && d === td) || leapMatch);
  });
  if (anniversary) return anniversary;
  for (const target of [30, 7]) {
    const hit = sorted.find((e) => daysAgo(e.entry_date) === target);
    if (hit) return hit;
  }
  const older = sorted.find((e) => daysAgo(e.entry_date) >= 7);
  if (older) return older;
  // Earlier this week tier for new users.
  return sorted.find((e) => { const d = daysAgo(e.entry_date); return d >= 1 && d < 7; }) || null;
}

export function computeLocalInsights(entries: DiaryEntry[]): InsightsResponse {
  const own = entries.filter((e) => !e.is_sample);
  const pool = own.length ? own : entries;
  const peopleCount = new Map<string, { count: number; quote?: string }>();
  const themeCount = new Map<string, { count: number; quote?: string }>();
  const byDate = new Map<string, { sum: number; count: number; mood: MoodKey }>();
  const top_wins: Array<{ text: string; date?: string; entry_id?: string }> = [];

  for (const e of pool) {
    const m = moodOf(e);
    const score = typeof e.mood_score === "number" ? e.mood_score : MOODS[m].score;
    const prev = byDate.get(e.entry_date) || { sum: 0, count: 0, mood: m };
    byDate.set(e.entry_date, { sum: prev.sum + score, count: prev.count + 1, mood: m });

    for (const p of normTags(e.people)) {
      const cur = peopleCount.get(p.name) || { count: 0, quote: p.quote };
      peopleCount.set(p.name, { count: cur.count + 1, quote: cur.quote || p.quote });
    }
    for (const t of normTags(e.themes)) {
      const cur = themeCount.get(t.name) || { count: 0, quote: t.quote };
      themeCount.set(t.name, { count: cur.count + 1, quote: cur.quote || t.quote });
    }
    for (const w of normTags(e.wins)) {
      if (top_wins.length < 8) {
        top_wins.push({ text: w.name, date: e.entry_date, entry_id: e.id });
      }
    }
  }

  const mood_series = Array.from(byDate.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .slice(-14)
    .map(([date, v]) => ({
      date,
      mood_score: v.sum / v.count,
      mood: v.mood,
      count: v.count,
    }));

  const top_people = Array.from(peopleCount.entries())
    .sort((a, b) => b[1].count - a[1].count)
    .slice(0, 8)
    .map(([name, v]) => ({ name, count: v.count, quote: v.quote }));

  const top_themes = Array.from(themeCount.entries())
    .sort((a, b) => b[1].count - a[1].count)
    .slice(0, 8)
    .map(([name, v]) => ({ name, count: v.count, quote: v.quote }));

  const langCount = new Map<string, number>();
  for (const e of pool) {
    const code = e.language || "unknown";
    langCount.set(code, (langCount.get(code) || 0) + 1);
  }
  const languages = Array.from(langCount.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([code, count]) => ({ code, count }));

  return {
    days: 30,
    languages,
    entry_count: pool.length,
    own_entry_count: own.length,
    streak: computeStreak(entries),
    mood_series,
    top_people,
    top_themes,
    top_wins,
  };
}

/** Grapheme-safe first character for Indic & Latin monogram seals. */
export function firstGrapheme(text: string): string {
  const trimmed = (text || "").trim();
  if (!trimmed) return "•";
  try {
    const SegmenterCtor = (Intl as unknown as { Segmenter?: new (loc?: string, opts?: { granularity: string }) => { segment: (s: string) => Iterable<{ segment: string }> } }).Segmenter;
    if (SegmenterCtor) {
      const seg = new SegmenterCtor(undefined, { granularity: "grapheme" });
      for (const part of seg.segment(trimmed)) {
        return part.segment;
      }
    }
  } catch {
    // fallback below
  }
  return Array.from(trimmed)[0] || "•";
}

export function buildLocalLetter(entries: DiaryEntry[], lang: UiLang): { letter: string; entry_count: number } {
  const recent = entries.filter((e) => !e.is_sample).slice(0, 7);
  const pool = recent.length ? recent : entries.slice(0, 7);
  const defaultLines = [
    "Dear friend,",
    "This week you spoke {n} times.",
    "{people} came up again and again in your days.",
    "Keep speaking — I'm listening.",
    "— Your diary, Aaj",
  ];
  const tpl = LOCAL_LETTER[lang] || defaultLines;
  const people = Array.from(new Set(pool.flatMap((e) => normTags(e.people).map((p) => p.name)))).slice(0, 3);
  const parts = tpl
    .filter((line) => !(people.length === 0 && line.includes("{people}")))
    .map((line) =>
      line
        .replace("{n}", String(pool.length))
        .replace("{people}", people.join(", "))
    );
  return { letter: parts.join("\n\n"), entry_count: pool.length };
}

export function runLocalAsk(entries: DiaryEntry[], question: string): AskResponse {
  const words = question
    .toLowerCase()
    .split(/\s+/)
    .filter((w) => w.length > 2);
  const matches = entries.filter((e) => {
    const hay = [
      e.title,
      e.transcript,
      e.summary,
      ...normTags(e.people).map((p) => p.name),
      ...normTags(e.themes).map((t) => t.name),
    ]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();
    return words.some((w) => hay.includes(w));
  });
  if (!matches.length) {
    return {
      answer: "Nothing in your saved entries matches that yet.",
      citations: [],
    };
  }
  const top = matches.slice(0, 3);
  return {
    answer: top
      .map((e) => `${e.entry_date}: ${e.summary || e.transcript.slice(0, 140)}`)
      .join(" "),
    citations: top.map((e) => ({
      entry_id: e.id,
      entry_date: e.entry_date,
      title: e.title,
      quote: e.transcript.slice(0, 120),
    })),
  };
}
