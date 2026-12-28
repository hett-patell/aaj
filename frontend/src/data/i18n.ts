import en from "./i18n/en";

export type UiLang = "en" | "gu" | "hi" | "mr" | "bn" | "ta" | "te" | "kn" | "ml" | "pa" | "od";

export const UI_LANGS: UiLang[] = ["en", "gu", "hi", "mr", "bn", "ta", "te", "kn", "ml", "pa", "od"];

type Dict = Record<string, string>;

// English ships with the app as the fallback; every other language is fetched when chosen.
// (The service worker precaches them all, so switching still works offline.)
const PACKS: Record<Exclude<UiLang, "en">, () => Promise<{ default: Dict }>> = {
  gu: () => import("./i18n/gu"),
  hi: () => import("./i18n/hi"),
  mr: () => import("./i18n/mr"),
  bn: () => import("./i18n/bn"),
  ta: () => import("./i18n/ta"),
  te: () => import("./i18n/te"),
  kn: () => import("./i18n/kn"),
  ml: () => import("./i18n/ml"),
  pa: () => import("./i18n/pa"),
  od: () => import("./i18n/od"),
};

const loaded: Partial<Record<UiLang, Dict>> = { en };

export async function loadLang(lang: UiLang): Promise<void> {
  if (lang === "en" || loaded[lang]) return;
  loaded[lang] = (await PACKS[lang]()).default;
}

export function translate(lang: UiLang, key: string, vars?: Record<string, string | number>): string {
  let s = loaded[lang]?.[key] ?? en[key] ?? key;
  if (vars) {
    for (const [k, v] of Object.entries(vars)) {
      s = s.split("{" + k + "}").join(String(v));
    }
  }
  return s;
}
