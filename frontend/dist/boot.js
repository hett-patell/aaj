"use strict";
/* Pre-paint theme, time-of-day sunlight, & language initialisation to prevent FOUC
   while keeping a strict script-src 'self' Content-Security-Policy. */
(function () {
  var root = document.documentElement;
  try {
    var pref = JSON.parse(localStorage.getItem("aaj_theme") || '"auto"');
    var dark = pref === "dark" || (pref !== "light" &&
      window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches);
    root.dataset.theme = dark ? "dark" : "light";
    root.dataset.themePref = pref;
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", dark ? "#120F0D" : "#F3ECE1");
  } catch (e) {
    root.dataset.theme = "light";
  }
  try {
    var h = new Date().getHours();
    root.dataset.time = h >= 4 && h < 12 ? "morning" : h >= 12 && h < 17 ? "afternoon" : h >= 17 && h < 21 ? "evening" : "night";
  } catch (e) {
    root.dataset.time = "morning";
  }
  try {
    var lang = JSON.parse(localStorage.getItem("aaj_lang") || localStorage.getItem("bol_lang") || '"en"');
    if (["en","gu","mr","bn","ta","te","kn","ml","pa","od"].indexOf(lang) < 0) lang = "en";
    root.lang = lang === "od" ? "or" : lang;
    root.dataset.lang = lang;
    // Lazy-load only the active script's font families (plus Gujarati/Devanagari
    // diary content is common, so include those two serif/sans pairs).
    var families = {
      gu: "Noto+Serif+Gujarati:wght@400;500;600;700&family=Hind+Vadodara:wght@400;500;600;700",
      mr: "Noto+Serif+Devanagari:wght@400;500;600;700&family=Noto+Sans+Devanagari:wght@400;500;600;700",
      bn: "Noto+Sans+Bengali:wght@400;600;700",
      ta: "Noto+Sans+Tamil:wght@400;600;700",
      te: "Noto+Sans+Telugu:wght@400;600;700",
      kn: "Noto+Sans+Kannada:wght@400;600;700",
      ml: "Noto+Sans+Malayalam:wght@400;600;700",
      pa: "Noto+Sans+Gurmukhi:wght@400;600;700",
      od: "Noto+Sans+Oriya:wght@400;600;700"
    };
    var extra = families[lang] ? (lang === "gu" ? families.gu : families[lang] + "&family=" + families.gu) : families.gu;
    var link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = "https://fonts.googleapis.com/css2?family=" + extra + "&display=swap";
    document.head.appendChild(link);
  } catch (e) {
    root.lang = "en";
  }
})();
