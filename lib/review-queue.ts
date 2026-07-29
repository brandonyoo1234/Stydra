import { dayKey } from "@/lib/dates";
import { coerceStoredCards } from "@/lib/pack-shape";

/**
 * How many never-seen cards one daily review will introduce.
 *
 * There has to be a cap. Without one, a student who uploads a 300-card pack
 * opens the daily review to a 300-card session, and the number on the button is
 * a reason not to press it. Twenty is roughly ten minutes at the pace the home
 * screen quotes, and it is the ceiling per session rather than per day — finish
 * the twenty, come back, and the next twenty are there.
 */
export const NEW_CARDS_PER_SESSION = 20;

/** A pack row as any screen reads it. `flashcards` is jsonb and unvalidated. */
export type QueuePack = { id: number; title: string; flashcards?: unknown };

/** A `card_progress` row. Only the columns the queue actually decides on. */
export type QueueProgress = {
  pack_id: number;
  card_index: number;
  review_count?: number | null;
  next_review?: string | null;
};

/**
 * A card offered in a review session.
 *
 * `isNew` is the card's *storage* state, not its difficulty: true means there
 * is no `card_progress` row for it yet, so the rating has to be inserted rather
 * than updated. It cannot be inferred from `reviewCount === 0` — since the
 * scheduler started resetting the count on a lapse, 0 also means "has a row,
 * just got it wrong". Reading it as new would insert a duplicate row; reading a
 * genuinely new card as old updates nothing and loses the rating.
 */
export type QueuedCard = {
  packId: number;
  packTitle: string;
  cardIndex: number;
  question: string;
  answer: string;
  reviewCount: number;
  isNew: boolean;
};

/**
 * Is a card due on `today`, a local YYYY-MM-DD key?
 *
 * Three screens ask this: the daily review builds its queue from it, the
 * dashboard puts it on every pack's badge, and the pack screen puts it on its
 * own "due for review" button. All three had their own copy of `next_review &&
 * next_review <= today`, which is two chances for the badge and the session it
 * opens to disagree — and, before dayKey, three copies of the same silent
 * failure if the column ever answers with a timestamp.
 *
 * No date is not due. A row with no readable `next_review` has never been
 * scheduled, and guessing it into today's session would put a card in front of
 * a student on the strength of a value we couldn't read.
 */
export function isDue(nextReview: string | null | undefined, today: string): boolean {
  const due = dayKey(nextReview);
  return due !== "" && due <= today;
}

/** Fisher-Yates, in place. `random` is injectable so a test can pin the order. */
function shuffle<T>(items: T[], random: () => number): T[] {
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [items[i], items[j]] = [items[j], items[i]];
  }
  return items;
}

/**
 * The cards to review today: everything due, then a capped run of cards the
 * student has never seen.
 *
 * The new-card half is the point of this function. The queue used to be built
 * from `card_progress` alone, and a card only gets a row there once it has been
 * rated on the pack screen — so a student who uploaded a pack and went straight
 * to the daily review was told "you're all caught up" over a deck they had
 * never opened, and the review stayed empty every day after that too. The core
 * loop of the product only started for people who happened to discover they had
 * to seed it by hand, card by card, somewhere else.
 *
 * Due cards come first, and each half is shuffled so the deck's own order isn't
 * what gets memorised. New cards are taken in pack order *before* being
 * shuffled, so a session stays on one pack instead of scattering twenty cards
 * across five subjects; callers decide what pack order means by how they sort
 * `packs`.
 *
 * A card with a blank side is skipped — `coerceStoredCards` keeps it in place
 * so the indexes that `card_progress` rows point at stay aligned, but there is
 * nothing to ask. `today` is a local YYYY-MM-DD key, compared as a string,
 * which is what makes "due" mean the student's own midnight.
 */
export function buildReviewQueue(
  packs: readonly QueuePack[],
  progress: readonly QueueProgress[],
  today: string,
  {
    newLimit = NEW_CARDS_PER_SESSION,
    random = Math.random,
  }: { newLimit?: number; random?: () => number } = {}
): QueuedCard[] {
  // Insertion order is the caller's pack order, and the map also collapses a
  // pack id that somehow appeared twice.
  const byId = new Map<number, { title: string; cards: ReturnType<typeof coerceStoredCards> }>();
  for (const pack of packs) {
    if (!byId.has(pack.id)) {
      byId.set(pack.id, { title: pack.title, cards: coerceStoredCards(pack.flashcards) });
    }
  }

  const seen = new Set<string>();
  for (const row of progress) seen.add(`${row.pack_id}:${row.card_index}`);

  const due: QueuedCard[] = [];
  for (const row of progress) {
    if (!isDue(row.next_review, today)) continue;
    const pack = byId.get(row.pack_id);
    const card = pack?.cards[row.card_index];
    if (!pack || !card || !card.question || !card.answer) continue;
    due.push({
      packId: row.pack_id,
      packTitle: pack.title,
      cardIndex: row.card_index,
      question: card.question,
      answer: card.answer,
      reviewCount: row.review_count ?? 0,
      isNew: false,
    });
  }

  const fresh: QueuedCard[] = [];
  for (const [packId, pack] of byId) {
    pack.cards.forEach((card, cardIndex) => {
      if (seen.has(`${packId}:${cardIndex}`)) return;
      if (!card.question || !card.answer) return;
      fresh.push({
        packId,
        packTitle: pack.title,
        cardIndex,
        question: card.question,
        answer: card.answer,
        reviewCount: 0,
        isNew: true,
      });
    });
  }

  return [
    ...shuffle(due, random),
    ...shuffle(fresh.slice(0, Math.max(0, newLimit)), random),
  ];
}
