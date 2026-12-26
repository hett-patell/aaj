"use strict";
/* Aaj offline shell. Bump VERSION with every deploy cache-bust so old
   shells are deleted on activate. API calls are never cached (diary
   data must stay fresh/private); navigations are network-first. */
const VERSION = "aaj-20261227-v11";
const CORE_SHELL = [
  "./",
  "./index.html",
  "./boot.js?v=20261227-v11",
  "./styles.css?v=20261227-v11",
  "./app.js?v=20261227-v11",
  "./logo-nav.png?v=20261227-v11",
  "./logo.png?v=20261227-v11",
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
      await cache.addAll(CORE_SHELL);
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
    e.respondWith(fetch(e.request).catch(() => caches.match("./index.html")));
    return;
  }
  const versioned = url.search.includes("v=");
  const store = (res) => {
    if (res.ok) {
      const copy = res.clone();
      caches.open(VERSION).then((c) => c.put(e.request, copy));
    }
    return res;
  };
  if (versioned) {
    /* immutable per deploy: cache-first is safe */
    e.respondWith(caches.match(e.request).then((hit) => hit || fetch(e.request).then(store)));
  } else {
    /* manifest/icons/sw-adjacent: network-first, cache fallback */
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
