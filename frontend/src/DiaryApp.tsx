import React, { Suspense, lazy } from "react";
import { MotionConfig } from "motion/react";
import { AajProvider, useAaj } from "./context/AajContext";
import { AppShell } from "./components/AppShell";
import { EntryDetailModal } from "./components/EntryDetailModal";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { PrivacyModal } from "./components/PrivacyModal";
import { LoadingFallback } from "./components/AppFrame";
import { TodayPage } from "./pages/TodayPage";

const CalendarPage = lazy(() => import("./pages/CalendarPage").then((m) => ({ default: m.CalendarPage })));
const InsightsPage = lazy(() => import("./pages/InsightsPage").then((m) => ({ default: m.InsightsPage })));
const PersonPage = lazy(() => import("./pages/PersonPage").then((m) => ({ default: m.PersonPage })));
const LetterPage = lazy(() => import("./pages/LetterPage").then((m) => ({ default: m.LetterPage })));
const SettingsPage = lazy(() => import("./pages/SettingsPage").then((m) => ({ default: m.SettingsPage })));

const AajRouter: React.FC = () => {
  const { route, t } = useAaj();
  return (
    <>
      <AppShell>
        <ErrorBoundary resetKey={route} message={t("genericError")} reloadLabel={t("retry")}>
          <Suspense fallback={<LoadingFallback label={t("uiLoading")} />}>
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

export const DiaryApp: React.FC = () => (
  <MotionConfig reducedMotion="user">
    <AajProvider><AajRouter /></AajProvider>
  </MotionConfig>
);

export default DiaryApp;
