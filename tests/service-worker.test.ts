/**
 * The offline cache, driven for real.
 *
 * public/sw.js is the only code in this app that outlives a deploy. It is
 * installed on a student's device, it keeps answering requests after the tab
 * that installed it is gone, and when it is wrong the cure is not a reload —
 * it's clearing site data, which nobody does. It also had no test of any kind,
 * because there is no service worker in `node --test`.
 *
 * So this file brings one: a small Cache Storage that behaves the way the spec
 * says (keys in insertion order, matched by request URL), a `self` that
 * collects the handlers, and events that record what was answered. The worker
 * source is then loaded and driven the way a browser drives it.
 *
 * Two defects prompted it. The cache had no ceiling, and every deploy adds a
 * whole new set of content-hashed chunk paths that nothing will ever request
 * again — twenty deploys is twenty builds sitting on a phone until the storage
 * quota refuses a write, and the write it refuses may well be the offline page.
 * And icons were cached first at fixed paths with no revalidation, so a new
 * logo reached nobody who had ever loaded the old one.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const ORIGIN = "https://stydra.app";
const SOURCE = readFileSync(join(import.meta.dirname, "..", "public", "sw.js"), "utf8");
const VERSION = /const CACHE_VERSION = "([^"]+)"/.exec(SOURCE)?.[1] ?? "";

// ── a Cache Storage small enough to read ──────────────────────────────────
type Body = { ok: boolean; body: string; clone: () => Body; text: () => Promise<string> };
type Req = string | { url: string };
type Fetcher = (request: Req) => Promise<Body>;

function res(body: string, ok = true): Body {
  const made: Body = { ok, body, clone: () => made, text: async () => body };
  return made;
}

class FakeCache {
  /** Insertion-ordered, like the real thing — `trim` depends on that. */
  entries = new Map<string, Body>();
  constructor(
    private origin: string,
    private fetch: Fetcher,
  ) {}

  private key(request: Req): string {
    return new URL(typeof request === "string" ? request : request.url, this.origin).href;
  }
  async put(request: Req, response: Body) {
    this.entries.set(this.key(request), response);
  }
  async match(request: Req) {
    return this.entries.get(this.key(request));
  }
  async keys() {
    return [...this.entries.keys()].map((url) => ({ url }));
  }
  async delete(request: Req) {
    return this.entries.delete(this.key(request));
  }
  async add(path: string) {
    const response = await this.fetch(path);
    if (!response.ok) throw new TypeError(`add failed: ${path}`);
    this.entries.set(this.key(path), response);
  }
  /** All or nothing, as the spec has it — the reason it isn't used any more. */
  async addAll(paths: string[]) {
    const responses = await Promise.all(paths.map((path) => this.fetch(path)));
    if (responses.some((response) => !response.ok)) throw new TypeError("addAll failed");
    paths.forEach((path, i) => this.entries.set(this.key(path), responses[i]));
  }
}

class FakeCacheStorage {
  caches = new Map<string, FakeCache>();
  constructor(
    private origin: string,
    private fetch: Fetcher,
  ) {}
  async open(name: string) {
    const existing = this.caches.get(name);
    if (existing) return existing;
    const created = new FakeCache(this.origin, this.fetch);
    this.caches.set(name, created);
    return created;
  }
  async keys() {
    return [...this.caches.keys()];
  }
  async delete(name: string) {
    return this.caches.delete(name);
  }
  async match(request: Req, options?: { cacheName?: string }) {
    const names = options?.cacheName ? [options.cacheName] : [...this.caches.keys()];
    for (const name of names) {
      const hit = await this.caches.get(name)?.match(request);
      if (hit) return hit;
    }
    return undefined;
  }
}

/** Let every promise chain the worker started off-event settle. */
const settle = () => new Promise((done) => setImmediate(done));

/** A worker loaded and wired up, ready to be installed and driven. */
function bootWorker(routes: Record<string, Body | "fail">) {
  const requested: string[] = [];
  const fetchImpl: Fetcher = async (request) => {
    const url = new URL(typeof request === "string" ? request : request.url, ORIGIN);
    requested.push(url.pathname + url.search);
    const route = routes[url.pathname];
    if (route === "fail" || route === undefined) throw new TypeError("offline");
    return route;
  };
  const cacheStorage = new FakeCacheStorage(ORIGIN, fetchImpl);

  const handlers: Record<string, (event: unknown) => void> = {};
  const flags = { claimed: false, skipped: false };
  // What the push half of the worker does to the outside world: it shows
  // notifications, it opens or steers windows, and it re-subscribes. None of
  // those touch the cache, so they are recorded separately.
  const notifications: { title: string; options: Record<string, unknown> }[] = [];
  const opened: string[] = [];
  const subscribed: unknown[] = [];
  let windows: FakeClient[] = [];
  const self = {
    location: { origin: ORIGIN },
    addEventListener: (name: string, fn: (event: unknown) => void) => {
      handlers[name] = fn;
    },
    skipWaiting: async () => {
      flags.skipped = true;
    },
    registration: {
      showNotification: async (title: string, options: Record<string, unknown>) => {
        notifications.push({ title, options });
      },
      pushManager: {
        subscribe: async (options: unknown) => {
          subscribed.push(options);
          return { endpoint: `${ORIGIN}/push/fresh` };
        },
      },
    },
    clients: {
      claim: async () => {
        flags.claimed = true;
      },
      matchAll: async () => windows,
      openWindow: async (href: string) => {
        opened.push(href);
        return windows[0];
      },
    },
  };
  const Response = { error: () => res("network error", false) };

  new Function("self", "caches", "fetch", "Response", SOURCE)(self, cacheStorage, fetchImpl, Response);

  const run = async (name: string) => {
    let waited: Promise<unknown> = Promise.resolve();
    handlers[name]({ waitUntil: (p: Promise<unknown>) => (waited = p) });
    await waited;
  };

  /** Drive one non-fetch event and wait for whatever it kept alive. */
  const fire = async (name: string, event: Record<string, unknown>) => {
    let waited: Promise<unknown> = Promise.resolve();
    handlers[name]({ ...event, waitUntil: (p: Promise<unknown>) => (waited = p) });
    await waited;
    await settle();
  };

  return {
    cacheStorage,
    requested,
    flags,
    notifications,
    opened,
    subscribed,
    /** The tabs the student has open when a notification is tapped. */
    setWindows(list: FakeClient[]) {
      windows = list;
    },
    /** A push arrives. `raw` is the wire payload; undefined means no data. */
    push: (raw?: string) =>
      fire("push", {
        data:
          raw === undefined
            ? null
            : {
                json: () => JSON.parse(raw) as unknown,
              },
      }),
    /** A notification is tapped. Returns whether the worker closed it. */
    async click(data: unknown) {
      const closed = { yes: false };
      await fire("notificationclick", {
        notification: {
          data,
          close: () => {
            closed.yes = true;
          },
        },
      });
      return closed.yes;
    },
    /** The push service rotated the subscription. */
    changeSubscription: (oldSubscription: unknown) =>
      fire("pushsubscriptionchange", { oldSubscription }),
    install: () => run("install"),
    activate: () => run("activate"),
    /** Answer one request, then let any background write finish. */
    async fire(url: string, init: { method?: string; mode?: string } = {}) {
      let answered: Promise<Body> | undefined;
      const request = { url, method: init.method ?? "GET", mode: init.mode ?? "no-cors" };
      handlers.fetch({ request, respondWith: (p: Promise<Body>) => (answered = p) });
      const result = answered === undefined ? undefined : await answered;
      await settle();
      return result;
    },
    /** The single versioned cache the worker writes to. */
    cache() {
      return cacheStorage.caches.get(VERSION)!;
    },
  };
}

/** A tab, as `clients.matchAll` hands them over. */
type FakeClient = {
  url: string;
  focused?: boolean;
  navigatedTo?: string;
  messages?: unknown[];
  focus?: () => Promise<FakeClient>;
  navigate?: (href: string) => Promise<FakeClient>;
  postMessage?: (message: unknown) => void;
};

/** A window client that records what the worker did to it. */
function fakeClient(url: string, can: { navigate?: boolean } = {}): FakeClient {
  const client: FakeClient = { url, focused: false, messages: [] };
  client.focus = async () => {
    client.focused = true;
    return client;
  };
  if (can.navigate !== false) {
    client.navigate = async (href: string) => {
      client.navigatedTo = href;
      client.url = href;
      return client;
    };
  }
  client.postMessage = (message: unknown) => client.messages!.push(message);
  return client;
}

const CHUNK = "/_next/static/chunks/main-abc123.js";
const BASE: Record<string, Body> = {
  "/offline": res("<h1>offline</h1>"),
  "/icon-192.png": res("icon bytes"),
  "/logo.png": res("logo bytes"),
  [CHUNK]: res("build one"),
};
/** BASE plus two hundred chunks, for the tests about the ceiling. */
function manyChunks() {
  const routes: Record<string, Body> = { ...BASE };
  for (let i = 0; i < 200; i++) routes[`/_next/static/chunks/c${i}.js`] = res(`chunk ${i}`);
  return routes;
}

// ── install ───────────────────────────────────────────────────────────────
test("installing precaches the offline page and takes over", async () => {
  const sw = bootWorker(BASE);
  await sw.install();
  assert.ok(await sw.cache().match(`${ORIGIN}/offline`));
  assert.equal(sw.flags.skipped, true, "without skipWaiting the fix ships a version late");
});

test("an install fetches the offline page and nothing that page does not draw", async () => {
  // It ran on every first visit, beside the page's own downloads, and used to
  // fetch /icon-192.png and /logo.png too — 122 KB that /offline never paints.
  // The icons are still cached by the icon rule the first time a page asks.
  // Routed to fail as well: if one came back, it could not fail the install
  // either — `addAll` rejects as a unit, which once left the *previous* worker
  // in charge and said so nowhere.
  const sw = bootWorker({ ...BASE, "/logo.png": "fail", "/icon-192.png": "fail" });
  await sw.install();
  assert.deepEqual(sw.requested, ["/offline"], "the install fetched more than the offline page");
  assert.ok(await sw.cache().match(`${ORIGIN}/offline`), "the page that matters is still there");
  assert.equal(await sw.cache().match(`${ORIGIN}/logo.png`), undefined);
});

test("an install fetches the files the offline page names, and keeps each under the key the asset rule reads", async () => {
  // The page's own script is asked for by no other page, so nothing but the
  // install can put it in the cache; a student whose one visit was their first
  // had not even the stylesheet. One chunk is named twice below, as the HTML
  // names a chunk once in a tag and again in the hydration data.
  const html =
    '<link rel="stylesheet" href="/_next/static/chunks/app.css"/>' +
    '<script src="/_next/static/chunks/page-0ff.js" async=""></script>' +
    '<script>self.__next_f.push([1,"[\\"/_next/static/chunks/page-0ff.js\\",\\"/_next/static/chunks/layout-1a2.js\\"]"])</script>' +
    '<link rel="icon" href="/logo.png"/><a href="/_next/static/media/font.woff2">x</a>';
  const sw = bootWorker({
    ...BASE,
    "/offline": res(html),
    "/_next/static/chunks/app.css": res("css"),
    "/_next/static/chunks/page-0ff.js": res("page"),
    "/_next/static/chunks/layout-1a2.js": res("layout"),
  });
  await sw.install();
  assert.deepEqual(
    [...sw.requested].sort(),
    ["/_next/static/chunks/app.css", "/_next/static/chunks/layout-1a2.js", "/_next/static/chunks/page-0ff.js", "/offline"],
    "the install fetched something other than the page and the build files it names, or one of them twice",
  );
  // Served back by the build-asset rule with the network gone.
  sw.requested.length = 0;
  for (const path of ["/_next/static/chunks/page-0ff.js", "/_next/static/chunks/app.css"]) {
    const answered = await sw.fire(ORIGIN + path);
    assert.equal(answered?.ok, true, `${path} was not answered from the cache`);
  }
  assert.deepEqual(sw.requested, [], "a precached file went back to the network");
});

test("a file the offline page names that will not come does not fail the install", async () => {
  const sw = bootWorker({
    ...BASE,
    "/offline": res('<script src="/_next/static/chunks/gone.js"></script><script src="/_next/static/chunks/missing.js"></script>'),
    "/_next/static/chunks/missing.js": res("404", false),
  });
  await sw.install();
  assert.ok(await sw.cache().match(`${ORIGIN}/offline`));
  assert.equal(sw.flags.skipped, true);
  assert.equal(
    await sw.cache().match(`${ORIGIN}/_next/static/chunks/missing.js`),
    undefined,
    "a failed response was stored as the file",
  );
});

test("eviction never takes a file the offline page names", async () => {
  // They are written first and would be dropped first, and the page's own
  // script is requested by nothing else, so nothing would ever put it back.
  const routes = manyChunks();
  routes["/offline"] = res('<script src="/_next/static/chunks/page-0ff.js"></script>');
  routes["/_next/static/chunks/page-0ff.js"] = res("page");
  const sw = bootWorker(routes);
  await sw.install();
  for (let i = 0; i < 200; i++) await sw.fire(`${ORIGIN}/_next/static/chunks/c${i}.js`);
  const cache = sw.cache();
  assert.ok(cache.entries.size <= 150, `grew to ${cache.entries.size}`);
  assert.ok(await cache.match(`${ORIGIN}/_next/static/chunks/page-0ff.js`), "the offline page's script was evicted");
  assert.equal(await cache.match(`${ORIGIN}/_next/static/chunks/c0.js`), undefined, "the oldest chunk nothing names still goes");
});

test("the offline page draws nothing from the precache but itself", () => {
  // What keeps the list short honestly: if /offline ever puts an image on
  // screen, it has to be cached before the network goes, and this names it.
  const page = readFileSync(join(import.meta.dirname, "..", "app", "offline", "page.tsx"), "utf8");
  assert.doesNotMatch(page, /<img\b|<Image\b|\.png|\.svg|\.jpe?g|\.webp/, "the offline page draws an image the install does not fetch");
  const list = /const PRECACHE = \[([^\]]*)\]/.exec(SOURCE)?.[1] ?? "";
  assert.equal(list.trim(), "OFFLINE_URL");
});

test("a missing offline page fails the install rather than pretending", async () => {
  // Without it this worker offers nothing the network doesn't, and it would
  // answer navigations while offline with a network error instead of a page.
  const sw = bootWorker({ ...BASE, "/offline": "fail" });
  await assert.rejects(() => sw.install());
});

// ── activate ──────────────────────────────────────────────────────────────
test("activating deletes the previous version's cache", async () => {
  const sw = bootWorker(BASE);
  await sw.cacheStorage.open("stydra-sw-v1");
  await sw.install();
  await sw.activate();
  assert.deepEqual(await sw.cacheStorage.keys(), [VERSION], "an old cache would sit there forever");
  assert.equal(sw.flags.claimed, true);
});

test("the version was bumped past the one that had no ceiling", () => {
  // Old installs keep their old cache under its old name, and the delete in
  // `activate` is the only thing that reclaims it — it only fires on a name it
  // doesn't recognise. Shipping this file without a bump leaves the bloat.
  assert.notEqual(VERSION, "stydra-sw-v2");
  assert.match(VERSION, /^stydra-sw-v\d+$/);
});

// ── what it declines to touch ─────────────────────────────────────────────
test("the worker stays out of the way of everything that isn't an asset", async () => {
  const sw = bootWorker(BASE);
  await sw.install();
  // A POST is a pack being saved; an API GET is metered and personal; another
  // origin is Supabase. Answering any of these from a cache is a data bug.
  assert.equal(await sw.fire(`${ORIGIN}/api/chat`, { method: "POST" }), undefined);
  assert.equal(await sw.fire(`${ORIGIN}/api/leaderboard`), undefined);
  assert.equal(await sw.fire("https://xyz.supabase.co/rest/v1/packs"), undefined);
  assert.equal(await sw.fire(`${ORIGIN}/manifest.json`), undefined, "not ours to cache");
});

// ── navigations ───────────────────────────────────────────────────────────
test("a page always comes from the network when there is one", async () => {
  // Cache-first here would serve last week's HTML after a deploy.
  const sw = bootWorker({ ...BASE, "/dashboard": res("fresh page") });
  await sw.install();
  assert.equal((await sw.fire(`${ORIGIN}/dashboard`, { mode: "navigate" }))?.body, "fresh page");
});

test("a page with no network falls back to the offline page", async () => {
  const sw = bootWorker(BASE);
  await sw.install();
  const answer = await sw.fire(`${ORIGIN}/dashboard`, { mode: "navigate" });
  assert.equal(answer?.body, "<h1>offline</h1>");
});

// ── build assets ──────────────────────────────────────────────────────────
test("a build chunk is fetched once and served from the cache after that", async () => {
  const sw = bootWorker(BASE);
  await sw.install();
  assert.equal((await sw.fire(ORIGIN + CHUNK))?.body, "build one");
  const before = sw.requested.length;
  assert.equal((await sw.fire(ORIGIN + CHUNK))?.body, "build one");
  assert.equal(sw.requested.length, before, "the second load must not hit the network");
});

test("a cache-busting query does not store the file twice", async () => {
  // The theme favicon carries `?v=<theme>` so a theme switch re-reads it. Keyed
  // on the full URL, every theme anyone ever picked left its own copy behind.
  const sw = bootWorker(BASE);
  await sw.install();
  await sw.fire(`${ORIGIN}/icon-192.png?v=ocean`);
  await sw.fire(`${ORIGIN}/icon-192.png?v=ember`);
  const icons = [...sw.cache().entries.keys()].filter((u) => u.includes("icon-192"));
  assert.deepEqual(icons, [`${ORIGIN}/icon-192.png`]);
});

// ── icons revalidate ──────────────────────────────────────────────────────
test("a changed logo reaches someone who already has the old one", async () => {
  // The defect: cache-first at a fixed path with no revalidation. The old logo
  // was permanent for anyone who had loaded it — no reload, no deploy, nothing
  // short of a CACHE_VERSION bump somebody remembered to make.
  const routes = { ...BASE };
  const sw = bootWorker(routes);
  await sw.install();
  // A page asked for it once. The install no longer does.
  await sw.fire(`${ORIGIN}/logo.png`);
  await settle();

  routes["/logo.png"] = res("new logo bytes");
  const served = await sw.fire(`${ORIGIN}/logo.png`);
  assert.equal(served?.body, "logo bytes", "the cached copy still answers immediately");
  // The refresh happens behind that answer, so the next load is current.
  assert.equal((await sw.cache().match(`${ORIGIN}/logo.png`))?.body, "new logo bytes");
});

test("an icon with nothing cached and no network doesn't hang", async () => {
  const sw = bootWorker({ ...BASE, "/icon-512.png": "fail" });
  await sw.install();
  const answer = await sw.fire(`${ORIGIN}/icon-512.png`);
  assert.equal(answer?.ok, false, "a broken image, the same as with no worker at all");
});

// ── the ceiling ───────────────────────────────────────────────────────────
test("the cache stops growing, and drops the oldest deploy first", async () => {
  // Nothing ever requests a previous build's chunks again, so nothing ever
  // evicts them. This is the whole reason the ceiling exists.
  const sw = bootWorker(manyChunks());
  await sw.install();
  for (let i = 0; i < 200; i++) await sw.fire(`${ORIGIN}/_next/static/chunks/c${i}.js`);

  const cache = sw.cache();
  assert.ok(cache.entries.size <= 150, `grew to ${cache.entries.size}`);
  assert.equal(await cache.match(`${ORIGIN}/_next/static/chunks/c0.js`), undefined, "oldest goes");
  assert.ok(await cache.match(`${ORIGIN}/_next/static/chunks/c199.js`), "newest stays");
});

test("eviction never takes the offline page", async () => {
  // It is the first thing written and would be the first thing dropped. It is
  // also the only thing this worker exists to guarantee.
  const sw = bootWorker(manyChunks());
  await sw.install();
  for (let i = 0; i < 200; i++) await sw.fire(`${ORIGIN}/_next/static/chunks/c${i}.js`);

  // Only the offline page is pinned now. An icon is cached when a page asks
  // for it and revalidated every time, so evicting one costs a fetch.
  for (const pinned of ["/offline"]) {
    assert.ok(await sw.cache().match(ORIGIN + pinned), `${pinned} was evicted`);
  }
});

test("activating an install that is already over the ceiling prunes it", async () => {
  // The upgrade path: somebody carrying a bloated older cache has it dropped by
  // the name change, but an install that sits on one version for months only
  // has this.
  const sw = bootWorker(manyChunks());
  await sw.install();
  const cache = sw.cache();
  for (let i = 0; i < 200; i++) await cache.put(`${ORIGIN}/_next/static/chunks/c${i}.js`, res(`c${i}`));
  assert.ok(cache.entries.size > 150, "the fixture has to start over the line");

  await sw.activate();
  assert.ok(cache.entries.size <= 150, `still ${cache.entries.size} after activate`);
  assert.ok(await cache.match(`${ORIGIN}/offline`), "and the pinned page survived that too");
});

test("a failed asset response is not stored as if it were the file", async () => {
  // A 404 or a 500 cached under a chunk's path is permanent: that path is
  // content-hashed, so nothing will ever ask for a different version of it.
  const sw = bootWorker({ ...BASE, "/_next/static/chunks/late.js": res("not found", false) });
  await sw.install();
  await sw.fire(`${ORIGIN}/_next/static/chunks/late.js`);
  assert.equal(await sw.cache().match(`${ORIGIN}/_next/static/chunks/late.js`), undefined);
});

// ── push ──────────────────────────────────────────────────────────────────
test("a push shows the notification it was sent", async () => {
  const sw = bootWorker(BASE);
  await sw.push(JSON.stringify({ title: "3 cards due", body: "Five minutes.", url: "/review?x=1", tag: "stydra-due" }));
  assert.equal(sw.notifications.length, 1);
  const shown = sw.notifications[0];
  assert.equal(shown.title, "3 cards due");
  assert.equal(shown.options.body, "Five minutes.");
  assert.equal(shown.options.tag, "stydra-due");
  assert.deepEqual(shown.options.data, { url: "/review?x=1" });
});

test("a push with nothing readable in it still shows something", async () => {
  // The browsers enforce this: a push event that shows no notification gets
  // the site a "this site was updated in the background" notice of the
  // browser's own, and enough of those cost the site its permission. So the
  // fallback is not politeness, it is the rule.
  for (const payload of [undefined, "not json", JSON.stringify({ title: 42 }), JSON.stringify(null)]) {
    const sw = bootWorker(BASE);
    await sw.push(payload);
    assert.equal(sw.notifications.length, 1, `nothing shown for ${String(payload)}`);
    assert.equal(sw.notifications[0].title, "Stydra");
    assert.deepEqual(sw.notifications[0].options.data, { url: "/review" });
  }
});

test("the second night's reminder is not a silent replacement", async () => {
  // A tag is a promise that the lock screen won't fill with a column of unread
  // nudges: tonight's takes last night's place. What the spec means by "takes
  // the place" is the part that is easy to miss — by default it is silent. No
  // sound, no vibration, no screen. Night one alerts; every night after it the
  // reminder is written to a shelf nobody is looking at, which for a daily
  // reminder is every night that matters.
  //
  // `renotify` buys the alert back, and it is only meaningful *with* a tag —
  // which `pushPayload` puts on every push, including the ones it invents for
  // a payload it couldn't read. So every notification this worker shows needs
  // both, and the pair is what is checked rather than the flag alone.
  const payloads = [
    undefined,
    "not json",
    JSON.stringify({ title: "3 cards due", tag: "stydra-due" }),
    JSON.stringify({ title: "3 cards due" }),
  ];
  for (const payload of payloads) {
    const sw = bootWorker(BASE);
    await sw.push(payload);
    const { options } = sw.notifications[0];
    assert.ok(options.tag, `no tag, so these would stack: ${String(payload)}`);
    assert.equal(options.renotify, true, `the replacement is silent for ${String(payload)}`);
  }
});

// ── notificationclick ─────────────────────────────────────────────────────
test("tapping a reminder with no tab open opens one", async () => {
  const sw = bootWorker(BASE);
  const closed = await sw.click({ url: "/review" });
  assert.equal(closed, true, "an uncleared notification sits on the lock screen");
  assert.deepEqual(sw.opened, [`${ORIGIN}/review`]);
});

test("tapping a reminder steers the tab that is already open", async () => {
  // Every reminder stacking a new tab is how a student ends up with nine of
  // them, and a focused tab sitting on /dashboard is not the review they
  // tapped — so the open one is navigated, not just focused.
  const sw = bootWorker(BASE);
  const tab = fakeClient(`${ORIGIN}/dashboard`);
  sw.setWindows([tab]);
  await sw.click({ url: "/review" });
  assert.deepEqual(sw.opened, [], "a new window on top of the open one");
  assert.equal(tab.navigatedTo, `${ORIGIN}/review`);
  assert.equal(tab.focused, true);
});

test("a click URL from another origin opens /review instead", async () => {
  // The URL arrives over the wire. Whatever a push service or a bad payload
  // hands this worker, the only thing it will open is this app.
  const sw = bootWorker(BASE);
  for (const url of ["https://evil.example/steal", "javascript:alert(1)", 42, null]) {
    sw.opened.length = 0;
    await sw.click({ url });
    assert.deepEqual(sw.opened, [`${ORIGIN}/review`], `opened ${String(url)}`);
  }
});

// ── pushsubscriptionchange ────────────────────────────────────────────────
test("a rotated subscription is remade and the open page is told", async () => {
  // The worker cannot POST the new endpoint itself — /api/push/subscribe wants
  // a bearer token, which lives in the page. So it re-subscribes with the same
  // application server key and hands the page the job.
  const sw = bootWorker(BASE);
  const tab = fakeClient(`${ORIGIN}/dashboard`);
  sw.setWindows([tab]);
  await sw.changeSubscription({ options: { userVisibleOnly: true, applicationServerKey: "key-bytes" } });
  assert.deepEqual(sw.subscribed, [{ userVisibleOnly: true, applicationServerKey: "key-bytes" }]);
  assert.deepEqual(tab.messages, [{ type: "stydra-push-resubscribe" }]);
});

test("a rotation with no old subscription is survived", async () => {
  // Safari fires this event with no `oldSubscription`. Subscribing without an
  // application server key throws, and a throw here would take the message to
  // the page with it — so the message is sent either way.
  const sw = bootWorker(BASE);
  const tab = fakeClient(`${ORIGIN}/review`);
  sw.setWindows([tab]);
  await sw.changeSubscription(null);
  assert.deepEqual(sw.subscribed, []);
  assert.deepEqual(tab.messages, [{ type: "stydra-push-resubscribe" }]);
});
