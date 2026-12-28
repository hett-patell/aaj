import React, { Suspense, lazy } from "react";
import { MotionConfig } from "motion/react";
import { AajProvider, useAaj } from "./context/AajContext";
import { AppShell } from "./components/AppShell";
import { EntryDetailModal } from "./components/EntryDetailModal";
import { PrivacyModal } from "./components/PrivacyModal";
import { TodayPage } from "./pages/TodayPage";

const CalendarPage = lazy(() => import("./pages/CalendarPage").then((m) => ({ default: m.CalendarPage })));
const InsightsPage = lazy(() => import("./pages/InsightsPage").then((m) => ({ default: m.InsightsPage })));
const PersonPage = lazy(() => import("./pages/PersonPage").then((m) => ({ default: m.PersonPage })));
const LetterPage = lazy(() => import("./pages/LetterPage").then((m) => ({ default: m.LetterPage })));
const SettingsPage = lazy(() => import("./pages/SettingsPage").then((m) => ({ default: m.SettingsPage })));
const LandingPage = lazy(() => import("./pages/LandingPage").then((m) => ({ default: m.LandingPage })));

const LoadingFallback: React.FC = () => (
  <div className="py-16 text-center text-sm" style={{ color: "var(--ink-faint)" }}>
    Loading…
  </div>
);

/** Single fixed inline-SVG paper grain overlay (CSP-safe, pointer-events: none). */
const PaperGrain: React.FC = () => (
  <svg className="paper-grain-overlay" aria-hidden="true" focusable="false">
    <filter id="aajCottonGrain">
      <feTurbulence type="fractalNoise" baseFrequency="0.82" numOctaves="3" stitchTiles="stitch" />
      <feColorMatrix type="saturate" values="0" />
    </filter>
    <rect width="100%" height="100%" filter="url(#aajCottonGrain)" />
  </svg>
);

const AajRouter: React.FC = () => {
  const { route } = useAaj();
  const isLanding =
    typeof window !== "undefined" &&
    (window.location.pathname === "/landing" || window.location.pathname === "/landing.html");

  if (isLanding) {
    return (
      <>
        <PaperGrain />
        <Suspense fallback={<LoadingFallback />}>
          <LandingPage />
        </Suspense>
      </>
    );
  }

  return (
    <>
      <PaperGrain />
      <AppShell>
        <Suspense fallback={<LoadingFallback />}>
          {route === "today" && <TodayPage />}
          {route === "calendar" && <CalendarPage />}
          {route === "insights" && <InsightsPage />}
          {route === "person" && <PersonPage />}
          {route === "letter" && <LetterPage />}
          {route === "settings" && <SettingsPage />}
        </Suspense>
      </AppShell>
      <EntryDetailModal />
      <PrivacyModal />
      <div id="printArea" className="print-area" aria-hidden="true" />
    </>
  );
};

export const App: React.FC = () => (
  <MotionConfig reducedMotion="user">
    <AajProvider>
      <AajRouter />
    </AajProvider>
  </MotionConfig>
);

export default App;
