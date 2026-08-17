import { dayKey } from "@/lib/dates";
import { coerceStoredCards } from "@/lib/pack-shape";
import type { Ease } from "@/lib/spaced-repetition";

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

/**
 * Whether there is anything to ask about this card — the app's one answer, and
 * the line every screen that offers a card to be studied stands on.
 *
 * `coerceStoredCards` fills a side the student cleared with `""` and keeps the
 * slot, because `card_progress` rows address a card by index and closing the
 * gap would re-point a whole history by one. So a half-card is a real thing a
 * deck can hold, and every list in this module already dropped it — the daily
 * review, the due list, the weak spots and the unseen count each wrote the
 * check out again, four copies of one rule and none of them named. The fifth
 * place that needed it never got one; see the pack screen's card grid.
 *
 * Named and exported so a screen can ask the same question the schedule
 * answers, rather than a similar one.
 */
export function isStudyable(card: { question: string; answer: string }): boolean {
  return !!card.question && !!card.answer;
}

/** A `card_progress` row. Only the columns the queue actually decides on. */
export type QueueProgress = {
  pack_id: number;
  card_index: number;
  review_count?: number | null;
  next_review?: string | null;
  /** null for a card with no readable rating — see `toEase`. */
  ease?: Ease | null;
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
 * `card_progress` rows with at most one per card.
 *
 * That table stores one row per (user, pack, card) by convention first and by
 * index second — `db/one-row-per-key.sql` gives exam dates and study-session
 * days a unique index, and this one, the table written on every single rating,
 * has been covered by the same file since this change. The file has since been
 * run, which stops a *new* duplicate being made where it was run. Anywhere that
 * migration has not reached, two tabs racing on the same card can leave two rows,
 * and every reader that walks rows rather than cards turns that into a second
 * copy of one card: the same question twice in a session, a badge reading "4
 * due" over three cards.
 *
 * The first row wins, and which one that is barely matters — `saveCardRating`
 * updates by (user, pack, card), so an UPDATE matches every copy and the copies
 * agree again from the next rating on. Before then they differ by one interval.
 *
 * Filter before de-duplicating, never after: "is this card due" is a question
 * about the card, and dropping a copy first can drop the copy that answered yes.
 */
export function oneRowPerCard<T extends { pack_id: number; card_index: number }>(
  rows: readonly T[]
): T[] {
  const byCard = new Map<string, T>();
  for (const row of rows) {
    const key = `${row.pack_id}:${row.card_index}`;
    if (!byCard.has(key)) byCard.set(key, row);
  }
  return [...byCard.values()];
}

/** The packs a queue is built from, by id, with their cards readable. */
function packIndex(packs: readonly QueuePack[]) {
  // Insertion order is the caller's pack order, and the map also collapses a
  // pack id that somehow appeared twice.
  const byId = new Map<number, { title: string; cards: ReturnType<typeof coerceStoredCards> }>();
  for (const pack of packs) {
    if (!byId.has(pack.id)) {
      byId.set(pack.id, { title: pack.title, cards: coerceStoredCards(pack.flashcards) });
    }
  }
  return byId;
}

/**
 * The cards a set of `card_progress` rows actually points at.
 *
 * Every "how many cards are X" in this app used to be `progress.filter(...)
 * .length`, and a progress row is not a card. It is a card twice over when the
 * table holds two of them; it is no card at all when it points past the end of
 * a deck, or at a card whose question has since been edited to nothing, or at a
 * pack that was deleted and left this row behind — lib/pack-delete.ts cleans up
 * the child tables best-effort and says so, on the understanding that what is
 * left is rows nothing reads. Three screens read them.
 *
 * So: one entry per card, the card has to still be in the deck, and it has to
 * have both sides to ask with. Packs come back in the caller's own pack order
 * rather than in whatever order the rows arrived in, and each pack's cards in
 * deck order — which is the order the pack screen has always shown them in.
 *
 * Callers pass rows they have already narrowed — due today, rated hard — and
 * every one of them gets the same three rules applied afterwards.
 */
function cardsForRows(
  packs: readonly QueuePack[],
  rows: readonly QueueProgress[]
): Map<number, QueuedCard[]> {
  const byId = packIndex(packs);
  const out = new Map<number, QueuedCard[]>();
  for (const row of oneRowPerCard(rows)) {
    const pack = byId.get(row.pack_id);
    const card = pack?.cards[row.card_index];
    if (!pack || !card || !isStudyable(card)) continue;
    let cards = out.get(row.pack_id);
    if (!cards) {
      cards = [];
      out.set(row.pack_id, cards);
    }
    cards.push({
      packId: row.pack_id,
      packTitle: pack.title,
      cardIndex: row.card_index,
      question: card.question,
      answer: card.answer,
      reviewCount: row.review_count ?? 0,
      isNew: false,
    });
  }
  const ordered = new Map<number, QueuedCard[]>();
  for (const packId of byId.keys()) {
    const cards = out.get(packId);
    if (cards) ordered.set(packId, cards.sort((a, b) => a.cardIndex - b.cardIndex));
  }
  return ordered;
}

/** Every card of a by-pack map, in pack order and then in deck order. */
export function flattenCards(byPack: Map<number, QueuedCard[]>): QueuedCard[] {
  return [...byPack.values()].flat();
}

/**
 * What "due today" means, for every screen that says it.
 *
 * Three of them ask, and each used to answer for itself. The dashboard badge
 * counted progress rows. The pack screen took `.find` over the rows for a card
 * index, which reads the first row and misses a second one that is the due one.
 * The daily review skipped blanks and cards past the end of the deck, and was
 * therefore the only one of the three telling the truth — while being the
 * screen the other two are supposed to be advertising.
 *
 * A card is due here when a row says its date has come and `cardsForRows` can
 * still find it. That makes the badge a promise the session keeps.
 */
export function dueCardsByPack(
  packs: readonly QueuePack[],
  progress: readonly QueueProgress[],
  today: string
): Map<number, QueuedCard[]> {
  return cardsForRows(packs, progress.filter((r) => isDue(r.next_review, today)));
}

/**
 * The cards an account has given one particular rating.
 *
 * "hard" is the Mistake Journal — the dashboard puts the count on a button and
 * /weak-spots opens the list, and those two used to be counted differently
 * enough that the button could promise weak spots to a page that then said
 * "you crushed them all". "easy" is the Mastered stat and the two achievements
 * hanging off it, which a duplicate row could unlock a card early.
 *
 * The rating is whatever was last written for that card, so a card appears
 * under exactly one of the three.
 */
export function ratedCardsByPack(
  packs: readonly QueuePack[],
  progress: readonly QueueProgress[],
  ease: Ease
): Map<number, QueuedCard[]> {
  return cardsForRows(packs, progress.filter((r) => r.ease === ease));
}

/**
 * The same question asked by the one screen that only ever holds one pack.
 *
 * The pack screen reads `card_progress` already filtered to its own pack, so
 * its rows carry no `pack_id` to group on; it is supplied here rather than
 * selected there, so the column exists for exactly as long as this call.
 */
export function dueCards(
  pack: QueuePack,
  progress: readonly Omit<QueueProgress, "pack_id">[],
  today: string
): QueuedCard[] {
  return dueCardsByPack([pack], scopeTo(pack, progress), today).get(pack.id) ?? [];
}

/**
 * How much today actually asked of the student — which is what a daily goal is.
 *
 * `buildReviewQueue` answers a different question: what a session will offer,
 * which is everything due plus a run of cards nobody has seen yet. That is the
 * right number for the button, because the button has to match the session it
 * opens. It is the wrong number for a goal, and wrong in a way that never comes
 * out: the new cards are capped per session rather than per day, so clearing
 * twenty of them leaves twenty more standing in the count, and the target grows
 * by as much as the student got through. Sixty unseen cards read 0 of 20, then
 * 20 of 40, then 40 of 60 — the same twenty offered each time, the ring stuck at
 * half, and `dailyGoal` treating "nothing left" as the day being done meant a
 * single unopened card anywhere in the library kept the day open. The
 * celebration was unreachable for exactly as long as it takes to work through a
 * big pack, which is the stretch it exists to get students through.
 *
 * What is *scheduled* is a fixed set that only gets smaller as it is answered.
 * Clear it and the day is done. The unseen cards a session offers on top are
 * more study than was asked for, so they raise what the student is credited
 * with rather than the bar they are held to.
 */
export function scheduledToday(
  packs: readonly QueuePack[],
  progress: readonly QueueProgress[],
  today: string
): number {
  return flattenCards(dueCardsByPack(packs, progress, today)).length;
}

/**
 * Every card of a pack there is something to ask about, in deck order.
 *
 * `coerceStoredCards` keeps a card that lost a side in its slot on purpose —
 * `card_progress` rows address a card by index, and closing the gap would
 * re-point a student's whole history by one. Nothing else in the app offers
 * one of those to be studied: the daily review, the weak spots and the due
 * list all skip a card missing a side. The pack screen's own Study and Recall
 * dealt the raw array, so a card edited to nothing came up blank with three
 * rating buttons under it, was written into the schedule as if it had been
 * answered, and was counted in "you reviewed all N cards".
 *
 * Pairs rather than cards, because the session's own index is its position in
 * this list and the schedule is written against `cardIndex`.
 */
export function studyableCards(pack: QueuePack): { question: string; answer: string; cardIndex: number }[] {
  const out: { question: string; answer: string; cardIndex: number }[] = [];
  coerceStoredCards(pack.flashcards).forEach((card, cardIndex) => {
    if (!isStudyable(card)) return;
    out.push({ question: card.question, answer: card.answer, cardIndex });
  });
  return out;
}

/**
 * The cards of a pack that have never been studied.
 *
 * The counterpart of `ratedCards`, and the other half of what a study plan is
 * for: `hardCount` and `unstudied` are the two numbers its prompt is told to
 * prioritise, and only one of them had a list behind it.
 *
 * "Never studied" is no `card_progress` row, not a row with `review_count` 0 —
 * the same distinction `QueuedCard.isNew` is about, and for the same reason:
 * since the scheduler started resetting the count on a lapse, 0 also means
 * "got it wrong just now", which is the opposite of never seen.
 *
 * Blank cards are dropped here as they are in `cardsForRows`, so a card edited
 * to nothing is not offered as something to study. That makes this a different
 * rule from the pack screen's `unseenCount`, which is the deck length less the
 * three ratings so that the four numbers under the chart add up to the deck —
 * deliberately, and not a number this list is trying to match.
 */
export function unseenCards(
  pack: QueuePack,
  progress: readonly Omit<QueueProgress, "pack_id">[]
): QueuedCard[] {
  const studied = new Set(progress.map((row) => row.card_index));
  const out: QueuedCard[] = [];
  coerceStoredCards(pack.flashcards).forEach((card, cardIndex) => {
    if (studied.has(cardIndex) || !isStudyable(card)) return;
    out.push({
      packId: pack.id,
      packTitle: pack.title,
      cardIndex,
      question: card.question,
      answer: card.answer,
      reviewCount: 0,
      isNew: true,
    });
  });
  return out;
}

/** `ratedCardsByPack` for the pack screen, which holds one pack. */
export function ratedCards(
  pack: QueuePack,
  progress: readonly Omit<QueueProgress, "pack_id">[],
  ease: Ease
): QueuedCard[] {
  return ratedCardsByPack([pack], scopeTo(pack, progress), ease).get(pack.id) ?? [];
}

/** The pack's own rows, with the `pack_id` column they were selected without. */
function scopeTo(
  pack: QueuePack,
  progress: readonly Omit<QueueProgress, "pack_id">[]
): QueueProgress[] {
  return progress.map((row) => ({ ...row, pack_id: pack.id }));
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
 *
 * New cards are offered only when `progressComplete` says the progress read
 * reached its end. An absent row means "never studied" after a complete read;
 * after a read that stopped partway it means nothing at all. Treating it as a
 * new card put an established card on screen with `reviewCount: 0`, and the
 * next rating wrote a first-sighting interval over whatever schedule the row
 * we failed to read held. Rows that did arrive are still safe to offer: each
 * one carries the count the scheduler needs.
 */
export function buildReviewQueue(
  packs: readonly QueuePack[],
  progress: readonly QueueProgress[],
  today: string,
  {
    newLimit = NEW_CARDS_PER_SESSION,
    random = Math.random,
    progressComplete = true,
  }: { newLimit?: number; random?: () => number; progressComplete?: boolean } = {}
): QueuedCard[] {
  const byId = packIndex(packs);

  const seen = new Set<string>();
  for (const row of progress) seen.add(`${row.pack_id}:${row.card_index}`);

  // Through the same function the dashboard's badge and the pack screen's
  // button go through, so a session cannot offer a different set from the one
  // that was advertised to open it.
  const due = flattenCards(dueCardsByPack(packs, progress, today));

  const fresh: QueuedCard[] = [];
  if (progressComplete) {
    for (const [packId, pack] of byId) {
      pack.cards.forEach((card, cardIndex) => {
        if (seen.has(`${packId}:${cardIndex}`)) return;
        if (!isStudyable(card)) return;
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
  }

  return [
    ...shuffle(due, random),
    ...shuffle(fresh.slice(0, Math.max(0, newLimit)), random),
  ];
}
