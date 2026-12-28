import React, { Suspense, lazy } from "react";
import { MotionConfig } from "motion/react";
import { AajProvider, useAaj } from "./context/AajContext";
import { AppShell } from "./components/AppShell";
import { EntryDetailModal } from "./components/EntryDetailModal";
import { ErrorBoundary } from "./components/ErrorBoundary";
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
  const { route, t } = useAaj();
  return (
    <>
      <PaperGrain />
      <AppShell>
        <ErrorBoundary resetKey={route} message={t("genericError")} reloadLabel={t("retry")}>
          <Suspense fallback={<LoadingFallback />}>
            {route === "today" && <TodayPage />}
            {route === "calendar" && <CalendarPage />}
            {route === "insights" && <InsightsPage />}
            {route === "person" && <PersonPage />}
            {route === "letter" && <LetterPage />}
            {route === "settings" && <SettingsPage />}
          </Suspense>
        </ErrorBoundary>
      </AppShell>
      <EntryDetailModal />
      <PrivacyModal />
    </>
  );
};

/** The landing page sits outside the provider: just visiting it must not create a diary. */
const Landing: React.FC = () => (
  <>
    <PaperGrain />
    <ErrorBoundary message="This page could not load. Check your connection and try again." reloadLabel="Reload">
      <Suspense fallback={<LoadingFallback />}>
        <LandingPage />
      </Suspense>
    </ErrorBoundary>
  </>
);

export const App: React.FC<{ landing?: boolean }> = ({ landing = false }) => (
  <MotionConfig reducedMotion="user">
    {landing ? (
      <Landing />
    ) : (
      <AajProvider>
        <AajRouter />
      </AajProvider>
    )}
  </MotionConfig>
);

export default App;
