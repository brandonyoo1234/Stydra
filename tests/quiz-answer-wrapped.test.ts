/**
 * A whole quiz with a sentence around it, and a quiz that is not one.
 *
 * `readQuizAnswer` stripped the code fences and parsed what was left, so a
 * reply that opened with "Here are your 10 questions:" or closed with a note
 * was not JSON, and /api/quiz voided it and answered 502 for a reply holding
 * all ten questions. lib/grade-answer.ts and lib/deepdive-answer.ts have cut
 * the object out by its braces all along.
 *
 * And the other way: any one question that survived the shape check was a
 * quiz. Nine of ten questions with a `correct` no option has left a
 * one-question quiz, counted against the month and scored 1/1; ten copies of
 * one question were ten questions; two hundred were two hundred.
 *
 * And what the first cut of those two rules got wrong. A repeat was judged on
 * the stem alone, so ten different questions under "Which statement is
 * correct?" were one question and a whole quiz was refused; it is the stem and
 * the right answer together. And the floor of five held for a pack of two
 * cards, which had been getting its three honest questions; the floor follows
 * the pack's card count up to five.
 *
 * No model is called here. Every reply is built in this file.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  QUIZ_QUESTION_COUNT,
  QUIZ_QUESTION_FLOOR,
  quizFloor,
  quizFloorForSource,
  readQuizAnswer,
} from "../lib/quiz-answer";
import { uniqueQuizQuestions } from "../lib/quiz-shape";
import { quizSource } from "../lib/quiz-source";
import { withoutComments } from "./strip-comments";

const msg = (text: string, stop = "end_turn") => ({
  content: [{ type: "text", text }],
  stop_reason: stop,
});
const q = (i: number, extra: object = {}) => ({
  question: `Q${i}?`,
  words: 2,
  options: [`right ${i}`, `wrong a${i}`, `wrong b${i}`, `wrong c${i}`],
  correct: 0,
  ...extra,
});
const arr = (n: number, f: (i: number) => object = (i) => q(i)) =>
  Array.from({ length: n }, (_, i) => f(i));
const ten = JSON.stringify({ questions: arr(10) });

/** The question texts in order, or the reason there are none. */
function read(text: string, stop?: string, asked?: number): string[] | string {
  const r = readQuizAnswer(msg(text, stop), asked);
  return r.ok ? r.questions.map((x) => x.question) : r.reason;
}
const firstTen = arr(10).map((_, i) => `Q${i}?`);

test("the route asks the model for the number of questions the reader keeps", () => {
  assert.equal(QUIZ_QUESTION_COUNT, 10);
  assert.equal(QUIZ_QUESTION_FLOOR, 5);
  const route = readFileSync(new URL("../app/api/quiz/route.ts", import.meta.url), "utf8");
  assert.ok(
    route.includes(`Write exactly ${QUIZ_QUESTION_COUNT} multiple-choice questions`),
    "the prompt and QUIZ_QUESTION_COUNT have drifted apart",
  );
});

test("a clean reply of ten stays ten, in the order written", () => {
  assert.deepEqual(read(ten), firstTen);
});

test("a whole quiz after a sentence of preamble is a quiz", () => {
  assert.deepEqual(read("Here are your 10 questions:\n\n" + ten), firstTen);
});

test("a whole quiz followed by a closing note is a quiz", () => {
  assert.deepEqual(
    read(ten + "\n\nNote: every question is grounded in the flashcards."),
    firstTen,
  );
});

test("a fenced quiz with prose on both sides is a quiz", () => {
  assert.deepEqual(read("Here is the quiz:\n```json\n" + ten + "\n```\nGood luck!"), firstTen);
});

test("a bare array of ten questions is a quiz", () => {
  assert.deepEqual(read(JSON.stringify(arr(10))), firstTen);
});

test("a bare array with a sentence before it and a note after is a quiz", () => {
  assert.deepEqual(
    read("Here you go:\n" + JSON.stringify(arr(10)) + "\nLet me know if you want more."),
    firstTen,
  );
});

test("a preamble with a bracket in it does not hide the quiz behind it", () => {
  assert.deepEqual(read("Questions [10 of them] below:\n" + ten), firstTen);
});

test("one surviving question out of ten is not a quiz", () => {
  const text = JSON.stringify({
    questions: arr(10, (i) => q(i, { correct: i === 0 ? 0 : 4 })),
  });
  assert.equal(read(text), "unusable");
});

test("ten copies of one question are one question, and one is not a quiz", () => {
  assert.equal(read(JSON.stringify({ questions: arr(10, () => q(1)) })), "unusable");
});

test("a question asked twice is kept once, the first one, whatever its spacing and case", () => {
  // The repeat has the same right answer in another place, in other capitals,
  // among other wrong options: it is still the question a student just had.
  const twice = [
    q(0),
    q(1, { question: "What  is\n osmosis?" }),
    q(2),
    q(3, { question: " what is OSMOSIS? ", options: ["a", "b", " RIGHT  1 ", "d"], correct: 2 }),
    q(4),
    q(5),
    q(6),
  ];
  const r = readQuizAnswer(msg(JSON.stringify({ questions: twice })));
  assert.ok(r.ok);
  assert.equal(r.questions.length, 6);
  const osmosis = r.questions.filter((x) => /osmosis/i.test(x.question));
  assert.equal(osmosis.length, 1);
  assert.deepEqual(osmosis[0].options, ["right 1", "wrong a1", "wrong b1", "wrong c1"]);
  assert.equal(osmosis[0].correct, 0);
});

test("uniqueQuizQuestions keeps different questions and hands back the same objects", () => {
  const a = { question: "A?", options: ["1", "2", "3", "4"], correct: 0 };
  const b = { question: "B?", options: ["1", "2", "3", "4"], correct: 0 };
  // A again: the answer is still "1", moved to the second place.
  const a2 = { question: "  a? ", options: ["5", "1", "7", "8"], correct: 1 };
  const out = uniqueQuizQuestions([a, b, a2]);
  assert.equal(out.length, 2);
  assert.equal(out[0], a);
  assert.equal(out[1], b);
});

// One stem, many questions. The route's own prompt asks for "which best
// explains…" and "which is the exception", and a model that opens every
// question with "Which statement is correct?" has written ten questions.
const SHARED = "Which statement is correct?";

test("ten different questions under one stem are ten questions", () => {
  const text = JSON.stringify({ questions: arr(10, (i) => q(i, { question: SHARED })) });
  const r = readQuizAnswer(msg(text));
  assert.ok(r.ok, "a whole quiz was refused for sharing a stem");
  assert.equal(r.questions.length, 10);
  assert.deepEqual(r.questions.map((x) => x.options[x.correct]), arr(10).map((_, i) => `right ${i}`));
});

test("seven questions on one stem and three on others are a quiz of ten", () => {
  const text = JSON.stringify({
    questions: arr(10, (i) => q(i, i < 7 ? { question: "Which of the following is true?" } : {})),
  });
  assert.equal((read(text) as string[]).length, 10);
});

test("one stem with one right answer is one question, whatever the wrong options are", () => {
  const same = [
    { question: SHARED, options: ["Water moves", "x", "y", "z"], correct: 0 },
    { question: SHARED, options: ["p", "q", "r", "Water moves"], correct: 3 },
    { question: SHARED, options: ["Salt moves", "x", "y", "z"], correct: 0 },
  ];
  const out = uniqueQuizQuestions(same);
  assert.deepEqual(out, [same[0], same[2]]);
  // And the same right answer under another stem is another question.
  const other = { question: "What happens in osmosis?", options: ["Water moves", "x", "y", "z"], correct: 0 };
  assert.equal(uniqueQuizQuestions([same[0], other]).length, 2);
});

test("a stem and an answer cannot be cut differently into the same question", () => {
  const a = { question: "A", options: ["B C", "x", "y", "z"], correct: 0 };
  const b = { question: "A B", options: ["C", "x", "y", "z"], correct: 0 };
  assert.equal(uniqueQuizQuestions([a, b]).length, 2);
});

test("one letter spelled two ways in Unicode is one letter, in the stem and in the answer", () => {
  // A composed é and an e with a combining acute; full-width Latin and plain.
  const composed = { question: "Qué es la ósmosis?", options: ["café", "x", "y", "z"], correct: 0 };
  const combining = { question: "Qué es la ósmosis?", options: ["x", "café", "y", "z"], correct: 1 };
  assert.notEqual(composed.question, combining.question);
  assert.deepEqual(uniqueQuizQuestions([composed, combining]), [composed]);

  const plain = { question: "What is ATP?", options: ["Energy 1", "x", "y", "z"], correct: 0 };
  const wide = { question: "What is ＡＴＰ？", options: ["Ｅnergy １", "x", "y", "z"], correct: 0 };
  assert.notEqual(plain.question, wide.question);
  assert.deepEqual(uniqueQuizQuestions([plain, wide]), [plain]);

  // Each half on its own: an answer that differs only in spelling is the same
  // answer, and a stem that differs only in spelling is the same stem.
  const stemOnly = { ...composed, question: combining.question };
  const answerOnly = { ...composed, options: ["café", "x", "y", "z"] };
  assert.deepEqual(uniqueQuizQuestions([composed, stemOnly]), [composed]);
  assert.deepEqual(uniqueQuizQuestions([composed, answerOnly]), [composed]);
});

// A small pack. Before the floor a two-card pack that gave three questions got
// a three-question quiz; with a floor of five for everyone it got "try again"
// for a deck that gives the same three every time.
const three = JSON.stringify({ questions: arr(3) });

test("a pack's floor is its card count, up to five and never under one", () => {
  assert.deepEqual([0, 1, 2, 3, 4, 5, 6, 20, 200].map(quizFloor), [1, 1, 2, 3, 4, 5, 5, 5, 5]);
  assert.equal(quizFloor(200), QUIZ_QUESTION_FLOOR);
});

test("three good questions from a two-card pack are a short quiz", () => {
  const r = readQuizAnswer(msg(three), QUIZ_QUESTION_COUNT, quizFloor(2));
  assert.ok(r.ok, "a small pack's whole quiz was refused");
  assert.deepEqual(r.questions.map((x) => x.question), ["Q0?", "Q1?", "Q2?"]);
  // Without the pack's floor it is what it was: under five, refused.
  assert.equal(read(three), "unusable");
});

test("a small pack's floor is still a floor, and the cap is still ten", () => {
  const one = JSON.stringify({ questions: arr(1) });
  assert.equal(readQuizAnswer(msg(one), QUIZ_QUESTION_COUNT, quizFloor(2)).ok, false);
  assert.equal(readQuizAnswer(msg(one), QUIZ_QUESTION_COUNT, quizFloor(1)).ok, true);
  const many = readQuizAnswer(msg(JSON.stringify({ questions: arr(30) })), QUIZ_QUESTION_COUNT, quizFloor(2));
  assert.ok(many.ok);
  assert.equal(many.questions.length, QUIZ_QUESTION_COUNT);
});

test("a twenty-card pack is still refused four questions", () => {
  const four = JSON.stringify({ questions: arr(4) });
  assert.deepEqual(readQuizAnswer(msg(four), QUIZ_QUESTION_COUNT, quizFloor(20)), {
    ok: false,
    reason: "unusable",
  });
  assert.equal(readQuizAnswer(msg(JSON.stringify({ questions: arr(5) })), QUIZ_QUESTION_COUNT, quizFloor(20)).ok, true);
});

test("no questions are not a quiz at any floor", () => {
  for (const floor of [quizFloor(0), quizFloor(1), 0, -3]) {
    assert.deepEqual(readQuizAnswer(msg('{"questions":[]}'), QUIZ_QUESTION_COUNT, floor), {
      ok: false,
      reason: "unusable",
    });
    assert.deepEqual(readQuizAnswer(msg("I can't write a quiz."), QUIZ_QUESTION_COUNT, floor), {
      ok: false,
      reason: "unusable",
    });
  }
});

test("a small pack's reply that was cut under its floor is still reported as cut", () => {
  const one = JSON.stringify({ questions: arr(1) });
  assert.deepEqual(readQuizAnswer(msg(one, "max_tokens"), QUIZ_QUESTION_COUNT, quizFloor(3)), {
    ok: false,
    reason: "truncated",
  });
});

test("the floor is read off the block of cards the quiz screen sends", () => {
  const cards = (n: number) =>
    Array.from({ length: n }, (_, i) => ({ question: `Card ${i}?`, answer: `Answer ${i}.` }));
  // Written by the same function the client calls, so the two cannot drift.
  assert.deepEqual([1, 2, 3, 4, 5, 6, 40].map((n) => quizFloorForSource(quizSource(cards(n)))), [1, 2, 3, 4, 5, 5, 5]);
  // A blank card is not sent, so it is not counted.
  assert.equal(quizFloorForSource(quizSource([...cards(2), { question: "", answer: "" }])), 2);
  // A card with only an answer is still a card.
  assert.equal(quizFloorForSource(quizSource([{ question: "", answer: "Only this." }])), 1);
  // "Q: " inside a line is not a card; at the start of a line it counts high,
  // which is toward five.
  assert.equal(quizFloorForSource("Q: What does FAQ: mean?\nA: See Q: above."), 1);
  // A block that is not in that format says nothing about its cards.
  assert.equal(quizFloorForSource("osmosis, diffusion, active transport"), undefined);
  assert.equal(quizFloorForSource(""), undefined);
  assert.equal(quizFloorForSource(undefined), undefined);
  assert.equal(quizFloorForSource(["Q: a"]), undefined);
  // And `undefined` is the usual floor, not none.
  assert.equal(readQuizAnswer(msg(three), QUIZ_QUESTION_COUNT, quizFloorForSource("no cards here")).ok, false);
});

test("/api/quiz reads the answer against the floor of the pack it was sent", () => {
  const route = withoutComments(readFileSync(new URL("../app/api/quiz/route.ts", import.meta.url), "utf8"));
  const calls = route.match(/readQuizAnswer\(/g) ?? [];
  assert.equal(calls.length, 1, "the route reads the model's answer in one place");
  assert.match(
    route,
    /const \{ flashcards, language \} = body;/,
    "the route no longer takes `flashcards` off the body under that name",
  );
  assert.match(
    route,
    /readQuizAnswer\(\s*await response\.json\(\),\s*QUIZ_QUESTION_COUNT,\s*quizFloorForSource\(flashcards\),?\s*\)/,
    "the route reads the quiz without the pack's floor: a two-card pack is refused its three questions",
  );
});

test("two hundred questions come back as the first ten", () => {
  assert.deepEqual(read(JSON.stringify({ questions: arr(200) })), firstTen);
});

test("eleven questions come back as the first ten, not refused", () => {
  assert.deepEqual(read(JSON.stringify({ questions: arr(11) })), firstTen);
});

test("the cap counts questions after the repeats are gone", () => {
  // Q0 six times, then Q1..Q10: ten different questions are in there.
  const list = [...arr(6, () => q(0)), ...arr(10, (i) => q(i + 1))];
  assert.deepEqual(
    read(JSON.stringify({ questions: list })),
    Array.from({ length: 10 }, (_, i) => `Q${i}?`),
  );
});

test("the floor is five: four questions are refused and five are a short quiz", () => {
  assert.equal(read(JSON.stringify({ questions: arr(4) })), "unusable");
  assert.equal((read(JSON.stringify({ questions: arr(5) })) as string[]).length, 5);
});

test("a caller that asks for fewer gets that cap and a floor of half of it", () => {
  assert.equal((read(JSON.stringify({ questions: arr(10) }), undefined, 4) as string[]).length, 4);
  assert.equal((read(JSON.stringify({ questions: arr(2) }), undefined, 4) as string[]).length, 2);
  assert.equal(read(JSON.stringify({ questions: arr(1) }), undefined, 4), "unusable");
  // Never more than five are demanded, however many are asked for.
  assert.equal((read(JSON.stringify({ questions: arr(5) }), undefined, 20) as string[]).length, 5);
});

test("preamble and a quiz cut at max_tokens is reported as cut, never as a shorter quiz", () => {
  // Cut inside the ninth question: eight whole ones are in the text.
  const cutAt = ten.indexOf('{"question":"Q8?"') + 30;
  const cut = "Here are your 10 questions:\n\n" + ten.slice(0, cutAt);
  assert.equal(read(cut, "max_tokens"), "truncated");
  // The same text from a model that stopped by itself is not a quiz either.
  assert.equal(read(cut), "unusable");
});

test("a bare array cut at max_tokens is reported as cut", () => {
  const whole = JSON.stringify(arr(10));
  assert.equal(read(whole.slice(0, whole.length - 40), "max_tokens"), "truncated");
});

test("a cut reply whose few whole questions parse is still reported as cut", () => {
  // A wrapper that closed with three questions under the ceiling: too few to
  // be a quiz, and the reason is the ceiling.
  assert.equal(read(JSON.stringify({ questions: arr(3) }), "max_tokens"), "truncated");
});

test("a Chinese quiz with bare quotes inside a string still parses, with prose around it too", () => {
  const body = arr(10)
    .map(
      (_, i) =>
        `{"question":"德国的"空白支票${i}"对七月危机有何影响？","options":["甲${i}","乙${i}","丙${i}","丁${i}"],"correct":0}`,
    )
    .join(",");
  const text = `{"questions":[${body}]}`;
  assert.throws(() => JSON.parse(text));
  const plain = read(text) as string[];
  assert.equal(plain.length, 10);
  assert.equal(plain[0], '德国的"空白支票0"对七月危机有何影响？');
  assert.equal((read("以下是测验：\n" + text + "\n祝你好运！") as string[]).length, 10);
  // Cut off, it gets only the strict reading.
  assert.equal(read(text.slice(0, -60), "max_tokens"), "truncated");
});

test("prose with no quiz in it, and braces with no questions, are unusable", () => {
  assert.equal(read("I can't write a quiz from these notes."), "unusable");
  assert.equal(read("Use {curly} braces and [square] ones."), "unusable");
  assert.equal(read('{"questions":"ten"}'), "unusable");
  assert.equal(read("} backwards {"), "unusable");
});
