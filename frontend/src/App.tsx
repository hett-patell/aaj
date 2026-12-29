import React, { Suspense, lazy } from "react";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { LoadingFallback, PaperGrain } from "./components/AppFrame";

// A first-time visitor need not download the recorder, diary provider or motion.
const loadDiary = () => import("./DiaryApp");
const Diary = lazy(loadDiary);
const Landing = lazy(() => import("./pages/LandingPage").then((m) => ({ default: m.LandingPage })));
export const preloadDiary = () => { void loadDiary().catch(() => {}); };

export const App: React.FC<{ landing?: boolean }> = ({ landing = false }) => (
  <>
    <PaperGrain />
    <ErrorBoundary message="This page could not load. Check your connection and try again." reloadLabel="Reload">
      <Suspense fallback={<LoadingFallback />}>
        {landing ? <Landing /> : <Diary />}
      </Suspense>
    </ErrorBoundary>
  </>
);

export default App;
