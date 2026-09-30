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

import { EXIT_WAIT_MS, settleWithin, trackSave } from "../lib/pending-saves";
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
  const counter = /<span[^>]*>\{current \+ 1\} \/ \{total\}<\/span>/.exec(CODE);
  assert.ok(counter, "the counter moved");
  assert.match(counter[0], /whitespace-nowrap/);
  assert.match(counter[0], /\btnum\b|tabular-nums/);
  assert.match(counter[0], /\bshrink-0\b/);
});

test("the way back is told the next review day", () => {
  const body = completion();
  const hint = tag(body, body.indexOf("<BrowserHint"));
  assert.match(hint, /reviewDay=\{upcoming\?\.day \?\? null\}/, `the handoff lands without the day: ${hint}`);
  assert.match(hint, /next="\/dashboard"/, hint);
});

test("the summary offers the next review day to a calendar, outside an app's browser", () => {
  const body = completion();
  assert.match(CODE, /import \{ googleCalendarUrl \} from "@\/lib\/calendar-link";/);
  assert.match(CODE, /googleCalendarUrl\(\{\s*title: t\("pack\.calendarReviewTitle"/);
  const link = body.indexOf('t("pack.addReviewToCalendar")');
  assert.ok(link >= 0, "no calendar link on the review's summary");
  // Drawn behind the same in-app check the pack's summary uses.
  const guard = body.lastIndexOf("!inApp", link);
  assert.ok(guard >= 0 && link - guard < 400, "the calendar link is drawn inside an app's browser");
  assert.match(body, /<NewTabLink href=\{calendarUrl\}/);
});

test("iOS Safari, not installed, is told how to add the app to its home screen", () => {
  const body = completion();
  assert.match(body, /\{iosHint && \(/);
  assert.match(body, /t\("pwa\.getTheApp"\)\} — \{t\("pwa\.iosHint"\)/);
  assert.match(CODE, /useState\(offersIosHomeScreen\)/);
});

test("Back to dashboard waits for the ratings still in flight", () => {
  const body = completion();
  const at = body.indexOf('href="/dashboard"');
  assert.ok(at >= 0);
  const link = tag(body, body.lastIndexOf("<a", at));
  assert.match(link, /onClick=\{leave\}/, link);
  assert.match(CODE, /settleWithin\(saves\.current, EXIT_WAIT_MS\)/);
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
