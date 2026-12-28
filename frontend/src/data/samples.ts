import type { DiaryEntry } from "../types/aaj";
import { diaryDate } from "../utils/dates";

export function embeddedSamples(): DiaryEntry[] {
  return [
    {
      id: "sample-1",
      entry_date: diaryDate(-1),
      created_at: new Date(Date.now() - 86400e3).toISOString(),
      title: "બા નો ફોન, ગરમ દૂધ",
      transcript:
        "આજે સવારે બા નો ફોન આવ્યો, ઠંડી માં ગરમ દૂધ પીવાનું કીધું. ઓફિસ માં થોડું કામ હતું પણ સાંજે વોક પર ગયો. ઘર યાદ આવ્યું.",
      summary: "સવારે બા સાથે વાત થઈ, કામ પતાવી સાંજે વોક પર ગયો.",
      language: "gu-IN",
      mood: "mixed",
      mood_score: 0.25,
      people: [{ name: "બા", quote: "બા નો ફોન આવ્યો" }],
      themes: [
        { name: "ઘર", quote: "ઘર યાદ આવ્યું" },
        { name: "કામ", quote: "ઓફિસ માં થોડું કામ હતું" },
      ],
      wins: [{ text: "સાંજે વોક પર ગયો", quote: "સાંજે વોક પર ગયો" }],
      intentions: [],
      is_sample: true,
    },
    {
      id: "sample-2",
      entry_date: diaryDate(-2),
      created_at: new Date(Date.now() - 2 * 86400e3).toISOString(),
      title: "Chai with Rohan, lighter evening",
      transcript:
        "Subah thoda heavy lag raha tha, headache bhi tha. Shaam ko Rohan ke saath cutting chai pi aur 20 minute bina phone ke baitha. Kal subah jaldi uthke walk jaana hai.",
      summary: "Started with a headache, felt lighter after evening chai with Rohan.",
      language: "hi-IN",
      mood: "calm",
      mood_score: 0.4,
      people: [{ name: "Rohan", quote: "Rohan ke saath cutting chai pi" }],
      themes: [{ name: "rest", quote: "20 minute bina phone ke baitha" }],
      wins: [{ text: "20 minutes off phone", quote: "20 minute bina phone ke baitha" }],
      intentions: [{ text: "Morning walk tomorrow", quote: "Kal subah jaldi uthke walk jaana hai" }],
      is_sample: true,
    },
  ];
}
