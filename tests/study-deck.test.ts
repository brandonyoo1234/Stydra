/**
 * The pack that filled its bar for a student who had rated nothing.
 *
 * /pack/[id] is the other screen students study from, and the only one where
 * the deck is browsable: arrows walk it both ways, rating is optional on every
 * card, and a card already rated can be rated again. It kept three separate
 * records of one session — `current`, a `Set` of finished cards, and three
 * counters — and only the first of them was ever right.
 *
 * The bar was `(current + 1) / total`, which is the exact formula
 * lib/review-session.ts and lib/quiz-progress.ts were both written to retire,
 * still live here. Arrow to the end of a twenty-card pack without rating
 * anything and it was full — under a header that said "rated 0 / 20" on the
 * same line, above a card lying face down.
 *
 * The counters were worse, because they were wrong about the past rather than
 * the present. Ratings went into a `Set` (which dedupes) and into three tallies
 * (which don't), so going back a card and changing your mind counted it twice:
 * once easy, once hard, for one card that is now hard. The summary read "you
 * reviewed all 20 cards" over three numbers adding to 23, and offered to focus
 * next time on more cards than the pack holds.
 *
 * So the session keeps one record — what each card's rating stands at right
 * now — and every number is counted off it. These tests are about the two
 * things that made the old ones disagree: walking without rating, and rating
 * the same card twice.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import {
  NOTHING_RATED,
  rateInDeck,
  deckTally,
  deckProgress,
  type RatedCards,
} from "../lib/study-deck";
import { EASES, type Ease } from "../lib/spaced-repetition";
import { src, sources } from "./source-scan";
import { withoutComments } from "./strip-comments";

const PACK = withoutComments(src("app/pack/[id]/page.tsx"));

/** Rate the first `n` cards of a deck, all the same way. */
function rateFirst(n: number, ease: Ease = "easy"): RatedCards {
  let rated = NOTHING_RATED;
  for (let i = 0; i < n; i++) rated = rateInDeck(rated, i, ease);
  return rated;
}

// ── walking is not rating ─────────────────────────────────────────────

test("a student who has walked the whole deck without rating it has rated none of it", () => {
  // The bug, stated: `current` reached 19 of 20 and the bar was full. Nothing
  // here can see `current` at all, which is the point of the module.
  const p = deckProgress(NOTHING_RATED, 20);
  assert.deepEqual(p, { done: 0, left: 20, percent: 0 });
});

test("the last card does not fill the bar until it has been rated", () => {
  // Standing on card 20 of 20 with nineteen rated: 95%, not 100%.
  const nearly = deckProgress(rateFirst(19), 20);
  assert.equal(nearly.done, 19);
  assert.equal(nearly.left, 1);
  assert.equal(nearly.percent, 95);
  // And then it is rated.
  assert.equal(deckProgress(rateFirst(20), 20).percent, 100);
});

test("the bar is full only when there is nothing left to rate", () => {
  const totals = [1, 3, 20];
  assert.ok(totals.includes(1), "a one-card pack is the boundary case");
  assert.ok(totals.some((n) => n > 1), "and it needs a longer one beside it");
  let empty = 0;
  let full = 0;
  for (const total of totals) {
    for (let done = 0; done <= total; done++) {
      const p = deckProgress(rateFirst(done), total);
      assert.equal(p.done, done, `${done} of ${total}`);
      assert.equal(p.left, total - done, `${done} of ${total}`);
      assert.equal(p.done + p.left, total, `${done} of ${total}`);
      assert.equal(p.percent, (done / total) * 100, `${done} of ${total}`);
      assert.equal(p.percent === 100, done === total, `${done} of ${total}`);
      if (p.percent === 0) empty++;
      if (p.percent === 100) full++;
    }
  }
  assert.ok(empty > 0 && full > 0, `${empty} empty bars, ${full} full ones`);
});

test("rating out of order counts the same as rating in order", () => {
  // Free navigation means the middle of the deck can be rated first. Nothing
  // measures a position, so it makes no difference.
  let rated = rateInDeck(NOTHING_RATED, 17, "hard");
  rated = rateInDeck(rated, 2, "easy");
  const p = deckProgress(rated, 20);
  assert.equal(p.done, 2);
  assert.equal(p.left, 18);
});

test("a pack with no cards divides by nothing", () => {
  assert.deepEqual(deckProgress(NOTHING_RATED, 0), { done: 0, left: 0, percent: 0 });
  assert.ok(Number.isFinite(deckProgress(NOTHING_RATED, 0).percent));
});

test("a deck that shrank under an open session does not report a negative remainder", () => {
  const p = deckProgress(rateFirst(5), 3);
  assert.equal(p.done, 3);
  assert.equal(p.left, 0);
  assert.equal(p.percent, 100);
});

// ── changing your mind ────────────────────────────────────────────────

test("rating a card again replaces its rating instead of adding one", () => {
  // The double-count, stated: rate card 3 easy, arrow back, rate it hard. One
  // card, one rating — the one it stands at now.
  let rated = rateInDeck(NOTHING_RATED, 3, "easy");
  rated = rateInDeck(rated, 3, "hard");
  assert.equal(deckProgress(rated, 20).done, 1);
  assert.deepEqual(deckTally(rated), { easy: 0, medium: 0, hard: 1 });
});

test("the three numbers on the summary add up to the number in the header", () => {
  // "You reviewed all 20 cards" over 8 + 9 + 6 was the shape of it.
  let rated = NOTHING_RATED;
  const eases: Ease[] = ["easy", "hard", "medium", "easy", "hard"];
  eases.forEach((ease, i) => { rated = rateInDeck(rated, i, ease); });
  // Then walk back over three of them and change every one.
  rated = rateInDeck(rated, 0, "hard");
  rated = rateInDeck(rated, 1, "hard");
  rated = rateInDeck(rated, 2, "easy");

  const tally = deckTally(rated);
  const { done } = deckProgress(rated, 20);
  assert.equal(tally.easy + tally.medium + tally.hard, done);
  assert.equal(done, 5);
  assert.deepEqual(tally, { easy: 2, medium: 0, hard: 3 });
});

test("a tally can never name more cards than the pack holds", () => {
  // What "focus on N next session" is drawn from. Rating every card five times
  // over, in every combination of ease, must still count each card once.
  let rated = NOTHING_RATED;
  for (let pass = 0; pass < 5; pass++) {
    for (let i = 0; i < 12; i++) rated = rateInDeck(rated, i, EASES[(i + pass) % EASES.length]);
  }
  const tally = deckTally(rated);
  assert.equal(tally.easy + tally.medium + tally.hard, 12);
  assert.equal(deckProgress(rated, 12).done, 12);
});

test("a session that has rated nothing has a zero against every rating", () => {
  const tally = deckTally(NOTHING_RATED);
  // Built from EASES, so a fourth rating on the ladder starts counted rather
  // than silently absent from the summary.
  for (const ease of EASES) assert.equal(tally[ease], 0, ease);
  assert.equal(Object.keys(tally).length, EASES.length);
});

test("restarting a session forgets what the last one rated", () => {
  const rated = rateFirst(20);
  assert.equal(deckProgress(rated, 20).done, 20);
  // `restart()` sets this back, and it has to be a value the earlier session
  // cannot have written into.
  assert.equal(deckProgress(NOTHING_RATED, 20).done, 0);
  assert.equal(NOTHING_RATED.size, 0);
});

test("recording a rating leaves the session it was recorded from alone", () => {
  // It goes into React state, so the previous value must not be mutated —
  // a `Map` written in place renders nothing at all.
  const before = rateFirst(3);
  const after = rateInDeck(before, 9, "hard");
  assert.equal(before.size, 3);
  assert.equal(after.size, 4);
  assert.notEqual(before, after);
});

// ── and the screen that had all three of these wrong ──────────────────

test("the pack's bar, its rated count and the end of the session are one call", () => {
  assert.match(PACK, /const deck = deckProgress\(rated, total\);/);
  assert.match(PACK, /width: `\$\{deck\.percent\}%`/);
  assert.match(PACK, /t\("pack\.rated", \{ done: deck\.done, total \}\)/);
  assert.match(PACK, /const allDone = deck\.left === 0;/);
  // One call, so the three of them cannot be given different arguments.
  assert.equal((PACK.match(/deckProgress\(/g) ?? []).length, 1);
});

test("nothing on the pack screen measures how far along it is by where the student stands", () => {
  // Both retired formulas, in the file that was the last place either lived.
  assert.doesNotMatch(PACK, /\(current \+ 1\) \/ total/);
  assert.doesNotMatch(PACK, /completed/);
});

test("no screen keeps its own tally of how a student rated", () => {
  // The `Set`-plus-counters shape, wherever it turns up: a counter per ease,
  // maintained by hand beside a record of which cards are done, is two answers
  // to one question and they come apart the moment a student goes back.
  const offenders = sources()
    .filter(([rel]) => rel.startsWith("app/") || rel.startsWith("components/"))
    .filter(([, text]) => EASES.some((e) => new RegExp(`\\b${e}:\\s*0\\b`).test(withoutComments(text))))
    .map(([rel]) => rel);
  assert.deepEqual(offenders, []);
  // The one place that does hold a zero per ease builds it off the ladder.
  assert.match(src("lib/study-deck.ts"), /EASES\.map\(\(e\) => \[e, 0\]\)/);
});

test("a rating is recorded by replacing what the card had, not by adding to a set", () => {
  assert.match(PACK, /setRated\(\(prev\) => rateInDeck\(prev, current, ease\)\)/);
  assert.doesNotMatch(PACK, /new Set\(prev\)/);
  // And the summary's three numbers are counted off the same record.
  assert.match(PACK, /const tally = deckTally\(rated\);/);
  assert.doesNotMatch(PACK, /setTally\(\(t\) => \(\{ \.\.\.t, \[ease\]/);
});
