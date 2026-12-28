import React, { useState } from "react";
import { motion } from "motion/react";
import {
  BookOpen,
  CalendarDays,
  Contrast,
  Home,
  KeyRound,
  LineChart,
  Mail,
  Mic,
  Moon,
  RefreshCw,
  Settings,
  Sun,
  WifiOff,
} from "lucide-react";
import { useAaj } from "../context/AajContext";
import type { ScreenName } from "../types/aaj";
import type { UiLang } from "../data/i18n";

const NAV_ITEMS: Array<{ route: ScreenName; key: string; icon: React.ReactNode }> = [
  { route: "today", key: "navToday", icon: <Home className="w-[18px] h-[18px]" strokeWidth={1.8} /> },
  { route: "calendar", key: "navCalendar", icon: <CalendarDays className="w-[18px] h-[18px]" strokeWidth={1.8} /> },
  { route: "insights", key: "navInsights", icon: <LineChart className="w-[18px] h-[18px]" strokeWidth={1.8} /> },
  { route: "letter", key: "navLetter", icon: <Mail className="w-[18px] h-[18px]" strokeWidth={1.8} /> },
];

const LANG_OPTIONS: Array<{ value: UiLang; label: string }> = [
  { value: "en", label: "English" },
  { value: "gu", label: "ગુજરાતી" },
  { value: "mr", label: "मराठी" },
  { value: "bn", label: "বাংলা" },
  { value: "ta", label: "தமிழ்" },
  { value: "te", label: "తెలుగు" },
  { value: "kn", label: "ಕನ್ನಡ" },
  { value: "ml", label: "മലയാളം" },
  { value: "pa", label: "ਪੰਜਾਬੀ" },
  { value: "od", label: "ଓଡ଼ିଆ" },
];

export const AppShell: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const {
    lang,
    setLang,
    t,
    themePref,
    cycleTheme,
    route,
    navigate,
    hasOnlySamples,
    offline,
    health,
    pendingAudioCount,
    retryPendingAudio,
    discardPendingAudio,
    refreshAll,
    openPrivacyModal,
    toasts,
    triggerGlobalMic,
  } = useAaj();
  const [discardArmed, setDiscardArmed] = useState(false);

  const ThemeIcon = themePref === "dark" ? Moon : themePref === "light" ? Sun : Contrast;
  const themeLabel =
    themePref === "dark"
      ? t("themeDark") || "Theme: dark"
      : themePref === "light"
      ? t("themeLight") || "Theme: light"
      : t("themeAuto") || "Theme: auto";

  return (
    <div className="min-h-dvh flex flex-col">
      <a className="skip-link" href="#main">
        {t("skip")}
      </a>

      {/* Quiet editorial header */}
      <header
        className="sticky top-0 z-30 border-b backdrop-blur-md"
        style={{
          backgroundColor: "color-mix(in srgb, var(--bg) 88%, transparent)",
          borderColor: "var(--border)",
        }}
      >
        <div className="max-w-4xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => navigate("today")}
            className="flex items-center gap-2.5 text-left group cursor-pointer"
            aria-label={t("brandAria")}
          >
            <span
              className="inline-flex items-center justify-center rounded-xl px-2 py-1 border"
              style={{
                backgroundColor: "var(--surface)",
                borderColor: "var(--border)",
              }}
            >
              <img src="/logo-nav.png" alt="Aaj" className="brand-logo rounded-md h-7 w-auto object-contain" width={72} height={35} />
            </span>
          </button>

          {/* Desktop navigation — spring sliding pill */}
          <nav
            className="hidden md:flex items-center gap-0.5 p-1 rounded-full border surface-well"
            aria-label={t("navAria")}
          >
            {NAV_ITEMS.map((item) => {
              const active = route === item.route || (route === "person" && item.route === "insights");
              return (
                <button
                  key={item.route}
                  type="button"
                  onClick={() => navigate(item.route)}
                  aria-current={active ? "page" : undefined}
                  className="relative px-4 py-1.5 text-sm font-medium rounded-full transition-colors cursor-pointer"
                  style={{
                    color: active ? "var(--accent)" : "var(--ink-soft)",
                  }}
                >
                  {active && (
                    <motion.span
                      layoutId="desktopNavPill"
                      transition={{ type: "spring", stiffness: 420, damping: 32 }}
                      className="absolute inset-0 rounded-full border shadow-xs"
                      style={{
                        backgroundColor: "var(--surface)",
                        borderColor: "var(--border)",
                      }}
                      aria-hidden="true"
                    />
                  )}
                  <span className="relative z-10">{t(item.key)}</span>
                </button>
              );
            })}
          </nav>

          {/* Right actions */}
          <div className="flex items-center gap-1.5 sm:gap-2">
            {hasOnlySamples && (
              <span
                className="hidden sm:inline-flex items-center px-2.5 py-1 rounded-full text-xs font-medium"
                style={{ backgroundColor: "var(--warm-soft)", color: "var(--warm)" }}
              >
                {t("sampleBadge")}
              </span>
            )}

            <button
              type="button"
              onClick={cycleTheme}
              aria-label={themeLabel}
              title={themeLabel}
              className="w-9 h-9 rounded-lg inline-flex items-center justify-center border transition-colors cursor-pointer"
              style={{
                backgroundColor: "var(--surface)",
                borderColor: "var(--border)",
                color: "var(--ink-soft)",
              }}
            >
              <ThemeIcon className="w-[17px] h-[17px]" strokeWidth={1.8} />
            </button>

            <button
              type="button"
              onClick={() => navigate("settings")}
              aria-label={t("settingsTitle")}
              title={t("settingsTitle")}
              aria-current={route === "settings" ? "page" : undefined}
              className="w-9 h-9 rounded-lg inline-flex items-center justify-center border transition-colors cursor-pointer"
              style={{
                backgroundColor: route === "settings" ? "var(--accent-soft)" : "var(--surface)",
                borderColor: route === "settings" ? "var(--accent)" : "var(--border)",
                color: route === "settings" ? "var(--accent)" : "var(--ink-soft)",
              }}
            >
              <Settings className="w-[17px] h-[17px]" strokeWidth={1.8} />
            </button>

            <label className="relative">
              <span className="sr-only">{t("langAria")}</span>
              <select
                id="langSelect"
                value={lang}
                onChange={(e) => setLang(e.target.value as UiLang)}
                aria-label={t("langAria")}
                className="h-9 pl-2.5 pr-6 rounded-lg text-xs sm:text-sm font-medium border cursor-pointer"
                style={{
                  backgroundColor: "var(--surface)",
                  borderColor: "var(--border)",
                  color: "var(--ink)",
                }}
              >
                {LANG_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </div>
      </header>

      {/* Offline or pending recordings status banner */}
      {(offline || pendingAudioCount > 0) && (
        <div
          role="status"
          className="border-b px-4 py-2.5 text-sm"
          style={{
            backgroundColor: "var(--surface-tint)",
            borderColor: "var(--border)",
            color: "var(--ink)",
          }}
        >
          <div className="max-w-4xl mx-auto flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <WifiOff className="w-4 h-4 shrink-0" style={{ color: "var(--accent)" }} />
              <span>
                {offline
                  ? "Working offline with local entries. Recordings will sync when back online."
                  : `${pendingAudioCount} saved recording${pendingAudioCount > 1 ? "s" : ""} waiting to upload.`}
              </span>
            </div>
            <div className="flex items-center gap-2">
              {pendingAudioCount > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    if (!discardArmed) {
                      setDiscardArmed(true);
                      window.setTimeout(() => setDiscardArmed(false), 4000);
                      return;
                    }
                    setDiscardArmed(false);
                    void discardPendingAudio();
                  }}
                  className="px-3 py-1 rounded-full text-xs font-medium border cursor-pointer"
                  style={{ borderColor: "var(--border-strong)", color: "var(--record)" }}
                >
                  {discardArmed ? "Tap again to discard" : t("photoDiscard")}
                </button>
              )}
              <button
                type="button"
                onClick={() => (pendingAudioCount > 0 ? retryPendingAudio() : refreshAll(true))}
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium cursor-pointer"
                style={{ backgroundColor: "var(--accent)", color: "var(--accent-ink)" }}
              >
                <RefreshCw className="w-3.5 h-3.5" />
                {pendingAudioCount > 0 ? "Upload now" : "Retry"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* BYOK prompt when no server or user Sarvam AI key is configured */}
      {!offline && health && !health.sarvam_configured && route !== "settings" && (
        <div
          role="status"
          className="border-b px-4 py-2.5 text-sm"
          style={{
            backgroundColor: "var(--warm-soft)",
            borderColor: "var(--border)",
            color: "var(--ink)",
          }}
        >
          <div className="max-w-4xl mx-auto flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <KeyRound className="w-4 h-4 shrink-0" style={{ color: "var(--warm)" }} />
              <span>
                {t("byokBannerText")}
              </span>
            </div>
            <button
              type="button"
              onClick={() => navigate("settings")}
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold cursor-pointer"
              style={{ backgroundColor: "var(--accent)", color: "var(--accent-ink)" }}
            >
              {t("byokBannerBtn")}
            </button>
          </div>
        </div>
      )}

      {/* Main screen canvas */}
      <main id="main" tabIndex={-1} className="flex-1 w-full max-w-4xl mx-auto px-4 sm:px-6 py-7 sm:py-10 pb-28 md:pb-12">
        {children}
      </main>

      {/* Quiet footer */}
      <footer
        className="border-t py-6 px-4 text-center text-xs hidden md:block"
        style={{ borderColor: "var(--border)", color: "var(--ink-faint)" }}
      >
        <div className="max-w-4xl mx-auto flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <BookOpen className="w-3.5 h-3.5" />
            <span>{t("footerLine")}</span>
            {t("i18nNote") && <span className="opacity-80">{t("i18nNote")}</span>}
          </div>
          <div className="flex items-center gap-4">
            <a href="/landing" className="hover:underline" style={{ color: "var(--ink-soft)" }}>
              About Aaj
            </a>
            <button type="button" onClick={openPrivacyModal} className="hover:underline cursor-pointer" style={{ color: "var(--ink-soft)" }}>
              {t("privacyLink")}
            </button>
            <button type="button" onClick={() => navigate("settings")} className="hover:underline cursor-pointer" style={{ color: "var(--ink-soft)" }}>
              {t("settingsTitle")}
            </button>
          </div>
        </div>
      </footer>

      {/* Mobile floating tactile pill dock */}
      <nav
        aria-label={t("navAria")}
        className="md:hidden fixed bottom-0 inset-x-0 z-30 px-3 pb-[max(0.65rem,env(safe-area-inset-bottom))] pt-2 pointer-events-none"
      >
        <div
          className="pointer-events-auto max-w-md mx-auto grid grid-cols-5 items-center rounded-full border px-2 py-1.5 backdrop-blur-md"
          style={{
            backgroundColor: "color-mix(in srgb, var(--surface) 92%, transparent)",
            borderColor: "var(--border-strong)",
            boxShadow: "var(--card-rim), var(--shadow-float)",
          }}
        >
          {NAV_ITEMS.slice(0, 2).map((item) => {
            const active = route === item.route;
            return (
              <button
                key={item.route}
                type="button"
                onClick={() => navigate(item.route)}
                aria-current={active ? "page" : undefined}
                className="flex flex-col items-center gap-0.5 py-1 text-[11px] font-medium cursor-pointer transition-colors"
                style={{ color: active ? "var(--accent)" : "var(--ink-faint)" }}
              >
                {item.icon}
                <span>{t(item.key)}</span>
              </button>
            );
          })}

          <div className="flex justify-center">
            <button
              type="button"
              onClick={triggerGlobalMic}
              aria-label={t("micAria")}
              className="w-13 h-13 -mt-6 rounded-full flex items-center justify-center transition-transform active:scale-95 cursor-pointer"
              style={{
                background: "var(--orb-grad)",
                boxShadow: "var(--orb-shadow)",
                color: "#FFFFFF",
              }}
            >
              <Mic className="w-5 h-5" />
            </button>
          </div>

          {NAV_ITEMS.slice(2).map((item) => {
            const active = route === item.route;
            return (
              <button
                key={item.route}
                type="button"
                onClick={() => navigate(item.route)}
                aria-current={active ? "page" : undefined}
                className="flex flex-col items-center gap-0.5 py-1 text-[11px] font-medium cursor-pointer transition-colors"
                style={{ color: active ? "var(--accent)" : "var(--ink-faint)" }}
              >
                {item.icon}
                <span>{t(item.key)}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Toast stack */}
      <div
        aria-live="polite"
        className="fixed bottom-20 md:bottom-6 right-4 sm:right-6 z-[60] flex flex-col gap-2 pointer-events-none"
      >
        {toasts.map((item) => (
          <div
            key={item.id}
            className="pointer-events-auto px-4 py-2.5 rounded-xl text-sm font-medium border shadow-lg max-w-xs"
            style={{
              backgroundColor: "var(--ink)",
              color: "var(--bg)",
              borderColor: "var(--border-strong)",
            }}
          >
            {item.message}
          </div>
        ))}
      </div>
    </div>
  );
};
