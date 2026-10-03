/**
 * The cards behind the questions a student got wrong.
 *
 * A quiz ended with one way back into the deck — "Start studying", the whole
 * pack from the top — whatever the score. Seven out of ten and three out of ten
 * were sent to the same thirty cards, and the three the quiz had just found
 * were somewhere among them. Nothing about a wrong answer was carried anywhere:
 * the quiz writes no `card_progress`, so the miss was known for exactly as long
 * as the results screen stayed open.
 *
 * A quiz question is not a card. It is written by the model from the deck (or
 * from the notes behind it), reworded, with three distractors — so there is no
 * index to follow back. What there is is `cardsFor`, the ranking the tutor and
 * the wrong-answer explanation already use to find the cards a piece of text is
 * about, and the question together with its right answer is the best
 * description of the card it was written from that this screen holds.
 *
 * Deliberately not the answer the student chose: that is a distractor, and its
 * words belong to a different card or to none. The explanation ranks on all
 * three because it has to say why the wrong one is wrong; this only has to find
 * the right one.
 *
 * Pure, so the pairing can be tested without a screen.
 *
 * Rendered by the quiz's results screen (app/quiz/[id]/page.tsx) as "Study
 * the N you missed", a link to `/pack/<id>?study=missed&cards=…` that the pack
 * page reads back with `missedFromUrl` and deals through its own session — so
 * no session is hosted inside the quiz screen, and every rating is keyed on
 * the card's real index.
 */
import { cardsFor } from "@/lib/card-context";
import { isStudyable } from "@/lib/review-queue";
import type { QuizQuestion } from "@/lib/quiz-shape";

/** A card of the pack with the position the schedule is written against. */
export type MissedCard = { question: string; answer: string; cardIndex: number };

/**
 * One card per question answered wrong, in deck order.
 *
 * - **Studyable cards only.** A half-card has no face to turn over and every
 *   list in the app already drops it (`isStudyable`); `cardIndex` is its place
 *   in the stored deck, blanks included, because that is what a rating is
 *   keyed on.
 * - **Deduped.** Two questions about one card are one card to study, not the
 *   same card dealt twice in a row.
 * - **Never more than were missed**, which the two rules above give for free:
 *   one card at most per wrong answer. So the count on the button can be lower
 *   than the number of crosses on the results list and never higher.
 * - **A question left unanswered is a miss**, as it is on the results list.
 *
 * `cardsFor` never comes back empty-handed from a deck with a card in it: a
 * question that shares no word with any card gets the first one. That is one
 * card too many for that question and still inside the cap, and it is the
 * rare case — a quiz is written from this deck.
 *
 * @param answers one slot per question, as the quiz screen and the stored run
 *   hold them. A slot past the end reads as unanswered.
 */
export function missedCards(
  questions: readonly QuizQuestion[],
  answers: readonly (number | null)[],
  cards: readonly { question: string; answer: string }[],
): MissedCard[] {
  const deck: MissedCard[] = [];
  cards.forEach((card, cardIndex) => {
    if (isStudyable(card)) deck.push({ question: card.question, answer: card.answer, cardIndex });
  });
  if (deck.length === 0) return [];

  const missed: MissedCard[] = [];
  questions.forEach((q, i) => {
    if ((answers[i] ?? null) === q.correct) return;
    const [card] = cardsFor(`${q.question} ${q.options[q.correct] ?? ""}`, deck, 1);
    if (!card) return;
    if (missed.some((m) => m.cardIndex === card.cardIndex)) return;
    missed.push(card);
  });
  return missed.sort((a, b) => a.cardIndex - b.cardIndex);
}

/** The `?study=` value the results screen's link carries. */
export const STUDY_MISSED = "missed";

/** The link the results screen offers for `missed` (what `missedCards` gave). */
export function missedStudyHref(packId: string | number, missed: readonly { cardIndex: number }[]): string {
  return `/pack/${packId}?study=${STUDY_MISSED}&cards=${missed.map((m) => m.cardIndex).join(",")}`;
}

/**
 * `?cards=` read back on the pack page: the stored-deck indices to deal.
 *
 * The address bar is not trusted with an index — a link kept after the deck
 * was edited, one pasted from another pack, one typed by hand — so every entry
 * has to earn its place: a plain non-negative integer, inside the deck the page
 * holds, on a card with two faces (`isStudyable`, as `missedCards` requires),
 * and not already taken. Never more than the deck has; deck order, as
 * `missedCards` gives it.
 *
 * Empty when nothing survives, and the caller falls back to `?study=1`'s deal
 * rather than open an empty session.
 */
export function missedFromUrl(
  raw: string | null | undefined,
  cards: readonly { question: string; answer: string }[],
): number[] {
  if (!raw) return [];
  const picked = new Set<number>();
  for (const part of raw.split(",")) {
    if (!/^\d{1,6}$/.test(part)) continue;
    const i = Number(part);
    if (i >= cards.length || !isStudyable(cards[i])) continue;
    picked.add(i);
    if (picked.size >= cards.length) break;
  }
  return [...picked].sort((a, b) => a - b);
}

/**
 * What the pack page deals for its query string: the `missedFromUrl` cards
 * paired with their stored-deck index (the shape `rateCard` keys on), when the
 * query is `?study=missed`. Empty for any other `study`, and for a `cards`
 * with nothing in it worth dealing — both mean the page's usual `?study=1`.
 */
export function missedDeal<C extends { question: string; answer: string }>(
  params: URLSearchParams,
  cards: readonly C[],
): { card: C; idx: number }[] {
  if (params.get("study") !== STUDY_MISSED) return [];
  return missedFromUrl(params.get("cards"), cards).map((idx) => ({ card: cards[idx], idx }));
}
