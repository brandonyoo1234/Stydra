/*
 * Stydra service worker — conservative by design.
 *
 * Strategy:
 *  - Navigations (HTML): network-first, falling back to /offline when the
 *    network is unreachable. Pages are NEVER served from cache when online,
 *    so a deploy is always picked up immediately.
 *  - /_next/static/* (content-hashed, immutable) and app icons: cache-first.
 *  - Everything else (API calls, Supabase, POSTs): untouched — straight to
 *    the network.
 *
 * Bump CACHE_VERSION to invalidate old caches on deploy of this file.
 */
const CACHE_VERSION = "stydra-sw-v1";
const OFFLINE_URL = "/offline";
const PRECACHE = [OFFLINE_URL, "/icon-192.png", "/logo.png"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_VERSION)
      .then((cache) => cache.addAll(PRECACHE))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return; // Supabase, LS, etc.
  if (url.pathname.startsWith("/api/")) return;

  // Page navigations: network-first with offline fallback
  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request).catch(async () => {
        const cached = await caches.match(OFFLINE_URL);
        return cached ?? Response.error();
      })
    );
    return;
  }

  // Immutable build assets + icons: cache-first
  const isImmutable =
    url.pathname.startsWith("/_next/static/") ||
    /^\/(icon-|logo).*\.png$/.test(url.pathname);
  if (isImmutable) {
    event.respondWith(
      caches.match(request).then(
        (cached) =>
          cached ??
          fetch(request).then((res) => {
            if (res.ok) {
              const copy = res.clone();
              caches.open(CACHE_VERSION).then((cache) => cache.put(request, copy));
            }
            return res;
          })
      )
    );
  }
});
