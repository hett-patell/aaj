"use strict";
/* Aaj offline shell. The build adds a content hash to VERSION and fills in
   BUILD_ASSETS (see vite.config.ts), so every deploy replaces the old shell.
   API calls are never cached (diary data must stay fresh/private);
   navigations are network-first. */
const VERSION = "aaj-20261228-v20-28b4ca6f";
const BUILD_ASSETS = [
  "./assets/CalendarPage-BJeL709y.js",
  "./assets/DiaryApp-DRO5d7Hq.js",
  "./assets/InsightsPage-BAKaot1a.js",
  "./assets/LandingPage-B2inJSdF.css",
  "./assets/LandingPage-BugDwJTv.js",
  "./assets/LetterPage-ppduPgHz.js",
  "./assets/PersonPage-DCcBWEkY.js",
  "./assets/SettingsPage-D8U138SM.js",
  "./assets/bn-CjVrc92X.js",
  "./assets/drag-measure-Bq6AAuAL.js",
  "./assets/gu-B0nYyo5c.js",
  "./assets/hi-DA2O3t-8.js",
  "./assets/icons-D3Phi9m1.js",
  "./assets/index-CnE7uTW7.css",
  "./assets/index-Dm6O3Qoo.js",
  "./assets/kn-BpIywmbM.js",
  "./assets/layout-fetched-CaNGX6Ca.js",
  "./assets/measure-BWJIJlbf.js",
  "./assets/memoryLens-BoaURmeH.js",
  "./assets/ml-DfGWA05m.js",
  "./assets/mr-Dn5oHPm5.js",
  "./assets/od-YQ08qXdl.js",
  "./assets/pa-DhSe8WcG.js",
  "./assets/react-D3pa7RM3.js",
  "./assets/shareCard-BLWRku0p.js",
  "./assets/ta-BmxIn4FN.js",
  "./assets/te-Bhu52BcO.js",
  "./assets/useTheme-caT0dTN0.js"
];
const CORE_SHELL = [
  "./",
  "./index.html",
  "./boot.js?v=20261228-v20",
  "./logo-mark-light.svg",
  "./logo-mark-dark.svg",
  "./logo-nav-light.svg",
  "./logo-nav-dark.svg",
  "./logo-nav.png",
  "./logo.png",
  "./manifest.webmanifest",
  "./icon.svg",
];
const OPTIONAL_ICONS = [
  "./icon-192.png",
  "./icon-512.png",
  "./icon-maskable-512.png",
];

self.addEventListener("install", (e) => {
  e.waitUntil(
    caches.open(VERSION).then(async (cache) => {
      // "reload" skips the HTTP cache, which could still hold the previous index.html.
      await cache.addAll(CORE_SHELL.map((url) => new Request(url, { cache: "reload" })));
      await cache.addAll(BUILD_ASSETS);
      await Promise.allSettled(OPTIONAL_ICONS.map((url) => cache.add(url)));
    }).then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/api/") || url.pathname === "/health") return;
  if (e.request.mode === "navigate") {
    e.respondWith(
      fetch(e.request)
        .then((res) => {
          // Every page is the same index.html; keep the newest for offline use.
          if (res.ok && (res.headers.get("content-type") || "").includes("text/html")) {
            const copy = res.clone();
            e.waitUntil(caches.open(VERSION).then((c) => c.put("./index.html", copy)));
          }
          return res;
        })
        .catch(() => caches.match("./index.html"))
    );
    return;
  }
  const hashed = url.pathname.startsWith("/assets/") || url.search.includes("v=");
  const store = (res) => {
    if (res.ok) {
      const copy = res.clone();
      caches.open(VERSION).then((c) => c.put(e.request, copy));
    }
    return res;
  };
  if (hashed) {
    e.respondWith(caches.match(e.request).then((hit) => hit || fetch(e.request).then(store)));
  } else {
    e.respondWith(fetch(e.request).then(store).catch(() => caches.match(e.request)));
  }
});

self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  e.waitUntil(clients.matchAll({ type: "window" }).then((list) => {
    if (list.length) return list[0].focus();
    return clients.openWindow("./#/today");
  }));
});
