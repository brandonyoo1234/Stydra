/**
 * What a paused session says when the page had no schedule to hand it.
 *
 * /review passes no `scheduledElsewhere` after a read that did not all
 * arrive, and /weak-spots never passes one. The fold returned before it
 * reached the cards behind a pause in both: twenty cards due on a flaky
 * connection, five rated, Exit, and the pause read "Next review: Sat
 * (5 cards)" with a Saturday calendar link over fifteen cards due now.
 *
 * The cards behind a pause are the queue, which is in hand whatever the read
 * did, and each one carries the day its row held when it was dealt. They are
 * folded from that day and not as `today` outright: /weak-spots deals cards
 * that are usually due tomorrow, and it reaches this same branch.
 *
 * The queues below are built by the functions the two pages build theirs
 * with, so what a dealt card carries is not this file's assumption.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { finishNextReview, waitingOnPause } from "../lib/finish-next-review";
import { nextReview, nextReviewAcross } from "../lib/next-review";
import { dueCardsByPack, flattenCards, ratedCardsByPack, type QueueProgress } from "../lib/review-queue";

const TODAY = "2026-10-08";
const TOMORROW = "2026-10-09";
const SAT = "2026-10-10";

const packOf = (id: number, n: number) => ({
  id,
  title: `Pack ${id}`,
  flashcards: Array.from({ length: n }, (_, i) => ({ question: `q${i}`, answer: `a${i}` })),
});
const rowsOf = (packId: number, n: number, day: string, ease: "hard" | "easy" = "easy"): QueueProgress[] =>
  Array.from({ length: n }, (_, i) => ({ pack_id: packId, card_index: i, review_count: 1, next_review: day, ease }));
const landedOn = (n: number, day: string) => Array.from({ length: n }, (_, i) => ({ card_index: i, next_review: day }));

test("5 of 20 rated on /review after a failed read, paused: the 15 behind it are due today", () => {
  const pack = packOf(1, 20);
  // Overdue by a day and by a week: both are waiting now.
  const rows = [...rowsOf(1, 10, "2026-10-07"), ...rowsOf(1, 20, "2026-10-01").slice(10)];
  const queue = flattenCards(dueCardsByPack([pack], rows, TODAY));
  assert.equal(queue.length, 20);
  const waiting = waitingOnPause(queue, 5);
  assert.equal(waiting, 15);

  const said = finishNextReview(landedOn(5, SAT), queue, undefined, TODAY, waiting);
  assert.deepEqual(said, { day: TODAY, count: 15 });

  // The home, one tap later, over the rows as the five ratings left them.
  const after = rows.map((row, i) => (i < 5 ? { ...row, next_review: SAT } : row));
  assert.deepEqual(nextReviewAcross([pack], after, TODAY), said);
});

test("the call the brief names: one rating landed on Saturday, 15 waiting, no schedule", () => {
  const dealt = Array.from({ length: 16 }, (_, i) => ({ packId: 1, cardIndex: i }));
  const landed = [{ card_index: 0, next_review: SAT }];
  assert.deepEqual(finishNextReview(landed, dealt, undefined, TODAY, 15), { day: TODAY, count: 15 });
  // A card this session rated back into today is counted beside them.
  assert.deepEqual(finishNextReview([{ card_index: 0, next_review: TODAY }], dealt, undefined, TODAY, 15), { day: TODAY, count: 16 });
});

test("nothing waiting and no schedule is the session's own rows, as it was", () => {
  const queue = flattenCards(dueCardsByPack([packOf(1, 20)], rowsOf(1, 20, "2026-10-07"), TODAY));
  for (const landed of [landedOn(20, SAT), landedOn(5, SAT), landedOn(1, "2026-10-01")]) {
    assert.deepEqual(finishNextReview(landed, queue, undefined, TODAY), nextReview(landed, TODAY));
    assert.deepEqual(finishNextReview(landed, queue, undefined, TODAY, 0), nextReview(landed, TODAY));
  }
});

test("no rating kept is still nothing said, whatever is waiting", () => {
  const queue = flattenCards(dueCardsByPack([packOf(1, 20)], rowsOf(1, 20, "2026-10-07"), TODAY));
  assert.equal(finishNextReview([], queue, undefined, TODAY, 20), null);
});

test("/weak-spots paused at 3 of 10: the 7 behind it are due tomorrow and are not called today", () => {
  const pack = packOf(1, 10);
  const rows = rowsOf(1, 10, TOMORROW, "hard");
  const queue = flattenCards(ratedCardsByPack([pack], rows, "hard"));
  assert.equal(queue.length, 10);
  const waiting = waitingOnPause(queue, 3);

  const said = finishNextReview(landedOn(3, SAT), queue, undefined, TODAY, waiting);
  assert.deepEqual(said, { day: TOMORROW, count: 7 });

  const after = rows.map((row, i) => (i < 3 ? { ...row, next_review: SAT } : row));
  assert.deepEqual(nextReviewAcross([pack], after, TODAY), said);
});

test("/weak-spots with a mixed queue: an overdue card behind the pause is today's, the rest keep their day", () => {
  const pack = packOf(1, 6);
  const days = [TOMORROW, TOMORROW, TOMORROW, "2026-10-05", TOMORROW, "2026-10-20"];
  const rows: QueueProgress[] = days.map((day, i) => ({ pack_id: 1, card_index: i, review_count: 1, next_review: day, ease: "hard" }));
  const queue = flattenCards(ratedCardsByPack([pack], rows, "hard"));
  // Two rated; behind the pause: tomorrow, overdue, tomorrow, the 20th.
  assert.deepEqual(finishNextReview(landedOn(2, SAT), queue, undefined, TODAY, waitingOnPause(queue, 2)), { day: TODAY, count: 1 });
  // Four rated; behind the pause: tomorrow and the 20th.
  assert.deepEqual(finishNextReview(landedOn(4, SAT), queue, undefined, TODAY, waitingOnPause(queue, 4)), { day: TOMORROW, count: 1 });
  // Five rated onto tomorrow; the 20th behind the pause is not the nearer day.
  assert.deepEqual(finishNextReview(landedOn(5, TOMORROW), queue, undefined, TODAY, waitingOnPause(queue, 5)), { day: TOMORROW, count: 5 });
});

test("only the cards from the pause on are folded, and only the ones with a row", () => {
  const due = flattenCards(dueCardsByPack([packOf(1, 4)], rowsOf(1, 4, "2026-10-07"), TODAY));
  const fresh = [4, 5, 6].map((cardIndex) => ({ ...due[0], cardIndex, isNew: true, nextReview: null }));
  // Rated cards first, then two due cards, a new one between them and two after.
  const queue = [due[0], due[1], due[2], fresh[0], due[3], fresh[1], fresh[2]];
  const waiting = waitingOnPause(queue, 2);
  assert.equal(waiting, 2);
  // The two rated cards' old rows (due yesterday) are not read as waiting.
  assert.deepEqual(finishNextReview(landedOn(2, SAT), queue, undefined, TODAY, waiting), { day: TODAY, count: 2 });
  // The same queue with rows due tomorrow: the two folded are the two cards
  // with a row, not the two new ones at the end of the queue, which carry no
  // day and would read as today.
  const later = queue.map((c) => (c.isNew ? c : { ...c, nextReview: TOMORROW }));
  assert.deepEqual(finishNextReview(landedOn(2, SAT), later, undefined, TODAY, waiting), { day: TOMORROW, count: 2 });
  // Paused on a tail of new cards alone: nothing is waiting, the old answer.
  assert.deepEqual(finishNextReview(landedOn(5, SAT), queue, undefined, TODAY, waitingOnPause(queue, 5)), { day: SAT, count: 5 });
});

test("a card behind the pause that carries no day is read as today, and a stand-in day as nothing", () => {
  const card = (cardIndex: number, nextReview?: string | null) => ({ packId: 1, cardIndex, isNew: false, nextReview });
  const landed = landedOn(1, SAT);
  assert.deepEqual(finishNextReview(landed, [card(0), card(1, null), card(2, "not a date")], undefined, TODAY, 2), { day: TODAY, count: 2 });
  // Year 9999 says "rated", and nothing about when (lib/review-queue.ts).
  assert.deepEqual(finishNextReview(landed, [card(0), card(1, "9999-12-31"), card(2, "9999-12-31")], undefined, TODAY, 2), { day: SAT, count: 1 });
  assert.deepEqual(finishNextReview(landed, [card(0), card(1, "9999-12-31"), card(2, TOMORROW)], undefined, TODAY, 2), { day: TOMORROW, count: 1 });
});

test("with the schedule in hand the fold is the one it was", () => {
  const queue = flattenCards(dueCardsByPack([packOf(1, 20)], rowsOf(1, 20, "2026-10-07"), TODAY));
  const elsewhere = [{ pack_id: 2, card_index: 0, next_review: SAT }, { pack_id: 2, card_index: 1, next_review: "2026-10-01" }];
  assert.deepEqual(finishNextReview(landedOn(5, SAT), queue, elsewhere, TODAY, 15), { day: TODAY, count: 16 });
  assert.deepEqual(finishNextReview(landedOn(20, SAT), queue, elsewhere, TODAY, 0), { day: TODAY, count: 1 });
  assert.deepEqual(finishNextReview(landedOn(20, SAT), queue, [elsewhere[0]], TODAY, 0), { day: SAT, count: 21 });
});
