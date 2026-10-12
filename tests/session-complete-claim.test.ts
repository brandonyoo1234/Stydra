/**
 * "Daily review complete ✅", over the cards that never arrived.
 *
 * Both study screens page their reads through `fetchAllRows`, which gives up
 * after a failed page and reports it as `complete: false` while handing back
 * the rows it did get. That is the right answer — a prefix is worth studying —
 * and both pages do the right thing with it: they raise `loadFailed` and draw
 * "We couldn't load this" above the cards.
 *
 * The banner is deliberately inside the session, because drawn around it, it
 * outlived the cards and stood over the summary with a Retry that threw the
 * summary away (tests/session-banner.test.ts). So it comes down when the last
 * card is rated — and what replaced it was a panel announcing that the day's
 * review was finished, with a count of how many cards there had been. Both are
 * short, and the app knew both were short the whole time.
 *
 * The count being wrong is the smaller half. A student reads "complete" and
 * closes the tab: the cards that never loaded are still due, so tomorrow's
 * queue arrives with today's leftovers in it and nothing ever explained why.
 * The mistake journal's version is blunter still — "Weak spots crushed 💪"
 * over a list that still has entries in it, on the one screen whose whole
 * purpose is to show that practice moves something.
 *
 * The fix is a sentence, not a control. There is nothing useful to press at
 * that point — reloading would replace the panel the student is reading — so
 * the summary says what is true and where the rest went, and the flag that
 * decides it is a boolean rather than a slot, which is what makes a Retry on
 * this panel unrepresentable rather than merely absent.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { fetchAllRows, PAGE_SIZE, type PagedQuery } from "../lib/paged";
import { LOCALES } from "../lib/i18n/config";
import { src, sources } from "./source-scan";
import { withoutComments } from "./strip-comments";

const REVIEW = withoutComments(src("components/ReviewSession.tsx"));

/** The summary branch: everything `finished` returns. */
const FINISHED = REVIEW.slice(REVIEW.indexOf("if (finished) {"), REVIEW.indexOf("return (\n    <div>"));

test("the sliced branch is the branch", () => {
  // Every source assertion below is a claim about this slice, so a rename that
  // silently emptied it would turn them green by finding nothing.
  assert.ok(FINISHED.length > 200, "couldn't find the summary branch");
});

// ───────────────────── the state the summary was wrong about ─────────────────

/** A read whose first page lands and whose second one doesn't. */
function truncating<T>(rows: readonly T[]) {
  let calls = 0;
  return () => {
    const query: PagedQuery<T> = {
      order: () => query,
      range: (from, to) => {
        calls++;
        return Promise.resolve(
          calls === 1
            ? { data: rows.slice(from, to + 1), error: null }
            : { data: null, error: { message: "the connection went away" } },
        );
      },
    };
    return query;
  };
}

test("a read that dies partway still hands the screen a queue worth studying", async () => {
  // This is the whole premise. If a truncated read came back empty the student
  // would land on the empty branch, which already tells the truth — it is the
  // combination of "there are cards" and "there were more" that walks a student
  // all the way to a summary nobody could qualify.
  const rows = Array.from({ length: PAGE_SIZE }, (_, i) => ({ id: i }));
  const answer = await fetchAllRows(truncating(rows), "id");

  assert.equal(answer.complete, false, "a failed page is being reported as a complete read");
  assert.equal(answer.rows.length, PAGE_SIZE, "the rows that did arrive were thrown away");
  assert.ok(answer.rows.length > 0, "a queue this short never reaches the summary");
});

// ──────────────────────────── and the summary says so ────────────────────────

test("the summary qualifies itself when the queue it cleared was short", () => {
  assert.match(REVIEW, /const shortQueue = queueIncomplete && \(/,
    "the note is drawn from something other than the fact it is about");
  assert.match(FINISHED, /\{shortQueue\}/,
    "the summary announces a finished session over a queue it knows was cut off");

  // And the other direction, which is the same doctrine pointed the other way.
  // A session told nothing about its queue knows of nothing missing from it,
  // so the default is silence — defaulting to the warning would put "some
  // cards couldn't be loaded" under every summary on every screen that has no
  // reason to say it, which teaches a student to read past the one that does.
  assert.match(REVIEW, /queueIncomplete = false,/,
    "a session told nothing about its queue warns about it anyway");
});

test("the note belongs to the summary and to nowhere else", () => {
  // Once, and in the one branch that needs it. Mid-session the banner is
  // already saying it, with the Retry that is useful while there are still
  // cards to come back to — two sentences about the same thing on one screen
  // is the shape this whole file exists to prevent.
  assert.equal(REVIEW.match(/\{shortQueue\}/g)?.length, 1, "the note is drawn more than once");
});

test("the note stands above the numbers it is about", () => {
  // `session.rated` counts what this screen advanced past, and the completion
  // title claims the day is done. Both are the short queue's numbers, so a
  // qualification underneath them is a qualification read too late — the same
  // argument the write-failure notice above the tiles already makes.
  const note = FINISHED.indexOf("{shortQueue}");
  assert.ok(note > 0, "couldn't find the note in the summary");
  assert.ok(note < FINISHED.indexOf('t("review.reviewed")'), "the note is drawn below the count it qualifies");
  assert.ok(note < FINISHED.indexOf("{notice}"), "the note is drawn below the notice that sits on the tiles");
});

test("nothing on the summary offers to fetch the queue again", () => {
  // The reason the flag is a boolean and not a second slot. A Retry here does
  // not retry anything the student is looking at: it unmounts the summary and
  // starts a fresh session, or lands on "All caught up!" — the app answering a
  // sentence about missing cards by taking away the record of the ones that
  // were done. A slot could be handed one; a boolean cannot.
  assert.match(REVIEW, /queueIncomplete\?: boolean;/,
    "the incomplete-queue fact is no longer a value the page renders");
  //
  // The one click handler the summary may carry is "Back to dashboard"'s
  // `leave`, which waits for the last ratings to land and then leaves — it
  // navigates away, it fetches nothing (tests/review-screen.test.ts).
  //
  // And, since w38, Keep going: the next new cards after a session of twenty.
  // It does build a fresh queue, so it is exactly what this panel must not
  // carry over a short one, and it is drawn on a count `moreToOffer` answers 0
  // for whenever `queueIncomplete` is set (tests/review-keep-going.test.ts
  // holds that table). The exemption is for that button as gated, and only it.
  assert.match(REVIEW, /const moreCount = moreToOffer\(more\?\.count, queueIncomplete\);/,
    "Keep going is no longer withheld over a queue that is knowingly short");
  const gated = /\{moreCount > 0 && \(\s*<button type="button" data-keep-going onClick=\{keepGoing\}/;
  assert.match(FINISHED, gated, "Keep going is drawn without its count deciding");
  //
  // And, since w42, the paused panel's Keep studying, which only puts the card
  // the pause was taken on back on screen — the same queue, no read. Since w45
  // it also stills the "3 in a row" badge, so coming back does not replay it.
  //
  // And, since w56, the daily review's two next steps, Take a quiz and Weak
  // spots: links that leave for their own page by `onward`, which is `leave`
  // with the link's address. They navigate away and fetch nothing
  // (tests/review-finish-next-steps.test.ts).
  const summary = FINISHED
    .replace('<a href="/dashboard" onClick={leave}', '<a href="/dashboard"')
    .replace('<a href={`/quiz/${quizPack}`} onClick={onward}', "<a href={`/quiz/${quizPack}`}")
    .replace('<a href="/weak-spots" onClick={onward}', '<a href="/weak-spots"')
    .replace("data-resume onClick={() => { setPaused(false); setRun((r) => ({ ratings: r.ratings, live: false })); }}", "data-resume")
    .replace(gated, "");
  for (const control of ["onRetry", "onClick", "LoadFailed"]) {
    assert.ok(!summary.includes(control), `the summary draws a ${control} over the panel it is qualifying`);
  }
});

// ───────────────────────── every screen, not these two ───────────────────────

/**
 * The screens built on `<ReviewSession>`, found rather than listed — a rule
 * that names its two files stops applying to the third.
 */
const HOSTS = sources().filter(([, text]) => text.includes("<ReviewSession"));

test("there are screens to check", () => {
  assert.ok(HOSTS.length >= 2, `found ${HOSTS.length} screens rendering a session`);
});

for (const [path, raw] of HOSTS) {
  const text = withoutComments(raw);

  test(`${path} tells the session when its queue came up short`, () => {
    // Truncation, not only an outright error: a page that raised `loadFailed`
    // solely on `error` would draw the banner for a dropped connection and
    // stay silent for the far more common failure this app pages around, where
    // every request answered and one of them answered with less.
    assert.match(text, /setLoadFailed\([^;]*\.complete/,
      `${path} treats a partial read as a complete one`);
    assert.match(text, /queueIncomplete=\{loadFailed\}/,
      `${path} lets its summary claim a finished session over a queue it knows was cut off`);
  });

  test(`${path} hands the session a fact rather than something to draw`, () => {
    // `banner={<LoadFailed onRetry={retry} />}` is right for the cards and
    // wrong for the summary, and the difference is only enforceable if the
    // summary's version cannot carry an element at all.
    const at = text.indexOf("queueIncomplete=");
    assert.ok(at > 0, `${path} passes no incomplete-queue flag`);
    const value = text.slice(at, text.indexOf("\n", at));
    assert.ok(!value.includes("<"), `${path} puts an element on the summary:\n${value}`);
  });
}

// ─────────────────────────────── in every language ───────────────────────────

test("the sentence exists, says something, and asks for nothing", () => {
  const english = /\n {4}sessionIncomplete: "([^"]*)",/.exec(src("lib/i18n/dictionaries/en.ts"))?.[1];
  assert.ok(english, "en has no sentence for a session that didn't cover everything");

  for (const loc of LOCALES) {
    const found = /\n {4}sessionIncomplete: "([^"]*)",/.exec(src(`lib/i18n/dictionaries/${loc}.ts`));
    assert.ok(found, `${loc} has no sentence for a session that didn't cover everything`);
    const sentence = found[1];

    // The note is rendered with no arguments, so a placeholder in it would
    // reach a student as literal braces.
    assert.doesNotMatch(sentence, /\{/, `${loc} asks for a value the summary doesn't pass`);
    assert.ok(sentence.length > 20, `${loc}'s sentence is too short to be saying this`);
    if (loc !== "en") {
      assert.notEqual(sentence, english, `${loc} is still showing the English sentence`);
    }
  }
});
