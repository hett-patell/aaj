"use strict";
/* Aaj offline shell. The build adds a content hash to VERSION and fills in
   BUILD_ASSETS (see vite.config.ts), so every deploy replaces the old shell.
   API calls are never cached (diary data must stay fresh/private);
   navigations are network-first. */
const VERSION = "aaj-20261228-v20-b09ba7fe";
const BUILD_ASSETS = [
  "./assets/CalendarPage-BBPDwpwX.js",
  "./assets/DiaryApp-CIb-UDV7.js",
  "./assets/InsightsPage-BSFYyAG-.js",
  "./assets/LandingPage-B2inJSdF.css",
  "./assets/LandingPage-yJRVBGSp.js",
  "./assets/LetterPage-CgmJ42sB.js",
  "./assets/PersonPage-eNpIIDfh.js",
  "./assets/SettingsPage-C1usVltL.js",
  "./assets/bn-BdYAiWFC.js",
  "./assets/drag-measure-DVV8PSeY.js",
  "./assets/gu-BNw81rjg.js",
  "./assets/hi-BA1VIt4T.js",
  "./assets/icons-D3Phi9m1.js",
  "./assets/index-Bu1tM_HS.css",
  "./assets/index-CWLWzH57.js",
  "./assets/kn-DcpCIMhC.js",
  "./assets/layout-fetched-B2W5OPnR.js",
  "./assets/measure-DEEzi5Vn.js",
  "./assets/memoryLens-m48zA7QS.js",
  "./assets/ml-BLxj-6ay.js",
  "./assets/mr-CRMogtIp.js",
  "./assets/od-7kaHVt_2.js",
  "./assets/pa-ByYB1Zik.js",
  "./assets/react-D3pa7RM3.js",
  "./assets/shareCard-Bb4LkJPl.js",
  "./assets/ta-CnK-y-_C.js",
  "./assets/te-ker4iY2-.js",
  "./assets/useTheme-CxD1IlfE.js"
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
