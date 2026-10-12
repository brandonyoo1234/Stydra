/**
 * What a shared link shows, counts and copies of the deck behind it: the
 * owner's cards less the ones the owner removed.
 *
 * A removed card is a slot emptied in place, not a shorter list (`isRemoved`,
 * lib/pack-edit.ts), so that `card_progress`, which addresses a card by its
 * index, keeps every rating on the card it was given to. The deck is therefore
 * read back with every slot where it was, and nothing here changes that read.
 * These are the three things done with the deck after it: the owner's page
 * does not draw or count an emptied slot, and the page a classmate opens from
 * a link drew it as an empty box, counted it in the number under the title and
 * in the link's preview, and put it in the copy Save makes.
 *
 * A card with one side cleared is not a removed card. It is drawn and counted
 * here as it is on the owner's page.
 *
 * No imports beyond the two pure modules, so the share page's first chunk can
 * take this file as it is.
 */
import { cardsLeft, isRemoved } from "@/lib/pack-edit";
import { coerceStoredCards, type Flashcard } from "@/lib/pack-shape";

/**
 * How many cards a stored `flashcards` column holds for somebody reading it
 * through a link: its slots less the removed ones.
 *
 * The number in the link's title and preview image and under an invitation's
 * name. Takes the raw column, because both callers hold exactly that.
 */
export function sharedCardCount(stored: unknown): number {
  return cardsLeft(coerceStoredCards(stored));
}

/**
 * The cards to draw, each with the index it is stored at.
 *
 * The index is the stored one and not the position on the screen: it is the
 * card's identity for as long as the deck is on the page, and a removed slot
 * in front of a card must not change it.
 */
export function drawnCards(cards: readonly Flashcard[]): { card: Flashcard; index: number }[] {
  const out: { card: Flashcard; index: number }[] = [];
  cards.forEach((card, index) => {
    if (!isRemoved(card)) out.push({ card, index });
  });
  return out;
}

/**
 * The cards Save writes into the reader's own new pack.
 *
 * The one place the gap is closed. A fresh copy has no `card_progress` rows,
 * so no rating can be moved by it, and an emptied slot in a stranger's library
 * is a card that was never theirs to remove.
 */
export function copiedCards(cards: readonly Flashcard[]): Flashcard[] {
  return cards.filter((card) => !isRemoved(card));
}
