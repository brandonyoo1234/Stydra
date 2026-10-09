/**
 * The daily review on a phone, and the way out of it.
 *
 * /review and /weak-spots are the screens a student who came back opens, and
 * both are components/ReviewSession.tsx. Three things about it are held here.
 *
 * The rating row. It sat in a plain `mt-6` block under a card with a tall
 * floor, and on a 375x667 phone with the bottom nav drawn over the last 64px
 * a flipped card's Hard / Medium / Easy were under the nav: every card was a
 * flip and then a scroll. It is sticky now, pinned above the nav (whose height
 * plus the safe-area inset is the offset), and the card's floor is capped by
 * the viewport.
 *
 * The faces. A URL, a formula or a line of Japanese with no space in it is
 * one unbreakable word to the browser, and a grid track sized `auto` grows to
 * fit it — the card, and then the page, went wider than the phone. The track
 * is `minmax(0,1fr)`, the faces are `min-w-0`, and they break anywhere.
 *
 * The exit. The card moves before its write lands (tests/review-session.test.ts
 * has why), so the last rating of a session is still in flight when the
 * summary appears — and "Back to dashboard" was a plain link, whose full
 * navigation cancels it. On the insert path the second request never leaves at
 * all. The link now waits for what is in flight, up to a cap, then goes.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { EXIT_WAIT_MS, holdExit, settleWithin, trackSave, type ExitClick } from "../lib/pending-saves";
import { iosHomeScreenApplies, offersIosHomeScreen } from "../lib/ios-home-screen";
import { blockEnd, src, tag } from "./source-scan";
import { withoutComments } from "./strip-comments";

const CODE = withoutComments(src("components/ReviewSession.tsx"));

/** The opening tag of the element whose class list holds `marker`. */
function tagWith(marker: string): string {
  const at = CODE.indexOf(marker);
  assert.ok(at >= 0, `nothing in ReviewSession carries ${marker}`);
  return tag(CODE, CODE.lastIndexOf("<", at));
}

function completion(): string {
  const at = CODE.indexOf("if (finished) {");
  assert.ok(at >= 0, "the review no longer has a completion branch");
  const open = CODE.indexOf("{", at);
  return CODE.slice(open, blockEnd(CODE, open));
}

test("the rating row is sticky above the bottom nav on a phone", () => {
  const row = tagWith("ref={ratingRow}");
  assert.match(row, /max-md:sticky/, `the rating row scrolls away under a tall card: ${row}`);
  // The bar is h-14 plus 0.5rem of padding plus its border, over the inset.
  assert.match(row, /max-md:bottom-\[calc\(4rem\+1px\+var\(--safe-bottom\)\)\]/, `the row is pinned under the nav: ${row}`);
  assert.match(row, /max-md:z-10/);
  // Sticky over the card's text needs a background of its own.
  assert.match(row, /background:\s*S\.bg/, "the answer shows through the pinned row");
});

test("flipping brings the rating row into view", () => {
  // On the flip, and only on the flip: `nearest` does nothing when the row is
  // already on screen, and scrolling on the front face would jump every card.
  assert.match(
    CODE,
    /useEffect\(\(\) => \{\s*if \(flipped\) ratingRow\.current\?\.scrollIntoView\(\{\s*block:\s*"nearest"\s*\}\);\s*\}, \[flipped\]\);/,
    "the rating row is not scrolled into view when the answer is shown",
  );
  assert.match(CODE, /<div ref=\{ratingRow\}/, "the scroll target is not the rating row");
});

test("the card's floor gives way to a short screen", () => {
  const grid = tagWith("[transform-style:preserve-3d]");
  assert.match(grid, /min-h-\[min\(18rem,40svh\)\]/, `the card's floor ignores the viewport: ${grid}`);
  assert.doesNotMatch(grid, /(?<![\w:-])min-h-72\b/);
});

test("a long unbroken string cannot widen the card", () => {
  const grid = tagWith("[transform-style:preserve-3d]");
  assert.match(grid, /grid-cols-\[minmax\(0,1fr\)\]/, `an auto track grows to its longest word: ${grid}`);
  const faces = [...CODE.matchAll(/\[backface-visibility:hidden\]/g)].map((m) => tag(CODE, CODE.lastIndexOf("<", m.index)));
  assert.equal(faces.length, 2);
  for (const face of faces) {
    assert.match(face, /\bmin-w-0\b/, face);
    assert.match(face, /\[overflow-wrap:anywhere\]/, face);
  }
  const button = tagWith("[perspective:1200px]");
  assert.match(button, /\bmin-w-0\b/, button);
});

test("the counter never wraps mid-number", () => {
  const counter = /<span[^>]*>\{counter\.at\} \/ \{counter\.of\}<\/span>/.exec(CODE);
  assert.ok(counter, "the counter moved");
  assert.match(counter[0], /whitespace-nowrap/);
  assert.match(counter[0], /\btnum\b|tabular-nums/);
  assert.match(counter[0], /\bshrink-0\b/);
});

test("the way back is told the next review day", () => {
  const body = completion();
  const hint = tag(body, body.indexOf("<BrowserHint"));
  // Only on the evenings the on-screen link is offered for it (`offersCalendar`,
  // tests/write-ahead.test.ts): after 21:00 today's review is tomorrow's event.
  assert.match(hint, /reviewDay=\{upcoming && offersCalendar\(upcoming\.day\) \? upcoming\.day : null\}/, `the handoff lands without the day: ${hint}`);
  assert.match(hint, /next="\/dashboard"/, hint);
});

test("the summary offers the next review day to a calendar, outside an app's browser", () => {
  const body = completion();
  // Through `reviewCalendarLink`, which hands Safari on an iPhone the calendar
  // file and everyone else Google's page (tests/calendar.test.ts).
  assert.match(CODE, /import \{ browserOffersCalendarFile, reviewCalendarLink \} from "@\/lib\/calendar-link";/);
  assert.match(CODE, /reviewCalendarLink\(\s*\{\s*title: t\("pack\.calendarReviewTitle"/);
  const link = body.indexOf('t("pack.addReviewToCalendar")');
  assert.ok(link >= 0, "no calendar link on the review's summary");
  // Drawn behind the same in-app check the pack's summary uses.
  const guard = body.lastIndexOf("!inApp", link);
  assert.ok(guard >= 0 && link - guard < 800, "the calendar link is drawn inside an app's browser");
  assert.match(body, /<NewTabLink href=\{calendar\.href\}/);
});

test("iOS Safari, not installed, is told how to add the app to its home screen", () => {
  const body = completion();
  assert.match(body, /\{iosHint && \(/);
  assert.match(body, /t\("pwa\.getTheApp"\)\} — \{t\("pwa\.iosHint"\)/);
  // Asked of lib/ios-home-screen.ts, whose answer is held further down.
  assert.match(CODE, /const \[iosHint\] = useState\(offersIosHomeScreen\);/);
});

const IPHONE_SAFARI =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1";
const IPHONE_INSTAGRAM =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 331.0.0.36.90 (iPhone14,5; iOS 17_5; en_US)";
const IPHONE_TIKTOK =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 musical_ly_35.0.0 JsSdk/2.0 NetType/WIFI Channel/App Store ByteLocale/en Region/US isDarkMode/0 WKWebView/1 RevealType/Dialog BytedanceWebview/d8a21c6";
const ANDROID_CHROME =
  "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.6478.71 Mobile Safari/537.36";
const ANDROID_INSTAGRAM =
  "Mozilla/5.0 (Linux; Android 14; SM-S911B Build/UP1A.231005.007; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/126.0.6478.71 Mobile Safari/537.36 Instagram 331.0.0.36.90 Android";
const MAC_SAFARI =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15";

test("the home screen line is for iOS Safari that has not installed the app, and nobody else", () => {
  assert.equal(iosHomeScreenApplies(IPHONE_SAFARI, false), true);
  // Already on the home screen: nothing left to add.
  assert.equal(iosHomeScreenApplies(IPHONE_SAFARI, true), false);
  // An app's own browser has no "Add to Home Screen" in its share sheet.
  assert.equal(iosHomeScreenApplies(IPHONE_INSTAGRAM, false), false);
  assert.equal(iosHomeScreenApplies(IPHONE_TIKTOK, false), false);
  // Android installs through a prompt, and a desktop has no home screen.
  assert.equal(iosHomeScreenApplies(ANDROID_CHROME, false), false);
  assert.equal(iosHomeScreenApplies(ANDROID_INSTAGRAM, false), false);
  assert.equal(iosHomeScreenApplies(MAC_SAFARI, false), false);
});

/** Run `fn` as the page would in a browser with this user agent. */
function inBrowser<T>(
  userAgent: string,
  { displayMode = false, standalone }: { displayMode?: boolean; standalone?: boolean },
  fn: () => T,
): T {
  const g = globalThis as Record<string, unknown>;
  const before = {
    navigator: Object.getOwnPropertyDescriptor(globalThis, "navigator"),
    window: Object.getOwnPropertyDescriptor(globalThis, "window"),
  };
  Object.defineProperty(globalThis, "navigator", { value: { userAgent, standalone }, configurable: true, writable: true });
  Object.defineProperty(globalThis, "window", {
    value: { matchMedia: (q: string) => ({ matches: q === "(display-mode: standalone)" && displayMode }) },
    configurable: true,
    writable: true,
  });
  try {
    return fn();
  } finally {
    for (const key of ["navigator", "window"] as const) {
      const was = before[key];
      if (was) Object.defineProperty(globalThis, key, was);
      else delete g[key];
    }
  }
}

test("what the summary asks reads the browser it is in", () => {
  assert.equal(inBrowser(IPHONE_SAFARI, {}, offersIosHomeScreen), true);
  assert.equal(inBrowser(IPHONE_INSTAGRAM, {}, offersIosHomeScreen), false);
  assert.equal(inBrowser(ANDROID_CHROME, {}, offersIosHomeScreen), false);
  assert.equal(inBrowser(ANDROID_INSTAGRAM, {}, offersIosHomeScreen), false);
  assert.equal(inBrowser(MAC_SAFARI, {}, offersIosHomeScreen), false);
  // Installed, by either of the two ways iOS has said so.
  assert.equal(inBrowser(IPHONE_SAFARI, { displayMode: true }, offersIosHomeScreen), false);
  assert.equal(inBrowser(IPHONE_SAFARI, { standalone: true }, offersIosHomeScreen), false);
});

test("the home screen line is never drawn on the server", () => {
  const g = globalThis as Record<string, unknown>;
  const nav = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  assert.equal(typeof window, "undefined");
  // Even when the runtime has a navigator of its own, as node does.
  Object.defineProperty(globalThis, "navigator", { value: { userAgent: IPHONE_SAFARI }, configurable: true, writable: true });
  try {
    assert.equal(offersIosHomeScreen(), false);
  } finally {
    if (nav) Object.defineProperty(globalThis, "navigator", nav);
    else delete g.navigator;
  }
});

/** A plain left click, and whether anything stopped it. */
function click(over: Partial<ExitClick> = {}): ExitClick & { stopped: number } {
  const e = {
    defaultPrevented: false,
    button: 0,
    metaKey: false,
    ctrlKey: false,
    shiftKey: false,
    altKey: false,
    stopped: 0,
    preventDefault() {
      e.stopped += 1;
    },
    ...over,
  };
  return e;
}

/** A save that lands when told to. */
function inFlight(): { save: Promise<void>; land: () => void; fail: () => void } {
  let land!: () => void;
  let fail!: () => void;
  const save = new Promise<void>((yes, no) => {
    land = yes;
    fail = () => no(new Error("offline"));
  });
  save.catch(() => {});
  return { save, land, fail };
}

const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));

test("leaving with a rating in flight stops the link and goes once the rating lands", async () => {
  const { save, land } = inFlight();
  const pending = new Set<Promise<unknown>>();
  void trackSave(pending, save);
  let went = 0;
  const e = click();
  assert.equal(holdExit(e, pending, { leaving: false, go: () => { went += 1; }, capMs: 5000 }), "waiting");
  // The navigation that would have cancelled the write did not happen.
  assert.equal(e.stopped, 1, "the link was followed with a write still in flight");
  await tick(20);
  assert.equal(went, 0, "left before the rating landed");
  land();
  await tick(20);
  assert.equal(went, 1, "the rating landed and the student is still on the summary");
});

test("leaving waits for every rating in flight, not the first to land", async () => {
  const a = inFlight();
  const b = inFlight();
  const pending = new Set<Promise<unknown>>();
  void trackSave(pending, a.save);
  void trackSave(pending, b.save);
  let went = 0;
  holdExit(click(), pending, { leaving: false, go: () => { went += 1; }, capMs: 5000 });
  a.land();
  await tick(20);
  assert.equal(went, 0);
  b.fail();
  await tick(20);
  assert.equal(went, 1, "a failed save is a settled one");
});

test("leaving gives up on a save that never answers, at the cap", async () => {
  const pending = new Set<Promise<unknown>>([new Promise(() => {})]);
  let went = 0;
  const e = click();
  assert.equal(holdExit(e, pending, { leaving: false, go: () => { went += 1; }, capMs: 60 }), "waiting");
  assert.equal(e.stopped, 1);
  await tick(20);
  assert.equal(went, 0);
  await tick(200);
  assert.equal(went, 1, "a dead connection held the student on a spent screen");
});

test("with nothing in flight the link is a plain link", async () => {
  let went = 0;
  const e = click();
  assert.equal(holdExit(e, new Set(), { leaving: false, go: () => { went += 1; }, capMs: 20 }), "through");
  assert.equal(e.stopped, 0, "a link with nothing to wait for was stopped");
  await tick(60);
  assert.equal(went, 0, "the browser is already following the link");
});

test("a click that opens a new tab or window is left alone, whatever is in flight", async () => {
  const pending = new Set<Promise<unknown>>([new Promise(() => {})]);
  const elsewhere: Partial<ExitClick>[] = [
    { metaKey: true },
    { ctrlKey: true },
    { shiftKey: true },
    { altKey: true },
    { button: 1 },
    { defaultPrevented: true },
  ];
  let went = 0;
  for (const over of elsewhere) {
    const e = click(over);
    assert.equal(holdExit(e, pending, { leaving: false, go: () => { went += 1; }, capMs: 20 }), "through", JSON.stringify(over));
    assert.equal(e.stopped, 0, JSON.stringify(over));
  }
  await tick(60);
  assert.equal(went, 0);
});

test("a second press while waiting is stopped too, and does not leave twice", async () => {
  const { save, land } = inFlight();
  const pending = new Set<Promise<unknown>>();
  void trackSave(pending, save);
  let went = 0;
  const go = () => { went += 1; };
  assert.equal(holdExit(click(), pending, { leaving: false, go, capMs: 5000 }), "waiting");
  const again = click();
  assert.equal(holdExit(again, pending, { leaving: true, go, capMs: 5000 }), "held");
  assert.equal(again.stopped, 1, "the second press navigated under the first");
  land();
  await tick(20);
  assert.equal(went, 1);
});

test("the wait defaults to the exit cap", async () => {
  // Read off the source rather than slept through: a second and a half per run.
  const lib = withoutComments(src("lib/pending-saves.ts"));
  assert.match(lib, /capMs = EXIT_WAIT_MS/);
});

test("Back to dashboard is the link that waits, on the writes a rating makes", () => {
  const body = completion();
  const at = body.indexOf('href="/dashboard"');
  assert.ok(at >= 0);
  const link = tag(body, body.lastIndexOf("<a", at));
  assert.match(link, /onClick=\{leave\}/, link);
  // `leave` is holdExit over this session's writes, and nothing else: the
  // behaviour is held above, this holds that the screen is wired to it.
  assert.match(
    CODE,
    // `go` is the dashboard by `location.assign`, or by `location.replace`
    // off the Back guard — tests/review-exit-summary.test.ts holds which.
    /const leave = useCallback\(\s*\(e: MouseEvent<HTMLAnchorElement>\) => \{[^]*?const go = by === "replace"\s*\? \(\) => window\.location\.replace\("\/dashboard"\)\s*: \(\) => window\.location\.assign\("\/dashboard"\);\s*const exit = holdExit\(e, saves\.current, \{ leaving, go \}\);\s*if \(exit === "waiting"\) setLeaving\(true\);[^]*?\},\s*\[leaving(?:, flushOutbox)?\],\s*\);/,
    "leave no longer hands the click and the session's writes to holdExit",
  );
  // Both writes a rating makes are tracked.
  assert.match(CODE, /trackSave\(saves\.current, saveCardRating\(/);
  assert.match(CODE, /trackSave\(saves\.current, logStudySession\(/);
});

test("settleWithin resolves when the last save lands", async () => {
  let land!: () => void;
  const save = new Promise<void>((r) => { land = r; });
  const t0 = Date.now();
  setTimeout(land, 40);
  assert.equal(await settleWithin([save], 2000), "settled");
  assert.ok(Date.now() - t0 < 1000);
});

test("settleWithin gives up at the cap on a save that never answers", async () => {
  const t0 = Date.now();
  assert.equal(await settleWithin([new Promise(() => {})], 60), "timed-out");
  const took = Date.now() - t0;
  assert.ok(took >= 55 && took < 1000, `took ${took}ms`);
});

test("settleWithin counts a failed save as settled, and nothing pending as nothing to wait for", async () => {
  assert.equal(await settleWithin([Promise.reject(new Error("offline"))], 2000), "settled");
  assert.equal(await settleWithin([], 2000), "settled");
});

test("trackSave holds a save until it settles, either way", async () => {
  const set = new Set<Promise<unknown>>();
  const ok = trackSave(set, Promise.resolve(1));
  const bad = trackSave(set, Promise.reject(new Error("x")));
  assert.equal(set.size, 2);
  assert.equal(await ok, 1);
  await assert.rejects(bad);
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(set.size, 0);
});

test("the cap is about a second and a half", () => {
  assert.ok(EXIT_WAIT_MS >= 1000 && EXIT_WAIT_MS <= 2000, String(EXIT_WAIT_MS));
});
