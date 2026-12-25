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
  return d.toLocaleDateString(lang === "gu" ? "gu-IN" : "en-IN",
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

/* ---------------- i18n: complete GU / EN modes ----------------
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
    askNoMatch: "તમારી કોઈ નોંધમાં આનો ઉલ્લેખ નથી.",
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
    translating: "અનુવાદ કરીએ છીએ…", showOriginal: "મૂળ બતાવો",
    translationLabel: "અનુવાદ",
    editBtn: "બદલો", deleteBtn: "ભૂંસો", deleteArm: "ખરેખર ભૂંસવું છે? ફરી દબાવો",
    editTitleLabel: "શીર્ષક", editTextLabel: "નોંધનું લખાણ",
    editSave: "સાચવો", editCancel: "રહેવા દો",
    editDone: "નોંધ બદલાઈ ગઈ.", deleteDone: "નોંધ ભૂંસાઈ ગઈ.",
    durationSec: "{n} સેકન્ડ બોલ્યા",
    mood_happy: "ખુશ", mood_calm: "શાંત", mood_tired: "થાકેલા",
    mood_stressed: "તણાવમાં", mood_sad: "ઉદાસ", mood_mixed: "મિશ્ર",
    footerLine: "આજ · Saaras સાંભળે · sarvam-105b સમજે · Bulbul પત્ર વાંચે · Mayura અનુવાદ કરે",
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
    privacyBody: "<p>તમે બોલો કે લખો એ <strong>Sarvam</strong> પાસે જાય છે — અવાજ લખાણ માટે (Saaras), સમજવા માટે (sarvam-105b), પત્ર વાંચવા માટે (Bulbul) અને અનુવાદ માટે (Mayura).</p><p>અવાજ સર્વર પર સચવાતો નથી. મોકલવામાં તકલીફ થાય તો રેકોર્ડિંગ આ બ્રાઉઝરમાં (IndexedDB) લખાણ બને ત્યાં સુધી રહે છે, પછી ભૂંસાઈ જાય છે. નોંધનું લખાણ આ ડિવાઇસ સાથે જોડાયેલું રહે છે — કોઈ એકાઉન્ટ નથી, નામ નથી. Settingsમાં ગમે ત્યારે એક્સપોર્ટ કે ભૂંસી શકો.</p><p>નમૂના નોંધો અલગથી ચિહ્નિત છે; એ તમારી નથી.</p>",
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
    askNoMatch: "None of your entries mention that.",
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
    translating: "Translating…", showOriginal: "Show original",
    translationLabel: "Translation",
    editBtn: "Edit", deleteBtn: "Delete", deleteArm: "Really delete? Tap again",
    editTitleLabel: "Title", editTextLabel: "Entry text",
    editSave: "Save", editCancel: "Cancel",
    editDone: "Entry updated.", deleteDone: "Entry deleted.",
    durationSec: "spoke for {n} seconds",
    mood_happy: "Happy", mood_calm: "Calm", mood_tired: "Tired",
    mood_stressed: "Stressed", mood_sad: "Sad", mood_mixed: "Mixed",
    footerLine: "Aaj · built with Sarvam AI",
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
    privacyBody: "<p>What you speak or type goes to <strong>Sarvam</strong> — voice to text (Saaras), understanding (sarvam-105b), reading your letter aloud (Bulbul) and translation (Mayura).</p><p>Your voice itself is not stored on the server. If sending fails, the recording is kept in this browser (IndexedDB) only until it is transcribed successfully, then deleted. Entry text is saved on the server under this device’s anonymous ID — no account, no name. Delete or export it anytime in Settings.</p><p>Sample entries are clearly marked; they are not yours.</p>",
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
};
let lang = loadJSON("aaj_lang", null) || loadJSON("bol_lang", null) || "en";
if (lang !== "en") lang = "gu";
function t(key, vars) {
  let s = (I18N[lang] && I18N[lang][key]) || I18N.gu[key] || key;
  if (vars) Object.keys(vars).forEach((k) => { s = s.split("{" + k + "}").join(String(vars[k])); });
  return s;
}

/* Rotating prompts (>=14, GU/EN; Hindi welcome in answers). */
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
  const map = { "gu-IN": "ગુજરાતી", "hi-IN": "हिन्दी / Hinglish", "en-IN": "English",
    gu: "ગુજરાતી", hi: "हिन्दी / Hinglish", en: "English" };
  return map[code] || code || "";
}

/* ---------------- State ---------------- */
const state = {
  entries: [], streak: 0, total: 0, deleteGeneration: null, backendDown: false, keyConfigured: null,
  screen: "today", lastListScreen: "today", promptIdx: 0, calCursor: null,
  calSelected: null, searchQ: "", insights: null, letter: null, detailId: null,
  detailTranslation: null, recording: null, micBusy: false, micError: "",
  micMime: "", micPermission: "unknown", lastBlobBytes: 0, lastRecMs: 0,
  lastHttpStatus: 0, privacyPending: null, personName: "", letterText: "",
  shareHideNames: true, savedScrollY: 0, lastFocus: null,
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
  if (meta) meta.setAttribute("content", dark ? "#101812" : "#FAF6EE");
  const btn = $("#themeBtn");
  if (btn) {
    btn.innerHTML = THEME_ICONS[pref] || THEME_ICONS.auto;
    const lbl = t(pref === "dark" ? "themeDark" : pref === "light" ? "themeLight" : "themeAuto");
    btn.setAttribute("aria-label", lbl);
    btn.title = lbl;
  }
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
      const err = new Error(typeof detail === "string" && detail ? detail : "HTTP " + res.status);
      err.status = res.status;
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
async function loadEntries() {
  const seq = ++entriesReqSeq;
  if (entriesAbort) entriesAbort.abort();
  entriesAbort = new AbortController();
  const include = sampleCleared() ? 0 : 1;
  const q = state.searchQ ? "&q=" + encodeURIComponent(state.searchQ) : "";
  try {
    const data = await apiJSON("/api/entries?include_sample=" + include + q,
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
    let all = localEntries().concat(sampleCleared() ? [] : embeddedSamples());
    if (state.searchQ) {
      const needle = state.searchQ.toLowerCase();
      all = all.filter((en) => JSON.stringify(en).toLowerCase().includes(needle));
    }
    state.entries = all.sort((a, b) => String(b.date).localeCompare(String(a.date)));
    state.streak = computeStreak(state.entries);
    state.total = state.entries.filter((e) => !e.is_sample).length;
  }
  refreshBanner(); updateMicDiag();
}
async function loadHealth() {
  try {
    const h = await apiJSON("/health", {}, 8000);
    state.keyConfigured = h.key_configured !== false;
  } catch (e) { state.keyConfigured = null; }
  refreshBanner();
}
async function loadPrompts() {
  try {
    const data = await apiJSON("/api/prompts", {}, 8000);
    const list = (data.prompts || []).filter((x) => x && (x.gu || x.en))
      .map((x) => ({ gu: x.gu || x.en, en: x.en || x.gu }));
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
  $("#promptText").textContent = PROMPTS[state.promptIdx % PROMPTS.length][lang];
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
    lang === "gu" ? "gu-IN" : "en-IN", { month: "long", year: "numeric" });
  const todayBtn = $("#calTodayBtn");
  if (todayBtn) {
    todayBtn.hidden = (y === todayD.getFullYear() && m === todayD.getMonth() && !state.calSelected);
  }
  const wd = lang === "gu"
    ? ["રવિ", "સોમ", "મંગળ", "બુધ", "ગુરુ", "શુક્ર", "શનિ"]
    : ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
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
    state.searchQ = ""; $("#searchInput").value = ""; $("#searchClearBtn").hidden = true;
    loadEntries().then(renderCalendar);
  }));
  $("#calLegend").innerHTML =
    '<span><span class="cal-dot mood-pos"></span>' + esc(t("legendPos")) + "</span>" +
    '<span><span class="cal-dot mood-mid"></span>' + esc(t("legendMid")) + "</span>" +
    '<span><span class="cal-dot mood-neg"></span>' + esc(t("legendNeg")) + "</span>" +
    '<span><span class="cal-dot sample"></span>' + esc(t("legendSample")) + "</span>";
  let list = state.entries, title = t("calAllTitle"), empty = t("calEmptyAll");
  if (state.searchQ) {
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
      '<div class="card stat-card spotlight"><span class="stat-num" data-count="' + (preview ? days : state.streak) + '">' + (preview ? days : state.streak) +
        '</span><span class="stat-label">' + esc(t("statStreak")) + "</span></div>" +
      '<div class="card stat-card spotlight"><span class="stat-num" data-count="' + (ins.total != null ? ins.total : own.length) + '">' + (ins.total != null ? ins.total : own.length) +
        '</span><span class="stat-label">' + esc(t("statTotal")) + "</span></div>" +
      '<div class="card stat-card spotlight"><span class="stat-num" data-count="' + days + '">' + days +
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
function localLetter() {
  const own = state.entries.filter((e) => !e.is_sample).slice(0, 7);
  if (!own.length) return null;
  const wins = own.map((e) => e.win).filter(Boolean);
  const people = Array.from(new Set(own.flatMap((e) =>
    normTags(e.people).map((p) => p.name)))).slice(0, 3);
  const sel = $("#letterLangSelect");
  if (sel && sel.value === "hi-IN") {
    return "प्रिय मित्र,\n\nइस हफ़्ते आपने " + own.length + " बार बोला।" +
      (people.length ? " आपकी बातों में " + people.join(", ") + " बार-बार आए।" : "") +
      "\n\nबोलते रहिए — मैं सुन रही हूँ।\n— आपकी डायरी, आज";
  }
  if (lang === "gu" || (sel && sel.value === "gu-IN")) {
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
async function generateLetter(force) {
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
    msg.textContent = (data.audio_b64 || (data.audio_chunks_b64 || []).length) ? "" : t("letterNoAudio");
  } catch (e) {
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
  const img = new Image();
  img.src = "logo.png?v=20261225-v5";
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
  const ctx = canvas.getContext("2d");
  const W = canvas.width, H = canvas.height;
  ctx.fillStyle = "#FAF6EE"; ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = "#1E4D3B"; ctx.lineWidth = 6;
  ctx.strokeRect(48, 48, W - 96, H - 96);
  const bx = W / 2 - 110, by = 132, bw = 220, bh = 220, br = 44;
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(bx + br, by);
  ctx.arcTo(bx + bw, by, bx + bw, by + bh, br);
  ctx.arcTo(bx + bw, by + bh, bx, by + bh, br);
  ctx.arcTo(bx, by + bh, bx, by, br);
  ctx.arcTo(bx, by, bx + bw, by, br);
  ctx.closePath();
  ctx.fillStyle = "#0D3825";
  ctx.fill();
  if (logo && logo.complete && logo.naturalWidth > 0) {
    ctx.clip();
    ctx.drawImage(logo, bx, by, bw, bh);
  } else {
    ctx.fillStyle = "#F2D492"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.font = "700 92px 'Noto Serif Gujarati', 'Noto Serif Devanagari', Georgia, serif";
    ctx.fillText("આ", W / 2, by + bh / 2);
  }
  ctx.restore();
  ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.fillStyle = "#B84A2B";
  ctx.font = "700 34px 'Hind Vadodara', 'Noto Sans Devanagari', sans-serif";
  ctx.fillText(t("shareCardKicker"), W / 2, 416);
  ctx.fillStyle = "#1F2A24";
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
  ctx.fillStyle = "#55645A";
  ctx.font = "500 36px 'Hind Vadodara', 'Noto Sans Devanagari', sans-serif";
  ctx.fillText(fmtDate(diaryDate(), { day: "numeric", month: "long", year: "numeric" }), W / 2, H - 250);
  ctx.fillStyle = "#1E4D3B";
  ctx.font = "700 40px 'Fraunces', 'Noto Serif Gujarati', 'Noto Serif Devanagari', Georgia, serif";
  ctx.fillText(t("shareCardFooter"), W / 2, H - 180);
  ctx.fillStyle = "#B84A2B";
  ctx.font = "600 32px 'Hind Vadodara', sans-serif";
  ctx.fillText("arm.kingfisher-typhon.ts.net", W / 2, H - 118);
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
      await navigator.share({ files: [file], title: "Aaj",
        text: t("shareCardFooter") + " — https://arm.kingfisher-typhon.ts.net" });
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
          esc(c.title || "") + "</span></button>").join("") + "</div>"
      : "") + "</div>";
}
function bindCitations() {
  $$("[data-cite-id]").forEach((el) =>
    el.addEventListener("click", () => openEntry(el.dataset.citeId)));
}
function localAsk(question) {
  const words = question.toLowerCase().split(/[^a-z0-9\u0A80-\u0AFF\u0900-\u097F]+/)
    .filter((w) => w.length >= 2);
  const scored = state.entries.filter((e) => !e.is_sample).map((e) => {
    const hay = JSON.stringify(e).toLowerCase();
    return { e, score: words.filter((w) => hay.includes(w)).length };
  }).filter((x) => x.score > 0).sort((a, b) => b.score - a.score).slice(0, 3);
  if (!scored.length) return { answer: t("askNoMatch"), citations: [] };
  return {
    answer: scored.map((x) => x.e.summary || (x.e.transcript || "").slice(0, 140)).join(" "),
    citations: scored.map((x) => ({ id: x.e.id, date: x.e.date, title: x.e.title })),
  };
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
        : (data.answer || t("askNoMatch")), data.citations || [], "");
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
  const mood = moodOf(e);
  const toLang = (e.language || "").startsWith("en") ? "gu-IN" : "en-IN";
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
          (e.is_local ? '<span class="pill-badge pill-local' +
            (e.sync_state === "failed" ? " pill-failed" : "") + '">' +
            esc(e.sync_state === "failed" ? t("syncFailedTag") : t("localTag")) + "</span>" : "") +
          (e.duration_ms ? '<span class="pill-badge">' +
            esc(t("durationSec", { n: Math.round(e.duration_ms / 1000) })) + "</span>" : "") +
        "</div></div></div>" +
    (e.summary ? '<div class="detail-section"><p class="detail-label">' + esc(t("detailSummary")) +
      '</p><p class="transcript">' + esc(e.summary) + "</p></div>" : "") +
    '<div class="detail-section"><p class="detail-label">' + esc(t("detailTranscript")) +
      '</p><p class="transcript" id="detailTranscript">' + esc(e.transcript || "") + "</p>" +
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
            '<button type="button" class="seg-btn" id="translateBtn" aria-pressed="false">' +
            esc(toLang === "en-IN" ? t("translateToEn") : t("translateToGu")) + "</button></span>"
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
  const trBtn = $("#translateBtn");
  if (trBtn) trBtn.addEventListener("click", () => toggleTranslation(e, toLang));
  const origBtn = $("#originalBtn");
  if (origBtn) origBtn.addEventListener("click", () => {
    if (state.detailTranslation) toggleTranslation(e, toLang);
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
  $("#entryModal").hidden = true;
  lockScroll(false);
  state.detailId = null;
  if (state.lastFocus && state.lastFocus.isConnected && state.lastFocus.focus) {
    state.lastFocus.focus();
  }
  state.lastFocus = null;
}
async function toggleTranslation(e, toLang) {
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
  $("#editBox").innerHTML =
    '<form class="edit-form" id="editForm">' +
    '<label class="field-label" for="editTitle">' + esc(t("editTitleLabel")) + "</label>" +
    '<input id="editTitle" maxlength="200" value="' + esc(e.title || "") + '">' +
    '<label class="field-label" for="editText">' + esc(t("editTextLabel")) + "</label>" +
    '<textarea id="editText" rows="6" maxlength="4000">' + esc(e.transcript || "") + "</textarea>" +
    '<div class="detail-actions edit-actions">' +
    '<button type="submit" class="btn btn-primary btn-pill">' + esc(t("editSave")) + "</button>" +
    '<button type="button" class="chip-btn" id="editCancelBtn">' + esc(t("editCancel")) +
    "</button></div></form>";
  $("#editCancelBtn").addEventListener("click", () => { $("#editBox").innerHTML = ""; });
  $("#editForm").addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const title = $("#editTitle").value.trim();
    const transcript = $("#editText").value.trim();
    const msg = $("#detailMsg");
    try {
      if (e.is_local) {
        const list = localEntries().map((x) =>
          String(x.id) === String(e.id)
            ? Object.assign({}, x, { title, transcript, sync_state: "queued", sync_error: "" })
            : x);
        saveLocalEntries(list);
      } else {
        await apiJSON("/api/entries/" + encodeURIComponent(e.id), {
          method: "PATCH", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ title, transcript }),
        }, 20000);
      }
      toast(t("editDone")); state.letter = null;
      resetLetterAudio();
      $("#letterBody").hidden = true; $("#letterEmpty").hidden = false;
      await loadEntries();
      if (e.is_local && !state.backendDown) await syncLocalEntries();
      renderAll();
      if (state.entries.some((x) => String(x.id) === String(e.id))) openEntry(e.id);
      else closeEntry();
    } catch (err) { msg.textContent = t("genericError") + " [" + err.message + "]"; }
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
function saveLocalEntry(transcript) {
  const clientId = uuid();
  const entry = {
    id: "local-" + clientId, client_id: clientId, date: diaryDate(),
    created_at: new Date().toISOString(), written_at: new Date().toISOString(),
    sync_state: "queued", transcript, delete_generation: state.deleteGeneration,
    language: /[\u0A80-\u0AFF]/.test(transcript) ? "gu-IN"
      : /[\u0900-\u097F]/.test(transcript) ? "hi-IN" : "en-IN",
    title: transcript.slice(0, 60), summary: "", mood_label: "mixed", mood_score: 0,
    people: [], themes: [], win: "", intention: "", duration_ms: 0,
    is_sample: false, is_local: true,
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

async function submitTypedEntry() {
  const input = $("#typedInput");
  const transcript = input.value.trim();
  if (!transcript) { toast(t("typedEmpty")); input.focus(); return; }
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
        jsonPost({ transcript, tz_date: diaryDate(), client_id: uuid(),
          delete_generation: state.deleteGeneration,
          written_at: new Date().toISOString() }), 60000);
      if (deleteEpoch !== epoch) { input.value = ""; return; }
      if (data.warning) toast(t("rateLimited"));
      state.backendDown = false; refreshBanner();
      input.value = "";
      toast(t("entrySaved"));
      await loadEntries(); renderAll();
      if (data.entry && data.entry.id) openEntry(data.entry.id);
    } catch (e) {
      if (e.status === 409 || deleteEpoch !== epoch) { input.value = ""; return; }
      saveLocalEntry(transcript);
      input.value = "";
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
      : (lang === "gu" ? "gu-IN" : "en-IN");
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
  if (sel && ["auto", "en-IN", "gu-IN", "hi-IN"].includes(savedLang)) sel.value = savedLang;
  if (sel) sel.addEventListener("change", () => {
    saveJSON("aaj_letter_lang", sel.value);
    state.letter = null;
    resetLetterAudio();
    if (!$("#letterBody").hidden) {
      const ownCount = state.entries.filter((x) => !x.is_sample).length;
      generateLetter(ownCount < 2);
    }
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
  if (name === "insights") renderInsights();
  if (name === "calendar") renderCalendar();
  if (name === "today") renderToday();
  if (name === "person") renderPerson();
}
function applyLanguage(next, opts) {
  if (next === "en" || next === "gu") lang = next;
  saveJSON("aaj_lang", lang); saveJSON("bol_lang", lang);
  document.documentElement.lang = lang;
  document.documentElement.dataset.lang = lang;
  document.body.dataset.lang = lang;
  document.body.classList.toggle("lang-en", lang === "en");
  document.body.classList.toggle("lang-gu", lang === "gu");
  document.title = t("docTitle");
  const meta = document.querySelector('meta[name="description"]');
  if (meta) meta.setAttribute("content", t("docDesc"));
  $$("[data-i18n]").forEach((el) => { el.textContent = t(el.dataset.i18n); });
  $$("[data-i18n-html]").forEach((el) => { el.innerHTML = t(el.dataset.i18nHtml); });
  $$("[data-i18n-aria]").forEach((el) =>
    el.setAttribute("aria-label", t(el.dataset.i18nAria)));
  $$("[data-i18n-placeholder]").forEach((el) =>
    el.setAttribute("placeholder", t(el.dataset.i18nPlaceholder)));
  $$(".lang-opt").forEach((b) => {
    const on = b.dataset.lang === lang;
    b.setAttribute("aria-pressed", String(on));
    b.classList.toggle("active", on);
  });
  const sw = $(".lang-switch");
  if (sw) sw.style.setProperty("--idx", lang === "en" ? "1" : "0");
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
    if (!/^[A-Za-z0-9._:-]{8,128}$/.test(code) || code === "sample" || code === "__caps__") {
      $("#recoveryMsg").textContent = t("recoveryBad"); return;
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
  $$(".lang-opt").forEach((b) =>
    b.addEventListener("click", () => applyLanguage(b.dataset.lang)));
  window.addEventListener("hashchange", () => {
    setActiveRoute(currentScreenName());
    window.scrollTo({ top: 0, behavior: "smooth" });
  });
  $("#promptNextBtn").addEventListener("click", () => {
    state.promptIdx = (state.promptIdx + 1) % PROMPTS.length;
    const pt = $("#promptText");
    pt.classList.remove("prompt-in"); void pt.offsetWidth;
    pt.textContent = PROMPTS[state.promptIdx][lang];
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
  $("#clearSampleBtn").addEventListener("click", clearSamples);
  let searchTimer = null;
  const runSearch = () => {
    state.searchQ = $("#searchInput").value.trim();
    state.calSelected = null;
    $("#searchClearBtn").hidden = !state.searchQ;
    loadEntries().then(renderCalendar);
  };
  $("#searchForm").addEventListener("submit", (ev) => { ev.preventDefault(); runSearch(); });
  $("#searchInput").addEventListener("input", () => {
    clearTimeout(searchTimer); searchTimer = setTimeout(runSearch, 450);
  });
  $("#searchClearBtn").addEventListener("click", () => {
    $("#searchInput").value = ""; runSearch();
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
    state.searchQ = ""; $("#searchInput").value = ""; $("#searchClearBtn").hidden = true;
    loadEntries().then(renderCalendar);
  });
  $("#calAllBtn").addEventListener("click", () => {
    state.calSelected = null; state.searchQ = "";
    $("#searchInput").value = ""; $("#searchClearBtn").hidden = true;
    loadEntries().then(renderCalendar);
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
  const syncTyped = () => { $("#typedSendBtn").disabled = !$("#typedInput").value.trim(); };
  $("#typedInput").addEventListener("input", syncTyped); syncTyped();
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
