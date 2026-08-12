/**
 * The screen that told a student their work hadn't taken.
 *
 * `/weak-spots` drew its "{count} cards you've marked Hard" banner above
 * `<ReviewSession>`, gated on `queue.length` — and `queue` is loaded once and
 * handed down as a prop, so it never changes. The session's summary replaces
 * the cards but not the page around them, so the last screen of a session was
 * the journal banner still claiming twelve cards were waiting, directly above
 * "You drilled 12 tough cards and retired 12 from your weak spots".
 *
 * One screen, two numbers, opposite claims — and the one that stayed put is the
 * one that looks like the current state of things. A student who has just
 * cleared their weak spots reads it as the clearing not having counted, which
 * is the same message a lost write sends, on the screen whose entire job is to
 * show that repeated practice moves something.
 *
 * `/review` never had this: it makes no standing claim about its queue, so it
 * had nothing to contradict.
 *
 * The banner is a slot on the session now, because the page is the one thing
 * that cannot see the session end. There is no DOM here, so these read the
 * source — what is asserted is where the slot is drawn, which is the whole
 * substance of the fix.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

const REVIEW = withoutComments(src("components/ReviewSession.tsx"));
const WEAK = withoutComments(src("app/weak-spots/page.tsx"));

/** The summary branch: everything `finished` returns. */
const FINISHED = REVIEW.slice(REVIEW.indexOf("if (finished) {"), REVIEW.indexOf("return (\n    <div>"));
/** The cards themselves, which the summary branch returns before reaching. */
const MIDSESSION = REVIEW.slice(REVIEW.indexOf("return (\n    <div>"));

test("the sliced branches are the branches", () => {
  // Every assertion below is a claim about one of these two, so a rename that
  // silently emptied them would turn this file green by finding nothing.
  assert.ok(FINISHED.length > 200, "couldn't find the summary branch");
  assert.ok(MIDSESSION.length > 200, "couldn't find the mid-session return");
});

test("a claim about the queue is drawn only while there is a queue on screen", () => {
  assert.match(MIDSESSION, /\{banner\}/, "the cards have nothing to be introduced by");
  assert.doesNotMatch(
    FINISHED,
    /\{banner\}/,
    "the summary is drawn under a standing claim about the cards it just cleared",
  );
});

test("the banner is one element, so the two screens can't drift", () => {
  assert.equal(REVIEW.match(/\{banner\}/g)?.length, 1, "the slot is drawn more than once");
});

test("an empty queue is not introduced as a list of cards", () => {
  // "0 cards you've marked Hard" over the trophy. The empty branch returns
  // before the slot, which is what keeps that off the screen.
  const early = REVIEW.indexOf("if (total === 0 && !finished) return <>{empty}</>;");
  assert.ok(early > 0, "couldn't find the empty-queue return");
  assert.ok(early < REVIEW.indexOf("{banner}"), "the empty state is drawn under the banner");
});

test("the mistake journal hands its banner over instead of drawing it around the session", () => {
  const main = WEAK.slice(WEAK.indexOf("<main"), WEAK.indexOf("</main>"));
  assert.ok(main.length > 200, "couldn't find the page body");
  assert.ok(
    !main.includes("weakSpots.journalSub"),
    "the page is drawing the journal banner itself again, where the session can't take it down",
  );
  assert.match(main, /banner=\{journalBanner\}/, "the session was handed no banner");
  assert.match(WEAK, /const journalBanner = \(/);
  // Written once and used once. Handing it over *and* drawing it is the same
  // screen contradicting itself again, and it wouldn't mention `journalSub` to
  // be caught by the check above — it would just say `{journalBanner}`.
  assert.equal(
    WEAK.match(/journalBanner/g)?.length,
    2,
    "the journal banner is declared once and passed once, or it is on screen twice",
  );
});
