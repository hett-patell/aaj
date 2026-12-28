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
  // Load only the active script's fonts, plus Gujarati, which diary text often uses.
  // The app calls this again when the language changes.
  var DEVANAGARI = "Noto+Serif+Devanagari:wght@400;500;600;700&family=Noto+Sans+Devanagari:wght@400;500;600;700";
  var GUJARATI = "Noto+Serif+Gujarati:wght@400;500;600;700&family=Hind+Vadodara:wght@400;500;600;700";
  var families = {
    hi: DEVANAGARI,
    mr: DEVANAGARI,
    bn: "Noto+Sans+Bengali:wght@400;600;700",
    ta: "Noto+Sans+Tamil:wght@400;600;700",
    te: "Noto+Sans+Telugu:wght@400;600;700",
    kn: "Noto+Sans+Kannada:wght@400;600;700",
    ml: "Noto+Sans+Malayalam:wght@400;600;700",
    pa: "Noto+Sans+Gurmukhi:wght@400;600;700",
    od: "Noto+Sans+Oriya:wght@400;600;700"
  };
  var requested = {};
  window.aajLoadFonts = function (code) {
    [GUJARATI, families[code]].forEach(function (family) {
      if (!family || requested[family]) return;
      requested[family] = true;
      var link = document.createElement("link");
      link.rel = "stylesheet";
      link.href = "https://fonts.googleapis.com/css2?family=" + family + "&display=swap";
      document.head.appendChild(link);
    });
  };
  try {
    var lang = JSON.parse(localStorage.getItem("aaj_lang") || localStorage.getItem("bol_lang") || '"en"');
    if (["en","gu","hi","mr","bn","ta","te","kn","ml","pa","od"].indexOf(lang) < 0) lang = "en";
    root.lang = lang === "od" ? "or" : lang;
    root.dataset.lang = lang;
    window.aajLoadFonts(lang);
  } catch (e) {
    root.lang = "en";
  }
})();
