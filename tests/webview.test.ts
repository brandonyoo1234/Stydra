/**
 * The in-app browser, and the two things this app does differently inside one.
 *
 * A Meta advert does not deliver anyone to a browser. It delivers them to
 * Instagram's or Facebook's embedded webview, and that is a different kind of
 * place: its own cookie jar, thrown away when the app closes, and — the part
 * that costs a signup — a user agent Google refuses to authenticate. Google
 * answers OAuth from an embedded browser with `disallowed_useragent` and never
 * renders the consent screen, so "Continue with Google" is a button that fails
 * on click for precisely the audience being bought.
 *
 * What is being pinned here is the detection and its two consequences. The
 * detection matters in both directions and they are not symmetrical: a missed
 * webview breaks the Google button for a paid visitor, and a false positive
 * takes a working Google button away from somebody in Samsung Internet. So the
 * table below carries as many real negatives as positives.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { urlWithLangParam } from "../lib/i18n/config";
import { copyLinkFor } from "../lib/return-link";
import {
  BROWSER_HINT_DISMISS_KEY,
  IN_APP_TOKENS,
  browserHintDismissed,
  googleSignInBlocked,
  isInAppBrowser,
  rememberBrowserHintDismissed,
} from "../lib/webview";
import { isMetaWebview } from "../lib/funnel";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

/**
 * Real user agents, as the apps send them.
 *
 * Threads is the row that matters most: a Meta campaign left on automatic
 * placements serves there, and its webview says `Barcelona` — the app's
 * codename — and neither `Instagram` nor any FB token, so a list of Meta's
 * two big apps let the Google button render there and fail on click. TikTok
 * is the same kind of browser with the same Google refusal, and where a video
 * that works on Instagram gets posted next. KakaoTalk and LINE are not advert
 * placements: they are the group chats a share or invite link is pasted into,
 * and Google refuses sign-in from their browsers the same way.
 */
const IN_APP: [string, string][] = [
  ["Instagram iOS",
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 331.0.0.36.90 (iPhone14,5; iOS 17_5; en_US)"],
  ["Instagram Android",
    "Mozilla/5.0 (Linux; Android 14; SM-S911B Build/UP1A.231005.007; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/126.0.6478.71 Mobile Safari/537.36 Instagram 331.0.0.36.90 Android"],
  ["Facebook iOS",
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [FBAN/FBIOS;FBAV/468.0.0.47.107;FBBV/604613559;FBDV/iPhone14,5]"],
  ["Facebook Android",
    "Mozilla/5.0 (Linux; Android 14; Pixel 8 Build/UQ1A.240205.004; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/126.0.6478.71 Mobile Safari/537.36 [FB_IAB/FB4A;FBAV/468.0.0.35.108;]"],
  ["Threads iOS",
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Barcelona 331.0.0.36.90 (iPhone14,5; iOS 17_5; en_US; en; scale=3.00; 1170x2532; 592958734)"],
  ["Threads Android",
    "Mozilla/5.0 (Linux; Android 14; Pixel 8 Build/UQ1A.240205.004; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/126.0.6478.71 Mobile Safari/537.36 Barcelona 331.0.0.36.90 Android (34/14; 420dpi; 1080x2400; Google/google; Pixel 8; shiba; shiba; en_US; 592958734)"],
  ["TikTok iOS",
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 musical_ly_35.0.0 JsSdk/2.0 NetType/WIFI Channel/App Store ByteLocale/en Region/US isDarkMode/0 WKWebView/1 RevealType/Dialog BytedanceWebview/d8a21c6"],
  ["TikTok Android",
    "Mozilla/5.0 (Linux; Android 14; Pixel 8 Build/UQ1A.240205.004; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/126.0.6478.71 Mobile Safari/537.36 trill_2023500030 JsSdk/1.0 NetType/WIFI Channel/googleplay AppName/musical_ly app_version/35.0.3 ByteLocale/en ByteFullLocale/en Region/US BytedanceWebview/d8a21c6"],
  ["KakaoTalk iOS",
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 KAKAOTALK 10.9.5"],
  ["KakaoTalk Android",
    "Mozilla/5.0 (Linux; Android 14; SM-S911N Build/UP1A.231005.007; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/126.0.6478.71 Mobile Safari/537.36;KAKAOTALK 2410950"],
  ["LINE iOS",
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Safari Line/14.10.0"],
  ["LINE Android",
    "Mozilla/5.0 (Linux; Android 14; Pixel 8 Build/UQ1A.240205.004; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/126.0.6478.71 Mobile Safari/537.36 Line/14.10.0/IAB"],
];

/**
 * Browsers that must keep their Google button.
 *
 * `SamsungBrowser` is the one this test exists for. It is a real browser with
 * a real cookie jar and working OAuth, it is the default on a large share of
 * the Android phones this app's students hold, and its user agent carries the
 * Android `wv` token — so any check that read `wv` as "webview" would take the
 * fast signup path away from all of them. The plain Android WebView line below
 * is the same trap without the brand: genuinely ambiguous, and therefore read
 * as a browser, because the cost of guessing wrong that way is one banner
 * nobody needed.
 */
const REAL_BROWSER: [string, string][] = [
  ["Samsung Internet",
    "Mozilla/5.0 (Linux; Android 14; SAMSUNG SM-S911B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/25.0 Chrome/121.0.0.0 Mobile Safari/537.36"],
  ["Safari iOS",
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1"],
  ["Chrome Android",
    "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.6478.71 Mobile Safari/537.36"],
  ["Chrome desktop",
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"],
  ["Firefox Android",
    "Mozilla/5.0 (Android 14; Mobile; rv:127.0) Gecko/127.0 Firefox/127.0"],
  ["Edge desktop",
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36 Edg/126.0.0.0"],
  ["a bare Android WebView, which is not necessarily Meta's",
    "Mozilla/5.0 (Linux; Android 14; SM-A536B Build/UP1A.231005.007; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/126.0.6478.71 Mobile Safari/537.36"],
  // Why LINE's token carries its space and slash: a bare `line` matches this.
  ["a browser whose user agent says Online",
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36 OnlineKiosk/2.1 Headline/1"],
];

test("the in-app browsers a paid click lands in are recognised", () => {
  for (const [name, ua] of IN_APP) assert.equal(isInAppBrowser(ua), true, name);
});

test("a real browser is never mistaken for one", () => {
  for (const [name, ua] of REAL_BROWSER) assert.equal(isInAppBrowser(ua), false, name);
});

test("an absent or empty user agent reads as a browser", () => {
  // The conservative direction: nothing is a reason to take the Google button
  // away from somebody whose Google button works.
  for (const ua of [null, undefined, ""]) assert.equal(isInAppBrowser(ua), false, String(ua));
});

test("the tokens match whatever case the app sends them in", () => {
  for (const token of IN_APP_TOKENS) {
    assert.equal(isInAppBrowser(`Mozilla/5.0 ${token.toUpperCase()}/1`), true, token);
    assert.equal(isInAppBrowser(`Mozilla/5.0 ${token.toLowerCase()}/1`), true, token);
  }
});

test("the Google question is asked in its own words", () => {
  // Its own name, because the two questions only agree by coincidence: if
  // Google relaxes the policy, this is the line that changes and the banner's
  // is not.
  for (const [name, ua] of IN_APP) assert.equal(googleSignInBlocked(ua), true, name);
  for (const [name, ua] of REAL_BROWSER) assert.equal(googleSignInBlocked(ua), false, name);
});

// ── the dismissal ─────────────────────────────────────────────────────────

test("a browser that refuses storage is not a visitor who dismissed anything", () => {
  const store = globalThis.localStorage;
  Object.defineProperty(globalThis, "localStorage", {
    value: {
      getItem() { throw new Error("private mode"); },
      setItem() { throw new Error("private mode"); },
    },
    configurable: true,
  });
  try {
    assert.equal(browserHintDismissed(), false);
    // And the write must not take the page down with it. The banner coming
    // back next load is the harmless way to be wrong.
    assert.doesNotThrow(() => rememberBrowserHintDismissed());
  } finally {
    if (store === undefined) delete (globalThis as { localStorage?: unknown }).localStorage;
    else Object.defineProperty(globalThis, "localStorage", { value: store, configurable: true });
  }
});

test("the dismissal round-trips through a store that works", () => {
  const values = new Map<string, string>();
  Object.defineProperty(globalThis, "localStorage", {
    value: {
      getItem: (k: string) => values.get(k) ?? null,
      setItem: (k: string, v: string) => void values.set(k, v),
    },
    configurable: true,
  });
  try {
    assert.equal(browserHintDismissed(), false);
    rememberBrowserHintDismissed();
    assert.equal(browserHintDismissed(), true);
    assert.equal(values.get(BROWSER_HINT_DISMISS_KEY), "1");
  } finally {
    delete (globalThis as { localStorage?: unknown }).localStorage;
  }
});

// ── the two screens ───────────────────────────────────────────────────────

const AUTH = withoutComments(src("app/auth/page.tsx"));
const DEMO = withoutComments(src("app/try/page.tsx"));
const HINT = withoutComments(src("components/BrowserHint.tsx"));

test("the Google button is gated on the webview as well as the env flag", () => {
  assert.match(AUTH, /const inAppBrowser = useInAppBrowser\(\);/);
  assert.match(AUTH, /const showGoogle = GOOGLE_AUTH_ENABLED && !inAppBrowser;/);
  // Both uses moved. The second is the form's top margin, which the divider
  // above it used to provide — left on the old flag it would render a gap
  // where the button that isn't there used to be.
  assert.doesNotMatch(AUTH, /\{GOOGLE_AUTH_ENABLED && \(/);
  assert.doesNotMatch(AUTH, /GOOGLE_AUTH_ENABLED \? "space-y-4"/);
  assert.match(AUTH, /\{showGoogle && \(/);
});

test("the hook is called unconditionally", () => {
  // `GOOGLE_AUTH_ENABLED && useInAppBrowser()` would short-circuit, which is a
  // conditional hook call — it passes today only because the flag is a
  // build-time constant, and stops passing the moment anything else decides it.
  assert.doesNotMatch(AUTH, /GOOGLE_AUTH_ENABLED && useInAppBrowser\(\)/);
});

test("both screens a paid click lands on carry the hint", () => {
  // `<BrowserHint` and not `<BrowserHint />`: /auth now renders the one-line
  // variant, because the full panel above the heading meant an advert's
  // visitor read a paragraph about browsers before reading what the page was
  // for. Which shape it wears is a judgement the page gets to make; that it
  // says the thing at all, on both screens a paid click lands on, is what
  // this test is here to keep.
  for (const [name, source] of [["auth", AUTH], ["try", DEMO]] as const) {
    assert.match(source, /import \{ BrowserHint \} from "@\/components\/BrowserHint";/, name);
    assert.match(source, /<BrowserHint[ /]/, name);
  }
});

test("the hint renders nothing in a real browser, before anything else it does", () => {
  // The guard is the whole of its safety: this component is mounted on two
  // public pages and must be invisible on every browser that isn't Meta's.
  assert.match(HINT, /if \(!inApp \|\| dismissed\) return null;/);
});

test("the hint offers the link, and does not pretend to open it", () => {
  // There is no reliable escape from Instagram's webview on iOS. A button
  // claiming to be one works until Meta closes the trick, and then it is a
  // dead button on the one screen we are paying to fill. The signed-in strip's
  // "Open in Safari/Chrome" is not that button: the escape lives in
  // lib/handoff.ts, it says so when the page doesn't leave, and the copy stays
  // beside it — tests/handoff.test.ts holds that half. Nothing in the strip
  // itself navigates.
  assert.match(HINT, /copyText\(href\)/);
  assert.match(HINT, /t\("pack\.copyFailed"\)/, "a copy that failed must not report success");
  assert.doesNotMatch(HINT, /window\.open|location\.href\s*=|intent:\/\//);
  // The address is on screen either way, which is what makes an honest
  // failure survivable — the visitor can read it, or long-press it.
  assert.match(HINT, /\{href\}/);
});

test("the copied link is the whole address, campaign tags and all", () => {
  // This used to pin the opposite — origin and pathname, with the query
  // string cut off so that a pasted link could not report a friend's visit
  // as an advert click. But the visitor copying it is the advert click,
  // continuing in a browser that keeps them signed in: `?lang=` is what keeps
  // the page in their language, and the utm_* and fbclid are this site's own
  // strings, not anything of theirs. Cutting them off lost the campaign on
  // exactly the visitor who took the most trouble to convert.
  //
  // The assertion below was the literal `setHref(window.location.href)` until
  // the address started passing through `urlWithLangParam`, which sets `?lang=`
  // to the language on screen and touches nothing else. The premise is
  // unchanged and the reason is the sentence above the button: it promises the
  // link keeps your language, and on /auth and /voice-tutor there was no
  // `?lang=` in the address to keep, so the promise came out false in the
  // reader's own language at the moment we asked them to leave the webview.
  // What that helper may do to the rest of the address is the test below.
  //
  // One step further away since the signed-in strip started copying the way
  // back in (lib/return-link.ts; tests/handoff.test.ts holds that branch). For
  // the visitor this test is about, with no account yet, the first thing that
  // file does is still this and it is what it returns.
  assert.match(HINT, /setHref\(copyLinkFor\(window\.location\.href, locale, ownDismissal\)\)/);
  const LINK = withoutComments(src("lib/return-link.ts"));
  //
  // One thing does come out on the way: a finished checkout's `?upgraded=1`,
  // which marks one arrival and would replay it on every paste. It is the only
  // delete in either file, it is by exact name from a list of one, and the
  // tags beside it are untouched.
  assert.match(LINK, /const own = urlWithLangParam\(withoutOneShots\(href\), locale\);\s*if \(!signedIn\) return own;/);
  assert.match(LINK, /ONE_SHOT_PARAMS: readonly string\[\] = \["upgraded"\];/);
  assert.deepEqual(LINK.match(/searchParams\.delete\([^)]*\)/g), ["searchParams.delete(name)"]);
  assert.match(LINK, /for \(const name of ONE_SHOT_PARAMS\) url\.searchParams\.delete\(name\);/);
  const tagged = "https://stydra.com/try?utm_source=meta&utm_campaign=launch&fbclid=abc123";
  assert.equal(copyLinkFor(tagged, "si", false), urlWithLangParam(tagged, "si"));
  assert.equal(
    copyLinkFor("https://stydra.com/try?utm_source=meta&upgraded=1&utm_campaign=launch&fbclid=abc123", "si", false),
    urlWithLangParam(tagged, "si"),
  );
  assert.doesNotMatch(HINT, /searchParams\.delete/);
  for (const code of [HINT, LINK]) {
    assert.doesNotMatch(code, /window\.location\.origin\}\$\{window\.location\.pathname\}/);
    assert.doesNotMatch(code, /urlWithoutLangParam|href\.split\("\?"\)|\.search = /);
  }
});

test("the only thing the copied link changes is the language it opens in", () => {
  // The helper is what stands between "copy the whole address" and a copied
  // address that has quietly lost the campaign it was bought with.
  const url = new URL(urlWithLangParam(
    "https://stydra.com/try?utm_source=meta&utm_campaign=launch&fbclid=abc123", "si"));
  assert.equal(url.pathname, "/try");
  assert.equal(url.searchParams.get("utm_source"), "meta");
  assert.equal(url.searchParams.get("utm_campaign"), "launch");
  assert.equal(url.searchParams.get("fbclid"), "abc123");
  assert.equal(url.searchParams.get("lang"), "si");

  // Set, not defaulted: a reader who landed on ?lang=si and then picked English
  // is reading English, and the parameter in the address is the question rather
  // than the answer.
  assert.equal(
    new URL(urlWithLangParam("https://stydra.com/try?lang=si", "en")).searchParams.get("lang"),
    "en",
  );

  // An address that will not parse is not worth an empty share sheet: a link
  // with no language beats no link.
  assert.equal(urlWithLangParam("not a url", "fr"), "not a url");
});

test("the funnel log and the two screens ask one detector, not two", () => {
  // The funnel keeps its own name for the question — the `webview` column is
  // written in the funnel's vocabulary — but the answer has to be the same
  // answer. Two token lists is how /auth comes to hide the Google button on a
  // browser the readout counts as a normal one.
  for (const [name, ua] of [...IN_APP, ...REAL_BROWSER]) {
    assert.equal(isMetaWebview(ua), isInAppBrowser(ua), name);
  }
  const funnel = withoutComments(src("lib/funnel.ts"));
  assert.match(funnel, /return isInAppBrowser\(userAgent\);/);
  assert.doesNotMatch(funnel, /WEBVIEW_TOKENS|FBAN|Instagram"/);
});

test("the rule is importable from the server, and the hook is not in it", () => {
  // lib/webview.ts has no "use client" on purpose: lib/funnel.ts imports it,
  // and lib/funnel.ts is imported by app/api/events/route.ts. One directive
  // here would make the ingest route hold a client reference. The React shape
  // lives next door in lib/use-in-app-browser.ts, which is a client module.
  const rule = src("lib/webview.ts");
  assert.doesNotMatch(rule, /"use client"/);
  assert.doesNotMatch(rule, /from "react"/);
  assert.match(src("lib/use-in-app-browser.ts"), /^"use client";/);
  for (const screen of ["app/auth/page.tsx", "components/BrowserHint.tsx", "components/CheckoutLink.tsx"]) {
    assert.match(src(screen), /from "@\/lib\/use-in-app-browser"/, screen);
  }
});
