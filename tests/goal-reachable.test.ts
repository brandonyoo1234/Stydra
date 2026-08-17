/**
 * The daily goal you cannot reach.
 *
 * The ring on the dashboard and the home screen measures the day against
 * `dailyGoal(reviewed, left)`, which treats a day as finished when nothing is
 * left. What it was handed as "left" was the length of the next review session
 * — everything due, plus twenty cards nobody has seen yet. Those twenty are
 * capped per session rather than per day, so clearing them puts twenty more in
 * their place, and the number the student is being measured against grew by
 * exactly as much as they had just got through.
 *
 * Sixty unseen cards read 0 of 20. Do the twenty you were shown: 20 of 40, ring
 * at half, no tick. Do twenty more: 40 of 60. The same twenty offered every
 * time, and the line under it still saying "clear them to hit today's goal".
 * Worse than the arithmetic, `met` is `left === 0`, so one unopened card
 * anywhere in the library kept the day open — a student with a 300-card pack
 * could not see "Daily goal smashed" on any day until they had studied all 300.
 * The celebration was switched off for exactly the stretch it exists to get
 * students through.
 *
 * lib/daily.ts already carries the note about the last version of this: three
 * cards due, all three reviewed, shown 3/10 and no tick "for finishing
 * everything the app had asked of them". The function was fixed then and the
 * number handed to it is where the same bug came back.
 *
 * So the ring measures what today asked for. The unseen cards a session offers
 * on top of that are more study than was asked for: they raise what the student
 * is credited with, not the bar they are held to.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildReviewQueue,
  scheduledToday,
  NEW_CARDS_PER_SESSION,
  type QueuePack,
  type QueueProgress,
  type QueuedCard,
} from "../lib/review-queue";
import { dailyGoal } from "../lib/daily";
import { src, sources } from "./source-scan";
import { withoutComments } from "./strip-comments";

const TODAY = "2026-07-01";
const TOMORROW = "2026-07-02";
const YESTERDAY = "2026-06-30";

const DASHBOARD = withoutComments(src("app/dashboard/page.tsx"));
const HOME = withoutComments(src("app/signed-in-home.tsx"));

/** A pack of `n` cards, the same shape tests/review-queue.test.ts builds. */
function pack(id: number, n: number): QueuePack {
  return {
    id,
    title: `Pack ${id}`,
    flashcards: Array.from({ length: n }, (_, i) => ({ question: `q${id}.${i}`, answer: `a${id}.${i}` })),
  };
}

/** `n` cards of the pack, already scheduled and due today. */
function due(packId: number, n: number): QueueProgress[] {
  return Array.from({ length: n }, (_, i) => ({
    pack_id: packId,
    card_index: i,
    next_review: YESTERDAY,
    review_count: 1,
  }));
}

/**
 * What rating a card leaves behind: a row where there wasn't one, and a date
 * that isn't today. `getNextReviewDate` floors the interval at a day, so
 * nothing rated today comes back today whichever button was pressed — which is
 * what makes "clear the queue" a thing that can actually happen.
 */
function studied(cards: readonly QueuedCard[]): QueueProgress[] {
  return cards.map((c) => ({
    pack_id: c.packId,
    card_index: c.cardIndex,
    next_review: TOMORROW,
    review_count: 1,
  }));
}

/**
 * One sitting: take what the review offers, rate all of it.
 *
 * The rated card's old row is dropped rather than left beside the new one.
 * `saveCardRating` updates by (user, pack, card), so a rating replaces a row
 * and never adds a second — and `oneRowPerCard` keeps the *first* row it sees,
 * so a fixture that appended would leave yesterday's date winning and the card
 * due forever. That reads as "the queue never empties", which is a bug in the
 * test rather than in the app.
 */
function sitting(packs: readonly QueuePack[], progress: QueueProgress[]) {
  const offered = buildReviewQueue(packs, progress, TODAY);
  const rated = new Set(offered.map((c) => `${c.packId}:${c.cardIndex}`));
  return {
    offered,
    after: [...progress.filter((r) => !rated.has(`${r.pack_id}:${r.card_index}`)), ...studied(offered)],
  };
}

test("clearing what today asked for closes the day", () => {
  const packs = [pack(1, 60)];
  let progress = due(1, 60);
  let reviewed = 0;

  const start = dailyGoal(reviewed, scheduledToday(packs, progress, TODAY));
  assert.equal(start.goal, 60, "the day opened asking for something other than what is scheduled");
  assert.equal(start.met, false);

  // Bounded rather than `while`: a queue that never empties is one of the ways
  // this can be broken, and the test for it should say so rather than hang.
  let sittings = 0;
  while (scheduledToday(packs, progress, TODAY) > 0) {
    assert.ok(++sittings <= 10, "ten sittings and today's cards are still due");
    const { offered, after } = sitting(packs, progress);
    reviewed += offered.length;
    progress = after;
  }

  const end = dailyGoal(reviewed, scheduledToday(packs, progress, TODAY));
  assert.equal(end.met, true, "the student cleared the queue and the day stayed open");
  assert.equal(end.progress, 100);
});

test("the target is the same at the end of the day as it was at the start", () => {
  // Sixty cards genuinely due: a fixed set that only gets smaller. Whatever the
  // ring says at the start is what it has to still say at the end, or the
  // student did the work and the finish line moved.
  const packs = [pack(1, 60)];
  let progress = due(1, 60);
  let reviewed = 0;
  const goals = [dailyGoal(reviewed, scheduledToday(packs, progress, TODAY)).goal];

  for (let i = 0; i < 3; i++) {
    const { offered, after } = sitting(packs, progress);
    reviewed += offered.length;
    progress = after;
    goals.push(dailyGoal(reviewed, scheduledToday(packs, progress, TODAY)).goal);
  }

  assert.deepEqual(goals, [60, 60, 60, 60], "the goal moved while the student was working toward it");
});

test("an unopened library does not hold the day open", () => {
  // The sharp case, and the common one: a student uploads a big pack and studies
  // it. Nothing is scheduled yet, so what they do is all there is to do.
  const packs = [pack(1, 300)];
  const { offered, after } = sitting(packs, []);
  assert.equal(offered.length, NEW_CARDS_PER_SESSION, "the session stopped being capped");

  const g = dailyGoal(offered.length, scheduledToday(packs, after, TODAY));
  assert.equal(g.met, true, "280 cards nobody has opened are holding today open");
  assert.equal(g.progress, 100);
  assert.equal(g.goal, 20, "the day was scored against something other than the day's work");

  // What that same moment used to be, kept here as the record of it: the number
  // handed over was the *next* session's length, which is twenty again.
  const asItWas = dailyGoal(offered.length, buildReviewQueue(packs, after, TODAY).length);
  assert.equal(asItWas.goal, 40);
  assert.equal(asItWas.progress, 50);
  assert.equal(asItWas.met, false);
});

test("the day can close while there is still more study on offer", () => {
  // The wrong way to make the test above pass is to stop the session offering
  // new cards once the day is done — which would take the core loop away from
  // the student the moment they got good at it. Both things are true at once:
  // nothing is outstanding, and there is more there if they want it.
  const packs = [pack(1, 300)];
  const { after } = sitting(packs, []);
  assert.equal(scheduledToday(packs, after, TODAY), 0, "something is outstanding that nobody scheduled");
  assert.equal(
    buildReviewQueue(packs, after, TODAY).length,
    NEW_CARDS_PER_SESSION,
    "the review stopped offering a second sitting",
  );
});

test("what is scheduled counts only what was scheduled", () => {
  const packs = [pack(1, 100)];
  // Ten due, ninety never seen. The session will offer thirty; the day asked
  // for ten.
  assert.equal(scheduledToday(packs, due(1, 10), TODAY), 10);
  assert.equal(buildReviewQueue(packs, due(1, 10), TODAY).length, 10 + NEW_CARDS_PER_SESSION);
  // And a library with a schedule nobody has reached yet asks for nothing.
  assert.equal(scheduledToday(packs, [], TODAY), 0);
});

test("no screen measures the day by the size of a session", () => {
  // The two numbers are one character apart at the call site and read the same
  // in review, which is how this got in. So it is checked by shape rather than
  // by name: whatever a screen hands `dailyGoal` as the work outstanding has to
  // be a count of what was scheduled. A third screen drawing a ring is covered
  // without anybody remembering to come back here.
  const calls = sources()
    .filter(([path]) => path.startsWith("app/"))
    .flatMap(([path, body]) =>
      [...withoutComments(body).matchAll(/dailyGoal\(\s*[\w.]+\s*,\s*([^)]*\)?[^)]*)\)/g)]
        .map((m) => [path, m[1].trim()] as const),
    );
  assert.ok(calls.length >= 2, "the screens stopped drawing a daily goal at all");
  for (const [path, left] of calls) {
    assert.match(left, /scheduled/i, `${path} scores the day against ${left}`);
    assert.doesNotMatch(left, /buildReviewQueue|totalDue|dueCount/, `${path} scores the day against a session`);
  }
});

test("the button still advertises the session it opens", () => {
  // The session number is not wrong, it was only wrong as a goal. It has to
  // stay on the button, because the button opening a deck of a different size
  // is the defect that put it there.
  assert.match(DASHBOARD, /const totalDue = buildReviewQueue\(studyPacks, cardProgress, today\)\.length;/);
  assert.match(DASHBOARD, /t\("dashboard\.dailyReview", \{ count: totalDue \}\)/);
  assert.match(HOME, /setDueCount\(buildReviewQueue\(/);
});

test("the day counts the packs the review will actually deal from", () => {
  // /review offers shared packs, and rating one of their cards increments the
  // same counter the ring's numerator comes from. Counted over the owned packs
  // alone, a student whose due cards are all in a pack somebody shared with
  // them would have nothing outstanding and would be told the day was done on
  // their first card. The badges on the pack list are the ones deliberately
  // owned-only, and they are a different number for a different list.
  // The two lists are still the ones counted over; what sits in front of them
  // is the "did we get all of it" question tests/unknown-queue-ring.test.ts is
  // about, and it does not change which packs the day is measured across.
  assert.match(DASHBOARD, /dailyGoal\(reviewedToday, [^)]*scheduledToday\(studyPacks, cardProgress, today\)/);
  assert.match(HOME, /setScheduledCount\(scheduledToday\(packsRes\.rows as QueuePack\[\], progressRes\.rows, localDateKey\(\)\)\)/);
});
