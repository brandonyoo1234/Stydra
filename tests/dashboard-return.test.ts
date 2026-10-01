/**
 * The dashboard on a day with nothing left to study names the day the next
 * cards come back, and offers the three ways of being brought back on it.
 *
 * The phone's bottom nav sends Home to /dashboard, and sign-in and the handoff
 * out of Instagram's browser land there too. Until this it said "All caught
 * up — come back tomorrow" whatever the schedule held, with no calendar link,
 * no reminder offer and no way out of an app's browser; the signed-in home at
 * `/` had all four, and a phone student rarely sees `/` again.
 *
 * Two halves. The decisions are functions (lib/dashboard-return.ts) and are
 * tested as values: which day, and which calendar link for which browser.
 * The drawing has no DOM in this suite, so the page's wiring is read as text —
 * each test there is a way the row could be missing, or be on the due-today
 * screen where the Daily Review button is the only thing that should be.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { comeBackCalendar, dashboardComeBack } from "../lib/dashboard-return";
import { SITE_ORIGIN } from "../lib/public-pages";
import { src, closeParen, blockEnd, guardsAt, tag } from "./source-scan";
import { withoutComments } from "./strip-comments";

const TODAY = "2026-10-02";
const IN_THREE = "2026-10-05";
const NOON = new Date(2026, 9, 2, 12, 0, 0);

const SAFARI_IPHONE =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1";
const CHROME_ANDROID =
  "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36";
const INSTAGRAM_IPHONE =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 337.0.0.29.118";
const INSTAGRAM_ANDROID = `${CHROME_ANDROID} Instagram 337.0.0.29.118 Android`;

const cards = (n: number) => Array.from({ length: n }, (_, i) => ({ question: `q${i}`, answer: `a${i}` }));
const PACKS = [
  { id: 1, title: "Cells", flashcards: cards(6) },
  { id: 2, title: "Shared deck", flashcards: cards(2) },
];
const rows = (packId: number, n: number, day: string) =>
  Array.from({ length: n }, (_, i) => ({ pack_id: packId, card_index: i, next_review: day }));
const CLEAR = { totalDue: 0, queueWhole: true };

// ── Which day ────────────────────────────────────────────────────────────────

test("an all-clear day names the soonest scheduled day and how many cards it holds", () => {
  const next = dashboardComeBack(PACKS, [...rows(1, 6, IN_THREE), ...rows(2, 2, "2026-10-09")], TODAY, CLEAR);
  assert.deepEqual(next, { day: IN_THREE, count: 6 });
});

test("card 0 of two packs is two cards, so a shared deck's rows are counted with the owned ones", () => {
  const next = dashboardComeBack(PACKS, [...rows(1, 6, IN_THREE), ...rows(2, 2, IN_THREE)], TODAY, CLEAR);
  assert.deepEqual(next, { day: IN_THREE, count: 8 });
});

test("with cards on the Daily Review button there is no day to come back on", () => {
  assert.equal(dashboardComeBack(PACKS, rows(1, 6, IN_THREE), TODAY, { totalDue: 2, queueWhole: true }), null);
});

test("a schedule that did not all arrive names no day", () => {
  assert.equal(dashboardComeBack(PACKS, rows(1, 6, IN_THREE), TODAY, { totalDue: 0, queueWhole: false }), null);
});

test("a library with nothing scheduled names no day", () => {
  assert.equal(dashboardComeBack(PACKS, [], TODAY, CLEAR), null);
});

test("a day that is not after today is never named under a hero that says nothing is due", () => {
  // A row the queue did not count as due but the schedule folds into today.
  assert.equal(dashboardComeBack(PACKS, rows(1, 6, TODAY), TODAY, CLEAR), null);
  assert.equal(dashboardComeBack(PACKS, rows(1, 6, "2026-09-20"), TODAY, CLEAR), null);
});

// ── Which calendar ───────────────────────────────────────────────────────────

const REVIEW = { day: IN_THREE, count: 6 };
const WORDS = { locale: "en", title: "Stydra review: 6 cards" };

test("Safari on an iPhone gets this app's calendar file, dated that day, back to /review", () => {
  const link = comeBackCalendar(REVIEW, { userAgent: SAFARI_IPHONE, standalone: false }, WORDS, NOON);
  assert.equal(link?.kind, "file");
  const url = new URL(link!.href, SITE_ORIGIN);
  assert.equal(url.pathname, "/api/calendar");
  assert.equal(url.searchParams.get("date"), IN_THREE);
  assert.equal(url.searchParams.get("path"), "/review");
  assert.equal(url.searchParams.get("lang"), "en");
  assert.equal(url.searchParams.get("title"), "review");
});

test("Chrome on Android gets Google's link, dated that day, with the way back in it", () => {
  const link = comeBackCalendar(REVIEW, { userAgent: CHROME_ANDROID, standalone: false }, WORDS, NOON);
  assert.equal(link?.kind, "google");
  const url = new URL(link!.href);
  assert.equal(url.hostname, "calendar.google.com");
  assert.match(url.searchParams.get("dates") ?? "", /^20261005T\d{6}\/20261005T\d{6}$/);
  assert.equal(url.searchParams.get("text"), "Stydra review: 6 cards");
  assert.equal(url.searchParams.get("details"), `${SITE_ORIGIN}/review`);
});

test("the installed app on an iPhone has no browser to hand a file to, so it gets Google's link", () => {
  const link = comeBackCalendar(REVIEW, { userAgent: SAFARI_IPHONE, standalone: true }, WORDS, NOON);
  assert.equal(link?.kind, "google");
});

test("an app's browser gets no calendar link at all, on either platform", () => {
  assert.equal(comeBackCalendar(REVIEW, { userAgent: INSTAGRAM_IPHONE, standalone: false }, WORDS, NOON), null);
  assert.equal(comeBackCalendar(REVIEW, { userAgent: INSTAGRAM_ANDROID, standalone: false }, WORDS, NOON), null);
});

test("a day that is not a date makes no link", () => {
  assert.equal(comeBackCalendar({ day: "soon", count: 1 }, { userAgent: CHROME_ANDROID, standalone: false }, WORDS, NOON), null);
});

// ── The page ─────────────────────────────────────────────────────────────────

const PAGE = withoutComments(src("app/dashboard/page.tsx"));
const LIB = withoutComments(src("lib/dashboard-return.ts"));

/** How many times `needle` is written in `hay`. */
const count = (hay: string, needle: string) => hay.split(needle).length - 1;

/** The body of the component that draws the row. */
function comeBackComponent(): string {
  const at = PAGE.indexOf("function ComeBack(");
  assert.ok(at >= 0, "the dashboard has no ComeBack component");
  const open = PAGE.indexOf("{", closeParen(PAGE, PAGE.indexOf("(", at)));
  return PAGE.slice(open, blockEnd(PAGE, open));
}

/** The `{totalDue > 0 ? ( … )` arm of the hero's buttons: the due-today screen. */
function dueArm(): string {
  const at = PAGE.indexOf("{totalDue > 0 ? (");
  assert.ok(at >= 0, "the hero no longer chooses its button on `totalDue > 0`");
  const open = PAGE.indexOf("(", at);
  return PAGE.slice(open, closeParen(PAGE, open));
}

test("the day comes from nextReviewAcross, over the packs and rows the dashboard already holds", () => {
  assert.match(LIB, /nextReviewAcross\(packs, rows, today\)/);
  assert.match(
    PAGE,
    /const comeBack = dashboardComeBack\(studyPacks, cardProgress, today, \{ totalDue, queueWhole \}\);/,
    "the dashboard no longer derives its come-back day from the review queue it draws the button from",
  );
});

test("\"come back tomorrow\" is said only when no day is known", () => {
  assert.equal(count(PAGE, 't("dashboard.caughtUp")'), 1);
  assert.match(PAGE, /\? comeBack \? t\("home\.aheadStreakSub"\) : t\("dashboard\.caughtUp"\)/);
});

test("the row is drawn once, only with a day to name, and names it", () => {
  assert.equal(count(PAGE, "<ComeBack "), 1, "the row should be drawn exactly once");
  assert.match(PAGE, /\{comeBack && <ComeBack review=\{comeBack\} userId=\{userId === "mock" \? null : userId\} \/>\}/);
  const body = comeBackComponent();
  assert.match(body, /t\("home\.nextReviewOn", \{ count: review\.count, day: reviewDayLabel\(locale, review\.day\) \}\)/);
});

test("the row carries one calendar link for the browser in hand, 44px tall", () => {
  const body = comeBackComponent();
  assert.match(body, /comeBackCalendar\(review, browser, \{/);
  assert.match(body, /userAgent: navigator\.userAgent/);
  const file = body.indexOf("<a href={calendar.href}");
  const google = body.indexOf("<NewTabLink href={calendar.href}");
  assert.ok(file >= 0, "Safari's calendar file link is gone");
  assert.ok(google >= 0, "the Google Calendar link is gone");
  for (const at of [file, google]) assert.match(tag(body, at), /\bmin-h-11\b/, "a calendar link under a thumb needs 44px of its own");
  assert.match(guardsAt(body, file)[0] ?? "", /^\s*calendar\?\.kind === "file" &&/, "the file link is drawn for a browser it was not built for");
  assert.match(guardsAt(body, google)[0] ?? "", /^\s*calendar\?\.kind === "google" &&/, "the Google link is drawn for a browser it was not built for");
  assert.match(body, /t\("pack\.addReviewToAppleCalendar"\)/);
  assert.match(body, /t\("pack\.addReviewToCalendar"\)/);
});

test("the row carries the one push offer, where there is one to make and room held for it", () => {
  assert.equal(count(PAGE, "<PushAsk"), 1, "the dashboard should draw <PushAsk> exactly once");
  const body = comeBackComponent();
  const at = body.indexOf("<PushAsk userId={userId} />");
  assert.ok(at >= 0, "<PushAsk> is drawn outside the all-clear row");
  assert.match(guardsAt(body, at)[0] ?? "", /^\s*offered &&/, "the offer's row is drawn with nothing to offer");
  assert.match(
    body,
    /useState\(\s*\(\) => userId !== null && !isInAppBrowser\(navigator\.userAgent\) && pushSupport\(\) === "ready" && !pushDismissed\(userId\),?\s*\)/,
    "the offer is made in an app's browser, without push, or after it was declined",
  );
  assert.match(body, /style=\{held === null \? undefined : \{ minHeight: held \}\}/);
  assert.match(body, /onClickCapture=\{\(e\) => setHeld\(e\.currentTarget\.getBoundingClientRect\(\)\.height\)\}/);
});

test("the way out of an app's browser is drawn once, compact, on the all-clear day, with the day", () => {
  assert.equal(count(PAGE, "<BrowserHint"), 1, "the dashboard should draw <BrowserHint> exactly once");
  const at = PAGE.indexOf("<BrowserHint");
  assert.equal(tag(PAGE, at).replace(/\s+/g, " "), '<BrowserHint variant="return" compact reviewDay={comeBack?.day ?? null} />');
  const guard = guardsAt(PAGE, at)[0] ?? "";
  assert.match(guard, /!loading && studyPacks\.length > 0 && totalDue === 0 &&/, "the strip is drawn on a day with cards due, or before the library is read");
});

test("the due-today screen draws none of it", () => {
  const arm = dueArm();
  assert.match(arm, /href="\/review"/, "this is not the Daily Review arm");
  for (const piece of ["<ComeBack", "<PushAsk", "<BrowserHint", "calendar", "nextReviewOn"]) {
    assert.equal(count(arm, piece), 0, `${piece} is drawn beside the Daily Review button`);
  }
  // And the row cannot be reached with cards due by another road: the helper
  // is the only thing that makes `comeBack`, and it answers null for them.
  assert.match(LIB, /if \(day\.totalDue > 0 \|\| !day\.queueWhole\) return null;/);
  assert.equal(count(PAGE, "comeBack ="), 1);
});
