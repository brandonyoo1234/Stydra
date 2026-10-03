/**
 * Whether /upload's Pro offer may say "Pro would have made 25 cards from these
 * notes" about the pack just saved.
 *
 * The sentence is a statement about this deck: the generator was told to stop
 * at the free ceiling, so the same notes on Pro would have come out at Pro's.
 * That is true of exactly one shape of pack, and the offer used to say it under
 * every free pack after the first:
 *
 *  - thin notes that made six cards were never cut — the model ran out of
 *    material before it reached the ceiling, and Pro would have made the same
 *    six;
 *  - a topic pack has no notes at all, so "from these notes" is about nothing.
 *
 * A purchase claim that is false next to a buy link is a refund, so the rule is
 * the pack page's (`ProOffer`'s `capped`, app/pack/[id]/page.tsx): the deck
 * holds exactly the free number of cards a student can study, and it was built
 * from their notes. Anything else keeps the buy link under a sentence that is
 * true of every free account.
 */
import { PLAN_CARDS } from "./plan";

export function claimsCutCards({ studyable, fromTopic }: {
  /** Cards in the saved deck a student can study (`isStudyable`). */
  studyable: number;
  /** Whether the pack was built from a topic rather than from notes. */
  fromTopic: boolean;
}): boolean {
  return !fromTopic && studyable === PLAN_CARDS.free;
}
