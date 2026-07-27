import { test } from "node:test";
import assert from "node:assert/strict";
import { buildReviewQueue, NEW_CARDS_PER_SESSION, type QueuePack, type QueueProgress } from "../lib/review-queue";
import { gradeCard } from "../lib/spaced-repetition";

const TODAY = "2026-07-01";

/** A pack of `n` cards, numbered so a card can be identified in the queue. */
function pack(id: number, n: number, title = `Pack ${id}`): QueuePack {
  return {
    id,
    title,
    flashcards: Array.from({ length: n }, (_, i) => ({
      question: `q${id}.${i}`,
      answer: `a${id}.${i}`,
    })),
  };
}

function row(packId: number, cardIndex: number, nextReview?: string, reviewCount = 1): QueueProgress {
  return { pack_id: packId, card_index: cardIndex, next_review: nextReview, review_count: reviewCount };
}

/** Pinned so a test asserts on the queue and not on Math.random. */
const fixed = { random: () => 0 };

test("a pack that has never been rated still gives the student cards to review", () => {
  // The bug this whole module exists for: the queue was built from
  // card_progress alone, so a freshly uploaded pack produced an empty session
  // and the home screen congratulated the student for being ahead.
  const queue = buildReviewQueue([pack(1, 5)], [], TODAY, fixed);

  assert.equal(queue.length, 5);
  assert.ok(queue.every((c) => c.isNew));
  assert.deepEqual(
    queue.map((c) => c.cardIndex).sort((a, b) => a - b),
    [0, 1, 2, 3, 4]
  );
});

test("a new card is marked so its rating gets inserted, not written into nothing", () => {
  // `update` against a card with no row matches zero rows and reports success,
  // so without this flag the rating disappears and the card is new again
  // tomorrow. It cannot be inferred from reviewCount, which is 0 both for a
  // card never seen and for one that was just failed.
  const queue = buildReviewQueue([pack(1, 2)], [row(1, 0, TODAY, 0)], TODAY, fixed);

  const seen = queue.find((c) => c.cardIndex === 0);
  const unseen = queue.find((c) => c.cardIndex === 1);
  assert.equal(seen?.reviewCount, 0);
  assert.equal(seen?.isNew, false);
  assert.equal(unseen?.reviewCount, 0);
  assert.equal(unseen?.isNew, true);
});

test("due cards come before new ones", () => {
  // What's already been learned and is about to be forgotten is worth more
  // than what hasn't been started.
  const queue = buildReviewQueue(
    [pack(1, 6)],
    [row(1, 0, TODAY), row(1, 1, "2026-06-20"), row(1, 2, "2026-07-09")],
    TODAY,
    fixed
  );

  const firstNew = queue.findIndex((c) => c.isNew);
  assert.equal(firstNew, 2, "two cards are due");
  assert.ok(queue.slice(firstNew).every((c) => c.isNew));
  assert.equal(queue.length, 5, "the card due in nine days is not offered");
});

test("a card already scheduled is never offered as new", () => {
  const progress = [row(1, 0, "2026-08-01"), row(1, 1, "2026-09-01")];
  const queue = buildReviewQueue([pack(1, 3)], progress, TODAY, fixed);

  assert.deepEqual(queue.map((c) => c.cardIndex), [2]);
  assert.equal(queue[0].isNew, true);
});

test("a 300-card upload does not open as a 300-card session", () => {
  const queue = buildReviewQueue([pack(1, 300)], [], TODAY, fixed);

  assert.equal(queue.length, NEW_CARDS_PER_SESSION);
  assert.equal(new Set(queue.map((c) => c.cardIndex)).size, NEW_CARDS_PER_SESSION);
});

test("the cap applies to new cards only — everything due is still offered", () => {
  const due = Array.from({ length: 40 }, (_, i) => row(1, i, "2026-06-30"));
  const queue = buildReviewQueue([pack(1, 100)], due, TODAY, { ...fixed, newLimit: 5 });

  assert.equal(queue.filter((c) => !c.isNew).length, 40);
  assert.equal(queue.filter((c) => c.isNew).length, 5);
});

test("new cards are taken in pack order, so a session stays on one subject", () => {
  // Callers sort `packs`; /review sorts newest first, which is the pack the
  // student most likely just uploaded.
  const queue = buildReviewQueue([pack(1, 3), pack(2, 3)], [], TODAY, { ...fixed, newLimit: 4 });

  assert.equal(queue.filter((c) => c.packId === 1).length, 3);
  assert.equal(queue.filter((c) => c.packId === 2).length, 1);
});

test("a card with a blank side is skipped without shifting the ones after it", () => {
  // coerceStoredCards keeps the slot so card_progress indexes stay aligned;
  // the queue just has nothing to ask.
  const broken: QueuePack = {
    id: 1,
    title: "Broken",
    flashcards: [{ question: "q", answer: "a" }, { question: "only a question" }, null, { question: "q3", answer: "a3" }],
  };
  const queue = buildReviewQueue([broken], [], TODAY, fixed);

  assert.deepEqual(queue.map((c) => c.cardIndex).sort((a, b) => a - b), [0, 3]);
  assert.equal(queue.find((c) => c.cardIndex === 3)?.question, "q3");
});

test("progress left behind by a card that no longer exists is ignored", () => {
  // Regenerating a pack can leave rows pointing past the end of the deck.
  const queue = buildReviewQueue([pack(1, 2)], [row(1, 7, TODAY), row(9, 0, TODAY)], TODAY, fixed);

  assert.equal(queue.length, 2);
  assert.ok(queue.every((c) => c.isNew));
});

test("a pack column that isn't a list of cards contributes nothing rather than crashing", () => {
  const queue = buildReviewQueue(
    [{ id: 1, title: "Bad", flashcards: "not a deck" }, pack(2, 2)],
    [],
    TODAY,
    fixed
  );

  assert.equal(queue.length, 2);
  assert.ok(queue.every((c) => c.packId === 2));
});

test("a new card graded easy comes back in three days, not seven", () => {
  // The queue hands the scheduler reviewCount 0, which is the rung the
  // scheduler reserves for a first sighting. Getting this wrong is what made
  // every card skip its first interval.
  const [card] = buildReviewQueue([pack(1, 1)], [], TODAY, fixed);
  const graded = gradeCard("easy", card.reviewCount, new Date(2026, 6, 1));

  assert.equal(graded.nextReview, "2026-07-04");
  assert.equal(graded.reviewCount, 1);
});

test("nothing to do is still nothing to do", () => {
  const progress = [row(1, 0, "2026-08-01"), row(1, 1, "2026-08-02")];
  assert.deepEqual(buildReviewQueue([pack(1, 2)], progress, TODAY, fixed), []);
  assert.deepEqual(buildReviewQueue([], [], TODAY, fixed), []);
});
