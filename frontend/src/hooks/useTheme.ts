import { useCallback, useEffect, useState } from "react";
import type { ThemePref } from "../types/aaj";
import { getStoredTheme, saveJSON } from "../utils/storage";
import { greetingKey } from "../utils/dates";

const TIME_OF_DAY = {
  greetMorning: "morning",
  greetAfternoon: "afternoon",
  greetEvening: "evening",
  greetNight: "night",
} as const;

/** Theme preference, kept in sync with <html> data attributes. Needs no diary, so /landing can use it. */
export function useTheme(): {
  themePref: ThemePref;
  resolvedTheme: "light" | "dark";
  cycleTheme: () => void;
} {
  const [themePref, setThemePref] = useState<ThemePref>(getStoredTheme);
  const [systemDark, setSystemDark] = useState<boolean>(
    () => typeof window !== "undefined" && window.matchMedia?.("(prefers-color-scheme: dark)").matches
  );
  const resolvedTheme: "light" | "dark" =
    themePref === "dark" || (themePref === "auto" && systemDark) ? "dark" : "light";

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = resolvedTheme;
    root.dataset.themePref = themePref;
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", resolvedTheme === "dark" ? "#120F0D" : "#F3ECE1");
    saveJSON("aaj_theme", themePref);
  }, [resolvedTheme, themePref]);

  // Subtle time-of-day sunlight shift
  useEffect(() => {
    const applyTime = () => {
      document.documentElement.dataset.time = TIME_OF_DAY[greetingKey()];
    };
    applyTime();
    const id = window.setInterval(applyTime, 10 * 60 * 1000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    const mq = window.matchMedia?.("(prefers-color-scheme: dark)");
    if (!mq) return;
    const onChange = (e: MediaQueryListEvent) => setSystemDark(e.matches);
    mq.addEventListener?.("change", onChange);
    return () => mq.removeEventListener?.("change", onChange);
  }, []);

  const cycleTheme = useCallback(() => {
    setThemePref((prev) => (prev === "auto" ? "dark" : prev === "dark" ? "light" : "auto"));
  }, []);

  return { themePref, resolvedTheme, cycleTheme };
}
