import { dayKey } from "./dates";
import { nextReviewAcross, type ScheduledReview } from "./next-review";
import { ratedCardsByPack, type QueuePack, type QueueProgress } from "./review-queue";

/**
 * What /review says, and offers, on a day with nothing due.
 *
 * The empty Daily Review printed one fixed sentence: "Come back tomorrow to
 * keep your streak going". With spaced intervals the next cards are usually
 * not tomorrow. Twelve cards rated into Sunday read "tomorrow" here on
 * Thursday while the home, one tap away and drawn from the same rows, said
 * "Next review: Sun, Oct 11 · 12 cards". The finish of a session and the home
 * were made to agree on that day; this is the third screen that names it.
 *
 * The page has already read every `card_progress` row to deal the queue, so
 * both answers here are folds over rows in hand and cost no request.
 */
export type ReviewEmpty = {
  /** The soonest day cards come back and how many, or null to name no day. */
  next: ScheduledReview | null;
  /** Whether /weak-spots would have a card to show. */
  weakSpots: boolean;
  /**
   * Whether the account holds no pack at all, its own or one it joined.
   *
   * "You're all caught up" over an account that has never made a pack is not
   * true: nothing was ever scheduled to catch up on. The screen draws the
   * first-pack panel on this instead. It is a claim about a completed read,
   * so the page never draws it over a read that failed or came back short;
   * its could-not-load screen stands in front of both empty states.
   */
  noPacks: boolean;
};

/**
 * A stand-in row is not a schedule. `withRatedHere` in lib/review-queue.ts
 * writes year 9999 for a card whose rating has not been read back yet; left
 * in, an account with nothing else scheduled would be told its cards come
 * back in the year 9999.
 */
const isStandIn = (row: { next_review?: string | null }) => dayKey(row.next_review) >= "9999";

/**
 * Four decisions:
 *
 * **The home's own function names the day.** `nextReviewAcross` and nothing
 * beside it, over the same packs and rows, so the two screens cannot hold
 * different days for one schedule. It keeps only cards a session would deal.
 *
 * **A day that is not in the future is not named.** The screen this feeds
 * says nothing is due. `nextReviewAcross` folds an overdue card into today,
 * and "your next cards come back today" under "all caught up" is the screen
 * disagreeing with itself; the card is one the deal held back (a rating still
 * in the outbox) or one that came due since. The sentence with no day in it
 * is the honest one then.
 *
 * **A weak spot is what /weak-spots lists.** `ratedCardsByPack(…, "hard")`,
 * the function that page and the dashboard's button both count with, so the
 * link is never drawn over a page that then says there are none.
 *
 * **No pack is a different screen from nothing due.** `packs` is the list the
 * queue was dealt from, joined packs included, so a student whose only pack is
 * one a friend shared is caught up and not new. A pack with no cards in it is
 * still a pack: its owner has been through /upload and is not told to start.
 *
 * `rows` are the rows the queue was dealt from, queued offline ratings
 * included, with `ease` already narrowed by `toEase`.
 */
export function reviewEmptyOf(
  packs: readonly QueuePack[],
  rows: readonly QueueProgress[],
  today: string,
): ReviewEmpty {
  const scheduled = nextReviewAcross(packs, rows.filter((row) => !isStandIn(row)), today);
  let weakSpots = false;
  for (const cards of ratedCardsByPack(packs, rows, "hard").values()) {
    if (cards.length > 0) weakSpots = true;
  }
  return {
    next: scheduled !== null && scheduled.day > today ? scheduled : null,
    weakSpots,
    noPacks: packs.length === 0,
  };
}
