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
 * And the way to them: the results screen links "Study the N you missed" to
 * `/pack/<id>?study=missed&cards=…`, and the pack page deals exactly those
 * cards through its own session (`missedDeal`), rating them on their real
 * index, so no session is hosted in the quiz screen.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { missedCards, missedDeal, missedFromUrl, missedStudyHref } from "../lib/quiz-missed";
import type { QuizQuestion } from "../lib/quiz-shape";
import { LOCALES } from "../lib/i18n/config";
import { loadDictionary, translate } from "../lib/i18n";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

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

// ── The way in: the results screen's link and the pack page's deal ──

/** Five cards, the first a half-card: what a `?cards=` is read against. */
const FIVE = [
  { question: "", answer: "A blank front" },
  { question: "Q1", answer: "A1" },
  { question: "Q2", answer: "A2" },
  { question: "Q3", answer: "A3" },
  { question: "Q4", answer: "A4" },
];

test("?cards= keeps only whole, in-range, two-faced, distinct indices", () => {
  assert.deepEqual(missedFromUrl("3,0,3,x,99,-1", FIVE), [3]);
  assert.deepEqual(missedFromUrl("4,1,2", FIVE), [1, 2, 4], "in deck order");
  for (const junk of ["1.5", " 2", "2 ", "+2", "1e1", "0x2", "", ",,"]) {
    assert.deepEqual(missedFromUrl(junk, FIVE), [], `"${junk}" dealt a card`);
  }
  assert.deepEqual(missedFromUrl(null, FIVE), []);
  assert.deepEqual(missedFromUrl("1,2", []), [], "a deck that has no cards any more");
  // Never more than the deck holds, however long the list.
  assert.equal(missedFromUrl(Array.from({ length: 50 }, (_, i) => i % 5).join(","), FIVE).length, 4);
});

test("the pack page deals ?study=missed's cards on their stored index, and nothing else", () => {
  const deal = missedDeal(new URLSearchParams("study=missed&cards=4,0,2"), FIVE);
  assert.deepEqual(deal, [{ card: FIVE[2], idx: 2 }, { card: FIVE[4], idx: 4 }]);
  // Any other `study`, or a `cards` with nothing worth dealing, is ?study=1's.
  assert.deepEqual(missedDeal(new URLSearchParams("study=1&cards=2"), FIVE), []);
  assert.deepEqual(missedDeal(new URLSearchParams("study=missed"), FIVE), []);
  assert.deepEqual(missedDeal(new URLSearchParams("study=missed&cards=0,9"), FIVE), []);
});

test("the results link carries missedCards' indices, and the pack page reads them back", () => {
  const missed = missedCards(QUIZ, [0, 2, 0, 1, 3, 0], DECK);
  const href = missedStudyHref("42", missed);
  assert.equal(href, "/pack/42?study=missed&cards=1,4,5");
  const params = new URL(href, "http://x").searchParams;
  assert.deepEqual(missedDeal(params, DECK).map((p) => p.idx), indices(missed));
});

const QUIZ_PAGE = withoutComments(src("app/quiz/[id]/page.tsx"));
const PACK_PAGE = withoutComments(src("app/pack/[id]/page.tsx"));

test("the results screen offers the misses first, and Start studying steps back while it does", () => {
  assert.match(QUIZ_PAGE, /missedCards\(questions, answers, pack\.flashcards\)/,
    "the results screen does not pair the misses with cards");
  assert.match(QUIZ_PAGE,
    /\{missed\.length > 0 \? \(\s*<Link href=\{missedStudyHref\(id, missed\)\}\s*className="btn-glow[^"]*min-h-11[^"]*">\s*\{t\("quiz\.studyMissed", \{ count: missed\.length \}\)\}/,
    "no bright 'Study the N you missed' built from missedCards");
  // With no miss the bright button is Start studying, in the same place; with
  // one it steps back to a ghost in the bottom row (tests/quiz-results-order).
  assert.match(QUIZ_PAGE,
    /\) : \(\s*<Link href=\{`\/pack\/\$\{id\}\?study=1`\}\s*className="btn-glow[^"]*min-h-11[^"]*">\s*\{t\("pack\.startStudying"\)\}/,
    "Start studying lost its place with no miss");
  assert.match(QUIZ_PAGE,
    /\{missed\.length > 0 && \(\s*<Link href=\{`\/pack\/\$\{id\}\?study=1`\}\s*className="btn-ghost[^"]*min-h-11[^"]*">\s*\{t\("pack\.startStudying"\)\}/,
    "Start studying stays bright beside the misses");
});

test("the pack page's URL effect deals ?study=missed and spends both params", () => {
  const at = PACK_PAGE.indexOf("const dealtFromUrl = useRef(false);");
  assert.ok(at > 0);
  const effect = PACK_PAGE.slice(at, PACK_PAGE.indexOf("}, [loading,", at));
  assert.match(effect, /const missed = missedDeal\(params, flashcards\);/);
  assert.match(effect, /if \(missed\.length > 0\) setStudyDeal\(\{ pairs: missed, kind: "missed" \}\);\s*else setStudyDeal\(todays/);
  assert.match(effect, /params\.delete\("study"\);\s*params\.delete\("cards"\);/,
    "a refresh would re-open the misses, and the address bar keeps describing them");
  assert.match(PACK_PAGE, /studyDeal\.kind === "missed"\s*\? t\("pack\.missedLabel", \{ count: studyDeal\.pairs\.length \}\)/);
});

test("every locale can say 'Study the N you missed' and head the deal", async () => {
  assert.equal(translate("en", "quiz.studyMissed", { count: 3 }), "Study the 3 cards you missed");
  assert.equal(translate("en", "pack.missedLabel", { count: 3 }), "Missed in the quiz — 3 cards");
  for (const locale of LOCALES) {
    await loadDictionary(locale);
    for (const key of ["quiz.studyMissed", "pack.missedLabel"]) {
      for (const count of [1, 3]) {
        const said = translate(locale, key, { count });
        assert.notEqual(said, key, `${locale} has no ${key}`);
        assert.ok(said.includes(String(count)) && !said.includes("{count}"), `${locale}'s ${key} drops the count`);
      }
    }
  }
});
