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
    var shifted = new Date(Date.now() + 5.5 * 60 * 60 * 1000);
    var h = shifted.getUTCHours();
    root.dataset.time = h >= 4 && h < 12 ? "morning" : h >= 12 && h < 17 ? "afternoon" : h >= 17 && h < 21 ? "evening" : "night";
  } catch (e) {
    root.dataset.time = "morning";
  }
  try {
    var lang = JSON.parse(localStorage.getItem("aaj_lang") || localStorage.getItem("bol_lang") || '"en"');
    if (["en","gu","mr","bn","ta","te","kn","ml","pa","od"].indexOf(lang) < 0) lang = "en";
    root.lang = lang === "od" ? "or" : lang;
    root.dataset.lang = lang;
  } catch (e) {
    root.lang = "en";
  }
})();
