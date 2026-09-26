/**
 * The half of the crawler filter that runs in the page.
 *
 * lib/crawler.ts refuses a robot's beacon at the top of /api/events, and
 * tests/funnel-log.test.ts holds it to that. But the pixel is a second
 * transport that never passes through that route: the head script loads
 * fbevents.js and Meta's own library reports a PageView from the page,
 * straight to facebook.com, under the advert's `fbclid`. Meta's link fetcher
 * executes JavaScript — the header of lib/crawler.ts records the visit that
 * proved it — so every beacon the route refused still had a pixel twin that
 * arrived. This file covers the change that closes that: the pre-hydration
 * script reads `navigator.userAgent` against `PIXEL_CRAWLER_TOKENS` before it
 * inserts the library, and `track` asks `isCrawler` before it calls `fbq`.
 *
 * Both directions are asserted, for the reason tests/crawler.test.ts gives: a
 * robot let through inflates the number an ad set optimises on, and a person
 * refused loses the Lead the campaign paid for. The user agents are the ones
 * this funnel actually meets — Meta's fetchers on one side, Instagram's in-app
 * browser on the other.
 *
 * tests/pixel-boot.test.ts owns the rest of the script's contract (autoConfig
 * before init, the async loader, the PageView allowlist) and runs it with no
 * `navigator` at all, which the guard must read as a person — that case is
 * kept here so the two suites cannot drift apart on it.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createContext, runInContext } from "node:vm";
import { CRAWLER_TOKENS, BOT_VERSION_MARKER, PIXEL_CRAWLER_TOKENS, isCrawler } from "../lib/crawler";
import {
  FBEVENTS_SRC,
  PIXEL_PAGE_VIEW_PATHS,
  preHydrationPixelScript,
  setPixelIdentity,
  track,
} from "../lib/pixel-boot";
import { CONSENT_COOKIE, REGION_COOKIE, logEvent } from "../lib/funnel";

const TEST_PIXEL = "1234567890123456";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Meta's link fetcher, as it announced itself in the visit lib/crawler.ts describes. */
const FETCHER = "facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)";
/** Meta's newer crawler, which shares nothing but the vendor with the string above. */
const META_AGENT = "meta-externalagent/1.1 (+https://developers.facebook.com/docs/sharing/webmasters/crawler)";
/** The audience: a student who tapped the advert inside Instagram on an iPhone. */
const INSTAGRAM =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 329.0.0.41.93 (iPhone14,3; iOS 17_5)";
const SAFARI =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1";
/** A phone brand whose name contains "bot": the near-miss tests/crawler.test.ts keeps honest. */
const CUBOT = "Mozilla/5.0 (Linux; Android 10; CUBOT_X30) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.120 Mobile Safari/537.36";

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

/**
 * The script with its outer try/catch removed. In the page that wrapper is
 * right — a head script must never break the page — but under test it would
 * turn a thrown error into the same silence a refused robot produces, and a
 * suite that cannot tell "refused" from "crashed" proves nothing. Anything the
 * script throws now fails the test that ran it.
 */
function unguarded(script: string): string {
  assert.ok(
    script.startsWith("try{") && script.endsWith("}catch(e){}"),
    "the script's shape changed; re-read lib/pixel-boot.ts",
  );
  return script.slice("try{".length, -"}catch(e){}".length);
}

type Call = unknown[];
type Run = { installed: boolean; calls: Call[]; loaded: string[] };

/**
 * Runs the head script in a page whose browser announces `userAgent`, or one
 * with no `navigator` at all when it is undefined. `installed` is whether the
 * fbq stub was created — the first thing Meta's snippet does, so its absence
 * means the snippet never ran.
 *
 * `loaded` is read after the page has finished: `load` fired, every idle
 * callback and timer run, a tap. A landing page requests the library only
 * after its own load, so an empty list read any earlier would prove nothing
 * about a crawler.
 */
function runScriptAs(pathname: string, userAgent: string | undefined): Run {
  const loaded: string[] = [];
  const first = {
    parentNode: {
      insertBefore: (t: { src?: string }) => {
        loaded.push(t.src ?? "");
      },
    },
  };
  const document: Record<string, unknown> = {
    readyState: "loading",
    createElement: () => ({}) as Record<string, unknown>,
    getElementsByTagName: () => [first],
  };
  const listeners = new Map<string, ((e: unknown) => void)[]>();
  const later: (() => void)[] = [];
  const fire = (type: string) => {
    for (const fn of [...(listeners.get(type) ?? [])]) fn({ type });
  };
  const sandbox: Record<string, unknown> = {
    document,
    location: { pathname },
    addEventListener: (type: string, fn: (e: unknown) => void) => {
      listeners.set(type, [...(listeners.get(type) ?? []), fn]);
    },
    removeEventListener: (type: string, fn: (e: unknown) => void) => {
      listeners.set(type, (listeners.get(type) ?? []).filter((f) => f !== fn));
    },
    setTimeout: (run: () => void) => later.push(run),
    requestIdleCallback: (run: () => void) => later.push(run),
  };
  if (userAgent !== undefined) sandbox.navigator = { userAgent };
  sandbox.window = sandbox;
  createContext(sandbox);
  runInContext(unguarded(configured(() => preHydrationPixelScript())), sandbox);
  document.readyState = "complete";
  fire("load");
  for (const run of later.splice(0)) run();
  fire("pointerdown");
  const fbq = sandbox.fbq as { queue?: Call[] } | undefined;
  // Array.from twice: the queue and each argument list were built in the vm
  // realm, and assert.deepEqual compares prototypes.
  const queued = Array.from(fbq?.queue ?? []);
  return {
    installed: fbq !== undefined,
    calls: queued.map((args) => Array.from(args as ArrayLike<unknown>)),
    loaded,
  };
}

test("Meta's own fetchers are handed no library on any page the pixel watches", () => {
  for (const ua of [FETCHER, META_AGENT]) {
    for (const pathname of PIXEL_PAGE_VIEW_PATHS) {
      const run = runScriptAs(pathname, ua);
      assert.equal(run.installed, false, `${ua} on ${pathname} was handed the fbq stub`);
      assert.deepEqual(run.loaded, [], `${ua} on ${pathname} caused a request for fbevents.js`);
      assert.deepEqual(run.calls, [], `${ua} on ${pathname} queued a pixel call`);
    }
  }
});

test("the audience the advert buys gets the library, the init and the PageView", () => {
  for (const ua of [INSTAGRAM, SAFARI, CUBOT]) {
    const run = runScriptAs("/try", ua);
    assert.equal(run.installed, true, `${ua} was refused the pixel`);
    assert.deepEqual(run.loaded, [FBEVENTS_SRC], `${ua} did not load fbevents.js`);
    assert.deepEqual(
      run.calls.map((call) => call[0]),
      ["set", "init", "set", "trackSingle"],
      `${ua} got a different sequence of pixel calls`,
    );
    assert.deepEqual(run.calls[2], ["set", "trackSingleOnly", true, TEST_PIXEL]);
    assert.deepEqual(run.calls[3], ["trackSingle", TEST_PIXEL, "PageView"]);
  }
});

test("no navigator reads as a person, the way tests/pixel-boot.test.ts runs the script", () => {
  // The guard reads `window.navigator&&window.navigator.userAgent||''`: a
  // browser that hides its user agent is a browser, not a robot, and the
  // sibling suite's harness relies on exactly this.
  const run = runScriptAs("/try", undefined);
  assert.equal(run.installed, true);
  assert.deepEqual(run.loaded, [FBEVENTS_SRC]);
  assert.deepEqual(run.calls.at(-1), ["trackSingle", TEST_PIXEL, "PageView"]);
});

test("the page refuses nobody the server would keep", () => {
  // The browser list is the shorter one, and every name on it must also be a
  // crawler to `isCrawler`: otherwise a visitor could reach /api/events as a
  // person while the pixel had already treated them as a robot, and Meta would
  // hold a Lead with no PageView in front of it. The `satisfies` on the list
  // enforces the set relation at compile time; this is the behavioural twin.
  for (const token of PIXEL_CRAWLER_TOKENS) {
    assert.ok(
      (CRAWLER_TOKENS as readonly string[]).includes(token) || token === BOT_VERSION_MARKER,
      `${token} is on the pixel's list but not the server's`,
    );
    const ua = `Mozilla/5.0 (compatible; ${token}1.0)`;
    assert.equal(isCrawler(ua), true, `${token} is not a crawler to the server`);
    assert.equal(runScriptAs("/try", ua).installed, false, `${token} was not refused by the page`);
  }
  // And the two lists agree on the people above, so the pair is a real pair.
  for (const ua of [INSTAGRAM, SAFARI, CUBOT]) assert.equal(isCrawler(ua), false, ua);
  for (const ua of [FETCHER, META_AGENT]) assert.equal(isCrawler(ua), true, ua);
});

test("the guard is written in the dialect every phone in the audience runs", () => {
  // The head script is not compiled by Next: it is a string, inserted verbatim
  // before hydration, in browsers the bundler's targets never see. A modern
  // token there is a SyntaxError that Meta's snippet would swallow along with
  // the whole script — a silent pixel on exactly the old phones an ad reaches.
  const script = configured(() => preHydrationPixelScript());
  assert.ok(script.includes(".indexOf("), "the guard should test tokens with indexOf");
  assert.doesNotMatch(script, /=>/, "an arrow function reached the head script");
  assert.doesNotMatch(script, /\b(?:const|let)\b/, "a block-scoped declaration reached the head script");
  assert.doesNotMatch(script, /\.includes\(/, "Array.prototype.includes reached the head script");
  assert.doesNotMatch(script, /`/, "a template literal reached the head script");
});

/**
 * A page after hydration: the globals `track` and the funnel log reach for,
 * with a spy where fbq would be.
 *
 * `jar` is `document.cookie`, which is where the consent state is read from,
 * and `gpc` is the browser's Global Privacy Control property. Both default to
 * the state every test above this line runs in — no stored answer, no signal,
 * no region — which is "granted", and which is what the audience this campaign
 * buys is actually in.
 */
function browser(userAgent: string, pathname = "/try", jar = "", gpc?: unknown) {
  const g = globalThis as Record<string, unknown>;
  const saved = {
    window: g.window,
    document: g.document,
    localStorage: g.localStorage,
    // Node's own navigator is a getter on globalThis; a plain assignment would
    // be swallowed, so it is replaced through its descriptor and put back.
    navigator: Object.getOwnPropertyDescriptor(globalThis, "navigator"),
  };
  const fbqCalls: unknown[][] = [];
  const beacons: string[] = [];
  const store = new Map<string, string>();
  const localStorage = {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, String(value));
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
  };
  g.localStorage = localStorage;
  // A jar that appends, the way a browser's does. A plain `{ cookie }` object
  // replaces the whole string on every write, so the first `document.cookie =`
  // anywhere in the code under test would silently erase the fixture — and a
  // test that erases the consent cookie before the consent is read passes for
  // the wrong reason.
  const jarred = new Map<string, string>();
  for (const part of jar.split(";")) {
    const eq = part.indexOf("=");
    if (eq > 0) jarred.set(part.slice(0, eq).trim(), part.slice(eq + 1).trim());
  }
  g.document = {
    get cookie() {
      return Array.from(jarred, ([k, v]) => `${k}=${v}`).join("; ");
    },
    set cookie(written: string) {
      const pair = written.split(";")[0];
      const eq = pair.indexOf("=");
      if (eq > 0) jarred.set(pair.slice(0, eq).trim(), pair.slice(eq + 1).trim());
    },
  };
  g.window = {
    location: { pathname, search: "", protocol: "https:", href: `https://stydra.xyz${pathname}` },
    localStorage,
    fbq: (...args: unknown[]) => {
      fbqCalls.push(args);
    },
  };
  Object.defineProperty(g, "navigator", {
    configurable: true,
    value: {
      userAgent,
      globalPrivacyControl: gpc,
      sendBeacon: (url: string) => {
        beacons.push(url);
        return true;
      },
    },
  });
  const restore = () => {
    g.window = saved.window;
    g.document = saved.document;
    g.localStorage = saved.localStorage;
    if (saved.navigator) Object.defineProperty(g, "navigator", saved.navigator);
    else delete g.navigator;
  };
  return { fbqCalls, beacons, restore };
}

test("track withholds Meta's half from a robot and still sends our own", () => {
  // A robot that reached hydration and fired the demo would otherwise produce
  // a browser-side Lead the server never sees, since the pixel talks to
  // facebook.com directly. The first-party beacon is sent regardless: the
  // route is where a robot is refused, with the request's own headers, and a
  // decision taken in the page would only have to be taken again there.
  const robot = browser(FETCHER);
  try {
    const id = configured(() => track("lead"));
    assert.match(id, UUID, "track should still hand back an event id");
    assert.deepEqual(robot.beacons, ["/api/events"], "the first-party log was skipped for a robot");
    assert.deepEqual(robot.fbqCalls, [], "the pixel was called for Meta's own fetcher");
  } finally {
    robot.restore();
  }

  const person = browser(INSTAGRAM);
  try {
    const id = configured(() => track("lead"));
    assert.deepEqual(person.beacons, ["/api/events"]);
    assert.deepEqual(
      person.fbqCalls,
      [["trackSingle", TEST_PIXEL, "Lead", {}, { eventID: id }]],
      "a student in Instagram's browser lost the Lead",
    );
  } finally {
    person.restore();
  }
});

// ── Consent, after hydration ───────────────────────────────────────────────

test("a stored opt-out silences both halves, not just Meta's", () => {
  // The rule is one rule: an unconsented visitor is not measured at all. A
  // version of this that kept the first-party beacon would be the version that
  // reads, to a regulator, as no rule — the log is analytics too, and the only
  // lawful basis /privacy claims for analytics is consent.
  const out = browser(INSTAGRAM, "/try", `${CONSENT_COOKIE}=denied`);
  try {
    const id = configured(() => track("lead"));
    assert.match(id, UUID, "track still owes its caller an event id");
    assert.deepEqual(out.beacons, [], "the first-party beacon went anyway");
    assert.deepEqual(out.fbqCalls, [], "the pixel was called after an opt-out");
  } finally {
    out.restore();
  }
});

test("an EEA visitor who has not answered is not measured yet", () => {
  const pending = browser(INSTAGRAM, "/try", `${REGION_COOKIE}=eu`);
  try {
    configured(() => track("lead"));
    assert.deepEqual(pending.beacons, [], "a pending visitor's beacon was sent");
    assert.deepEqual(pending.fbqCalls, [], "a pending visitor's event reached the pixel");
  } finally {
    pending.restore();
  }

  const answered = browser(INSTAGRAM, "/try", `${REGION_COOKIE}=eu; ${CONSENT_COOKIE}=granted`);
  try {
    const id = configured(() => track("lead"));
    assert.deepEqual(answered.beacons, ["/api/events"], "an accepting visitor is still not counted");
    assert.deepEqual(answered.fbqCalls, [["trackSingle", TEST_PIXEL, "Lead", {}, { eventID: id }]]);
  } finally {
    answered.restore();
  }
});

test("Global Privacy Control stops the beacon, and Accept restarts it", () => {
  const gpc = browser(INSTAGRAM, "/try", "", true);
  try {
    assert.equal(logEvent({ event: "page_view" }), false, "GPC was ignored by the logger");
    assert.deepEqual(gpc.beacons, []);
  } finally {
    gpc.restore();
  }

  const overruled = browser(INSTAGRAM, "/try", `${CONSENT_COOKIE}=granted`, true);
  try {
    assert.equal(logEvent({ event: "page_view" }), true, "an explicit grant lost to a browser default");
    assert.deepEqual(overruled.beacons, ["/api/events"]);
  } finally {
    overruled.restore();
  }
});

test("a withdrawn consent stops the match keys too, not only the events", async () => {
  // The one case `fbq` existing does not answer. Meta's library is installed
  // for the life of the page, so somebody who accepted and then opted out
  // still has it sitting there until they navigate; `setPixelIdentity` has to
  // re-read the choice rather than infer it from the library being loaded, or
  // a hashed address goes to facebook.com after the answer was "no".
  const email = "student@example.com";

  const withdrawn = browser(INSTAGRAM, "/claim", `${CONSENT_COOKIE}=denied`);
  try {
    await configured(() => setPixelIdentity({ email, userId: "u-1" }));
    assert.deepEqual(withdrawn.fbqCalls, [], "match keys were sent after an opt-out");
  } finally {
    withdrawn.restore();
  }

  // And the same call on the consented path, so the test above cannot pass
  // because the hashing quietly returned nothing.
  const consented = browser(INSTAGRAM, "/claim", `${CONSENT_COOKIE}=granted`);
  try {
    await configured(() => setPixelIdentity({ email, userId: "u-1" }));
    assert.equal(consented.fbqCalls.length, 1, "a consenting visitor lost Advanced Matching");
    const [verb, , matching] = consented.fbqCalls[0] as [string, string, Record<string, string>];
    assert.equal(verb, "init");
    assert.match(matching.em, /^[0-9a-f]{64}$/, "the address was not hashed");
    assert.match(matching.external_id, /^[0-9a-f]{64}$/);
    assert.equal(JSON.stringify(consented.fbqCalls).includes(email), false, "the plain address was sent");
  } finally {
    consented.restore();
  }
});
