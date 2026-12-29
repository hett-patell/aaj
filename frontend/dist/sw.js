"use strict";
/* Aaj offline shell. The build adds a content hash to VERSION and fills in
   BUILD_ASSETS (see vite.config.ts), so every deploy replaces the old shell.
   API calls are never cached (diary data must stay fresh/private);
   navigations are network-first. */
const VERSION = "aaj-20261228-v20-5fc3abf3";
const BUILD_ASSETS = [
  "./assets/CalendarPage-DYFKXf9r.js",
  "./assets/DiaryApp-DlMtg4XS.js",
  "./assets/InsightsPage-e0cfDSH_.js",
  "./assets/LandingPage-B2inJSdF.css",
  "./assets/LandingPage-C31Bl4-G.js",
  "./assets/LetterPage-BwwdqWuj.js",
  "./assets/PersonPage-CgNKoxqu.js",
  "./assets/SettingsPage-DuEAYgPw.js",
  "./assets/bn-B3JRMHzq.js",
  "./assets/drag-measure-CFLjBknP.js",
  "./assets/gu-D_L7OiK6.js",
  "./assets/hi-Bxv9Y4_p.js",
  "./assets/icons-D3Phi9m1.js",
  "./assets/index-DcSr8sa5.css",
  "./assets/index-e18n3L35.js",
  "./assets/kn-uup_IQWM.js",
  "./assets/layout-fetched-Bl6hu3fW.js",
  "./assets/measure-BNbqLRHm.js",
  "./assets/memoryLens-4SyN70jp.js",
  "./assets/ml-BtDd_1Ht.js",
  "./assets/mr-uW0EumPg.js",
  "./assets/od-CTyceIvC.js",
  "./assets/pa-DGOHbc1H.js",
  "./assets/react-D3pa7RM3.js",
  "./assets/shareCard-Bh4nofKT.js",
  "./assets/ta-uGq1s7BE.js",
  "./assets/te-BXH-A82r.js",
  "./assets/useTheme-CGEWYWtO.js"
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

// A worker may share its origin with other apps. CacheStorage is origin-wide,
// so own only versioned Aaj shells, never arbitrary responses or diary data.
const IS_AAJ_SHELL = /^aaj-\d{8}-v\d+(?:-[0-9a-f]{8})?$/;
const PUBLIC_FILES = new Set([...CORE_SHELL, ...OPTIONAL_ICONS, ...BUILD_ASSETS].map(path => new URL(path, self.registration.scope).href));
const NAV_PATHS = new Set(["/", "/index.html", "/landing", "/landing.html"]);

self.addEventListener("install", e => {
  e.waitUntil(caches.open(VERSION).then(async cache => {
    // Install one complete release before activation. Do not fill an old shell
    // from newer HTML during fetch: the matching JS may not exist offline.
    const reload = path => new Request(path, {cache: "reload"});
    await cache.addAll([...CORE_SHELL, ...BUILD_ASSETS].map(reload));
    await Promise.allSettled(OPTIONAL_ICONS.map(path => cache.add(reload(path))));
    await self.skipWaiting();
  }));
});

self.addEventListener("activate", e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(key => key !== VERSION && IS_AAJ_SHELL.test(key))
      .map(key => caches.delete(key))))
    .then(() => self.clients.claim()));
});

self.addEventListener("fetch", e => {
  const request = e.request;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin ||
      url.pathname === "/api" || url.pathname.startsWith("/api/") || url.pathname === "/health") return;

  if (request.mode === "navigate") {
    if (!NAV_PATHS.has(url.pathname)) return;
    e.respondWith(fetch(request).catch(async () => {
      const cache = await caches.open(VERSION);
      return (await cache.match("./index.html")) || Response.error();
    }));
    return;
  }
  if (!PUBLIC_FILES.has(url.href)) return;
  // This release already installed its shell and hashed chunks as a unit.
  // Misses (e.g. optional icons) can use the network without mutating it.
  e.respondWith(caches.open(VERSION).then(async cache => (await cache.match(request)) || fetch(request)));
});

self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  e.waitUntil(clients.matchAll({ type: "window" }).then((list) => {
    if (list.length) return list[0].focus();
    return clients.openWindow("./#/today");
  }));
});
