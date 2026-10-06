/**
 * The last screen of a session says what the student did.
 *
 * Three sentences on it did not, all for the same reason: the middle rating was
 * renamed from "Medium" to "Got it" (tests/rating-labels.test.ts — "a success,
 * not a half-failure") and the summaries went on counting it as a miss.
 *
 * - On a pack, "N cards to focus on next" counted Got it with Forgot. Six cards
 *   all answered "Got it" drew "Got it 6 / Forgot 0" over "6 cards to focus on
 *   next", and "Perfect run" needed Easy on every card.
 * - In the daily review, "You reviewed 8 cards and locked in 0" for eight
 *   "Got it" — the sentence was handed the Easy count.
 * - And a pack with every card rated read "Paused — You rated 6 of 6 cards",
 *   with no offer under it, when Exit was pressed on a second look: the words
 *   followed the lap, not the pass.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";
import { dealOver, deckProgress, deckTally, newDeal, rateInDeal, type Deal } from "../lib/study-deck";
import { START, rateCard, retired } from "../lib/review-session";
import type { Ease } from "../lib/spaced-repetition";

const PACK = withoutComments(src("app/pack/[id]/page.tsx"));
const STUDY = PACK.slice(PACK.indexOf("function StudyMode("), PACK.indexOf("function RecallMode("));
const SUMMARY = STUDY.slice(STUDY.indexOf("{showSummary ? ("), STUDY.indexOf("<button key={current}"));
const REVIEW = withoutComments(src("components/ReviewSession.tsx"));

const flat = (s: string) => s.replace(/\s+/g, " ");

function deal(eases: Ease[]): Deal<null> {
  let d = newDeal<null>();
  for (const ease of eases) d = rateInDeal(d, ease, eases.length, undefined).next;
  return d;
}

test("the slices this file reads are the study summary", () => {
  assert.ok(STUDY.length > 0 && SUMMARY.length > 0, "StudyMode or its summary has moved");
  assert.match(SUMMARY, /t\("pack\.sessionComplete"\)/);
  assert.match(SUMMARY, /t\("pack\.focusNext"/);
});

test("a deck answered 'Got it' throughout has nothing to focus on next", () => {
  const six = deal(["medium", "medium", "medium", "medium", "medium", "medium"]);
  const tally = deckTally(six.rated);
  assert.deepEqual(tally, { hard: 0, medium: 6, easy: 0 });

  // The line is chosen on the misses and counts the misses — nothing else.
  assert.match(flat(SUMMARY), /\{tally\.hard > 0 \? \( <p [^>]*> \{t\("pack\.focusNext", \{ count: tally\.hard \}\)\}/,
    "the focus line is not chosen and counted on Forgot alone");
  assert.doesNotMatch(SUMMARY, /tally\.hard \+ tally\.medium|tally\.medium \+ tally\.hard/,
    "'Got it' is counted as a card to focus on again");
  assert.equal((SUMMARY.match(/tally\.medium/g) ?? []).length, 1,
    "tally.medium belongs to its own row of the summary and nowhere else");
});

test("and it is a perfect run, because every card was known", () => {
  // No miss, every card rated: the other branch of the same expression.
  assert.match(flat(SUMMARY), /\) : passDone \? \( <p [^>]*>\{t\("pack\.perfectRun"\)\}<\/p> \) : null\}/,
    "'Perfect run' is not what a finished deck with no Forgot reads");
});

test("every card rated is a finished pack, whether or not a second look was skipped", () => {
  // Five Easy and a Forgot: the pass is over and one look is owed.
  const d = deal(["easy", "easy", "easy", "easy", "easy", "hard"]);
  assert.equal(deckProgress(d.rated, 6).left, 0);
  assert.equal(dealOver(d, 6), false, "the lap is still owed — that is the case this is about");

  assert.match(STUDY, /const passDone = deck\.left === 0;/);
  assert.match(SUMMARY, /\{passDone \? t\("pack\.sessionComplete"\) : t\("pack\.sessionPaused"\)\}/,
    "a deck with every card rated is headed 'Paused'");
  assert.match(SUMMARY, /\{passDone \? t\("pack\.reviewedAll", \{ total \}\) : t\("pack\.ratedSoFar", \{ done: deck\.done, total \}\)\}/,
    "a deck with every card rated reads 'You rated 6 of 6'");
});

test("the offer is drawn for a student who rated every card", () => {
  assert.match(flat(SUMMARY), /\{offer && passDone && deck\.done > 0 && \( <div className="mt-8 text-left">\{offer\}<\/div> \)\}/,
    "the only price on a pack is hidden from somebody who finished it");
  assert.doesNotMatch(SUMMARY, /offer && allDone/);
});

test("the first button goes back to a look still owed, and the second leaves the pack", () => {
  const row = flat(SUMMARY.slice(SUMMARY.indexOf('<div className="mt-7 flex gap-3 justify-center">')));
  // Study again throws the deal away, so it waits for the deal to be over.
  // Keep studying lifts the pause and nothing else of the deal; the run it
  // quiets is the "in a row" badge's, which is drawn again without its bump.
  assert.match(row, /^<div [^>]*> \{allDone \? \( <button onClick=\{restart\} [^>]*>\{t\("pack\.studyAgain"\)\}<\/button> \) : \( <button onClick=\{\(\) => \{ setPaused\(false\); setRun\(quietRun\); \}\} [^>]*>\{t\("pack\.keepStudying"\)\}<\/button> \)\}/,
    "the first button no longer keeps a deal with a look owed");
  assert.match(row, /\{passDone \? \( <button onClick=\{leave\} [^>]*>\{t\("pack\.done"\)\}<\/button> \) : \(/,
    "a finished pack's second button is not the finished panel's Done");
  // What the summary is, and what its shortcuts and focus follow, is unchanged.
  assert.match(STUDY, /const allDone = dealOver\(deal, total\);/);
  assert.match(STUDY, /const showSummary = allDone \|\| paused;/);
});

test("the daily review says how many cards were locked in, and 'Got it' is one", () => {
  let session = START;
  for (let i = 0; i < 4; i++) session = rateCard({ ...session, flipped: true }, "medium", 4)!;
  assert.equal(session.finished, true);
  assert.equal(session.easy, 0, "which is what the sentence used to be handed");
  assert.equal(retired(session), 4);

  assert.match(REVIEW, /: t\("review\.completeSub", \{ rated: session\.rated, easy: retired\(session\) \}\)\}/,
    "the summary's sentence counts Easy alone as locked in");
  // The tile under it is the mastered count, and that is still Easy, unless
  // the page hands over a tile of its own (/weak-spots; tests/weak-spots-tile).
  assert.match(flat(REVIEW), /\{tile \? tile\.value : session\.easy\}<\/p> <p className="label mt-0\.5">\{tile \? tile\.label : t\("review\.mastered"\)\}<\/p>/);
});

test("no page hands the daily review the Easy count for that sentence", () => {
  // /review passed its own copy of the sentence, with `s.easy`, so the default
  // above was never what a student read.
  for (const page of ["app/review/page.tsx", "app/weak-spots/page.tsx"]) {
    assert.doesNotMatch(withoutComments(src(page)), /review\.completeSub/, `${page} writes the sentence itself`);
  }
});
