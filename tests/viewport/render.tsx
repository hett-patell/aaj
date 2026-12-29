import React from "../../frontend/node_modules/react";
import { renderToStaticMarkup } from "../../frontend/node_modules/react-dom/server";
import { MotionConfig } from "../../frontend/node_modules/motion/react";
import assert from "node:assert/strict";
import { AajProvider } from "../../frontend/src/context/AajContext";
import { AppShell } from "../../frontend/src/components/AppShell";
import { TodayPage } from "../../frontend/src/pages/TodayPage";
import { CalendarPage } from "../../frontend/src/pages/CalendarPage";
import { InsightsPage } from "../../frontend/src/pages/InsightsPage";
import { LetterPage } from "../../frontend/src/pages/LetterPage";
import { SettingsPage } from "../../frontend/src/pages/SettingsPage";
import { LandingPage } from "../../frontend/src/pages/LandingPage";
import { loadLang, translate, UI_LANGS } from "../../frontend/src/data/i18n";

// Give client-only external stores an inert server snapshot.
const store = React.useSyncExternalStore;
React.useSyncExternalStore = (subscribe, read, serverRead) => store(subscribe, read, serverRead ?? read);
const memory = new Map<string,string>();
Object.defineProperty(globalThis, "localStorage", { value:{
  getItem:(key:string) => memory.get(key) ?? null, setItem:(key:string,v:string) => memory.set(key,v), removeItem:(key:string) => memory.delete(key)
}});
Object.defineProperty(globalThis, "window", { value:{
  addEventListener() {}, removeEventListener() {}, location:{ hash:"", pathname:"/" }, matchMedia:()=>({matches:false}), localStorage:globalThis.localStorage,
} });
Object.defineProperty(globalThis, "fetch", { value:()=>{ throw new Error("Fixture attempted a network call"); } });
const pages = { today: TodayPage, calendar: CalendarPage, insights: InsightsPage, letter: LetterPage, settings: SettingsPage };
async function verify() {
  for (const lang of UI_LANGS) {
    await loadLang(lang);
    memory.set("aaj_lang", JSON.stringify(lang));
    for (const theme of ["light","dark"]) {
      memory.set("aaj_theme", JSON.stringify(theme));
      for (const [route, Page] of Object.entries(pages)) {
        window.location.hash = "#" + route;
        const html=renderToStaticMarkup(<MotionConfig isStatic><AajProvider><AppShell><Page/></AppShell></AajProvider></MotionConfig>);
        assert.match(html, /id="main" tabindex="-1"/, route);
        assert.ok(html.includes(translate(lang,"navCalendar")), route);
        assert.ok(html.includes('aria-current="page"'), route);
        if(route==="calendar") {
          assert.ok(html.includes(`aria-label="${translate(lang,"calPrev")}"`),lang);
        }
        if(route==="settings"){
          assert.match(html, /<input(?=[^>]*id="deviceRecoveryCode")(?=[^>]*type="password")[^>]*>/);
          assert.ok(html.includes(`aria-label="${translate(lang,"recoveryShow")}"`),lang);
          assert.ok(html.includes(`aria-label="${translate(lang,"recoveryImportPh")}"`),lang);
          assert.ok(html.includes("hett-patell/aaj"));
        }
      }
    }
  }
  for(const theme of ["light","dark"]) {
    memory.set("aaj_theme",JSON.stringify(theme));
    const html=renderToStaticMarkup(<LandingPage />);
    assert.ok(html.includes(`/logo-nav-${theme}.svg`));
    assert.ok(html.includes('id="sample-ask"')&&html.includes('id="sample-letter"'));
  }
  console.log("110 actual localized diary route renders and 2 landing themes passed.");
}
verify().catch(e=>{console.error(e); process.exitCode=1});
