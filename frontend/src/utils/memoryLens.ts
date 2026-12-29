import type { DiaryEntry, MoodKey } from "../types/aaj";
import { LANG_INFO } from "../data/languages";
import { moodOf, normTags } from "./entries";

export function memoryPool(entries: DiaryEntry[]): DiaryEntry[] {
  const own = entries.filter((e) => !e.is_sample);
  return own.length ? own : entries.filter((e) => e.is_sample);
}
export type LensFilters = { mood: MoodKey | ""; language: string; person: string; theme: string };
export const EMPTY_LENS: LensFilters = { mood: "", language: "", person: "", theme: "" };
export const tagKey = (value: string): string => value.trim().normalize("NFC").toLowerCase();
export function memoryLanguage(entry: DiaryEntry): string {
  const raw = entry.language?.trim().toLowerCase().split("-")[0] || "unknown";
  const code = raw === "or" ? "od" : raw;
  return Object.hasOwn(LANG_INFO, code) ? code : "unknown";
}
export function matchesLens(entry: DiaryEntry, filters: LensFilters): boolean {
  return (!filters.mood || moodOf(entry) === filters.mood) &&
    (!filters.language || memoryLanguage(entry) === filters.language) &&
    (!filters.person || normTags(entry.people).some((p) => tagKey(p.name) === filters.person)) &&
    (!filters.theme || normTags(entry.themes).some((p) => tagKey(p.name) === filters.theme));
}
export function lensOptions(entries: DiaryEntry[], field: "people" | "themes") {
  const values = new Map<string, string>();
  for (const entry of entries) for (const tag of normTags(entry[field])) {
    const key = tagKey(tag.name);
    if (!values.has(key)) values.set(key, tag.name);
  }
  return Array.from(values, ([value, label]) => ({ value, label })).sort((a,b)=>a.label.localeCompare(b.label));
}
export function keywordMatches(entry: DiaryEntry, query: string): boolean {
  const key = tagKey(query);
  if (!key) return true;
  return [entry.title, entry.transcript, entry.summary,
    ...normTags(entry.people).map((tag)=>tag.name), ...normTags(entry.themes).map((tag)=>tag.name)]
    .some((value)=>typeof value==="string" && tagKey(value).includes(key));
}
export function lensCorpus(entries: DiaryEntry[]): string {
  return JSON.stringify(entries.map(e=>[e.id,e.is_sample,e.entry_date,e.title,e.transcript,e.summary]));
}
export type LensResolution = "keyword" | "semantic" | "fallback";
export function resolveMeaningMode(mode: string | undefined): LensResolution { return mode==="semantic" ? "semantic" : "fallback"; }
export function resolveLensResults(pool: DiaryEntry[], query: string, run: {mode: LensResolution; corpus: string; ids: string[]}) {
  if (run.mode==="semantic" && run.corpus===lensCorpus(pool)) {
    const live = new Map(pool.map(e=>[e.id,e]));
    return {mode: "semantic" as const, entries: run.ids.flatMap(id=>live.has(id)?[live.get(id)!]:[])};
  }
  return {mode: run.mode==="keyword"?"keyword" as const:"fallback" as const, entries:pool.filter(e=>keywordMatches(e,query))};
}
let nextLens: Partial<LensFilters> | undefined;
export function setNextLens(filters: Partial<LensFilters>) {nextLens=filters;}
export function takeNextLens() {const filters=nextLens;nextLens=undefined;return filters;}
