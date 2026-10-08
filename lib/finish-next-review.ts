import { dayKey } from "./dates";
import { nextReview, type ScheduledReview } from "./next-review";
import { studyableCards, type QueuePack } from "./review-queue";

/**
 * The day the daily review's finish names, over every card and not only the
 * ones this session rated.
 *
 * The finish folded the rows the session had just written and nothing else.
 * A card that was not dealt today, because it is not due yet, was invisible to
 * it: twenty cards rated into Sunday beside four already waiting for Saturday
 * read "Next review: Sun (8 cards)", went into the student's calendar as
 * Sunday, and the home said "Sat · 4 cards" one tap later. Two screens, one
 * schedule, two days, on the screen whose whole job is the return visit.
 *
 * /review already reads every `card_progress` row to deal the queue, so the
 * rest of the schedule is in hand and costs no request.
 */
export type ScheduledElsewhere = { pack_id: number; card_index: number; next_review?: string | null };

type CardId = { packId: number; cardIndex: number };

const idOf = (packId: number, cardIndex: number) => `${packId}:${cardIndex}`;

/**
 * A stand-in row is not a schedule. `withRatedHere` in lib/review-queue.ts
 * writes year 9999 for a card whose rating has not been read back yet: it
 * says "rated", and nothing about when. Naming that day would be a promise
 * for the year 9999, and counting the card on a nearer day would be a guess.
 * The page leaves them out of what it hands over; the fold needs no rule of
 * its own, because it is only reached with a real day already landed and the
 * year 9999 is never sooner than one.
 */
const isStandIn = (day: string) => day >= "9999";

/**
 * The rows /review hands the session: every scheduled card the session was
 * not dealt.
 *
 * The same three rules `nextReviewAcross` in lib/next-review.ts keeps for the
 * home, through the same `studyableCards`: a row of a pack that is gone, one
 * past the end of a deck edited shorter and one for a card edited to nothing
 * are rows nobody will ever be dealt, and an overdue one of those would fold
 * into today under a finish that has just dealt everything due.
 *
 * `rows` is the snapshot the queue was built from, queued offline ratings
 * included, so the finish and the deal cannot disagree about a card.
 *
 * What comes back holds days, not stored values: the column is read here,
 * once, through `dayKey`, which is the one way the app reads a stored day
 * (tests/day-key.test.ts).
 */
export function scheduledElsewhereOf(
  packs: readonly QueuePack[],
  rows: readonly ScheduledElsewhere[],
  dealt: readonly CardId[],
): ScheduledElsewhere[] {
  const studyable = new Map<number, Set<number>>();
  for (const pack of packs) {
    if (!studyable.has(pack.id)) studyable.set(pack.id, new Set(studyableCards(pack).map((c) => c.cardIndex)));
  }
  const inQueue = new Set(dealt.map((c) => idOf(c.packId, c.cardIndex)));
  return rows
    .filter((row) => studyable.get(row.pack_id)?.has(row.card_index) ?? false)
    .filter((row) => !inQueue.has(idOf(row.pack_id, row.card_index)))
    .map((row) => ({ pack_id: row.pack_id, card_index: row.card_index, day: dayKey(row.next_review) }))
    .filter(({ day }) => !isStandIn(day))
    .map(({ day, ...card }) => ({ ...card, next_review: day }));
}

/**
 * The soonest day across what this session wrote and what was already
 * scheduled, or null when the finish should say nothing.
 *
 * Four decisions:
 *
 * **No `elsewhere` is the old answer.** /weak-spots passes none, and so does
 * /review after a read that did not all arrive: a day folded over rows that
 * are partly missing is not a nearer day, it is a guess. Then this is
 * `nextReview(landed, today)` and nothing more.
 *
 * **Nothing landed is still nothing said.** `landed` holds only the ratings
 * the database kept. A session where every write failed is under a warning
 * that the ratings are gone, and a return day beneath it, even a true one
 * from other cards, reads as "saved after all".
 *
 * **A dealt card never speaks from its old row.** Its row in `elsewhere` is
 * from before the session, when it was due; left in, every finish would fold
 * it into today. `dealt` is the whole queue, not just the cards rated so far,
 * so a second look, a card whose write failed and a card still to come on a
 * paused session are all left out by identity. A card rated here counts once,
 * from the row this session wrote.
 *
 * **A card due today that was not dealt reads as today.** The deal takes
 * every due card, so this is the edge: a card that came due after the queue
 * was built. It is waiting now, the home folds it into today the same way
 * (`nextReviewAcross`), and a past day is never printed.
 *
 * `landed` is keyed by queue position (0 and up) and the rest by numbers
 * below zero, one per card, so the two can never be read as the same card.
 */
export function finishNextReview(
  landed: readonly { card_index: number; next_review: string }[],
  dealt: readonly CardId[],
  elsewhere: readonly ScheduledElsewhere[] | undefined,
  today: string,
): ScheduledReview | null {
  const own = nextReview(landed, today);
  if (elsewhere === undefined || own === null) return own;

  const inQueue = new Set(dealt.map((c) => idOf(c.packId, c.cardIndex)));
  const keys = new Map<string, number>();
  const others: { card_index: number; next_review?: string | null }[] = [];
  for (const row of elsewhere) {
    const id = idOf(row.pack_id, row.card_index);
    if (inQueue.has(id)) continue;
    let key = keys.get(id);
    if (key === undefined) {
      key = -(keys.size + 1);
      keys.set(id, key);
    }
    others.push({ card_index: key, next_review: dayKey(row.next_review) });
  }
  return nextReview([...landed, ...others], today);
}
