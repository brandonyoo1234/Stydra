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
  deckMilestone,
  nextUnrated,
  exitDecision,
  headerPosition,
  recallPassDone,
  type ExitDecision,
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
  // The end is the deal's: every card rated and every second look taken.
  assert.match(PACK, /const allDone = dealOver\(deal, total\);/);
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
  assert.match(PACK, /const \{ next, gradeFrom, secondLook: practice \} = rateInDeal\(deal, ease, total, /);
  assert.match(PACK, /setDeal\(next\);/);
  assert.match(src("lib/study-deck.ts"), /const rated = rateInDeck\(deal\.rated, deal\.current, ease\);/);
  assert.doesNotMatch(PACK, /new Set\(prev\)/);
  // And the summary's three numbers are counted off the same record.
  assert.match(PACK, /const tally = deckTally\(rated\);/);
  assert.doesNotMatch(PACK, /setTally\(\(t\) => \(\{ \.\.\.t, \[ease\]/);
});

// ── where a rating sends the student ──────────────────────────────────

/**
 * A study session driven the way the screen drives it: "rate" is a press of
 * Hard/Medium/Easy on the card in front of them, "next" is the Next button,
 * which moves on without rating. Returns where it stands afterwards.
 */
function drive(total: number, presses: ("rate" | "next")[]): { current: number; rated: RatedCards } {
  let current = 0;
  let rated: RatedCards = NOTHING_RATED;
  for (const press of presses) {
    if (press === "next") {
      if (current < total - 1) current += 1;
      continue;
    }
    rated = rateInDeck(rated, current, "medium");
    current = nextUnrated(rated, current, total);
  }
  return { current, rated };
}

test("a card skipped with Next comes back, and rating it ends the session", () => {
  // The report: skip one card, rate the rest, and the session stuck at 9 / 10
  // on its last card with no summary.
  const presses: ("rate" | "next")[] = ["rate", "rate", "rate", "rate", "next", "rate", "rate", "rate", "rate", "rate"];
  const nine = drive(10, presses);
  assert.equal(deckProgress(nine.rated, 10).done, 9);
  assert.equal(nine.current, 4, "the last rating left the student on a card they had already rated");
  assert.equal(nine.rated.has(nine.current), false, "the card on screen is one already answered");
  const ten = drive(10, [...presses, "rate"]);
  assert.equal(deckProgress(ten.rated, 10).left, 0, "the skipped card was rated and the session still did not end");
});

test("a student who never skips walks the deck in order, as before", () => {
  for (let n = 1; n <= 10; n++) {
    let rated: RatedCards = NOTHING_RATED;
    for (let i = 0; i < n - 1; i++) {
      rated = rateInDeck(rated, i, "easy");
      assert.equal(nextUnrated(rated, i, n), i + 1, `card ${i} of ${n} did not lead to card ${i + 1}`);
    }
  }
});

test("changing a rating moves on to the next card still to do, not to one already answered", () => {
  // Cards 0-5 rated, the student goes back to 2 and changes their mind.
  let rated: RatedCards = NOTHING_RATED;
  for (let i = 0; i <= 5; i++) rated = rateInDeck(rated, i, "easy");
  rated = rateInDeck(rated, 2, "hard");
  assert.equal(nextUnrated(rated, 2, 10), 6);
});

test("the search wraps round past the end of the deck", () => {
  // Cards 0-2 skipped, 3-9 rated: the last rating goes back to the first gap.
  let rated: RatedCards = NOTHING_RATED;
  for (let i = 3; i <= 9; i++) rated = rateInDeck(rated, i, "easy");
  assert.equal(nextUnrated(rated, 9, 10), 0);
  assert.equal(nextUnrated(rated, 5, 10), 0);
});

test("with every card rated the student stays where they are and the summary takes over", () => {
  let rated: RatedCards = NOTHING_RATED;
  for (let i = 0; i < 7; i++) rated = rateInDeck(rated, i, "easy");
  for (let from = 0; from < 7; from++) assert.equal(nextUnrated(rated, from, 7), from);
  // And the degenerate decks answer without looping or dividing by nothing.
  assert.equal(nextUnrated(NOTHING_RATED, 0, 0), 0);
  assert.equal(nextUnrated(rateInDeck(NOTHING_RATED, 0, "easy"), 0, 1), 0);
});

test("a rating never lands on a rated card while an unrated one remains", () => {
  // Every subset of an 8-card deck, from every starting card.
  const total = 8;
  for (let mask = 0; mask < 1 << total; mask++) {
    let rated: RatedCards = NOTHING_RATED;
    for (let i = 0; i < total; i++) if (mask & (1 << i)) rated = rateInDeck(rated, i, "easy");
    for (let from = 0; from < total; from++) {
      const to = nextUnrated(rated, from, total);
      assert.ok(to >= 0 && to < total, `left the deck: ${to}`);
      if (rated.size < total) {
        assert.equal(rated.has(to), false, `mask ${mask.toString(2)} from ${from} landed on rated card ${to}`);
        // The nearest one going forward, not merely some unrated card.
        for (let step = 1; (from + step) % total !== to; step++) {
          assert.ok(rated.has((from + step) % total), `mask ${mask.toString(2)} from ${from} jumped a gap to ${to}`);
        }
      }
    }
  }
});

test("the pack screen moves on by that rule, and not by position", () => {
  // The deal moves on through the pass with `nextUnrated`, as it always did.
  assert.match(src("lib/study-deck.ts"), /\? nextUnrated\(rated, deal\.current, total\)/);
  assert.doesNotMatch(PACK, /if \(current < total - 1\) setCurrent\(\(c\) => c \+ 1\);/);
});

/*
 * ── Exit ──
 *
 * One flag used to stand for "this session has shown its panel", and two
 * different panels spent it: the pause of an unfinished pass, and the summary
 * of a finished one. A student who paused once early — Exit, "Paused", Keep
 * studying — and then finished the pass and pressed Exit on a second look was
 * let straight out: no summary, no next-review day, no price.
 */

const SESSION = { allDone: false, passDone: false, paused: false, done: 3, pausedOnce: false, summaryShown: false };

test("Exit pauses an unfinished pass once, and shows a finished pass its summary once", () => {
  const rows: [string, Partial<typeof SESSION>, ExitDecision][] = [
    ["nothing rated: nothing to summarise", { done: 0 }, "leave"],
    ["nothing rated, however the flags stand", { done: 0, passDone: true }, "leave"],
    ["first Exit mid-pass", {}, "pause"],
    ["Exit on the paused panel", { paused: true, pausedOnce: true }, "leave"],
    ["second Exit mid-pass, after Keep studying", { pausedOnce: true }, "leave"],
    ["Exit on a second look", { passDone: true, done: 6 }, "summary"],
    // The one that was lost: the earlier pause had spent the only flag.
    ["Exit on a second look, having paused earlier", { passDone: true, done: 6, pausedOnce: true }, "summary"],
    ["Exit on that summary", { passDone: true, done: 6, pausedOnce: true, paused: true, summaryShown: true }, "leave"],
    ["Exit on a second look again, after Keep studying", { passDone: true, done: 6, summaryShown: true }, "leave"],
    ["the same, having paused earlier too", { passDone: true, done: 6, pausedOnce: true, summaryShown: true }, "leave"],
    ["Exit on the finished summary", { allDone: true, passDone: true, done: 6 }, "leave"],
    ["the finished summary, whatever came before", { allDone: true, passDone: true, done: 6, pausedOnce: true, summaryShown: true }, "leave"],
  ];
  for (const [name, over, want] of rows) {
    assert.equal(exitDecision({ ...SESSION, ...over }), want, name);
  }
});

test("Exit is never a button that does not exit: the press after any panel leaves", () => {
  // Every combination, pressed until it leaves, applying what the screen
  // applies. Two panels at most — the pause and the summary — then out.
  for (let mask = 0; mask < 64; mask++) {
    const s = {
      allDone: !!(mask & 1), passDone: !!(mask & 2), paused: !!(mask & 4),
      done: mask & 8 ? 4 : 0, pausedOnce: !!(mask & 16), summaryShown: !!(mask & 32),
    };
    let presses = 0;
    for (;;) {
      presses++;
      const decision = exitDecision(s);
      if (decision === "leave") break;
      assert.ok(!s.paused && !s.allDone, `mask ${mask}: a panel was up and Exit did not leave`);
      if (decision === "pause") s.pausedOnce = true;
      else s.summaryShown = true;
      s.paused = true;
      assert.ok(presses < 3, `mask ${mask}: Exit did not leave`);
    }
    assert.ok(presses <= 2, `mask ${mask}: ${presses} presses to leave`);
  }
});

test("the header counts the whole deck once the summary of a finished pass is on screen", () => {
  // Exit on a second look: the lap had stopped on card 2 of 6.
  assert.equal(headerPosition({ summaryShown: true, passDone: true, current: 1, total: 6 }), 6);
  // The finished summary, wherever the deal stopped.
  assert.equal(headerPosition({ summaryShown: true, passDone: true, current: 5, total: 6 }), 6);
  // On the second look itself the card is on screen, and it is card 2.
  assert.equal(headerPosition({ summaryShown: false, passDone: true, current: 1, total: 6 }), 2);
  // A pause mid-pass keeps the position: Keep studying goes back to card 3.
  assert.equal(headerPosition({ summaryShown: true, passDone: false, current: 2, total: 6 }), 3);
  assert.equal(headerPosition({ summaryShown: false, passDone: false, current: 0, total: 6 }), 1);
});

test("a Recall pass is finished when the last card has an answer, and not before", () => {
  const rows: [string, { current: number; total: number; answered: boolean }, boolean][] = [
    ["first card, answered: five still unseen", { current: 0, total: 6, answered: true }, false],
    ["a middle card, answered", { current: 3, total: 6, answered: true }, false],
    ["the card before the last, answered", { current: 4, total: 6, answered: true }, false],
    ["the last card, still being typed", { current: 5, total: 6, answered: false }, false],
    ["the last card, answered, before Next", { current: 5, total: 6, answered: true }, true],
    ["a one-card deck, unanswered", { current: 0, total: 1, answered: false }, false],
    ["a one-card deck, answered", { current: 0, total: 1, answered: true }, true],
    ["an empty deck has no last card", { current: 0, total: 0, answered: true }, false],
  ];
  for (const [name, at, want] of rows) assert.equal(recallPassDone(at), want, name);
});

test("Recall's Exit, as the screen asks it: pause mid-deck, the summary on the answered last card", () => {
  // The screen's own arguments: `summaryShown` is always false there, because
  // the summary it draws is `done`, which comes back as `allDone`.
  const press = (current: number, answered: boolean, rated: number, over: { done?: boolean; paused?: boolean; pausedOnce?: boolean } = {}) =>
    exitDecision({
      allDone: over.done ?? false,
      passDone: recallPassDone({ current, total: 6, answered }),
      paused: over.paused ?? false,
      done: rated,
      pausedOnce: over.pausedOnce ?? false,
      summaryShown: false,
    });
  assert.equal(press(0, false, 0), "leave", "nothing answered");
  assert.equal(press(0, true, 1), "pause", "the first card answered is not the deck finished");
  assert.equal(press(0, true, 1, { paused: true, pausedOnce: true }), "leave", "Exit on the paused panel");
  assert.equal(press(3, true, 4, { pausedOnce: true }), "leave", "mid-deck, having paused already");
  assert.equal(press(5, false, 5), "pause", "the last question still open");
  assert.equal(press(5, true, 6), "summary", "the last card answered");
  assert.equal(press(5, true, 6, { pausedOnce: true }), "summary", "and owed after an earlier pause");
  assert.equal(press(5, true, 6, { done: true }), "leave", "Exit on Recall complete");
});

test("both exits on the pack screen ask that one rule, and the header that one position", () => {
  // Study mode and Recall mode: neither keeps a private copy of the decision.
  assert.equal(PACK.match(/const decision = exitDecision\(\{/g)?.length, 2);
  assert.doesNotMatch(PACK, /pausedOnce\.current \|\|/, "the one-flag rule is gone from the screen");
  assert.match(
    PACK,
    /exitDecision\(\{\s*allDone, passDone, paused, done: deck\.done,\s*pausedOnce: pausedOnce\.current, summaryShown: summaryOnce\.current,\s*\}\)/,
  );
  // Each panel spends its own flag.
  assert.match(PACK, /if \(decision === "pause"\) pausedOnce\.current = true;\s*else summaryOnce\.current = true;\s*setPaused\(true\);/);
  // Study again is a new pass, and its summary is owed when it is finished.
  const restart = PACK.indexOf("function restart()");
  assert.ok(restart > 0);
  assert.match(PACK.slice(restart, restart + 400), /summaryOnce\.current = false;/);
  // Recall: Exit after the last answer is the summary, not a way round it.
  // What it tells the rule is pinned as Study's is above: the pass is finished
  // on `recallPassDone` and nothing looser, and there is no second summary to
  // spend — `done` is the summary, and reads back as `allDone`.
  assert.match(
    PACK,
    /const lastAnswered = recallPassDone\(\{ current, total: flashcards\.length, answered: result !== null \}\);/,
  );
  assert.match(
    PACK,
    /exitDecision\(\{\s*allDone: done, passDone: lastAnswered, paused, done: answered,\s*pausedOnce: pausedOnce\.current, summaryShown: false,\s*\}\)/,
  );
  assert.match(
    PACK,
    /if \(decision === "leave"\) \{ leave\(\); return; \}\s*if \(decision === "summary"\) \{ setDone\(true\); return; \}\s*pausedOnce\.current = true;\s*setPaused\(true\);/,
  );
  assert.match(PACK, /\{headerPosition\(\{ summaryShown: showSummary, passDone, current, total \}\)\} \/ \{total\}/);
});

/*
 * The header's right-hand slot read "6/12 rated" on every card of a pass.
 * Nothing marked the middle or the end, so twelve cards were twelve identical
 * screens. It now says two things, each once, and `deckMilestone` is where.
 */

/** What the slot says after each rating of a pass, from none rated to all. */
const milestones = (total: number) =>
  Array.from({ length: total + 1 }, (_, done) => deckMilestone({ done, total }));

test("half the deck rated is said once, and only from six cards up", () => {
  for (const total of [1, 2, 5]) {
    assert.ok(!milestones(total).includes("halfway"), `a deck of ${total} said halfway`);
  }
  // The first rating at or past the middle: 3 of 6, 6 of 12, 7 of 13.
  for (const [total, at] of [[6, 3], [12, 6], [13, 7]] as const) {
    const said = milestones(total);
    assert.equal(said[at], "halfway", `${at} of ${total}`);
    assert.equal(said.filter((m) => m === "halfway").length, 1, `halfway is said once in ${total}`);
    assert.equal(said[at - 1], null, "not a card early");
    assert.equal(said[at + 1], null, "and gone on the next rating");
  }
});

test("one card left to rate is the last card, on any deck with more than one", () => {
  assert.deepEqual(milestones(1), [null, null], "a deck of one has no last card to announce");
  assert.deepEqual(milestones(2), [null, "last", null]);
  assert.deepEqual(milestones(5), [null, null, null, null, "last", null]);
  for (const total of [6, 12, 13]) {
    const said = milestones(total);
    assert.equal(said[total - 1], "last");
    assert.equal(said.filter((m) => m === "last").length, 1);
    assert.equal(said[total], null, "a finished pass has no card left to be the last");
    assert.equal(said[0], null, "nothing rated is no milestone");
  }
});

test("the two are never one rating", () => {
  for (let total = 0; total <= 60; total++) {
    const said = milestones(total);
    const half = said.indexOf("halfway");
    const last = said.indexOf("last");
    if (half !== -1) assert.ok(last - half >= 2, `halfway and last touch on a deck of ${total}`);
    assert.ok(said.filter(Boolean).length <= 2);
  }
});

test("it counts cards rated, as the bar does, and never the position", () => {
  // Arrowing to the end of twelve cards with one rated is not the last card.
  const rated = rateInDeck(NOTHING_RATED, 11, "easy");
  assert.equal(deckMilestone({ done: deckProgress(rated, 12).done, total: 12 }), null);
  // And the header asks with that count, off the summary only.
  assert.match(PACK, /const milestone = showSummary \? null : deckMilestone\(\{ done: deck\.done, total \}\);/);
});
