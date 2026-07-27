/**
 * What a multiple-choice question has to be before it reaches the quiz screen.
 *
 * The route already checked two things — four options, and `correct` between 0
 * and 3 — which is exactly the check that looks thorough and isn't: it counts
 * the options without ever asking what they are. Four objects is still four,
 * so `options: [{}, {}, {}, {}]` passed, and the first render of an answer
 * button threw. Mid-quiz, on a generation the student had already paid for.
 *
 * Same rule as lib/pack-shape.ts: salvage what can be salvaged, drop what
 * can't, never throw. A question is all-or-nothing, though — unlike a study
 * pack there's no partial version of it worth showing. Three options is a
 * broken question, and a question whose `correct` index points at an option
 * that got dropped would mark a right answer wrong.
 */
import { arrayItems, displayText, objectFields } from "@/lib/model-json";

export type QuizQuestion = {
  question: string;
  options: string[];
  correct: number;
};

const OPTION_COUNT = 4;

export function coerceQuizQuestion(value: unknown): QuizQuestion | null {
  const o = objectFields(value);
  if (!o) return null;

  const question = displayText(o.question);
  if (!question) return null;

  // Every option, not just the count. A dropped option would renumber the
  // rest and silently move which answer `correct` points at.
  const raw = arrayItems(o.options);
  if (raw.length !== OPTION_COUNT) return null;
  const options: string[] = [];
  for (const option of raw) {
    const text = displayText(option);
    if (!text) return null;
    options.push(text);
  }

  // A model that writes the index as "2" has still told us which answer is
  // right; one that writes "the second one" has not.
  const correct = Number(o.correct);
  if (!Number.isInteger(correct) || correct < 0 || correct >= OPTION_COUNT) return null;

  return { question, options, correct };
}

export function coerceQuizQuestions(value: unknown): QuizQuestion[] {
  return arrayItems(value)
    .map(coerceQuizQuestion)
    .filter((q): q is QuizQuestion => q !== null);
}
