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
  PIXEL_BOOT_GLOBAL,
  PIXEL_EVENTS,
  PIXEL_PAGE_VIEW_PATHS,
  pixelConfigured,
  pixelEventName,
  pixelMaySee,
  preHydrationPixelScript,
  sha256Hex,
} from "../lib/pixel-boot";
import { CAPI_EVENTS, hashEmail, hashId } from "../lib/capi";
import { CONSENT_COOKIE, FUNNEL_EVENTS, REGION_COOKIE } from "../lib/funnel";
import { block, src, sources } from "./source-scan";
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
  assert.match(body, /send\("track", name, params, \{ eventID: eventId \}\)/);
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
 * Deliberately not `runScript`: that one asserts the fbq stub exists, which is
 * the thing this section is here to watch *not* happen. `installed` is whether
 * Meta's snippet ran at all, and `parked` is whether the loader was defined
 * for a later Accept to call — the two are independent, and the difference
 * between them is the whole design.
 */
function runConsent(
  pathname: string,
  jar: string,
  gpc?: unknown,
): { installed: boolean; parked: boolean; loaded: string[]; calls: Call[] } {
  const loaded: string[] = [];
  const first = { parentNode: { insertBefore: (t: { src?: string }) => { loaded.push(t.src ?? ""); } } };
  const document = {
    cookie: jar,
    createElement: () => ({}) as Record<string, unknown>,
    getElementsByTagName: () => [first],
  };
  const sandbox: Record<string, unknown> = { document, location: { pathname } };
  if (gpc !== undefined) sandbox.navigator = { userAgent: "Mozilla/5.0 (iPhone)", globalPrivacyControl: gpc };
  sandbox.window = sandbox;
  createContext(sandbox);
  runInContext(configured(() => preHydrationPixelScript()), sandbox);
  const fbq = sandbox.fbq as { queue?: Call[] } | undefined;
  const queued = Array.from(fbq?.queue ?? []);
  return {
    installed: fbq !== undefined,
    parked: typeof sandbox[PIXEL_BOOT_GLOBAL] === "function",
    loaded,
    calls: queued.map((args) => Array.from(args as ArrayLike<unknown>)),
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
    granted.calls.some((c) => c[0] === "track" && c[1] === "PageView"),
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

test("the consent read is in the dialect every phone in the audience runs", () => {
  // The same rule tests/funnel-pixel-crawler.test.ts holds the crawler guard
  // to: this ships as source and nothing transpiles it.
  const script = configured(() => preHydrationPixelScript());
  assert.doesNotMatch(script, /=>/, "an arrow function reached the head script");
  assert.doesNotMatch(script, /\blet\b|\bconst\b/, "a block-scoped declaration reached the head script");
  assert.doesNotMatch(script, /\.includes\(/, "Array.prototype.includes reached the head script");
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
