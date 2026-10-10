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
 * No model is called here. Every reply is built in this file.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { QUIZ_QUESTION_COUNT, QUIZ_QUESTION_FLOOR, readQuizAnswer } from "../lib/quiz-answer";
import { uniqueQuizQuestions } from "../lib/quiz-shape";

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
  const twice = [
    q(0),
    q(1, { question: "What  is\n osmosis?" }),
    q(2),
    q(3, { question: " what is OSMOSIS? ", options: ["a", "b", "c", "d"], correct: 2 }),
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
  const a2 = { question: "  a? ", options: ["5", "6", "7", "8"], correct: 1 };
  const out = uniqueQuizQuestions([a, b, a2]);
  assert.equal(out.length, 2);
  assert.equal(out[0], a);
  assert.equal(out[1], b);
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
