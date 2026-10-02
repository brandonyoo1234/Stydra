/**
 * The cards behind the questions a student got wrong.
 *
 * A quiz ended with one way back into the deck: "Start studying", the whole
 * pack from the top, whatever the score. The three questions it had just found
 * were somewhere in the thirty cards, and nothing said which.
 *
 * `missedCards` is the pairing. A quiz question is written by the model from
 * the deck and carries no card index, so the pairing is a ranking — and the
 * contract below is what keeps a ranking honest on a button that names a
 * number: one card at most per wrong answer, no card twice, only cards with two
 * faces, in the order the deck has them.
 *
 * The pairing is all that is here. No screen deals these cards yet — see the
 * note at the top of lib/quiz-missed.ts for what a screen has to carry first.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { missedCards } from "../lib/quiz-missed";
import type { QuizQuestion } from "../lib/quiz-shape";

const DECK = [
  { question: "What is the powerhouse of the cell?", answer: "The mitochondria, which makes ATP." },
  { question: "What does a ribosome do?", answer: "It builds proteins from amino acids." },
  { question: "", answer: "A card with no front — osmosis moves water across a membrane." },
  { question: "What is osmosis?", answer: "Water moving across a membrane toward more solute." },
  { question: "What carries genetic information?", answer: "DNA, stored in the nucleus." },
  { question: "What is photosynthesis?", answer: "Chloroplasts turning light into glucose." },
];

/** A question whose right answer is always option 0; `picked` is what was chosen. */
function ask(question: string, right: string): QuizQuestion {
  return { question, options: [right, "Golgi apparatus", "Lysosome", "Vacuole"], correct: 0 };
}

const QUIZ = [
  ask("Which organelle makes most of a cell's ATP?", "The mitochondria"),
  ask("Where are proteins assembled from amino acids?", "The ribosome"),
  ask("Water crossing a membrane toward more solute is called what?", "Osmosis"),
  ask("Which molecule in the nucleus stores genetic information?", "DNA"),
  ask("Chloroplasts turn light into what?", "Glucose, by photosynthesis"),
  ask("The powerhouse of the cell is which organelle?", "Mitochondria"),
];

const indices = (cards: { cardIndex: number }[]) => cards.map((c) => c.cardIndex);

test("each wrong answer finds the card it was written from", () => {
  // Wrong on ribosome, DNA and photosynthesis; right on the rest.
  const missed = missedCards(QUIZ, [0, 2, 0, 1, 3, 0], DECK);
  assert.deepEqual(indices(missed), [1, 4, 5]);
  assert.deepEqual(missed[0], { ...DECK[1], cardIndex: 1 });
});

test("a clean sheet has nothing to study", () => {
  assert.deepEqual(missedCards(QUIZ, [0, 0, 0, 0, 0, 0], DECK), []);
});

test("two questions about one card are one card", () => {
  // The first and the last question are both the mitochondria card.
  const missed = missedCards(QUIZ, [1, 0, 0, 0, 0, 2], DECK);
  assert.deepEqual(indices(missed), [0]);
});

test("never more cards than answers missed", () => {
  for (const answers of [
    [1, 1, 1, 1, 1, 1],
    [1, 0, 0, 0, 0, 0],
    [0, 0, 3, 0, 0, 2],
    [null, null, null, null, null, null],
  ]) {
    const wrong = answers.filter((a, i) => a !== QUIZ[i].correct).length;
    const missed = missedCards(QUIZ, answers, DECK);
    assert.ok(missed.length <= wrong, `${missed.length} cards for ${wrong} misses`);
    assert.equal(new Set(indices(missed)).size, missed.length, "and none of them twice");
  }
  // Six misses, five cards: the doubled one is counted once.
  assert.equal(missedCards(QUIZ, [1, 1, 1, 1, 1, 1], DECK).length, 5);
});

test("the cards come in the order the deck has them, not the order they were missed", () => {
  const backwards = [QUIZ[4], QUIZ[3], QUIZ[1]];
  assert.deepEqual(indices(missedCards(backwards, [1, 1, 1], DECK)), [1, 4, 5]);
});

test("a card with one face is never dealt, and the index is the stored one", () => {
  // Card 2 is the half-card and its answer is about osmosis; the osmosis
  // question has to land on card 3 — whose index counts the blank before it,
  // because that is the position a rating is keyed on.
  const missed = missedCards([QUIZ[2]], [1], DECK);
  assert.deepEqual(indices(missed), [3]);
  assert.deepEqual(missedCards(QUIZ, [1, 1, 1, 1, 1, 1], [{ question: "", answer: "x" }]), []);
  assert.deepEqual(missedCards(QUIZ, [1, 1, 1, 1, 1, 1], []), []);
});

test("a question nobody answered is a miss, as it is on the results list", () => {
  assert.deepEqual(indices(missedCards(QUIZ, [0, null, 0, 0, 0, 0], DECK)), [1]);
  // And an answer list that stops short reads the same way.
  assert.deepEqual(indices(missedCards(QUIZ, [0], DECK)), [0, 1, 3, 4, 5]);
});
