export const SAMPLE_DAYS = [
  {
    key: "gu", label: "ગુજરાતી", language: "gu", date: "19 Dec", title: "બા નો ફોન, ગરમ દૂધ", mood: "Mixed",
    transcript: "આજે સવારે બા નો ફોન આવ્યો, ઠંડી માં ગરમ દૂધ પીવાનું કીધું. ઓફિસ માં થોડું કામ હતું પણ સાંજે વોક પર ગયો. ઘર યાદ આવ્યું.",
    evidence: [{ name: "Baa", quote: "બા નો ફોન આવ્યો", aliases: ["બા", "grandmother", "ba"] }, { name: "Home", quote: "ઘર યાદ આવ્યું", aliases: ["ઘર"] }, { name: "Walk", quote: "સાંજે વોક પર ગયો", aliases: ["વોક", "walking"] }],
  },
  {
    key: "hi", label: "हिन्दी", language: "hi", date: "20 Dec", title: "सुबह की धूप और पापा से बात", mood: "Calm",
    transcript: "आज सुबह छत पर बैठकर चाय पी। पापा ने नई किताब के बारे में पूछा। दोपहर थोड़ी थकान थी पर शाम तक मन हल्का हो गया।",
    evidence: [{ name: "Papa", quote: "पापा ने नई किताब के बारे में पूछा", aliases: ["पापा", "book", "किताब"] }, { name: "Chai", quote: "छत पर बैठकर चाय पी", aliases: ["tea", "चाय"] }],
  },
  {
    key: "mix", label: "Hinglish", language: "en", date: "21 Dec", title: "Cutting chai with Rohan", mood: "Calm",
    transcript: "Subah thoda heavy lag raha tha, headache bhi tha. Shaam ko Rohan ke saath cutting chai pi aur 20 minute bina phone ke baitha. Kal subah jaldi uthke walk jaana hai.",
    evidence: [{ name: "Rohan", quote: "Rohan ke saath cutting chai pi", aliases: ["friend"] }, { name: "Off phone", quote: "20 minute bina phone ke baitha", aliases: ["phone", "offline"] }, { name: "Walk", quote: "Kal subah jaldi uthke walk jaana hai", aliases: ["tomorrow", "walking"] }],
  },
] as const;
export type SampleKey = typeof SAMPLE_DAYS[number]["key"];
export type LetterLang = "en" | "gu" | "hi";

const normalize = (value: string) => value.normalize("NFC").toLocaleLowerCase().trim();
const SEARCH_NOISE = new Set(["what", "when", "where", "did", "does", "tell", "about", "who", "was", "were", "the", "and", "with", "from", "that", "him", "her", "this", "had"]);
/** Local, deterministic public data only. Every displayed quote must exist verbatim. */
export function findSampleEvidence(question: string) {
  const words = normalize(question).split(/[\s!?.,।“”"'()]+/).filter(w => w.length >= 2 && !SEARCH_NOISE.has(w));
  return SAMPLE_DAYS.flatMap(day => day.evidence.filter(e => {
    if (!day.transcript.includes(e.quote)) return false;
    const aliases = [e.name, ...e.aliases].map(normalize);
    return words.some(word => aliases.some(alias => alias === word || alias.split(" ").includes(word)));
  }).map(e => ({ day, evidence: e })));
}

export function sampleLetter(selected: readonly SampleKey[], lang: LetterLang) {
  const days = SAMPLE_DAYS.filter(d => selected.includes(d.key));
  const intros = {
    en: (n:number) => `Dear you,\n\nYou kept ${n} small moments this week. Here is what your diary remembers:`,
    gu: (n:number) => `પ્રિય મિત્ર,\n\nઆ અઠવાડિયે તમે ${n} નાની યાદો સાચવી. ડાયરીને આ વાતો યાદ છે:`,
    hi: (n:number) => `प्रिय मित्र,\n\nइस हफ़्ते आपने ${n} छोटी यादें संभालीं। डायरी को ये बातें याद हैं:`,
  };
  const endings = { en:"With care,\nAaj", gu:"સ્નેહ સાથે,\nઆજ", hi:"स्नेह के साथ,\nआज" };
  return { text: [intros[lang](days.length), ...days.map(d => `“${d.evidence[0].quote}” · ${d.date}`), endings[lang]].join("\n\n"), days };
}
