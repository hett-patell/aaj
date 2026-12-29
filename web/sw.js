"use strict";
/* Aaj offline shell. Bump VERSION with every deploy cache-bust so old
   shells are deleted on activate. API calls are never cached (diary
   data must stay fresh/private); navigations are network-first. */
const VERSION = "aaj-20261229-v17";
const CORE_SHELL = [
  "./",
  "./index.html",
  "./landing.html",
  "./landing.css?v=20261229-v17",
  "./landing.js?v=20261229-v17",
  "./boot.js?v=20261229-v17",
  "./styles.css?v=20261229-v17",
  "./app.js?v=20261229-v17",
  "./logo-nav.png?v=20261229-v17",
  "./logo.png?v=20261229-v17",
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
const PUBLIC_FILES = new Set([...CORE_SHELL, ...OPTIONAL_ICONS].map(path => new URL(path, self.registration.scope).href));
const NAV_PATHS = new Set(["/", "/index.html", "/landing", "/landing.html"]);

self.addEventListener("install", e => {
  e.waitUntil(caches.open(VERSION).then(async cache => {
    // Install one complete release before activation. Do not fill an old shell
    // from newer HTML during fetch: the matching JS may not exist offline.
    const reload = path => new Request(path, {cache: "reload"});
    await cache.addAll(CORE_SHELL.map(reload));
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
      return (await cache.match(url.pathname.startsWith("/landing") ? "./landing.html" : "./index.html")) || Response.error();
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
