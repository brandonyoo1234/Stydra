/**
 * What a paused daily review says about the cards left behind it.
 *
 * Twenty cards due, five rated, Exit. The finish folded the five rows it had
 * written and the cards that were never dealt, and left the fifteen still in
 * the queue out by identity: "Paused. Next review: Sat (4 cards)", with a
 * Saturday calendar link, while fifteen cards sat due. The home said "15
 * cards ready for review" one tap later. Two screens, one schedule, two days.
 *
 * The cards behind a pause are waiting today, and the finish now says so with
 * the count the home will say. The fold and its two helpers are pure and
 * tested as functions; the mount is pinned from source, where a type check
 * cannot see it.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { finishNextReview, offersCalendar, waitingOnPause } from "../lib/finish-next-review";
import { reviewSlot } from "../lib/calendar-link";
import { nextReview, nextReviewAcross } from "../lib/next-review";
import { withoutComments } from "./strip-comments";

const src = (rel: string) => readFileSync(join(process.cwd(), rel), "utf8");

const TODAY = "2026-10-08";
const D2 = "2026-10-10";
const D3 = "2026-10-11";

const queueOf = (packId: number, n: number) => Array.from({ length: n }, (_, i) => ({ packId, cardIndex: i }));
const landedOn = (n: number, day: string) => Array.from({ length: n }, (_, i) => ({ card_index: i, next_review: day }));
const card = { question: "q", answer: "a" };

// ── The fold ────────────────────────────────────────────────────────────────

test("two of three rated and paused: the third card is waiting today, as the home reads it", () => {
  const dealt = queueOf(1, 3);
  // The rows the queue was built from: all three were due, two days ago.
  const stale = dealt.map((c) => ({ pack_id: c.packId, card_index: c.cardIndex, next_review: "2026-10-06" }));
  const said = finishNextReview(landedOn(2, D3), dealt, stale, TODAY, 1);
  assert.deepEqual(said, { day: TODAY, count: 1 });
  // The home's fold over the table as the pause left it: two rows rewritten,
  // the third as it was.
  const packs = [{ id: 1, title: "a", flashcards: [card, card, card] }];
  const table = [
    { pack_id: 1, card_index: 0, next_review: D3 }, { pack_id: 1, card_index: 1, next_review: D3 },
    stale[2],
  ];
  assert.deepEqual(nextReviewAcross(packs, table, TODAY), said);
});

test("five of twenty rated beside four cards due on Saturday: fifteen today, not four on Saturday", () => {
  const dealt = queueOf(1, 20);
  const stale = dealt.map((c) => ({ pack_id: 1, card_index: c.cardIndex, next_review: "2026-10-07" }));
  const saturday = [20, 21, 22, 23].map((card_index) => ({ pack_id: 1, card_index, next_review: D2 }));
  const elsewhere = [...stale, ...saturday];
  assert.deepEqual(finishNextReview(landedOn(5, D3), dealt, elsewhere, TODAY, 15), { day: TODAY, count: 15 });
  // What the pause used to print, and still prints for a pass with nothing waiting.
  assert.deepEqual(finishNextReview(landedOn(5, D3), dealt, elsewhere, TODAY), { day: D2, count: 4 });
  const packs = [{ id: 1, title: "a", flashcards: Array.from({ length: 24 }, () => card) }];
  const table = [
    ...landedOn(5, D3).map((r) => ({ pack_id: 1, ...r })),
    ...stale.slice(5),
    ...saturday,
  ];
  assert.deepEqual(nextReviewAcross(packs, table, TODAY), { day: TODAY, count: 15 });
});

test("nothing waiting is the answer it was, with or without the argument", () => {
  const dealt = queueOf(1, 3);
  const stale = dealt.map((c) => ({ pack_id: c.packId, card_index: c.cardIndex, next_review: "2026-10-06" }));
  assert.deepEqual(finishNextReview(landedOn(2, D3), dealt, stale, TODAY, 0), { day: D3, count: 2 });
  assert.deepEqual(finishNextReview(landedOn(2, D3), dealt, stale, TODAY), { day: D3, count: 2 });
  assert.deepEqual(finishNextReview(landedOn(3, D3), dealt, stale, TODAY, 0), { day: D3, count: 3 });
});

test("waiting cards join cards already due today that were not dealt, and are never one of them", () => {
  const elsewhere = [{ pack_id: 2, card_index: 0, next_review: TODAY }, { pack_id: 2, card_index: 1, next_review: "2026-10-01" }];
  assert.deepEqual(finishNextReview(landedOn(1, D3), queueOf(1, 4), elsewhere, TODAY, 3), { day: TODAY, count: 5 });
  // A card this session rated back into today is counted beside them too.
  assert.deepEqual(finishNextReview(landedOn(1, TODAY), queueOf(1, 4), elsewhere, TODAY, 3), { day: TODAY, count: 6 });
});

test("waiting does not speak where the finish says nothing or says only its own rows", () => {
  // No rating kept: the warning above it stands alone.
  assert.equal(finishNextReview([], queueOf(1, 3), [], TODAY, 3), null);
  // No schedule to fold over (/weak-spots, or a read that did not all arrive)
  // and nothing waiting. With a card waiting this line said the same, which
  // was the pause naming a later day over cards due now: the card speaks from
  // the day it was dealt with (tests/finish-next-review-failed-load.test.ts).
  assert.deepEqual(finishNextReview(landedOn(2, D3), queueOf(1, 3), undefined, TODAY, 0), nextReview(landedOn(2, D3), TODAY));
});

// ── The count ───────────────────────────────────────────────────────────────

test("what is waiting is every due card from the one on screen to the end", () => {
  const due = (n: number) => Array.from({ length: n }, () => ({ isNew: false }));
  assert.equal(waitingOnPause(due(20), 5), 15);
  assert.equal(waitingOnPause(due(3), 2), 1);
  assert.equal(waitingOnPause(due(3), 0), 3);
  assert.equal(waitingOnPause(due(3), 3), 0);
  assert.equal(waitingOnPause(due(3), 9), 0);
  assert.equal(waitingOnPause(due(3), -1), 3);
  assert.equal(waitingOnPause([], 0), 0);
});

test("a new card has no row, so it is not counted here and not on the home either", () => {
  const cards = [{ isNew: false }, { isNew: false }, { isNew: true }, { isNew: false }, { isNew: true }];
  assert.equal(waitingOnPause(cards, 1), 2);
  assert.equal(waitingOnPause(cards, 4), 0);
});

// ── The calendar ────────────────────────────────────────────────────────────

const at = (hour: number, minute = 0) => new Date(2026, 9, 8, hour, minute);

test("a day that is not today is always offered to the calendar", () => {
  for (const hour of [0, 9, 20, 21, 23]) assert.equal(offersCalendar(D2, at(hour)), true, `${hour}:00`);
});

test("today is offered while an event can still start today, and not once it would be tomorrow's", () => {
  assert.equal(offersCalendar(TODAY, at(9)), true);
  assert.equal(offersCalendar(TODAY, at(14, 30)), true);
  assert.equal(offersCalendar(TODAY, at(23, 30)), false);
  // The rule is `reviewSlot`'s and nothing of this file's: asked every hour.
  let offered = 0;
  for (let hour = 0; hour < 24; hour++) {
    const now = at(hour, 15);
    assert.equal(offersCalendar(TODAY, now), reviewSlot(TODAY, now).day === TODAY, `${hour}:15`);
    if (offersCalendar(TODAY, now)) offered++;
  }
  assert.ok(offered > 0 && offered < 24, "both answers happen in a day");
});

// ── The mount ───────────────────────────────────────────────────────────────

const REVIEW = withoutComments(src("components/ReviewSession.tsx"));

test("the session counts what is waiting only on a pause, and hands it to the fold", () => {
  assert.match(REVIEW, /const pausedEarly = paused && !ended && !session\.lap;/);
  assert.match(REVIEW, /const waiting = pausedEarly \? waitingOnPause\(cards, current\) : 0;/);
  assert.match(REVIEW, /const upcoming = finishNextReview\(landed, cards, scheduledElsewhere, localDateKey\(\), waiting\);/);
  assert.equal(REVIEW.split("finishNextReview(").length, 2, "one fold");
  // Declared before it is read.
  assert.ok(REVIEW.indexOf("const pausedEarly =") < REVIEW.indexOf("const waiting ="));
  assert.ok(REVIEW.indexOf("const waiting =") < REVIEW.indexOf("const upcoming ="));
});

test("the calendar link is drawn only for a day the event would be on", () => {
  assert.match(REVIEW, /const calendar = upcoming && offersCalendar\(upcoming\.day\)\s*\? reviewCalendarLink\(/);
});
