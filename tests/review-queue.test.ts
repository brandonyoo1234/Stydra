import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildReviewQueue,
  dueCards,
  dueCardsByPack,
  oneRowPerCard,
  NEW_CARDS_PER_SESSION,
  type QueuePack,
  type QueueProgress,
} from "../lib/review-queue";
import { gradeCard } from "../lib/spaced-repetition";
import { src } from "./source-scan";

const DASHBOARD = src("app/dashboard/page.tsx");
const PACK = src("app/pack/[id]/page.tsx");
const WEAK = src("app/weak-spots/page.tsx");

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

// ── one row per card ────────────────────────────────────────────────────────

test("two rows for the same card are one card", () => {
  // `card_progress` has no unique index on (user, pack, card) until
  // db/one-row-per-key.sql is applied, so two tabs rating the same card at the
  // same instant can leave two rows. Every reader that walked rows rather than
  // cards turned that into a second copy of one card.
  const rows = [row(1, 0, TODAY), row(1, 0, TODAY, 4), row(1, 1, TODAY)];
  assert.deepEqual(oneRowPerCard(rows), [rows[0], rows[2]], "the first copy wins");
});

test("the same index in two different packs is two different cards", () => {
  const rows = [row(1, 0, TODAY), row(2, 0, TODAY)];
  assert.deepEqual(oneRowPerCard(rows), rows);
});

test("nothing to de-duplicate is left alone, in order", () => {
  const rows = [row(1, 2, TODAY), row(1, 0, TODAY), row(1, 1, TODAY)];
  assert.deepEqual(rows.map((r) => r.card_index), [2, 0, 1], "and the fixture is not already sorted");
  assert.deepEqual(oneRowPerCard(rows), rows);
  assert.deepEqual(oneRowPerCard([]), []);
});

// ── what "due today" means ──────────────────────────────────────────────────

test("the badge counts the cards the session will actually offer", () => {
  // Four rows, three of which the daily review has always thrown away: a
  // second copy of card 0, a row pointing past the end of the deck, and a row
  // for a card that has since gone blank. The dashboard used to count all
  // four and put "5 due" on a pack with two cards to review.
  const deck: QueuePack = {
    id: 1,
    title: "Deck",
    flashcards: [{ question: "q0", answer: "a0" }, { question: "only a question" }, { question: "q2", answer: "a2" }],
  };
  const progress = [
    row(1, 0, TODAY),
    row(1, 0, "2026-06-01"),
    row(1, 1, TODAY),
    row(1, 9, TODAY),
    row(1, 2, TODAY),
  ];

  assert.equal(progress.length, 5, "the number the badge used to show");
  assert.equal(oneRowPerCard(progress).length, 4, "one of the five is a second copy");

  const due = dueCardsByPack([deck], progress, TODAY).get(1) ?? [];
  assert.deepEqual(due.map((c) => c.cardIndex), [0, 2]);
  assert.equal(due.length, buildReviewQueue([deck], progress, TODAY, fixed).filter((c) => !c.isNew).length);
});

test("a card is due if any of its rows says so", () => {
  // De-duplicating before the date is checked would drop the copy that
  // answered yes and hide the card from its own review.
  const progress = [row(1, 0, "2026-12-01"), row(1, 0, TODAY)];

  assert.deepEqual((dueCardsByPack([pack(1, 2)], progress, TODAY).get(1) ?? []).map((c) => c.cardIndex), [0]);
});

test("a card not due yet is not on the badge", () => {
  assert.deepEqual([...dueCardsByPack([pack(1, 2)], [row(1, 0, "2026-08-01")], TODAY).keys()], []);
  assert.deepEqual([...dueCardsByPack([pack(1, 2)], [], TODAY).keys()], []);
});

test("each pack gets its own count, in card order", () => {
  const byPack = dueCardsByPack(
    [pack(1, 4), pack(2, 4)],
    [row(2, 3, TODAY), row(1, 2, TODAY), row(1, 0, TODAY), row(2, 1, TODAY)],
    TODAY
  );

  assert.deepEqual((byPack.get(1) ?? []).map((c) => c.cardIndex), [0, 2]);
  assert.deepEqual((byPack.get(2) ?? []).map((c) => c.cardIndex), [1, 3]);
  assert.equal(byPack.get(1)?.[0].packTitle, "Pack 1");
});

test("a due card carries what the scheduler needs to grade it", () => {
  const [card] = dueCardsByPack([pack(1, 1)], [row(1, 0, TODAY, 3)], TODAY).get(1) ?? [];

  assert.equal(card.isNew, false, "it has a row, so the rating updates rather than inserts");
  assert.equal(card.reviewCount, 3);
  assert.equal(card.question, "q1.0");
  assert.equal(card.answer, "a1.0");
});

test("the pack screen asks the same question without a pack_id to ask it with", () => {
  // It reads card_progress already filtered to its own pack, so its rows have
  // no pack_id column at all.
  const scoped = [
    { card_index: 0, next_review: TODAY, review_count: 2 },
    { card_index: 0, next_review: TODAY, review_count: 9 },
    { card_index: 1, next_review: "2026-08-01", review_count: 0 },
  ];

  assert.deepEqual(dueCards(pack(1, 2), scoped, TODAY).map((c) => c.cardIndex), [0]);
  assert.deepEqual(dueCards(pack(1, 2), [], TODAY), []);
});

test("a duplicated row does not ask the student the same card twice", () => {
  // The symptom: rate the card, and it is immediately the next card.
  const queue = buildReviewQueue([pack(1, 3)], [row(1, 0, TODAY), row(1, 0, TODAY)], TODAY, fixed);

  assert.equal(queue.filter((c) => !c.isNew).length, 1);
  assert.equal(new Set(queue.map((c) => `${c.packId}:${c.cardIndex}`)).size, queue.length);
});

test("everything due is offered, not just the first pack's", () => {
  // The queue flattens a map now, and a map is the one shape where "take the
  // cards" and "take the first pack's cards" look alike.
  const queue = buildReviewQueue(
    [pack(1, 2), pack(2, 2)],
    [row(1, 0, TODAY), row(2, 0, TODAY)],
    TODAY,
    { ...fixed, newLimit: 0 }
  );

  assert.deepEqual(queue.map((c) => c.packId).sort(), [1, 2]);
});

// ── the screens go through it ───────────────────────────────────────────────

test("the dashboard badge is the shared answer, not its own", () => {
  assert.match(DASHBOARD, /const dueByPack = dueCardsByPack\(packs, cardProgress, today\);/);
  assert.match(DASHBOARD, /dueByPack\.get\(packId\)\?\.length \?\? 0/);
  assert.doesNotMatch(DASHBOARD, /isDue/, "counting rows by hand is what put a wrong number on the badge");
});

test("the pack screen's due button is the shared answer too", () => {
  assert.match(PACK, /dueCards\(\{ id: packId \?\? 0, title, flashcards \}, cardProgress, today\)/);
  assert.doesNotMatch(PACK, /isDue/, "`.find` over the rows reads the first one, not the due one");
});

test("the weak-spot list is one card per card", () => {
  assert.match(WEAK, /for \(const p of oneRowPerCard\(progress\)\)/);
});

test("the migration that stops the duplicate being made covers this table", () => {
  // The de-duplication above is what keeps a duplicate off the screen; this is
  // what stops it existing. lib/card-progress.ts points here for it.
  const sql = src("db/one-row-per-key.sql");
  assert.match(sql, /create unique index if not exists card_progress_user_pack_card_key\s*\n\s*on card_progress \(user_id, pack_id, card_index\);/);
  assert.match(sql, /partition by user_id, pack_id, card_index/, "and de-duplicates what is already there");
});
