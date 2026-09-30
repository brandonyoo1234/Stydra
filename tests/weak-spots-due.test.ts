/**
 * The weak-spots screen graded its cards as though none of them had a date.
 *
 * `gradeCard` holds an early success where it is (lib/spaced-repetition.ts,
 * the third rule): a card that is not due yet and gets recalled keeps its rung
 * and keeps the earlier of the two dates. The pack screen passes the card's
 * `next_review` for that; the review session never did, and the session is
 * what runs /weak-spots. Every card on that list was last rated Hard, so the
 * usual one was rated Hard earlier today and is due tomorrow — and an Easy on
 * it ten minutes later climbed a rung and went three days out, the re-read the
 * rule exists to stop counting as a spaced recall. The page did not even read
 * the column: its select was `pack_id, card_index, review_count, ease`.
 *
 * What this holds: the queue carries each row's `next_review`, the weak-spots
 * read asks for it, and the session grades through `gradeQueuedCard`, which
 * hands it to `gradeCard` as `currentDue`. The maths in `gradeCard` is not
 * touched — these are the same inputs it already answers for the pack screen.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { buildReviewQueue, flattenCards, gradeQueuedCard, ratedCardsByPack, type QueuedCard } from "../lib/review-queue";
import { gradeCard } from "../lib/spaced-repetition";
import { localDateKey } from "../lib/dates";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

// Noon, so a day's arithmetic never lands on a DST edge.
const NOW = new Date(2026, 9, 1, 12, 0, 0);
const day = (n: number) => localDateKey(new Date(2026, 9, 1 + n, 12));

const PACK = {
  id: 7,
  title: "Networks",
  flashcards: [
    { question: "What is ARP?", answer: "IP to MAC." },
    { question: "What is NAT?", answer: "Private to public addresses." },
    { question: "What is TTL?", answer: "A hop limit." },
  ],
};

function weakQueue(): QueuedCard[] {
  return flattenCards(ratedCardsByPack([PACK], [
    { pack_id: 7, card_index: 0, review_count: 2, ease: "hard", next_review: day(20) },
    { pack_id: 7, card_index: 1, review_count: 0, ease: "hard", next_review: day(1) },
  ], "hard"));
}

test("a weak card carries the date it is due on", () => {
  const [far, soon] = weakQueue();
  assert.equal(far.nextReview, day(20));
  assert.equal(soon.nextReview, day(1));
});

test("a due card carries its date and a new card carries none", () => {
  const queue = buildReviewQueue([PACK], [
    { pack_id: 7, card_index: 0, review_count: 1, next_review: day(-1) },
  ], day(0), { random: () => 0 });
  const due = queue.find((c) => c.cardIndex === 0)!;
  const fresh = queue.find((c) => c.cardIndex === 2)!;
  assert.equal(due.nextReview, day(-1));
  assert.equal(fresh.isNew, true);
  assert.equal(fresh.nextReview, null);
});

test("Easy on a card rated Hard this morning keeps it on tomorrow, not three days out", () => {
  const soon = weakQueue().find((c) => c.cardIndex === 1)!;
  const graded = gradeQueuedCard(soon, "easy", NOW, null);
  assert.deepEqual(graded, { reviewCount: 0, nextReview: day(1) });
  // What the session wrote before: a rung climbed on a ten-minute re-read.
  assert.deepEqual(gradeCard("easy", 0, NOW, null), { reviewCount: 1, nextReview: day(3) });
});

test("Easy on a weak card due in twenty days is never moved later than the hold rule allows", () => {
  const far = weakQueue().find((c) => c.cardIndex === 0)!;
  const graded = gradeQueuedCard(far, "easy", NOW, null);
  // The rung it is on (2 → 14 days), no climb, and not past the date it had.
  assert.deepEqual(graded, { reviewCount: 2, nextReview: day(14) });
  assert.ok(graded.nextReview <= far.nextReview!);
  // Exactly what the pack screen's call answers for the same card.
  assert.deepEqual(graded, gradeCard("easy", 2, NOW, null, day(20)));
});

test("Hard on a weak card is a lapse whenever it happens", () => {
  const far = weakQueue().find((c) => c.cardIndex === 0)!;
  assert.deepEqual(gradeQueuedCard(far, "hard", NOW, null), { reviewCount: 0, nextReview: day(1) });
});

test("the exam still only shortens", () => {
  const far = weakQueue().find((c) => c.cardIndex === 0)!;
  assert.deepEqual(gradeQueuedCard(far, "easy", NOW, day(6)), { reviewCount: 2, nextReview: day(3) });
});

test("a card due today or new climbs as it always did", () => {
  const due: QueuedCard = { ...weakQueue()[0], nextReview: day(0) };
  assert.deepEqual(gradeQueuedCard(due, "easy", NOW, null), gradeCard("easy", 2, NOW, null));
  const fresh: QueuedCard = { ...weakQueue()[0], reviewCount: 0, isNew: true, nextReview: null };
  assert.deepEqual(gradeQueuedCard(fresh, "easy", NOW, null), { reviewCount: 1, nextReview: day(3) });
});

test("the weak-spots read asks for next_review", () => {
  const code = withoutComments(src("app/weak-spots/page.tsx"));
  const select = /from\("card_progress"\)\s*\.select\("([^"]*)"\)/.exec(code);
  assert.ok(select, "the weak-spots page no longer reads card_progress");
  assert.ok(select[1].split(",").map((c) => c.trim()).includes("next_review"), `select is ${select[1]}`);
});

test("the review session grades through the helper that passes the date", () => {
  const code = withoutComments(src("components/ReviewSession.tsx"));
  assert.match(code, /gradeQueuedCard\(\s*card,/);
  assert.doesNotMatch(code, /\bgradeCard\(/, "a direct gradeCard call is a grade without the card's date");
});
