import { ratedCardsByPack, type QueuePack, type QueueProgress } from "./review-queue";
import { EASES } from "./spaced-repetition";

/**
 * Which student an empty weak-spots list is being shown to.
 *
 * The page had one sentence for every empty list: "Every card you rate Forgot
 * while studying lands here automatically ... Nothing's tripping you up yet".
 * That is the right thing to tell an account that has never rated a card. It
 * was also what a student read on coming back after drilling the list down to
 * nothing: the feature explained from the start, to the one person who had
 * just used all of it.
 *
 * - `failed`: a read failed or stopped partway. The rows are whatever arrived,
 *   so nothing is concluded from them and the page draws its could-not-load
 *   screen, whatever they hold.
 * - `cleared`: the account has rated a card (`hasRatedCard`) and none is on
 *   the list.
 * - `new`: it has not.
 *
 * `card_progress` keeps the last rating of a card and no history, so a row
 * cannot say the card was ever rated Forgot. "cleared" therefore means "has
 * rated cards, and none is on the list", and the sentence drawn for it
 * (`weakSpots.clearedSub`) is worded to be true of a student who only ever
 * pressed Got it.
 */
export type WeakSpotsEmpty = "new" | "cleared" | "failed";

export function weakSpotsEmpty(load: { failed: boolean; rated: boolean }): WeakSpotsEmpty {
  if (load.failed) return "failed";
  return load.rated ? "cleared" : "new";
}

/**
 * Whether any rating belongs to a card a pack still holds with both sides to
 * ask with.
 *
 * Counted by the function the list itself is built from, so a rating left
 * behind by a deleted pack, by a card past the end of a shortened deck or by a
 * card with one side emptied does not make a new account read as a returning
 * one. `progress` is the rows as the outbox will leave them
 * (`withQueuedRatings`), so a rating given offline counts before it is sent.
 */
export function hasRatedCard(packs: readonly QueuePack[], progress: readonly QueueProgress[]): boolean {
  return EASES.some((ease) => ratedCardsByPack(packs, progress, ease).size > 0);
}
