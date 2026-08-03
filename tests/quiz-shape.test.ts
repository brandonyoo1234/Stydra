/**
 * What survives the trip from the model to a quiz screen.
 *
 * The route's original check counted the options without ever asking what
 * they were, so `[{}, {}, {}, {}]` was a valid question right up to the render
 * that threw. These pin the shapes that must not get through, and — just as
 * important — the ones that must.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { coerceQuizQuestion, coerceQuizQuestions } from "../lib/quiz-shape";

const good = {
  question: "Where does the Calvin cycle happen?",
  options: ["Stroma", "Thylakoid", "Nucleus", "Ribosome"],
  correct: 0,
};

test("a well-formed question comes through untouched", () => {
  assert.deepEqual(coerceQuizQuestion(good), good);
});

test("four objects are not four options", () => {
  // The bug: `options?.length === 4` passed this, and rendering it threw.
  assert.equal(
    coerceQuizQuestion({ ...good, options: [{}, {}, {}, {}] }),
    null
  );
});

test("one unrenderable option kills the whole question", () => {
  // Dropping it would leave three options and renumber the rest, which moves
  // what `correct` points at — a right answer marked wrong.
  assert.equal(
    coerceQuizQuestion({ ...good, options: ["Stroma", { a: 1 }, "Nucleus", "Ribosome"] }),
    null
  );
  assert.equal(
    coerceQuizQuestion({ ...good, options: ["Stroma", "", "Nucleus", "Ribosome"] }),
    null
  );
});

test("three or five options is a broken question", () => {
  assert.equal(coerceQuizQuestion({ ...good, options: ["a", "b", "c"] }), null);
  assert.equal(coerceQuizQuestion({ ...good, options: ["a", "b", "c", "d", "e"] }), null);
  assert.equal(coerceQuizQuestion({ ...good, options: "Stroma" }), null);
});

test("a question with no question is nothing", () => {
  assert.equal(coerceQuizQuestion({ ...good, question: "" }), null);
  assert.equal(coerceQuizQuestion({ ...good, question: { text: "x" } }), null);
});

test("the correct index has to point at an option that exists", () => {
  assert.equal(coerceQuizQuestion({ ...good, correct: 4 }), null);
  assert.equal(coerceQuizQuestion({ ...good, correct: -1 }), null);
  assert.equal(coerceQuizQuestion({ ...good, correct: 1.5 }), null);
  assert.equal(coerceQuizQuestion({ ...good, correct: "the second one" }), null);
  assert.equal(coerceQuizQuestion({ ...good, correct: undefined }), null);
  assert.equal(coerceQuizQuestion({ ...good, correct: 3 })?.correct, 3);
});

/**
 * `Number` is the wrong reader for a field whose absence has to be noticed.
 *
 * `Number(null)`, `Number("")`, `Number([])` and `Number(false)` are all `0` —
 * a valid option index — so a question the model never said the answer to came
 * through with option A marked correct. The student picks the answer that is
 * actually right, is told they got it wrong, and is then offered a paid AI
 * explanation of why the wrong option is the right one. Dropping the question
 * is the only thing worth doing with it.
 */
const notAnIndex: [string, unknown][] = [
  ["null", null],
  ["an absent field", undefined],
  ["an empty string", ""],
  ["a string of spaces", "  "],
  ["an empty array", []],
  ["false", false],
  ["true", true],
  ["an object", {}],
  ["a word", "two"],
  ["a fraction", "1.5"],
];
for (const [name, stated] of notAnIndex) {
  test(`${name} as the correct index is a question with no answer`, () => {
    assert.equal(coerceQuizQuestion({ ...good, correct: stated }), null);
  });
}

test("an index written as a string is still an index", () => {
  assert.equal(coerceQuizQuestion({ ...good, correct: "2" })?.correct, 2);
});

test("a numeric option is kept — years and figures are real answers", () => {
  const q = coerceQuizQuestion({ ...good, options: [1859, "1900", "1642", "1776"] });
  assert.deepEqual(q?.options, ["1859", "1900", "1642", "1776"]);
});

test("one broken question doesn't cost the student the quiz", () => {
  const questions = coerceQuizQuestions([
    good,
    { ...good, options: [{}, {}, {}, {}] },
    { ...good, question: "Second good one" },
  ]);
  assert.equal(questions.length, 2);
  assert.equal(questions[1].question, "Second good one");
});

test("anything that isn't a list of questions is an empty quiz, not a throw", () => {
  assert.deepEqual(coerceQuizQuestions(undefined), []);
  assert.deepEqual(coerceQuizQuestions({ questions: [good] }), []);
  assert.deepEqual(coerceQuizQuestions("questions"), []);
  assert.deepEqual(coerceQuizQuestions([null, 3, "q"]), []);
});
