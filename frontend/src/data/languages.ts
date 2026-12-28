import type { UiLang } from "./i18n";

export interface LangInfo {
  locale: string;
  api: string;
  native: string;
  name: string;
  script: string;
}

export const LANG_INFO: Record<string, LangInfo> = {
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
  od: { locale: "or-IN", api: "od-IN", native: "ଓଡ଼ିଆ", name: "Odia", script: "Oriya" },
};

export const ALL_LANG_CODES = ["en", "gu", "hi", "mr", "bn", "ta", "te", "kn", "ml", "pa", "od"] as const;

export const API_LANG_OPTIONS = [
  { value: "gu-IN", label: "ગુજરાતી" },
  { value: "hi-IN", label: "हिन्दी" },
  { value: "en-IN", label: "English" },
  { value: "mr-IN", label: "मराठी" },
  { value: "bn-IN", label: "বাংলা" },
  { value: "ta-IN", label: "தமிழ்" },
  { value: "te-IN", label: "తెలుగు" },
  { value: "kn-IN", label: "ಕನ್ನಡ" },
  { value: "ml-IN", label: "മലയാളം" },
  { value: "pa-IN", label: "ਪੰਜਾਬੀ" },
  { value: "od-IN", label: "ଓଡ଼ିଆ" },
] as const;

export function detectScriptLang(text: string, devanagariLang?: string): string {
  const counts: Record<string, number> = {
    gu: 0, dev: 0, bn: 0, ta: 0, te: 0, kn: 0, ml: 0, pa: 0, od: 0, en: 0,
  };
  for (const ch of text || "") {
    const c = ch.charCodeAt(0);
    if (c >= 0x0a80 && c <= 0x0aff) counts.gu++;
    else if (c >= 0x0900 && c <= 0x097f) counts.dev++;
    else if (c >= 0x0980 && c <= 0x09ff) counts.bn++;
    else if (c >= 0x0b80 && c <= 0x0bff) counts.ta++;
    else if (c >= 0x0c00 && c <= 0x0c7f) counts.te++;
    else if (c >= 0x0c80 && c <= 0x0cff) counts.kn++;
    else if (c >= 0x0d00 && c <= 0x0d7f) counts.ml++;
    else if (c >= 0x0a00 && c <= 0x0a7f) counts.pa++;
    else if (c >= 0x0b00 && c <= 0x0b7f) counts.od++;
    else if ((c >= 65 && c <= 90) || (c >= 97 && c <= 122)) counts.en++;
  }
  const best = Object.entries(counts).sort((a, b) => b[1] - a[1])[0];
  if (!best || best[1] === 0) return "en-IN";
  if (best[0] === "dev") return devanagariLang === "mr-IN" ? "mr-IN" : "hi-IN";
  return LANG_INFO[best[0]]?.api || "en-IN";
}

export function isDevanagariDominant(text: string): boolean {
  let dev = 0;
  let other = 0;
  for (const ch of text || "") {
    const c = ch.charCodeAt(0);
    if (c >= 0x0900 && c <= 0x097f) dev++;
    else if (c >= 0x0980 && c <= 0x0d7f) other++;
  }
  return dev > 0 && dev >= other;
}

export function typedEntryLanguage(text: string, devanagariChoice: string): string {
  return detectScriptLang(text, devanagariChoice);
}

export function langName(code?: string): string {
  if (!code) return "Mixed";
  const base = code.split("-")[0].toLowerCase();
  if (base === "or") return LANG_INFO.od.native;
  return LANG_INFO[base]?.native || code;
}

export function translateTarget(entryLang: string | undefined, uiLang: UiLang): { target: string; label: string } {
  const entryBase = (entryLang || "en-IN").split("-")[0].toLowerCase();
  const normalizedEntry = entryBase === "or" ? "od" : entryBase;
  if (normalizedEntry === uiLang || (normalizedEntry === "en" && uiLang === "en")) {
    const fallback = uiLang === "en" ? "gu" : "en";
    return { target: LANG_INFO[fallback].api, label: LANG_INFO[fallback].native };
  }
  const info = LANG_INFO[uiLang] || LANG_INFO.en;
  return { target: info.api, label: info.native };
}
