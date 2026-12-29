import type { DiaryEntry } from "../types/aaj";
import { normTags } from "./entries";

/** Examples never appear in the personal memory rail once an actual entry exists. */
export function todayMemoryEntries(entries: DiaryEntry[]): DiaryEntry[] {
  const own = entries.filter((entry) => !entry.is_sample);
  return own.length ? own : entries.filter((entry) => entry.is_sample);
}

/** Only use exact quotes backed by the original words. */
export function groundedMemory(entry: DiaryEntry) {
  return [...normTags(entry.people), ...normTags(entry.wins), ...normTags(entry.intentions), ...normTags(entry.themes)]
    .find((tag) => Boolean(tag.quote?.trim()) && entry.transcript.includes(tag.quote!));
}

export function sampleTourEntries(entries: DiaryEntry[]) {
  const samples = entries.filter((entry) => entry.is_sample && entry.transcript.trim());
  return { samples, memory: samples.find(groundedMemory) ?? samples[0] };
}
