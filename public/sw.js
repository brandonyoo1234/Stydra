/*
 * Stydra service worker — conservative by design.
 *
 * Strategy:
 *  - Navigations (HTML): network-first, falling back to /offline when the
 *    network is unreachable. Pages are NEVER served from cache when online,
 *    so a deploy is always picked up immediately.
 *  - /_next/static/* : content-hashed and immutable, so cache-first. A new
 *    build gives every changed chunk a new path; nothing here can go stale.
 *  - Icons and logos: stale-while-revalidate. These live at fixed paths, so
 *    cache-first with no revalidation meant that replacing the logo reached
 *    nobody who had already loaded the old one — not on a reload, not on a
 *    deploy, not ever, short of a CACHE_VERSION bump somebody remembered.
 *  - Everything else (API calls, Supabase, POSTs): untouched — straight to
 *    the network.
 *
 * Bump CACHE_VERSION to invalidate old caches on deploy of this file.
 */
const CACHE_VERSION = "stydra-sw-v3";
const OFFLINE_URL = "/offline";
/*
 * What an install fetches before anything else happens: the offline page and
 * nothing it does not draw. It used to carry /icon-192.png and /logo.png as
 * well, 122 KB fetched on every first visit, and /offline draws neither — its
 * HTML names /logo.png only as the apple-touch-icon, which a browser reads
 * when someone adds the site to a home screen, not to paint the page. Both are
 * still cached, by the icon rule below, the first time a page asks for them.
 * Not a CACHE_VERSION change: nothing already cached is wrong, and an install
 * on the old list keeps two icons it will revalidate anyway.
 */
const PRECACHE = [OFFLINE_URL];

/*
 * A ceiling on stored assets.
 *
 * Every deploy hands out a fresh set of content-hashed chunk paths, and the
 * old set stays cached under its own paths forever — nothing ever requests
 * them again, so nothing ever evicts them. Twenty deploys is twenty builds
 * held on a student's phone. Eventually the origin's storage quota refuses a
 * write, and the casualty is whatever was being added at the time: on a bad
 * day, the offline page this whole file exists to serve.
 *
 * A few hundred entries is far more than one build of this app needs, and
 * small enough that the browser never has to make the choice for us.
 */
const MAX_ENTRIES = 150;

/** The precached paths, which must survive eviction — offline is the point. */
function isPinned(request) {
  try {
    return PRECACHE.includes(new URL(request.url).pathname);
  } catch {
    return false;
  }
}

/**
 * The build files the cached offline page names: its stylesheet and scripts.
 *
 * The page is a document like any other, and what it names it needs. Its
 * styles, the scripts that put the tab bar and the reader's language around
 * it, and the one small script that puts its own two lines into that language
 * all live under /_next/static/, which the rule below only caches when a page
 * the worker already controls asks for them. The last of those is asked for by
 * no other page, so it was never there: the page could not say a word in
 * Korean to a reader whose every other screen was Korean. And a student whose
 * only visit was their first had none of them, the stylesheet included.
 *
 * So the install fetches what the page names (the browser has just downloaded
 * nearly all of it for the page that registered this worker, so these come out
 * of its HTTP cache), and `trim` keeps them: they are the first entries written
 * and would be the first evicted, and a deploy later nothing can fetch them
 * again. Read from the cached page each time rather than remembered, because a
 * worker is stopped and started between events and remembers nothing.
 */
async function offlinePageFiles(cache) {
  try {
    const page = await cache.match(OFFLINE_URL);
    if (!page) return [];
    const named = (await page.text()).match(/\/_next\/static\/[A-Za-z0-9_\-.~%\/]+\.(?:js|css)/g);
    return [...new Set(named ?? [])];
  } catch {
    return [];
  }
}

/**
 * Drop the oldest entries once the cache is over the ceiling.
 *
 * `cache.keys()` resolves in insertion order, so the front of the list is the
 * least recently *added* — for build assets that is exactly the oldest deploy
 * still hanging around.
 */
async function trim(cache) {
  const keys = await cache.keys();
  const over = keys.length - MAX_ENTRIES;
  if (over <= 0) return;
  const drawn = new Set((await offlinePageFiles(cache)).map((path) => self.location.origin + path));
  const evictable = keys.filter((request) => !isPinned(request) && !drawn.has(request.url));
  await Promise.all(evictable.slice(0, over).map((request) => cache.delete(request)));
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE_VERSION);
      // The offline page is the one thing that has to be there; without it
      // this worker offers nothing the network doesn't. Anything else put on
      // PRECACHE is a nicety, and `addAll` rejects as a unit — one 404 among
      // the icons it once held failed the whole install, and a failed install
      // leaves the previous worker in charge with nothing anywhere to say so.
      await cache.add(OFFLINE_URL);
      // What that page names, each on its own and none of them able to fail
      // the install: without one of these the reader gets a plainer page or
      // the app's own error screen, and without the worker they get nothing.
      // Stored under the key the build-asset rule below reads.
      await Promise.allSettled(
        (await offlinePageFiles(cache)).map(async (path) => {
          const key = self.location.origin + path;
          if (await cache.match(key)) return;
          const response = await fetch(path);
          if (response.ok) await cache.put(key, response);
        }),
      );
      await Promise.allSettled(
        PRECACHE.filter((path) => path !== OFFLINE_URL).map((path) => cache.add(path)),
      );
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(keys.filter((k) => k !== CACHE_VERSION).map((k) => caches.delete(k)));
      // Also prune within the current version: a long-lived install whose
      // CACHE_VERSION never changes is the case this ceiling exists for.
      await trim(await caches.open(CACHE_VERSION));
      await self.clients.claim();
    })(),
  );
});

/** Store a response copy under `key`, then keep the cache inside its ceiling. */
function store(key, response) {
  if (!response.ok) return;
  const copy = response.clone();
  // Storage can refuse. That's a slower app, not a broken one, and an
  // unhandled rejection in here is noise in every user's console.
  caches
    .open(CACHE_VERSION)
    .then(async (cache) => {
      await cache.put(key, copy);
      await trim(cache);
    })
    .catch(() => {});
}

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
      }),
    );
    return;
  }

  // Keyed on the path alone. A query string here is a cache-busting tag, not a
  // different file — the theme favicon carries one so a theme switch gets
  // re-read — and keying on the full URL stored another copy of the same PNG
  // for every tag ever issued.
  const key = url.origin + url.pathname;

  // Build assets: content-hashed, so whatever is cached under a path is what
  // that path means. Cache-first, and never revalidated.
  if (url.pathname.startsWith("/_next/static/")) {
    event.respondWith(
      caches.match(key, { cacheName: CACHE_VERSION }).then(
        (cached) =>
          cached ??
          fetch(request).then((res) => {
            store(key, res);
            return res;
          }),
      ),
    );
    return;
  }

  // Icons and logos: fixed paths whose contents can change. Answer from the
  // cache for speed and replace it in the background, so the next load is
  // current — under the old cache-first rule a new logo reached nobody who had
  // ever seen the old one.
  if (/^\/(icon-|logo).*\.(png|webp)$/.test(url.pathname)) {
    event.respondWith(
      caches.match(key, { cacheName: CACHE_VERSION }).then((cached) => {
        const fresh = fetch(request)
          .then((res) => {
            store(key, res);
            return res;
          })
          // Offline with nothing cached is a broken image, same as no worker.
          .catch(() => cached ?? Response.error());
        return cached ?? fresh;
      }),
    );
  }
});

/*
 * Push.
 *
 * Everything below is independent of the caching above — a push arrives with
 * no page open and no fetch in flight, and none of the cache helpers are
 * involved. It is here rather than in its own worker because a scope may only
 * have one, and /sw.js is the one this app registers.
 *
 * The rule the browser enforces: a push event MUST show a notification. Chrome
 * and Firefox both surface a "this site sent a background push" system
 * notification when one doesn't, and repeat offences cost the site its
 * permission. So every path out of the handler ends in showNotification,
 * including the ones where the payload was unreadable.
 */
const PUSH_FALLBACK = {
  title: "Stydra",
  body: "Your cards are ready",
  url: "/review",
};

/** The payload, or the fallback — never a throw, and never nothing shown. */
function pushPayload(event) {
  let data = null;
  try {
    data = event.data ? event.data.json() : null;
  } catch {
    // Not JSON. An old client, a test ping from a push service console, or a
    // future payload shape; all of them still owe the user a notification.
    data = null;
  }
  const d = data && typeof data === "object" ? data : {};
  return {
    title: typeof d.title === "string" && d.title ? d.title : PUSH_FALLBACK.title,
    body: typeof d.body === "string" && d.body ? d.body : PUSH_FALLBACK.body,
    url: typeof d.url === "string" && d.url ? d.url : PUSH_FALLBACK.url,
    // A tag collapses yesterday's unread reminder into today's rather than
    // stacking a column of them on the lock screen. See `renotify` below for
    // the half of that bargain this used to leave out.
    tag: typeof d.tag === "string" && d.tag ? d.tag : "stydra-reminder",
  };
}

self.addEventListener("push", (event) => {
  const p = pushPayload(event);
  event.waitUntil(
    self.registration.showNotification(p.title, {
      body: p.body,
      tag: p.tag,
      // Replacing a notification that shares a tag is silent by default: the
      // text on the lock screen changes and nothing else happens — no sound,
      // no vibration, no screen. So the collapse the tag buys was costing the
      // second night onward. A student who misses Monday's reminder gets
      // Tuesday's written quietly over the top of it, and Wednesday's over
      // that, and the channel that exists because the mail domain's
      // reputation is spent goes quiet exactly when it is needed most —
      // after the first nudge failed to land.
      //
      // Only meaningful with a tag, which `pushPayload` guarantees on every
      // path including the unreadable-payload fallback. Chromium and Android
      // honour it; Safari and Firefox ignore the field rather than reject the
      // call, so the worst case elsewhere is the behaviour we already had.
      renotify: true,
      icon: "/icon-192.png",
      badge: "/icon-192.png",
      data: { url: p.url },
    }),
  );
});

/** Same-origin only: the URL comes off the wire, and this opens it. */
function clickTarget(notification) {
  const data = notification && notification.data;
  // A string or nothing. `new URL(42, origin)` is a valid same-origin "/42",
  // which is a page this app does not have — the fallback is the honest answer
  // for anything that isn't a URL.
  const raw = data && typeof data.url === "string" && data.url ? data.url : PUSH_FALLBACK.url;
  try {
    const u = new URL(raw, self.location.origin);
    return u.origin === self.location.origin ? u.href : new URL(PUSH_FALLBACK.url, self.location.origin).href;
  } catch {
    return new URL(PUSH_FALLBACK.url, self.location.origin).href;
  }
}

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const href = clickTarget(event.notification);
  event.waitUntil(
    self.clients
      .matchAll({ type: "window", includeUncontrolled: true })
      .then((list) => {
        // Reuse a tab the student already has open rather than stacking a new
        // one on every reminder — and navigate it, because a focused tab
        // sitting on /dashboard is not the review they just tapped.
        for (const client of list) {
          if (client.url === href && "focus" in client) return client.focus();
        }
        const open = list.find((c) => "focus" in c);
        if (open && "navigate" in open) {
          return open.navigate(href).then((c) => (c && c.focus ? c.focus() : c));
        }
        return self.clients.openWindow(href);
      })
      .catch(() => self.clients.openWindow(href)),
  );
});

/*
 * The push service rotated this subscription out from under us.
 *
 * The new subscription has to reach the server, and this worker cannot send
 * it: /api/push/subscribe authenticates on a bearer token that lives in the
 * page, not here. So re-subscribe (which is the half only the worker can do)
 * and tell any open page to POST it. With no page open — the usual case, since
 * this fires in the background — nothing is lost: `syncPush` compares the live
 * endpoint against the last one it posted and re-posts on a mismatch. That
 * call is in app/loading-wrapper.tsx, the root client wrapper, so "every time
 * the app opens" is literally true; it was in a session-summary panel once,
 * and this sentence was a promise nothing kept.
 */
self.addEventListener("pushsubscriptionchange", (event) => {
  const old = event.oldSubscription;
  const options = (old && old.options) || null;
  event.waitUntil(
    (options
      ? self.registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: options.applicationServerKey,
        })
      : Promise.resolve(null)
    )
      .then(() => self.clients.matchAll({ type: "window", includeUncontrolled: true }))
      .then((list) => {
        for (const client of list) client.postMessage({ type: "stydra-push-resubscribe" });
      })
      .catch(() => {}),
  );
});
