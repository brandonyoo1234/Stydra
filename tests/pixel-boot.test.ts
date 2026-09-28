/**
 * The pixel, and the two things about it that are not preferences.
 *
 * The first is that it is not there. Until the owner sets one environment
 * variable, this app's head must be byte-for-byte what it was before any of
 * this existed — no empty `<script>`, no comment, nothing. Every deployment is
 * in that state right now, and the gate that keeps it that way is one `!==`
 * in app/layout.tsx and one early return in lib/pixel-boot.ts.
 *
 * The second is that every event `fbq` sends posts the browser's current URL
 * to facebook.com no matter what arguments it is given. So "don't send the pack
 * id" is not something a call site can promise by choosing its parameters; it
 * can only be kept by not calling from a page whose URL holds one, and by
 * turning off the automatic events that would call from pages nobody chose.
 * That is why `autoConfig` goes off before `init` rather than after, why the
 * pixel is then told to hear only calls that name it, and why
 * these tests run the real script against a stub browser to watch the order it
 * actually happens in rather than reading it back out of the string.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createContext, runInContext } from "node:vm";
import {
  bootPixel,
  FBEVENTS_SRC,
  PIXEL_BOOT_GLOBAL,
  PIXEL_EAGER_PATHS,
  PIXEL_EVENTS,
  PIXEL_PAGE_VIEW_PATHS,
  PIXEL_WAIT_PATHS,
  pixelConfigured,
  pixelEventName,
  pixelLoadsOn,
  pixelMaySee,
  pixelMaySeeQuery,
  preHydrationPixelScript,
  sha256Hex,
  track,
} from "../lib/pixel-boot";
import { CAPI_EVENTS, hashEmail, hashId } from "../lib/capi";
import { CONSENT_COOKIE, FUNNEL_EVENTS, ID_BEARING, redactPath, REGION_COOKIE } from "../lib/funnel";
import { floorForms, NEAR_MISSES, spellings } from "./route-spellings";
import { block, src, sources } from "./source-scan";
import { withoutComments } from "./strip-comments";

const TEST_PIXEL = "1234567890123456";

/**
 * A PageView in either spelling: the `trackSingle` naming this pixel the app
 * sends, or a broadcast `track`. Counted both ways so that "no view" still
 * means none; the exact call is pinned by the sequences below.
 */
const isPageView = (c: unknown[]) =>
  (c[0] === "track" && c[1] === "PageView") || (c[0] === "trackSingle" && c[2] === "PageView");

/** Run `body` with a pixel id configured, and put the environment back. */
function configured<T>(body: () => T): T {
  const before = process.env.NEXT_PUBLIC_META_PIXEL_ID;
  process.env.NEXT_PUBLIC_META_PIXEL_ID = TEST_PIXEL;
  try {
    return body();
  } finally {
    if (before === undefined) delete process.env.NEXT_PUBLIC_META_PIXEL_ID;
    else process.env.NEXT_PUBLIC_META_PIXEL_ID = before;
  }
}

// ── Nothing at all, until there is something ───────────────────────────────

test("with no pixel id there is no script and nothing to render", () => {
  assert.equal(process.env.NEXT_PUBLIC_META_PIXEL_ID, undefined,
    "this suite runs in the repo's own unconfigured state");
  assert.equal(pixelConfigured(), false);
  assert.equal(preHydrationPixelScript(), "",
    "an unconfigured deployment ships bytes it has no use for");
});

test("the layout renders no element for the empty script", () => {
  // The whole byte-identical claim rests here. `{"" && <script/>}` would also
  // render nothing today, but it is an accident of how React treats an empty
  // string; an explicit comparison is a decision, and it survives someone
  // making the function return a default snippet instead.
  const layout = withoutComments(src("app/layout.tsx"));
  assert.match(layout, /const pixelScript = preHydrationPixelScript\(\)/,
    "the script is built twice, so the two calls can disagree");
  assert.match(layout, /\{pixelScript !== "" && \(\s*<script dangerouslySetInnerHTML=\{\{ __html: pixelScript \}\} \/>/,
    "the pixel script is rendered without a gate on it being non-empty");
});

// ── Running the real script against a stub browser ─────────────────────────

type Call = unknown[];

type Run = {
  /** Every fbq call the script queued, in the order it was made. */
  calls: Call[];
  /** The `src` of every script element inserted so far — this array keeps filling after the run. */
  loaded: string[];
  /** The loader the script parked on `window`, when it parked one. */
  boot: (() => void) | undefined;
  /** The fbq queue read again, for calls made after the script: a `boot()`, a `track`. */
  queued: () => Call[];
  /** The page's global object, which is also its `window`. */
  sandbox: Record<string, unknown>;
  /** The names on that global object just before the script ran. */
  before: string[];
} & Clock;

/**
 * The parts of a page's life the head script now waits on, driven by hand.
 *
 * On a landing page the script installs the stub and queues the PageView at
 * once, but inserts fbevents.js only after `load` and then idle — or at the
 * first tap, key or scroll after `load`. Nothing here happens by itself: the
 * test says when the page finishes loading, when the browser goes idle and
 * when the visitor touches it, and reads `loaded` in between.
 */
type Clock = {
  /** `document.readyState` becomes "complete" and `load` fires. */
  load: () => void;
  /** Run every idle callback and timer the page has asked for, and say which. */
  idle: () => { via: "idle" | "timer"; ms: number | undefined }[];
  /** A visitor event at `window`: "pointerdown", "keydown" or "scroll". */
  fire: (type: string) => void;
  /** How many listeners the page has on `window` right now, for one event type. */
  listening: (type: string) => number;
  /** `load`, then idle: everything a page does if nobody touches it. */
  settle: () => void;
};

/**
 * A `window` and `document` with an event target, a ready state and a queue
 * of timers, installed onto `sandbox`. `requestIdleCallback` is there unless
 * `idle` is false, which is WebKit — every iPhone in Instagram's browser.
 */
function clock(sandbox: Record<string, unknown>, document: Record<string, unknown>, idle = true): Clock {
  const listeners = new Map<string, ((e: unknown) => void)[]>();
  const pending: { run: () => void; via: "idle" | "timer"; ms: number | undefined }[] = [];
  document.readyState = "loading";
  sandbox.addEventListener = (type: string, fn: (e: unknown) => void) => {
    const list = listeners.get(type) ?? [];
    if (!list.includes(fn)) list.push(fn);
    listeners.set(type, list);
  };
  sandbox.removeEventListener = (type: string, fn: (e: unknown) => void) => {
    listeners.set(type, (listeners.get(type) ?? []).filter((f) => f !== fn));
  };
  sandbox.setTimeout = (run: () => void, ms?: number) => pending.push({ run, via: "timer", ms });
  if (idle) {
    sandbox.requestIdleCallback = (run: () => void, opts?: { timeout?: number }) =>
      pending.push({ run, via: "idle", ms: opts?.timeout });
  }
  const fire = (type: string) => {
    for (const fn of [...(listeners.get(type) ?? [])]) fn({ type });
  };
  const load = () => {
    document.readyState = "complete";
    fire("load");
  };
  const runIdle = () => {
    const due = pending.splice(0);
    for (const t of due) t.run();
    return due.map(({ via, ms }) => ({ via, ms }));
  };
  return {
    load,
    idle: runIdle,
    fire,
    listening: (type) => (listeners.get(type) ?? []).length,
    settle: () => {
      load();
      runIdle();
    },
  };
}

/**
 * Execute the head script in a context that looks enough like a browser.
 *
 * A `vm` context rather than `new Function` with parameters, which is what
 * tests/install-boot.test.ts uses: Meta's snippet assigns `window.fbq` and
 * then the lines after it call `fbq` as a bare global, which is only the same
 * object when `window` really is the global. Passing it as a parameter would
 * make those calls throw into the script's own catch and this file would
 * assert happily about a pixel that never fired.
 *
 * No stub is not an error here. Off `PIXEL_EAGER_PATHS` the script is meant
 * to install nothing, and that run reads as no calls and nothing loaded —
 * which is what the PageView test below expects of `/pack/<id>` either way.
 *
 * `jar` is `document.cookie`, and it appends the way a browser's does: a plain
 * string property is replaced whole by the first write, and `track` writes the
 * anon cookie before it reads consent a second time.
 *
 * The page starts mid-parse, the way a head script finds it: not loaded, not
 * idle, untouched. `settle()` and the rest of `Clock` move it on.
 */
function runScript(
  pathname: string,
  jar = "",
  opts: { gpc?: unknown; userAgent?: string; idle?: boolean; spy?: Spy } & Address = {},
): Run {
  const loaded: string[] = [];
  const first = { parentNode: { insertBefore: (t: { src?: string }) => { loaded.push(t.src ?? ""); } } };
  const cookies = new Map<string, string>();
  const keep = (pair: string) => {
    const eq = pair.indexOf("=");
    if (eq > 0) cookies.set(pair.slice(0, eq).trim(), pair.slice(eq + 1).trim());
  };
  jar.split(";").forEach(keep);
  const document: Record<string, unknown> = {
    get cookie() {
      return Array.from(cookies, ([k, v]) => `${k}=${v}`).join("; ");
    },
    set cookie(written: string) {
      keep(written.split(";")[0]);
    },
    createElement: () => ({} as Record<string, unknown>),
    getElementsByTagName: () => [first],
  };
  const sandbox: Record<string, unknown> = { document, location: { pathname } };
  // Only when a test asks: every other run keeps a location with no search and
  // no hash at all, which is the absent case the script's defaults are for.
  if (opts.search !== undefined) (sandbox.location as Record<string, unknown>).search = opts.search;
  if (opts.hash !== undefined) (sandbox.location as Record<string, unknown>).hash = opts.hash;
  if (opts.referrer !== undefined) document.referrer = opts.referrer;
  if (opts.gpc !== undefined || opts.userAgent !== undefined) {
    sandbox.navigator = { userAgent: opts.userAgent ?? "Mozilla/5.0 (iPhone)", globalPrivacyControl: opts.gpc };
  }
  sandbox.window = sandbox;
  if (opts.spy) watchStub(sandbox, opts.spy);
  const time = clock(sandbox, document, opts.idle ?? true);
  createContext(sandbox);
  const before = Object.keys(sandbox);
  runInContext(configured(() => preHydrationPixelScript()), sandbox);

  // `Array.from` twice, and not decoration: the queue is an array built
  // inside the vm realm, so its own `map` returns another one, and a
  // deepStrictEqual against a plain array here fails on the prototype rather
  // than on anything the script did.
  const queued = () => {
    const fbq = sandbox.fbq as { queue?: Call[] } | undefined;
    return Array.from(fbq?.queue ?? []).map((args) => Array.from(args as ArrayLike<unknown>));
  };
  const boot = sandbox[PIXEL_BOOT_GLOBAL];
  return {
    calls: queued(),
    loaded,
    boot: typeof boot === "function" ? (boot as () => void) : undefined,
    queued,
    sandbox,
    before,
    ...time,
  };
}

/**
 * The rest of a page's address after the path, as `location` holds it: `?…`
 * and `#…`. And `referrer`, the page it was opened from as `document.referrer`
 * holds it, which the pixel sends alongside as `rl`.
 */
type Address = { search?: string; hash?: string; referrer?: string };

/** Each call as it reached the stub's queue, with the stub's flags at that moment. */
type Spy = { method: unknown; disablePushState: unknown }[];

/**
 * Watch Meta's stub being built, so a test can read what it looked like at the
 * instant each call was queued rather than once the script has finished.
 *
 * The stub is made inside the script (`f.fbq=function…`, then `n.queue=[]`),
 * so there is nothing to wrap beforehand. An accessor on `window.fbq` is
 * handed the function the moment it is assigned, and an accessor on its
 * `queue` wraps the array the moment that is — both before anything is pushed.
 */
function watchStub(sandbox: Record<string, unknown>, spy: Spy): void {
  let stub: Record<string, unknown> | undefined;
  Object.defineProperty(sandbox, "fbq", {
    configurable: true,
    enumerable: true,
    get: () => stub,
    set: (fn: Record<string, unknown>) => {
      stub = fn;
      let queue: unknown[] | undefined;
      Object.defineProperty(fn, "queue", {
        configurable: true,
        enumerable: true,
        get: () => queue,
        set: (q: unknown[]) => {
          queue = q;
          const push = q.push.bind(q);
          q.push = (...items: unknown[]) => {
            for (const args of items) {
              spy.push({ method: Array.from(args as ArrayLike<unknown>)[0], disablePushState: fn.disablePushState });
            }
            return push(...items);
          };
        },
      });
    },
  });
}

test("Meta's own history-change PageViews are off before init, on every page that installs the stub", () => {
  // fbevents.js wraps history.pushState and replaceState and sends a PageView
  // with the new URL as `dl` on each call, unless `fbq.disablePushState` is
  // true when it initialises. /try saving a demo to /pack/<id> and /claim
  // replacing itself with the pack it saved are both history calls, so this
  // is the one road to facebook.com that no check in `track` can see. It has
  // to be on the stub before `init` is queued and whatever the wait: the
  // eager pages, the landing pages that request the file after `load`, and a
  // parked page whose loader something calls later.
  const pages: [string, boolean][] = [
    ["/upgrade", false], ["/claim", false], ["/onboarding", false],
    ["/", false], ["/try", false], ["/auth", false],
    ["/pack/9d1e", true], ["/vs/quizlet", true], ["/dashboard", true],
  ];
  for (const [path, parked] of pages) {
    const spy: Spy = [];
    const page = runScript(path, "", { spy });
    if (parked) {
      assert.deepEqual(spy, [], `${path} queued something before its loader was called`);
      page.boot?.();
    }
    page.settle();
    const init = spy.find((s) => s.method === "init");
    assert.ok(init, `${path} never queued init, so this test read nothing`);
    assert.equal(init.disablePushState, true,
      `${path} queued init before turning off Meta's history-change PageViews`);
    assert.ok(spy.every((s) => s.disablePushState === true),
      `${path} queued a call to a stub that still had Meta's history-change PageViews on`);
    assert.equal((page.sandbox.fbq as { disablePushState?: unknown }).disablePushState, true);
  }
});

test("autoConfig is turned off before init, not after", () => {
  // Not a string search: the calls are read back in the order the stub
  // actually queued them. Meta's automatic events — button clicks, form
  // submissions, microdata off the page — start at init, and a `set` that
  // arrives afterwards is a correction with everything already sent.
  const { calls } = runScript("/try");
  const autoConfig = calls.findIndex((c) => c[0] === "set" && c[1] === "autoConfig");
  const init = calls.findIndex((c) => c[0] === "init");
  assert.notEqual(autoConfig, -1, "autoConfig is never turned off");
  assert.notEqual(init, -1, "the pixel is never initialised");
  assert.ok(autoConfig < init, "autoConfig was set after init, which is too late");
  assert.deepEqual(calls[autoConfig], ["set", "autoConfig", false, TEST_PIXEL]);
  assert.deepEqual(calls[init], ["init", TEST_PIXEL]);
});

test("the pixel hears only calls that name it, from init until the page is gone", () => {
  // Meta's library makes PageViews up for itself as well as sending ours: one
  // per pushState, which `disablePushState` stops, and one when a page comes
  // back from the back/forward cache, which has no switch of its own. Both
  // leave as a broadcast to every initialised pixel, and a pixel with
  // `trackSingleOnly` set is skipped by it. Measured against a local build
  // with `disablePushState` set: /try pushed to `/pack/<id>`, a hard
  // navigation away and Back sent `dl=/pack/<id>`. The setting lives on the
  // pixel `init` makes, so a `set` ahead of `init` is refused with a warning
  // and leaves the pixel open to both.
  for (const path of ["/", "/try", "/onboarding", "/upgrade"]) {
    const { calls } = runScript(path);
    const init = calls.findIndex((c) => c[0] === "init");
    const only = calls.findIndex((c) => c[0] === "set" && c[1] === "trackSingleOnly");
    const first = calls.findIndex((c) => typeof c[0] === "string" && c[0].startsWith("track"));
    assert.notEqual(only, -1, `${path} left the pixel open to the library's own broadcasts`);
    assert.deepEqual(calls[only], ["set", "trackSingleOnly", true, TEST_PIXEL]);
    assert.ok(init !== -1 && init < only, `${path} set trackSingleOnly before init, where the library refuses it`);
    assert.ok(first === -1 || only < first, `${path} tracked something before the pixel was closed to broadcasts`);
    // And every call after it names this pixel, or the pixel drops it.
    for (const c of calls.filter((c) => typeof c[0] === "string" && c[0].startsWith("track"))) {
      assert.equal(c[0], "trackSingle", `${path} queued ${JSON.stringify(c)}, a broadcast the pixel now ignores`);
      assert.equal(c[1], TEST_PIXEL, `${path} named a different pixel`);
    }
  }
  // A conversion after hydration, on a page whose loader was parked until it.
  const page = hydrated("/handwritten-notes-to-flashcards");
  try {
    const id = configured(() => track("lead"));
    const calls = page.queued();
    assert.deepEqual(calls.slice(-2), [
      ["set", "trackSingleOnly", true, TEST_PIXEL],
      ["trackSingle", TEST_PIXEL, "Lead", {}, { eventID: id }],
    ], "the Lead was sent as a broadcast, or before the pixel was closed to them");
  } finally {
    page.restore();
  }
});

test("the loader is fetched async, off the critical path", () => {
  const script = configured(() => preHydrationPixelScript());
  assert.match(script, /t\.async=!0/, "a synchronous fbevents.js blocks the landing page's paint");
  const home = runScript("/");
  home.settle();
  assert.equal(home.loaded[0], FBEVENTS_SRC);
});

// ── A landing page asks for the library once it has loaded, not while ─────
//
// On Slow 4G at CPU×4 the request made during the load put ~110 KB in front of
// the page's own chunks and a ~600 ms task on top of hydration: the landing
// page's button went from working at ~9.7 s to ~12.5 s. So the landing pages
// in PIXEL_WAIT_PATHS queue everything at once and request the file after
// `load` and idle, or at the first tap, key or scroll after `load`. The three
// tests below and the two under "Loading late" are the contract for that — and
// every one of the five has a mutant it was seen to kill. The two after
// /upgrade's are the pages that must not wait, and why.

test("a landing page queues the PageView at once and requests nothing until it has loaded and gone idle", () => {
  for (const path of ["/", "/try", "/auth"]) {
    const page = runScript(path);
    assert.equal(typeof page.sandbox.fbq, "function", `${path} has no fbq stub before hydration`);
    assert.deepEqual(page.calls, [
      ["set", "autoConfig", false, TEST_PIXEL],
      ["init", TEST_PIXEL],
      ["set", "trackSingleOnly", true, TEST_PIXEL],
      ["trackSingle", TEST_PIXEL, "PageView"],
    ], `${path} did not queue its view the moment the head script ran`);
    assert.deepEqual(page.loaded, [], `${path} requested fbevents.js while the page was still loading`);

    page.load();
    assert.deepEqual(page.loaded, [], `${path} requested fbevents.js on load itself rather than when the page went idle`);
    const ran = page.idle();
    assert.deepEqual(ran.map((r) => r.via), ["idle"], `${path} did not wait for an idle moment`);
    // A deadline, so a page that never goes idle still reports its view.
    assert.ok(ran[0].ms !== undefined && ran[0].ms <= 3000, `${path} can wait for idle forever`);
    assert.deepEqual(page.loaded, [FBEVENTS_SRC], `${path} never requested the library at all`);
    assert.deepEqual(page.queued(), page.calls, "waiting lost or added a call");
  }
});

test("without requestIdleCallback, which is WebKit, it is a short timer after load", () => {
  const page = runScript("/try", "", { idle: false });
  page.load();
  assert.deepEqual(page.loaded, []);
  const ran = page.idle();
  assert.deepEqual(ran.map((r) => r.via), ["timer"], "an iPhone would never request the library");
  assert.ok(ran[0].ms !== undefined && ran[0].ms <= 3000, "the fallback waits longer than ~2 s");
  assert.deepEqual(page.loaded, [FBEVENTS_SRC]);
});

test("a tap, a key or a scroll after load requests it at once; one before load waits for load", () => {
  for (const type of ["pointerdown", "keydown", "scroll"]) {
    const after = runScript("/");
    after.load();
    after.fire(type);
    assert.deepEqual(after.loaded, [FBEVENTS_SRC], `a ${type} after load still waited for idle`);

    // Before `load` the page is still downloading its own chunks, and a scroll
    // is the first thing a visitor on a slow connection does. It moves the
    // request up to `load`, and no further.
    const before = runScript("/");
    before.fire(type);
    assert.deepEqual(before.loaded, [], `a ${type} during the load put the library back in front of the page`);
    before.load();
    assert.deepEqual(before.loaded, [FBEVENTS_SRC], `a ${type} before load was forgotten, so it waited for idle anyway`);
  }
});

// A conversion never waits, and the library is requested exactly once: both
// need `track`, so both are under "Loading late" below.

test("PageView fires on the funnel pages and nowhere else", () => {
  const pageViews = (path: string) =>
    runScript(path).calls.filter(isPageView).length;

  for (const path of PIXEL_PAGE_VIEW_PATHS) {
    assert.equal(pageViews(path), 1, `${path} is a funnel page and reported no view`);
  }
  // One trailing slash is the same route to Next and a different string to an
  // array search.
  assert.equal(pageViews("/try/"), 1, "a trailing slash lost a funnel page");
  assert.equal(pageViews("/"), 1, "the root's own slash was trimmed to nothing");

  for (const path of ["/pack/9d1e", "/share/abc", "/quiz/7", "/invite/tok", "/dashboard", "/settings"]) {
    assert.equal(pageViews(path), 0, `${path} sent Meta a view of a page it has no business seeing`);
  }
});

test("a page outside the list loads nothing, and parks a loader that queues set and init", () => {
  // These used to get the library anyway, initialised and silent, on the
  // argument that quiet costs nothing. It cost ~110 KB and a ~400 ms long task
  // at CPU×4 on every comparison and use-case page, for a pixel that sent
  // nothing from them. Parked is the half of that argument that was true:
  // `track` still has a loader to call when one of these pages has an event.
  for (const path of ["/pack/9d1e", "/vs/quizlet", "/handwritten-notes-to-flashcards", "/dashboard", "/privacy"]) {
    const run = runScript(path);
    // Loaded, idle and touched: none of it is a reason to load it here.
    run.settle();
    run.fire("pointerdown");
    assert.deepEqual(run.loaded, [], `${path} requested fbevents.js with nothing to send`);
    assert.deepEqual(run.calls, [], `${path} queued pixel calls before anything asked for them`);
    assert.equal(typeof run.boot, "function", `${path} parked no loader, so track can never reach Meta from it`);
  }
  // And the parked loader is the whole loader, not a stand-in for one.
  const pack = runScript("/pack/9d1e");
  pack.boot?.();
  assert.deepEqual(pack.loaded, [FBEVENTS_SRC]);
  assert.deepEqual(pack.queued(), [
    ["set", "autoConfig", false, TEST_PIXEL],
    ["init", TEST_PIXEL],
    ["set", "trackSingleOnly", true, TEST_PIXEL],
  ], "a late boot on a page off the PageView list reported a view anyway");
});

test("/upgrade loads the library up front and reports no view", () => {
  // The checkout button's page: `initiate_checkout` fires in the instant
  // before the tab leaves for Lemon Squeezy, and a library requested then has
  // not arrived when the page is torn down. So it does not wait for `load`:
  // read before the page has loaded, gone idle or been touched.
  for (const path of ["/upgrade", "/upgrade/"]) {
    const run = runScript(path);
    assert.deepEqual(run.loaded, [FBEVENTS_SRC], `${path} made the checkout page's pixel wait for load`);
    assert.deepEqual(run.calls, [
      ["set", "autoConfig", false, TEST_PIXEL],
      ["init", TEST_PIXEL],
      ["set", "trackSingleOnly", true, TEST_PIXEL],
    ], `${path} reported a view it is not on the list for`);
    run.settle();
    run.fire("pointerdown");
    assert.equal(run.loaded.length, 1, `${path} requested the library twice`);
  }
});

test("/claim and /onboarding request the library at once, because they move themselves onto a pack", () => {
  // Both report a view, and both `router.replace` themselves onto the pack a
  // signup has just saved within a few round trips of hydrating: /claim to
  // `/pack/<id>` or `/onboarding?next=/pack/<id>`, /onboarding to its `?next=`.
  // The stub queues the PageView here, but Meta's library sends it when it
  // replays the queue, with the address the browser is on by then. Made to
  // wait for `load` and idle, the view queued on /claim was replayed from
  // `/pack/4242` on Slow 4G (w25 review, stand-in library, local build). So
  // these two request the file while the head script runs, the way every
  // PageView page did before the wait, and nothing later asks again.
  for (const path of ["/claim", "/claim/", "/onboarding", "/onboarding/"]) {
    const page = runScript(path);
    assert.deepEqual(page.loaded, [FBEVENTS_SRC],
      `${path} left its view queued until load, so the library replays it from the pack the page moves to`);
    assert.deepEqual(page.calls.at(-1), ["trackSingle", TEST_PIXEL, "PageView"], `${path} stopped reporting its view`);
    page.fire("scroll");
    page.settle();
    page.fire("pointerdown");
    assert.equal(page.loaded.length, 1, `${path} requested the library twice`);
  }
});

test("only the landing pages wait, and every one of them reports a view", () => {
  // The wait is an allowlist of its own so that a page added to the PageView
  // list gets the library at once — the safe default — until somebody has
  // checked it never moves itself onto an id-bearing address.
  for (const path of PIXEL_WAIT_PATHS) {
    assert.ok(PIXEL_PAGE_VIEW_PATHS.includes(path), `${path} waits for a view it never queues`);
  }
  for (const path of ["/claim", "/onboarding"]) {
    assert.ok(!PIXEL_WAIT_PATHS.includes(path), `${path} moves itself onto a pack and was made to wait`);
  }
  // And the head script reads the same list: on every PageView page, nothing
  // is requested while the page is still loading exactly when that page is on
  // the list.
  for (const path of PIXEL_PAGE_VIEW_PATHS) {
    for (const spelled of [path, path === "/" ? path : `${path}/`]) {
      const waits = runScript(spelled).loaded.length === 0;
      assert.equal(waits, PIXEL_WAIT_PATHS.includes(path),
        `the head script and PIXEL_WAIT_PATHS disagree on "${spelled}"`);
    }
  }
});

test("the head script and pixelLoadsOn agree on every page", () => {
  // The script is an ES5 transcription of `pixelLoadsOn`, and `bootPixel`
  // decides with the TypeScript. Two readings of one list that disagree are a
  // page where Accept and a fresh load do different things. Read once the page
  // has settled, because a landing page asks for the library only then.
  assert.deepEqual(PIXEL_EAGER_PATHS, [...PIXEL_PAGE_VIEW_PATHS, "/upgrade"]);
  const paths = [...PIXEL_EAGER_PATHS, ...PIXEL_EAGER_PATHS.map((p) => `${p}/`),
    "/pack/9d1e", "/vs/quizlet", "/dashboard", "/upgrades", "/try/x", ""];
  for (const path of paths) {
    const run = runScript(path);
    run.settle();
    assert.equal(run.loaded.length === 1, pixelLoadsOn(path), `the two readings disagree on "${path}"`);
  }
});

test("no funnel page in the PageView list is one this app would redact", () => {
  for (const path of PIXEL_PAGE_VIEW_PATHS) {
    assert.equal(pixelMaySee(path), true, `${path} carries an id segment`);
  }
});

// ── Which URLs the pixel may be on when it builds a request ────────────────

test("pixelMaySee refuses every path that names somebody's work", () => {
  // In any case: `/PACK/<id>` is a 404, not a pack, and still holds the id.
  for (const path of ["/pack/9d1e", "/quiz/7", "/share/abc", "/invite/tok", "/PACK/9d1e", "/Share/abc", "/qUiz/7", "/INVITE/tok"]) {
    assert.equal(pixelMaySee(path), false, `${path} would post its id to facebook.com as dl`);
  }
  assert.equal(redactPath("/PACK/9d1e"), "/pack/*", "an uppercase prefix kept its id in the first-party log");
  for (const path of ["/", "/try", "/dashboard", "/notes", "/settings", "/quiz", "/QUIZ", "/Packs", "/backpack/7"]) {
    assert.equal(pixelMaySee(path), true, `${path} names no student and was refused anyway`);
  }
});

// ── The rest of the address: what comes after the path ─────────────────────

/** A pack id as the app mints them. */
const PACK = "3f2b8c1e-9a4d-4e6f-b7c2-5d8e1a0f9c34";

/**
 * Addresses a funnel page is really reached by, with an id somewhere after the
 * path, each as `location` would hold it. Every one of them was, or would be,
 * sent whole to facebook.com as `dl` by the view the head script queues.
 */
const DIRTY: [string, Address][] = [
  // A signed-out visitor opening a pack link: app/pack/[id] sends them here.
  ["/auth", { search: `?redirect=%2Fpack%2F${PACK}` }],
  ["/auth", { search: `?redirect=/pack/${PACK}` }],
  // The same redirect one level further down, encoded once more.
  ["/auth", { search: `?redirect=%252Fpack%252F${PACK}` }],
  ["/auth", { search: `?redirect=%2Fonboarding%3Fnext%3D%252Fpack%252F${PACK}` }],
  ["/auth", { search: "?mode=signup&redirect=%2Fshare%2Fab12cd" }],
  ["/auth", { search: "?redirect=%2Fquiz%2F77" }],
  ["/auth", { search: "?redirect=%2Finvite%2Ftok9" }],
  // /claim hands a new account to /onboarding with the pack it just saved.
  ["/onboarding", { search: `?next=%2Fpack%2F${PACK}` }],
  ["/onboarding", { search: `?next=/pack/${PACK}` }],
  // The id in the fragment, and an id with no prefix, named by its key.
  ["/try", { hash: `#/pack/${PACK}` }],
  ["/try", { search: `?pack=${PACK}` }],
  ["/", { search: `?utm_source=ig&share=${PACK}` }],
  ["/claim", { hash: `#invite=${PACK}` }],
  // Half-encoded, which decodeURIComponent would throw on: still read.
  ["/auth", { search: `?redirect=%2Fpack%2F${PACK}%E0%A4%A` }],
  // Every spelling of the escapes — `%2f` is `%2F` — once and twice encoded.
  ["/auth", { search: `?redirect=%2fpack%2f${PACK}` }],
  ["/auth", { search: `?redirect=%252fpack%252f${PACK}` }],
  ["/auth", { search: `?redirect=%252Fpack%252f${PACK}` }],
  // And every case of the prefix. No page is at `/PACK/<id>` — the routes are
  // case-sensitive and it is a 404 on `next start` — but the id in the address
  // is the id, and the pixel would post it whatever the page drew.
  ["/auth", { search: `?redirect=/PACK/${PACK}` }],
  ["/auth", { search: `?redirect=%2FPACK%2F${PACK}` }],
  ["/auth", { search: `?redirect=%252FPack%252F${PACK}` }],
  ["/auth", { search: "?mode=signup&redirect=%2FShare%2Fab12cd" }],
  ["/try", { search: `?PACK=${PACK}` }],
  ["/claim", { hash: `#/Invite/${PACK}` }],
];

/** Addresses the funnel pages are reached by that carry nobody's id. */
const CLEAN: [string, Address][] = [
  ["/auth", { search: "?mode=signup" }],
  ["/auth", { search: "?mode=login" }],
  ["/auth", { search: "?redirect=%2Fupload" }],
  ["/auth", { search: "?redirect=%2Fonboarding%3Fnext%3D%252Fupload" }],
  ["/try", { search: "?utm_source=ig&utm_medium=paid&utm_campaign=ad4&utm_content=reel" }],
  ["/try", { search: "?utm_source=share&utm_medium=pack" }],
  ["/try", { search: "?fbclid=IwAR0abc&utm_source=facebook" }],
  ["/", { search: "?utm_campaign=%7B%7Bcampaign.name%7D%7D" }],
  ["/onboarding", { search: "?next=%2Fclaim" }],
  ["/claim", { search: "?carry=1" }],
  ["/", { hash: "#how-it-works" }],
  ["/", {}],
];

/**
 * A sign-in as Supabase's implicit flow hands it back: the session's tokens in
 * the fragment of the page it redirects to, which is /onboarding, a PageView
 * page. None of it is an id, so no route prefix finds it.
 */
const TOKENS =
  "#access_token=eyJhbGciOiJIUzI1NiJ9.w26.fake&expires_at=1790000000&expires_in=3600" +
  "&provider_token=ya29.w26fake&refresh_token=w26refresh&token_type=bearer&type=signup";

/** Funnel pages reached with a fragment that is a list of parameters. */
const TOKENED: [string, Address][] = [
  ["/onboarding", { hash: TOKENS }],
  ["/onboarding", { search: "?next=%2Fupload", hash: TOKENS }],
  ["/auth", { search: "?mode=signup", hash: "#refresh_token=w26refresh" }],
  ["/", { hash: "#type=recovery&access_token=w26" }],
  // A failed sign-in comes back the same way, and goes with the rest.
  ["/onboarding", { hash: "#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid" }],
  // Encoded, once and twice, which a reader of the raw string would miss.
  ["/auth", { hash: "#access_token%3Dw26" }],
  ["/auth", { hash: "#access_token%253Dw26" }],
];

const pageViewsAt = (path: string, at: Address) =>
  runScript(path, "", at).calls.filter(isPageView).length;

const spelled = (path: string, at: Address) =>
  `${path}${at.search ?? ""}${at.hash ?? ""}${at.referrer === undefined ? "" : ` from ${at.referrer}`}`;

test("a funnel page reached with somebody's id after its path reports no view", () => {
  for (const [path, at] of DIRTY) {
    assert.equal(pageViewsAt(path, at), 0,
      `${spelled(path, at)} queued a PageView, which sends that whole address to facebook.com as dl`);
  }
});

test("a funnel page reached with a clean query or fragment still reports its view", () => {
  // The other half, so the rule above cannot pass by refusing everything: an
  // advert's click lands on /try with utm_* on it and on /auth?mode=signup,
  // and those views are what the campaign is measured on.
  for (const [path, at] of CLEAN) {
    assert.equal(pageViewsAt(path, at), 1, `${spelled(path, at)} carries nobody's id and lost its view`);
  }
});

test("pixelMaySeeQuery refuses an id after the path, and nothing else", () => {
  for (const [path, at] of DIRTY) {
    assert.equal(pixelMaySeeQuery((at.search ?? "") + (at.hash ?? "")), false, `${spelled(path, at)} passed`);
  }
  for (const [path, at] of CLEAN) {
    assert.equal(pixelMaySeeQuery((at.search ?? "") + (at.hash ?? "")), true, `${spelled(path, at)} was refused`);
  }
  // A redirect nested past any depth this app builds is refused, not read
  // part-way: nine rounds of encoding around a pack address.
  let deep = `/pack/${PACK}`;
  for (let i = 0; i < 9; i++) deep = encodeURIComponent(deep);
  assert.equal(pixelMaySeeQuery(`?redirect=${deep}`), false, "an address nested nine deep passed");
  // The key rule is a key, not a word: "pack" as a value, or inside another
  // name, is nobody's id.
  assert.equal(pixelMaySeeQuery("?utm_medium=pack&utm_content=packshot"), true);
  assert.equal(pixelMaySeeQuery("?backpack=1"), true);
  assert.equal(pixelMaySeeQuery(""), true, "an address with nothing after the path was refused");
});

test("a funnel page reached with a sign-in's tokens in its fragment reports no view", () => {
  // Measured on main with Meta's own fbevents.js against a local build: the
  // view /onboarding queued went to facebook.com as
  // `dl=/onboarding#access_token=…&provider_token=…&refresh_token=…`.
  for (const [path, at] of TOKENED) {
    assert.equal(pageViewsAt(path, at), 0,
      `${spelled(path, at)} queued a PageView, which sends that fragment to facebook.com as dl`);
    assert.equal(pixelMaySeeQuery((at.search ?? "") + (at.hash ?? "")), false, `${spelled(path, at)} passed`);
  }
  // An anchor is not a list of parameters.
  assert.equal(pageViewsAt("/", { hash: "#how-it-works" }), 1);
  assert.equal(pixelMaySeeQuery("#faq"), true);
  // And a `%23` in the query is a character of a value, not a fragment: only
  // what follows the first raw `#` is one.
  assert.equal(pixelMaySeeQuery("?redirect=%2Fupload%23top%3D1"), true);
  assert.equal(pageViewsAt("/auth", { search: "?redirect=%2Fupload%23top%3D1" }), 1);
});

test("a conversion made while the tokens are still in the address never reaches the pixel", () => {
  const cases: [string, Address, "complete_registration" | "lead"][] = [
    ["/onboarding", { hash: TOKENS }, "complete_registration"],
    ["/auth", { search: "?mode=signup", hash: "#refresh_token=w26refresh" }, "lead"],
  ];
  for (const [path, at, event] of cases) {
    const page = hydrated(path, "", at);
    try {
      const id = configured(() => track(event));
      assert.match(id, /\S/, `${spelled(path, at)}: track returned no event id`);
      const pixel = page.queued().filter((c) => c[0] === "track" || c[0] === "trackSingle");
      assert.deepEqual(pixel, [], `${spelled(path, at)} handed the pixel an event, and with it the tokens`);
    } finally {
      page.restore();
    }
  }
});

/**
 * Where a visitor can have come from, as `document.referrer` states it. A page
 * of this site arrives whole — next.config.ts's strict-origin-when-cross-origin
 * trims only a referrer going to another origin — except the four id-bearing
 * prefixes, which next.config.ts sets to `strict-origin`; they are kept here
 * whole anyway, because a browser that ignores the header is still a browser
 * the pixel runs in. Another site's link hands over its origin, or an
 * outbound shim's address.
 */
const PACK_REFERRERS = [
  "https://stydra.xyz/pack/9d1e0c4b-5b7e-4d7a-8c1f-2f3a4b5c6d7e",
  "https://stydra.xyz/share/k3y9",
  "https://stydra.xyz/quiz/7a",
  "https://stydra.xyz/invite/W26",
  "https://stydra.xyz/auth?redirect=%2Fpack%2F9d1e",
  "https://stydra.xyz/onboarding?next=%252Fpack%252F9d1e",
  "https://stydra.xyz/voice-tutor?pack=9d1e",
];
const CLEAN_REFERRERS = [
  "",
  "https://www.instagram.com/",
  "https://l.instagram.com/?u=https%3A%2F%2Fstydra.xyz%2Ftry%3Futm_source%3Dig&e=AT0w26",
  "https://www.google.com/",
  "https://stydra.xyz/",
  "https://stydra.xyz/try?utm_source=ig&utm_medium=paid",
];

test("a funnel page opened from a pack reports no view, because the view names where it came from", () => {
  // fbevents.js sends `document.referrer` whole as `rl` beside every event.
  // Measured against a local build with Meta's own fbevents.js: /pack/<id>,
  // then a hard navigation to /try, sent the /try PageView with
  // `rl=/pack/<id>` — the path, query and fragment of /try all clean.
  for (const path of ["/", "/try", "/auth", "/onboarding"]) {
    for (const referrer of PACK_REFERRERS) {
      assert.equal(pageViewsAt(path, { referrer }), 0,
        `${spelled(path, { referrer })} queued a PageView, which sends that address to facebook.com as rl`);
      assert.equal(pixelMaySeeQuery(referrer), false, `${referrer} passed`);
    }
    for (const referrer of CLEAN_REFERRERS) {
      assert.equal(pageViewsAt(path, { referrer }), 1, `${spelled(path, { referrer })} lost its view`);
    }
  }
});

test("a document whose referrer cannot be read reports nothing to the pixel", () => {
  // The same direction as a location that will not hand itself over: an
  // unreadable referrer is not an empty one.
  const unreadable = (document: unknown) =>
    Object.defineProperty(document, "referrer", {
      configurable: true,
      get() {
        throw new Error("denied");
      },
    });
  // The head script reads it when its boot function runs, so the stub is
  // taken away and the boot run again on the same document. Taken away inside
  // the page: a `delete` on the sandbox object leaves the vm's global holding it.
  const page = runScript("/try");
  unreadable(page.sandbox.document);
  runInContext("delete window.fbq;", page.sandbox);
  page.boot?.();
  assert.deepEqual(page.queued().find((c) => c[0] === "init"), ["init", TEST_PIXEL], "the boot did not run again");
  assert.deepEqual(page.queued().filter(isPageView), [], "an unreadable referrer was read as none");
  // And `track`, which reads it at the moment of the event.
  const later = hydrated("/try");
  try {
    unreadable(later.sandbox.document);
    configured(() => track("lead"));
    assert.deepEqual(later.beacons, ["/api/events"], "the first-party copy was lost");
    assert.deepEqual(later.queued().filter((c) => c[2] === "Lead"), [], "an unreadable referrer was read as none");
  } finally {
    later.restore();
  }
});

test("a conversion on a page opened from a pack never reaches the pixel, and still reaches the log", () => {
  for (const referrer of PACK_REFERRERS) {
    const page = hydrated("/try", "", { referrer });
    try {
      const id = configured(() => track("lead"));
      assert.deepEqual(page.beacons, ["/api/events"], `${referrer}: the first-party copy was lost`);
      const pixel = page.queued().filter((c) => typeof c[0] === "string" && c[0].startsWith("track"));
      assert.deepEqual(pixel, [], `${referrer}: the Lead ${id} was handed to the pixel, and with it that address`);
    } finally {
      page.restore();
    }
  }
  for (const referrer of CLEAN_REFERRERS) {
    const page = hydrated("/try", "", { referrer });
    try {
      const id = configured(() => track("lead"));
      assert.deepEqual(page.queued().at(-1), ["trackSingle", TEST_PIXEL, "Lead", {}, { eventID: id }],
        `a Lead on /try opened from ${JSON.stringify(referrer)} never reached the pixel`);
    } finally {
      page.restore();
    }
  }
});

// ── What leaves the queue, when Meta's library finally replays it ──────────
//
// Every check above runs when a call is queued. fbevents.js reads `dl` and
// `rl` when it sends, and it sends what was queued before it by shifting
// `fbq.queue` until it is empty (`at()` in fbevents.js 2.9.408: `for(;
// e.fbq.queue&&e.fbq.queue.length&&!locked;){var t=e.fbq.queue.shift();
// Ve.apply(e.fbq,t)}`). On a landing page that happens after `load` and idle,
// and a visitor can have been moved onto a pack by then.

/** The library's replay, as it does it: shift until empty, each call as it leaves. */
function replay(run: Run): Call[] {
  const queue = (run.sandbox.fbq as { queue: { length: number; shift: () => ArrayLike<unknown> } }).queue;
  const out: Call[] = [];
  while (queue.length) out.push(Array.from(queue.shift()));
  return out;
}

const sent = (calls: Call[]) => calls.filter((c) => typeof c[0] === "string" && c[0].startsWith("track"));

test("a view queued on a clean page is not sent from a pack the visitor was moved to before the library came", () => {
  // /try saving a demo pushes /pack/<id> on the client; /claim replaces itself
  // with the pack it saved. Neither reloads, so the queue is the one the clean
  // page filled, and the address it will be sent from is the pack's.
  const moves: [string, (loc: Record<string, unknown>, doc: Record<string, unknown>) => void][] = [
    ["pushed to /pack/<id>", (loc) => { loc.pathname = `/pack/${PACK}`; }],
    ["pushed to /PACK/<id>", (loc) => { loc.pathname = `/PACK/${PACK}`; }],
    ["replaced with /share/<token>", (loc) => { loc.pathname = "/share/ab12cd"; }],
    ["given ?redirect=%2Fpack%2F<id>", (loc) => { loc.search = `?redirect=%2Fpack%2F${PACK}`; }],
    ["given #access_token=…", (loc) => { loc.hash = "#access_token=w27&refresh_token=w27"; }],
    ["read with a pack referrer", (_loc, doc) => { doc.referrer = `https://stydra.xyz/pack/${PACK}`; }],
    ["read with an unreadable referrer", (_loc, doc) => {
      Object.defineProperty(doc, "referrer", { configurable: true, get() { throw new Error("denied"); } });
    }],
  ];
  for (const path of ["/", "/try", "/auth"]) {
    for (const [how, move] of moves) {
      const page = runScript(path, "", path === "/try" ? { search: "?utm_source=ig&utm_medium=paid" } : {});
      assert.equal(page.calls.filter(isPageView).length, 1, `${path} queued no view, so this read nothing`);
      move(page.sandbox.location as Record<string, unknown>, page.sandbox.document as Record<string, unknown>);
      const out = replay(page);
      assert.deepEqual(sent(out), [], `${path}, ${how}: the queued view was sent from the new address`);
      // Everything else still leaves, and in order: the pixel is closed to
      // broadcasts and initialised, whatever happens to the view.
      assert.deepEqual(out.slice(0, 3), [
        ["set", "autoConfig", false, TEST_PIXEL],
        ["init", TEST_PIXEL],
        ["set", "trackSingleOnly", true, TEST_PIXEL],
      ], `${path}, ${how}: the calls before the view did not leave as they were queued`);
      assert.equal(page.sandbox.fbq && (page.sandbox.fbq as { queue: unknown[] }).queue.length, 0);
    }
  }
});

test("a view queued on a clean page still goes when the page is still clean", () => {
  // The other half: an advert's landing on /, /try?utm_* and /auth?mode=signup
  // are what the campaign is measured on, and a replay from where they landed,
  // or from another clean page a link took them to, is the view itself.
  const landings: [string, Address][] = [
    ["/", {}],
    ["/try", { search: "?utm_source=ig&utm_medium=paid&utm_campaign=ad4" }],
    ["/auth", { search: "?mode=signup" }],
    ["/try", { referrer: "https://l.instagram.com/?u=https%3A%2F%2Fstydra.xyz%2Ftry&e=AT0" }],
  ];
  for (const [path, at] of landings) {
    const page = runScript(path, "", at);
    assert.deepEqual(sent(replay(page)), [["trackSingle", TEST_PIXEL, "PageView"]], `${spelled(path, at)} lost its view`);
    const moved = runScript(path, "", at);
    (moved.sandbox.location as Record<string, unknown>).pathname = "/upload";
    assert.deepEqual(sent(replay(moved)), [["trackSingle", TEST_PIXEL, "PageView"]],
      `${spelled(path, at)} lost its view to a move onto a page that names nobody`);
  }
});

test("the head script's gate on the path and pixelMaySee give one answer for every spelling", () => {
  // `track` refuses the pixel on a path `pixelMaySee` refuses, and
  // `pixelMaySee` reads the path through `idPrefix`, the router's way and
  // decoded as well as as written. The head script's queue asks its own copy
  // of that rule (`J`) as each queued call leaves, and once held only the
  // plain lowercase match: a view queued on /try and replayed after the
  // address became `/%2Fpack%2F123` or `//pack/123` went out with the id in
  // its `dl`. Here the real script queues its view on a clean /try, the
  // address moves to each path of the redaction's own corpus, and the view
  // must leave exactly when `pixelMaySee` would let `track` send from there.
  const id = "9d1e4c0a-1111-4111-8111-111111111111";
  const corpus = [
    ...ID_BEARING.flatMap((prefix) => [...spellings(prefix, id), ...spellings(prefix, "123"), ...floorForms(prefix)]),
    // The addresses w29's review found going out with an id.
    "/pack/123%2F..%2F..%2Ftry", "/pack/..%2F123", "/share/abcdef%2F..%2F..%2Fdashboard", "/pack/123/../../try",
    "/invite/tok%2F..%2F..", "/pack/123%2f%2e%2e%2f%2e%2e", "/quiz/9/..%2F..%2F..", "/pack/26026%5C..%5C..%5Ctry",
    "/%2Fpack%2F123", "/pack%2F123", "/%2FPACK%2F123", "/pack/123",
    ...NEAR_MISSES,
    // The plain forms: every page the pixel reports, and the signed-in ones
    // it is parked on.
    ...PIXEL_PAGE_VIEW_PATHS, "/upload", "/dashboard", "/notes", "/upgrade", "/claim", "/onboarding", "/try/",
  ];
  let refused = 0;
  let allowed = 0;
  for (const path of corpus) {
    const page = runScript("/try");
    assert.equal(page.calls.filter(isPageView).length, 1, "/try queued no view, so this read nothing");
    (page.sandbox.location as Record<string, unknown>).pathname = path;
    const left = sent(replay(page)).length === 1;
    assert.equal(left, pixelMaySee(path),
      `the head script ${left ? "sent" : "held"} a view from ${JSON.stringify(path)}, where pixelMaySee says ${pixelMaySee(path)}`);
    if (left) allowed++;
    else refused++;
  }
  // Both answers must be exercised, or a gate that always says one thing passes.
  assert.ok(refused > 400, `only ${refused} paths were refused — the corpus lost its spellings`);
  assert.ok(allowed > 30, `only ${allowed} paths were allowed — the corpus lost its near misses`);
});

test("a conversion queued before the library is held to the page it leaves from, too", () => {
  // `track` checks the page when it is called; on a parked page it calls the
  // loader and queues, and the library replays that call when it arrives.
  const page = hydrated("/upgrade");
  try {
    const id = configured(() => track("initiate_checkout"));
    const run = { sandbox: page.sandbox } as unknown as Run;
    const queued = (page.sandbox.fbq as { queue: unknown[] }).queue.length;
    assert.ok(queued > 0, "nothing was queued, so this read nothing");
    (page.sandbox.location as Record<string, unknown>).pathname = `/pack/${PACK}`;
    const out = replay(run);
    assert.deepEqual(sent(out), [], `the checkout ${id} was sent from /pack/<id>`);
  } finally {
    page.restore();
  }
  const clean = hydrated("/upgrade");
  try {
    const id = configured(() => track("initiate_checkout"));
    const out = replay({ sandbox: clean.sandbox } as unknown as Run);
    assert.equal(sent(out).filter((c) => (c[4] as { eventID?: string } | undefined)?.eventID === id).length, 1,
      "a checkout on a page that stayed clean never left the queue");
  } finally {
    clean.restore();
  }
});

test("the head script and pixelMaySeeQuery give one answer for every address", () => {
  // The script carries the rule in ES5 and the module in TypeScript; this is
  // what keeps the two transcriptions from drifting. /auth is on the PageView
  // list, so its view is exactly the script's answer.
  const battery = [...DIRTY, ...CLEAN, ...TOKENED].map(([, at]) => at).concat([
    { search: "?redirect=%2fpack%2f12" },
    { search: "?redirect=%2FPACK%2F12" },
    { search: "?redirect=%252fPaCk%252f12" },
    { search: "?Quiz=7" },
    { search: "?redirect=%2FPACKS%2F12" },
    { search: "?utm_content=PACK" },
    { search: "?redirect=%2Fpack" },
    { search: "?redirect=%2Fpacks%2F12" },
    { search: "?next=/share" },
    { search: "?a=%25" },
    { search: "?a=%" },
    { hash: "#pack=" },
    { search: "?q=1;quiz=7" },
    { search: "?redirect=%2Fupload%23top%3D1" },
    { hash: "#a%3" },
    { hash: "#" },
  ]);
  for (const at of battery) {
    const ts = pixelMaySeeQuery((at.search ?? "") + (at.hash ?? ""));
    assert.equal(pageViewsAt("/auth", at) === 1, ts, `the two rules disagree on ${spelled("/auth", at)}`);
  }
});

test("the rule after the path is the redaction's own list, not a second one", () => {
  // `pixelMaySeeQuery` reads the prefixes `redactPath` redacts; the key rule
  // takes each one's name from between its slashes. That only works while
  // every entry is a single lowercase segment with a slash either side.
  for (const prefix of ID_BEARING) {
    assert.match(prefix, /^\/[a-z]+\/$/, `${prefix} is not a single segment the key rule can name`);
    assert.notEqual(redactPath(`${prefix}x`), `${prefix}x`, `${prefix} is on the list but redactPath keeps it`);
    assert.equal(pixelMaySeeQuery(`?redirect=${encodeURIComponent(prefix + "x")}`), false);
    assert.equal(pixelMaySeeQuery(`?${prefix.slice(1, -1)}=x`), false);
  }
  const script = configured(() => preHydrationPixelScript());
  assert.ok(script.includes(`var Y=${JSON.stringify(ID_BEARING)},`),
    "the head script carries its own copy of the list instead of lib/funnel.ts's");
});

test("a conversion on such a page is kept first-party and never reaches the pixel", () => {
  // The same addresses, seen from `track`. The first-party copy still goes —
  // /api/events relays it to the Conversions API with the same event id and a
  // redacted source URL — but the browser's copy would carry the whole address
  // as `dl`, so it is not made, and neither is the library request.
  const cases: [string, Address, "lead" | "view_content" | "initiate_checkout"][] = [
    ["/auth", { search: `?redirect=%2Fpack%2F${PACK}` }, "lead"],
    ["/auth", { search: `?mode=signup&redirect=%252Fpack%252F${PACK}` }, "lead"],
    ["/onboarding", { search: `?next=%2Fpack%2F${PACK}` }, "lead"],
    ["/voice-tutor", { search: `?pack=${PACK}&mode=lecture` }, "initiate_checkout"],
    ["/try", { hash: `#/pack/${PACK}` }, "view_content"],
  ];
  for (const [path, at, event] of cases) {
    const page = hydrated(path, "", at);
    try {
      const id = configured(() => track(event));
      assert.match(id, /\S/, `${spelled(path, at)}: track returned no event id`);
      // A checkout is a signed-in event, sent by `fetch` with the session's
      // token rather than by beacon (`SIGNED_IN_EVENTS` in lib/funnel.ts).
      if (event !== "initiate_checkout") {
        assert.deepEqual(page.beacons, ["/api/events"], `${spelled(path, at)}: the first-party copy was lost`);
      }
      const pixel = page.queued().filter((c) => c[0] === "track" || c[0] === "trackSingle");
      assert.deepEqual(pixel, [], `${spelled(path, at)} handed the pixel an event, and with it the address`);
      if (!pixelLoadsOn(path)) {
        assert.deepEqual(page.loaded, [], `${spelled(path, at)} loaded the library for an event it may not send`);
      }
    } finally {
      page.restore();
    }
  }
});

test("a conversion on a clean address still reaches the pixel, with the log's id", () => {
  const cases: [string, Address, "lead" | "view_content", string][] = [
    ["/auth", { search: "?mode=signup" }, "lead", "Lead"],
    ["/try", { search: "?utm_source=ig&utm_medium=paid" }, "view_content", "ViewContent"],
    ["/try", { search: "?utm_source=share&utm_medium=pack" }, "lead", "Lead"],
  ];
  for (const [path, at, event, name] of cases) {
    const page = hydrated(path, "", at);
    try {
      const id = configured(() => track(event));
      assert.deepEqual(page.beacons, ["/api/events"]);
      const sent = page.queued().filter((c) => c.includes(name));
      assert.equal(sent.length, 1, `${spelled(path, at)}: the ${name} never reached the pixel`);
      assert.deepEqual(sent[0].at(-1), { eventID: id }, `${spelled(path, at)}: the ${name} lost its event id`);
      assert.deepEqual(page.loaded, [FBEVENTS_SRC], `${spelled(path, at)}: the library was never requested`);
    } finally {
      page.restore();
    }
  }
});

test("track logs first-party before it decides anything about Meta", () => {
  const file = withoutComments(src("lib/pixel-boot.ts"));
  const body = file.slice(file.indexOf("export function track("));
  const logged = body.indexOf("trackFunnel(");
  const firstReturn = body.indexOf("return eventId");
  assert.ok(logged !== -1 && logged < firstReturn,
    "an event can now leave through the pixel without reaching the log we own");
});

test("track is the only thing in this app that calls fbq", () => {
  // The rule the header of lib/pixel-boot.ts states, enforced rather than
  // asked for. Every scoping decision in this file is reachable only through
  // that one function; a second caller is a second set of rules.
  const offenders = sources()
    .filter(([path]) => path !== "lib/pixel-boot.ts")
    .filter(([, text]) => /\bfbq\s*\(|window\.fbq|\bfbq\b\s*\[/.test(withoutComments(text)))
    .map(([path]) => path);
  assert.deepEqual(offenders, [], "these call the pixel directly instead of going through track");
});

// ── The two event tables, and the one property that matters ────────────────

test("every event both halves send, they send under the same Meta name", () => {
  // A pixel report and a server report of one event deduplicate on the shared
  // event id — but only if Meta is being told about the same event. Two names
  // for one thing is two events, and it double-counts every conversion an ad
  // set is optimising on.
  for (const [event, capiName] of Object.entries(CAPI_EVENTS)) {
    const pixelName = pixelEventName(event);
    if (pixelName === null) continue;
    assert.equal(pixelName, capiName, `${event} is reported twice under two names`);
  }
});

test("the demo view is reported by both halves, under one name", () => {
  // `view_content` used to be browser-only, on the argument that the pixel
  // reports it most reliably. The header of lib/capi.ts denies that premise
  // for an in-app webview with a partitioned cookie jar, which is where ~100%
  // of this campaign's traffic arrives — and this event fires on the advert's
  // own landing page, so it is the one most exposed to a browser report that
  // never arrives. Naming it here and there under one string is the whole of
  // what keeps two reports one event.
  assert.equal(PIXEL_EVENTS.view_content, "ViewContent");
  assert.equal(CAPI_EVENTS.view_content, "ViewContent");
  assert.equal(pixelEventName("view_content"), CAPI_EVENTS.view_content);
});

test("track hands the pixel the same id it handed the log", () => {
  // The deduplication contract, read off the function rather than trusted.
  // One id is minted, `trackFunnel` is given it, and `fbq` is given it as
  // `eventID`. A second mint anywhere in here is a second event at Meta and a
  // doubled count for every conversion an ad set optimises on — which now
  // includes the landing-page view, since that relays too.
  const file = withoutComments(src("lib/pixel-boot.ts"));
  const at = file.indexOf("export function track(");
  assert.notEqual(at, -1, "track is gone from lib/pixel-boot.ts");
  // `block` takes the index of the opening brace, not a name: the signature
  // holds a `{}` default, so the first brace after it is the wrong one.
  const body = block(file, file.indexOf("{", file.indexOf("): string", at)));
  assert.equal((body.match(/newEventId\(\)/g) ?? []).length, 1, "track mints more than one id");
  assert.match(body, /trackFunnel\(event, \{ \.\.\.extra, eventId \}\)/);
  assert.match(body, /send\("trackSingle", pixelId\(\), name, params, \{ eventID: eventId \}\)/);
});

test("the browser never reports a purchase, and the server always does", () => {
  // A payment is known to have settled by the Lemon Squeezy webhook and by
  // nothing in a browser. A pixel Purchase would carry a different id from the
  // webhook's, and would count revenue a failed or refunded charge never made.
  assert.equal(pixelEventName("purchase"), null);
  assert.equal(PIXEL_EVENTS.purchase, undefined);
});

test("page_view is ours alone; the pixel reports its own", () => {
  assert.equal(pixelEventName("page_view"), null);
  assert.equal(CAPI_EVENTS.page_view, undefined);
});

test("both tables name only events the taxonomy has", () => {
  const known = new Set<string>(FUNNEL_EVENTS);
  for (const event of Object.keys(PIXEL_EVENTS)) {
    assert.ok(known.has(event), `${event} is not a funnel event, so nothing can ever send it`);
  }
});

test("a name off Object.prototype is not an event", () => {
  for (const name of ["constructor", "toString", "__proto__", "valueOf", "hasOwnProperty"]) {
    assert.equal(pixelEventName(name), null, `${name} was answered for as if it were an event`);
  }
});

// ── Advanced Matching, hashed the same way on both sides ───────────────────

test("the browser's hash is the server's hash", async () => {
  // Meta hashes their side the same way and matches on the digest. A different
  // normalisation is not a wrong match — it is silently no match, visible only
  // as a match quality score that will not move.
  for (const raw of ["Sam@Example.com", "  reader@stydra.xyz  ", "a.b+tag@mail.co.uk"]) {
    const browser = await sha256Hex(raw.trim().toLowerCase());
    assert.equal(browser, hashEmail(raw), `${raw} hashes differently in the two halves`);
  }
  const id = "0f8fad5b-d9cb-469f-a165-70867728950e";
  assert.equal(await sha256Hex(id), hashId(id));
});

test("nothing unhashed is handed to the pixel", () => {
  const file = withoutComments(src("lib/pixel-boot.ts"));
  const body = file.slice(file.indexOf("export async function setPixelIdentity("));
  const identity = body.slice(0, body.indexOf("\nexport "));
  assert.doesNotMatch(identity, /matching\.em = email/, "the plain address was sent as a match key");
  assert.match(identity, /const em = await sha256Hex\(email\)/);
  assert.match(identity, /const external = await sha256Hex\(userId\)/);
});

// ── Consent, decided before the library is even requested ──────────────────

/**
 * The head script in a browser with a given cookie jar and privacy signal.
 *
 * Separate from `runScript` because it sets a privacy signal that one has no
 * way to, and because it names the two facts this section is about. `installed`
 * is whether Meta's snippet ran at all, and `parked` is whether the loader was
 * defined for a later Accept to call — the two are independent, and the
 * difference between them is the whole design.
 */
function runConsent(
  pathname: string,
  jar: string,
  gpc?: unknown,
): { installed: boolean; parked: boolean; loaded: string[]; calls: Call[] } {
  const run = runScript(pathname, jar, { gpc });
  // `loaded` is read with the page done — loaded, idle — because a landing
  // page asks for the library only then, and "nothing yet" is not "nothing".
  run.settle();
  return {
    installed: run.sandbox.fbq !== undefined,
    parked: run.boot !== undefined,
    loaded: run.loaded,
    calls: run.calls,
  };
}

test("the head script reads the consent cookie and the GPC signal", () => {
  const script = configured(() => preHydrationPixelScript());
  assert.ok(script.includes(CONSENT_COOKIE), "the stored choice is not consulted");
  assert.ok(script.includes(REGION_COOKIE), "the region is not consulted");
  assert.ok(script.includes("document.cookie"), "nothing reads the cookie jar");
  assert.match(script, /globalPrivacyControl===true/, "Global Privacy Control is not read");
});

test("a stored opt-out gets no library, no init and no PageView", () => {
  const denied = runConsent("/try", `${CONSENT_COOKIE}=denied`);
  assert.equal(denied.installed, false, "fbevents.js was stubbed for someone who opted out");
  assert.deepEqual(denied.loaded, [], "Meta's loader was requested anyway");
  assert.deepEqual(denied.calls, []);
  // Still defined, so pressing Accept later has something to call.
  assert.equal(denied.parked, true, `${PIXEL_BOOT_GLOBAL} was not parked for a later grant`);
});

test("an EEA visitor who has not answered is pending, and pending is nothing", () => {
  const pending = runConsent("/try", `${REGION_COOKIE}=eu`);
  assert.equal(pending.installed, false, "the pixel loaded before the question was asked");
  assert.deepEqual(pending.loaded, []);
  assert.equal(pending.parked, true);

  // And answering yes is what turns it on — the same visitor, one cookie later.
  const granted = runConsent("/try", `${REGION_COOKIE}=eu; ${CONSENT_COOKIE}=granted`);
  assert.equal(granted.installed, true, "an explicit grant still did not load the pixel");
  assert.deepEqual(granted.loaded, [FBEVENTS_SRC]);
  assert.ok(
    granted.calls.some((c) => c[0] === "trackSingle" && c[1] === TEST_PIXEL && c[2] === "PageView"),
    "the PageView an accepting visitor is owed never fired",
  );
});

test("Global Privacy Control is honoured, and an explicit grant outranks it", () => {
  assert.equal(runConsent("/try", "", true).installed, false, "GPC was ignored");
  // Only the spec's literal true. A string is not the signal.
  assert.equal(runConsent("/try", "", "1").installed, true, "a truthy string was read as the signal");
  assert.equal(
    runConsent("/try", `${CONSENT_COOKIE}=granted`, true).installed,
    true,
    "someone who pressed Accept on this site was overruled by a browser default",
  );
});

test("outside the EEA, with no signal and no answer, nothing changes", () => {
  // The default this app shipped with, and the one the ad campaign runs on.
  const plain = runConsent("/try", "stydra_anon=abc; theme=dark");
  assert.equal(plain.installed, true, "a visitor with no consent question to answer lost the pixel");
  assert.deepEqual(plain.loaded, [FBEVENTS_SRC]);
});

test("a cookie whose name merely ends in the consent cookie's is not it", () => {
  // `('; '+jar).split('; name=')` anchors on the boundary; a suffix match here
  // would let any cookie named `x_stydra_consent` switch the pixel on or off.
  assert.equal(runConsent("/try", `not_${CONSENT_COOKIE}=denied`).installed, true);
  assert.equal(runConsent("/try", `not_${REGION_COOKIE}=eu`).installed, true);
});

test("denied, pending, GPC and a crawler get no fbq and no request, however long they stay", () => {
  // The wait for `load` adds listeners and timers; none of them may be a way
  // around the consent and robot checks. Each visitor here loads the page,
  // lets it go idle, taps, types and scrolls — and is handed nothing.
  const refused: [string, string, { gpc?: unknown; userAgent?: string }][] = [
    ["a stored opt-out", `${CONSENT_COOKIE}=denied`, {}],
    ["an EEA visitor who has not answered", `${REGION_COOKIE}=eu`, {}],
    ["Global Privacy Control", "", { gpc: true }],
    ["Meta's link fetcher", "", { userAgent: "facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)" }],
  ];
  for (const [who, jar, opts] of refused) {
    for (const path of ["/", "/try", "/auth", "/upgrade"]) {
      for (const idle of [true, false]) {
        const page = runScript(path, jar, { ...opts, idle });
        page.fire("scroll");
        page.settle();
        for (const type of ["pointerdown", "keydown", "scroll"]) page.fire(type);
        page.idle();
        assert.equal(page.sandbox.fbq, undefined, `${who} on ${path} was handed the fbq stub`);
        assert.deepEqual(page.loaded, [], `${who} on ${path} caused a request for fbevents.js`);
      }
    }
  }
});

test("the head script leaves fbq, _fbq and its loader on window, and nothing else", () => {
  // A classic script's top-level `var` is a property of `window`, and this
  // one used to leave nineteen of them — `T`, `u`, `C`, `P`, `OK` and the rest
  // — for any other script on the page to collide with. What it may leave is
  // what something else looks for by name: Meta's library finds `fbq` and
  // `_fbq`, and `bootPixel`/`track` find the parked loader. Read on every
  // road through the script: installed, parked then booted, refused by
  // consent, and a robot, which gets nothing at all.
  const ALLOWED = new Set(["fbq", "_fbq", PIXEL_BOOT_GLOBAL]);
  const added = (run: Run) => Object.keys(run.sandbox).filter((k) => !run.before.includes(k)).sort();
  const roads: [string, string, string, { gpc?: unknown; userAgent?: string }, string[]][] = [
    ["installed at once", "/upgrade", "", {}, ["_fbq", PIXEL_BOOT_GLOBAL, "fbq"]],
    ["installed after load", "/try", "", {}, ["_fbq", PIXEL_BOOT_GLOBAL, "fbq"]],
    ["parked, then booted", "/vs/quizlet", "", {}, ["_fbq", PIXEL_BOOT_GLOBAL, "fbq"]],
    ["a stored opt-out", "/", `${CONSENT_COOKIE}=denied`, {}, [PIXEL_BOOT_GLOBAL]],
    ["an EEA visitor who has not answered", "/try", `${REGION_COOKIE}=eu`, {}, [PIXEL_BOOT_GLOBAL]],
    ["Global Privacy Control", "/auth", "", { gpc: true }, [PIXEL_BOOT_GLOBAL]],
    ["Meta's link fetcher", "/try", "", { userAgent: "facebookexternalhit/1.1" }, []],
  ];
  for (const [road, path, jar, opts, expected] of roads) {
    const run = runScript(path, jar, opts);
    for (const k of added(run)) assert.ok(ALLOWED.has(k), `${road} on ${path} left a global named ${k}`);
    if (road === "parked, then booted") run.boot?.();
    run.settle();
    assert.deepEqual(added(run), expected.slice().sort(), `${road} on ${path} left a different set of globals`);
  }
});

test("the consent read is in the dialect every phone in the audience runs", () => {
  // The same rule tests/funnel-pixel-crawler.test.ts holds the crawler guard
  // to: this ships as source and nothing transpiles it.
  const script = configured(() => preHydrationPixelScript());
  assert.doesNotMatch(script, /=>/, "an arrow function reached the head script");
  assert.doesNotMatch(script, /\blet\b|\bconst\b/, "a block-scoped declaration reached the head script");
  assert.doesNotMatch(script, /\.includes\(/, "Array.prototype.includes reached the head script");
});

// ── Loading late: `track` and Accept on a page the head script parked ──────

/** Instagram's in-app browser on an iPhone: the audience, not a robot. */
const INSTAGRAM =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 329.0.0.41.93 (iPhone14,3; iOS 17_5)";

/**
 * The head script, then hydration: the real script's sandbox made into the
 * `window` that `track` and `bootPixel` read. So the loader they call is the
 * one the script parked, and the `fbq` they find afterwards is the stub it
 * installs — nothing here stands in for either.
 */
function hydrated(pathname: string, jar = "", at: Address = {}) {
  const run = runScript(pathname, jar, at);
  const g = globalThis as Record<string, unknown>;
  const saved = {
    window: g.window,
    document: g.document,
    // A getter on node's globalThis, replaced through its descriptor.
    navigator: Object.getOwnPropertyDescriptor(globalThis, "navigator"),
  };
  const store = new Map<string, string>();
  run.sandbox.localStorage = {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, String(value)),
    removeItem: (key: string) => void store.delete(key),
  };
  Object.assign(run.sandbox.location as object, {
    search: at.search ?? "", hash: at.hash ?? "", protocol: "https:",
    href: `https://stydra.xyz${pathname}${at.search ?? ""}${at.hash ?? ""}`,
  });
  const beacons: string[] = [];
  g.window = run.sandbox;
  g.document = run.sandbox.document;
  Object.defineProperty(g, "navigator", {
    configurable: true,
    value: { userAgent: INSTAGRAM, sendBeacon: (url: string) => beacons.push(url) > 0 },
  });
  const restore = () => {
    g.window = saved.window;
    g.document = saved.document;
    if (saved.navigator) Object.defineProperty(g, "navigator", saved.navigator);
    else delete g.navigator;
  };
  return { ...run, beacons, restore };
}

test("track loads the parked library for an event Meta hears, on a page it may see", () => {
  // The use-case pages are off the list, and components/UseCaseDemo.tsx fires
  // `lead` from them. The Lead must still reach Meta: the stub queues it the
  // moment the library is requested, and replays it when the file arrives.
  const page = hydrated("/handwritten-notes-to-flashcards");
  try {
    assert.deepEqual(page.loaded, [], "the page loaded the library before anything asked");
    const id = configured(() => track("lead"));
    assert.deepEqual(page.beacons, ["/api/events"], "the first-party copy was lost");
    assert.deepEqual(page.loaded, [FBEVENTS_SRC], "a Lead on a parked page never loaded the library");
    assert.deepEqual(page.queued(), [
      ["set", "autoConfig", false, TEST_PIXEL],
      ["init", TEST_PIXEL],
      ["set", "trackSingleOnly", true, TEST_PIXEL],
      ["trackSingle", TEST_PIXEL, "Lead", {}, { eventID: id }],
    ], "the Lead was lost, reordered, or sent with a view this page is not on the list for");
    configured(() => track("lead"));
    assert.equal(page.loaded.length, 1, "a second event requested the library a second time");
  } finally {
    page.restore();
  }
});

test("a conversion on a landing page requests the library at once, whatever the wait", () => {
  // /try fires view_content at hydration and the demo's lead after it, and
  // the landing page has only queued the stub by then — `load` may be seconds
  // away on a slow connection. The event must not wait for it: a conversion is
  // what an ad set optimises on, and a visitor who converts and leaves before
  // `load` would otherwise take it with them.
  for (const [event, name] of [["view_content", "ViewContent"], ["lead", "Lead"]] as const) {
    const page = hydrated("/try");
    try {
      assert.deepEqual(page.loaded, [], "the landing page requested the library before anything asked");
      const id = configured(() => track(event));
      assert.deepEqual(page.loaded, [FBEVENTS_SRC], `${event} waited for the page to load`);
      assert.deepEqual(page.queued(), [
        ["set", "autoConfig", false, TEST_PIXEL],
        ["init", TEST_PIXEL],
        ["set", "trackSingleOnly", true, TEST_PIXEL],
        ["trackSingle", TEST_PIXEL, "PageView"],
        ["trackSingle", TEST_PIXEL, name, {}, { eventID: id }],
      ], `the ${name} was lost, or overtook the view queued ahead of it`);
    } finally {
      page.restore();
    }
  }
});

test("the library is requested once, whatever asks for it and in whatever order", () => {
  const page = hydrated("/try");
  try {
    page.fire("scroll");
    configured(() => track("view_content"));
    page.load();
    page.fire("pointerdown");
    page.fire("keydown");
    page.idle();
    page.boot?.();
    configured(() => {
      track("lead");
      bootPixel();
    });
    page.settle();
    assert.deepEqual(page.loaded, [FBEVENTS_SRC], "fbevents.js was requested more than once");
  } finally {
    page.restore();
  }
  // And with nobody converting: the scheduled request and the visitor's own
  // interactions race, and still one request, with the listeners gone after.
  for (const order of [["pointerdown", "idle"], ["idle", "pointerdown"]]) {
    const page = runScript("/");
    page.load();
    for (const step of order) {
      if (step === "idle") page.idle();
      else page.fire(step);
    }
    page.fire("scroll");
    page.fire("keydown");
    page.boot?.();
    assert.deepEqual(page.loaded, [FBEVENTS_SRC], `requested more than once when ${order.join(" then ")}`);
    for (const type of ["pointerdown", "keydown", "scroll"]) {
      assert.equal(page.listening(type), 0, `a ${type} listener outlived the request it was for`);
    }
  }
});

test("track loads nothing for an event Meta never hears, or from a page it may not see", () => {
  // The placement the parking depends on. These three fire on load from
  // signed-in screens; a boot above the event-name gate would put the ~400 ms
  // task back on every one of them.
  const signedIn = hydrated("/dashboard");
  try {
    configured(() => {
      track("page_view");
      track("return_visit");
      track("upgrade_shown");
    });
    assert.equal(signedIn.beacons.length, 3, "the first-party copies were lost");
    assert.deepEqual(signedIn.loaded, [], "an event with no Meta name loaded Meta's library");
  } finally {
    signedIn.restore();
  }
  // And a Meta-named event on a page whose URL holds a pack id loads nothing
  // either: the library would never be told anything there, and loading it
  // is its own request to facebook.com.
  const pack = hydrated("/pack/9d1e");
  try {
    configured(() => track("lead"));
    assert.deepEqual(pack.loaded, [], "the library was loaded on a page whose URL holds a pack id");
    assert.deepEqual(pack.queued(), []);
  } finally {
    pack.restore();
  }
});

test("Accept loads the library where a fresh load would have, and nowhere else", () => {
  // `bootPixel` is what the consent strip calls. It does what the head script
  // would have done had the answer been yes when it ran — including leaving a
  // comparison page parked.
  const pending = `${REGION_COOKIE}=eu`;
  const granted = `${pending}; ${CONSENT_COOKIE}=granted`;

  const landing = hydrated("/try", pending);
  try {
    assert.deepEqual(landing.loaded, [], "the pixel loaded before the question was answered");
    (landing.sandbox.document as { cookie: string }).cookie = `${CONSENT_COOKIE}=granted`;
    configured(() => bootPixel());
    assert.deepEqual(landing.loaded, [FBEVENTS_SRC], "Accept on the ad's landing page loaded nothing");
    assert.deepEqual(landing.queued().at(-1), ["trackSingle", TEST_PIXEL, "PageView"], "Accept did not send the view it was owed");
  } finally {
    landing.restore();
  }

  const comparison = hydrated("/vs/quizlet", granted);
  try {
    configured(() => bootPixel());
    assert.deepEqual(comparison.loaded, [], "Accept on a parked page spent the load the head script declined");
  } finally {
    comparison.restore();
  }
});

/**
 * The strip, held to the two things about it that are not styling.
 *
 * There is no DOM in this suite and nothing renders React, so these read the
 * component's source. That is weaker than a render for layout and exactly as
 * strong as one for the two facts that matter: which state draws the strip,
 * and what pressing Accept does. Both are one branch each, and a source scan
 * can see a branch.
 */
const STRIP = withoutComments(src("components/ConsentStrip.tsx"));

/** The body of a `const <name> = () => { … }` handler in the strip. */
function stripHandler(name: string): string {
  const at = STRIP.indexOf(`const ${name} = () => {`);
  assert.notEqual(at, -1, `the strip has no ${name} handler where this test looks for one`);
  return block(STRIP, STRIP.indexOf("{", at));
}

test("the strip draws for one consent state and returns null for the rest", () => {
  // "granted" and "denied" are both answers. Asking a second time is the
  // failure this guards: a visitor who pressed Decline and is asked again on
  // the next page has not been given a choice, they have been worn down.
  assert.match(
    STRIP,
    /if \(state !== "pending"\) return null;/,
    "the strip's render is not gated on the pending state alone",
  );
  // And the state is the one lib/funnel.ts computes, not a local guess.
  assert.match(STRIP, /setState\(readConsent\(\)\)/, "the strip does not read the shared consent rule");
  // Fixed, because /try is the page an ad click lands on and a bar that
  // reflowed it would push the paste box under the fold.
  assert.match(STRIP, /className="fixed left-0 right-0/, "the strip is not fixed to the viewport");
});

test("Accept fires the PageView the head script parked, Decline fires nothing", () => {
  const accept = stripHandler("accept");
  assert.match(accept, /setConsent\("granted"\)/, "Accept does not record the answer");
  assert.match(accept, /bootPixel\(\)/, "Accept does not boot the pixel the head script skipped");

  const decline = stripHandler("decline");
  assert.match(decline, /setConsent\("denied"\)/, "Decline does not record the answer");
  assert.doesNotMatch(decline, /bootPixel/, "Decline loaded Meta's library anyway");
  assert.doesNotMatch(decline, /fbq/, "Decline touched the pixel");
});

test("the two answers are offered at the same weight", () => {
  // Not a style opinion. A Decline drawn smaller, greyer or lighter than an
  // Accept is the pattern the GDPR guidelines name, and the only way to be
  // sure the two match is for there to be one class and one style object
  // between them rather than two that happen to agree today.
  assert.equal(
    STRIP.split("className={button}").length - 1, 2,
    "the strip's two answer buttons do not share one class",
  );
  assert.equal(
    STRIP.split("style={buttonStyle}").length - 1, 2,
    "the strip's two answer buttons do not share one style",
  );
  for (const key of ["consent.accept", "consent.decline", "consent.privacy"]) {
    assert.ok(STRIP.includes(`t("${key}")`), `the strip does not say ${key}`);
  }
  assert.match(STRIP, /href="\/privacy#choices"/, "the strip does not link to the standing control");
});

test("the layout draws the strip once, and the standing control is reachable without it", () => {
  const layout = withoutComments(src("app/layout.tsx"));
  assert.equal(
    layout.split("<ConsentStrip />").length - 1, 1,
    "the consent strip is rendered other than exactly once",
  );
  // The strip is answered once and never returns. PrivacyChoices is the way
  // back, and a footer link is what makes it findable.
  const choices = withoutComments(src("components/PrivacyChoices.tsx"));
  assert.match(choices, /setConsent\("denied"\)/, "the standing control cannot turn measurement off");
  assert.match(choices, /bootPixel\(\)/, "the standing control cannot turn measurement back on");
  // The literal used to sit in app/landing-page.tsx's own footer markup, which
  // is why this looked there. It moved into components/PublicFooter.tsx when
  // the nine translated landing pages were given a footer at all — /es, /fr,
  // /pt, /de, /hi, /zh, /ja, /ko and /si had been rendering a price and a live
  // checkout button under no Terms, no Privacy and no way back to this switch,
  // and those nine are the pages the ads point at. So the link is checked where
  // it is written now, and both surfaces are checked for rendering the
  // component that carries it: one page reaching it was what this assertion
  // stood for, and ten reaching it is what it should have been asking.
  assert.match(
    withoutComments(src("components/PublicFooter.tsx")),
    /"\/privacy#choices"/,
    "no public page links to the standing control",
  );
  for (const rel of ["app/landing-page.tsx", "components/LocalizedLanding.tsx"]) {
    assert.match(
      withoutComments(src(rel)),
      /<(PublicFooter|LegalLinks)\b/,
      `${rel} renders no footer, so the standing control is unreachable from it`,
    );
  }
});
