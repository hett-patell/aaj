"use strict";
/* Aaj offline shell. The build adds a content hash to VERSION and fills in
   BUILD_ASSETS (see vite.config.ts), so every deploy replaces the old shell.
   API calls are never cached (diary data must stay fresh/private);
   navigations are network-first. */
const VERSION = "aaj-20261228-v20-a3b18dd3";
const BUILD_ASSETS = [
  "./assets/CalendarPage-B_t5LZRl.js",
  "./assets/InsightsPage-CRBszktc.js",
  "./assets/LandingPage-D1igRxIo.js",
  "./assets/LetterPage-Bi0NvUVz.js",
  "./assets/PersonPage-x-QsGJA9.js",
  "./assets/SettingsPage-DwiTADiJ.js",
  "./assets/SpotlightCard-CZrZ4dhw.js",
  "./assets/bn-BVTM_eGi.js",
  "./assets/drag-measure-B-JB8NgL.js",
  "./assets/gu-Cy-c-z2g.js",
  "./assets/hi-BSxuYkPs.js",
  "./assets/icons-w89HLWBq.js",
  "./assets/index-Ctw4Zvb5.js",
  "./assets/index-DGAzbIRL.css",
  "./assets/kn-DBDBB5KV.js",
  "./assets/layout-fetched-BXcMvpHG.js",
  "./assets/measure-Bm8QZ2dz.js",
  "./assets/ml-ClwswJJu.js",
  "./assets/mr-BJ_w4ozN.js",
  "./assets/od-j7fU_PTB.js",
  "./assets/pa-CaPJCzwb.js",
  "./assets/react-lhHpFJek.js",
  "./assets/ta-Zj0T-yEs.js",
  "./assets/te-BKTLYErC.js"
];
const CORE_SHELL = [
  "./",
  "./index.html",
  "./boot.js?v=20261228-v20",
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
