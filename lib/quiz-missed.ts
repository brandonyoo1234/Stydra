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
 * **Nothing renders this yet.** The results screen was going to deal these
 * cards through the review session in place, and a session cannot be hosted
 * inside app/quiz/[id]/page.tsx as that page stands: every screen that renders
 * one is held to being nothing but the session inside its `<main>`
 * (tests/session-banner.test.ts), to dealing it cards that came out of
 * lib/review-queue.ts (tests/rating-controls.test.ts), and to telling it when
 * its queue came up short. Those rules are right, and the quiz screen — a
 * start screen, ten questions and a results list in one `<main>` — meets none
 * of them. So the session wants a screen of its own that reads the finished
 * run back out of lib/quiz-run-store.ts (which keeps it now) and calls this.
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
