/**
 * A row that was not read is not a row that does not exist.
 *
 * The daily review pages through the account's `card_progress`. If a later
 * page fails, `fetchAllRows` returns the prefix it did read with
 * `complete: false`. The queue used that prefix as the whole history: every
 * card whose row was beyond the break became a "new" card with review count
 * zero. Rating one then graded it on the first rung and overwrote an interval
 * earned over weeks with a first-sighting interval.
 *
 * The rule is about knowledge, not about errors. Rows that arrived can still
 * prove that their cards are due and carry the count needed to grade them.
 * Only the negative inference — no row means never studied — needs a complete
 * read. The page has that fact and must hand it to the queue builder.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { buildReviewQueue, type QueuePack, type QueueProgress } from "../lib/review-queue";
import { gradeCard } from "../lib/spaced-repetition";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

const TODAY = "2026-08-17";
const fixed = { random: () => 0 };
const pack: QueuePack = {
  id: 4,
  title: "Biology",
  flashcards: Array.from({ length: 4 }, (_, i) => ({
    question: `question ${i}`,
    answer: `answer ${i}`,
  })),
};
const arrived: QueueProgress[] = [
  { pack_id: 4, card_index: 1, next_review: TODAY, review_count: 6 },
];

test("an incomplete history offers only cards whose rows actually arrived", () => {
  const queue = buildReviewQueue([pack], arrived, TODAY, {
    ...fixed,
    progressComplete: false,
  });

  assert.deepEqual(queue.map((card) => card.cardIndex), [1]);
  assert.equal(queue[0].isNew, false);
  assert.equal(queue[0].reviewCount, 6);
  assert.deepEqual(gradeCard("easy", queue[0].reviewCount, new Date(2026, 7, 17)), {
    reviewCount: 7,
    nextReview: "2026-09-16",
  });
});

test("absence becomes a new card only after the history is known complete", () => {
  const incomplete = buildReviewQueue([pack], arrived, TODAY, {
    ...fixed,
    progressComplete: false,
  });
  const complete = buildReviewQueue([pack], arrived, TODAY, {
    ...fixed,
    progressComplete: true,
  });

  assert.equal(incomplete.some((card) => card.isNew), false);
  assert.deepEqual(
    complete.filter((card) => card.isNew).map((card) => card.cardIndex).sort((a, b) => a - b),
    [0, 2, 3],
  );
});

test("the review screen gives the builder the progress read's own completeness", () => {
  const review = withoutComments(src("app/review/page.tsx"));
  const call = review.slice(
    review.indexOf("const progress = withRatedHere("),
    review.indexOf("setLoading(false)", review.indexOf("const progress = withRatedHere(")),
  );

  assert.ok(call.length > 100, "could not find the queue built from the progress read");
  // The rows the builder is given are the read's own, plus a stand-in for each
  // card this screen dealt a moment ago (`withRatedHere`); what says whether an
  // absent row means "new" is still the read's own completeness, for the queue
  // and for the count of cards it held back.
  assert.match(call, /const progress = withRatedHere\(\s*progressRes\.rows\.map\(\(row\) => \(\{ \.\.\.row, ease: toEase\(row\.ease\) \}\)\),\s*ratedHere\.current,\s*\);/);
  // ...and then the ratings still in the outbox laid over them (`known`,
  // tests/outbox-arrival.test.ts), which adds rows and never removes one, so
  // it cannot turn an unread card into a new one either.
  assert.match(call, /const known = withQueuedRatings\(progress, /);
  assert.match(call, /buildReviewQueue\(\s*packsRes\.rows,\s*known,[\s\S]{0,200}?progressComplete: progressRes\.complete/);
  assert.match(call, /unseenBeyond\(\s*packsRes\.rows,\s*known,[\s\S]{0,200}?progressComplete: progressRes\.complete/);
  assert.doesNotMatch(call, /progressComplete: loadFailed/,
    "newness is decided by the progress read, not by unrelated pack failures");
});
