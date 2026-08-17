import type { SupabaseClient } from "@supabase/supabase-js";
import type { ReadFailure } from "@/lib/supabase-errors";
import { updateOrInsert } from "@/lib/upsert";
import type { Ease } from "@/lib/spaced-repetition";

/** Where a rating goes and what it says. */
export type CardRating = {
  userId: string;
  packId: number;
  cardIndex: number;
  ease: Ease;
  /** From `gradeCard` — consecutive successful recalls after this rating. */
  reviewCount: number;
  /** From `gradeCard` — a local YYYY-MM-DD key. */
  nextReview: string;
};

/**
 * Store a card rating, whether or not that card has been rated before.
 *
 * Both screens that rate cards — the pack's own study session and the daily
 * review — used to decide between INSERT and UPDATE from what the page had
 * loaded: a `card_progress` row in local state, or `isNew` on the queued card.
 * That decision is a guess about the database made from a snapshot, and it is
 * wrong in both directions the moment the same card is open twice, which is the
 * ordinary case here — the daily review draws from every pack, so a pack page
 * and the review can hold the same card at once.
 *
 * Guess "it exists" when it doesn't and the UPDATE matches nothing, which
 * PostgREST reports as success: the rating is dropped, no error is shown, and
 * the card comes back tomorrow as new. Every tomorrow, in fact — nothing ever
 * creates the row. That is precisely what "spaced repetition isn't working"
 * looks like from the student's side.
 *
 * Guess "it's new" when it isn't and the INSERT hits the unique violation, so
 * the student is told their progress wasn't saved for a card that was rated
 * perfectly well a moment ago in the other tab.
 *
 * `updateOrInsert` doesn't guess: it updates, and inserts only if that matched
 * nothing, and treats a lost insert race as the row existing rather than as a
 * failure. It costs one extra round trip the first time a card is rated. A
 * rating is one click at the end of thinking about a card, so that trip is free
 * where it matters and the guess never was.
 *
 * Not an upsert. That needs a unique index on (user_id, pack_id, card_index),
 * which this table has only where db/one-row-per-key.sql has been applied, and
 * without one `upsert` inserts a duplicate instead of merging.
 *
 * Where it hasn't, two writers that both find nothing can both insert, and
 * a duplicate row here is one card counted twice on the dashboard's badge and
 * asked twice in the session that badge opens. `oneRowPerCard` in
 * lib/review-queue.ts is what keeps that off the screen there.
 */
export function saveCardRating(
  client: SupabaseClient,
  { userId, packId, cardIndex, ease, reviewCount, nextReview }: CardRating
): Promise<{ error: ReadFailure | null; created: boolean }> {
  return updateOrInsert(
    client,
    "card_progress",
    { user_id: userId, pack_id: packId, card_index: cardIndex },
    { ease, review_count: reviewCount, next_review: nextReview }
  );
}
