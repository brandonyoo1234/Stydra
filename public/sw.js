/*
 * Stydra service worker — conservative by design.
 *
 * Strategy:
 *  - Navigations (HTML): network-first, falling back to /offline when the
 *    network is unreachable. Pages are NEVER served from cache when online,
 *    so a deploy is always picked up immediately.
 *  - /_next/static/* (content-hashed, immutable) and app icons: cache-first,
 *    keyed on the path so a cache-busting query can't multiply the entry.
 *  - Everything else (API calls, Supabase, POSTs): untouched — straight to
 *    the network.
 *
 * Bump CACHE_VERSION to invalidate old caches on deploy of this file.
 */
const CACHE_VERSION = "stydra-sw-v2";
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
    // Keyed on the path alone. A query string here is a cache-busting tag, not
    // a different file — the theme favicon carries one so a theme switch gets
    // re-read — and keying on the full URL stored another copy of the same PNG
    // for every tag ever issued. That grows until the origin's storage quota
    // gives out, and the first thing it takes with it is the offline page.
    const key = url.origin + url.pathname;
    event.respondWith(
      caches.match(key).then(
        (cached) =>
          cached ??
          fetch(request).then((res) => {
            if (res.ok) {
              const copy = res.clone();
              // Storage can refuse. That's a slower app, not a broken one, and
              // an unhandled rejection in here is noise in every user's console.
              caches
                .open(CACHE_VERSION)
                .then((cache) => cache.put(key, copy))
                .catch(() => {});
            }
            return res;
          })
      )
    );
  }
});
