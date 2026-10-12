/**
 * A quiz can start on a big pack.
 *
 * /quiz/[id] sends `quizSource(pack.flashcards)` as `flashcards`, and
 * app/api/quiz/route.ts answers 413 `text_too_long` when that string is over
 * `MAX_PACK_TEXT_CHARS`. `quizSource` used to join every card, so a pack of
 * about 180 ordinary cards could never start a quiz: the start screen said to
 * split an upload into smaller ones and offered a Try again that sent the same
 * string.
 *
 * What is held here: the string fits the route's cap whatever the deck, a deck
 * that already fitted is the same bytes as before, and a deck that did not is
 * sampled across its whole length in deck order, the same way on every call.
 */
import test from "node:test";
import assert from "node:assert/strict";

import { checkText, MAX_PACK_TEXT_CHARS } from "../lib/input-limits";
import { quizFloorForSource } from "../lib/quiz-answer";
import { QUIZ_SOURCE_MAX_CHARS, quizSource } from "../lib/quiz-source";

type Card = { question: string; answer: string };

/** `count` cards, each numbered in its 90-character question, with an answer of `answerChars`. */
function deck(count: number, answerChars: number): Card[] {
  return Array.from({ length: count }, (_, i) => ({
    question: `What does card number ${i} say about its topic, and why does it matter? `.padEnd(90, "pq "),
    answer: `fact-${i} `.padEnd(answerChars, "abcdefghij "),
  }));
}

/** The join `quizSource` has always written, with no cap. */
function joinedWhole(cards: Card[]): string {
  return cards.map((c) => `Q: ${c.question}\nA: ${c.answer}`).join("\n\n");
}

/** The card numbers left in a block written from `deck()`, in the order they appear. */
function numbersIn(block: string): number[] {
  return [...block.matchAll(/^Q: What does card number (\d+) /gm)].map((m) => Number(m[1]));
}

/** What the route does with the string before anything else. */
async function refusal(block: string): Promise<number | null> {
  const res = checkText(block, MAX_PACK_TEXT_CHARS, "flashcards");
  return res ? res.status : null;
}

const SHAPES: [number, number][] = [
  [180, 150],
  [120, 250],
  [300, 60],
  [60, 600],
];

test("the cap quizSource fits is the one /api/quiz refuses on", () => {
  assert.equal(QUIZ_SOURCE_MAX_CHARS, MAX_PACK_TEXT_CHARS);
});

for (const [count, chars] of SHAPES) {
  test(`${count} cards with ${chars}-character answers fit the route's cap`, async () => {
    const cards = deck(count, chars);
    // The premise: joined whole, this deck is one the route refuses.
    assert.ok(joinedWhole(cards).length > MAX_PACK_TEXT_CHARS);
    assert.equal(await refusal(joinedWhole(cards)), 413);

    const block = quizSource(cards);
    assert.ok(block.length <= MAX_PACK_TEXT_CHARS, `${block.length} characters`);
    assert.equal(await refusal(block), null);
  });
}

test("one card of 50,000 characters is clipped to fit instead of sent whole", async () => {
  const block = quizSource([{ question: "Explain everything", answer: "x".repeat(50_000) }]);
  assert.ok(block.length <= MAX_PACK_TEXT_CHARS);
  assert.equal(await refusal(block), null);
  assert.ok(block.startsWith("Q: Explain everything\nA: xxx"));
  // Clipped, not dropped down to a stub: the room is used.
  assert.ok(block.length > MAX_PACK_TEXT_CHARS - 100, `${block.length} characters`);
});

test("a clip does not leave half of a two-unit character at the end", () => {
  const block = quizSource([{ question: "", answer: "😀".repeat(30_000) }]);
  assert.ok(block.length <= MAX_PACK_TEXT_CHARS);
  const last = block.charCodeAt(block.length - 1);
  assert.ok(last < 0xd800 || last > 0xdbff, "ends on a lone high surrogate");
});

test("the sample of a 180-card deck covers each third and keeps deck order", () => {
  const picked = numbersIn(quizSource(deck(180, 150)));
  assert.ok(picked.length < 180);
  assert.deepEqual(picked, [...picked].sort((a, b) => a - b), "deck order");
  assert.equal(new Set(picked).size, picked.length, "no card twice");
  assert.ok(picked.some((n) => n < 60), "first third");
  assert.ok(picked.some((n) => n >= 60 && n < 120), "middle third");
  assert.ok(picked.some((n) => n >= 120), "last third");
  assert.equal(picked[0], 0);
  assert.equal(picked[picked.length - 1], 179);
});

test("the sample is spread evenly, not a prefix with a few stragglers", () => {
  for (const [count, chars] of SHAPES) {
    const picked = numbersIn(quizSource(deck(count, chars)));
    const gaps = picked.slice(1).map((n, i) => n - picked[i]);
    assert.ok(Math.max(...gaps) - Math.min(...gaps) <= 1, `${count}x${chars}: gaps ${Math.min(...gaps)}..${Math.max(...gaps)}`);
    // Most of the room is used: the sample is not shrunk further than it has to be.
    assert.ok(picked.length * (chars + 100) > MAX_PACK_TEXT_CHARS * 0.9, `${count}x${chars}: only ${picked.length} cards`);
  }
});

test("a sampled card is sent whole, in the Q/A shape the route counts cards by", () => {
  const cards = deck(180, 150);
  const block = quizSource(cards);
  const picked = numbersIn(block);
  assert.equal(block, joinedWhole(picked.map((n) => cards[n])));
  assert.equal(quizFloorForSource(block), quizFloorForSource(joinedWhole(picked.map((n) => cards[n]))));
});

test("one huge card among ordinary ones does not crowd them out", async () => {
  const cards = deck(12, 150);
  cards[0] = { question: "The long one", answer: "y".repeat(50_000) };
  const block = quizSource(cards);
  assert.ok(block.length <= MAX_PACK_TEXT_CHARS);
  assert.equal(await refusal(block), null);
  assert.ok(block.startsWith("Q: The long one\nA: yyy"));
  assert.deepEqual(numbersIn(block), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
});

test("a deck whose long cards fall on the sample's stride still fits", async () => {
  // Every third card is long, and the first guess at a sample size lands on a
  // stride of three: every card picked is a long one, far past what the deck's
  // average length promised.
  const cards = deck(151, 150).map((c, i) => (i % 3 === 0 ? { ...c, answer: c.answer.padEnd(1_700, "klmno ") } : c));
  const block = quizSource(cards);
  assert.ok(block.length <= MAX_PACK_TEXT_CHARS, `${block.length} characters`);
  assert.equal(await refusal(block), null);
  const picked = numbersIn(block);
  assert.ok(picked.length >= 20, `only ${picked.length} cards`);
  assert.equal(picked[0], 0);
  assert.equal(picked[picked.length - 1], 150);
});

test("the same deck gives the same string on every call", () => {
  for (const [count, chars] of SHAPES) {
    const cards = deck(count, chars);
    assert.equal(quizSource(cards), quizSource(deck(count, chars)));
    assert.equal(quizSource(cards), quizSource(cards));
  }
});

test("a deck that fits is sent byte for byte, up to the cap itself", () => {
  const small = deck(10, 150);
  assert.equal(quizSource(small), joinedWhole(small));

  // Exactly at the cap: still whole. One character over: no longer.
  const base = deck(100, 300);
  const spare = MAX_PACK_TEXT_CHARS - joinedWhole(base).length;
  assert.ok(spare > 0);
  base[99] = { ...base[99], answer: base[99].answer + "z".repeat(spare) };
  assert.equal(joinedWhole(base).length, MAX_PACK_TEXT_CHARS);
  assert.equal(quizSource(base), joinedWhole(base));

  base[99] = { ...base[99], answer: base[99].answer + "z" };
  assert.ok(quizSource(base).length <= MAX_PACK_TEXT_CHARS);
  assert.notEqual(quizSource(base), joinedWhole(base));
});

test("blank cards are left out of a big deck before it is sampled", () => {
  const cards = deck(180, 150);
  const withBlanks = cards.flatMap((c) => [c, { question: "  ", answer: "" }]);
  assert.equal(quizSource(withBlanks), quizSource(cards));
});
