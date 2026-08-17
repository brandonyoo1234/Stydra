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
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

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

/**
 * An answer is scored by index but stated by its text.
 *
 * If two indexes draw the same text the student can press that answer, be told
 * it was wrong, and then read the same sentence named as the correct one in the
 * review — while the explanation request carries it as `chosenAnswer` and
 * `correctAnswer` at once. These walk every pair rather than keeping a list of
 * duplicate examples, because "adjacent options differ" is exactly the check
 * that looks like the rule and isn't: it lets A and C through.
 */
const PAIRS = 6; // every unordered pair among four choices

test("no answer choice may read the same as any other one", () => {
  let pairs = 0;
  for (let first = 0; first < good.options.length; first++) {
    for (let second = first + 1; second < good.options.length; second++) {
      const options = [...good.options];
      options[second] = good.options[first];
      assert.equal(
        coerceQuizQuestion({ ...good, options }),
        null,
        `options ${first} and ${second} read alike`
      );
      pairs++;
    }
  }
  assert.equal(pairs, PAIRS, "checked every pair among four choices");
});

test("whitespace does not make two identical buttons distinct", () => {
  // Different raw strings, one visible label once `displayText` has trimmed
  // them. The rule is about what the student can tell apart on screen, so it
  // has to be applied to the rendered text, not to what the model sent.
  let pairs = 0;
  for (let first = 0; first < good.options.length; first++) {
    for (let second = first + 1; second < good.options.length; second++) {
      const options = [...good.options];
      options[second] = `  ${good.options[first]}\n`;
      assert.equal(
        coerceQuizQuestion({ ...good, options }),
        null,
        `options ${first} and ${second} render alike`
      );
      pairs++;
    }
  }
  assert.equal(pairs, PAIRS, "checked every pair after trimming");
});

test("different model values cannot become the same visible answer", () => {
  // `displayText` deliberately renders finite numbers as well as strings, so
  // distinct JSON values do not make distinct choices when both buttons end up
  // saying "1859".
  let pairs = 0;
  for (let first = 0; first < good.options.length; first++) {
    for (let second = first + 1; second < good.options.length; second++) {
      const options: unknown[] = [...good.options];
      options[first] = 1859;
      options[second] = " 1859 ";
      assert.equal(
        coerceQuizQuestion({ ...good, options }),
        null,
        `options ${first} and ${second} across representations`
      );
      pairs++;
    }
  }
  assert.equal(pairs, PAIRS, "checked every pair across representations");
});

test("four answers that differ are still four answers", () => {
  // The guard drops questions, so it has to leave this one alone. Near-misses
  // stay: differing only in case, or by one letter, is a difference the student
  // can see on the button.
  assert.deepEqual(
    coerceQuizQuestion({ ...good, options: ["Stroma", "stroma", "Stromal", "Stromas"] })?.options,
    ["Stroma", "stroma", "Stromal", "Stromas"]
  );
  assert.equal(
    coerceQuizQuestions([{ ...good, options: ["a", "a", "c", "d"] }, good]).length,
    1,
    "a duplicated choice costs that question, not the quiz"
  );
});

test("the quiz screen tells the two answers apart by their text and nothing else", () => {
  // Why the rule above is a rule and not a nicety. Both places the quiz names
  // an answer back to the student name it by the option's own text: the review
  // card, and the body of the paid explanation request. Neither carries the
  // index, so two options that read the same are two claims that read the same
  // — "Your answer: Kepler" over a red ✗, "Correct: Kepler" underneath it, and
  // an explanation bought to account for the difference between them.
  const screen = withoutComments(src("app/quiz/[id]/page.tsx"));
  assert.match(
    screen,
    /t\("quiz\.yourAnswer"[\s\S]{0,400}?q\.options\[userAnswer\]/,
    "the review no longer prints the student's answer as option text"
  );
  assert.match(
    screen,
    /t\("quiz\.correctLabel"[\s\S]{0,400}?q\.options\[q\.correct\]/,
    "the review no longer prints the right answer as option text"
  );
  assert.match(
    screen,
    /"\/api\/quiz-explain"[\s\S]{0,1200}?chosenAnswer: q\.options\[[\s\S]{0,60}?\][\s\S]{0,200}?correctAnswer: q\.options\[q\.correct\]/,
    "the explanation request no longer sends both answers as option text"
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
