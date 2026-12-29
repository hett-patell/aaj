import type { DiaryEntry } from "../types/aaj";
import type { UiLang } from "../data/i18n";
import { LANG_INFO } from "../data/languages";

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

export function istParts(dateObj = new Date()): {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
} {
  const shifted = new Date(dateObj.getTime() + IST_OFFSET_MS);
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
    hour: shifted.getUTCHours(),
    minute: shifted.getUTCMinutes(),
  };
}

/** Diary date rolls over at 04:00 IST so late-night reflections count for that evening. */
export function diaryDate(offsetDays = 0, now = new Date()): string {
  const p = istParts(now);
  const base = new Date(Date.UTC(p.year, p.month - 1, p.day));
  if (p.hour < 4) base.setUTCDate(base.getUTCDate() - 1);
  if (offsetDays) base.setUTCDate(base.getUTCDate() + offsetDays);
  const y = base.getUTCFullYear();
  const m = String(base.getUTCMonth() + 1).padStart(2, "0");
  const d = String(base.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function fmtDate(
  iso: string,
  lang: UiLang = "en",
  opts: Intl.DateTimeFormatOptions = { weekday: "long", day: "numeric", month: "long" }
): string {
  if (!iso) return "";
  const [y, m, d] = iso.split("-").map(Number);
  if (!y || !m || !d) return iso;
  const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  const locale = LANG_INFO[lang]?.locale || "en-IN";
  try {
    return new Intl.DateTimeFormat(locale, { ...opts, timeZone: "UTC" }).format(dt);
  } catch {
    return iso;
  }
}

export function daysAgo(iso: string): number {
  const today = diaryDate(0);
  const [ty, tm, td] = today.split("-").map(Number);
  const [y, m, d] = iso.split("-").map(Number);
  if (!y || !m || !d) return 0;
  const a = Date.UTC(ty, tm - 1, td);
  const b = Date.UTC(y, m - 1, d);
  return Math.round((a - b) / 86400000);
}

export function computeStreak(entries: DiaryEntry[]): number {
  const ownDates = new Set(entries.filter((e) => !e.is_sample).map((e) => e.entry_date));
  if (!ownDates.size) return 0;
  let offset = ownDates.has(diaryDate(0)) ? 0 : -1;
  let streak = 0;
  while (ownDates.has(diaryDate(offset))) {
    streak++;
    offset--;
  }
  return streak;
}

export function greetingKey(): "greetMorning" | "greetAfternoon" | "greetEvening" | "greetNight" {
  const h = new Date().getHours(); // local hour for greeting; diaryDate stays IST
  if (h >= 4 && h < 12) return "greetMorning";
  if (h >= 12 && h < 17) return "greetAfternoon";
  if (h >= 17 && h < 21) return "greetEvening";
  return "greetNight";
}
