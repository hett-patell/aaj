"use strict";
/* ==========================================================================
   Aaj — speak your day, in your language.
   Vanilla frontend. Auth: X-Device-Id (uuid in localStorage) on every /api call.
   ========================================================================== */
const $ = (s, r) => (r || document).querySelector(s);
const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
function esc(s) {
  return String(s == null ? "" : s)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}
function loadJSON(key, fallback) {
  try { const v = localStorage.getItem(key); return v ? JSON.parse(v) : fallback; }
  catch (e) { return fallback; }
}
function saveJSON(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) {}
}
function uuid() {
  if (window.crypto && window.crypto.randomUUID) return window.crypto.randomUUID();
  if (window.crypto && window.crypto.getRandomValues) {
    const b = new Uint8Array(16);
    window.crypto.getRandomValues(b);
    b[6] = (b[6] & 0x0f) | 0x40;
    b[8] = (b[8] & 0x3f) | 0x80;
    const h = Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
    return h.slice(0, 8) + "-" + h.slice(8, 12) + "-" + h.slice(12, 16) + "-" +
      h.slice(16, 20) + "-" + h.slice(20);
  }
  throw new Error("Cryptographic RNG unavailable");
}
/* Device id: migrate the pre-rename key so existing diaries survive. */
let deviceId = loadJSON("aaj_device_id", null) || loadJSON("bol_device_id", null);
if (!deviceId) deviceId = uuid();
saveJSON("aaj_device_id", deviceId); saveJSON("bol_device_id", deviceId);

/* Diary date: Asia/Kolkata via Intl.DateTimeFormat parts (timezone-independent),
   and before 04:00 IST counts as the previous day. */
const _istFmt = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Kolkata",
  year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false,
});
function istParts() {
  const map = {};
  _istFmt.formatToParts(new Date()).forEach((p) => { map[p.type] = p.value; });
  return {
    year: Number(map.year),
    month: Number(map.month),
    day: Number(map.day),
    hour: Number(map.hour) % 24,
    minute: Number(map.minute),
    second: Number(map.second),
  };
}
function istNow() {
  const p = istParts();
  return new Date(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
}
function diaryDate(offsetDays) {
  const p = istParts();
  const utc = Date.UTC(p.year, p.month - 1, p.day);
  const shift = (p.hour < 4 ? -1 : 0) + (offsetDays || 0);
  const d = new Date(utc + shift * 864e5);
  return d.getUTCFullYear() + "-" +
    String(d.getUTCMonth() + 1).padStart(2, "0") + "-" +
    String(d.getUTCDate()).padStart(2, "0");
}
function fmtDate(iso, opts) {
  if (!iso) return "";
  const d = new Date(iso + "T12:00:00");
  if (isNaN(d)) return iso;
  return d.toLocaleDateString((LANG_INFO[lang] || LANG_INFO.en).locale,
    opts || { weekday: "short", day: "numeric", month: "short" });
}
function daysAgo(iso) {
  const mA = /^(\d{4})-(\d{2})-(\d{2})$/.exec(diaryDate());
  const mB = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ""));
  if (!mA || !mB) return 0;
  const a = Date.UTC(+mA[1], +mA[2] - 1, +mA[3]);
  const b = Date.UTC(+mB[1], +mB[2] - 1, +mB[3]);
  return Math.round((a - b) / 864e5);
}

/* Supported languages: UI in en/gu + mr/bn/ta/te/kn/ml/pa/od; Hindi is
   letter/translation/STT (no Hindi UI dictionary yet). This is exactly the
   Bulbul/Mayura 11-language set, so letter voice + translation work in all.
   New UI dictionaries are drafts pending native-speaker review (see the
   i18nNote footer); diary transcripts always stay verbatim. */
const LANG_INFO = {
  en: { locale: "en-IN", api: "en-IN", native: "English", name: "English", script: "Latin" },
  gu: { locale: "gu-IN", api: "gu-IN", native: "ગુજરાતી", name: "Gujarati", script: "Gujarati" },
  hi: { locale: "hi-IN", api: "hi-IN", native: "हिन्दी / Hinglish", name: "Hindi", script: "Devanagari" },
  mr: { locale: "mr-IN", api: "mr-IN", native: "मराठी", name: "Marathi", script: "Devanagari" },
  bn: { locale: "bn-IN", api: "bn-IN", native: "বাংলা", name: "Bengali", script: "Bengali" },
  ta: { locale: "ta-IN", api: "ta-IN", native: "தமிழ்", name: "Tamil", script: "Tamil" },
  te: { locale: "te-IN", api: "te-IN", native: "తెలుగు", name: "Telugu", script: "Telugu" },
  kn: { locale: "kn-IN", api: "kn-IN", native: "ಕನ್ನಡ", name: "Kannada", script: "Kannada" },
  ml: { locale: "ml-IN", api: "ml-IN", native: "മലയാളം", name: "Malayalam", script: "Malayalam" },
  pa: { locale: "pa-IN", api: "pa-IN", native: "ਪੰਜਾਬੀ", name: "Punjabi", script: "Gurmukhi" },
  od: { locale: "or-IN", api: "od-IN",  /* BCP-47 or, Sarvam od */ native: "ଓଡ଼ିଆ", name: "Odia", script: "Odia" },
};
const UI_LANGS = ["en", "gu", "mr", "bn", "ta", "te", "kn", "ml", "pa", "od"];
const ALL_LANG_CODES = ["en", "gu", "hi", "mr", "bn", "ta", "te", "kn", "ml", "pa", "od"];
function detectScriptLang(text, devanagariLang) {
  // Devanagari is shared by Hindi and Marathi: the script alone cannot
  // decide, and the UI language must not decide silently either. Typed
  // entries pass the user's explicit हिन्दी/मराठी choice; other callers
  // get the Hindi default only as a last resort.
  const deva = devanagariLang === "mr-IN" ? "mr-IN" : "hi-IN";
  const ranges = [[0x0A80, 0x0AFF, "gu-IN"], [0x0980, 0x09FF, "bn-IN"],
    [0x0A00, 0x0A7F, "pa-IN"], [0x0B00, 0x0B7F, "od-IN"],
    [0x0B80, 0x0BFF, "ta-IN"], [0x0C00, 0x0C7F, "te-IN"],
    [0x0C80, 0x0CFF, "kn-IN"], [0x0D00, 0x0D7F, "ml-IN"],
    [0x0900, 0x097F, deva]];
  const counts = {};
  for (const ch of String(text || "")) {
    const cp = ch.codePointAt(0);
    for (const [lo, hi, code] of ranges) {
      if (cp >= lo && cp <= hi) { counts[code] = (counts[code] || 0) + 1; break; }
    }
  }
  let best = "en-IN", bestN = 0;
  for (const code of Object.keys(counts)) {
    if (counts[code] > bestN) { best = code; bestN = counts[code]; }
  }
  return best;
}

function isDevanagariDominant(text) {
  let deva = 0, other = 0;
  for (const ch of String(text || "")) {
    const cp = ch.codePointAt(0);
    if (cp >= 0x0900 && cp <= 0x097F) deva++;
    else if (cp >= 0x0900 && cp <= 0x0D7F) other++;
  }
  return deva > 0 && deva >= other;
}
function typedEntryLanguage(text) {
  const sel = document.querySelector("#devanagariLangSelect");
  return detectScriptLang(text,
    isDevanagariDominant(text) && sel ? sel.value : undefined);
}
function syncDevanagariRow() {
  const row = document.querySelector("#devanagariRow");
  const input = document.querySelector("#typedInput");
  if (!row || !input) return;
  row.hidden = !isDevanagariDominant(input.value);
}

/* ---------------- i18n: UI dictionaries (fallback: en) ----------------
   Every UI chrome string lives here. Diary content itself (transcripts,
   titles, quotes) stays in the language it was spoken in. */
const I18N = {
  gu: {
    docTitle: "આજ — Aaj · તમારો દિવસ બોલો, તમારી ભાષામાં",
    docDesc: "આજ — તમારો દિવસ બોલો, તમારી ભાષામાં. ગુજરાતી, હિન્દી, English કે Hinglishમાં અવાજથી ડાયરી.",
    skip: "ડાયરી પર જાઓ", brandAria: "આજ — મુખ્ય પાનું",
    brandName: "આજ",
    navAria: "મુખ્ય", navToday: "આજ", navCalendar: "કૅલેન્ડર",
    navInsights: "ઝલક", navLetter: "પત્ર",
    sampleBadge: "નમૂના નોંધો", langAria: "ભાષા પસંદ કરો",
    heroLede: "તમારો દિવસ બોલો, તમારી ભાષામાં. ગુજરાતી, હિન્દી, English કે Hinglish — જેમ બોલો છો એમ જ.",
    greetMorning: "સુપ્રભાત", greetAfternoon: "નમસ્તે", greetEvening: "શુભ સાંજ",
    greetNight: "મોડી રાત થઈ", greetSub: "આજનો દિવસ કેવો રહ્યો?",
    streakLabel: "દિવસની સળંગતા",
    promptLabel: "આજનો સવાલ", promptNext: "બીજો સવાલ",
    micAria: "બોલવા માટે દબાવો", micTap: "બોલવા દબાવો",
    micStop: "અટકાવવા દબાવો", micProcessing: "સાંભળીને લખીએ છીએ…",
    micConsent: "માઇક દબાવો, દિવસની વાત બોલો (બે મિનિટ સુધી), ફરી દબાવીને અટકાવો. અવાજ લખાણ માટે સર્વર પર જાય છે અને સચવાતો નથી.",
    typedToggle: "લખવું છે?", settingsTitle: "સેટિંગ્સ", privacyLink: "ગોપનીયતા",
    samplePreview: "નમૂના નોંધોની ઝલક — તમારા આંકડા પહેલી નોંધથી શરૂ થશે.",
    sampleChip: "{n} નમૂના નોંધો", totalChipOne: "કુલ 1 નોંધ",
    calSearchTitleOne: "“{q}” માટે 1 નોંધ", mergeChoose: "નામ પસંદ કરો",
    mergeConfirm: "{from} ને {to} માં ભેળવવું? ફરી દબાવો",
    clearSampleArm: "ખરેખર નમૂના કાઢવા? ફરી દબાવો",
    moodLegend: "દરેક ટપકું એક દિવસ — ઊંચું એટલે સારો મૂડ.",
    typedLabel: "અથવા અહીં લખો:",
    typedPlaceholder: "આજે શું થયું? જેમ બોલો છો એમ લખો…",
    saveEntry: "સાચવો", saving: "સાચવીએ છીએ…",
    entrySaved: "નોંધ સચવાઈ ગઈ. સરસ!",
    typedEmpty: "પહેલાં કંઈક લખો, પછી સાચવો.",
    dictateBtn: "સ્વચ્છ નકલ બોલો (30 સેકન્ડ)", dictateStop: "અટકાવો",
    dictateHint: "ટૂંકી નોંધ બોલો — તમારા ચોક્કસ શબ્દો સચવાશે, સાથે સ્વચ્છ નકલ પણ રહેશે.",
    dictateProcessing: "સ્વચ્છ નકલ બનાવીએ છીએ…",
    dictateNote: "ઉપરના ખાનામાં તમારા ચોક્કસ શબ્દો છે — એ જ સચવાશે. સ્વચ્છ નકલ બાજુમાં રહેશે, મૂળ શબ્દો બદલાશે નહીં.",
    dictateDegraded: "આ વખતે સ્વચ્છ નકલ બની નહીં, એટલે મૂળ શબ્દો જ બતાવ્યા છે.",
    dictateCorrections: "નામો સુધાર્યા:",
    cleanCopyLabel: "સ્વચ્છ નકલ", verbatimLabel: "ચોક્કસ શબ્દો",
    photoBtn: "હાથે લખેલું પાનું ફોટો પાડો", photoLangAria: "પાનાની ભાષા",
    photoPrivacy: "ફોટો હાથલખાણ વાંચવા Sarvam Document AI પાસે જાય છે. Aaj છબી સાચવતું નથી; Sarvam Document AIનો ડેટા 8 દિવસ સુધી રાખે છે. કંઈ સચવાય તે પહેલાં તમે લખાણ ચકાસીને બદલી શકો છો.",
    photoReading: "પાનું વાંચીએ છીએ…",
    photoPreviewLabel: "અમે જે વાંચ્યું — ચકાસીને બદલો",
    photoPartial: "પાનાનો થોડો ભાગ જ વંચાયો હોઈ શકે છે — સાચવતાં પહેલાં ધ્યાનથી ચકાસો.",
    photoConfirm: "આ નોંધ સાચવો", photoDiscard: "રહેવા દો",
    photoTooBig: "ફોટો 8MBથી મોટો છે. નજીકથી, સીધો ફોટો ફરી પાડો.",
    photoType: "ફક્ત JPEG કે PNG ફોટો ચાલશે.",
    sourcePhoto: "ફોટામાંથી", sourceDictate: "Dictate",
    sampleBarTitle: "આ નમૂના નોંધો છે",
    clearSample: "નમૂના કાઢો", sampleCleared: "નમૂના નોંધો કાઢી નાખી. હવે આ ફક્ત તમારી ડાયરી છે.",
    todayEntriesTitle: "આજે શું બોલ્યા?",
    todayEmpty: "હજી આજે કંઈ નથી. ઉપર માઇક દબાવો અને બોલવાનું શરૂ કરો.",
    totalChip: "કુલ {n} નોંધો",
    resurfaceWhen: "{n} દિવસ પહેલાં · {date}", resurfaceYesterday: "ગઈકાલે · {date}",
    sampleTag: "નમૂનો", localTag: "આ ડિવાઇસ પર",
    calendarTitle: "દિવસે દિવસે",
    searchLabel: "નોંધો શોધો", searchPlaceholder: "શોધો — વ્યક્તિ, જગ્યા, વાત…",
    searchBtn: "શોધો", searchClear: "સાફ કરો",
    calPrev: "પાછલો મહિનો", calNext: "આગલો મહિનો", calToday: "આજ",
    calAllTitle: "બધી નોંધો", calShowAll: "બધી નોંધો",
    calDayTitle: "{date}ની નોંધો", calSearchTitle: "“{q}” માટે {n} નોંધો",
    calEmptyDay: "આ દિવસે કોઈ નોંધ નથી.",
    calEmptySearch: "“{q}” માટે કંઈ મળ્યું નહીં. બીજો શબ્દ અજમાવો.",
    calEmptyAll: "હજી કોઈ નોંધ નથી. આજના પાના પર બોલીને શરૂ કરો.",
    legendPos: "સારો મૂડ", legendMid: "મિશ્ર", legendNeg: "ભારે દિવસ", legendSample: "નમૂનો",
    insightsTitle: "તમારા દિવસોની ઝલક",
    statStreak: "દિવસની સળંગતા", statTotal: "કુલ નોંધો", statDays: "બોલેલા દિવસો",
    moodTitle: "મૂડનો ગ્રાફ", moodEmpty: "થોડી નોંધો પછી અહીં મૂડનો ગ્રાફ દેખાશે.",
    moodUp: "સારું", moodDown: "ભારે",
    peopleTitle: "તમારી વાતોમાં લોકો", themesTitle: "વારંવારના વિષયો",
    peopleEmpty: "નોંધોમાં લોકોનાં નામ આવશે એટલે અહીં દેખાશે.",
    themesEmpty: "નોંધોમાં વિષયો આવશે એટલે અહીં દેખાશે.",
    languagesTitle: "કઈ ભાષામાં બોલો છો?",
    mergeTitle: "એક જ વ્યક્તિ, બે નામ?",
    mergeBody: "“બા” અને “મમ્મી” એક જ હોય તો ભેગા કરો — બધી નોંધોમાં એક નામ રહેશે.",
    mergeFrom: "આ નામ", mergeTo: "આ નામમાં ભેળવો", mergeBtn: "ભેગા કરો",
    mergeDone: "“{from}” હવે “{to}”માં ભળી ગયું.",
    mergeSame: "બે અલગ નામ પસંદ કરો.",
    exportTitle: "તમારી ડાયરી, તમારી પાસે",
    exportBody: "બધી નોંધો ડાઉનલોડ કરો. કોઈ લોક-ઇન નહીં.",
    exportMd: "Markdown ડાઉનલોડ", exportJson: "JSON ડાઉનલોડ",
    exportDone: "ડાઉનલોડ શરૂ થયું.",
    dangerTitle: "બધું ભૂંસવું છે?",
    dangerBody: "તમારી બધી નોંધો કાયમ માટે જશે. નમૂના નોંધોને અસર નહીં થાય.",
    deleteAll: "મારી બધી નોંધો ભૂંસો", deleteAllArm: "ખરેખર? ફરી દબાવો એટલે ભૂંસાશે",
    deleteAllDone: "તમારી બધી નોંધો ભૂંસાઈ ગઈ.",
    deleteAllFailed: "બધી નોંધો ભૂંસી શકાઈ નહીં (સર્વર કે સ્થાનિક સ્ટોરેજમાં ભૂલ આવી). ફરી પ્રયત્ન કરો.",
    letterTitle: "તમારા અઠવાડિયા તરફથી પત્ર",
    letterEmpty: "હજી પત્ર બન્યો નથી. આ અઠવાડિયે થોડી નોંધો પછી સૌથી સરસ લાગશે — પણ અત્યારે પણ ચાલશે.",
    letterGen: "પત્ર લખો", letterWriting: "પત્ર લખીએ છીએ…",
    letterPlay: "▶ સાંભળો", letterPause: "⏸ અટકાવો", letterRegen: "ફરી લખો",
    letterSeekAria: "અવાજનો સમય",
    letterMeta: "{n} નોંધો પરથી · આ અઠવાડિયું",
    letterNotEnough: "આ અઠવાડિયે હજી પૂરતી નોંધો નથી (ઓછામાં ઓછી ૨ જોઈએ). એક-બે દિવસ બોલો, પછી પત્ર વધુ તમારો લાગશે.",
    letterMakeNow: "તો પણ અત્યારે પત્ર બનાવો",
    letterNoAudio: "આ વખતે અવાજ બન્યો નહીં — પત્ર વાંચી શકો છો.",
    letterLocal: "સર્વર મળતું નથી, એટલે આ પત્ર તમારી નોંધોમાંથી અહીં જ બનાવ્યો છે.",
    askTitle: "“મેં ક્યારે કહ્યું હતું…?”",
    askLabel: "તમારો સવાલ",
    askPlaceholder: "દા.ત. આ અઠવાડિયે સૌથી સારી વાત કઈ હતી?",
    askBtn: "પૂછો", askThinking: "નોંધો ફંફોસીએ છીએ…",
    askMic: "બોલીને પૂછો", askEmpty: "પહેલાં સવાલ લખો કે બોલો.",
    askNoMatch: "મેળ ખાતો અંશ મળ્યો નહીં. બીજા શબ્દો કે તારીખ અજમાવો.",
    askFrom: "આ નોંધોમાંથી:", askLocal: "સર્વર મળતું નથી — આ જવાબ તમારી નોંધોમાં શોધીને આપ્યો છે.",
    askEx1: "આ અઠવાડિયે સૌથી સારી વાત કઈ હતી?",
    askEx2: "છેલ્લે ક્યારે થાક લાગ્યો હતો?",
    askEx3: "કાલ માટે મેં શું નક્કી કર્યું હતું?",
    close: "બંધ કરો",
    detailTranscript: "તમે શું કહ્યું", detailSummary: "ટૂંકમાં",
    detailPeople: "લોકો", detailThemes: "વિષયો",
    detailWin: "આજની જીત", detailIntention: "કાલનો ઇરાદો",
    detailSampleNote: "આ નમૂના નોંધ છે — બદલી કે ભૂંસી શકાતી નથી. ઉપરથી નમૂના કાઢી શકો છો.",
    detailLocalNote: "આ નોંધ ફક્ત આ ડિવાઇસ પર છે (મોકલવાની બાકી છે).",
    translateToEn: "Englishમાં વાંચો", translateToGu: "ગુજરાતીમાં વાંચો",
    translateReadIn: "{lang}માં વાંચો",
    translating: "અનુવાદ કરીએ છીએ…", showOriginal: "મૂળ બતાવો",
    translationLabel: "અનુવાદ",
    editBtn: "બદલો", deleteBtn: "ભૂંસો", deleteArm: "ખરેખર ભૂંસવું છે? ફરી દબાવો",
    editTitleLabel: "શીર્ષક", editTextLabel: "નોંધનું લખાણ",
    editConflict: "આ નોંધ બીજે બદલાઈ છે. તમારો મુસદ્દો ઉપર જ છે. ફરી સાચવતાં પહેલાં સાચવેલી નોંધ સાથે સરખાવો.",
    editLatest: "છેલ્લી સાચવેલી નોંધ",
    editKeepDraft: "મારો મુસદ્દો રાખો",
    editUseSaved: "સાચવેલી નોંધ વાપરો",
    editDiscard: "ન સાચવેલા ફેરફારો કાઢી નાખવા છે?",
    editReload: "મુસદ્દાની નકલ કરો અને ફરી સાચવતાં પહેલાં Aaj રિલોડ કરો. આ આવૃત્તિ સુરક્ષિત રીતે નોંધ બદલી શકતી નથી.",
    editSave: "સાચવો", editCancel: "રહેવા દો",
    editDone: "નોંધ બદલાઈ ગઈ.", deleteDone: "નોંધ ભૂંસાઈ ગઈ.",
    durationSec: "{n} સેકન્ડ બોલ્યા",
    mood_happy: "ખુશ", mood_calm: "શાંત", mood_tired: "થાકેલા",
    mood_stressed: "તણાવમાં", mood_sad: "ઉદાસ", mood_mixed: "મિશ્ર",
    footerLine: "આજ · Saaras સાંભળે · Dictate સ્વચ્છ કરે · Document AI પાનું વાંચે · sarvam-105b + Prism સમજે · Bulbul પત્ર વાંચે · Mayura અનુવાદ કરે",
    i18nNote: "નવી ભાષાઓના UI અનુવાદ મુસદ્દા છે — મૂળ ભાષક ચકાસણી બાકી છે. તમારું બોલેલું જેમ છે એમ જ રહે છે.",
    backendDown: "સર્વર મળતું નથી. નમૂના નોંધો અને આ ડિવાઇસની નોંધો બતાવીએ છીએ — લખેલી નોંધ અહીં સચવાશે.",
    noKey: "લાઇવ અવાજ હજી ચાલુ નથી. નમૂના નોંધો જુઓ, અથવા લખીને નોંધ કરો.",
    retry: "ફરી અજમાવો",
    noMic: "આ બ્રાઉઝરમાં માઇક મળતું નથી. નીચે લખીને નોંધ કરો.",
    micDenied: "માઇકની પરવાનગી મળી નહીં. બ્રાઉઝર સેટિંગમાં માઇક ચાલુ કરો, અથવા લખીને નોંધ કરો.",
    noAudio: "અવાજ સંભળાયો નહીં — થોડું લાંબું બોલીને ફરી અજમાવો.",
    audioFailed: "અવાજ મોકલવામાં તકલીફ થઈ. ફરી અજમાવો, અથવા લખીને નોંધ કરો.",
    genericError: "કંઈક ખોટું થયું. ફરી અજમાવો.",
    diagTitle: "માઇક ચકાસણી", diagBackend: "સર્વર", diagOk: "મળે છે", diagDown: "મળતું નથી",
    diagPermission: "માઇક પરવાનગી", diagMime: "રેકોર્ડિંગ ફોર્મેટ",
    diagBlob: "છેલ્લું રેકોર્ડિંગ", diagStatus: "છેલ્લો જવાબ",
    diagError: "છેલ્લી ભૂલ", diagNone: "કોઈ નહીં", diagNotYet: "હજી નહીં",
    privacyEyebrow: "શરૂ કરતાં પહેલાં", privacyTitle: "તમારો અવાજ ક્યાં જાય છે?",
    privacyBody: "<p>તમે બોલો કે લખો એ <strong>Sarvam</strong> પાસે જાય છે — અવાજ લખાણ માટે (Saaras), સ્વચ્છ નકલ માટે (Dictate), સમજવા અને મૂડ ચકાસવા માટે (sarvam-105b અને Prism), પત્ર વાંચવા માટે (Bulbul) અને અનુવાદ માટે (Mayura). હાથે લખેલા પાનાનો ફોટો વાંચવા Document AI પાસે જાય છે; Aaj છબી સાચવતું નથી, Sarvam Document AIનો ડેટા 8 દિવસ સુધી રાખે છે.</p><p>અવાજ સર્વર પર સચવાતો નથી. મોકલવામાં તકલીફ થાય તો રેકોર્ડિંગ આ બ્રાઉઝરમાં (IndexedDB) લખાણ બને ત્યાં સુધી રહે છે, પછી ભૂંસાઈ જાય છે. નોંધનું લખાણ આ ડિવાઇસ સાથે જોડાયેલું રહે છે — કોઈ એકાઉન્ટ નથી, નામ નથી. Settingsમાં ગમે ત્યારે એક્સપોર્ટ કે ભૂંસી શકો.</p><p>નમૂના નોંધો અલગથી ચિહ્નિત છે; એ તમારી નથી.</p>",
    privacyAccept: "સમજાયું, શરૂ કરીએ", privacyBrowse: "પહેલાં નમૂના જુઓ",
    recoveryTitle: "રિકવરી કોડ", recoveryBody: "આ કોડ સાચવી રાખો. નવા બ્રાઉઝરમાં Settingsમાં નાખશો તો આ ડાયરી પાછી મળશે. કોડ જેની પાસે હોય એ ડાયરી ખોલી શકે — પાસવર્ડ જેવો સાચવો.",
    recoveryCopy: "કોપી કરો", recoveryImportPh: "રિકવરી કોડ નાખો", recoveryRestore: "પાછું લાવો",
    recoveryCopied: "કોડ કોપી થઈ ગયો.", recoveryBad: "આ કોડ બરાબર લાગતો નથી.",
    retryPending: "રેકોર્ડિંગ ફરી મોકલો", pendingKept: "રેકોર્ડિંગ આ ડિવાઇસ પર સાચવ્યું છે — ફરી મોકલી શકો છો.",
    offlineGenerationConfirm: "કેટલીક નોંધો ડાયરીની સ્થિતિ ચકાસી શકાય તે પહેલાં સાચવાઈ હતી. તે 'બધું ભૂંસો' પહેલાંની હોઈ શકે છે. શું આ નોંધોને હાલની ડાયરીમાં પાછી લાવીને મોકલવી છે?",
    interrupted: "રેકોર્ડિંગ અટક્યું — જેટલું બોલ્યા એ સાચવીએ છીએ…",
    savedOnPhone: "ફોન પર સચવાયું", syncing: "મોકલીએ છીએ…", synced: "સચવાઈ ગયું",
    syncFailedTag: "મોકલવામાં ભૂલ",
    syncFailedToast: "કેટલીક ઑફલાઇન નોંધો સર્વર પર સચવાઈ નથી — ખોલીને બદલો કે ફરી મોકલો.",
    syncRetryBtn: "ફરી મોકલો",
    rateLimited: "આજની લાઇવ મર્યાદા પૂરી થઈ. લખેલી નોંધો ચાલશે; અવાજ કાલે ફરી.",
    askRetry: "ફરી પૂછો", letterRetry: "ફરી અજમાવો",
    noEntriesYet: "હજી તમારી નોંધો નથી. આજે રાત્રે એક મિનિટ બોલો, પછી પૂછો.",
    toastClose: "બંધ કરો",
    themeAuto: "થીમ: ઓટો", themeLight: "થીમ: લાઇટ", themeDark: "થીમ: ડાર્ક",
    stepListening: "સાંભળીએ છીએ", stepUnderstanding: "સમજીએ છીએ", stepSaved: "સચવાયું",
    emptyMicAction: "એક મિનિટ બોલો",
    onboard1Title: "કોઈપણ ભાષામાં બોલો", onboard1Body: "રાત્રે એક મિનિટ, જેમ બોલો છો એમ જ.",
    onboard2Title: "તમારા જીવનને પૂછો", onboard2Body: "મમ્મી સાથે છેલ્લે ક્યારે વાત થઈ? તમારી નોંધોમાંથી જવાબ.",
    onboard3Title: "રવિવારનો પત્ર", onboard3Body: "તમારું અઠવાડિયું, પત્રરૂપે અને અવાજમાં.",
    quoteTapHint: "ટેગ દબાવો, મૂળ શબ્દો દેખાશે",
    personBack: "← પાછા", personMentions: "{n} નોંધોમાં", personMentionOne: "1 નોંધમાં",
    personFirst: "પહેલી વાર {date}", personLast: "છેલ્લે {date}",
    personTimeline: "તમારી વાતોમાં {name}", personSampleNote: "આ નમૂના નોંધો છે — તમારી પોતાની નોંધોમાં આ નામ હજી આવ્યું નથી.",
    personOwnNote: "તમારી પોતાની નોંધોમાંથી.", personSampleSection: "નમૂના નોંધોમાં",
    personEmpty: "આ નામ હજી કોઈ નોંધમાં નથી.", personEmptyBody: "જ્યારે તમે બોલવામાં આ નામ લેશો, ત્યારે અહીં એની બધી યાદો ભેગી થશે.",
    personOpen: "નોંધ ખોલો", personView: "{name} જુઓ",
    onThisDayTitle: "આજના દિવસે, પહેલાં", onThisDayYear: "ગયા વર્ષે આજના દિવસે · {date}",
    onThisDayMonth: "એક મહિના પહેલાં આજના દિવસે · {date}", onThisDayWeek: "એક અઠવાડિયા પહેલાં આજના દિવસે · {date}",
    onThisDayFallback: "તમારી યાદો અહીં પાછી આવશે", onThisDayFallbackBody: "થોડા દિવસ બોલો — પછી જૂની નોંધો આજના દિવસે અહીં દેખાશે, જેમ કે એક અઠવાડિયા પહેલાંની વાત.",
    shareBtn: "કાર્ડ શેર કરો", shareTitle: "પત્રનું કાર્ડ બનાવો",
    sharePickLine: "કઈ લીટી શેર કરવી છે?", shareHideNames: "નામ છુપાવો",
    sharePreviewNote: "બરાબર આ જ કાર્ડ શેર થશે — બીજું કંઈ નહીં. કંઈ આપમેળે પોસ્ટ થતું નથી.",
    shareCanvasAria: "પત્ર કાર્ડનું પૂર્વાવલોકન",
    shareDownload: "PNG ડાઉનલોડ કરો", shareShare: "શેર કરો…",
    shareCardKicker: "આજ · અઠવાડિયાનો પત્ર", shareCardFooter: "તમારો દિવસ બોલો, તમારી ભાષામાં",
    shareDone: "કાર્ડ તૈયાર છે.", shareFailed: "કાર્ડ બન્યું નહીં. ફરી અજમાવો.",
    weeklyInsightTitle: "આ અઠવાડિયું, એક લીટીમાં",
    weeklyInsightBody: "આ અઠવાડિયે તમે {n} વાર, {d} દિવસ બોલ્યા.",
    weeklyInsightPerson: "{name} {k} નોંધોમાં આવ્યા.", weeklyInsightLightest: "સૌથી હળવો દિવસ {date} હતો.",
    weeklyInsightSample: "નમૂના નોંધો પરથી ઝલક.",
    letterLangLabel: "પત્રની ભાષા", letterLangAuto: "ઓટો (મારી નોંધો)",
    voiceTitle: "પત્રનો અવાજ", voiceBody: "રવિવારનો પત્ર કોણ વાંચે?",
    voicePreview: "સાંભળો", voiceChosen: "આ અવાજ પસંદ થયો.", voiceFailed: "અવાજ સંભળાયો નહીં. ફરી અજમાવો.",
    reminderTitle: "રાતનો રિમાઇન્ડર", reminderBody: "દિવસ બોલવા માટે હળવો ઇશારો. Aaj ખુલ્લું હોય ત્યારે કામ કરે છે.",
    reminderTimeAria: "રિમાઇન્ડર સમય",
    reminderEnable: "ચાલુ કરો", reminderDisable: "બંધ કરો",
    reminderOn: "{time} વાગ્યે રિમાઇન્ડર ચાલુ છે.", reminderOff: "રિમાઇન્ડર બંધ છે.",
    reminderDenied: "નોટિફિકેશનની પરવાનગી મળી નહીં.", reminderUnsupported: "આ બ્રાઉઝરમાં નોટિફિકેશન નથી.",
    reminderNotifTitle: "આજનો દિવસ બોલો", reminderNotifBody: "એક મિનિટ, તમારી ભાષામાં — આજ સાંભળે છે.",
    installBtn: "Aaj ઇન્સ્ટોલ કરો", installHint: "ફોન પર: બ્રાઉઝર મેનૂમાંથી “Add to Home Screen” પસંદ કરો.",
    exportPdf: "PDF / છાપો", printDiaryTitle: "આજ — તમારી ડાયરી", printLetterTitle: "આજ — અઠવાડિયાનો પત્ર",
  },
  en: {
    docTitle: "Aaj — speak your day, in your language",
    docDesc: "Aaj — speak your day, in your language. A voice diary in any Indian language.",
    skip: "Skip to your diary", brandAria: "Aaj home",
    brandName: "Aaj",
    navAria: "Main", navToday: "Today", navCalendar: "Calendar",
    navInsights: "Insights", navLetter: "Letter",
    sampleBadge: "Sample entries", langAria: "Choose language",
    heroLede: "One minute, any language — just as you talk.",
    greetMorning: "Good morning", greetAfternoon: "Namaste", greetEvening: "Good evening",
    greetNight: "Up late", greetSub: "How was today?",
    streakLabel: "day streak",
    promptLabel: "Today's prompt", promptNext: "Another prompt",
    micAria: "Tap to talk", micTap: "Tap and talk",
    micStop: "Tap to stop", micProcessing: "Listening back, writing it down…",
    micConsent: "Your voice is transcribed, never stored.",
    typedToggle: "Prefer typing?", settingsTitle: "Settings", privacyLink: "Privacy",
    samplePreview: "Preview from sample entries — your own stats start with your first entry.",
    sampleChip: "{n} sample entries", totalChipOne: "1 entry in all",
    calSearchTitleOne: "1 entry for “{q}”", mergeChoose: "Choose a name",
    mergeConfirm: "Merge {from} into {to}? Tap again",
    clearSampleArm: "Really clear samples? Tap again",
    moodLegend: "Each dot is a day — higher is a better mood (tap a dot to open).",
    typedLabel: "Or type it here:",
    typedPlaceholder: "What happened today? Write it like you'd say it…",
    saveEntry: "Save", saving: "Saving…",
    entrySaved: "Saved. Nicely done.",
    typedEmpty: "Write something first, then save.",
    dictateBtn: "Dictate a clean copy (30s)", dictateStop: "Stop",
    dictateHint: "Speak a short note — your exact words are saved, with a cleaned copy beside them.",
    dictateProcessing: "Making your clean copy…",
    dictateNote: "The box above holds your exact words — that is what gets saved. The clean copy sits beside it and never replaces them.",
    dictateDegraded: "The clean-up step did not run this time, so this shows your exact words.",
    dictateCorrections: "Names fixed:",
    cleanCopyLabel: "Clean copy", verbatimLabel: "Exact words",
    photoBtn: "Photograph a handwritten page", photoLangAria: "Page language",
    photoPrivacy: "The photo goes to Sarvam Document AI to read the handwriting. Aaj does not store the image; Sarvam keeps Document AI data for up to 8 days. You check and edit the text before anything is saved.",
    photoReading: "Reading the page…",
    photoPreviewLabel: "What we read — check and edit it",
    photoPartial: "Only part of the page may have been read — check carefully before saving.",
    photoConfirm: "Save this entry", photoDiscard: "Discard",
    photoTooBig: "That photo is larger than 8MB. Retake it closer and straight-on.",
    photoType: "Only JPEG or PNG photos work.",
    sourcePhoto: "From a photo", sourceDictate: "Dictate",
    sampleBarTitle: "These are sample entries",
    clearSample: "Clear samples", sampleCleared: "Samples cleared. This diary is only yours now.",
    todayEntriesTitle: "What you said today",
    todayEmpty: "Nothing today yet. Tap the mic above and start talking.",
    totalChip: "{n} entries in all",
    resurfaceWhen: "{n} days ago · {date}", resurfaceYesterday: "Yesterday · {date}",
    sampleTag: "Sample", localTag: "On this device",
    calendarTitle: "Day by day",
    searchLabel: "Search entries", searchPlaceholder: "Search — a person, a place, a moment…",
    searchBtn: "Search", searchClear: "Clear",
    calPrev: "Previous month", calNext: "Next month", calToday: "Today",
    calAllTitle: "All entries", calShowAll: "All entries",
    calDayTitle: "Entries on {date}", calSearchTitle: "{n} entries for “{q}”",
    calEmptyDay: "No entries on this day.",
    calEmptySearch: "Nothing found for “{q}”. Try another word.",
    calEmptyAll: "No entries yet. Start by talking on the Today page.",
    legendPos: "Good mood", legendMid: "Mixed", legendNeg: "Heavy day", legendSample: "Sample",
    insightsTitle: "Your days at a glance",
    statStreak: "day streak", statTotal: "entries in all", statDays: "days spoken",
    moodTitle: "Mood over time", moodEmpty: "A few entries in, your mood graph will appear here.",
    moodUp: "good", moodDown: "heavy",
    peopleTitle: "People in your stories", themesTitle: "Recurring themes",
    peopleEmpty: "When names show up in your entries, they'll appear here.",
    themesEmpty: "When themes show up in your entries, they'll appear here.",
    languagesTitle: "Which language do you speak in?",
    mergeTitle: "One person, two names?",
    mergeBody: "If “Baa” and “Mummy” are the same person, merge them — every entry will use one name.",
    mergeFrom: "This name", mergeTo: "Merge into", mergeBtn: "Merge",
    mergeDone: "“{from}” is now part of “{to}”.",
    mergeSame: "Pick two different names.",
    exportTitle: "Your diary, in your hands",
    exportBody: "Download every entry. No lock-in.",
    exportMd: "Download Markdown", exportJson: "Download JSON",
    exportDone: "Download started.",
    dangerTitle: "Delete everything?",
    dangerBody: "All your entries will be gone for good. Sample entries are not affected.",
    deleteAll: "Delete all my entries", deleteAllArm: "Really? Tap again to delete",
    deleteAllDone: "All your entries are deleted.",
    deleteAllFailed: "Couldn't finish deleting all entries (server or browser storage failed). Refresh and try again.",
    letterTitle: "A letter from your week",
    letterEmpty: "No letter yet. Write one now — with sample entries it’s a preview; after your own entries, it’s yours.",
    letterGen: "Write my letter", letterWriting: "Writing your letter…",
    letterPlay: "▶ Listen", letterPause: "⏸ Pause", letterRegen: "Write again",
    letterSeekAria: "Playback progress",
    letterMeta: "From {n} entries · this week",
    letterNotEnough: "Not quite enough entries this week yet (at least 2). Talk for a day or two and the letter will feel more like you.",
    letterMakeNow: "Make the letter now anyway",
    letterNoAudio: "No audio this time — you can still read the letter.",
    letterLocal: "Server unreachable, so this letter was made here from your entries.",
    askTitle: "“When did I say…?”",
    askLabel: "Your question",
    askPlaceholder: "e.g. What was the best part of this week?",
    askBtn: "Ask", askThinking: "Searching your entries…",
    askMic: "Ask by voice", askEmpty: "Write or speak a question first.",
    askNoMatch: "No matching passage found. Try different words or dates.",
    askFrom: "From these entries:", askLocal: "Server unreachable — this answer was searched from your entries here.",
    askEx1: "What was the best part of this week?",
    askEx2: "When did I last feel tired?",
    askEx3: "What did I decide for tomorrow?",
    close: "Close",
    detailTranscript: "What you said", detailSummary: "In short",
    detailPeople: "People", detailThemes: "Themes",
    detailWin: "Today's win", detailIntention: "Tomorrow's intention",
    detailSampleNote: "This is a sample entry — it can't be edited or deleted. You can clear samples above.",
    detailLocalNote: "This entry lives only on this device (pending sync to server).",
    translateToEn: "Read in English", translateToGu: "Read in Gujarati",
    translateReadIn: "Read in {lang}",
    translating: "Translating…", showOriginal: "Show original",
    translationLabel: "Translation",
    editBtn: "Edit", deleteBtn: "Delete", deleteArm: "Really delete? Tap again",
    editTitleLabel: "Title", editTextLabel: "Entry text",
    editConflict: "This entry changed elsewhere. Your draft is still above. Compare with the saved version before saving again.",
    editLatest: "Latest saved version",
    editKeepDraft: "Keep my draft",
    editUseSaved: "Use saved version",
    editDiscard: "Discard your unsaved changes?",
    editReload: "Copy your draft, then reload Aaj before saving. This version cannot safely edit the entry.",
    editSave: "Save", editCancel: "Cancel",
    editDone: "Entry updated.", deleteDone: "Entry deleted.",
    durationSec: "spoke for {n} seconds",
    mood_happy: "Happy", mood_calm: "Calm", mood_tired: "Tired",
    mood_stressed: "Stressed", mood_sad: "Sad", mood_mixed: "Mixed",
    footerLine: "Aaj · Saaras listens · Dictate cleans · Document AI reads pages · sarvam-105b + Prism understand · Bulbul reads · Mayura translates",
    i18nNote: "UI translations in newer languages are drafts pending native-speaker review. Your transcript stays verbatim.",
    backendDown: "Server unreachable. Showing sample entries and this device's entries — typed entries will be saved here.",
    noKey: "Live voice isn't switched on yet. Browse the samples, or type an entry.",
    retry: "Retry",
    noMic: "No microphone in this browser. Type your entry below instead.",
    micDenied: "Microphone permission was denied. Allow the mic in browser settings, or type your entry.",
    noAudio: "We didn't hear anything — talk a little longer and try again.",
    audioFailed: "Sending your voice hit a problem. Try again, or type your entry.",
    genericError: "Something went wrong. Please try again.",
    diagTitle: "Mic check", diagBackend: "Server", diagOk: "reachable", diagDown: "unreachable",
    diagPermission: "Mic permission", diagMime: "Recording format",
    diagBlob: "Last recording", diagStatus: "Last response",
    diagError: "Last error", diagNone: "none", diagNotYet: "not yet",
    privacyEyebrow: "Before you start", privacyTitle: "Where does your voice go?",
    privacyBody: "<p>What you speak or type goes to <strong>Sarvam</strong> — voice to text (Saaras), clean copies (Dictate), understanding and a mood second opinion (sarvam-105b and Prism), reading your letter aloud (Bulbul) and translation (Mayura). A photo of a handwritten page goes to Document AI to be read; Aaj does not store the image, and Sarvam keeps Document AI data for up to 8 days.</p><p>Your voice itself is not stored on the server. If sending fails, the recording is kept in this browser (IndexedDB) only until it is transcribed successfully, then deleted. Entry text is saved on the server under this device’s anonymous ID — no account, no name. Delete or export it anytime in Settings.</p><p>Sample entries are clearly marked; they are not yours.</p>",
    privacyAccept: "Got it, let's start", privacyBrowse: "Look at samples first",
    recoveryTitle: "Recovery code", recoveryBody: "Save this code somewhere safe. Paste it in Settings on a new browser to restore this diary. Anyone with the code can open the diary — treat it like a password.",
    recoveryCopy: "Copy", recoveryImportPh: "Paste a recovery code", recoveryRestore: "Restore",
    recoveryCopied: "Code copied.", recoveryBad: "That code doesn't look right.",
    retryPending: "Retry sending recording", pendingKept: "Your recording is kept on this device — you can retry sending it.",
    offlineGenerationConfirm: "Some entries were saved before this device could verify the diary. They may be from before a Delete All action. Restore and sync these entries to the current diary?",
    interrupted: "Recording interrupted — saving what you said…",
    savedOnPhone: "Saved on phone", syncing: "Syncing…", synced: "Synced",
    syncFailedTag: "Sync failed",
    syncFailedToast: "Some offline entries couldn't sync to the server — open to edit or retry.",
    syncRetryBtn: "Retry sync",
    rateLimited: "Today's live limit is reached. Typed entries still work; voice resumes tomorrow.",
    askRetry: "Ask again", letterRetry: "Try again",
    noEntriesYet: "No entries of your own yet. Speak for a minute tonight, then ask.",
    toastClose: "Close",
    themeAuto: "Theme: auto", themeLight: "Theme: light", themeDark: "Theme: dark",
    stepListening: "Listening", stepUnderstanding: "Understanding", stepSaved: "Saved",
    emptyMicAction: "Speak for a minute",
    onboard1Title: "Speak any language", onboard1Body: "One minute at night, just as you talk.",
    onboard2Title: "Ask your life", onboard2Body: "When did I last talk to Mummy? Answered from your entries.",
    onboard3Title: "Sunday letter", onboard3Body: "Your week, written back and read aloud.",
    quoteTapHint: "Tap a tag to see your exact words",
    personBack: "← Back", personMentions: "in {n} entries", personMentionOne: "in 1 entry",
    personFirst: "first on {date}", personLast: "last on {date}",
    personTimeline: "{name} in your stories", personSampleNote: "These are sample entries — this name hasn't appeared in your own entries yet.",
    personOwnNote: "From your own entries.", personSampleSection: "In sample entries",
    personEmpty: "This name isn't in any entry yet.", personEmptyBody: "When you mention this name while speaking, every memory of them will gather here.",
    personOpen: "Open entry", personView: "View {name}",
    onThisDayTitle: "On this day, before", onThisDayYear: "On this day last year · {date}",
    onThisDayMonth: "On this day a month ago · {date}", onThisDayWeek: "On this day a week ago · {date}",
    onThisDayFallback: "Your memories will come back here", onThisDayFallbackBody: "Speak for a few days — then older entries will resurface here on the day, like a week ago today.",
    shareBtn: "Share a card", shareTitle: "Make a letter card",
    sharePickLine: "Which line do you want to share?", shareHideNames: "Hide names",
    sharePreviewNote: "Exactly this card is shared — nothing else. Nothing is posted automatically.",
    shareCanvasAria: "Letter card preview",
    shareDownload: "Download PNG", shareShare: "Share…",
    shareCardKicker: "AAJ · WEEKLY LETTER", shareCardFooter: "Speak your day, in your language",
    shareDone: "Your card is ready.", shareFailed: "The card couldn't be made. Try again.",
    weeklyInsightTitle: "This week, in one line",
    weeklyInsightBody: "This week you spoke {n} times across {d} days.",
    weeklyInsightPerson: "{name} appeared in {k} entries.", weeklyInsightLightest: "Your lightest day was {date}.",
    weeklyInsightSample: "Preview from sample entries.",
    letterLangLabel: "Letter language", letterLangAuto: "Auto (my entries)",
    voiceTitle: "Letter voice", voiceBody: "Who reads your Sunday letter aloud?",
    voicePreview: "Preview", voiceChosen: "Voice saved.", voiceFailed: "Couldn't play that voice. Try again.",
    reminderTitle: "Nightly reminder", reminderBody: "A gentle nudge to speak your day. Works while Aaj is open or installed.",
    reminderTimeAria: "Reminder time",
    reminderEnable: "Turn on", reminderDisable: "Turn off",
    reminderOn: "Reminder on for {time}.", reminderOff: "Reminder is off.",
    reminderDenied: "Notification permission was not granted.", reminderUnsupported: "Notifications aren't available in this browser.",
    reminderNotifTitle: "Speak your day", reminderNotifBody: "One minute, in your language — Aaj is listening.",
    installBtn: "Install Aaj", installHint: "On your phone: choose “Add to Home Screen” from the browser menu.",
    exportPdf: "PDF / Print", printDiaryTitle: "Aaj — your diary", printLetterTitle: "Aaj — weekly letter",
  },
  mr: {
    askBtn: "विचारा", askEmpty: "आधी प्रश्न लिहा किंवा बोला.", askEx1: "या आठवड्यातली सर्वांत चांगली गोष्ट कोणती होती?",
    askEx2: "शेवटचं कधी थकवा जाणवला?", askEx3: "उद्यासाठी मी काय ठरवलं होतं?", askFrom: "या नोंदींमधून:",
    askLabel: "तुमचा प्रश्न", askLocal: "सर्व्हर मिळत नाही — हे उत्तर तुमच्या नोंदींमध्ये शोधून दिलं आहे.", askMic: "बोलून विचारा",
    askNoMatch: "जुळणारा उतारा सापडला नाही. वेगळे शब्द किंवा तारीख वापरून पाहा.", askPlaceholder: "उदा. या आठवड्यातली सर्वांत चांगली गोष्ट कोणती?", askRetry: "पुन्हा विचारा",
    askThinking: "नोंदी शोधतोय…", askTitle: "“मी कधी म्हणालो होतो…?”", audioFailed: "आवाज पाठवण्यात अडचण आली. पुन्हा प्रयत्न करा, किंवा लिहून नोंद करा.",
    backendDown: "सर्व्हर मिळत नाही. नमुना आणि या डिव्हाइसच्या नोंदी दाखवतोय — लिहिलेल्या नोंदी इथे जतन होतील.", brandAria: "आज — मुख्य पान", brandName: "आज",
    calAllTitle: "सर्व नोंदी", calDayTitle: "{date} च्या नोंदी", calEmptyAll: "अजून नोंदी नाहीत. आजच्या पानावर बोलून सुरुवात करा.",
    calEmptyDay: "या दिवशी नोंद नाही.", calEmptySearch: "“{q}” साठी काही मिळालं नाही. दुसरा शब्द वापरून पहा.", calNext: "पुढचा महिना",
    calPrev: "मागचा महिना", calSearchTitle: "“{q}” साठी {n} नोंदी", calSearchTitleOne: "“{q}” साठी 1 नोंद",
    calShowAll: "सर्व नोंदी", calToday: "आज", calendarTitle: "दिवसागणिक",
    clearSample: "नमुने काढा", clearSampleArm: "खरंच नमुने काढायचे? पुन्हा दाबा", close: "बंद करा",
    dangerBody: "तुमच्या सर्व नोंदी कायमच्या जातील. नमुना नोंदींना धक्का नाही.", dangerTitle: "सर्व काही पुसायचं?", deleteAll: "माझ्या सर्व नोंदी पुसा",
    deleteAllArm: "खरंच? पुसण्यासाठी पुन्हा दाबा", deleteAllDone: "तुमच्या सर्व नोंदी पुसल्या.", deleteAllFailed: "सर्व नोंदी पुसता आल्या नाहीत. पुन्हा प्रयत्न करा.",
    deleteArm: "खरंच पुसायचं? पुन्हा दाबा", deleteBtn: "पुसा", deleteDone: "नोंद पुसली.",
    detailIntention: "उद्याचा हेतू", detailLocalNote: "ही नोंद फक्त या डिव्हाइसवर आहे (सर्व्हरवर पाठवायची बाकी आहे).", detailPeople: "माणसं",
    detailSampleNote: "ही नमुना नोंद आहे — बदलता किंवा पुसता येत नाही. वरून नमुने काढू शकता.", detailSummary: "थोडक्यात", detailThemes: "विषय",
    detailTranscript: "तुम्ही काय म्हणालात", detailWin: "आजचा विजय", diagBackend: "सर्व्हर",
    diagBlob: "शेवटचं रेकॉर्डिंग", diagDown: "मिळत नाही", diagError: "शेवटची चूक",
    diagMime: "रेकॉर्डिंग फॉरमॅट", diagNone: "काही नाही", diagNotYet: "अजून नाही",
    diagOk: "मिळतोय", diagPermission: "माइक परवानगी", diagStatus: "शेवटचं उत्तर",
    diagTitle: "माइक तपासणी", docDesc: "आज — तुमचा दिवस बोला, तुमच्या भाषेत. कोणत्याही भारतीय भाषेत आवाजाची डायरी.", docTitle: "आज — तुमचा दिवस बोला, तुमच्या भाषेत",
    durationSec: "{n} सेकंद बोललात", editBtn: "बदला", editCancel: "रद्द करा",
    editDone: "नोंद बदलली.", editSave: "जतन करा", editTextLabel: "नोंदीचा मजकूर",
    editTitleLabel: "शीर्षक", emptyMicAction: "एक मिनिट बोला", entrySaved: "नोंद जतन झाली. छान!",
    editConflict: "ही नोंद दुसरीकडे बदलली आहे. तुमचा मसुदा वर आहे. पुन्हा जतन करण्यापूर्वी जतन केलेल्या नोंदीशी तुलना करा.",
    editLatest: "नवीनतम जतन केलेली नोंद",
    editKeepDraft: "माझा मसुदा ठेवा",
    editUseSaved: "जतन केलेली नोंद वापरा",
    editDiscard: "जतन न केलेले बदल सोडायचे?",
    editReload: "मसुदा कॉपी करा आणि जतन करण्यापूर्वी Aaj पुन्हा लोड करा. या आवृत्तीत सुरक्षित बदल करता येत नाही.",
    exportBody: "सर्व नोंदी डाउनलोड करा. काही लॉक-इन नाही.", exportDone: "डाउनलोड सुरू झालं.", exportJson: "JSON डाउनलोड",
    exportMd: "Markdown डाउनलोड", exportPdf: "PDF / छापा", exportTitle: "तुमची डायरी, तुमच्या हातात",
    footerLine: "आज · Saaras ऐकतो · Dictate स्वच्छ करतो · Document AI पान वाचतो · sarvam-105b + Prism समजतात · Bulbul वाचतो · Mayura भाषांतर करतो", genericError: "काहीतरी चुकलं. पुन्हा प्रयत्न करा.", greetAfternoon: "नमस्कार",
    greetEvening: "शुभ संध्याकाळ", greetMorning: "सुप्रभात", greetNight: "उशीर झाला",
    greetSub: "आजचा दिवस कसा गेला?", heroLede: "एक मिनिट, कोणतीही भाषा — जसं बोलता तसं.", i18nNote: "इंटरफेसचं भाषांतर मसुदा आहे — मूळ भाषिक तपासणी बाकी आहे. तुमचं बोलणं जसं आहे तसंच राहतं.",
    insightsTitle: "तुमच्या दिवसांची झलक", installBtn: "आज इन्स्टॉल करा", installHint: "फोनवर: ब्राउझर मेनूमधून “Add to Home Screen” निवडा.",
    interrupted: "रेकॉर्डिंग थांबलं — बोललेलं जतन करतोय…", langAria: "भाषा निवडा", languagesTitle: "तुम्ही कोणत्या भाषेत बोलता?",
    legendMid: "मिश्र", legendNeg: "जड दिवस", legendPos: "चांगला मूड",
    legendSample: "नमुना", letterEmpty: "अजून पत्र नाही. आताच लिहा — नमुन्यांसह ही झलक असेल; तुमच्या नोंदीनंतर ते तुमचं असेल.", letterGen: "माझं पत्र लिहा",
    letterLangAuto: "ऑटो (माझ्या नोंदी)", letterLangLabel: "पत्राची भाषा", letterLocal: "सर्व्हर मिळत नाही, म्हणून हे पत्र तुमच्या नोंदींवरून इथेच बनवलं आहे.",
    letterMakeNow: "तरीही आत्ताच पत्र बनवा", letterMeta: "{n} नोंदींवरून · हा आठवडा", letterNoAudio: "या वेळी आवाज बनला नाही — पत्र वाचू शकता.",
    letterNotEnough: "या आठवड्यात अजून पुरेशा नोंदी नाहीत (किमान 2). एक-दोन दिवस बोला, पत्र अधिक तुमचं वाटेल.", letterPause: "⏸ थांबवा", letterPlay: "▶ ऐका",
    letterRegen: "पुन्हा लिहा", letterRetry: "पुन्हा प्रयत्न करा", letterSeekAria: "आवाजाची प्रगती",
    letterTitle: "तुमच्या आठवड्याचं पत्र", letterWriting: "पत्र लिहितोय…", localTag: "या डिव्हाइसवर",
    mergeBody: "“आई” आणि “मम्मी” एकच असतील तर एकत्र करा — सर्व नोंदींमध्ये एकच नाव राहील.", mergeBtn: "एकत्र करा", mergeChoose: "नाव निवडा",
    mergeConfirm: "{from} हे {to} मध्ये मिसळायचं? पुन्हा दाबा", mergeDone: "“{from}” आता “{to}” मध्ये मिसळलं.", mergeFrom: "हे नाव",
    mergeSame: "दोन वेगळी नावं निवडा.", mergeTitle: "एकच व्यक्ती, दोन नावं?", mergeTo: "यामध्ये मिसळा",
    micAria: "बोलण्यासाठी दाबा", micConsent: "तुमचा आवाज लिहिला जातो, साठवला जात नाही.", micDenied: "माइकची परवानगी मिळाली नाही. ब्राउझर सेटिंग्जमध्ये माइक चालू करा, किंवा लिहून नोंद करा.",
    micProcessing: "ऐकून लिहितोय…", micStop: "थांबवण्यासाठी दाबा", micTap: "दाबा आणि बोला",
    moodDown: "जड", moodEmpty: "काही नोंदीनंतर इथे मूडचा आलेख दिसेल.", moodLegend: "प्रत्येक ठिपका एक दिवस — वर म्हणजे चांगला मूड.",
    moodTitle: "मूडचा आलेख", moodUp: "चांगलं", mood_calm: "शांत",
    mood_happy: "आनंदी", mood_mixed: "मिश्र", mood_sad: "उदास",
    mood_stressed: "तणावात", mood_tired: "थकलेलं", navAria: "मुख्य",
    navCalendar: "कॅलेंडर", navInsights: "झलक", navLetter: "पत्र",
    navToday: "आज", noAudio: "आवाज ऐकू आला नाही — थोडं जास्त वेळ बोलून पुन्हा प्रयत्न करा.", noEntriesYet: "तुमच्या स्वतःच्या नोंदी अजून नाहीत. आज रात्री एक मिनिट बोला, मग विचारा.",
    noKey: "लाइव्ह आवाज अजून सुरू नाही. नमुने पहा, किंवा लिहून नोंद करा.", noMic: "या ब्राउझरमध्ये माइक नाही. खाली लिहून नोंद करा.", offlineGenerationConfirm: "काही नोंदी डायरीची स्थिती तपासता येण्यापूर्वी जतन झाल्या होत्या. त्या 'सर्व पुसा' च्या आधीच्या असू शकतात. त्या सध्याच्या डायरीत परत आणून पाठवायच्या?",
    onThisDayFallback: "तुमच्या आठवणी इथे परत येतील", onThisDayFallbackBody: "काही दिवस बोला — मग जुन्या नोंदी आजच्या दिवशी इथे दिसतील, जसं आठवड्यापूर्वीचं बोलणं.", onThisDayMonth: "महिन्यापूर्वी आजच्या दिवशी · {date}",
    onThisDayTitle: "आजच्या दिवशी, आधी", onThisDayWeek: "आठवड्यापूर्वी आजच्या दिवशी · {date}", onThisDayYear: "गेल्या वर्षी आजच्या दिवशी · {date}",
    onboard1Body: "रात्री एक मिनिट, जसं बोलता तसं.", onboard1Title: "कोणत्याही भाषेत बोला", onboard2Body: "आईशी शेवटचं कधी बोललो? तुमच्या नोंदींमधून उत्तर.",
    onboard2Title: "तुमच्या आयुष्याला विचारा", onboard3Body: "तुमचा आठवडा, पत्ररूपात आणि आवाजात.", onboard3Title: "रविवारचं पत्र",
    pendingKept: "रेकॉर्डिंग या डिव्हाइसवर जपलं आहे — पुन्हा पाठवू शकता.", peopleEmpty: "नोंदींमध्ये नावं आली की ती इथे दिसतील.", peopleTitle: "तुमच्या गोष्टींमधली माणसं",
    personBack: "← मागे", personEmpty: "हे नाव अजून कोणत्याही नोंदीत नाही.", personEmptyBody: "बोलताना हे नाव घेतलं की इथे त्याच्या सर्व आठवणी एकत्र होतील.",
    personFirst: "पहिल्यांदा {date}", personLast: "शेवटचं {date}", personMentionOne: "1 नोंदीमध्ये",
    personMentions: "{n} नोंदींमध्ये", personOpen: "नोंद उघडा", personOwnNote: "तुमच्या स्वतःच्या नोंदींमधून.",
    personSampleNote: "या नमुना नोंदी आहेत — तुमच्या स्वतःच्या नोंदींमध्ये हे नाव अजून आलं नाही.", personSampleSection: "नमुना नोंदींमध्ये", personTimeline: "तुमच्या गोष्टींमध्ये {name}",
    personView: "{name} पहा", printDiaryTitle: "आज — तुमची डायरी", printLetterTitle: "आज — आठवड्याचं पत्र",
    privacyAccept: "समजलं, सुरू करूया", privacyBody: "<p>तुम्ही बोलता किंवा लिहिता ते <strong>Sarvam</strong> कडे जातं — आवाजाचं लिहिणं (Saaras), समज (sarvam-105b), पत्र वाचणं (Bulbul) आणि भाषांतर (Mayura) यासाठी. स्वच्छ प्रतीसाठी Dictate आणि मूडच्या दुसऱ्या मतासाठी Prism वापरले जातात. हस्तलिखित पानाचा फोटो वाचण्यासाठी Document AI कडे जातो; Aaj प्रतिमा साठवत नाही, Sarvam Document AI चा डेटा 8 दिवसांपर्यंत ठेवतो.</p><p>आवाज सर्व्हरवर साठवला जात नाही. पाठवणं अयशस्वी झालं तर रेकॉर्डिंग या ब्राउझरमध्ये (IndexedDB) लिहिलं जाईपर्यंत राहतं, मग पुसलं जातं. नोंदीचा मजकूर या डिव्हाइसच्या अनामिक आयडीखाली सर्व्हरवर राहतो — खातं नाही, नाव नाही. सेटिंग्जमध्ये कधीही निर्यात किंवा पुसा.</p><p>नमुना नोंदी स्पष्टपणे चिन्हांकित आहेत; त्या तुमच्या नाहीत.</p>", privacyBrowse: "आधी नमुने पहा",
    privacyEyebrow: "सुरू करण्यापूर्वी", privacyLink: "गोपनीयता", privacyTitle: "तुमचा आवाज कुठे जातो?",
    promptLabel: "आजचा प्रश्न", promptNext: "दुसरा प्रश्न", quoteTapHint: "टॅग दाबा, तुमचे मूळ शब्द दिसतील",
    rateLimited: "आजची लाइव्ह मर्यादा संपली. लिहिलेल्या नोंदी चालतील; आवाज उद्या पुन्हा.", recoveryBad: "हा कोड बरोबर वाटत नाही.", recoveryBody: "हा कोड सुरक्षित ठेवा. नवीन ब्राउझरमध्ये सेटिंग्जमध्ये टाकल्यास ही डायरी परत मिळेल. कोड ज्याच्याकडे असेल तो डायरी उघडू शकतो — पासवर्डसारखा जपा.",
    recoveryCopied: "कोड कॉपी झाला.", recoveryCopy: "कॉपी करा", recoveryImportPh: "रिकव्हरी कोड टाका",
    recoveryRestore: "परत आणा", recoveryTitle: "रिकव्हरी कोड", reminderBody: "दिवस बोलण्यासाठी हलका इशारा. आज उघडं किंवा इन्स्टॉल असताना काम करतो.",
    reminderDenied: "नोटिफिकेशनची परवानगी मिळाली नाही.", reminderDisable: "बंद करा", reminderEnable: "चालू करा",
    reminderNotifBody: "एक मिनिट, तुमच्या भाषेत — आज ऐकतोय.", reminderNotifTitle: "तुमचा दिवस बोला", reminderOff: "रिमाइंडर बंद आहे.",
    reminderOn: "{time} वाजता रिमाइंडर चालू आहे.", reminderTimeAria: "रिमाइंडरची वेळ", reminderTitle: "रात्रीचा रिमाइंडर",
    reminderUnsupported: "या ब्राउझरमध्ये नोटिफिकेशन नाहीत.", resurfaceWhen: "{n} दिवसांपूर्वी · {date}", resurfaceYesterday: "काल · {date}",
    retry: "पुन्हा प्रयत्न करा", retryPending: "रेकॉर्डिंग पुन्हा पाठवा", sampleBadge: "नमुना नोंदी",
    sampleBarTitle: "या नमुना नोंदी आहेत", sampleChip: "{n} नमुना नोंदी", sampleCleared: "नमुने काढले. आता ही डायरी फक्त तुमची आहे.",
    samplePreview: "नमुना नोंदींची झलक — तुमचे आकडे पहिल्या नोंदीपासून सुरू होतील.", sampleTag: "नमुना", saveEntry: "जतन करा",
    savedOnPhone: "फोनवर जतन", saving: "जतन होतंय…", searchBtn: "शोधा",
    searchClear: "साफ करा", searchLabel: "नोंदी शोधा", searchPlaceholder: "शोधा — व्यक्ती, जागा, क्षण…",
    settingsTitle: "सेटिंग्ज", shareBtn: "कार्ड शेअर करा", shareCanvasAria: "पत्र कार्डची झलक",
    shareCardFooter: "तुमचा दिवस बोला, तुमच्या भाषेत", shareCardKicker: "आज · आठवड्याचं पत्र", shareDone: "कार्ड तयार आहे.",
    shareDownload: "PNG डाउनलोड करा", shareFailed: "कार्ड बनलं नाही. पुन्हा प्रयत्न करा.", shareHideNames: "नावं लपवा",
    sharePickLine: "कोणती ओळ शेअर करायची?", sharePreviewNote: "नेमकं हेच कार्ड शेअर होईल — दुसरं काही नाही. काहीही आपोआप पोस्ट होत नाही.", shareShare: "शेअर करा…",
    shareTitle: "पत्राचं कार्ड बनवा", showOriginal: "मूळ दाखवा", skip: "डायरीकडे जा",
    statDays: "बोललेले दिवस", statStreak: "दिवसांची सलगता", statTotal: "एकूण नोंदी",
    stepListening: "ऐकतोय", stepSaved: "जतन झालं", stepUnderstanding: "समजतोय",
    streakLabel: "दिवसांची सलगता", syncFailedTag: "पाठवणं अयशस्वी", syncFailedToast: "काही ऑफलाइन नोंदी सर्व्हरवर जतन झाल्या नाहीत — उघडून बदला किंवा पुन्हा पाठवा.",
    syncRetryBtn: "पुन्हा पाठवा", synced: "जतन झालं", syncing: "पाठवतोय…",
    themeAuto: "थीम: ऑटो", themeDark: "थीम: डार्क", themeLight: "थीम: लाइट",
    themesEmpty: "नोंदींमध्ये विषय आले की ते इथे दिसतील.", themesTitle: "वारंवारचे विषय", toastClose: "बंद करा",
    todayEmpty: "आज अजून काही नाही. वर माइक दाबा आणि बोलायला सुरुवात करा.", todayEntriesTitle: "आज तुम्ही काय बोललात?", totalChip: "एकूण {n} नोंदी",
    totalChipOne: "एकूण 1 नोंद", translateReadIn: "{lang} मध्ये वाचा", translateToEn: "English मध्ये वाचा",
    translateToGu: "गुजरातीमध्ये वाचा", translating: "भाषांतर होतंय…", translationLabel: "भाषांतर",
    typedEmpty: "आधी काहीतरी लिहा, मग जतन करा.", typedLabel: "किंवा इथे लिहा:", typedPlaceholder: "आज काय झालं? जसं बोलता तसं लिहा…",
    dictateBtn: "स्वच्छ प्रत बोला (30 सेकंद)", dictateStop: "थांबवा",
    dictateHint: "छोटी नोंद बोला — तुमचे नेमके शब्द जतन होतील, स्वच्छ प्रत त्याशेजारी राहील.", dictateProcessing: "स्वच्छ प्रत बनवतोय…",
    dictateNote: "वरच्या खाण्यात तुमचे नेमके शब्द आहेत — तेच जतन होतील. स्वच्छ प्रत शेजारी राहील, मूळ शब्द बदलणार नाहीत.", dictateDegraded: "यावेळी स्वच्छ प्रत बनली नाही, म्हणून मूळ शब्दच दाखवले आहेत.",
    dictateCorrections: "नावे दुरुस्त केली:", cleanCopyLabel: "स्वच्छ प्रत",
    verbatimLabel: "नेमके शब्द", photoBtn: "हस्तलिखित पानाचा फोटो काढा",
    photoLangAria: "पानाची भाषा", photoPrivacy: "फोटो हस्तलेखन वाचण्यासाठी Sarvam Document AI कडे जातो. Aaj प्रतिमा साठवत नाही; Sarvam Document AI चा डेटा 8 दिवसांपर्यंत ठेवतो. काही जतन होण्यापूर्वी तुम्ही मजकूर तपासून बदलू शकता.",
    photoReading: "पान वाचतोय…", photoPreviewLabel: "आम्ही जे वाचलं — तपासून बदला",
    photoPartial: "पानाचा काही भागच वाचला गेला असू शकतो — जतन करण्यापूर्वी काळजीपूर्वक तपासा.", photoConfirm: "ही नोंद जतन करा",
    photoDiscard: "राहू द्या", photoTooBig: "फोटो 8MB पेक्षा मोठा आहे. जवळून, सरळ फोटो पुन्हा काढा.",
    photoType: "फक्त JPEG किंवा PNG फोटो चालेल.", sourcePhoto: "फोटोमधून",
    sourceDictate: "Dictate",
    typedToggle: "लिहायचं आहे?", voiceBody: "रविवारचं पत्र कोण वाचेल?", voiceChosen: "आवाज जतन झाला.",
    voiceFailed: "आवाज ऐकू आला नाही. पुन्हा प्रयत्न करा.", voicePreview: "ऐका", voiceTitle: "पत्राचा आवाज",
    weeklyInsightBody: "या आठवड्यात तुम्ही {d} दिवसांत {n} वेळा बोललात.", weeklyInsightLightest: "सर्वांत हलका दिवस {date} होता.", weeklyInsightPerson: "{name} {k} नोंदींमध्ये आले.",
    weeklyInsightSample: "नमुना नोंदींवरून झलक.", weeklyInsightTitle: "हा आठवडा, एका ओळीत",
  },
  bn: {
    askBtn: "জিজ্ঞেস করুন", askEmpty: "আগে প্রশ্ন লিখুন বা বলুন।", askEx1: "এই সপ্তাহের সবচেয়ে ভালো ব্যাপার কী ছিল?",
    askEx2: "শেষ কবে ক্লান্ত লেগেছিল?", askEx3: "আগামীকালের জন্য কী ঠিক করেছিলাম?", askFrom: "এই লেখাগুলো থেকে:",
    askLabel: "আপনার প্রশ্ন", askLocal: "সার্ভার পাওয়া যাচ্ছে না — এই উত্তর আপনার লেখা খুঁজে দেওয়া হয়েছে।", askMic: "বলে জিজ্ঞেস করুন",
    askNoMatch: "মিলে যাওয়া কোনো অংশ পাওয়া যায়নি। অন্য শব্দ বা তারিখ চেষ্টা করুন।", askPlaceholder: "যেমন এই সপ্তাহের সবচেয়ে ভালো ব্যাপার কী ছিল?", askRetry: "আবার জিজ্ঞেস করুন",
    askThinking: "লেখা খুঁজছি…", askTitle: "“আমি কবে বলেছিলাম…?”", audioFailed: "কণ্ঠ পাঠাতে সমস্যা হলো। আবার চেষ্টা করুন, অথবা লিখে লেখা করুন।",
    backendDown: "সার্ভার পাওয়া যাচ্ছে না। নমুনা ও এই ডিভাইসের লেখা দেখাচ্ছি — লেখা এখানে রাখা হবে।", brandAria: "আজ — মূল পাতা", brandName: "আজ",
    calAllTitle: "সব লেখা", calDayTitle: "{date}-এর লেখা", calEmptyAll: "এখনও লেখা নেই। আজকের পাতায় বলে শুরু করুন।",
    calEmptyDay: "এই দিনে কোনো লেখা নেই।", calEmptySearch: "“{q}”-এর জন্য কিছু পাওয়া যায়নি। অন্য শব্দ চেষ্টা করুন।", calNext: "পরের মাস",
    calPrev: "আগের মাস", calSearchTitle: "“{q}”-এর জন্য {n}টি লেখা", calSearchTitleOne: "“{q}”-এর জন্য 1টি লেখা",
    calShowAll: "সব লেখা", calToday: "আজ", calendarTitle: "দিনে দিনে",
    clearSample: "নমুনা মুছুন", clearSampleArm: "সত্যিই নমুনা মুছবেন? আবার চাপ দিন", close: "বন্ধ করুন",
    dangerBody: "আপনার সব লেখা চিরতরে যাবে। নমুনা লেখার কিছু হবে না।", dangerTitle: "সব মুছে ফেলবেন?", deleteAll: "আমার সব লেখা মুছুন",
    deleteAllArm: "সত্যিই? মুছতে আবার চাপ দিন", deleteAllDone: "আপনার সব লেখা মোছা হলো।", deleteAllFailed: "সব লেখা মোছা যায়নি। আবার চেষ্টা করুন।",
    deleteArm: "সত্যিই মুছবেন? আবার চাপ দিন", deleteBtn: "মুছুন", deleteDone: "লেখা মোছা হলো।",
    detailIntention: "আগামীকালের ইচ্ছা", detailLocalNote: "এই লেখা শুধু এই ডিভাইসে আছে (সার্ভারে পাঠানো বাকি)।", detailPeople: "মানুষ",
    detailSampleNote: "এটি নমুনা লেখা — বদলানো বা মোছা যায় না। উপরে থেকে নমুনা মুছতে পারেন।", detailSummary: "সংক্ষেপে", detailThemes: "বিষয়",
    detailTranscript: "আপনি যা বললেন", detailWin: "আজকের জয়", diagBackend: "সার্ভার",
    diagBlob: "শেষ রেকর্ডিং", diagDown: "পাওয়া যাচ্ছে না", diagError: "শেষ ভুল",
    diagMime: "রেকর্ডিং ফরম্যাট", diagNone: "কিছু নেই", diagNotYet: "এখনও নয়",
    diagOk: "পাওয়া যাচ্ছে", diagPermission: "মাইকের অনুমতি", diagStatus: "শেষ উত্তর",
    diagTitle: "মাইক যাচাই", docDesc: "আজ — আপনার দিন বলুন, আপনার ভাষায়। যেকোনো ভারতীয় ভাষায় কণ্ঠের ডায়েরি।", docTitle: "আজ — আপনার দিন বলুন, আপনার ভাষায়",
    durationSec: "{n} সেকেন্ড বলেছেন", editBtn: "বদলান", editCancel: "বাতিল করুন",
    editDone: "লেখা বদলানো হলো।", editSave: "রাখুন", editTextLabel: "লেখার পাঠ্য",
    editTitleLabel: "শিরোনাম", emptyMicAction: "এক মিনিট বলুন", entrySaved: "লেখা রাখা হলো। বেশ!",
    editConflict: "এই লেখাটি অন্য কোথাও বদলানো হয়েছে। আপনার খসড়া উপরেই আছে। আবার রাখার আগে সংরক্ষিত লেখার সঙ্গে তুলনা করুন।",
    editLatest: "সর্বশেষ সংরক্ষিত লেখা",
    editKeepDraft: "আমার খসড়া রাখুন",
    editUseSaved: "সংরক্ষিত লেখা ব্যবহার করুন",
    editDiscard: "সংরক্ষণ না করা পরিবর্তন বাদ দেবেন?",
    editReload: "খসড়া কপি করে রাখার আগে Aaj আবার লোড করুন। এই সংস্করণে নিরাপদে লেখা বদলানো যায় না।",
    exportBody: "সব লেখা ডাউনলোড করুন। কোনো লক-ইন নেই।", exportDone: "ডাউনলোড শুরু হয়েছে।", exportJson: "JSON ডাউনলোড",
    exportMd: "Markdown ডাউনলোড", exportPdf: "PDF / ছাপুন", exportTitle: "আপনার ডায়েরি, আপনার হাতে",
    footerLine: "আজ · Saaras শোনে · Dictate পরিষ্কার করে · Document AI পৃষ্ঠা পড়ে · sarvam-105b + Prism বোঝে · Bulbul পড়ে · Mayura অনুবাদ করে", genericError: "কিছু ভুল হলো। আবার চেষ্টা করুন।", greetAfternoon: "নমস্কার",
    greetEvening: "শুভ সন্ধ্যা", greetMorning: "সুপ্রভাত", greetNight: "অনেক রাত হলো",
    greetSub: "আজকের দিন কেমন গেল?", heroLede: "এক মিনিট, যেকোনো ভাষা — যেভাবে বলেন সেভাবেই।", i18nNote: "ইন্টারফেসের অনুবাদ খসড়া — মাতৃভাষীর যাচাই বাকি। আপনার বলা কথা যেমন আছে তেমনই থাকে।",
    insightsTitle: "আপনার দিনগুলোর ঝলক", installBtn: "আজ ইনস্টল করুন", installHint: "ফোনে: ব্রাউজার মেনু থেকে “Add to Home Screen” বেছে নিন।",
    interrupted: "রেকর্ডিং থামলো — যা বললেন তা রাখছি…", langAria: "ভাষা বেছে নিন", languagesTitle: "আপনি কোন ভাষায় বলেন?",
    legendMid: "মিশ্র", legendNeg: "ভারী দিন", legendPos: "ভালো মেজাজ",
    legendSample: "নমুনা", letterEmpty: "এখনও চিঠি নেই। এখনই লিখুন — নমুনা দিয়ে এটি ঝলক হবে; আপনার লেখার পর এটি আপনারই হবে।", letterGen: "আমার চিঠি লিখুন",
    letterLangAuto: "অটো (আমার লেখা)", letterLangLabel: "চিঠির ভাষা", letterLocal: "সার্ভার পাওয়া যাচ্ছে না, তাই এই চিঠি আপনার লেখা থেকে এখানেই বানানো হয়েছে।",
    letterMakeNow: "তবু এখনই চিঠি বানান", letterMeta: "{n}টি লেখা থেকে · এই সপ্তাহ", letterNoAudio: "এবার শব্দ হয়নি — চিঠি পড়তে পারেন।",
    letterNotEnough: "এই সপ্তাহে এখনও যথেষ্ট লেখা নেই (কমপক্ষে 2টি)। এক-দুই দিন বলুন, চিঠি আরও আপনার মতো লাগবে।", letterPause: "⏸ থামান", letterPlay: "▶ শুনুন",
    letterRegen: "আবার লিখুন", letterRetry: "আবার চেষ্টা করুন", letterSeekAria: "শোনার অগ্রগতি",
    letterTitle: "আপনার সপ্তাহের চিঠি", letterWriting: "চিঠি লিখছি…", localTag: "এই ডিভাইসে",
    mergeBody: "“মা” আর “মাম্মি” একই হলে এক করুন — সব লেখায় একটাই নাম থাকবে।", mergeBtn: "এক করুন", mergeChoose: "নাম বেছে নিন",
    mergeConfirm: "{from}-কে {to}-তে মেশাবেন? আবার চাপ দিন", mergeDone: "“{from}” এখন “{to}”-তে মিশে গেছে।", mergeFrom: "এই নাম",
    mergeSame: "দুটি আলাদা নাম বেছে নিন।", mergeTitle: "একই মানুষ, দুটি নাম?", mergeTo: "এতে মেশান",
    micAria: "বলতে চাপ দিন", micConsent: "আপনার কণ্ঠ লেখা হয়, রাখা হয় না।", micDenied: "মাইকের অনুমতি মেলেনি। ব্রাউজার সেটিংসে মাইক চালু করুন, অথবা লিখে লেখা করুন।",
    micProcessing: "শুনে লিখছি…", micStop: "থামাতে চাপ দিন", micTap: "চাপ দিয়ে বলুন",
    moodDown: "ভারী", moodEmpty: "কয়েকটি লেখার পর এখানে মেজাজের গ্রাফ দেখা যাবে।", moodLegend: "প্রতিটি বিন্দু একদিন — উপরে মানে ভালো মেজাজ।",
    moodTitle: "মেজাজের গ্রাফ", moodUp: "ভালো", mood_calm: "শান্ত",
    mood_happy: "খুশি", mood_mixed: "মিশ্র", mood_sad: "দুঃখী",
    mood_stressed: "চাপে", mood_tired: "ক্লান্ত", navAria: "মূল",
    navCalendar: "ক্যালেন্ডার", navInsights: "ঝলক", navLetter: "চিঠি",
    navToday: "আজ", noAudio: "শব্দ শোনা যায়নি — একটু বেশি সময় বলে আবার চেষ্টা করুন।", noEntriesYet: "আপনার নিজের লেখা এখনও নেই। আজ রাতে এক মিনিট বলুন, তারপর জিজ্ঞেস করুন।",
    noKey: "লাইভ কণ্ঠ এখনও চালু নেই। নমুনা দেখুন, অথবা লিখে লেখা করুন।", noMic: "এই ব্রাউজারে মাইক নেই। নিচে লিখে লেখা করুন।", offlineGenerationConfirm: "কিছু লেখা ডায়েরির অবস্থা যাচাইয়ের আগে রাখা হয়েছিল। সেগুলো 'সব মুছুন'-এর আগের হতে পারে। সেগুলো বর্তমান ডায়েরিতে ফিরিয়ে পাঠাবেন?",
    onThisDayFallback: "আপনার স্মৃতি এখানে ফিরে আসবে", onThisDayFallbackBody: "কয়েকদিন বলুন — তারপর পুরনো লেখা আজকের দিনে এখানে দেখা যাবে, যেমন এক সপ্তাহ আগের কথা।", onThisDayMonth: "এক মাস আগে আজকের দিনে · {date}",
    onThisDayTitle: "আজকের দিনে, আগে", onThisDayWeek: "এক সপ্তাহ আগে আজকের দিনে · {date}", onThisDayYear: "গত বছর আজকের দিনে · {date}",
    onboard1Body: "রাতে এক মিনিট, যেভাবে বলেন সেভাবেই।", onboard1Title: "যেকোনো ভাষায় বলুন", onboard2Body: "মায়ের সঙ্গে শেষ কবে কথা হলো? আপনার লেখা থেকে উত্তর।",
    onboard2Title: "আপনার জীবনকে জিজ্ঞেস করুন", onboard3Body: "আপনার সপ্তাহ, চিঠি আকারে ও কণ্ঠে।", onboard3Title: "রবিবারের চিঠি",
    pendingKept: "রেকর্ডিং এই ডিভাইসে রাখা আছে — আবার পাঠাতে পারেন।", peopleEmpty: "লেখায় নাম এলে এখানে দেখা যাবে।", peopleTitle: "আপনার গল্পের মানুষ",
    personBack: "← পেছনে", personEmpty: "এই নাম এখনও কোনো লেখায় নেই।", personEmptyBody: "বলার সময় এই নাম নিলে এখানে তাঁর সব স্মৃতি জমা হবে।",
    personFirst: "প্রথম {date}", personLast: "শেষ {date}", personMentionOne: "1টি লেখায়",
    personMentions: "{n}টি লেখায়", personOpen: "লেখা খুলুন", personOwnNote: "আপনার নিজের লেখা থেকে।",
    personSampleNote: "এগুলো নমুনা লেখা — আপনার নিজের লেখায় এই নাম এখনও আসেনি।", personSampleSection: "নমুনা লেখায়", personTimeline: "আপনার গল্পে {name}",
    personView: "{name} দেখুন", printDiaryTitle: "আজ — আপনার ডায়েরি", printLetterTitle: "আজ — সাপ্তাহিক চিঠি",
    privacyAccept: "বুঝলাম, শুরু করি", privacyBody: "<p>আপনি যা বলেন বা লেখেন তা <strong>Sarvam</strong>-এর কাছে যায় — কণ্ঠ থেকে লেখা (Saaras), বোঝা (sarvam-105b), চিঠি পড়া (Bulbul) আর অনুবাদের (Mayura) জন্য। পরিষ্কার কপির জন্য Dictate আর মেজাজের দ্বিতীয় মতামতের জন্য Prism ব্যবহৃত হয়। হাতে লেখা পৃষ্ঠার ছবি পড়তে Document AI-এর কাছে যায়; Aaj ছবি সংরক্ষণ করে না, Sarvam Document AI-এর তথ্য 8 দিন পর্যন্ত রাখে।</p><p>কণ্ঠ সার্ভারে রাখা হয় না। পাঠানো ব্যর্থ হলে রেকর্ডিং এই ব্রাউজারে (IndexedDB) লেখা হওয়া পর্যন্ত থাকে, তারপর মোছা হয়। লেখার পাঠ্য এই ডিভাইসের বেনামি আইডির অধীনে সার্ভারে থাকে — অ্যাকাউন্ট নেই, নাম নেই। সেটিংসে যেকোনো সময় রপ্তানি বা মুছুন।</p><p>নমুনা লেখা স্পষ্টভাবে চিহ্নিত; সেগুলো আপনার নয়।</p>", privacyBrowse: "আগে নমুনা দেখি",
    privacyEyebrow: "শুরু করার আগে", privacyLink: "গোপনীয়তা", privacyTitle: "আপনার কণ্ঠ কোথায় যায়?",
    promptLabel: "আজকের প্রশ্ন", promptNext: "আরেকটি প্রশ্ন", quoteTapHint: "ট্যাগ চাপুন, আপনার আসল শব্দ দেখা যাবে",
    rateLimited: "আজকের লাইভ সীমা শেষ। লেখা চলবে; কণ্ঠ আগামীকাল আবার।", recoveryBad: "এই কোড ঠিক মনে হচ্ছে না।", recoveryBody: "এই কোড নিরাপদে রাখুন। নতুন ব্রাউজারে সেটিংসে বসালে এই ডায়েরি ফিরে পাবেন। যার কাছে কোড থাকবে সে ডায়েরি খুলতে পারবে — পাসওয়ার্ডের মতো রাখুন।",
    recoveryCopied: "কোড কপি হলো।", recoveryCopy: "কপি করুন", recoveryImportPh: "রিকভারি কোড বসান",
    recoveryRestore: "ফিরিয়ে আনুন", recoveryTitle: "রিকভারি কোড", reminderBody: "দিন বলার হালকা ইশারা। আজ খোলা বা ইনস্টল থাকলে কাজ করে।",
    reminderDenied: "নোটিফিকেশনের অনুমতি মেলেনি।", reminderDisable: "বন্ধ করুন", reminderEnable: "চালু করুন",
    reminderNotifBody: "এক মিনিট, আপনার ভাষায় — আজ শুনছে।", reminderNotifTitle: "আপনার দিন বলুন", reminderOff: "রিমাইন্ডার বন্ধ আছে।",
    reminderOn: "{time}-এ রিমাইন্ডার চালু আছে।", reminderTimeAria: "রিমাইন্ডারের সময়", reminderTitle: "রাতের রিমাইন্ডার",
    reminderUnsupported: "এই ব্রাউজারে নোটিফিকেশন নেই।", resurfaceWhen: "{n} দিন আগে · {date}", resurfaceYesterday: "গতকাল · {date}",
    retry: "আবার চেষ্টা করুন", retryPending: "রেকর্ডিং আবার পাঠান", sampleBadge: "নমুনা লেখা",
    sampleBarTitle: "এগুলো নমুনা লেখা", sampleChip: "{n}টি নমুনা লেখা", sampleCleared: "নমুনা মোছা হলো। এখন এই ডায়েরি শুধু আপনার।",
    samplePreview: "নমুনা লেখার ঝলক — আপনার হিসাব প্রথম লেখা থেকে শুরু হবে।", sampleTag: "নমুনা", saveEntry: "রাখুন",
    savedOnPhone: "ফোনে রাখা", saving: "রাখছি…", searchBtn: "খুঁজুন",
    searchClear: "পরিষ্কার করুন", searchLabel: "লেখা খুঁজুন", searchPlaceholder: "খুঁজুন — মানুষ, জায়গা, মুহূর্ত…",
    settingsTitle: "সেটিংস", shareBtn: "কার্ড শেয়ার করুন", shareCanvasAria: "চিঠি কার্ডের ঝলক",
    shareCardFooter: "আপনার দিন বলুন, আপনার ভাষায়", shareCardKicker: "আজ · সাপ্তাহিক চিঠি", shareDone: "কার্ড তৈরি।",
    shareDownload: "PNG ডাউনলোড করুন", shareFailed: "কার্ড হয়নি। আবার চেষ্টা করুন।", shareHideNames: "নাম লুকান",
    sharePickLine: "কোন লাইন শেয়ার করবেন?", sharePreviewNote: "ঠিক এই কার্ডটাই শেয়ার হবে — আর কিছু নয়। কিছুই নিজে থেকে পোস্ট হয় না।", shareShare: "শেয়ার করুন…",
    shareTitle: "চিঠির কার্ড বানান", showOriginal: "আসল দেখান", skip: "ডায়েরিতে যান",
    statDays: "বলা দিন", statStreak: "দিনের ধারাবাহিকতা", statTotal: "মোট লেখা",
    stepListening: "শুনছি", stepSaved: "রাখা হলো", stepUnderstanding: "বুঝছি",
    streakLabel: "দিনের ধারাবাহিকতা", syncFailedTag: "পাঠানো ব্যর্থ", syncFailedToast: "কিছু অফলাইন লেখা সার্ভারে রাখা যায়নি — খুলে বদলান বা আবার পাঠান।",
    syncRetryBtn: "আবার পাঠান", synced: "রাখা হলো", syncing: "পাঠাচ্ছি…",
    themeAuto: "থিম: অটো", themeDark: "থিম: ডার্ক", themeLight: "থিম: লাইট",
    themesEmpty: "লেখায় বিষয় এলে এখানে দেখা যাবে।", themesTitle: "বারবারের বিষয়", toastClose: "বন্ধ করুন",
    todayEmpty: "আজ এখনও কিছু নেই। উপরে মাইক চাপ দিয়ে বলা শুরু করুন।", todayEntriesTitle: "আজ কী বললেন?", totalChip: "মোট {n}টি লেখা",
    totalChipOne: "মোট 1টি লেখা", translateReadIn: "{lang}-এ পড়ুন", translateToEn: "English-এ পড়ুন",
    translateToGu: "গুজরাটিতে পড়ুন", translating: "অনুবাদ করছি…", translationLabel: "অনুবাদ",
    typedEmpty: "আগে কিছু লিখুন, তারপর রাখুন।", typedLabel: "অথবা এখানে লিখুন:", typedPlaceholder: "আজ কী হলো? যেভাবে বলেন সেভাবে লিখুন…",
    dictateBtn: "পরিষ্কার কপি বলুন (30 সেকেন্ড)", dictateStop: "থামান",
    dictateHint: "ছোট নোট বলুন — আপনার হুবহু শব্দ সংরক্ষিত হবে, পাশে পরিষ্কার কপি থাকবে।", dictateProcessing: "পরিষ্কার কপি তৈরি করছি…",
    dictateNote: "উপরের বাক্সে আপনার হুবহু শব্দ আছে — সেটাই সংরক্ষিত হবে। পরিষ্কার কপি পাশে থাকবে, মূল শব্দ বদলাবে না।", dictateDegraded: "এবার পরিষ্কার কপি তৈরি হয়নি, তাই মূল শব্দই দেখানো হয়েছে।",
    dictateCorrections: "নাম ঠিক করা হয়েছে:", cleanCopyLabel: "পরিষ্কার কপি",
    verbatimLabel: "হুবহু শব্দ", photoBtn: "হাতে লেখা পৃষ্ঠার ছবি তুলুন",
    photoLangAria: "পৃষ্ঠার ভাষা", photoPrivacy: "ছবিটি হাতের লেখা পড়তে Sarvam Document AI-এর কাছে যায়। Aaj ছবি সংরক্ষণ করে না; Sarvam Document AI-এর তথ্য 8 দিন পর্যন্ত রাখে। কিছু সংরক্ষণের আগে আপনি লেখা যাচাই করে বদলাতে পারেন।",
    photoReading: "পৃষ্ঠা পড়ছি…", photoPreviewLabel: "আমরা যা পড়লাম — যাচাই করে বদলান",
    photoPartial: "পৃষ্ঠার কিছু অংশই পড়া হয়ে থাকতে পারে — সংরক্ষণের আগে যত্নে যাচাই করুন।", photoConfirm: "এই লেখাটি সংরক্ষণ করুন",
    photoDiscard: "বাদ দিন", photoTooBig: "ছবিটি 8MB-এর চেয়ে বড়। কাছ থেকে, সোজা করে আবার ছবি তুলুন।",
    photoType: "শুধু JPEG বা PNG ছবি চলবে।", sourcePhoto: "ছবি থেকে",
    sourceDictate: "Dictate",
    typedToggle: "লিখতে চান?", voiceBody: "রবিবারের চিঠি কে পড়বেন?", voiceChosen: "কণ্ঠ রাখা হলো।",
    voiceFailed: "কণ্ঠ শোনা যায়নি। আবার চেষ্টা করুন।", voicePreview: "শুনুন", voiceTitle: "চিঠির কণ্ঠ",
    weeklyInsightBody: "এই সপ্তাহে আপনি {d} দিনে {n} বার বলেছেন।", weeklyInsightLightest: "সবচেয়ে হালকা দিন ছিল {date}।", weeklyInsightPerson: "{name} {k}টি লেখায় এসেছেন।",
    weeklyInsightSample: "নমুনা লেখা থেকে ঝলক।", weeklyInsightTitle: "এই সপ্তাহ, এক লাইনে",
  },
  ta: {
    askBtn: "கேளுங்கள்", askEmpty: "முதலில் கேள்வியை எழுதுங்கள் அல்லது பேசுங்கள்.", askEx1: "இந்த வாரத்தின் சிறந்த விஷயம் என்ன?",
    askEx2: "கடைசியாக எப்போது சோர்வாக உணர்ந்தேன்?", askEx3: "நாளைக்கு என்ன முடிவு செய்தேன்?", askFrom: "இந்தப் பதிவுகளிலிருந்து:",
    askLabel: "உங்கள் கேள்வி", askLocal: "சர்வர் கிடைக்கவில்லை — இந்தப் பதில் உங்கள் பதிவுகளைத் தேடித் தரப்பட்டது.", askMic: "பேசிக் கேளுங்கள்",
    askNoMatch: "பொருந்தும் பகுதி கிடைக்கவில்லை. வேறு சொற்கள் அல்லது தேதியை முயற்சிக்கவும்.", askPlaceholder: "எ.கா. இந்த வாரத்தின் சிறந்த விஷயம் என்ன?", askRetry: "மீண்டும் கேளுங்கள்",
    askThinking: "பதிவுகளைத் தேடுகிறோம்…", askTitle: "“நான் எப்போது சொன்னேன்…?”", audioFailed: "குரலை அனுப்புவதில் சிக்கல். மீண்டும் முயலுங்கள், அல்லது எழுதிப் பதிவு செய்யுங்கள்.",
    backendDown: "சர்வர் கிடைக்கவில்லை. மாதிரி மற்றும் இந்தச் சாதனத்தின் பதிவுகளைக் காட்டுகிறோம் — எழுதிய பதிவுகள் இங்கே சேமிக்கப்படும்.", brandAria: "இன்று — முகப்பு", brandName: "இன்று",
    calAllTitle: "எல்லாப் பதிவுகளும்", calDayTitle: "{date} பதிவுகள்", calEmptyAll: "இன்னும் பதிவுகள் இல்லை. இன்றைய பக்கத்தில் பேசித் தொடங்குங்கள்.",
    calEmptyDay: "இந்த நாளில் பதிவு இல்லை.", calEmptySearch: "“{q}” க்கு ஒன்றும் கிடைக்கவில்லை. வேறு சொல்லை முயலுங்கள்.", calNext: "அடுத்த மாதம்",
    calPrev: "முந்தைய மாதம்", calSearchTitle: "“{q}” க்கு {n} பதிவுகள்", calSearchTitleOne: "“{q}” க்கு 1 பதிவு",
    calShowAll: "எல்லாப் பதிவுகளும்", calToday: "இன்று", calendarTitle: "நாளுக்கு நாள்",
    clearSample: "மாதிரிகளை நீக்குங்கள்", clearSampleArm: "உண்மையில் மாதிரிகளை நீக்கவா? மீண்டும் தட்டுங்கள்", close: "மூடுங்கள்",
    dangerBody: "உங்கள் எல்லாப் பதிவுகளும் என்றென்றும் போய்விடும். மாதிரிப் பதிவுகளுக்கு ஒன்றும் ஆகாது.", dangerTitle: "எல்லாவற்றையும் அழிக்கவா?", deleteAll: "என் எல்லாப் பதிவுகளையும் அழியுங்கள்",
    deleteAllArm: "உண்மையிலா? அழிக்க மீண்டும் தட்டுங்கள்", deleteAllDone: "உங்கள் எல்லாப் பதிவுகளும் அழிக்கப்பட்டன.", deleteAllFailed: "எல்லாப் பதிவுகளையும் அழிக்க முடியவில்லை. மீண்டும் முயலுங்கள்.",
    deleteArm: "உண்மையில் அழிக்கவா? மீண்டும் தட்டுங்கள்", deleteBtn: "அழியுங்கள்", deleteDone: "பதிவு அழிக்கப்பட்டது.",
    detailIntention: "நாளைய எண்ணம்", detailLocalNote: "இந்தப் பதிவு இந்தச் சாதனத்தில் மட்டுமே உள்ளது (சர்வருக்கு அனுப்ப வேண்டும்).", detailPeople: "நபர்கள்",
    detailSampleNote: "இது மாதிரிப் பதிவு — மாற்றவோ அழிக்கவோ முடியாது. மேலே மாதிரிகளை நீக்கலாம்.", detailSummary: "சுருக்கமாக", detailThemes: "தலைப்புகள்",
    detailTranscript: "நீங்கள் சொன்னது", detailWin: "இன்றைய வெற்றி", diagBackend: "சர்வர்",
    diagBlob: "கடைசிப் பதிவு", diagDown: "கிடைக்கவில்லை", diagError: "கடைசிப் பிழை",
    diagMime: "பதிவு வடிவம்", diagNone: "ஒன்றுமில்லை", diagNotYet: "இன்னும் இல்லை",
    diagOk: "கிடைக்கிறது", diagPermission: "மைக் அனுமதி", diagStatus: "கடைசிப் பதில்",
    diagTitle: "மைக் சோதனை", docDesc: "இன்று — உங்கள் நாளைச் சொல்லுங்கள், உங்கள் மொழியில். எந்த இந்திய மொழியிலும் குரல் நாட்குறிப்பு.", docTitle: "இன்று — உங்கள் நாளைச் சொல்லுங்கள், உங்கள் மொழியில்",
    durationSec: "{n} வினாடிகள் பேசினீர்கள்", editBtn: "மாற்றுங்கள்", editCancel: "ரத்து செய்யுங்கள்",
    editDone: "பதிவு மாற்றப்பட்டது.", editSave: "சேமியுங்கள்", editTextLabel: "பதிவின் உரை",
    editTitleLabel: "தலைப்பு", emptyMicAction: "ஒரு நிமிடம் பேசுங்கள்", entrySaved: "பதிவு சேமிக்கப்பட்டது. நன்று!",
    editConflict: "இந்தப் பதிவு வேறொரு இடத்தில் மாற்றப்பட்டுள்ளது. உங்கள் வரைவு மேலே உள்ளது. மீண்டும் சேமிக்கும் முன் சேமித்த பதிவுடன் ஒப்பிடுங்கள்.",
    editLatest: "சமீபத்தில் சேமித்த பதிவு",
    editKeepDraft: "என் வரைவை வைத்திரு",
    editUseSaved: "சேமித்த பதிவைப் பயன்படுத்து",
    editDiscard: "சேமிக்காத மாற்றங்களை நீக்கவா?",
    editReload: "வரைவை நகலெடுத்து, சேமிக்கும் முன் Aaj ஐ மீண்டும் ஏற்றவும். இந்தப் பதிப்பில் பாதுகாப்பாகத் திருத்த முடியாது.",
    exportBody: "எல்லாப் பதிவுகளையும் பதிவிறக்குங்கள். பூட்டு எதுவும் இல்லை.", exportDone: "பதிவிறக்கம் தொடங்கியது.", exportJson: "JSON பதிவிறக்கம்",
    exportMd: "Markdown பதிவிறக்கம்", exportPdf: "PDF / அச்சிடுங்கள்", exportTitle: "உங்கள் நாட்குறிப்பு, உங்கள் கையில்",
    footerLine: "இன்று · Saaras கேட்கிறது · Dictate சுத்தம் செய்கிறது · Document AI பக்கத்தைப் படிக்கிறது · sarvam-105b + Prism புரிகிறது · Bulbul படிக்கிறது · Mayura மொழிபெயர்க்கிறது", genericError: "ஏதோ தவறு நடந்தது. மீண்டும் முயலுங்கள்.", greetAfternoon: "வணக்கம்",
    greetEvening: "மாலை வணக்கம்", greetMorning: "காலை வணக்கம்", greetNight: "நள்ளிரவு ஆகிவிட்டது",
    greetSub: "இன்றைய நாள் எப்படி இருந்தது?", heroLede: "ஒரு நிமிடம், எந்த மொழியும் — பேசுவது போலவே.", i18nNote: "இடைமுக மொழிபெயர்ப்பு வரைவு — தாய்மொழி சரிபார்ப்பு மீதமுள்ளது. உங்கள் பேச்சு அப்படியே இருக்கும்.",
    insightsTitle: "உங்கள் நாட்களின் பார்வை", installBtn: "இன்று நிறுவுங்கள்", installHint: "தொலைபேசியில்: உலாவி மெனுவிலிருந்து “Add to Home Screen” தேர்ந்தெடுங்கள்.",
    interrupted: "பதிவு நின்றது — பேசியதைச் சேமிக்கிறோம்…", langAria: "மொழியைத் தேர்ந்தெடுங்கள்", languagesTitle: "எந்த மொழியில் பேசுகிறீர்கள்?",
    legendMid: "கலவை", legendNeg: "கடினமான நாள்", legendPos: "நல்ல மனநிலை",
    legendSample: "மாதிரி", letterEmpty: "இன்னும் கடிதம் இல்லை. இப்போதே எழுதுங்கள் — மாதிரிகளுடன் இது பார்வை; உங்கள் பதிவுகளுக்குப் பிறகு இது உங்களுடையது.", letterGen: "என் கடிதத்தை எழுதுங்கள்",
    letterLangAuto: "தானியங்கி (என் பதிவுகள்)", letterLangLabel: "கடித மொழி", letterLocal: "சர்வர் கிடைக்கவில்லை, எனவே இந்தக் கடிதம் உங்கள் பதிவுகளிலிருந்து இங்கேயே செய்யப்பட்டது.",
    letterMakeNow: "இருந்தாலும் இப்போதே கடிதம் செய்யுங்கள்", letterMeta: "{n} பதிவுகளிலிருந்து · இந்த வாரம்", letterNoAudio: "இந்த முறை ஒலி வரவில்லை — கடிதத்தைப் படிக்கலாம்.",
    letterNotEnough: "இந்த வாரம் இன்னும் போதுமான பதிவுகள் இல்லை (குறைந்தது 2). ஒன்றிரண்டு நாள் பேசுங்கள், கடிதம் இன்னும் உங்களைப் போல இருக்கும்.", letterPause: "⏸ நிறுத்துங்கள்", letterPlay: "▶ கேளுங்கள்",
    letterRegen: "மீண்டும் எழுதுங்கள்", letterRetry: "மீண்டும் முயலுங்கள்", letterSeekAria: "கேட்கும் முன்னேற்றம்",
    letterTitle: "உங்கள் வாரத்தின் கடிதம்", letterWriting: "கடிதம் எழுதுகிறோம்…", localTag: "இந்தச் சாதனத்தில்",
    mergeBody: "“அம்மா”வும் “மம்மி”யும் ஒருவரே என்றால் இணையுங்கள் — எல்லாப் பதிவுகளிலும் ஒரே பெயர் இருக்கும்.", mergeBtn: "இணையுங்கள்", mergeChoose: "பெயரைத் தேர்ந்தெடுங்கள்",
    mergeConfirm: "{from} ஐ {to} உடன் இணைக்கவா? மீண்டும் தட்டுங்கள்", mergeDone: "“{from}” இப்போது “{to}” உடன் இணைந்தது.", mergeFrom: "இந்தப் பெயர்",
    mergeSame: "இரண்டு வேறு பெயர்களைத் தேர்ந்தெடுங்கள்.", mergeTitle: "ஒரே நபர், இரண்டு பெயர்களா?", mergeTo: "இதனுடன் இணையுங்கள்",
    micAria: "பேசத் தட்டுங்கள்", micConsent: "உங்கள் குரல் எழுதப்படும், சேமிக்கப்படாது.", micDenied: "மைக் அனுமதி கிடைக்கவில்லை. உலாவி அமைப்புகளில் மைக்கை இயக்குங்கள், அல்லது எழுதிப் பதிவு செய்யுங்கள்.",
    micProcessing: "கேட்டு எழுதுகிறோம்…", micStop: "நிறுத்தத் தட்டுங்கள்", micTap: "தட்டிப் பேசுங்கள்",
    moodDown: "கடினம்", moodEmpty: "சில பதிவுகளுக்குப் பிறகு இங்கே மனநிலை வரைபடம் தோன்றும்.", moodLegend: "ஒவ்வொரு புள்ளியும் ஒரு நாள் — உயரம் என்றால் நல்ல மனநிலை.",
    moodTitle: "மனநிலை வரைபடம்", moodUp: "நன்று", mood_calm: "அமைதி",
    mood_happy: "மகிழ்ச்சி", mood_mixed: "கலவை", mood_sad: "சோகம்",
    mood_stressed: "அழுத்தம்", mood_tired: "சோர்வு", navAria: "முதன்மை",
    navCalendar: "நாட்காட்டி", navInsights: "பார்வை", navLetter: "கடிதம்",
    navToday: "இன்று", noAudio: "ஒலி கேட்கவில்லை — சிறிது நீளமாகப் பேசி மீண்டும் முயலுங்கள்.", noEntriesYet: "உங்கள் சொந்தப் பதிவுகள் இன்னும் இல்லை. இன்றிரவு ஒரு நிமிடம் பேசுங்கள், பிறகு கேளுங்கள்.",
    noKey: "நேரடிக் குரல் இன்னும் இயங்கவில்லை. மாதிரிகளைப் பாருங்கள், அல்லது எழுதிப் பதிவு செய்யுங்கள்.", noMic: "இந்த உலாவியில் மைக் இல்லை. கீழே எழுதிப் பதிவு செய்யுங்கள்.", offlineGenerationConfirm: "சில பதிவுகள் நாட்குறிப்பு நிலையைச் சரிபார்க்கும் முன் சேமிக்கப்பட்டன. அவை 'எல்லாவற்றையும் அழி'க்கு முந்தையவையாக இருக்கலாம். அவற்றைத் தற்போதைய நாட்குறிப்பில் மீட்டு அனுப்பவா?",
    onThisDayFallback: "உங்கள் நினைவுகள் இங்கே திரும்பும்", onThisDayFallbackBody: "சில நாட்கள் பேசுங்கள் — பிறகு பழைய பதிவுகள் இந்த நாளில் இங்கே தோன்றும், ஒரு வாரத்திற்கு முந்தைய பேச்சு போல.", onThisDayMonth: "ஒரு மாதத்திற்கு முன் இந்த நாளில் · {date}",
    onThisDayTitle: "இந்த நாளில், முன்பு", onThisDayWeek: "ஒரு வாரத்திற்கு முன் இந்த நாளில் · {date}", onThisDayYear: "கடந்த ஆண்டு இந்த நாளில் · {date}",
    onboard1Body: "இரவில் ஒரு நிமிடம், பேசுவது போலவே.", onboard1Title: "எந்த மொழியிலும் பேசுங்கள்", onboard2Body: "அம்மாவிடம் கடைசியாக எப்போது பேசினேன்? உங்கள் பதிவுகளிலிருந்து பதில்.",
    onboard2Title: "உங்கள் வாழ்க்கையிடம் கேளுங்கள்", onboard3Body: "உங்கள் வாரம், கடிதமாகவும் குரலாகவும்.", onboard3Title: "ஞாயிற்றுக்கிழமை கடிதம்",
    pendingKept: "பதிவு இந்தச் சாதனத்தில் வைக்கப்பட்டுள்ளது — மீண்டும் அனுப்பலாம்.", peopleEmpty: "பதிவுகளில் பெயர்கள் வந்தால் இங்கே தோன்றும்.", peopleTitle: "உங்கள் கதைகளில் உள்ளவர்கள்",
    personBack: "← பின்னால்", personEmpty: "இந்தப் பெயர் இன்னும் எந்தப் பதிவிலும் இல்லை.", personEmptyBody: "பேசும்போது இந்தப் பெயரைச் சொன்னால், அவரது எல்லா நினைவுகளும் இங்கே சேரும்.",
    personFirst: "முதலில் {date}", personLast: "கடைசியாக {date}", personMentionOne: "1 பதிவில்",
    personMentions: "{n} பதிவுகளில்", personOpen: "பதிவைத் திறங்கள்", personOwnNote: "உங்கள் சொந்தப் பதிவுகளிலிருந்து.",
    personSampleNote: "இவை மாதிரிப் பதிவுகள் — உங்கள் சொந்தப் பதிவுகளில் இந்தப் பெயர் இன்னும் வரவில்லை.", personSampleSection: "மாதிரிப் பதிவுகளில்", personTimeline: "உங்கள் கதைகளில் {name}",
    personView: "{name} ஐப் பாருங்கள்", printDiaryTitle: "இன்று — உங்கள் நாட்குறிப்பு", printLetterTitle: "இன்று — வாராந்திர கடிதம்",
    privacyAccept: "புரிந்தது, தொடங்கலாம்", privacyBody: "<p>நீங்கள் பேசுவது அல்லது எழுதுவது <strong>Sarvam</strong> இடம் செல்கிறது — குரலிலிருந்து உரை (Saaras), புரிதல் (sarvam-105b), கடிதம் படித்தல் (Bulbul), மொழிபெயர்ப்பு (Mayura) ஆகியவற்றுக்கு. சுத்தமான நகலுக்கு Dictate, மனநிலையின் இரண்டாம் கருத்துக்கு Prism பயன்படுகிறது. கையெழுத்துப் பக்கத்தின் புகைப்படம் படிக்க Document AI இடம் செல்கிறது; Aaj படத்தைச் சேமிக்காது, Sarvam Document AI தரவை 8 நாட்கள் வரை வைத்திருக்கிறது.</p><p>குரல் சர்வரில் சேமிக்கப்படாது. அனுப்புவது தோல்வியடைந்தால், பதிவு இந்த உலாவியில் (IndexedDB) எழுதப்படும் வரை இருக்கும், பிறகு அழிக்கப்படும். பதிவின் உரை இந்தச் சாதனத்தின் பெயரற்ற ஐடியின் கீழ் சர்வரில் இருக்கும் — கணக்கு இல்லை, பெயர் இல்லை. அமைப்புகளில் எப்போதும் ஏற்றுமதி செய்யுங்கள் அல்லது அழியுங்கள்.</p><p>மாதிரிப் பதிவுகள் தெளிவாகக் குறிக்கப்பட்டுள்ளன; அவை உங்களுடையவை அல்ல.</p>", privacyBrowse: "முதலில் மாதிரிகளைப் பாருங்கள்",
    privacyEyebrow: "தொடங்கும் முன்", privacyLink: "தனியுரிமை", privacyTitle: "உங்கள் குரல் எங்கே செல்கிறது?",
    promptLabel: "இன்றைய கேள்வி", promptNext: "வேறு கேள்வி", quoteTapHint: "குறிச்சொல்லைத் தட்டுங்கள், உங்கள் மூலச் சொற்கள் தோன்றும்",
    rateLimited: "இன்றைய நேரடி வரம்பு முடிந்தது. எழுதிய பதிவுகள் வேலை செய்யும்; குரல் நாளை மீண்டும்.", recoveryBad: "இந்தக் குறியீடு சரியாகத் தெரியவில்லை.", recoveryBody: "இந்தக் குறியீட்டைப் பாதுகாப்பாக வைத்திருங்கள். புதிய உலாவியில் அமைப்புகளில் ஒட்டினால் இந்த நாட்குறிப்பு திரும்பக் கிடைக்கும். குறியீடு உள்ளவர் நாட்குறிப்பைத் திறக்கலாம் — கடவுச்சொல் போல வைத்திருங்கள்.",
    recoveryCopied: "குறியீடு நகலெடுக்கப்பட்டது.", recoveryCopy: "நகலெடுங்கள்", recoveryImportPh: "மீட்புக் குறியீட்டை ஒட்டுங்கள்",
    recoveryRestore: "மீட்டெடுங்கள்", recoveryTitle: "மீட்புக் குறியீடு", reminderBody: "நாளைச் சொல்ல லேசான தூண்டுதல். இன்று திறந்திருக்கும்போது அல்லது நிறுவப்பட்டிருக்கும்போது வேலை செய்யும்.",
    reminderDenied: "அறிவிப்பு அனுமதி வழங்கப்படவில்லை.", reminderDisable: "அணையுங்கள்", reminderEnable: "இயக்குங்கள்",
    reminderNotifBody: "ஒரு நிமிடம், உங்கள் மொழியில் — இன்று கேட்கிறது.", reminderNotifTitle: "உங்கள் நாளைச் சொல்லுங்கள்", reminderOff: "நினைவூட்டல் அணைக்கப்பட்டுள்ளது.",
    reminderOn: "{time} க்கு நினைவூட்டல் இயங்குகிறது.", reminderTimeAria: "நினைவூட்டல் நேரம்", reminderTitle: "இரவு நினைவூட்டல்",
    reminderUnsupported: "இந்த உலாவியில் அறிவிப்புகள் இல்லை.", resurfaceWhen: "{n} நாட்களுக்கு முன் · {date}", resurfaceYesterday: "நேற்று · {date}",
    retry: "மீண்டும் முயலுங்கள்", retryPending: "பதிவை மீண்டும் அனுப்புங்கள்", sampleBadge: "மாதிரிப் பதிவுகள்",
    sampleBarTitle: "இவை மாதிரிப் பதிவுகள்", sampleChip: "{n} மாதிரிப் பதிவுகள்", sampleCleared: "மாதிரிகள் நீக்கப்பட்டன. இப்போது இந்த நாட்குறிப்பு உங்களுடையது மட்டும்.",
    samplePreview: "மாதிரிப் பதிவுகளின் பார்வை — உங்கள் கணக்கு முதல் பதிவிலிருந்து தொடங்கும்.", sampleTag: "மாதிரி", saveEntry: "சேமியுங்கள்",
    savedOnPhone: "தொலைபேசியில் சேமிக்கப்பட்டது", saving: "சேமிக்கிறோம்…", searchBtn: "தேடுங்கள்",
    searchClear: "அழியுங்கள்", searchLabel: "பதிவுகளைத் தேடுங்கள்", searchPlaceholder: "தேடுங்கள் — நபர், இடம், தருணம்…",
    settingsTitle: "அமைப்புகள்", shareBtn: "அட்டையைப் பகிருங்கள்", shareCanvasAria: "கடித அட்டை முன்னோட்டம்",
    shareCardFooter: "உங்கள் நாளைச் சொல்லுங்கள், உங்கள் மொழியில்", shareCardKicker: "இன்று · வாராந்திர கடிதம்", shareDone: "அட்டை தயார்.",
    shareDownload: "PNG பதிவிறக்குங்கள்", shareFailed: "அட்டை உருவாக்க முடியவில்லை. மீண்டும் முயலுங்கள்.", shareHideNames: "பெயர்களை மறையுங்கள்",
    sharePickLine: "எந்த வரியைப் பகிர விரும்புகிறீர்கள்?", sharePreviewNote: "சரியாக இந்த அட்டை மட்டுமே பகிரப்படும் — வேறு ஒன்றும் இல்லை. எதுவும் தானாகப் பதிவிடப்படாது.", shareShare: "பகிருங்கள்…",
    shareTitle: "கடித அட்டையை உருவாக்குங்கள்", showOriginal: "மூலத்தைக் காட்டுங்கள்", skip: "நாட்குறிப்புக்குச் செல்லுங்கள்",
    statDays: "பேசிய நாட்கள்", statStreak: "நாள் தொடர்", statTotal: "மொத்தப் பதிவுகள்",
    stepListening: "கேட்கிறோம்", stepSaved: "சேமிக்கப்பட்டது", stepUnderstanding: "புரிந்துகொள்கிறோம்",
    streakLabel: "நாள் தொடர்", syncFailedTag: "அனுப்புவது தோல்வி", syncFailedToast: "சில ஆஃப்லைன் பதிவுகள் சர்வரில் சேமிக்கப்படவில்லை — திறந்து மாற்றுங்கள் அல்லது மீண்டும் அனுப்புங்கள்.",
    syncRetryBtn: "மீண்டும் அனுப்புங்கள்", synced: "சேமிக்கப்பட்டது", syncing: "அனுப்புகிறோம்…",
    themeAuto: "தீம்: தானியங்கி", themeDark: "தீம்: இருள்", themeLight: "தீம்: ஒளி",
    themesEmpty: "பதிவுகளில் தலைப்புகள் வந்தால் இங்கே தோன்றும்.", themesTitle: "மீண்டும் வரும் தலைப்புகள்", toastClose: "மூடுங்கள்",
    todayEmpty: "இன்று இன்னும் ஒன்றும் இல்லை. மேலே மைக்கைத் தட்டிப் பேசத் தொடங்குங்கள்.", todayEntriesTitle: "இன்று என்ன சொன்னீர்கள்?", totalChip: "மொத்தம் {n} பதிவுகள்",
    totalChipOne: "மொத்தம் 1 பதிவு", translateReadIn: "{lang} இல் படியுங்கள்", translateToEn: "English இல் படியுங்கள்",
    translateToGu: "குஜராத்தியில் படியுங்கள்", translating: "மொழிபெயர்க்கிறோம்…", translationLabel: "மொழிபெயர்ப்பு",
    typedEmpty: "முதலில் ஏதாவது எழுதுங்கள், பிறகு சேமியுங்கள்.", typedLabel: "அல்லது இங்கே எழுதுங்கள்:", typedPlaceholder: "இன்று என்ன நடந்தது? பேசுவது போல எழுதுங்கள்…",
    dictateBtn: "சுத்தமான நகலைப் பேசுங்கள் (30 வினாடிகள்)", dictateStop: "நிறுத்துங்கள்",
    dictateHint: "சிறு குறிப்பைப் பேசுங்கள் — உங்கள் சரியான சொற்கள் சேமிக்கப்படும், சுத்தமான நகல் அருகில் இருக்கும்.", dictateProcessing: "சுத்தமான நகலை உருவாக்குகிறோம்…",
    dictateNote: "மேலே உள்ள பெட்டியில் உங்கள் சரியான சொற்கள் உள்ளன — அதுவே சேமிக்கப்படும். சுத்தமான நகல் அருகில் இருக்கும், மூலச் சொற்கள் மாறாது.", dictateDegraded: "இம்முறை சுத்தமான நகல் உருவாகவில்லை, எனவே மூலச் சொற்களே காட்டப்பட்டுள்ளன.",
    dictateCorrections: "பெயர்கள் சரிசெய்யப்பட்டன:", cleanCopyLabel: "சுத்தமான நகல்",
    verbatimLabel: "சரியான சொற்கள்", photoBtn: "கையெழுத்துப் பக்கத்தைப் புகைப்படம் எடுங்கள்",
    photoLangAria: "பக்கத்தின் மொழி", photoPrivacy: "புகைப்படம் கையெழுத்தைப் படிக்க Sarvam Document AI இடம் செல்கிறது. Aaj படத்தைச் சேமிக்காது; Sarvam Document AI தரவை 8 நாட்கள் வரை வைத்திருக்கிறது. எதுவும் சேமிக்கப்படுவதற்கு முன் உரையைச் சரிபார்த்து மாற்றலாம்.",
    photoReading: "பக்கத்தைப் படிக்கிறோம்…", photoPreviewLabel: "நாங்கள் படித்தது — சரிபார்த்து மாற்றுங்கள்",
    photoPartial: "பக்கத்தின் ஒரு பகுதி மட்டுமே படிக்கப்பட்டிருக்கலாம் — சேமிப்பதற்கு முன் கவனமாகச் சரிபாருங்கள்.", photoConfirm: "இந்தப் பதிவைச் சேமியுங்கள்",
    photoDiscard: "விட்டுவிடுங்கள்", photoTooBig: "புகைப்படம் 8MB ஐ விடப் பெரியது. அருகிலிருந்து, நேராக மீண்டும் எடுங்கள்.",
    photoType: "JPEG அல்லது PNG புகைப்படம் மட்டுமே செல்லும்.", sourcePhoto: "புகைப்படத்திலிருந்து",
    sourceDictate: "Dictate",
    typedToggle: "எழுத விரும்புகிறீர்களா?", voiceBody: "ஞாயிற்றுக்கிழமை கடிதத்தை யார் படிப்பார்?", voiceChosen: "குரல் சேமிக்கப்பட்டது.",
    voiceFailed: "குரலைக் கேட்க முடியவில்லை. மீண்டும் முயலுங்கள்.", voicePreview: "கேளுங்கள்", voiceTitle: "கடிதக் குரல்",
    weeklyInsightBody: "இந்த வாரம் {d} நாட்களில் {n} முறை பேசினீர்கள்.", weeklyInsightLightest: "மிக இலகுவான நாள் {date}.", weeklyInsightPerson: "{name} {k} பதிவுகளில் வந்தார்.",
    weeklyInsightSample: "மாதிரிப் பதிவுகளிலிருந்து பார்வை.", weeklyInsightTitle: "இந்த வாரம், ஒரு வரியில்",
  },
  te: {
    askBtn: "అడగండి", askEmpty: "ముందు ప్రశ్న రాయండి లేదా చెప్పండి.", askEx1: "ఈ వారం అత్యుత్తమ విషయం ఏమిటి?",
    askEx2: "చివరిసారి ఎప్పుడు అలసట అనిపించింది?", askEx3: "రేపటి కోసం ఏం నిర్ణయించాను?", askFrom: "ఈ నమోదుల నుండి:",
    askLabel: "మీ ప్రశ్న", askLocal: "సర్వర్ దొరకడం లేదు — ఈ జవాబు మీ నమోదులు వెతికి ఇచ్చాం.", askMic: "మాట్లాడి అడగండి",
    askNoMatch: "సరిపోలిన భాగం కనబడలేదు. ఇతర పదాలు లేదా తేదీ ప్రయత్నించండి.", askPlaceholder: "ఉదా. ఈ వారం అత్యుత్తమ విషయం ఏమిటి?", askRetry: "మళ్లీ అడగండి",
    askThinking: "నమోదులు వెతుకుతున్నాం…", askTitle: "“నేను ఎప్పుడు చెప్పాను…?”", audioFailed: "గొంతు పంపడంలో ఇబ్బంది. మళ్లీ ప్రయత్నించండి, లేదా రాసి నమోదు చేయండి.",
    backendDown: "సర్వర్ దొరకడం లేదు. నమూనా మరియు ఈ పరికర నమోదులు చూపిస్తున్నాం — రాసిన నమోదులు ఇక్కడ దాచబడతాయి.", brandAria: "ఈరోజు — ముఖపేజీ", brandName: "ఈరోజు",
    calAllTitle: "అన్ని నమోదులు", calDayTitle: "{date} నమోదులు", calEmptyAll: "ఇంకా నమోదులు లేవు. ఈరోజు పేజీలో మాట్లాడి మొదలుపెట్టండి.",
    calEmptyDay: "ఈ రోజు నమోదు లేదు.", calEmptySearch: "“{q}” కోసం ఏమీ దొరకలేదు. మరో మాట ప్రయత్నించండి.", calNext: "వచ్చే నెల",
    calPrev: "గత నెల", calSearchTitle: "“{q}” కోసం {n} నమోదులు", calSearchTitleOne: "“{q}” కోసం 1 నమోదు",
    calShowAll: "అన్ని నమోదులు", calToday: "ఈరోజు", calendarTitle: "రోజు రోజుకీ",
    clearSample: "నమూనాలు తీయండి", clearSampleArm: "నిజంగా నమూనాలు తీయాలా? మళ్లీ నొక్కండి", close: "మూయండి",
    dangerBody: "మీ అన్ని నమోదులు శాశ్వతంగా పోతాయి. నమూనా నమోదులకు ఏమీ కాదు.", dangerTitle: "అన్నీ తుడిచేయాలా?", deleteAll: "నా అన్ని నమోదులు తుడిచేయండి",
    deleteAllArm: "నిజంగానా? తుడిచేయడానికి మళ్లీ నొక్కండి", deleteAllDone: "మీ అన్ని నమోదులు తుడిచేశాం.", deleteAllFailed: "అన్ని నమోదులు తుడిచేయలేకపోయాం. మళ్లీ ప్రయత్నించండి.",
    deleteArm: "నిజంగా తుడిచేయాలా? మళ్లీ నొక్కండి", deleteBtn: "తుడిచేయండి", deleteDone: "నమోదు తుడిచేశాం.",
    detailIntention: "రేపటి ఉద్దేశం", detailLocalNote: "ఈ నమోదు ఈ పరికరంలో మాత్రమే ఉంది (సర్వర్‌కు పంపాలి).", detailPeople: "మనుషులు",
    detailSampleNote: "ఇది నమూనా నమోదు — మార్చలేరు లేదా తుడిచేయలేరు. పైన నమూనాలు తీయవచ్చు.", detailSummary: "క్లుప్తంగా", detailThemes: "అంశాలు",
    detailTranscript: "మీరు చెప్పినది", detailWin: "ఈరోజు గెలుపు", diagBackend: "సర్వర్",
    diagBlob: "చివరి రికార్డింగ్", diagDown: "దొరకడం లేదు", diagError: "చివరి తప్పు",
    diagMime: "రికార్డింగ్ రూపం", diagNone: "ఏమీ లేదు", diagNotYet: "ఇంకా లేదు",
    diagOk: "దొరుకుతోంది", diagPermission: "మైక్ అనుమతి", diagStatus: "చివరి జవాబు",
    diagTitle: "మైక్ తనిఖీ", docDesc: "ఈరోజు — మీ రోజు చెప్పండి, మీ భాషలో. ఏ భారతీయ భాషలోనైనా గొంతు డైరీ.", docTitle: "ఈరోజు — మీ రోజు చెప్పండి, మీ భాషలో",
    durationSec: "{n} సెకన్లు మాట్లాడారు", editBtn: "మార్చండి", editCancel: "రద్దు చేయండి",
    editDone: "నమోదు మార్చబడింది.", editSave: "దాచండి", editTextLabel: "నమోదు వచనం",
    editTitleLabel: "శీర్షిక", emptyMicAction: "ఒక నిమిషం మాట్లాడండి", entrySaved: "నమోదు దాచబడింది. బాగుంది!",
    editConflict: "ఈ నమోదు వేరొకచోట మార్చబడింది. మీ ముసాయిదా పైనే ఉంది. మళ్లీ దాచే ముందు దాచిన నమోదుతో పోల్చండి.",
    editLatest: "తాజాగా దాచిన నమోదు",
    editKeepDraft: "నా ముసాయిదాను ఉంచండి",
    editUseSaved: "దాచిన నమోదును వాడండి",
    editDiscard: "దాచని మార్పులను వదిలేయాలా?",
    editReload: "ముసాయిదాను కాపీ చేసి దాచే ముందు Aajని మళ్లీ లోడ్ చేయండి. ఈ వెర్షన్‌లో సురక్షితంగా మార్చలేరు.",
    exportBody: "అన్ని నమోదులు డౌన్‌లోడ్ చేయండి. లాక్-ఇన్ లేదు.", exportDone: "డౌన్‌లోడ్ మొదలైంది.", exportJson: "JSON డౌన్‌లోడ్",
    exportMd: "Markdown డౌన్‌లోడ్", exportPdf: "PDF / ముద్రించండి", exportTitle: "మీ డైరీ, మీ చేతిలో",
    footerLine: "ఈరోజు · Saaras వింటుంది · Dictate శుభ్రం చేస్తుంది · Document AI పేజీ చదువుతుంది · sarvam-105b + Prism అర్థం చేసుకుంటాయి · Bulbul చదువుతుంది · Mayura అనువదిస్తుంది", genericError: "ఏదో తప్పు జరిగింది. మళ్లీ ప్రయత్నించండి.", greetAfternoon: "నమస్కారం",
    greetEvening: "శుభ సాయంత్రం", greetMorning: "శుభోదయం", greetNight: "చాలా రాత్రయింది",
    greetSub: "ఈరోజు ఎలా గడిచింది?", heroLede: "ఒక నిమిషం, ఏ భాష అయినా — మాట్లాడినట్టే.", i18nNote: "ఇంటర్‌ఫేస్ అనువాదం ముసాయిదా — మాతృభాషా తనిఖీ మిగిలి ఉంది. మీ మాట అలాగే ఉంటుంది.",
    insightsTitle: "మీ రోజుల చూపు", installBtn: "ఈరోజు ఇన్‌స్టాల్ చేయండి", installHint: "ఫోన్‌లో: బ్రౌజర్ మెనూ నుండి “Add to Home Screen” ఎంచుకోండి.",
    interrupted: "రికార్డింగ్ ఆగింది — చెప్పినది దాస్తున్నాం…", langAria: "భాష ఎంచుకోండి", languagesTitle: "మీరు ఏ భాషలో మాట్లాడతారు?",
    legendMid: "మిశ్రమం", legendNeg: "భారమైన రోజు", legendPos: "మంచి మనస్థితి",
    legendSample: "నమూనా", letterEmpty: "ఇంకా లేఖ లేదు. ఇప్పుడే రాయండి — నమూనాలతో ఇది చూపు; మీ నమోదుల తర్వాత ఇది మీది.", letterGen: "నా లేఖ రాయండి",
    letterLangAuto: "స్వయం (నా నమోదులు)", letterLangLabel: "లేఖ భాష", letterLocal: "సర్వర్ దొరకడం లేదు, అందుకే ఈ లేఖ మీ నమోదుల నుండి ఇక్కడే చేశాం.",
    letterMakeNow: "అయినా ఇప్పుడే లేఖ చేయండి", letterMeta: "{n} నమోదుల నుండి · ఈ వారం", letterNoAudio: "ఈసారి శబ్దం రాలేదు — లేఖ చదవవచ్చు.",
    letterNotEnough: "ఈ వారం ఇంకా సరిపడా నమోదులు లేవు (కనీసం 2). ఒకటి రెండు రోజులు మాట్లాడండి, లేఖ మరింత మీలా అనిపిస్తుంది.", letterPause: "⏸ ఆపండి", letterPlay: "▶ వినండి",
    letterRegen: "మళ్లీ రాయండి", letterRetry: "మళ్లీ ప్రయత్నించండి", letterSeekAria: "వినే పురోగతి",
    letterTitle: "మీ వారం లేఖ", letterWriting: "లేఖ రాస్తున్నాం…", localTag: "ఈ పరికరంలో",
    mergeBody: "“అమ్మ” మరియు “మమ్మీ” ఒకరే అయితే కలపండి — అన్ని నమోదుల్లో ఒకే పేరు ఉంటుంది.", mergeBtn: "కలపండి", mergeChoose: "పేరు ఎంచుకోండి",
    mergeConfirm: "{from} ను {to} లో కలపాలా? మళ్లీ నొక్కండి", mergeDone: "“{from}” ఇప్పుడు “{to}” లో కలిసింది.", mergeFrom: "ఈ పేరు",
    mergeSame: "రెండు వేరే పేర్లు ఎంచుకోండి.", mergeTitle: "ఒకే మనిషి, రెండు పేర్లా?", mergeTo: "దీనిలో కలపండి",
    micAria: "మాట్లాడటానికి నొక్కండి", micConsent: "మీ గొంతు రాయబడుతుంది, దాచబడదు.", micDenied: "మైక్ అనుమతి దొరకలేదు. బ్రౌజర్ సెట్టింగుల్లో మైక్ ఆన్ చేయండి, లేదా రాసి నమోదు చేయండి.",
    micProcessing: "విని రాస్తున్నాం…", micStop: "ఆపడానికి నొక్కండి", micTap: "నొక్కి మాట్లాడండి",
    moodDown: "భారం", moodEmpty: "కొన్ని నమోదుల తర్వాత ఇక్కడ మనస్థితి గ్రాఫ్ కనిపిస్తుంది.", moodLegend: "ప్రతి చుక్క ఒక రోజు — పైన అంటే మంచి మనస్థితి.",
    moodTitle: "మనస్థితి గ్రాఫ్", moodUp: "బాగుంది", mood_calm: "ప్రశాంతం",
    mood_happy: "సంతోషం", mood_mixed: "మిశ్రమం", mood_sad: "బాధ",
    mood_stressed: "ఒత్తిడి", mood_tired: "అలసట", navAria: "ప్రధానం",
    navCalendar: "క్యాలెండర్", navInsights: "చూపు", navLetter: "లేఖ",
    navToday: "ఈరోజు", noAudio: "శబ్దం వినిపించలేదు — కొంచెం ఎక్కువసేపు మాట్లాడి మళ్లీ ప్రయత్నించండి.", noEntriesYet: "మీ సొంత నమోదులు ఇంకా లేవు. ఈరాత్రి ఒక నిమిషం మాట్లాడండి, తర్వాత అడగండి.",
    noKey: "ప్రత్యక్ష గొంతు ఇంకా మొదలవలేదు. నమూనాలు చూడండి, లేదా రాసి నమోదు చేయండి.", noMic: "ఈ బ్రౌజర్‌లో మైక్ లేదు. కింద రాసి నమోదు చేయండి.", offlineGenerationConfirm: "కొన్ని నమోదులు డైరీ స్థితి తనిఖీకి ముందు దాచబడ్డాయి. అవి 'అన్నీ తుడిచేయండి' కంటే ముందువి కావచ్చు. వాటిని ప్రస్తుత డైరీలోకి తిరిగి తెచ్చి పంపాలా?",
    onThisDayFallback: "మీ జ్ఞాపకాలు ఇక్కడికి తిరిగి వస్తాయి", onThisDayFallbackBody: "కొన్ని రోజులు మాట్లాడండి — తర్వాత పాత నమోదులు ఈ రోజున ఇక్కడ కనిపిస్తాయి, ఒక వారం క్రితం మాటలా.", onThisDayMonth: "ఒక నెల క్రితం ఈ రోజున · {date}",
    onThisDayTitle: "ఈ రోజున, ముందు", onThisDayWeek: "ఒక వారం క్రితం ఈ రోజున · {date}", onThisDayYear: "గత ఏడాది ఈ రోజున · {date}",
    onboard1Body: "రాత్రి ఒక నిమిషం, మాట్లాడినట్టే.", onboard1Title: "ఏ భాషలోనైనా మాట్లాడండి", onboard2Body: "అమ్మతో చివరిసారి ఎప్పుడు మాట్లాడాను? మీ నమోదుల నుండి జవాబు.",
    onboard2Title: "మీ జీవితాన్ని అడగండి", onboard3Body: "మీ వారం, లేఖగా మరియు గొంతుగా.", onboard3Title: "ఆదివారం లేఖ",
    pendingKept: "రికార్డింగ్ ఈ పరికరంలో ఉంచబడింది — మళ్లీ పంపవచ్చు.", peopleEmpty: "నమోదుల్లో పేర్లు వస్తే ఇక్కడ కనిపిస్తాయి.", peopleTitle: "మీ కథల్లోని మనుషులు",
    personBack: "← వెనక్కి", personEmpty: "ఈ పేరు ఇంకా ఏ నమోదులోనూ లేదు.", personEmptyBody: "మాట్లాడేటప్పుడు ఈ పేరు చెబితే, వారి అన్ని జ్ఞాపకాలు ఇక్కడ చేరతాయి.",
    personFirst: "మొదట {date}", personLast: "చివరగా {date}", personMentionOne: "1 నమోదులో",
    personMentions: "{n} నమోదుల్లో", personOpen: "నమోదు తెరవండి", personOwnNote: "మీ సొంత నమోదుల నుండి.",
    personSampleNote: "ఇవి నమూనా నమోదులు — మీ సొంత నమోదుల్లో ఈ పేరు ఇంకా రాలేదు.", personSampleSection: "నమూనా నమోదుల్లో", personTimeline: "మీ కథల్లో {name}",
    personView: "{name} ను చూడండి", printDiaryTitle: "ఈరోజు — మీ డైరీ", printLetterTitle: "ఈరోజు — వారపు లేఖ",
    privacyAccept: "అర్థమైంది, మొదలుపెడదాం", privacyBody: "<p>మీరు మాట్లాడేది లేదా రాసేది <strong>Sarvam</strong> కు వెళ్తుంది — గొంతు నుండి వచనం (Saaras), అవగాహన (sarvam-105b), లేఖ చదవడం (Bulbul), అనువాదం (Mayura) కోసం. శుభ్రమైన కాపీ కోసం Dictate, మూడ్ రెండో అభిప్రాయం కోసం Prism వాడతాం. చేతిరాత పేజీ ఫోటో చదవడానికి Document AI కు వెళ్తుంది; Aaj చిత్రాన్ని దాచదు, Sarvam Document AI డేటాను 8 రోజుల వరకు ఉంచుతుంది.</p><p>గొంతు సర్వర్‌లో దాచబడదు. పంపడం విఫలమైతే, రికార్డింగ్ ఈ బ్రౌజర్‌లో (IndexedDB) రాయబడే వరకు ఉంటుంది, తర్వాత తుడిచేస్తాం. నమోదు వచనం ఈ పరికర అనామక ఐడి కింద సర్వర్‌లో ఉంటుంది — ఖాతా లేదు, పేరు లేదు. సెట్టింగుల్లో ఎప్పుడైనా ఎగుమతి చేయండి లేదా తుడిచేయండి.</p><p>నమూనా నమోదులు స్పష్టంగా గుర్తించబడ్డాయి; అవి మీవి కావు.</p>", privacyBrowse: "ముందు నమూనాలు చూడండి",
    privacyEyebrow: "మొదలుపెట్టే ముందు", privacyLink: "గోప్యత", privacyTitle: "మీ గొంతు ఎక్కడికి వెళ్తుంది?",
    promptLabel: "ఈరోజు ప్రశ్న", promptNext: "మరో ప్రశ్న", quoteTapHint: "ట్యాగ్ నొక్కండి, మీ మూల మాటలు కనిపిస్తాయి",
    rateLimited: "ఈరోజు ప్రత్యక్ష పరిమితి ముగిసింది. రాసిన నమోదులు పనిచేస్తాయి; గొంతు రేపు మళ్లీ.", recoveryBad: "ఈ కోడ్ సరిగా లేదనిపిస్తోంది.", recoveryBody: "ఈ కోడ్ భద్రంగా ఉంచండి. కొత్త బ్రౌజర్‌లో సెట్టింగుల్లో అతికిస్తే ఈ డైరీ తిరిగి వస్తుంది. కోడ్ ఉన్నవారు డైరీ తెరవవచ్చు — పాస్‌వర్డ్‌లా ఉంచండి.",
    recoveryCopied: "కోడ్ కాపీ అయింది.", recoveryCopy: "కాపీ చేయండి", recoveryImportPh: "రికవరీ కోడ్ అతికించండి",
    recoveryRestore: "తిరిగి తెచ్చుకోండి", recoveryTitle: "రికవరీ కోడ్", reminderBody: "రోజు చెప్పడానికి తేలికైన సూచన. ఈరోజు తెరిచి ఉన్నప్పుడు లేదా ఇన్‌స్టాల్ అయినప్పుడు పనిచేస్తుంది.",
    reminderDenied: "నోటిఫికేషన్ అనుమతి ఇవ్వలేదు.", reminderDisable: "ఆఫ్ చేయండి", reminderEnable: "ఆన్ చేయండి",
    reminderNotifBody: "ఒక నిమిషం, మీ భాషలో — ఈరోజు వింటోంది.", reminderNotifTitle: "మీ రోజు చెప్పండి", reminderOff: "గుర్తు ఆఫ్‌లో ఉంది.",
    reminderOn: "{time} కు గుర్తు ఆన్‌లో ఉంది.", reminderTimeAria: "గుర్తు సమయం", reminderTitle: "రాత్రి గుర్తు",
    reminderUnsupported: "ఈ బ్రౌజర్‌లో నోటిఫికేషన్లు లేవు.", resurfaceWhen: "{n} రోజుల క్రితం · {date}", resurfaceYesterday: "నిన్న · {date}",
    retry: "మళ్లీ ప్రయత్నించండి", retryPending: "రికార్డింగ్ మళ్లీ పంపండి", sampleBadge: "నమూనా నమోదులు",
    sampleBarTitle: "ఇవి నమూనా నమోదులు", sampleChip: "{n} నమూనా నమోదులు", sampleCleared: "నమూనాలు తీశాం. ఇప్పుడు ఈ డైరీ మీదే మాత్రమే.",
    samplePreview: "నమూనా నమోదుల చూపు — మీ లెక్క మొదటి నమోదు నుండి మొదలవుతుంది.", sampleTag: "నమూనా", saveEntry: "దాచండి",
    savedOnPhone: "ఫోన్‌లో దాచబడింది", saving: "దాస్తున్నాం…", searchBtn: "వెతకండి",
    searchClear: "తుడిచేయండి", searchLabel: "నమోదులు వెతకండి", searchPlaceholder: "వెతకండి — మనిషి, చోటు, క్షణం…",
    settingsTitle: "సెట్టింగులు", shareBtn: "కార్డు పంచుకోండి", shareCanvasAria: "లేఖ కార్డు ముందస్తు చూపు",
    shareCardFooter: "మీ రోజు చెప్పండి, మీ భాషలో", shareCardKicker: "ఈరోజు · వారపు లేఖ", shareDone: "కార్డు సిద్ధం.",
    shareDownload: "PNG డౌన్‌లోడ్ చేయండి", shareFailed: "కార్డు చేయలేకపోయాం. మళ్లీ ప్రయత్నించండి.", shareHideNames: "పేర్లు దాచండి",
    sharePickLine: "ఏ వరుస పంచుకోవాలనుకుంటున్నారు?", sharePreviewNote: "సరిగ్గా ఈ కార్డే పంచుకోబడుతుంది — మరేదీ కాదు. ఏదీ స్వయంగా పోస్ట్ కాదు.", shareShare: "పంచుకోండి…",
    shareTitle: "లేఖ కార్డు చేయండి", showOriginal: "మూలం చూపించండి", skip: "డైరీకి వెళ్లండి",
    statDays: "మాట్లాడిన రోజులు", statStreak: "రోజుల వరుస", statTotal: "మొత్తం నమోదులు",
    stepListening: "వింటున్నాం", stepSaved: "దాచబడింది", stepUnderstanding: "అర్థం చేసుకుంటున్నాం",
    streakLabel: "రోజుల వరుస", syncFailedTag: "పంపడం విఫలం", syncFailedToast: "కొన్ని ఆఫ్‌లైన్ నమోదులు సర్వర్‌లో దాచబడలేదు — తెరిచి మార్చండి లేదా మళ్లీ పంపండి.",
    syncRetryBtn: "మళ్లీ పంపండి", synced: "దాచబడింది", syncing: "పంపుతున్నాం…",
    themeAuto: "థీమ్: స్వయం", themeDark: "థీమ్: చీకటి", themeLight: "థీమ్: వెలుగు",
    themesEmpty: "నమోదుల్లో అంశాలు వస్తే ఇక్కడ కనిపిస్తాయి.", themesTitle: "మళ్లీ మళ్లీ వచ్చే అంశాలు", toastClose: "మూయండి",
    todayEmpty: "ఈరోజు ఇంకా ఏమీ లేదు. పైన మైక్ నొక్కి మాట్లాడటం మొదలుపెట్టండి.", todayEntriesTitle: "ఈరోజు ఏం చెప్పారు?", totalChip: "మొత్తం {n} నమోదులు",
    totalChipOne: "మొత్తం 1 నమోదు", translateReadIn: "{lang} లో చదవండి", translateToEn: "English లో చదవండి",
    translateToGu: "గుజరాతీలో చదవండి", translating: "అనువదిస్తున్నాం…", translationLabel: "అనువాదం",
    typedEmpty: "ముందు ఏదైనా రాయండి, తర్వాత దాచండి.", typedLabel: "లేదా ఇక్కడ రాయండి:", typedPlaceholder: "ఈరోజు ఏం జరిగింది? మాట్లాడినట్టు రాయండి…",
    dictateBtn: "శుభ్రమైన కాపీ చెప్పండి (30 సెకన్లు)", dictateStop: "ఆపండి",
    dictateHint: "చిన్న నోట్ చెప్పండి — మీ ఖచ్చితమైన మాటలు దాచబడతాయి, శుభ్రమైన కాపీ పక్కనే ఉంటుంది.", dictateProcessing: "శుభ్రమైన కాపీ తయారుచేస్తున్నాం…",
    dictateNote: "పైన పెట్టెలో మీ ఖచ్చితమైన మాటలు ఉన్నాయి — అవే దాచబడతాయి. శుభ్రమైన కాపీ పక్కనే ఉంటుంది, అసలు మాటలు మారవు.", dictateDegraded: "ఈసారి శుభ్రమైన కాపీ తయారవలేదు, అందుకే అసలు మాటలే చూపించాం.",
    dictateCorrections: "పేర్లు సరిచేశాం:", cleanCopyLabel: "శుభ్రమైన కాపీ",
    verbatimLabel: "ఖచ్చితమైన మాటలు", photoBtn: "చేతిరాత పేజీ ఫోటో తీయండి",
    photoLangAria: "పేజీ భాష", photoPrivacy: "ఫోటో చేతిరాత చదవడానికి Sarvam Document AI కు వెళ్తుంది. Aaj చిత్రాన్ని దాచదు; Sarvam Document AI డేటాను 8 రోజుల వరకు ఉంచుతుంది. ఏదైనా దాచే ముందు మీరు వచనాన్ని తనిఖీ చేసి మార్చవచ్చు.",
    photoReading: "పేజీ చదువుతున్నాం…", photoPreviewLabel: "మేము చదివింది — తనిఖీ చేసి మార్చండి",
    photoPartial: "పేజీలో కొంత భాగమే చదివి ఉండవచ్చు — దాచే ముందు జాగ్రత్తగా తనిఖీ చేయండి.", photoConfirm: "ఈ నమోదును దాచండి",
    photoDiscard: "వదిలేయండి", photoTooBig: "ఫోటో 8MB కంటే పెద్దది. దగ్గరగా, నేరుగా మళ్లీ తీయండి.",
    photoType: "JPEG లేదా PNG ఫోటో మాత్రమే నడుస్తుంది.", sourcePhoto: "ఫోటో నుండి",
    sourceDictate: "Dictate",
    typedToggle: "రాయాలనుకుంటున్నారా?", voiceBody: "ఆదివారం లేఖ ఎవరు చదువుతారు?", voiceChosen: "గొంతు దాచబడింది.",
    voiceFailed: "గొంతు వినలేకపోయాం. మళ్లీ ప్రయత్నించండి.", voicePreview: "వినండి", voiceTitle: "లేఖ గొంతు",
    weeklyInsightBody: "ఈ వారం {d} రోజుల్లో {n} సార్లు మాట్లాడారు.", weeklyInsightLightest: "అత్యంత తేలికైన రోజు {date}.", weeklyInsightPerson: "{name} {k} నమోదుల్లో వచ్చారు.",
    weeklyInsightSample: "నమూనా నమోదుల నుండి చూపు.", weeklyInsightTitle: "ఈ వారం, ఒక వరుసలో",
  },
  kn: {
    askBtn: "ಕೇಳಿ", askEmpty: "ಮೊದಲು ಪ್ರಶ್ನೆ ಬರೆಯಿರಿ ಅಥವಾ ಹೇಳಿ.", askEx1: "ಈ ವಾರದ ಅತ್ಯುತ್ತಮ ವಿಷಯ ಯಾವುದು?",
    askEx2: "ಕೊನೆಯ ಬಾರಿ ಯಾವಾಗ ಸುಸ್ತು ಅನಿಸಿತು?", askEx3: "ನಾಳೆಗಾಗಿ ಏನು ನಿರ್ಧರಿಸಿದೆ?", askFrom: "ಈ ದಾಖಲೆಗಳಿಂದ:",
    askLabel: "ನಿಮ್ಮ ಪ್ರಶ್ನೆ", askLocal: "ಸರ್ವರ್ ಸಿಗುತ್ತಿಲ್ಲ — ಈ ಉತ್ತರವನ್ನು ನಿಮ್ಮ ದಾಖಲೆಗಳನ್ನು ಹುಡುಕಿ ಕೊಟ್ಟಿದ್ದೇವೆ.", askMic: "ಮಾತನಾಡಿ ಕೇಳಿ",
    askNoMatch: "ಹೊಂದುವ ಭಾಗ ಸಿಗಲಿಲ್ಲ. ಬೇರೆ ಪದಗಳು ಅಥವಾ ದಿನಾಂಕವನ್ನು ಪ್ರಯತ್ನಿಸಿ.", askPlaceholder: "ಉದಾ. ಈ ವಾರದ ಅತ್ಯುತ್ತಮ ವಿಷಯ ಯಾವುದು?", askRetry: "ಮತ್ತೆ ಕೇಳಿ",
    askThinking: "ದಾಖಲೆಗಳನ್ನು ಹುಡುಕುತ್ತಿದ್ದೇವೆ…", askTitle: "“ನಾನು ಯಾವಾಗ ಹೇಳಿದೆ…?”", audioFailed: "ಧ್ವನಿ ಕಳಿಸುವಲ್ಲಿ ತೊಂದರೆ. ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ, ಅಥವಾ ಬರೆದು ದಾಖಲೆ ಮಾಡಿ.",
    backendDown: "ಸರ್ವರ್ ಸಿಗುತ್ತಿಲ್ಲ. ಮಾದರಿ ಮತ್ತು ಈ ಸಾಧನದ ದಾಖಲೆಗಳನ್ನು ತೋರಿಸುತ್ತಿದ್ದೇವೆ — ಬರೆದ ದಾಖಲೆಗಳು ಇಲ್ಲಿ ಉಳಿಯುತ್ತವೆ.", brandAria: "ಇಂದು — ಮುಖಪುಟ", brandName: "ಇಂದು",
    calAllTitle: "ಎಲ್ಲಾ ದಾಖಲೆಗಳು", calDayTitle: "{date} ದಾಖಲೆಗಳು", calEmptyAll: "ಇನ್ನೂ ದಾಖಲೆಗಳಿಲ್ಲ. ಇಂದಿನ ಪುಟದಲ್ಲಿ ಮಾತನಾಡಿ ಆರಂಭಿಸಿ.",
    calEmptyDay: "ಈ ದಿನ ದಾಖಲೆ ಇಲ್ಲ.", calEmptySearch: "“{q}” ಗೆ ಏನೂ ಸಿಗಲಿಲ್ಲ. ಬೇರೆ ಪದ ಪ್ರಯತ್ನಿಸಿ.", calNext: "ಮುಂದಿನ ತಿಂಗಳು",
    calPrev: "ಹಿಂದಿನ ತಿಂಗಳು", calSearchTitle: "“{q}” ಗೆ {n} ದಾಖಲೆಗಳು", calSearchTitleOne: "“{q}” ಗೆ 1 ದಾಖಲೆ",
    calShowAll: "ಎಲ್ಲಾ ದಾಖಲೆಗಳು", calToday: "ಇಂದು", calendarTitle: "ದಿನದಿಂದ ದಿನಕ್ಕೆ",
    clearSample: "ಮಾದರಿಗಳನ್ನು ತೆಗೆಯಿರಿ", clearSampleArm: "ನಿಜವಾಗಿಯೂ ಮಾದರಿಗಳನ್ನು ತೆಗೆಯಬೇಕೆ? ಮತ್ತೆ ಒತ್ತಿ", close: "ಮುಚ್ಚಿ",
    dangerBody: "ನಿಮ್ಮ ಎಲ್ಲಾ ದಾಖಲೆಗಳು ಶಾಶ್ವತವಾಗಿ ಹೋಗುತ್ತವೆ. ಮಾದರಿ ದಾಖಲೆಗಳಿಗೆ ಏನೂ ಆಗುವುದಿಲ್ಲ.", dangerTitle: "ಎಲ್ಲವನ್ನೂ ಅಳಿಸಬೇಕೆ?", deleteAll: "ನನ್ನ ಎಲ್ಲಾ ದಾಖಲೆಗಳನ್ನು ಅಳಿಸಿ",
    deleteAllArm: "ನಿಜವಾಗಿಯೂ? ಅಳಿಸಲು ಮತ್ತೆ ಒತ್ತಿ", deleteAllDone: "ನಿಮ್ಮ ಎಲ್ಲಾ ದಾಖಲೆಗಳು ಅಳಿಸಿದ್ದೇವೆ.", deleteAllFailed: "ಎಲ್ಲಾ ದಾಖಲೆಗಳನ್ನು ಅಳಿಸಲು ಆಗಲಿಲ್ಲ. ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.",
    deleteArm: "ನಿಜವಾಗಿಯೂ ಅಳಿಸಬೇಕೆ? ಮತ್ತೆ ಒತ್ತಿ", deleteBtn: "ಅಳಿಸಿ", deleteDone: "ದಾಖಲೆ ಅಳಿಸಿದ್ದೇವೆ.",
    detailIntention: "ನಾಳಿನ ಉದ್ದೇಶ", detailLocalNote: "ಈ ದಾಖಲೆ ಈ ಸಾಧನದಲ್ಲಿ ಮಾತ್ರ ಇದೆ (ಸರ್ವರ್‌ಗೆ ಕಳಿಸಬೇಕು).", detailPeople: "ಜನರು",
    detailSampleNote: "ಇದು ಮಾದರಿ ದಾಖಲೆ — ಬದಲಾಯಿಸಲು ಅಥವಾ ಅಳಿಸಲು ಆಗುವುದಿಲ್ಲ. ಮೇಲೆ ಮಾದರಿಗಳನ್ನು ತೆಗೆಯಬಹುದು.", detailSummary: "ಸಂಕ್ಷಿಪ್ತವಾಗಿ", detailThemes: "ವಿಷಯಗಳು",
    detailTranscript: "ನೀವು ಹೇಳಿದ್ದು", detailWin: "ಇಂದಿನ ಗೆಲುವು", diagBackend: "ಸರ್ವರ್",
    diagBlob: "ಕೊನೆಯ ರೆಕಾರ್ಡಿಂಗ್", diagDown: "ಸಿಗುತ್ತಿಲ್ಲ", diagError: "ಕೊನೆಯ ತಪ್ಪು",
    diagMime: "ರೆಕಾರ್ಡಿಂಗ್ ರೂಪ", diagNone: "ಏನೂ ಇಲ್ಲ", diagNotYet: "ಇನ್ನೂ ಇಲ್ಲ",
    diagOk: "ಸಿಗುತ್ತಿದೆ", diagPermission: "ಮೈಕ್ ಅನುಮತಿ", diagStatus: "ಕೊನೆಯ ಉತ್ತರ",
    diagTitle: "ಮೈಕ್ ಪರಿಶೀಲನೆ", docDesc: "ಇಂದು — ನಿಮ್ಮ ದಿನ ಹೇಳಿ, ನಿಮ್ಮ ಭಾಷೆಯಲ್ಲಿ. ಯಾವುದೇ ಭಾರತೀಯ ಭಾಷೆಯಲ್ಲಿ ಧ್ವನಿ ದಿನಚರಿ.", docTitle: "ಇಂದು — ನಿಮ್ಮ ದಿನ ಹೇಳಿ, ನಿಮ್ಮ ಭಾಷೆಯಲ್ಲಿ",
    durationSec: "{n} ಸೆಕೆಂಡು ಮಾತನಾಡಿದಿರಿ", editBtn: "ಬದಲಾಯಿಸಿ", editCancel: "ರದ್ದುಮಾಡಿ",
    editDone: "ದಾಖಲೆ ಬದಲಾಯಿತು.", editSave: "ಉಳಿಸಿ", editTextLabel: "ದಾಖಲೆಯ ಪಠ್ಯ",
    editTitleLabel: "ಶೀರ್ಷಿಕೆ", emptyMicAction: "ಒಂದು ನಿಮಿಷ ಮಾತನಾಡಿ", entrySaved: "ದಾಖಲೆ ಉಳಿಯಿತು. ಚೆನ್ನಾಗಿದೆ!",
    editConflict: "ಈ ದಾಖಲೆ ಬೇರೆಡೆ ಬದಲಾಗಿದೆ. ನಿಮ್ಮ ಕರಡು ಮೇಲೆಯೇ ಇದೆ. ಮತ್ತೆ ಉಳಿಸುವ ಮೊದಲು ಉಳಿಸಿದ ದಾಖಲೆಯೊಂದಿಗೆ ಹೋಲಿಸಿ.",
    editLatest: "ಇತ್ತೀಚೆಗೆ ಉಳಿಸಿದ ದಾಖಲೆ",
    editKeepDraft: "ನನ್ನ ಕರಡನ್ನು ಇಡಿ",
    editUseSaved: "ಉಳಿಸಿದ ದಾಖಲೆಯನ್ನು ಬಳಸಿ",
    editDiscard: "ಉಳಿಸದ ಬದಲಾವಣೆಗಳನ್ನು ತ್ಯಜಿಸಬೇಕೇ?",
    editReload: "ಕರಡನ್ನು ನಕಲಿಸಿ, ಉಳಿಸುವ ಮೊದಲು Aaj ಮತ್ತೆ ಲೋಡ್ ಮಾಡಿ. ಈ ಆವೃತ್ತಿಯಲ್ಲಿ ಸುರಕ್ಷಿತವಾಗಿ ತಿದ್ದಲಾಗುವುದಿಲ್ಲ.",
    exportBody: "ಎಲ್ಲಾ ದಾಖಲೆಗಳನ್ನು ಡೌನ್‌ಲೋಡ್ ಮಾಡಿ. ಲಾಕ್-ಇನ್ ಇಲ್ಲ.", exportDone: "ಡೌನ್‌ಲೋಡ್ ಆರಂಭವಾಯಿತು.", exportJson: "JSON ಡೌನ್‌ಲೋಡ್",
    exportMd: "Markdown ಡೌನ್‌ಲೋಡ್", exportPdf: "PDF / ಮುದ್ರಿಸಿ", exportTitle: "ನಿಮ್ಮ ದಿನಚರಿ, ನಿಮ್ಮ ಕೈಯಲ್ಲಿ",
    footerLine: "ಇಂದು · Saaras ಕೇಳುತ್ತದೆ · Dictate ಸ್ವಚ್ಛ ಮಾಡುತ್ತದೆ · Document AI ಪುಟ ಓದುತ್ತದೆ · sarvam-105b + Prism ಅರ್ಥಮಾಡಿಕೊಳ್ಳುತ್ತವೆ · Bulbul ಓದುತ್ತದೆ · Mayura ಅನುವಾದಿಸುತ್ತದೆ", genericError: "ಏನೋ ತಪ್ಪಾಯಿತು. ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.", greetAfternoon: "ನಮಸ್ಕಾರ",
    greetEvening: "ಶುಭ ಸಂಜೆ", greetMorning: "ಶುಭೋದಯ", greetNight: "ಬಹಳ ರಾತ್ರಿಯಾಯಿತು",
    greetSub: "ಇಂದಿನ ದಿನ ಹೇಗಿತ್ತು?", heroLede: "ಒಂದು ನಿಮಿಷ, ಯಾವ ಭಾಷೆಯಾದರೂ — ಮಾತನಾಡಿದಂತೆಯೇ.", i18nNote: "ಇಂಟರ್‌ಫೇಸ್ ಅನುವಾದ ಕರಡು — ಮಾತೃಭಾಷಾ ಪರಿಶೀಲನೆ ಬಾಕಿ ಇದೆ. ನಿಮ್ಮ ಮಾತು ಹಾಗೆಯೇ ಇರುತ್ತದೆ.",
    insightsTitle: "ನಿಮ್ಮ ದಿನಗಳ ನೋಟ", installBtn: "ಇಂದು ಇನ್‌ಸ್ಟಾಲ್ ಮಾಡಿ", installHint: "ಫೋನ್‌ನಲ್ಲಿ: ಬ್ರೌಸರ್ ಮೆನುವಿನಿಂದ “Add to Home Screen” ಆಯ್ಕೆಮಾಡಿ.",
    interrupted: "ರೆಕಾರ್ಡಿಂಗ್ ನಿಂತಿತು — ಹೇಳಿದ್ದನ್ನು ಉಳಿಸುತ್ತಿದ್ದೇವೆ…", langAria: "ಭಾಷೆ ಆಯ್ಕೆಮಾಡಿ", languagesTitle: "ಯಾವ ಭಾಷೆಯಲ್ಲಿ ಮಾತನಾಡುತ್ತೀರಿ?",
    legendMid: "ಮಿಶ್ರ", legendNeg: "ಭಾರವಾದ ದಿನ", legendPos: "ಒಳ್ಳೆಯ ಮನಸ್ಥಿತಿ",
    legendSample: "ಮಾದರಿ", letterEmpty: "ಇನ್ನೂ ಪತ್ರವಿಲ್ಲ. ಈಗಲೇ ಬರೆಯಿರಿ — ಮಾದರಿಗಳೊಂದಿಗೆ ಇದು ನೋಟ; ನಿಮ್ಮ ದಾಖಲೆಗಳ ನಂತರ ಇದು ನಿಮ್ಮದು.", letterGen: "ನನ್ನ ಪತ್ರ ಬರೆಯಿರಿ",
    letterLangAuto: "ಸ್ವಯಂ (ನನ್ನ ದಾಖಲೆಗಳು)", letterLangLabel: "ಪತ್ರದ ಭಾಷೆ", letterLocal: "ಸರ್ವರ್ ಸಿಗುತ್ತಿಲ್ಲ, ಆದ್ದರಿಂದ ಈ ಪತ್ರವನ್ನು ನಿಮ್ಮ ದಾಖಲೆಗಳಿಂದ ಇಲ್ಲೇ ಮಾಡಿದ್ದೇವೆ.",
    letterMakeNow: "ಆದರೂ ಈಗಲೇ ಪತ್ರ ಮಾಡಿ", letterMeta: "{n} ದಾಖಲೆಗಳಿಂದ · ಈ ವಾರ", letterNoAudio: "ಈ ಬಾರಿ ಧ್ವನಿ ಬರಲಿಲ್ಲ — ಪತ್ರ ಓದಬಹುದು.",
    letterNotEnough: "ಈ ವಾರ ಇನ್ನೂ ಸಾಕಷ್ಟು ದಾಖಲೆಗಳಿಲ್ಲ (ಕನಿಷ್ಠ 2). ಒಂದೆರಡು ದಿನ ಮಾತನಾಡಿ, ಪತ್ರ ಇನ್ನಷ್ಟು ನಿಮ್ಮಂತೆ ಅನಿಸುತ್ತದೆ.", letterPause: "⏸ ನಿಲ್ಲಿಸಿ", letterPlay: "▶ ಕೇಳಿ",
    letterRegen: "ಮತ್ತೆ ಬರೆಯಿರಿ", letterRetry: "ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ", letterSeekAria: "ಕೇಳುವ ಪ್ರಗತಿ",
    letterTitle: "ನಿಮ್ಮ ವಾರದ ಪತ್ರ", letterWriting: "ಪತ್ರ ಬರೆಯುತ್ತಿದ್ದೇವೆ…", localTag: "ಈ ಸಾಧನದಲ್ಲಿ",
    mergeBody: "“ಅಮ್ಮ” ಮತ್ತು “ಮಮ್ಮಿ” ಒಬ್ಬರೇ ಆದರೆ ಸೇರಿಸಿ — ಎಲ್ಲಾ ದಾಖಲೆಗಳಲ್ಲಿ ಒಂದೇ ಹೆಸರು ಇರುತ್ತದೆ.", mergeBtn: "ಸೇರಿಸಿ", mergeChoose: "ಹೆಸರು ಆಯ್ಕೆಮಾಡಿ",
    mergeConfirm: "{from} ಅನ್ನು {to} ನಲ್ಲಿ ಸೇರಿಸಬೇಕೆ? ಮತ್ತೆ ಒತ್ತಿ", mergeDone: "“{from}” ಈಗ “{to}” ನಲ್ಲಿ ಸೇರಿದೆ.", mergeFrom: "ಈ ಹೆಸರು",
    mergeSame: "ಎರಡು ಬೇರೆ ಹೆಸರುಗಳನ್ನು ಆಯ್ಕೆಮಾಡಿ.", mergeTitle: "ಒಬ್ಬರೇ ವ್ಯಕ್ತಿ, ಎರಡು ಹೆಸರುಗಳೇ?", mergeTo: "ಇದರಲ್ಲಿ ಸೇರಿಸಿ",
    micAria: "ಮಾತನಾಡಲು ಒತ್ತಿ", micConsent: "ನಿಮ್ಮ ಧ್ವನಿ ಬರೆಯಲಾಗುತ್ತದೆ, ಇಡಲಾಗುವುದಿಲ್ಲ.", micDenied: "ಮೈಕ್ ಅನುಮತಿ ಸಿಗಲಿಲ್ಲ. ಬ್ರೌಸರ್ ಸೆಟ್ಟಿಂಗ್‌ಗಳಲ್ಲಿ ಮೈಕ್ ಆನ್ ಮಾಡಿ, ಅಥವಾ ಬರೆದು ದಾಖಲೆ ಮಾಡಿ.",
    micProcessing: "ಕೇಳಿ ಬರೆಯುತ್ತಿದ್ದೇವೆ…", micStop: "ನಿಲ್ಲಿಸಲು ಒತ್ತಿ", micTap: "ಒತ್ತಿ ಮಾತನಾಡಿ",
    moodDown: "ಭಾರ", moodEmpty: "ಕೆಲವು ದಾಖಲೆಗಳ ನಂತರ ಇಲ್ಲಿ ಮನಸ್ಥಿತಿ ಗ್ರಾಫ್ ಕಾಣಿಸುತ್ತದೆ.", moodLegend: "ಪ್ರತಿ ಚುಕ್ಕಿ ಒಂದು ದಿನ — ಎತ್ತರ ಎಂದರೆ ಒಳ್ಳೆಯ ಮನಸ್ಥಿತಿ.",
    moodTitle: "ಮನಸ್ಥಿತಿ ಗ್ರಾಫ್", moodUp: "ಚೆನ್ನಾಗಿದೆ", mood_calm: "ಶಾಂತ",
    mood_happy: "ಸಂತೋಷ", mood_mixed: "ಮಿಶ್ರ", mood_sad: "ದುಃಖ",
    mood_stressed: "ಒತ್ತಡ", mood_tired: "ಸುಸ್ತು", navAria: "ಮುಖ್ಯ",
    navCalendar: "ಕ್ಯಾಲೆಂಡರ್", navInsights: "ನೋಟ", navLetter: "ಪತ್ರ",
    navToday: "ಇಂದು", noAudio: "ಧ್ವನಿ ಕೇಳಿಸಲಿಲ್ಲ — ಸ್ವಲ್ಪ ಹೆಚ್ಚು ಹೊತ್ತು ಮಾತನಾಡಿ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.", noEntriesYet: "ನಿಮ್ಮ ಸ್ವಂತ ದಾಖಲೆಗಳು ಇನ್ನೂ ಇಲ್ಲ. ಇಂದು ರಾತ್ರಿ ಒಂದು ನಿಮಿಷ ಮಾತನಾಡಿ, ನಂತರ ಕೇಳಿ.",
    noKey: "ನೇರ ಧ್ವನಿ ಇನ್ನೂ ಆರಂಭವಾಗಿಲ್ಲ. ಮಾದರಿಗಳನ್ನು ನೋಡಿ, ಅಥವಾ ಬರೆದು ದಾಖಲೆ ಮಾಡಿ.", noMic: "ಈ ಬ್ರೌಸರ್‌ನಲ್ಲಿ ಮೈಕ್ ಇಲ್ಲ. ಕೆಳಗೆ ಬರೆದು ದಾಖಲೆ ಮಾಡಿ.", offlineGenerationConfirm: "ಕೆಲವು ದಾಖಲೆಗಳು ದಿನಚರಿ ಸ್ಥಿತಿ ಪರಿಶೀಲನೆಗೆ ಮೊದಲು ಉಳಿಸಲ್ಪಟ್ಟವು. ಅವು 'ಎಲ್ಲವನ್ನೂ ಅಳಿಸಿ' ಗಿಂತ ಮೊದಲಿನವಾಗಿರಬಹುದು. ಅವುಗಳನ್ನು ಪ್ರಸ್ತುತ ದಿನಚರಿಗೆ ಮರಳಿ ತಂದು ಕಳಿಸಬೇಕೆ?",
    onThisDayFallback: "ನಿಮ್ಮ ನೆನಪುಗಳು ಇಲ್ಲಿಗೆ ಮರಳುತ್ತವೆ", onThisDayFallbackBody: "ಕೆಲವು ದಿನ ಮಾತನಾಡಿ — ನಂತರ ಹಳೆಯ ದಾಖಲೆಗಳು ಈ ದಿನ ಇಲ್ಲಿ ಕಾಣಿಸುತ್ತವೆ, ಒಂದು ವಾರದ ಹಿಂದಿನ ಮಾತಿನಂತೆ.", onThisDayMonth: "ಒಂದು ತಿಂಗಳ ಹಿಂದೆ ಈ ದಿನ · {date}",
    onThisDayTitle: "ಈ ದಿನ, ಮೊದಲು", onThisDayWeek: "ಒಂದು ವಾರದ ಹಿಂದೆ ಈ ದಿನ · {date}", onThisDayYear: "ಕಳೆದ ವರ್ಷ ಈ ದಿನ · {date}",
    onboard1Body: "ರಾತ್ರಿ ಒಂದು ನಿಮಿಷ, ಮಾತನಾಡಿದಂತೆಯೇ.", onboard1Title: "ಯಾವ ಭಾಷೆಯಲ್ಲಾದರೂ ಮಾತನಾಡಿ", onboard2Body: "ಅಮ್ಮನ ಜೊತೆ ಕೊನೆಯ ಬಾರಿ ಯಾವಾಗ ಮಾತನಾಡಿದೆ? ನಿಮ್ಮ ದಾಖಲೆಗಳಿಂದ ಉತ್ತರ.",
    onboard2Title: "ನಿಮ್ಮ ಜೀವನವನ್ನು ಕೇಳಿ", onboard3Body: "ನಿಮ್ಮ ವಾರ, ಪತ್ರವಾಗಿ ಮತ್ತು ಧ್ವನಿಯಾಗಿ.", onboard3Title: "ಭಾನುವಾರದ ಪತ್ರ",
    pendingKept: "ರೆಕಾರ್ಡಿಂಗ್ ಈ ಸಾಧನದಲ್ಲಿ ಇಡಲಾಗಿದೆ — ಮತ್ತೆ ಕಳಿಸಬಹುದು.", peopleEmpty: "ದಾಖಲೆಗಳಲ್ಲಿ ಹೆಸರುಗಳು ಬಂದರೆ ಇಲ್ಲಿ ಕಾಣಿಸುತ್ತವೆ.", peopleTitle: "ನಿಮ್ಮ ಕಥೆಗಳಲ್ಲಿನ ಜನರು",
    personBack: "← ಹಿಂದೆ", personEmpty: "ಈ ಹೆಸರು ಇನ್ನೂ ಯಾವ ದಾಖಲೆಯಲ್ಲೂ ಇಲ್ಲ.", personEmptyBody: "ಮಾತನಾಡುವಾಗ ಈ ಹೆಸರು ಹೇಳಿದರೆ, ಅವರ ಎಲ್ಲಾ ನೆನಪುಗಳು ಇಲ್ಲಿ ಸೇರುತ್ತವೆ.",
    personFirst: "ಮೊದಲು {date}", personLast: "ಕೊನೆಯಲ್ಲಿ {date}", personMentionOne: "1 ದಾಖಲೆಯಲ್ಲಿ",
    personMentions: "{n} ದಾಖಲೆಗಳಲ್ಲಿ", personOpen: "ದಾಖಲೆ ತೆರೆಯಿರಿ", personOwnNote: "ನಿಮ್ಮ ಸ್ವಂತ ದಾಖಲೆಗಳಿಂದ.",
    personSampleNote: "ಇವು ಮಾದರಿ ದಾಖಲೆಗಳು — ನಿಮ್ಮ ಸ್ವಂತ ದಾಖಲೆಗಳಲ್ಲಿ ಈ ಹೆಸರು ಇನ್ನೂ ಬಂದಿಲ್ಲ.", personSampleSection: "ಮಾದರಿ ದಾಖಲೆಗಳಲ್ಲಿ", personTimeline: "ನಿಮ್ಮ ಕಥೆಗಳಲ್ಲಿ {name}",
    personView: "{name} ನೋಡಿ", printDiaryTitle: "ಇಂದು — ನಿಮ್ಮ ದಿನಚರಿ", printLetterTitle: "ಇಂದು — ವಾರದ ಪತ್ರ",
    privacyAccept: "ಅರ್ಥವಾಯಿತು, ಆರಂಭಿಸೋಣ", privacyBody: "<p>ನೀವು ಮಾತನಾಡುವುದು ಅಥವಾ ಬರೆಯುವುದು <strong>Sarvam</strong> ಗೆ ಹೋಗುತ್ತದೆ — ಧ್ವನಿಯಿಂದ ಪಠ್ಯ (Saaras), ಅರಿವು (sarvam-105b), ಪತ್ರ ಓದುವುದು (Bulbul), ಅನುವಾದ (Mayura) ಗಾಗಿ. ಸ್ವಚ್ಛ ಪ್ರತಿಗಾಗಿ Dictate, ಮನಸ್ಥಿತಿಯ ಎರಡನೇ ಅಭಿಪ್ರಾಯಕ್ಕಾಗಿ Prism ಬಳಸುತ್ತೇವೆ. ಕೈಬರಹದ ಪುಟದ ಫೋಟೋ ಓದಲು Document AI ಗೆ ಹೋಗುತ್ತದೆ; Aaj ಚಿತ್ರವನ್ನು ಇಡುವುದಿಲ್ಲ, Sarvam Document AI ಡೇಟಾವನ್ನು 8 ದಿನಗಳವರೆಗೆ ಇಡುತ್ತದೆ.</p><p>ಧ್ವನಿ ಸರ್ವರ್‌ನಲ್ಲಿ ಇಡಲಾಗುವುದಿಲ್ಲ. ಕಳಿಸುವುದು ವಿಫಲವಾದರೆ, ರೆಕಾರ್ಡಿಂಗ್ ಈ ಬ್ರೌಸರ್‌ನಲ್ಲಿ (IndexedDB) ಬರೆಯುವವರೆಗೆ ಇರುತ್ತದೆ, ನಂತರ ಅಳಿಸುತ್ತೇವೆ. ದಾಖಲೆಯ ಪಠ್ಯ ಈ ಸಾಧನದ ಅನಾಮಧೇಯ ಐಡಿ ಅಡಿಯಲ್ಲಿ ಸರ್ವರ್‌ನಲ್ಲಿ ಇರುತ್ತದೆ — ಖಾತೆ ಇಲ್ಲ, ಹೆಸರಿಲ್ಲ. ಸೆಟ್ಟಿಂಗ್‌ಗಳಲ್ಲಿ ಯಾವಾಗ ಬೇಕಾದರೂ ರಫ್ತು ಮಾಡಿ ಅಥವಾ ಅಳಿಸಿ.</p><p>ಮಾದರಿ ದಾಖಲೆಗಳು ಸ್ಪಷ್ಟವಾಗಿ ಗುರುತಿಸಲ್ಪಟ್ಟಿವೆ; ಅವು ನಿಮ್ಮವಲ್ಲ.</p>", privacyBrowse: "ಮೊದಲು ಮಾದರಿಗಳನ್ನು ನೋಡಿ",
    privacyEyebrow: "ಆರಂಭಿಸುವ ಮೊದಲು", privacyLink: "ಗೌಪ್ಯತೆ", privacyTitle: "ನಿಮ್ಮ ಧ್ವನಿ ಎಲ್ಲಿಗೆ ಹೋಗುತ್ತದೆ?",
    promptLabel: "ಇಂದಿನ ಪ್ರಶ್ನೆ", promptNext: "ಬೇರೆ ಪ್ರಶ್ನೆ", quoteTapHint: "ಟ್ಯಾಗ್ ಒತ್ತಿ, ನಿಮ್ಮ ಮೂಲ ಪದಗಳು ಕಾಣಿಸುತ್ತವೆ",
    rateLimited: "ಇಂದಿನ ನೇರ ಮಿತಿ ಮುಗಿಯಿತು. ಬರೆದ ದಾಖಲೆಗಳು ಕೆಲಸ ಮಾಡುತ್ತವೆ; ಧ್ವನಿ ನಾಳೆ ಮತ್ತೆ.", recoveryBad: "ಈ ಕೋಡ್ ಸರಿಯಾಗಿ ಕಾಣುತ್ತಿಲ್ಲ.", recoveryBody: "ಈ ಕೋಡ್ ಅನ್ನು ಸುರಕ್ಷಿತವಾಗಿ ಇಡಿ. ಹೊಸ ಬ್ರೌಸರ್‌ನಲ್ಲಿ ಸೆಟ್ಟಿಂಗ್‌ಗಳಲ್ಲಿ ಅಂಟಿಸಿದರೆ ಈ ದಿನಚರಿ ಮರಳಿ ಸಿಗುತ್ತದೆ. ಕೋಡ್ ಇರುವವರು ದಿನಚರಿ ತೆರೆಯಬಹುದು — ಪಾಸ್‌ವರ್ಡ್‌ನಂತೆ ಇಡಿ.",
    recoveryCopied: "ಕೋಡ್ ನಕಲಾಯಿತು.", recoveryCopy: "ನಕಲಿಸಿ", recoveryImportPh: "ರಿಕವರಿ ಕೋಡ್ ಅಂಟಿಸಿ",
    recoveryRestore: "ಮರಳಿ ತನ್ನಿ", recoveryTitle: "ರಿಕವರಿ ಕೋಡ್", reminderBody: "ದಿನ ಹೇಳಲು ಹಗುರ ಸೂಚನೆ. ಇಂದು ತೆರೆದಿದ್ದಾಗ ಅಥವಾ ಇನ್‌ಸ್ಟಾಲ್ ಆಗಿದ್ದಾಗ ಕೆಲಸ ಮಾಡುತ್ತದೆ.",
    reminderDenied: "ಅಧಿಸೂಚನೆ ಅನುಮತಿ ಕೊಡಲಿಲ್ಲ.", reminderDisable: "ಆಫ್ ಮಾಡಿ", reminderEnable: "ಆನ್ ಮಾಡಿ",
    reminderNotifBody: "ಒಂದು ನಿಮಿಷ, ನಿಮ್ಮ ಭಾಷೆಯಲ್ಲಿ — ಇಂದು ಕೇಳುತ್ತಿದೆ.", reminderNotifTitle: "ನಿಮ್ಮ ದಿನ ಹೇಳಿ", reminderOff: "ನೆನಪು ಆಫ್‌ನಲ್ಲಿದೆ.",
    reminderOn: "{time} ಗೆ ನೆನಪು ಆನ್‌ನಲ್ಲಿದೆ.", reminderTimeAria: "ನೆನಪಿನ ಸಮಯ", reminderTitle: "ರಾತ್ರಿಯ ನೆನಪು",
    reminderUnsupported: "ಈ ಬ್ರೌಸರ್‌ನಲ್ಲಿ ಅಧಿಸೂಚನೆಗಳಿಲ್ಲ.", resurfaceWhen: "{n} ದಿನಗಳ ಹಿಂದೆ · {date}", resurfaceYesterday: "ನಿನ್ನೆ · {date}",
    retry: "ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ", retryPending: "ರೆಕಾರ್ಡಿಂಗ್ ಮತ್ತೆ ಕಳಿಸಿ", sampleBadge: "ಮಾದರಿ ದಾಖಲೆಗಳು",
    sampleBarTitle: "ಇವು ಮಾದರಿ ದಾಖಲೆಗಳು", sampleChip: "{n} ಮಾದರಿ ದಾಖಲೆಗಳು", sampleCleared: "ಮಾದರಿಗಳು ತೆಗೆದಿದ್ದೇವೆ. ಈಗ ಈ ದಿನಚರಿ ನಿಮ್ಮದು ಮಾತ್ರ.",
    samplePreview: "ಮಾದರಿ ದಾಖಲೆಗಳ ನೋಟ — ನಿಮ್ಮ ಲೆಕ್ಕ ಮೊದಲ ದಾಖಲೆಯಿಂದ ಆರಂಭವಾಗುತ್ತದೆ.", sampleTag: "ಮಾದರಿ", saveEntry: "ಉಳಿಸಿ",
    savedOnPhone: "ಫೋನ್‌ನಲ್ಲಿ ಉಳಿಯಿತು", saving: "ಉಳಿಸುತ್ತಿದ್ದೇವೆ…", searchBtn: "ಹುಡುಕಿ",
    searchClear: "ಅಳಿಸಿ", searchLabel: "ದಾಖಲೆಗಳನ್ನು ಹುಡುಕಿ", searchPlaceholder: "ಹುಡುಕಿ — ವ್ಯಕ್ತಿ, ಸ್ಥಳ, ಕ್ಷಣ…",
    settingsTitle: "ಸೆಟ್ಟಿಂಗ್‌ಗಳು", shareBtn: "ಕಾರ್ಡ್ ಹಂಚಿಕೊಳ್ಳಿ", shareCanvasAria: "ಪತ್ರ ಕಾರ್ಡ್ ಪೂರ್ವನೋಟ",
    shareCardFooter: "ನಿಮ್ಮ ದಿನ ಹೇಳಿ, ನಿಮ್ಮ ಭಾಷೆಯಲ್ಲಿ", shareCardKicker: "ಇಂದು · ವಾರದ ಪತ್ರ", shareDone: "ಕಾರ್ಡ್ ಸಿದ್ಧ.",
    shareDownload: "PNG ಡೌನ್‌ಲೋಡ್ ಮಾಡಿ", shareFailed: "ಕಾರ್ಡ್ ಮಾಡಲು ಆಗಲಿಲ್ಲ. ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.", shareHideNames: "ಹೆಸರುಗಳನ್ನು ಮರೆಮಾಡಿ",
    sharePickLine: "ಯಾವ ಸಾಲನ್ನು ಹಂಚಿಕೊಳ್ಳಬೇಕು?", sharePreviewNote: "ಸರಿಯಾಗಿ ಈ ಕಾರ್ಡ್ ಮಾತ್ರ ಹಂಚಿಕೊಳ್ಳಲಾಗುತ್ತದೆ — ಬೇರೇನೂ ಇಲ್ಲ. ಏನೂ ತಾನಾಗಿಯೇ ಪೋಸ್ಟ್ ಆಗುವುದಿಲ್ಲ.", shareShare: "ಹಂಚಿಕೊಳ್ಳಿ…",
    shareTitle: "ಪತ್ರ ಕಾರ್ಡ್ ಮಾಡಿ", showOriginal: "ಮೂಲ ತೋರಿಸಿ", skip: "ದಿನಚರಿಗೆ ಹೋಗಿ",
    statDays: "ಮಾತನಾಡಿದ ದಿನಗಳು", statStreak: "ದಿನಗಳ ಸರಣಿ", statTotal: "ಒಟ್ಟು ದಾಖಲೆಗಳು",
    stepListening: "ಕೇಳುತ್ತಿದ್ದೇವೆ", stepSaved: "ಉಳಿಯಿತು", stepUnderstanding: "ಅರ್ಥಮಾಡಿಕೊಳ್ಳುತ್ತಿದ್ದೇವೆ",
    streakLabel: "ದಿನಗಳ ಸರಣಿ", syncFailedTag: "ಕಳಿಸುವುದು ವಿಫಲ", syncFailedToast: "ಕೆಲವು ಆಫ್‌ಲೈನ್ ದಾಖಲೆಗಳು ಸರ್ವರ್‌ನಲ್ಲಿ ಉಳಿಯಲಿಲ್ಲ — ತೆರೆದು ಬದಲಾಯಿಸಿ ಅಥವಾ ಮತ್ತೆ ಕಳಿಸಿ.",
    syncRetryBtn: "ಮತ್ತೆ ಕಳಿಸಿ", synced: "ಉಳಿಯಿತು", syncing: "ಕಳಿಸುತ್ತಿದ್ದೇವೆ…",
    themeAuto: "ಥೀಮ್: ಸ್ವಯಂ", themeDark: "ಥೀಮ್: ಕತ್ತಲು", themeLight: "ಥೀಮ್: ಬೆಳಕು",
    themesEmpty: "ದಾಖಲೆಗಳಲ್ಲಿ ವಿಷಯಗಳು ಬಂದರೆ ಇಲ್ಲಿ ಕಾಣಿಸುತ್ತವೆ.", themesTitle: "ಮತ್ತೆ ಮತ್ತೆ ಬರುವ ವಿಷಯಗಳು", toastClose: "ಮುಚ್ಚಿ",
    todayEmpty: "ಇಂದು ಇನ್ನೂ ಏನೂ ಇಲ್ಲ. ಮೇಲೆ ಮೈಕ್ ಒತ್ತಿ ಮಾತನಾಡಲು ಆರಂಭಿಸಿ.", todayEntriesTitle: "ಇಂದು ಏನು ಹೇಳಿದಿರಿ?", totalChip: "ಒಟ್ಟು {n} ದಾಖಲೆಗಳು",
    totalChipOne: "ಒಟ್ಟು 1 ದಾಖಲೆ", translateReadIn: "{lang} ನಲ್ಲಿ ಓದಿ", translateToEn: "English ನಲ್ಲಿ ಓದಿ",
    translateToGu: "ಗುಜರಾತಿಯಲ್ಲಿ ಓದಿ", translating: "ಅನುವಾದಿಸುತ್ತಿದ್ದೇವೆ…", translationLabel: "ಅನುವಾದ",
    typedEmpty: "ಮೊದಲು ಏನಾದರೂ ಬರೆಯಿರಿ, ನಂತರ ಉಳಿಸಿ.", typedLabel: "ಅಥವಾ ಇಲ್ಲಿ ಬರೆಯಿರಿ:", typedPlaceholder: "ಇಂದು ಏನಾಯಿತು? ಮಾತನಾಡಿದಂತೆ ಬರೆಯಿರಿ…",
    dictateBtn: "ಸ್ವಚ್ಛ ಪ್ರತಿಯನ್ನು ಹೇಳಿ (30 ಸೆಕೆಂಡುಗಳು)", dictateStop: "ನಿಲ್ಲಿಸಿ",
    dictateHint: "ಸಣ್ಣ ಟಿಪ್ಪಣಿ ಹೇಳಿ — ನಿಮ್ಮ ನಿಖರ ಪದಗಳು ಉಳಿಯುತ್ತವೆ, ಸ್ವಚ್ಛ ಪ್ರತಿ ಪಕ್ಕದಲ್ಲಿರುತ್ತದೆ.", dictateProcessing: "ಸ್ವಚ್ಛ ಪ್ರತಿಯನ್ನು ತಯಾರಿಸುತ್ತಿದ್ದೇವೆ…",
    dictateNote: "ಮೇಲಿನ ಪೆಟ್ಟಿಗೆಯಲ್ಲಿ ನಿಮ್ಮ ನಿಖರ ಪದಗಳಿವೆ — ಅದೇ ಉಳಿಯುತ್ತದೆ. ಸ್ವಚ್ಛ ಪ್ರತಿ ಪಕ್ಕದಲ್ಲಿರುತ್ತದೆ, ಮೂಲ ಪದಗಳು ಬದಲಾಗುವುದಿಲ್ಲ.", dictateDegraded: "ಈ ಬಾರಿ ಸ್ವಚ್ಛ ಪ್ರತಿ ತಯಾರಾಗಲಿಲ್ಲ, ಆದ್ದರಿಂದ ಮೂಲ ಪದಗಳನ್ನೇ ತೋರಿಸಿದ್ದೇವೆ.",
    dictateCorrections: "ಹೆಸರುಗಳನ್ನು ಸರಿಪಡಿಸಿದ್ದೇವೆ:", cleanCopyLabel: "ಸ್ವಚ್ಛ ಪ್ರತಿ",
    verbatimLabel: "ನಿಖರ ಪದಗಳು", photoBtn: "ಕೈಬರಹದ ಪುಟದ ಫೋಟೋ ತೆಗೆಯಿರಿ",
    photoLangAria: "ಪುಟದ ಭಾಷೆ", photoPrivacy: "ಫೋಟೋ ಕೈಬರಹ ಓದಲು Sarvam Document AI ಗೆ ಹೋಗುತ್ತದೆ. Aaj ಚಿತ್ರವನ್ನು ಇಡುವುದಿಲ್ಲ; Sarvam Document AI ಡೇಟಾವನ್ನು 8 ದಿನಗಳವರೆಗೆ ಇಡುತ್ತದೆ. ಏನಾದರೂ ಉಳಿಸುವ ಮೊದಲು ನೀವು ಪಠ್ಯವನ್ನು ಪರಿಶೀಲಿಸಿ ಬದಲಾಯಿಸಬಹುದು.",
    photoReading: "ಪುಟ ಓದುತ್ತಿದ್ದೇವೆ…", photoPreviewLabel: "ನಾವು ಓದಿದ್ದು — ಪರಿಶೀಲಿಸಿ ಬದಲಾಯಿಸಿ",
    photoPartial: "ಪುಟದ ಸ್ವಲ್ಪ ಭಾಗ ಮಾತ್ರ ಓದಿರಬಹುದು — ಉಳಿಸುವ ಮೊದಲು ಎಚ್ಚರಿಕೆಯಿಂದ ಪರಿಶೀಲಿಸಿ.", photoConfirm: "ಈ ದಾಖಲೆಯನ್ನು ಉಳಿಸಿ",
    photoDiscard: "ಬಿಡಿ", photoTooBig: "ಫೋಟೋ 8MB ಗಿಂತ ದೊಡ್ಡದು. ಹತ್ತಿರದಿಂದ, ನೇರವಾಗಿ ಮತ್ತೆ ತೆಗೆಯಿರಿ.",
    photoType: "JPEG ಅಥವಾ PNG ಫೋಟೋ ಮಾತ್ರ ನಡೆಯುತ್ತದೆ.", sourcePhoto: "ಫೋಟೋದಿಂದ",
    sourceDictate: "Dictate",
    typedToggle: "ಬರೆಯಬೇಕೆ?", voiceBody: "ಭಾನುವಾರದ ಪತ್ರವನ್ನು ಯಾರು ಓದುತ್ತಾರೆ?", voiceChosen: "ಧ್ವನಿ ಉಳಿಯಿತು.",
    voiceFailed: "ಧ್ವನಿ ಕೇಳಲು ಆಗಲಿಲ್ಲ. ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.", voicePreview: "ಕೇಳಿ", voiceTitle: "ಪತ್ರದ ಧ್ವನಿ",
    weeklyInsightBody: "ಈ ವಾರ {d} ದಿನಗಳಲ್ಲಿ {n} ಬಾರಿ ಮಾತನಾಡಿದಿರಿ.", weeklyInsightLightest: "ಅತ್ಯಂತ ಹಗುರ ದಿನ {date}.", weeklyInsightPerson: "{name} {k} ದಾಖಲೆಗಳಲ್ಲಿ ಬಂದರು.",
    weeklyInsightSample: "ಮಾದರಿ ದಾಖಲೆಗಳಿಂದ ನೋಟ.", weeklyInsightTitle: "ಈ ವಾರ, ಒಂದು ಸಾಲಿನಲ್ಲಿ",
  },
  ml: {
    askBtn: "ചോദിക്കൂ", askEmpty: "ആദ്യം ചോദ്യം എഴുതൂ അല്ലെങ്കിൽ പറയൂ.", askEx1: "ഈ ആഴ്ചയിലെ ഏറ്റവും നല്ല കാര്യം എന്തായിരുന്നു?",
    askEx2: "അവസാനം എപ്പോഴാണ് ക്ഷീണം തോന്നിയത്?", askEx3: "നാളേക്കായി എന്ത് തീരുമാനിച്ചു?", askFrom: "ഈ കുറിപ്പുകളിൽ നിന്ന്:",
    askLabel: "നിങ്ങളുടെ ചോദ്യം", askLocal: "സെർവർ കിട്ടുന്നില്ല — ഈ ഉത്തരം നിങ്ങളുടെ കുറിപ്പുകൾ തിരഞ്ഞ് തന്നതാണ്.", askMic: "സംസാരിച്ച് ചോദിക്കൂ",
    askNoMatch: "പൊരുത്തപ്പെടുന്ന ഭാഗം കണ്ടെത്തിയില്ല. മറ്റ് വാക്കുകളോ തീയതിയോ പരീക്ഷിക്കൂ.", askPlaceholder: "ഉദാ. ഈ ആഴ്ചയിലെ ഏറ്റവും നല്ല കാര്യം എന്തായിരുന്നു?", askRetry: "വീണ്ടും ചോദിക്കൂ",
    askThinking: "കുറിപ്പുകൾ തിരയുന്നു…", askTitle: "“ഞാൻ എപ്പോഴാണ് പറഞ്ഞത്…?”", audioFailed: "ശബ്ദം അയയ്ക്കുന്നതിൽ പ്രശ്നം. വീണ്ടും ശ്രമിക്കൂ, അല്ലെങ്കിൽ എഴുതി കുറിപ്പ് ചെയ്യൂ.",
    backendDown: "സെർവർ കിട്ടുന്നില്ല. മാതൃകയും ഈ ഉപകരണത്തിലെ കുറിപ്പുകളും കാണിക്കുന്നു — എഴുതിയ കുറിപ്പുകൾ ഇവിടെ സൂക്ഷിക്കും.", brandAria: "ഇന്ന് — മുഖപേജ്", brandName: "ഇന്ന്",
    calAllTitle: "എല്ലാ കുറിപ്പുകളും", calDayTitle: "{date} കുറിപ്പുകൾ", calEmptyAll: "ഇതുവരെ കുറിപ്പുകളില്ല. ഇന്നത്തെ പേജിൽ സംസാരിച്ച് തുടങ്ങൂ.",
    calEmptyDay: "ഈ ദിവസം കുറിപ്പില്ല.", calEmptySearch: "“{q}” ന് ഒന്നും കിട്ടിയില്ല. മറ്റൊരു വാക്ക് ശ്രമിക്കൂ.", calNext: "അടുത്ത മാസം",
    calPrev: "കഴിഞ്ഞ മാസം", calSearchTitle: "“{q}” ന് {n} കുറിപ്പുകൾ", calSearchTitleOne: "“{q}” ന് 1 കുറിപ്പ്",
    calShowAll: "എല്ലാ കുറിപ്പുകളും", calToday: "ഇന്ന്", calendarTitle: "ദിവസം തോറും",
    clearSample: "മാതൃകകൾ നീക്കൂ", clearSampleArm: "ശരിക്കും മാതൃകകൾ നീക്കണോ? വീണ്ടും അമർത്തൂ", close: "അടയ്ക്കൂ",
    dangerBody: "നിങ്ങളുടെ എല്ലാ കുറിപ്പുകളും എന്നേക്കുമായി പോകും. മാതൃകാ കുറിപ്പുകൾക്ക് ഒന്നും സംഭവിക്കില്ല.", dangerTitle: "എല്ലാം മായ്ക്കണോ?", deleteAll: "എന്റെ എല്ലാ കുറിപ്പുകളും മായ്ക്കൂ",
    deleteAllArm: "ശരിക്കും? മായ്ക്കാൻ വീണ്ടും അമർത്തൂ", deleteAllDone: "നിങ്ങളുടെ എല്ലാ കുറിപ്പുകളും മായ്ച്ചു.", deleteAllFailed: "എല്ലാ കുറിപ്പുകളും മായ്ക്കാൻ കഴിഞ്ഞില്ല. വീണ്ടും ശ്രമിക്കൂ.",
    deleteArm: "ശരിക്കും മായ്ക്കണോ? വീണ്ടും അമർത്തൂ", deleteBtn: "മായ്ക്കൂ", deleteDone: "കുറിപ്പ് മായ്ച്ചു.",
    detailIntention: "നാളത്തെ ഉദ്ദേശ്യം", detailLocalNote: "ഈ കുറിപ്പ് ഈ ഉപകരണത്തിൽ മാത്രമുണ്ട് (സെർവറിലേക്ക് അയയ്ക്കണം).", detailPeople: "ആളുകൾ",
    detailSampleNote: "ഇത് മാതൃകാ കുറിപ്പാണ് — മാറ്റാനോ മായ്ക്കാനോ കഴിയില്ല. മുകളിൽ മാതൃകകൾ നീക്കാം.", detailSummary: "ചുരുക്കത്തിൽ", detailThemes: "വിഷയങ്ങൾ",
    detailTranscript: "നിങ്ങൾ പറഞ്ഞത്", detailWin: "ഇന്നത്തെ വിജയം", diagBackend: "സെർവർ",
    diagBlob: "അവസാന റെക്കോർഡിംഗ്", diagDown: "കിട്ടുന്നില്ല", diagError: "അവസാന തെറ്റ്",
    diagMime: "റെക്കോർഡിംഗ് രൂപം", diagNone: "ഒന്നുമില്ല", diagNotYet: "ഇതുവരെയില്ല",
    diagOk: "കിട്ടുന്നു", diagPermission: "മൈക്ക് അനുമതി", diagStatus: "അവസാന മറുപടി",
    diagTitle: "മൈക്ക് പരിശോധന", docDesc: "ഇന്ന് — നിങ്ങളുടെ ദിവസം പറയൂ, നിങ്ങളുടെ ഭാഷയിൽ. ഏത് ഇന്ത്യൻ ഭാഷയിലും ശബ്ദ ഡയറി.", docTitle: "ഇന്ന് — നിങ്ങളുടെ ദിവസം പറയൂ, നിങ്ങളുടെ ഭാഷയിൽ",
    durationSec: "{n} സെക്കൻഡ് സംസാരിച്ചു", editBtn: "മാറ്റൂ", editCancel: "റദ്ദാക്കൂ",
    editDone: "കുറിപ്പ് മാറ്റി.", editSave: "സൂക്ഷിക്കൂ", editTextLabel: "കുറിപ്പിന്റെ വാചകം",
    editTitleLabel: "ശീർഷകം", emptyMicAction: "ഒരു മിനിറ്റ് സംസാരിക്കൂ", entrySaved: "കുറിപ്പ് സൂക്ഷിച്ചു. നന്നായി!",
    editConflict: "ഈ കുറിപ്പ് മറ്റൊരിടത്ത് മാറ്റിയിട്ടുണ്ട്. നിങ്ങളുടെ കരട് മുകളിലുണ്ട്. വീണ്ടും സൂക്ഷിക്കുന്നതിന് മുമ്പ് സൂക്ഷിച്ച കുറിപ്പുമായി താരതമ്യം ചെയ്യുക.",
    editLatest: "ഏറ്റവും ഒടുവിൽ സൂക്ഷിച്ച കുറിപ്പ്",
    editKeepDraft: "എന്റെ കരട് നിലനിർത്തുക",
    editUseSaved: "സൂക്ഷിച്ച കുറിപ്പ് ഉപയോഗിക്കുക",
    editDiscard: "സൂക്ഷിക്കാത്ത മാറ്റങ്ങൾ ഉപേക്ഷിക്കണോ?",
    editReload: "കരട് പകർത്തി സൂക്ഷിക്കുന്നതിന് മുമ്പ് Aaj വീണ്ടും ലോഡ് ചെയ്യുക. ഈ പതിപ്പിൽ സുരക്ഷിതമായി തിരുത്താനാവില്ല.",
    exportBody: "എല്ലാ കുറിപ്പുകളും ഡൗൺലോഡ് ചെയ്യൂ. ലോക്ക്-ഇൻ ഇല്ല.", exportDone: "ഡൗൺലോഡ് തുടങ്ങി.", exportJson: "JSON ഡൗൺലോഡ്",
    exportMd: "Markdown ഡൗൺലോഡ്", exportPdf: "PDF / അച്ചടിക്കൂ", exportTitle: "നിങ്ങളുടെ ഡയറി, നിങ്ങളുടെ കൈയിൽ",
    footerLine: "ഇന്ന് · Saaras കേൾക്കുന്നു · Dictate വൃത്തിയാക്കുന്നു · Document AI പേജ് വായിക്കുന്നു · sarvam-105b + Prism മനസ്സിലാക്കുന്നു · Bulbul വായിക്കുന്നു · Mayura വിവർത്തനം ചെയ്യുന്നു", genericError: "എന്തോ തെറ്റായി. വീണ്ടും ശ്രമിക്കൂ.", greetAfternoon: "നമസ്കാരം",
    greetEvening: "ശുഭ സന്ധ്യ", greetMorning: "സുപ്രഭാതം", greetNight: "ഒരുപാട് രാത്രിയായി",
    greetSub: "ഇന്നത്തെ ദിവസം എങ്ങനെയായിരുന്നു?", heroLede: "ഒരു മിനിറ്റ്, ഏത് ഭാഷയും — സംസാരിക്കുന്നതുപോലെ തന്നെ.", i18nNote: "ഇന്റർഫേസ് വിവർത്തനം കരടാണ് — മാതൃഭാഷാ പരിശോധന ബാക്കിയുണ്ട്. നിങ്ങളുടെ സംസാരം അതുപോലെ തന്നെ നിൽക്കും.",
    insightsTitle: "നിങ്ങളുടെ ദിവസങ്ങളുടെ കാഴ്ച", installBtn: "ഇന്ന് ഇൻസ്റ്റാൾ ചെയ്യൂ", installHint: "ഫോണിൽ: ബ്രൗസർ മെനുവിൽ നിന്ന് “Add to Home Screen” തിരഞ്ഞെടുക്കൂ.",
    interrupted: "റെക്കോർഡിംഗ് നിന്നു — പറഞ്ഞത് സൂക്ഷിക്കുന്നു…", langAria: "ഭാഷ തിരഞ്ഞെടുക്കൂ", languagesTitle: "ഏത് ഭാഷയിലാണ് സംസാരിക്കുന്നത്?",
    legendMid: "സമ്മിശ്രം", legendNeg: "ഭാരമുള്ള ദിവസം", legendPos: "നല്ല മനോഭാവം",
    legendSample: "മാതൃക", letterEmpty: "ഇതുവരെ കത്തില്ല. ഇപ്പോൾ എഴുതൂ — മാതൃകകളോടെ ഇത് കാഴ്ച; നിങ്ങളുടെ കുറിപ്പുകൾക്ക് ശേഷം ഇത് നിങ്ങളുടേതാണ്.", letterGen: "എന്റെ കത്ത് എഴുതൂ",
    letterLangAuto: "സ്വയം (എന്റെ കുറിപ്പുകൾ)", letterLangLabel: "കത്തിന്റെ ഭാഷ", letterLocal: "സെർവർ കിട്ടുന്നില്ല, അതിനാൽ ഈ കത്ത് നിങ്ങളുടെ കുറിപ്പുകളിൽ നിന്ന് ഇവിടെ ഉണ്ടാക്കി.",
    letterMakeNow: "എന്നാലും ഇപ്പോൾ കത്ത് ഉണ്ടാക്കൂ", letterMeta: "{n} കുറിപ്പുകളിൽ നിന്ന് · ഈ ആഴ്ച", letterNoAudio: "ഇത്തവണ ശബ്ദം വന്നില്ല — കത്ത് വായിക്കാം.",
    letterNotEnough: "ഈ ആഴ്ച ഇതുവരെ മതിയായ കുറിപ്പുകളില്ല (കുറഞ്ഞത് 2). ഒന്നുരണ്ട് ദിവസം സംസാരിക്കൂ, കത്ത് കൂടുതൽ നിങ്ങളെപ്പോലെ തോന്നും.", letterPause: "⏸ നിർത്തൂ", letterPlay: "▶ കേൾക്കൂ",
    letterRegen: "വീണ്ടും എഴുതൂ", letterRetry: "വീണ്ടും ശ്രമിക്കൂ", letterSeekAria: "കേൾക്കുന്ന പുരോഗതി",
    letterTitle: "നിങ്ങളുടെ ആഴ്ചയുടെ കത്ത്", letterWriting: "കത്ത് എഴുതുന്നു…", localTag: "ഈ ഉപകരണത്തിൽ",
    mergeBody: "“അമ്മ”യും “മമ്മി”യും ഒരാളാണെങ്കിൽ ചേർക്കൂ — എല്ലാ കുറിപ്പുകളിലും ഒരേ പേരായിരിക്കും.", mergeBtn: "ചേർക്കൂ", mergeChoose: "പേര് തിരഞ്ഞെടുക്കൂ",
    mergeConfirm: "{from} നെ {to} യിൽ ചേർക്കണോ? വീണ്ടും അമർത്തൂ", mergeDone: "“{from}” ഇപ്പോൾ “{to}” യിൽ ചേർന്നു.", mergeFrom: "ഈ പേര്",
    mergeSame: "രണ്ട് വ്യത്യസ്ത പേരുകൾ തിരഞ്ഞെടുക്കൂ.", mergeTitle: "ഒരേ ആൾ, രണ്ട് പേരുകളോ?", mergeTo: "ഇതിൽ ചേർക്കൂ",
    micAria: "സംസാരിക്കാൻ അമർത്തൂ", micConsent: "നിങ്ങളുടെ ശബ്ദം എഴുതപ്പെടും, സൂക്ഷിക്കില്ല.", micDenied: "മൈക്ക് അനുമതി കിട്ടിയില്ല. ബ്രൗസർ ക്രമീകരണങ്ങളിൽ മൈക്ക് ഓൺ ചെയ്യൂ, അല്ലെങ്കിൽ എഴുതി കുറിപ്പ് ചെയ്യൂ.",
    micProcessing: "കേട്ട് എഴുതുന്നു…", micStop: "നിർത്താൻ അമർത്തൂ", micTap: "അമർത്തി സംസാരിക്കൂ",
    moodDown: "ഭാരം", moodEmpty: "കുറച്ച് കുറിപ്പുകൾക്ക് ശേഷം ഇവിടെ മനോഭാവ ഗ്രാഫ് കാണും.", moodLegend: "ഓരോ കുത്തും ഒരു ദിവസം — ഉയരം എന്നാൽ നല്ല മനോഭാവം.",
    moodTitle: "മനോഭാവ ഗ്രാഫ്", moodUp: "നന്നായി", mood_calm: "ശാന്തം",
    mood_happy: "സന്തോഷം", mood_mixed: "സമ്മിശ്രം", mood_sad: "ദുഃഖം",
    mood_stressed: "സമ്മർദ്ദം", mood_tired: "ക്ഷീണം", navAria: "പ്രധാനം",
    navCalendar: "കലണ്ടർ", navInsights: "കാഴ്ച", navLetter: "കത്ത്",
    navToday: "ഇന്ന്", noAudio: "ശബ്ദം കേട്ടില്ല — കുറച്ച് കൂടുതൽ നേരം സംസാരിച്ച് വീണ്ടും ശ്രമിക്കൂ.", noEntriesYet: "നിങ്ങളുടെ സ്വന്തം കുറിപ്പുകൾ ഇതുവരെയില്ല. ഇന്ന് രാത്രി ഒരു മിനിറ്റ് സംസാരിക്കൂ, പിന്നെ ചോദിക്കൂ.",
    noKey: "തത്സമയ ശബ്ദം ഇതുവരെ തുടങ്ങിയിട്ടില്ല. മാതൃകകൾ കാണൂ, അല്ലെങ്കിൽ എഴുതി കുറിപ്പ് ചെയ്യൂ.", noMic: "ഈ ബ്രൗസറിൽ മൈക്കില്ല. താഴെ എഴുതി കുറിപ്പ് ചെയ്യൂ.", offlineGenerationConfirm: "ചില കുറിപ്പുകൾ ഡയറി അവസ്ഥ പരിശോധിക്കുന്നതിന് മുമ്പ് സൂക്ഷിച്ചു. അവ 'എല്ലാം മായ്ക്കൂ' വിന് മുമ്പുള്ളതാകാം. അവയെ നിലവിലെ ഡയറിയിലേക്ക് തിരികെ കൊണ്ടുവന്ന് അയയ്ക്കണോ?",
    onThisDayFallback: "നിങ്ങളുടെ ഓർമ്മകൾ ഇവിടേക്ക് തിരികെ വരും", onThisDayFallbackBody: "കുറച്ച് ദിവസം സംസാരിക്കൂ — പിന്നെ പഴയ കുറിപ്പുകൾ ഈ ദിവസം ഇവിടെ കാണും, ഒരു ആഴ്ച മുമ്പത്തെ സംസാരം പോലെ.", onThisDayMonth: "ഒരു മാസം മുമ്പ് ഈ ദിവസം · {date}",
    onThisDayTitle: "ഈ ദിവസം, മുമ്പ്", onThisDayWeek: "ഒരു ആഴ്ച മുമ്പ് ഈ ദിവസം · {date}", onThisDayYear: "കഴിഞ്ഞ വർഷം ഈ ദിവസം · {date}",
    onboard1Body: "രാത്രി ഒരു മിനിറ്റ്, സംസാരിക്കുന്നതുപോലെ തന്നെ.", onboard1Title: "ഏത് ഭാഷയിലും സംസാരിക്കൂ", onboard2Body: "അമ്മയോട് അവസാനം എപ്പോഴാണ് സംസാരിച്ചത്? നിങ്ങളുടെ കുറിപ്പുകളിൽ നിന്ന് ഉത്തരം.",
    onboard2Title: "നിങ്ങളുടെ ജീവിതത്തോട് ചോദിക്കൂ", onboard3Body: "നിങ്ങളുടെ ആഴ്ച, കത്തായും ശബ്ദമായും.", onboard3Title: "ഞായറാഴ്ച കത്ത്",
    pendingKept: "റെക്കോർഡിംഗ് ഈ ഉപകരണത്തിൽ സൂക്ഷിച്ചിരിക്കുന്നു — വീണ്ടും അയയ്ക്കാം.", peopleEmpty: "കുറിപ്പുകളിൽ പേരുകൾ വന്നാൽ ഇവിടെ കാണും.", peopleTitle: "നിങ്ങളുടെ കഥകളിലെ ആളുകൾ",
    personBack: "← പിന്നിലേക്ക്", personEmpty: "ഈ പേര് ഇതുവരെ ഒരു കുറിപ്പിലും ഇല്ല.", personEmptyBody: "സംസാരിക്കുമ്പോൾ ഈ പേര് പറഞ്ഞാൽ, അവരുടെ എല്ലാ ഓർമ്മകളും ഇവിടെ ചേരും.",
    personFirst: "ആദ്യം {date}", personLast: "അവസാനം {date}", personMentionOne: "1 കുറിപ്പിൽ",
    personMentions: "{n} കുറിപ്പുകളിൽ", personOpen: "കുറിപ്പ് തുറക്കൂ", personOwnNote: "നിങ്ങളുടെ സ്വന്തം കുറിപ്പുകളിൽ നിന്ന്.",
    personSampleNote: "ഇവ മാതൃകാ കുറിപ്പുകളാണ് — നിങ്ങളുടെ സ്വന്തം കുറിപ്പുകളിൽ ഈ പേര് ഇതുവരെ വന്നിട്ടില്ല.", personSampleSection: "മാതൃകാ കുറിപ്പുകളിൽ", personTimeline: "നിങ്ങളുടെ കഥകളിൽ {name}",
    personView: "{name} കാണൂ", printDiaryTitle: "ഇന്ന് — നിങ്ങളുടെ ഡയറി", printLetterTitle: "ഇന്ന് — ആഴ്ച കത്ത്",
    privacyAccept: "മനസ്സിലായി, തുടങ്ങാം", privacyBody: "<p>നിങ്ങൾ സംസാരിക്കുന്നതോ എഴുതുന്നതോ <strong>Sarvam</strong> ലേക്ക് പോകുന്നു — ശബ്ദത്തിൽ നിന്ന് വാചകം (Saaras), മനസ്സിലാക്കൽ (sarvam-105b), കത്ത് വായിക്കൽ (Bulbul), വിവർത്തനം (Mayura) എന്നിവയ്ക്കായി. വൃത്തിയുള്ള പകർപ്പിന് Dictate, മനോഭാവത്തിന്റെ രണ്ടാം അഭിപ്രായത്തിന് Prism ഉപയോഗിക്കുന്നു. കൈയെഴുത്ത് പേജിന്റെ ഫോട്ടോ വായിക്കാൻ Document AI ലേക്ക് പോകുന്നു; Aaj ചിത്രം സൂക്ഷിക്കില്ല, Sarvam Document AI ഡാറ്റ 8 ദിവസം വരെ സൂക്ഷിക്കുന്നു.</p><p>ശബ്ദം സെർവറിൽ സൂക്ഷിക്കില്ല. അയയ്ക്കൽ പരാജയപ്പെട്ടാൽ, റെക്കോർഡിംഗ് ഈ ബ്രൗസറിൽ (IndexedDB) എഴുതപ്പെടുന്നതുവരെ നിൽക്കും, പിന്നെ മായ്ക്കും. കുറിപ്പിന്റെ വാചകം ഈ ഉപകരണത്തിന്റെ അജ്ഞാത ഐഡിക്ക് കീഴിൽ സെർവറിൽ നിൽക്കും — അക്കൗണ്ടില്ല, പേരില്ല. ക്രമീകരണങ്ങളിൽ എപ്പോൾ വേണമെങ്കിലും കയറ്റുമതി ചെയ്യൂ അല്ലെങ്കിൽ മായ്ക്കൂ.</p><p>മാതൃകാ കുറിപ്പുകൾ വ്യക്തമായി അടയാളപ്പെടുത്തിയിരിക്കുന്നു; അവ നിങ്ങളുടേതല്ല.</p>", privacyBrowse: "ആദ്യം മാതൃകകൾ കാണൂ",
    privacyEyebrow: "തുടങ്ങുന്നതിന് മുമ്പ്", privacyLink: "സ്വകാര്യത", privacyTitle: "നിങ്ങളുടെ ശബ്ദം എവിടേക്ക് പോകുന്നു?",
    promptLabel: "ഇന്നത്തെ ചോദ്യം", promptNext: "മറ്റൊരു ചോദ്യം", quoteTapHint: "ടാഗ് അമർത്തൂ, നിങ്ങളുടെ മൂല വാക്കുകൾ കാണും",
    rateLimited: "ഇന്നത്തെ തത്സമയ പരിധി കഴിഞ്ഞു. എഴുതിയ കുറിപ്പുകൾ പ്രവർത്തിക്കും; ശബ്ദം നാളെ വീണ്ടും.", recoveryBad: "ഈ കോഡ് ശരിയാണെന്ന് തോന്നുന്നില്ല.", recoveryBody: "ഈ കോഡ് സുരക്ഷിതമായി സൂക്ഷിക്കൂ. പുതിയ ബ്രൗസറിൽ ക്രമീകരണങ്ങളിൽ ഒട്ടിച്ചാൽ ഈ ഡയറി തിരികെ കിട്ടും. കോഡ് ഉള്ളയാൾക്ക് ഡയറി തുറക്കാം — പാസ്‌വേഡ് പോലെ സൂക്ഷിക്കൂ.",
    recoveryCopied: "കോഡ് പകർത്തി.", recoveryCopy: "പകർത്തൂ", recoveryImportPh: "വീണ്ടെടുക്കൽ കോഡ് ഒട്ടിക്കൂ",
    recoveryRestore: "തിരികെ കൊണ്ടുവരൂ", recoveryTitle: "വീണ്ടെടുക്കൽ കോഡ്", reminderBody: "ദിവസം പറയാൻ ലഘുവായ സൂചന. ഇന്ന് തുറന്നിരിക്കുമ്പോഴോ ഇൻസ്റ്റാൾ ചെയ്തിരിക്കുമ്പോഴോ പ്രവർത്തിക്കും.",
    reminderDenied: "അറിയിപ്പ് അനുമതി നൽകിയില്ല.", reminderDisable: "ഓഫ് ചെയ്യൂ", reminderEnable: "ഓൺ ചെയ്യൂ",
    reminderNotifBody: "ഒരു മിനിറ്റ്, നിങ്ങളുടെ ഭാഷയിൽ — ഇന്ന് കേൾക്കുന്നു.", reminderNotifTitle: "നിങ്ങളുടെ ദിവസം പറയൂ", reminderOff: "ഓർമ്മപ്പെടുത്തൽ ഓഫിലാണ്.",
    reminderOn: "{time} ന് ഓർമ്മപ്പെടുത്തൽ ഓണിലാണ്.", reminderTimeAria: "ഓർമ്മപ്പെടുത്തൽ സമയം", reminderTitle: "രാത്രി ഓർമ്മപ്പെടുത്തൽ",
    reminderUnsupported: "ഈ ബ്രൗസറിൽ അറിയിപ്പുകളില്ല.", resurfaceWhen: "{n} ദിവസം മുമ്പ് · {date}", resurfaceYesterday: "ഇന്നലെ · {date}",
    retry: "വീണ്ടും ശ്രമിക്കൂ", retryPending: "റെക്കോർഡിംഗ് വീണ്ടും അയയ്ക്കൂ", sampleBadge: "മാതൃകാ കുറിപ്പുകൾ",
    sampleBarTitle: "ഇവ മാതൃകാ കുറിപ്പുകളാണ്", sampleChip: "{n} മാതൃകാ കുറിപ്പുകൾ", sampleCleared: "മാതൃകകൾ നീക്കി. ഇപ്പോൾ ഈ ഡയറി നിങ്ങളുടേത് മാത്രം.",
    samplePreview: "മാതൃകാ കുറിപ്പുകളുടെ കാഴ്ച — നിങ്ങളുടെ കണക്ക് ആദ്യ കുറിപ്പിൽ നിന്ന് തുടങ്ങും.", sampleTag: "മാതൃക", saveEntry: "സൂക്ഷിക്കൂ",
    savedOnPhone: "ഫോണിൽ സൂക്ഷിച്ചു", saving: "സൂക്ഷിക്കുന്നു…", searchBtn: "തിരയൂ",
    searchClear: "മായ്ക്കൂ", searchLabel: "കുറിപ്പുകൾ തിരയൂ", searchPlaceholder: "തിരയൂ — ആൾ, സ്ഥലം, നിമിഷം…",
    settingsTitle: "ക്രമീകരണങ്ങൾ", shareBtn: "കാർഡ് പങ്കിടൂ", shareCanvasAria: "കത്ത് കാർഡ് മുൻകാഴ്ച",
    shareCardFooter: "നിങ്ങളുടെ ദിവസം പറയൂ, നിങ്ങളുടെ ഭാഷയിൽ", shareCardKicker: "ഇന്ന് · ആഴ്ച കത്ത്", shareDone: "കാർഡ് തയ്യാർ.",
    shareDownload: "PNG ഡൗൺലോഡ് ചെയ്യൂ", shareFailed: "കാർഡ് ഉണ്ടാക്കാൻ കഴിഞ്ഞില്ല. വീണ്ടും ശ്രമിക്കൂ.", shareHideNames: "പേരുകൾ മറയ്ക്കൂ",
    sharePickLine: "ഏത് വരിയാണ് പങ്കിടേണ്ടത്?", sharePreviewNote: "കൃത്യമായി ഈ കാർഡ് മാത്രം പങ്കിടും — മറ്റൊന്നുമില്ല. ഒന്നും സ്വയം പോസ്റ്റ് ആകില്ല.", shareShare: "പങ്കിടൂ…",
    shareTitle: "കത്ത് കാർഡ് ഉണ്ടാക്കൂ", showOriginal: "മൂലം കാണിക്കൂ", skip: "ഡയറിയിലേക്ക് പോകൂ",
    statDays: "സംസാരിച്ച ദിവസങ്ങൾ", statStreak: "ദിവസങ്ങളുടെ തുടർച്ച", statTotal: "ആകെ കുറിപ്പുകൾ",
    stepListening: "കേൾക്കുന്നു", stepSaved: "സൂക്ഷിച്ചു", stepUnderstanding: "മനസ്സിലാക്കുന്നു",
    streakLabel: "ദിവസങ്ങളുടെ തുടർച്ച", syncFailedTag: "അയയ്ക്കൽ പരാജയപ്പെട്ടു", syncFailedToast: "ചില ഓഫ്‌ലൈൻ കുറിപ്പുകൾ സെർവറിൽ സൂക്ഷിച്ചില്ല — തുറന്ന് മാറ്റൂ അല്ലെങ്കിൽ വീണ്ടും അയയ്ക്കൂ.",
    syncRetryBtn: "വീണ്ടും അയയ്ക്കൂ", synced: "സൂക്ഷിച്ചു", syncing: "അയയ്ക്കുന്നു…",
    themeAuto: "തീം: സ്വയം", themeDark: "തീം: ഇരുട്ട്", themeLight: "തീം: വെളിച്ചം",
    themesEmpty: "കുറിപ്പുകളിൽ വിഷയങ്ങൾ വന്നാൽ ഇവിടെ കാണും.", themesTitle: "വീണ്ടും വരുന്ന വിഷയങ്ങൾ", toastClose: "അടയ്ക്കൂ",
    todayEmpty: "ഇന്ന് ഇതുവരെ ഒന്നുമില്ല. മുകളിൽ മൈക്ക് അമർത്തി സംസാരിക്കാൻ തുടങ്ങൂ.", todayEntriesTitle: "ഇന്ന് എന്ത് പറഞ്ഞു?", totalChip: "ആകെ {n} കുറിപ്പുകൾ",
    totalChipOne: "ആകെ 1 കുറിപ്പ്", translateReadIn: "{lang} ൽ വായിക്കൂ", translateToEn: "English ൽ വായിക്കൂ",
    translateToGu: "ഗുജറാത്തിയിൽ വായിക്കൂ", translating: "വിവർത്തനം ചെയ്യുന്നു…", translationLabel: "വിവർത്തനം",
    typedEmpty: "ആദ്യം എന്തെങ്കിലും എഴുതൂ, പിന്നെ സൂക്ഷിക്കൂ.", typedLabel: "അല്ലെങ്കിൽ ഇവിടെ എഴുതൂ:", typedPlaceholder: "ഇന്ന് എന്ത് സംഭവിച്ചു? സംസാരിക്കുന്നതുപോലെ എഴുതൂ…",
    dictateBtn: "വൃത്തിയുള്ള പകർപ്പ് പറയൂ (30 സെക്കൻഡ്)", dictateStop: "നിർത്തൂ",
    dictateHint: "ചെറിയ കുറിപ്പ് പറയൂ — നിങ്ങളുടെ കൃത്യമായ വാക്കുകൾ സൂക്ഷിക്കും, വൃത്തിയുള്ള പകർപ്പ് അരികിലുണ്ടാകും.", dictateProcessing: "വൃത്തിയുള്ള പകർപ്പ് ഉണ്ടാക്കുന്നു…",
    dictateNote: "മുകളിലെ പെട്ടിയിൽ നിങ്ങളുടെ കൃത്യമായ വാക്കുകളുണ്ട് — അതാണ് സൂക്ഷിക്കുക. വൃത്തിയുള്ള പകർപ്പ് അരികിലുണ്ടാകും, മൂലവാക്കുകൾ മാറില്ല.", dictateDegraded: "ഇത്തവണ വൃത്തിയുള്ള പകർപ്പ് ഉണ്ടായില്ല, അതിനാൽ മൂലവാക്കുകൾ തന്നെ കാണിച്ചു.",
    dictateCorrections: "പേരുകൾ തിരുത്തി:", cleanCopyLabel: "വൃത്തിയുള്ള പകർപ്പ്",
    verbatimLabel: "കൃത്യമായ വാക്കുകൾ", photoBtn: "കൈയെഴുത്ത് പേജിന്റെ ഫോട്ടോ എടുക്കൂ",
    photoLangAria: "പേജിന്റെ ഭാഷ", photoPrivacy: "ഫോട്ടോ കൈയെഴുത്ത് വായിക്കാൻ Sarvam Document AI ലേക്ക് പോകുന്നു. Aaj ചിത്രം സൂക്ഷിക്കില്ല; Sarvam Document AI ഡാറ്റ 8 ദിവസം വരെ സൂക്ഷിക്കുന്നു. എന്തെങ്കിലും സൂക്ഷിക്കുന്നതിന് മുമ്പ് വാചകം പരിശോധിച്ച് മാറ്റാം.",
    photoReading: "പേജ് വായിക്കുന്നു…", photoPreviewLabel: "ഞങ്ങൾ വായിച്ചത് — പരിശോധിച്ച് മാറ്റൂ",
    photoPartial: "പേജിന്റെ ഒരു ഭാഗം മാത്രമേ വായിച്ചിട്ടുണ്ടാകൂ — സൂക്ഷിക്കുന്നതിന് മുമ്പ് ശ്രദ്ധിച്ച് പരിശോധിക്കൂ.", photoConfirm: "ഈ കുറിപ്പ് സൂക്ഷിക്കൂ",
    photoDiscard: "വിടൂ", photoTooBig: "ഫോട്ടോ 8MB യിൽ കൂടുതലാണ്. അടുത്ത് നിന്ന്, നേരെ വീണ്ടും എടുക്കൂ.",
    photoType: "JPEG അല്ലെങ്കിൽ PNG ഫോട്ടോ മാത്രമേ നടക്കൂ.", sourcePhoto: "ഫോട്ടോയിൽ നിന്ന്",
    sourceDictate: "Dictate",
    typedToggle: "എഴുതണോ?", voiceBody: "ഞായറാഴ്ച കത്ത് ആരാണ് വായിക്കുന്നത്?", voiceChosen: "ശബ്ദം സൂക്ഷിച്ചു.",
    voiceFailed: "ശബ്ദം കേൾക്കാൻ കഴിഞ്ഞില്ല. വീണ്ടും ശ്രമിക്കൂ.", voicePreview: "കേൾക്കൂ", voiceTitle: "കത്തിന്റെ ശബ്ദം",
    weeklyInsightBody: "ഈ ആഴ്ച {d} ദിവസങ്ങളിൽ {n} തവണ സംസാരിച്ചു.", weeklyInsightLightest: "ഏറ്റവും ഭാരം കുറഞ്ഞ ദിവസം {date}.", weeklyInsightPerson: "{name} {k} കുറിപ്പുകളിൽ വന്നു.",
    weeklyInsightSample: "മാതൃകാ കുറിപ്പുകളിൽ നിന്ന് കാഴ്ച.", weeklyInsightTitle: "ഈ ആഴ്ച, ഒരു വരിയിൽ",
  },
  pa: {
    askBtn: "ਪੁੱਛੋ", askEmpty: "ਪਹਿਲਾਂ ਸਵਾਲ ਲਿਖੋ ਜਾਂ ਬੋਲੋ।", askEx1: "ਇਸ ਹਫ਼ਤੇ ਦੀ ਸਭ ਤੋਂ ਚੰਗੀ ਗੱਲ ਕੀ ਸੀ?",
    askEx2: "ਆਖ਼ਰੀ ਵਾਰ ਕਦੋਂ ਥਕਾਵਟ ਮਹਿਸੂਸ ਹੋਈ?", askEx3: "ਕੱਲ੍ਹ ਲਈ ਮੈਂ ਕੀ ਤੈਅ ਕੀਤਾ ਸੀ?", askFrom: "ਇਨ੍ਹਾਂ ਨੋਟਸ ਤੋਂ:",
    askLabel: "ਤੁਹਾਡਾ ਸਵਾਲ", askLocal: "ਸਰਵਰ ਨਹੀਂ ਮਿਲ ਰਿਹਾ — ਇਹ ਜਵਾਬ ਤੁਹਾਡੇ ਨੋਟਸ ਲੱਭ ਕੇ ਦਿੱਤਾ ਹੈ।", askMic: "ਬੋਲ ਕੇ ਪੁੱਛੋ",
    askNoMatch: "ਕੋਈ ਮੇਲ ਖਾਂਦਾ ਅੰਸ਼ ਨਹੀਂ ਮਿਲਿਆ। ਹੋਰ ਸ਼ਬਦ ਜਾਂ ਤਾਰੀਖ਼ ਅਜ਼ਮਾਓ।", askPlaceholder: "ਜਿਵੇਂ ਇਸ ਹਫ਼ਤੇ ਦੀ ਸਭ ਤੋਂ ਚੰਗੀ ਗੱਲ ਕੀ ਸੀ?", askRetry: "ਫਿਰ ਪੁੱਛੋ",
    askThinking: "ਨੋਟਸ ਲੱਭ ਰਹੇ ਹਾਂ…", askTitle: "“ਮੈਂ ਕਦੋਂ ਕਿਹਾ ਸੀ…?”", audioFailed: "ਆਵਾਜ਼ ਭੇਜਣ ਵਿੱਚ ਦਿੱਕਤ ਆਈ। ਫਿਰ ਕੋਸ਼ਿਸ਼ ਕਰੋ, ਜਾਂ ਲਿਖ ਕੇ ਨੋਟ ਕਰੋ।",
    backendDown: "ਸਰਵਰ ਨਹੀਂ ਮਿਲ ਰਿਹਾ। ਨਮੂਨਾ ਤੇ ਇਸ ਡਿਵਾਈਸ ਦੇ ਨੋਟਸ ਦਿਖਾ ਰਹੇ ਹਾਂ — ਲਿਖੇ ਨੋਟਸ ਇੱਥੇ ਰੱਖੇ ਜਾਣਗੇ।", brandAria: "ਅੱਜ — ਮੁੱਖ ਪੰਨਾ", brandName: "ਅੱਜ",
    calAllTitle: "ਸਾਰੇ ਨੋਟਸ", calDayTitle: "{date} ਦੇ ਨੋਟਸ", calEmptyAll: "ਅਜੇ ਕੋਈ ਨੋਟ ਨਹੀਂ। ਅੱਜ ਦੇ ਪੰਨੇ ਉੱਤੇ ਬੋਲ ਕੇ ਸ਼ੁਰੂ ਕਰੋ।",
    calEmptyDay: "ਇਸ ਦਿਨ ਕੋਈ ਨੋਟ ਨਹੀਂ।", calEmptySearch: "“{q}” ਲਈ ਕੁਝ ਨਹੀਂ ਮਿਲਿਆ। ਹੋਰ ਸ਼ਬਦ ਅਜ਼ਮਾਓ।", calNext: "ਅਗਲਾ ਮਹੀਨਾ",
    calPrev: "ਪਿਛਲਾ ਮਹੀਨਾ", calSearchTitle: "“{q}” ਲਈ {n} ਨੋਟਸ", calSearchTitleOne: "“{q}” ਲਈ 1 ਨੋਟ",
    calShowAll: "ਸਾਰੇ ਨੋਟਸ", calToday: "ਅੱਜ", calendarTitle: "ਦਿਨੋ-ਦਿਨ",
    clearSample: "ਨਮੂਨੇ ਹਟਾਓ", clearSampleArm: "ਸੱਚਮੁੱਚ ਨਮੂਨੇ ਹਟਾਉਣੇ ਹਨ? ਫਿਰ ਦਬਾਓ", close: "ਬੰਦ ਕਰੋ",
    dangerBody: "ਤੁਹਾਡੇ ਸਾਰੇ ਨੋਟਸ ਹਮੇਸ਼ਾ ਲਈ ਜਾਣਗੇ। ਨਮੂਨਾ ਨੋਟਸ ਨੂੰ ਕੁਝ ਨਹੀਂ ਹੋਵੇਗਾ।", dangerTitle: "ਸਭ ਮਿਟਾਉਣਾ ਹੈ?", deleteAll: "ਮੇਰੇ ਸਾਰੇ ਨੋਟਸ ਮਿਟਾਓ",
    deleteAllArm: "ਸੱਚਮੁੱਚ? ਮਿਟਾਉਣ ਲਈ ਫਿਰ ਦਬਾਓ", deleteAllDone: "ਤੁਹਾਡੇ ਸਾਰੇ ਨੋਟਸ ਮਿਟ ਗਏ।", deleteAllFailed: "ਸਾਰੇ ਨੋਟਸ ਮਿਟਾਏ ਨਹੀਂ ਜਾ ਸਕੇ। ਫਿਰ ਕੋਸ਼ਿਸ਼ ਕਰੋ।",
    deleteArm: "ਸੱਚਮੁੱਚ ਮਿਟਾਉਣਾ ਹੈ? ਫਿਰ ਦਬਾਓ", deleteBtn: "ਮਿਟਾਓ", deleteDone: "ਨੋਟ ਮਿਟ ਗਿਆ।",
    detailIntention: "ਕੱਲ੍ਹ ਦਾ ਇਰਾਦਾ", detailLocalNote: "ਇਹ ਨੋਟ ਸਿਰਫ਼ ਇਸ ਡਿਵਾਈਸ ਉੱਤੇ ਹੈ (ਸਰਵਰ ਉੱਤੇ ਭੇਜਣਾ ਬਾਕੀ ਹੈ)।", detailPeople: "ਲੋਕ",
    detailSampleNote: "ਇਹ ਨਮੂਨਾ ਨੋਟ ਹੈ — ਬਦਲਿਆ ਜਾਂ ਮਿਟਾਇਆ ਨਹੀਂ ਜਾ ਸਕਦਾ। ਉੱਪਰੋਂ ਨਮੂਨੇ ਹਟਾ ਸਕਦੇ ਹੋ।", detailSummary: "ਸੰਖੇਪ ਵਿੱਚ", detailThemes: "ਵਿਸ਼ੇ",
    detailTranscript: "ਤੁਸੀਂ ਕੀ ਕਿਹਾ", detailWin: "ਅੱਜ ਦੀ ਜਿੱਤ", diagBackend: "ਸਰਵਰ",
    diagBlob: "ਆਖ਼ਰੀ ਰਿਕਾਰਡਿੰਗ", diagDown: "ਨਹੀਂ ਮਿਲ ਰਿਹਾ", diagError: "ਆਖ਼ਰੀ ਗਲਤੀ",
    diagMime: "ਰਿਕਾਰਡਿੰਗ ਫਾਰਮੈਟ", diagNone: "ਕੁਝ ਨਹੀਂ", diagNotYet: "ਅਜੇ ਨਹੀਂ",
    diagOk: "ਮਿਲ ਰਿਹਾ ਹੈ", diagPermission: "ਮਾਈਕ ਇਜਾਜ਼ਤ", diagStatus: "ਆਖ਼ਰੀ ਜਵਾਬ",
    diagTitle: "ਮਾਈਕ ਜਾਂਚ", docDesc: "ਅੱਜ — ਆਪਣਾ ਦਿਨ ਬੋਲੋ, ਆਪਣੀ ਭਾਸ਼ਾ ਵਿੱਚ। ਕਿਸੇ ਵੀ ਭਾਰਤੀ ਭਾਸ਼ਾ ਵਿੱਚ ਆਵਾਜ਼ ਦੀ ਡਾਇਰੀ।", docTitle: "ਅੱਜ — ਆਪਣਾ ਦਿਨ ਬੋਲੋ, ਆਪਣੀ ਭਾਸ਼ਾ ਵਿੱਚ",
    durationSec: "{n} ਸਕਿੰਟ ਬੋਲੇ", editBtn: "ਬਦਲੋ", editCancel: "ਰੱਦ ਕਰੋ",
    editDone: "ਨੋਟ ਬਦਲ ਗਿਆ।", editSave: "ਰੱਖੋ", editTextLabel: "ਨੋਟ ਦਾ ਪਾਠ",
    editTitleLabel: "ਸਿਰਲੇਖ", emptyMicAction: "ਇੱਕ ਮਿੰਟ ਬੋਲੋ", entrySaved: "ਨੋਟ ਰੱਖਿਆ ਗਿਆ। ਵਧੀਆ!",
    editConflict: "ਇਹ ਨੋਟ ਕਿਸੇ ਹੋਰ ਥਾਂ ਬਦਲਿਆ ਗਿਆ ਹੈ। ਤੁਹਾਡਾ ਖਰੜਾ ਉੱਪਰ ਹੀ ਹੈ। ਮੁੜ ਰੱਖਣ ਤੋਂ ਪਹਿਲਾਂ ਰੱਖੇ ਨੋਟ ਨਾਲ ਤੁਲਨਾ ਕਰੋ।",
    editLatest: "ਸਭ ਤੋਂ ਨਵਾਂ ਰੱਖਿਆ ਨੋਟ",
    editKeepDraft: "ਮੇਰਾ ਖਰੜਾ ਰੱਖੋ",
    editUseSaved: "ਰੱਖਿਆ ਨੋਟ ਵਰਤੋ",
    editDiscard: "ਨਾ ਸਾਂਭੀਆਂ ਤਬਦੀਲੀਆਂ ਛੱਡਣੀਆਂ ਹਨ?",
    editReload: "ਖਰੜਾ ਕਾਪੀ ਕਰੋ ਅਤੇ ਸਾਂਭਣ ਤੋਂ ਪਹਿਲਾਂ Aaj ਮੁੜ ਲੋਡ ਕਰੋ। ਇਸ ਵਰਜ਼ਨ ਵਿੱਚ ਸੁਰੱਖਿਅਤ ਤਬਦੀਲੀ ਨਹੀਂ ਹੋ ਸਕਦੀ।",
    exportBody: "ਸਾਰੇ ਨੋਟਸ ਡਾਊਨਲੋਡ ਕਰੋ। ਕੋਈ ਲਾਕ-ਇਨ ਨਹੀਂ।", exportDone: "ਡਾਊਨਲੋਡ ਸ਼ੁਰੂ ਹੋ ਗਿਆ।", exportJson: "JSON ਡਾਊਨਲੋਡ",
    exportMd: "Markdown ਡਾਊਨਲੋਡ", exportPdf: "PDF / ਛਾਪੋ", exportTitle: "ਤੁਹਾਡੀ ਡਾਇਰੀ, ਤੁਹਾਡੇ ਹੱਥ",
    footerLine: "ਅੱਜ · Saaras ਸੁਣਦਾ ਹੈ · Dictate ਸਾਫ਼ ਕਰਦਾ ਹੈ · Document AI ਪੰਨਾ ਪੜ੍ਹਦਾ ਹੈ · sarvam-105b + Prism ਸਮਝਦੇ ਹਨ · Bulbul ਪੜ੍ਹਦਾ ਹੈ · Mayura ਅਨੁਵਾਦ ਕਰਦਾ ਹੈ", genericError: "ਕੁਝ ਗਲਤ ਹੋ ਗਿਆ। ਫਿਰ ਕੋਸ਼ਿਸ਼ ਕਰੋ।", greetAfternoon: "ਸਤਿ ਸ੍ਰੀ ਅਕਾਲ",
    greetEvening: "ਸ਼ੁਭ ਸ਼ਾਮ", greetMorning: "ਸਤਿ ਸ੍ਰੀ ਅਕਾਲ", greetNight: "ਬਹੁਤ ਰਾਤ ਹੋ ਗਈ",
    greetSub: "ਅੱਜ ਦਾ ਦਿਨ ਕਿਵੇਂ ਗਿਆ?", heroLede: "ਇੱਕ ਮਿੰਟ, ਕੋਈ ਵੀ ਭਾਸ਼ਾ — ਜਿਵੇਂ ਬੋਲਦੇ ਹੋ ਉਵੇਂ ਹੀ।", i18nNote: "ਇੰਟਰਫੇਸ ਦਾ ਅਨੁਵਾਦ ਖਰੜਾ ਹੈ — ਮੂਲ ਬੋਲਣ ਵਾਲੇ ਦੀ ਜਾਂਚ ਬਾਕੀ ਹੈ। ਤੁਹਾਡੀ ਗੱਲ ਜਿਵੇਂ ਹੈ ਉਵੇਂ ਹੀ ਰਹਿੰਦੀ ਹੈ।",
    insightsTitle: "ਤੁਹਾਡੇ ਦਿਨਾਂ ਦੀ ਝਲਕ", installBtn: "ਅੱਜ ਇੰਸਟਾਲ ਕਰੋ", installHint: "ਫ਼ੋਨ ਉੱਤੇ: ਬ੍ਰਾਊਜ਼ਰ ਮੀਨੂ ਤੋਂ “Add to Home Screen” ਚੁਣੋ।",
    interrupted: "ਰਿਕਾਰਡਿੰਗ ਰੁਕੀ — ਜੋ ਬੋਲਿਆ ਉਹ ਰੱਖ ਰਹੇ ਹਾਂ…", langAria: "ਭਾਸ਼ਾ ਚੁਣੋ", languagesTitle: "ਤੁਸੀਂ ਕਿਹੜੀ ਭਾਸ਼ਾ ਵਿੱਚ ਬੋਲਦੇ ਹੋ?",
    legendMid: "ਮਿਲਿਆ-ਜੁਲਿਆ", legendNeg: "ਭਾਰੀ ਦਿਨ", legendPos: "ਚੰਗਾ ਮੂਡ",
    legendSample: "ਨਮੂਨਾ", letterEmpty: "ਅਜੇ ਚਿੱਠੀ ਨਹੀਂ। ਹੁਣੇ ਲਿਖੋ — ਨਮੂਨਿਆਂ ਨਾਲ ਇਹ ਝਲਕ ਹੋਵੇਗੀ; ਤੁਹਾਡੇ ਨੋਟਸ ਤੋਂ ਬਾਅਦ ਇਹ ਤੁਹਾਡੀ ਹੋਵੇਗੀ।", letterGen: "ਮੇਰੀ ਚਿੱਠੀ ਲਿਖੋ",
    letterLangAuto: "ਆਟੋ (ਮੇਰੇ ਨੋਟਸ)", letterLangLabel: "ਚਿੱਠੀ ਦੀ ਭਾਸ਼ਾ", letterLocal: "ਸਰਵਰ ਨਹੀਂ ਮਿਲ ਰਿਹਾ, ਇਸ ਲਈ ਇਹ ਚਿੱਠੀ ਤੁਹਾਡੇ ਨੋਟਸ ਤੋਂ ਇੱਥੇ ਹੀ ਬਣਾਈ ਹੈ।",
    letterMakeNow: "ਫਿਰ ਵੀ ਹੁਣੇ ਚਿੱਠੀ ਬਣਾਓ", letterMeta: "{n} ਨੋਟਸ ਤੋਂ · ਇਹ ਹਫ਼ਤਾ", letterNoAudio: "ਇਸ ਵਾਰ ਆਵਾਜ਼ ਨਹੀਂ ਬਣੀ — ਚਿੱਠੀ ਪੜ੍ਹ ਸਕਦੇ ਹੋ।",
    letterNotEnough: "ਇਸ ਹਫ਼ਤੇ ਅਜੇ ਕਾਫ਼ੀ ਨੋਟਸ ਨਹੀਂ (ਘੱਟੋ-ਘੱਟ 2)। ਇੱਕ-ਦੋ ਦਿਨ ਬੋਲੋ, ਚਿੱਠੀ ਹੋਰ ਤੁਹਾਡੀ ਲੱਗੇਗੀ।", letterPause: "⏸ ਰੋਕੋ", letterPlay: "▶ ਸੁਣੋ",
    letterRegen: "ਫਿਰ ਲਿਖੋ", letterRetry: "ਫਿਰ ਕੋਸ਼ਿਸ਼ ਕਰੋ", letterSeekAria: "ਸੁਣਨ ਦੀ ਪ੍ਰਗਤੀ",
    letterTitle: "ਤੁਹਾਡੇ ਹਫ਼ਤੇ ਦੀ ਚਿੱਠੀ", letterWriting: "ਚਿੱਠੀ ਲਿਖ ਰਹੇ ਹਾਂ…", localTag: "ਇਸ ਡਿਵਾਈਸ ਉੱਤੇ",
    mergeBody: "“ਬੇਬੇ” ਤੇ “ਮੰਮੀ” ਇੱਕੋ ਹਨ ਤਾਂ ਮਿਲਾ ਦਿਓ — ਸਾਰੇ ਨੋਟਸ ਵਿੱਚ ਇੱਕੋ ਨਾਮ ਰਹੇਗਾ।", mergeBtn: "ਮਿਲਾਓ", mergeChoose: "ਨਾਮ ਚੁਣੋ",
    mergeConfirm: "{from} ਨੂੰ {to} ਵਿੱਚ ਮਿਲਾਉਣਾ ਹੈ? ਫਿਰ ਦਬਾਓ", mergeDone: "“{from}” ਹੁਣ “{to}” ਵਿੱਚ ਮਿਲ ਗਿਆ।", mergeFrom: "ਇਹ ਨਾਮ",
    mergeSame: "ਦੋ ਵੱਖਰੇ ਨਾਮ ਚੁਣੋ।", mergeTitle: "ਇੱਕੋ ਬੰਦਾ, ਦੋ ਨਾਮ?", mergeTo: "ਇਸ ਵਿੱਚ ਮਿਲਾਓ",
    micAria: "ਬੋਲਣ ਲਈ ਦਬਾਓ", micConsent: "ਤੁਹਾਡੀ ਆਵਾਜ਼ ਲਿਖੀ ਜਾਂਦੀ ਹੈ, ਰੱਖੀ ਨਹੀਂ ਜਾਂਦੀ।", micDenied: "ਮਾਈਕ ਦੀ ਇਜਾਜ਼ਤ ਨਹੀਂ ਮਿਲੀ। ਬ੍ਰਾਊਜ਼ਰ ਸੈਟਿੰਗਜ਼ ਵਿੱਚ ਮਾਈਕ ਚਾਲੂ ਕਰੋ, ਜਾਂ ਲਿਖ ਕੇ ਨੋਟ ਕਰੋ।",
    micProcessing: "ਸੁਣ ਕੇ ਲਿਖ ਰਹੇ ਹਾਂ…", micStop: "ਰੋਕਣ ਲਈ ਦਬਾਓ", micTap: "ਦਬਾਓ ਤੇ ਬੋਲੋ",
    moodDown: "ਭਾਰੀ", moodEmpty: "ਕੁਝ ਨੋਟਸ ਤੋਂ ਬਾਅਦ ਇੱਥੇ ਮੂਡ ਦਾ ਗ੍ਰਾਫ਼ ਦਿਖੇਗਾ।", moodLegend: "ਹਰ ਬਿੰਦੀ ਇੱਕ ਦਿਨ ਹੈ — ਉੱਚੀ ਮਤਲਬ ਚੰਗਾ ਮੂਡ।",
    moodTitle: "ਮੂਡ ਦਾ ਗ੍ਰਾਫ਼", moodUp: "ਚੰਗਾ", mood_calm: "ਸ਼ਾਂਤ",
    mood_happy: "ਖ਼ੁਸ਼", mood_mixed: "ਮਿਲਿਆ-ਜੁਲਿਆ", mood_sad: "ਉਦਾਸ",
    mood_stressed: "ਤਣਾਅ ਵਿੱਚ", mood_tired: "ਥੱਕਿਆ", navAria: "ਮੁੱਖ",
    navCalendar: "ਕੈਲੰਡਰ", navInsights: "ਝਲਕ", navLetter: "ਚਿੱਠੀ",
    navToday: "ਅੱਜ", noAudio: "ਆਵਾਜ਼ ਸੁਣੀ ਨਹੀਂ — ਥੋੜ੍ਹਾ ਲੰਬਾ ਬੋਲ ਕੇ ਫਿਰ ਕੋਸ਼ਿਸ਼ ਕਰੋ।", noEntriesYet: "ਤੁਹਾਡੇ ਆਪਣੇ ਨੋਟਸ ਅਜੇ ਨਹੀਂ। ਅੱਜ ਰਾਤ ਇੱਕ ਮਿੰਟ ਬੋਲੋ, ਫਿਰ ਪੁੱਛੋ।",
    noKey: "ਲਾਈਵ ਆਵਾਜ਼ ਅਜੇ ਚਾਲੂ ਨਹੀਂ। ਨਮੂਨੇ ਵੇਖੋ, ਜਾਂ ਲਿਖ ਕੇ ਨੋਟ ਕਰੋ।", noMic: "ਇਸ ਬ੍ਰਾਊਜ਼ਰ ਵਿੱਚ ਮਾਈਕ ਨਹੀਂ। ਹੇਠਾਂ ਲਿਖ ਕੇ ਨੋਟ ਕਰੋ।", offlineGenerationConfirm: "ਕੁਝ ਨੋਟਸ ਡਾਇਰੀ ਦੀ ਸਥਿਤੀ ਜਾਂਚਣ ਤੋਂ ਪਹਿਲਾਂ ਰੱਖੇ ਗਏ ਸਨ। ਉਹ 'ਸਭ ਮਿਟਾਓ' ਤੋਂ ਪਹਿਲਾਂ ਦੇ ਹੋ ਸਕਦੇ ਹਨ। ਉਨ੍ਹਾਂ ਨੂੰ ਮੌਜੂਦਾ ਡਾਇਰੀ ਵਿੱਚ ਵਾਪਸ ਲਿਆ ਕੇ ਭੇਜਣਾ ਹੈ?",
    onThisDayFallback: "ਤੁਹਾਡੀਆਂ ਯਾਦਾਂ ਇੱਥੇ ਵਾਪਸ ਆਉਣਗੀਆਂ", onThisDayFallbackBody: "ਕੁਝ ਦਿਨ ਬੋਲੋ — ਫਿਰ ਪੁਰਾਣੇ ਨੋਟਸ ਅੱਜ ਦੇ ਦਿਨ ਇੱਥੇ ਦਿਖਣਗੇ, ਜਿਵੇਂ ਹਫ਼ਤਾ ਪਹਿਲਾਂ ਦੀ ਗੱਲ।", onThisDayMonth: "ਇੱਕ ਮਹੀਨਾ ਪਹਿਲਾਂ ਅੱਜ ਦੇ ਦਿਨ · {date}",
    onThisDayTitle: "ਅੱਜ ਦੇ ਦਿਨ, ਪਹਿਲਾਂ", onThisDayWeek: "ਇੱਕ ਹਫ਼ਤਾ ਪਹਿਲਾਂ ਅੱਜ ਦੇ ਦਿਨ · {date}", onThisDayYear: "ਪਿਛਲੇ ਸਾਲ ਅੱਜ ਦੇ ਦਿਨ · {date}",
    onboard1Body: "ਰਾਤ ਨੂੰ ਇੱਕ ਮਿੰਟ, ਜਿਵੇਂ ਬੋਲਦੇ ਹੋ ਉਵੇਂ ਹੀ।", onboard1Title: "ਕਿਸੇ ਵੀ ਭਾਸ਼ਾ ਵਿੱਚ ਬੋਲੋ", onboard2Body: "ਮੰਮੀ ਨਾਲ ਆਖ਼ਰੀ ਵਾਰ ਕਦੋਂ ਗੱਲ ਹੋਈ? ਤੁਹਾਡੇ ਨੋਟਸ ਤੋਂ ਜਵਾਬ।",
    onboard2Title: "ਆਪਣੀ ਜ਼ਿੰਦਗੀ ਨੂੰ ਪੁੱਛੋ", onboard3Body: "ਤੁਹਾਡਾ ਹਫ਼ਤਾ, ਚਿੱਠੀ ਰੂਪ ਵਿੱਚ ਤੇ ਆਵਾਜ਼ ਵਿੱਚ।", onboard3Title: "ਐਤਵਾਰ ਦੀ ਚਿੱਠੀ",
    pendingKept: "ਰਿਕਾਰਡਿੰਗ ਇਸ ਡਿਵਾਈਸ ਉੱਤੇ ਰੱਖੀ ਹੈ — ਫਿਰ ਭੇਜ ਸਕਦੇ ਹੋ।", peopleEmpty: "ਨੋਟਸ ਵਿੱਚ ਨਾਮ ਆਉਣਗੇ ਤਾਂ ਇੱਥੇ ਦਿਖਣਗੇ।", peopleTitle: "ਤੁਹਾਡੀਆਂ ਗੱਲਾਂ ਦੇ ਲੋਕ",
    personBack: "← ਪਿੱਛੇ", personEmpty: "ਇਹ ਨਾਮ ਅਜੇ ਕਿਸੇ ਨੋਟ ਵਿੱਚ ਨਹੀਂ।", personEmptyBody: "ਬੋਲਦਿਆਂ ਇਹ ਨਾਮ ਲਓਗੇ ਤਾਂ ਇੱਥੇ ਉਸ ਦੀਆਂ ਸਾਰੀਆਂ ਯਾਦਾਂ ਇਕੱਠੀਆਂ ਹੋਣਗੀਆਂ।",
    personFirst: "ਪਹਿਲੀ ਵਾਰ {date}", personLast: "ਆਖ਼ਰੀ ਵਾਰ {date}", personMentionOne: "1 ਨੋਟ ਵਿੱਚ",
    personMentions: "{n} ਨੋਟਸ ਵਿੱਚ", personOpen: "ਨੋਟ ਖੋਲ੍ਹੋ", personOwnNote: "ਤੁਹਾਡੇ ਆਪਣੇ ਨੋਟਸ ਤੋਂ।",
    personSampleNote: "ਇਹ ਨਮੂਨਾ ਨੋਟਸ ਹਨ — ਤੁਹਾਡੇ ਆਪਣੇ ਨੋਟਸ ਵਿੱਚ ਇਹ ਨਾਮ ਅਜੇ ਨਹੀਂ ਆਇਆ।", personSampleSection: "ਨਮੂਨਾ ਨੋਟਸ ਵਿੱਚ", personTimeline: "ਤੁਹਾਡੀਆਂ ਗੱਲਾਂ ਵਿੱਚ {name}",
    personView: "{name} ਵੇਖੋ", printDiaryTitle: "ਅੱਜ — ਤੁਹਾਡੀ ਡਾਇਰੀ", printLetterTitle: "ਅੱਜ — ਹਫ਼ਤਾਵਾਰੀ ਚਿੱਠੀ",
    privacyAccept: "ਸਮਝ ਗਿਆ, ਸ਼ੁਰੂ ਕਰੀਏ", privacyBody: "<p>ਤੁਸੀਂ ਜੋ ਬੋਲਦੇ ਜਾਂ ਲਿਖਦੇ ਹੋ ਉਹ <strong>Sarvam</strong> ਕੋਲ ਜਾਂਦਾ ਹੈ — ਆਵਾਜ਼ ਤੋਂ ਲਿਖਤ (Saaras), ਸਮਝ (sarvam-105b), ਚਿੱਠੀ ਪੜ੍ਹਨ (Bulbul) ਤੇ ਅਨੁਵਾਦ (Mayura) ਲਈ। ਸਾਫ਼ ਕਾਪੀ ਲਈ Dictate ਤੇ ਮੂਡ ਦੀ ਦੂਜੀ ਰਾਏ ਲਈ Prism ਵਰਤੇ ਜਾਂਦੇ ਹਨ। ਹੱਥ-ਲਿਖੇ ਪੰਨੇ ਦੀ ਫ਼ੋਟੋ ਪੜ੍ਹਨ ਲਈ Document AI ਕੋਲ ਜਾਂਦੀ ਹੈ; Aaj ਤਸਵੀਰ ਨਹੀਂ ਰੱਖਦਾ, Sarvam Document AI ਦਾ ਡੇਟਾ 8 ਦਿਨਾਂ ਤੱਕ ਰੱਖਦਾ ਹੈ।</p><p>ਆਵਾਜ਼ ਸਰਵਰ ਉੱਤੇ ਰੱਖੀ ਨਹੀਂ ਜਾਂਦੀ। ਭੇਜਣਾ ਅਸਫ਼ਲ ਹੋਵੇ ਤਾਂ ਰਿਕਾਰਡਿੰਗ ਇਸ ਬ੍ਰਾਊਜ਼ਰ ਵਿੱਚ (IndexedDB) ਲਿਖੇ ਜਾਣ ਤੱਕ ਰਹਿੰਦੀ ਹੈ, ਫਿਰ ਮਿਟ ਜਾਂਦੀ ਹੈ। ਨੋਟ ਦਾ ਪਾਠ ਇਸ ਡਿਵਾਈਸ ਦੀ ਬੇਨਾਮੀ ਆਈਡੀ ਹੇਠ ਸਰਵਰ ਉੱਤੇ ਰਹਿੰਦਾ ਹੈ — ਖਾਤਾ ਨਹੀਂ, ਨਾਮ ਨਹੀਂ। ਸੈਟਿੰਗਜ਼ ਵਿੱਚ ਕਦੇ ਵੀ ਨਿਰਯਾਤ ਜਾਂ ਮਿਟਾਓ।</p><p>ਨਮੂਨਾ ਨੋਟਸ ਸਾਫ਼ ਨਿਸ਼ਾਨਬੱਧ ਹਨ; ਉਹ ਤੁਹਾਡੇ ਨਹੀਂ ਹਨ।</p>", privacyBrowse: "ਪਹਿਲਾਂ ਨਮੂਨੇ ਵੇਖੋ",
    privacyEyebrow: "ਸ਼ੁਰੂ ਕਰਨ ਤੋਂ ਪਹਿਲਾਂ", privacyLink: "ਗੋਪਨੀਯਤਾ", privacyTitle: "ਤੁਹਾਡੀ ਆਵਾਜ਼ ਕਿੱਥੇ ਜਾਂਦੀ ਹੈ?",
    promptLabel: "ਅੱਜ ਦਾ ਸਵਾਲ", promptNext: "ਹੋਰ ਸਵਾਲ", quoteTapHint: "ਟੈਗ ਦਬਾਓ, ਤੁਹਾਡੇ ਅਸਲ ਸ਼ਬਦ ਦਿਖਣਗੇ",
    rateLimited: "ਅੱਜ ਦੀ ਲਾਈਵ ਸੀਮਾ ਮੁੱਕ ਗਈ। ਲਿਖੇ ਨੋਟਸ ਚੱਲਣਗੇ; ਆਵਾਜ਼ ਕੱਲ੍ਹ ਫਿਰ।", recoveryBad: "ਇਹ ਕੋਡ ਠੀਕ ਨਹੀਂ ਲੱਗਦਾ।", recoveryBody: "ਇਹ ਕੋਡ ਸਾਂਭ ਕੇ ਰੱਖੋ। ਨਵੇਂ ਬ੍ਰਾਊਜ਼ਰ ਵਿੱਚ ਸੈਟਿੰਗਜ਼ ਵਿੱਚ ਪਾਉਣ ਨਾਲ ਇਹ ਡਾਇਰੀ ਵਾਪਸ ਮਿਲੇਗੀ। ਜਿਸ ਕੋਲ ਕੋਡ ਹੋਵੇਗਾ ਉਹ ਡਾਇਰੀ ਖੋਲ੍ਹ ਸਕੇਗਾ — ਪਾਸਵਰਡ ਵਾਂਗ ਰੱਖੋ।",
    recoveryCopied: "ਕੋਡ ਕਾਪੀ ਹੋ ਗਿਆ।", recoveryCopy: "ਕਾਪੀ ਕਰੋ", recoveryImportPh: "ਰਿਕਵਰੀ ਕੋਡ ਪਾਓ",
    recoveryRestore: "ਵਾਪਸ ਲਿਆਓ", recoveryTitle: "ਰਿਕਵਰੀ ਕੋਡ", reminderBody: "ਦਿਨ ਬੋਲਣ ਲਈ ਹਲਕਾ ਇਸ਼ਾਰਾ। ਅੱਜ ਖੁੱਲ੍ਹਾ ਜਾਂ ਇੰਸਟਾਲ ਹੋਵੇ ਤਾਂ ਕੰਮ ਕਰਦਾ ਹੈ।",
    reminderDenied: "ਨੋਟੀਫਿਕੇਸ਼ਨ ਦੀ ਇਜਾਜ਼ਤ ਨਹੀਂ ਮਿਲੀ।", reminderDisable: "ਬੰਦ ਕਰੋ", reminderEnable: "ਚਾਲੂ ਕਰੋ",
    reminderNotifBody: "ਇੱਕ ਮਿੰਟ, ਆਪਣੀ ਭਾਸ਼ਾ ਵਿੱਚ — ਅੱਜ ਸੁਣ ਰਿਹਾ ਹੈ।", reminderNotifTitle: "ਆਪਣਾ ਦਿਨ ਬੋਲੋ", reminderOff: "ਰਿਮਾਈਂਡਰ ਬੰਦ ਹੈ।",
    reminderOn: "{time} ਵਜੇ ਰਿਮਾਈਂਡਰ ਚਾਲੂ ਹੈ।", reminderTimeAria: "ਰਿਮਾਈਂਡਰ ਦਾ ਸਮਾਂ", reminderTitle: "ਰਾਤ ਦਾ ਰਿਮਾਈਂਡਰ",
    reminderUnsupported: "ਇਸ ਬ੍ਰਾਊਜ਼ਰ ਵਿੱਚ ਨੋਟੀਫਿਕੇਸ਼ਨ ਨਹੀਂ ਹਨ।", resurfaceWhen: "{n} ਦਿਨ ਪਹਿਲਾਂ · {date}", resurfaceYesterday: "ਕੱਲ੍ਹ · {date}",
    retry: "ਫਿਰ ਕੋਸ਼ਿਸ਼ ਕਰੋ", retryPending: "ਰਿਕਾਰਡਿੰਗ ਫਿਰ ਭੇਜੋ", sampleBadge: "ਨਮੂਨਾ ਨੋਟਸ",
    sampleBarTitle: "ਇਹ ਨਮੂਨਾ ਨੋਟਸ ਹਨ", sampleChip: "{n} ਨਮੂਨਾ ਨੋਟਸ", sampleCleared: "ਨਮੂਨੇ ਹਟਾ ਦਿੱਤੇ। ਹੁਣ ਇਹ ਡਾਇਰੀ ਸਿਰਫ਼ ਤੁਹਾਡੀ ਹੈ।",
    samplePreview: "ਨਮੂਨਾ ਨੋਟਸ ਦੀ ਝਲਕ — ਤੁਹਾਡੇ ਅੰਕੜੇ ਪਹਿਲੇ ਨੋਟ ਤੋਂ ਸ਼ੁਰੂ ਹੋਣਗੇ।", sampleTag: "ਨਮੂਨਾ", saveEntry: "ਰੱਖੋ",
    savedOnPhone: "ਫ਼ੋਨ ਉੱਤੇ ਰੱਖਿਆ", saving: "ਰੱਖ ਰਹੇ ਹਾਂ…", searchBtn: "ਲੱਭੋ",
    searchClear: "ਸਾਫ਼ ਕਰੋ", searchLabel: "ਨੋਟਸ ਲੱਭੋ", searchPlaceholder: "ਲੱਭੋ — ਬੰਦਾ, ਥਾਂ, ਪਲ…",
    settingsTitle: "ਸੈਟਿੰਗਜ਼", shareBtn: "ਕਾਰਡ ਸਾਂਝਾ ਕਰੋ", shareCanvasAria: "ਚਿੱਠੀ ਕਾਰਡ ਦੀ ਝਲਕ",
    shareCardFooter: "ਆਪਣਾ ਦਿਨ ਬੋਲੋ, ਆਪਣੀ ਭਾਸ਼ਾ ਵਿੱਚ", shareCardKicker: "ਅੱਜ · ਹਫ਼ਤਾਵਾਰੀ ਚਿੱਠੀ", shareDone: "ਕਾਰਡ ਤਿਆਰ ਹੈ।",
    shareDownload: "PNG ਡਾਊਨਲੋਡ ਕਰੋ", shareFailed: "ਕਾਰਡ ਨਹੀਂ ਬਣਿਆ। ਫਿਰ ਕੋਸ਼ਿਸ਼ ਕਰੋ।", shareHideNames: "ਨਾਮ ਲੁਕਾਓ",
    sharePickLine: "ਕਿਹੜੀ ਸਤਰ ਸਾਂਝੀ ਕਰਨੀ ਹੈ?", sharePreviewNote: "ਬਿਲਕੁਲ ਇਹੀ ਕਾਰਡ ਸਾਂਝਾ ਹੋਵੇਗਾ — ਹੋਰ ਕੁਝ ਨਹੀਂ। ਕੁਝ ਵੀ ਆਪਣੇ-ਆਪ ਪੋਸਟ ਨਹੀਂ ਹੁੰਦਾ।", shareShare: "ਸਾਂਝਾ ਕਰੋ…",
    shareTitle: "ਚਿੱਠੀ ਦਾ ਕਾਰਡ ਬਣਾਓ", showOriginal: "ਅਸਲ ਦਿਖਾਓ", skip: "ਡਾਇਰੀ ਵੱਲ ਜਾਓ",
    statDays: "ਬੋਲੇ ਦਿਨ", statStreak: "ਦਿਨਾਂ ਦੀ ਲੜੀ", statTotal: "ਕੁੱਲ ਨੋਟਸ",
    stepListening: "ਸੁਣ ਰਹੇ ਹਾਂ", stepSaved: "ਰੱਖਿਆ ਗਿਆ", stepUnderstanding: "ਸਮਝ ਰਹੇ ਹਾਂ",
    streakLabel: "ਦਿਨਾਂ ਦੀ ਲੜੀ", syncFailedTag: "ਭੇਜਣਾ ਅਸਫ਼ਲ", syncFailedToast: "ਕੁਝ ਆਫ਼ਲਾਈਨ ਨੋਟਸ ਸਰਵਰ ਉੱਤੇ ਰੱਖੇ ਨਹੀਂ ਗਏ — ਖੋਲ੍ਹ ਕੇ ਬਦਲੋ ਜਾਂ ਫਿਰ ਭੇਜੋ।",
    syncRetryBtn: "ਫਿਰ ਭੇਜੋ", synced: "ਰੱਖਿਆ ਗਿਆ", syncing: "ਭੇਜ ਰਹੇ ਹਾਂ…",
    themeAuto: "ਥੀਮ: ਆਟੋ", themeDark: "ਥੀਮ: ਡਾਰਕ", themeLight: "ਥੀਮ: ਲਾਈਟ",
    themesEmpty: "ਨੋਟਸ ਵਿੱਚ ਵਿਸ਼ੇ ਆਉਣਗੇ ਤਾਂ ਇੱਥੇ ਦਿਖਣਗੇ।", themesTitle: "ਵਾਰ-ਵਾਰ ਦੇ ਵਿਸ਼ੇ", toastClose: "ਬੰਦ ਕਰੋ",
    todayEmpty: "ਅੱਜ ਅਜੇ ਕੁਝ ਨਹੀਂ। ਉੱਪਰ ਮਾਈਕ ਦਬਾਓ ਤੇ ਬੋਲਣਾ ਸ਼ੁਰੂ ਕਰੋ।", todayEntriesTitle: "ਅੱਜ ਤੁਸੀਂ ਕੀ ਬੋਲਿਆ?", totalChip: "ਕੁੱਲ {n} ਨੋਟਸ",
    totalChipOne: "ਕੁੱਲ 1 ਨੋਟ", translateReadIn: "{lang} ਵਿੱਚ ਪੜ੍ਹੋ", translateToEn: "English ਵਿੱਚ ਪੜ੍ਹੋ",
    translateToGu: "ਗੁਜਰਾਤੀ ਵਿੱਚ ਪੜ੍ਹੋ", translating: "ਅਨੁਵਾਦ ਕਰ ਰਹੇ ਹਾਂ…", translationLabel: "ਅਨੁਵਾਦ",
    typedEmpty: "ਪਹਿਲਾਂ ਕੁਝ ਲਿਖੋ, ਫਿਰ ਰੱਖੋ।", typedLabel: "ਜਾਂ ਇੱਥੇ ਲਿਖੋ:", typedPlaceholder: "ਅੱਜ ਕੀ ਹੋਇਆ? ਜਿਵੇਂ ਬੋਲਦੇ ਹੋ ਉਵੇਂ ਲਿਖੋ…",
    dictateBtn: "ਸਾਫ਼ ਕਾਪੀ ਬੋਲੋ (30 ਸਕਿੰਟ)", dictateStop: "ਰੋਕੋ",
    dictateHint: "ਛੋਟਾ ਨੋਟ ਬੋਲੋ — ਤੁਹਾਡੇ ਸਹੀ ਸ਼ਬਦ ਰੱਖੇ ਜਾਣਗੇ, ਸਾਫ਼ ਕਾਪੀ ਨਾਲ ਰਹੇਗੀ।", dictateProcessing: "ਸਾਫ਼ ਕਾਪੀ ਬਣਾ ਰਹੇ ਹਾਂ…",
    dictateNote: "ਉੱਪਰ ਵਾਲੇ ਡੱਬੇ ਵਿੱਚ ਤੁਹਾਡੇ ਸਹੀ ਸ਼ਬਦ ਹਨ — ਉਹੀ ਰੱਖੇ ਜਾਣਗੇ। ਸਾਫ਼ ਕਾਪੀ ਨਾਲ ਰਹੇਗੀ, ਅਸਲ ਸ਼ਬਦ ਨਹੀਂ ਬਦਲਣਗੇ।", dictateDegraded: "ਇਸ ਵਾਰ ਸਾਫ਼ ਕਾਪੀ ਨਹੀਂ ਬਣੀ, ਇਸ ਲਈ ਅਸਲ ਸ਼ਬਦ ਹੀ ਵਿਖਾਏ ਹਨ।",
    dictateCorrections: "ਨਾਂ ਠੀਕ ਕੀਤੇ:", cleanCopyLabel: "ਸਾਫ਼ ਕਾਪੀ",
    verbatimLabel: "ਸਹੀ ਸ਼ਬਦ", photoBtn: "ਹੱਥ-ਲਿਖੇ ਪੰਨੇ ਦੀ ਫ਼ੋਟੋ ਖਿੱਚੋ",
    photoLangAria: "ਪੰਨੇ ਦੀ ਭਾਸ਼ਾ", photoPrivacy: "ਫ਼ੋਟੋ ਹੱਥ-ਲਿਖਤ ਪੜ੍ਹਨ ਲਈ Sarvam Document AI ਕੋਲ ਜਾਂਦੀ ਹੈ। Aaj ਤਸਵੀਰ ਨਹੀਂ ਰੱਖਦਾ; Sarvam Document AI ਦਾ ਡੇਟਾ 8 ਦਿਨਾਂ ਤੱਕ ਰੱਖਦਾ ਹੈ। ਕੁਝ ਰੱਖਣ ਤੋਂ ਪਹਿਲਾਂ ਤੁਸੀਂ ਪਾਠ ਜਾਂਚ ਕੇ ਬਦਲ ਸਕਦੇ ਹੋ।",
    photoReading: "ਪੰਨਾ ਪੜ੍ਹ ਰਹੇ ਹਾਂ…", photoPreviewLabel: "ਅਸੀਂ ਜੋ ਪੜ੍ਹਿਆ — ਜਾਂਚ ਕੇ ਬਦਲੋ",
    photoPartial: "ਪੰਨੇ ਦਾ ਕੁਝ ਹਿੱਸਾ ਹੀ ਪੜ੍ਹਿਆ ਗਿਆ ਹੋ ਸਕਦਾ ਹੈ — ਰੱਖਣ ਤੋਂ ਪਹਿਲਾਂ ਧਿਆਨ ਨਾਲ ਜਾਂਚੋ।", photoConfirm: "ਇਹ ਨੋਟ ਰੱਖੋ",
    photoDiscard: "ਰਹਿਣ ਦਿਓ", photoTooBig: "ਫ਼ੋਟੋ 8MB ਤੋਂ ਵੱਡੀ ਹੈ। ਨੇੜਿਓਂ, ਸਿੱਧੀ ਫ਼ੋਟੋ ਫਿਰ ਖਿੱਚੋ।",
    photoType: "ਸਿਰਫ਼ JPEG ਜਾਂ PNG ਫ਼ੋਟੋ ਚੱਲੇਗੀ।", sourcePhoto: "ਫ਼ੋਟੋ ਤੋਂ",
    sourceDictate: "Dictate",
    typedToggle: "ਲਿਖਣਾ ਹੈ?", voiceBody: "ਐਤਵਾਰ ਦੀ ਚਿੱਠੀ ਕੌਣ ਪੜ੍ਹੇਗਾ?", voiceChosen: "ਆਵਾਜ਼ ਰੱਖੀ ਗਈ।",
    voiceFailed: "ਆਵਾਜ਼ ਸੁਣੀ ਨਹੀਂ। ਫਿਰ ਕੋਸ਼ਿਸ਼ ਕਰੋ।", voicePreview: "ਸੁਣੋ", voiceTitle: "ਚਿੱਠੀ ਦੀ ਆਵਾਜ਼",
    weeklyInsightBody: "ਇਸ ਹਫ਼ਤੇ ਤੁਸੀਂ {d} ਦਿਨਾਂ ਵਿੱਚ {n} ਵਾਰ ਬੋਲਿਆ।", weeklyInsightLightest: "ਸਭ ਤੋਂ ਹਲਕਾ ਦਿਨ {date} ਸੀ।", weeklyInsightPerson: "{name} {k} ਨੋਟਸ ਵਿੱਚ ਆਏ।",
    weeklyInsightSample: "ਨਮੂਨਾ ਨੋਟਸ ਤੋਂ ਝਲਕ।", weeklyInsightTitle: "ਇਹ ਹਫ਼ਤਾ, ਇੱਕ ਸਤਰ ਵਿੱਚ",
  },
  od: {
    askBtn: "ପଚାରନ୍ତୁ", askEmpty: "ପ୍ରଥମେ ପ୍ରଶ୍ନ ଲେଖନ୍ତୁ କିମ୍ବା କୁହନ୍ତୁ।", askEx1: "ଏହି ସପ୍ତାହର ସବୁଠୁ ଭଲ କଥା କ'ଣ ଥିଲା?",
    askEx2: "ଶେଷ ଥର କେବେ ଥକା ଲାଗିଲା?", askEx3: "ଆସନ୍ତାକାଲି ପାଇଁ ମୁଁ କ'ଣ ସ୍ଥିର କରିଥିଲି?", askFrom: "ଏହି ଲେଖାଗୁଡ଼ିକରୁ:",
    askLabel: "ଆପଣଙ୍କ ପ୍ରଶ୍ନ", askLocal: "ସର୍ଭର ମିଳୁନାହିଁ — ଏହି ଉତ୍ତର ଆପଣଙ୍କ ଲେଖା ଖୋଜି ଦିଆଗଲା।", askMic: "କହି ପଚାରନ୍ତୁ",
    askNoMatch: "ମେଳ ଖାଉଥିବା ଅଂଶ ମିଳିଲା ନାହିଁ। ଅନ୍ୟ ଶବ୍ଦ ବା ତାରିଖ ଚେଷ୍ଟା କରନ୍ତୁ।", askPlaceholder: "ଯେପରି ଏହି ସପ୍ତାହର ସବୁଠୁ ଭଲ କଥା କ'ଣ ଥିଲା?", askRetry: "ପୁଣି ପଚାରନ୍ତୁ",
    askThinking: "ଲେଖା ଖୋଜୁଛୁ…", askTitle: "“ମୁଁ କେବେ କହିଥିଲି…?”", audioFailed: "ସ୍ୱର ପଠାଇବାରେ ଅସୁବିଧା ହେଲା। ପୁଣି ଚେଷ୍ଟା କରନ୍ତୁ, କିମ୍ବା ଲେଖି ଲେଖା କରନ୍ତୁ।",
    backendDown: "ସର୍ଭର ମିଳୁନାହିଁ। ନମୁନା ଏବଂ ଏହି ଡିଭାଇସର ଲେଖା ଦେଖାଉଛୁ — ଲେଖା ଏଠାରେ ରହିବ।", brandAria: "ଆଜି — ମୁଖ୍ୟ ପୃଷ୍ଠା", brandName: "ଆଜି",
    calAllTitle: "ସବୁ ଲେଖା", calDayTitle: "{date}ର ଲେଖା", calEmptyAll: "ଏପର୍ଯ୍ୟନ୍ତ ଲେଖା ନାହିଁ। ଆଜିର ପୃଷ୍ଠାରେ କହି ଆରମ୍ଭ କରନ୍ତୁ।",
    calEmptyDay: "ଏହି ଦିନରେ ଲେଖା ନାହିଁ।", calEmptySearch: "“{q}” ପାଇଁ କିଛି ମିଳିଲା ନାହିଁ। ଅନ୍ୟ ଶବ୍ଦ ଚେଷ୍ଟା କରନ୍ତୁ।", calNext: "ପର ମାସ",
    calPrev: "ପୂର୍ବ ମାସ", calSearchTitle: "“{q}” ପାଇଁ {n}ଟି ଲେଖା", calSearchTitleOne: "“{q}” ପାଇଁ 1ଟି ଲେଖା",
    calShowAll: "ସବୁ ଲେଖା", calToday: "ଆଜି", calendarTitle: "ଦିନକୁ ଦିନ",
    clearSample: "ନମୁନା ହଟାନ୍ତୁ", clearSampleArm: "ସତରେ ନମୁନା ହଟାଇବେ? ପୁଣି ଦବାନ୍ତୁ", close: "ବନ୍ଦ କରନ୍ତୁ",
    dangerBody: "ଆପଣଙ୍କ ସବୁ ଲେଖା ସବୁଦିନ ପାଇଁ ଯିବ। ନମୁନା ଲେଖାର କିଛି ହେବ ନାହିଁ।", dangerTitle: "ସବୁ ମୁଛିବେ?", deleteAll: "ମୋର ସବୁ ଲେଖା ମୁଛନ୍ତୁ",
    deleteAllArm: "ସତରେ? ମୁଛିବାକୁ ପୁଣି ଦବାନ୍ତୁ", deleteAllDone: "ଆପଣଙ୍କ ସବୁ ଲେଖା ମୁଛିହେଲା।", deleteAllFailed: "ସବୁ ଲେଖା ମୁଛିହେଲା ନାହିଁ। ପୁଣି ଚେଷ୍ଟା କରନ୍ତୁ।",
    deleteArm: "ସତରେ ମୁଛିବେ? ପୁଣି ଦବାନ୍ତୁ", deleteBtn: "ମୁଛନ୍ତୁ", deleteDone: "ଲେଖା ମୁଛିହେଲା।",
    detailIntention: "ଆସନ୍ତାକାଲିର ଇଚ୍ଛା", detailLocalNote: "ଏହି ଲେଖା କେବଳ ଏହି ଡିଭାଇସରେ ଅଛି (ସର୍ଭରକୁ ପଠାଇବା ବାକି)।", detailPeople: "ଲୋକ",
    detailSampleNote: "ଏହା ନମୁନା ଲେଖା — ବଦଳାଯାଇ କିମ୍ବା ମୁଛାଯାଇ ପାରିବ ନାହିଁ। ଉପରୁ ନମୁନା ହଟାଇପାରିବେ।", detailSummary: "ସଂକ୍ଷେପରେ", detailThemes: "ବିଷୟ",
    detailTranscript: "ଆପଣ ଯାହା କହିଲେ", detailWin: "ଆଜିର ଜୟ", diagBackend: "ସର୍ଭର",
    diagBlob: "ଶେଷ ରେକର୍ଡିଂ", diagDown: "ମିଳୁନାହିଁ", diagError: "ଶେଷ ଭୁଲ୍",
    diagMime: "ରେକର୍ଡିଂ ଫର୍ମାଟ୍", diagNone: "କିଛି ନାହିଁ", diagNotYet: "ଏପର୍ଯ୍ୟନ୍ତ ନୁହେଁ",
    diagOk: "ମିଳୁଛି", diagPermission: "ମାଇକ୍ ଅନୁମତି", diagStatus: "ଶେଷ ଉତ୍ତର",
    diagTitle: "ମାଇକ୍ ଯାଞ୍ଚ", docDesc: "ଆଜି — ଆପଣଙ୍କ ଦିନ କୁହନ୍ତୁ, ଆପଣଙ୍କ ଭାଷାରେ। ଯେକୌଣସି ଭାରତୀୟ ଭାଷାରେ ସ୍ୱର ଡାଏରୀ।", docTitle: "ଆଜି — ଆପଣଙ୍କ ଦିନ କୁହନ୍ତୁ, ଆପଣଙ୍କ ଭାଷାରେ",
    durationSec: "{n} ସେକେଣ୍ଡ କହିଲେ", editBtn: "ବଦଳାନ୍ତୁ", editCancel: "ବାତିଲ୍ କରନ୍ତୁ",
    editDone: "ଲେଖା ବଦଳିଲା।", editSave: "ରଖନ୍ତୁ", editTextLabel: "ଲେଖାର ପାଠ୍ୟ",
    editTitleLabel: "ଶୀର୍ଷକ", emptyMicAction: "ଏକ ମିନିଟ୍ କୁହନ୍ତୁ", entrySaved: "ଲେଖା ରହିଲା। ବହୁତ ଭଲ!",
    editConflict: "ଏହି ଲେଖା ଅନ୍ୟ ଜାଗାରେ ବଦଳିଛି। ଆପଣଙ୍କ ଖସଡ଼ା ଉପରେ ଅଛି। ପୁଣି ରଖିବା ପୂର୍ବରୁ ରଖାଯାଇଥିବା ଲେଖା ସହ ତୁଳନା କରନ୍ତୁ।",
    editLatest: "ଶେଷରେ ରଖାଯାଇଥିବା ଲେଖା",
    editKeepDraft: "ମୋ ଖସଡ଼ା ରଖନ୍ତୁ",
    editUseSaved: "ରଖାଯାଇଥିବା ଲେଖା ବ୍ୟବହାର କରନ୍ତୁ",
    editDiscard: "ନ ରଖିଥିବା ପରିବର୍ତ୍ତନ ଛାଡ଼ିଦେବେ?",
    editReload: "ଖସଡ଼ା କପି କରି ରଖିବା ପୂର୍ବରୁ Aaj ପୁଣି ଲୋଡ୍ କରନ୍ତୁ। ଏହି ସଂସ୍କରଣରେ ସୁରକ୍ଷିତ ଭାବେ ବଦଳାଇ ହେବନାହିଁ।",
    exportBody: "ସବୁ ଲେଖା ଡାଉନଲୋଡ୍ କରନ୍ତୁ। କୌଣସି ଲକ୍-ଇନ୍ ନାହିଁ।", exportDone: "ଡାଉନଲୋଡ୍ ଆରମ୍ଭ ହେଲା।", exportJson: "JSON ଡାଉନଲୋଡ୍",
    exportMd: "Markdown ଡାଉନଲୋଡ୍", exportPdf: "PDF / ଛାପନ୍ତୁ", exportTitle: "ଆପଣଙ୍କ ଡାଏରୀ, ଆପଣଙ୍କ ହାତରେ",
    footerLine: "ଆଜି · Saaras ଶୁଣେ · Dictate ସଫା କରେ · Document AI ପୃଷ୍ଠା ପଢ଼େ · sarvam-105b + Prism ବୁଝନ୍ତି · Bulbul ପଢ଼େ · Mayura ଅନୁବାଦ କରେ", genericError: "କିଛି ଭୁଲ୍ ହେଲା। ପୁଣି ଚେଷ୍ଟା କରନ୍ତୁ।", greetAfternoon: "ନମସ୍କାର",
    greetEvening: "ଶୁଭ ସନ୍ଧ୍ୟା", greetMorning: "ସୁପ୍ରଭାତ", greetNight: "ବହୁତ ରାତି ହେଲା",
    greetSub: "ଆଜିର ଦିନ କେମିତି ଗଲା?", heroLede: "ଏକ ମିନିଟ୍, ଯେକୌଣସି ଭାଷା — ଯେମିତି କୁହନ୍ତି ସେମିତି।", i18nNote: "ଇଣ୍ଟରଫେସ୍ ଅନୁବାଦ ଖସଡ଼ା — ମାତୃଭାଷୀ ଯାଞ୍ଚ ବାକି। ଆପଣଙ୍କ କଥା ଯେମିତି ଅଛି ସେମିତି ରହେ।",
    insightsTitle: "ଆପଣଙ୍କ ଦିନଗୁଡ଼ିକର ଝଲକ", installBtn: "ଆଜି ଇନଷ୍ଟଲ୍ କରନ୍ତୁ", installHint: "ଫୋନରେ: ବ୍ରାଉଜର ମେନୁରୁ “Add to Home Screen” ବାଛନ୍ତୁ।",
    interrupted: "ରେକର୍ଡିଂ ଅଟକିଲା — ଯାହା କହିଲେ ତାହା ରଖୁଛୁ…", langAria: "ଭାଷା ବାଛନ୍ତୁ", languagesTitle: "ଆପଣ କେଉଁ ଭାଷାରେ କୁହନ୍ତି?",
    legendMid: "ମିଶ୍ର", legendNeg: "ଭାରୀ ଦିନ", legendPos: "ଭଲ ମନ",
    legendSample: "ନମୁନା", letterEmpty: "ଏପର୍ଯ୍ୟନ୍ତ ଚିଠି ନାହିଁ। ଏବେ ଲେଖନ୍ତୁ — ନମୁନା ସହ ଏହା ଝଲକ ହେବ; ଆପଣଙ୍କ ଲେଖା ପରେ ଏହା ଆପଣଙ୍କର ହେବ।", letterGen: "ମୋ ଚିଠି ଲେଖନ୍ତୁ",
    letterLangAuto: "ଅଟୋ (ମୋ ଲେଖା)", letterLangLabel: "ଚିଠିର ଭାଷା", letterLocal: "ସର୍ଭର ମିଳୁନାହିଁ, ତେଣୁ ଏହି ଚିଠି ଆପଣଙ୍କ ଲେଖାରୁ ଏଠାରେ ତିଆରି ହେଲା।",
    letterMakeNow: "ତଥାପି ଏବେ ଚିଠି ତିଆରି କରନ୍ତୁ", letterMeta: "{n}ଟି ଲେଖାରୁ · ଏହି ସପ୍ତାହ", letterNoAudio: "ଏଥର ଶବ୍ଦ ହେଲା ନାହିଁ — ଚିଠି ପଢ଼ିପାରିବେ।",
    letterNotEnough: "ଏହି ସପ୍ତାହରେ ଏପର୍ଯ୍ୟନ୍ତ ଯଥେଷ୍ଟ ଲେଖା ନାହିଁ (ଅତିକମରେ 2ଟି)। ଏକ-ଦୁଇ ଦିନ କୁହନ୍ତୁ, ଚିଠି ଅଧିକ ଆପଣଙ୍କ ପରି ଲାଗିବ।", letterPause: "⏸ ଅଟକାନ୍ତୁ", letterPlay: "▶ ଶୁଣନ୍ତୁ",
    letterRegen: "ପୁଣି ଲେଖନ୍ତୁ", letterRetry: "ପୁଣି ଚେଷ୍ଟା କରନ୍ତୁ", letterSeekAria: "ଶୁଣିବାର ଅଗ୍ରଗତି",
    letterTitle: "ଆପଣଙ୍କ ସପ୍ତାହର ଚିଠି", letterWriting: "ଚିଠି ଲେଖୁଛୁ…", localTag: "ଏହି ଡିଭାଇସରେ",
    mergeBody: "“ମା” ଏବଂ “ମମ୍ମୀ” ଜଣେ ହେଲେ ମିଶାନ୍ତୁ — ସବୁ ଲେଖାରେ ଗୋଟିଏ ନାମ ରହିବ।", mergeBtn: "ମିଶାନ୍ତୁ", mergeChoose: "ନାମ ବାଛନ୍ତୁ",
    mergeConfirm: "{from}କୁ {to}ରେ ମିଶାଇବେ? ପୁଣି ଦବାନ୍ତୁ", mergeDone: "“{from}” ଏବେ “{to}”ରେ ମିଶିଗଲା।", mergeFrom: "ଏହି ନାମ",
    mergeSame: "ଦୁଇଟି ଅଲଗା ନାମ ବାଛନ୍ତୁ।", mergeTitle: "ଜଣେ ଲୋକ, ଦୁଇ ନାମ?", mergeTo: "ଏଥିରେ ମିଶାନ୍ତୁ",
    micAria: "କହିବାକୁ ଦବାନ୍ତୁ", micConsent: "ଆପଣଙ୍କ ସ୍ୱର ଲେଖାଯାଏ, ରଖାଯାଏ ନାହିଁ।", micDenied: "ମାଇକ୍ ଅନୁମତି ମିଳିଲା ନାହିଁ। ବ୍ରାଉଜର ସେଟିଂସ୍ରେ ମାଇକ୍ ଚାଲୁ କରନ୍ତୁ, କିମ୍ବା ଲେଖି ଲେଖା କରନ୍ତୁ।",
    micProcessing: "ଶୁଣି ଲେଖୁଛୁ…", micStop: "ଅଟକାଇବାକୁ ଦବାନ୍ତୁ", micTap: "ଦବାଇ କୁହନ୍ତୁ",
    moodDown: "ଭାରୀ", moodEmpty: "କିଛି ଲେଖା ପରେ ଏଠାରେ ମନର ଗ୍ରାଫ୍ ଦେଖାଯିବ।", moodLegend: "ପ୍ରତ୍ୟେକ ବିନ୍ଦୁ ଏକ ଦିନ — ଉପରେ ମାନେ ଭଲ ମନ।",
    moodTitle: "ମନର ଗ୍ରାଫ୍", moodUp: "ଭଲ", mood_calm: "ଶାନ୍ତ",
    mood_happy: "ଖୁସି", mood_mixed: "ମିଶ୍ର", mood_sad: "ଦୁଃଖୀ",
    mood_stressed: "ଚାପରେ", mood_tired: "ଥକା", navAria: "ମୁଖ୍ୟ",
    navCalendar: "କ୍ୟାଲେଣ୍ଡର", navInsights: "ଝଲକ", navLetter: "ଚିଠି",
    navToday: "ଆଜି", noAudio: "ଶବ୍ଦ ଶୁଣାଗଲା ନାହିଁ — ଟିକେ ଅଧିକ ସମୟ କହି ପୁଣି ଚେଷ୍ଟା କରନ୍ତୁ।", noEntriesYet: "ଆପଣଙ୍କ ନିଜ ଲେଖା ଏପର୍ଯ୍ୟନ୍ତ ନାହିଁ। ଆଜି ରାତିରେ ଏକ ମିନିଟ୍ କୁହନ୍ତୁ, ତା'ପରେ ପଚାରନ୍ତୁ।",
    noKey: "ଲାଇଭ୍ ସ୍ୱର ଏପର୍ଯ୍ୟନ୍ତ ଚାଲୁ ନାହିଁ। ନମୁନା ଦେଖନ୍ତୁ, କିମ୍ବା ଲେଖି ଲେଖା କରନ୍ତୁ।", noMic: "ଏହି ବ୍ରାଉଜରରେ ମାଇକ୍ ନାହିଁ। ତଳେ ଲେଖି ଲେଖା କରନ୍ତୁ।", offlineGenerationConfirm: "କିଛି ଲେଖା ଡାଏରୀ ସ୍ଥିତି ଯାଞ୍ଚ ପୂର୍ବରୁ ରଖାଯାଇଥିଲା। ସେଗୁଡ଼ିକ 'ସବୁ ମୁଛନ୍ତୁ' ପୂର୍ବରୁ ହୋଇପାରେ। ସେଗୁଡ଼ିକୁ ବର୍ତ୍ତମାନ ଡାଏରୀକୁ ଫେରାଇ ପଠାଇବେ?",
    onThisDayFallback: "ଆପଣଙ୍କ ସ୍ମୃତି ଏଠାକୁ ଫେରିବ", onThisDayFallbackBody: "କିଛି ଦିନ କୁହନ୍ତୁ — ତା'ପରେ ପୁରୁଣା ଲେଖା ଆଜିର ଦିନରେ ଏଠାରେ ଦେଖାଯିବ, ଯେପରି ଏକ ସପ୍ତାହ ପୂର୍ବର କଥା।", onThisDayMonth: "ଏକ ମାସ ପୂର୍ବେ ଆଜିର ଦିନରେ · {date}",
    onThisDayTitle: "ଆଜିର ଦିନରେ, ପୂର୍ବେ", onThisDayWeek: "ଏକ ସପ୍ତାହ ପୂର୍ବେ ଆଜିର ଦିନରେ · {date}", onThisDayYear: "ଗତ ବର୍ଷ ଆଜିର ଦିନରେ · {date}",
    onboard1Body: "ରାତିରେ ଏକ ମିନିଟ୍, ଯେମିତି କୁହନ୍ତି ସେମିତି।", onboard1Title: "ଯେକୌଣସି ଭାଷାରେ କୁହନ୍ତୁ", onboard2Body: "ମା' ସହ ଶେଷ ଥର କେବେ କଥା ହେଲା? ଆପଣଙ୍କ ଲେଖାରୁ ଉତ୍ତର।",
    onboard2Title: "ଆପଣଙ୍କ ଜୀବନକୁ ପଚାରନ୍ତୁ", onboard3Body: "ଆପଣଙ୍କ ସପ୍ତାହ, ଚିଠି ରୂପରେ ଏବଂ ସ୍ୱରରେ।", onboard3Title: "ରବିବାର ଚିଠି",
    pendingKept: "ରେକର୍ଡିଂ ଏହି ଡିଭାଇସରେ ରହିଛି — ପୁଣି ପଠାଇପାରିବେ।", peopleEmpty: "ଲେଖାରେ ନାମ ଆସିଲେ ଏଠାରେ ଦେଖାଯିବ।", peopleTitle: "ଆପଣଙ୍କ କାହାଣୀର ଲୋକ",
    personBack: "← ପଛକୁ", personEmpty: "ଏହି ନାମ ଏପର୍ଯ୍ୟନ୍ତ କୌଣସି ଲେଖାରେ ନାହିଁ।", personEmptyBody: "କହିବା ସମୟରେ ଏହି ନାମ ନେଲେ ଏଠାରେ ତାଙ୍କର ସବୁ ସ୍ମୃତି ଏକାଠି ହେବ।",
    personFirst: "ପ୍ରଥମେ {date}", personLast: "ଶେଷରେ {date}", personMentionOne: "1ଟି ଲେଖାରେ",
    personMentions: "{n}ଟି ଲେଖାରେ", personOpen: "ଲେଖା ଖୋଲନ୍ତୁ", personOwnNote: "ଆପଣଙ୍କ ନିଜ ଲେଖାରୁ।",
    personSampleNote: "ଏଗୁଡ଼ିକ ନମୁନା ଲେଖା — ଆପଣଙ୍କ ନିଜ ଲେଖାରେ ଏହି ନାମ ଏପର୍ଯ୍ୟନ୍ତ ଆସିନାହିଁ।", personSampleSection: "ନମୁନା ଲେଖାରେ", personTimeline: "ଆପଣଙ୍କ କାହାଣୀରେ {name}",
    personView: "{name} ଦେଖନ୍ତୁ", printDiaryTitle: "ଆଜି — ଆପଣଙ୍କ ଡାଏରୀ", printLetterTitle: "ଆଜି — ସାପ୍ତାହିକ ଚିଠି",
    privacyAccept: "ବୁଝିଲି, ଆରମ୍ଭ କରିବା", privacyBody: "<p>ଆପଣ ଯାହା କୁହନ୍ତି କିମ୍ବା ଲେଖନ୍ତି ତାହା <strong>Sarvam</strong> ପାଖକୁ ଯାଏ — ସ୍ୱରରୁ ଲେଖା (Saaras), ବୁଝିବା (sarvam-105b), ଚିଠି ପଢ଼ିବା (Bulbul) ଏବଂ ଅନୁବାଦ (Mayura) ପାଇଁ। ସଫା କପି ପାଇଁ Dictate ଏବଂ ମନୋଭାବର ଦ୍ୱିତୀୟ ମତ ପାଇଁ Prism ବ୍ୟବହାର ହୁଏ। ହାତଲେଖା ପୃଷ୍ଠାର ଫଟୋ ପଢ଼ିବାକୁ Document AI ପାଖକୁ ଯାଏ; Aaj ଛବି ରଖେ ନାହିଁ, Sarvam Document AI ଡାଟା 8 ଦିନ ପର୍ଯ୍ୟନ୍ତ ରଖେ।</p><p>ସ୍ୱର ସର୍ଭରରେ ରଖାଯାଏ ନାହିଁ। ପଠାଇବା ବିଫଳ ହେଲେ ରେକର୍ଡିଂ ଏହି ବ୍ରାଉଜରରେ (IndexedDB) ଲେଖାହେବା ପର୍ଯ୍ୟନ୍ତ ରହେ, ତା'ପରେ ମୁଛିହୁଏ। ଲେଖାର ପାଠ୍ୟ ଏହି ଡିଭାଇସର ବେନାମୀ ଆଇଡି ଅଧୀନରେ ସର୍ଭରରେ ରହେ — ଖାତା ନାହିଁ, ନାମ ନାହିଁ। ସେଟିଂସ୍ରେ ଯେକୌଣସି ସମୟରେ ରପ୍ତାନି କିମ୍ବା ମୁଛନ୍ତୁ।</p><p>ନମୁନା ଲେଖା ସ୍ପଷ୍ଟ ଭାବେ ଚିହ୍ନିତ; ସେଗୁଡ଼ିକ ଆପଣଙ୍କର ନୁହେଁ।</p>", privacyBrowse: "ପ୍ରଥମେ ନମୁନା ଦେଖନ୍ତୁ",
    privacyEyebrow: "ଆରମ୍ଭ କରିବା ପୂର୍ବରୁ", privacyLink: "ଗୋପନୀୟତା", privacyTitle: "ଆପଣଙ୍କ ସ୍ୱର କୁଆଡ଼େ ଯାଏ?",
    promptLabel: "ଆଜିର ପ୍ରଶ୍ନ", promptNext: "ଆଉ ଏକ ପ୍ରଶ୍ନ", quoteTapHint: "ଟ୍ୟାଗ୍ ଦବାନ୍ତୁ, ଆପଣଙ୍କ ମୂଳ ଶବ୍ଦ ଦେଖାଯିବ",
    rateLimited: "ଆଜିର ଲାଇଭ୍ ସୀମା ଶେଷ। ଲେଖା ଚାଲିବ; ସ୍ୱର ଆସନ୍ତାକାଲି ପୁଣି।", recoveryBad: "ଏହି କୋଡ୍ ଠିକ୍ ଲାଗୁନାହିଁ।", recoveryBody: "ଏହି କୋଡ୍ ସୁରକ୍ଷିତ ରଖନ୍ତୁ। ନୂଆ ବ୍ରାଉଜରରେ ସେଟିଂସ୍ରେ ବସାଇଲେ ଏହି ଡାଏରୀ ଫେରିପାଇବେ। ଯାହା ପାଖରେ କୋଡ୍ ଥିବ ସେ ଡାଏରୀ ଖୋଲିପାରିବ — ପାସୱାର୍ଡ ପରି ରଖନ୍ତୁ।",
    recoveryCopied: "କୋଡ୍ କପି ହେଲା।", recoveryCopy: "କପି କରନ୍ତୁ", recoveryImportPh: "ରିକଭରୀ କୋଡ୍ ବସାନ୍ତୁ",
    recoveryRestore: "ଫେରାଇ ଆଣନ୍ତୁ", recoveryTitle: "ରିକଭରୀ କୋଡ୍", reminderBody: "ଦିନ କହିବାକୁ ହାଲୁକା ଇଶାରା। ଆଜି ଖୋଲା କିମ୍ବା ଇନଷ୍ଟଲ୍ ଥିଲେ କାମ କରେ।",
    reminderDenied: "ନୋଟିଫିକେସନ୍ ଅନୁମତି ମିଳିଲା ନାହିଁ।", reminderDisable: "ବନ୍ଦ କରନ୍ତୁ", reminderEnable: "ଚାଲୁ କରନ୍ତୁ",
    reminderNotifBody: "ଏକ ମିନିଟ୍, ଆପଣଙ୍କ ଭାଷାରେ — ଆଜି ଶୁଣୁଛି।", reminderNotifTitle: "ଆପଣଙ୍କ ଦିନ କୁହନ୍ତୁ", reminderOff: "ରିମାଇଣ୍ଡର ବନ୍ଦ ଅଛି।",
    reminderOn: "{time}ରେ ରିମାଇଣ୍ଡର ଚାଲୁ ଅଛି।", reminderTimeAria: "ରିମାଇଣ୍ଡର ସମୟ", reminderTitle: "ରାତି ରିମାଇଣ୍ଡର",
    reminderUnsupported: "ଏହି ବ୍ରାଉଜରରେ ନୋଟିଫିକେସନ୍ ନାହିଁ।", resurfaceWhen: "{n} ଦିନ ପୂର୍ବେ · {date}", resurfaceYesterday: "ଗତକାଲି · {date}",
    retry: "ପୁଣି ଚେଷ୍ଟା କରନ୍ତୁ", retryPending: "ରେକର୍ଡିଂ ପୁଣି ପଠାନ୍ତୁ", sampleBadge: "ନମୁନା ଲେଖା",
    sampleBarTitle: "ଏଗୁଡ଼ିକ ନମୁନା ଲେଖା", sampleChip: "{n}ଟି ନମୁନା ଲେଖା", sampleCleared: "ନମୁନା ହଟିଲା। ଏବେ ଏହି ଡାଏରୀ କେବଳ ଆପଣଙ୍କର।",
    samplePreview: "ନମୁନା ଲେଖାର ଝଲକ — ଆପଣଙ୍କ ହିସାବ ପ୍ରଥମ ଲେଖାରୁ ଆରମ୍ଭ ହେବ।", sampleTag: "ନମୁନା", saveEntry: "ରଖନ୍ତୁ",
    savedOnPhone: "ଫୋନରେ ରହିଲା", saving: "ରଖୁଛୁ…", searchBtn: "ଖୋଜନ୍ତୁ",
    searchClear: "ସଫା କରନ୍ତୁ", searchLabel: "ଲେଖା ଖୋଜନ୍ତୁ", searchPlaceholder: "ଖୋଜନ୍ତୁ — ଲୋକ, ଜାଗା, ମୁହୂର୍ତ୍ତ…",
    settingsTitle: "ସେଟିଂସ୍", shareBtn: "କାର୍ଡ ସେୟାର କରନ୍ତୁ", shareCanvasAria: "ଚିଠି କାର୍ଡର ଝଲକ",
    shareCardFooter: "ଆପଣଙ୍କ ଦିନ କୁହନ୍ତୁ, ଆପଣଙ୍କ ଭାଷାରେ", shareCardKicker: "ଆଜି · ସାପ୍ତାହିକ ଚିଠି", shareDone: "କାର୍ଡ ପ୍ରସ୍ତୁତ।",
    shareDownload: "PNG ଡାଉନଲୋଡ୍ କରନ୍ତୁ", shareFailed: "କାର୍ଡ ହେଲା ନାହିଁ। ପୁଣି ଚେଷ୍ଟା କରନ୍ତୁ।", shareHideNames: "ନାମ ଲୁଚାନ୍ତୁ",
    sharePickLine: "କେଉଁ ଧାଡ଼ି ସେୟାର କରିବେ?", sharePreviewNote: "ଠିକ୍ ଏହି କାର୍ଡ ସେୟାର ହେବ — ଆଉ କିଛି ନୁହେଁ। କିଛି ନିଜେ ପୋଷ୍ଟ ହୁଏ ନାହିଁ।", shareShare: "ସେୟାର କରନ୍ତୁ…",
    shareTitle: "ଚିଠି କାର୍ଡ ତିଆରି କରନ୍ତୁ", showOriginal: "ମୂଳ ଦେଖାନ୍ତୁ", skip: "ଡାଏରୀକୁ ଯାଆନ୍ତୁ",
    statDays: "କହିଥିବା ଦିନ", statStreak: "ଦିନର ଧାରା", statTotal: "ମୋଟ ଲେଖା",
    stepListening: "ଶୁଣୁଛୁ", stepSaved: "ରହିଲା", stepUnderstanding: "ବୁଝୁଛୁ",
    streakLabel: "ଦିନର ଧାରା", syncFailedTag: "ପଠାଇବା ବିଫଳ", syncFailedToast: "କିଛି ଅଫଲାଇନ୍ ଲେଖା ସର୍ଭରରେ ରହିଲା ନାହିଁ — ଖୋଲି ବଦଳାନ୍ତୁ କିମ୍ବା ପୁଣି ପଠାନ୍ତୁ।",
    syncRetryBtn: "ପୁଣି ପଠାନ୍ତୁ", synced: "ରହିଲା", syncing: "ପଠାଉଛୁ…",
    themeAuto: "ଥିମ୍: ଅଟୋ", themeDark: "ଥିମ୍: ଡାର୍କ", themeLight: "ଥିମ୍: ଲାଇଟ୍",
    themesEmpty: "ଲେଖାରେ ବିଷୟ ଆସିଲେ ଏଠାରେ ଦେଖାଯିବ।", themesTitle: "ବାରମ୍ବାର ବିଷୟ", toastClose: "ବନ୍ଦ କରନ୍ତୁ",
    todayEmpty: "ଆଜି ଏପର୍ଯ୍ୟନ୍ତ କିଛି ନାହିଁ। ଉପରେ ମାଇକ୍ ଦବାଇ କହିବା ଆରମ୍ଭ କରନ୍ତୁ।", todayEntriesTitle: "ଆଜି କ'ଣ କହିଲେ?", totalChip: "ମୋଟ {n}ଟି ଲେଖା",
    totalChipOne: "ମୋଟ 1ଟି ଲେଖା", translateReadIn: "{lang}ରେ ପଢ଼ନ୍ତୁ", translateToEn: "Englishରେ ପଢ଼ନ୍ତୁ",
    translateToGu: "ଗୁଜରାଟୀରେ ପଢ଼ନ୍ତୁ", translating: "ଅନୁବାଦ କରୁଛୁ…", translationLabel: "ଅନୁବାଦ",
    typedEmpty: "ପ୍ରଥମେ କିଛି ଲେଖନ୍ତୁ, ତା'ପରେ ରଖନ୍ତୁ।", typedLabel: "କିମ୍ବା ଏଠାରେ ଲେଖନ୍ତୁ:", typedPlaceholder: "ଆଜି କ'ଣ ହେଲା? ଯେମିତି କୁହନ୍ତି ସେମିତି ଲେଖନ୍ତୁ…",
    dictateBtn: "ସଫା କପି କୁହନ୍ତୁ (30 ସେକେଣ୍ଡ)", dictateStop: "ଅଟକାନ୍ତୁ",
    dictateHint: "ଛୋଟ ନୋଟ୍ କୁହନ୍ତୁ — ଆପଣଙ୍କ ସଠିକ୍ ଶବ୍ଦ ରହିବ, ସଫା କପି ପାଖରେ ରହିବ।", dictateProcessing: "ସଫା କପି ତିଆରି କରୁଛୁ…",
    dictateNote: "ଉପର ବାକ୍ସରେ ଆପଣଙ୍କ ସଠିକ୍ ଶବ୍ଦ ଅଛି — ସେଇଆ ରହିବ। ସଫା କପି ପାଖରେ ରହିବ, ମୂଳ ଶବ୍ଦ ବଦଳିବ ନାହିଁ।", dictateDegraded: "ଏଥର ସଫା କପି ହେଲା ନାହିଁ, ତେଣୁ ମୂଳ ଶବ୍ଦ ହିଁ ଦେଖାଇଲୁ।",
    dictateCorrections: "ନାମ ସୁଧାରିଲୁ:", cleanCopyLabel: "ସଫା କପି",
    verbatimLabel: "ସଠିକ୍ ଶବ୍ଦ", photoBtn: "ହାତଲେଖା ପୃଷ୍ଠାର ଫଟୋ ଉଠାନ୍ତୁ",
    photoLangAria: "ପୃଷ୍ଠାର ଭାଷା", photoPrivacy: "ଫଟୋ ହାତଲେଖା ପଢ଼ିବାକୁ Sarvam Document AI ପାଖକୁ ଯାଏ। Aaj ଛବି ରଖେ ନାହିଁ; Sarvam Document AI ଡାଟା 8 ଦିନ ପର୍ଯ୍ୟନ୍ତ ରଖେ। କିଛି ରଖିବା ପୂର୍ବରୁ ଆପଣ ପାଠ୍ୟ ଯାଞ୍ଚ କରି ବଦଳାଇ ପାରିବେ।",
    photoReading: "ପୃଷ୍ଠା ପଢ଼ୁଛୁ…", photoPreviewLabel: "ଆମେ ଯାହା ପଢ଼ିଲୁ — ଯାଞ୍ଚ କରି ବଦଳାନ୍ତୁ",
    photoPartial: "ପୃଷ୍ଠାର କିଛି ଅଂଶ ହିଁ ପଢ଼ାହୋଇଥାଇପାରେ — ରଖିବା ପୂର୍ବରୁ ଯତ୍ନରେ ଯାଞ୍ଚ କରନ୍ତୁ।", photoConfirm: "ଏହି ଲେଖା ରଖନ୍ତୁ",
    photoDiscard: "ରହିବାକୁ ଦିଅନ୍ତୁ", photoTooBig: "ଫଟୋ 8MB ରୁ ବଡ଼। ପାଖରୁ, ସିଧା ଫଟୋ ପୁଣି ଉଠାନ୍ତୁ।",
    photoType: "କେବଳ JPEG କିମ୍ବା PNG ଫଟୋ ଚଳିବ।", sourcePhoto: "ଫଟୋରୁ",
    sourceDictate: "Dictate",
    typedToggle: "ଲେଖିବାକୁ ଚାହାଁନ୍ତି?", voiceBody: "ରବିବାର ଚିଠି କିଏ ପଢ଼ିବେ?", voiceChosen: "ସ୍ୱର ରହିଲା।",
    voiceFailed: "ସ୍ୱର ଶୁଣାଗଲା ନାହିଁ। ପୁଣି ଚେଷ୍ଟା କରନ୍ତୁ।", voicePreview: "ଶୁଣନ୍ତୁ", voiceTitle: "ଚିଠିର ସ୍ୱର",
    weeklyInsightBody: "ଏହି ସପ୍ତାହରେ ଆପଣ {d} ଦିନରେ {n} ଥର କହିଲେ।", weeklyInsightLightest: "ସବୁଠୁ ହାଲୁକା ଦିନ {date} ଥିଲା।", weeklyInsightPerson: "{name} {k}ଟି ଲେଖାରେ ଆସିଲେ।",
    weeklyInsightSample: "ନମୁନା ଲେଖାରୁ ଝଲକ।", weeklyInsightTitle: "ଏହି ସପ୍ତାହ, ଏକ ଧାଡ଼ିରେ",
  },
};
let lang = loadJSON("aaj_lang", null) || loadJSON("bol_lang", null) || "en";
if (!UI_LANGS.includes(lang)) lang = "en";
function t(key, vars) {
  let s = (I18N[lang] && I18N[lang][key]) || I18N.en[key] || I18N.gu[key] || key;
  if (vars) Object.keys(vars).forEach((k) => { s = s.split("{" + k + "}").join(String(vars[k])); });
  return s;
}

/* Rotating prompts (16; every UI language + Hindi). */
let PROMPTS = [
  { gu: "આજે સૌથી સારી વાત કઈ બની?", en: "What was the best thing that happened today?" },
  { gu: "આજે કોણે તમને હસાવ્યા?", en: "Who made you smile today?" },
  { gu: "આજે શું અઘરું હતું, અને તમે શું કર્યું?", en: "What was hard today, and what did you do?" },
  { gu: "આજે શરીર કેવું લાગે છે — થાક, ઊર્જા, ઊંઘ?", en: "How does your body feel today — tired, energetic, sleepy?" },
  { gu: "આજે કોની સાથે વાત થઈ? શું કહ્યું?", en: "Who did you talk to today? What was said?" },
  { gu: "આજે કંઈ નવું શીખ્યા?", en: "Did you learn anything new today?" },
  { gu: "આજે કઈ નાની જીત મળી?", en: "What small win did you get today?" },
  { gu: "મનમાં કઈ વાત ફર્યા કરે છે?", en: "What keeps going around in your mind?" },
  { gu: "આજે શું ખાધું? કેવું લાગ્યું?", en: "What did you eat today? How was it?" },
  { gu: "કાલે એક વસ્તુ શું સારી કરવી છે?", en: "What's one thing you want to do better tomorrow?" },
  { gu: "આજે કોના માટે આભાર માનવો છે?", en: "Who are you grateful for today?" },
  { gu: "આજનો દિવસ એક શબ્દમાં કહો તો?", en: "If today were one word, what would it be?" },
  { gu: "આજે ક્યાં ગયા હતા? ત્યાં શું જોયું?", en: "Where did you go today? What did you see there?" },
  { gu: "આજે પૈસા કે કામ વિશે શું વિચાર્યું?", en: "What did you think about money or work today?" },
  { gu: "આજે કઈ વાતે મન શાંત થયું?", en: "What calmed your mind today?" },
  { gu: "એક વર્ષ પછીના તમને આજે શું કહેવું છે?", en: "What do you want to tell yourself a year from now?" },
];

const PROMPTS_EXTRA = {
 "mr": [
  "आज सर्वांत चांगली गोष्ट कोणती घडली?",
  "आज कोणी तुम्हाला हसवलं?",
  "आज काय कठीण होतं, आणि तुम्ही काय केलंत?",
  "आज शरीर कसं वाटतंय — थकवा, ऊर्जा, झोप?",
  "आज कोणाशी बोललात? काय बोलणं झालं?",
  "आज काही नवीन शिकलात?",
  "आज कोणता छोटा विजय मिळाला?",
  "मनात कोणती गोष्ट फिरत राहते?",
  "आज काय खाल्लंत? कसं वाटलं?",
  "उद्या एक गोष्ट काय चांगली करायची आहे?",
  "आज कोणाबद्दल कृतज्ञ आहात?",
  "आजचा दिवस एका शब्दात सांगायचा तर?",
  "आज कुठे गेला होतात? तिथे काय पाहिलंत?",
  "आज पैसा किंवा कामाबद्दल काय विचार केला?",
  "आज कोणत्या गोष्टीने मन शांत झालं?",
  "एक वर्षानंतरच्या तुम्हाला आज काय सांगायचं आहे?"
 ],
 "bn": [
  "আজ সবচেয়ে ভালো ব্যাপার কী ঘটলো?",
  "আজ কে আপনাকে হাসালেন?",
  "আজ কী কঠিন ছিল, আর আপনি কী করলেন?",
  "আজ শরীর কেমন লাগছে — ক্লান্ত, শক্তি, ঘুম?",
  "আজ কার সঙ্গে কথা হলো? কী কথা হলো?",
  "আজ নতুন কিছু শিখলেন?",
  "আজ কোন ছোট জয় পেলেন?",
  "মনে কোন কথা ঘুরতে থাকে?",
  "আজ কী খেলেন? কেমন লাগলো?",
  "আগামীকাল একটি জিনিস কী ভালো করতে চান?",
  "আজ কার জন্য কৃতজ্ঞ?",
  "আজকের দিন এক শব্দে বললে?",
  "আজ কোথায় গিয়েছিলেন? সেখানে কী দেখলেন?",
  "আজ টাকা বা কাজ নিয়ে কী ভাবলেন?",
  "আজ কোন ব্যাপারে মন শান্ত হলো?",
  "এক বছর পরের নিজেকে আজ কী বলতে চান?"
 ],
 "ta": [
  "இன்று நடந்த சிறந்த விஷயம் என்ன?",
  "இன்று யார் உங்களைச் சிரிக்க வைத்தார்?",
  "இன்று என்ன கடினமாக இருந்தது, நீங்கள் என்ன செய்தீர்கள்?",
  "இன்று உடல் எப்படி இருக்கிறது — சோர்வு, ஆற்றல், தூக்கம்?",
  "இன்று யாரிடம் பேசினீர்கள்? என்ன பேசினீர்கள்?",
  "இன்று புதிதாக ஏதாவது கற்றீர்களா?",
  "இன்று என்ன சிறிய வெற்றி கிடைத்தது?",
  "மனதில் எந்த விஷயம் சுற்றிக்கொண்டே இருக்கிறது?",
  "இன்று என்ன சாப்பிட்டீர்கள்? எப்படி இருந்தது?",
  "நாளை ஒரு விஷயத்தை எப்படி நன்றாகச் செய்ய விரும்புகிறீர்கள்?",
  "இன்று யாருக்காக நன்றியுடன் இருக்கிறீர்கள்?",
  "இன்றைய நாள் ஒரு சொல்லில் என்றால்?",
  "இன்று எங்கே போனீர்கள்? அங்கே என்ன பார்த்தீர்கள்?",
  "இன்று பணம் அல்லது வேலை பற்றி என்ன நினைத்தீர்கள்?",
  "இன்று எந்த விஷயம் மனதை அமைதிப்படுத்தியது?",
  "ஒரு ஆண்டுக்குப் பிறகு உங்களுக்கு இன்று என்ன சொல்ல விரும்புகிறீர்கள்?"
 ],
 "te": [
  "ఈరోజు జరిగిన అత్యుత్తమ విషయం ఏమిటి?",
  "ఈరోజు ఎవరు మిమ్మల్ని నవ్వించారు?",
  "ఈరోజు ఏది కష్టంగా ఉంది, మీరు ఏం చేశారు?",
  "ఈరోజు శరీరం ఎలా ఉంది — అలసట, శక్తి, నిద్ర?",
  "ఈరోజు ఎవరితో మాట్లాడారు? ఏం మాట్లాడారు?",
  "ఈరోజు కొత్తగా ఏదైనా నేర్చుకున్నారా?",
  "ఈరోజు ఏ చిన్న గెలుపు వచ్చింది?",
  "మనసులో ఏ విషయం తిరుగుతూనే ఉంది?",
  "ఈరోజు ఏం తిన్నారు? ఎలా అనిపించింది?",
  "రేపు ఒక విషయం ఎలా బాగా చేయాలనుకుంటున్నారు?",
  "ఈరోజు ఎవరి పట్ల కృతజ్ఞతగా ఉన్నారు?",
  "ఈరోజు ఒక మాటలో చెబితే?",
  "ఈరోజు ఎక్కడికి వెళ్లారు? అక్కడ ఏం చూశారు?",
  "ఈరోజు డబ్బు లేదా పని గురించి ఏం ఆలోచించారు?",
  "ఈరోజు ఏ విషయం మనసును ప్రశాంతం చేసింది?",
  "ఒక ఏడాది తర్వాత మీకు ఈరోజు ఏం చెప్పాలనుకుంటున్నారు?"
 ],
 "kn": [
  "ಇಂದು ನಡೆದ ಅತ್ಯುತ್ತಮ ವಿಷಯ ಯಾವುದು?",
  "ಇಂದು ಯಾರು ನಿಮ್ಮನ್ನು ನಗಿಸಿದರು?",
  "ಇಂದು ಏನು ಕಷ್ಟವಾಗಿತ್ತು, ನೀವು ಏನು ಮಾಡಿದಿರಿ?",
  "ಇಂದು ದೇಹ ಹೇಗಿದೆ — ಸುಸ್ತು, ಶಕ್ತಿ, ನಿದ್ರೆ?",
  "ಇಂದು ಯಾರ ಜೊತೆ ಮಾತನಾಡಿದಿರಿ? ಏನು ಮಾತನಾಡಿದಿರಿ?",
  "ಇಂದು ಹೊಸದಾಗಿ ಏನಾದರೂ ಕಲಿತಿರಾ?",
  "ಇಂದು ಯಾವ ಚಿಕ್ಕ ಗೆಲುವು ಸಿಕ್ಕಿತು?",
  "ಮನಸ್ಸಿನಲ್ಲಿ ಯಾವ ವಿಷಯ ಸುತ್ತುತ್ತಲೇ ಇದೆ?",
  "ಇಂದು ಏನು ತಿಂದಿರಿ? ಹೇಗನಿಸಿತು?",
  "ನಾಳೆ ಒಂದು ವಿಷಯವನ್ನು ಹೇಗೆ ಚೆನ್ನಾಗಿ ಮಾಡಬೇಕು?",
  "ಇಂದು ಯಾರ ಬಗ್ಗೆ ಕೃತಜ್ಞರಾಗಿದ್ದೀರಿ?",
  "ಇಂದಿನ ದಿನ ಒಂದು ಪದದಲ್ಲಿ ಎಂದರೆ?",
  "ಇಂದು ಎಲ್ಲಿಗೆ ಹೋಗಿದ್ದಿರಿ? ಅಲ್ಲಿ ಏನು ನೋಡಿದಿರಿ?",
  "ಇಂದು ಹಣ ಅಥವಾ ಕೆಲಸದ ಬಗ್ಗೆ ಏನು ಯೋಚಿಸಿದಿರಿ?",
  "ಇಂದು ಯಾವ ವಿಷಯ ಮನಸ್ಸನ್ನು ಶಾಂತ ಮಾಡಿತು?",
  "ಒಂದು ವರ್ಷದ ನಂತರದ ನಿಮಗೆ ಇಂದು ಏನು ಹೇಳಬೇಕು?"
 ],
 "ml": [
  "ഇന്ന് സംഭവിച്ച ഏറ്റവും നല്ല കാര്യം എന്താണ്?",
  "ഇന്ന് ആരാണ് നിങ്ങളെ ചിരിപ്പിച്ചത്?",
  "ഇന്ന് എന്താണ് കഠിനമായിരുന്നത്, നിങ്ങൾ എന്ത് ചെയ്തു?",
  "ഇന്ന് ശരീരം എങ്ങനെയുണ്ട് — ക്ഷീണം, ഊർജ്ജം, ഉറക്കം?",
  "ഇന്ന് ആരോടാണ് സംസാരിച്ചത്? എന്താണ് സംസാരിച്ചത്?",
  "ഇന്ന് പുതുതായി എന്തെങ്കിലും പഠിച്ചോ?",
  "ഇന്ന് ഏത് ചെറിയ വിജയം കിട്ടി?",
  "മനസ്സിൽ ഏത് കാര്യമാണ് ചുറ്റിക്കൊണ്ടിരിക്കുന്നത്?",
  "ഇന്ന് എന്ത് കഴിച്ചു? എങ്ങനെ തോന്നി?",
  "നാളെ ഒരു കാര്യം എങ്ങനെ നന്നായി ചെയ്യണം?",
  "ഇന്ന് ആരോടാണ് നന്ദിയുള്ളത്?",
  "ഇന്നത്തെ ദിവസം ഒരു വാക്കിൽ പറഞ്ഞാൽ?",
  "ഇന്ന് എവിടേക്കാണ് പോയത്? അവിടെ എന്ത് കണ്ടു?",
  "ഇന്ന് പണത്തെക്കുറിച്ചോ ജോലിയെക്കുറിച്ചോ എന്ത് ചിന്തിച്ചു?",
  "ഇന്ന് ഏത് കാര്യമാണ് മനസ്സിനെ ശാന്തമാക്കിയത്?",
  "ഒരു വർഷത്തിന് ശേഷമുള്ള നിങ്ങളോട് ഇന്ന് എന്ത് പറയണം?"
 ],
 "pa": [
  "ਅੱਜ ਸਭ ਤੋਂ ਚੰਗੀ ਗੱਲ ਕੀ ਹੋਈ?",
  "ਅੱਜ ਕਿਸ ਨੇ ਤੁਹਾਨੂੰ ਹਸਾਇਆ?",
  "ਅੱਜ ਕੀ ਔਖਾ ਸੀ, ਅਤੇ ਤੁਸੀਂ ਕੀ ਕੀਤਾ?",
  "ਅੱਜ ਸਰੀਰ ਕਿਵੇਂ ਲੱਗਦਾ ਹੈ — ਥਕਾਵਟ, ਤਾਕਤ, ਨੀਂਦ?",
  "ਅੱਜ ਕਿਸ ਨਾਲ ਗੱਲ ਹੋਈ? ਕੀ ਗੱਲ ਹੋਈ?",
  "ਅੱਜ ਕੁਝ ਨਵਾਂ ਸਿੱਖਿਆ?",
  "ਅੱਜ ਕਿਹੜੀ ਛੋਟੀ ਜਿੱਤ ਮਿਲੀ?",
  "ਮਨ ਵਿੱਚ ਕਿਹੜੀ ਗੱਲ ਘੁੰਮਦੀ ਰਹਿੰਦੀ ਹੈ?",
  "ਅੱਜ ਕੀ ਖਾਧਾ? ਕਿਵੇਂ ਲੱਗਾ?",
  "ਕੱਲ੍ਹ ਇੱਕ ਚੀਜ਼ ਕੀ ਚੰਗੀ ਕਰਨੀ ਹੈ?",
  "ਅੱਜ ਕਿਸ ਲਈ ਧੰਨਵਾਦੀ ਹੋ?",
  "ਅੱਜ ਦਾ ਦਿਨ ਇੱਕ ਸ਼ਬਦ ਵਿੱਚ ਕਹੋ ਤਾਂ?",
  "ਅੱਜ ਕਿੱਥੇ ਗਏ ਸੀ? ਉੱਥੇ ਕੀ ਵੇਖਿਆ?",
  "ਅੱਜ ਪੈਸੇ ਜਾਂ ਕੰਮ ਬਾਰੇ ਕੀ ਸੋਚਿਆ?",
  "ਅੱਜ ਕਿਹੜੀ ਗੱਲ ਨੇ ਮਨ ਸ਼ਾਂਤ ਕੀਤਾ?",
  "ਇੱਕ ਸਾਲ ਬਾਅਦ ਦੇ ਆਪਣੇ-ਆਪ ਨੂੰ ਅੱਜ ਕੀ ਕਹਿਣਾ ਹੈ?"
 ],
 "od": [
  "ଆଜି ସବୁଠୁ ଭଲ କଥା କ'ଣ ଘଟିଲା?",
  "ଆଜି କିଏ ଆପଣଙ୍କୁ ହସାଇଲେ?",
  "ଆଜି କ'ଣ କଠିନ ଥିଲା, ଏବଂ ଆପଣ କ'ଣ କଲେ?",
  "ଆଜି ଶରୀର କେମିତି ଲାଗୁଛି — ଥକା, ଶକ୍ତି, ନିଦ?",
  "ଆଜି କାହା ସହ କଥା ହେଲା? କ'ଣ କଥା ହେଲା?",
  "ଆଜି କିଛି ନୂଆ ଶିଖିଲେ?",
  "ଆଜି କେଉଁ ଛୋଟ ଜୟ ମିଳିଲା?",
  "ମନରେ କେଉଁ କଥା ଘୂରୁଥାଏ?",
  "ଆଜି କ'ଣ ଖାଇଲେ? କେମିତି ଲାଗିଲା?",
  "ଆସନ୍ତାକାଲି ଗୋଟିଏ ଜିନିଷ କ'ଣ ଭଲ କରିବାକୁ ଅଛି?",
  "ଆଜି କାହା ପାଇଁ କୃତଜ୍ଞ?",
  "ଆଜିର ଦିନ ଗୋଟିଏ ଶବ୍ଦରେ କହିଲେ?",
  "ଆଜି କୁଆଡ଼େ ଯାଇଥିଲେ? ସେଠାରେ କ'ଣ ଦେଖିଲେ?",
  "ଆଜି ଟଙ୍କା କିମ୍ବା କାମ ବିଷୟରେ କ'ଣ ଭାବିଲେ?",
  "ଆଜି କେଉଁ କଥାରେ ମନ ଶାନ୍ତ ହେଲା?",
  "ଏକ ବର୍ଷ ପରର ନିଜକୁ ଆଜି କ'ଣ କହିବାକୁ ଅଛି?"
 ],
 "hi": [
  "आज सबसे अच्छी बात क्या हुई?",
  "आज किसने आपको हँसाया?",
  "आज क्या मुश्किल था, और आपने क्या किया?",
  "आज शरीर कैसा लग रहा है — थकान, ऊर्जा, नींद?",
  "आज किससे बात हुई? क्या बात हुई?",
  "आज कुछ नया सीखा?",
  "आज कौन-सी छोटी जीत मिली?",
  "मन में कौन-सी बात घूमती रहती है?",
  "आज क्या खाया? कैसा लगा?",
  "कल एक चीज़ क्या बेहतर करनी है?",
  "आज किसके लिए आभारी हैं?",
  "आज का दिन एक शब्द में कहें तो?",
  "आज कहाँ गए थे? वहाँ क्या देखा?",
  "आज पैसे या काम के बारे में क्या सोचा?",
  "आज किस बात से मन शांत हुआ?",
  "एक साल बाद के खुद से आज क्या कहना है?"
 ]
};
PROMPTS.forEach((p, i) => { for (const c of Object.keys(PROMPTS_EXTRA)) p[c] = PROMPTS_EXTRA[c][i]; });
function promptText(p) { return (p && (p[lang] || p.en || p.gu)) || ""; }

const MOODS = {
  happy: { emoji: "☀️", score: 2 }, calm: { emoji: "🌿", score: 1 },
  mixed: { emoji: "🌤️", score: 0 }, tired: { emoji: "🌙", score: -1 },
  stressed: { emoji: "🌧️", score: -1 }, sad: { emoji: "💧", score: -2 },
};
function moodOf(entry) {
  const key = String((entry && entry.mood_label) || "").toLowerCase();
  if (MOODS[key]) return { key, emoji: MOODS[key].emoji, label: t("mood_" + key) };
  const s = Number(entry && entry.mood_score);
  const k = s >= 1.5 ? "happy" : s >= 0.5 ? "calm" : s <= -1.5 ? "sad"
    : s <= -0.5 ? "tired" : "mixed";
  return { key: k, emoji: MOODS[k].emoji, label: entry && entry.mood_label ? String(entry.mood_label) : t("mood_" + k) };
}
function normTags(list) {
  if (!Array.isArray(list)) return [];
  return list.map((x) => typeof x === "string"
    ? { name: x, quote: "" }
    : { name: String((x && x.name) || ""), quote: String((x && x.quote) || "") })
    .filter((x) => x.name);
}
function langName(code) {
  const info = LANG_INFO[String(code || "").slice(0, 2)];
  return info ? info.native : (code || "");
}

/* ---------------- State ---------------- */
const state = {
  entries: [], streak: 0, total: 0, deleteGeneration: null, backendDown: false, keyConfigured: null,
  screen: "today", lastListScreen: "today", promptIdx: 0, calCursor: null,
  calSelected: null, searchQ: "", searchResults: null, features: null, insights: null, letter: null, detailId: null,
  detailTranslation: null, recording: null, micBusy: false, micError: "",
  micMime: "", micPermission: "unknown", lastBlobBytes: 0, lastRecMs: 0,
  lastHttpStatus: 0, privacyPending: null, personName: "", letterText: "",
  shareHideNames: true, savedScrollY: 0, lastFocus: null,
  detailClean: false, photoPreview: null, dictate: null,
};
const sampleCleared = () => !!loadJSON("aaj_sample_cleared", false);
const privacyAccepted = () => !!loadJSON("aaj_privacy_accepted", false);

function themePref() {
  const v = loadJSON("aaj_theme", "auto");
  return ["auto", "light", "dark"].includes(v) ? v : "auto";
}
const THEME_ICONS = {
  auto: '<svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="1.9" aria-hidden="true"><circle cx="12" cy="12" r="8"/><path d="M12 4a8 8 0 0 1 0 16Z" fill="currentColor" stroke="none"/></svg>',
  light: '<svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4.5"/><path d="M12 2.5v2.5M12 19v2.5M4.9 4.9l1.8 1.8M17.3 17.3l1.8 1.8M2.5 12H5M19 12h2.5M4.9 19.1l1.8-1.8M17.3 6.7l1.8-1.8"/></svg>',
  dark: '<svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20.5 14.5A8.5 8.5 0 1 1 9.5 3.5a7 7 0 0 0 11 11Z"/></svg>',
};
const FLAME_SVG = '<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true"><path d="M12.5 2.2c.4 3.1-1.9 5-3.6 6.8C7.2 10.8 6 12.6 6 15a6 6 0 0 0 12 0c0-2.6-1.4-4.7-2.8-6.4-.4 1.2-1.2 2-2.2 2.2.8-2.2.6-5.2-.5-8.6Zm-.5 16.5a2.8 2.8 0 0 1-2.8-2.8c0-1.2.7-2.3 1.7-3.2.5.9 1.3 1.4 2.1 1.6.9.2 1.8.8 1.8 1.8a2.7 2.7 0 0 1-2.8 2.6Z"/></svg>';
function reducedMotion() {
  return window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}
function blurReveal(el, text) {
  if (!el) return;
  if (el.dataset.lastText === text) return;
  el.dataset.lastText = text;
  if (reducedMotion()) { el.textContent = text; return; }
  const words = String(text || "").split(/(\s+)/);
  let idx = 0;
  el.innerHTML = words.map((part) => {
    if (/^\s+$/.test(part)) return part;
    return '<span class="blur-word" style="--wi:' + (idx++) + '">' + esc(part) + "</span>";
  }).join("");
}
function animateCount(el, target) {
  if (!el) return;
  const end = Math.max(0, Number(target) || 0);
  if (reducedMotion() || end === 0 || el.dataset.counted === String(end)) {
    el.textContent = String(end);
    el.dataset.counted = String(end);
    return;
  }
  el.dataset.counted = String(end);
  const startTs = performance.now();
  const dur = 460;
  const step = (now) => {
    const p = Math.min(1, (now - startTs) / dur);
    const eased = 1 - Math.pow(1 - p, 3);
    el.textContent = String(Math.round(end * eased));
    if (p < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
function spawnClickSparks(targetEl) {
  if (!targetEl || reducedMotion()) return;
  const rect = targetEl.getBoundingClientRect();
  const cx = rect.left + rect.width / 2;
  const cy = rect.top + rect.height / 2;
  for (let i = 0; i < 8; i++) {
    const sp = document.createElement("span");
    sp.className = "click-spark";
    sp.style.left = cx + "px";
    sp.style.top = cy + "px";
    sp.style.setProperty("--sa", (i * 45) + "deg");
    document.body.appendChild(sp);
    setTimeout(() => sp.remove(), 580);
  }
}
function initSpotlight() {
  if (reducedMotion()) return;
  if (window.matchMedia && !window.matchMedia("(hover: hover)").matches) return;
  document.addEventListener("pointermove", (ev) => {
    const card = ev.target && ev.target.closest ? ev.target.closest(".spotlight") : null;
    if (!card) return;
    const r = card.getBoundingClientRect();
    card.style.setProperty("--mx", Math.round(ev.clientX - r.left) + "px");
    card.style.setProperty("--my", Math.round(ev.clientY - r.top) + "px");
  }, { passive: true });
}
function initMagnetMic() {
  if (reducedMotion()) return;
  if (window.matchMedia && !window.matchMedia("(hover: hover)").matches) return;
  const halo = $("#micHalo"), btn = $("#micBtn");
  const icon = btn ? btn.querySelector(".mic-icon") : null;
  if (!halo || !icon) return;
  halo.addEventListener("pointermove", (ev) => {
    const r = icon.getBoundingClientRect();
    const dx = Math.max(-7, Math.min(7, (ev.clientX - (r.left + r.width / 2)) * 0.14));
    const dy = Math.max(-7, Math.min(7, (ev.clientY - (r.top + r.height / 2)) * 0.14));
    icon.style.setProperty("--mag-x", dx.toFixed(1) + "px");
    icon.style.setProperty("--mag-y", dy.toFixed(1) + "px");
  });
  halo.addEventListener("pointerleave", () => {
    icon.style.removeProperty("--mag-x");
    icon.style.removeProperty("--mag-y");
  });
}

function applyTheme(pref) {
  const dark = pref === "dark" || (pref === "auto" &&
    window.matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  document.documentElement.dataset.themePref = pref;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute("content", dark ? "#101214" : "#F9F5EC");
  const btn = $("#themeBtn");
  if (btn) {
    btn.innerHTML = THEME_ICONS[pref] || THEME_ICONS.auto;
    const lbl = t(pref === "dark" ? "themeDark" : pref === "light" ? "themeLight" : "themeAuto");
    btn.setAttribute("aria-label", lbl);
    btn.title = lbl;
  }
  const sp = $("#sharePanel");
  if (sp && !sp.hidden) drawShareCard();
}
function setSaveStep(step) {
  const box = $("#saveSteps"); if (!box) return;
  if (!step) { box.hidden = true; return; }
  box.hidden = false;
  const order = ["listening", "understanding", "saved"];
  const idx = order.indexOf(step);
  $$("#saveSteps li").forEach((li) => {
    const i = order.indexOf(li.dataset.step);
    li.classList.toggle("done", i < idx || step === "saved");
    li.classList.toggle("active", i === idx && step !== "saved");
  });
  if (step === "saved") {
    const tick = $("#successTick");
    if (tick) { tick.classList.remove("show"); void tick.offsetWidth; tick.classList.add("show"); }
    setTimeout(() => setSaveStep(null), 2600);
  }
}
const localEntries = () => loadJSON("aaj_local_entries", []);
function saveLocalEntries(list) { saveJSON("aaj_local_entries", list); }

function embeddedSamples() {
  const mk = (off, o) => Object.assign({
    id: "embedded-sample-" + off, date: diaryDate(-off),
    created_at: diaryDate(-off) + "T21:00:00+05:30", is_sample: true,
    duration_ms: 45000,
  }, o);
  return [
    mk(1, { language: "gu-IN", mood_label: "happy", mood_score: 2,
      title: "બા સાથે સાંજની ચા",
      transcript: "આજે સાંજે બા સાથે ઓટલે બેસીને ચા પીધી. બાએ જૂના દિવસોની વાતો કરી, બહુ હસ્યા. કામનો થાક ક્યાંય ઊડી ગયો.",
      summary: "બા સાથે ચા અને જૂની વાતો; મન હળવું થયું.",
      people: [{ name: "બા", quote: "બા સાથે ઓટલે બેસીને ચા પીધી" }],
      themes: [{ name: "કુટુંબ", quote: "બાએ જૂના દિવસોની વાતો કરી" }],
      win: "બા સાથે સમય કાઢ્યો", intention: "કાલે બાને ફોન કરવો" }),
    mk(2, { language: "hi-IN", mood_label: "tired", mood_score: -1,
      title: "Long day, gym skipped",
      transcript: "Aaj office mein bahut kaam tha, late ho gaya. Gym skip karna pada. Kal subah jaldi uthke jaunga, pakka.",
      summary: "Late at work, gym skipped; plan to go tomorrow morning.",
      people: [], themes: [{ name: "કામ", quote: "office mein bahut kaam tha" }],
      win: "કામ પૂરું કર્યું", intention: "કાલે સવારે જીમ" }),
    mk(3, { language: "en-IN", mood_label: "calm", mood_score: 1,
      title: "Morning walk by the lake",
      transcript: "Walked by the lake before sunrise. The water was still and my head finally felt quiet. I want more mornings like this.",
      summary: "A quiet sunrise walk; wants more such mornings.",
      people: [], themes: [{ name: "પ્રકૃતિ", quote: "Walked by the lake before sunrise" }],
      win: "વહેલા ઊઠીને ચાલવા ગયો", intention: "ફરી સવારે ચાલવા જવું" }),
  ];
}

/* ---------------- API ---------------- */
async function api(path, opts, timeoutMs) {
  const ctrl = new AbortController();
  const externalSignal = opts && opts.signal;
  if (externalSignal) {
    if (externalSignal.aborted) ctrl.abort();
    else externalSignal.addEventListener("abort", () => ctrl.abort(), { once: true });
  }
  const id = setTimeout(() => ctrl.abort(), timeoutMs || 20000);
  try {
    const headers = Object.assign({ "X-Device-Id": deviceId }, (opts && opts.headers) || {});
    const res = await fetch(path, Object.assign({}, opts, { headers, signal: ctrl.signal }));
    state.lastHttpStatus = res.status;
    if (!res.ok) {
      let detail = "";
      try { const j = await res.json(); detail = j.detail || j.error || ""; } catch (e) {}
      const err = new Error(typeof detail === "string" && detail ? detail :
        (detail && typeof detail.message === "string" ? detail.message : "HTTP " + res.status));
      err.status = res.status;
      err.detail = detail;
      throw err;
    }
    return res;
  } finally { clearTimeout(id); updateMicDiag(); }
}
async function apiJSON(path, opts, timeoutMs) {
  const res = await api(path, opts, timeoutMs);
  return res.json();
}
function jsonPost(body) {
  return { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body) };
}

function toast(msg) {
  const root = $("#toastRoot"); if (!root) return;
  root.innerHTML = "";
  const el = document.createElement("div");
  el.className = "toast"; el.setAttribute("role", "status");
  el.innerHTML = '<span class="toast-dot" aria-hidden="true"></span>' +
    '<span class="toast-msg"></span><button type="button" aria-label="' +
    esc(t("toastClose")) + '">×</button><i class="toast-fuse"></i>';
  el.querySelector(".toast-msg").textContent = msg;
  el.querySelector("button").addEventListener("click", () => el.remove());
  root.appendChild(el);
  setTimeout(() => { el.classList.add("toast-out"); setTimeout(() => el.remove(), 300); }, 3600);
}
function showBanner(msg, withRetry) {
  const b = $("#banner"); if (!b) return;
  if (!msg) { b.hidden = true; b.innerHTML = ""; return; }
  b.className = "banner banner-pill";
  b.innerHTML = '<span class="banner-dot" aria-hidden="true"></span>' +
    '<span class="banner-text"></span>' +
    (withRetry ? ' <button type="button" class="banner-exit" id="bannerRetry">' +
      esc(t("retry")) + "</button>" : "");
  b.querySelector(".banner-text").textContent = msg;
  b.hidden = false;
  const r = $("#bannerRetry");
  if (r) r.addEventListener("click", () => loadAll(true));
}
function refreshBanner() {
  if (state.backendDown) showBanner(t("backendDown"), true);
  else if (state.keyConfigured === false) showBanner(t("noKey"), false);
  else showBanner("");
}

/* Modal scroll lock & accessible focus management */
function lockScroll(on) {
  if (on) {
    if (!document.body.classList.contains("modal-open")) {
      state.savedScrollY = window.scrollY || window.pageYOffset || 0;
      document.body.style.top = "-" + state.savedScrollY + "px";
      document.body.classList.add("modal-open");
    }
  } else if (document.body.classList.contains("modal-open")) {
    document.body.classList.remove("modal-open");
    document.body.style.top = "";
    window.scrollTo({ top: state.savedScrollY || 0, behavior: "instant" });
  }
}
function focusablesIn(root) {
  return $$('button:not([disabled]):not([hidden]), a[href], input:not([disabled]):not([hidden]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])', root)
    .filter((el) => el.offsetParent !== null);
}
function handleModalTab(ev) {
  if (ev.key !== "Tab") return;
  const openModal = !$("#entryModal").hidden ? $("#entryModal")
    : (!$("#privacyModal").hidden ? $("#privacyModal") : null);
  if (!openModal) return;
  const items = focusablesIn(openModal);
  if (!items.length) return;
  const first = items[0], last = items[items.length - 1];
  if (ev.shiftKey && document.activeElement === first) {
    ev.preventDefault(); last.focus();
  } else if (!ev.shiftKey && document.activeElement === last) {
    ev.preventDefault(); first.focus();
  }
}
function ensurePrivacy(next) {
  if (privacyAccepted()) { if (next) next(); return true; }
  state.lastFocus = document.activeElement;
  state.privacyPending = next || null;
  $("#privacyModal").hidden = false; lockScroll(true);
  $("#privacyAcceptBtn").focus();
  return false;
}
function closePrivacy(accepted) {
  $("#privacyModal").hidden = true; lockScroll(false);
  if (accepted) {
    saveJSON("aaj_privacy_accepted", true);
    const next = state.privacyPending; state.privacyPending = null;
    if (next) next();
    else if (state.lastFocus && state.lastFocus.focus) state.lastFocus.focus();
  } else {
    state.privacyPending = null;
    if (state.lastFocus && state.lastFocus.focus) state.lastFocus.focus();
  }
  state.lastFocus = null;
}

function computeStreak(entries) {
  const days = new Set(entries.filter((e) => !e.is_sample).map((e) => e.date));
  let streak = 0, off = days.has(diaryDate()) ? 0 : 1;
  while (days.has(diaryDate(-off))) { streak++; off++; }
  return streak;
}
let entriesAbort = null;
let entriesReqSeq = 0;
let searchAbort = null;
let searchReqSeq = 0;
async function loadEntries() {
  const seq = ++entriesReqSeq;
  if (entriesAbort) entriesAbort.abort();
  entriesAbort = new AbortController();
  const include = sampleCleared() ? 0 : 1;
  try {
    const data = await apiJSON("/api/entries?include_sample=" + include,
      { signal: entriesAbort.signal }, 12000);
    if (seq !== entriesReqSeq) return;
    state.backendDown = false;
    state.deleteGeneration = Number.isSafeInteger(data.generation) ? data.generation : null;
    const remote = Array.isArray(data.entries) ? data.entries : [];
    const ids = new Set(remote.map((e) => String(e.id)));
    const locals = localEntries().filter((e) => !ids.has(String(e.id)));
    state.entries = remote.concat(locals)
      .sort((a, b) => String(b.date).localeCompare(String(a.date)) ||
        String(b.created_at || "").localeCompare(String(a.created_at || "")));
    state.streak = computeStreak(state.entries);
    state.total = state.entries.filter((e) => !e.is_sample).length;
  } catch (e) {
    if (e && e.name === "AbortError") return;
    if (seq !== entriesReqSeq) return;
    state.backendDown = true;
    state.micError = "entries: " + e.message;
    const all = localEntries().concat(sampleCleared() ? [] : embeddedSamples());
    state.entries = all.sort((a, b) => String(b.date).localeCompare(String(a.date)));
    state.streak = computeStreak(state.entries);
    state.total = state.entries.filter((e) => !e.is_sample).length;
  }
  refreshBanner(); updateMicDiag();
}
async function loadSearchResults(useSemantic) {
  const q = state.searchQ;
  if (!q) { state.searchResults = null; return; }
  const seq = ++searchReqSeq;
  if (searchAbort) searchAbort.abort();
  searchAbort = new AbortController();
  const include = sampleCleared() ? 0 : 1;
  try {
    const data = useSemantic
      ? await apiJSON("/api/search/semantic", { method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ query: q, include_sample: include }),
          signal: searchAbort.signal }, 30000)
          .then((r) => ({ entries: (r.results || []).map((x) => x.entry) }))
      : await apiJSON("/api/entries?include_sample=" + include + "&q=" + encodeURIComponent(q),
          { signal: searchAbort.signal }, 12000);
    if (seq !== searchReqSeq) return;
    const remote = Array.isArray(data.entries) ? data.entries : [];
    const ids = new Set(remote.map((e) => String(e.id)));
    const needle = q.toLowerCase();
    const localHits = localEntries().filter((e) =>
      !ids.has(String(e.id)) && JSON.stringify(e).toLowerCase().includes(needle));
    state.searchResults = remote.concat(localHits);
  } catch (e) {
    if (e && e.name === "AbortError") return;
    if (seq !== searchReqSeq) return;
    const needle = q.toLowerCase();
    state.searchResults = state.entries.filter((en) =>
      JSON.stringify(en).toLowerCase().includes(needle));
  }
}
function applyFeatureFlags() {
  const f = state.features;
  if (!f) return;
  const dubPanel = $("#dubPanel");
  if (dubPanel) dubPanel.hidden = f.dubbing !== true;
  const photoEntry = $("#photoEntry");
  if (photoEntry) photoEntry.hidden = f.document_ai === false;
  const dictateRow = $("#dictateRow");
  if (dictateRow) dictateRow.hidden = f.dictate === false;
  const semLabel = $("#semanticSearchLabel");
  if (semLabel) {
    semLabel.hidden = f.embeddings === false;
    if (f.embeddings === false) {
      const cb = $("#semanticSearchToggle");
      if (cb) cb.checked = false;
    }
  }
}
async function loadHealth() {
  try {
    const h = await apiJSON("/health", {}, 8000);
    state.keyConfigured = h.key_configured !== false;
    state.features = h.features || null;
    applyFeatureFlags();
  } catch (e) { state.keyConfigured = null; }
  refreshBanner();
}
async function loadPrompts() {
  try {
    const data = await apiJSON("/api/prompts", {}, 8000);
    const list = (data.prompts || []).filter((x) => x && (x.gu || x.en))
      .map((x) => {
        const p = { gu: x.gu || x.en, en: x.en || x.gu };
        for (const c of ALL_LANG_CODES) if (x[c]) p[c] = x[c];
        return p;
      });
    if (list.length >= 7) {
      PROMPTS = list;
      state.promptIdx = state.promptIdx % PROMPTS.length;
      renderToday();
    }
  } catch (e) { /* embedded prompts stay */ }
}
async function loadAll(announce) {
  await Promise.all([loadHealth(), loadEntries(), loadPrompts()]);
  renderAll();
  if (announce && !state.backendDown) toast(t("entrySaved").split(".")[0] + " ✓");
}

/* ---------------- Entry cards ---------------- */
function entryCardHTML(e, extraClass) {
  const mood = moodOf(e);
  const people = normTags(e.people).slice(0, 2);
  const themes = normTags(e.themes).slice(0, 2);
  return '<article class="entry-card' +
    (e.is_sample ? " is-sample" : "") + (extraClass ? " " + extraClass : "") + '">' +
    '<button type="button" class="entry-card-main" data-entry-id="' + esc(e.id) + '">' +
    '<span class="entry-mood mood-' + mood.key + '" aria-hidden="true">' + mood.emoji + "</span>" +
    '<span class="entry-main">' +
      '<span class="entry-title">' + esc(e.title || (e.transcript || "").slice(0, 60)) + "</span>" +
      (e.summary ? '<span class="entry-summary">' + esc(e.summary) + "</span>" : "") +
      '<span class="entry-tags">' +
        (e.is_sample ? '<span class="pill-badge pill-sample">' + esc(t("sampleTag")) + "</span>" : "") +
        (e.is_local ? '<span class="pill-badge pill-local' +
          (e.sync_state === "failed" ? " pill-failed" : "") + '">' +
          esc(e.sync_state === "failed" ? t("syncFailedTag") : t("savedOnPhone")) + "</span>" : "") +
        '<span class="pill-badge pill-lang">' + esc(mood.label) + "</span>" +
        themes.map((x) => '<span class="entry-tag">' + esc(x.name) + "</span>").join("") +
      "</span></span>" +
    '<span class="row-meta"><span>' + esc(fmtDate(e.date)) + "</span>" +
      (e.language ? "<span>" + esc(langName(e.language)) + "</span>" : "") + "</span>" +
    '<span class="chevron" aria-hidden="true">›</span></button>' +
    (people.length
      ? '<span class="entry-people">' + people.map((x) =>
          '<button type="button" class="person-chip" data-person="' + esc(x.name) +
          '" aria-label="' + esc(t("personView", { name: x.name })) + '">' +
          esc(x.name) + "</button>").join("") + "</span>"
      : "") +
    "</article>";
}
function bindEntryCards(root) {
  $$("[data-entry-id]", root).forEach((el) =>
    el.addEventListener("click", () => openEntry(el.dataset.entryId)));
  bindPersonChips(root);
}
function bindPersonChips(root) {
  $$("[data-person]", root).forEach((el) =>
    el.addEventListener("click", (ev) => {
      ev.stopPropagation();
      openPerson(el.dataset.person);
    }));
}

/* ---------------- Today ---------------- */
function greeting() {
  const h = istNow().getHours();
  if (h >= 4 && h < 12) return t("greetMorning");
  if (h >= 12 && h < 17) return t("greetAfternoon");
  if (h >= 17 && h < 22) return t("greetEvening");
  return t("greetNight");
}
function renderToday() {
  $("#todayDate").textContent = fmtDate(diaryDate(),
    { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  blurReveal($("#todayTitle"), greeting() + " — " + t("greetSub"));
  $("#streakBadge").innerHTML =
    '<span class="streak-flame" aria-hidden="true">' + FLAME_SVG + "</span>" +
    '<span class="streak-num" id="streakNum">' + state.streak + "</span>" +
    '<span class="streak-label">' + esc(t("streakLabel")) + "</span>";
  animateCount($("#streakNum"), state.streak);
  $("#promptText").textContent = promptText(PROMPTS[state.promptIdx % PROMPTS.length]);
  const hasSample = state.entries.some((e) => e.is_sample);
  $("#sampleBar").hidden = !hasSample;
  $("#sampleBadge").hidden = !hasSample;
  const today = state.entries.filter((e) => e.date === diaryDate());
  $("#todayList").innerHTML = today.map((e) => entryCardHTML(e)).join("");
  bindEntryCards($("#todayList"));
  $("#todayEmpty").hidden = today.length > 0;
  const chip = $("#totalChip");
  const sampleCount = state.entries.filter((e) => e.is_sample).length;
  chip.hidden = state.total === 0 && sampleCount === 0;
  chip.textContent = state.total > 0
    ? (state.total === 1 ? t("totalChipOne") : t("totalChip", { n: state.total }))
    : t("sampleChip", { n: sampleCount });
  renderOnThisDay();
}

/* ---------------- On this day ---------------- */
function onThisDayPick() {
  const today = diaryDate();
  const past = state.entries.filter((e) => e.date < today);
  if (!past.length) return null;
  const tiers = [
    { test: (e) => e.date.slice(5) === today.slice(5) && daysAgo(e.date) >= 300,
      label: (e) => t("onThisDayYear", { date: fmtDate(e.date) }) },
    { test: (e) => { const n = daysAgo(e.date); return n >= 28 && n <= 32; },
      label: (e) => t("onThisDayMonth", { date: fmtDate(e.date) }) },
    { test: (e) => { const n = daysAgo(e.date); return n >= 13 && n <= 15; },
      label: (e) => t("resurfaceWhen", { n: daysAgo(e.date), date: fmtDate(e.date) }) },
    { test: (e) => { const n = daysAgo(e.date); return n >= 6 && n <= 8; },
      label: (e) => t("onThisDayWeek", { date: fmtDate(e.date) }) },
    { test: (e) => daysAgo(e.date) >= 2,
      label: (e) => t("resurfaceWhen", { n: daysAgo(e.date), date: fmtDate(e.date) }) },
    { test: () => true,
      label: (e) => t("resurfaceYesterday", { date: fmtDate(e.date) }) },
  ];
  for (const tier of tiers) {
    const own = past.filter((e) => !e.is_sample && tier.test(e));
    if (own.length) return { entry: own[own.length - 1], label: tier.label(own[own.length - 1]) };
    const sample = past.filter((e) => e.is_sample && tier.test(e));
    if (sample.length) return { entry: sample[sample.length - 1], label: tier.label(sample[sample.length - 1]) };
  }
  return null;
}
function renderOnThisDay() {
  const sec = $("#resurfaceSection");
  if (!sec) return;
  $("#resurfaceTitle").textContent = t("onThisDayTitle");
  const found = onThisDayPick();
  sec.hidden = false;
  if (!found) {
    $("#resurfaceCard").innerHTML =
      '<div class="empty-state onthisday-empty">' +
      '<svg class="empty-art" viewBox="0 0 120 80" aria-hidden="true"><circle cx="60" cy="38" r="24" class="art-paper"/><path d="M60 24v14l10 7" fill="none" class="art-line"/><circle cx="94" cy="16" r="8" class="art-moon"/></svg>' +
      "<p><strong>" + esc(t("onThisDayFallback")) + "</strong></p>" +
      "<p>" + esc(t("onThisDayFallbackBody")) + "</p>" +
      '<button type="button" class="chip-btn" id="onThisDayMicBtn">' +
      esc(t("emptyMicAction")) + "</button></div>";
    const b = $("#onThisDayMicBtn");
    if (b) b.addEventListener("click", () => {
      window.scrollTo({ top: 0, behavior: "smooth" }); toggleRecording("entry");
    });
    return;
  }
  $("#resurfaceCard").innerHTML =
    '<p class="resurface-when">' + esc(found.label) + "</p>" +
    entryCardHTML(found.entry, "resurface-card");
  bindEntryCards($("#resurfaceCard"));
}

/* ---------------- People pages ---------------- */
function personMentions(name) {
  const own = [], sample = [];
  state.entries.forEach((e) => {
    const hit = normTags(e.people).find((x) => x.name === name);
    if (!hit) return;
    (e.is_sample ? sample : own).push({ entry: e, quote: hit.quote || "" });
  });
  const byDate = (a, b) => String(b.entry.date).localeCompare(String(a.entry.date));
  return { own: own.sort(byDate), sample: sample.sort(byDate) };
}
function openPerson(name) {
  if (!name) return;
  state.personName = name;
  closeEntry();
  location.hash = "#/person/" + encodeURIComponent(name);
  if (state.screen === "person") renderPerson();
}
function personTimelineHTML(mentions) {
  return '<ol class="person-timeline">' + mentions.map((m) => {
    const e = m.entry, mood = moodOf(e);
    return '<li class="person-mention">' +
      '<span class="person-dot mood-' + mood.key + '" aria-hidden="true">' + mood.emoji + "</span>" +
      '<div class="person-mention-main">' +
        '<p class="person-mention-meta">' + esc(fmtDate(e.date,
          { weekday: "long", day: "numeric", month: "long", year: "numeric" })) +
          " · " + esc(mood.label) +
          (e.is_sample ? ' · <span class="pill-badge pill-sample">' + esc(t("sampleTag")) + "</span>" : "") +
          "</p>" +
        (m.quote ? '<blockquote class="person-quote">“' + esc(m.quote) + '”</blockquote>' : "") +
        '<button type="button" class="person-entry-link" data-entry-id="' + esc(e.id) + '">' +
          esc(e.title || t("personOpen")) + " ›</button>" +
      "</div></li>";
  }).join("") + "</ol>";
}
function renderPerson() {
  const name = state.personName || "";
  const box = $("#personBody");
  if (!box) return;
  const { own, sample } = personMentions(name);
  const all = own.length ? own : sample;
  const dates = all.map((m) => m.entry.date).sort();
  const others = Array.from(new Set(state.entries
    .filter((e) => !e.is_sample)
    .flatMap((e) => normTags(e.people).map((p) => p.name))))
    .filter((n) => n !== name);
  const mergeHTML = own.length && others.length
    ? '<form class="merge-form person-merge" id="personMergeForm">' +
      '<h2 class="subsection-title serif-title">' + esc(t("mergeTitle")) + "</h2>" +
      '<p class="screen-sub">' + esc(t("mergeBody")) + "</p>" +
      '<div class="merge-row"><span class="person-merge-from">' + esc(name) + "</span>" +
      '<span class="merge-arrow" aria-hidden="true">→</span>' +
      '<label class="sr-only" for="personMergeTo">' + esc(t("mergeTo")) + "</label>" +
      '<select class="select" id="personMergeTo"><option value="">' +
      esc(t("mergeChoose")) + "</option>" +
      others.map((n) => '<option value="' + esc(n) + '">' + esc(n) + "</option>").join("") +
      '</select><button class="chip-btn" type="submit" id="personMergeBtn" disabled>' +
      esc(t("mergeBtn")) + '</button></div><p class="inline-msg" id="personMergeMsg" role="status"></p></form>'
    : "";
  box.innerHTML =
    '<button type="button" class="chip-btn person-back" id="personBackBtn">' +
      esc(t("personBack")) + "</button>" +
    '<div class="person-head"><span class="person-avatar" aria-hidden="true">' +
      esc((name || "?").slice(0, 1)) + "</span><div>" +
      '<h1 class="section-title serif-title" id="personTitle">' + esc(name) + "</h1>" +
      (all.length
        ? '<p class="screen-sub">' +
          esc(all.length === 1 ? t("personMentionOne")
            : t("personMentions", { n: all.length })) +
          " · " + esc(t("personFirst", { date: fmtDate(dates[0]) })) +
          (dates.length > 1 ? " · " + esc(t("personLast", { date: fmtDate(dates[dates.length - 1]) })) : "") +
          "</p>"
        : "") +
      "</div></div>" +
    (!all.length
      ? '<div class="empty-state"><p><strong>' + esc(t("personEmpty")) + "</strong></p><p>" +
        esc(t("personEmptyBody")) + "</p></div>"
      : '<p class="hint-text">' +
        esc(own.length ? t("personOwnNote") : t("personSampleNote")) + "</p>" +
        '<h2 class="subsection-title serif-title" style="margin-top:1.4rem">' +
        esc(t("personTimeline", { name })) + "</h2>" +
        personTimelineHTML(all) +
        (own.length && sample.length
          ? '<h2 class="subsection-title serif-title" style="margin-top:2rem">' +
            esc(t("personSampleSection")) + "</h2>" + personTimelineHTML(sample)
          : "")) +
    mergeHTML;
  $("#personBackBtn").addEventListener("click", () => {
    location.hash = "#/" + (state.lastListScreen || "insights");
  });
  bindEntryCards(box);
  const form = $("#personMergeForm");
  if (form) {
    const sel = $("#personMergeTo"), btn = $("#personMergeBtn");
    sel.addEventListener("change", () => {
      btn.disabled = !sel.value; btn.textContent = t("mergeBtn");
      delete form.dataset.armed;
    });
    form.addEventListener("submit", async (ev) => {
      ev.preventDefault();
      const to = sel.value, msg = $("#personMergeMsg");
      if (!to) return;
      if (form.dataset.armed !== to) {
        form.dataset.armed = to;
        btn.textContent = t("mergeConfirm", { from: name, to });
        return;
      }
      try {
        await apiJSON("/api/people/merge", jsonPost({ from: name, to }), 15000);
        toast(t("mergeDone", { from: name, to }));
        state.letter = null;
        await loadEntries();
        state.personName = to;
        location.hash = "#/person/" + encodeURIComponent(to);
        renderAll(); renderPerson();
      } catch (e) {
        msg.textContent = t("genericError") + " [" + e.message + "]";
      }
    });
  }
}

/* ---------------- Calendar ---------------- */
function renderCalendar() {
  const todayIso = diaryDate();
  const todayD = new Date(todayIso + "T12:00:00");
  if (!state.calCursor) {
    state.calCursor = { y: todayD.getFullYear(), m: todayD.getMonth() };
  }
  const { y, m } = state.calCursor;
  const first = new Date(y, m, 1);
  $("#calMonthLabel").textContent = first.toLocaleDateString(
    LANG_INFO[lang].locale, { month: "long", year: "numeric" });
  const todayBtn = $("#calTodayBtn");
  if (todayBtn) {
    todayBtn.hidden = (y === todayD.getFullYear() && m === todayD.getMonth() && !state.calSelected);
  }
  const wdFmt = new Intl.DateTimeFormat(LANG_INFO[lang].locale, { weekday: "short" });
  const wd = [0, 1, 2, 3, 4, 5, 6].map((i) => wdFmt.format(new Date(2023, 0, 1 + i)));
  $("#calWeekdays").innerHTML = wd.map((d) => "<span>" + d + "</span>").join("");
  const byDate = {};
  state.entries.forEach((e) => { (byDate[e.date] = byDate[e.date] || []).push(e); });
  const startOffset = first.getDay();
  const daysInMonth = new Date(y, m + 1, 0).getDate();
  const prevDays = new Date(y, m, 0).getDate();
  let html = "";
  for (let row = 0; row < 6; row++) {
    html += '<div class="cal-row" role="row">';
    for (let col = 0; col < 7; col++) {
      const i = row * 7 + col;
      let dayNum, dateObj, other = false;
      if (i < startOffset) { dayNum = prevDays - startOffset + 1 + i; dateObj = new Date(y, m - 1, dayNum); other = true; }
      else if (i >= startOffset + daysInMonth) { dayNum = i - startOffset - daysInMonth + 1; dateObj = new Date(y, m + 1, dayNum); other = true; }
      else { dayNum = i - startOffset + 1; dateObj = new Date(y, m, dayNum); }
      const iso = dateObj.getFullYear() + "-" + String(dateObj.getMonth() + 1).padStart(2, "0") +
        "-" + String(dateObj.getDate()).padStart(2, "0");
      const dayEntries = byDate[iso] || [];
      let wash = "";
      if (dayEntries.length) {
        const ownDay = dayEntries.filter((e) => !e.is_sample);
        if (!ownDay.length) wash = " day-sample";
        else {
          const avg = ownDay.reduce((a, b) => a + (Number(b.mood_score) || 0), 0) / ownDay.length;
          wash = avg > 0.4 ? " day-pos" : avg < -0.4 ? " day-neg" : " day-mid";
        }
      }
      const dots = dayEntries.slice(0, 3).map((e) => {
        if (e.is_sample) return '<span class="cal-dot sample"></span>';
        const s = Number(e.mood_score) || 0;
        return '<span class="cal-dot ' + (s > 0.4 ? "mood-pos" : s < -0.4 ? "mood-neg" : "mood-mid") + '"></span>';
      }).join("");
      html += '<button type="button" role="gridcell" class="cal-day' + (other ? " other-month" : "") +
        wash + (iso === todayIso ? " today" : "") + (iso > todayIso ? " future" : "") +
        (iso === state.calSelected ? " selected" : "") +
        '" data-cal-date="' + iso + '" aria-selected="' + String(iso === state.calSelected) +
        '" aria-label="' + esc(fmtDate(iso)) + (dayEntries.length ? " · " + dayEntries.length : "") + '">' +
        "<span>" + dayNum + '</span><span class="cal-dots">' + dots + "</span></button>";
    }
    html += "</div>";
  }
  $("#calGrid").innerHTML = html;
  $$("[data-cal-date]").forEach((el) => el.addEventListener("click", () => {
    state.calSelected = state.calSelected === el.dataset.calDate ? null : el.dataset.calDate;
    state.searchQ = ""; state.searchResults = null; $("#searchInput").value = ""; $("#searchClearBtn").hidden = true;
    renderCalendar();
  }));
  $("#calLegend").innerHTML =
    '<span><span class="cal-dot mood-pos"></span>' + esc(t("legendPos")) + "</span>" +
    '<span><span class="cal-dot mood-mid"></span>' + esc(t("legendMid")) + "</span>" +
    '<span><span class="cal-dot mood-neg"></span>' + esc(t("legendNeg")) + "</span>" +
    '<span><span class="cal-dot sample"></span>' + esc(t("legendSample")) + "</span>";
  let list = state.entries, title = t("calAllTitle"), empty = t("calEmptyAll");
  if (state.searchQ) {
    list = Array.isArray(state.searchResults) ? state.searchResults : [];
    title = list.length === 1 ? t("calSearchTitleOne", { q: state.searchQ }) : t("calSearchTitle", { q: state.searchQ, n: list.length });
    empty = t("calEmptySearch", { q: state.searchQ });
  } else if (state.calSelected) {
    list = state.entries.filter((e) => e.date === state.calSelected);
    title = t("calDayTitle", { date: fmtDate(state.calSelected,
      { weekday: "long", day: "numeric", month: "long" }) });
    empty = t("calEmptyDay");
  }
  $("#calListTitle").textContent = title;
  $("#searchClearBtn").hidden = !state.searchQ;
  $("#calAllBtn").hidden = !state.calSelected && !state.searchQ;
  $("#calList").innerHTML = list.map((e) => entryCardHTML(e)).join("");
  bindEntryCards($("#calList"));
  const emptyEl = $("#calEmpty");
  emptyEl.hidden = list.length > 0;
  emptyEl.textContent = empty;
}

/* ---------------- Insights ---------------- */
function localInsights() {
  const own = state.entries.filter((e) => !e.is_sample);
  const count = (pick) => {
    const map = {};
    own.forEach((e) => pick(e).forEach((x) => {
      map[x.name] = map[x.name] || { name: x.name, count: 0, quote: x.quote || "" };
      map[x.name].count++;
      if (!map[x.name].quote && x.quote) map[x.name].quote = x.quote;
    }));
    return Object.values(map).sort((a, b) => b.count - a.count);
  };
  const moodByDate = {};
  own.forEach((e) => { (moodByDate[e.date] = moodByDate[e.date] || []).push(Number(e.mood_score) || 0); });
  const langs = {};
  own.forEach((e) => { if (e.language) langs[e.language] = (langs[e.language] || 0) + 1; });
  return {
    streak: state.streak, total: own.length,
    mood_series: Object.keys(moodByDate).sort().map((date) => ({
      date, score: moodByDate[date].reduce((a, b) => a + b, 0) / moodByDate[date].length,
      label: "",
    })),
    people: count((e) => normTags(e.people)),
    themes: count((e) => normTags(e.themes)),
    languages: Object.keys(langs).map((code) => ({ code, count: langs[code] })),
  };
}
function quoteFor(name, ownOnly) {
  const pool = ownOnly ? state.entries.filter((e) => !e.is_sample) : state.entries;
  for (const e of pool) {
    const hit = normTags(e.people).concat(normTags(e.themes))
      .find((x) => x.name === name && x.quote);
    if (hit) return hit.quote;
  }
  return "";
}
function barListHTML(items, emptyText, colorClass, clickablePeople, ownOnly) {
  if (!items.length) return '<p class="empty-note">' + esc(emptyText) + "</p>";
  const max = Math.max.apply(null, items.map((x) => x.count).concat([1]));
  return '<div class="bar-list">' + items.slice(0, 8).map((x) => {
    const quote = x.quote || quoteFor(x.name, ownOnly);
    const nameHTML = clickablePeople
      ? '<button type="button" class="bar-name person-name-btn" data-person="' +
        esc(x.name) + '" aria-label="' + esc(t("personView", { name: x.name })) +
        '">' + esc(x.name) + " ›</button>"
      : '<span class="bar-name">' + esc(x.name) + "</span>";
    return '<div class="bar-row" title="' + esc(quote || x.name) + '">' + nameHTML +
      '<span class="bar-track"><span class="bar-fill ' + colorClass +
      '" style="width:' + Math.round((x.count / max) * 100) + '%"></span></span>' +
      '<span class="bar-count">' + x.count + "</span></div>";
  }).join("") + "</div>";
}
function moodSVG(series) {
  if (!series || series.length < 2) return "";
  const W = 640, H = 190, padL = 48, padR = 16, padT = 18, padB = 34;
  const xs = (i) => padL + (i / (series.length - 1)) * (W - padL - padR);
  const ys = (s) => padT + ((2 - Math.max(-2, Math.min(2, s))) / 4) * (H - padT - padB);
  const pts = series.map((p, i) => xs(i).toFixed(1) + "," + ys(p.score).toFixed(1));
  const area = "M" + xs(0) + "," + ys(0) + " L" + pts.join(" L") +
    " L" + xs(series.length - 1) + "," + ys(0) + " Z";
  const dots = series.map((p, i) => {
    const fill = p.score > 0.4 ? "var(--mood-pos)" : p.score < -0.4 ? "var(--mood-neg)" : "var(--mood-mid)";
    return '<circle class="mood-dot-btn" role="button" tabindex="0" data-mood-date="' + esc(p.date) +
      '" aria-label="' + esc(fmtDate(p.date) + " · " + (p.label || p.score)) +
      '" cx="' + xs(i).toFixed(1) + '" cy="' + ys(p.score).toFixed(1) +
      '" r="5.5" fill="' + fill + '" stroke="var(--surface)" stroke-width="2"><title>' +
      esc(fmtDate(p.date) + " · " + (p.label || p.score)) + "</title></circle>";
  }).join("");
  return '<svg class="mood-chart" viewBox="0 0 ' + W + " " + H +
    '" role="img" aria-label="' + esc(t("moodTitle")) + '">' +
    '<defs><linearGradient id="moodAreaGrad" x1="0" y1="0" x2="0" y2="1">' +
    '<stop offset="0%" stop-color="var(--mustard)" stop-opacity=".48"/>' +
    '<stop offset="100%" stop-color="var(--mustard)" stop-opacity=".03"/></linearGradient></defs>' +
    '<line x1="' + padL + '" y1="' + ys(2) + '" x2="' + (W - padR) + '" y2="' + ys(2) +
    '" stroke="var(--chart-grid)" stroke-width="1" stroke-opacity=".55"/>' +
    '<line x1="' + padL + '" y1="' + ys(0) + '" x2="' + (W - padR) + '" y2="' + ys(0) +
    '" stroke="var(--chart-grid)" stroke-width="2" stroke-dasharray="5 5"/>' +
    '<line x1="' + padL + '" y1="' + ys(-2) + '" x2="' + (W - padR) + '" y2="' + ys(-2) +
    '" stroke="var(--chart-grid)" stroke-width="1" stroke-opacity=".55"/>' +
    '<path d="' + area + '" fill="url(#moodAreaGrad)"/>' +
    '<polyline points="' + pts.join(" ") + '" fill="none" stroke="var(--chart-line)" ' +
    'stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/>' + dots +
    '<text class="mood-axis" x="4" y="' + (ys(2) + 4) + '">+ ' + esc(t("moodUp")) + "</text>" +
    '<text class="mood-axis" x="4" y="' + (ys(-2) + 4) + '">− ' + esc(t("moodDown")) + "</text>" +
    '<text class="mood-axis" x="' + padL + '" y="' + (H - 8) + '">' +
    esc(fmtDate(series[0].date)) + "</text>" +
    '<text class="mood-axis" text-anchor="end" x="' + (W - padR) + '" y="' + (H - 8) + '">' +
    esc(fmtDate(series[series.length - 1].date)) + "</text></svg>";
}

function weeklyInsightHTML() {
  const own = state.entries.filter((e) => !e.is_sample);
  const preview = !own.length;
  const pool = preview ? state.entries.filter((e) => e.is_sample) : own;
  const week = pool.filter((e) => daysAgo(e.date) >= 0 && daysAgo(e.date) <= 6);
  if (week.length < 2) return "";
  const days = new Set(week.map((e) => e.date)).size;
  const counts = {};
  week.forEach((e) => normTags(e.people).forEach((p) => {
    counts[p.name] = (counts[p.name] || 0) + 1;
  }));
  const top = Object.entries(counts).sort((a, b) => b[1] - a[1])[0];
  const lightest = week.slice().sort((a, b) =>
    (Number(b.mood_score) || 0) - (Number(a.mood_score) || 0))[0];
  let sentence = t("weeklyInsightBody", { n: week.length, d: days });
  const links = [];
  if (top && top[1] >= 2) {
    sentence += " " + t("weeklyInsightPerson", { name: top[0], k: top[1] });
    links.push('<button type="button" class="chip" data-person="' + esc(top[0]) +
      '">' + esc(t("personView", { name: top[0] })) + "</button>");
  }
  if (lightest && (Number(lightest.mood_score) || 0) > 0) {
    sentence += " " + t("weeklyInsightLightest", { date: fmtDate(lightest.date) });
    links.push('<button type="button" class="chip" data-entry-id="' +
      esc(lightest.id) + '">' + esc(lightest.title || fmtDate(lightest.date)) + "</button>");
  }
  return '<div class="card insight-wide weekly-insight">' +
    '<h2 class="subsection-title serif-title">' + esc(t("weeklyInsightTitle")) + "</h2>" +
    '<p class="weekly-insight-text">' + esc(sentence) + "</p>" +
    (preview ? '<p class="hint-text">' + esc(t("weeklyInsightSample")) + "</p>" : "") +
    (links.length ? '<div class="chips" style="margin-top:.7rem">' + links.join("") + "</div>" : "") +
    "</div>";
}
async function renderInsights() {
  let ins = null;
  if (!state.backendDown) {
    try { ins = await apiJSON("/api/insights?include_sample=" + ((sampleCleared() || state.entries.some((e) => !e.is_sample)) ? 0 : 1), {}, 12000); }
    catch (e) { ins = null; }
  }
  if (!ins) ins = localInsights();
  state.insights = ins;
  const own = state.entries.filter((e) => !e.is_sample);
  const preview = own.length === 0 && state.entries.some((e) => e.is_sample);
  const days = new Set((preview ? state.entries : own).map((e) => e.date)).size;
  const people = (ins.people || []).map((p) =>
    typeof p === "string" ? { name: p, count: 1 } : p);
  const themes = (ins.themes || []).map((p) =>
    typeof p === "string" ? { name: p, count: 1 } : p);
  const mergeHTML = !preview && people.length >= 2
    ? '<form class="merge-form" id="mergeForm"><h3 class="detail-label">' +
      esc(t("mergeTitle")) + '</h3><p class="screen-sub">' + esc(t("mergeBody")) + "</p>" +
      '<div class="merge-row"><label class="sr-only" for="mergeFrom">' + esc(t("mergeFrom")) +
      '</label><select class="select" id="mergeFrom">' +
      '<option value="">' + esc(t("mergeChoose")) + "</option>" +
      people.map((p) => '<option value="' + esc(p.name) + '">' + esc(p.name) + "</option>").join("") +
      '</select><span class="merge-arrow" aria-hidden="true">→</span>' +
      '<label class="sr-only" for="mergeTo">' + esc(t("mergeTo")) +
      '</label><select class="select" id="mergeTo">' +
      '<option value="">' + esc(t("mergeChoose")) + "</option>" +
      people.map((p) => '<option value="' + esc(p.name) + '">' + esc(p.name) + "</option>").join("") +
      '</select><button class="chip-btn" type="submit" id="mergeBtn" disabled>' + esc(t("mergeBtn")) +
      '</button></div><p class="inline-msg" id="mergeMsg" role="status"></p></form>'
    : "";
  $("#insightsBody").innerHTML =
    (preview ? '<p class="hint-text" style="margin:0 0 1.2rem">' + esc(t("samplePreview")) + "</p>" : "") +
    '<div class="stat-row">' +
      '<div class="card stat-card"><span class="stat-num" data-count="' + (preview ? days : state.streak) + '">' + (preview ? days : state.streak) +
        '</span><span class="stat-label">' + esc(t("statStreak")) + "</span></div>" +
      '<div class="card stat-card"><span class="stat-num" data-count="' + (ins.total != null ? ins.total : own.length) + '">' + (ins.total != null ? ins.total : own.length) +
        '</span><span class="stat-label">' + esc(t("statTotal")) + "</span></div>" +
      '<div class="card stat-card"><span class="stat-num" data-count="' + days + '">' + days +
        '</span><span class="stat-label">' + esc(t("statDays")) + "</span></div>" +
    "</div>" +
    '<div class="insight-grid" style="margin-top:1.1rem">' + weeklyInsightHTML() +
      '<div class="card insight-wide"><h2 class="subsection-title serif-title">' +
        esc(t("moodTitle")) + "</h2>" +
        (moodSVG(ins.mood_series)
          ? moodSVG(ins.mood_series) + '<p class="hint-text">' + esc(t("moodLegend")) + "</p>"
          : '<p class="empty-note">' + esc(t("moodEmpty")) + "</p>") +
      "</div>" +
      '<div class="card"><h2 class="subsection-title serif-title">' + esc(t("peopleTitle")) +
        "</h2>" + barListHTML(people, t("peopleEmpty"), "", true, !preview) + mergeHTML + "</div>" +
      '<div class="card"><h2 class="subsection-title serif-title">' + esc(t("themesTitle")) +
        "</h2>" + barListHTML(themes, t("themesEmpty"), "rust", false, !preview) + "</div>" +
      ((ins.languages || []).length
        ? '<div class="card insight-wide"><h2 class="subsection-title serif-title">' +
          esc(t("languagesTitle")) + '</h2><div class="chips lang-chips">' +
          ins.languages.map((l) => '<span class="chip">' + esc(langName(l.code)) +
            " <strong>" + l.count + "</strong></span>").join("") + "</div></div>"
        : "") +
    "</div>";
  bindEntryCards($("#insightsBody"));
  $$(".stat-num[data-count]", $("#insightsBody")).forEach((el) =>
    animateCount(el, el.dataset.count));
  $$("[data-mood-date]", $("#insightsBody")).forEach((dot) => {
    const go = () => {
      const iso = dot.dataset.moodDate;
      const matches = state.entries.filter((e) => e.date === iso && (preview || !e.is_sample));
      if (matches.length === 1) { openEntry(matches[0].id); return; }
      const d = new Date(iso + "T12:00:00");
      if (!isNaN(d)) state.calCursor = { y: d.getFullYear(), m: d.getMonth() };
      state.calSelected = iso;
      location.hash = "#/calendar";
    };
    dot.addEventListener("click", go);
    dot.addEventListener("keydown", (ev) => {
      if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); go(); }
    });
  });
  const form = $("#mergeForm");
  if (form) {
    const syncMerge = () => {
      const f = $("#mergeFrom").value, tt = $("#mergeTo").value;
      $("#mergeBtn").disabled = !f || !tt || f === tt;
      $("#mergeBtn").textContent = t("mergeBtn");
      delete form.dataset.armed;
    };
    $("#mergeFrom").addEventListener("change", syncMerge);
    $("#mergeTo").addEventListener("change", syncMerge);
    form.addEventListener("submit", async (ev) => {
      ev.preventDefault();
      const from = $("#mergeFrom").value, to = $("#mergeTo").value;
      const msg = $("#mergeMsg");
      if (!from || !to || from === to) { msg.textContent = t("mergeSame"); return; }
      if (form.dataset.armed !== from + ">" + to) {
        form.dataset.armed = from + ">" + to;
        $("#mergeBtn").textContent = t("mergeConfirm", { from, to });
        return;
      }
      try {
        await apiJSON("/api/people/merge", jsonPost({ from, to }), 15000);
        toast(t("mergeDone", { from, to }));
        state.letter = null;
        await loadEntries(); renderAll();
      } catch (e) {
        msg.textContent = t("genericError") + " [" + e.message + "]";
      }
    });
  }
}

/* ---------------- Letter & ask ---------------- */
function renderAskExamples() {
  $("#askExamples").innerHTML = [t("askEx1"), t("askEx2"), t("askEx3")]
    .map((q) => '<button type="button" class="chip" data-ask-ex="' + esc(q) + '">' +
      esc(q) + "</button>").join("");
  $$("[data-ask-ex]").forEach((el) => el.addEventListener("click", () => {
    $("#askInput").value = el.dataset.askEx;
    submitAsk();
  }));
}
const LOCAL_LETTER = {
 "mr": [
  "प्रिय मित्र,",
  "या आठवड्यात तुम्ही {n} वेळा बोललात.",
  "तुमच्या गोष्टींमध्ये {people} पुन्हा पुन्हा आले.",
  "बोलत राहा — मी ऐकतोय.",
  "— तुमची डायरी, आज"
 ],
 "bn": [
  "প্রিয় বন্ধু,",
  "এই সপ্তাহে আপনি {n} বার বলেছেন।",
  "আপনার গল্পে {people} বারবার এসেছেন।",
  "বলতে থাকুন — আমি শুনছি।",
  "— আপনার ডায়েরি, আজ"
 ],
 "ta": [
  "அன்பு நண்பரே,",
  "இந்த வாரம் {n} முறை பேசினீர்கள்.",
  "உங்கள் கதைகளில் {people} மீண்டும் மீண்டும் வந்தார்கள்.",
  "பேசிக்கொண்டே இருங்கள் — நான் கேட்கிறேன்.",
  "— உங்கள் நாட்குறிப்பு, இன்று"
 ],
 "te": [
  "ప్రియమైన స్నేహితుడా,",
  "ఈ వారం {n} సార్లు మాట్లాడారు.",
  "మీ కథల్లో {people} మళ్లీ మళ్లీ వచ్చారు.",
  "మాట్లాడుతూనే ఉండండి — నేను వింటున్నాను.",
  "— మీ డైరీ, ఈరోజు"
 ],
 "kn": [
  "ಪ್ರಿಯ ಸ್ನೇಹಿತರೇ,",
  "ಈ ವಾರ {n} ಬಾರಿ ಮಾತನಾಡಿದಿರಿ.",
  "ನಿಮ್ಮ ಕಥೆಗಳಲ್ಲಿ {people} ಮತ್ತೆ ಮತ್ತೆ ಬಂದರು.",
  "ಮಾತನಾಡುತ್ತಲೇ ಇರಿ — ನಾನು ಕೇಳುತ್ತಿದ್ದೇನೆ.",
  "— ನಿಮ್ಮ ದಿನಚರಿ, ಇಂದು"
 ],
 "ml": [
  "പ്രിയ സുഹൃത്തേ,",
  "ഈ ആഴ്ച {n} തവണ സംസാരിച്ചു.",
  "നിങ്ങളുടെ കഥകളിൽ {people} വീണ്ടും വീണ്ടും വന്നു.",
  "സംസാരിച്ചുകൊണ്ടേയിരിക്കൂ — ഞാൻ കേൾക്കുന്നു.",
  "— നിങ്ങളുടെ ഡയറി, ഇന്ന്"
 ],
 "pa": [
  "ਪਿਆਰੇ ਦੋਸਤ,",
  "ਇਸ ਹਫ਼ਤੇ ਤੁਸੀਂ {n} ਵਾਰ ਬੋਲਿਆ।",
  "ਤੁਹਾਡੀਆਂ ਗੱਲਾਂ ਵਿੱਚ {people} ਵਾਰ-ਵਾਰ ਆਏ।",
  "ਬੋਲਦੇ ਰਹੋ — ਮੈਂ ਸੁਣ ਰਿਹਾ ਹਾਂ।",
  "— ਤੁਹਾਡੀ ਡਾਇਰੀ, ਅੱਜ"
 ],
 "od": [
  "ପ୍ରିୟ ବନ୍ଧୁ,",
  "ଏହି ସପ୍ତାହରେ ଆପଣ {n} ଥର କହିଲେ।",
  "ଆପଣଙ୍କ କାହାଣୀରେ {people} ବାରମ୍ବାର ଆସିଲେ।",
  "କହୁଥାନ୍ତୁ — ମୁଁ ଶୁଣୁଛି।",
  "— ଆପଣଙ୍କ ଡାଏରୀ, ଆଜି"
 ]
};
function localLetter() {
  const own = state.entries.filter((e) => !e.is_sample).slice(0, 7);
  if (!own.length) return null;
  const wins = own.map((e) => e.win).filter(Boolean);
  const people = Array.from(new Set(own.flatMap((e) =>
    normTags(e.people).map((p) => p.name)))).slice(0, 3);
  const sel = $("#letterLangSelect");
  const target = sel && sel.value !== "auto" ? sel.value.slice(0, 2) : lang;
  const tpl = LOCAL_LETTER[target];
  if (tpl) {
    return tpl[0] + "\n\n" + tpl[1].replace("{n}", own.length) +
      (people.length ? " " + tpl[2].replace("{people}", people.join(", ")) : "") +
      (wins.length ? " " + wins.join("; ") + "." : "") +
      "\n\n" + tpl[3] + "\n" + tpl[4];
  }
  if (target === "hi") {
    return "प्रिय मित्र,\n\nइस हफ़्ते आपने " + own.length + " बार बोला।" +
      (people.length ? " आपकी बातों में " + people.join(", ") + " बार-बार आए।" : "") +
      "\n\nबोलते रहिए — मैं सुन रही हूँ।\n— आपकी डायरी, आज";
  }
  if (target === "gu") {
    return "વહાલા મિત્ર,\n\nઆ અઠવાડિયે તમે " + own.length + " વખત બોલ્યા." +
      (people.length ? " તમારી વાતોમાં " + people.join(", ") + " વારંવાર આવ્યા." : "") +
      (wins.length ? " તમારી નાની જીતો યાદ છે: " + wins.join("; ") + "." : "") +
      "\n\nબોલતા રહો — હું સાંભળું છું.\n— તમારી ડાયરી, આજ";
  }
  return "Dear friend,\n\nThis week you spoke " + own.length + " time" +
    (own.length === 1 ? "" : "s") + "." +
    (people.length ? " " + people.join(", ") + " kept appearing in your stories." : "") +
    (wins.length ? " Your small wins: " + wins.join("; ") + "." : "") +
    "\n\nKeep talking — I'm listening.\n— Your diary, Aaj";
}
let letterViewTicket = 0;
async function openSavedLetter() {
  const ticket = ++letterViewTicket, owner = deviceId, epoch = deleteEpoch;
  const sel = $("#letterLangSelect");
  state.letter = null; state.letterText = ""; resetLetterAudio();
  $("#letterBody").hidden = true; $("#letterEmpty").hidden = false;
  $("#letterMsg").textContent = "";
  try {
    const data = await apiJSON("/api/letters?" + new URLSearchParams({
      lang: sel ? sel.value : "auto", voice: chosenVoice()
    }), {}, 10000);
    if (ticket !== letterViewTicket || owner !== deviceId || epoch !== deleteEpoch || state.screen !== "letter") return;
    const r = data.current;
    if (r && r.saved && r.letter) {
      state.letter = r;
      showLetter(r.letter, r.entry_count, null, r.audio_chunks_b64 || []);
      $("#letterMsg").textContent = "Saved to your diary.";
    }
  } catch { /* Reading history must never trigger a fresh generation. */ }
}
async function generateLetter(force) {
  const ticket = ++letterViewTicket, owner = deviceId, epoch = deleteEpoch;
  const current = () => ticket === letterViewTicket && owner === deviceId && epoch === deleteEpoch && state.screen === "letter";
  const msg = $("#letterMsg"), genBtn = $("#letterGenBtn"), makeNow = $("#letterMakeNowBtn");
  msg.innerHTML = '<span class="spinner" aria-hidden="true"></span>' + esc(t("letterWriting"));
  genBtn.disabled = true; if (makeNow) makeNow.disabled = true;
  try {
    const ownCount = state.entries.filter((x) => !x.is_sample).length;
    const langSel = $("#letterLangSelect");
    const body = { lang: langSel ? langSel.value : "auto", voice: chosenVoice(),
      include_sample: force && !ownCount ? 1 : 0 };
    if (force) { body.force = true; body.make_now = true; }
    const data = await apiJSON("/api/letter", jsonPost(body), 60000);
    if (!current()) return;
    if (data.not_enough && !force) {
      msg.textContent = t("letterNotEnough");
      if (makeNow) makeNow.hidden = false;
      return;
    }
    if (data.not_enough && force) {
      msg.textContent = t("letterNotEnough");
      return;
    }
    state.letter = data;
    showLetter(data.letter, data.entry_count, data.audio_b64, data.audio_chunks_b64);
    msg.textContent = [data.saved ? "Saved to your diary." : "", (data.audio_b64 || (data.audio_chunks_b64 || []).length) ? "" : t("letterNoAudio")].filter(Boolean).join(" ");
  } catch (e) {
    if (!current()) return;
    if (e.status >= 400 && e.status < 500) { msg.textContent = e.message; return; }
    const text = localLetter();
    if (text) {
      showLetter(text, state.entries.filter((x) => !x.is_sample).length, null);
      msg.textContent = t("letterLocal");
    } else {
      msg.innerHTML = "";
      const span = document.createElement("span");
      span.textContent = (e.status === 429 ? t("rateLimited") : t("genericError")) + " ";
      const btn = document.createElement("button");
      btn.type = "button"; btn.className = "chip-btn retry-btn";
      btn.textContent = t("letterRetry");
      btn.addEventListener("click", () => generateLetter(force));
      msg.append(span, btn);
      if (makeNow) makeNow.hidden = false;
    }
  } finally {
    genBtn.disabled = false; if (makeNow) makeNow.disabled = false;
  }
}

let letterChunks = [], letterChunkIdx = 0, letterChunkDurations = [];
function chunkSrc(b64) {
  const mime = b64.startsWith("UklGR") ? "audio/wav"
    : b64.startsWith("SUQz") || b64.startsWith("//") ? "audio/mpeg" : "audio/wav";
  return "data:" + mime + ";base64," + b64;
}
function wavDurationFromBase64(b64) {
  try {
    if (!b64.startsWith("UklGR")) return 0;
    const head = atob(b64.slice(0, 64));
    if (head.length < 44 || head.slice(0, 4) !== "RIFF") return 0;
    const u8 = new Uint8Array(head.length);
    for (let i = 0; i < head.length; i++) u8[i] = head.charCodeAt(i);
    const dv = new DataView(u8.buffer);
    const byteRate = dv.getUint32(28, true);
    if (!byteRate) return 0;
    const rawBytes = Math.floor(b64.length * 3 / 4) - (b64.endsWith("==") ? 2 : b64.endsWith("=") ? 1 : 0);
    return Math.max(0, (rawBytes - 44) / byteRate);
  } catch (e) { return 0; }
}
function fmtAudioTime(sec) {
  const s = Math.max(0, Math.floor(sec || 0));
  return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0");
}
function resetLetterAudio() {
  const audio = $("#letterAudio"), player = $("#letterPlayer"),
    play = $("#letterPlayBtn"), seek = $("#letterSeek"), timeEl = $("#letterTime");
  if (audio) { audio.pause(); audio.removeAttribute("src"); }
  letterChunks = []; letterChunkIdx = 0; letterChunkDurations = [];
  if (player) player.hidden = true;
  if (play) { play.hidden = true; play.textContent = t("letterPlay"); }
  if (seek) seek.value = "0";
  if (timeEl) timeEl.textContent = "0:00";
}
function updateLetterPlayerUI() {
  const audio = $("#letterAudio"), seek = $("#letterSeek"), timeEl = $("#letterTime");
  if (!audio || !seek || !timeEl) return;
  let elapsed = 0;
  for (let i = 0; i < letterChunkIdx; i++) {
    elapsed += letterChunkDurations[i] || 0;
  }
  elapsed += audio.currentTime || 0;
  const knownTotal = letterChunkDurations.reduce((a, b) => a + (b || 0), 0);
  const total = knownTotal > 0 ? knownTotal : (isFinite(audio.duration) ? audio.duration : 0);
  if (total > 0) {
    seek.value = String(Math.min(100, Math.round((elapsed / total) * 100)));
    timeEl.textContent = fmtAudioTime(elapsed) + " / " + fmtAudioTime(total);
  } else {
    timeEl.textContent = fmtAudioTime(elapsed);
  }
}
function showLetter(text, count, audioB64, audioChunks) {
  state.letterText = text || "";
  $("#letterEmpty").hidden = true;
  $("#letterBody").hidden = false;
  $("#letterText").textContent = text || "";
  const sharePanel = $("#sharePanel");
  if (sharePanel && !sharePanel.hidden) renderSharePanel();
  $("#letterMeta").textContent = t("letterMeta", { n: count != null ? count : "—" });
  const audio = $("#letterAudio"), play = $("#letterPlayBtn"), player = $("#letterPlayer");
  letterChunks = (audioChunks && audioChunks.length) ? audioChunks
    : (audioB64 ? [audioB64] : []);
  letterChunkIdx = 0;
  letterChunkDurations = letterChunks.map(wavDurationFromBase64);
  if (letterChunks.length) {
    audio.src = chunkSrc(letterChunks[0]);
    play.hidden = false; play.textContent = t("letterPlay");
    if (player) player.hidden = false;
    updateLetterPlayerUI();
  } else {
    resetLetterAudio();
  }
}

/* ---------------- Share letter card ----------------
   Preview is the exact canvas that downloads/shares. Names hidden by
   default; nothing is posted automatically. */
function letterSentences(text) {
  return String(text || "").split(/\n+/)
    .flatMap((p) => p.split(/(?<=[.!?।])\s+/))
    .map((x) => x.trim()).filter((x) => x.length >= 20 && !/^(dear|વહાલા|प्रिय|—)/i.test(x)).slice(0, 8);
}
function _escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
function hideNamesIn(text) {
  let out = String(text || "");
  const names = Array.from(new Set(state.entries
    .flatMap((e) => normTags(e.people).map((p) => p.name))))
    .sort((a, b) => b.length - a.length);
  names.forEach((n) => {
    if (!n) return;
    try {
      const re = new RegExp("(?<![\\p{L}\\p{N}])" + _escapeRegex(n) + "(?![\\p{L}\\p{N}])", "giu");
      out = out.replace(re, "•••");
    } catch (e) {
      out = out.split(n).join("•••");
    }
  });
  return out;
}
function shareExcerpt() {
  const sel = $("#shareLineSelect");
  const raw = sel ? sel.value : (letterSentences(state.letterText)[0] || "");
  return state.shareHideNames ? hideNamesIn(raw) : raw;
}
function wrapCanvasText(ctx, text, maxWidth) {
  const words = String(text).split(/\s+/).filter(Boolean);
  const lines = []; let line = "";
  words.forEach((w) => {
    const trial = line ? line + " " + w : w;
    if (ctx.measureText(trial).width > maxWidth && line) {
      lines.push(line); line = w;
    } else line = trial;
  });
  if (line) lines.push(line);
  return lines;
}
let shareFontsHooked = false;
let shareLogoImg = null;
function getShareLogo() {
  if (shareLogoImg) return shareLogoImg;
  if (typeof Image === "undefined") return null;
  const img = new Image();
  img.src = "logo.png?v=20261229-v18";
  img.onload = () => {
    const p = $("#sharePanel");
    if (p && !p.hidden) drawShareCard();
  };
  shareLogoImg = img;
  return img;
}
function drawShareCard() {
  const canvas = $("#shareCanvas");
  if (!canvas) return null;
  if (!shareFontsHooked && document.fonts && document.fonts.ready) {
    shareFontsHooked = true;
    document.fonts.ready.then(() => {
      const p = $("#sharePanel");
      if (p && !p.hidden) drawShareCard();
    }).catch(() => {});
  }
  const logo = getShareLogo();
  const ctx = canvas.getContext && canvas.getContext("2d");
  if (!ctx) return null;
  const W = canvas.width, H = canvas.height;
  const isDark = document.documentElement.dataset.theme === "dark";
  ctx.fillStyle = isDark ? "#101214" : "#F9F5EC"; ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = isDark ? "#30363D" : "#CBBBA0"; ctx.lineWidth = 4;
  ctx.strokeRect(48, 48, W - 96, H - 96);
  ctx.strokeStyle = isDark ? "#DAB872" : "#123727"; ctx.lineWidth = 2;
  ctx.strokeRect(60, 60, W - 120, H - 120);
  const bx = W / 2 - 110, by = 132, bw = 220, bh = 220, br = 44;
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(bx + br, by);
  ctx.arcTo(bx + bw, by, bx + bw, by + bh, br);
  ctx.arcTo(bx + bw, by + bh, bx, by + bh, br);
  ctx.arcTo(bx, by + bh, bx, by, br);
  ctx.arcTo(bx, by, bx + bw, by, br);
  ctx.closePath();
  ctx.fillStyle = "#123727";
  ctx.fill();
  if (logo && logo.complete && logo.naturalWidth > 0) {
    ctx.clip();
    ctx.drawImage(logo, bx, by, bw, bh);
  } else {
    ctx.fillStyle = "#E6BC6E"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.font = "700 92px 'Noto Serif Gujarati', 'Noto Serif Devanagari', Georgia, serif";
    ctx.fillText("આ", W / 2, by + bh / 2);
  }
  ctx.restore();
  ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.fillStyle = isDark ? "#F08B78" : "#C24B29";
  ctx.font = "700 34px 'Hind Vadodara', 'Noto Sans Devanagari', sans-serif";
  ctx.fillText(t("shareCardKicker"), W / 2, 416);
  ctx.fillStyle = isDark ? "#F0F3F5" : "#16201B";
  const excerpt = shareExcerpt();
  let size = excerpt.length > 180 ? 52 : excerpt.length > 110 ? 60 : 68;
  ctx.font = "600 " + size + "px 'Fraunces', 'Noto Serif Gujarati', 'Noto Serif Devanagari', Georgia, serif";
  let lines = wrapCanvasText(ctx, "“" + excerpt + "”", W - 260);
  while (lines.length > 9 && size > 38) {
    size -= 6;
    ctx.font = "600 " + size + "px 'Fraunces', 'Noto Serif Gujarati', 'Noto Serif Devanagari', Georgia, serif";
    lines = wrapCanvasText(ctx, "“" + excerpt + "”", W - 260);
  }
  const lineH = size * 1.45;
  let y = 560 + Math.max(0, (9 - lines.length)) * lineH / 2;
  lines.slice(0, 9).forEach((ln) => { ctx.fillText(ln, W / 2, y); y += lineH; });
  ctx.fillStyle = isDark ? "#C1C7CE" : "#48564E";
  ctx.font = "500 36px 'Hind Vadodara', 'Noto Sans Devanagari', sans-serif";
  ctx.fillText(fmtDate(diaryDate(), { day: "numeric", month: "long", year: "numeric" }), W / 2, H - 250);
  ctx.fillStyle = isDark ? "#71D3C1" : "#123727";
  ctx.font = "700 40px 'Fraunces', 'Noto Serif Gujarati', 'Noto Serif Devanagari', Georgia, serif";
  ctx.fillText(t("shareCardFooter"), W / 2, H - 180);
  ctx.fillStyle = isDark ? "#DAB872" : "#A6792C";
  ctx.font = "600 32px 'Hind Vadodara', sans-serif";
  ctx.fillText((location && location.host) || "aaj", W / 2, H - 118);
  return canvas;
}
function renderSharePanel() {
  const panel = $("#sharePanel");
  if (!panel) return;
  const sentences = letterSentences(state.letterText);
  const sel = $("#shareLineSelect");
  const prev = sel.value;
  sel.innerHTML = sentences.map((x) =>
    '<option value="' + esc(x) + '">' + esc(x.slice(0, 90)) + "</option>").join("");
  if (sentences.includes(prev)) sel.value = prev;
  $("#shareHideNames").checked = state.shareHideNames;
  drawShareCard();
}
function shareCardBlob() {
  return new Promise(async (resolve, reject) => {
    try { if (document.fonts && document.fonts.ready) await document.fonts.ready; } catch (e) {}
    try {
      const logo = getShareLogo();
      if (logo && !logo.complete) await logo.decode().catch(() => {});
    } catch (e) {}
    const canvas = drawShareCard();
    if (!canvas || !canvas.toBlob) return reject(new Error("no canvas"));
    canvas.toBlob((b) => b ? resolve(b) : reject(new Error("empty png")), "image/png");
  });
}
async function downloadShareCard() {
  try {
    const blob = await shareCardBlob();
    downloadBlob(blob, "aaj-letter-card.png");
    toast(t("shareDone"));
  } catch (e) { toast(t("shareFailed")); }
}
async function shareShareCard() {
  try {
    const blob = await shareCardBlob();
    const file = new File([blob], "aaj-letter-card.png", { type: "image/png" });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      const originSuffix = (location && location.origin && location.origin !== "null")
        ? (" — " + location.origin) : "";
      await navigator.share({ files: [file], title: "Aaj",
        text: t("shareCardFooter") + originSuffix });
      toast(t("shareDone"));
    } else {
      downloadBlob(blob, "aaj-letter-card.png");
      toast(t("shareDone"));
    }
  } catch (e) {
    if (e && e.name === "AbortError") return;
    toast(t("shareFailed"));
  }
}
function askResultHTML(answer, citations, note, retryAudioBlob, retryMs) {
  return '<div class="ask-answer"><p class="ask-answer-text">' + esc(answer) + "</p>" +
    (note ? '<p class="hint-text">' + esc(note) + "</p>" : "") +
    (retryAudioBlob ? '<p style="margin:.7rem 0 0"><button type="button" class="chip-btn" id="askRetryBtn">' +
      esc(t("askRetry")) + "</button></p>" : "") +
    (citations && citations.length
      ? '<p class="detail-label" style="margin-top:1rem">' + esc(t("askFrom")) + "</p>" +
        '<div class="ask-citations">' + citations.map((c) =>
          '<button type="button" class="citation-btn" data-cite-id="' + esc(c.id) + '">' +
          '<span class="citation-date">' + esc(fmtDate(c.date)) + "</span><span>" +
          (c.quote ? "“"+esc(c.quote)+"”" : "") + "</span></button>").join("") + "</div>"
      : "") + "</div>";
}
function bindCitations() {
  $$("[data-cite-id]").forEach((el) =>
    el.addEventListener("click", () => openEntry(el.dataset.citeId)));
}
function askOffsetDate(iso, delta) {
  const d=new Date(iso+"T00:00:00Z");
  d.setUTCDate(d.getUTCDate()+delta);
  return d.toISOString().slice(0,10);
}
const ASK_STOP = new Set("between a aaje about ago am an and anything are ask at baare baat batao be been being bola boli bolo by call called can chhelle could day days diary did do does doing done earlier entries entry ever find for from gaikal go gone had hai hain happened has have he how i in into is it its journal just ka kab kaha kahan kal kari kariyon kaun ke ki kis kisko kisne ko kone kya kyare last latest maine malya malyo may me meet meeting mein mene mention mentioned mera mere merely meri met mil mila most mula my myself not of on or our please recall recent recently remember said sathe say se search she should show shu something speak speaking spoke spoken su talk talked talking tell tha that the thi this time to today us vaat vishe was we week went were what when where which who whom whose why will with without would yesterday you your अंतिम आख़िरी आखिरी आज और कधी कब कल कहा का काय काल की कुठे के कैसे को कौन क्या था थी थे पर बात बार बारे बोललो माझे मिल मिला मिली मी मुझ मुझे में मेरा मेरी मैं मैंने साथ से हम हुई हूँ हूं है हैँ আজ আমার আমি এবং কখন কথা কি কী কোথায় গত সঙ্গে ਅੱਜ ਕਦੋਂ ਕੀ ਕੱਲ੍ਹ ਮੇਰੀ ਮੈਂ અને અમે આજે એક કરી કરેલી કે કેમ કોણ ક્યાં ક્યારે ગઈકાલ ગઈકાલે છું છે છેલ્લે તમે થયા થી ને મને મળી મળ્યા મળ્યો માં માટે મારી મારું મારો મેં વાત વિશે શું સાથે સુ હતા હતી હતું હતો હું ଆଜି କଣ କେବେ ଗତକାଲି ମୁଁ ମୋ இன்று எனது என்ன எப்போது நான் நேற்று யார் ఎప్పుడు ఏమి నా నిన్న నేడు నేను ಇಂದು ಏನು ನನ್ನ ನಾನು ನಿನ್ನೆ ಯಾವಾಗ ഇന്നലെ ഇന്ന് എന്ത് എന്റെ എപ്പോൾ ഞാൻ".split(/\s+/u));
const askWords = (s) => [...s.matchAll(/[\p{L}][\p{L}\p{M}\p{N}\u200c\u200d]*/gu)].map(m=>({word:m[0].normalize("NFKC").toLowerCase().replace(/[\u200c\u200d]/g,""), at:m.index, end:m.index+m[0].length}));
// Mirror server/app.py:_ask_query_scope; shared fixtures verify the date and result rules.
const ASK_DATE_PHRASES = [
  ["yesterday", /\byesterday\b|ગઈકાલ(?:ે)?|gaikal|बीते कल|कल था|कल थी/giu],
  ["today", /\btoday\b|આજે|\baaje\b|आज/giu],
  ["last_week", /\blast week\b|ગયા અઠવાડિય(?:ે|ા)?|પાછલા અઠવાડિયે|पिछले ह(?:फ़|फ)्ते/giu],
];
const ASK_LATEST = /\b(?:last|latest|most recent|recently|chhelle)\b|છેલ્લે|आख़िरी|आखिरी/giu;
const validIso = (iso) => {
  const d = new Date(iso+"T00:00:00Z");
  return iso >= "0001-01-01" && !Number.isNaN(d.valueOf()) && d.toISOString().slice(0,10) === iso;
};
function askQueryScope(question, today=diaryDate(0)) {
  const isos=question.match(/\d{4}-\d\d-\d\d/g)||[];
  let remaining=question.replace(/\d{4}-\d\d-\d\d/g," ");
  let start=isos[0], end=isos[isos.length-1];
  const invalid=Boolean(isos.length && (isos.length>2 || !validIso(start || "") || !validIso(end || "") || (start||"")>(end||"")));
  if(isos.length && (!validIso(start || "") || !validIso(end || ""))) {start=end=undefined;}
  for (const [name, pattern] of ASK_DATE_PHRASES) {
    // replace both recognizes and consumes the phrase; no stateful .test() on global RegExp.
    remaining=remaining.replace(pattern, () => {
      if(!start && !isos.length) {
        if(name==="yesterday") start=end=askOffsetDate(today,-1);
        else if(name==="today") start=end=today;
        else {
          const monday=askOffsetDate(today,-((new Date(today+"T00:00:00Z").getUTCDay()+6)%7));
          start=askOffsetDate(monday,-7);end=askOffsetDate(monday,-1);
        }
      }
      return " ";
    });
  }
  let latest=false;
  remaining=remaining.replace(ASK_LATEST,()=>{latest=true;return " ";});
  const terms=[...new Set(askWords(remaining).map(x=>x.word).filter(w=>!ASK_STOP.has(w)))];
  return {start,end,latest,terms,invalid};
}

// Legacy offline fallback must also quote original text, never generated summaries.
function localAsk(question, today=diaryDate(0)) {
  const {start,end,latest,terms,invalid}=askQueryScope(question,today);
  const citations=[];
  const no={answer:t("askNoMatch"),citations};
  if(invalid || (!terms.length && !start)) return no;
  const own=state.entries.filter(e=>!e.is_sample).sort((a,b)=>String(b.date).localeCompare(String(a.date)) || String(b.created_at||"").localeCompare(String(a.created_at||"")));
  for(const e of own) {
    if((start && e.date<start)||(end && e.date>end)||!String(e.transcript||"").trim()) continue;
    let quote=e.transcript.slice(0,180);
    if(terms.length) {
      const found=askWords(e.transcript),hits=[];
      for(const term of terms) {
        const hit=found.slice().reverse().find(x=>x.word===term);
        if(hit){hits.push(hit);continue;}
        const tag=[...normTags(e.people),...normTags(e.themes)].find(t=>t.quote && e.transcript.includes(t.quote) && askWords(t.name).some(w=>w.word===term));
        if(tag?.quote){const at=e.transcript.indexOf(tag.quote);hits.push({at,end:at+tag.quote.length});}
      }
      if(hits.length!==terms.length) continue;
      quote=e.transcript.slice(Math.max(0,Math.min(...hits.map(h=>h.at))-35),Math.max(...hits.map(h=>h.end))+45);
    }
    citations.push({id:e.id,date:e.date,quote});
    if(citations.length>=(latest?1:3))break;
  }
  return citations.length ? {answer:t("askFrom"),citations} : no;
}
async function submitAsk(audioBlob, durationMs) {
  const question = $("#askInput").value.trim();
  if (!audioBlob && !question) { toast(t("askEmpty")); return; }
  if (!privacyAccepted()) {
    ensurePrivacy(() => submitAsk(audioBlob, durationMs)); return;
  }
  const box = $("#askResult"), btn = $("#askSendBtn");
  box.innerHTML = '<div class="ask-answer"><p class="ask-answer-text">' +
    '<span class="spinner" aria-hidden="true"></span>' + esc(t("askThinking")) + "</p></div>";
  btn.disabled = true;
  try {
    let data;
    if (audioBlob) {
      const form = new FormData();
      form.append("audio", audioBlob, audioFilename(audioBlob.type));
      form.append("duration_ms", String(durationMs || 0));
      form.append("include_sample", "0");
      data = await apiJSON("/api/ask/audio", { method: "POST", body: form }, 60000);
      if (data.question) $("#askInput").value = data.question;
      if (data.transcript) $("#askInput").value = data.transcript;
    } else {
      data = await apiJSON("/api/ask", jsonPost({ question, include_sample: 0 }), 60000);
    }
    const ownCount = state.entries.filter((x) => !x.is_sample).length;
    box.innerHTML = askResultHTML(
      data.no_match && !ownCount ? t("noEntriesYet")
        : (data.citations?.length ? t("askFrom") : t("askNoMatch")), data.citations || [], "");
  } catch (e) {
    if (audioBlob) {
      const canRetry = e.status !== 422 && e.status !== 429;
      box.innerHTML = askResultHTML(
        e.status === 429 ? t("rateLimited") : t("audioFailed") + " [" + e.message + "]",
        [], "", canRetry ? audioBlob : null, durationMs);
      const rBtn = $("#askRetryBtn");
      if (rBtn) rBtn.addEventListener("click", () => submitAsk(audioBlob, durationMs));
    } else if (e.status === 429) {
      box.innerHTML = askResultHTML(t("rateLimited"), [], "");
    } else {
      const local = localAsk(question);
      box.innerHTML = askResultHTML(local.answer, local.citations, t("askLocal"));
    }
  } finally { btn.disabled = !$("#askInput").value.trim(); bindCitations(); }
}

/* ---------------- Entry detail ---------------- */
function tagSectionHTML(label, tags, kind) {
  if (!tags.length) return "";
  return '<div class="detail-section"><p class="detail-label">' + esc(label) + "</p>" +
    '<p class="hint-text quote-hint">' + esc(t("quoteTapHint")) + "</p>" +
    '<ul class="quote-list">' + tags.map((x) =>
      '<li><button type="button" class="quote-item tag-btn" data-quote="' + esc(x.quote || "") +
      '" aria-pressed="false"><span class="quote-name">' + esc(x.name) + "</span>" +
      (x.quote ? '<span class="quote-text">“' + esc(x.quote) + '”</span>' : "") +
      "</button>" +
      (kind === "people"
        ? '<button type="button" class="person-chip person-chip-detail" data-person="' +
          esc(x.name) + '" aria-label="' + esc(t("personView", { name: x.name })) +
          '">' + esc(x.name) + " ›</button>"
        : "") +
      "</li>").join("") + "</ul></div>";
}
function openEntry(id) {
  const e = state.entries.find((x) => String(x.id) === String(id));
  if (!e) return;
  if ($("#entryModal").hidden) state.lastFocus = document.activeElement;
  state.detailId = e.id; state.detailTranslation = null;
  state.detailClean = false;
  const mood = moodOf(e);
  const srcCode = String(e.language || "en-IN").slice(0, 2);
  const defaultTarget = lang !== srcCode ? lang : (srcCode === "en" ? "gu" : "en");
  const targetOptions = ALL_LANG_CODES.filter((c) => c !== srcCode)
    .map((c) => '<option value="' + LANG_INFO[c].api + '"' +
      (c === defaultTarget ? " selected" : "") + ">" +
      esc(LANG_INFO[c].native) + "</option>").join("");
  const showTranslate = !e.is_local;
  $("#entryDetail").innerHTML =
    '<div class="entry-detail-head">' +
      '<span class="entry-mood mood-' + mood.key + '" aria-hidden="true">' + mood.emoji + "</span>" +
      '<div><h2 id="entryTitle" class="entry-detail-title serif-title">' +
        esc(e.title || fmtDate(e.date)) + "</h2>" +
        '<div class="entry-detail-meta">' +
          '<span class="pill-badge pill-lang">' + esc(fmtDate(e.date,
            { weekday: "long", day: "numeric", month: "long" })) + "</span>" +
          '<span class="pill-badge pill-lang">' + esc(mood.label) + "</span>" +
          (e.language ? '<span class="pill-badge pill-lang">' + esc(langName(e.language)) + "</span>" : "") +
          (e.is_sample ? '<span class="pill-badge pill-sample">' + esc(t("sampleTag")) + "</span>" : "") +
          (e.source === "photo" ? '<span class="pill-badge">' + esc(t("sourcePhoto")) + "</span>" : "") +
          (e.source === "dictate" ? '<span class="pill-badge">' + esc(t("sourceDictate")) + "</span>" : "") +
          (e.is_local ? '<span class="pill-badge pill-local' +
            (e.sync_state === "failed" ? " pill-failed" : "") + '">' +
            esc(e.sync_state === "failed" ? t("syncFailedTag") : t("localTag")) + "</span>" : "") +
          (e.duration_ms ? '<span class="pill-badge">' +
            esc(t("durationSec", { n: Math.round(e.duration_ms / 1000) })) + "</span>" : "") +
        "</div></div></div>" +
    (e.summary ? '<div class="detail-section"><p class="detail-label">' + esc(t("detailSummary")) +
      '</p><p class="transcript">' + esc(e.summary) + "</p></div>" : "") +
    '<div class="detail-section"><p class="detail-label">' + esc(t("detailTranscript")) +
      '</p>' +
      (e.clean_copy
        ? '<span class="segmented" role="group" aria-label="' + esc(t("cleanCopyLabel")) + '">' +
            '<button type="button" class="seg-btn active" id="verbatimBtn" aria-pressed="true">' + esc(t("verbatimLabel")) + "</button>" +
            '<button type="button" class="seg-btn" id="cleanCopyBtn" aria-pressed="false">' + esc(t("cleanCopyLabel")) + "</button></span>"
        : "") +
      '<p class="transcript" id="detailTranscript">' + esc(e.transcript || "") + "</p>" +
      '<div id="cleanCorrectionsBox"></div>' +
      '<div id="translationBox"></div></div>' +
    tagSectionHTML(t("detailPeople"), normTags(e.people), "people") +
    tagSectionHTML(t("detailThemes"), normTags(e.themes)) +
    ((e.win || e.intention)
      ? '<div class="detail-section win-intention">' +
        (e.win ? '<div class="win-box"><p class="detail-label">' + esc(t("detailWin")) +
          "</p><p>" + esc(e.win) + "</p></div>" : "") +
        (e.intention ? '<div class="intention-box"><p class="detail-label">' +
          esc(t("detailIntention")) + "</p><p>" + esc(e.intention) + "</p></div>" : "") +
        "</div>"
      : "") +
    (e.is_sample ? '<p class="hint-text" style="margin-top:1.2rem">' +
      esc(t("detailSampleNote")) + "</p>" : "") +
    (e.is_local ? '<p class="hint-text" style="margin-top:1.2rem">' +
      esc(t("detailLocalNote")) +
      (e.sync_error ? " (" + esc(e.sync_error) + ")" : "") + "</p>" : "") +
    '<div class="detail-actions">' +
      (e.is_local ? '<button type="button" class="chip-btn" id="syncRetryBtn">' +
        esc(t("syncRetryBtn")) + "</button>" : "") +
      (showTranslate
        ? '<span class="segmented" role="group" aria-label="' + esc(t("translationLabel")) + '">' +
            '<button type="button" class="seg-btn active" id="originalBtn" aria-pressed="true">' + esc(t("showOriginal")) + "</button>" +
            '<select class="translate-target" id="translateTarget" aria-label="' +
            esc(t("translationLabel")) + '">' + targetOptions + "</select>" +
            '<button type="button" class="seg-btn" id="translateBtn" aria-pressed="false">' +
            esc(t("translateReadIn", { lang: LANG_INFO[defaultTarget].native })) + "</button></span>"
        : "") +
      (e.is_sample ? "" :
        '<button type="button" class="chip-btn" id="editBtn">' + esc(t("editBtn")) + "</button>" +
        '<button type="button" class="chip-btn danger" id="deleteBtn">' + esc(t("deleteBtn")) + "</button>") +
    '</div><div id="editBox"></div><p class="inline-msg" id="detailMsg" role="status"></p>';
  $("#entryModal").hidden = false;
  lockScroll(true);
  $("#entryCloseBtn").focus();
  $$(".tag-btn").forEach((b) => b.addEventListener("click", () => highlightQuote(e, b)));
  bindPersonChips($("#entryDetail"));
  const verbatimBtn = $("#verbatimBtn"), cleanBtn = $("#cleanCopyBtn");
  const showClean = (on) => {
    state.detailClean = on;
    const el = $("#detailTranscript");
    if (el) el.textContent = on ? (e.clean_copy || "") : (e.transcript || "");
    if (verbatimBtn) {
      verbatimBtn.classList.toggle("active", !on);
      verbatimBtn.setAttribute("aria-pressed", String(!on));
    }
    if (cleanBtn) {
      cleanBtn.classList.toggle("active", on);
      cleanBtn.setAttribute("aria-pressed", String(on));
    }
    const box = $("#cleanCorrectionsBox");
    if (box) {
      const corr = e.clean_corrections || [];
      box.innerHTML = on && corr.length
        ? '<p class="hint-text">' + esc(t("dictateCorrections")) + "</p>" +
          '<ul class="corrections-list">' + correctionsHTML(corr) + "</ul>"
        : "";
    }
  };
  if (verbatimBtn) verbatimBtn.addEventListener("click", () => showClean(false));
  if (cleanBtn) cleanBtn.addEventListener("click", () => showClean(true));
  const trBtn = $("#translateBtn");
  if (trBtn) trBtn.addEventListener("click", () => toggleTranslation(e));
  const trSel = $("#translateTarget");
  if (trSel) trSel.addEventListener("change", () => {
    if (state.detailTranslation) toggleTranslation(e);
    if (trBtn) trBtn.textContent = t("translateReadIn",
      { lang: langName(trSel.value) });
  });
  const origBtn = $("#originalBtn");
  if (origBtn) origBtn.addEventListener("click", () => {
    if (state.detailTranslation) toggleTranslation(e);
  });
  const editBtn = $("#editBtn"), deleteBtn = $("#deleteBtn");
  if (editBtn) editBtn.addEventListener("click", () => showEditForm(e));
  if (deleteBtn) deleteBtn.addEventListener("click", () => armDelete(e, deleteBtn));
  const retrySyncBtn = $("#syncRetryBtn");
  if (retrySyncBtn) retrySyncBtn.addEventListener("click", async () => {
    retrySyncBtn.disabled = true;
    await syncLocalEntries(true);
    if (!state.entries.some((x) => String(x.id) === String(e.id))) closeEntry();
    else openEntry(e.id);
  });
}
function highlightQuote(e, btn) {
  const el = $("#detailTranscript"); if (!el) return;
  if (state.detailClean) {
    const vb = $("#verbatimBtn");
    if (vb) vb.click();
  }
  const quote = btn.dataset.quote || "";
  const wasOn = btn.getAttribute("aria-pressed") === "true";
  $$(".tag-btn").forEach((b) => { b.setAttribute("aria-pressed", "false"); b.classList.remove("active"); });
  const text = e.transcript || "";
  if (wasOn || !quote || !text.includes(quote)) { el.textContent = text; return; }
  btn.setAttribute("aria-pressed", "true"); btn.classList.add("active");
  const i = text.indexOf(quote);
  el.innerHTML = esc(text.slice(0, i)) + "<mark>" + esc(quote) + "</mark>" + esc(text.slice(i + quote.length));
  const mark = el.querySelector("mark");
  if (mark) mark.scrollIntoView({ block: "center", behavior: "smooth" });
}
function closeEntry() {
  if ($("#entryModal").hidden) return;
  if ($("#editForm")?.dataset.conflict === "1" && !window.confirm(t("editDiscard"))) return;
  $("#entryModal").hidden = true;
  lockScroll(false);
  state.detailId = null;
  if (state.lastFocus && state.lastFocus.isConnected && state.lastFocus.focus) {
    state.lastFocus.focus();
  }
  state.lastFocus = null;
}
async function toggleTranslation(e) {
  const sel = $("#translateTarget");
  const toLang = sel ? sel.value : "en-IN";
  const btn = $("#translateBtn"), box = $("#translationBox"), msg = $("#detailMsg");
  if (!btn) return;
  if (state.detailTranslation) {
    state.detailTranslation = null; box.innerHTML = "";
    btn.setAttribute("aria-pressed", "false"); btn.classList.remove("active");
    const ob = $("#originalBtn"); if (ob) { ob.classList.add("active"); ob.setAttribute("aria-pressed", "true"); }
    return;
  }
  ensurePrivacy(async () => {
    btn.disabled = true; msg.textContent = t("translating");
    try {
      const data = await apiJSON("/api/entries/" + encodeURIComponent(e.id) +
        "/translation?to=" + encodeURIComponent(toLang), {}, 30000);
      state.detailTranslation = data.translation || "";
      box.innerHTML = '<div class="translation-box"><p class="detail-label">' +
        esc(t("translationLabel")) + '</p><p class="transcript">' +
        esc(state.detailTranslation) + "</p></div>";
      btn.setAttribute("aria-pressed", "true"); btn.classList.add("active");
      const ob = $("#originalBtn"); if (ob) { ob.classList.remove("active"); ob.setAttribute("aria-pressed", "false"); }
      msg.textContent = "";
    } catch (err) {
      msg.textContent = t("genericError") + " [" + err.message + "]";
    } finally { btn.disabled = false; }
  });
}
function showEditForm(e) {
  let base = e, conflict = null, saving = false;
  const owner = deviceId;
  $("#editBox").innerHTML =
    '<form class="edit-form" id="editForm">' +
    '<label class="field-label" for="editTitle">' + esc(t("editTitleLabel")) + "</label>" +
    '<input id="editTitle" maxlength="80" value="' + esc(e.title || "") + '">' +
    '<label class="field-label" for="editText">' + esc(t("editTextLabel")) + "</label>" +
    '<textarea id="editText" rows="6" maxlength="12000">' + esc(e.transcript || "") + "</textarea>" +
    '<div id="editConflictBox" hidden></div>' +
    '<div class="detail-actions edit-actions">' +
    '<button type="submit" class="btn btn-primary btn-pill">' + esc(t("editSave")) + "</button>" +
    '<button type="button" class="chip-btn" id="editCancelBtn">' + esc(t("editCancel")) +
    "</button></div></form>";
  const form = $("#editForm"), titleInput = $("#editTitle"), textInput = $("#editText");
  const submit = form.querySelector('button[type="submit"]'), cancel = $("#editCancelBtn"), box = $("#editConflictBox");
  const stillEditing = () => form.isConnected && owner === deviceId && String(state.detailId) === String(e.id);
  const setBusy = (value) => {
    saving = value;
    submit.disabled = saving || Boolean(conflict);
    cancel.disabled = saving;
    titleInput.readOnly = textInput.readOnly = saving;
  };
  const resolveConflict = keep => {
    if (!conflict || !stillEditing()) return;
    if (!keep || textInput.value === (base.transcript || "")) textInput.value = conflict.transcript || "";
    if (!keep || titleInput.value === (base.title || "")) titleInput.value = conflict.title || "";
    base = conflict; conflict = null;
    delete form.dataset.conflict;
    box.hidden = true; box.innerHTML = "";
    submit.disabled = false;
  };
  const showConflict = latest => {
    conflict = latest;
    form.dataset.conflict = "1";
    box.hidden = false;
    box.innerHTML = '<div role="alert"><p>' + esc(t("editConflict")) + '</p>' +
      '<p class="field-label">' + esc(t("editLatest")) + '</p><p>' + esc(latest.title || "") + '</p>' +
      '<p class="transcript">' + esc(latest.transcript || "") + '</p>' +
      '<div class="detail-actions"><button type="button" class="chip-btn" id="editKeepDraftBtn">' +
      esc(t("editKeepDraft")) + '</button><button type="button" class="chip-btn" id="editUseSavedBtn">' +
      esc(t("editUseSaved")) + '</button></div></div>';
    $("#editKeepDraftBtn").onclick = () => resolveConflict(true);
    $("#editUseSavedBtn").onclick = () => resolveConflict(false);
  };
  cancel.addEventListener("click", () => {
    if (!saving && (!conflict || window.confirm(t("editDiscard")))) $("#editBox").innerHTML = "";
  });
  form.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const title = titleInput.value.trim(), transcript = textInput.value.trim();
    const msg = $("#detailMsg");
    if (!transcript || saving || conflict || !stillEditing()) return;
    setBusy(true);
    try {
      if (e.is_local) {
        const list = localEntries().map((x) =>
          String(x.id) === String(e.id)
            ? Object.assign({}, x, { title, transcript, sync_state: "queued", sync_error: "" })
            : x);
        saveLocalEntries(list);
      } else {
        if (typeof base.revision !== "number") { msg.textContent = t("editReload"); return; }
        const patch = { expected_revision: base.revision };
        if (transcript !== (base.transcript || "").trim()) patch.transcript = transcript;
        if (title && (title !== (base.title || "") || patch.transcript)) patch.title = title;
        await apiJSON("/api/entries/" + encodeURIComponent(e.id), {
          method: "PATCH", headers: { "Content-Type": "application/json" },
          body: JSON.stringify(patch),
        }, 45000);
      }
      if (!stillEditing()) return;
      toast(t("editDone")); state.letter = null;
      resetLetterAudio();
      $("#letterBody").hidden = true; $("#letterEmpty").hidden = false;
      await loadEntries();
      if (e.is_local && !state.backendDown) await syncLocalEntries();
      if (!stillEditing()) return;
      renderAll();
      if (state.entries.some((x) => String(x.id) === String(e.id))) openEntry(e.id);
      else closeEntry();
    } catch (err) {
      if (!stillEditing()) return;
      const latest = err.detail && err.detail.code === "edit_conflict" && err.detail.current;
      if (err.status === 409 && latest && String(latest.id) === String(e.id) && typeof latest.revision === "number") {
        msg.textContent = "";
        showConflict(latest);
      } else {
        msg.textContent = err.status === 428 ? t("editReload") : t("genericError") + " [" + err.message + "]";
      }
    } finally { if (stillEditing()) setBusy(false); }
  });
}

async function armDelete(e, btn) {
  if (!btn.classList.contains("armed")) {
    btn.classList.add("armed"); btn.textContent = t("deleteArm");
    setTimeout(() => {
      if (btn.isConnected) { btn.classList.remove("armed"); btn.textContent = t("deleteBtn"); }
    }, 4000);
    return;
  }
  try {
    if (e.is_local) {
      saveLocalEntries(localEntries().filter((x) => String(x.id) !== String(e.id)));
    } else {
      await api("/api/entries/" + encodeURIComponent(e.id), { method: "DELETE" }, 20000);
    }
    closeEntry(); toast(t("deleteDone")); state.letter = null;
    resetLetterAudio();
    $("#letterBody").hidden = true; $("#letterEmpty").hidden = false;
    await loadEntries(); renderAll();
  } catch (err) {
    $("#detailMsg").textContent = t("genericError") + " [" + err.message + "]";
  }
}

/* ---------------- Pending audio (IndexedDB) ---------------- */
const IDB_NAME = "aaj-pending", IDB_STORE = "audio";
function idbOpen() {
  return new Promise((resolve, reject) => {
    if (!window.indexedDB) return reject(new Error("no indexedDB"));
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(IDB_STORE, { keyPath: "id" });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function idbPut(record) {
  const db = await idbOpen();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, "readwrite");
    tx.objectStore(IDB_STORE).put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}
async function idbAll() {
  const db = await idbOpen();
  return new Promise((resolve, reject) => {
    const req = db.transaction(IDB_STORE).objectStore(IDB_STORE).getAll();
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => reject(req.error);
  });
}
async function idbDelete(id) {
  const db = await idbOpen();
  return new Promise((resolve) => {
    const tx = db.transaction(IDB_STORE, "readwrite");
    tx.objectStore(IDB_STORE).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => resolve();
  });
}
async function idbClear() {
  const db = await idbOpen();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, "readwrite");
    tx.objectStore(IDB_STORE).clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}
const PENDING_WIPE_KEY = "aaj_pending_local_wipe";
const pendingLocalWipe = () => !!loadJSON(PENDING_WIPE_KEY, false);
function setPendingLocalWipe(on) {
  if (on) saveJSON(PENDING_WIPE_KEY, true);
  else try { localStorage.removeItem(PENDING_WIPE_KEY); } catch (e) {}
}
async function completePendingLocalWipe() {
  if (!pendingLocalWipe()) return true;
  saveLocalEntries([]);
  try {
    if (window.indexedDB) await idbClear();
  } catch (e) {
    return false;
  }
  setPendingLocalWipe(false);
  const micMsg = $("#micMsg"); if (micMsg) micMsg.textContent = "";
  return true;
}
let deleteEpoch = 0;
let retryingPending = false;
let wakeLock = null;
async function acquireWakeLock() {
  try { if (navigator.wakeLock) wakeLock = await navigator.wakeLock.request("screen"); }
  catch (e) { wakeLock = null; }
}
function releaseWakeLock() {
  try { if (wakeLock) wakeLock.release(); } catch (e) {}
  wakeLock = null;
}
function showPendingRetry() {
  setSaveStep(null);
  const msgEl = $("#micMsg"); if (!msgEl) return;
  msgEl.innerHTML = "";
  const span = document.createElement("span");
  span.textContent = t("pendingKept") + " ";
  const btn = document.createElement("button");
  btn.type = "button"; btn.className = "chip-btn retry-btn";
  btn.textContent = t("retryPending");
  btn.addEventListener("click", () => retryPendingAudio());
  msgEl.append(span, btn);
}
async function retryPendingAudio() {
  if (retryingPending) return;
  retryingPending = true;
  const epoch = deleteEpoch;
  try {
    if (!(await completePendingLocalWipe())) return;
    if (deleteEpoch !== epoch) return;
    let pending = [];
    try { pending = await idbAll(); } catch (e) {}
    pending = pending.filter((r) => r && r.kind !== "ask");
    if (!pending.length) { const m = $("#micMsg"); if (m) m.textContent = ""; return; }
    if (pending.some((r) => !Number.isSafeInteger(r.delete_generation))) {
      let generation;
      try { generation = await fetchCurrentDeleteGeneration(); }
      catch (e) { showPendingRetry(); return; }
      if (!window.confirm(t("offlineGenerationConfirm"))) { showPendingRetry(); return; }
      for (const rec of pending) {
        if (!Number.isSafeInteger(rec.delete_generation)) {
          rec.delete_generation = generation;
          await idbPut(rec);
        }
      }
    }
    for (const rec of pending) {
      if (deleteEpoch !== epoch) return;
      try {
        await submitAudioEntry(rec.blob, rec.durationMs, rec, true);
        if (deleteEpoch !== epoch) return;
        await idbDelete(rec.id);
      } catch (e) {
        if (deleteEpoch !== epoch) return;
        if (e.status === 422 || e.status === 409) await idbDelete(rec.id);
        else { showPendingRetry(); return; }
      }
    }
    const m = $("#micMsg"); if (m) m.textContent = "";
  } finally {
    retryingPending = false;
  }
}

/* ---------------- Mic (iOS-safe) ---------------- */
const MAX_REC_SECONDS = 120;
const MIN_REC_MS = 700;
const MIN_BLOB_BYTES = 1024;
function pickRecorderMime() {
  if (!window.MediaRecorder || !MediaRecorder.isTypeSupported) return "";
  const candidates = ["audio/mp4", "audio/webm;codecs=opus", "audio/webm",
    "audio/ogg;codecs=opus", ""];
  for (const m of candidates) { if (!m || MediaRecorder.isTypeSupported(m)) return m; }
  return "";
}
function audioFilename(mimeType) {
  const m = String(mimeType || "").toLowerCase();
  if (m.includes("mp4") || m.includes("m4a") || m.includes("aac")) return "entry.m4a";
  if (m.includes("ogg")) return "entry.ogg";
  if (m.includes("wav")) return "entry.wav";
  if (m.includes("mpeg") || m.includes("mp3")) return "entry.mp3";
  return "entry.webm";
}
function startRecording(onTick, showWave) {
  return navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: true, noiseSuppression: true },
  }).then((stream) => {
    state.micPermission = "granted";
    const mimeType = pickRecorderMime();
    let rec;
    try { rec = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream); }
    catch (e) { rec = new MediaRecorder(stream); }
    state.micMime = rec.mimeType || mimeType || "(browser default)";
    updateMicDiag();
    let audioCtx = null, rafId = 0;
    if (showWave) {
      try {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (AC) {
          audioCtx = new AC();
          if (audioCtx.resume) audioCtx.resume().catch(() => {});
          const analyser = audioCtx.createAnalyser();
          analyser.fftSize = 128;
          audioCtx.createMediaStreamSource(stream).connect(analyser);
          const data = new Uint8Array(analyser.frequencyBinCount);
          const bars = $$("#waveform span");
          const draw = () => {
            analyser.getByteFrequencyData(data);
            bars.forEach((bar, i) => {
              const v = data[Math.floor(i * data.length / Math.max(bars.length, 1))] / 255;
              bar.style.transform = "scaleY(" + (0.25 + v * 1.5).toFixed(2) + ")";
              bar.style.opacity = String(0.45 + v * 0.55);
            });
            rafId = requestAnimationFrame(draw);
          };
          draw();
        }
      } catch (e) { audioCtx = null; }
    }
    const chunks = [];
    const startedAt = Date.now();
    let interrupted = false;
    const done = new Promise((resolve, reject) => {
      rec.ondataavailable = (ev) => { if (ev.data && ev.data.size) chunks.push(ev.data); };
      rec.onerror = (ev) => {
        if (chunks.length) { interrupted = true; finish(); }
        else reject(new Error(
          "MediaRecorder: " + ((ev.error && ev.error.name) || "error")));
      };
      const finish = () => {
        if (rafId) cancelAnimationFrame(rafId);
        if (audioCtx) audioCtx.close().catch(() => {});
        $$("#waveform span").forEach((b) => { b.style.transform = ""; b.style.opacity = ""; });
        document.removeEventListener("visibilitychange", onVis);
        releaseWakeLock();
        stream.getTracks().forEach((tr) => tr.stop());
        const type = rec.mimeType || mimeType || "audio/mp4";
        resolve({ blob: new Blob(chunks, { type }), mimeType: type,
          durationMs: Date.now() - startedAt, interrupted });
      };
      rec.onstop = finish;
      const stopPartial = () => {
        interrupted = true;
        toast(t("interrupted"));
        try { if (rec.requestData) rec.requestData(); } catch (e) {}
        setTimeout(() => { if (rec.state === "recording") rec.stop(); }, 80);
      };
      const onVis = () => { if (document.hidden && rec.state === "recording") stopPartial(); };
      document.addEventListener("visibilitychange", onVis);
      stream.getTracks().forEach((tr) => { tr.onended = () => {
        if (rec.state === "recording") stopPartial(); }; });
    });
    acquireWakeLock();
    rec.start(250);
    const timer = setInterval(() => {
      const sec = Math.floor((Date.now() - startedAt) / 1000);
      if (onTick) onTick(sec);
      if (sec >= MAX_REC_SECONDS && rec.state === "recording") rec.stop();
    }, 250);
    done.finally(() => clearInterval(timer));
    return {
      stop: () => {
        if (rec.state !== "recording") return;
        try { if (rec.requestData) rec.requestData(); } catch (e) {}
        setTimeout(() => { if (rec.state === "recording") rec.stop(); }, 80);
      },
      done,
    };
  });
}
function resetTimerRing() {
  const ring = $("#timerRing");
  if (!ring) return;
  const CIRC = 2 * Math.PI * 54;
  ring.style.strokeDasharray = String(CIRC);
  ring.style.strokeDashoffset = String(CIRC);
}
function setMicUI(btn, labelEl, recording, labelText) {
  if (!btn) return;
  btn.classList.toggle("recording", recording);
  btn.setAttribute("aria-pressed", String(recording));
  if (labelEl) labelEl.textContent = labelText;
  const wave = $("#waveform");
  if (wave && btn.id === "micBtn") {
    wave.classList.toggle("recording", recording);
    wave.classList.toggle("animate", recording);
  }
  if (btn.id === "micBtn") {
    const tabMic = $("#tabMicBtn");
    if (tabMic) {
      tabMic.classList.toggle("recording", recording);
      tabMic.setAttribute("aria-pressed", String(recording));
    }
    if (!recording) resetTimerRing();
  }
}
function updateMicDiag() {
  const el = $("#micDiagBody"); if (!el) return;
  const rows = [
    [t("diagBackend"), state.backendDown ? t("diagDown") : t("diagOk")],
    [t("diagPermission"), state.micPermission],
    [t("diagMime"), state.micMime || t("diagNotYet")],
    [t("diagBlob"), state.lastBlobBytes
      ? state.lastBlobBytes + " B · " + (state.lastRecMs / 1000).toFixed(1) + "s"
      : t("diagNotYet")],
    [t("diagStatus"), state.lastHttpStatus ? "HTTP " + state.lastHttpStatus : t("diagNotYet")],
    [t("diagError"), state.micError || t("diagNone")],
  ];
  el.innerHTML = rows.map((r) =>
    "<div><dt>" + esc(r[0]) + "</dt><dd>" + esc(r[1]) + "</dd></div>").join("");
  const title = $("#micDiagTitle");
  if (title) title.textContent = t("diagTitle");
}
async function toggleRecording(kind) {
  const isEntry = kind === "entry";
  const btn = isEntry ? $("#micBtn") : $("#askMicBtn");
  const label = isEntry ? $("#micLabel") : $("#askMicLabel");
  const idleLabel = isEntry ? t("micTap") : t("askMic");
  const msgEl = $("#micMsg");
  if (state.recording) { state.recording.stop(); return; }
  if (state.micBusy) return;
  if (!privacyAccepted()) { ensurePrivacy(() => toggleRecording(kind)); return; }
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia ||
      !window.MediaRecorder) {
    state.micError = "MediaRecorder/getUserMedia unavailable";
    updateMicDiag(); toast(t("noMic"));
    if (isEntry) $("#typedInput").focus();
    return;
  }
  state.micBusy = true; btn.disabled = true;
  try {
    if (isEntry) { setSaveStep("listening"); resetTimerRing(); }
    const ring = isEntry ? $("#timerRing") : null;
    const CIRC = 2 * Math.PI * 54;
    const session = await startRecording((sec) => {
      label.textContent = t("micStop") + " · " +
        Math.floor(sec / 60) + ":" + String(sec % 60).padStart(2, "0");
      if (ring) ring.style.strokeDashoffset = String(CIRC * (1 - Math.min(sec / MAX_REC_SECONDS, 1)));
    }, isEntry);
    btn.disabled = false;
    state.recording = session;
    setMicUI(btn, label, true, t("micStop") + " · 0:00");
    if (msgEl && isEntry) msgEl.textContent = "";
    const { blob, durationMs } = await session.done;
    state.recording = null;
    state.lastBlobBytes = blob.size; state.lastRecMs = durationMs || 0;
    updateMicDiag();
    if (blob.size < MIN_BLOB_BYTES || (durationMs || 0) < MIN_REC_MS) {
      setMicUI(btn, label, false, idleLabel);
      state.micError = "empty recording (" + blob.size + " B, " + (durationMs || 0) + " ms)";
      updateMicDiag();
      if (isEntry) setSaveStep(null);
      toast(t("noAudio"));
      if (msgEl && isEntry) msgEl.textContent = t("noAudio");
      return;
    }
    if (!isEntry) {
      setMicUI(btn, label, false, idleLabel);
      await submitAsk(blob, durationMs);
      state.micError = ""; updateMicDiag();
      return;
    }
    setMicUI(btn, label, true, t("micProcessing")); btn.disabled = true;
    setSaveStep("understanding");
    const pending = { id: uuid(), kind: "entry", blob, durationMs,
      delete_generation: Number.isSafeInteger(state.deleteGeneration) ? state.deleteGeneration : null,
      written_at: new Date().toISOString(), diary_date: diaryDate() };
    const epoch = deleteEpoch;
    let stored = false;
    try { await idbPut(pending); stored = true; } catch (e) { /* submit only if a generation is already known */ }
    if (deleteEpoch !== epoch) { if (stored) await idbDelete(pending.id).catch(() => {}); return; }
    if (!Number.isSafeInteger(pending.delete_generation)) {
      try {
        const generation = await fetchCurrentDeleteGeneration();
        if (!window.confirm(t("offlineGenerationConfirm"))) {
          if (stored) { showPendingRetry(); toast(t("pendingKept")); return; }
          throw new Error("Please retry this recording after confirming its diary generation.");
        }
        pending.delete_generation = generation;
        if (stored) await idbPut(pending);
      } catch (e) {
        if (stored) { showPendingRetry(); toast(t("pendingKept")); return; }
        throw new Error("Could not save this recording offline. Please retry when connected.");
      }
    }
    if (!stored && !Number.isSafeInteger(pending.delete_generation))
      throw new Error("Could not save this recording offline. Please retry when connected.");
    try {
      await submitAudioEntry(blob, durationMs, pending, false);
      setSaveStep("saved");
      setMicUI(btn, label, false, idleLabel);
      await idbDelete(pending.id).catch(() => {});
    } catch (e) {
      if (e.status === 422 || e.status === 409 || deleteEpoch !== epoch) {
        await idbDelete(pending.id).catch(() => {});
        if (e.status === 409 || deleteEpoch !== epoch) return;
      } else {
        showPendingRetry();
      }
      throw e;
    }
    state.micError = ""; updateMicDiag();
  } catch (e) {
    state.recording = null;
    if (isEntry) setSaveStep(null);
    setMicUI(btn, label, false, idleLabel);
    state.micError = (e.name ? e.name + ": " : "") + e.message;
    if (/NotAllowed|Permission|denied/i.test(state.micError)) state.micPermission = "denied";
    updateMicDiag();
    const msg = e.status === 429 ? t("rateLimited")
      : (/NotAllowed|Permission|denied/i.test(state.micError)
        ? t("micDenied") : t("audioFailed")) + " [" + state.micError + "]";
    toast(msg);
    if (msgEl && isEntry && !msgEl.querySelector(".retry-btn")) msgEl.textContent = msg;
  } finally {
    state.micBusy = false; btn.disabled = false;
    if (!state.recording) setMicUI(btn, label, false, idleLabel);
  }
}
async function submitAudioEntry(blob, durationMs, pending, isRetry) {
  const form = new FormData();
  form.append("audio", blob, audioFilename(blob.type));
  form.append("duration_ms", String(durationMs || 0));
  form.append("tz_date", diaryDate());
  if (pending) {
    form.append("client_id", pending.id);
    form.append("delete_generation", String(pending.delete_generation));
    form.append("written_at", pending.written_at || "");
    if (isRetry && pending.diary_date) {
      form.append("explicit_date", pending.diary_date);
      form.append("tz_date_explicit", "1");
    }
  }
  const data = await apiJSON("/api/entries/audio", { method: "POST", body: form }, 90000);
  state.backendDown = false; refreshBanner();
  toast(t("entrySaved"));
  await loadEntries(); renderAll();
  if (data.entry && data.entry.id) openEntry(data.entry.id);
}
async function fetchCurrentDeleteGeneration() {
  try {
    const data = await apiJSON("/api/entries/generation", {}, 12000);
    if (!Number.isSafeInteger(data.generation) || data.generation < 0)
      throw new Error("Diary generation unavailable.");
    state.deleteGeneration = data.generation;
    state.backendDown = false;
    refreshBanner();
    return data.generation;
  } catch (e) {
    state.backendDown = true;
    refreshBanner();
    throw e;
  }
}
function saveLocalEntry(transcript, extra) {
  const clientId = uuid();
  const entry = {
    id: "local-" + clientId, client_id: clientId, date: diaryDate(),
    created_at: new Date().toISOString(), written_at: new Date().toISOString(),
    sync_state: "queued", transcript, delete_generation: state.deleteGeneration,
    language: (extra && extra.language) || detectScriptLang(transcript),
    title: transcript.slice(0, 60), summary: "", mood_label: "mixed", mood_score: 0,
    people: [], themes: [], win: "", intention: "", duration_ms: 0,
    is_sample: false, is_local: true,
    source: (extra && extra.source) || "text",
    clean_copy: (extra && extra.clean_copy) || "",
    clean_corrections: (extra && extra.clean_corrections) || [],
  };
  saveLocalEntries([entry].concat(localEntries()));
  return entry;
}

let syncingLocals = false;
async function syncLocalEntries(includeFailed = false) {
  if (syncingLocals) return;
  syncingLocals = true;
  const epoch = deleteEpoch;
  try {
    if (!(await completePendingLocalWipe())) return;
    if (deleteEpoch !== epoch || (!includeFailed && state.backendDown)) return;
    let queued = localEntries().filter((e) =>
      e.is_local && (includeFailed || e.sync_state !== "failed"));
    if (!queued.length) return;
    if (queued.some((e) => !Number.isSafeInteger(e.delete_generation))) {
      let generation;
      try { generation = await fetchCurrentDeleteGeneration(); }
      catch (e) { return; }
      if (!window.confirm(t("offlineGenerationConfirm"))) return;
      const unresolved = new Set(queued.filter((e) => !Number.isSafeInteger(e.delete_generation)).map((e) => e.id));
      saveLocalEntries(localEntries().map((e) => unresolved.has(e.id)
        ? Object.assign({}, e, { delete_generation: generation, sync_state: "queued", sync_error: "" })
        : e));
      queued = localEntries().filter((e) =>
        e.is_local && (includeFailed || e.sync_state !== "failed"));
    }
    let anySynced = false, anyFailed = false;
    toast(t("syncing"));
    for (const local of queued) {
      if (deleteEpoch !== epoch) return;
      const clientId = local.client_id || String(local.id).replace(/^local-/, "");
      try {
        await apiJSON("/api/entries/text", jsonPost({
          transcript: local.transcript, client_id: clientId,
          delete_generation: local.delete_generation,
          explicit_date: local.date, written_at: local.written_at || local.created_at,
          language: local.language || undefined,
          source: local.source || "text",
          clean_copy: local.clean_copy || "",
          clean_corrections: local.clean_corrections || [],
        }), 30000);
        if (deleteEpoch !== epoch) return;
        saveLocalEntries(localEntries().filter((x) => x.id !== local.id));
        anySynced = true;
      } catch (e) {
        if (deleteEpoch !== epoch) return;
        if (e.status === 409) {
          saveLocalEntries(localEntries().filter((x) => x.id !== local.id));
          continue;
        }
        if (e.status >= 400 && e.status < 500 && e.status !== 429) {
          saveLocalEntries(localEntries().map((x) => x.id === local.id
            ? Object.assign({}, x, { sync_state: "failed", sync_error: e.message || ("HTTP " + e.status) })
            : x));
          anyFailed = true;
          continue; /* preserve rejected entry with error so newer entries still sync */
        }
        return; /* network / 5xx / 429: stop and retry later */
      }
    }
    if (anySynced || anyFailed) {
      if (anyFailed) toast(t("syncFailedToast"));
      else if (anySynced) toast(t("synced"));
      await loadEntries(); renderAll();
    }
  } finally { syncingLocals = false; }
}

/* ---------------- Dictate clean copy + Document AI photo ---------------- */
function correctionsHTML(corrections) {
  return (corrections || []).map((c) =>
    "<li>" + esc(c.heard || "") + " → " + esc(c.wrote || "") + "</li>").join("");
}
async function toggleDictate() {
  const btn = $("#dictateBtn"), msg = $("#dictateMsg");
  if (state.recording) { state.recording.stop(); return; }
  if (state.micBusy) return;
  if (!privacyAccepted()) { ensurePrivacy(() => toggleDictate()); return; }
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia ||
      !window.MediaRecorder) {
    toast(t("noMic")); $("#typedInput").focus(); return;
  }
  state.micBusy = true; btn.disabled = true;
  let autoStop = null;
  try {
    const session = await startRecording((sec) => {
      btn.textContent = t("dictateStop") + " · 0:" +
        String(Math.min(sec, 30)).padStart(2, "0") + " / 0:30";
    }, false);
    btn.disabled = false;
    state.recording = session;
    btn.setAttribute("aria-pressed", "true");
    btn.textContent = t("dictateStop") + " · 0:00 / 0:30";
    autoStop = setTimeout(() => session.stop(), 30000);
    const { blob, durationMs } = await session.done;
    clearTimeout(autoStop);
    state.recording = null;
    btn.setAttribute("aria-pressed", "false");
    if (blob.size < MIN_BLOB_BYTES || (durationMs || 0) < MIN_REC_MS) {
      msg.textContent = t("noAudio"); return;
    }
    btn.disabled = true; btn.textContent = t("dictateProcessing");
    const form = new FormData();
    form.append("audio", blob, audioFilename(blob.type));
    form.append("duration_ms", String(durationMs || 0));
    const data = await apiJSON("/api/dictate/text",
      { method: "POST", body: form }, 90000);
    state.backendDown = false; refreshBanner();
    // Verbatim words go in the entry box (that is what gets saved);
    // the clean copy is editable beside them and never replaces them.
    const verbatimAvailable = Boolean(data.transcript);
    // Without a verbatim transcript the edited text is only a draft to
    // check, never presented as exact words with a clean copy beside it.
    $("#typedInput").value = verbatimAvailable
      ? data.transcript : (data.text || "");
    $("#typedInput").dispatchEvent(new Event("input"));
    $("#cleanCopyInput").value = verbatimAvailable ? (data.text || "") : "";
    $("#dictatePanel").hidden = false;
    $("#dictateNote").textContent = !verbatimAvailable
      ? (data.degraded || t("dictateDegraded"))
      : (data.degraded ? t("dictateDegraded") : t("dictateNote"));
    if (data.language_code === "hi-IN" || data.language_code === "mr-IN") {
      const sel = $("#devanagariLangSelect");
      if (sel) sel.value = data.language_code;
      syncDevanagariRow();
    }
    const corr = data.corrections || [];
    $("#dictateCorrections").innerHTML = corr.length
      ? "<li><strong>" + esc(t("dictateCorrections")) + "</strong></li>" +
        correctionsHTML(corr)
      : "";
    state.dictate = { corrections: corr, degraded: data.degraded || null };
    msg.textContent = "";
    $("#typedDetails").open = true;
    $("#typedSendBtn").focus();
  } catch (e) {
    state.recording = null;
    btn.setAttribute("aria-pressed", "false");
    msg.textContent = (e.status === 429 ? t("rateLimited")
      : t("genericError")) + " [" + e.message + "]";
  } finally {
    if (autoStop) clearTimeout(autoStop);
    state.micBusy = false; btn.disabled = false;
    btn.textContent = t("dictateBtn");
  }
}
function clearDictate() {
  state.dictate = null;
  const panel = $("#dictatePanel");
  if (panel) panel.hidden = true;
  const clean = $("#cleanCopyInput");
  if (clean) clean.value = "";
  const corr = $("#dictateCorrections");
  if (corr) corr.innerHTML = "";
}
async function handlePhotoFile(file) {
  const msg = $("#photoMsg");
  if (!file) return;
  if (!privacyAccepted()) {
    ensurePrivacy(() => handlePhotoFile(file)); return;
  }
  if (file.size > 8 * 1024 * 1024) { msg.textContent = t("photoTooBig"); return; }
  if (file.type && !["image/jpeg", "image/png"].includes(file.type)) {
    msg.textContent = t("photoType"); return;
  }
  msg.textContent = t("photoReading");
  try {
    if (!Number.isSafeInteger(state.deleteGeneration)) {
      await loadEntries();
      if (!Number.isSafeInteger(state.deleteGeneration))
        throw new Error("Diary generation unavailable. Please retry.");
    }
    const clientId = uuid();
    const form = new FormData();
    form.append("photo", file, file.name || "page.jpg");
    form.append("language", $("#photoLangSelect").value || "gu-IN");
    form.append("client_id", clientId);
    form.append("delete_generation", String(state.deleteGeneration));
    const data = await apiJSON("/api/entries/photo",
      { method: "POST", body: form }, 150000);
    state.backendDown = false; refreshBanner();
    if (data.entry) {  // deduped retry
      await loadEntries(); renderAll(); openEntry(data.entry.id); return;
    }
    state.photoPreview = {
      token: data.preview_token,
      deleteGeneration: data.delete_generation,
      language: (data.preview || {}).language || "gu-IN",
      clientId: clientId,
    };
    $("#photoPreviewText").value = (data.preview || {}).transcript || "";
    $("#photoPreviewNote").textContent = (data.preview || {}).partial
      ? t("photoPartial") : "";
    $("#photoPreview").hidden = false;
    msg.textContent = "";
    $("#photoPreviewText").focus();
  } catch (e) {
    msg.textContent = (e.status === 429 ? t("rateLimited")
      : t("genericError")) + " [" + e.message + "]";
  }
}
function discardPhotoPreview() {
  state.photoPreview = null;
  const preview = $("#photoPreview"); if (preview) preview.hidden = true;
  const text = $("#photoPreviewText"); if (text) text.value = "";
  const input = $("#photoInput"); if (input) input.value = "";
  const msg = $("#photoMsg"); if (msg) msg.textContent = "";
}
async function confirmPhotoPreview() {
  const preview = state.photoPreview;
  const msg = $("#photoMsg");
  if (!preview) return;
  const transcript = $("#photoPreviewText").value.trim();
  if (!transcript) { toast(t("typedEmpty")); $("#photoPreviewText").focus(); return; }
  const btn = $("#photoConfirmBtn");
  btn.disabled = true; btn.textContent = t("saving");
  try {
    const data = await apiJSON("/api/entries/photo/confirm", jsonPost({
      transcript, preview_token: preview.token,
      delete_generation: preview.deleteGeneration,
      client_id: preview.clientId, language: preview.language,
      written_at: new Date().toISOString(),
    }), 60000);
    discardPhotoPreview();
    toast(t("entrySaved"));
    await loadEntries(); renderAll();
    if (data.entry && data.entry.id) openEntry(data.entry.id);
  } catch (e) {
    msg.textContent = t("genericError") + " [" + e.message + "]";
  } finally {
    btn.disabled = false; btn.textContent = t("photoConfirm");
  }
}

async function submitTypedEntry() {
  const input = $("#typedInput");
  const transcript = input.value.trim();
  if (!transcript) { toast(t("typedEmpty")); input.focus(); return; }
  const entryLanguage = typedEntryLanguage(transcript);
  const cleanCopy = state.dictate ? $("#cleanCopyInput").value.trim() : "";
  const dictateExtra = state.dictate ? {
    source: "dictate", clean_copy: cleanCopy,
    clean_corrections: state.dictate.corrections || [],
  } : null;
  ensurePrivacy(async () => {
    const btn = $("#typedSendBtn");
    const epoch = deleteEpoch;
    btn.disabled = true; btn.textContent = t("saving");
    try {
      if (!Number.isSafeInteger(state.deleteGeneration)) {
        await loadEntries();
        if (!Number.isSafeInteger(state.deleteGeneration)) throw new Error("Diary generation unavailable. Please retry.");
      }
      const data = await apiJSON("/api/entries/text",
        jsonPost({ transcript, language: entryLanguage,
          tz_date: diaryDate(), client_id: uuid(),
          delete_generation: state.deleteGeneration,
          written_at: new Date().toISOString(),
          ...(dictateExtra || {}) }), 60000);
      if (deleteEpoch !== epoch) { input.value = ""; clearDictate(); return; }
      if (data.warning) toast(t("rateLimited"));
      state.backendDown = false; refreshBanner();
      input.value = ""; clearDictate();
      toast(t("entrySaved"));
      await loadEntries(); renderAll();
      if (data.entry && data.entry.id) openEntry(data.entry.id);
    } catch (e) {
      if (e.status === 409 || deleteEpoch !== epoch) {
        input.value = ""; clearDictate(); return;
      }
      saveLocalEntry(transcript, Object.assign({}, dictateExtra || {}, { language: entryLanguage }));
      input.value = ""; clearDictate();
      state.backendDown = true; refreshBanner();
      toast(t("savedOnPhone"));
      await loadEntries(); renderAll();
    } finally {
      btn.disabled = false; btn.textContent = t("saveEntry");
    }
  });
}

/* ---------------- Phase 4: voice, reminder/PWA, PDF ---------------- */
const VOICES = ["priya", "ishita", "ritu", "kavya", "ratan", "shubh"];
function chosenVoice() {
  const v = loadJSON("aaj_voice", "priya");
  return VOICES.includes(v) ? v : "priya";
}
function renderVoiceList() {
  const box = $("#voiceList"); if (!box) return;
  const cur = chosenVoice();
  box.innerHTML = VOICES.map((v) =>
    '<div class="voice-row' + (v === cur ? " voice-row-active" : "") + '">' +
    '<button type="button" class="voice-pick" role="radio" aria-checked="' +
    (v === cur) + '" data-voice-pick="' + v + '">' +
    (v === cur ? "● " : "○ ") + v[0].toUpperCase() + v.slice(1) + "</button>" +
    '<button type="button" class="chip-btn" data-voice-preview="' + v + '">' +
    esc(t("voicePreview")) + "</button></div>").join("");
  $$("[data-voice-pick]", box).forEach((el) => el.addEventListener("click", () => {
    saveJSON("aaj_voice", el.dataset.voicePick);
    state.letter = null;
    resetLetterAudio();
    $("#letterBody").hidden = true; $("#letterEmpty").hidden = false;
    renderVoiceList(); $("#voiceMsg").textContent = t("voiceChosen");
  }));
  $$("[data-voice-preview]", box).forEach((el) => el.addEventListener("click", () =>
    ensurePrivacy(() => previewVoice(el.dataset.voicePreview))));
}
async function previewVoice(voice) {
  const msg = $("#voiceMsg");
  try {
    const sel = $("#letterLangSelect");
    const langCode = sel && sel.value !== "auto" ? sel.value
      : LANG_INFO[lang].api;
    const data = await apiJSON("/api/voice/preview",
      jsonPost({ voice, lang: langCode }), 30000);
    const audio = $("#voicePreviewAudio");
    audio.src = chunkSrc(data.audio_b64);
    await audio.play();
    msg.textContent = "";
  } catch (e) { msg.textContent = t("voiceFailed"); }
}

let deferredInstall = null;
function reminderState() {
  return loadJSON("aaj_reminder", { enabled: false, time: "21:30" });
}
function renderReminder() {
  const st = reminderState();
  const time = $("#reminderTime"), btn = $("#reminderBtn"), msg = $("#reminderMsg");
  if (!time || !btn) return;
  time.value = st.time || "21:30";
  btn.textContent = t(st.enabled ? "reminderDisable" : "reminderEnable");
  if (!("Notification" in window)) msg.textContent = t("reminderUnsupported");
  else if (st.enabled) msg.textContent = t("reminderOn", { time: st.time });
}
async function toggleReminder() {
  const st = reminderState(), msg = $("#reminderMsg");
  if (st.enabled) {
    saveJSON("aaj_reminder", { enabled: false, time: $("#reminderTime").value || st.time });
    renderReminder(); msg.textContent = t("reminderOff"); return;
  }
  if (!("Notification" in window)) { msg.textContent = t("reminderUnsupported"); return; }
  const perm = await Notification.requestPermission();
  if (perm !== "granted") { msg.textContent = t("reminderDenied"); return; }
  saveJSON("aaj_reminder", { enabled: true, time: $("#reminderTime").value || "21:30" });
  renderReminder();
}
function checkReminder() {
  const st = reminderState();
  if (!st.enabled || !("Notification" in window) ||
      Notification.permission !== "granted") return;
  const now = istNow();
  const hhmm = String(now.getHours()).padStart(2, "0") + ":" +
    String(now.getMinutes()).padStart(2, "0");
  if (hhmm < (st.time || "21:30")) return;
  if (loadJSON("aaj_reminder_last", "") === diaryDate()) return;
  const spoke = state.entries.some((e) => !e.is_sample && e.date === diaryDate());
  saveJSON("aaj_reminder_last", diaryDate());
  if (spoke) return;
  const opts = { body: t("reminderNotifBody"), icon: "icon-192.png", tag: "aaj-nightly" };
  if (navigator.serviceWorker && navigator.serviceWorker.ready) {
    navigator.serviceWorker.ready.then((reg) =>
      reg.showNotification(t("reminderNotifTitle"), opts)).catch(() =>
      new Notification(t("reminderNotifTitle"), opts));
  } else new Notification(t("reminderNotifTitle"), opts);
}
function printHTML(title, bodyHTML) {
  const area = $("#printArea");
  area.innerHTML = "<h1>" + esc(title) + "</h1>" + bodyHTML;
  window.print();
}
function printDiary() {
  const own = state.entries.filter((e) => !e.is_sample)
    .slice().sort((a, b) => (a.date + a.created_at).localeCompare(b.date + b.created_at));
  const list = own.length ? own : state.entries;
  printHTML(t("printDiaryTitle"), list.map((e) =>
    '<article class="print-entry"><h2>' + esc(fmtDate(e.date,
      { weekday: "long", day: "numeric", month: "long", year: "numeric" })) +
    " — " + esc(e.title || "") + "</h2><p>" + esc(e.transcript || "") +
    "</p></article>").join(""));
}
function printLetter() {
  if (!state.letterText) return;
  printHTML(t("printLetterTitle"),
    '<article class="print-entry"><p>' +
    esc(state.letterText).replace(/\n/g, "<br>") + "</p></article>");
}
function initPhase4() {
  renderVoiceList(); renderReminder();
  const savedLang = loadJSON("aaj_letter_lang", "auto");
  const sel = $("#letterLangSelect");
  if (sel && ["auto"].concat(ALL_LANG_CODES.map((c) => LANG_INFO[c].api)).includes(savedLang)) sel.value = savedLang;
  if (sel) sel.addEventListener("change", () => {
    saveJSON("aaj_letter_lang", sel.value);
    openSavedLetter();

  });
  const rb = $("#reminderBtn"); if (rb) rb.addEventListener("click", toggleReminder);
  const rt = $("#reminderTime");
  if (rt) rt.addEventListener("change", () => {
    const st = reminderState(); st.time = rt.value; saveJSON("aaj_reminder", st); renderReminder();
  });
  const pdf = $("#exportPdfBtn"); if (pdf) pdf.addEventListener("click", printDiary);
  const lpdf = $("#letterPdfBtn"); if (lpdf) lpdf.addEventListener("click", printLetter);
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault(); deferredInstall = e;
    const b = $("#installBtn"); if (b) b.hidden = false;
  });
  const ib = $("#installBtn");
  if (ib) ib.addEventListener("click", async () => {
    if (!deferredInstall) return;
    deferredInstall.prompt();
    await deferredInstall.userChoice.catch(() => null);
    deferredInstall = null; ib.hidden = true;
  });
  setInterval(checkReminder, 30000);
  if ("serviceWorker" in navigator) {
    let swReloaded = false;
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      if (swReloaded || state.recording) return;
      swReloaded = true; window.location.reload();
    });
    navigator.serviceWorker.register("sw.js").then((reg) => {
      reg.update().catch(() => {});
      document.addEventListener("visibilitychange", () => {
        if (!document.hidden) reg.update().catch(() => {});
      });
    }).catch(() => {});
  }
}

/* ---------------- Export / clear / delete-all ---------------- */
async function exportDiary(format, ev) {
  if (ev) ev.preventDefault();
  const msg = $("#exportMsg");
  try {
    const res = await api("/api/export?format=" + format, {}, 30000);
    const blob = await res.blob();
    downloadBlob(blob, "aaj-diary." + (format === "md" ? "md" : "json"));
    msg.textContent = t("exportDone");
  } catch (e) {
    const own = state.entries.filter((x) => !x.is_sample);
    const text = format === "md"
      ? "# Aaj — my diary\n\n" + own.map((x) =>
          "## " + x.date + " — " + (x.title || "") + "\n\n" + (x.transcript || "") + "\n").join("\n")
      : JSON.stringify({ entries: own }, null, 2);
    downloadBlob(new Blob([text], { type: "text/plain;charset=utf-8" }),
      "aaj-diary." + (format === "md" ? "md" : "json"));
    msg.textContent = t("exportDone") + " (" + t("localTag") + ")";
  }
}
function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
async function clearSamples(ev) {
  const btn = ev && ev.currentTarget;
  if (btn && !btn.classList.contains("armed")) {
    btn.classList.add("armed"); btn.textContent = t("clearSampleArm");
    setTimeout(() => { if (btn.isConnected) { btn.classList.remove("armed"); btn.textContent = t("clearSample"); } }, 4000);
    return;
  }
  letterViewTicket++;
  saveJSON("aaj_sample_cleared", true);
  try { await apiJSON("/api/sample/clear", jsonPost({}), 10000); } catch (e) {}
  state.letter = null; state.letterText = ""; resetLetterAudio();
  $("#letterBody").hidden = true; $("#letterEmpty").hidden = false;
  toast(t("sampleCleared"));
  await loadEntries(); renderAll();
}
async function deleteAll(btn) {
  if (!btn.classList.contains("armed")) {
    btn.classList.add("armed"); btn.textContent = t("deleteAllArm");
    setTimeout(() => {
      if (btn.isConnected) { btn.classList.remove("armed"); btn.textContent = t("deleteAll"); }
    }, 5000);
    return;
  }
  btn.disabled = true;
  deleteEpoch++;
  try {
    await api("/api/entries", { method: "DELETE" }, 20000);
    setPendingLocalWipe(true);
    saveLocalEntries([]);
    if (window.indexedDB) await idbClear();
    setPendingLocalWipe(false);
    state.backendDown = false; refreshBanner();
    const micMsg = $("#micMsg"); if (micMsg) micMsg.textContent = "";
    closeEntry();
    discardPhotoPreview();
    state.searchQ = ""; state.searchResults = null;
    state.letter = null; state.letterText = ""; resetLetterAudio();
    $("#letterBody").hidden = true; $("#letterEmpty").hidden = false;
    toast(t("deleteAllDone"));
  } catch (e) {
    toast(t("deleteAllFailed") + " [" + e.message + "]");
    if (pendingLocalWipe()) loadEntries().then(renderAll).catch(() => {});
    return;
  } finally {
    btn.disabled = false; btn.classList.remove("armed"); btn.textContent = t("deleteAll");
  }
  await loadEntries();
  renderAll();
}

/* ---------------- Routing / language ---------------- */
const SCREENS = ["today", "calendar", "insights", "letter", "person", "settings"];
function currentScreenName() {
  const parts = (location.hash || "#/today").replace("#/", "").split("/");
  if (parts[0] === "person") {
    try { state.personName = decodeURIComponent(parts.slice(1).join("/")) || state.personName; }
    catch (e) { /* keep previous */ }
    return "person";
  }
  return SCREENS.includes(parts[0]) ? parts[0] : "today";
}
function setActiveRoute(name) {
  if (["today", "calendar", "insights", "letter"].includes(name)) {
    state.lastListScreen = name;
  }
  state.screen = name;
  SCREENS.forEach((s) => {
    const el = $("#screen-" + s);
    if (!el) return;
    const show = s === name;
    if (show && el.hidden) { el.classList.remove("screen-enter"); void el.offsetWidth; el.classList.add("screen-enter"); }
    el.hidden = !show;
  });
  $$("[data-route]").forEach((el) => {
    const on = el.dataset.route === name;
    el.classList.toggle("active", on);
    if (on) el.setAttribute("aria-current", "page");
    else el.removeAttribute("aria-current");
  });
  if (name === "letter") openSavedLetter();
  if (name === "insights") renderInsights();
  if (name === "calendar") renderCalendar();
  if (name === "today") renderToday();
  if (name === "person") renderPerson();
}
function applyLanguage(next, opts) {
  if (UI_LANGS.includes(next)) lang = next;
  saveJSON("aaj_lang", lang); saveJSON("bol_lang", lang);
  document.documentElement.lang = LANG_INFO[lang].locale.slice(0, 2);
  document.documentElement.dataset.lang = lang;
  document.body.dataset.lang = lang;
  UI_LANGS.forEach((c) =>
    document.body.classList.toggle("lang-" + c, lang === c));
  document.title = t("docTitle");
  const meta = document.querySelector('meta[name="description"]');
  if (meta) meta.setAttribute("content", t("docDesc"));
  $$("[data-i18n]").forEach((el) => { el.textContent = t(el.dataset.i18n); });
  $$("[data-i18n-html]").forEach((el) => { el.innerHTML = t(el.dataset.i18nHtml); });
  $$("[data-i18n-aria]").forEach((el) =>
    el.setAttribute("aria-label", t(el.dataset.i18nAria)));
  $$("[data-i18n-placeholder]").forEach((el) =>
    el.setAttribute("placeholder", t(el.dataset.i18nPlaceholder)));
  const langSel = $("#langSelect");
  if (langSel) langSel.value = lang;
  $("#micLabel").textContent = state.recording ? $("#micLabel").textContent : t("micTap");
  $("#askMicLabel").textContent = t("askMic");
  updateMicDiag(); refreshBanner(); applyTheme(themePref());
  document.documentElement.classList.remove("i18n-pending");
  if (opts && opts.noRerender) return;
  renderAll();
  const sharePanel = $("#sharePanel");
  if (sharePanel && !sharePanel.hidden) drawShareCard();
  if (state.screen === "person") renderPerson();
  if (state.detailId) openEntry(state.detailId);
}
function renderAll() {
  if (typeof renderVoiceList === "function") { renderVoiceList(); renderReminder(); }
  renderToday();
  renderCalendar();
  renderAskExamples();
  if (state.screen === "insights") renderInsights();
}

/* ---------------- Init ---------------- */
function buildWaveform() {
  const wave = $("#waveform");
  if (!wave) return;
  let html = "";
  for (let i = 0; i < 28; i++) html += "<span></span>";
  wave.innerHTML = html;
}
function init() {
  buildWaveform();
  initSpotlight();
  initMagnetMic();
  applyTheme(themePref());
  const themeBtn = $("#themeBtn");
  if (themeBtn) themeBtn.addEventListener("click", () => {
    const order = ["auto", "light", "dark"];
    const next = order[(order.indexOf(themePref()) + 1) % order.length];
    saveJSON("aaj_theme", next); applyTheme(next);
  });
  try {
    window.matchMedia("(prefers-color-scheme: dark)")
      .addEventListener("change", () => { if (themePref() === "auto") applyTheme("auto"); });
  } catch (e) {}
  const emptyMic = $("#emptyMicBtn");
  if (emptyMic) emptyMic.addEventListener("click", () => {
    window.scrollTo({ top: 0, behavior: "smooth" }); toggleRecording("entry");
  });
  const daySeed = Math.floor(new Date(diaryDate() + "T12:00:00") / 864e5);
  state.promptIdx = Math.abs(daySeed) % PROMPTS.length;
  applyLanguage(lang, { noRerender: true });
  setActiveRoute(currentScreenName());
  renderAll();
  completePendingLocalWipe().then((ok) => {
    if (ok) {
      idbAll().then((pending) => {
        if (!pendingLocalWipe() && pending.some((r) => r && r.kind !== "ask")) showPendingRetry();
      }).catch(() => {});
    }
    loadAll(false).then(() => { syncLocalEntries(); });
  });
  window.addEventListener("online", () => {
    completePendingLocalWipe().then(() => {
      loadAll(false).then(syncLocalEntries);
      retryPendingAudio();
    });
  });
  const recInput = $("#recoveryCode");
  if (recInput) recInput.value = deviceId;
  const copyBtn = $("#recoveryCopyBtn");
  if (copyBtn) copyBtn.addEventListener("click", async () => {
    try { await navigator.clipboard.writeText(deviceId); }
    catch (e) { recInput.select(); document.execCommand("copy"); }
    $("#recoveryMsg").textContent = t("recoveryCopied");
  });
  const importBtn = $("#recoveryImportBtn");
  if (importBtn) importBtn.addEventListener("click", () => {
    const code = $("#recoveryImport").value.trim();
    if (!/^[A-Za-z0-9._:-]{32,128}$/.test(code) || code === "sample" || code === "__caps__") {
      $("#recoveryMsg").textContent = t("recoveryBad"); return;
    }
    if (code !== deviceId) {
      // Never carry the previous diary's offline queue into the imported
      // diary: wipe local entries + pending audio before switching.
      setPendingLocalWipe(true);
      saveLocalEntries([]);
    }
    saveJSON("aaj_device_id", code); saveJSON("bol_device_id", code);
    location.reload();
  });
  const settingsBack = $("#settingsBackBtn");
  if (settingsBack) settingsBack.addEventListener("click", () => {
    location.hash = "#/" + (state.lastListScreen || "today");
  });
  if (window.visualViewport) {
    window.visualViewport.addEventListener("resize", () => {
      const el = document.activeElement;
      if (el && (el.tagName === "TEXTAREA" || el.tagName === "INPUT"))
        setTimeout(() => el.scrollIntoView({ block: "center", behavior: "smooth" }), 60);
    });
  }
  if (!privacyAccepted()) {
    setTimeout(() => { if (!privacyAccepted()) ensurePrivacy(); }, 600);
  }
  const langSel = $("#langSelect");
  if (langSel) langSel.addEventListener("change", () =>
    applyLanguage(langSel.value));
  window.addEventListener("hashchange", () => {
    setActiveRoute(currentScreenName());
    window.scrollTo({ top: 0, behavior: "smooth" });
  });
  $("#promptNextBtn").addEventListener("click", () => {
    state.promptIdx = (state.promptIdx + 1) % PROMPTS.length;
    const pt = $("#promptText");
    pt.classList.remove("prompt-in"); void pt.offsetWidth;
    pt.textContent = promptText(PROMPTS[state.promptIdx]);
    pt.classList.add("prompt-in");
  });
  $("#micBtn").addEventListener("click", () => {
    spawnClickSparks($("#micBtn").querySelector(".mic-icon"));
    toggleRecording("entry");
  });
  $("#askMicBtn").addEventListener("click", () => {
    spawnClickSparks($("#askMicBtn").querySelector(".mic-icon"));
    toggleRecording("ask");
  });
  $("#tabMicBtn").addEventListener("click", () => {
    spawnClickSparks($("#tabMicBtn"));
    if (state.recording) { toggleRecording("entry"); return; }
    if (currentScreenName() !== "today") location.hash = "#/today";
    setTimeout(() => toggleRecording("entry"), 60);
  });
  $("#typedForm").addEventListener("submit", (ev) => {
    ev.preventDefault(); submitTypedEntry();
  });
  const dictateBtn = $("#dictateBtn");
  if (dictateBtn) dictateBtn.addEventListener("click", toggleDictate);
  const photoInput = $("#photoInput");
  if (photoInput) photoInput.addEventListener("change", () => {
    const file = photoInput.files && photoInput.files[0];
    handlePhotoFile(file);
  });
  const photoConfirmBtn = $("#photoConfirmBtn");
  if (photoConfirmBtn) photoConfirmBtn.addEventListener("click", confirmPhotoPreview);
  const photoDiscardBtn = $("#photoDiscardBtn");
  if (photoDiscardBtn) photoDiscardBtn.addEventListener("click", discardPhotoPreview);
  $("#clearSampleBtn").addEventListener("click", clearSamples);
  let searchTimer = null;
  const runSearch = (submitted) => {
    const q = $("#searchInput").value.trim();
    const semantic = Boolean(document.querySelector("#semanticSearchToggle")?.checked);
    state.calSelected = null;
    if (!q) {
      state.searchQ = "";
      state.searchResults = null;
      $("#searchClearBtn").hidden = true;
      renderCalendar();
      return;
    }
    if (semantic) {
      if (!submitted) {
        $("#searchClearBtn").hidden = false;
        return;
      }
      if (!privacyAccepted()) {
        ensurePrivacy(() => runSearch(true));
        return;
      }
    }
    state.searchQ = q;
    $("#searchClearBtn").hidden = false;
    loadSearchResults(semantic).then(renderCalendar);
  };
  $("#searchForm").addEventListener("submit", (ev) => {
    ev.preventDefault(); clearTimeout(searchTimer); runSearch(true);
  });
  $("#searchInput").addEventListener("input", () => {
    clearTimeout(searchTimer);
    if (!$("#searchInput").value.trim()) { runSearch(false); return; }
    if (document.querySelector("#semanticSearchToggle")?.checked) {
      $("#searchClearBtn").hidden = false;
      return;
    }
    searchTimer = setTimeout(() => runSearch(false), 450);
  });
  $("#searchClearBtn").addEventListener("click", () => {
    clearTimeout(searchTimer);
    $("#searchInput").value = ""; runSearch(false);
  });
  $("#calPrevBtn").addEventListener("click", () => {
    state.calCursor.m--; if (state.calCursor.m < 0) { state.calCursor.m = 11; state.calCursor.y--; }
    renderCalendar();
  });
  $("#calNextBtn").addEventListener("click", () => {
    state.calCursor.m++; if (state.calCursor.m > 11) { state.calCursor.m = 0; state.calCursor.y++; }
    renderCalendar();
  });
  const calTodayBtn = $("#calTodayBtn");
  if (calTodayBtn) calTodayBtn.addEventListener("click", () => {
    const todayIso = diaryDate();
    const d = new Date(todayIso + "T12:00:00");
    state.calCursor = { y: d.getFullYear(), m: d.getMonth() };
    state.calSelected = null;
    state.searchQ = ""; state.searchResults = null; $("#searchInput").value = ""; $("#searchClearBtn").hidden = true;
    renderCalendar();
  });
  $("#calAllBtn").addEventListener("click", () => {
    state.calSelected = null; state.searchQ = ""; state.searchResults = null;
    $("#searchInput").value = ""; $("#searchClearBtn").hidden = true;
    renderCalendar();
  });
  $("#letterGenBtn").addEventListener("click", () =>
    ensurePrivacy(() => generateLetter(false)));
  $("#letterRegenBtn").addEventListener("click", () =>
    ensurePrivacy(() => generateLetter(true)));
  $("#letterMakeNowBtn").addEventListener("click", () =>
    ensurePrivacy(() => generateLetter(true)));
  $("#letterPlayBtn").addEventListener("click", () => {
    const audio = $("#letterAudio"), btn = $("#letterPlayBtn");
    if (audio.paused) {
      audio.play().catch((e) => { $("#letterMsg").textContent = t("letterNoAudio") + " [" + e.message + "]"; });
      btn.textContent = t("letterPause");
    } else { audio.pause(); btn.textContent = t("letterPlay"); }
  });
  $("#letterAudio").addEventListener("timeupdate", updateLetterPlayerUI);
  $("#letterAudio").addEventListener("loadedmetadata", () => {
    const audio = $("#letterAudio");
    if (!letterChunkDurations[letterChunkIdx] && isFinite(audio.duration)) {
      letterChunkDurations[letterChunkIdx] = audio.duration;
    }
    updateLetterPlayerUI();
  });
  const letterSeek = $("#letterSeek");
  if (letterSeek) letterSeek.addEventListener("input", () => {
    const audio = $("#letterAudio");
    const total = letterChunkDurations.reduce((a, b) => a + (b || 0), 0) ||
      (isFinite(audio.duration) ? audio.duration : 0);
    if (!total) return;
    let target = (Number(letterSeek.value) / 100) * total;
    let idx = 0;
    while (idx < letterChunks.length - 1 && target > (letterChunkDurations[idx] || 0)) {
      target -= (letterChunkDurations[idx] || 0);
      idx++;
    }
    const wasPlaying = !audio.paused;
    if (idx !== letterChunkIdx) {
      letterChunkIdx = idx;
      audio.src = chunkSrc(letterChunks[idx]);
    }
    const seekTime = Math.max(0, target);
    const applyTime = () => {
      try { audio.currentTime = seekTime; } catch (e) {}
      if (wasPlaying) audio.play().catch(() => {});
      updateLetterPlayerUI();
    };
    if (audio.readyState >= 1) applyTime();
    else audio.addEventListener("loadedmetadata", applyTime, { once: true });
  });
  $("#letterAudio").addEventListener("ended", () => {
    const audio = $("#letterAudio");
    letterChunkIdx++;
    if (letterChunkIdx < letterChunks.length) {
      audio.src = chunkSrc(letterChunks[letterChunkIdx]);
      audio.play().catch(() => { $("#letterPlayBtn").textContent = t("letterPlay"); });
    } else {
      letterChunkIdx = 0;
      if (letterChunks.length) audio.src = chunkSrc(letterChunks[0]);
      $("#letterPlayBtn").textContent = t("letterPlay");
      updateLetterPlayerUI();
    }
  });
  const shareBtn = $("#shareCardBtn");
  if (shareBtn) shareBtn.addEventListener("click", () => {
    const panel = $("#sharePanel");
    panel.hidden = !panel.hidden;
    shareBtn.setAttribute("aria-expanded", String(!panel.hidden));
    if (!panel.hidden) renderSharePanel();
  });
  const shareSel = $("#shareLineSelect");
  if (shareSel) shareSel.addEventListener("change", drawShareCard);
  const shareHide = $("#shareHideNames");
  if (shareHide) shareHide.addEventListener("change", () => {
    state.shareHideNames = shareHide.checked; drawShareCard();
  });
  const shareDl = $("#shareDownloadBtn");
  if (shareDl) shareDl.addEventListener("click", downloadShareCard);
  const shareGo = $("#shareGoBtn");
  if (shareGo) shareGo.addEventListener("click", shareShareCard);
  $("#askForm").addEventListener("submit", (ev) => {
    ev.preventDefault(); submitAsk(null, 0);
  });
  $("#exportMdBtn").addEventListener("click", (ev) => exportDiary("md", ev));
  $("#exportJsonBtn").addEventListener("click", (ev) => exportDiary("json", ev));
  $("#deleteAllBtn").addEventListener("click", (ev) => deleteAll(ev.currentTarget));
  $("#entryCloseBtn").addEventListener("click", closeEntry);
  $("#entryModal").addEventListener("click", (ev) => {
    if (ev.target === ev.currentTarget) closeEntry();
  });
  const syncTyped = () => {
    $("#typedSendBtn").disabled = !$("#typedInput").value.trim();
    syncDevanagariRow();
  };
  $("#typedInput").addEventListener("input", syncTyped); syncTyped();
  const devaSel = $("#devanagariLangSelect");
  if (devaSel) {
    if (lang === "mr") devaSel.value = "mr-IN";
    devaSel.addEventListener("change", () => { devaSel.dataset.touched = "1"; });
  }
  const syncAsk = () => { $("#askSendBtn").disabled = !$("#askInput").value.trim(); };
  $("#askInput").addEventListener("input", syncAsk); syncAsk();
  const pl = $("#privacyLink");
  if (pl) pl.addEventListener("click", () => {
    state.lastFocus = document.activeElement;
    $("#privacyModal").hidden = false; lockScroll(true); $("#privacyAcceptBtn").focus();
  });
  $("#privacyAcceptBtn").addEventListener("click", () => closePrivacy(true));
  $("#privacyBrowseBtn").addEventListener("click", () => closePrivacy(false));
  document.addEventListener("keydown", (ev) => {
    handleModalTab(ev);
    if (ev.key !== "Escape") return;
    if (!$("#entryModal").hidden) closeEntry();
    else if (!$("#privacyModal").hidden && privacyAccepted()) closePrivacy(false);
  });
}
document.addEventListener("DOMContentLoaded", () => { init(); initPhase4(); });

// Content Studio dubbing (opt-in, explicit consent)
(function(){
 const btn=document.querySelector("#dubBtn"); if(!btn) return;
 async function runDub(){
  const msg=document.querySelector("#dubMsg"), dl=document.querySelector("#dubDownload");
  const file=document.querySelector("#dubInput").files[0];
  if(!file){msg.textContent="Choose a short recording first.";return;}
  if(file.size>4*1024*1024){msg.textContent="Recording must be 4 MB or smaller.";return;}
  if(!document.querySelector("#dubConsent").checked){msg.textContent="Consent required: dubbing clones your voice.";return;}
  if(!privacyAccepted()){ensurePrivacy(runDub);return;}
  btn.disabled=true; msg.textContent="Dubbing… this can take a few minutes.";
  try{
   const fd=new FormData(); fd.append("audio",file);
   fd.append("source_lang",document.querySelector("#dubSourceLang").value);
   fd.append("target_lang",document.querySelector("#dubTargetLang").value);
   fd.append("consent","1");
   const r=await api("/api/dub",{method:"POST",body:fd},120000);
   const job=await r.json(); if(!r.ok) throw new Error(job.detail||"Dubbing failed");
   let completed=false;
   for(let i=0;i<60;i++){
     await new Promise(res=>setTimeout(res,10000));
     const sr=await api("/api/dub/"+encodeURIComponent(job.job_id));
     const st=await sr.json(); if(!sr.ok) throw new Error(st.detail||"Status failed");
     msg.textContent="Dubbing status: "+st.status+(st.progress!=null?" ("+st.progress+"%)":"");
     const audio=(st.downloads||[]).find(d=>d.export_type==="audio")||(st.downloads||[])[0];
     if(audio){dl.innerHTML="";const a=document.createElement("a");a.href=audio.download_url;a.textContent="Download dubbed audio";a.rel="noopener";dl.appendChild(a);msg.textContent="Dub ready.";completed=true;break;}
     if(["failed","error","cancelled"].includes(String(st.status).toLowerCase())) throw new Error("Dubbing "+st.status);
   }
   if(!completed){msg.textContent="Dubbing timed out before finishing. Please try again later.";}
  }catch(e){msg.textContent=e.message||"Dubbing failed.";}
  btn.disabled=false;
 }
 btn.addEventListener("click", runDub);
})();
