"use strict";
/* Pre-paint theme & language initialisation to prevent FOUC while
   keeping a strict script-src 'self' Content-Security-Policy. */
(function () {
  var root = document.documentElement;
  try {
    var pref = JSON.parse(localStorage.getItem("aaj_theme") || '"auto"');
    var dark = pref === "dark" || (pref !== "light" &&
      window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches);
    root.dataset.theme = dark ? "dark" : "light";
    root.dataset.themePref = pref;
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", dark ? "#101812" : "#FAF6EE");
  } catch (e) {
    root.dataset.theme = "light";
  }
  try {
    var lang = JSON.parse(localStorage.getItem("aaj_lang") || localStorage.getItem("bol_lang") || '"en"');
    if (["en","gu","mr","bn","ta","te","kn","ml","pa","od"].indexOf(lang) < 0) lang = "en";
    root.lang = lang === "od" ? "or" : lang;
    root.dataset.lang = lang;
    if (lang !== "en") {
      root.classList.add("i18n-pending");
      setTimeout(function () { root.classList.remove("i18n-pending"); }, 350);
    }
  } catch (e) {
    root.lang = "en";
    root.dataset.lang = "en";
  }
})();
