import React, { useEffect, useState } from "react";
import { motion } from "motion/react";
import {
  BookOpen,
  CalendarDays,
  Contrast,
  Eraser,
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
  { value: "hi", label: "हिन्दी" },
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
    resolvedTheme,
    cycleTheme,
    route,
    navigate,
    hasOnlySamples,
    hasSamples,
    clearSamples,
    showToast,
    offline,
    health,
    pendingAudioCount,
    pendingAudioFiles, downloadPendingAudio,
    retryPendingAudio,
    discardPendingAudio,
    refreshAll,
    openPrivacyModal,
    toasts,
    triggerGlobalMic,
    diarySessionEpoch,
    diaryTransitionBusy,
    identityPersisted,
    retryIdentityPersistence,
  } = useAaj();
  const [discardArmed, setDiscardArmed] = useState(false);
  const [confirmClearSamples, setConfirmClearSamples] = useState(false);
  const [clearingSamples, setClearingSamples] = useState(false);
  useEffect(() => { setConfirmClearSamples(false); }, [route, hasSamples, diarySessionEpoch]);
  useEffect(() => { setDiscardArmed(false); }, [diarySessionEpoch]);

  const handleClearSamples = async () => {
    if (!confirmClearSamples || clearingSamples || diaryTransitionBusy) return;
    setClearingSamples(true);
    try {
      await clearSamples();
      setConfirmClearSamples(false);
      showToast(t("sampleCleared"));
      document.getElementById("main")?.focus({ preventScroll: true });
    } catch { showToast(t("genericError")); }
    finally { setClearingSamples(false); }
  };

  const ThemeIcon = themePref === "dark" ? Moon : themePref === "light" ? Sun : Contrast;
  const themeLabel =
    themePref === "dark"
      ? t("themeDark") || "Theme: dark"
      : themePref === "light"
      ? t("themeLight") || "Theme: light"
      : t("themeAuto") || "Theme: auto";

  return (
    <div className="min-h-dvh flex flex-col">
      <a className="skip-link" href="#main" onClick={(event) => {
        event.preventDefault();
        const main = document.getElementById("main");
        main?.focus({ preventScroll: true });
        main?.scrollIntoView({ block: "start" });
      }}>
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
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => navigate("today")}
            className="flex items-center gap-2.5 text-left group cursor-pointer"
            aria-label={t("brandAria")}
          >
            <img src={resolvedTheme === "dark" ? "/logo-nav-dark.svg" : "/logo-nav-light.svg"}
              alt="Aaj" className="h-8 w-auto max-w-[27vw] object-contain" width={112} height={40} />
          </button>

          {/* Desktop navigation — spring sliding pill */}
          <nav
            className="hidden lg:flex items-center gap-0.5 p-1 rounded-full border surface-well"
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

            <button
              type="button"
              onClick={cycleTheme}
              aria-label={themeLabel}
              title={themeLabel}
              className="w-11 h-11 rounded-lg inline-flex items-center justify-center border transition-colors cursor-pointer"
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
              className="w-11 h-11 rounded-lg inline-flex items-center justify-center border transition-colors cursor-pointer"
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
                className="journal-language h-9 pl-2.5 pr-6 rounded-lg text-xs sm:text-sm font-medium border cursor-pointer"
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

      {!identityPersisted && (
        <section className="border-b px-4 py-3" style={{backgroundColor:"var(--warm-soft)", borderColor:"var(--border)"}}>
          <div className="max-w-6xl mx-auto flex flex-wrap items-center justify-between gap-3">
            <p role="alert" className="text-sm font-medium" style={{color:"var(--ink)"}}>{t("recoveryStorageBlocked")}</p>
            <div className="flex flex-wrap gap-2">
              {route !== "settings" && <button type="button" onClick={() => navigate("settings")}
                className="rounded-xl border px-3 min-h-11 text-sm font-semibold" style={{color:"var(--accent)",borderColor:"var(--border-strong)"}}>
                {t("recoveryTitle")}
              </button>}
              <button type="button" onClick={retryIdentityPersistence} disabled={diaryTransitionBusy}
                className="rounded-xl border px-3 min-h-11 text-sm font-semibold" style={{color:"var(--accent)",borderColor:"var(--border-strong)"}}>
                {t("recoveryRetryStorage")}
              </button>
            </div>
          </div>
        </section>
      )}

      {/* Sample controls are visible before any diary content, including on mobile. */}
      {hasSamples && route !== "settings" && (
        <section className="border-b px-4 py-2.5" aria-label={t("sampleBadge")} aria-busy={clearingSamples}
          style={{ backgroundColor: "var(--warm-soft)", borderColor: "var(--border)" }}>
          <div className="max-w-6xl mx-auto flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <BookOpen className="w-4 h-4 shrink-0" aria-hidden="true" style={{ color: "var(--warm-text)" }} />
              <div className="min-w-0">
                <p className="text-sm font-semibold leading-snug" style={{ color: "var(--ink)" }}>{t("sampleBadge")}</p>
                <p className="text-xs leading-snug mt-0.5" style={{ color: "var(--ink-soft)" }}>{t("uiSamplesNotice")}</p>
              </div>
            </div>
            <button id="clearSampleEntriesBtn" type="button" className="inline-flex items-center gap-2 rounded-xl px-4 min-h-11 text-sm font-semibold border cursor-pointer disabled:opacity-60 disabled:cursor-default"
              aria-expanded={confirmClearSamples} aria-controls="clearSampleEntriesConfirm" disabled={clearingSamples || diaryTransitionBusy || !identityPersisted}
              onClick={() => setConfirmClearSamples((open) => !open)}
              style={{ backgroundColor: "var(--accent)", borderColor: "var(--accent)", color: "var(--accent-ink)" }}>
              <Eraser className="w-4 h-4 shrink-0" aria-hidden="true" />{t("clearSample")}
            </button>
          </div>
          <div id="clearSampleEntriesConfirm" hidden={!confirmClearSamples} className="max-w-6xl mx-auto mt-2.5 rounded-xl border p-3"
            role="group" aria-label={t("uiClearSamplesOnly")} style={{ backgroundColor: "var(--surface)", borderColor: "var(--border)" }}>
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <p className="text-sm font-medium" style={{ color: "var(--ink)" }}>{t("uiClearSamplesOnly")}</p>
              <div className="flex flex-wrap gap-2">
                <button type="button" className="min-h-11 px-3 rounded-lg text-sm font-semibold border cursor-pointer" disabled={clearingSamples || diaryTransitionBusy || !identityPersisted}
                  onClick={() => { setConfirmClearSamples(false); document.getElementById("clearSampleEntriesBtn")?.focus(); }}
                  style={{ borderColor: "var(--border-strong)", color: "var(--ink-soft)" }}>{t("uiClearSamplesCancel")}</button>
                <button type="button" className="min-h-11 px-3 rounded-lg text-sm font-semibold border cursor-pointer" disabled={clearingSamples || diaryTransitionBusy || !identityPersisted}
                  onClick={handleClearSamples} style={{ borderColor: "var(--danger)", color: "var(--danger)" }}>{t(clearingSamples ? "saving" : "uiClearSamplesConfirm")}</button>
              </div>
            </div>
          </div>
        </section>
      )}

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
          <div className="max-w-6xl mx-auto flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <WifiOff className="w-4 h-4 shrink-0" style={{ color: "var(--accent)" }} />
              <span>
                {offline ? t("backendDown") : `${t(pendingAudioFiles.every(f => f.blocked) ? "pendingAudioBlocked" : "pendingKept")} (${pendingAudioCount})`}
              </span>
            </div>
            <div className="flex items-center gap-2">
              {pendingAudioCount > 0 && (
                <button
                  type="button"
                  disabled={diaryTransitionBusy}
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
                  style={{ borderColor: "var(--border-strong)", color: "var(--danger)" }}
                >
                  {discardArmed ? t("deleteArm") : t("photoDiscard")}
                </button>
              )}
              {pendingAudioFiles.map((file, index) => (
                <button key={file.id} type="button" onClick={() => void downloadPendingAudio(file.id, file.owner)}
                  className="px-3 py-2 rounded-full text-xs font-medium border cursor-pointer"
                  style={{borderColor:"var(--border-strong)",color:"var(--ink-soft)"}}>
                  {t("downloadPendingAudio", {number:index+1})}
                </button>
              ))}
              {(pendingAudioCount === 0 || pendingAudioFiles.some(file=>!file.blocked)) && <button
                type="button"
                disabled={diaryTransitionBusy || (pendingAudioCount > 0 && !identityPersisted)}
                onClick={() => (pendingAudioCount > 0 ? retryPendingAudio() : refreshAll(true))}
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium cursor-pointer"
                style={{ backgroundColor: "var(--accent)", color: "var(--accent-ink)" }}
              >
                <RefreshCw className="w-3.5 h-3.5" />
                {pendingAudioCount > 0 ? t("retryPending") : t("retry")}
              </button>}
            </div>
          </div>
        </div>
      )}

      {/* BYOK prompt when no server or user Sarvam AI key is configured */}
      {!offline && health && (health.demo_kill_switch || !health.sarvam_configured) && route !== "settings" && (
        <div
          role="status"
          className="border-b px-4 py-2.5 text-sm"
          style={{
            backgroundColor: "var(--warm-soft)",
            borderColor: "var(--border)",
            color: "var(--ink)",
          }}
        >
          <div className="max-w-6xl mx-auto flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              {health.demo_kill_switch ? <BookOpen className="w-4 h-4 shrink-0" style={{ color: "var(--warm-text)" }} aria-hidden="true" /> : <KeyRound className="w-4 h-4 shrink-0" style={{ color: "var(--warm-text)" }} aria-hidden="true" />}
              <span>{t(health.demo_kill_switch ? "uiPausedPreviewText" : "byokBannerText")}</span>
            </div>
            {!health.demo_kill_switch ? (            <button
              type="button"
              onClick={() => navigate("settings")}
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold cursor-pointer"
              style={{ backgroundColor: "var(--accent)", color: "var(--accent-ink)" }}
            >
              {t("byokBannerBtn")}
            </button>
            ) : hasOnlySamples && route === "today" ? (
              <button type="button" className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold cursor-pointer"
                style={{ backgroundColor: "var(--accent)", color: "var(--accent-ink)" }}
                onClick={() => {
                  const tour = document.getElementById("sampleTourJump");
                  tour?.scrollIntoView({ block: "start", behavior: "auto" });
                  tour?.focus({ preventScroll: true });
                }}>{t("uiSampleTour")}</button>
            ) : null}
          </div>
        </div>
      )}

      {/* Main screen canvas */}
      <main id="main" tabIndex={-1} className={`flex-1 w-full ${route === "today" ? "max-w-6xl" : "max-w-5xl"} mx-auto px-4 sm:px-6 pt-4 sm:pt-7 pb-28 lg:pb-12`}>
        {children}
      </main>

      {/* Quiet footer */}
      <footer
        className="border-t py-3 px-4 text-center text-xs hidden lg:block"
        style={{ borderColor: "var(--border)", color: "var(--ink-faint)" }}
      >
        <div className="max-w-6xl mx-auto flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <span className="font-semibold">Aaj</span>
          </div>
          <div className="flex items-center gap-4">
            <a href="/landing" className="hover:underline" style={{ color: "var(--ink-soft)" }}>
              {t("aboutLink")}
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
        className="lg:hidden fixed bottom-0 inset-x-0 z-30 px-3 pb-[max(0.65rem,env(safe-area-inset-bottom))] pt-2 pointer-events-none"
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
                className="journal-dock-item flex min-w-0 flex-col items-center gap-0.5 py-1 text-[11px] font-medium cursor-pointer transition-colors"
                style={{ color: active ? "var(--accent)" : "var(--ink-faint)" }}
              >
                {item.icon}
                <span className="journal-dock-label">{t(item.key)}</span>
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
            const active = route === item.route || (route === "person" && item.route === "insights");
            return (
              <button
                key={item.route}
                type="button"
                onClick={() => navigate(item.route)}
                aria-current={active ? "page" : undefined}
                className="journal-dock-item flex min-w-0 flex-col items-center gap-0.5 py-1 text-[11px] font-medium cursor-pointer transition-colors"
                style={{ color: active ? "var(--accent)" : "var(--ink-faint)" }}
              >
                {item.icon}
                <span className="journal-dock-label">{t(item.key)}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Toast stack */}
      <div
        aria-live="polite"
        className="fixed bottom-20 lg:bottom-6 right-4 sm:right-6 z-[60] flex flex-col gap-2 pointer-events-none"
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
