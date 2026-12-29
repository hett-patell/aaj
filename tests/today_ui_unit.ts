import assert from "node:assert/strict";
import type { DiaryEntry } from "../frontend/src/types/aaj";
import { groundedMemory, sampleTourEntries, todayMemoryEntries } from "../frontend/src/utils/today";
const makeEntry = (id: string, details: Partial<DiaryEntry> = {}): DiaryEntry => ({
  id, entry_date: "2026-12-29", created_at: "2026-12-29T09:00:00", transcript: "Met Baa. Went for a walk.", ...details,
});
const own = makeEntry("own");
const sample = makeEntry("sample", { is_sample: true });
const local = makeEntry("local", { is_local: true });
assert.deepEqual(todayMemoryEntries([]), []);
assert.deepEqual(todayMemoryEntries([sample]), [sample]);
assert.deepEqual(todayMemoryEntries([sample, local, own]), [local, own]);
assert.equal(groundedMemory(makeEntry("fake", { people: [{name: "Baa", quote: "Called Baa."}] })), undefined);
const verified = makeEntry("verified", { is_sample: true, people: [{name: "Baa", quote: "Baa"}] });
assert.equal(groundedMemory(verified)?.quote, "Baa");
assert.equal(groundedMemory(makeEntry("gu", {transcript:"બા નો ફોન આવ્યો",people:[{name:"બા",quote:"બા નો ફોન"}]}))?.quote,"બા નો ફોન");
assert.equal(sampleTourEntries([own]).memory, undefined);
assert.deepEqual(sampleTourEntries([sample, own, verified]), { samples: [sample, verified], memory: verified });
