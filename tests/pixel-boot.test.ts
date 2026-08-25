/**
 * The pixel, and the two things about it that are not preferences.
 *
 * The first is that it is not there. Until the owner sets one environment
 * variable, this app's head must be byte-for-byte what it was before any of
 * this existed — no empty `<script>`, no comment, nothing. Every deployment is
 * in that state right now, and the gate that keeps it that way is one `!==`
 * in app/layout.tsx and one early return in lib/pixel-boot.ts.
 *
 * The second is that `fbq('track', …)` posts the browser's current URL to
 * facebook.com no matter what arguments it is given. So "don't send the pack
 * id" is not something a call site can promise by choosing its parameters; it
 * can only be kept by not calling from a page whose URL holds one, and by
 * turning off the automatic events that would call from pages nobody chose.
 * That is why `autoConfig` goes off before `init` rather than after, and why
 * these tests run the real script against a stub browser to watch the order it
 * actually happens in rather than reading it back out of the string.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createContext, runInContext } from "node:vm";
import {
  FBEVENTS_SRC,
  PIXEL_EVENTS,
  PIXEL_PAGE_VIEW_PATHS,
  pixelConfigured,
  pixelEventName,
  pixelMaySee,
  preHydrationPixelScript,
  sha256Hex,
} from "../lib/pixel-boot";
import { CAPI_EVENTS, hashEmail, hashId } from "../lib/capi";
import { FUNNEL_EVENTS } from "../lib/funnel";
import { src, sources } from "./source-scan";
import { withoutComments } from "./strip-comments";

const TEST_PIXEL = "1234567890123456";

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
  /** Every fbq call, in the order it was made. */
  calls: Call[];
  /** The `src` of every script element the snippet inserted. */
  loaded: string[];
};

/**
 * Execute the head script in a context that looks enough like a browser.
 *
 * A `vm` context rather than `new Function` with parameters, which is what
 * tests/install-boot.test.ts uses: Meta's snippet assigns `window.fbq` and
 * then the lines after it call `fbq` as a bare global, which is only the same
 * object when `window` really is the global. Passing it as a parameter would
 * make those calls throw into the script's own catch and this file would
 * assert happily about a pixel that never fired.
 */
function runScript(pathname: string): Run {
  const loaded: string[] = [];
  const first = { parentNode: { insertBefore: (t: { src?: string }) => { loaded.push(t.src ?? ""); } } };
  const document = {
    createElement: () => ({} as Record<string, unknown>),
    getElementsByTagName: () => [first],
  };
  const sandbox: Record<string, unknown> = { document, location: { pathname } };
  sandbox.window = sandbox;
  createContext(sandbox);
  runInContext(configured(() => preHydrationPixelScript()), sandbox);

  const fbq = sandbox.fbq as { queue?: Call[] } | undefined;
  assert.ok(fbq, "the snippet did not install its queueing stub");
  // `Array.from` twice, and not decoration: the queue is an array built
  // inside the vm realm, so its own `map` returns another one, and a
  // deepStrictEqual against a plain array here fails on the prototype rather
  // than on anything the script did.
  const queued = Array.from(fbq.queue ?? []);
  return { calls: queued.map((args) => Array.from(args as ArrayLike<unknown>)), loaded };
}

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

test("the loader is fetched async, off the critical path", () => {
  const script = configured(() => preHydrationPixelScript());
  assert.match(script, /t\.async=!0/, "a synchronous fbevents.js blocks the landing page's paint");
  assert.equal(runScript("/").loaded[0], FBEVENTS_SRC);
});

test("PageView fires on the funnel pages and nowhere else", () => {
  const pageViews = (path: string) =>
    runScript(path).calls.filter((c) => c[0] === "track" && c[1] === "PageView").length;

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

test("a page outside the list still gets a pixel, initialised and silent", () => {
  // So that a client-side navigation onto a funnel page has an fbq to call.
  // Quiet costs nothing; absent would make `track` a no-op for the whole visit.
  const { calls, loaded } = runScript("/pack/9d1e");
  assert.equal(loaded.length, 1);
  assert.deepEqual(calls.map((c) => c[0]), ["set", "init"]);
});

test("no funnel page in the PageView list is one this app would redact", () => {
  for (const path of PIXEL_PAGE_VIEW_PATHS) {
    assert.equal(pixelMaySee(path), true, `${path} carries an id segment`);
  }
});

// ── Which URLs the pixel may be on when it builds a request ────────────────

test("pixelMaySee refuses every path that names somebody's work", () => {
  for (const path of ["/pack/9d1e", "/quiz/7", "/share/abc", "/invite/tok"]) {
    assert.equal(pixelMaySee(path), false, `${path} would post its id to facebook.com as dl`);
  }
  for (const path of ["/", "/try", "/dashboard", "/notes", "/settings", "/quiz"]) {
    assert.equal(pixelMaySee(path), true, `${path} names no student and was refused anyway`);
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
